/**
 * Direct messages — Signal Protocol encrypted, relay-WS primary, Gun fallback.
 *
 * WHAT CHANGED FROM THE PREVIOUS VERSION:
 *
 * 1. Encryption: RSA/AES hybrid → Signal double-ratchet (signalProtocol.ts)
 *    - Every message gets a fresh key derived from the ratchet chain
 *    - Relay sees only opaque ciphertext, sender id, recipient id
 *    - Forward secrecy: past messages safe even if keys leak today
 *    - Break-in recovery: session self-heals within ~50 messages after compromise
 *
 * 2. Live delivery: Gun .map().on() → relay WS primary
 *    - sendMessage() pushes a 'chat-message' frame via WS immediately after Gun put
 *    - Recipient's handleWsMessage fires onMessage directly — no Gun round-trip
 *    - Gun .map().on() kept as fallback with self-healing reattach timer
 *
 * 3. Presence: 4-layer system
 *    - Layer 1: Gun .on() (fast when healthy)
 *    - Layer 2: gunOnce immediate read
 *    - Layer 3: relay ping-peer poll every 15s (authoritative)
 *    - Layer 4: stale-check timer (catches crash/network-drop)
 */

/**
 * Direct messages — Signal Protocol encrypted, relay-WS primary, Gun fallback.
 *
 * WHAT CHANGED FROM THE PREVIOUS VERSION:
 *
 * 1. Encryption: RSA/AES hybrid → Signal double-ratchet (signalProtocol.ts)
 *    - Every message gets a fresh key derived from the ratchet chain
 *    - Relay sees only opaque ciphertext, sender id, recipient id
 *    - Forward secrecy: past messages safe even if keys leak today
 *    - Break-in recovery: session self-heals within ~50 messages after compromise
 *
 * 2. Live delivery: Gun .map().on() → relay WS primary
 *    - sendMessage() pushes a 'chat-message' frame via WS immediately after Gun put
 *    - Recipient's handleWsMessage fires onMessage directly — no Gun round-trip
 *    - Gun .map().on() kept as fallback with self-healing reattach timer
 *
 * 3. Presence: 4-layer system
 *    - Layer 1: Gun .on() (fast when healthy)
 *    - Layer 2: gunOnce immediate read
 *    - Layer 3: relay ping-peer poll every 15s (authoritative)
 *    - Layer 4: stale-check timer (catches crash/network-drop)
 */
import { GunService } from './gunService';
import { StorageService } from './storageService';
import { BoundedMap, BoundedSet } from '../utils/boundedMap';
import { gunPut, gunOnce, gunReadChildren, toGunRecord } from '../utils/gunAsync';
import config from '../config';
import { encryptAndUpload, fetchAndDecrypt } from './chatMediaService';
import { ChatMediaPreviews } from '../utils/chatMediaPreviews';
import { RECEIPT_PREFIX, envelopeDigest } from './dmDelivery';
import {DMEpochError,readEpoch,verifyEpoch} from './dmSessionEpoch';
import {ReceiveFailure,protocolEnvelope,receiveFingerprint,acceptanceKey,enqueuePending,removePending,pendingEntries,MAX_PENDING,MAX_ENVELOPE_BYTES,type ReceiveResult,type ReceiveCommit} from './dmReceiveState';
import { verifyAuthenticatedBundle, verifyContext, continuityChange, DMIdentityError, type IdentityState } from './dmIdentity';

/** HTTP base URL of the relay-server (port 3001) — where signal bundles and chat APIs live. */
function chatRelayBase(): string {
  const ws = config.relay.websocket; // e.g. wss://interpoll.endless.sbs
  return ws.replace(/^wss:\/\//, 'https://').replace(/^ws:\/\//, 'http://').replace(/\/$/, '');
}
import { SignalSession, SignalPublicBundle, SignalEnvelope, SIGNAL_WIRE_VERSION, getOrCreateIdentityBundle, getOrCreateAuthenticatedIdentityBundle, generateOPKBatch, getOPKPoolSize, OPK_POOL_SIZE, OPK_POOL_LOW_WATER } from './signalProtocol';
import { compareMessages } from '../utils/messageOrder';
import type { StoredChatMessage, SyncStatus } from '../types/social';
import { safeRemoteMediaUrl, safeBlobMime } from '../utils/mediaSafety';

/**
 * First open Gun wire. With ownOnly=true only OUR relay's wire qualifies: presence/chat control
 * frames (register-presence, ping-peer, chat-message) are meaningless to a third-party public
 * Gun peer (e.g. relay.peer.ooo), and sending them there both fails to register us and leaks
 * who we are / who we talk to. Previously "first open wire" was whichever peer connected first.
 */
function getGunWire(gun: any, ownOnly = false): WebSocket | undefined {
  try {
    const peers = gun?._.opt?.peers;
    if (!peers) return undefined;
    let ownHost = '';
    try { ownHost = new URL(config.relay.gun).host; } catch { }
    let fallback: WebSocket | undefined;
    for (const k of Object.keys(peers)) {
      const w = peers[k]?.wire;
      if (w?.readyState !== WebSocket.OPEN) continue;
      const url = String(peers[k]?.url ?? k);
      if (ownHost && url.includes(ownHost)) return w as WebSocket;
      if (!fallback) fallback = w as WebSocket;
    }
    return ownOnly && ownHost ? undefined : fallback;
  } catch { }
  return undefined;
}

export interface ChatMessage {
  id:        string;
  from:      string;
  to:        string;
  message:   string;
  timestamp: number;
  read:      boolean;
  sent:      boolean;
  status?:   SyncStatus;
  error?:    string;
  mediaUrl?: string;
  mediaType?: 'image' | 'video' | 'file';
  fileName?: string;
  fileSize?: number;
  uploadProgress?: number;
}

export interface RecipientInfo {
  userId:    string;
  name?:     string;
  avatar?:   string;
}

// ── Constants ─────────────────────────────────────────────────────────────────
const PRESENCE_HB_MS        = 30_000;
const PRESENCE_STALE_MS     = 180_000; // 3min (was 95s)
const PRESENCE_PING_MS      = 3_000;
const PRESENCE_POLL_MS      = 15_000;
const OUTBOX_TTL_MS         = 7 * 24 * 60 * 60 * 1000;
const MAX_SEND_ATTEMPTS     = 40;     // was 12; resends are now paced by backoff (see resendDue)
const FLUSH_INTERVAL_MS     = 15_000; // retry pending messages every 15s (was 60s)
const CONNECTION_POLL_MS    = 3_000;
const PRUNE_EVERY_N_FLUSHES = 60;
const GUN_CHAIN_HEALTH_MS   = 20_000;

const flushInFlight = new Set<string>();
const flushQueued   = new Set<string>();   // a forced flush was requested while one was running

// Every ChatService for one user shares a single IndexedDB. Whichever instance accepts a
// message / delivery receipt first persists it; the others then see a 'duplicate' and stay
// silent by design. The ChatView instance and the always-on background instance therefore
// raced, and the loser's UI never heard about the message or the receipt (=> "new messages
// only after refresh", and outgoing bubbles stuck on the pending mark). fanOut() delivers
// each event to every live instance of the same user.
const liveInstances = new Map<string, Set<ChatService>>();

// Lifecycle trace. Receive failures used to be completely silent (receiveImpl returns a reason
// that mergeRemote discarded), so a message the recipient rejected simply never appeared and the
// sender sat on the pending mark with no clue why. Read it from the console with:
//     copy(__chatTrace())          // or: console.log(__chatTrace())
// and filter the console on "[chat-trace]" to watch it live. No message content is logged.
const chatTraceBuf: string[] = [];
function chatTrace(kind: string, detail = ''): void {
  const line = `${new Date().toISOString().slice(11, 23)} ${kind}${detail ? ' ' + detail : ''}`;
  chatTraceBuf.push(line);
  if (chatTraceBuf.length > 400) chatTraceBuf.shift();
  console.info('[chat-trace]', line);
}
const sid = (v: unknown): string => String(v ?? '').slice(0, 8);
if (typeof window !== 'undefined') (window as any).__chatTrace = () => chatTraceBuf.join('\n');

// Backoff for resending an unconfirmed message: 15s, 30s, 60s, 2m, 4m, then 5m.
function resendDue(attempts: number, lastTry: number | undefined, now: number): boolean {
  if (!lastTry || attempts <= 0) return true;
  return now - lastTry >= Math.min(FLUSH_INTERVAL_MS * 2 ** (attempts - 1), 5 * 60_000);
}
const lastTryAt = new Map<string, number>();

/**
 * One delivery at a time per conversation. Every send advances the same double-ratchet state through a
 * compare-and-swap; messages sent in quick succession used to race for it, lose, and redo the whole
 * (signature-verifying) encrypt — each extra message made every later one slower. Queued, each send
 * encrypts once, in the order it was typed. Shared by all ChatService instances in this tab.
 */
const deliverQueues = new Map<string, Promise<unknown>>();

const _seenIds = new Map<string, BoundedSet<string>>();
function seenIds(userId: string): BoundedSet<string> {
  if (!_seenIds.has(userId))
    _seenIds.set(userId, new BoundedSet<string>({ maxSize: 5_000, ttlMs: 60 * 60_000 }));
  return _seenIds.get(userId)!;
}

const mediaPreviews = new ChatMediaPreviews();

async function toChatMessage(row: StoredChatMessage): Promise<ChatMessage> {
  let mediaUrl: string|undefined, mediaType: 'image'|'video'|'file'|undefined;
  let fileName: string|undefined, fileSize: number|undefined;
  // Default display text — overwritten below if we successfully parse a _file payload.
  // Kept as the raw JSON only as a last resort; the view guards against rendering it.
  let displayText = row.text;
  try {
    if (row.text?.startsWith('{"_file":true')) {
      const f = JSON.parse(row.text);
      if (f._encryptedMedia === 1) {
        displayText = f.media.mediaName;
        fileName = f.media.mediaName; fileSize = f.media.mediaSize;
        mediaType = f.media.mediaType?.startsWith('video') ? 'video' : f.media.mediaType?.startsWith('image') ? 'image' : 'file';
        mediaUrl = await fetchAndDecrypt(f.media, row.outgoing ? row.senderId : row.recipientId || '');
        // Re-authenticate first, then retain one display URL per exact message envelope.
        // Repeated history hydration must not leak a fresh blob URL for the same attachment.
        mediaUrl = mediaPreviews.retain(row.outgoing ? row.senderId : row.recipientId || '', row.id, row.text, mediaUrl);
      } else if (f._url && f.url) {
        // Large file: relay-hosted persistent URL
        mediaUrl  = safeRemoteMediaUrl(f.url, config.relay.api);
        mediaType = f.mime?.startsWith('video') ? 'video' : f.mime?.startsWith('image') ? 'image' : 'file';
        fileName  = f.name; fileSize = f.size; displayText = f.name;
      } else if (f.data) {
        // Small file: inline base64 encoded with 8190-byte chunks (divisible by 3).
        // Use Uint8Array directly — faster and avoids charCodeAt loop issues.
        const raw64  = f.data as string;
        const binary = atob(raw64);
        const buf    = new Uint8Array(binary.length);
        for (let i = 0; i < binary.length; i++) buf[i] = binary.charCodeAt(i);
        mediaUrl  = URL.createObjectURL(new Blob([buf], { type: safeBlobMime(f.mime) }));
        mediaUrl = mediaPreviews.retain(row.outgoing ? row.senderId : row.recipientId || '', row.id, row.text, mediaUrl);
        mediaType = f.mime?.startsWith('video') ? 'video' : f.mime?.startsWith('image') ? 'image' : 'file';
        fileName  = f.name; fileSize = f.size; displayText = f.name;
      } else {
        // _file payload but no data or url — show as unavailable rather than raw JSON
        displayText = f.name || '';
      }
    }
  } catch (e) {
    // Parse/decode failure — clear displayText so the view shows "Media unavailable"
    // instead of dumping raw JSON or base64 into the chat bubble.
    if (row.text?.startsWith('{"_file":true')) displayText = '';
  }
  return {
    id:        row.id,
    from:      row.senderId,
    to:        row.recipientId || '',
    message:   displayText,
    timestamp: row.timestamp,
    read:      !row.outgoing && !!row.readAt,
    sent:      row.outgoing,
    status:    row.outgoing
      ? (row.deliveryEvidence ? 'confirmed'
        : row.syncStatus === 'published' ? 'published'
        : row.syncStatus === 'failed'    ? 'failed'
        : 'pending')
      : undefined,
    error:     row.error,
    mediaUrl, mediaType, fileName, fileSize,
  };
}

class ChatService {
  private static readonly SEQ_KEY = (uid: string) => `chat-seq:${uid}`;

  private ws:           WebSocket | null = null;
  private wsUrl:        string;
  private userId:       string;
  private peerId:       string;

  // Signal identity bundle (generated/loaded in init())
  private myBundle:     Awaited<ReturnType<typeof getOrCreateIdentityBundle>> | null = null;

  // Signal sessions keyed by recipientId
  private sessions      = new BoundedMap<string, SignalSession>({ maxSize: 200 });

  // Cached recipient public bundles fetched from Gun
  private theirBundles  = new BoundedMap<string, SignalPublicBundle>({ maxSize: 200 });

  private missingBundles = new Set<string>();
  private ready          = false;
  private connected      = false;
  private seq            = 0;
  private shuttingDown        = false;
  private wsRegistered        = false;        // true once relay confirms 'registered'
  private pendingReadRecipients = new Set<string>(); // markAsRead calls before registered

  private reconnectTimer:   number | null = null;
  private hbTimer:          number | null = null;   // app-level WS heartbeat
  private lastRx            = 0;                    // last frame received on the relay WS
  private connectionPoll:   number | null = null;
  private flushTimer:       number | null = null;
  private flushCount        = 0;
  private offGunReconnect:  (() => void) | null = null;
  private onlineHandler:    (() => void) | null = null;

  private roomUnsubscribers   = new Map<string, () => void>();
  private roomHealthTimers    = new Map<string, number>();
  // Tracks last activity time per room so outgoing sends keep the health timer from
  // falsely concluding the Gun chain is dead and triggering a noisy reattach loop.
  private roomLastFired       = new Map<string, number>();
  private typingUnsubscribers = new Map<string, () => void>();
  private readReceiptUnsubs   = new Map<string, () => void>();
  private watchedRooms        = new Map<string, string>(); // roomId → recipientId
  private _visibilityHandler: (() => void) | null = null;  // fires markAsRead on tab-focus
  // Bound concurrent observations; durable CAS owns all receive state.
  private receiving = 0;
  private retryingReceive = false; // senderId → tail of chain
  private clearedRooms        = new Set<string>();                // rooms user cleared
  private clearMarkerReset    = new Set<string>();                // rooms whose Gun cleared-marker we already reset

  // ── Presence ──────────────────────────────────────────────────────────────
  private presenceTimer:             number | null = null;
  private presenceVisibilityHandler: (() => void) | null = null;
  private presenceOfflineHandler:    (() => void) | null = null;
  private presenceSubs               = new Map<string, () => void>();
  private _offlineSuppressed         = false;

  public onMessage:            ((msg: ChatMessage) => void) | null = null;
  public onMessageStatus:      ((d: { id: string; status: SyncStatus; error?: string }) => void) | null = null;
  public onTyping:             ((d: { from: string; isTyping: boolean }) => void) | null = null;
  public onDelivered:          ((d: { messageId: string; recipientId: string }) => void) | null = null;
  public onReadReceipt:        ((d: { from: string; at: number }) => void) | null = null;
  public onConnectionChange:   ((connected: boolean) => void) | null = null;
  public onIdentityState: ((d: { userId: string; state: IdentityState }) => void) | null = null;
  public onRecipientKeyChange: ((d: { userId: string; available: boolean }) => void) | null = null;
  public onPeerPresence:       ((d: { userId: string; online: boolean; ts: number }) => void) | null = null;
  // WebRTC signaling via chat relay WS
  public onRtcSignal: ((d: { from: string; payload: any }) => void) | null = null;

  suppressOffline(ms = 30_000): () => void {
    if (ms === 0) { this._offlineSuppressed = false; return () => {}; }
    this._offlineSuppressed = true;
    const t = window.setTimeout(() => { this._offlineSuppressed = false; }, ms);
    return () => { this._offlineSuppressed = false; clearTimeout(t); };
  }

  constructor(wsUrl: string, userId: string) {
    this.wsUrl  = wsUrl;
    this.userId = userId;
    this.peerId = `peer-${Date.now()}-${Math.random().toString(36).slice(2, 11)}`;
  }

  private fanOut(key: 'onMessage' | 'onMessageStatus' | 'onDelivered', payload: any): void {
    const set = liveInstances.get(this.userId);
    const targets = set && set.size ? [...set] : [this];
    for (const inst of targets) {
      if (inst.shuttingDown) continue;
      try { (inst[key] as ((p: any) => void) | null)?.(payload); } catch { }
    }
  }

  // ── Init ──────────────────────────────────────────────────────────────────

  async init(): Promise<string> {
    this.shuttingDown = false;
    let inst = liveInstances.get(this.userId);
    if (!inst) liveInstances.set(this.userId, inst = new Set());
    inst.add(this);

    // No implicit legacy-session migration or trust promotion. Read exact local
    // account records and require its actual signing authority.
    this.myBundle = await getOrCreateAuthenticatedIdentityBundle(this.userId);
    this.seq      = await this.loadSeq();

    // Publish our Signal public bundle to Gun immediately (no auth needed).
    // The REST POST to the relay is deferred until after 'registered' arrives
    // (see handleWsMessage case 'registered') so the relay's liveClient ownership
    // check can find our WS session. Doing it here before connect() causes a 403
    // for anonymous users and the bundle is never stored in MySQL → recipients
    // can't fetch it → encryptFor throws → messages silently fail to send.
    const bundleStr = JSON.stringify(this.myBundle.bundle);
    const node      = GunService.getGun().get('users').get(this.userId);

    // Gun publish (fire-and-forget, no auth needed)
    const existing = await gunOnce<string>(node.get('signalBundle'), 1_500);
    if (existing !== bundleStr) {
      void gunPut(node, { signalBundle: bundleStr });
    }

    // Also keep legacy RSA public key published for peers running old versions
    // No-op if already published — init() of old ChatService handled this.

    this.ready = true;
    void this.retryPendingReceives().catch(()=>{});
    this.startConnectionTracking();
    this.startOutboxLoop();
    this.startPresence();
    this.startVisibilityTracking();
    if (this.wsUrl) this.connect();
    return bundleStr;
  }

  // ── Sequence ──────────────────────────────────────────────────────────────

  private async loadSeq(): Promise<number> {
    try {
      const s = await StorageService.getMetadata(ChatService.SEQ_KEY(this.userId));
      return typeof s === 'number' && Number.isFinite(s) ? s : 0;
    } catch { return 0; }
  }

  private nextSeq(): number {
    this.seq++;
    void StorageService.setMetadata(ChatService.SEQ_KEY(this.userId), this.seq).catch(() => {});
    return this.seq;
  }

  // ── Signal bundle lookup ──────────────────────────────────────────────────

  private async fetchTheirBundle(recipientId: string, persist = true): Promise<SignalPublicBundle | null> {
    // 0. IDB cache: survives page reloads, never hits the rate limiter
    const idbKey = 'signal-bundle-cache:' + recipientId;
    try {
      const cached = await StorageService.getMetadata(idbKey);
      if (cached?.ik && cached?.spk) {
        if (Date.now() - (cached._cachedAt ?? 0) < 3_600_000) { // 1h TTL
          // Cached discovery data must establish the same authority as a network candidate.
          await verifyAuthenticatedBundle(cached,recipientId);
          await continuityChange(this.userId,cached);
          return cached as unknown as SignalPublicBundle;
        }
      }
    } catch { }

    // 1. REST endpoint — retry once after 1.5s on 404 to handle the race where
    // the peer's publishBundleToRelay() is still in-flight when we fetch.
    for (let attempt = 0; attempt < 2; attempt++) {
      if (attempt > 0) await new Promise(r => setTimeout(r, 1500));
      try {
        const res = await fetch(`${chatRelayBase()}/api/signal-bundle/${encodeURIComponent(recipientId)}`);
        if (res.ok) {
          const bundle = await res.json() as SignalPublicBundle;
          if (bundle.ik && bundle.spk) {
            try {
              const verified = await verifyAuthenticatedBundle(bundle,recipientId);
              await continuityChange(this.userId,verified);
            } catch (e) {
              this.onIdentityState?.({userId:recipientId,state:e instanceof DMIdentityError?e.state:'UNKNOWN'});
              console.error('[ChatService] SPK signature invalid for', recipientId, '— refusing bundle:', e);
              this.onRecipientKeyChange?.({ userId: recipientId, available: false });
              break; // Try independently authenticated Gun data; never use this candidate.
            }
            if (persist) void StorageService.setMetadata(idbKey, { ...bundle, _cachedAt: Date.now() }).catch(() => {});
            return bundle;
          }
        }
        if (res.status !== 404) break; // non-404 errors won't be fixed by waiting
      } catch { break; }
    }

    // 2. Gun fallback
    try {
      const raw = await gunOnce<string>(
        GunService.getGun().get('users').get(recipientId).get('signalBundle'), 5_000,
      );
      if (raw) {
        const bundle = JSON.parse(raw) as SignalPublicBundle;
        try {
          const verified = await verifyAuthenticatedBundle(bundle,recipientId);
          await continuityChange(this.userId,verified);
        } catch (e) {
          this.onIdentityState?.({userId:recipientId,state:e instanceof DMIdentityError?e.state:'UNKNOWN'});
          console.error('[ChatService] Gun bundle SPK signature invalid for', recipientId, '— refusing:', e);
          return null;
        }
        if (persist) void StorageService.setMetadata(idbKey, { ...bundle, _cachedAt: Date.now() }).catch(() => {});
        return bundle;
      }
    } catch { }

    return null;
  }

  // Track last fetch attempt time to enforce per-user rate limiting
  private bundleFetchTs = new Map<string, number>();
  private static BUNDLE_FETCH_COOLDOWN = 300_000; // 5min cooldown (IDB cache handles reloads)

  private async getTheirBundle(recipientId: string): Promise<SignalPublicBundle | null> {
    const cached = this.theirBundles.get(recipientId);
    if (cached) {
      try {
        const verified = await verifyAuthenticatedBundle(cached,recipientId);
        await continuityChange(this.userId,verified);
        return verified;
      } catch (error) {
        this.onIdentityState?.({userId:recipientId,state:error instanceof DMIdentityError?error.state:'UNKNOWN'});
        throw error;
      }
    }

    // Cooldown: never fetch the same userId more than once per 30s.
    // Gun re-delivers old messages constantly; without this each delivery triggers a fetch.
    const lastFetch = this.bundleFetchTs.get(recipientId) ?? 0;
    if (Date.now() - lastFetch < ChatService.BUNDLE_FETCH_COOLDOWN) {
      return this.missingBundles.has(recipientId) ? null : (this.theirBundles.get(recipientId) ?? null);
    }

    this.bundleFetchTs.set(recipientId, Date.now());
    const bundle = await this.fetchTheirBundle(recipientId);
    if (!bundle) {
      if (!this.missingBundles.has(recipientId)) {
        this.missingBundles.add(recipientId);
        this.onRecipientKeyChange?.({ userId: recipientId, available: false });
      }
      return null;
    }
    this.theirBundles.set(recipientId, bundle);
    this.bundleFetchTs.delete(recipientId);
    if (this.missingBundles.delete(recipientId))
      this.onRecipientKeyChange?.({ userId: recipientId, available: true });
    return bundle;
  }

  hasRecipientKey(recipientId: string): boolean {
    return this.theirBundles.has(recipientId) || !this.missingBundles.has(recipientId);
  }

  // ── Signal session management ─────────────────────────────────────────────

  private getSession(recipientId: string): SignalSession {
    let s = this.sessions.get(recipientId);
    if (!s) {
      s = new SignalSession(this.userId, recipientId);
      this.sessions.set(recipientId, s);
    }
    return s;
  }

  // ── Encryption ────────────────────────────────────────────────────────────

  private async encryptFor(recipientId: string, plaintext: string, messageId?: string): Promise<SignalEnvelope> {
    if (!this.myBundle) throw new Error('Not initialized');

    // FIX A: removed duplicate stale-session deletion that was here.
    // SignalSession.encrypt() already detects staleness (!ckR && ns>0) and re-runs X3DH.
    // The extra deletion here fired after the FIRST send (ns=1, ckR still '') and
    // wiped the session before the second send, causing it to issue a second X3DH
    // with a new ephemeral key. The receiver then got two different X3DH inits:
    // the first was reset by the second, so message 1 was lost and message 2 survived.

    const bundle   = await this.getTheirBundle(recipientId);
    if (!bundle) throw new Error('Recipient has no Signal key bundle yet');
    const envelope = await this.getSession(recipientId).encrypt(plaintext, this.myBundle, bundle, messageId);
    // If this was a new X3DH session (eph present), the relay consumed one OPK.
    // Replenish in the background so the pool stays healthy.
    if (envelope.eph) void this.ensureOPKPool();
    return envelope;
  }

  private async decryptFrom(
    senderId: string, envelope: SignalEnvelope,
    acceptedRow?: (plaintext: string) => StoredChatMessage,
    receiveCommit?: ReceiveCommit,
  ): Promise<string> {
    if (!this.myBundle) throw new ReceiveFailure('retryable','Local identity unavailable');
    const theirBundle = this.theirBundles.get(senderId) ?? await this.fetchTheirBundle(senderId, false);
    if (!theirBundle) throw new ReceiveFailure('retryable','Sender bundle unavailable');
    try {await verifyAuthenticatedBundle(theirBundle,senderId);} catch {throw new ReceiveFailure('rejected-auth','Invalid sender bundle');}
    return this.getSession(senderId).decrypt(envelope, this.myBundle, theirBundle.ik, this.userId, acceptedRow,receiveCommit);
  }

  // ── Gun paths ─────────────────────────────────────────────────────────────

  private getRoomId(a: string, b: string) { return [a, b].sort().join(':'); }

  private roomNode(roomId: string) {
    return GunService.getGun().get('chats').get(roomId);
  }



  private indexRoom(roomId: string, ...ids: string[]) {
    try {
      const gun = GunService.getGun();
      for (const id of ids) {
        if (id) gun.get('users').get(id).get('rooms').get(roomId)
          .put({ roomId, updatedAt: Date.now() });
      }
    } catch { }
  }

  // ── Local storage ─────────────────────────────────────────────────────────

  private async storeRow(row: StoredChatMessage) {
    await StorageService.saveChatMessage(row);
  }


  /**
   * Merge a raw Gun/WS record into local storage.
   * Handles v3 (Signal), v2 (AES-GCM+RSA wrap), and v1 (RSA only).
   */
  private async mergeRemote(raw:any,roomId:string):Promise<StoredChatMessage|null>{
    const result=await this.receiveRemote(raw,roomId);
    chatTrace(`rx-${result.status}`, `id=${sid(raw?.id)} from=${sid(raw?.senderId)}${(result as any).reason ? ' reason="' + (result as any).reason + '"' : ''}`);
    if (result.status === 'rejected-auth' || result.status === 'rejected-stale')
      console.warn(`[ChatService] dropped incoming message ${sid(raw?.id)} (${result.status}): ${(result as any).reason ?? ''}`);
    return result.status==='accepted'?result.row!:null;
  }
  async receiveRemote(raw:any,roomId:string):Promise<ReceiveResult>{
    if(this.receiving>=MAX_PENDING)return {status:'retryable',persisted:false,reason:'Receive admission limit'};
    this.receiving++;
    try{return await this.receiveImpl(raw,roomId);}catch{return {status:'retryable',persisted:false,reason:'Receive storage unavailable'};}finally{this.receiving--;}
  }
  private async receiveImpl(raw:any,roomId:string):Promise<ReceiveResult>{
    const id=raw?.id,senderId=raw?.senderId,recipientId=raw?.recipientId;
    if(typeof id!=='string'||!id||id.length>256||typeof senderId!=='string'||!/^[0-9a-f]{64}$/.test(senderId)||
      senderId===this.userId||recipientId!==this.userId||roomId!==this.getRoomId(senderId,this.userId))
      return {status:'rejected-auth',reason:'Invalid receive routing'};
    let envelope:SignalEnvelope,fingerprint:string;
    try{envelope=protocolEnvelope(raw);fingerprint=await receiveFingerprint(senderId,this.userId,envelope);}
    catch{return {status:'rejected-auth',reason:'Malformed or oversized envelope'};}
    const candidate={...envelope,id,senderId,recipientId,timestamp:Number(raw.timestamp)||0,seq:Number(raw.seq)||0};
    if(new TextEncoder().encode(JSON.stringify(candidate)).length>MAX_ENVELOPE_BYTES+1024)return {status:'rejected-auth',reason:'Oversized candidate'};
    let row:StoredChatMessage|undefined;
    let commit:ReceiveCommit|undefined;
    try{
      if(this.clearedRooms.has(roomId))throw new ReceiveFailure('rejected-stale','Room cleared locally');
      if(!this.myBundle)throw new ReceiveFailure('retryable','Local identity unavailable');
      let info;
      try{const own=await verifyAuthenticatedBundle(this.myBundle.bundle,this.userId);await verifyContext(envelope.auth!,this.userId,senderId,own);info=await verifyEpoch(envelope.epoch!,envelope.auth!);}
      catch{throw new ReceiveFailure('rejected-auth','Invalid authenticated receive context');}
      const history=await readEpoch(this.userId,senderId);
      if(history&&info.generation<history.generation)throw new ReceiveFailure('rejected-stale','Retired epoch');
      commit={key:acceptanceKey(this.userId,senderId,info.id,envelope.dh,envelope.n),fingerprint,rowId:id,local:this.userId};
      const accepted=await StorageService.getMetadata(commit.key);
      if(accepted){
        if(accepted.fingerprint!==fingerprint)throw new ReceiveFailure('rejected-auth','Different ciphertext at accepted position');
        row=await StorageService.getChatMessage(accepted.rowId);throw new ReceiveFailure('duplicate','Already accepted');
      }
      const existing=await StorageService.getChatMessage(id);
      if(existing){
        if(existing.senderId===senderId&&existing.recipientId===this.userId&&existing.encryptedEnvelope&&
          await receiveFingerprint(senderId,this.userId,protocolEnvelope(JSON.parse(existing.encryptedEnvelope)))===fingerprint){row=existing;throw new ReceiveFailure('duplicate','Existing accepted envelope');}
        throw new ReceiveFailure('rejected-auth','Outer ID conflicts with stored row');
      }
      await this.decryptFrom(senderId,envelope,text=>{
        row={id,roomId,kind:'dm',senderId,recipientId,text,timestamp:Number(raw.timestamp)||Date.now(),seq:Number(raw.seq)||0,
          outgoing:false,syncStatus:'confirmed',syncAttempts:0,encryptedEnvelope:JSON.stringify(envelope),
          control:text.startsWith(RECEIPT_PREFIX)?'delivery-receipt-v1':undefined};return row;
      },commit);
      if(envelope.opkId)void this.ensureOPKPool().catch(()=>{});
      await this.processAccepted(row!).catch(()=>{});
      if(!this.retryingReceive)void this.retryPendingReceives().catch(()=>{});
      return {status:'accepted',row};
    }catch(error){
      let status:ReceiveResult['status']='retryable';
      if(error instanceof ReceiveFailure)status=error.status;
      else if(error instanceof DMEpochError)status=error.state==='RESET_PENDING'?'retryable':'rejected-stale';
      else if(error instanceof DMIdentityError){status=error.state==='STALE_PREKEY'?'rejected-stale':'rejected-auth';this.onIdentityState?.({userId:senderId,state:error.state});}
      else if(error instanceof DOMException&&['OperationError','DataError','InvalidCharacterError'].includes(error.name))status='rejected-auth';
      if(status==='duplicate'){
        if(!row&&commit){const prior=await StorageService.getMetadata(commit.key);if(prior)row=await StorageService.getChatMessage(prior.rowId);}
        await removePending(this.userId,fingerprint).catch(()=>{});
        if(row)await this.processAccepted(row).catch(()=>{});
        return {status,row};
      }
      if(status==='retryable'){
        let persisted=false;try{persisted=await enqueuePending(this.userId,{fingerprint,raw:candidate,roomId,observedAt:Date.now()});}catch{}
        return {status,persisted,reason:error instanceof Error?error.message:'Receive temporarily unavailable'};
      }
      await removePending(this.userId,fingerprint).catch(()=>{});
      return {status,reason:error instanceof Error?error.message:'Rejected'};
    }
  }
  async retryPendingReceives():Promise<void>{
    if(this.retryingReceive||this.shuttingDown)return;
    this.retryingReceive=true;
    try{
      for(const entry of await pendingEntries(this.userId)){
        const result=await this.receiveRemote(entry.raw,entry.roomId);
        if(result.status==='accepted'&&result.row?.text&&!result.row.control)this.fanOut('onMessage', await toChatMessage(result.row));
      }
    }finally{this.retryingReceive=false;}
  }

  // ── Core message handler ──────────────────────────────────────────────────

  private handleRoomRecord(roomId: string, raw: any): void {
    if (!raw || typeof raw !== 'object' || typeof raw.id !== 'string') return;

    void (async () => {
      const row = await this.mergeRemote(raw, roomId);
      // Skip tombstones (corrupted/undecryptable) and empty rows
      if (!row || !row.text || row.control || row.syncStatus === 'corrupted' || this.shuttingDown) return;
      seenIds(this.userId).add(raw.id);
      this.fanOut('onMessage', await toChatMessage(row));
    })();
  }

  // ── Gun subscriptions with self-healing ───────────────────────────────────

  private subscribeToRoomMessages(roomId: string): void {
    if (this.roomUnsubscribers.has(roomId)) return;
    // Check deletion marker so re-synced Gun messages are skipped after a clear
    gunOnce<any>(GunService.getGun().get('chat-deleted').get(roomId).get(this.userId), 1000)
      .then(d => { if (d?.cleared) this.clearedRooms.add(roomId); })
      .catch(() => {});

    const gun = GunService.getGun();
    // Use the shared map so deliver() can touch this timestamp when the sender
    // writes a message — preventing the health timer from falsely reattaching
    // on rooms that are active but currently receiving no inbound Gun events.
    this.roomLastFired.set(roomId, Date.now());
    const touch = () => this.roomLastFired.set(roomId, Date.now());
    const chains: any[] = [];

    const attach = () => {
      for (const c of chains.splice(0)) { try { c?.off?.(); } catch { } }

      const handle = (raw: any, key: string) => {
        if (!key || key === '_') return;
        if (!raw) return;
        if (typeof raw === 'object' && typeof raw['#'] === 'string' && !raw.id) {
          gun.get(raw['#']).once((r: any) => {
            if (r) { touch(); this.handleRoomRecord(roomId, r); }
          });
          return;
        }
        touch();
        this.handleRoomRecord(roomId, raw);
      };

      chains.push(this.roomNode(roomId).map().on(handle));
    };

    attach();

    // Self-healing: detect eviction-killed chains and reattach with exponential backoff.
    // lastFired is now read from roomLastFired so outgoing sends (deliver → gunPut ack)
    // also reset it, preventing reattach spam on quiet-inbound but active-outbound rooms.
    let reattachCount = 0;
    const healthTimer = window.setInterval(() => {
      if (this.shuttingDown) return;
      const lastFired = this.roomLastFired.get(roomId) ?? 0;
      if (Date.now() - lastFired < GUN_CHAIN_HEALTH_MS * 2) {
        reattachCount = 0; // chain is alive — reset backoff
        return;
      }
      // Backoff: wait 1, 2, 4, 8... intervals before each reattach (max 5 min)
      const backoffIntervals = Math.min(Math.pow(2, reattachCount), 16);
      if (reattachCount > 0 && (Date.now() - lastFired) < GUN_CHAIN_HEALTH_MS * backoffIntervals) return;

      this.roomNode(roomId).once((data: any) => {
        if (!data) return; // room is empty — no reattach needed
        console.info(`[ChatService] reattaching Gun chain for room ${roomId.slice(0, 8)} (attempt ${reattachCount + 1})`);
        touch();
        reattachCount++;
        attach();
      });
    }, GUN_CHAIN_HEALTH_MS);

    this.roomHealthTimers.set(roomId, healthTimer);
    this.roomUnsubscribers.set(roomId, () => {
      clearInterval(healthTimer);
      this.roomHealthTimers.delete(roomId);
      this.roomLastFired.delete(roomId);
      for (const c of chains) { try { c?.off?.(); } catch { } }
      this.roomUnsubscribers.delete(roomId);
    });
  }

  private subscribeToTyping(roomId: string, recipientId: string): void {
    if (this.typingUnsubscribers.has(roomId)) return;
    const chain = GunService.getGun().get('chat-presence').get(roomId).get(recipientId)
      .on((s: any) => {
        if (!s || typeof s.isTyping !== 'boolean') return;
        const fresh = typeof s.timestamp === 'number' && (Date.now() - s.timestamp) < 10_000;
        this.onTyping?.({ from: recipientId, isTyping: s.isTyping && fresh });
      });
    this.typingUnsubscribers.set(roomId, () => {
      try { chain?.off?.(); } catch { }
      this.typingUnsubscribers.delete(roomId);
    });
  }

  private subscribeToReadReceipts(roomId: string, _recipientId: string): void {
    // Receipts are delivered purely via WS (chat-read-receipt frames from the relay).
    // No Gun listeners needed — they were the source of timing bugs and false positives.
    // The WS handler in handleWsMessage case 'chat-read-receipt' calls onReadReceipt.
    // Nothing to subscribe to here; just ensure any old unsub is cleared.
    this.readReceiptUnsubs.get(roomId)?.();
    this.readReceiptUnsubs.set(roomId, () => {
      this.readReceiptUnsubs.delete(roomId);
    });
  }


  // ── History ───────────────────────────────────────────────────────────────

  async getLocalHistory(recipientId: string): Promise<ChatMessage[]> {
    const roomId = this.getRoomId(this.userId, recipientId);
    const rows   = await StorageService.getChatMessagesByRoom(roomId);
    return Promise.all(rows
      .filter(r => r.syncStatus !== 'corrupted' && r.text && !r.control)
      .sort(compareMessages)
      .map(toChatMessage));
  }

  async loadHistory(recipientId: string): Promise<ChatMessage[]> {
    const roomId = this.getRoomId(this.userId, recipientId);
    const [current, remote] = await Promise.all([
      StorageService.getChatMessagesByRoom(roomId),
      gunReadChildren<any>(this.roomNode(roomId),       { minMs: 600, maxMs: 8_000 }),
    ]);
    const byId = new Map<string, StoredChatMessage>();
    for (const row of current) byId.set(row.id, row);
    for (const { value } of remote) {
      if (!value || typeof value !== 'object') continue;
      // Already stored and healthy: re-running the whole receive pipeline on it is wasted work on every open.
      const known = typeof value.id === 'string' ? byId.get(value.id) : undefined;
      if (known && known.syncStatus !== 'corrupted') continue;
      const m = await this.mergeRemote(value, roomId);
      if (m) byId.set(m.id, m);
    }
    return Promise.all([...byId.values()]
      .filter(r => r.syncStatus !== 'corrupted' && r.text && !r.control)
      .sort(compareMessages)
      .map(toChatMessage));
  }

  // ── Sending ───────────────────────────────────────────────────────────────

  async sendMessage(recipientId: string, message: string): Promise<ChatMessage> {
    const text = message.trim();
    if (!text) throw new Error('Cannot send an empty message');
    if (!this.myBundle) throw new Error('Chat is not initialized yet');

    const timestamp = Date.now();
    const row: StoredChatMessage = {
      id:           `msg-${timestamp}-${Math.random().toString(36).slice(2, 11)}`,
      roomId:       this.getRoomId(this.userId, recipientId),
      kind:         'dm',
      senderId:     this.userId,
      recipientId,  text, timestamp,
      seq:          this.nextSeq(),
      outgoing:     true,
      syncStatus:   'pending',
      syncAttempts: 0,
    };
    await this.storeRow(row);
    seenIds(this.userId).add(row.id);
    // Remove cleared marker so new messages aren't blocked after a fresh send
    this.clearedRooms.delete(row.roomId);
    // The cleared-marker only needs resetting once per conversation per session, not on every message.
    if (!this.clearMarkerReset.has(row.roomId)) {
      this.clearMarkerReset.add(row.roomId);
      GunService.getGun().get('chat-deleted').get(row.roomId).get(this.userId).put(null as any);
    }

    void this.deliver(row).then(d => {
      this.fanOut('onMessageStatus', { id: d.id, status: d.syncStatus, error: d.error });
    });
    return toChatMessage(row);
  }

  private deliver(row: StoredChatMessage): Promise<StoredChatMessage> {
    const key = `${this.userId}:${row.recipientId || ''}`;
    const run = (deliverQueues.get(key) ?? Promise.resolve()).then(() => this.deliverNow(row));
    const tail = run.then(() => undefined, () => undefined);
    deliverQueues.set(key, tail);
    void tail.then(() => { if (deliverQueues.get(key) === tail) deliverQueues.delete(key); });
    return run;
  }

  /** Our own bundle never changes between sends: verify it once, not on every message. */
  private ownVerifiedCache: { src: unknown; value: Awaited<ReturnType<typeof verifyAuthenticatedBundle>>; peers: Map<string, Awaited<ReturnType<typeof verifyContext>>['peer']> } | null = null;
  private async ownVerified() {
    const src = this.myBundle!.bundle;
    if (this.ownVerifiedCache?.src !== src)
      this.ownVerifiedCache = { src, value: await verifyAuthenticatedBundle(src, this.userId), peers: new Map() };
    return this.ownVerifiedCache;
  }
  /** Bootstrap contexts are immutable strings, so their verification result can be remembered per peer. */
  private async peerFromContext(auth: string, recipientId: string) {
    const own = await this.ownVerified();
    const k = `${recipientId}\u0000${auth}`;
    let peer = own.peers.get(k);
    if (!peer) {
      ({ peer } = await verifyContext(auth, this.userId, recipientId, own.value));
      if (own.peers.size >= 64) own.peers.clear();
      own.peers.set(k, peer);
    }
    return peer;
  }

  private async deliverNow(row: StoredChatMessage): Promise<StoredChatMessage> {
    row = await StorageService.getChatMessage(row.id) ?? row;
    const recipientId = row.recipientId;
    if (!recipientId || !row.text || row.deliveryEvidence) return row;
    const attempts = row.syncAttempts + 1;
    let error = 'No authenticated recipient receipt';
    try {
      const key = `signal-envelope:${this.userId}:${recipientId}:${row.id}`;
      let journal = await StorageService.getMetadata(key);
      // Adopt a legacy pending envelope without ever re-encrypting it.
      if (!journal && row.encryptedEnvelope) {
        const cached = JSON.parse(row.encryptedEnvelope) as SignalEnvelope;
        if (cached.v !== SIGNAL_WIRE_VERSION || typeof cached.ct !== 'string' || typeof cached.dh !== 'string')
          throw new Error('Invalid persisted envelope; refusing to re-encrypt');
        await StorageService.compareAndSwapMetadata([{ key, before: null, after: { plaintext: row.text, envelope: cached } }]);
        journal = await StorageService.getMetadata(key);
      }
      if (journal && journal.plaintext !== row.text) throw new Error('Logical message content changed');
      const envelope: SignalEnvelope = journal?.envelope ?? await this.encryptFor(recipientId, row.text, row.id);
      if (envelope.v !== SIGNAL_WIRE_VERSION) throw new DMIdentityError('LEGACY_UNAUTHENTICATED','Legacy envelope retained; authenticated mode cannot retransmit it');
      if (envelope.v === SIGNAL_WIRE_VERSION) {
        const peer = await this.peerFromContext(envelope.auth!, recipientId);
        await continuityChange(this.userId,peer);
      }
      row = await StorageService.patchDMDelivery(row.id, { encryptedEnvelope: JSON.stringify(envelope) }) ?? row;
      const record = toGunRecord({ id: row.id, senderId: row.senderId, recipientId,
        ...envelope, timestamp: row.timestamp, seq: row.seq });
      chatTrace('tx', `id=${sid(row.id)} to=${sid(recipientId)} attempt=${attempts} bytes=${JSON.stringify(envelope).length} (auth=${envelope.auth?.length ?? 0} epoch=${envelope.epoch?.length ?? 0} ct=${envelope.ct.length}) ${this.ws?.readyState === WebSocket.OPEN ? (this.wsRegistered ? 'ws-ok' : 'ws-unregistered(Gun only)') : 'ws-down(Gun only)'}`);
      this.pushLiveFrame(recipientId, row.id, envelope, row.timestamp);
      // Gun is the offline/persistence fallback only. Never make the status update (or the
      // next outbox row) wait up to 8s for a Gun ack that the live WS path doesn't need.
      void gunPut(this.roomNode(row.roomId).get(row.id), record).then(ack => {
        if (ack.ok) this.indexRoom(row.roomId, this.userId, recipientId);
      });
      error = 'Sent; awaiting recipient receipt';
    } catch (e) {
      if (e instanceof DMIdentityError) this.onIdentityState?.({userId:recipientId,state:e.state});
      error = e instanceof Error ? e.message : 'Delivery failed';
      chatTrace('tx-FAILED', `id=${sid(row.id)} to=${sid(recipientId)} attempt=${attempts} error="${error}"`);
    }
    lastTryAt.set(row.id, Date.now());
    // Neither local Gun ACK nor relay forwarding establishes recipient delivery.
    return await StorageService.patchDMDelivery(row.id, {
      syncStatus: row.syncStatus === 'published' ? 'published' : 'pending', syncAttempts: attempts, error,
    }) ?? row;
  }

  private async processAccepted(row: StoredChatMessage): Promise<void> {
    if (row.control === 'delivery-receipt-v1') {
      let receipt: { id: string; digest: string };
      try { receipt = JSON.parse(row.text.slice(RECEIPT_PREFIX.length)); } catch { return; }
      const outgoing = await StorageService.getChatMessage(receipt.id);
      if (!outgoing?.outgoing || outgoing.senderId !== this.userId || outgoing.recipientId !== row.senderId
        || !outgoing.encryptedEnvelope || outgoing.deliveryEvidence) return;
      const digest = await envelopeDigest(outgoing.id, this.userId, row.senderId, JSON.parse(outgoing.encryptedEnvelope));
      if (digest !== receipt.digest) return;
      await StorageService.patchDMDelivery(outgoing.id, {
        syncStatus: 'confirmed', error: undefined,
        deliveryEvidence: { kind: 'peer-receipt-v1', peer: row.senderId, digest },
      });
      this.fanOut('onDelivered', { messageId: outgoing.id, recipientId: row.senderId });
      chatTrace('receipt-confirmed', `id=${sid(outgoing.id)}`);
      this.fanOut('onMessageStatus', { id: outgoing.id, status: 'confirmed' });
      return;
    }
    if (row.outgoing || !row.encryptedEnvelope) return;
    const digest = await envelopeDigest(row.id, row.senderId, this.userId, JSON.parse(row.encryptedEnvelope));
    const id = `dm-receipt-v1:${digest}`;
    let receipt = await StorageService.getChatMessage(id);
    if (!receipt) {
      receipt = { id, roomId: row.roomId, kind: 'dm', senderId: this.userId, recipientId: row.senderId,
        text: RECEIPT_PREFIX + JSON.stringify({ id: row.id, digest }), control: 'delivery-receipt-v1',
        timestamp: row.timestamp, seq: 0, outgoing: true, syncStatus: 'pending', syncAttempts: 0 };
      await this.storeRow(receipt);
    }
    await this.deliver(receipt);
  }

  /**
   * Push a chat-message frame via the relay WS.
   * This is the fast path — recipient's handleWsMessage fires onMessage immediately.
   * Gun write above is the persistence/fallback path.
   */
  private pushLiveFrame(
    recipientId: string, messageId: string,
    envelope: SignalEnvelope, timestamp: number,
  ): void {
    const frame = JSON.stringify({
      type: 'chat-message', recipientId, messageId,
      from: this.userId,
      v:    envelope.v,
      // Signal envelope fields
      auth:  envelope.auth,
      epoch: envelope.epoch,
      eph:   envelope.eph,
      opkId: envelope.opkId,  // OPK pool id — must be forwarded so receiver can consumeOPK()
      dh:    envelope.dh,
      n:     envelope.n,
      pn:    envelope.pn,
      ct:    envelope.ct,
      timestamp,
    });
    // Try dedicated chat WS first, then Gun's own WS as fallback
    // Before 'registered' the relay rejects chat frames (AUTH_REQUIRED); the outbox flush that
    // runs on 'registered' re-sends them immediately, so skip the doomed send here.
    if (this.ws?.readyState === WebSocket.OPEN && this.wsRegistered) {
      try { this.ws.send(frame); return; } catch { }
    }
    const gunWire = getGunWire(GunService.getGun(), true);
    if (gunWire?.readyState === WebSocket.OPEN) {
      try { gunWire.send(frame); } catch { }
    }
  }

  // ── Outbox ────────────────────────────────────────────────────────────────

  async flushOutbox(force = false): Promise<void> {
    await this.retryPendingReceives().catch(()=>{});
    if (!this.ready) return;
    if (flushInFlight.has(this.userId)) { if (force) flushQueued.add(this.userId); return; }
    flushInFlight.add(this.userId);
    try {
      const all  = await StorageService.getAllChatMessages();
      for (const receipt of all.filter(r => !r.outgoing && r.recipientId === this.userId && r.control))
        await this.processAccepted(receipt);
      const now  = Date.now();
      // Messages we've stopped retrying (attempts spent or past the outbox TTL) and that never got
      // a peer receipt used to show the pending mark forever (e.g. a month-old message). Mark them
      // 'failed' so the UI says so. A late peer receipt still upgrades them to 'confirmed'.
      for (const r of all) {
        if (r.kind !== 'dm' || !r.outgoing || r.control || r.senderId !== this.userId) continue;
        if (r.deliveryEvidence || r.syncStatus === 'confirmed' || r.syncStatus === 'failed') continue;
        if (r.syncAttempts >= MAX_SEND_ATTEMPTS || now - r.timestamp >= OUTBOX_TTL_MS) {
          const p = await StorageService.patchDMDelivery(r.id, { syncStatus: 'failed', error: 'Not confirmed by recipient' }).catch(() => undefined);
          if (p) this.fanOut('onMessageStatus', { id: p.id, status: p.syncStatus, error: p.error });
        }
      }
      const pending = all.filter(r =>
        r.kind === 'dm' && r.outgoing && r.senderId === this.userId
        && r.syncStatus !== 'confirmed' && r.syncStatus !== 'failed'
        && r.syncAttempts < MAX_SEND_ATTEMPTS
        && now - r.timestamp < OUTBOX_TTL_MS
        && (force || resendDue(r.syncAttempts, lastTryAt.get(r.id), now)));
      for (const row of pending) {
        const result = await this.deliver(row);
        this.fanOut('onMessageStatus', { id: result.id, status: result.syncStatus, error: result.error });
      }
    } catch (e) { console.warn('[ChatService] outbox flush failed:', e); }
    finally {
      flushInFlight.delete(this.userId);
      if (flushQueued.delete(this.userId) && !this.shuttingDown) void this.flushOutbox(true);
    }
  }

  private startOutboxLoop(): void {
    if (this.flushTimer !== null || typeof window === 'undefined') return;
    const tick = () => {
      if (this.shuttingDown) return;
      void this.flushOutbox()
        .then(() => {
          this.flushCount++;
          if (this.flushCount % PRUNE_EVERY_N_FLUSHES === 0)
            return StorageService.pruneChatMessages().then(() => undefined);
        })
        .catch(() => {})
        .finally(() => {
          if (!this.shuttingDown)
            this.flushTimer = window.setTimeout(tick, FLUSH_INTERVAL_MS);
        });
    };
    this.flushTimer = window.setTimeout(tick, 5_000);
    // A network change often leaves the old socket "open" but dead: rebuild it, then flush.
    this.onlineHandler = () => { this.forceReconnect(); void this.flushOutbox(true); };
    window.addEventListener('online', this.onlineHandler);
  }

  // ── Connection state ──────────────────────────────────────────────────────

  private computeConnected(): boolean {
    if (!this.ready) return false;
    if (this.ws?.readyState === WebSocket.OPEN) return true;
    const wire = getGunWire(GunService.getGun());
    if (wire?.readyState === WebSocket.OPEN) return true;
    try { return GunService.getPeerStats().isConnected; } catch { return false; }
  }

  private refreshConnected(): void {
    const next = this.computeConnected();
    if (next === this.connected) return;
    this.connected = next;
    this.onConnectionChange?.(next);
    if (next) void this.flushOutbox(true);
  }

  private startConnectionTracking(): void {
    if (typeof window === 'undefined') return;
    this.refreshConnected();
    if (!this.connectionPoll)
      this.connectionPoll = window.setInterval(() => this.refreshConnected(), CONNECTION_POLL_MS);
    if (!this.offGunReconnect) {
      this.offGunReconnect = GunService.onReconnect(() => {
        if (this.shuttingDown) return;
        this.reattachRooms();
        this.refreshConnected();
        void this.flushOutbox();
        setTimeout(() => this.registerPresenceOnRelay(), 500);
      });
    }
    setTimeout(() => this.registerPresenceOnRelay(), 1_000);
  }

  private reattachRooms(): void {
    const rooms = [...this.watchedRooms.entries()];
    for (const [roomId] of rooms) {
      this.roomUnsubscribers.get(roomId)?.();
      this.typingUnsubscribers.get(roomId)?.();
      this.readReceiptUnsubs.get(roomId)?.();
    }
    for (const [roomId, recipientId] of rooms) {
      this.subscribeToRoomMessages(roomId);
      this.subscribeToTyping(roomId, recipientId);
      this.subscribeToReadReceipts(roomId, recipientId);
    }
  }

  // ── Presence ──────────────────────────────────────────────────────────────

  private writePresence(online: boolean): void {
    const ts = Date.now();
    try {
      GunService.getGun().get('chat-presence').get(this.userId)
        .put({ online, ts, peerId: this.peerId });
    } catch { }
    if (online) this.registerPresenceOnRelay();
  }

  // ── Bundle publish ────────────────────────────────────────────────────────
  // Called from the 'registered' WS handler so the relay's liveClient
  // ownership check finds our active session.  Using sessionStorage to avoid
  // re-posting the exact same bundle bytes on every reconnect (hot-reload,
  // tab focus, etc.) — clears when the tab closes so a fresh session always
  // publishes at least once.
  private async publishBundleToRelay(): Promise<void> {
    if (!this.myBundle) return;
    const bundleStr = JSON.stringify(this.myBundle.bundle);
    const pubKey    = 'bundle-pub:' + this.userId;
    try {
      if (sessionStorage.getItem(pubKey) === bundleStr) return;
    } catch { /* private-browsing may block sessionStorage */ }

    for (const delay of [0, 3_000, 10_000, 30_000]) {
      if (delay) await new Promise(r => setTimeout(r, delay));
      if (this.shuttingDown) return;
      try {
        const res = await fetch(`${chatRelayBase()}/api/signal-bundle`, {
          method:  'POST',
          headers: { 'Content-Type': 'application/json' },
          body:    JSON.stringify({ userId: this.userId, ...this.myBundle!.bundle }),
        });
        if (res.ok) {
          try { sessionStorage.setItem(pubKey, bundleStr); } catch { }
          return;
        }
        // Retry on 429 (rate-limited) or 503 (relay hasn't seen our WS session yet).
        // Any other status (400 missing spkSig, 403 auth mismatch, 500 DB) is a
        // hard failure — log and stop retrying.
        if (res.status !== 429 && res.status !== 503) {
          console.warn(`[ChatService] Bundle publish failed (${res.status}) — not retrying`);
          return;
        }
        // 429: fall through to next delay
      } catch { /* network error — retry */ }
    }
    console.warn('[ChatService] Bundle publish failed after all retries');
  }

  // ── Visibility tracking ───────────────────────────────────────────────────
  // On mobile browsers (and Capacitor) the document can be hidden even while
  // the chat view is in the foreground (app backgrounded briefly).  When it
  // comes back to the foreground we must re-send any pending read receipts so
  // the sender's double-tick updates without needing a new incoming message.

  private startVisibilityTracking(): void {
    if (typeof document === 'undefined' || this._visibilityHandler) return;
    this._visibilityHandler = () => {
      if (document.visibilityState !== 'visible') return;
      // Re-send markAsRead only for rooms that actually have unread messages.
      // Sending unconditionally causes spurious double-ticks on the other side
      // even when they haven't received anything yet.
      for (const [roomId, recipientId] of this.watchedRooms.entries()) {
        void this.hasUnreadMessages(roomId).then(has => {
          if (has) this.markAsRead(recipientId);
        });
      }
    };
    document.addEventListener('visibilitychange', this._visibilityHandler);
  }

  private stopVisibilityTracking(): void {
    if (this._visibilityHandler) {
      document.removeEventListener('visibilitychange', this._visibilityHandler);
      this._visibilityHandler = null;
    }
  }

  private startPresence(): void {
    if (this.presenceTimer !== null || typeof window === 'undefined') return;
    this.writePresence(true);
    this.presenceTimer = window.setInterval(() => {
      if (!document.hidden) this.writePresence(true);
    }, PRESENCE_HB_MS);

    let visTimer: number | null = null;
    this.presenceVisibilityHandler = () => {
      if (document.hidden) {
        if (this._offlineSuppressed) return;
        visTimer = window.setTimeout(() => {
          visTimer = null;
          if (!this._offlineSuppressed) this.writePresence(false);
        }, 2_000);
      } else {
        if (visTimer !== null) { clearTimeout(visTimer); visTimer = null; }
        this.writePresence(true);
      }
    };
    this.presenceOfflineHandler = () => {
      if (visTimer !== null) { clearTimeout(visTimer); visTimer = null; }
      this.writePresence(false);
    };
    window.addEventListener('visibilitychange', this.presenceVisibilityHandler);
    window.addEventListener('beforeunload',     this.presenceOfflineHandler);
    window.addEventListener('pagehide',         this.presenceOfflineHandler);
  }

  private stopPresence(): void {
    if (this.presenceTimer) { clearInterval(this.presenceTimer); this.presenceTimer = null; }
    if (this.presenceVisibilityHandler) {
      window.removeEventListener('visibilitychange', this.presenceVisibilityHandler);
      this.presenceVisibilityHandler = null;
    }
    if (this.presenceOfflineHandler) {
      window.removeEventListener('beforeunload', this.presenceOfflineHandler);
      window.removeEventListener('pagehide',     this.presenceOfflineHandler);
      this.presenceOfflineHandler = null;
    }
    this.writePresence(false);
    for (const off of this.presenceSubs.values()) try { off(); } catch { }
    this.presenceSubs.clear();
  }

  watchPeerPresence(peerId: string): void {
    if (this.presenceSubs.has(peerId)) return;
    let lastOnline: boolean | null = null;
    let lastTs           = 0;
    let _offlineDebounce: number | null = null;

    const emit = (online: boolean, ts: number) => {
      lastTs = Math.max(lastTs, ts);
      const effective = online && (Date.now() - lastTs) < PRESENCE_STALE_MS;
      if (effective !== lastOnline) {
        if (!effective && lastOnline) {
          // Debounce going offline 8s to ignore brief network blips
          if (!_offlineDebounce) {
            _offlineDebounce = window.setTimeout(() => {
              _offlineDebounce = null; lastOnline = false;
              this.onPeerPresence?.({ userId: peerId, online: false, ts: lastTs });
            }, 8_000);
          }
        } else {
          if (_offlineDebounce) { clearTimeout(_offlineDebounce); _offlineDebounce = null; }
          lastOnline = effective;
          this.onPeerPresence?.({ userId: peerId, online: effective, ts: lastTs });
        }
      }
    };

    // Layer 1: Gun .on()
    const presNode = GunService.getGun().get('chat-presence').get(peerId);
    const chain = presNode.on((s: any) => {
      if (!s || typeof s.ts !== 'number') { emit(false, 0); return; }
      emit(!!s.online, s.ts);
    });

    // Layer 2: immediate once read
    void gunOnce<any>(presNode, 1_500).then(s => {
      if (s && typeof s.ts === 'number') emit(!!s.online, s.ts);
    }).catch(() => {});

    // Layer 3: relay ping poll — authoritative, beats Gun eviction
    const pingPoll = window.setInterval(async () => {
      if (!this.presenceSubs.has(peerId)) return;
      try {
        const online = await this.relayPing(peerId);
        if (online !== lastOnline) emit(online, Date.now());
      } catch { }
    }, PRESENCE_POLL_MS);

    // Layer 4: stale check
    const staleCheck = window.setInterval(() => {
      if (!this.presenceSubs.has(peerId)) return;
      if (lastTs > 0 && lastOnline && (Date.now() - lastTs) >= PRESENCE_STALE_MS)
        emit(false, lastTs);
    }, 10_000);

    this.presenceSubs.set(peerId, () => {
      clearInterval(pingPoll); clearInterval(staleCheck);
      try { chain?.off?.(); } catch { }
      this.presenceSubs.delete(peerId);
    });
  }

  unwatchPeerPresence(peerId: string) { this.presenceSubs.get(peerId)?.(); }

  /** Set once the main relay has failed to answer ping-peer twice in a row (older/stricter relay). */
  private wsPingUnsupported = false;
  private wsPingMisses      = 0;

  private pingOver(wire: WebSocket, peerId: string, timeoutMs: number): Promise<boolean> {
    return new Promise((resolve, reject) => {
      const id    = `pp-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
      const timer = setTimeout(() => {
        wire.removeEventListener('message', handler);
        reject(new Error('timeout'));
      }, timeoutMs);
      const handler = (e: MessageEvent) => {
        try {
          const d = JSON.parse(e.data);
          if (d?.type === 'pong-peer' && d.id === id) {
            clearTimeout(timer);
            wire.removeEventListener('message', handler);
            resolve(d.online === true);
          }
        } catch { }
      };
      wire.addEventListener('message', handler);
      try { wire.send(JSON.stringify({ type: 'ping-peer', peerId, id })); }
      catch (e) { clearTimeout(timer); wire.removeEventListener('message', handler); reject(e as Error); }
    });
  }

  /**
   * Presence ping. The main relay owns the live socket table so it is authoritative; try it first.
   * If it doesn't answer (older relay, or a validator that doesn't know the frame) fall back to
   * OUR Gun relay's own ping-peer handler. Never a third-party public Gun peer.
   */
  private async relayPing(peerId: string): Promise<boolean> {
    if (!this.wsPingUnsupported && this.ws?.readyState === WebSocket.OPEN && this.wsRegistered) {
      try {
        const online = await this.pingOver(this.ws, peerId, 3_000);
        this.wsPingMisses = 0;
        return online;
      } catch {
        if (++this.wsPingMisses >= 2) this.wsPingUnsupported = true;
      }
    }
    const wire = getGunWire(GunService.getGun(), true);
    if (!wire || wire.readyState !== WebSocket.OPEN) throw new Error('no wire');
    return this.pingOver(wire, peerId, PRESENCE_PING_MS);
  }

  async isPeerOnline(peerId: string, opts: { skipRelayPing?: boolean } = {}): Promise<boolean> {
    try {
      const s = await gunOnce<any>(GunService.getGun().get('chat-presence').get(peerId), 1_500);
      if (s?.online && typeof s.ts === 'number' && (Date.now() - s.ts) < PRESENCE_STALE_MS) {
        if (opts.skipRelayPing) return true;
      }
    } catch { }
    try { return await this.relayPing(peerId); } catch { return false; }
  }

  registerPresenceOnRelay(): void {
    const frame = JSON.stringify({ type: 'register-presence', userId: this.userId });
    const wire = getGunWire(GunService.getGun(), true);
    if (wire?.readyState === WebSocket.OPEN) { try { wire.send(frame); } catch { } }
    if (this.ws?.readyState === WebSocket.OPEN) { try { this.ws.send(frame); } catch { } }
  }

  // ── Dedicated relay WebSocket ─────────────────────────────────────────────

  private connect(): void {
    if (!this.wsUrl || this.shuttingDown) return;
    try { this.ws = new WebSocket(this.wsUrl); } catch { return; }
    this.wsRegistered = false; // reset — must wait for 'registered' ack again

    this.ws.onopen = () => {
      chatTrace('ws-open', `peer=${sid(this.peerId)}`);
      this.wsPingUnsupported = false; this.wsPingMisses = 0;
      this.lastRx = Date.now();
      this.startHeartbeat();
      this.ws?.send(JSON.stringify({ type: 'register', peerId: this.peerId, userId: this.userId }));
      this.registerPresenceOnRelay();
      this.refreshConnected();
    };

    this.ws.onmessage = async (e) => {
      this.lastRx = Date.now();
      try { await this.handleWsMessage(JSON.parse(e.data)); } catch { }
    };

    this.ws.onerror = () => {};

    this.ws.onclose = () => {
      chatTrace('ws-close');
      this.stopHeartbeat();
      this.wsRegistered = false;
      // Re-queue all watched recipients as pending reads so the next 'registered'
      // ack (or the onConnectionChange flush) will re-send receipts that may have
      // been in-flight when the socket dropped.
      for (const recipientId of this.watchedRooms.values()) {
        this.pendingReadRecipients.add(recipientId);
      }
      this.refreshConnected();
      if (!this.shuttingDown)
        this.reconnectTimer = window.setTimeout(() => this.connect(), 2_000);
    };
  }

  /**
   * App-level heartbeat. Browsers/WebViews don't surface protocol pings and a mobile network
   * switch leaves a socket readyState===OPEN for a minute or more while nothing flows. Ping
   * every 10s; if the relay has said nothing for 30s, tear the socket down and reconnect now.
   */
  private startHeartbeat(): void {
    this.stopHeartbeat();
    this.hbTimer = window.setInterval(() => {
      const ws = this.ws;
      if (!ws || ws.readyState !== WebSocket.OPEN) return;
      if (Date.now() - this.lastRx > 30_000) { this.forceReconnect(); return; }
      try { ws.send('{"type":"ping"}'); } catch { }
    }, 10_000);
  }

  private stopHeartbeat(): void {
    if (this.hbTimer) { clearInterval(this.hbTimer); this.hbTimer = null; }
  }

  /** Drop the current socket without waiting for a (possibly never-arriving) close event. */
  private forceReconnect(): void {
    if (this.shuttingDown || !this.wsUrl) return;
    this.stopHeartbeat();
    if (this.reconnectTimer) { clearTimeout(this.reconnectTimer); this.reconnectTimer = null; }
    const old = this.ws;
    if (old) {
      old.onopen = old.onmessage = old.onerror = old.onclose = null;
      try { old.close(); } catch { }
    }
    this.ws = null;
    this.wsRegistered = false;
    for (const recipientId of this.watchedRooms.values()) this.pendingReadRecipients.add(recipientId);
    this.refreshConnected();
    this.connect();
  }

  private lastRelayErr = new Map<string, number>();

  /**
   * Handle incoming WS frames.
   * 'chat-message' is the PRIMARY real-time delivery path (fast, no Gun latency).
   */
  private async handleWsMessage(data: any): Promise<void> {
    switch (data?.type) {
      case 'registered': {
        // Relay confirmed our register frame is fully processed — safe to send chat-read now
        this.wsRegistered = true;
        chatTrace('ws-registered');

        // Publish our Signal bundle to the relay's MySQL now that our WS session
        // is confirmed live. The liveClient ownership check in routes.js looks up
        // clients.get(peerId) — that entry exists from the moment 'register' was
        // processed, so this POST will pass. We intentionally didn't publish in
        // init() because the WS wasn't open yet and the check would reject us.
        void this.publishBundleToRelay();

        // Ensure we have a healthy OPK pool on the relay.
        // Also runs after any new X3DH session (relay consumed one OPK).
        void this.ensureOPKPool();

        // Immediately flush the outbox — any messages that failed to send because
        // the bundle wasn't published yet (the common case on first load) will be
        // retried right now rather than waiting up to FLUSH_INTERVAL_MS.
        void this.flushOutbox(true);

        // Flush explicitly pending reads first
        for (const recipientId of this.pendingReadRecipients) {
          this.pendingReadRecipients.delete(recipientId);
          this._doMarkAsRead(recipientId);
        }
        // Re-send for watched rooms that have actual unread messages — handles the case
        // where a 'chat-message' triggered markAsRead just before 'registered' arrived,
        // wsRegistered was false so it was queued, then the fallback timer drained it.
        // Only send if there are genuinely unread messages to avoid spurious double-ticks.
        for (const [roomId, recipientId] of this.watchedRooms.entries()) {
          if (!this.pendingReadRecipients.has(recipientId)) {
            void this.hasUnreadMessages(roomId).then(has => {
              if (has) this._doMarkAsRead(recipientId);
            });
          }
        }
        break;
      }

      case 'pow-required':
        // Sent by the relay instead of processing a frame; used to be ignored without a trace.
        chatTrace('relay-pow-required', String(data.reason ?? ''));
        console.warn('[ChatService] relay asked for proof-of-work and dropped a frame:', data.reason);
        break;

      case 'error': {
        // These were silently swallowed before, which hid relay-side rejections of chat frames.
        const code = String(data.code ?? 'UNKNOWN');
        const nowTs = Date.now();
        if (nowTs - (this.lastRelayErr.get(code) ?? 0) > 30_000) {
          this.lastRelayErr.set(code, nowTs);
          console.warn(`[ChatService] relay WS error ${code}: ${data.reason ?? ''}`);
          chatTrace('relay-error', `${code} ${data.reason ?? ''}`);
        }
        break;
      }

      case 'chat-message': {
        const messageId = typeof data.messageId === 'string' ? data.messageId : null;
        if (!messageId) return;
        chatTrace('ws-rx', `id=${sid(messageId)} from=${sid(data.from)}`);

        const v       = Number(data.v) || 1;
        const roomId  = this.getRoomId(this.userId, data.from);

        let raw: any;
        if (v === SIGNAL_WIRE_VERSION) {
          // v3: reconstruct the envelope shape mergeRemote expects
          raw = {
            id:          messageId,
            v,
            senderId:    data.from,
            recipientId: this.userId,
            auth:        data.auth,
            epoch:       data.epoch,
            eph:         data.eph,
            opkId:       data.opkId,   // needed for OPK consumption in decrypt()
            dh:          data.dh,
            n:           data.n,
            pn:          data.pn,
            ct:          data.ct,
            timestamp:   data.timestamp,
          };
        } else {
          // v1/v2 not supported: pass minimal raw so mergeRemote tombstones it
          raw = { id: messageId, v, senderId: data.from, recipientId: this.userId, timestamp: data.timestamp };
        }

        try {
          const row = await this.mergeRemote(raw, roomId);
          if (row && row.text && !row.control) {
            seenIds(this.userId).add(messageId);
            this.fanOut('onMessage', await toChatMessage(row));
          }
        } catch (e) {
          // Rejected input retains the authenticated session and epoch history.
          // A resend requests the original envelope; no replacement authority is inferred.
          const failedId = messageId;
          const failedFrom = data.from;
          console.warn('[ChatService] Decrypt failed for WS message', failedId, '— scheduling resend request');
          setTimeout(() => {
            if (this.ws?.readyState === WebSocket.OPEN && failedId && failedFrom) {
              this.ws.send(JSON.stringify({ type: 'chat-resend-request', messageId: failedId, from: failedFrom }));
            }
          }, 2_000);
        }
        break;
      }

      case 'chat-typing':
        this.onTyping?.({ from: data.from, isTyping: !!data.isTyping });
        break;

      case 'rtc-signal':
        if (data.from && data.payload) this.onRtcSignal?.({ from: data.from, payload: data.payload });
        break;

      case 'chat-delivered': {
        // The relay's ack means only "stored and will be forwarded". It is NOT proof the recipient
        // has it (that stays the authenticated peer receipt), so it maps to 'published' (one tick),
        // never 'confirmed'. It also proves the relay accepted the frame, which is the easiest way
        // to tell a rejected/dropped live path (stuck on the pending mark) from a slow recipient.
        const id = typeof data.messageId === 'string' ? data.messageId : null;
        chatTrace('relay-ack', `id=${sid(id)}`);
        if (id) void this.markRelayAccepted(id, typeof data.recipientId === 'string' ? data.recipientId : '');
        break;
      }

      case 'chat-read-receipt':
        // Unauthenticated relay metadata is not a peer read receipt.
        break;

      case 'chat-start':
      case 'chat-invite':
        // Discovery/control frames carry no authenticated session replacement authority.
        break;

      case 'pong-peer': break;
    }
  }

  private async markRelayAccepted(id: string, recipientId: string): Promise<void> {
    try {
      const row = await StorageService.getChatMessage(id);
      if (!row || !row.outgoing || row.senderId !== this.userId || row.control) return;
      if (recipientId && row.recipientId !== recipientId) return;
      if (row.deliveryEvidence || row.syncStatus === 'confirmed' || row.syncStatus === 'published') return;
      const p = await StorageService.patchDMDelivery(id, { syncStatus: 'published', error: undefined });
      if (p) this.fanOut('onMessageStatus', { id, status: p.syncStatus });
    } catch { /* best-effort */ }
  }

  // ── Public API ────────────────────────────────────────────────────────────

  async startChat(recipient: RecipientInfo): Promise<void> {
    const roomId = this.getRoomId(this.userId, recipient.userId);
    this.watchedRooms.set(roomId, recipient.userId);

    // Seed seenIds from IDB BEFORE subscribing to Gun so that Gun's .map().on()
    // re-deliveries of messages already in IDB are deduplicated on the first
    // callback, not just after the second one hits the Set.  Without this, a
    // page refresh empties the module-level seenIds map; the WS offline-replay
    // arrives first (correct), seenIds is seeded, but Gun fires for the same
    // node milliseconds later and slips past the check, producing a duplicate
    // row in the message list.
    try {
      const existingRows = await StorageService.getChatMessagesByRoom(roomId);
      const seen = seenIds(this.userId);
      for (const r of existingRows) if (r.id) seen.add(r.id);
    } catch { /* best-effort — Gun subscription still happens */ }

    this.subscribeToRoomMessages(roomId);
    this.subscribeToTyping(roomId, recipient.userId);
    this.subscribeToReadReceipts(roomId, recipient.userId);
    this.watchPeerPresence(recipient.userId);

    // Pre-fetch their Signal bundle so first send is instant
    void this.getTheirBundle(recipient.userId);

    if (this.ws?.readyState === WebSocket.OPEN)
      this.ws.send(JSON.stringify({ type: 'chat-start', recipientId: recipient.userId }));
  }

  static readonly MAX_FILE_BYTES        = 100 * 1024 * 1024; // 100 MB — relay upload

  async sendFile(recipientId: string, file: File): Promise<ChatMessage> {
    if (file.size > ChatService.MAX_FILE_BYTES)
      throw new Error('File too large (max 100 MB).');

    const media = await encryptAndUpload(file, this.userId);
    return this.sendMessage(recipientId, JSON.stringify({ _file: true, _encryptedMedia: 1, media }));
  }

  sendTyping(recipientId: string, isTyping: boolean): void {
    const roomId = this.getRoomId(this.userId, recipientId);
    void gunPut(GunService.getGun().get('chat-presence').get(roomId).get(this.userId), {
      from: this.userId, to: recipientId, isTyping, timestamp: Date.now(),
    });
    if (this.ws?.readyState === WebSocket.OPEN)
      this.ws.send(JSON.stringify({ type: 'chat-typing', recipientId, isTyping }));
  }

  sendRtcSignal(toUserId: string, payload: Record<string, any>): void {
    if (this.ws?.readyState === WebSocket.OPEN)
      this.ws.send(JSON.stringify({ type: 'rtc-signal', to: toUserId, payload }));
  }


  // Returns true if the room has any received (incoming) messages not yet read.
  // Used to guard markAsRead calls so we never send chat-read when there's nothing to ack.
  private async hasUnreadMessages(roomId: string): Promise<boolean> {
    try {
      const rows = await StorageService.getChatMessagesByRoom(roomId);
      return rows.some(r => !r.outgoing && !r.readAt);
    } catch { return false; }
  }

  private _markReadDebounce      = new Map<string, ReturnType<typeof setTimeout>>();

  markAsRead(recipientId: string): void {
    // Debounce rapid calls (e.g. onConnectionChange + initializeChat firing together)
    const existing = this._markReadDebounce.get(recipientId);
    if (existing) clearTimeout(existing);
    this._markReadDebounce.set(recipientId, setTimeout(() => {
      this._markReadDebounce.delete(recipientId);
      this._doMarkAsRead(recipientId);
    }, 80));
  }

  private _doMarkAsRead(recipientId: string): void {
    // If WS is already open (state=1) we're registered — send immediately.
    // Only queue if WS is still connecting (state=0).
    if (!this.wsRegistered && this.ws?.readyState !== WebSocket.OPEN) {
      this.pendingReadRecipients.add(recipientId);
      // Fallback: old relay may never send 'registered' ack.
      // IMPORTANT: do NOT set wsRegistered=true here — only the 'registered' ack
      // from the relay should flip that flag. Setting it here before the WS is open
      // causes _doMarkAsRead to run while the socket is still CONNECTING, sendFrame()
      // returns false, and the receipt is silently dropped with no further retry.
      setTimeout(() => {
        if (!this.pendingReadRecipients.has(recipientId)) return; // already handled by 'registered' ack
        this.pendingReadRecipients.delete(recipientId);
        if (this.ws?.readyState === WebSocket.OPEN) {
          // WS is open now — safe to send. Mark registered so the gate passes.
          this.wsRegistered = true;
          this._doMarkAsRead(recipientId);
        } else {
          // WS still not open — re-queue so onConnectionChange flushes it when ready.
          // Do NOT set wsRegistered; let the real 'registered' ack do that.
          this.pendingReadRecipients.add(recipientId);
        }
      }, 3000);
      return;
    }

    const roomId = this.getRoomId(this.userId, recipientId);
    const at     = Date.now();

    // Pure WS path — mirrors pushLiveFrame exactly.
    // No Gun involved: Gun read-receipt paths were unreliable and caused
    // the single-tick-stuck bug. WS is the only delivery mechanism.
    const sendFrame = () => {
      const frame = JSON.stringify({ type: 'chat-read', recipientId, at });
      if (this.ws?.readyState === WebSocket.OPEN) {
        try { this.ws.send(frame); return true; } catch {}
      }
      // Fallback: Gun's own WS connection (same relay, different socket)
      const gunWire = getGunWire(GunService.getGun());
      if (gunWire?.readyState === WebSocket.OPEN) {
        try { gunWire.send(frame); return true; } catch {}
      }
      return false;
    };

    if (!sendFrame()) {
      // WS not open — retry every 200ms up to 10 times (2s window).
      // After that, queue into pendingReadRecipients so the next 'registered' ack
      // or onConnectionChange flush picks it up rather than dropping it silently.
      let attempts = 0;
      const retry = setInterval(() => {
        if (this.shuttingDown) { clearInterval(retry); return; }
        if (sendFrame()) { clearInterval(retry); return; }
        if (++attempts >= 10) {
          clearInterval(retry);
          // Still not sent — park it so the next reconnect flushes it
          this.wsRegistered = false;
          this.pendingReadRecipients.add(recipientId);
        }
      }, 200);
    }

    // Patch local IDB so receiver's own history shows messages as read
    void (async () => {
      const rows = await StorageService.getChatMessagesByRoom(roomId);
      const unread = rows.filter(r => !r.outgoing && !r.readAt);
      if (unread.length)
        await StorageService.saveChatMessages(unread.map(r => ({ ...r, readAt: at })));
    })();
  }

  isConnected() { return this.connected; }
  isReady()     { return this.ready; }

  /**
   * Return this user's identity signing pub key and the cached bundle for a
   * peer. Used by ChatView to compute safety numbers for display.
   */
  getIdentityKeys(): { myIKSignPub: string } | null {
    if (!this.myBundle) return null;
    return { myIKSignPub: this.myBundle.bundle.ikSignPub };
  }

  async getTheirIKSignPub(peerId: string): Promise<string | null> {
    const bundle = await this.getTheirBundle(peerId);
    return bundle?.ikSignPub ?? null;
  }

  // ── OPK pool management ───────────────────────────────────────────────────
  // Called after init() to ensure the relay has a fresh batch of OPKs.
  // Also called periodically and after each new X3DH session is established
  // (the relay consumes one OPK per session; we replenish when running low).

  private async ensureOPKPool(): Promise<void> {
    if (!this.myBundle) return;
    const size = await getOPKPoolSize(this.userId);
    if (size <= OPK_POOL_LOW_WATER) await generateOPKBatch(OPK_POOL_SIZE-size,this.userId);
    this.myBundle = await getOrCreateAuthenticatedIdentityBundle(this.userId);
    await gunPut(GunService.getGun().get('users').get(this.userId),{signalBundle:JSON.stringify(this.myBundle.bundle)});
    await this.publishBundleToRelay();
  }

  disconnect(): void {
    this.shuttingDown = true;
    liveInstances.get(this.userId)?.delete(this);
    this.stopHeartbeat();
    if (this.reconnectTimer) { clearTimeout(this.reconnectTimer);  this.reconnectTimer = null; }
    if (this.connectionPoll) { clearInterval(this.connectionPoll); this.connectionPoll = null; }
    if (this.flushTimer)     { clearTimeout(this.flushTimer);      this.flushTimer = null; }
    if (this.onlineHandler)  { window.removeEventListener('online', this.onlineHandler); this.onlineHandler = null; }
    this.offGunReconnect?.(); this.offGunReconnect = null;
    if (this.ws) { try { this.ws.close(); } catch { } this.ws = null; }
    this.stopPresence();
    this.stopVisibilityTracking();
    for (const u of this.roomUnsubscribers.values())   u();
    for (const u of this.typingUnsubscribers.values()) u();
    for (const u of this.readReceiptUnsubs.values())   u();
    this.roomUnsubscribers.clear();
    this.typingUnsubscribers.clear();
    this.readReceiptUnsubs.clear();
    this.watchedRooms.clear();
    this.ready = false;
    if (this.connected) { this.connected = false; this.onConnectionChange?.(false); }
  }
}

export default ChatService;


















// src/services/userService.ts

import { GunService } from './gunService';
import { VoteTrackerService } from './voteTrackerService';
import { KeyService } from './keyService';
import { CryptoService } from './cryptoService';
import { StorageService } from './storageService';
import { parseIdentityTrust } from '@/utils/identityTrust';
import type { TrustLevel } from './trustService';

const PROFILE_META_KEY = 'user-profile-v2';

export interface UserProfile {
  id: string;                          // public key hex (durable identity)
  deviceId?: string;                   // legacy field, kept for migration compat
  username: string;
  customUsername?: string;
  trustLevel?: TrustLevel;            // kept from v1 for compat
  displayName: string;
  identityUsername?: string;
  identityIssuer?: string;
  identityTrustLevel?: 'trusted-issuer' | 'unverified';
  showRealName?: boolean;
  avatarIPFS?: string;
  avatarThumbnail?: string;
  bio: string;
  createdAt: number;
  karma: number;
  postCount: number;
  commentCount: number;
  publicKey: string;                   // Schnorr x-only public key (safe to share)
  // Integrity fields — present on Gun-written copies
  _sig?: string;
  _pub?: string;
  _hash?: string;
}

export interface UserStats {
  totalPosts: number;
  totalComments: number;
  totalUpvotes: number;
  totalDownvotes: number;
  karma: number;
  joinedCommunities: number;
}

// ── Signing helpers ───────────────────────────────────────────────────────────

function profilePayload(profile: UserProfile): Record<string, unknown> {
  // Strip previous integrity fields before re-signing, and Gun's internal
  // metadata field `_` (contains soul + state-vector) which Gun injects into
  // every node returned by .once()/.on(). If `_` leaks into the canonical
  // string, verification always fails because it wasn't present when signed.
  const { _sig, _pub, _hash, _, ...rest } = profile as any;
  return rest;
}

function stableStringify(obj: Record<string, unknown>): string {
  const keys = Object.keys(obj).sort();
  const pairs = keys.map(k => `${JSON.stringify(k)}:${JSON.stringify((obj as any)[k])}`);
  return `{${pairs.join(',')}}`;
}

async function signProfile(profile: UserProfile): Promise<UserProfile> {
  const privateKey = await KeyService.getPrivateKeyHex();
  const publicKey = await KeyService.getPublicKeyHex();
  const payload = profilePayload(profile);
  const canonical = stableStringify(payload as Record<string, unknown>);
  const hash = CryptoService.hash(canonical);
  const sig = CryptoService.sign(canonical, privateKey);
  return { ...profile, _sig: sig, _pub: publicKey, _hash: hash };
}

function verifyProfileSignature(profile: UserProfile): boolean {
  try {
    // Strip integrity fields AND Gun's `_` metadata field (soul + state-vector)
    // before rebuilding the canonical string. Gun injects `_` on every read-back
    // so it must be excluded or the hash never matches what was signed.
    const { _sig, _pub, _hash, _, ...rest } = profile as any;
    if (!_sig || !_pub || !_hash) return false;
    const canonical = stableStringify(rest as Record<string, unknown>);
    const expectedHash = CryptoService.hash(canonical);
    if (expectedHash !== _hash) return false;
    return CryptoService.verify(canonical, _sig, _pub);
  } catch {
    return false;
  }
}

// ── Service ───────────────────────────────────────────────────────────────────

export class UserService {
  private static currentUser: UserProfile | null = null;

  /**
   * Secondary reverse index: pubkey → publicKey pointer, stored under the
   * dedicated `user-pubkey-index` Gun root. Best-effort only (Gun has no
   * cross-node transactions), so `getUserByPubkey` falls back to a scan.
   * Written lazily whenever a profile is touched — no bulk backfill.
   */
  private static writePubkeyIndex(pubkey: string | undefined): void {
    if (!pubkey) return;
    try {
      const gun = GunService.getGun();
      // In v2, identity is keyed by publicKey, so the index entry just
      // confirms the key exists and timestamps the last touch.
      gun.get('user-pubkey-index').get(pubkey).put({ publicKey: pubkey, updatedAt: Date.now() });
    } catch {
      // Secondary index is best-effort; a failed write degrades to a scan, not a break.
    }
  }

  private static deriveIdentityFields(
    profileLike: Partial<UserProfile>,
  ): Pick<UserProfile, 'identityUsername' | 'identityIssuer' | 'identityTrustLevel'> {
    // Prefer the issuer-qualified identityUsername (e.g. `name@endless.sbs`):
    // customUsername holds the bare name, so deriving from it alone would
    // downgrade a verified claim to 'unverified'.
    const qualified = (profileLike.identityUsername || '').trim();
    const raw = parseIdentityTrust(qualified).hasIssuer
      ? qualified
      : (profileLike.customUsername || profileLike.username || '').trim();
    const trust = parseIdentityTrust(raw);
    // Never emit an explicit `undefined`: Gun rejects the whole node with
    // "Invalid data: undefined" when any field is undefined, which is how
    // profiles end up written without their signature fields.
    return {
      identityUsername: trust.identityUsername,
      identityTrustLevel: trust.trustLevel,
      ...(trust.issuer ? { identityIssuer: trust.issuer } : {}),
    } as Pick<UserProfile, 'identityUsername' | 'identityIssuer' | 'identityTrustLevel'>;
  }

  private static pendingCurrentUser: Promise<UserProfile> | null = null;

  /**
   * Resolve this device's own profile. Concurrent callers share one lookup, so a
   * first boot mints exactly one profile instead of one per caller.
   */
  static async getCurrentUser(forceRefresh = false): Promise<UserProfile> {
    if (this.currentUser && !forceRefresh) return this.currentUser;
    if (this.pendingCurrentUser) {
      // A forced refresh must not be satisfied by a lookup that started earlier.
      if (!forceRefresh) return this.pendingCurrentUser;
      return this.pendingCurrentUser.catch(() => null).then(() => this.getCurrentUser(true));
    }
    this.pendingCurrentUser = this.loadCurrentUser().finally(() => { this.pendingCurrentUser = null; });
    return this.pendingCurrentUser;
  }

  /**
   * Publish our profile to Gun without waiting for it. A Gun put's promise only
   * settles once a peer acks, so awaiting it on a slow or blocked relay hung
   * every caller (posting, commenting, creating spaces) forever. IndexedDB is the
   * source of truth for our own profile; Gun queues the write and syncs later.
   */
  private static publishProfile(gun: any, profile: UserProfile): void {
    try { gun.get('users').get(profile.publicKey).put(profile); } catch (err) {
      console.warn('[UserService] profile publish deferred:', err);
    }
  }

  private static async loadCurrentUser(): Promise<UserProfile> {

    // 1. Try IndexedDB first (source of truth for own profile)
    const stored = await StorageService.getMetadata(PROFILE_META_KEY).catch(() => null);
    if (stored && stored.id) {
      this.currentUser = stored as UserProfile;
      return this.currentUser;
    }

    const publicKey = await KeyService.getPublicKeyHex();
    const gun = GunService.getGun();
    const deviceId = await VoteTrackerService.getDeviceId();

    // 2 & 3 look up the network in parallel: a recovered profile by public key,
    // and a legacy deviceId-keyed one. First boot waits for the slower of the two.
    const legacyLookup = new Promise<any>((resolve) => {
      let done = false;
      gun.get('users').get(deviceId).once((data: any) => {
        if (!done) { done = true; resolve(data && data.id ? data : null); }
      });
      setTimeout(() => { if (!done) { done = true; resolve(null); } }, 2000);
    });

    // 2. Try fetching existing profile from Gun by public key (device recovery path)
    const gunProfile = await new Promise<any>((resolve) => {
      let done = false;
      gun.get('users').get(publicKey).once((data: any) => {
        if (!done) { done = true; resolve(data && data.id ? data : null); }
      });
      setTimeout(() => { if (!done) { done = true; resolve(null); } }, 3000);
    });

    if (gunProfile) {
      // Verify the signature before trusting the fetched profile
      if (!verifyProfileSignature(gunProfile)) {
        console.warn('[UserService] Gun profile signature invalid — ignoring and creating fresh');
      } else {
        const profile: UserProfile = {
          ...gunProfile,
          // Ensure derived fields are up to date
          ...this.deriveIdentityFields(gunProfile),
        };
        await StorageService.setMetadata(PROFILE_META_KEY, profile);
        this.currentUser = profile;
        this.writePubkeyIndex(profile.publicKey);
        return profile;
      }
    }

    // 3. Migration: check legacy deviceId-keyed node
    const legacyProfile = await legacyLookup;

    if (legacyProfile && legacyProfile.publicKey === publicKey) {
      // Migrate: re-key under publicKey and sign
      const migrated: UserProfile = {
        ...legacyProfile,
        id: publicKey,
        publicKey,
        ...this.deriveIdentityFields(legacyProfile),
      };
      const signed = await signProfile(migrated);
      await StorageService.setMetadata(PROFILE_META_KEY, signed);
      this.publishProfile(gun, signed);
      this.currentUser = signed;
      this.writePubkeyIndex(signed.publicKey);
      return signed;
    }

    // 4. First boot — create new profile keyed by public key
    const newProfile: UserProfile = {
      id: publicKey,
      deviceId,
      username: `user_${publicKey.substring(0, 8)}`,
      displayName: `User ${publicKey.substring(0, 8)}`,
      bio: '',
      createdAt: Date.now(),
      karma: 0,
      postCount: 0,
      commentCount: 0,
      publicKey,
      ...this.deriveIdentityFields({ username: `user_${publicKey.substring(0, 8)}` }),
    };

    const signed = await signProfile(newProfile);
    await StorageService.setMetadata(PROFILE_META_KEY, signed);
    this.publishProfile(gun, signed);
    this.currentUser = signed;
    this.writePubkeyIndex(signed.publicKey);
    return signed;
  }

  /**
   * Update own profile fields.
   * Signs the updated profile before writing to Gun so peers can verify ownership.
   */
  static async updateProfile(updates: Partial<UserProfile>): Promise<UserProfile> {
    const base = this.currentUser || await this.getCurrentUser();
    const merged: UserProfile = {
      ...base,
      ...updates,
      ...this.deriveIdentityFields({ ...base, ...updates }),
    };

    const signed = await signProfile(merged);

    // 1. Update in-memory cache immediately
    this.currentUser = signed;

    // 2. Persist to IndexedDB (source of truth)
    await StorageService.setMetadata(PROFILE_META_KEY, signed);

    // 3. Write to Gun async — keyed by publicKey, signed so peers can verify
    const gun = GunService.getGun();
    gun.get('users').get(signed.publicKey).put(signed);
    this.writePubkeyIndex(signed.publicKey);

    return signed;
  }

  // ── Other users ─────────────────────────────────────────────────────────────

  /**
   * Fetch another user's profile and verify their signature.
   * Returns null if the profile is missing or fails verification.
   */
  static async getUser(userId: string): Promise<UserProfile | null> {
    const gun = GunService.getGun();
    const profile = await new Promise<any>((resolve) => {
      let done = false;
      gun.get('users').get(userId).once((data: any) => {
        if (!done) { done = true; resolve(data && data.id ? data : null); }
      });
      setTimeout(() => { if (!done) { done = true; resolve(null); } }, 3000);
    });

    if (!profile) return null;

    // Reject profiles that fail signature verification
    if (!verifyProfileSignature(profile)) {
      console.warn(`[UserService] Profile for ${userId} failed signature verification`);
      return null;
    }

    // Ensure the publicKey in the profile matches the node key we fetched it from
    if (profile.publicKey && profile.publicKey !== userId && profile._pub !== userId) {
      console.warn(`[UserService] Profile publicKey mismatch for node ${userId}`);
      return null;
    }

    return this.enforceIdentityCertificate(profile as UserProfile);
  }

  /**
   * A profile's `trusted-issuer` badge is self-asserted (it is derived from the
   * username string), so only honour it when the claimed username carries an
   * issuer certificate that verifies against a registered issuer and binds the
   * name to this profile's public key. Otherwise downgrade the in-memory copy.
   */
  private static async enforceIdentityCertificate(profile: UserProfile): Promise<UserProfile> {
    if (profile.identityTrustLevel !== 'trusted-issuer') return profile;
    const qualified = (profile.identityUsername || '').trim();
    const at = qualified.lastIndexOf('@');
    const bare = (at > 0 ? qualified.slice(0, at) : (profile.customUsername || profile.username || '')).trim();
    const pubkey = profile.publicKey || profile._pub || profile.id;
    try {
      const { TrustService } = await import('./trustService');
      const trust = await TrustService.resolveTrust(bare);
      if (
        trust.level === 'verified'
        && trust.certificate?.userPubkey === pubkey
        && (!profile.identityIssuer || trust.certificate.issuerDomain === profile.identityIssuer.toLowerCase())
      ) {
        return profile;
      }
    } catch {
      // Fall through: an unverifiable claim is shown as unverified.
    }
    const { identityIssuer: _drop, ...rest } = profile;
    return { ...rest, identityUsername: bare, identityTrustLevel: 'unverified' };
  }

  /**
   * Resolve a profile by its Schnorr public key.
   *
   * In v2, the Gun node is already keyed by publicKey, so this is typically
   * equivalent to getUser(pubkey). The `user-pubkey-index` pointer is checked
   * first for forward-compat with any legacy deviceId-keyed nodes that were
   * migrated and left a pointer behind, then falls back to a direct lookup,
   * then to a full scan.
   */
  static async getUserByPubkey(pubkey: string): Promise<UserProfile | null> {
    if (!pubkey) return null;
    const gun = GunService.getGun();

    // Check the reverse index for a legacy deviceId pointer
    const pointer = await new Promise<{ deviceId?: string; publicKey?: string } | null>((resolve) => {
      let done = false;
      gun.get('user-pubkey-index').get(pubkey).once((data: any) => {
        if (!done) {
          done = true;
          resolve(data && (data.deviceId || data.publicKey) ? data : null);
        }
      });
      setTimeout(() => { if (!done) { done = true; resolve(null); } }, 3000);
    });

    // If the pointer carries a legacy deviceId, try that node first
    if (pointer?.deviceId && pointer.deviceId !== pubkey) {
      const profile = await this.getUser(pointer.deviceId);
      if (profile) return profile;
    }

    // Direct lookup — v2 nodes are keyed by publicKey
    const direct = await this.getUser(pubkey);
    if (direct) return direct;

    // Last resort: full scan
    return this.findUserByPubkeyScan(pubkey);
  }

  private static async findUserByPubkeyScan(pubkey: string): Promise<UserProfile | null> {
    const gun = GunService.getGun();
    return new Promise((resolve) => {
      let found: UserProfile | null = null;
      gun.get('users').map().once((user: any) => {
        if (found || !user || user._ || !user.id) return;
        if (user.publicKey === pubkey && verifyProfileSignature(user)) {
          found = user as UserProfile;
        }
      });
      setTimeout(() => resolve(found), 1000);
    });
  }

  static getDisplayUsername(profile: UserProfile): string {
    return profile.customUsername || profile.username;
  }

  // ── Counters ─────────────────────────────────────────────────────────────────

  static async incrementPostCount() {
    const user = this.currentUser || await this.getCurrentUser();
    await this.updateProfile({ postCount: (user.postCount || 0) + 1 });
  }

  static async incrementCommentCount() {
    const user = this.currentUser || await this.getCurrentUser();
    await this.updateProfile({ commentCount: (user.commentCount || 0) + 1 });
  }

  static async incrementKarma(authorId: string, points = 1) {
    const gun = GunService.getGun();
    const user = await this.getUser(authorId);
    if (user) {
      // Only the author can update their own karma (signing enforced on relay)
      if (this.currentUser && this.currentUser.publicKey === authorId) {
        await this.updateProfile({ karma: (this.currentUser.karma || 0) + points });
      } else {
        // For other users, write unsigned karma increment (relay enforces PoW rate limit)
        gun.get('users').get(authorId).get('karma').put((user.karma || 0) + points);
      }
    }
  }

  static async getUserStats(userId: string): Promise<UserStats> {
    const user = await this.getUser(userId);
    if (!user) return { totalPosts: 0, totalComments: 0, totalUpvotes: 0, totalDownvotes: 0, karma: 0, joinedCommunities: 0 };
    return {
      totalPosts: user.postCount || 0,
      totalComments: user.commentCount || 0,
      totalUpvotes: user.karma || 0,
      totalDownvotes: 0,
      karma: user.karma || 0,
      joinedCommunities: 0,
    };
  }

  static async searchUsers(query: string): Promise<UserProfile[]> {
    const gun = GunService.getGun();
    const users: UserProfile[] = [];
    return new Promise((resolve) => {
      gun.get('users').map().once((user: any) => {
        if (!user || user._ || !user.id) return;
        if (
          user.username?.includes(query) ||
          user.customUsername?.includes(query)
        ) {
          // Only include verified profiles
          if (verifyProfileSignature(user)) {
            users.push(user);
          }
        }
      });
      setTimeout(() => resolve(users), 1000);
    });
  }
}
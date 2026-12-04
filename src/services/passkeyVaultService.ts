// src/services/passkeyVaultService.ts
// Survive "Clear site data": back the identity key up to the user's OS passkey store.
//
// The private key lives in IndexedDB, which any cache/site-data wipe deletes. A passkey
// does not live in the browser profile's site storage: it sits in iCloud Keychain,
// Google Password Manager, Windows Hello or a hardware key. With the WebAuthn PRF
// extension the passkey yields two stable 32-byte secrets for this site:
//
//   first  → AES-GCM key that encrypts the identity private key
//   second → locator: the Gun soul the ciphertext is stored under
//
// The ciphertext goes to the Gun network (`<ns>/id-vault/<locator>`). It is useless
// without the passkey, and the locator cannot be found without it either. Restoring on
// a wiped browser (or another device the passkey syncs to) is: one biometric prompt,
// fetch, decrypt, import. Nothing secret ever leaves the device unencrypted, and no
// server learns which identity a vault belongs to.
import { bytesToHex, hexToBytes } from '@noble/hashes/utils';
import { GunService } from './gunService';
import { GUN_NAMESPACE } from '../utils/namespace';

const VAULT_VERSION = 1;
const AAD = new TextEncoder().encode('echo-id-vault-v1');
const SALT_ENC = new TextEncoder().encode('echo-id-vault/v1/encryption-key');
const SALT_LOC = new TextEncoder().encode('echo-id-vault/v1/locator');
const MARKER_KEY = 'interpoll_passkey_vault';
const FETCH_TIMEOUT_MS = 12_000;

export interface VaultRecord { v: number; iv: string; ct: string; at: number }
export interface VaultMarker { credentialId: string; locator: string; publicKey: string; at: number }
interface PrfSecrets { encKey: Uint8Array; locator: string; credentialId: string }

export class PasskeyUnsupportedError extends Error {}

const b64 = (b: Uint8Array) => btoa(String.fromCharCode(...b));
const unb64 = (s: string) => Uint8Array.from(atob(s), c => c.charCodeAt(0));
const bufToBytes = (b: ArrayBuffer | ArrayBufferView) =>
  b instanceof ArrayBuffer ? new Uint8Array(b) : new Uint8Array(b.buffer, b.byteOffset, b.byteLength);

export function vaultSoul(locator: string): string {
  return `${GUN_NAMESPACE}/id-vault/${locator}`;
}

/** Encrypt a 64-hex private key with a PRF-derived key. Pure; exported for tests. */
export async function sealKey(privateKeyHex: string, encKey: Uint8Array): Promise<VaultRecord> {
  if (!/^[0-9a-f]{64}$/i.test(privateKeyHex)) throw new Error('Invalid private key');
  const key = await crypto.subtle.importKey('raw', encKey as BufferSource, 'AES-GCM', false, ['encrypt']);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: AAD }, key, hexToBytes(privateKeyHex) as BufferSource);
  return { v: VAULT_VERSION, iv: b64(iv), ct: b64(new Uint8Array(ct)), at: Date.now() };
}

/** Decrypt a vault record back to the 64-hex private key. Throws on tamper / wrong passkey. */
export async function openKey(rec: VaultRecord, encKey: Uint8Array): Promise<string> {
  if (!rec || rec.v !== VAULT_VERSION || !rec.iv || !rec.ct) throw new Error('No valid backup found for this passkey.');
  const key = await crypto.subtle.importKey('raw', encKey as BufferSource, 'AES-GCM', false, ['decrypt']);
  const pt = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(rec.iv), additionalData: AAD }, key, unb64(rec.ct));
  return bytesToHex(new Uint8Array(pt));
}

export class PasskeyVaultService {
  static isSupported(): boolean {
    return typeof window !== 'undefined' && !!window.PublicKeyCredential && !!navigator.credentials && window.isSecureContext;
  }

  static getMarker(): VaultMarker | null {
    try { return JSON.parse(localStorage.getItem(MARKER_KEY) || 'null'); } catch { return null; }
  }

  /** Ask the browser not to evict our storage under pressure. Does not stop a manual wipe. */
  static async requestPersistentStorage(): Promise<boolean> {
    try { return !!(await navigator.storage?.persist?.()); } catch { return false; }
  }

  /** Create a passkey, encrypt the current identity with it, and publish the ciphertext. */
  static async backup(): Promise<VaultMarker> {
    if (!this.isSupported()) throw new PasskeyUnsupportedError('Passkeys are not available in this browser.');
    const { KeyService } = await import('./keyService');
    const pair = await KeyService.getKeyPair();

    const cred = (await navigator.credentials.create({
      publicKey: {
        challenge: crypto.getRandomValues(new Uint8Array(32)),
        rp: { name: 'Echo', id: location.hostname },
        user: {
          id: crypto.getRandomValues(new Uint8Array(16)),
          name: `echo-${pair.publicKey.slice(0, 8)}`,
          displayName: `Echo identity ${pair.publicKey.slice(0, 8)}`,
        },
        pubKeyCredParams: [{ type: 'public-key', alg: -7 }, { type: 'public-key', alg: -257 }],
        authenticatorSelection: { residentKey: 'required', requireResidentKey: true, userVerification: 'required' },
        timeout: 120_000,
        extensions: { prf: { eval: { first: SALT_ENC, second: SALT_LOC } } } as any,
      },
    })) as PublicKeyCredential | null;
    if (!cred) throw new Error('Passkey creation was cancelled.');

    const ext = cred.getClientExtensionResults() as any;
    if (ext?.prf?.enabled === false) {
      throw new PasskeyUnsupportedError('This passkey provider cannot derive encryption keys (no PRF). Use your recovery phrase instead.');
    }
    const credentialId = b64(bufToBytes(cred.rawId));
    // Some providers return PRF output at creation; others only on assertion.
    const secrets = this.toSecrets(ext?.prf?.results, credentialId) ?? (await this.assert([cred.rawId]));

    const record = await sealKey(pair.privateKey, secrets.encKey);
    // A relay ack means the ciphertext left this browser. Without one, a later wipe
    // would take the only copy with it, so refuse to report success.
    const acked = await Promise.race([
      GunService.put(vaultSoul(secrets.locator), record).then(() => true, () => false),
      new Promise<boolean>(r => setTimeout(() => r(false), FETCH_TIMEOUT_MS)),
    ]);
    if (!acked) throw new Error('No relay confirmed the backup. Check your connection and try again.');

    // Read it back so the user is never told "backed up" when nothing landed.
    const echoed = await this.fetchRecord(secrets.locator);
    if ((await openKey(echoed!, secrets.encKey).catch(() => '')) !== pair.privateKey) {
      throw new Error('Backup could not be confirmed on the network. Check your connection and try again.');
    }
    const marker: VaultMarker = { credentialId, locator: secrets.locator, publicKey: pair.publicKey, at: record.at };
    try { localStorage.setItem(MARKER_KEY, JSON.stringify(marker)); } catch { /* private mode */ }
    void this.requestPersistentStorage();
    return marker;
  }

  /** Discover a saved passkey, fetch its vault, decrypt, and import the identity. */
  static async restore(): Promise<{ publicKey: string }> {
    if (!this.isSupported()) throw new PasskeyUnsupportedError('Passkeys are not available in this browser.');
    const secrets = await this.assert();
    const rec = await this.fetchRecord(secrets.locator);
    if (!rec) throw new Error('Passkey found, but its backup is not reachable on the network yet. Try again in a moment.');
    const privateKey = await openKey(rec, secrets.encKey);
    const { IdentityRestoreService } = await import('./identityRestoreService');
    const out = await IdentityRestoreService.restoreFromPrivateKey(privateKey);
    const marker: VaultMarker = { credentialId: secrets.credentialId, locator: secrets.locator, publicKey: out.publicKey, at: rec.at };
    try { localStorage.setItem(MARKER_KEY, JSON.stringify(marker)); } catch { /* private mode */ }
    return out;
  }

  private static toSecrets(results: any, credentialId: string): PrfSecrets | null {
    if (!results?.first || !results?.second) return null;
    return { encKey: bufToBytes(results.first).slice(0, 32), locator: bytesToHex(bufToBytes(results.second)), credentialId };
  }

  private static async assert(allow?: BufferSource[]): Promise<PrfSecrets> {
    const a = (await navigator.credentials.get({
      publicKey: {
        challenge: crypto.getRandomValues(new Uint8Array(32)),
        rpId: location.hostname,
        userVerification: 'required',
        timeout: 120_000,
        allowCredentials: allow?.map(id => ({ type: 'public-key' as const, id })),
        extensions: { prf: { eval: { first: SALT_ENC, second: SALT_LOC } } } as any,
      },
    })) as PublicKeyCredential | null;
    if (!a) throw new Error('No passkey was selected.');
    const s = this.toSecrets((a.getClientExtensionResults() as any)?.prf?.results, b64(bufToBytes(a.rawId)));
    if (!s) throw new PasskeyUnsupportedError('This passkey provider does not support key derivation (PRF). Use your recovery phrase instead.');
    return s;
  }

  /** Wait for the vault node to arrive from any peer; Gun's first `once` is often empty. */
  private static fetchRecord(locator: string): Promise<VaultRecord | null> {
    return new Promise(resolve => {
      // Gun may call back synchronously inside subscribe(), so everything the
      // callback touches is declared before it is registered.
      let done = false;
      let off: () => void = () => {};
      const finish = (rec: VaultRecord | null) => {
        if (done) return;
        done = true; clearTimeout(timer); queueMicrotask(() => off()); resolve(rec);
      };
      const timer = setTimeout(() => finish(null), FETCH_TIMEOUT_MS);
      off = GunService.subscribe(vaultSoul(locator), (d: any) => {
        if (d?.ct && d?.iv) finish({ v: Number(d.v), iv: d.iv, ct: d.ct, at: Number(d.at) });
      });
      if (done) off();
    });
  }
}

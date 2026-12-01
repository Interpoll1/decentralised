import { afterEach, expect, it, vi } from 'vitest';
vi.mock('../src/services/storageService', () => ({ StorageService: { getMetadata: async () => null, setMetadata: async () => {} } }));
import { schnorr } from '@noble/curves/secp256k1.js';
import { bytesToHex } from '@noble/hashes/utils';
import { CryptoService } from '../src/services/cryptoService';
import { canonicalJSON } from '../shared-validation/canonical.js';
import { SearchService } from '../src/services/searchService';

afterEach(() => vi.restoreAllMocks());

const key = () => { const sk = schnorr.utils.randomSecretKey(); return { priv: bytesToHex(sk), pub: bytesToHex(schnorr.getPublicKey(sk)) }; };
const alice = key(); const mallory = key();
const signed = (k: typeof alice, over: Record<string, unknown>) => {
  const p: any = { authorId: alice.pub, communityId: 'c', title: 'Hello', content: 'Real words', createdAt: 1_800_000_000_000, canonVersion: 2, ...over };
  p.authorPubkey = k.pub;
  p.contentSignature = CryptoService.sign(canonicalJSON({ authorId: p.authorId, communityId: p.communityId, content: p.content, createdAt: p.createdAt, title: p.title }), k.priv);
  return p;
};

it('indexes a genuine post but never a forged one', async () => {
  vi.spyOn(SearchService, 'init').mockResolvedValue(undefined);
  const index = { add: vi.fn(), remove: vi.fn() };
  (SearchService as any).index = index;
  await SearchService.indexContent('post', 'real', signed(alice, { id: 'real' }));
  await SearchService.indexContent('post', 'fake', signed(mallory, { id: 'fake', content: 'Alice says vote Mallory' }));
  expect(index.add.mock.calls.map(c => c[0].id)).toEqual(['real']);
  expect(index.remove).toHaveBeenCalledWith('fake');
});

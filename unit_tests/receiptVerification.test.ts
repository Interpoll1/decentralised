import { describe, expect, it } from 'vitest';
import { schnorr } from '@noble/curves/secp256k1.js';
import { bytesToHex, hexToBytes } from '@noble/hashes/utils';
import { CryptoService } from '../src/services/cryptoService';
import { verifyReceipt } from '../src/utils/receiptVerification';
import type { ChainBlock } from '../src/types/chain';

// Build a block exactly the way ChainService does: sign {index, voteHash, previousHash}, then hash.
function makeBlock(overrides: Partial<ChainBlock> = {}, privateKey = bytesToHex(schnorr.utils.randomSecretKey())) {
  const pubkey = bytesToHex(schnorr.getPublicKey(hexToBytes(privateKey)));
  const block: ChainBlock = {
    index: 3, timestamp: 1_800_000_000_000, previousHash: 'a'.repeat(64), voteHash: 'b'.repeat(64),
    signature: '', currentHash: '', nonce: 0, pubkey, ...overrides,
  };
  block.signature = CryptoService.sign(JSON.stringify({ index: block.index, voteHash: block.voteHash, previousHash: block.previousHash }), privateKey);
  block.currentHash = CryptoService.hashBlock(block);
  return block;
}
const receiptFor = (b: ChainBlock) => ({ blockIndex: b.index, voteHash: b.voteHash, chainHeadHash: b.currentHash });

describe('verifyReceipt', () => {
  it('verifies a genuine receipt against its signed block', () => {
    const block = makeBlock();
    expect(verifyReceipt(receiptFor(block), block)).toEqual({ status: 'verified', signer: block.pubkey });
  });
  it('reports a missing block instead of claiming success', () => {
    expect(verifyReceipt(receiptFor(makeBlock()), undefined)).toEqual({ status: 'missing' });
  });
  it('catches a receipt whose vote hash was altered', () => {
    const block = makeBlock();
    expect(verifyReceipt({ ...receiptFor(block), voteHash: 'c'.repeat(64) }, block)).toEqual({ status: 'mismatch', reason: 'vote-hash' });
  });
  it('catches a block edited after hashing', () => {
    const block = { ...makeBlock(), timestamp: 1 };
    expect(verifyReceipt(receiptFor(makeBlock()), block)).toMatchObject({ status: 'mismatch' });
  });
  it('catches a forged signature even when the hashes are recomputed', () => {
    const block = makeBlock();
    const forged = { ...block, signature: makeBlock({}, bytesToHex(schnorr.utils.randomSecretKey())).signature };
    forged.currentHash = CryptoService.hashBlock(forged);
    expect(verifyReceipt(receiptFor(forged), forged)).toEqual({ status: 'mismatch', reason: 'signature' });
  });
  it('does not call a legacy unsigned block verified', () => {
    const legacy = makeBlock();
    delete legacy.pubkey;
    legacy.currentHash = CryptoService.hashBlock(legacy);
    expect(verifyReceipt(receiptFor(legacy), legacy)).toEqual({ status: 'unsigned' });
  });
});

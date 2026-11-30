import type { ChainBlock, Receipt } from '../types/chain';
import { CryptoService } from '../services/cryptoService';

/**
 * Check a vote receipt against this device's own chain. Every claim the receipt
 * makes is re-derived from the block: nothing is trusted from the receipt alone.
 *
 * - `verified`: the block exists, carries the receipt's vote hash, hashes to its
 *   recorded hash (which is the receipt's chain head), and its Schnorr signature
 *   checks out against the signer's key
 * - `mismatch`: the block exists but something above does not hold (tampering)
 * - `unsigned`: a legacy block with no signer key, so there is nothing to verify
 * - `missing`: this device's chain has no such block (e.g. a receipt from
 *   another device), so it cannot be checked here
 */
export type ReceiptCheck =
  | { status: 'verified'; signer: string }
  | { status: 'mismatch'; reason: 'vote-hash' | 'block-hash' | 'chain-head' | 'signature' }
  | { status: 'unsigned' }
  | { status: 'missing' };

export function verifyReceipt(receipt: Pick<Receipt, 'blockIndex' | 'voteHash' | 'chainHeadHash'>, block: ChainBlock | undefined | null): ReceiptCheck {
  if (!block || block.index !== receipt.blockIndex) return { status: 'missing' };
  if (block.voteHash !== receipt.voteHash) return { status: 'mismatch', reason: 'vote-hash' };
  if (CryptoService.hashBlock(block) !== block.currentHash) return { status: 'mismatch', reason: 'block-hash' };
  if (receipt.chainHeadHash && receipt.chainHeadHash !== block.currentHash) return { status: 'mismatch', reason: 'chain-head' };
  if (!block.pubkey) return { status: 'unsigned' };
  const signed = JSON.stringify({ index: block.index, voteHash: block.voteHash, previousHash: block.previousHash });
  let valid = false;
  try { valid = CryptoService.verify(signed, block.signature, block.pubkey); } catch { valid = false; }
  return valid ? { status: 'verified', signer: block.pubkey } : { status: 'mismatch', reason: 'signature' };
}

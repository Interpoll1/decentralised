import { describe, expect, it } from 'vitest';
import { schnorr } from '@noble/curves/secp256k1.js';
import { bytesToHex } from '@noble/hashes/utils';
import { CryptoService } from '../src/services/cryptoService';
import { canonicalJSON } from '../shared-validation/canonical.js';
import { isForgedComment, isForgedPoll, isForgedPost } from '../src/utils/authorship';

const keypair = () => {
  const secret = schnorr.utils.randomSecretKey();
  return { priv: bytesToHex(secret), pub: bytesToHex(schnorr.getPublicKey(secret)) };
};
const alice = keypair();
const mallory = keypair();

function signedPost(k = alice, over: Record<string, unknown> = {}) {
  const post: any = { id: 'p1', authorId: k.pub, communityId: 'c', title: 'Hello', content: 'Real words', createdAt: 1_800_000_000_000, canonVersion: 2, ...over };
  post.authorPubkey = k.pub;
  post.contentSignature = CryptoService.sign(canonicalJSON({ authorId: post.authorId, communityId: post.communityId, content: post.content, createdAt: post.createdAt, title: post.title }), k.priv);
  return post;
}

describe('isForgedPost', () => {
  it('accepts a post its author signed', () => {
    expect(isForgedPost(signedPost())).toBe(false);
  });
  it('catches content rewritten after signing', () => {
    expect(isForgedPost({ ...signedPost(), content: 'Words Alice never wrote' })).toBe(true);
  });
  it("catches forged content re-signed with someone else's key under the author's id", () => {
    const forged = signedPost(mallory, { authorId: alice.pub, content: 'Words Alice never wrote' });
    expect(forged.authorPubkey).toBe(mallory.pub);
    expect(isForgedPost(forged)).toBe(true);
  });
  it('leaves unsigned (legacy or API-stripped) posts alone', () => {
    const { contentSignature: _s, authorPubkey: _k, ...bare } = signedPost();
    expect(isForgedPost(bare)).toBe(false);
  });
  it('leaves sealed encrypted envelopes alone', () => {
    expect(isForgedPost({ id: 'e', authorId: 'encrypted', title: '🔒 Encrypted Post', content: '', contentSignature: '' })).toBe(false);
  });
});

describe('isForgedPoll', () => {
  const signedPoll = (k = alice, over: Record<string, unknown> = {}) => {
    const poll: any = { id: 'q1', authorId: k.pub, communityId: 'c', question: 'Tabs or spaces?', createdAt: 1_800_000_000_000, ...over };
    poll.authorPubkey = k.pub;
    poll.contentSignature = CryptoService.sign(CryptoService.hash(JSON.stringify({ question: poll.question, communityId: poll.communityId, timestamp: poll.createdAt, voteTrustPolicy: null })), k.priv);
    return poll;
  };
  it('accepts a signed poll and catches a rewritten question', () => {
    expect(isForgedPoll(signedPoll())).toBe(false);
    expect(isForgedPoll({ ...signedPoll(), question: 'Is Alice wrong?' })).toBe(true);
  });
  it('catches a poll re-signed with a key that is not the author', () => {
    expect(isForgedPoll(signedPoll(mallory, { authorId: alice.pub }))).toBe(true);
  });
});

describe('isForgedComment', () => {
  const signedComment = (k = alice, over: Record<string, unknown> = {}) => {
    const c: any = { id: 'k1', postId: 'p1', communityId: 'c', authorId: k.pub, content: 'Agreed.', createdAt: 1_800_000_000_000, canonVersion: 2, ...over };
    c.authorPubkey = k.pub;
    c.contentSignature = CryptoService.sign(CryptoService.hash(canonicalJSON({ content: c.content, postId: c.postId, communityId: c.communityId, timestamp: c.createdAt })), k.priv);
    return c;
  };
  it('accepts a signed comment and catches an edited one', () => {
    expect(isForgedComment(signedComment())).toBe(false);
    expect(isForgedComment({ ...signedComment(), content: 'Disagreed.' })).toBe(true);
  });
});

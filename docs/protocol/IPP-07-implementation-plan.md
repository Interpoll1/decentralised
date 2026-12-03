# IPP-07 Implementation Plan: Multi-Relay Vote Quorum

**Status:** Plan (nothing here is built)
**Implements:** [IPP-07](IPP-07-multi-relay-quorum.md)
**Goal:** No single relay can let one identity vote twice, or commit a vote it never authorized, once enough relays are upgraded. Single-relay deployments must behave exactly as they do now.

This plan covers *how* to build IPP-07. It does not change the design. It also pins down the open questions in IPP-07 §9, which the spec says must be settled before any implementation branch.

---

## 0. What exists today (the starting point)

| Piece | Where | Today |
|---|---|---|
| Client authorize/confirm | `src/services/auditService.ts` (`authorizeVote`, `confirmVote`) | Talks to **one** relay (`config.auth.api`). On any failure it **fails open** ("continuing decentralized vote"). |
| Relay authorize | `relay-server/routes.js` `POST /api/vote-authorize` | Computes `identityKey`, checks `voteRegistry`, calls `reserveVoteSlot`, returns an unsigned `reservationToken`. |
| Relay confirm | `handleVoteCommit` (imported in `routes.js`) | Commits the vote on the token alone. |
| Sealing | `IntegrityService.seal`, `relay-integrity.js`, `shared-validation/integrity.js` | Requests are sealed with the voter's Schnorr key. Relay responses are **not** signed. |
| Relay discovery | `src/services/resilienceService.ts` | Has `knownServers`, signed `server-list` gossip and rendezvous fallback. |
| Ground truth | `src/services/voteTallyService.ts` | Aggregates Schnorr-signed kind-101 events, deduped by signer. A lower bound, not a global consensus. |
| Crypto primitives | `shared-validation/signatures.js` | Schnorr sign/verify over canonical JSON, usable on both sides. |

Two facts shape the plan:

1. **Relay responses are unsigned.** Quorum needs relay-signed reservations (IPP-07 §5), so this is the largest new piece.
2. **The client fails open today.** If quorum mode simply reused that behaviour, a relay could force a downgrade by timing out. Section 5 deals with this.

`reserveVoteSlot` and `handleVoteCommit` are imported by `routes.js` but I could not find where they are defined in the tracked files. Locate them before Phase 2, because that is where the relay-side changes land.

---

## 1. Decisions to lock first (resolves IPP-07 §9)

These need a short decision record in `docs/protocol/` before code starts.

### 1.1 Relay-pubkey trust bootstrap
**Proposal:** a signed **relay manifest** shipped with the client build, plus a user-extensible list.

- The build includes `trustedRelayPubkeys` (the maintainers' relays).
- Users who add a relay in Settings → Network can *explicitly* trust its pubkey. That is the same trust decision as adding the relay URL today.
- Gossiped `server-list` entries may *carry* a pubkey, but a gossiped key is **never trusted by itself**. It only counts after it appears in the manifest or the user's own list.
- This avoids inventing a PKI. The weak spot is that quorum is only as independent as the trusted set, so the UI must show how many *distinct operators* back a vote.

**Rejected:** trust-on-first-use from gossip. A hostile relay could gossip N fake relays it controls and "quorum" itself.

### 1.2 Concrete M / N
- Default `N = 3`, `M = 2`.
- Degrade: known trusted relays `< 3` gives `N = 2, M = 2` for two relays, and `N = 1, M = 1` for one relay (today's behaviour).
- Quorum counts **distinct operators**, not distinct URLs. Two relays under one operator count as one. Add an optional `operator` field to the manifest.

### 1.3 Proof format
A relay-signed reservation is a Schnorr signature over canonical JSON (`canonicalJSON` from `shared-validation/integrity.js`):

```json
{
  "v": 1,
  "relayPubkey": "<64 hex>",
  "identityKey": "<hash>",
  "pollId": "<id>",
  "reservationId": "<id>",
  "expiresAt": 1730000000000,
  "sig": "<128 hex>"
}
```

Sign over everything except `sig`. `identityKey` is a hash that already exists on the relay, so no new voter data is exposed.

### 1.4 What `reservationId` is
Today each relay mints its own token, so the three relays would produce three different IDs and no "same `reservationId`" check could pass. **Fix:** the client picks one `reservationId` (random, 128 bits) and sends it in the sealed authorize request. Every relay reserves against that ID. This is a small, additive change to the sealed payload.

### 1.5 Quorum-set persistence
Store the chosen set in `StorageService` as `{relayPubkey, url, lastOk}[]` with a TTL (e.g. 24h). Re-select when a relay misses two consecutive authorizes or the TTL lapses.

### 1.6 Gossiped proofs
**Defer.** Cross-relay disagreement detection through the Gun graph is useful but not needed for the first release. Track it as Phase 6.

---

## 2. Phase 1: Relay identity (low risk, ship alone)

**Relay**
- Generate a Schnorr keypair on first start. Persist it next to the existing relay data (file mode 0600). Never log it.
- Add `GET /api/relay-info` returning `{ relayPubkey, mode: 'standalone' | 'quorum', operator?, version }`.
- Add config: `RELAY_MODE=standalone|quorum`, default `standalone`.
- Add the same endpoint to `community-relay/kit/relay.js` so community relays can take part.

**Shared**
- Add `shared-validation/relayProof.js` with `signReservation(priv, fields)` and `verifyReservation(proof, trustedPubkeys)`. Build it on `signatures.js` and `canonicalJSON`.
- This module is the single source of truth for both client and relay, which keeps the formats from drifting.

**Tests**
- Round-trip sign/verify, tampered field, wrong key, and a canonicalization test with key-order shuffling.

Exit criterion: every relay exposes a pubkey. Nothing else changes.

---

## 3. Phase 2: Relay-signed reservations (additive)

**Relay `POST /api/vote-authorize`**
- Accept an optional client-supplied `reservationId` (validated like `sanitizeId`).
- When it grants a reservation, **also** return `proof` (the signed object in §1.3). Keep `reservationToken` in the response so old clients keep working.
- Signing must happen *after* `reserveVoteSlot` succeeds, never before.
- The reservation must persist across restarts. IPP-05 §53 already requires this, so check that the signed `expiresAt` matches the persisted reservation's expiry.

**Tests**
- Existing `security-tests.js` cases keep passing untouched (the compatibility gate).
- New: the proof verifies, a second authorize for the same identity returns no proof, and a restart does not allow a double reservation.

Exit criterion: a single relay now emits verifiable, signed reservations. Clients ignore them for now.

---

## 4. Phase 3: Quorum-aware confirm on the relay

**Relay `handleVoteCommit` / `POST /api/vote-confirm`**
- Accept optional `quorumProof: Proof[]`.
- If `RELAY_MODE=quorum`, the relay must verify:
  1. at least `M` proofs, from distinct **recognized** relay pubkeys (its own trusted set, §1.1);
  2. every proof has the same `identityKey`, `pollId` and `reservationId`;
  3. none has expired;
  4. one of the proofs is its own, which proves it really reserved the slot.
- If any check fails, return `409` and **do not commit**.
- If `RELAY_MODE=standalone`, ignore `quorumProof` entirely (IPP-07 §8).
- A relay without this code ignores the field, which is also fine by the spec.

**Tests**
- Too few proofs, duplicate pubkey counted twice, mismatched `reservationId`, an expired proof, a proof from an untrusted key, and a proof set that omits the relay's own signature.
- Standalone relay accepts a request with no proof (regression).

---

## 5. Phase 4: Client quorum flow

Change `AuditService.authorizeVote` and `confirmVote`, or better, add `src/services/voteQuorumService.ts` and have `AuditService` delegate to it when `N > 1`.

**Authorize**
1. Select the quorum set (§1.2, §1.5).
2. Send the same sealed request, with a fresh `reservationId`, to all N relays **in parallel**.
3. Race to M: resolve as soon as M valid, verified proofs arrive. Abort the remaining requests. Use a timeout per relay (the current 3s is a fine start).
4. Verify each proof with `verifyReservation` against the **trusted** pubkeys before counting it.

**Confirm**
- Send `vote-confirm` to the quorum relays with the full M-of-N proof set attached.

**Failure policy (the important part)**
Today every failure becomes "allowed, continue decentralized vote". Quorum must not silently inherit that.

| Situation | Behaviour |
|---|---|
| `N = 1` (only one trusted relay) | Exactly today's behaviour, including fail-open. |
| `N > 1`, M proofs collected | Proceed. |
| `N > 1`, a relay says "already voted" and fewer than M remain possible | **Reject.** This is the prevented-double-vote outcome. |
| `N > 1`, relays unreachable or timed out | Proceed in the existing offline-tolerant mode, but mark the vote **`quorum: false`** and show it as "unconfirmed" in the UI. Do not present it as quorum-backed. |

The last row keeps the app usable offline, which is a core promise ("Works offline"), without pretending an unconfirmed vote is protected. If the project prefers strictness, make it a setting per poll, since high-stakes polls may want to refuse instead.

**Receipt**
- Store the proof set with the vote's chain block or receipt so the Chain Explorer can show "confirmed by 2 of 3 relays: A, B". Make sure it does not alter block hashes for old blocks.

**Tests**
- Mocked fetch with 3 relays: all agree, one lies, one slow, one says "already voted", all down, and one relay returning a forged proof signed by an untrusted key.

---

## 6. Phase 5: Tally reconciliation (the real backstop)

IPP-07 §7 is explicit that the signed kind-101 tally, not the handshake, is the ground truth. Most of that exists in `voteTallyService.ts`. The remaining work is small:

- Where results display a relay-reported count, keep the `verified / partial / unverified / inflated` states and make sure none of them is derived from relay registry state.
- Add a surfaced warning when the quorum proofs say a vote was accepted but no matching signed kind-101 event is found, or the reverse.
- Do not claim more than the service's own header comment does. It is a lower bound, not a global consensus.

---

## 7. Phase 6 (later): Gossiped proofs and disagreement detection

Publish accepted quorum proofs into the Gun graph under a per-poll soul so relays and clients can spot an identity that holds proofs for two different `reservationId`s on one poll. This turns an after-the-fact double vote from "invisible" into "detectable and attributable to the relays that signed both". It is the strongest deterrent and also the largest change, so keep it separate.

---

## 8. Rollout

1. **Phase 1 and 2** ship with no behaviour change (advisory). Watch that `/api/relay-info` and proofs appear on production relays.
2. **Phase 3** ships with `RELAY_MODE=standalone` everywhere, so the verifier is deployed but inactive.
3. Stand up **at least two more independent relays** and add them to the manifest. Without independent operators, quorum protects nothing.
4. **Phase 4** ships in the client behind a flag, default off. Enable for a test poll, then for new polls, then by default.
5. Flip relays to `quorum` one at a time. Quorum only protects once enough relays enforce it (IPP-07 §8).

Rollback at any step is a config change: set the relay back to `standalone` and the flag off.

---

## 9. Risks and honest limits

- **It isn't Byzantine fault tolerance.** A relay can still lie about proofs it received. The design raises the cost and gives detection, as IPP-07 §10 says. Do not describe it as "trustless" in the UI or README.
- **Independence is the whole game.** Three relays run by one party is one relay. The manifest must record operators and the UI should show them.
- **Relay private keys become high-value.** A leaked key lets someone forge reservations. Plan key rotation (a manifest update plus an overlap window) and keep keys out of logs and backups that are widely shared.
- **Latency.** Race-to-M mitigates it. Measure p95 vote latency before and after.
- **Fail-open versus strictness** is a product decision. Section 5 picks "proceed but label unconfirmed". Confirm that with the maintainers.
- **The production relay lives partly outside this repo.** The README says the production relay is deployed from the maintainers' server and can't start from a plain clone, and some of its files are untracked. Relay-side phases need maintainer involvement for production rollout. Build and test against `community-relay/kit/relay.js` first.
- **Privacy.** The same `identityKey` going to N relays lets each one see the voter's activity. They already see it individually today, but collusion would let them link a voter across relays. Keep `identityKey` per-poll as it is today and do not add cross-poll identifiers.

---

## 10. Suggested order and size

| Phase | Work | Rough size |
|---|---|---|
| 0 | Decision record (§1) | 0.5 day |
| 1 | Relay identity + shared proof module | 1–2 days |
| 2 | Signed reservations | 1–2 days |
| 3 | Quorum-aware confirm | 2–3 days |
| 4 | Client quorum flow + receipts + UI | 4–6 days |
| 5 | Tally reconciliation touch-ups | 1 day |
| 6 | Gossiped proofs | 1+ week (separate) |

The estimates assume the relay-side code is reachable. Phases 1–3 can be built and tested without touching production.

## 11. Conformance checklist

Mirrors IPP-07, with the implementation hook for each item:

- [ ] `/api/relay-info` serves a relay pubkey (Phase 1)
- [ ] Client picks an N-relay quorum set from trusted relays (Phase 4)
- [ ] Authorize collects M relay-signed reservations; fewer than M rejects the vote (Phase 4)
- [ ] Confirm attaches the M proofs; quorum-mode relays verify before committing (Phase 3)
- [ ] Results reconcile against the signed kind-101 tally (Phase 5)
- [ ] Standalone and un-upgraded relays keep working unchanged (Phases 2 and 3)

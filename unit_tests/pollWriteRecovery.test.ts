import { afterEach, beforeEach, expect, it, vi } from 'vitest';
vi.mock('../src/services/gunService', () => ({ GUN_NAMESPACE: 'v5', GunService: { getGun: () => {
  const node = (path = ''): any => ({ path, get: (key: string) => node(path + '/' + key) }); return node();
}, getPeerStats: () => ({ isConnected: true, peerCount: 1, connectedCount: 1 }), onReconnect: () => () => {} } }));
vi.mock('../src/services/keyService', () => ({ KeyService: { getKeyPair: async () => ({
  privateKey: '01'.padStart(64, '0'),
  publicKey: '79be667ef9dcbbac55a06295ce870b07029bfcdb2dce28d959f2815b16f81798',
}) } }));
vi.mock('../src/services/keyVaultService', () => ({ KeyVaultService: { getKey: async () => null } }));
vi.mock('../src/services/contentPowService', () => ({ ContentPowService: { stamp: async () => 1 } }));
vi.mock('../src/services/humanGateService', () => ({ HumanGateService: {
  assertRateLimit: () => {}, requiredBits: () => 20, recordCreation: () => {},
} }));
import { PollService } from '../src/services/pollService';

const service = PollService as any;
const data = { communityId: 'c-fixture', authorId: 'fixture', authorName: 'Fixture', question: 'Choose?',
  options: ['A', 'B'], durationDays: 1, allowMultipleChoices: false, showResultsBeforeVoting: true,
  requireLogin: false, isPrivate: false };
beforeEach(() => {
  vi.spyOn(service, 'registerPollPolicyBestEffort').mockResolvedValue(undefined);
  vi.spyOn(service, 'verifyRelayPersistence').mockResolvedValue(true);
  vi.spyOn(service, 'saveLocalPollBackup').mockResolvedValue(undefined);
  vi.spyOn(service, 'putPromise').mockImplementation(async (_node, _value, opts: any) => {
    if (opts.label === 'poll root write' || opts.label === 'community poll write') opts.onTimeout();
  });
});
afterEach(() => vi.restoreAllMocks());
it('a relay that never acknowledges does not lose the poll or stall on read-backs', async () => {
  vi.spyOn(service, 'verifyRelayPersistence').mockResolvedValue(null);
  const once = vi.spyOn(service, 'onceNode');
  const wait = vi.spyOn(service, 'waitForNode');
  const repair = vi.spyOn(service, 'scheduleCreateRepair').mockImplementation(() => {});
  const order: string[] = [];
  service.saveLocalPollBackup.mockImplementation(async () => { order.push('backup'); });
  service.putPromise.mockImplementation(async (_n: unknown, _v: unknown, opts: any) => {
    order.push(opts.label);
    if (opts.label === 'poll root write' || opts.label === 'community poll write') opts.onTimeout();
  });
  const result = await PollService.createPoll(data, 'poll-fixture');
  expect(result.id).toBe('poll-fixture');
  // Saved before anything goes to the network, so the republish loop can retry it.
  expect(order[0]).toBe('backup');
  // No read-back loops: a hung peer never answers chained reads anyway.
  expect(once).not.toHaveBeenCalled();
  expect(wait).not.toHaveBeenCalled();
  // Honest about it: a silent socket is not a confirmation.
  expect(result.relayConfirmed).toBe(false);
  expect(repair).toHaveBeenCalledTimes(1);
});

it('writes the root and community copies together, not one after another', async () => {
  let inFlight = 0; let peak = 0;
  service.putPromise.mockImplementation(async () => {
    inFlight++; peak = Math.max(peak, inFlight);
    await new Promise(r => setTimeout(r, 5));
    inFlight--;
  });
  const result = await PollService.createPoll(data, 'poll-fixture');
  expect(result.relayConfirmed).toBe(true);
  expect(peak).toBe(4);
});

it('repair puts both copies again: on reconnect, and after a pause', async () => {
  vi.useFakeTimers();
  try {
    const { GunService } = await import('../src/services/gunService');
    let reconnect: (() => void) | null = null;
    (GunService as any).onReconnect = (cb: () => void) => { reconnect = cb; return () => { reconnect = null; }; };
    const warm = vi.spyOn(service, 'warmPollCache').mockImplementation(() => {});
    service.scheduleCreateRepair({ id: 'poll-fixture', communityId: 'c-fixture' }, { 0: { id: 'a' } });
    expect(warm).not.toHaveBeenCalled();
    reconnect!();
    expect(warm).toHaveBeenCalledTimes(1);
    expect(reconnect).toBeNull();
    vi.advanceTimersByTime(15_000);
    expect(warm).toHaveBeenCalledTimes(2);
  } finally {
    vi.useRealTimers();
  }
});

it('a private poll on a silent relay skips read-back retries, and its repair never revives a used code', async () => {
  vi.spyOn(service, 'verifyRelayPersistence').mockResolvedValue(null);
  const once = vi.spyOn(service, 'onceNode').mockResolvedValue(null);
  let repairOnReconnect: (() => Promise<void>) | null = null;
  vi.spyOn(service, 'scheduleCreateRepair').mockImplementation((_r: unknown, _o: unknown, fn: any) => { repairOnReconnect = fn; });
  const puts: Array<[string, unknown]> = [];
  const { GunService } = await import('../src/services/gunService');
  const realGetGun = (GunService as any).getGun;
  (GunService as any).getGun = () => {
    const node = (path = ''): any => ({ path, get: (k: string) => node(path + '/' + k), put: (v: unknown) => { puts.push([path, v]); } });
    return node();
  };
  try {
    const result = await PollService.createPoll({ ...data, isPrivate: true, inviteCodeCount: 3 } as any, 'poll-fixture');
    expect((result as any).inviteCodes).toHaveLength(3);
    // No chained read-backs while creating: they can't answer on a silent relay.
    expect(once).not.toHaveBeenCalled();
    const byCode = puts.filter(([p]) => p.includes('/inviteCodesByCode/'));
    expect(byCode).toHaveLength(6); // 3 codes x (root + community)

    // Reconnect: the relay already has one code marked used; leave it alone.
    puts.length = 0;
    const usedCode = (result as any).inviteCodes[0].trim().toUpperCase();
    once.mockImplementation(async (n: any) => (n.path.endsWith('/inviteCodesByCode/' + usedCode) ? { used: true } : null));
    await repairOnReconnect!();
    const repaired = puts.filter(([p]) => p.includes('/inviteCodesByCode/'));
    expect(repaired).toHaveLength(4);
    expect(repaired.some(([p]) => p.endsWith('/' + usedCode))).toBe(false);
  } finally {
    (GunService as any).getGun = realGetGun;
  }
});

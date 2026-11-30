import { describe, expect, it } from 'vitest';
import { isEmbedMode, embedTheme, embedUrl, embedSnippet } from '../src/utils/embed';

describe('poll embeds', () => {
  it('detects embed mode and an optional host theme', () => {
    expect(isEmbedMode('?embed=1&communityId=c', '/vote/poll-1')).toBe(true);
    expect(isEmbedMode('?embed=0')).toBe(false);
    expect(isEmbedMode('')).toBe(false);
    expect(embedTheme('?embed=1&theme=light')).toBe('light');
    expect(embedTheme('?theme=hotpink')).toBeNull();
  });
  it('builds a /vote URL that production routes to the app', () => {
    expect(embedUrl('https://endless.social', { id: 'poll-1', communityId: 'c-x' }))
      .toBe('https://endless.social/vote/poll-1?embed=1&communityId=c-x');
  });
  it('escapes the poll question inside the snippet', () => {
    const html = embedSnippet('https://endless.social', { id: 'poll-1', question: 'Is "x" > <y>?' });
    expect(html).toContain('title="Echo poll: Is &quot;x&quot; > &lt;y>?"');
    expect(html.startsWith('<iframe src="https://endless.social/vote/poll-1?embed=1"')).toBe(true);
    expect(html).not.toMatch(/<y>/);
  });
});

describe('framing guard', () => {
  it('only treats /vote/<id>?embed=1 as an embed', () => {
    expect(isEmbedMode('?embed=1', '/vote/poll-1')).toBe(true);
    expect(isEmbedMode('?embed=1', '/settings')).toBe(false);
    expect(isEmbedMode('?embed=1', '/vote/poll-1/extra')).toBe(false);
  });
  it('refuses to run framed unless embedded, and treats unreadable parents as framed', async () => {
    const { mustRefuseFraming } = await import('../src/utils/embed');
    const self = {};
    expect(mustRefuseFraming({ top: self, self }, false)).toBe(false);
    expect(mustRefuseFraming({ top: {}, self }, false)).toBe(true);
    expect(mustRefuseFraming({ top: {}, self }, true)).toBe(false);
    const hostile = { get top(): unknown { throw new Error('SecurityError'); }, self };
    expect(mustRefuseFraming(hostile, false)).toBe(true);
  });
});

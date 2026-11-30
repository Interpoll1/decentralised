import { describe, expect, it } from 'vitest';
import { linkifyText } from '../src/utils/linkify';

describe('linkifyText', () => {
  it('neutralises markup and event handlers', () => {
    const out = linkifyText('<img src=x onerror="steal()"> <script>alert(1)</script> <b>hi</b>');
    expect(out).not.toMatch(/<img|<script|<b>/);
    expect(out).toContain('&lt;img src=x onerror=&quot;steal()&quot;&gt;');
  });
  it('still links http(s) URLs, with safe rel', () => {
    expect(linkifyText('see https://example.com/a?b=1&c=2 now')).toBe(
      'see <a href="https://example.com/a?b=1&amp;c=2" target="_blank" rel="noopener noreferrer nofollow ugc">https://example.com/a?b=1&amp;c=2</a> now');
  });
  it('cannot break out of the href attribute', () => {
    const out = linkifyText('https://evil.com/"onmouseover="x()');
    expect(out).not.toContain('"onmouseover');
    expect(out).toContain('&quot;');
  });
  it('never links javascript: or data: URLs', () => {
    expect(linkifyText('javascript:alert(1) data:text/html,<b>x</b>')).not.toContain('<a ');
  });
  it('handles empty input', () => {
    expect(linkifyText('')).toBe('');
    expect(linkifyText(undefined)).toBe('');
  });
});

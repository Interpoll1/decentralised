import { describe, expect, it } from 'vitest';
import { safeRemoteMediaUrl, safeBlobMime } from '../src/utils/mediaSafety';

describe('chat media safety', () => {
  it('follows only http(s) URLs from peers', () => {
    expect(safeRemoteMediaUrl('https://relay.example/files/a.pdf')).toBe('https://relay.example/files/a.pdf');
    expect(safeRemoteMediaUrl('javascript:alert(1)')).toBeUndefined();
    expect(safeRemoteMediaUrl('data:text/html,<script>1</script>')).toBeUndefined();
    expect(safeRemoteMediaUrl('blob:https://endless.social/x')).toBeUndefined();
    expect(safeRemoteMediaUrl({})).toBeUndefined();
  });
  it('keeps image and video types but neuters anything renderable as a page', () => {
    expect(safeBlobMime('image/png')).toBe('image/png');
    expect(safeBlobMime('video/mp4')).toBe('video/mp4');
    expect(safeBlobMime('image/svg+xml')).toBe('application/octet-stream');
    expect(safeBlobMime('text/html')).toBe('application/octet-stream');
    expect(safeBlobMime('image/png; text/html')).toBe('application/octet-stream');
    expect(safeBlobMime(undefined)).toBe('application/octet-stream');
  });
});

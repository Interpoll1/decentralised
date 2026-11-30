/**
 * Guards for media that arrives from other people (chat attachments).
 * Everything here treats the sender's metadata as untrusted.
 */
/** Peer-supplied file URLs are only followed when they are plain http(s). */
export function safeRemoteMediaUrl(url: unknown, base?: string): string | undefined {
  if (typeof url !== 'string') return undefined;
  try {
    // Relative paths (older clients sent '/api/chat-media/…') resolve against the relay.
    const parsed = base ? new URL(url, base) : new URL(url);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:' ? parsed.href : undefined;
  } catch { return undefined; }
}
/**
 * Blob URLs share this app's origin, so a sender-chosen type like text/html would
 * render as a same-origin page if opened. Only image/video/audio keep their type.
 */
export function safeBlobMime(mime: unknown): string {
  // Audio is safe to keep (voice messages); SVG is not an inert image.
  return typeof mime === 'string' && /^(image|video|audio)\/[\w.+-]+$/.test(mime) && mime !== 'image/svg+xml'
    ? mime : 'application/octet-stream';
}

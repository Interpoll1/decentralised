/**
 * Guards for media that arrives from other people (chat attachments).
 * Everything here treats the sender's metadata as untrusted.
 */
/** Peer-supplied file URLs are only followed when they are plain http(s). */
export function safeRemoteMediaUrl(url: unknown): string | undefined {
  if (typeof url !== 'string') return undefined;
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:' ? parsed.href : undefined;
  } catch { return undefined; }
}
/**
 * Blob URLs share this app's origin, so a sender-chosen type like text/html would
 * render as a same-origin page if opened. Only image/video keep their type.
 */
export function safeBlobMime(mime: unknown): string {
  return typeof mime === 'string' && /^(image|video)\/[\w.+-]+$/.test(mime) && mime !== 'image/svg+xml'
    ? mime : 'application/octet-stream';
}

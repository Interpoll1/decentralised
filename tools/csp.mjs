// Content-Security-Policy for the web build.
//
// Why: post bodies, chat text and profiles come from the network. One escaping
// slip used to mean script running with access to the user's signing keys. This
// policy bans inline event handlers and foreign scripts, so a future slip renders
// as dead markup instead.
//
// How: every executable inline <script> in the FINAL index.html is hashed and
// allowed by hash, so editing those scripts can never silently white-screen the
// app. Relays are user-configurable (any host), so connections stay open.
import { createHash } from 'node:crypto';

const EXECUTABLE = /^(?:|text\/javascript|application\/javascript|module)$/i;

export function inlineScriptHashes(html) {
  const hashes = [];
  for (const match of html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)) {
    const attrs = match[1];
    if (/\bsrc\s*=/.test(attrs)) continue;
    const type = /\btype\s*=\s*["']?([^"'\s>]+)/i.exec(attrs)?.[1] ?? '';
    if (!EXECUTABLE.test(type)) continue; // JSON-LD and other data blocks never execute
    hashes.push(`'sha256-${createHash('sha256').update(match[2], 'utf8').digest('base64')}'`);
  }
  return [...new Set(hashes)];
}

export function buildCsp(html) {
  return [
    "default-src 'self'",
    // blob: + wasm-unsafe-eval: ffmpeg.wasm loads its core as blob URLs for video compression.
    `script-src 'self' ${inlineScriptHashes(html).join(' ')} blob: 'wasm-unsafe-eval'`.replace(/\s+/g, ' '),
    "worker-src 'self' blob:",
    "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
    "font-src 'self' data: https://fonts.gstatic.com",
    "img-src * data: blob:",
    "media-src * data: blob:",
    "connect-src * data: blob: ws: wss:",
    "frame-src 'self' https:",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "manifest-src 'self'",
  ].join('; ');
}

/** Insert the policy as the first element of <head>, before anything can run. */
export function injectCsp(html) {
  if (/http-equiv=["']Content-Security-Policy["']/i.test(html)) return html;
  const meta = `<meta http-equiv="Content-Security-Policy" content="${buildCsp(html)}">`;
  return html.replace(/<head([^>]*)>/i, `<head$1>\n    ${meta}`);
}

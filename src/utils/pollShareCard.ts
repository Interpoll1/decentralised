import { awardSticker } from '../services/stickerService';
/**
 * Renders a poll as a portrait share image (1080×1350, the size Instagram,
 * WhatsApp status and most feeds show uncropped). Pure canvas, no network:
 * the card is built on the device from data the viewer can already see.
 */
export interface ShareCardPoll {
  question: string;
  options: { id: string; text: string; votes?: number | null }[];
  totalVotes?: number | null;
}
export interface ShareCardOptions {
  showResults: boolean;
  accent: string;
  onAccent: string;
  dark: boolean;
  url: string;
  labels: { votes: (n: number) => string; cta: string; tagline: string };
}

export const CARD_W = 1080;
export const CARD_H = 1350;

/** Greedy word wrap that also breaks words too long for a line. Pure, so it is testable. */
export function wrapText(text: string, maxWidth: number, measure: (s: string) => number, maxLines: number): string[] {
  const words = text.replace(/\s+/g, ' ').trim().split(' ').filter(Boolean);
  const lines: string[] = [];
  let line = '';
  const push = (value: string) => { if (value) lines.push(value); };
  for (let word of words) {
    while (measure(word) > maxWidth && word.length > 1) {
      // Hard-break an overlong word (URLs, long compounds) at the widest prefix that fits.
      let cut = word.length - 1;
      while (cut > 1 && measure(word.slice(0, cut)) > maxWidth) cut--;
      push(line); line = '';
      push(word.slice(0, cut));
      word = word.slice(cut);
    }
    const candidate = line ? `${line} ${word}` : word;
    if (measure(candidate) <= maxWidth) line = candidate;
    else { push(line); line = word; }
  }
  push(line);
  if (lines.length > maxLines) {
    const kept = lines.slice(0, maxLines);
    let last = kept[maxLines - 1];
    while (last.length > 1 && measure(`${last}…`) > maxWidth) last = last.slice(0, -1);
    kept[maxLines - 1] = `${last.trimEnd()}…`;
    return kept;
  }
  return lines;
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

const FONT = 'Inter, "Geist Sans", system-ui, -apple-system, "Segoe UI", sans-serif';

export function drawPollCard(ctx: CanvasRenderingContext2D, poll: ShareCardPoll, opts: ShareCardOptions): void {
  const bg = opts.dark ? '#050607' : '#f6f6f6';
  const ink = opts.dark ? '#ffffff' : '#111827';
  const muted = opts.dark ? '#9ca3af' : '#4b5563';
  const track = opts.dark ? '#16181b' : '#e5e7eb';
  const pad = 88;

  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, CARD_W, CARD_H);
  // Accent glow in the corner, the same one the app wears.
  const glow = ctx.createRadialGradient(CARD_W, 0, 0, CARD_W, 0, 900);
  glow.addColorStop(0, `${opts.accent}55`);
  glow.addColorStop(1, `${opts.accent}00`);
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, CARD_W, CARD_H);

  // Brand row.
  ctx.fillStyle = opts.accent;
  ctx.font = `800 34px ${FONT}`;
  ctx.textBaseline = 'alphabetic';
  ctx.fillText('ECHO', pad, 140);
  ctx.fillStyle = muted;
  ctx.font = `500 28px ${FONT}`;
  ctx.fillText(opts.labels.tagline, pad + 120, 140);

  // Question.
  ctx.fillStyle = ink;
  ctx.font = `800 64px ${FONT}`;
  const qLines = wrapText(poll.question, CARD_W - pad * 2, s => ctx.measureText(s).width, 4);
  let y = 270;
  for (const line of qLines) { ctx.fillText(line, pad, y); y += 78; }

  // Options, centred in the space between the question and the footer.
  const options = poll.options.slice(0, 6);
  const total = Math.max(0, Number(poll.totalVotes ?? options.reduce((s, o) => s + (o.votes ?? 0), 0)) || 0);
  const leader = opts.showResults ? Math.max(...options.map(o => o.votes ?? 0)) : -1;
  const rowH = options.length > 4 ? 104 : 124;
  const footerTop = CARD_H - 230;
  const blockH = options.length * rowH;
  y = Math.max(y + 30, Math.round(y + (footerTop - y - blockH) / 2));
  for (const option of options) {
    const votes = option.votes ?? 0;
    const share = opts.showResults && total > 0 ? votes / total : 0;
    const w = CARD_W - pad * 2, h = rowH - 22;
    roundRect(ctx, pad, y, w, h, 22);
    ctx.fillStyle = track;
    ctx.fill();
    const isLeader = votes === leader;
    const fillW = share > 0 ? Math.max(h, w * share) : 0;
    if (fillW) {
      ctx.save();
      roundRect(ctx, pad, y, w, h, 22);
      ctx.clip();
      ctx.fillStyle = isLeader ? opts.accent : `${opts.accent}66`;
      ctx.fillRect(pad, y, fillW, h);
      ctx.restore();
    }
    ctx.font = `700 38px ${FONT}`;
    const pctText = opts.showResults ? `${Math.round(share * 100)}%` : '';
    const pctW = pctText ? ctx.measureText(pctText).width + 40 : 0;
    const [label] = wrapText(option.text, w - 64 - pctW, s => ctx.measureText(s).width, 1);
    const drawText = () => {
      ctx.fillText(label ?? '', pad + 32, y + h / 2 + 13);
      if (pctText) ctx.fillText(pctText, pad + w - 32 - ctx.measureText(pctText).width, y + h / 2 + 13);
    };
    // Ink everywhere, then the on-accent colour clipped to the solid leader fill,
    // so text flips colour exactly where the bar ends instead of vanishing.
    ctx.fillStyle = ink;
    drawText();
    if (fillW && isLeader) {
      ctx.save();
      ctx.beginPath();
      ctx.rect(pad, y, fillW, h);
      ctx.clip();
      ctx.fillStyle = opts.onAccent;
      drawText();
      ctx.restore();
    }
    y += rowH;
  }
  if (poll.options.length > options.length) {
    ctx.fillStyle = muted;
    ctx.font = `500 30px ${FONT}`;
    ctx.fillText(`+${poll.options.length - options.length}`, pad, y + 10);
  }

  // Footer: vote count and the call to action.
  ctx.fillStyle = muted;
  ctx.font = `500 32px ${FONT}`;
  if (opts.showResults) ctx.fillText(opts.labels.votes(total), pad, CARD_H - 170);
  ctx.fillStyle = ink;
  ctx.font = `800 40px ${FONT}`;
  ctx.fillText(opts.labels.cta, pad, CARD_H - 110);
  ctx.fillStyle = opts.accent;
  ctx.font = `600 32px ${FONT}`;
  const [shortUrl] = wrapText(opts.url.replace(/^https?:\/\//, '').replace(/[?#].*$/, ''), CARD_W - pad * 2, s => ctx.measureText(s).width, 1);
  ctx.fillText(shortUrl ?? '', pad, CARD_H - 62);
}

export async function renderPollCard(poll: ShareCardPoll, opts: ShareCardOptions): Promise<Blob> {
  const canvas = document.createElement('canvas');
  canvas.width = CARD_W;
  canvas.height = CARD_H;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas unavailable');
  try { await document.fonts?.ready; } catch { /* fonts optional */ }
  drawPollCard(ctx, poll, opts);
  return new Promise((resolve, reject) => {
    canvas.toBlob(blob => (blob ? resolve(blob) : reject(new Error('Could not render image'))), 'image/png');
  });
}

/** Shares the image natively when the browser can, otherwise downloads it. */
export async function shareOrDownloadImage(blob: Blob, filename: string, title: string, url: string): Promise<'shared' | 'downloaded' | 'cancelled'> {
  const file = new File([blob], filename, { type: 'image/png' });
  const nav = navigator as Navigator & { canShare?: (data: ShareData) => boolean };
  if (nav.share && nav.canShare?.({ files: [file] })) {
    try {
      await nav.share({ files: [file], title, url });
      awardSticker('town-crier');
      return 'shared';
    } catch (err) {
      if ((err as Error)?.name === 'AbortError') return 'cancelled';
    }
  }
  const href = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = href;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(href), 1500);
  awardSticker('town-crier');
  return 'downloaded';
}

/**
 * Turn what another app shared into Echo (manifest share_target: title, text,
 * url) into a starting poll. Share sheets are inconsistent: the page title may
 * be the only useful line, and the link often arrives inside `text`.
 */
const MAX_QUESTION = 200;
const MAX_DESCRIPTION = 500;
const URL_RE = /https?:\/\/\S+/g;

const clip = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1).trimEnd()}…` : s);
const str = (v: unknown) => (typeof v === 'string' ? v : Array.isArray(v) && typeof v[0] === 'string' ? v[0] : '').trim();

export function sharedPollDraft(query: Record<string, unknown>): { question: string; description: string } | null {
  const title = str(query.title);
  const text = str(query.text);
  let url = str(query.url);
  if (!title && !text && !url) return null;

  const urlsInText = text.match(URL_RE) ?? [];
  if (!url) url = urlsInText[0] ?? '';
  const plainText = text.replace(URL_RE, '').replace(/\s+/g, ' ').trim();

  const question = clip(title || plainText || url, MAX_QUESTION);
  const context = [title && plainText && plainText !== title ? plainText : '', url && !question.includes(url) ? url : '']
    .filter(Boolean).join('\n\n');
  return { question, description: clip(context, MAX_DESCRIPTION) };
}

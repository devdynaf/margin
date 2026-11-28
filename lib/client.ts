'use client';

// Client-side helpers: API wrapper, formatting, downloads, and the
// markdown-lite renderer used for assistant messages and studio output.

export async function api<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(path, {
    ...init,
    headers:
      init?.body && !(init.body instanceof FormData)
        ? { 'content-type': 'application/json', ...init?.headers }
        : init?.headers,
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) {
    const message = (json as { error?: string }).error || `Request failed (${res.status})`;
    throw new Error(message);
  }
  return json as T;
}

export function relTime(ts: number): string {
  const diff = Date.now() - ts;
  const min = Math.floor(diff / 60_000);
  if (min < 1) return 'just now';
  if (min < 60) return `${min}m ago`;
  const h = Math.floor(min / 60);
  if (h < 24) return `${h}h ago`;
  const d = Math.floor(h / 24);
  if (d < 7) return `${d}d ago`;
  return new Date(ts).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

export function fmtBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / (1024 * 1024)).toFixed(1)} MB`;
}

export function downloadText(name: string, content: string, mime = 'text/plain'): void {
  const blob = new Blob([content], { type: `${mime};charset=utf-8` });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

export function toCsv(rows: string[][]): string {
  return rows
    .map((row) => row.map((cell) => `"${cell.replace(/"/g, '""')}"`).join(','))
    .join('\r\n');
}

// ---------- markdown-lite ----------

export type Inline =
  | { type: 'text'; value: string }
  | { type: 'bold'; value: string }
  | { type: 'code'; value: string }
  | { type: 'cite'; n: number };

export type Block = { type: 'p' | 'ul'; items: Inline[][] };

const INLINE_RE = /(\*\*[^*]+\*\*|`[^`]+`|\[\d{1,2}\])/g;

export function parseInline(text: string): Inline[] {
  const out: Inline[] = [];
  let last = 0;
  for (const match of text.matchAll(INLINE_RE)) {
    const idx = match.index ?? 0;
    if (idx > last) out.push({ type: 'text', value: text.slice(last, idx) });
    const token = match[0];
    if (token.startsWith('**')) out.push({ type: 'bold', value: token.slice(2, -2) });
    else if (token.startsWith('`')) out.push({ type: 'code', value: token.slice(1, -1) });
    else out.push({ type: 'cite', n: parseInt(token.slice(1, -1), 10) });
    last = idx + token.length;
  }
  if (last < text.length) out.push({ type: 'text', value: text.slice(last) });
  return out;
}

/** Minimal, predictable markdown: paragraphs, "-" bullets, bold, inline code, [n] citations. */
export function parseBlocks(text: string): Block[] {
  const lines = text.replace(/\r\n/g, '\n').split('\n');
  const blocks: Block[] = [];
  let para: string[] = [];
  let list: string[] = [];

  const flushPara = () => {
    if (para.length > 0) {
      blocks.push({ type: 'p', items: [parseInline(para.join(' '))] });
      para = [];
    }
  };
  const flushList = () => {
    if (list.length > 0) {
      blocks.push({ type: 'ul', items: list.map(parseInline) });
      list = [];
    }
  };

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) {
      flushPara();
      flushList();
      continue;
    }
    // Model sometimes emits headings; treat them as emphasized paragraphs.
    const heading = line.replace(/^#{1,6}\s+/, '');
    const bullet = heading.match(/^[-*•]\s+(.*)$/);
    if (bullet) {
      flushPara();
      list.push(bullet[1]);
    } else {
      flushList();
      para.push(heading);
    }
  }
  flushPara();
  flushList();
  return blocks;
}

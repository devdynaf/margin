// Source text extraction (PDF / DOCX / TXT / MD) and chunking.
import { PDFParse } from 'pdf-parse';
import mammoth from 'mammoth';
import { SourceKind } from './types';

export function kindFromName(name: string): SourceKind | null {
  const ext = name.toLowerCase().split('.').pop() || '';
  if (ext === 'pdf') return 'pdf';
  if (ext === 'docx') return 'docx';
  if (ext === 'md' || ext === 'markdown') return 'md';
  if (ext === 'txt' || ext === 'text') return 'txt';
  return null;
}

export async function extractText(kind: SourceKind, data: Buffer): Promise<string> {
  if (kind === 'pdf') return extractPdf(data);
  if (kind === 'docx') return extractDocx(data);
  return decodeText(data);
}

async function extractPdf(data: Buffer): Promise<string> {
  const parser = new PDFParse({ data: new Uint8Array(data) });
  try {
    const result = await parser.getText();
    return result.text || '';
  } finally {
    await parser.destroy().catch(() => {});
  }
}

async function extractDocx(data: Buffer): Promise<string> {
  const result = await mammoth.extractRawText({ buffer: data });
  return result.value || '';
}

function decodeText(data: Buffer): string {
  let text = data.toString('utf8');
  if (text.charCodeAt(0) === 0xfeff) text = text.slice(1); // strip BOM
  return text;
}

/** Light cleanup: normalize newlines and collapse runs of blank lines. */
export function cleanText(raw: string): string {
  return raw
    .replace(/\r\n?/g, '\n')
    .replace(/\u0000/g, '')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

export interface RawChunk {
  text: string;
  start: number;
  end: number;
}

/**
 * Paragraph-aware chunking with a small overlap. Keeps `start`/`end`
 * offsets so the source viewer can highlight the cited excerpt.
 */
export function chunkText(text: string, target = 1300, overlap = 180): RawChunk[] {
  const chunks: RawChunk[] = [];
  const n = text.length;
  let start = 0;
  while (start < n) {
    let end = Math.min(n, start + target);
    if (end < n) {
      const window = text.slice(start, end);
      const pCut = window.lastIndexOf('\n\n');
      const sCut = window.lastIndexOf('. ');
      const wCut = window.lastIndexOf(' ');
      if (pCut > target * 0.45) end = start + pCut + 2;
      else if (sCut > target * 0.45) end = start + sCut + 2;
      else if (wCut > target * 0.45) end = start + wCut + 1;
    }
    const piece = text.slice(start, end);
    const trimmedStart = piece.length - piece.trimStart().length;
    const body = piece.trim();
    if (body.length > 0) {
      chunks.push({ text: body, start: start + trimmedStart, end: start + trimmedStart + body.length });
    }
    if (end >= n) break;
    let next = Math.max(end - overlap, start + 1);
    const gap = text.slice(next, next + 60);
    const w = gap.indexOf(' ');
    if (w > 0 && w < 60) next = next + w + 1;
    start = next;
  }
  return chunks;
}

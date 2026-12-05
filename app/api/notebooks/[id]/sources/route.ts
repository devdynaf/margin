import { promises as fs } from 'fs';
import path from 'path';
import { NextRequest, NextResponse } from 'next/server';
import { addSource, getNotebookMeta, listSources, loadSettings } from '@/lib/store';
import { chunkText, cleanText, extractText, kindFromName } from '@/lib/extract';
import { embedTexts, findEmbedModel, listModels } from '@/lib/ollama';
import { AddSourceError, Chunk, SourceKind, SourceMeta } from '@/lib/types';

export const dynamic = 'force-dynamic';
export const maxDuration = 300;

const MAX_BYTES = 30 * 1024 * 1024;
const MAX_FILES = 20;

type Ctx = { params: Promise<{ id: string }> };

interface Job {
  name: string;
  data: Buffer;
  forcedKind?: SourceKind;
}

export async function POST(req: NextRequest, ctx: Ctx) {
  const { id } = await ctx.params;
  const notebook = await getNotebookMeta(id);
  if (!notebook) return NextResponse.json({ error: 'Notebook not found' }, { status: 404 });

  const contentType = req.headers.get('content-type') || '';
  const jobs: Job[] = [];
  const immediateErrors: AddSourceError[] = [];

  if (contentType.includes('multipart/form-data')) {
    const form = await req.formData();
    const files = form.getAll('files').filter((f): f is File => f instanceof File);
    if (files.length === 0) {
      return NextResponse.json({ error: 'No files were sent' }, { status: 400 });
    }
    for (const file of files.slice(0, MAX_FILES)) {
      if (file.size > MAX_BYTES) {
        immediateErrors.push({ name: file.name, error: 'File is larger than 30 MB' });
        continue;
      }
      jobs.push({ name: file.name || 'file', data: Buffer.from(await file.arrayBuffer()) });
    }
  } else {
    const body = (await req.json().catch(() => ({}))) as {
      mode?: string;
      paths?: unknown;
      text?: unknown;
      name?: unknown;
    };
    if (body.mode === 'paths' && Array.isArray(body.paths)) {
      for (const entry of body.paths.slice(0, MAX_FILES)) {
        const raw = String(entry || '').trim();
        if (!raw) continue;
        try {
          const data = await fs.readFile(raw);
          jobs.push({ name: path.basename(raw), data });
        } catch {
          immediateErrors.push({ name: raw, error: 'Could not read a file at this path' });
        }
      }
    } else if (body.mode === 'text') {
      const text = String(body.text || '');
      if (!text.trim()) {
        return NextResponse.json({ error: 'Pasted text is empty' }, { status: 400 });
      }
      const name = String(body.name || '').trim() || 'Pasted text';
      jobs.push({ name, data: Buffer.from(text, 'utf8'), forcedKind: 'text' });
    } else {
      return NextResponse.json({ error: 'Invalid request body' }, { status: 400 });
    }
  }

  const settings = await loadSettings();
  const health = await listModels(settings);
  const embedModel = health.ok ? findEmbedModel(health.models) : null;

  const created: SourceMeta[] = [];
  const errors: AddSourceError[] = [...immediateErrors];

  for (const job of jobs) {
    try {
      const kind = job.forcedKind ?? kindFromName(job.name);
      if (!kind) {
        throw new Error('Unsupported file type — use PDF, DOCX, TXT or MD');
      }
      const rawText = kind === 'text' ? job.data.toString('utf8') : await extractText(kind, job.data);
      const text = cleanText(rawText);
      if (!text.trim()) {
        throw new Error('No extractable text found — the file may be empty or a scanned PDF');
      }
      const rawChunks = chunkText(text);
      const chunks: Omit<Chunk, 'id' | 'sourceId'>[] = rawChunks.map((c, i) => ({
        idx: i,
        text: c.text,
        start: c.start,
        end: c.end,
      }));
      if (embedModel) {
        try {
          const embeddings = await embedTexts(settings, embedModel, chunks.map((c) => c.text));
          chunks.forEach((c, i) => {
            c.embedding = embeddings[i];
          });
        } catch {
          // Retrieval falls back to lexical scoring when embeddings are unavailable.
        }
      }
      const meta = await addSource(
        id,
        {
          name: job.name,
          kind,
          bytes: job.data.length,
          chars: text.length,
          chunks: chunks.length,
          addedAt: Date.now(),
        },
        text,
        chunks,
      );
      created.push(meta);
    } catch (err) {
      errors.push({
        name: job.name,
        error: err instanceof Error ? err.message : 'Failed to process this file',
      });
    }
  }

  return NextResponse.json({ sources: created, errors, allSources: await listSources(id) });
}

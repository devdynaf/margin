// Filesystem-backed storage. The whole app state lives under ./data so the
// user can back it up, move it, or wipe it by deleting a folder.
import { promises as fs } from 'fs';
import path from 'path';
import crypto from 'crypto';
import {
  AppSettings,
  ChatMessage,
  Chunk,
  Note,
  NotebookMeta,
  NotebookState,
  SourceMeta,
  StudioState,
} from './types';

const DATA_DIR =
  process.env.MARGIN_DATA_DIR || path.join(process.cwd(), 'data');
const NB_DIR = path.join(DATA_DIR, 'notebooks');

function nbDir(id: string) {
  return path.join(NB_DIR, id);
}
function srcDir(nbId: string, srcId: string) {
  return path.join(NB_DIR, nbId, 'sources', srcId);
}

export function newId(): string {
  return crypto.randomUUID();
}

async function readJson<T>(file: string, fallback: T): Promise<T> {
  try {
    const raw = await fs.readFile(file, 'utf8');
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

async function writeJson(file: string, value: unknown): Promise<void> {
  await fs.mkdir(path.dirname(file), { recursive: true });
  await fs.writeFile(file, JSON.stringify(value), 'utf8');
}

// ---------- notebooks ----------

export async function listNotebooks(): Promise<NotebookMeta[]> {
  const items = await readJson<NotebookMeta[]>(path.join(DATA_DIR, 'notebooks.json'), []);
  return items.sort((a, b) => b.updatedAt - a.updatedAt);
}

export async function createNotebook(title: string): Promise<NotebookMeta> {
  const now = Date.now();
  const meta: NotebookMeta = { id: newId(), title: title || 'Untitled notebook', createdAt: now, updatedAt: now };
  const items = await listNotebooks();
  items.push(meta);
  await writeJson(path.join(DATA_DIR, 'notebooks.json'), items);
  await writeJson(path.join(nbDir(meta.id), 'meta.json'), meta);
  await writeJson(path.join(nbDir(meta.id), 'chat.json'), []);
  await writeJson(path.join(nbDir(meta.id), 'notes.json'), []);
  await writeJson(path.join(nbDir(meta.id), 'studio.json'), {});
  return meta;
}

export async function getNotebookMeta(id: string): Promise<NotebookMeta | null> {
  return readJson<NotebookMeta | null>(path.join(nbDir(id), 'meta.json'), null);
}

async function saveNotebookMeta(meta: NotebookMeta): Promise<void> {
  await writeJson(path.join(nbDir(meta.id), 'meta.json'), meta);
  const items = await listNotebooks();
  const idx = items.findIndex((n) => n.id === meta.id);
  if (idx >= 0) items[idx] = meta;
  await writeJson(path.join(DATA_DIR, 'notebooks.json'), items);
}

export async function renameNotebook(id: string, title: string): Promise<NotebookMeta | null> {
  const meta = await getNotebookMeta(id);
  if (!meta) return null;
  meta.title = title.trim() || meta.title;
  meta.updatedAt = Date.now();
  await saveNotebookMeta(meta);
  return meta;
}

export async function touchNotebook(id: string): Promise<void> {
  const meta = await getNotebookMeta(id);
  if (!meta) return;
  meta.updatedAt = Date.now();
  await saveNotebookMeta(meta);
}

export async function deleteNotebook(id: string): Promise<void> {
  const items = (await listNotebooks()).filter((n) => n.id !== id);
  await writeJson(path.join(DATA_DIR, 'notebooks.json'), items);
  await fs.rm(nbDir(id), { recursive: true, force: true });
}

// ---------- sources ----------

export async function addSource(
  nbId: string,
  meta: Omit<SourceMeta, 'id'>,
  text: string,
  chunks: Omit<Chunk, 'id' | 'sourceId'>[],
): Promise<SourceMeta> {
  const id = newId();
  const dir = srcDir(nbId, id);
  await fs.mkdir(dir, { recursive: true });
  const full: SourceMeta = { id, ...meta };
  await writeJson(path.join(dir, 'meta.json'), full);
  await fs.writeFile(path.join(dir, 'text.txt'), text, 'utf8');
  const fullChunks: Chunk[] = chunks.map((c) => ({ ...c, id: newId(), sourceId: id }));
  await writeJson(path.join(dir, 'chunks.json'), fullChunks);
  await touchNotebook(nbId);
  return full;
}

export async function listSources(nbId: string): Promise<SourceMeta[]> {
  let names: string[] = [];
  try {
    names = await fs.readdir(path.join(nbDir(nbId), 'sources'));
  } catch {
    return [];
  }
  const out: SourceMeta[] = [];
  for (const name of names) {
    const meta = await readJson<SourceMeta | null>(path.join(nbDir(nbId), 'sources', name, 'meta.json'), null);
    if (meta) out.push(meta);
  }
  return out.sort((a, b) => a.addedAt - b.addedAt);
}

export async function getSourceText(nbId: string, srcId: string): Promise<string | null> {
  try {
    return await fs.readFile(path.join(srcDir(nbId, srcId), 'text.txt'), 'utf8');
  } catch {
    return null;
  }
}

export async function deleteSource(nbId: string, srcId: string): Promise<void> {
  await fs.rm(srcDir(nbId, srcId), { recursive: true, force: true });
  await touchNotebook(nbId);
}

export async function getChunks(nbId: string, sourceIds: string[]): Promise<Chunk[]> {
  const out: Chunk[] = [];
  for (const srcId of sourceIds) {
    const chunks = await readJson<Chunk[]>(path.join(srcDir(nbId, srcId), 'chunks.json'), []);
    out.push(...chunks);
  }
  return out;
}

// ---------- chat / notes / studio ----------

export async function loadChat(nbId: string): Promise<ChatMessage[]> {
  return readJson<ChatMessage[]>(path.join(nbDir(nbId), 'chat.json'), []);
}

export async function saveChat(nbId: string, messages: ChatMessage[]): Promise<void> {
  await writeJson(path.join(nbDir(nbId), 'chat.json'), messages.slice(-200));
}

export async function loadNotes(nbId: string): Promise<Note[]> {
  return readJson<Note[]>(path.join(nbDir(nbId), 'notes.json'), []);
}

export async function saveNotes(nbId: string, notes: Note[]): Promise<void> {
  await writeJson(path.join(nbDir(nbId), 'notes.json'), notes);
}

export async function loadStudio(nbId: string): Promise<StudioState> {
  return readJson<StudioState>(path.join(nbDir(nbId), 'studio.json'), {});
}

export async function saveStudio(nbId: string, studio: StudioState): Promise<void> {
  await writeJson(path.join(nbDir(nbId), 'studio.json'), studio);
}

export async function loadState(nbId: string): Promise<NotebookState | null> {
  const meta = await getNotebookMeta(nbId);
  if (!meta) return null;
  return {
    meta,
    sources: await listSources(nbId),
    chat: await loadChat(nbId),
    notes: await loadNotes(nbId),
    studio: await loadStudio(nbId),
  };
}

// ---------- settings ----------

const SETTINGS_FILE = path.join(DATA_DIR, 'settings.json');

export const DEFAULT_SETTINGS: AppSettings = {
  host: process.env.OLLAMA_HOST || 'http://localhost:11434',
  model: 'gemma2:2b',
  temperature: 0.6,
  topK: 5,
  suggestions: true,
};

export async function loadSettings(): Promise<AppSettings> {
  const saved = await readJson<Partial<AppSettings>>(SETTINGS_FILE, {});
  return { ...DEFAULT_SETTINGS, ...saved };
}

export async function saveSettings(patch: Partial<AppSettings>): Promise<AppSettings> {
  const current = await loadSettings();
  const next: AppSettings = { ...current, ...patch };
  if (!/^https?:\/\//.test(next.host)) next.host = `http://${next.host}`;
  next.temperature = Math.min(1.5, Math.max(0, Number(next.temperature) || 0));
  next.topK = Math.min(10, Math.max(2, Math.round(Number(next.topK) || 5)));
  await writeJson(SETTINGS_FILE, next);
  return next;
}

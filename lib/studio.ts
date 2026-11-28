// Studio artifact generation with strict validation — small models produce
// messy JSON, so every field is coerced and bounded before it is stored.
import { AppSettings, AudioScript, AudioTurn, FlashcardDeck, Mindmap, MindmapNode, QaItem, StudyGuide, TermItem } from './types';
import { generateJSON } from './ollama';
import { STUDIO_SYSTEM, audioPrompt, flashcardsPrompt, mindmapPrompt, studyGuidePrompt } from './prompts';

class ValidationError extends Error {}

function asString(v: unknown): string {
  return typeof v === 'string' ? v.trim() : '';
}

function strArray(v: unknown, max: number): string[] {
  if (!Array.isArray(v)) return [];
  return v.filter((x) => typeof x === 'string' && x.trim().length > 0).map((x) => (x as string).trim()).slice(0, max);
}

function pairArray(v: unknown, keyA: string, keyB: string, max: number): { a: string; b: string }[] {
  if (!Array.isArray(v)) return [];
  const out: { a: string; b: string }[] = [];
  for (const item of v) {
    if (!item || typeof item !== 'object') continue;
    const a = asString((item as Record<string, unknown>)[keyA]);
    const b = asString((item as Record<string, unknown>)[keyB]);
    if (a && b) out.push({ a, b });
    if (out.length >= max) break;
  }
  return out;
}

// ---------- flashcards ----------

export async function makeFlashcards(
  settings: AppSettings,
  model: string,
  digest: string,
): Promise<FlashcardDeck> {
  const value = await generateJSON(
    settings,
    model,
    STUDIO_SYSTEM,
    flashcardsPrompt(digest),
    (raw) => {
      const obj = (raw || {}) as Record<string, unknown>;
      const cards = pairArray(obj.cards, 'q', 'a', 24);
      if (cards.length < 3) throw new ValidationError('Too few usable flashcards');
      return cards.map((c) => ({ q: c.a, a: c.b }));
    },
    0.5,
  );
  return { generatedAt: Date.now(), model, cards: value, known: [] };
}

// ---------- mindmap ----------

function normalizeNode(raw: unknown, depth: number): MindmapNode | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const title = asString(obj.title) || asString(obj.name) || asString(obj.label);
  if (!title) return null;
  const node: MindmapNode = { title: title.slice(0, 60) };
  if (depth < 3 && Array.isArray(obj.children)) {
    const kids: MindmapNode[] = [];
    for (const child of obj.children.slice(0, 8)) {
      const kid = normalizeNode(child, depth + 1);
      if (kid) kids.push(kid);
    }
    if (kids.length > 0) node.children = kids;
  }
  return node;
}

export async function makeMindmap(
  settings: AppSettings,
  model: string,
  digest: string,
): Promise<Mindmap> {
  const root = await generateJSON(
    settings,
    model,
    STUDIO_SYSTEM,
    mindmapPrompt(digest),
    (raw) => {
      const obj = (raw || {}) as Record<string, unknown>;
      const node = normalizeNode(obj.root ?? obj, 1);
      if (!node) throw new ValidationError('Mindmap had no usable root');
      if (!node.children || node.children.length === 0) throw new ValidationError('Mindmap was too flat');
      return node;
    },
    0.6,
  );
  return { generatedAt: Date.now(), model, root };
}

// ---------- study guide ----------

export async function makeStudyGuide(
  settings: AppSettings,
  model: string,
  digest: string,
): Promise<StudyGuide> {
  return generateJSON(
    settings,
    model,
    STUDIO_SYSTEM,
    studyGuidePrompt(digest),
    (raw) => {
      const obj = (raw || {}) as Record<string, unknown>;
      const summary = asString(obj.summary);
      const terms = pairArray(obj.terms, 'term', 'definition', 12).map(
        (t) => ({ term: t.a, definition: t.b }) as TermItem,
      );
      const questions = pairArray(obj.questions, 'q', 'a', 10).map(
        (t) => ({ q: t.a, a: t.b }) as QaItem,
      );
      const quiz = pairArray(obj.quiz, 'q', 'a', 8).map((t) => ({ q: t.a, a: t.b }) as QaItem);
      if (!summary && terms.length === 0 && questions.length === 0) {
        throw new ValidationError('Study guide was empty');
      }
      return { generatedAt: Date.now(), model, summary, terms, questions, quiz };
    },
    0.45,
  );
}

// ---------- audio overview ----------

function normalizeTurns(v: unknown): AudioTurn[] {
  if (!Array.isArray(v)) return [];
  const out: AudioTurn[] = [];
  for (const item of v.slice(0, 60)) {
    if (!item || typeof item !== 'object') continue;
    const obj = item as Record<string, unknown>;
    const text = asString(obj.text) || asString(obj.line) || asString(obj.sentence);
    if (!text) continue;
    const rawHost = (asString(obj.host) || asString(obj.speaker) || 'A').toUpperCase();
    const host: 'A' | 'B' = rawHost.startsWith('B') || rawHost.includes('GUEST') || rawHost.includes('EXPERT') ? 'B' : 'A';
    out.push({ host, text: text.slice(0, 400) });
  }
  return out;
}

export async function makeAudio(
  settings: AppSettings,
  model: string,
  digest: string,
): Promise<AudioScript> {
  const turns = await generateJSON(
    settings,
    model,
    STUDIO_SYSTEM,
    audioPrompt(digest),
    (raw) => {
      const obj = (raw || {}) as Record<string, unknown>;
      const list = normalizeTurns(obj.turns ?? obj.dialogue ?? obj.script);
      if (list.length < 5) throw new ValidationError('Audio script was too short');
      return list;
    },
    0.7,
  );
  return { generatedAt: Date.now(), model, turns };
}

import { NextRequest, NextResponse } from 'next/server';
import { getNotebookMeta, getSourceText, listSources, loadSettings, loadStudio, saveStudio } from '@/lib/store';
import { listModels, pickModel } from '@/lib/ollama';
import { buildDigest } from '@/lib/prompts';
import { makeAudio, makeFlashcards, makeMindmap, makeStudyGuide } from '@/lib/studio';
import { StudioState } from '@/lib/types';

export const dynamic = 'force-dynamic';
export const maxDuration = 600;

type Ctx = { params: Promise<{ id: string; kind: string }> };

const KINDS = ['flashcards', 'mindmap', 'study-guide', 'audio'] as const;
type Kind = (typeof KINDS)[number];

export async function POST(req: NextRequest, ctx: Ctx) {
  const { id, kind } = await ctx.params;
  if (!KINDS.includes(kind as Kind)) {
    return NextResponse.json({ error: 'Unknown studio tool' }, { status: 400 });
  }
  const notebook = await getNotebookMeta(id);
  if (!notebook) return NextResponse.json({ error: 'Notebook not found' }, { status: 404 });

  const body = (await req.json().catch(() => ({}))) as { activeSourceIds?: unknown };
  const activeIds = Array.isArray(body.activeSourceIds) ? body.activeSourceIds.map(String) : [];

  const sources = (await listSources(id)).filter((s) => activeIds.includes(s.id));
  if (sources.length === 0) {
    return NextResponse.json({ error: 'Select at least one source first' }, { status: 400 });
  }

  const items: { name: string; text: string }[] = [];
  for (const src of sources) {
    const text = await getSourceText(id, src.id);
    if (text && text.trim()) items.push({ name: src.name, text });
  }
  if (items.length === 0) {
    return NextResponse.json({ error: 'The selected sources contain no text' }, { status: 400 });
  }

  const settings = await loadSettings();
  const health = await listModels(settings);
  if (!health.ok) {
    return NextResponse.json(
      { error: `Ollama is not reachable at ${settings.host} (${health.reason || 'no response'}).` },
      { status: 503 },
    );
  }
  const pick = pickModel(settings.model, health.models);
  const digest = buildDigest(items);

  try {
    const studio = await loadStudio(id);
    let key: keyof StudioState;
    if (kind === 'flashcards') {
      studio.flashcards = await makeFlashcards(settings, pick.model, digest);
      key = 'flashcards';
    } else if (kind === 'mindmap') {
      studio.mindmap = await makeMindmap(settings, pick.model, digest);
      key = 'mindmap';
    } else if (kind === 'study-guide') {
      studio.studyGuide = await makeStudyGuide(settings, pick.model, digest);
      key = 'studyGuide';
    } else {
      studio.audio = await makeAudio(settings, pick.model, digest);
      key = 'audio';
    }
    await saveStudio(id, studio);
    return NextResponse.json({ tool: key, artifact: studio[key], studio });
  } catch (err) {
    const message =
      err instanceof Error ? err.message : 'Generation failed — try regenerating';
    return NextResponse.json({ error: message }, { status: 502 });
  }
}

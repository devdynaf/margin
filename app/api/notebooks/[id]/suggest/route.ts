import { NextRequest, NextResponse } from 'next/server';
import { getNotebookMeta, loadSettings } from '@/lib/store';
import { generateJSON, listModels, pickModel } from '@/lib/ollama';
import { SUGGEST_SYSTEM, suggestUserTurn } from '@/lib/prompts';

export const dynamic = 'force-dynamic';
export const maxDuration = 120;

type Ctx = { params: Promise<{ id: string }> };

export async function POST(req: NextRequest, ctx: Ctx) {
  const { id } = await ctx.params;
  const notebook = await getNotebookMeta(id);
  if (!notebook) return NextResponse.json({ error: 'Notebook not found' }, { status: 404 });

  const body = (await req.json().catch(() => ({}))) as { question?: unknown; answer?: unknown };
  const question = String(body.question || '');
  const answer = String(body.answer || '');
  if (!question || !answer) return NextResponse.json({ questions: [] });

  const settings = await loadSettings();
  const health = await listModels(settings);
  if (!health.ok) return NextResponse.json({ questions: [] });
  const pick = pickModel(settings.model, health.models);

  try {
    const result = await generateJSON(
      settings,
      pick.model,
      SUGGEST_SYSTEM,
      suggestUserTurn(question, answer),
      (raw) => {
        const obj = (raw || {}) as Record<string, unknown>;
        const list = Array.isArray(obj.questions) ? obj.questions : [];
        const qs = list
          .filter((q): q is string => typeof q === 'string' && q.trim().length > 0)
          .map((q) => q.trim().slice(0, 120))
          .slice(0, 3);
        return qs;
      },
      0.8,
    );
    return NextResponse.json({ questions: result });
  } catch {
    return NextResponse.json({ questions: [] });
  }
}

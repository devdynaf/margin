import { NextResponse } from 'next/server';
import { loadSettings } from '@/lib/store';
import { findEmbedModel, listModels, pickModel } from '@/lib/ollama';

export const dynamic = 'force-dynamic';

export async function GET() {
  const settings = await loadSettings();
  const { ok, models, reason } = await listModels(settings);
  const pick = ok
    ? pickModel(settings.model, models)
    : { model: settings.model, fellBack: false };
  return NextResponse.json({
    ok,
    host: settings.host,
    models,
    model: settings.model,
    activeModel: pick.model,
    fellBack: pick.fellBack,
    embedModel: ok ? findEmbedModel(models) : null,
    reason,
  });
}

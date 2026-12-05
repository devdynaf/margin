import { NextRequest, NextResponse } from 'next/server';
import { loadSettings, saveSettings } from '@/lib/store';

export const dynamic = 'force-dynamic';

export async function GET() {
  return NextResponse.json(await loadSettings());
}

export async function PUT(req: NextRequest) {
  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const patch: Record<string, unknown> = {};
  if (typeof body.host === 'string' && body.host.trim()) patch.host = body.host.trim();
  if (typeof body.model === 'string' && body.model.trim()) patch.model = body.model.trim();
  if (body.temperature !== undefined) patch.temperature = Number(body.temperature);
  if (body.topK !== undefined) patch.topK = Number(body.topK);
  if (typeof body.suggestions === 'boolean') patch.suggestions = body.suggestions;
  const next = await saveSettings(patch);
  return NextResponse.json(next);
}

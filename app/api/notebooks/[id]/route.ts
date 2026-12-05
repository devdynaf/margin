import { NextRequest, NextResponse } from 'next/server';
import { deleteNotebook, loadState, renameNotebook } from '@/lib/store';

export const dynamic = 'force-dynamic';

type Ctx = { params: Promise<{ id: string }> };

export async function GET(_req: NextRequest, ctx: Ctx) {
  const { id } = await ctx.params;
  const state = await loadState(id);
  if (!state) return NextResponse.json({ error: 'Notebook not found' }, { status: 404 });
  return NextResponse.json(state);
}

export async function PATCH(req: NextRequest, ctx: Ctx) {
  const { id } = await ctx.params;
  const body = (await req.json().catch(() => ({}))) as { title?: string };
  const meta = await renameNotebook(id, String(body.title || ''));
  if (!meta) return NextResponse.json({ error: 'Notebook not found' }, { status: 404 });
  return NextResponse.json(meta);
}

export async function DELETE(_req: NextRequest, ctx: Ctx) {
  const { id } = await ctx.params;
  await deleteNotebook(id);
  return NextResponse.json({ ok: true });
}

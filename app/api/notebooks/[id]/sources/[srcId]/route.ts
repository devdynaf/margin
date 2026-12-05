import { NextRequest, NextResponse } from 'next/server';
import { deleteSource } from '@/lib/store';

export const dynamic = 'force-dynamic';

export async function DELETE(_req: NextRequest, ctx: { params: Promise<{ id: string; srcId: string }> }) {
  const { id, srcId } = await ctx.params;
  await deleteSource(id, srcId);
  return NextResponse.json({ ok: true });
}

import { NextRequest, NextResponse } from 'next/server';
import { getSourceText, listSources } from '@/lib/store';

export const dynamic = 'force-dynamic';

export async function GET(_req: NextRequest, ctx: { params: Promise<{ id: string; srcId: string }> }) {
  const { id, srcId } = await ctx.params;
  const text = await getSourceText(id, srcId);
  if (text === null) return NextResponse.json({ error: 'Source not found' }, { status: 404 });
  const sources = await listSources(id);
  const meta = sources.find((s) => s.id === srcId);
  return NextResponse.json({ name: meta?.name || 'source', text, chars: text.length });
}

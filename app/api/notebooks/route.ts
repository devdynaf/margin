import { NextRequest, NextResponse } from 'next/server';
import { createNotebook, listNotebooks } from '@/lib/store';

export const dynamic = 'force-dynamic';

export async function GET() {
  return NextResponse.json({ notebooks: await listNotebooks() });
}

export async function POST(req: NextRequest) {
  const body = (await req.json().catch(() => ({}))) as { title?: string };
  const meta = await createNotebook(String(body.title || '').trim() || 'Untitled notebook');
  return NextResponse.json(meta, { status: 201 });
}

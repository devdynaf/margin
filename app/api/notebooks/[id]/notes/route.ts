import { NextRequest, NextResponse } from 'next/server';
import { loadNotes, newId, saveNotes } from '@/lib/store';

export const dynamic = 'force-dynamic';

type Ctx = { params: Promise<{ id: string }> };

export async function GET(_req: NextRequest, ctx: Ctx) {
  const { id } = await ctx.params;
  return NextResponse.json({ notes: await loadNotes(id) });
}

export async function POST(req: NextRequest, ctx: Ctx) {
  const { id } = await ctx.params;
  const body = (await req.json().catch(() => ({}))) as { title?: unknown; content?: unknown };
  const content = String(body.content || '');
  const title = String(body.title || '').trim() || content.slice(0, 48).trim() || 'Untitled note';
  const now = Date.now();
  const notes = await loadNotes(id);
  const note = {
    id: newId(),
    title: title.slice(0, 80),
    content,
    createdAt: now,
    updatedAt: now,
  };
  notes.push(note);
  await saveNotes(id, notes);
  return NextResponse.json(note, { status: 201 });
}

export async function PUT(req: NextRequest, ctx: Ctx) {
  const { id } = await ctx.params;
  const body = (await req.json().catch(() => ({}))) as {
    noteId?: unknown;
    title?: unknown;
    content?: unknown;
  };
  const noteId = String(body.noteId || '');
  const notes = await loadNotes(id);
  const note = notes.find((n) => n.id === noteId);
  if (!note) return NextResponse.json({ error: 'Note not found' }, { status: 404 });
  if (typeof body.title === 'string' && body.title.trim()) note.title = body.title.trim().slice(0, 80);
  if (typeof body.content === 'string') note.content = body.content;
  note.updatedAt = Date.now();
  await saveNotes(id, notes);
  return NextResponse.json(note);
}

export async function DELETE(req: NextRequest, ctx: Ctx) {
  const { id } = await ctx.params;
  const noteId = req.nextUrl.searchParams.get('id') || '';
  const notes = (await loadNotes(id)).filter((n) => n.id !== noteId);
  await saveNotes(id, notes);
  return NextResponse.json({ ok: true });
}

import { NextRequest, NextResponse } from 'next/server';
import {
  getChunks,
  getNotebookMeta,
  listSources,
  loadChat,
  loadSettings,
  newId,
  saveChat,
} from '@/lib/store';
import { chatStream, embedTexts, findEmbedModel, listModels, pickModel, ChatTurn, StreamEvent } from '@/lib/ollama';
import { retrieve } from '@/lib/rag';
import { CHAT_SYSTEM, chatUserTurn, formatExcerpt } from '@/lib/prompts';
import { ChatMessage, Citation } from '@/lib/types';

export const dynamic = 'force-dynamic';
export const maxDuration = 300;

type Ctx = { params: Promise<{ id: string }> };

export async function POST(req: NextRequest, ctx: Ctx) {
  const { id } = await ctx.params;
  const notebook = await getNotebookMeta(id);
  if (!notebook) return NextResponse.json({ error: 'Notebook not found' }, { status: 404 });

  const body = (await req.json().catch(() => ({}))) as {
    message?: unknown;
    activeSourceIds?: unknown;
  };
  const question = String(body.message || '').trim();
  if (!question) return NextResponse.json({ error: 'Empty message' }, { status: 400 });
  const activeIds = Array.isArray(body.activeSourceIds)
    ? body.activeSourceIds.map(String)
    : [];

  const settings = await loadSettings();
  const health = await listModels(settings);
  if (!health.ok) {
    return NextResponse.json(
      {
        error: `Ollama is not reachable at ${settings.host} (${health.reason || 'no response'}). Start it with "ollama serve" and check Settings.`,
      },
      { status: 503 },
    );
  }
  const pick = pickModel(settings.model, health.models);

  const sources = await listSources(id);
  const nameOf = new Map(sources.map((s) => [s.id, s.name]));
  const chunks = await getChunks(id, activeIds);

  // Hybrid retrieval: lexical BM25 always; embeddings when a model is installed.
  let retrieved = retrieve(question, chunks, settings.topK, null);
  const embedModel = findEmbedModel(health.models);
  if (embedModel) {
    try {
      const [queryEmb] = await embedTexts(settings, embedModel, [question]);
      retrieved = retrieve(question, chunks, settings.topK, queryEmb);
    } catch {
      // keep lexical result
    }
  }

  const totalOf = new Map<string, number>();
  for (const c of chunks) totalOf.set(c.sourceId, (totalOf.get(c.sourceId) || 0) + 1);

  const citations: Citation[] = [];
  const excerptLines: string[] = [];
  retrieved.forEach((r, i) => {
    const n = i + 1;
    const sourceName = nameOf.get(r.chunk.sourceId) || 'source';
    citations.push({
      n,
      sourceId: r.chunk.sourceId,
      sourceName,
      chunkIdx: r.chunk.idx,
      start: r.chunk.start,
      end: r.chunk.end,
    });
    excerptLines.push(
      formatExcerpt(n, sourceName, r.chunk.idx, totalOf.get(r.chunk.sourceId) || 1, r.chunk.text),
    );
  });

  const existing = await loadChat(id);
  const history = existing.slice(-8);
  const userMsg: ChatMessage = { id: newId(), role: 'user', content: question, createdAt: Date.now() };
  await saveChat(id, [...existing, userMsg]);

  const messages: ChatTurn[] = [
    { role: 'system', content: CHAT_SYSTEM },
    ...history.map((m) => ({ role: m.role, content: m.content })),
    { role: 'user', content: chatUserTurn(excerptLines.join('\n\n'), question) },
  ];

  const encoder = new TextEncoder();
  const upstreamSignal = req.signal;
  const stream = new ReadableStream({
    async start(controller) {
      let closed = false;
      const send = (event: StreamEvent) => {
        if (closed) return;
        try {
          controller.enqueue(encoder.encode(JSON.stringify(event) + '\n'));
        } catch {
          closed = true;
        }
      };
      send({ type: 'meta', model: pick.model, citations });
      let full = '';
      try {
        for await (const ev of chatStream(settings, pick.model, messages, upstreamSignal)) {
          full += ev.content;
          send({ type: 'delta', text: ev.content });
        }
      } catch (err) {
        const aborted =
          upstreamSignal.aborted || (err instanceof Error && err.name === 'AbortError');
        if (!aborted) {
          send({ type: 'error', error: err instanceof Error ? err.message : 'Generation failed' });
        }
      }
      const assistant: ChatMessage = {
        id: newId(),
        role: 'assistant',
        content: full.trim() || '(no answer was generated)',
        createdAt: Date.now(),
        citations,
        model: pick.model,
        stopped: upstreamSignal.aborted,
      };
      const current = await loadChat(id);
      await saveChat(id, [...current, assistant]);
      send({ type: 'done', message: assistant });
      closed = true;
      controller.close();
    },
  });

  return new Response(stream, {
    headers: {
      'content-type': 'application/x-ndjson',
      'cache-control': 'no-store',
      'x-accel-buffering': 'no',
    },
  });
}

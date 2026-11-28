// Ollama HTTP client: model discovery, chat streaming, JSON generation, embeddings.
import { AppSettings } from './types';

const EMBED_MODEL_RE =
  /(nomic-embed|embed-text|all-minilm|bge-|mxbai-embed|arctic-embed|snowflake|jina-embed|granite-embedding|e5-)/i;

async function ollamaFetch(
  settings: AppSettings,
  apiPath: string,
  init?: RequestInit,
  timeoutMs = 300_000,
): Promise<Response> {
  const host = settings.host.replace(/\/+$/, '');
  return fetch(`${host}${apiPath}`, {
    ...init,
    cache: 'no-store',
    signal: init?.signal ?? AbortSignal.timeout(timeoutMs),
  });
}

export async function listModels(
  settings: AppSettings,
): Promise<{ ok: boolean; models: string[]; reason?: string }> {
  try {
    const res = await ollamaFetch(settings, '/api/tags', undefined, 4000);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const json = (await res.json()) as { models?: { name?: string; model?: string }[] };
    const models = (json.models || [])
      .map((m) => m.name || m.model || '')
      .filter(Boolean);
    return { ok: true, models };
  } catch (err) {
    const reason = err instanceof Error ? err.message : 'Ollama unreachable';
    return { ok: false, models: [], reason };
  }
}

/** Resolve the chat model to use: preferred model if installed, else the best small model present. */
export function pickModel(
  preferred: string,
  models: string[],
): { model: string; fellBack: boolean } {
  if (models.length === 0) return { model: preferred, fellBack: false };
  if (models.includes(preferred)) return { model: preferred, fellBack: false };
  const small = models.find((m) => /(gemma|qwen|llama|phi|smol|mistral|gpt-oss)/i.test(m) && /(1b|2b|3b|4b|1\.5b)/i.test(m));
  if (small) return { model: small, fellBack: true };
  return { model: models[0], fellBack: true };
}

export function findEmbedModel(models: string[]): string | null {
  return models.find((m) => EMBED_MODEL_RE.test(m)) || null;
}

export interface ChatTurn {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

export interface StreamEvent {
  type: 'meta' | 'delta' | 'done' | 'error';
  // meta
  citations?: unknown;
  model?: string;
  // delta
  text?: string;
  // done
  message?: unknown;
  // error
  error?: string;
}

/**
 * Stream a grounded chat answer. Yields assistant content deltas and returns
 * the full text via the final yield.
 */
export async function* chatStream(
  settings: AppSettings,
  model: string,
  messages: ChatTurn[],
  signal?: AbortSignal,
): AsyncGenerator<{ content: string }> {
  const res = await ollamaFetch(settings, '/api/chat', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      model,
      messages,
      stream: true,
      options: { temperature: settings.temperature, num_ctx: 8192 },
    }),
    signal,
  });
  if (!res.ok || !res.body) {
    const detail = await res.text().catch(() => '');
    throw new Error(`Ollama chat failed (${res.status}): ${detail.slice(0, 300)}`);
  }
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    let idx: number;
    while ((idx = buffer.indexOf('\n')) >= 0) {
      const line = buffer.slice(0, idx).trim();
      buffer = buffer.slice(idx + 1);
      if (!line) continue;
      let parsed: { message?: { content?: string }; error?: string };
      try {
        parsed = JSON.parse(line);
      } catch {
        continue;
      }
      if (parsed.error) throw new Error(parsed.error);
      const content = parsed.message?.content || '';
      if (content) yield { content };
    }
  }
}

/** Ask Ollama for a JSON object; validates shape via the caller's guard. Retries once on bad JSON. */
export async function generateJSON<T>(
  settings: AppSettings,
  model: string,
  system: string,
  user: string,
  validate: (value: unknown) => T,
  temperature = 0.5,
): Promise<T> {
  const attempt = async (userText: string): Promise<T> => {
    const res = await ollamaFetch(settings, '/api/chat', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        model,
        messages: [
          { role: 'system', content: system },
          { role: 'user', content: userText },
        ],
        stream: false,
        format: 'json',
        options: { temperature, num_ctx: 8192 },
      }),
    });
    if (!res.ok) {
      const detail = await res.text().catch(() => '');
      throw new Error(`Ollama request failed (${res.status}): ${detail.slice(0, 300)}`);
    }
    const json = (await res.json()) as { message?: { content?: string } };
    const raw = (json.message?.content || '').trim();
    const cleaned = raw.replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/i, '');
    let parsed: unknown;
    try {
      parsed = JSON.parse(cleaned);
    } catch {
      throw new Error('Model did not return valid JSON');
    }
    return validate(parsed);
  };
  try {
    return await attempt(user);
  } catch {
    return attempt(
      `${user}\n\nIMPORTANT: Your previous reply was not usable. Respond with ONLY a single valid JSON object and nothing else.`,
    );
  }
}

export async function embedTexts(
  settings: AppSettings,
  embedModel: string,
  texts: string[],
): Promise<number[][]> {
  const out: number[][] = [];
  const BATCH = 16;
  for (let i = 0; i < texts.length; i += BATCH) {
    const batch = texts.slice(i, i + BATCH);
    const res = await ollamaFetch(
      settings,
      '/api/embed',
      {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ model: embedModel, input: batch }),
      },
      120_000,
    );
    if (!res.ok) {
      const detail = await res.text().catch(() => '');
      throw new Error(`Embedding failed (${res.status}): ${detail.slice(0, 200)}`);
    }
    const json = (await res.json()) as { embeddings?: number[][] };
    const embs = json.embeddings || [];
    if (embs.length !== batch.length) throw new Error('Embedding count mismatch');
    out.push(...embs);
  }
  return out;
}

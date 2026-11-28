// Hybrid retrieval: BM25 (lexical) fused with embedding cosine similarity
// (semantic) via Reciprocal Rank Fusion. When no embedding model is
// installed, falls back to BM25 fused with char-3gram TF-IDF, which still
// adds robustness against wording/morphology differences at zero cost.
import { Chunk } from './types';

const STOPWORDS = new Set(
  ('a,an,and,are,as,at,be,by,for,from,has,have,he,her,his,how,i,in,is,it,its,of,on,or,that,the,their,them,then,there,these,' +
    'they,this,those,to,was,were,what,when,where,which,who,why,will,with,would,you,your,we,our,us,about,into,over,after,' +
    'before,between,both,but,can,could,did,do,does,each,if,just,me,more,most,no,nor,not,now,only,other,than,so,some,such').split(','),
);

function tokenize(text: string): string[] {
  return (text.toLowerCase().match(/[a-z0-9]+/g) || []).filter((t) => t.length > 1 && !STOPWORDS.has(t));
}

function bm25Rank(query: string, chunks: Chunk[]): Map<string, number> {
  const qTokens = tokenize(query);
  const ranks = new Map<string, number>();
  if (qTokens.length === 0 || chunks.length === 0) return ranks;

  // Document stats
  const docs = chunks.map((c) => tokenize(c.text));
  const avgdl = docs.reduce((s, d) => s + d.length, 0) / docs.length || 1;
  const df = new Map<string, number>();
  for (const tokens of docs) {
    for (const t of new Set(tokens)) df.set(t, (df.get(t) || 0) + 1);
  }
  const N = docs.length;
  const k1 = 1.4;
  const b = 0.72;

  const scores = chunks.map((chunk, i) => {
    const tokens = docs[i];
    const tf = new Map<string, number>();
    for (const t of tokens) tf.set(t, (tf.get(t) || 0) + 1);
    let score = 0;
    for (const q of qTokens) {
      const f = tf.get(q) || 0;
      if (f === 0) continue;
      const idf = Math.log(1 + (N - (df.get(q) || 0) + 0.5) / ((df.get(q) || 0) + 0.5));
      score += idf * ((f * (k1 + 1)) / (f + k1 * (1 - b + (b * tokens.length) / avgdl)));
    }
    // Boost exact-phrase hits strongly
    const lower = chunk.text.toLowerCase();
    if (query.trim().length > 8 && lower.includes(query.trim().toLowerCase())) score += 4;
    return { id: chunk.id, score };
  });

  scores.sort((a, b2) => b2.score - a.score);
  scores.forEach((s, i) => {
    if (s.score > 0) ranks.set(s.id, i + 1);
  });
  return ranks;
}

function charGrams(text: string, size = 3): Map<string, number> {
  const clean = ` ${text.toLowerCase().replace(/[^a-z0-9]+/g, ' ')} `;
  const grams = new Map<string, number>();
  for (let i = 0; i + size <= clean.length; i++) {
    const g = clean.slice(i, i + size);
    if (g.trim().length < size - 1) continue;
    grams.set(g, (grams.get(g) || 0) + 1);
  }
  return grams;
}

function cosWeighted(
  a: Map<string, number>,
  b: Map<string, number>,
  idfFor: (g: string) => number,
): number {
  let dotSum = 0;
  let na = 0;
  let nb = 0;
  for (const [g, x] of a) {
    const w = x * idfFor(g);
    na += w * w;
    const y = b.get(g);
    if (y) dotSum += w * y * idfFor(g);
  }
  for (const [g, y] of b) {
    nb += y * idfFor(g) * y * idfFor(g);
  }
  return dotSum / (Math.sqrt(na) * Math.sqrt(nb) || 1);
}

function tfidfRank(query: string, chunks: Chunk[]): Map<string, number> {
  const qVec = charGrams(query);
  const docVecs = chunks.map((c) => charGrams(c.text));
  const N = chunks.length;
  const df = new Map<string, number>();
  for (const v of docVecs) for (const g of v.keys()) df.set(g, (df.get(g) || 0) + 1);
  const idfFor = (g: string) => Math.log((N + 1) / ((df.get(g) || 0) + 0.5));
  const wq = new Map([...qVec].map(([g, x]) => [g, x * idfFor(g)]));
  const scores = docVecs.map((v, i) => ({ id: chunks[i].id, score: cosWeighted(wq, v, idfFor) }));
  scores.sort((a, b) => b.score - a.score);
  const ranks = new Map<string, number>();
  scores.forEach((s, i) => {
    if (s.score > 0.02) ranks.set(s.id, i + 1);
  });
  return ranks;
}

function vectorRank(queryEmb: number[], chunks: Chunk[]): Map<string, number> {
  const withEmb = chunks.filter((c) => c.embedding && c.embedding.length === queryEmb.length);
  const scores = withEmb.map((c) => ({ id: c.id, score: dot(queryEmb, c.embedding!) }));
  scores.sort((a, b) => b.score - a.score);
  const ranks = new Map<string, number>();
  scores.forEach((s, i) => ranks.set(s.id, i + 1));
  return ranks;
}

function dot(a: number[], b: number[]): number {
  let s = 0;
  for (let i = 0; i < a.length; i++) s += a[i] * b[i];
  return s;
}

export interface RetrievedChunk {
  chunk: Chunk;
  score: number;
}

/**
 * Fuse BM25 with vector (or TF-IDF fallback) rankings using Reciprocal Rank
 * Fusion and return the top-k chunks in a stable order.
 */
export function retrieve(
  query: string,
  chunks: Chunk[],
  k: number,
  queryEmbedding?: number[] | null,
): RetrievedChunk[] {
  if (chunks.length === 0) return [];
  const bm = bm25Rank(query, chunks);
  const hasVecs = queryEmbedding && chunks.some((c) => c.embedding);
  const sem = queryEmbedding && hasVecs ? vectorRank(queryEmbedding, chunks) : tfidfRank(query, chunks);

  const sources = [bm, sem];
  const fused = new Map<string, { chunk: Chunk; score: number }>();
  for (const ranking of sources) {
    for (const [id, rank] of ranking) {
      const chunk = chunks.find((c) => c.id === id)!;
      const entry = fused.get(id) || { chunk, score: 0 };
      entry.score += 1 / (60 + rank);
      fused.set(id, entry);
    }
  }
  // Chunks that matched nothing at all are excluded
  const ranked = [...fused.values()].sort((a, b) => b.score - a.score);
  return ranked.slice(0, k);
}

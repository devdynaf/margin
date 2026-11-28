// All model prompts in one place, tuned for small (2-3B) instruction models.

export const CHAT_SYSTEM = `You are Margin, a careful research assistant working offline. Answer using ONLY the numbered source excerpts provided in the conversation. After each sentence that relies on a source, add its excerpt number in square brackets, e.g. [2] or [1][3]. If the excerpts do not contain the answer, reply exactly: "I can't find that in the sources." followed by one short suggestion of what to look for. Keep answers under 220 words unless the user asks for more detail. Use short paragraphs or "-" bullets, never markdown headings. Never invent facts, names, numbers or quotes.`;

export function chatUserTurn(excerpts: string, question: string): string {
  return `Source excerpts:
${excerpts || '(none available)'}

Question: ${question}`;
}

export function formatExcerpt(
  n: number,
  sourceName: string,
  chunkIdx: number,
  total: number,
  text: string,
): string {
  return `[${n}] From "${sourceName}" (part ${chunkIdx + 1}/${total}):\n${text}`;
}

export const SUGGEST_SYSTEM = 'You suggest follow-up questions for a research chat. Reply with ONLY a JSON object, no prose.';

export function suggestUserTurn(question: string, answer: string): string {
  return `A user asked: "${question}" and received this answer: "${answer.slice(0, 700)}"

Suggest 3 short, specific follow-up questions the user could ask next about the sources. JSON schema: {"questions":["...","...","..."]} — each ≤ 12 words.`;
}

export const STUDIO_SYSTEM =
  'You are a study-materials generator. Reply with ONLY one valid JSON object, no markdown, no commentary.';

export function flashcardsPrompt(digest: string): string {
  return `Create 12 study flashcards covering the most important, testable facts and concepts in the material below. Spread them across the whole material, do not cluster on one part.

JSON schema: {"cards":[{"q":"...","a":"..."}]}
Rules: q is a specific question; a is a concise answer (max 35 words); no numbering inside q; plain text only.

MATERIAL:
${digest}`;
}

export function mindmapPrompt(digest: string): string {
  return `Build a mind map that organizes the material below into themes.

JSON schema: {"root":{"title":"...","children":[{"title":"...","children":[...]}]}}
Rules: exactly 3 levels deep (root -> branches -> leaves); at most 6 children per node; every title is at most 5 words; leaves have no "children" field; cover the whole material, not just the start.

MATERIAL:
${digest}`;
}

export function studyGuidePrompt(digest: string): string {
  return `Create a study guide from the material below.

JSON schema: {"summary":"...","terms":[{"term":"...","definition":"..."}],"questions":[{"q":"...","a":"..."}],"quiz":[{"q":"...","a":"..."}]}
Rules: summary is 3-5 sentences; 8-10 key terms with definitions (max 30 words each); 6-8 short-answer questions with model answers; 5 quiz questions with answers. Plain text only.

MATERIAL:
${digest}`;
}

export function audioPrompt(digest: string): string {
  return `Write a short two-host podcast discussion about the material below. Host A is curious and asks what a newcomer would ask; Host B explains, with concrete details from the material.

JSON schema: {"turns":[{"host":"A","text":"..."},{"host":"B","text":"..."}]}
Rules: 16-22 turns, alternating A and B; each turn max 45 words; open with a hook, end with a one-sentence takeaway; conversational, natural spoken English; no citations, no markdown, no stage directions.

MATERIAL:
${digest}`;
}

/** Build a bounded digest across sources: head of each, round-robin extra slices if budget allows. */
export function buildDigest(items: { name: string; text: string }[], cap = 9000): string {
  if (items.length === 0) return '';
  let out = '';
  const heads: string[] = [];
  const rest: string[] = [];
  for (const it of items) {
    heads.push(`===== SOURCE: ${it.name} =====\n${it.text.slice(0, 2400)}`);
    rest.push(it.text.slice(2400, 8000));
  }
  out = heads.join('\n\n');
  for (const r of rest) {
    if (out.length > cap) break;
    out += `\n\n${r}`;
  }
  return out.slice(0, cap + 4000);
}

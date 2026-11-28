// Shared types used by both server and client.

export interface NotebookMeta {
  id: string;
  title: string;
  createdAt: number;
  updatedAt: number;
}

export type SourceKind = 'pdf' | 'docx' | 'txt' | 'md' | 'text';

export interface SourceMeta {
  id: string;
  name: string;
  kind: SourceKind;
  bytes: number;
  chars: number;
  chunks: number;
  addedAt: number;
}

export interface Chunk {
  id: string;
  sourceId: string;
  idx: number; // index of the chunk within its source
  text: string;
  start: number; // offset in the source's full text
  end: number;
  embedding?: number[];
}

export interface Citation {
  n: number; // citation number as rendered in the message
  sourceId: string;
  sourceName: string;
  chunkIdx: number;
  start?: number; // offsets in the source's full text, for highlighting
  end?: number;
}

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  createdAt: number;
  citations?: Citation[];
  model?: string;
  stopped?: boolean;
}

export interface Note {
  id: string;
  title: string;
  content: string;
  createdAt: number;
  updatedAt: number;
}

export interface Flashcard {
  q: string;
  a: string;
}

export interface FlashcardDeck {
  generatedAt: number;
  model?: string;
  cards: Flashcard[];
  known: number[];
}

export interface MindmapNode {
  title: string;
  children?: MindmapNode[];
}

export interface Mindmap {
  generatedAt: number;
  model?: string;
  root: MindmapNode;
}

export interface TermItem {
  term: string;
  definition: string;
}

export interface QaItem {
  q: string;
  a: string;
}

export interface StudyGuide {
  generatedAt: number;
  model?: string;
  summary: string;
  terms: TermItem[];
  questions: QaItem[];
  quiz: QaItem[];
}

export interface AudioTurn {
  host: 'A' | 'B';
  text: string;
}

export interface AudioScript {
  generatedAt: number;
  model?: string;
  turns: AudioTurn[];
}

export interface StudioState {
  flashcards?: FlashcardDeck;
  mindmap?: Mindmap;
  studyGuide?: StudyGuide;
  audio?: AudioScript;
}

export interface NotebookState {
  meta: NotebookMeta;
  sources: SourceMeta[];
  chat: ChatMessage[];
  notes: Note[];
  studio: StudioState;
}

export interface AppSettings {
  host: string;
  model: string;
  temperature: number;
  topK: number;
  suggestions: boolean;
}

export interface HealthInfo {
  ok: boolean;
  host: string;
  models: string[];
  model: string;
  activeModel?: string;
  fellBack?: boolean;
  embedModel?: string | null;
  reason?: string;
}

export interface AddSourceError {
  name: string;
  error: string;
}

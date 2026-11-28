'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ArrowRight, BookOpen, Loader2, Plus, Settings, Trash2, TriangleAlert } from 'lucide-react';
import { api, relTime } from '@/lib/client';
import type { HealthInfo, NotebookMeta } from '@/lib/types';
import { ConfirmModal } from '@/components/ConfirmModal';
import { SettingsModal } from '@/components/SettingsModal';
import { useToast } from '@/components/Toasts';

export default function HomePage() {
  const router = useRouter();
  const { toast } = useToast();
  const [notebooks, setNotebooks] = useState<NotebookMeta[] | null>(null);
  const [health, setHealth] = useState<HealthInfo | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settings, setSettings] = useState<import('@/lib/types').AppSettings | null>(null);
  const [deleting, setDeleting] = useState<NotebookMeta | null>(null);
  const [creating, setCreating] = useState(false);

  const load = useCallback(async () => {
    try {
      const [{ notebooks: list }, h] = await Promise.all([
        api<{ notebooks: NotebookMeta[] }>('/api/notebooks'),
        api<HealthInfo>('/api/health'),
      ]);
      setNotebooks(list);
      setHealth(h);
    } catch (err) {
      setNotebooks([]);
      toast(err instanceof Error ? err.message : 'Could not load notebooks', 'error');
    }
  }, [toast]);

  useEffect(() => {
    load();
    api<import('@/lib/types').AppSettings>('/api/settings').then(setSettings).catch(() => {});
    const poll = setInterval(() => api<HealthInfo>('/api/health').then(setHealth).catch(() => {}), 20000);
    return () => clearInterval(poll);
  }, [load]);

  async function createNotebook() {
    setCreating(true);
    try {
      const meta = await api<NotebookMeta>('/api/notebooks', {
        method: 'POST',
        body: JSON.stringify({ title: 'Untitled notebook' }),
      });
      router.push(`/n/${meta.id}`);
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Could not create notebook', 'error');
      setCreating(false);
    }
  }

  async function removeNotebook() {
    if (!deleting) return;
    try {
      await api(`/api/notebooks/${deleting.id}`, { method: 'DELETE' });
      setNotebooks((cur) => (cur || []).filter((n) => n.id !== deleting.id));
      toast('Notebook deleted', 'success');
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Could not delete notebook', 'error');
    }
  }

  const statusLabel = health?.ok
    ? `${health.activeModel || health.model}${health.embedModel ? ' · hybrid' : ''}`
    : 'Ollama offline';

  return (
    <div className="min-h-dvh flex flex-col">
      <header className="flex items-center justify-between px-5 sm:px-8 h-14 border-b border-line flex-none">
        <div className="flex items-baseline gap-2.5">
          <span className="text-[15px] font-semibold tracking-tight">Margin</span>
          <span className="text-[11px] text-ink3 hidden sm:inline">offline research notebook</span>
        </div>
        <div className="flex items-center gap-2">
          <span className="pill" title={health?.ok ? `Model: ${health.activeModel}` : health?.reason || 'Ollama is not running'}>
            <span className={`dot ${health?.ok ? 'ok' : 'bad'}`} />
            <span className="num">{statusLabel}</span>
          </span>
          <button className="btn btn-ghost btn-icon" onClick={() => setSettingsOpen(true)} aria-label="Settings">
            <Settings size={15} />
          </button>
        </div>
      </header>

      <main className="flex-1 w-full max-w-[1060px] mx-auto px-5 sm:px-8 py-8">
        {!health?.ok && health && (
          <div className="card mb-6 px-4 py-3 flex items-start gap-3 border-warn/25 bg-warn/5">
            <TriangleAlert size={15} className="text-warn mt-0.5 shrink-0" />
            <div className="text-[12.5px] text-ink2 leading-relaxed">
              Ollama isn&apos;t reachable at <span className="font-mono text-ink">{health.host}</span>. Start it with{' '}
              <span className="font-mono text-ink">ollama serve</span>, then pull a small model:{' '}
              <span className="font-mono text-ink">ollama pull gemma2:2b</span>. You can change the server address in
              settings.
            </div>
          </div>
        )}

        <div className="flex items-center justify-between mb-5">
          <div>
            <h1 className="text-[19px] font-semibold tracking-tight">Notebooks</h1>
            <p className="text-[12.5px] text-ink3 mt-0.5">
              {notebooks === null
                ? 'Loading…'
                : notebooks.length === 0
                  ? 'Sources in, answers grounded — everything stays on this machine.'
                  : `${notebooks.length} notebook${notebooks.length === 1 ? '' : 's'}`}
            </p>
          </div>
          <button className="btn btn-primary" onClick={createNotebook} disabled={creating}>
            {creating ? <Loader2 size={13} className="spin" /> : <Plus size={14} />}
            New notebook
          </button>
        </div>

        {notebooks !== null && notebooks.length === 0 && (
          <div className="empty border border-line rounded-xl py-14 mt-4">
            <BookOpen size={22} className="text-ink3" />
            <p className="text-[13.5px] font-medium text-ink2 mt-2">No notebooks yet</p>
            <p className="text-[12.5px] max-w-[380px] leading-relaxed">
              A notebook holds your sources (PDF, DOCX, TXT, Markdown), a grounded chat, and study materials generated
              from them.
            </p>
          </div>
        )}

        <div className="grid gap-3 grid-cols-1 sm:grid-cols-2 lg:grid-cols-3">
          {(notebooks || []).map((nb) => (
            <div key={nb.id} className="relative group">
              <Link href={`/n/${nb.id}`} className="nb-card block pr-8">
                <div className="text-[13.5px] font-medium truncate">{nb.title}</div>
                <div className="flex items-center gap-1.5 mt-1.5 text-[11.5px] text-ink3">
                  <span>Updated {relTime(nb.updatedAt)}</span>
                </div>
                <div className="flex items-center gap-1 mt-3 text-[12px] text-accent opacity-0 group-hover:opacity-100 transition-opacity">
                  Open <ArrowRight size={12} />
                </div>
              </Link>
              <button
                className="absolute top-2.5 right-2.5 p-1.5 rounded-md text-ink3 hover:text-bad hover:bg-panel3 opacity-0 group-hover:opacity-100 focus-visible:opacity-100 transition-opacity"
                onClick={() => setDeleting(nb)}
                aria-label={`Delete ${nb.title}`}
              >
                <Trash2 size={14} />
              </button>
            </div>
          ))}
        </div>
      </main>

      <SettingsModal
        open={settingsOpen}
        onClose={() => setSettingsOpen(false)}
        settings={settings}
        health={health}
        onSaved={(s) => {
          setSettings(s);
          load();
        }}
      />
      <ConfirmModal
        open={deleting !== null}
        title="Delete notebook?"
        body={`"${deleting?.title || ''}" and all of its sources, chats and study materials will be removed from this machine. This cannot be undone.`}
        confirmLabel="Delete"
        danger
        onConfirm={removeNotebook}
        onClose={() => setDeleting(null)}
      />
    </div>
  );
}

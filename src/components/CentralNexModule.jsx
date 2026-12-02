import React, { useState } from 'react';
import {
  CalendarDays,
  Check,
  Clock3,
  House,
  MessageCircle,
  Plus,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { useLocalStorage } from '../lib/useLocalStorage';

const futureFeatures = [
  {
    title: 'WhatsApp',
    description: 'Converse com NEX e peça ajuda para suas tarefas.',
    icon: MessageCircle,
  },
  {
    title: 'Google Agenda',
    description: 'Organize reuniões e compromissos por mensagem.',
    icon: CalendarDays,
  },
  {
    title: 'Lembretes',
    description: 'Receba lembretes das coisas que pedir ao NEX.',
    icon: Clock3,
  },
  {
    title: 'Casa inteligente',
    description: 'Prepare o caminho para controlar sua casa com o NEX.',
    icon: House,
  },
];

export default function CentralNexModule() {
  const [notes, setNotes] = useLocalStorage('nexus_home_notes', []);
  const [message, setMessage] = useState('');

  const addNote = (event) => {
    event.preventDefault();
    const text = message.trim();
    if (!text) return;

    setNotes((currentNotes) => [
      {
        id: globalThis.crypto?.randomUUID?.() || `${Date.now()}-${Math.random().toString(36).slice(2)}`,
        text,
        createdAt: new Date().toISOString(),
        done: false,
      },
      ...currentNotes,
    ]);
    setMessage('');
  };

  const toggleNote = (id) => {
    setNotes((currentNotes) =>
      currentNotes.map((note) => note.id === id ? { ...note, done: !note.done } : note)
    );
  };

  const deleteNote = (id) => {
    setNotes((currentNotes) => currentNotes.filter((note) => note.id !== id));
  };

  return (
    <section className="space-y-8">
      <div className="relative overflow-hidden rounded-3xl border border-[#00ff87]/20 bg-gradient-to-br from-[#0d1b19] via-[#0b0f19] to-[#0b0f19] p-6 md:p-9">
        <div className="absolute -right-16 -top-20 h-64 w-64 rounded-full bg-[#00ff87]/[0.07] blur-3xl" />
        <div className="relative flex flex-col gap-6 md:flex-row md:items-center md:justify-between">
          <div className="max-w-2xl space-y-3">
            <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.2em] text-[#00ff87]">
              <Sparkles size={15} />
              Cérebro Nexus apresenta
            </div>
            <h1 className="text-3xl font-extrabold tracking-tight text-white md:text-4xl">
              Central <span className="text-gradient-neon">NEX</span>
            </h1>
            <p className="text-sm leading-6 text-[#94a3b8] md:text-base">
              NEX é seu assessor pessoal: uma nova forma de organizar tarefas, compromissos e
              recados, com espaço para evoluir junto com a sua casa inteligente.
            </p>
          </div>
          <div className="flex shrink-0 items-center gap-3 rounded-2xl border border-amber-400/20 bg-amber-400/[0.06] px-4 py-3">
            <span className="h-2.5 w-2.5 rounded-full bg-amber-400" />
            <div>
              <p className="text-xs font-bold text-amber-200">Integrações em preparação</p>
              <p className="mt-0.5 text-[11px] text-[#94a3b8]">WhatsApp e Google ainda não conectados</p>
            </div>
          </div>
        </div>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {futureFeatures.map(({ title, description, icon: Icon }) => (
          <article key={title} className="glass-card rounded-2xl p-5">
            <div className="mb-4 flex items-center justify-between">
              <span className="flex h-10 w-10 items-center justify-center rounded-xl border border-[#00ff87]/15 bg-[#00ff87]/[0.07] text-[#00ff87]">
                <Icon size={19} />
              </span>
              <span className="rounded-full border border-[#334155] bg-[#121927] px-2.5 py-1 text-[9px] font-semibold uppercase tracking-wider text-[#94a3b8]">
                Em preparação
              </span>
            </div>
            <h2 className="text-sm font-bold text-white">{title}</h2>
            <p className="mt-2 text-xs leading-5 text-[#64748b]">{description}</p>
          </article>
        ))}
      </div>

      <section className="glass-card rounded-3xl p-5 md:p-7">
        <div className="mb-5 flex flex-wrap items-start justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <House size={18} className="text-[#00ff87]" />
              <h2 className="text-lg font-bold text-white">Recados para ver em casa</h2>
            </div>
            <p className="mt-1 text-xs text-[#64748b]">
              Anote aqui algo que queira encontrar quando voltar. Os recados ficam salvos neste navegador.
            </p>
          </div>
          <span className="rounded-full border border-[#192234] bg-[#0d1320] px-3 py-1 text-xs text-[#94a3b8]">
            {notes.filter((note) => !note.done).length} pendentes
          </span>
        </div>

        <form onSubmit={addNote} className="flex flex-col gap-3 sm:flex-row">
          <label htmlFor="nex-home-note" className="sr-only">Escreva um recado para casa</label>
          <input
            id="nex-home-note"
            value={message}
            onChange={(event) => setMessage(event.target.value)}
            placeholder="Ex.: Não esquecer de pegar a encomenda"
            maxLength={280}
            required
            className="min-w-0 flex-1 rounded-xl border border-[#192234] bg-[#070b12] px-4 py-3 text-sm text-white outline-none transition focus:border-[#00ff87]/50"
          />
          <button
            type="submit"
            className="inline-flex items-center justify-center gap-2 rounded-xl bg-[#00ff87] px-5 py-3 text-sm font-bold text-[#06110b] transition hover:bg-[#10b981]"
          >
            <Plus size={17} />
            Adicionar recado
          </button>
        </form>

        <div className="mt-5 space-y-2">
          {notes.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-[#192234] px-4 py-8 text-center">
              <MessageCircle size={22} className="mx-auto text-[#475569]" />
              <p className="mt-2 text-sm font-medium text-[#94a3b8]">Nenhum recado por enquanto</p>
              <p className="mt-1 text-xs text-[#475569]">Seus recados aparecerão aqui.</p>
            </div>
          ) : (
            notes.map((note) => (
              <article
                key={note.id}
                className={`flex items-center gap-3 rounded-xl border border-[#192234] bg-[#0d1320] p-3 ${
                  note.done ? 'opacity-60' : ''
                }`}
              >
                <button
                  type="button"
                  onClick={() => toggleNote(note.id)}
                  aria-label={note.done ? 'Marcar recado como pendente' : 'Marcar recado como concluído'}
                  className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border transition ${
                    note.done
                      ? 'border-[#00ff87]/40 bg-[#00ff87]/10 text-[#00ff87]'
                      : 'border-[#334155] text-[#64748b] hover:border-[#00ff87]/40 hover:text-[#00ff87]'
                  }`}
                >
                  {note.done && <Check size={16} />}
                </button>
                <div className="min-w-0 flex-1">
                  <p className={`break-words text-sm text-white ${note.done ? 'line-through' : ''}`}>
                    {note.text}
                  </p>
                  <time className="mt-1 block text-[10px] text-[#64748b]" dateTime={note.createdAt}>
                    {new Date(note.createdAt).toLocaleString('pt-BR')}
                  </time>
                </div>
                <button
                  type="button"
                  onClick={() => deleteNote(note.id)}
                  aria-label="Excluir recado"
                  className="rounded-lg p-2 text-[#64748b] transition hover:bg-red-500/10 hover:text-red-400"
                >
                  <Trash2 size={16} />
                </button>
              </article>
            ))
          )}
        </div>
      </section>
    </section>
  );
}

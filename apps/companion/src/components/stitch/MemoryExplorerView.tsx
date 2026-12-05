import React, { useEffect, useState } from 'react';
import { Brain, Database, Plus, RefreshCw, Trash2, Zap } from 'lucide-react';
import { useMemory } from '../../hooks/useMemory';
import { API_BASE, fetchConversations } from '../../services/api';
import { ChatMessage, ConversationSummary } from '../../types/companion';

interface MemoryExplorerViewProps {
  recentMessages: ChatMessage[];
}

export const MemoryExplorerView: React.FC<MemoryExplorerViewProps> = ({
  recentMessages,
}) => {
  const { memories, loading, error, addMemory, deleteMemory, refresh } = useMemory({
    apiBaseUrl: API_BASE,
  });
  const [conversations, setConversations] = useState<ConversationSummary[]>([]);
  const [newFact, setNewFact] = useState('');
  const [newTag, setNewTag] = useState('semantic');

  useEffect(() => {
    fetchConversations(10).then(setConversations).catch(() => {});
  }, []);

  const handleAddFact = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = newFact.trim();
    if (!trimmed) return;
    const ok = await addMemory(trimmed, newTag ? [newTag] : []);
    if (ok) setNewFact('');
  };

  return (
    <div className="space-y-gutter-md max-w-[1600px] mx-auto">
      {/* Quick Add Semantic Memory Bar */}
      <div className="glass-card rounded-2xl p-4 border border-white/[0.07] flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold text-white">
            3-Tier Cognitive Memory Explorer
          </h2>
          <p className="text-xs text-slate-400">
            Inspect active Working context, Episodic conversation history, and Semantic long-term facts.
          </p>
        </div>

        <form onSubmit={handleAddFact} className="flex flex-wrap items-center gap-2">
          <input
            type="text"
            value={newFact}
            onChange={(e) => setNewFact(e.target.value)}
            placeholder="Store a new semantic fact..."
            className="w-60 sm:w-72 px-3.5 py-2 rounded-xl bg-dark-background/80 border border-white/[0.08] text-xs text-slate-100 placeholder-slate-500 focus:border-cyan-accent/50 outline-none"
          />
          <input
            type="text"
            value={newTag}
            onChange={(e) => setNewTag(e.target.value)}
            placeholder="tag"
            className="w-24 px-3 py-2 rounded-xl bg-dark-background/80 border border-white/[0.08] text-xs font-mono text-slate-200 outline-none"
          />
          <button
            type="submit"
            disabled={!newFact.trim()}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-cyan-accent text-dark-background text-xs font-semibold hover:opacity-90 disabled:opacity-40"
          >
            <Plus className="w-3.5 h-3.5" />
            Save Fact
          </button>
          <button
            type="button"
            onClick={() => {
              refresh();
              fetchConversations(10).then(setConversations).catch(() => {});
            }}
            className="p-2 rounded-xl bg-dark-surface-container border border-white/[0.08] text-slate-300 hover:text-white"
            title="Refresh memory tiers"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </form>
      </div>

      {error && (
        <div className="px-4 py-2.5 rounded-xl bg-rose-status/10 border border-rose-status/30 text-xs text-rose-status">
          {error}
        </div>
      )}

      {/* 3-Tier Columns */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-gutter-md">
        {/* Tier 1: Working Memory */}
        <div className="glass-card rounded-2xl border border-white/[0.07] flex flex-col overflow-hidden">
          <div className="px-4 py-3.5 border-b border-white/[0.06] flex items-center justify-between bg-dark-surface-container-low/50">
            <div className="flex items-center gap-2">
              <Zap className="w-4 h-4 text-cyan-accent" />
              <span className="text-xs font-mono uppercase tracking-wider text-white">
                Tier 1 • Working
              </span>
            </div>
            <span className="text-[11px] font-mono text-cyan-accent">
              {recentMessages.length} Turns
            </span>
          </div>
          <div className="p-4 space-y-2.5 max-h-[460px] overflow-y-auto">
            {recentMessages.length === 0 ? (
              <div className="text-xs text-slate-500 py-8 text-center">
                Active conversation window is empty.
              </div>
            ) : (
              recentMessages.slice(-8).map((msg) => (
                <div
                  key={msg.id}
                  className="p-3 rounded-xl bg-dark-surface-container-low/80 border border-white/[0.05] text-xs"
                >
                  <div className="text-[10px] font-mono uppercase text-cyan-accent mb-1">
                    {msg.sender}
                  </div>
                  <div className="text-slate-200 line-clamp-3">{msg.text}</div>
                </div>
              ))
            )}
          </div>
        </div>

        {/* Tier 2: Episodic Memory */}
        <div className="glass-card rounded-2xl border border-white/[0.07] flex flex-col overflow-hidden">
          <div className="px-4 py-3.5 border-b border-white/[0.06] flex items-center justify-between bg-dark-surface-container-low/50">
            <div className="flex items-center gap-2">
              <Brain className="w-4 h-4 text-violet-accent" />
              <span className="text-xs font-mono uppercase tracking-wider text-white">
                Tier 2 • Episodic
              </span>
            </div>
            <span className="text-[11px] font-mono text-violet-accent">
              {conversations.length} Sessions
            </span>
          </div>
          <div className="p-4 space-y-2.5 max-h-[460px] overflow-y-auto">
            {conversations.length === 0 ? (
              <div className="text-xs text-slate-500 py-8 text-center">
                No past sessions indexed yet.
              </div>
            ) : (
              conversations.map((conv) => (
                <div
                  key={conv.id}
                  className="p-3 rounded-xl bg-dark-surface-container-low/80 border border-white/[0.05] space-y-1"
                >
                  <div className="text-xs font-medium text-white truncate">
                    {conv.title || 'Untitled Session'}
                  </div>
                  <div className="text-[11px] text-slate-400 line-clamp-2">
                    Mode: {conv.mode}
                  </div>
                  <div className="text-[10px] font-mono text-slate-500">
                    {conv.message_count} messages
                  </div>
                </div>
              ))
            )}
          </div>
        </div>

        {/* Tier 3: Semantic Memory */}
        <div className="glass-card rounded-2xl border border-white/[0.07] flex flex-col overflow-hidden">
          <div className="px-4 py-3.5 border-b border-white/[0.06] flex items-center justify-between bg-dark-surface-container-low/50">
            <div className="flex items-center gap-2">
              <Database className="w-4 h-4 text-emerald-status" />
              <span className="text-xs font-mono uppercase tracking-wider text-white">
                Tier 3 • Semantic
              </span>
            </div>
            <span className="text-[11px] font-mono text-emerald-status">
              {memories.length} Facts
            </span>
          </div>
          <div className="p-4 space-y-2.5 max-h-[460px] overflow-y-auto">
            {memories.length === 0 ? (
              <div className="text-xs text-slate-500 py-8 text-center">
                No semantic memories stored yet.
              </div>
            ) : (
              memories.map((mem) => (
                <div
                  key={mem.id}
                  className="p-3 rounded-xl bg-dark-surface-container-low/80 border border-white/[0.05] flex items-start justify-between gap-2"
                >
                  <div className="space-y-1 min-w-0">
                    <div className="text-xs text-slate-200 leading-relaxed">
                      {mem.content}
                    </div>
                    <div className="text-[10px] font-mono text-slate-500">
                      {mem.tags || mem.source}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => deleteMemory(mem.id)}
                    className="p-1 text-slate-500 hover:text-rose-status shrink-0"
                    title="Delete fact"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))
            )}
          </div>
        </div>
      </div>
    </div>
  );
};

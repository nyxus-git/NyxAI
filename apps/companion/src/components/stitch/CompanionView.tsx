import React, { useEffect, useRef, useState } from 'react';
import {
  Camera,
  CheckCircle2,
  Cpu,
  Database,
  FileText,
  Globe,
  Image as ImageIcon,
  Loader2,
  Mic,
  Paperclip,
  Send,
  Sparkles,
  Square,
  X,
  XCircle,
} from 'lucide-react';
import {
  AssistantStyleMode,
  AvatarConfig,
  AvatarState,
  ChatMessage,
  KnowledgeDocument,
  SystemTelemetry,
} from '../../types/companion';
import { LipSyncLiveState } from '../../hooks/useAudioLipSync';
import { PendingToolAction, SendTextOptions } from '../../hooks/useVoiceWebSocket';
import { resolveAssetUrl, uploadKnowledgeFile } from '../../services/api';
import { DEFAULT_AVATAR_LANDMARKS } from '../../utils/faceLandmarks';
import { PhotoAvatarCanvas } from '../avatar/PhotoAvatarCanvas';
import { StylizedGirlCanvas } from '../avatar/StylizedGirlCanvas';
import { VrmAvatarCanvas } from '../avatar/VrmAvatarCanvas';
import { MarkdownMessage } from './MarkdownMessage';

const DEFAULT_STITCH_PORTRAIT =
  'https://images.unsplash.com/photo-1534528741775-53994a69daeb?auto=format&fit=crop&w=900&q=80';

interface CompanionViewProps {
  avatarConfig: AvatarConfig | null;
  avatarState: AvatarState;
  lipSync: LipSyncLiveState;
  voiceActive: boolean;
  voicePhase: string;
  liveSubtitle: string;
  messages: ChatMessage[];
  telemetry: SystemTelemetry | null;
  waitingJobsCount: number;
  pendingAction: PendingToolAction | null;
  isConnected: boolean;
  onToggleVoice: () => void;
  onSendVoiceTurn: () => void;
  onInterrupt: () => void;
  onSendMessage: (text: string, opts?: SendTextOptions) => void;
  onUploadPhoto: (file: File) => Promise<void>;
  onQuickChip: (action: string, promptText: string) => void;
  onApproveAction: () => void;
  onDismissAction: () => void;
}

const QUICK_CHIPS = [
  { label: 'Interview Prep', action: 'interview_prep', prompt: 'Prepare me for my AI Engineer interview tomorrow: quiz me on RAG, pgvector Hybrid Search, and LLM agents.' },
  { label: 'Check Arch Updates', action: 'arch_updates', prompt: 'Check my Arch Linux updates and summarize.' },
  { label: 'Scan Job Board', action: 'scan_jobs', prompt: 'Scan job boards for high-match AI & Systems roles.' },
  { label: 'Daily Digest', action: 'daily_digest', prompt: 'Give me my daily digest and priorities.' },
  { label: 'System Health', action: 'system_health', prompt: 'Run a full system health and telemetry check.' },
];

export const CompanionView: React.FC<CompanionViewProps> = ({
  avatarConfig,
  avatarState,
  lipSync,
  voiceActive,
  voicePhase,
  liveSubtitle,
  messages,
  telemetry,
  waitingJobsCount,
  pendingAction,
  isConnected,
  onToggleVoice,
  onSendVoiceTurn,
  onInterrupt,
  onSendMessage,
  onUploadPhoto,
  onQuickChip,
  onApproveAction,
  onDismissAction,
}) => {
  const [input, setInput] = useState('');
  const [uploading, setUploading] = useState(false);
  const [assistantMode, setAssistantMode] = useState<AssistantStyleMode>('auto');
  const [useWebSearch, setUseWebSearch] = useState(false);
  const [attachedDocs, setAttachedDocs] = useState<KnowledgeDocument[]>([]);
  const [pinnedDocs, setPinnedDocs] = useState<KnowledgeDocument[]>([]);
  const [docUploading, setDocUploading] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [isDragging, setIsDragging] = useState(false);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const docInputRef = useRef<HTMLInputElement | null>(null);
  const chatEndRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, liveSubtitle]);

  const portraitUrl =
    resolveAssetUrl(avatarConfig?.photo_url) ?? DEFAULT_STITCH_PORTRAIT;
  const resolvedModelUrl = resolveAssetUrl(avatarConfig?.model_url);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = input.trim();
    if (!trimmed && attachedDocs.length === 0) return;

    const activeDocs = attachedDocs.length > 0 ? attachedDocs : pinnedDocs;
    const finalPrompt =
      trimmed ||
      `Analyze the uploaded file(s) (${activeDocs.map((d) => d.filename).join(', ')}) and list all extracted details clearly.`;

    if (attachedDocs.length > 0) {
      setPinnedDocs((prev) => {
        const map = new Map(prev.map((d) => [d.id, d]));
        for (const d of attachedDocs) map.set(d.id, d);
        return Array.from(map.values());
      });
    }

    onSendMessage(finalPrompt, {
      assistantMode: activeDocs.length > 0 || useWebSearch ? 'expert' : assistantMode,
      documentIds: activeDocs.map((d) => d.id),
      useWebSearch,
      attachments: attachedDocs,
    });
    setInput('');
    setAttachedDocs([]);
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploading(true);
    try {
      await onUploadPhoto(file);
    } finally {
      setUploading(false);
      e.target.value = '';
    }
  };

  const ingestFiles = async (files: FileList | File[]) => {
    const list = Array.from(files);
    if (list.length === 0) return;
    setDocUploading(true);
    setUploadError(null);
    try {
      for (const f of list) {
        const res = await uploadKnowledgeFile(f);
        setAttachedDocs((prev) => [...prev, res.document]);
      }
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : 'Document ingestion failed.');
    } finally {
      setDocUploading(false);
    }
  };

  const handleDocChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files) {
      await ingestFiles(e.target.files);
    }
    e.target.value = '';
  };

  const agentsReady = telemetry?.agents?.length ?? 4;
  const ramPct =
    telemetry?.ram?.percent != null ? `${Math.round(telemetry.ram.percent)}%` : '34%';

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-gutter-md lg:h-[calc(100vh-5.5rem)] max-w-[1600px] mx-auto">
      {/* Left 5 Columns: Full-Height Avatar Stage + Voice Controls + Quick Actions */}
      <div className="lg:col-span-5 flex flex-col gap-gutter-md min-h-0 h-full">
        <div className="glass-card rounded-2xl overflow-hidden flex-1 flex flex-col relative border border-white/[0.07] min-h-[430px]">
          {/* Top Stage Overlay Bar */}
          <div className="absolute top-3 left-3 right-3 z-10 flex items-center justify-between">
            <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-full bg-dark-background/75 backdrop-blur-md border border-white/[0.1] text-xs font-mono">
              <span
                className={`w-2 h-2 rounded-full ${
                  avatarState === 'speaking'
                    ? 'bg-cyan-accent animate-ping'
                    : avatarState === 'listening'
                      ? 'bg-emerald-status animate-pulse'
                      : avatarState === 'thinking'
                        ? 'bg-violet-accent animate-pulse'
                        : 'bg-cyan-accent'
                }`}
              />
              <span className="text-slate-200 uppercase">
                Nyx • {avatarState}
              </span>
            </div>

            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              disabled={uploading}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-dark-background/75 backdrop-blur-md border border-white/[0.1] text-xs text-slate-200 hover:border-cyan-accent/50 hover:text-cyan-accent transition-colors"
            >
              <Camera className="w-3.5 h-3.5" />
              <span>{uploading ? 'Uploading...' : 'Change Photo'}</span>
            </button>
            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
              className="hidden"
              onChange={handleFileChange}
            />
          </div>

          {/* Live Animated Avatar Stage (Full-Height Photo 60fps / 3D VRM / Stylized) */}
          <div className="relative flex-1 min-h-[430px] w-full bg-dark-surface-container-low overflow-hidden flex items-center justify-center">
            {avatarConfig?.mode === 'vrm' && resolvedModelUrl ? (
              <VrmAvatarCanvas
                modelUrl={resolvedModelUrl}
                state={avatarState}
                mouthOpenRef={lipSync.mouthOpenRef}
                visemeRef={lipSync.visemeRef}
                audioEnergyRef={lipSync.audioEnergyRef}
              />
            ) : avatarConfig?.mode === 'stylized' ? (
              <StylizedGirlCanvas
                state={avatarState}
                mouthOpenRef={lipSync.mouthOpenRef}
                visemeRef={lipSync.visemeRef}
                audioEnergyRef={lipSync.audioEnergyRef}
              />
            ) : avatarConfig?.photo_url ? (
              <PhotoAvatarCanvas
                photoUrl={portraitUrl}
                landmarks={avatarConfig.landmarks ?? DEFAULT_AVATAR_LANDMARKS}
                state={avatarState}
                mouthOpenRef={lipSync.mouthOpenRef}
                visemeRef={lipSync.visemeRef}
                audioEnergyRef={lipSync.audioEnergyRef}
              />
            ) : (
              <img
                src={portraitUrl}
                alt="NyxAI Companion Avatar"
                className="w-full h-full object-cover object-top transition-transform duration-700 hover:scale-[1.02]"
              />
            )}
            <div className="pointer-events-none absolute inset-x-0 bottom-0 h-20 bg-gradient-to-t from-dark-background/80 to-transparent" />
          </div>

          {/* Voice Action Bar */}
          <div className="p-4 bg-dark-surface-container-low/60 border-t border-white/[0.06] flex items-center gap-2.5">
            <button
              type="button"
              onClick={onToggleVoice}
              className={`flex-1 flex items-center justify-center gap-2 py-2.5 px-4 rounded-xl text-sm font-medium transition-all ${
                voiceActive
                  ? 'bg-rose-status/20 text-rose-status border border-rose-status/40 hover:bg-rose-status/30'
                  : 'bg-gradient-to-r from-cyan-accent to-violet-accent text-dark-background font-semibold hover:opacity-95 shadow-[0_0_24px_rgba(34,211,238,0.25)]'
              }`}
            >
              <Mic className={`w-4 h-4 ${voiceActive ? 'animate-pulse' : ''}`} />
              <span>{voiceActive ? 'End Voice Session' : 'Voice Chat'}</span>
            </button>

            {voiceActive && (voicePhase === 'listening' || voicePhase === 'hearing') && (
              <button
                type="button"
                onClick={onSendVoiceTurn}
                className="px-3.5 py-2.5 rounded-xl bg-cyan-accent/15 border border-cyan-accent/40 text-cyan-accent hover:bg-cyan-accent/25 text-xs font-semibold transition-colors shrink-0"
                title="Send recorded voice immediately"
              >
                Send Voice
              </button>
            )}

            {avatarState === 'speaking' && (
              <button
                type="button"
                onClick={onInterrupt}
                className="px-3.5 py-2.5 rounded-xl bg-dark-surface-container border border-white/[0.1] text-slate-200 hover:text-rose-status hover:border-rose-status/40 transition-colors"
                title="Interrupt speaking"
              >
                <Square className="w-4 h-4 fill-current" />
              </button>
            )}
          </div>
        </div>

        {/* Quick Friend & Arch Actions */}
        <div className="glass-card rounded-2xl p-4 border border-white/[0.07]">
          <div className="flex items-center justify-between mb-3">
            <span className="text-xs font-mono uppercase tracking-wider text-slate-400">
              Quick Friend, Interview &amp; Arch Actions
            </span>
            <Sparkles className="w-3.5 h-3.5 text-cyan-accent" />
          </div>
          <div className="flex flex-wrap gap-2">
            {QUICK_CHIPS.map((chip) => (
              <button
                key={chip.action}
                type="button"
                onClick={() => onQuickChip(chip.action, chip.prompt)}
                className="px-3 py-1.5 rounded-lg text-xs font-medium bg-dark-surface-container-low hover:bg-cyan-accent/15 text-slate-300 hover:text-cyan-accent border border-white/[0.07] hover:border-cyan-accent/35 transition-all"
              >
                {chip.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Right 7 Columns: ChatGPT-Style Dual-Mode + PDF/Image RAG Conversation */}
      <div
        onDragOver={(e) => {
          e.preventDefault();
          setIsDragging(true);
        }}
        onDragLeave={() => setIsDragging(false)}
        onDrop={(e) => {
          e.preventDefault();
          setIsDragging(false);
          if (e.dataTransfer.files?.length) {
            void ingestFiles(e.dataTransfer.files);
          }
        }}
        className={`lg:col-span-7 glass-card rounded-2xl border flex flex-col h-[640px] lg:h-auto lg:min-h-[600px] overflow-hidden relative transition-colors ${
          isDragging ? 'border-cyan-accent bg-cyan-accent/5' : 'border-white/[0.07]'
        }`}
      >
        {/* Conversation Header + ChatGPT Persona Switcher */}
        <div className="px-5 py-3 border-b border-white/[0.06] flex flex-wrap items-center justify-between gap-2 bg-dark-surface-container-low/40">
          <div>
            <h2 className="text-sm font-semibold text-white">
              Companion &amp; Knowledge Studio
            </h2>
            <p className="text-[11px] font-mono text-slate-400">
              PostgreSQL pgvector RAG • PDF/Image OCR • Quick Web Search
            </p>
          </div>

          <div className="flex items-center gap-2">
            {/* Auto / Companion / Deep Expert Selector */}
            <div className="inline-flex items-center p-0.5 rounded-lg bg-dark-background/80 border border-white/[0.08] text-[11px] font-mono">
              {(['auto', 'companion', 'expert'] as const).map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => setAssistantMode(m)}
                  className={`px-2.5 py-1 rounded-md transition-colors capitalize ${
                    assistantMode === m
                      ? m === 'expert'
                        ? 'bg-violet-accent/25 text-violet-accent'
                        : 'bg-cyan-accent/20 text-cyan-accent'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {m === 'expert' ? 'Deep / Interview' : m}
                </button>
              ))}
            </div>

            <span
              className={`px-2.5 py-1 rounded-full text-[11px] font-mono border ${
                isConnected
                  ? 'bg-emerald-status/10 text-emerald-status border-emerald-status/30'
                  : 'bg-amber-status/10 text-amber-status border-amber-status/30'
              }`}
            >
              {isConnected ? 'WS CONNECTED' : 'HTTP MODE'}
            </span>
          </div>
        </div>

        {/* Inline 3-Stat Telemetry Strip */}
        <div className="px-5 pt-3.5">
          <div className="grid grid-cols-3 gap-2.5 p-2.5 rounded-xl bg-dark-surface-container-low/80 border border-white/[0.06]">
            <div className="text-center">
              <div className="text-[10px] font-mono text-slate-400 uppercase">Agents Ready</div>
              <div className="text-sm font-semibold text-cyan-accent mt-0.5 flex items-center justify-center gap-1">
                <Cpu className="w-3.5 h-3.5" />
                {agentsReady} Active
              </div>
            </div>
            <div className="text-center border-x border-white/[0.06]">
              <div className="text-[10px] font-mono text-slate-400 uppercase">System RAM</div>
              <div className="text-sm font-semibold text-violet-accent mt-0.5">{ramPct}</div>
            </div>
            <div className="text-center">
              <div className="text-[10px] font-mono text-slate-400 uppercase">Jobs Queued</div>
              <div className="text-sm font-semibold text-amber-status mt-0.5">
                {waitingJobsCount} Waiting
              </div>
            </div>
          </div>
        </div>

        {/* Pending Guardrail Confirmation Banner */}
        {pendingAction && (
          <div className="mx-5 mt-3 p-3.5 rounded-xl bg-amber-status/10 border border-amber-status/35 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <div className="text-xs font-mono text-amber-status uppercase">
                Guardrail Approval Required • {pendingAction.toolName}
              </div>
              <div className="text-xs text-slate-200 mt-0.5 font-mono">
                {JSON.stringify(pendingAction.arguments)}
              </div>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => onDismissAction()}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs bg-dark-surface-container text-slate-300 hover:text-white border border-white/[0.08]"
              >
                <XCircle className="w-3.5 h-3.5" />
                Skip
              </button>
              <button
                type="button"
                onClick={() => onApproveAction()}
                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-semibold bg-emerald-status text-dark-background hover:opacity-90"
              >
                <CheckCircle2 className="w-3.5 h-3.5" />
                Approve
              </button>
            </div>
          </div>
        )}

        {/* Messages Stream */}
        <div className="flex-1 overflow-y-auto px-5 py-4 space-y-3">
          {messages.length === 0 ? (
            <div className="h-full flex flex-col items-center justify-center text-center px-6 py-8">
              <div className="w-12 h-12 rounded-2xl bg-cyan-accent/10 border border-cyan-accent/30 flex items-center justify-center mb-3">
                <Sparkles className="w-6 h-6 text-cyan-accent" />
              </div>
              <p className="text-sm font-medium text-white">Hey! I’m Nyx.</p>
              <p className="text-xs text-slate-400 mt-1 max-w-md leading-relaxed">
                Chat casually like a friend, or attach a <span className="text-cyan-accent">PDF / Image / Resume</span> below to index into local <span className="text-violet-accent">PostgreSQL pgvector</span> and get ChatGPT-style interview answers &amp; quick web search.
              </p>
            </div>
          ) : (
            messages.map((msg) => {
              const isUser = msg.sender === 'user';
              return (
                <div
                  key={msg.id}
                  className={`flex ${isUser ? 'justify-end' : 'justify-start'}`}
                >
                  <div
                    className={`max-w-[88%] rounded-2xl px-4 py-3 text-sm border ${
                      isUser
                        ? 'bg-cyan-accent/15 border-cyan-accent/30 text-slate-100 rounded-br-sm'
                        : 'bg-dark-surface-container-low/90 border-white/[0.06] text-slate-200 rounded-bl-sm'
                    }`}
                  >
                    <MarkdownMessage
                      text={msg.text}
                      attachments={msg.attachments}
                      sources={msg.sources}
                      assistantMode={msg.assistantMode}
                    />
                    {msg.toolUsed && (
                      <div className="mt-1.5 text-[10px] font-mono text-slate-400">
                        Tool: {msg.toolUsed}
                      </div>
                    )}
                  </div>
                </div>
              );
            })
          )}
          <div ref={chatEndRef} />
        </div>

        {/* Upload Error / Drag Banner */}
        {uploadError && (
          <div className="mx-4 mb-2 px-3 py-2 rounded-xl bg-rose-status/15 border border-rose-status/35 text-xs text-rose-status flex items-center justify-between">
            <span>{uploadError}</span>
            <button type="button" onClick={() => setUploadError(null)} className="ml-3 text-white">
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {/* Attached & Pinned PDF / Image Chips Preview */}
        {(attachedDocs.length > 0 || pinnedDocs.length > 0 || docUploading) && (
          <div className="px-4 pt-2 flex flex-wrap items-center gap-2 border-t border-white/[0.06] bg-dark-surface-container-low/30">
            {attachedDocs.map((doc) => {
              const imgUrl = doc.file_type === 'image' ? resolveAssetUrl(doc.asset_url) : null;
              return (
                <div
                  key={doc.id}
                  className="inline-flex items-center gap-2 pl-2 pr-1.5 py-1 rounded-xl bg-dark-background/90 border border-cyan-accent/35 text-xs"
                >
                  {imgUrl ? (
                    <img src={imgUrl} alt={doc.filename} className="w-5 h-5 rounded object-cover" />
                  ) : doc.file_type === 'image' ? (
                    <ImageIcon className="w-3.5 h-3.5 text-cyan-accent" />
                  ) : (
                    <FileText className="w-3.5 h-3.5 text-violet-accent" />
                  )}
                  <span className="max-w-[140px] truncate text-slate-200">{doc.filename}</span>
                  <span className="inline-flex items-center gap-0.5 text-[10px] font-mono text-emerald-status">
                    <Database className="w-2.5 h-2.5" />
                    {doc.chunk_count}c
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      setAttachedDocs((prev) => prev.filter((d) => d.id !== doc.id))
                    }
                    className="p-0.5 rounded-full text-slate-400 hover:text-rose-status"
                    title="Detach"
                  >
                    <X className="w-3 h-3" />
                  </button>
                </div>
              );
            })}
            {attachedDocs.length === 0 &&
              pinnedDocs.map((doc) => (
                <div
                  key={`pin-${doc.id}`}
                  className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-violet-accent/15 border border-violet-accent/30 text-[11px] font-mono text-violet-accent"
                >
                  <FileText className="w-3 h-3" />
                  <span className="max-w-[150px] truncate">Active doc: {doc.filename}</span>
                  <button
                    type="button"
                    onClick={() =>
                      setPinnedDocs((prev) => prev.filter((d) => d.id !== doc.id))
                    }
                    className="p-0.5 hover:text-rose-status"
                    title="Unpin document from follow-ups"
                  >
                    <X className="w-3 h-3" />
                  </button>
                </div>
              ))}
            {docUploading && (
              <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl bg-violet-accent/15 border border-violet-accent/35 text-xs text-violet-accent font-mono">
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                Chunking &amp; embedding into pgvector...
              </div>
            )}
          </div>
        )}

        {/* ChatGPT-Style Composer (Attach PDF/Image + Web Search + Prompt Input) */}
        <form
          onSubmit={handleSubmit}
          className="p-4 border-t border-white/[0.06] bg-dark-surface-container-low/40"
        >
          <input
            ref={docInputRef}
            type="file"
            multiple
            accept=".pdf,.txt,.md,.markdown,.csv,.json,.yaml,.yml,.py,.ts,.tsx,.js,.jsx,.html,.css,.log,.sql,image/*"
            className="hidden"
            onChange={handleDocChange}
          />
          <div className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-full bg-dark-background/85 border border-white/[0.08] focus-within:border-cyan-accent/50 transition-colors">
            <button
              type="button"
              onClick={() => docInputRef.current?.click()}
              disabled={docUploading}
              className="p-2 rounded-full text-slate-400 hover:text-cyan-accent hover:bg-white/[0.06] transition-colors shrink-0"
              title="Upload PDF, Image, or Document to PostgreSQL pgvector"
            >
              <Paperclip className="w-4 h-4" />
            </button>

            <button
              type="button"
              onClick={() => setUseWebSearch((v) => !v)}
              className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-full text-[11px] font-mono border transition-all shrink-0 ${
                useWebSearch
                  ? 'bg-cyan-accent/20 text-cyan-accent border-cyan-accent/45'
                  : 'text-slate-400 border-transparent hover:text-slate-200 hover:bg-white/[0.05]'
              }`}
              title="Toggle Quick Web Search (DuckDuckGo)"
            >
              <Globe className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Search</span>
            </button>

            <input
              type="text"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder={
                attachedDocs.length > 0
                  ? 'Ask about your uploaded PDF / image...'
                  : 'Message Nyx, ask interview questions, or drop PDF/image...'
              }
              className="flex-1 bg-transparent border-none outline-none focus:ring-0 text-sm text-slate-100 placeholder-slate-500 px-1"
            />
            <button
              type="submit"
              disabled={!input.trim() && attachedDocs.length === 0}
              className="p-2 rounded-full bg-cyan-accent text-dark-background hover:opacity-90 disabled:opacity-35 transition-opacity shrink-0"
              title="Send message"
            >
              <Send className="w-4 h-4" />
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};

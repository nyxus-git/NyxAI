import React, { useEffect, useRef, useState } from 'react';
import {
  Camera,
  CheckCircle2,
  Cpu,
  Mic,
  Send,
  Sparkles,
  Square,
  XCircle,
} from 'lucide-react';
import {
  AvatarConfig,
  AvatarState,
  ChatMessage,
  SystemTelemetry,
} from '../../types/companion';
import { LipSyncLiveState } from '../../hooks/useAudioLipSync';
import { PendingToolAction } from '../../hooks/useVoiceWebSocket';
import { resolveAssetUrl } from '../../services/api';
import { DEFAULT_AVATAR_LANDMARKS } from '../../utils/faceLandmarks';
import { PhotoAvatarCanvas } from '../avatar/PhotoAvatarCanvas';
import { StylizedGirlCanvas } from '../avatar/StylizedGirlCanvas';
import { VrmAvatarCanvas } from '../avatar/VrmAvatarCanvas';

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
  onSendMessage: (text: string) => void;
  onUploadPhoto: (file: File) => Promise<void>;
  onQuickChip: (action: string, promptText: string) => void;
  onApproveAction: () => void;
  onDismissAction: () => void;
}

const QUICK_CHIPS = [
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
  const fileInputRef = useRef<HTMLInputElement | null>(null);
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
    if (!trimmed) return;
    onSendMessage(trimmed);
    setInput('');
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

  const agentsReady = telemetry?.agents?.length ?? 4;
  const ramPct =
    telemetry?.ram?.percent != null ? `${Math.round(telemetry.ram.percent)}%` : '34%';

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-gutter-md lg:h-[calc(100vh-5.5rem)] max-w-[1600px] mx-auto">
      {/* Left 5 Columns: Full-Height Avatar Stage + Voice Controls + Quick Actions */}
      <div className="lg:col-span-5 flex flex-col gap-gutter-md min-h-0 h-full">
        <div className="glass-card rounded-2xl overflow-hidden flex-1 flex flex-col relative border border-white/[0.07] min-h-[460px]">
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
              Quick Friend &amp; Arch Actions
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

      {/* Right 7 Columns: Companion Conversation */}
      <div className="lg:col-span-7 glass-card rounded-2xl border border-white/[0.07] flex flex-col h-[640px] lg:h-auto lg:min-h-[600px] overflow-hidden">
        {/* Conversation Header */}
        <div className="px-5 py-3.5 border-b border-white/[0.06] flex items-center justify-between bg-dark-surface-container-low/40">
          <div>
            <h2 className="text-sm font-semibold text-white">Companion Conversation</h2>
            <p className="text-[11px] font-mono text-slate-400">
              Local-first Supervisor • Wake-word &amp; Multi-Agent Swarm
            </p>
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

        {/* Inline 3-Stat Telemetry Strip */}
        <div className="px-5 pt-4">
          <div className="grid grid-cols-3 gap-2.5 p-3 rounded-xl bg-dark-surface-container-low/80 border border-white/[0.06]">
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
            <div className="h-full flex flex-col items-center justify-center text-center px-6 py-10">
              <div className="w-12 h-12 rounded-2xl bg-cyan-accent/10 border border-cyan-accent/30 flex items-center justify-center mb-3">
                <Sparkles className="w-6 h-6 text-cyan-accent" />
              </div>
              <p className="text-sm font-medium text-white">Hey! I’m Nyx.</p>
              <p className="text-xs text-slate-400 mt-1 max-w-sm leading-relaxed">
                Say “Hey Nyx” to boot the multi-agent swarm, or ask me to check Arch Linux updates, scan jobs, or recall memory.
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
                    className={`max-w-[85%] rounded-2xl px-4 py-2.5 text-sm leading-relaxed border ${
                      isUser
                        ? 'bg-cyan-accent/15 border-cyan-accent/30 text-slate-100 rounded-br-sm'
                        : 'bg-dark-surface-container-low/90 border-white/[0.06] text-slate-200 rounded-bl-sm'
                    }`}
                  >
                    <div className="whitespace-pre-wrap">{msg.text}</div>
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

        {/* Pill Composer */}
        <form
          onSubmit={handleSubmit}
          className="p-4 border-t border-white/[0.06] bg-dark-surface-container-low/40"
        >
          <div className="flex items-center gap-2 px-3.5 py-2 rounded-full bg-dark-background/80 border border-white/[0.08] focus-within:border-cyan-accent/50 transition-colors">
            <input
              type="text"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder="Message Nyx or type /swarm, /job, /arch..."
              className="flex-1 bg-transparent border-none outline-none focus:ring-0 text-sm text-slate-100 placeholder-slate-500"
            />
            <button
              type="submit"
              disabled={!input.trim()}
              className="p-2 rounded-full bg-cyan-accent text-dark-background hover:opacity-90 disabled:opacity-35 transition-opacity"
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

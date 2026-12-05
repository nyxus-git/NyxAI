import React, { useState } from 'react';
import {
  Bot,
  Briefcase,
  CheckCircle2,
  Cpu,
  Database,
  Play,
  ShieldAlert,
  Terminal,
  Trash2,
  XCircle,
} from 'lucide-react';
import { AgentLogEntry, JobItem, SystemTelemetry } from '../../types/companion';
import { PendingToolAction } from '../../hooks/useVoiceWebSocket';

export type AgentBootPhase = 'standby' | 'booting' | 'active';

interface MultiAgentHUDViewProps {
  telemetry: SystemTelemetry | null;
  agentStates: Record<string, AgentBootPhase>;
  logs: AgentLogEntry[];
  pendingAction: PendingToolAction | null;
  pendingJobs: JobItem[];
  onTriggerBootSequence: () => void;
  onDispatchSwarmTask: (task: string) => void;
  onClearLogs: () => void;
  onApproveAction: () => void;
  onDismissAction: () => void;
  onApproveJob: (jobId: string) => void;
  onSkipJob: (jobId: string) => void;
}

const AGENT_DEFINITIONS = [
  {
    id: 'planner',
    name: 'Planner Agent',
    role: 'Supervisor & Router',
    icon: Bot,
    accent: 'cyan',
    metric: '12ms route',
    task: 'Routing wake-word & swarm intents',
  },
  {
    id: 'arch_shell',
    name: 'Arch Shell Agent',
    role: 'System & Hyprland',
    icon: Cpu,
    accent: 'emerald',
    metric: 'pacman + systemd',
    task: 'Monitoring Wayland & telemetry',
  },
  {
    id: 'job_browser',
    name: 'Job Browser Agent',
    role: 'Playwright & Resume',
    icon: Briefcase,
    accent: 'violet',
    metric: 'arch_sys_2026.pdf',
    task: 'Matching & tailoring applications',
  },
  {
    id: 'memory_sync',
    name: 'Memory Sync',
    role: '3-Tier SQLite + Vector',
    icon: Database,
    accent: 'amber',
    metric: 'FTS5 + Episodic',
    task: 'Indexing conversation context',
  },
];

export const MultiAgentHUDView: React.FC<MultiAgentHUDViewProps> = ({
  agentStates,
  logs,
  pendingAction,
  pendingJobs,
  onTriggerBootSequence,
  onDispatchSwarmTask,
  onClearLogs,
  onApproveAction,
  onDismissAction,
  onApproveJob,
  onSkipJob,
}) => {
  const [swarmTask, setSwarmTask] = useState('');

  const handleDispatch = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = swarmTask.trim();
    if (!trimmed) return;
    onDispatchSwarmTask(trimmed);
    setSwarmTask('');
  };

  return (
    <div className="space-y-gutter-md max-w-[1600px] mx-auto">
      {/* Top Action Header */}
      <div className="glass-card rounded-2xl p-4 border border-white/[0.07] flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold text-white">
            4-Agent Swarm Orchestration
          </h2>
          <p className="text-xs text-slate-400">
            Watch every specialized agent boot one-by-one when you say “Hey Nyx” or dispatch a mission.
          </p>
        </div>

        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
          <form onSubmit={handleDispatch} className="flex items-center gap-2">
            <input
              type="text"
              value={swarmTask}
              onChange={(e) => setSwarmTask(e.target.value)}
              placeholder="Dispatch multi-agent task..."
              className="w-full sm:w-64 px-3.5 py-2 rounded-xl bg-dark-background/80 border border-white/[0.08] text-xs text-slate-100 placeholder-slate-500 focus:border-cyan-accent/50 outline-none"
            />
            <button
              type="submit"
              disabled={!swarmTask.trim()}
              className="px-3.5 py-2 rounded-xl bg-cyan-accent text-dark-background text-xs font-semibold hover:opacity-90 disabled:opacity-40 transition-opacity shrink-0"
            >
              Dispatch
            </button>
          </form>

          <button
            type="button"
            onClick={onTriggerBootSequence}
            className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl bg-violet-accent/20 text-violet-accent border border-violet-accent/40 hover:bg-violet-accent/30 text-xs font-medium transition-colors shrink-0"
          >
            <Play className="w-3.5 h-3.5 fill-current" />
            <span>Simulate “Hey Nyx” Boot</span>
          </button>
        </div>
      </div>

      {/* 4 Agent Cards */}
      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-gutter-md">
        {AGENT_DEFINITIONS.map((agent) => {
          const Icon = agent.icon;
          const phase = agentStates[agent.id] ?? 'standby';

          const badgeClass =
            phase === 'active'
              ? 'bg-emerald-status/15 text-emerald-status border-emerald-status/35'
              : phase === 'booting'
                ? 'bg-amber-status/15 text-amber-status border-amber-status/35'
                : 'bg-slate-500/15 text-slate-300 border-white/[0.08]';

          const barWidth =
            phase === 'active' ? 'w-full' : phase === 'booting' ? 'w-2/3 animate-pulse' : 'w-1/4';

          const barColor =
            agent.accent === 'cyan'
              ? 'bg-cyan-accent'
              : agent.accent === 'emerald'
                ? 'bg-emerald-status'
                : agent.accent === 'violet'
                  ? 'bg-violet-accent'
                  : 'bg-amber-status';

          return (
            <div
              key={agent.id}
              className="glass-card rounded-2xl p-4 border border-white/[0.07] flex flex-col justify-between gap-3"
            >
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-center gap-2.5">
                  <div className="w-9 h-9 rounded-xl bg-dark-surface-container-low border border-white/[0.08] flex items-center justify-center">
                    <Icon className="w-4 h-4 text-cyan-accent" />
                  </div>
                  <div>
                    <div className="text-sm font-semibold text-white">{agent.name}</div>
                    <div className="text-[11px] text-slate-400">{agent.role}</div>
                  </div>
                </div>
                <span
                  className={`px-2 py-0.5 rounded-full text-[10px] font-mono uppercase border ${badgeClass}`}
                >
                  {phase}
                </span>
              </div>

              <div className="text-xs text-slate-300">{agent.task}</div>

              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-[10px] font-mono text-slate-400">
                  <span>{agent.metric}</span>
                  <span>{phase === 'active' ? '100%' : phase === 'booting' ? '66%' : 'IDLE'}</span>
                </div>
                <div className="h-1.5 w-full rounded-full bg-dark-background/90 overflow-hidden">
                  <div
                    className={`h-full rounded-full transition-all duration-500 ${barWidth} ${barColor}`}
                  />
                </div>
              </div>
            </div>
          );
        })}
      </div>

      {/* Bottom 12-Col Split: Terminal Stream (7) + Approval Queue (5) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-gutter-md">
        {/* Live Agent Terminal Stream */}
        <div className="lg:col-span-7 glass-card rounded-2xl border border-white/[0.07] flex flex-col overflow-hidden">
          <div className="px-4 py-3 border-b border-white/[0.06] flex items-center justify-between bg-dark-surface-container-low/50">
            <div className="flex items-center gap-2">
              <Terminal className="w-4 h-4 text-cyan-accent" />
              <span className="text-xs font-mono uppercase tracking-wider text-slate-200">
                Live Agent Terminal Stream
              </span>
            </div>
            <button
              type="button"
              onClick={onClearLogs}
              className="inline-flex items-center gap-1 text-[11px] font-mono text-slate-400 hover:text-white"
            >
              <Trash2 className="w-3.5 h-3.5" />
              Clear
            </button>
          </div>
          <div className="bg-[#05070B] p-4 h-[320px] overflow-y-auto font-mono text-xs space-y-2">
            {logs.map((entry) => (
              <div key={entry.id} className="flex items-start gap-2 leading-relaxed">
                <span className="text-slate-600 shrink-0">{entry.timestamp}</span>
                <span className={`font-semibold shrink-0 ${entry.colorClass}`}>
                  [{entry.agent}]
                </span>
                <span className="text-slate-300">{entry.message}</span>
              </div>
            ))}
          </div>
        </div>

        {/* Approval & Guardrail Queue */}
        <div className="lg:col-span-5 glass-card rounded-2xl border border-white/[0.07] flex flex-col overflow-hidden">
          <div className="px-4 py-3 border-b border-white/[0.06] flex items-center justify-between bg-dark-surface-container-low/50">
            <div className="flex items-center gap-2">
              <ShieldAlert className="w-4 h-4 text-amber-status" />
              <span className="text-xs font-mono uppercase tracking-wider text-slate-200">
                Approval &amp; Guardrail Queue
              </span>
            </div>
            <span className="px-2 py-0.5 rounded-full text-[10px] font-mono bg-amber-status/15 text-amber-status border border-amber-status/30">
              {(pendingAction ? 1 : 0) + pendingJobs.length} Pending
            </span>
          </div>

          <div className="p-4 space-y-3 overflow-y-auto max-h-[320px]">
            {pendingAction && (
              <div className="p-3.5 rounded-xl bg-amber-status/10 border border-amber-status/30 space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-mono text-amber-status">
                    TOOL • {pendingAction.toolName}
                  </span>
                  <span className="text-[10px] font-mono text-slate-400">GUARDRAIL</span>
                </div>
                <p className="text-xs text-slate-200 font-mono">
                  {JSON.stringify(pendingAction.arguments)}
                </p>
                <div className="flex items-center justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => onDismissAction()}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs bg-dark-surface-container text-slate-300 border border-white/[0.08]"
                  >
                    <XCircle className="w-3.5 h-3.5" />
                    Reject
                  </button>
                  <button
                    type="button"
                    onClick={() => onApproveAction()}
                    className="inline-flex items-center gap-1 px-3 py-1 rounded-lg text-xs font-semibold bg-emerald-status text-dark-background"
                  >
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    Approve
                  </button>
                </div>
              </div>
            )}

            {pendingJobs.map((job) => (
              <div
                key={job.id}
                className="p-3.5 rounded-xl bg-dark-surface-container-low/80 border border-white/[0.06] space-y-2"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-white truncate">
                    {job.title}
                  </span>
                  <span className="text-[10px] font-mono text-cyan-accent shrink-0">
                    {job.match_score}% Match
                  </span>
                </div>
                <div className="text-[11px] text-slate-400">
                  {job.company} • {job.location} • Resume: {job.resume}
                </div>
                <div className="flex items-center justify-end gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => onSkipJob(job.id)}
                    className="px-2.5 py-1 rounded-lg text-xs bg-dark-surface-container text-slate-300 hover:text-white border border-white/[0.08]"
                  >
                    Skip
                  </button>
                  <button
                    type="button"
                    onClick={() => onApproveJob(job.id)}
                    className="px-3 py-1 rounded-lg text-xs font-semibold bg-cyan-accent text-dark-background hover:opacity-90"
                  >
                    Approve &amp; Apply
                  </button>
                </div>
              </div>
            ))}

            {!pendingAction && pendingJobs.length === 0 && (
              <div className="py-10 text-center text-xs text-slate-500">
                No guarded actions waiting for approval.
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};

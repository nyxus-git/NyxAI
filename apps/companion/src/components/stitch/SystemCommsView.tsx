import React, { useState } from 'react';
import {
  BatteryCharging,
  Cpu,
  HardDrive,
  Inbox,
  Layers,
  RefreshCw,
  Terminal,
} from 'lucide-react';
import { QuickActionResult, SystemTelemetry } from '../../types/companion';

interface SystemCommsViewProps {
  telemetry: SystemTelemetry | null;
  onRunProactiveSweep: () => Promise<void>;
  onRunQuickAction: (action: string) => Promise<QuickActionResult>;
}

const ROUTINES = [
  {
    id: 'arch_updates',
    name: 'Arch Pacman + AUR Audit',
    schedule: 'Every 6h • systemd timer',
    status: 'READY',
  },
  {
    id: 'job_digest',
    name: 'Job Board Semantic Scan',
    schedule: 'Daily 08:30 IST',
    status: 'READY',
  },
  {
    id: 'memory_compact',
    name: 'Episodic -> Semantic Consolidation',
    schedule: 'Nightly 02:00 IST',
    status: 'ACTIVE',
  },
];

export const SystemCommsView: React.FC<SystemCommsViewProps> = ({
  telemetry,
  onRunProactiveSweep,
  onRunQuickAction,
}) => {
  const [sweeping, setSweeping] = useState(false);
  const [runningId, setRunningId] = useState<string | null>(null);
  const [inboxItems, setInboxItems] = useState([
    {
      id: 'init-1',
      source: 'PROACTIVE SENTINEL',
      time: 'Standby',
      color: 'text-cyan-accent',
      text: 'Wake-word daemon is in low-RAM standby. Say “Hey Nyx” anytime to wake STT + Swarm.',
    },
    {
      id: 'init-2',
      source: 'JOB BROWSER AGENT',
      time: 'Queue Ready',
      color: 'text-violet-accent',
      text: 'Auto-apply queue synced cleanly with approval guardrails.',
    },
  ]);

  const handleSweep = async () => {
    setSweeping(true);
    try {
      await onRunProactiveSweep();
      setInboxItems((prev) => [
        {
          id: `${Date.now()}-sweep`,
          source: 'PROACTIVE SWEEP',
          time: 'Just now',
          color: 'text-emerald-status',
          text: 'Hardware telemetry, thermal thresholds, and due reminders audited cleanly.',
        },
        ...prev.slice(0, 6),
      ]);
    } finally {
      setSweeping(false);
    }
  };

  const handleTriggerRoutine = async (id: string, name: string) => {
    setRunningId(id);
    try {
      const res = await onRunQuickAction(id);
      setInboxItems((prev) => [
        {
          id: `${Date.now()}-${id}`,
          source: name.toUpperCase(),
          time: 'Just now',
          color: res.success ? 'text-cyan-accent' : 'text-rose-status',
          text: res.message,
        },
        ...prev.slice(0, 6),
      ]);
    } catch (err) {
      setInboxItems((prev) => [
        {
          id: `${Date.now()}-err`,
          source: name.toUpperCase(),
          time: 'Error',
          color: 'text-rose-status',
          text: err instanceof Error ? err.message : 'Routine execution failed.',
        },
        ...prev.slice(0, 6),
      ]);
    } finally {
      setRunningId(null);
    }
  };

  const cpuPct = telemetry?.cpu?.percent != null ? `${Math.round(telemetry.cpu.percent)}%` : '18%';
  const ramPct = telemetry?.ram?.percent != null ? `${Math.round(telemetry.ram.percent)}%` : '34%';
  const ramDetail =
    telemetry?.ram?.used_gb != null
      ? `${telemetry.ram.used_gb.toFixed(1)} / ${telemetry.ram.total_gb.toFixed(0)} GB`
      : '11.2 / 32 GB';
  const batteryPct =
    telemetry?.battery?.percent != null ? `${telemetry.battery.percent}%` : 'AC Power';
  const gpuName = telemetry?.gpu?.name || 'Local Compute';
  const gpuTemp =
    telemetry?.gpu?.temperature_c != null ? `${telemetry.gpu.temperature_c}°C` : '48°C';

  return (
    <div className="space-y-gutter-md max-w-[1600px] mx-auto">
      {/* 4 Telemetry Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-gutter-md">
        <div className="glass-card rounded-2xl p-4 border border-white/[0.07]">
          <div className="flex items-center justify-between text-xs font-mono text-slate-400">
            <span>KERNEL / CPU</span>
            <Cpu className="w-4 h-4 text-cyan-accent" />
          </div>
          <div className="text-2xl font-bold text-white mt-2">{cpuPct}</div>
          <div className="text-xs text-slate-400 mt-1">
            Uptime: {telemetry?.uptime || 'Active Session'}
          </div>
        </div>

        <div className="glass-card rounded-2xl p-4 border border-white/[0.07]">
          <div className="flex items-center justify-between text-xs font-mono text-slate-400">
            <span>COMPOSITOR / RAM</span>
            <Layers className="w-4 h-4 text-violet-accent" />
          </div>
          <div className="text-2xl font-bold text-white mt-2">{ramPct}</div>
          <div className="text-xs text-slate-400 mt-1">
            Hyprland Wayland • {ramDetail}
          </div>
        </div>

        <div className="glass-card rounded-2xl p-4 border border-white/[0.07]">
          <div className="flex items-center justify-between text-xs font-mono text-slate-400">
            <span>BATTERY</span>
            <BatteryCharging className="w-4 h-4 text-emerald-status" />
          </div>
          <div className="text-2xl font-bold text-white mt-2">{batteryPct}</div>
          <div className="text-xs text-slate-400 mt-1">
            {telemetry?.battery?.status || 'Optimal thermal profile'}
          </div>
        </div>

        <div className="glass-card rounded-2xl p-4 border border-white/[0.07]">
          <div className="flex items-center justify-between text-xs font-mono text-slate-400">
            <span>GPU / VRAM</span>
            <HardDrive className="w-4 h-4 text-amber-status" />
          </div>
          <div className="text-2xl font-bold text-white mt-2">{gpuTemp}</div>
          <div className="text-xs text-slate-400 mt-1 truncate">{gpuName}</div>
        </div>
      </div>

      {/* Scheduled Arch Routines + Comms & Digest Inbox */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-gutter-md">
        <div className="lg:col-span-6 glass-card rounded-2xl border border-white/[0.07] overflow-hidden">
          <div className="px-5 py-4 border-b border-white/[0.06] flex items-center justify-between bg-dark-surface-container-low/40">
            <div className="flex items-center gap-2">
              <Terminal className="w-4 h-4 text-cyan-accent" />
              <span className="text-sm font-semibold text-white">
                Scheduled Arch Routines
              </span>
            </div>
            <button
              type="button"
              onClick={handleSweep}
              disabled={sweeping}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-cyan-accent/15 text-cyan-accent border border-cyan-accent/35 hover:bg-cyan-accent/25"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${sweeping ? 'animate-spin' : ''}`} />
              Run Proactive Sweep
            </button>
          </div>
          <div className="divide-y divide-white/[0.06]">
            {ROUTINES.map((r) => (
              <div key={r.id} className="p-4 flex items-center justify-between gap-3">
                <div>
                  <div className="text-sm font-medium text-white">{r.name}</div>
                  <div className="text-xs font-mono text-slate-400 mt-0.5">
                    {r.schedule}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => handleTriggerRoutine(r.id, r.name)}
                  disabled={runningId === r.id}
                  className="px-3 py-1.5 rounded-lg text-xs font-mono bg-dark-surface-container text-slate-200 border border-white/[0.08] hover:border-cyan-accent/40 disabled:opacity-50"
                >
                  {runningId === r.id ? 'Running...' : 'Trigger'}
                </button>
              </div>
            ))}
          </div>
        </div>

        <div className="lg:col-span-6 glass-card rounded-2xl border border-white/[0.07] overflow-hidden">
          <div className="px-5 py-4 border-b border-white/[0.06] flex items-center justify-between bg-dark-surface-container-low/40">
            <div className="flex items-center gap-2">
              <Inbox className="w-4 h-4 text-violet-accent" />
              <span className="text-sm font-semibold text-white">
                Comms &amp; Digest Inbox
              </span>
            </div>
            <span className="text-[11px] font-mono text-slate-400">LOCAL DAEMON</span>
          </div>
          <div className="p-4 space-y-3 max-h-[320px] overflow-y-auto">
            {inboxItems.map((item) => (
              <div
                key={item.id}
                className="p-3.5 rounded-xl bg-dark-surface-container-low/80 border border-white/[0.06]"
              >
                <div className={`flex items-center justify-between text-[11px] font-mono ${item.color}`}>
                  <span>{item.source}</span>
                  <span>{item.time}</span>
                </div>
                <p className="text-xs text-slate-200 mt-1">{item.text}</p>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
};


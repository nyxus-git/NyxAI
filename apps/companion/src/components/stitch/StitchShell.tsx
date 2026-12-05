import React, { useState } from 'react';
import {
  Activity,
  Bot,
  Briefcase,
  ChevronLeft,
  ChevronRight,
  Cpu,
  Database,
  Mic,
  MicOff,
  Sliders,
  Square,
} from 'lucide-react';
import { HealthInfo, StitchTab, SystemTelemetry } from '../../types/companion';

interface StitchShellProps {
  activeTab: StitchTab;
  onSelectTab: (tab: StitchTab) => void;
  health: HealthInfo | null;
  telemetry: SystemTelemetry | null;
  voiceActive: boolean;
  voicePhase: string;
  waitingJobsCount: number;
  onToggleVoice: () => void;
  onStopAll: () => void;
  children: React.ReactNode;
}

const NAV_ITEMS: {
  id: StitchTab;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}[] = [
  { id: 'companion', label: 'Companion', icon: Bot },
  { id: 'hud', label: 'Multi-Agent HUD', icon: Cpu },
  { id: 'jobs', label: 'Job Agent', icon: Briefcase },
  { id: 'memory', label: 'Memory', icon: Database },
  { id: 'system', label: 'System & Comms', icon: Activity },
  { id: 'settings', label: 'Settings & Studio', icon: Sliders },
];

const TAB_TITLES: Record<StitchTab, string> = {
  companion: 'Companion & Voice Studio',
  hud: 'Multi-Agent Mission Control',
  jobs: 'Job Agent • Auto-Apply & Tracker',
  memory: 'Memory • 3-Tier Brain Explorer',
  system: 'System Telemetry, Routines & Inbox',
  settings: 'Settings & Companion Studio',
};

export const StitchShell: React.FC<StitchShellProps> = ({
  activeTab,
  onSelectTab,
  health,
  telemetry,
  voiceActive,
  voicePhase,
  waitingJobsCount,
  onToggleVoice,
  onStopAll,
  children,
}) => {
  const [collapsed, setCollapsed] = useState(false);
  const [justStopped, setJustStopped] = useState(false);

  const handleStopClick = () => {
    onStopAll();
    setJustStopped(true);
    window.setTimeout(() => setJustStopped(false), 1500);
  };

  const isOnline =
    health?.status === 'healthy' ||
    health?.status === 'ok' ||
    health?.status === 'degraded';
  const cpuPct = telemetry?.cpu?.percent != null ? `${Math.round(telemetry.cpu.percent)}%` : '--%';
  const ramText =
    telemetry?.ram?.used_gb != null
      ? `${telemetry.ram.used_gb.toFixed(1)}/${telemetry.ram.total_gb.toFixed(0)}G`
      : '--G';
  const modelName = health?.model ?? 'qwen2.5:14b';

  return (
    <div className="min-h-screen bg-dark-background text-slate-100 flex overflow-hidden relative">
      {/* Subtle Ambient Background Glow */}
      <div className="pointer-events-none fixed inset-0 overflow-hidden z-0">
        <div className="absolute -top-40 -left-40 w-96 h-96 rounded-full bg-cyan-accent/10 blur-[120px]" />
        <div className="absolute -bottom-40 -right-40 w-[28rem] h-[28rem] rounded-full bg-violet-accent/10 blur-[140px]" />
      </div>

      {/* Left Collapsible Mission Rail */}
      <aside
        className={`relative z-20 flex flex-col border-r border-white/[0.06] bg-dark-surface/90 backdrop-blur-xl transition-all duration-300 shrink-0 ${
          collapsed ? 'w-[68px]' : 'w-[220px]'
        }`}
      >
        {/* Brand Header */}
        <div className="h-14 px-3.5 flex items-center justify-between border-b border-white/[0.06]">
          <div className="flex items-center gap-2.5 overflow-hidden">
            <div className="w-8 h-8 rounded-lg bg-gradient-to-br from-cyan-accent/25 to-violet-accent/25 border border-cyan-accent/40 flex items-center justify-center shrink-0">
              <span className="w-2.5 h-2.5 rounded-full bg-cyan-accent animate-pulse shadow-[0_0_10px_#22D3EE]" />
            </div>
            {!collapsed && (
              <div className="leading-tight">
                <div className="font-semibold tracking-wider text-sm text-white">NYXAI</div>
                <div className="text-[10px] font-mono text-cyan-accent/80">OS COMPANION</div>
              </div>
            )}
          </div>
          <button
            type="button"
            onClick={() => setCollapsed((c) => !c)}
            className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-white/[0.06] transition-colors"
            title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          >
            {collapsed ? (
              <ChevronRight className="w-4 h-4" />
            ) : (
              <ChevronLeft className="w-4 h-4" />
            )}
          </button>
        </div>

        {/* Navigation Links */}
        <nav className="flex-1 py-3 px-2 space-y-1 overflow-y-auto">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onSelectTab(item.id)}
                title={collapsed ? item.label : undefined}
                className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-medium transition-all ${
                  active
                    ? 'bg-cyan-accent/15 text-cyan-accent border border-cyan-accent/30 shadow-[0_0_18px_rgba(34,211,238,0.12)]'
                    : 'text-slate-400 hover:text-slate-100 hover:bg-white/[0.04] border border-transparent'
                }`}
              >
                <Icon className={`w-4 h-4 shrink-0 ${active ? 'text-cyan-accent' : ''}`} />
                {!collapsed && (
                  <span className="truncate flex-1 text-left">{item.label}</span>
                )}
                {!collapsed && item.id === 'jobs' && waitingJobsCount > 0 && (
                  <span className="px-1.5 py-0.5 text-[10px] font-mono rounded-full bg-amber-status/20 text-amber-status border border-amber-status/30">
                    {waitingJobsCount}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        {/* Bottom Arch Environment Pill */}
        <div className="p-3 border-t border-white/[0.06]">
          <div
            className={`flex items-center gap-2 px-2.5 py-2 rounded-xl bg-dark-surface-container-low/80 border border-white/[0.05] ${
              collapsed ? 'justify-center' : ''
            }`}
          >
            <span className="w-2 h-2 rounded-full bg-emerald-status shrink-0" />
            {!collapsed && (
              <div className="text-[10px] font-mono text-slate-400 truncate">
                Arch Linux • Hyprland
              </div>
            )}
          </div>
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col min-w-0 relative z-10 h-screen overflow-hidden">
        {/* Top Status Bar */}
        <header className="h-14 px-gutter-md flex items-center justify-between gap-3 border-b border-white/[0.06] bg-dark-surface/75 backdrop-blur-md shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <h1 className="text-sm sm:text-base font-semibold text-white whitespace-nowrap truncate">
              {TAB_TITLES[activeTab]}
            </h1>
            <span
              className={`hidden sm:inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-mono border ${
                isOnline
                  ? 'bg-emerald-status/10 text-emerald-status border-emerald-status/30'
                  : 'bg-rose-status/10 text-rose-status border-rose-status/30'
              }`}
            >
              <span
                className={`w-1.5 h-1.5 rounded-full ${
                  isOnline ? 'bg-emerald-status animate-pulse' : 'bg-rose-status'
                }`}
              />
              {isOnline ? 'CORE ONLINE' : 'CONNECTING'}
            </span>
          </div>

          <div className="flex items-center gap-2 sm:gap-2.5 shrink-0">
            {/* Live Telemetry Chips */}
            <div className="hidden md:flex items-center gap-2 px-2.5 py-1 rounded-lg bg-dark-surface-container-low/90 border border-white/[0.06] text-[11px] font-mono text-slate-300">
              <span className="text-slate-500">CPU</span>
              <span className="text-cyan-accent">{cpuPct}</span>
              <span className="text-slate-600">|</span>
              <span className="text-slate-500">RAM</span>
              <span className="text-violet-accent">{ramText}</span>
            </div>

            <div className="hidden lg:flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-dark-surface-container-low/90 border border-white/[0.06] text-[11px] font-mono text-slate-300">
              <span className="w-1.5 h-1.5 rounded-full bg-violet-accent" />
              <span>{modelName}</span>
            </div>

            {/* Voice Toggle Pill */}
            <button
              type="button"
              onClick={onToggleVoice}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium border transition-all ${
                voiceActive
                  ? 'bg-cyan-accent/20 text-cyan-accent border-cyan-accent/40 shadow-[0_0_15px_rgba(34,211,238,0.2)]'
                  : 'bg-dark-surface-container text-slate-300 border-white/[0.08] hover:border-cyan-accent/40 hover:text-white'
              }`}
            >
              {voiceActive ? (
                <Mic className="w-3.5 h-3.5 animate-pulse" />
              ) : (
                <MicOff className="w-3.5 h-3.5 text-slate-400" />
              )}
              <span className="hidden sm:inline">
                {voiceActive ? `Voice: ${voicePhase}` : 'Wake "Hey Nyx"'}
              </span>
            </button>

            {/* Stop All / Interrupt */}
            <button
              type="button"
              onClick={handleStopClick}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium border transition-colors ${
                justStopped
                  ? 'bg-emerald-status/20 text-emerald-status border-emerald-status/40'
                  : 'bg-rose-status/15 text-rose-status border-rose-status/30 hover:bg-rose-status/25'
              }`}
              title="Stop voice / interrupt active agents"
            >
              <Square className="w-3 h-3 fill-current" />
              <span className="hidden sm:inline">
                {justStopped ? 'Stopped' : 'Stop All'}
              </span>
            </button>
          </div>
        </header>

        {/* Scrollable View Viewport */}
        <main className="flex-1 overflow-y-auto p-gutter-md">{children}</main>
      </div>
    </div>
  );
};

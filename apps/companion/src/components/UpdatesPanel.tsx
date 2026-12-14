import React from 'react';
import { Globe, ListChecks, Terminal, Trash2 } from 'lucide-react';
import {
  BrowserEntry,
  TaskEntry,
  TerminalLineEntry,
  UpdatesTab,
} from '../types/events';
import { BrowserFeed } from './BrowserFeed';
import { TaskList } from './TaskList';
import { TerminalView } from './TerminalView';

interface UpdatesPanelProps {
  activeTab: UpdatesTab;
  tasks: TaskEntry[];
  terminalLines: TerminalLineEntry[];
  browserFeed: BrowserEntry[];
  mode?: 'agent' | 'companion';
  openMobile: boolean;
  onSelectTab: (tab: UpdatesTab) => void;
  onClearUpdates?: (tab: UpdatesTab) => void;
}

export const UpdatesPanel: React.FC<UpdatesPanelProps> = ({
  activeTab,
  tasks,
  terminalLines,
  browserFeed,
  mode = 'agent',
  openMobile,
  onSelectTab,
  onClearUpdates,
}) => {
  const tabs: Array<{
    id: UpdatesTab;
    label: string;
    count: number;
    Icon: React.FC<{ className?: string }>;
  }> = [
    { id: 'tasks', label: 'Tasks', count: tasks.length, Icon: ListChecks },
    { id: 'terminal', label: 'Terminal', count: terminalLines.length, Icon: Terminal },
    { id: 'browser', label: 'Browser', count: browserFeed.length, Icon: Globe },
  ];
  const activeCount = tabs.find((t) => t.id === activeTab)?.count ?? 0;

  return (
    <aside
      className={`nyx-panel nyx-updates-col ${openMobile ? '' : 'is-collapsed-mobile'}`}
      aria-label="Live Updates (Display Only)"
    >
      <header className="border-b border-[#E7DFD6] px-3 pt-3 pb-2">
        <div className="mb-2 flex items-center justify-between gap-2">
          <h2 className="text-sm font-semibold text-[#1C1917]">Live Updates</h2>
          <div className="flex items-center gap-1.5">
            {onClearUpdates && activeCount > 0 && (
              <button
                type="button"
                onClick={() => onClearUpdates(activeTab)}
                aria-label={`Clear ${activeTab} history`}
                className="inline-flex items-center gap-1 rounded-full border border-[#E7DFD6] bg-white px-2 py-0.5 text-[10px] font-medium text-[#57534E] transition-colors hover:border-[#FB7185] hover:text-[#9F1239]"
              >
                <Trash2 className="h-2.5 w-2.5" aria-hidden="true" />
                <span>Clear</span>
              </button>
            )}
            <span className="rounded-full border border-[#E7DFD6] bg-[#FAF7F4] px-2 py-0.5 text-[10px] font-medium text-[#57534E]">
              Read-only
            </span>
          </div>
        </div>

        <div className="grid grid-cols-3 gap-1" role="tablist" aria-label="Update views">
          {tabs.map(({ id, label, count, Icon }) => {
            const active = activeTab === id;
            return (
              <button
                key={id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => onSelectTab(id)}
                className={`inline-flex items-center justify-center gap-1.5 rounded-xl border px-2 py-1.5 text-xs font-semibold transition-colors ${
                  active
                    ? 'border-[#FB7185] bg-[#FFF1F2] text-[#9F1239]'
                    : 'border-transparent bg-[#FAF7F4] text-[#57534E] hover:border-[#E7DFD6] hover:text-[#1C1917]'
                }`}
              >
                <Icon className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{label}</span>
                {count > 0 && (
                  <span className="rounded-full bg-white/80 px-1.5 text-[10px] font-bold text-[#1C1917]">
                    {count}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </header>

      <div className="min-h-0 flex-1 overflow-y-auto" role="tabpanel">
        {activeTab === 'tasks' && <TaskList tasks={tasks} mode={mode} />}
        {activeTab === 'terminal' && <TerminalView lines={terminalLines} mode={mode} />}
        {activeTab === 'browser' && <BrowserFeed items={browserFeed} mode={mode} />}
      </div>
    </aside>
  );
};


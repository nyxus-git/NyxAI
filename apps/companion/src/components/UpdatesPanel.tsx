import React from 'react';
import { ListChecks, Trash2 } from 'lucide-react';
import { TaskEntry } from '../types/events';
import { TaskList } from './TaskList';

interface UpdatesPanelProps {
  tasks: TaskEntry[];
  mode?: 'agent' | 'companion';
  openMobile: boolean;
  onClearTasks: () => void;
}

export const UpdatesPanel: React.FC<UpdatesPanelProps> = ({
  tasks,
  mode = 'agent',
  openMobile,
  onClearTasks,
}) => (
  <aside
    className={`nyx-panel nyx-updates-col ${openMobile ? '' : 'is-collapsed-mobile'}`}
    aria-label="Tasks"
  >
    <header className="flex items-center justify-between gap-2 border-b border-[#E7DFD6] px-4 py-3">
      <div className="flex items-center gap-2">
        <ListChecks className="h-4 w-4 text-[#FB7185]" aria-hidden="true" />
        <h2 className="text-sm font-semibold text-[#1C1917]">Tasks</h2>
      </div>
      {tasks.length > 0 && (
        <button
          type="button"
          onClick={onClearTasks}
          aria-label="Clear task history"
          className="inline-flex items-center gap-1 rounded-full border border-[#E7DFD6] bg-white px-2 py-0.5 text-[11px] font-medium text-[#57534E] transition-colors hover:border-[#FB7185] hover:text-[#9F1239]"
        >
          <Trash2 className="h-3 w-3" aria-hidden="true" />
          <span>Clear</span>
        </button>
      )}
    </header>

    <div className="min-h-0 flex-1 overflow-y-auto">
      <TaskList tasks={tasks} mode={mode} />
    </div>
  </aside>
);

import React from 'react';
import { ExternalLink, Globe } from 'lucide-react';
import { BrowserEntry } from '../types/events';

interface BrowserFeedProps {
  items: BrowserEntry[];
  mode?: 'agent' | 'companion';
}

export const BrowserFeed: React.FC<BrowserFeedProps> = ({ items, mode = 'agent' }) => {
  if (items.length === 0) {
    return (
      <div className="flex h-full flex-col items-center justify-center px-6 py-10 text-center">
        <p className="text-xs font-medium text-[#57534E]">No browser activity yet.</p>
        <p className="mt-1 text-[11px] text-[#57534E]/80">
          {mode === 'companion'
            ? 'Switch chat mode to Agent to search the web or open URLs and record browser history.'
            : 'Web searches and opened pages appear here and are saved in history.'}
        </p>
      </div>
    );
  }

  return (
    <ul className="space-y-2 p-3" aria-label="Browser activity updates">
      {items.map((item) => (
        <li
          key={item.id}
          className="rounded-xl border border-[#E7DFD6] bg-[#FAF7F4] p-3"
        >
          <div className="flex items-start gap-2">
            <Globe className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#92400E]" aria-hidden="true" />
            <div className="min-w-0 flex-1">
              <div className="flex items-center justify-between gap-2">
                <span className="rounded bg-[#FEFCE8] px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-[#854D0E]">
                  {item.action.replace(/_/g, ' ')}
                </span>
                <span className="text-[11px] text-[#57534E]">{item.timestamp}</span>
              </div>
              <p className="mt-1 break-words text-xs font-medium text-[#1C1917]">
                {item.title}
              </p>
              {item.url && (
                <a
                  href={item.url}
                  target="_blank"
                  rel="noreferrer"
                  className="mt-1 inline-flex items-center gap-1 break-all text-[11px] text-[#92400E] underline-offset-2 hover:underline"
                >
                  <span>{item.url}</span>
                  <ExternalLink className="h-3 w-3 shrink-0" aria-hidden="true" />
                </a>
              )}
            </div>
          </div>
        </li>
      ))}
    </ul>
  );
};


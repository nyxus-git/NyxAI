import React from 'react';

interface ConnectionBadgeProps {
  status: 'connecting' | 'open' | 'closed';
}

export const ConnectionBadge: React.FC<ConnectionBadgeProps> = ({ status }) => {
  const config =
    status === 'open'
      ? {
          dotClass: 'bg-emerald-500',
          label: 'Connected',
          pillClass: 'bg-emerald-50 text-emerald-800 border-emerald-200',
        }
      : status === 'connecting'
        ? {
            dotClass: 'bg-[#EAB308] animate-pulse',
            label: 'Connecting',
            pillClass: 'bg-[#FEFCE8] text-[#854D0E] border-[#FDE047]',
          }
        : {
            dotClass: 'bg-[#FB7185]',
            label: 'Reconnecting',
            pillClass: 'bg-[#FFF1F2] text-[#9F1239] border-[#FECDD3]',
          };

  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-medium ${config.pillClass}`}
      aria-label={`Connection status: ${config.label}`}
    >
      <span className={`h-2 w-2 rounded-full ${config.dotClass}`} aria-hidden="true" />
      <span>{config.label}</span>
    </span>
  );
};


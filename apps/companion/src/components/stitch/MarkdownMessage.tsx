import React from 'react';
import { ExternalLink, FileText, Globe } from 'lucide-react';
import { KnowledgeDocument, KnowledgeSourceCitation } from '../../types/companion';
import { resolveAssetUrl } from '../../services/api';

interface MarkdownMessageProps {
  text: string;
  attachments?: KnowledgeDocument[];
  sources?: KnowledgeSourceCitation[];
  assistantMode?: string;
}

function renderInline(line: string): React.ReactNode[] {
  const tokens = line.split(/(\*\*[^*]+\*\*|`[^`]+`|\[[^\]]+\]\([^)]+\))/g);
  return tokens.map((part, i) => {
    if (part.startsWith('**') && part.endsWith('**') && part.length > 4) {
      return (
        <strong key={i} className="font-semibold text-white">
          {part.slice(2, -2)}
        </strong>
      );
    }
    if (part.startsWith('`') && part.endsWith('`') && part.length > 2) {
      return (
        <code
          key={i}
          className="px-1.5 py-0.5 rounded bg-dark-background/80 border border-white/[0.08] font-mono text-[12px] text-cyan-accent"
        >
          {part.slice(1, -1)}
        </code>
      );
    }
    const linkMatch = part.match(/^\[([^\]]+)\]\((https?:\/\/[^)]+)\)$/);
    if (linkMatch) {
      return (
        <a
          key={i}
          href={linkMatch[2]}
          target="_blank"
          rel="noreferrer"
          className="text-cyan-accent underline hover:opacity-80"
        >
          {linkMatch[1]}
        </a>
      );
    }
    return <React.Fragment key={i}>{part}</React.Fragment>;
  });
}

export const MarkdownMessage: React.FC<MarkdownMessageProps> = ({
  text,
  attachments,
  sources,
  assistantMode,
}) => {
  // Split fenced code blocks first
  const blocks = (text || '').split(/(```[\s\S]*?```)/g);

  return (
    <div className="space-y-2">
      {/* User-attached files / images */}
      {attachments && attachments.length > 0 && (
        <div className="flex flex-wrap gap-2 pb-1">
          {attachments.map((att) => {
            const url = resolveAssetUrl(att.asset_url);
            if (att.file_type === 'image' && url) {
              return (
                <a
                  key={att.id}
                  href={url}
                  target="_blank"
                  rel="noreferrer"
                  className="block rounded-xl overflow-hidden border border-white/[0.15] max-w-[180px]"
                >
                  <img src={url} alt={att.filename} className="max-h-32 object-cover" />
                </a>
              );
            }
            return (
              <div
                key={att.id}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-dark-background/70 border border-white/[0.12] text-[11px] font-mono text-cyan-accent"
              >
                <FileText className="w-3.5 h-3.5 shrink-0" />
                <span className="truncate max-w-[160px]">{att.filename}</span>
                <span className="text-slate-400">({att.chunk_count}c)</span>
              </div>
            );
          })}
        </div>
      )}

      {/* Markdown body */}
      <div className="space-y-1.5 text-sm leading-relaxed">
        {blocks.map((block, bIdx) => {
          if (block.startsWith('```') && block.endsWith('```')) {
            const inner = block.slice(3, -3);
            const firstNl = inner.indexOf('\n');
            const lang = firstNl > 0 ? inner.slice(0, firstNl).trim() : '';
            const code = firstNl > 0 ? inner.slice(firstNl + 1) : inner;
            return (
              <div
                key={bIdx}
                className="rounded-xl overflow-hidden border border-white/[0.1] bg-[#05070B] my-2"
              >
                {lang && (
                  <div className="px-3 py-1 bg-white/[0.04] border-b border-white/[0.06] text-[10px] font-mono text-slate-400 uppercase">
                    {lang}
                  </div>
                )}
                <pre className="p-3 overflow-x-auto text-xs font-mono text-slate-200 leading-relaxed">
                  <code>{code}</code>
                </pre>
              </div>
            );
          }

          const lines = block.split('\n');
          return (
            <div key={bIdx} className="space-y-1">
              {lines.map((line, lIdx) => {
                const trimmed = line.trim();
                if (!trimmed) return <div key={lIdx} className="h-1" />;

                if (trimmed.startsWith('### ')) {
                  return (
                    <h4 key={lIdx} className="text-sm font-semibold text-cyan-accent pt-1">
                      {renderInline(trimmed.slice(4))}
                    </h4>
                  );
                }
                if (trimmed.startsWith('## ') || trimmed.startsWith('# ')) {
                  const content = trimmed.replace(/^#{1,3}\s+/, '');
                  return (
                    <h3 key={lIdx} className="text-base font-semibold text-white pt-1.5">
                      {renderInline(content)}
                    </h3>
                  );
                }
                if (/^[-*•]\s+/.test(trimmed)) {
                  return (
                    <div key={lIdx} className="flex items-start gap-2 pl-1">
                      <span className="text-cyan-accent mt-1.5 w-1.5 h-1.5 rounded-full bg-cyan-accent shrink-0" />
                      <div className="flex-1">{renderInline(trimmed.replace(/^[-*•]\s+/, ''))}</div>
                    </div>
                  );
                }
                const numMatch = trimmed.match(/^(\d+[.)])\s+(.*)$/);
                if (numMatch) {
                  return (
                    <div key={lIdx} className="flex items-start gap-2 pl-1">
                      <span className="text-violet-accent font-mono text-xs mt-0.5 shrink-0">
                        {numMatch[1]}
                      </span>
                      <div className="flex-1">{renderInline(numMatch[2])}</div>
                    </div>
                  );
                }
                return <p key={lIdx}>{renderInline(line)}</p>;
              })}
            </div>
          );
        })}
      </div>

      {/* Mode / Citations footer */}
      {(assistantMode === 'expert' || (sources && sources.length > 0)) && (
        <div className="pt-2 mt-2 border-t border-white/[0.06] flex flex-wrap items-center gap-1.5">
          {assistantMode === 'expert' && (
            <span className="px-2 py-0.5 rounded-full text-[10px] font-mono bg-violet-accent/15 text-violet-accent border border-violet-accent/30">
              EXPERT / RAG
            </span>
          )}
          {sources?.map((src, idx) =>
            src.kind === 'web' && src.url ? (
              <a
                key={idx}
                href={src.url}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-mono bg-cyan-accent/10 text-cyan-accent border border-cyan-accent/25 hover:bg-cyan-accent/20"
              >
                <Globe className="w-2.5 h-2.5" />
                <span className="truncate max-w-[140px]">{src.title}</span>
                <ExternalLink className="w-2.5 h-2.5" />
              </a>
            ) : (
              <span
                key={idx}
                title={src.snippet}
                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-mono bg-emerald-status/10 text-emerald-status border border-emerald-status/25"
              >
                <FileText className="w-2.5 h-2.5" />
                <span>
                  {src.title}
                  {src.page ? ` • p.${src.page}` : ''}
                </span>
              </span>
            )
          )}
        </div>
      )}
    </div>
  );
};


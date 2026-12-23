import React from 'react';

const INLINE_RE = /(\*\*[^*\n]+\*\*|`[^`\n]+`|https?:\/\/[^\s<>()]+[^\s<>().,;:!?'"])/g;

function renderInline(text: string): React.ReactNode[] {
  return text.split(INLINE_RE).map((part, i) => {
    if (i % 2 === 0) return part;
    if (part.startsWith('**')) return <strong key={i}>{part.slice(2, -2)}</strong>;
    if (part.startsWith('`')) {
      return (
        <code key={i} className="rounded bg-black/5 px-1 font-mono text-[0.9em]">
          {part.slice(1, -1)}
        </code>
      );
    }
    return (
      <a key={i} href={part} target="_blank" rel="noreferrer" className="underline break-all">
        {part}
      </a>
    );
  });
}

/** Renders code blocks, bold, inline code and links. Output is React nodes, never raw HTML. */
export const MessageText: React.FC<{ text: string }> = ({ text }) => (
  <>
    {text.split(/```(?:[\w-]*\n)?/).map((block, i) =>
      i % 2 === 1 ? (
        <pre
          key={i}
          className="my-1.5 max-h-72 overflow-auto whitespace-pre rounded-lg bg-[#292524] p-2.5 font-mono text-xs text-[#F5F5F4]"
        >
          {block.replace(/\n$/, '')}
        </pre>
      ) : (
        <span key={i}>{renderInline(block)}</span>
      )
    )}
  </>
);

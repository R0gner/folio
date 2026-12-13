import type { Nodes, Root } from 'mdast';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { cn } from '@/lib/cn';

/** HTML comments are notes for whoever edits the Markdown (the rules template has them), never content. */
function dropComments(node: Nodes) {
  if (!('children' in node)) return;
  node.children = node.children.filter((child) => !(child.type === 'html' && child.value.trim().startsWith('<!--')));
  node.children.forEach(dropComments);
}

const remarkDropComments = () => (tree: Root) => dropComments(tree);

interface MarkdownViewProps {
  content: string;
  className?: string;
}

/**
 * Canonical GFM Markdown renderer styled for Linear Dark Mode & Notion Light Mode
 * with WCAG AA contrast across headings, tables, lists, code blocks, and blockquotes.
 */
export function MarkdownView({ content, className }: MarkdownViewProps) {
  return (
    <div
      className={cn(
        'select-text rounded-lg border border-border bg-bg p-4 md:p-5 text-fg break-words',
        className,
      )}
    >
      <ReactMarkdown
        remarkPlugins={[remarkGfm, remarkDropComments]}
        components={{
          h1: ({ children }) => (
            <h1 className="text-base font-semibold tracking-tight text-fg border-b border-border pb-1.5 mb-3 mt-1 first:mt-0">
              {children}
            </h1>
          ),
          h2: ({ children }) => (
            <h2 className="text-sm font-semibold tracking-tight text-fg mt-5 mb-2 first:mt-0">
              {children}
            </h2>
          ),
          h3: ({ children }) => (
            <h3 className="text-xs font-semibold uppercase tracking-wide text-fg-muted mt-4 mb-1.5">
              {children}
            </h3>
          ),
          p: ({ children }) => (
            <p className="text-xs sm:text-[13px] text-fg leading-relaxed my-2">{children}</p>
          ),
          ul: ({ children }) => (
            <ul className="list-disc pl-5 my-2 space-y-1 text-xs sm:text-[13px] text-fg leading-relaxed">
              {children}
            </ul>
          ),
          ol: ({ children }) => (
            <ol className="list-decimal pl-5 my-2 space-y-1 text-xs sm:text-[13px] text-fg leading-relaxed">
              {children}
            </ol>
          ),
          li: ({ children }) => <li className="text-fg">{children}</li>,
          strong: ({ children }) => <strong className="font-semibold text-fg">{children}</strong>,
          em: ({ children }) => <em className="italic text-fg-muted">{children}</em>,
          hr: () => <hr className="my-4 border-border" />,
          blockquote: ({ children }) => (
            <blockquote className="border-l-2 border-accent/60 pl-3 py-1 my-2.5 text-xs sm:text-[13px] text-fg-muted bg-surface-subtle/60 rounded-r">
              {children}
            </blockquote>
          ),
          a: ({ href, children }) => (
            <a
              href={href}
              target="_blank"
              rel="noopener noreferrer"
              className="text-accent hover:underline underline-offset-4"
            >
              {children}
            </a>
          ),
          pre: ({ children }) => (
            <pre className="my-2.5 rounded-lg border border-border bg-surface-subtle p-3 overflow-x-auto text-[11px] font-mono text-fg leading-relaxed">
              {children}
            </pre>
          ),
          code: ({ className: codeClassName, children }) => {
            const isBlock = Boolean(codeClassName?.includes('language-'));
            if (isBlock) {
              return <code className="font-mono text-[11px] text-fg">{children}</code>;
            }
            return (
              <code className="rounded bg-surface-subtle border border-border/70 px-1.5 py-0.5 font-mono text-[11px] text-fg">
                {children}
              </code>
            );
          },
          table: ({ children }) => (
            <div className="my-3 overflow-x-auto rounded-lg border border-border">
              <table className="w-full text-xs border-collapse">{children}</table>
            </div>
          ),
          thead: ({ children }) => (
            <thead className="bg-surface-subtle text-fg-muted">{children}</thead>
          ),
          th: ({ children }) => (
            <th className="px-3 py-2 text-left font-medium border-b border-border whitespace-nowrap">
              {children}
            </th>
          ),
          td: ({ children }) => (
            <td className="px-3 py-2 text-fg border-b border-border/70 align-top">{children}</td>
          ),
        }}
      >
        {content}
      </ReactMarkdown>
    </div>
  );
}

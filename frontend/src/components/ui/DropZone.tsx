import { useRef, useState, type DragEvent } from 'react';
import { Upload } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { cn } from '@/lib/cn';

interface DropZoneProps {
  /** File input `accept`, e.g. `.pdf,.csv`. */
  accept: string;
  multiple?: boolean;
  onFiles: (files: File[]) => void;
  title: string;
  hint?: string;
  buttonLabel: string;
  /** The dropped file is being processed: the button shows a spinner. */
  busy?: boolean;
  className?: string;
}

/** Dashed area that takes files by drag & drop or through its "choose" button. */
export function DropZone({ accept, multiple = false, onFiles, title, hint, buttonLabel, busy, className }: DropZoneProps) {
  const input = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);

  const handleDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setDragging(false);
    const files = Array.from(e.dataTransfer.files ?? []);
    if (files.length > 0 && !busy) onFiles(multiple ? files : files.slice(0, 1));
  };

  return (
    <div
      onDragOver={(e) => {
        e.preventDefault();
        setDragging(true);
      }}
      onDragLeave={() => setDragging(false)}
      onDrop={handleDrop}
      className={cn(
        'rounded-xl border border-dashed p-5 text-center transition-colors',
        dragging ? 'border-accent bg-accent/8' : 'border-border-strong bg-surface-subtle/60 hover:border-accent/60',
        className,
      )}
    >
      <input
        ref={input}
        type="file"
        multiple={multiple}
        accept={accept}
        className="hidden"
        aria-hidden="true"
        tabIndex={-1}
        onChange={(e) => {
          if (e.target.files && e.target.files.length > 0) onFiles(Array.from(e.target.files));
          e.target.value = '';
        }}
      />
      <Upload className="h-6 w-6 text-fg-muted mx-auto mb-2" aria-hidden="true" />
      <p className="text-sm font-medium text-fg">{title}</p>
      {hint && <p className="text-xs text-fg-muted mt-1">{hint}</p>}
      <Button
        type="button"
        variant="secondary"
        size="sm"
        className="mt-3"
        busy={busy}
        onClick={() => input.current?.click()}
      >
        {buttonLabel}
      </Button>
    </div>
  );
}

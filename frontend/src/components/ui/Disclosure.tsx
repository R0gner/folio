import { useState, type ReactNode } from 'react';
import { ChevronRight } from 'lucide-react';

interface DisclosureProps {
  label: ReactNode;
  /** Only how it starts: a value that changes later neither opens nor closes it under the user's hands. */
  defaultOpen?: boolean;
  children: ReactNode;
}

/** Folds what most people never need behind a line of text. */
export function Disclosure({ label, defaultOpen = false, children }: DisclosureProps) {
  const [open] = useState(defaultOpen);
  return (
    <details className="group/disclosure" open={open}>
      <summary className="inline-flex min-h-11 cursor-pointer select-none list-none items-center gap-1 text-xs font-medium text-accent hover:underline md:min-h-0 [&::-webkit-details-marker]:hidden">
        <ChevronRight className="h-4 w-4 shrink-0 transition-transform [details[open]>summary>&]:rotate-90" aria-hidden="true" />
        {label}
      </summary>
      <div className="mt-1 md:mt-2">{children}</div>
    </details>
  );
}

import { useId, type ReactNode } from 'react';

export interface FieldControlProps {
  id: string;
  'aria-invalid'?: boolean;
  'aria-describedby'?: string;
}

interface FormFieldProps {
  label: string;
  /** Optional inline badge or context rendered next to the label (e.g. an exact confirmation value). */
  labelAside?: ReactNode;
  /** Validation or server error for this field; announced and linked to the control. */
  error?: string | null;
  hint?: string;
  /** Renders the control (`Input`, `Select`, `textarea`) with the wiring props spread onto it. */
  children: (control: FieldControlProps) => ReactNode;
}

/**
 * Label + control + hint/error, wired for screen readers. Every form field in Folio uses it;
 * mutations show their server error inline here or via `MutationError`, never as a toast.
 */
export function FormField({ label, labelAside, error, hint, children }: FormFieldProps) {
  const id = useId();
  const hintId = hint ? `${id}-hint` : undefined;
  const errorId = error ? `${id}-error` : undefined;
  const describedBy = [hintId, errorId].filter(Boolean).join(' ') || undefined;

  return (
    // `gap`, not `space-y`: Radix puts a hidden native select behind a Select, which `space-y` counts as one more child.
    <div className="flex flex-col gap-1.5">
      {labelAside ? (
        <div className="flex flex-wrap items-center gap-1.5">
          <label htmlFor={id} className="block text-xs font-medium text-fg-muted">
            {label}
          </label>
          {labelAside}
        </div>
      ) : (
        <label htmlFor={id} className="block text-xs font-medium text-fg-muted">
          {label}
        </label>
      )}
      {children({ id, 'aria-invalid': error ? true : undefined, 'aria-describedby': describedBy })}
      {hint && !error && (
        <p id={hintId} className="text-xs text-fg-subtle">
          {hint}
        </p>
      )}
      {error && (
        <p id={errorId} role="alert" className="text-xs text-negative">
          {error}
        </p>
      )}
    </div>
  );
}

import { cn } from '@/lib/cn';

export function FolioLogo({ className }: { className?: string }) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 64 64"
      fill="none"
      aria-hidden="true"
      className={cn('h-7 w-7 shrink-0', className)}
    >
      <rect width="64" height="64" rx="16" fill="#0B0C0F" />
      <rect x="2" y="2" width="60" height="60" rx="14" stroke="#262B38" strokeWidth="2.5" />
      <path
        d="M16 44L27 29L36 35.5L48 18"
        stroke="#6366F1"
        strokeWidth="5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <circle cx="48" cy="18" r="4.5" fill="#34D399" />
    </svg>
  );
}

import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { useSecurityLinkProps } from '@/hooks/useAppNavigation';
import { cn } from '@/lib/cn';

interface SecurityLinkProps {
  uuid: string;
  children: ReactNode;
  className?: string;
  'aria-label'?: string;
  title?: string;
}

/**
 * Link to a security's detail page from any list: keeps the current nav entry highlighted
 * (`fromTab`), remembers the list's scroll position and never triggers the row's own click.
 */
export function SecurityLink({ uuid, children, className, ...aria }: SecurityLinkProps) {
  const { to, state, onNavigate } = useSecurityLinkProps()(uuid);
  return (
    <Link
      to={to}
      state={state}
      onClick={(e) => {
        e.stopPropagation();
        onNavigate();
      }}
      className={cn('font-medium text-fg hover:text-accent hover:underline block truncate', className)}
      {...aria}
    >
      {children}
    </Link>
  );
}

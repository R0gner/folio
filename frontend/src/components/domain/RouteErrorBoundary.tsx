import { Component, type ErrorInfo, type ReactNode } from 'react';
import { ErrorBanner } from '@/components/ui/QueryState';
import { errorMessage } from '@/lib/errors';

interface RouteErrorBoundaryProps {
  resetKey: string;
  children: ReactNode;
}

interface RouteErrorBoundaryState {
  hasError: boolean;
  message: string | null;
}

/**
 * Catches unexpected render/mount errors on any route so navigation never freezes
 * on the previous view. Automatically resets when `resetKey` (pathname) changes.
 */
export class RouteErrorBoundary extends Component<
  RouteErrorBoundaryProps,
  RouteErrorBoundaryState
> {
  state: RouteErrorBoundaryState = { hasError: false, message: null };

  static getDerivedStateFromError(error: unknown): RouteErrorBoundaryState {
    return {
      hasError: true,
      message: errorMessage(error) ?? 'Unexpected render error',
    };
  }

  componentDidCatch(error: unknown, info: ErrorInfo) {
    console.error('Folio route error:', error, info.componentStack);
  }

  componentDidUpdate(prevProps: RouteErrorBoundaryProps) {
    if (prevProps.resetKey !== this.props.resetKey && this.state.hasError) {
      this.setState({ hasError: false, message: null });
    }
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="p-4 md:p-0">
          <ErrorBanner
            message={this.state.message ?? undefined}
            onRetry={() => this.setState({ hasError: false, message: null })}
          />
        </div>
      );
    }
    return this.props.children;
  }
}

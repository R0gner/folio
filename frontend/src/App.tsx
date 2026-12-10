import { useEffect } from 'react';
import {
  BrowserRouter,
  Navigate,
  Route,
  Routes,
  useLocation,
  useNavigationType,
} from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { RouteErrorBoundary } from '@/components/domain/RouteErrorBoundary';
import { EmptyState, ErrorBanner } from '@/components/domain/StateFeedback';
import { AppShell } from '@/components/layout/AppShell';
import { LoginScreen } from '@/components/layout/LoginScreen';
import { Skeleton } from '@/components/ui/Skeleton';
import { AuthProvider, useAuth } from '@/hooks/useAuth';
import { PortfolioProvider, usePortfolio } from '@/hooks/usePortfolioContext';
import { useFilesQuery } from '@/hooks/useQueries';
import { ActivityPage } from '@/pages/ActivityPage';
import { DevComponentsPage } from '@/pages/DevComponentsPage';
import { DividendsPage } from '@/pages/DividendsPage';
import { HoldingsPage } from '@/pages/HoldingsPage';
import { InstrumentDetailPage } from '@/pages/InstrumentDetailPage';
import { OverviewPage } from '@/pages/OverviewPage';
import { TaxonomiesPage } from '@/pages/TaxonomiesPage';
import { TradesPage } from '@/pages/TradesPage';
import { TransactionsPage } from '@/pages/TransactionsPage';

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      retry: 1,
      refetchOnWindowFocus: false,
    },
  },
});

function FolioRoutes() {
  const { t } = useTranslation();
  const location = useLocation();
  const navigationType = useNavigationType();
  const isStandaloneGallery = location.pathname === '/dev/components';
  const { authMode, authenticated, isChecking } = useAuth();
  const { setFiles } = usePortfolio();
  const filesQuery = useFilesQuery();

  useEffect(() => {
    if (navigationType === 'PUSH') {
      window.scrollTo({ top: 0, behavior: 'instant' });
    }
  }, [location.pathname, navigationType]);

  useEffect(() => {
    if (filesQuery.data?.files) {
      setFiles(filesQuery.data.files);
    }
  }, [filesQuery.data, setFiles]);

  if (isStandaloneGallery) {
    return <DevComponentsPage />;
  }

  if (isChecking) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-bg p-6">
        <Skeleton className="h-10 w-48" />
      </div>
    );
  }

  if (authMode === 'password' && !authenticated) {
    return <LoginScreen />;
  }

  if (filesQuery.isError) {
    return (
      <AppShell>
        <ErrorBanner
          message={filesQuery.error instanceof Error ? filesQuery.error.message : undefined}
          onRetry={() => void filesQuery.refetch()}
        />
      </AppShell>
    );
  }

  if (!filesQuery.isLoading && filesQuery.data && filesQuery.data.files.length === 0) {
    return (
      <AppShell>
        <EmptyState title={t('common.noFiles')} description={t('common.noFilesDesc')} />
      </AppShell>
    );
  }

  return (
    <AppShell>
      <RouteErrorBoundary resetKey={location.pathname}>
        <Routes>
          <Route path="/" element={<OverviewPage />} />
          <Route path="/holdings" element={<HoldingsPage />} />
          <Route path="/trades" element={<TradesPage />} />
          <Route path="/securities/:uuid" element={<InstrumentDetailPage />} />
          <Route path="/holdings/:uuid" element={<InstrumentDetailPage />} />
          <Route path="/dividends" element={<DividendsPage />} />
          <Route path="/dividends/:uuid" element={<DividendsPage />} />
          <Route path="/taxonomies" element={<TaxonomiesPage />} />
          <Route path="/transactions" element={<TransactionsPage />} />
          <Route path="/activity" element={<ActivityPage />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </RouteErrorBoundary>
    </AppShell>
  );
}

export function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <AuthProvider>
        <PortfolioProvider>
          <BrowserRouter basename={import.meta.env.BASE_URL}>
            <FolioRoutes />
          </BrowserRouter>
        </PortfolioProvider>
      </AuthProvider>
    </QueryClientProvider>
  );
}

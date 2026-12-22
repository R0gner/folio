import { useContext, useEffect, useMemo, type ReactNode } from 'react';
import {
  BrowserRouter,
  Navigate,
  Route,
  Routes,
  UNSAFE_NavigationContext as NavigationContext,
  useLocation,
  useNavigationType,
  useParams,
} from 'react-router-dom';
import { QueryCache, QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { ApiError } from '@/api/client';
import { RouteErrorBoundary } from '@/components/domain/RouteErrorBoundary';
import { QueryError } from '@/components/ui/QueryState';
import { AppShell } from '@/components/layout/AppShell';
import { LockedFileScreen } from '@/components/layout/LockedFileScreen';
import { LoginScreen } from '@/components/layout/LoginScreen';
import { WelcomeScreen } from '@/components/layout/WelcomeScreen';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { FolioLogo } from '@/components/ui/FolioLogo';
import { Skeleton } from '@/components/ui/Skeleton';
import { AuthProvider } from '@/hooks/AuthProvider';
import { LiveProvider } from '@/hooks/LiveProvider';
import { useAuth } from '@/hooks/useAuth';
import { PortfolioProvider } from '@/hooks/PortfolioProvider';
import { usePortfolio } from '@/hooks/usePortfolioContext';
import { overlayHistory } from '@/hooks/useOverlayEntry';
import { useFilesQuery, useRevisionSync } from '@/hooks/useQueries';
import { AccountsPage } from '@/pages/AccountsPage';
import { ActivityPage } from '@/pages/ActivityPage';
import { NoticesPage } from '@/pages/NoticesPage';
import { SettingsPage } from '@/pages/SettingsPage';
import { DashboardPage } from '@/pages/DashboardPage';
import { DevComponentsPage } from '@/pages/DevComponentsPage';
import { DividendsPage } from '@/pages/DividendsPage';
import { PerformancePage } from '@/pages/PerformancePage';
import { HoldingsPage } from '@/pages/HoldingsPage';
import { InstrumentDetailPage } from '@/pages/InstrumentDetailPage';
import { OverviewPage } from '@/pages/OverviewPage';
import { TaxonomiesPage } from '@/pages/TaxonomiesPage';
import { TradesPage } from '@/pages/TradesPage';
import { TransactionsPage } from '@/pages/TransactionsPage';
import { WatchlistsPage } from '@/pages/WatchlistsPage';
import { DataAccountsPage } from '@/pages/maintenance/DataAccountsPage';
import { DataClientFiltersPage } from '@/pages/maintenance/DataClientFiltersPage';
import { DataDashboardsPage, NewDashboardPage } from '@/pages/maintenance/DataDashboardsPage';
import { EditDashboardPage } from '@/pages/maintenance/EditDashboardPage';
import { DataFilesPage } from '@/pages/maintenance/DataFilesPage';
import { PlanDetailPage } from '@/pages/PlanDetailPage';
import { PlansPage } from '@/pages/PlansPage';
import { DataPlansPage } from '@/pages/maintenance/DataPlansPage';
import { DataSecuritiesPage } from '@/pages/maintenance/DataSecuritiesPage';
import { DataTaxonomiesPage } from '@/pages/maintenance/DataTaxonomiesPage';
import { ImportTaxonomyPage } from '@/pages/maintenance/ImportTaxonomyPage';
import { DataTransactionsPage } from '@/pages/maintenance/DataTransactionsPage';
import { errorCode, retryQuery } from '@/lib/errors';
import { openedInPlace } from '@/lib/openedInPlace';
import { PERFORMANCE_PATH, securityPath, settingsPath } from '@/lib/routes';

const queryClient: QueryClient = new QueryClient({
  // A rejected read (400) usually means the global filter names an account, depot or group that was deleted
  // elsewhere: refresh the lists so useStaleScopeReset can fall back to "All".
  queryCache: new QueryCache({
    onError: (error, query) => {
      if (error instanceof ApiError && error.status === 400 && !['accounts', 'client-filters'].includes(String(query.queryKey[0]))) {
        void queryClient.invalidateQueries({ queryKey: ['accounts'] });
        void queryClient.invalidateQueries({ queryKey: ['client-filters'] });
      }
      // The password of the open file was changed outside Folio: the file list says so.
      if (errorCode(error) === 'file-locked') void queryClient.invalidateQueries({ queryKey: ['files'] });
    },
  }),
  defaultOptions: {
    queries: {
      retry: retryQuery,
      refetchOnWindowFocus: false,
    },
  },
});

/** Bookmarks of the removed per-security dividends view land on the security's Dividends tab. */
function LegacyDividendsRedirect() {
  const { uuid = '' } = useParams<{ uuid: string }>();
  return <Navigate to={securityPath(uuid, 'dividends')} state={{ fromTab: '/dividends' }} replace />;
}

/** Lets every `navigate` and `<Link>` below leave the history entries of open sheets and dialogs first. */
function OverlayNavigation({ children }: { children: ReactNode }) {
  const context = useContext(NavigationContext);
  const value = useMemo(() => ({ ...context, navigator: overlayHistory.wrap(context.navigator) }), [context]);
  return <NavigationContext.Provider value={value}>{children}</NavigationContext.Provider>;
}

function FolioRoutes() {
  const { t } = useTranslation();
  const location = useLocation();
  const navigationType = useNavigationType();
  const isStandaloneGallery = location.pathname === '/dev/components';
  const { authMode, authenticated, isChecking, proxyAuthExpired, retryExternalAuth } = useAuth();
  const { files, setFiles, lockedFile } = usePortfolio();
  const filesQuery = useFilesQuery();
  useRevisionSync(filesQuery.data?.files);

  useEffect(() => {
    if (navigationType === 'PUSH' && !openedInPlace(location.state)) {
      window.scrollTo({ top: 0, behavior: 'instant' });
    }
  }, [location.pathname, location.state, navigationType]);

  useEffect(() => {
    if (filesQuery.data) {
      setFiles(filesQuery.data.files, filesQuery.data.locked);
    }
  }, [filesQuery.data, setFiles]);

  if (isStandaloneGallery) {
    return <DevComponentsPage />;
  }

  // Pages need the file list before they can load anything, and without a file the welcome screen
  // replaces the shell: wait for it rather than flash the shell first.
  if (isChecking || filesQuery.isLoading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-bg p-6">
        <Skeleton className="h-10 w-48" />
      </div>
    );
  }

  if (proxyAuthExpired) {
    return (
      <main className="min-h-screen flex items-center justify-center bg-bg px-4 py-8">
        <Card className="w-full max-w-sm p-6">
          <div className="flex flex-col items-center text-center mb-6">
            <FolioLogo className="h-11 w-11 mb-3" />
            <h1 className="text-lg font-semibold tracking-tight text-fg">
              {t('auth.externalSessionExpiredTitle')}
            </h1>
            <p className="text-xs text-fg-muted mt-1">{t('auth.externalSessionExpiredDesc')}</p>
          </div>
          <Button type="button" className="w-full" onClick={retryExternalAuth}>
            {t('auth.externalSessionSignIn')}
          </Button>
        </Card>
      </main>
    );
  }

  if (authMode === 'password' && !authenticated) {
    return <LoginScreen />;
  }

  if (authMode === 'token' && !authenticated) {
    return (
      <main className="min-h-screen flex items-center justify-center bg-bg px-4 py-8">
        <Card className="w-full max-w-sm p-6">
          <div className="flex flex-col items-center text-center">
            <FolioLogo className="h-11 w-11 mb-3" />
            <h1 className="text-lg font-semibold tracking-tight text-fg">{t('auth.tokenOnly')}</h1>
          </div>
        </Card>
      </main>
    );
  }

  if (filesQuery.isError) {
    return (
      <AppShell>
        <QueryError query={filesQuery} />
      </AppShell>
    );
  }

  if (!filesQuery.isLoading && filesQuery.data && filesQuery.data.files.length === 0) {
    return <WelcomeScreen />;
  }

  // The list has arrived, but which file this tab shows is only known after the effect above.
  if (files.length === 0) return null;

  if (lockedFile) {
    return <LockedFileScreen key={lockedFile.id} file={lockedFile} />;
  }

  return (
    <AppShell>
      <RouteErrorBoundary resetKey={location.pathname}>
        <Routes>
          <Route path="/" element={<OverviewPage />} />
          <Route path="/dashboards/:id" element={<DashboardPage />} />
          <Route path="/holdings" element={<HoldingsPage />} />
          <Route path="/accounts" element={<AccountsPage />} />
          <Route path="/accounts/:uuid" element={<AccountsPage />} />
          <Route path="/watchlists" element={<WatchlistsPage />} />
          <Route path="/trades" element={<TradesPage />} />
          <Route path="/securities/:uuid" element={<InstrumentDetailPage />} />
          <Route path="/holdings/:uuid" element={<InstrumentDetailPage />} />
          <Route path={PERFORMANCE_PATH} element={<PerformancePage />} />
          <Route path="/dividends" element={<DividendsPage />} />
          <Route path="/dividends/:uuid" element={<LegacyDividendsRedirect />} />
          <Route path="/taxonomies" element={<TaxonomiesPage />} />
          <Route path="/transactions" element={<TransactionsPage />} />
          <Route path="/activity" element={<ActivityPage />} />
          <Route path="/notices" element={<NoticesPage />} />
          <Route path="/settings" element={<SettingsPage />} />
          <Route path="/data/transactions/:target" element={<DataTransactionsPage />} />
          <Route path="/data/securities" element={<DataSecuritiesPage />} />
          <Route path="/data/securities/new" element={<DataSecuritiesPage create="search" />} />
          <Route path="/data/securities/new/:key" element={<DataSecuritiesPage create="hit" />} />
          <Route path="/data/securities/manual" element={<DataSecuritiesPage create="manual" />} />
          <Route path="/data/securities/:target" element={<DataSecuritiesPage />} />
          <Route path="/data/securities/:target/source" element={<DataSecuritiesPage findSource />} />
          <Route path="/data/dashboards" element={<DataDashboardsPage />} />
          <Route path="/data/dashboards/new" element={<NewDashboardPage />} />
          <Route path="/data/dashboards/edit/:id/*" element={<EditDashboardPage />} />
          <Route path="/data/files" element={<DataFilesPage />} />
          <Route path="/data/files/:target" element={<DataFilesPage />} />
          <Route path="/plans" element={<PlansPage />} />
          <Route path="/plans/:name" element={<PlanDetailPage />} />
          <Route path="/data/plans" element={<DataPlansPage />} />
          <Route path="/data/plans/new" element={<DataPlansPage creating />} />
          <Route path="/data/plans/edit/:target" element={<DataPlansPage />} />
          <Route path="/data/taxonomies" element={<DataTaxonomiesPage />} />
          <Route path="/data/taxonomies/import" element={<ImportTaxonomyPage />} />
          <Route path="/data/taxonomies/:target" element={<DataTaxonomiesPage />} />
          <Route path="/data/accounts" element={<DataAccountsPage />} />
          <Route path="/data/accounts/filters" element={<DataClientFiltersPage />} />
          <Route path="/data/accounts/filters/:target" element={<DataClientFiltersPage />} />
          <Route path="/data/accounts/:kind/:target" element={<DataAccountsPage />} />
          <Route path="/data/accounts/:target" element={<DataAccountsPage />} />
          <Route path="/quote-sources" element={<Navigate to={settingsPath('quote-sources')} replace />} />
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
            <OverlayNavigation>
              <LiveProvider>
                <FolioRoutes />
              </LiveProvider>
            </OverlayNavigation>
          </BrowserRouter>
        </PortfolioProvider>
      </AuthProvider>
    </QueryClientProvider>
  );
}

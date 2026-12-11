import { useCallback, useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { NavLink, useLocation, useNavigate } from 'react-router-dom';
import * as Dialog from '@radix-ui/react-dialog';
import {
  ArrowLeft,
  ArrowLeftRight,
  Briefcase,
  Coins,
  Download,
  Filter,
  History,
  Landmark,
  LayoutDashboard,
  Menu,
  PanelLeftClose,
  PanelLeftOpen,
  PieChart,
  Settings,
  TrendingUp,
  X,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { IS_DEMO_MODE } from '@/api/client';
import { dismissAllChartTooltips } from '@/components/charts/EChart';
import { ImportModal } from '@/components/domain/ImportModal';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { FolioLogo } from '@/components/ui/FolioLogo';
import { usePortfolio } from '@/hooks/usePortfolioContext';
import { usePwaInstall } from '@/hooks/usePwaInstall';
import { cn } from '@/lib/cn';
import { consumeSharedFiles, onLaunchedFiles, readSharedStatus } from '@/lib/sharedFiles';
import { FilterControls, GlobalControls, SettingsControls } from './GlobalControls';

interface NavItem {
  to: string;
  labelKey: string;
  icon: typeof LayoutDashboard;
  end?: boolean;
}

const NAV_ITEMS: NavItem[] = [
  { to: '/', labelKey: 'nav.overview', icon: LayoutDashboard, end: true },
  { to: '/holdings', labelKey: 'nav.holdings', icon: Briefcase, end: true },
  { to: '/accounts', labelKey: 'nav.accounts', icon: Landmark },
  { to: '/trades', labelKey: 'nav.trades', icon: TrendingUp },
  { to: '/dividends', labelKey: 'nav.dividends', icon: Coins },
  { to: '/taxonomies', labelKey: 'nav.taxonomies', icon: PieChart },
  { to: '/transactions', labelKey: 'nav.transactions', icon: ArrowLeftRight },
  { to: '/activity', labelKey: 'nav.activity', icon: History },
];

// Shared timing for every part of the desktop sidebar morph (width, brand glide, label fade).
const SIDEBAR_MOTION = 'duration-300 ease-[cubic-bezier(0.2,0,0,1)] motion-reduce:transition-none';

const TITLE_FADE =
  'transition-[opacity,transform] duration-200 ease-out motion-reduce:transition-none';

function SidebarLabel({ hidden, children }: { hidden: boolean; children: ReactNode }) {
  return (
    <span
      className={cn(
        'truncate transition-opacity',
        SIDEBAR_MOTION,
        hidden ? 'opacity-0 duration-150' : 'opacity-100',
      )}
    >
      {children}
    </span>
  );
}

function resolveMobileTitleKey(pathname: string): string {
  if (pathname === '/') return 'nav.overview';
  if (pathname === '/holdings') return 'nav.holdings';
  if (pathname.startsWith('/accounts')) return 'nav.accounts';
  if (pathname.startsWith('/trades')) return 'nav.trades';
  if (pathname.startsWith('/dividends')) return 'nav.dividends';
  if (pathname.startsWith('/taxonomies')) return 'nav.taxonomies';
  if (pathname.startsWith('/transactions')) return 'nav.transactions';
  if (pathname.startsWith('/activity')) return 'nav.activity';
  return 'app.name';
}

export function AppShell({ children }: { children: ReactNode }) {
  const { t } = useTranslation();
  const location = useLocation();
  const navigate = useNavigate();
  const { detailTitle, largeTitleInView } = usePortfolio();
  const [collapsed, setCollapsed] = useState(false);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [filterDrawerOpen, setFilterDrawerOpen] = useState(false);
  const [settingsDrawerOpen, setSettingsDrawerOpen] = useState(false);
  const [importModalOpen, setImportModalOpen] = useState(false);
  const [importInitialFiles, setImportInitialFiles] = useState<File[] | undefined>(undefined);
  const [importInitialError, setImportInitialError] = useState<string | undefined>(undefined);
  const [iosInstallOpen, setIosInstallOpen] = useState(false);
  const { canInstall, isIosFallback, promptInstall } = usePwaInstall();

  const handleInstallClick = () => {
    setMobileNavOpen(false);
    if (isIosFallback) {
      setIosInstallOpen(true);
    } else {
      void promptInstall();
    }
  };

  const isSecurityDetail =
    location.pathname.startsWith('/securities/') || /^\/holdings\/.+/.test(location.pathname);

  const isDividendDetail = /^\/dividends\/.+/.test(location.pathname);
  const isAccountDetail = /^\/accounts\/.+/.test(location.pathname);
  const isDetailSubView = isSecurityDetail || isDividendDetail || isAccountDetail;
  const detailFallbackKey = isDividendDetail ? 'nav.dividends' : isAccountDetail ? 'nav.accounts' : 'nav.holdings';
  const detailFallbackPath = isDividendDetail ? '/dividends' : isAccountDetail ? '/accounts' : '/holdings';

  const fromTab = (location.state as { fromTab?: string } | null)?.fromTab;

  const mobileTitle = isDetailSubView
    ? detailTitle || t(detailFallbackKey)
    : t(resolveMobileTitleKey(location.pathname));

  // Detail pages show their title large in the content (PageHeader); the bar only picks it up once
  // that large title has scrolled away. Pages without a PageHeader keep the bar title on mobile.
  const largeTitleShown = isDetailSubView && largeTitleInView === true;
  const compactDetailTitle = isDetailSubView && largeTitleInView === false ? detailTitle : null;

  const handleBack = () => {
    const historyState = window.history.state as { idx?: number } | null;
    if (historyState && typeof historyState.idx === 'number' && historyState.idx > 0) {
      navigate(-1);
    } else {
      navigate(detailFallbackPath);
    }
  };

  const [importSession, setImportSession] = useState(0);
  const openImportWith = useCallback((files?: File[], error?: string) => {
    setImportInitialFiles(files);
    setImportInitialError(error);
    setImportSession((n) => n + 1); // remount so a new hand-off replaces an already open dialog
    setImportModalOpen(true);
  }, []);

  const handleImportModalOpenChange = (open: boolean) => {
    setImportModalOpen(open);
    if (!open) {
      setImportInitialFiles(undefined);
      setImportInitialError(undefined);
    }
  };

  // Android share sheet: the service worker parked the files in IndexedDB and redirected to ?shared=.
  const sharedHandledRef = useRef(false);
  useEffect(() => {
    if (sharedHandledRef.current) return;
    const status = readSharedStatus(location.search);
    if (!status) return;
    sharedHandledRef.current = true;
    const params = new URLSearchParams(location.search);
    params.delete('shared');
    const rest = params.toString();
    navigate({ pathname: location.pathname, search: rest ? `?${rest}` : '' }, { replace: true });
    if (status !== 'ok') {
      openImportWith(undefined, t('import.shareFailed'));
      return;
    }
    consumeSharedFiles()
      .then((files) => openImportWith(files, files.length > 0 ? undefined : t('import.shareFailed')))
      .catch(() => openImportWith(undefined, t('import.shareFailed')));
  }, [location.pathname, location.search, navigate, openImportWith, t]);

  // Desktop "Open with -> Folio" (File Handling API).
  useEffect(() => onLaunchedFiles((files) => openImportWith(files)), [openImportWith]);

  const handleMobileNavOpenChange = (open: boolean) => {
    if (open) dismissAllChartTooltips();
    setMobileNavOpen(open);
  };

  // Close mobile drawer on route change
  useEffect(() => {
    setMobileNavOpen(false);
  }, [location.pathname]);

  // Escape key handler for mobile drawer (never touches body overflow or pointer-events)
  useEffect(() => {
    if (!mobileNavOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setMobileNavOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [mobileNavOpen]);

  const handleFilterOpenChange = (open: boolean) => {
    if (open) dismissAllChartTooltips();
    setFilterDrawerOpen(open);
  };

  const handleSettingsOpenChange = (open: boolean) => {
    if (open) dismissAllChartTooltips();
    setSettingsDrawerOpen(open);
  };

  return (
    <div
      style={{ '--folio-sidebar-width': collapsed ? '4rem' : '14rem' } as CSSProperties}
      className="min-h-screen flex bg-bg text-fg"
    >
      {/* Desktop Collapsible Sidebar (>= 768px). Nothing is swapped on toggle: the width animates,
          icons keep a fixed 64px column and labels fade, so collapse/expand is one continuous morph. */}
      <aside
        aria-label="Primary navigation"
        className={cn(
          'hidden md:flex flex-col shrink-0 overflow-x-hidden border-r border-border bg-surface sticky top-0 h-screen transition-[width]',
          SIDEBAR_MOTION,
          collapsed ? 'w-16' : 'w-56',
        )}
      >
        <div className="relative h-14 shrink-0 border-b border-border">
          <Button
            variant="ghost"
            size="iconSm"
            onClick={() => setCollapsed((prev) => !prev)}
            aria-label={collapsed ? t('controls.expandSidebar') : t('controls.collapseSidebar')}
            aria-expanded={!collapsed}
            title={collapsed ? t('controls.expandSidebar') : t('controls.collapseSidebar')}
            className="absolute left-4 top-3"
          >
            {collapsed ? (
              <PanelLeftOpen className="h-4 w-4" />
            ) : (
              <PanelLeftClose className="h-4 w-4" />
            )}
          </Button>
        </div>

        <nav className="flex-1 p-3 space-y-1 overflow-y-auto overflow-x-hidden">
          {NAV_ITEMS.map(({ to, labelKey, icon: Icon, end }) => (
            <NavLink
              key={to}
              to={to}
              end={end}
              title={collapsed ? t(labelKey) : undefined}
              aria-current={isSecurityDetail && fromTab === to ? 'page' : undefined}
              className={({ isActive }) => {
                const active = isActive || (isSecurityDetail && fromTab === to);
                return cn(
                  'flex items-center gap-2.5 rounded-lg px-3 py-2 text-sm font-medium transition-colors',
                  active
                    ? 'bg-accent/12 text-accent'
                    : 'text-fg-muted hover:text-fg hover:bg-surface-hover',
                );
              }}
            >
              <Icon className="h-4 w-4 shrink-0" />
              <SidebarLabel hidden={collapsed}>{t(labelKey)}</SidebarLabel>
            </NavLink>
          ))}
        </nav>

        {canInstall && (
          <div className="p-3 border-t border-border">
            <button
              type="button"
              onClick={handleInstallClick}
              aria-label={t('controls.installApp')}
              title={collapsed ? t('controls.installApp') : undefined}
              className="w-full flex items-center gap-2.5 rounded-lg px-3 py-2 text-sm font-medium bg-accent/12 text-accent hover:bg-accent/20 border border-accent/25 transition-colors cursor-pointer focus:outline-none focus-visible:ring-1 focus-visible:ring-accent"
            >
              <Download className="h-4 w-4 shrink-0" aria-hidden="true" />
              <SidebarLabel hidden={collapsed}>{t('controls.installApp')}</SidebarLabel>
            </button>
          </div>
        )}
      </aside>

      {/* Desktop brand: one fixed element that glides between the sidebar's top row (expanded)
          and the start of the header bar (collapsed), so the logo never disappears. */}
      <NavLink
        to="/"
        style={{ transform: `translateX(${collapsed ? '5.5rem' : '3.5rem'})` }}
        className={cn(
          'hidden md:flex fixed top-0 left-0 z-40 h-14 items-center gap-2.5 transition-transform',
          SIDEBAR_MOTION,
        )}
      >
        <FolioLogo className="h-8 w-8" />
        <span className="text-sm font-semibold tracking-tight text-fg">{t('app.name')}</span>
      </NavLink>

      {/* Main Column */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Top Header */}
        <header className="sticky top-0 z-30 h-12 md:h-14 border-b border-border bg-surface/95 backdrop-blur-md px-2.5 md:px-6 flex items-center justify-between gap-2">
          {/* Mobile Left: Persistent Back on detail sub-views, Hamburger Menu on top-level views */}
          <div className="flex md:hidden items-center gap-1 min-w-0 flex-1">
            {isDetailSubView ? (
              <Button
                variant="ghost"
                size="icon"
                onClick={handleBack}
                aria-label={t('controls.back')}
                className="h-11 w-11 -ml-1.5 shrink-0 text-fg"
              >
                <ArrowLeft className="h-5 w-5" />
              </Button>
            ) : (
              <Button
                variant="ghost"
                size="icon"
                onClick={() => handleMobileNavOpenChange(true)}
                aria-label={t('controls.openMenu')}
                aria-expanded={mobileNavOpen}
                aria-controls="folio-mobile-nav-drawer"
                className="h-11 w-11 -ml-1.5 shrink-0 text-fg"
              >
                <Menu className="h-5 w-5" />
              </Button>
            )}
            <h1
              aria-hidden={largeTitleShown || undefined}
              className={cn(
                'text-sm font-semibold tracking-tight text-fg truncate',
                TITLE_FADE,
                largeTitleShown && 'opacity-0 translate-y-1',
              )}
            >
              {mobileTitle}
            </h1>
            {IS_DEMO_MODE && !isDetailSubView && (
              <Badge variant="accent" className="text-[10px] px-1.5 py-0 shrink-0">
                Demo
              </Badge>
            )}
          </div>

          {/* Desktop: keeps header controls clear of the gliding brand while the sidebar is collapsed */}
          <div
            aria-hidden="true"
            className={cn(
              'hidden md:flex items-center justify-end shrink-0 overflow-hidden transition-[width,opacity]',
              SIDEBAR_MOTION,
              collapsed ? 'w-[6.25rem] opacity-100' : 'w-0 opacity-0',
            )}
          >
            <div className="h-5 w-px bg-border mr-2" />
          </div>

          {/* Desktop compact title of a detail page, once its large title has scrolled away */}
          <div className="hidden md:flex flex-1 min-w-0">
            <span
              aria-hidden={!compactDetailTitle || undefined}
              className={cn(
                'text-sm font-semibold tracking-tight text-fg truncate',
                TITLE_FADE,
                !compactDetailTitle && 'opacity-0 translate-y-1',
              )}
            >
              {compactDetailTitle ?? detailTitle}
            </span>
          </div>

          {/* Desktop Global Controls */}
          <div className="hidden md:flex items-center justify-end gap-3 min-w-0 shrink-0">
            {IS_DEMO_MODE && (
              <Badge variant="accent" className="shrink-0">
                {t('controls.demoBadge')}
              </Badge>
            )}
            <GlobalControls
              layout="desktop"
              onOpenImport={() => {
                dismissAllChartTooltips();
                setImportModalOpen(true);
              }}
            />
          </div>

          {/* Mobile Split Controls: Filter (Funnel) + Settings (Gear) */}
          <div className="flex md:hidden items-center gap-0.5 shrink-0">
            <Dialog.Root open={filterDrawerOpen} onOpenChange={handleFilterOpenChange}>
              <Dialog.Trigger asChild>
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label={t('controls.filters')}
                  className="h-11 w-11 text-fg-muted hover:text-fg"
                >
                  <Filter className="h-4 w-4" />
                </Button>
              </Dialog.Trigger>
              <Dialog.Portal>
                <Dialog.Overlay className="fixed inset-0 z-50 bg-black/60" />
                <Dialog.Content
                  aria-describedby={undefined}
                  className="fixed inset-x-0 bottom-0 z-50 rounded-t-2xl border-t border-border bg-surface p-5 pb-8 shadow-2xl max-h-[85vh] overflow-y-auto focus:outline-none"
                >
                  <div className="flex items-center justify-between mb-4">
                    <Dialog.Title className="text-sm font-semibold text-fg">
                      {t('controls.filters')}
                    </Dialog.Title>
                    <Dialog.Close asChild>
                      <Button variant="ghost" size="icon" aria-label="Close" className="h-11 w-11">
                        <X className="h-4 w-4" />
                      </Button>
                    </Dialog.Close>
                  </div>
                  <FilterControls layout="mobile" />
                </Dialog.Content>
              </Dialog.Portal>
            </Dialog.Root>

            <Dialog.Root open={settingsDrawerOpen} onOpenChange={handleSettingsOpenChange}>
              <Dialog.Trigger asChild>
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label={t('controls.settings')}
                  className="h-11 w-11 text-fg-muted hover:text-fg"
                >
                  <Settings className="h-4 w-4" />
                </Button>
              </Dialog.Trigger>
              <Dialog.Portal>
                <Dialog.Overlay className="fixed inset-0 z-50 bg-black/60" />
                <Dialog.Content
                  aria-describedby={undefined}
                  className="fixed inset-x-0 bottom-0 z-50 rounded-t-2xl border-t border-border bg-surface p-5 pb-8 shadow-2xl max-h-[85vh] overflow-y-auto focus:outline-none"
                >
                  <div className="flex items-center justify-between mb-4">
                    <Dialog.Title className="text-sm font-semibold text-fg">
                      {t('controls.settings')}
                    </Dialog.Title>
                    <Dialog.Close asChild>
                      <Button variant="ghost" size="icon" aria-label="Close" className="h-11 w-11">
                        <X className="h-4 w-4" />
                      </Button>
                    </Dialog.Close>
                  </div>
                  <SettingsControls
                    layout="mobile"
                    onOpenImport={() => {
                      setSettingsDrawerOpen(false);
                      dismissAllChartTooltips();
                      setImportModalOpen(true);
                    }}
                  />
                </Dialog.Content>
              </Dialog.Portal>
            </Dialog.Root>
          </div>
        </header>

        {/* Page Content: full-bleed on mobile (<768px), spacious container on desktop (no bottom nav padding!) */}
        <main className="flex-1 w-full max-w-[1440px] mx-auto px-0 py-0 pb-6 md:px-6 md:py-6 md:pb-8 min-w-0">
          {children}
        </main>
      </div>

      {/* Mobile Slide-Out Navigation Drawer (Always-mounted CSS transform — zero unmount/blur compositor races!) */}
      <div
        aria-hidden="true"
        onClick={() => setMobileNavOpen(false)}
        className={cn(
          'md:hidden fixed inset-0 z-50 bg-black/60 transition-opacity duration-200',
          mobileNavOpen ? 'opacity-100 pointer-events-auto' : 'opacity-0 pointer-events-none',
        )}
      />
      <div
        id="folio-mobile-nav-drawer"
        role="dialog"
        aria-modal={mobileNavOpen}
        aria-hidden={!mobileNavOpen}
        aria-label="Mobile navigation"
        inert={!mobileNavOpen ? true : undefined}
        className={cn(
          'md:hidden fixed inset-y-0 left-0 z-50 w-64 max-w-[80vw] border-r border-border bg-surface flex flex-col shadow-2xl transition-transform duration-200 ease-out will-change-transform',
          mobileNavOpen
            ? 'translate-x-0 pointer-events-auto'
            : '-translate-x-full pointer-events-none',
        )}
      >
        <div className="h-12 px-3.5 border-b border-border flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <FolioLogo className="h-7 w-7" />
            <span className="text-sm font-semibold tracking-tight text-fg truncate">
              {t('app.name')}
            </span>
          </div>
          <Button
            variant="ghost"
            size="icon"
            aria-label="Close"
            onClick={() => setMobileNavOpen(false)}
            className="h-11 w-11 -mr-1.5"
          >
            <X className="h-4 w-4" />
          </Button>
        </div>
        <nav
          aria-label="Mobile navigation"
          className="flex-1 p-2.5 space-y-1 overflow-y-auto overscroll-contain"
        >
          {NAV_ITEMS.map(({ to, labelKey, icon: Icon, end }) => (
            <NavLink
              key={to}
              to={to}
              end={end}
              onClick={() => setMobileNavOpen(false)}
              aria-current={isSecurityDetail && fromTab === to ? 'page' : undefined}
              className={({ isActive }) => {
                const active = isActive || (isSecurityDetail && fromTab === to);
                return cn(
                  'w-full flex items-center gap-3 rounded-lg px-3 min-h-[44px] text-sm font-medium text-left transition-colors',
                  active
                    ? 'bg-accent/12 text-accent'
                    : 'text-fg-muted hover:text-fg hover:bg-surface-hover active:bg-surface-hover',
                );
              }}
            >
              <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span className="truncate">{t(labelKey)}</span>
            </NavLink>
          ))}
        </nav>
        {canInstall && (
          <div className="p-2.5 border-t border-border">
            <button
              type="button"
              onClick={handleInstallClick}
              aria-label={t('controls.installApp')}
              className="w-full flex items-center gap-3 rounded-lg px-3 min-h-[44px] text-sm font-medium text-left bg-accent/12 text-accent hover:bg-accent/20 active:bg-accent/20 border border-accent/25 transition-colors cursor-pointer"
            >
              <Download className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span className="truncate">{t('controls.installApp')}</span>
            </button>
          </div>
        )}
      </div>

      {/* iOS Safari Install Instructions Dialog */}
      <Dialog.Root open={iosInstallOpen} onOpenChange={setIosInstallOpen}>
        <Dialog.Portal>
          <Dialog.Overlay className="fixed inset-0 z-50 bg-black/60" />
          <Dialog.Content className="fixed inset-x-4 top-1/2 -translate-y-1/2 sm:inset-x-auto sm:left-1/2 sm:-translate-x-1/2 z-50 w-auto sm:w-full sm:max-w-sm rounded-xl border border-border bg-surface p-5 shadow-2xl space-y-3 focus:outline-none">
            <div className="flex items-start justify-between gap-3">
              <Dialog.Title className="text-base font-semibold text-fg">
                {t('controls.installIosTitle')}
              </Dialog.Title>
              <Dialog.Close asChild>
                <Button variant="ghost" size="iconSm" aria-label="Close">
                  <X className="h-4 w-4" />
                </Button>
              </Dialog.Close>
            </div>
            <Dialog.Description className="text-sm text-fg-muted leading-relaxed">
              {t('controls.installIosDesc')}
            </Dialog.Description>
            <div className="flex justify-end pt-1">
              <Dialog.Close asChild>
                <Button variant="default" size="sm">
                  {t('import.close')}
                </Button>
              </Dialog.Close>
            </div>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>

      {/* PDF / CSV Drag-and-Drop Import Modal (mounted only while open) */}
      {importModalOpen && (
        <ImportModal
          key={importSession}
          open={importModalOpen}
          onOpenChange={handleImportModalOpenChange}
          initialFiles={importInitialFiles}
          initialError={importInitialError}
        />
      )}
    </div>
  );
}

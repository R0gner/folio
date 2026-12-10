import { useEffect, useState, type CSSProperties, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { NavLink, useLocation, useNavigate } from 'react-router-dom';
import * as Dialog from '@radix-ui/react-dialog';
import {
  ArrowLeft,
  ArrowLeftRight,
  Briefcase,
  Coins,
  Filter,
  History,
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
import { cn } from '@/lib/cn';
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
  { to: '/trades', labelKey: 'nav.trades', icon: TrendingUp },
  { to: '/dividends', labelKey: 'nav.dividends', icon: Coins },
  { to: '/taxonomies', labelKey: 'nav.taxonomies', icon: PieChart },
  { to: '/transactions', labelKey: 'nav.transactions', icon: ArrowLeftRight },
  { to: '/activity', labelKey: 'nav.activity', icon: History },
];

function resolveMobileTitleKey(pathname: string): string {
  if (pathname === '/') return 'nav.overview';
  if (pathname === '/holdings') return 'nav.holdings';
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
  const { detailTitle } = usePortfolio();
  const [collapsed, setCollapsed] = useState(false);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [filterDrawerOpen, setFilterDrawerOpen] = useState(false);
  const [settingsDrawerOpen, setSettingsDrawerOpen] = useState(false);
  const [importModalOpen, setImportModalOpen] = useState(false);

  const isSecurityDetail =
    location.pathname.startsWith('/securities/') || /^\/holdings\/.+/.test(location.pathname);

  const isDividendDetail = /^\/dividends\/.+/.test(location.pathname);
  const isDetailSubView = isSecurityDetail || isDividendDetail;

  const fromTab = (location.state as { fromTab?: string } | null)?.fromTab;

  const mobileTitle = isDetailSubView
    ? detailTitle || (isDividendDetail ? t('nav.dividends') : t('nav.holdings'))
    : t(resolveMobileTitleKey(location.pathname));

  const handleBack = () => {
    const historyState = window.history.state as { idx?: number } | null;
    if (historyState && typeof historyState.idx === 'number' && historyState.idx > 0) {
      navigate(-1);
    } else {
      navigate(isDividendDetail ? '/dividends' : '/holdings');
    }
  };

  const handleMobileNavOpenChange = (open: boolean) => {
    if (open) dismissAllChartTooltips();
    setMobileNavOpen(open);
  };

  // Close mobile drawer on route change
  useEffect(() => {
    setMobileNavOpen(false);
  }, [location.pathname]);

  // Escape key & clean body scroll lock for mobile drawer (never touches pointer-events)
  useEffect(() => {
    if (!mobileNavOpen) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setMobileNavOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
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
      {/* Desktop Collapsible Sidebar (>= 768px) — toggle always anchored at the top */}
      <aside
        aria-label="Primary navigation"
        className={cn(
          'hidden md:flex flex-col shrink-0 border-r border-border bg-surface sticky top-0 h-screen transition-[width] duration-200',
          collapsed ? 'w-16' : 'w-56',
        )}
      >
        <div
          className={cn(
            'h-14 flex items-center border-b border-border',
            collapsed ? 'justify-center px-2' : 'justify-between px-3.5',
          )}
        >
          {!collapsed && (
            <NavLink to="/" className="flex items-center gap-2.5 min-w-0">
              <FolioLogo className="h-8 w-8" />
              <span className="text-sm font-semibold tracking-tight text-fg truncate">
                {t('app.name')}
              </span>
            </NavLink>
          )}
          <Button
            variant="ghost"
            size="iconSm"
            onClick={() => setCollapsed((prev) => !prev)}
            aria-label={collapsed ? t('controls.expandSidebar') : t('controls.collapseSidebar')}
            title={collapsed ? t('controls.expandSidebar') : t('controls.collapseSidebar')}
          >
            {collapsed ? (
              <PanelLeftOpen className="h-4 w-4" />
            ) : (
              <PanelLeftClose className="h-4 w-4" />
            )}
          </Button>
        </div>

        <nav className="flex-1 p-2 space-y-1 overflow-y-auto">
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
                  'flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-sm font-medium transition-colors',
                  collapsed && 'justify-center px-0',
                  active
                    ? 'bg-accent/12 text-accent'
                    : 'text-fg-muted hover:text-fg hover:bg-surface-hover',
                );
              }}
            >
              <Icon className="h-4 w-4 shrink-0" />
              {!collapsed && <span className="truncate">{t(labelKey)}</span>}
            </NavLink>
          ))}
        </nav>
      </aside>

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
            <h1 className="text-sm font-semibold tracking-tight text-fg truncate">
              {mobileTitle}
            </h1>
            {IS_DEMO_MODE && !isDetailSubView && (
              <Badge variant="accent" className="text-[10px] px-1.5 py-0 shrink-0">
                Demo
              </Badge>
            )}
          </div>

          {/* Desktop Global Controls */}
          <div className="hidden md:flex flex-1 items-center justify-end gap-3 min-w-0">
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
                <Dialog.Overlay className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs" />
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
                <Dialog.Overlay className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs" />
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

      {/* Mobile Slide-Out Navigation Drawer (Direct Portal — zero Radix pointer-events lock!) */}
      {mobileNavOpen &&
        typeof document !== 'undefined' &&
        createPortal(
          <div className="md:hidden">
            <div
              className="fixed inset-0 z-50 bg-black/55 backdrop-blur-xs"
              aria-hidden="true"
              onClick={() => setMobileNavOpen(false)}
            />
            <div
              id="folio-mobile-nav-drawer"
              role="dialog"
              aria-modal="true"
              aria-label="Mobile navigation"
              className="fixed inset-y-0 left-0 z-50 w-64 max-w-[80vw] border-r border-border bg-surface flex flex-col shadow-2xl"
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
              <nav aria-label="Mobile navigation" className="flex-1 p-2.5 space-y-1 overflow-y-auto">
                {NAV_ITEMS.map(({ to, labelKey, icon: Icon, end }) => {
                  const isRouteMatch = end
                    ? location.pathname === to
                    : location.pathname === to || location.pathname.startsWith(`${to}/`);
                  const active = isRouteMatch || (isSecurityDetail && fromTab === to);
                  return (
                    <button
                      key={to}
                      type="button"
                      onClick={() => {
                        setMobileNavOpen(false);
                        navigate(to);
                      }}
                      aria-current={active ? 'page' : undefined}
                      className={cn(
                        'w-full flex items-center gap-3 rounded-lg px-3 min-h-[44px] text-sm font-medium text-left transition-colors cursor-pointer',
                        active
                          ? 'bg-accent/12 text-accent'
                          : 'text-fg-muted hover:text-fg hover:bg-surface-hover active:bg-surface-hover',
                      )}
                    >
                      <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                      <span className="truncate">{t(labelKey)}</span>
                    </button>
                  );
                })}
              </nav>
            </div>
          </div>,
          document.body,
        )}

      {/* PDF / CSV Drag-and-Drop Import Modal */}
      <ImportModal open={importModalOpen} onOpenChange={setImportModalOpen} />
    </div>
  );
}

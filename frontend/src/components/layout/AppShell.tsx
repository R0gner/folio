import { lazy, Suspense, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Link, NavLink, useLocation, useMatch, useNavigate } from 'react-router-dom';
import { ArrowLeft, ChevronDown, Download, EllipsisVertical, Eye, EyeOff, Menu, PanelLeftClose, PanelLeftOpen, Share2, SunMoon, X } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { IS_DEMO_MODE } from '@/api/client';
import { dismissAllChartTooltips } from '@/components/charts/chartTooltips';
import { ImportModal, type PausedImport } from '@/components/domain/ImportModal';
import { ThemeSheet } from '@/components/domain/ThemeSheet';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { BottomSheet, DialogClose, ModalDialog } from '@/components/ui/Dialog';
import { FolioLogo } from '@/components/ui/FolioLogo';
import { PageActionBar } from '@/components/ui/PageMenu';
import type { PageAction } from '@/lib/pageActions';
import { PageActionsContext } from '@/hooks/usePageActions';
import { useAuth } from '@/hooks/useAuth';
import { useBack, useOpenSection } from '@/hooks/useAppNavigation';
import { useLinkedScope } from '@/hooks/useLinkParams';
import { useMediaQuery } from '@/hooks/useMediaQuery';
import { IMPORT_RETURN, useOpenNewSecurity } from '@/hooks/useNewSecurity';
import { useOverlayEntry } from '@/hooks/useOverlayEntry';
import { useScrollRestoration } from '@/hooks/useScrollRestoration';
import { usePortfolio } from '@/hooks/usePortfolioContext';
import { useStaleScopeReset } from '@/hooks/useScopeOptions';
import { usePwaInstall } from '@/hooks/usePwaInstall';
import { useOverlayKeyboard } from '@/hooks/useReturnFocus';
import { FROM_DESKTOP } from '@/lib/breakpoints';
import { cn } from '@/lib/cn';
import { useCanWrite, useDashboardsQuery, useNoticesQuery } from '@/hooks/useQueries';
import { usePersistentState } from '@/hooks/usePersistentState';
import {
  NAV_ROUTES,
  NAV_SECTIONS,
  NAV_SECTIONS_COLLAPSED_BY_DEFAULT,
  NOTICES_PATH,
  dashboardNavRoute,
  dashboardPath,
  resolveRoute,
  topBarScope,
  type NavRoute,
  type NavSection,
} from '@/lib/routes';
import type { ShareModel } from '@/lib/shareImage/model';
import { consumeSharedFiles, onLaunchedFiles, readSharedStatus } from '@/lib/sharedFiles';
import { GlobalControls, SettingsControls } from './GlobalControls';
import { AmountsToggle } from './AmountsToggle';
import { MobileFilterSheet } from './MobileFilterSheet';

const SECTION_ROUTES = NAV_SECTIONS.map((section) => ({
  section,
  routes: NAV_ROUTES.filter((r) => r.section === section),
}));
/** Pinned below the scrolling sections: notices, settings (and the install button). */
const FOOTER_ROUTES = NAV_ROUTES.filter((r) => r.section === 'footer');

const isSectionList = (value: unknown): boolean =>
  Array.isArray(value) && value.every((v) => (NAV_SECTIONS as readonly unknown[]).includes(v));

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

/**
 * Section heading and its toggle (open state is remembered); in the collapsed sidebar it turns into a
 * thin divider that still toggles.
 */
function NavSectionHeading({
  section,
  open,
  onToggle,
  collapsed = false,
  compact = false,
}: {
  section: NavSection;
  open: boolean;
  onToggle: () => void;
  collapsed?: boolean;
  compact?: boolean;
}) {
  const { t } = useTranslation();
  const label = t(`nav.sections.${section}`);
  return (
    <button
      type="button"
      onClick={onToggle}
      aria-expanded={open}
      title={collapsed ? label : undefined}
      className={cn(
        'group relative w-full flex items-end gap-1 rounded-md text-left cursor-pointer focus:outline-none focus-visible:ring-1 focus-visible:ring-accent',
        // Drawer: 44 px on tablets; on phones, where all sections should fit, the tap area takes the gap above.
        compact
          ? "h-6 px-2.5 pb-1 before:absolute before:inset-x-0 before:-top-1.5 before:bottom-0 before:content-[''] md:h-11 md:items-center md:pb-0"
          : 'h-7 px-3 pb-1.5',
      )}
    >
      <span
        className={cn(
          'text-[11px] font-semibold uppercase tracking-wider text-fg-subtle group-hover:text-fg-muted truncate transition-opacity',
          SIDEBAR_MOTION,
          collapsed ? 'opacity-0' : 'opacity-100',
        )}
      >
        {label}
      </span>
      <ChevronDown
        aria-hidden="true"
        className={cn(
          'h-3 w-3 mb-px shrink-0 text-fg-subtle group-hover:text-fg-muted transition-[opacity,transform,color]',
          SIDEBAR_MOTION,
          !open && '-rotate-90',
          collapsed ? 'opacity-0' : 'opacity-100',
        )}
      />
      <span
        aria-hidden="true"
        className={cn(
          'absolute left-3 right-3 bottom-2.5 border-t border-border transition-opacity',
          SIDEBAR_MOTION,
          collapsed ? 'opacity-100' : 'opacity-0',
        )}
      />
    </button>
  );
}

interface NavBadge {
  count: number;
  tone: 'warning' | 'error';
}

const BADGE_TONE = { warning: 'bg-warning text-bg', error: 'bg-negative-solid text-negative-fg' } as const;

/** Open notices for the nav badge: count plus the worst severity. */
function useNoticeBadge(): NavBadge | null {
  const { data } = useNoticesQuery();
  const count = (data?.notices.length ?? 0) + (data?.errorLog.length ?? 0);
  if (!count) return null;
  return { count, tone: data && data.errorLog.length > 0 ? 'error' : 'warning' };
}

/** One nav entry, shared by the desktop sidebar and the mobile drawer. */
function NavItem({
  route,
  active,
  variant,
  collapsed = false,
  badge,
  onNavigate,
}: {
  route: NavRoute;
  active: boolean;
  variant: 'sidebar' | 'drawer';
  collapsed?: boolean;
  badge?: NavBadge | null;
  onNavigate?: () => void;
}) {
  const { t } = useTranslation();
  const openSection = useOpenSection();
  const { to, icon: Icon, end } = route;
  const name = route.label ?? t(route.labelKey);
  const label = badge ? `${name} ${badge.count}` : name;
  // NavLink would only mark its own URL match as current; detail pages highlight their origin (`active`).
  const isActive = Boolean(useMatch({ path: to, end: end ?? false })) || active;
  return (
    <Link
      to={to}
      onClick={(e) => {
        openSection(to, e);
        onNavigate?.();
      }}
      title={variant === 'sidebar' && collapsed ? label : undefined}
      aria-label={badge ? label : undefined}
      aria-current={isActive ? 'page' : undefined}
      className={cn(
        'flex items-center rounded-lg text-sm font-medium transition-colors',
        variant === 'sidebar' ? 'gap-2.5 px-3 py-2 tap:min-h-11' : "relative w-full gap-2.5 px-2.5 min-h-[38px] md:min-h-11 py-1.5 text-left before:absolute before:inset-x-0 before:-inset-y-px before:content-['']",
        isActive
          ? 'bg-accent/12 text-accent'
          : cn('text-fg-muted hover:text-fg hover:bg-surface-hover', variant === 'drawer' && 'active:bg-surface-hover'),
      )}
    >
      <span className="relative shrink-0">
        <Icon className="h-4 w-4" aria-hidden="true" />
        {badge && variant === 'sidebar' && (
          <span
            aria-hidden="true"
            className={cn(
              'absolute -top-1 -right-1 h-2 w-2 rounded-full ring-2 ring-surface transition-opacity',
              SIDEBAR_MOTION,
              BADGE_TONE[badge.tone],
              collapsed ? 'opacity-100' : 'opacity-0',
            )}
          />
        )}
      </span>
      {variant === 'sidebar' ? (
        <SidebarLabel hidden={collapsed}>{name}</SidebarLabel>
      ) : (
        <span className="truncate" title={route.label}>{name}</span>
      )}
      {badge && (
        <span
          aria-hidden="true"
          className={cn(
            'ml-auto min-w-5 h-5 px-1.5 rounded-full text-[11px] font-semibold tabular-nums leading-5 text-center transition-opacity',
            SIDEBAR_MOTION,
            BADGE_TONE[badge.tone],
            variant === 'sidebar' && collapsed && 'opacity-0',
          )}
        >
          {badge.count}
        </span>
      )}
    </Link>
  );
}

/** Scrolls a sidebar, and nothing else, until the entry of the open page shows; one that shows already stays where it is. */
function revealActiveEntry(nav: HTMLElement | null) {
  const entry = nav?.querySelector('a[aria-current="page"]');
  if (!nav || !entry) return;
  const { top, bottom } = nav.getBoundingClientRect();
  const { top: entryTop, bottom: entryBottom } = entry.getBoundingClientRect();
  const margin = 12;
  if (entryBottom > bottom) nav.scrollTop += entryBottom - bottom + margin;
  else if (entryTop < top) nav.scrollTop -= top - entryTop + margin;
}

/** Loaded on demand: it brings the chart library. */
const ShareImageSheet = lazy(() => import('@/components/share/ShareImageSheet').then((m) => ({ default: m.ShareImageSheet })));

export function AppShell({ children }: { children: ReactNode }) {
  const { t } = useTranslation();
  const { authMode } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  const { detailTitle, largeTitleInView, scrolledSectionTitle, selectedFileId, amountsHidden, setAmountsHidden } = usePortfolio();
  useLinkedScope();
  useStaleScopeReset();
  // Every route restores its scroll position on Back/Forward once its data is in (#475, #488, #504): owned
  // here so a new page or mask cannot forget it.
  useScrollRestoration();
  const [collapsed, setCollapsed] = usePersistentState('folio.nav.collapsed', false, { storage: 'local', isValid: (v) => typeof v === 'boolean' });
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const drawerRef = useRef<HTMLDivElement>(null);
  useOverlayKeyboard(mobileNavOpen, drawerRef, () => setMobileNavOpen(false));
  useOverlayEntry(mobileNavOpen, () => setMobileNavOpen(false));
  // Widening to the permanent sidebar (a tablet turned to landscape) closes the drawer CSS hides there.
  const fromDesktop = useMediaQuery(FROM_DESKTOP);
  useEffect(() => {
    if (fromDesktop) setMobileNavOpen(false);
  }, [fromDesktop]);
  const [settingsDrawerOpen, setSettingsDrawerOpen] = useState(false);
  const [importModalOpen, setImportModalOpen] = useState(false);
  const [importInitialFiles, setImportInitialFiles] = useState<File[] | undefined>(undefined);
  const [importInitialError, setImportInitialError] = useState<string | undefined>(undefined);
  const [importResumed, setImportResumed] = useState<PausedImport | undefined>(undefined);
  const openNewSecurity = useOpenNewSecurity();
  const [iosInstallOpen, setIosInstallOpen] = useState(false);
  const { canInstall, isIosFallback, promptInstall } = usePwaInstall();
  const noticeBadge = useNoticeBadge();
  const canWrite = useCanWrite();
  const [ownActions, setPageActions] = useState<readonly PageAction[]>([]);
  const [shareModel, setShareModel] = useState<ShareModel | null>(null);
  // `count` makes each opening start anew, with amounts left out.
  const [shareSheet, setShareSheet] = useState({ open: false, count: 0 });
  const canShare = shareModel !== null;
  const openShareImage = useCallback(() => setShareSheet(({ count }) => ({ open: true, count: count + 1 })), []);
  const [themeOpen, setThemeOpen] = useState(false);
  const menuActions = useMemo<readonly PageAction[]>(() => {
    const share = { id: 'share-image', label: t('share.title'), icon: Share2, group: 'share', onSelect: openShareImage };
    const amounts = {
      id: 'toggle-amounts',
      label: t(amountsHidden ? 'controls.showAmounts' : 'controls.hideAmounts'),
      icon: amountsHidden ? Eye : EyeOff,
      group: 'app',
      onSelect: () => setAmountsHidden(!amountsHidden),
    };
    return [
      ...ownActions,
      ...(canShare ? [share] : []),
      // From lg the eye has its own button.
      ...(fromDesktop ? [] : [amounts]),
      { id: 'theme', label: t('controls.theme'), icon: SunMoon, group: 'app', onSelect: () => setThemeOpen(true) },
    ];
  }, [ownActions, canShare, openShareImage, fromDesktop, amountsHidden, setAmountsHidden, t]);
  const pageActionsContext = useMemo(() => ({ setActions: setPageActions, setShareModel, openShareImage }), [openShareImage]);
  const [closedSections, setClosedSections] = usePersistentState<NavSection[]>(
    'folio.nav.closedSections',
    [...NAV_SECTIONS_COLLAPSED_BY_DEFAULT],
    { storage: 'local', isValid: isSectionList },
  );
  const badgeFor = (r: NavRoute) => (r.to === NOTICES_PATH ? noticeBadge : null);

  const handleInstallClick = () => {
    setMobileNavOpen(false);
    if (isIosFallback) {
      setIosInstallOpen(true);
    } else {
      void promptInstall();
    }
  };

  const route = resolveRoute(location.pathname, location.state);
  const isDetailSubView = route.isDetail;
  const dashboards = useDashboardsQuery().data?.dashboards;
  const dashboardRoutes = useMemo(() => (dashboards ?? []).map((d) => dashboardNavRoute(d.id, d.name)), [dashboards]);
  const openDashboard = dashboards?.find((d) => dashboardPath(d.id) === location.pathname);
  // The filters change nothing on a dashboard that brings its own.
  const barScope = openDashboard?.filter ? 'object' : topBarScope(location.pathname);
  // The entry a page belongs to, also where its own path matches none: a mask opened from a ⋯ menu highlights the view
  // it edits, a security opened from Trades keeps "Trades".
  const isNavActive = (to: string) => route.isDetail && route.navRoot === to;
  // A folded section unfolds while one of its pages is open. Folded by hand even then, it keeps the entry of that page,
  // so the highlight never vanishes.
  const openSectionId = SECTION_ROUTES.find(({ section, routes }) =>
    (section === 'dashboards' ? dashboardRoutes : routes).some((r) => r.to === route.navRoot),
  )?.section;
  const [foldedHere, setFoldedHere] = useState<NavSection | null>(null);
  if (foldedHere && foldedHere !== openSectionId) setFoldedHere(null);
  const isSectionOpen = (section: NavSection) =>
    section === openSectionId ? foldedHere !== section : !closedSections.includes(section);
  // When the page changes, not on every render: whoever scrolls the sidebar meanwhile keeps the place. The dashboards
  // arrive late and push the entries below them down, and the entries for editing appear once writing is allowed.
  const sidebarRef = useRef<HTMLElement>(null);
  // On the document, because the fullscreen chart beside the sidebar is mounted outside of this component.
  useLayoutEffect(() => {
    document.documentElement.style.setProperty('--folio-sidebar-width', collapsed ? '4rem' : '14rem');
  }, [collapsed]);
  const drawerNavRef = useRef<HTMLElement>(null);
  const dashboardCount = dashboardRoutes.length;
  useLayoutEffect(() => {
    revealActiveEntry(sidebarRef.current);
    if (mobileNavOpen) revealActiveEntry(drawerNavRef.current);
  }, [location.pathname, openSectionId, dashboardCount, canWrite, mobileNavOpen]);
  const toggleSection = (section: NavSection) => {
    const fold = isSectionOpen(section);
    if (section === openSectionId) setFoldedHere(fold ? section : null);
    setClosedSections((prev) => (fold ? [...new Set([...prev, section])] : prev.filter((s) => s !== section)));
  };
  const navSections = SECTION_ROUTES.map(({ section, routes }) => {
    const usable = (section === 'dashboards' ? dashboardRoutes : routes).filter((r) => !r.writeOnly || canWrite);
    const open = isSectionOpen(section);
    return { section, open, routes: open ? usable : usable.filter((r) => route.navRoot === r.to), hidden: usable.length === 0 };
  }).filter((s) => !s.hidden);
  const mobileTitle = (isDetailSubView ? detailTitle : openDashboard?.name) || t(route.titleKey);
  // Names the browser tab, its history entry and a printed PDF.
  useEffect(() => {
    document.title = `${mobileTitle} · ${t('app.name')}`;
  }, [mobileTitle, t]);

  // Detail pages show their title large in the content (PageHeader); the bar only picks it up once
  // that large title has scrolled away. Until the header has mounted (loading, lazy chunk) the bar
  // stays empty too, otherwise it would flash a title and fade it out again on every open.
  const largeTitleShown = isDetailSubView && largeTitleInView !== false;
  // Desktop: the bar takes over the page title once the content's title has scrolled away, for detail
  // pages (their name) and overview pages (the section name) alike.
  const compactDetailTitle = isDetailSubView
    ? largeTitleInView === false
      ? detailTitle
      : null
    : scrolledSectionTitle;
  // The bar text only changes while it is visible: a title arriving while the bar fades out (the
  // detail name replacing "Bestände") would otherwise blink through the fade.
  const [barTitle, setBarTitle] = useState(mobileTitle);
  if (!largeTitleShown && barTitle !== mobileTitle) setBarTitle(mobileTitle);

  const handleBack = useBack();
  const openSection = useOpenSection();

  const [importSession, setImportSession] = useState(0);
  // An import whose security is searched online comes back with the history entry it was opened on, however the
  // search ends. Its files stay in memory only, so a reload in between loses them.
  const pausedImport = useRef<{ at: string; fileId: string | null; state: PausedImport } | null>(null);
  const openImportWith = useCallback((files?: File[], error?: string, resumed?: PausedImport) => {
    pausedImport.current = null;
    setImportInitialFiles(files);
    setImportInitialError(error);
    setImportResumed(resumed);
    setImportSession((n) => n + 1); // remount so a new hand-off replaces an already open dialog
    setImportModalOpen(true);
  }, []);

  const handleImportModalOpenChange = (open: boolean) => {
    setImportModalOpen(open);
    if (!open) {
      setImportInitialFiles(undefined);
      setImportInitialError(undefined);
      setImportResumed(undefined);
    }
  };
  const searchForImport = (state: PausedImport) => {
    pausedImport.current = { at: location.key, fileId: selectedFileId, state };
    handleImportModalOpenChange(false);
    openNewSecurity({ q: state.search.text, returnTo: IMPORT_RETURN });
  };
  useEffect(() => {
    const paused = pausedImport.current;
    if (paused?.at === location.key && paused.fileId === selectedFileId) openImportWith(undefined, undefined, paused.state);
  }, [location.key, selectedFileId, openImportWith]);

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

  const handleSettingsOpenChange = (open: boolean) => {
    if (open) dismissAllChartTooltips();
    setSettingsDrawerOpen(open);
  };

  // Opens the drawer: phones have it in their title row, tablets before the brand.
  const menuButton = (className: string) => (
    <Button
      variant="ghost"
      size="icon"
      onClick={() => handleMobileNavOpenChange(true)}
      aria-label={t('controls.openMenu')}
      aria-expanded={mobileNavOpen}
      aria-controls="folio-mobile-nav-drawer"
      className={cn('relative h-11 w-11 shrink-0 text-fg', className)}
    >
      <Menu className="h-5 w-5" />
      {noticeBadge && (
        <span
          aria-hidden="true"
          className={cn(
            'absolute top-2.5 right-2.5 h-2.5 w-2.5 rounded-full ring-2 ring-surface',
            BADGE_TONE[noticeBadge.tone],
          )}
        />
      )}
    </Button>
  );

  return (
    <div
      className="min-h-dvh flex bg-bg text-fg"
    >
      {/* Bypass block (WCAG 2.4.1): the first Tab stop, visible only while focused. */}
      <a
        href="#folio-main"
        onClick={(e) => {
          e.preventDefault();
          document.getElementById('folio-main')?.focus();
        }}
        className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-[60] focus:rounded-lg focus:bg-surface focus:px-4 focus:py-2.5 focus:text-sm focus:font-medium focus:text-fg focus:shadow-lg focus:outline-none focus:ring-2 focus:ring-accent/60"
      >
        {t('controls.skipToContent')}
      </a>
      {/* Brand from md: on tablets it follows the header's menu button. Desktop: one fixed element that
          glides between the start of the sidebar's top row (expanded, collapse button at the row's right end) and the start of the header bar
          (collapsed, the expand button then fills the narrow sidebar row), so the logo never disappears. First in the DOM after the skip link, so it is also the first navigation Tab stop. */}
      <NavLink
        to="/"
        onClick={(e) => openSection('/', e)}
        className={cn(
          'hidden md:flex print:hidden fixed top-0 left-[env(safe-area-inset-left)] z-40 h-14 items-center gap-2.5 translate-x-16 transition-transform',
          SIDEBAR_MOTION,
          collapsed ? 'lg:translate-x-22' : 'lg:translate-x-5',
        )}
      >
        <FolioLogo className="h-8 w-8" />
        <span className="text-sm font-semibold tracking-tight text-fg">{t('app.name')}</span>
      </NavLink>

      {/* Desktop collapsible sidebar (from lg; the drawer replaces it below). Nothing is swapped on
          toggle: the width animates, icons keep a fixed 64px column and labels fade, so collapse/expand is one continuous morph. */}
      <aside
        aria-label={t('nav.primary')}
        className={cn(
          'hidden lg:flex print:hidden flex-col shrink-0 overflow-x-hidden border-r border-border bg-surface sticky top-0 h-dvh transition-[width]',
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
            className="absolute right-4 top-3 tap:top-1.5"
          >
            {/* Rides the sidebar's right edge; the icon fades in after the morph so it never crosses the gliding brand. */}
            <span
              key={collapsed ? 'open' : 'close'}
              className="animate-[folio-fade-in_150ms_ease-out_220ms_both] motion-reduce:animate-none"
            >
              {collapsed ? <PanelLeftOpen className="h-4 w-4" /> : <PanelLeftClose className="h-4 w-4" />}
            </span>
          </Button>
        </div>

        <nav ref={sidebarRef} className="flex-1 flex flex-col p-3 overflow-y-auto overflow-x-hidden">
          {navSections.map(({ section, routes, open }) => (
            <div key={section} className="space-y-1 pt-2 first:pt-0">
              <NavSectionHeading
                section={section}
                open={open}
                onToggle={() => toggleSection(section)}
                collapsed={collapsed}
              />
              {routes.map((r) => (
                <NavItem key={r.to} route={r} variant="sidebar" collapsed={collapsed} active={isNavActive(r.to)} />
              ))}
            </div>
          ))}
        </nav>

        <div className="shrink-0 p-3 border-t border-border space-y-1">
          {FOOTER_ROUTES.map((r) => (
            <NavItem
              key={r.to}
              route={r}
              variant="sidebar"
              collapsed={collapsed}
              active={isNavActive(r.to)}
              badge={badgeFor(r)}
            />
          ))}
          {canInstall && (
            <button
              type="button"
              onClick={handleInstallClick}
              aria-label={t('controls.installApp')}
              title={collapsed ? t('controls.installApp') : undefined}
              className="!mt-2 w-full flex items-center gap-2.5 rounded-lg px-3 py-2 tap:min-h-11 text-sm font-medium bg-accent/12 text-accent hover:bg-accent/20 border border-accent/25 transition-colors cursor-pointer focus:outline-none focus-visible:ring-1 focus-visible:ring-accent"
            >
              <Download className="h-4 w-4 shrink-0" aria-hidden="true" />
              <SidebarLabel hidden={collapsed}>{t('controls.installApp')}</SidebarLabel>
            </button>
          )}
        </div>
      </aside>


      {/* Main Column */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Top header. Side insets here and on <main>: a phone held sideways must not hide the menu button under its notch. */}
        <header className="print:hidden sticky top-0 z-30 h-12 md:h-14 border-b border-border bg-surface/95 backdrop-blur-md pl-[calc(0.625rem+env(safe-area-inset-left))] pr-[calc(0.625rem+env(safe-area-inset-right))] md:pl-[calc(1.5rem+env(safe-area-inset-left))] md:pr-[calc(1.5rem+env(safe-area-inset-right))] flex items-center justify-between gap-2">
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
              menuButton('-ml-1.5')
            )}
            <h1
              aria-hidden={largeTitleShown || undefined}
              className={cn(
                'text-sm font-semibold tracking-tight text-fg truncate',
                TITLE_FADE,
                largeTitleShown && 'opacity-0 translate-y-1',
              )}
            >
              {barTitle}
            </h1>
            {IS_DEMO_MODE && !isDetailSubView && (
              <Badge variant="accent" className="text-[10px] px-1.5 py-0 shrink-0">
                {t('app.demoTag')}
              </Badge>
            )}
          </div>

          {/* Tablet: the drawer's menu button; its wrapper hides it, as Button sets its own display. */}
          <div className="hidden md:block lg:hidden shrink-0 -ml-3">{menuButton('')}</div>

          {/* Keeps the header controls clear of the brand: always on tablets, on desktop while the sidebar is collapsed */}
          <div
            aria-hidden="true"
            className={cn(
              'hidden md:block shrink-0 transition-[width]',
              SIDEBAR_MOTION,
              'w-[6.25rem]',
              !collapsed && 'lg:w-0',
            )}
          />

          {/* Desktop compact title of a detail page, once its large title has scrolled away */}
          <div className="hidden md:flex flex-1 min-w-0">
            <span
              data-compact-title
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
          <div className="hidden md:flex items-center justify-end gap-2 lg:gap-3 min-w-0">
            {IS_DEMO_MODE && (
              <Badge variant="accent" className="shrink-0">
                {t('controls.demoBadge')}
              </Badge>
            )}
            <GlobalControls
              layout="desktop"
              scope={barScope}
              onOpenImport={() => {
                dismissAllChartTooltips();
                openImportWith();
              }}
            />
            {(fromDesktop || amountsHidden) && <AmountsToggle className="-mx-1" />}
            <PageActionBar actions={menuActions} />
          </div>

          {/* Mobile split controls: scope (sliders: which accounts/depots) + more (import, quotes, language). The funnel belongs to list filters. */}
          <div className="flex md:hidden items-center gap-0.5 shrink-0">
            <MobileFilterSheet scope={barScope} onOpen={dismissAllChartTooltips} />

            {amountsHidden && <AmountsToggle />}
            <BottomSheet
              open={settingsDrawerOpen}
              onOpenChange={handleSettingsOpenChange}
              onlyBelow="tablet"
              title={t('controls.more')}
              trigger={
                <Button variant="ghost" size="icon" aria-label={t('controls.more')} className="h-11 w-11 text-fg-muted hover:text-fg">
                  <EllipsisVertical className="h-4 w-4" />
                </Button>
              }
            >
              {/* One ⋯ on phones: the page's own actions (edit, new …) above the app-wide ones. */}
              <div className={cn('-mx-1 space-y-0.5', (barScope !== 'app' || authMode === 'password') && 'mb-3 pb-3 border-b border-border')}>
                {menuActions.map(({ id, label, icon: Icon, onSelect, group, danger }, i) => (
                  <div key={id}>
                    {i > 0 && group !== menuActions[i - 1]?.group && (
                      <div role="separator" className="my-1.5 border-t border-border" />
                    )}
                    <button
                      type="button"
                      data-action={id}
                      onClick={() => {
                        setSettingsDrawerOpen(false);
                        onSelect();
                      }}
                      className={cn(
                        'w-full flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium text-left cursor-pointer',
                        danger ? 'text-negative hover:bg-negative-bg active:bg-negative-bg' : 'text-fg hover:bg-surface-hover active:bg-surface-hover',
                      )}
                    >
                      {Icon && <Icon className={cn('h-4 w-4 shrink-0', !danger && 'text-fg-muted')} aria-hidden="true" />}
                      <span className="truncate">{label}</span>
                    </button>
                  </div>
                ))}
              </div>
              <SettingsControls
                layout="mobile"
                scope={barScope}
                onOpenImport={() => {
                  setSettingsDrawerOpen(false);
                  dismissAllChartTooltips();
                  openImportWith();
                }}
              />
            </BottomSheet>
          </div>
        </header>

        {/* Page Content: full-bleed on mobile (<768px), spacious container on desktop (no bottom nav padding!) */}
        <main id="folio-main" tabIndex={-1} className="focus:outline-none flex-1 w-full max-w-[1440px] mx-auto pl-[env(safe-area-inset-left)] pr-[env(safe-area-inset-right)] py-0 pb-6 md:pl-[calc(1.5rem+env(safe-area-inset-left))] md:pr-[calc(1.5rem+env(safe-area-inset-right))] md:py-6 md:pb-8 min-w-0 print:max-w-none print:p-0">
          <PageActionsContext.Provider value={pageActionsContext}>{children}</PageActionsContext.Provider>
        </main>
      </div>

      {/* Slide-out navigation drawer below lg (Always-mounted CSS transform — zero unmount/blur compositor races!) */}
      <div
        aria-hidden="true"
        onClick={() => setMobileNavOpen(false)}
        className={cn(
          'lg:hidden fixed inset-0 z-50 bg-black/60 transition-opacity duration-200 motion-reduce:transition-none',
          mobileNavOpen ? 'opacity-100 pointer-events-auto' : 'opacity-0 pointer-events-none',
        )}
      />
      <div
        ref={drawerRef}
        id="folio-mobile-nav-drawer"
        tabIndex={-1}
        role="dialog"
        aria-modal={mobileNavOpen}
        aria-hidden={!mobileNavOpen}
        aria-label={t('nav.mobile')}
        inert={!mobileNavOpen ? true : undefined}
        className={cn(
          'lg:hidden fixed inset-y-0 left-0 z-50 w-[calc(16rem+env(safe-area-inset-left))] max-w-[80vw] pl-[env(safe-area-inset-left)] border-r border-border bg-surface flex flex-col transition-[transform,box-shadow] duration-200 ease-out will-change-transform motion-reduce:transition-none focus:outline-none',
          // No shadow while closed: off-screen it would still bleed a grey edge into the light theme.
          mobileNavOpen
            ? 'translate-x-0 pointer-events-auto shadow-2xl'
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
            aria-label={t('common.close')}
            onClick={() => setMobileNavOpen(false)}
            className="h-11 w-11 -mr-1.5"
          >
            <X className="h-4 w-4" />
          </Button>
        </div>
        <nav
          ref={drawerNavRef}
          aria-label={t('nav.mobile')}
          className="flex-1 flex flex-col p-2 overflow-y-auto overscroll-contain"
        >
          {navSections.map(({ section, routes, open }) => (
            <div key={section} data-section={section} className="space-y-0.5 pt-1.5 first:pt-0">
              <NavSectionHeading section={section} open={open} onToggle={() => toggleSection(section)} compact />
              {routes.map((r) => (
                <NavItem
                  key={r.to}
                  route={r}
                  variant="drawer"
                  active={isNavActive(r.to)}
                  onNavigate={() => setMobileNavOpen(false)}
                />
              ))}
            </div>
          ))}
        </nav>
        <div className="shrink-0 p-2 border-t border-border space-y-0.5">
          {FOOTER_ROUTES.map((r) => (
            <NavItem
              key={r.to}
              route={r}
              variant="drawer"
              active={isNavActive(r.to)}
              badge={badgeFor(r)}
              onNavigate={() => setMobileNavOpen(false)}
            />
          ))}
          {canInstall && (
            <button
              type="button"
              onClick={handleInstallClick}
              aria-label={t('controls.installApp')}
              className="!mt-1.5 w-full flex items-center gap-2.5 rounded-lg px-2.5 min-h-[38px] py-1.5 text-sm font-medium text-left bg-accent/12 text-accent hover:bg-accent/20 active:bg-accent/20 border border-accent/25 transition-colors cursor-pointer"
            >
              <Download className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span className="truncate">{t('controls.installApp')}</span>
            </button>
          )}
        </div>
      </div>

      {/* iOS Safari Install Instructions Dialog */}
      <ModalDialog
        open={iosInstallOpen}
        onOpenChange={setIosInstallOpen}
        size="sm"
        title={t('controls.installIosTitle')}
        description={t('controls.installIosDesc')}
        footer={
          <DialogClose asChild>
            <Button variant="default" size="sm">
              {t('import.close')}
            </Button>
          </DialogClose>
        }
      >
        {null}
      </ModalDialog>

      <ThemeSheet open={themeOpen} onOpenChange={setThemeOpen} />

      {shareModel && shareSheet.count > 0 && (
        <Suspense fallback={null}>
          <ShareImageSheet
            key={shareSheet.count}
            model={shareModel}
            open={shareSheet.open}
            onOpenChange={(open) => setShareSheet((s) => ({ ...s, open }))}
          />
        </Suspense>
      )}

      {/* PDF / CSV Drag-and-Drop Import Modal (mounted only while open) */}
      {importModalOpen && (
        <ImportModal
          key={importSession}
          open={importModalOpen}
          onOpenChange={handleImportModalOpenChange}
          initialFiles={importInitialFiles}
          initialError={importInitialError}
          resumed={importResumed}
          onSearchSecurity={searchForImport}
        />
      )}
    </div>
  );
}

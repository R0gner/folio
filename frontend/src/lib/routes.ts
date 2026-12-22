import {
  ArrowLeftRight,
  Bell,
  Briefcase,
  ChartLine,
  Coins,
  Eye,
  History,
  Landmark,
  LayoutDashboard,
  Layers,
  LayoutGrid,
  PanelsTopLeft,
  CalendarSync,
  FolderOpen,
  PieChart,
  Settings,
  Tags,
  TrendingUp,
  type LucideIcon,
} from 'lucide-react';

/**
 * Single source of truth for Folio's routes: the nav entries and which paths are detail views of
 * which nav entry. A new page adds one entry here instead of teaching AppShell another regex.
 */
export interface NavRoute {
  to: string;
  labelKey: string;
  /** The user's own name for the entry; shown instead of `labelKey`. */
  label?: string;
  icon: LucideIcon;
  /** Match only the exact path (otherwise sub-paths keep this entry active). */
  end?: boolean;
  /** Navigation section: the headed sections on top, `footer` in the pinned area at the bottom. */
  section: NavSection | 'footer';
  /** Management page: hidden while the server takes no writes (read-only, demo). */
  writeOnly?: boolean;
  /**
   * The page exists to edit what it shows (AGENTS.md §3.15): its "New …" is a `PrimaryAction` (filled
   * button, FAB on phones). Every other page is analysis-first and keeps "New …" in the top bar actions.
   * The e2e smoke checks both ways.
   */
  editing?: true;
}

/** Headed sidebar sections, in display order. `dashboards` has one entry per dashboard of the file, if any. */
export const NAV_SECTIONS = ['portfolio', 'dashboards', 'analysis', 'data'] as const;
export type NavSection = (typeof NAV_SECTIONS)[number];

/** How a period's result came about; the overview's total gain leads there. */
export const PERFORMANCE_PATH = '/performance';

export const NAV_ROUTES: readonly NavRoute[] = [
  { to: '/', labelKey: 'nav.overview', icon: LayoutDashboard, end: true, section: 'portfolio' },
  { to: '/holdings', labelKey: 'nav.holdings', icon: Briefcase, end: true, section: 'portfolio' },
  { to: '/transactions', labelKey: 'nav.transactions', icon: ArrowLeftRight, section: 'portfolio' },
  { to: '/accounts', labelKey: 'nav.accounts', icon: Landmark, section: 'portfolio' },
  { to: '/watchlists', labelKey: 'nav.watchlists', icon: Eye, section: 'portfolio', editing: true },
  { to: '/performance', labelKey: 'nav.performance', icon: ChartLine, section: 'analysis' },
  { to: '/taxonomies', labelKey: 'nav.taxonomies', icon: PieChart, section: 'analysis' },
  { to: '/dividends', labelKey: 'nav.dividends', icon: Coins, section: 'analysis' },
  { to: '/trades', labelKey: 'nav.trades', icon: TrendingUp, section: 'analysis' },
  { to: '/plans', labelKey: 'nav.plans', icon: CalendarSync, section: 'analysis' },
  { to: '/data/securities', labelKey: 'nav.dataSecurities', icon: Layers, section: 'data', writeOnly: true, editing: true },
  { to: '/data/taxonomies', labelKey: 'nav.dataTaxonomies', icon: Tags, section: 'data', writeOnly: true, editing: true },
  { to: '/data/dashboards', labelKey: 'nav.dataDashboards', icon: PanelsTopLeft, section: 'data', writeOnly: true, editing: true },
  { to: '/data/files', labelKey: 'nav.dataFiles', icon: FolderOpen, section: 'data', writeOnly: true, editing: true },
  { to: '/activity', labelKey: 'nav.activity', icon: History, section: 'data' },
  { to: '/notices', labelKey: 'nav.notices', icon: Bell, section: 'footer' },
  { to: '/settings', labelKey: 'nav.settings', icon: Settings, section: 'footer' },
];

/** One of the user's dashboards. */
export function dashboardPath(id: string): string {
  return `/dashboards/${encodeURIComponent(id)}`;
}

/** Nav entry of a dashboard; the name comes from the file, so it is not in `NAV_ROUTES`. */
export function dashboardNavRoute(id: string, name?: string): NavRoute {
  return { to: dashboardPath(id), labelKey: 'nav.dashboard', label: name, icon: LayoutGrid, section: 'dashboards' };
}

/** A level of a dashboard's edit page below its arrangement: a page of its own on phones, the side panel on wide screens. */
export type DashboardEditLevel = 'settings' | 'add' | { tile: string };

/** Dashboards management: the list, or one dashboard's edit page. */
export function dataDashboardPath(id?: string, level?: DashboardEditLevel): string {
  if (!id) return '/data/dashboards';
  const base = `/data/dashboards/edit/${encodeURIComponent(id)}`;
  if (!level) return base;
  return typeof level === 'string' ? `${base}/${level}` : `${base}/tile/${encodeURIComponent(level.tile)}`;
}

/** New dashboard; `from` preselects a dashboard to copy. */
export function newDashboardPath(from?: string): string {
  return from ? `/data/dashboards/new?from=${encodeURIComponent(from)}` : '/data/dashboards/new';
}

/** Settings tabs; `?tab=` selects one. */
export const SETTINGS_TABS = ['general', 'quote-sources', 'rules'] as const;
export type SettingsTab = (typeof SETTINGS_TABS)[number];

/** The only place that knows the settings URL. */
export function settingsPath(tab?: SettingsTab): string {
  return tab && tab !== 'general' ? `/settings?tab=${tab}` : '/settings';
}

/** Path of the notices view; its nav entry carries the open-notices badge. */
export const NOTICES_PATH = '/notices';

interface DetailRoute {
  pattern: RegExp;
  /** Nav entry the detail belongs to: back target without history, highlighted nav item. */
  parent: string;
  /** Detail reachable from many lists; the opener passes its nav entry as `state.fromTab`. */
  sharedEntity?: boolean;
}

const DETAIL_ROUTES: readonly DetailRoute[] = [
  { pattern: /^\/securities\/.+/, parent: '/holdings', sharedEntity: true },
  { pattern: /^\/holdings\/.+/, parent: '/holdings', sharedEntity: true },
  { pattern: /^\/accounts\/.+/, parent: '/accounts' },
  { pattern: /^\/plans\/.+/, parent: '/plans' },
  // Masks without an analysis counterpart of their own: opened from ⋯ menus, they belong to the view they edit.
  { pattern: /^\/data\/transactions\/.+/, parent: '/transactions' },
  { pattern: /^\/data\/accounts(\/.*)?$/, parent: '/accounts' },
  { pattern: /^\/data\/securities\/.+/, parent: '/data/securities' },
  { pattern: /^\/data\/plans(\/.*)?$/, parent: '/plans' },
  { pattern: /^\/data\/files\/.+/, parent: '/data/files' },
  { pattern: /^\/data\/dashboards\/.+/, parent: '/data/dashboards' },
  { pattern: /^\/data\/taxonomies\/.+/, parent: '/data/taxonomies' },
];

/** Sidebar sections that start collapsed (rarely used): management views without an analysis counterpart. */
export const NAV_SECTIONS_COLLAPSED_BY_DEFAULT: readonly NavSection[] = ['data'];

/** Editor of a cash account or depot in data maintenance; `new-account` / `new-depot` create one. */
export function dataAccountPath(target?: string): string {
  return target ? `/data/accounts/${target}` : '/data/accounts';
}

/** PP's grouped accounts in data maintenance; `new` creates one. */
export function dataClientFilterPath(target?: string): string {
  return target ? `/data/accounts/filters/${encodeURIComponent(target)}` : '/data/accounts/filters';
}


export interface ResolvedRoute {
  isDetail: boolean;
  /** Nav entry this path belongs to (for detail views: its parent). */
  navRoot: string;
  /** i18n key of the nav entry, used as bar title fallback. */
  titleKey: string;
  /** Shared entity detail (security): the nav highlight follows `state.fromTab`. */
  sharedEntity: boolean;
}

/**
 * Which global controls the desktop top bar shows (AGENTS.md §3.15): analysis views get the file switcher
 * and both filters; object pages and masks only the file switcher (filters change nothing there); pages
 * about the app itself (settings, log, notices) none of the portfolio controls.
 */
export type TopBarScope = 'analysis' | 'object' | 'app';
const ANALYSIS_PATHS = ['/', '/holdings', '/transactions', '/accounts', PERFORMANCE_PATH, '/taxonomies', '/dividends', '/trades', '/dashboards'];
/** Lists that follow the filters while a page of one entry shows all of it. */
const ANALYSIS_LIST_PATHS = ['/plans'];
const APP_PATHS = ['/settings', '/activity', NOTICES_PATH];

export function topBarScope(pathname: string): TopBarScope {
  const under = (base: string) => (base === '/' ? pathname === '/' : pathname === base || pathname.startsWith(`${base}/`));
  if (APP_PATHS.some(under)) return 'app';
  return ANALYSIS_LIST_PATHS.includes(pathname) || ANALYSIS_PATHS.some(under) ? 'analysis' : 'object';
}

function navFor(path: string): NavRoute | undefined {
  const dashboard = /^\/dashboards\/([^/]+)$/.exec(path);
  if (dashboard) return dashboardNavRoute(decodeURIComponent(dashboard[1]));
  return NAV_ROUTES.find((r) => (r.to === '/' ? path === '/' : path === r.to || path.startsWith(`${r.to}/`)));
}

export function resolveRoute(pathname: string, state?: unknown): ResolvedRoute {
  const detail = DETAIL_ROUTES.find((d) => d.pattern.test(pathname));
  if (detail) {
    const fromTab = detail.sharedEntity ? (state as { fromTab?: string } | null)?.fromTab : undefined;
    const navRoot = fromTab && navFor(fromTab) ? fromTab : detail.parent;
    return {
      isDetail: true,
      navRoot,
      titleKey: navFor(detail.parent)?.labelKey ?? 'app.name',
      sharedEntity: Boolean(detail.sharedEntity),
    };
  }
  const nav = navFor(pathname);
  return { isDetail: false, navRoot: nav?.to ?? '/', titleKey: nav?.labelKey ?? 'app.name', sharedEntity: false };
}

/** Activity tabs of the security page; `?tab=` selects one and scrolls it into view. */
export const SECURITY_TABS = ['transactions', 'trades', 'dividends'] as const;
export type SecurityTab = (typeof SECURITY_TABS)[number];

/** The only place that knows the security detail URL. */
export function accountPath(uuid: string): string {
  return `/accounts/${uuid}`;
}

export function securityPath(uuid: string, tab?: SecurityTab): string {
  return tab ? `/securities/${uuid}?tab=${tab}` : `/securities/${uuid}`;
}

/** Booking editor in data maintenance; `new` creates one (`params` preselect fields, e.g. `security`). */
export function dataTransactionPath(target: string, params?: Record<string, string>): string {
  const base = `/data/transactions/${target}`;
  const query = params ? new URLSearchParams(params).toString() : '';
  return query ? `${base}?${query}` : base;
}

/** Tabs of the security editor; `?tab=` selects one. */
export const SECURITY_EDIT_TABS = ['master', 'quotes', 'events', 'classification'] as const;
export type SecurityEditTab = (typeof SECURITY_EDIT_TABS)[number];

/** Editor of a security of the file; `newSecurityPath` creates one. */
export function dataSecurityPath(target?: string, tab?: SecurityEditTab): string {
  if (!target) return '/data/securities';
  return tab && tab !== 'master' ? `/data/securities/${target}?tab=${tab}` : `/data/securities/${target}`;
}

/** Search for a quote source of a security of the file. */
export function findSourcePath(uuid: string): string {
  return `/data/securities/${uuid}/source`;
}

/** What the "New security" pages carry from step to step, in the URL so that a reload keeps it. */
export interface NewSecurityParams {
  /** The search text (search page), or the name to start the empty form with (by hand). */
  q?: string;
  /** More to start the empty form with. */
  isin?: string;
  wkn?: string;
  ticker?: string;
  /** Watchlist the security goes on: the one the search was opened from, or the one picked there. */
  watchlist?: string;
  /** Page that wants the security back instead of having it opened. */
  returnTo?: string;
}

/**
 * "New security": the online search, `{ key }` the choice of venue and quote source for one hit, and
 * `'manual'` the empty form. The form is no `new/<key>`, so no hit can ever collide with it.
 */
export function newSecurityPath(step: 'search' | 'manual' | { key: string }, params: NewSecurityParams = {}): string {
  const base =
    step === 'search'
      ? '/data/securities/new'
      : step === 'manual'
        ? '/data/securities/manual'
        : `/data/securities/new/${encodeURIComponent(step.key)}`;
  const query = new URLSearchParams();
  for (const field of ['q', 'isin', 'wkn', 'ticker'] as const) {
    const value = params[field];
    if (value) query.set(field, value);
  }
  if (params.watchlist) query.set('watchlist', params.watchlist);
  if (params.returnTo) query.set('return', params.returnTo);
  const text = query.toString();
  return text ? `${base}?${text}` : base;
}

export function readNewSecurityParams(query: URLSearchParams): NewSecurityParams {
  const returnTo = query.get('return');
  return {
    q: query.get('q') || undefined,
    isin: query.get('isin') || undefined,
    wkn: query.get('wkn') || undefined,
    ticker: query.get('ticker') || undefined,
    watchlist: query.get('watchlist') || undefined,
    returnTo: returnTo && isAppPath(returnTo) ? returnTo : undefined,
  };
}

/** A path of this app, safe to navigate to when it comes from the URL (never another host). */
export function isAppPath(path: string): boolean {
  if (!path.startsWith('/')) return false;
  const base = 'http://app.invalid';
  if (!URL.canParse(path, base)) return false;
  const url = new URL(path, base);
  return url.origin === base && Boolean(navFor(url.pathname) ?? DETAIL_ROUTES.find((d) => d.pattern.test(url.pathname)));
}

/** Files mask (`new` creates or imports one). */
export function dataFilePath(target?: string): string {
  return target ? `/data/files/${encodeURIComponent(target)}` : '/data/files';
}

/** Savings plan with its bookings; plans are addressed by their unique name. */
export function planPath(name: string): string {
  return `/plans/${encodeURIComponent(name)}`;
}

/** Savings plan mask; plans are addressed by their unique name under `edit/`, so a plan named "new" still
 *  opens (#512); `new` creates one. */
export function dataPlanPath(name?: string, create = false): string {
  if (create) return '/data/plans/new';
  return name ? `/data/plans/edit/${encodeURIComponent(name)}` : '/data/plans';
}

/** New classification; `from` preselects one to copy. */
export function newTaxonomyPath(from?: string): string {
  return from ? `/data/taxonomies/new?from=${encodeURIComponent(from)}` : '/data/taxonomies/new';
}

/** Classification management overview (`/data/taxonomies`) or one taxonomy mask (`new` creates one); `category` opens a category (`new` adds one under `parent`). */
export function dataTaxonomyPath(target?: string, category?: string, parent?: string): string {
  if (!target) return '/data/taxonomies';
  const query = new URLSearchParams();
  if (category) query.set('category', category);
  if (parent) query.set('parent', parent);
  const q = query.toString();
  return q ? `/data/taxonomies/${target}?${q}` : `/data/taxonomies/${target}`;
}

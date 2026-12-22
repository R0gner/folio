import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createOverlayHistory } from '@/lib/overlayHistory';

interface Entry {
  path: string;
  state: Record<string, unknown> | null;
}

/** A tab: session history whose traversals land later and fire `popstate`, and a router like React Router's. */
class Tab {
  entries: Entry[] = [{ path: '/', state: { idx: 0 } }];
  at = 0;
  /** The path the router renders and how often it rendered. */
  shown = '/';
  renders = 0;
  overlays!: ReturnType<typeof createOverlayHistory>;
  navigate!: ReturnType<ReturnType<typeof createOverlayHistory>['wrap']>;
  private listeners: ((event: PopStateEvent) => void)[] = [];
  private keys = 0;

  constructor() {
    this.load();
  }

  /** (Re)loads the document: the entries stay, everything in memory is new. */
  load() {
    this.listeners = [];
    this.overlays = createOverlayHistory(this.window());
    this.shown = this.entries[this.at].path;
    this.listeners.push(() => this.render());
    const navigateTo = (to: unknown, idx: number, start: number) => {
      this.entries.splice(start, Infinity, { path: String(to), state: { idx, key: `k${++this.keys}` } });
      this.at = start;
      this.render();
    };
    const idx = () => Number(this.entries[this.at].state?.idx);
    this.navigate = this.overlays.wrap({
      createHref: String,
      go: (delta) => this.go(delta),
      push: (to) => navigateTo(to, idx() + 1, this.at + 1),
      replace: (to) => {
        const after = this.entries.slice(this.at + 1);
        navigateTo(to, idx(), this.at);
        this.entries.push(...after);
      },
    });
  }

  private render() {
    const { path } = this.entries[this.at];
    this.renders += 1;
    if (path === this.shown) return;
    this.shown = path;
    // Sheets close when their page goes (`useAutoClose`, unmount).
    for (const close of [...closers]) close();
  }

  go(delta: number) {
    setTimeout(() => {
      if (!delta || !this.entries[this.at + delta]) return;
      this.at += delta;
      let stopped = false;
      const event = { stopImmediatePropagation: () => (stopped = true) } as unknown as PopStateEvent;
      for (const listener of this.listeners) if (!stopped) listener(event);
    });
  }

  private window(): Parameters<typeof createOverlayHistory>[0] {
    const current = () => this.entries[this.at];
    return {
      history: {
        get state() {
          return current().state;
        },
        go: (delta = 0) => this.go(delta),
        pushState: (state: Entry['state']) => {
          this.entries.splice(this.at + 1, Infinity, { path: current().path, state });
          this.at += 1;
        },
        replaceState: (state: Entry['state']) => {
          current().state = state;
        },
      },
      location: {
        get pathname() {
          return current().path;
        },
      },
      addEventListener: (_: string, listener: unknown) => this.listeners.push(listener as (event: PopStateEvent) => void),
      setTimeout,
      clearTimeout,
    } as unknown as Parameters<typeof createOverlayHistory>[0];
  }

  /** The paths in the history up to the current entry, an overlay's entry as `+`. */
  get trail() {
    return this.entries.slice(0, this.at + 1).map((e) => (e.state?.overlays ? '+' : e.path));
  }
}

/** Until every traversal has landed. */
const settled = () => vi.advanceTimersByTimeAsync(50);

let tab: Tab;
/** Names and close functions of the overlays on screen. */
let open: string[] = [];
let closers: (() => void)[] = [];

/** Opens an overlay the way a component does: closing it removes the entry. */
const show = (name: string, { refuses = false } = {}) => {
  const close = () => {
    const i = closers.indexOf(close);
    if (refuses || i === -1) return;
    closers.splice(i, 1);
    open.splice(i, 1);
    remove();
  };
  open.push(name);
  closers.push(close);
  const remove = tab.overlays.add({ close });
  return close;
};

/** A reload takes the overlays off the screen without closing them. */
const reload = () => {
  open = [];
  closers = [];
  tab.load();
};

const back = async () => {
  tab.go(-1);
  await settled();
};

afterEach(() => vi.useRealTimers());
beforeEach(async () => {
  vi.useFakeTimers();
  open = [];
  closers = [];
  tab = new Tab();
  tab.navigate.push('/list');
  await settled();
});

describe('overlay history', () => {
  it('closes one stacked overlay per Back, then leaves the page, without rendering the router', async () => {
    const { renders } = tab;
    show('sheet');
    await settled();
    show('confirm');
    await settled();
    expect(tab.trail).toEqual(['/', '/list', '+', '+']);
    await back();
    expect(open).toEqual(['sheet']);
    await back();
    expect(open).toEqual([]);
    expect(tab.trail).toEqual(['/', '/list']);
    expect(tab.renders).toBe(renders);
    await back();
    expect(tab.shown).toBe('/');
  });

  it('leaves no entry behind when a link in a stacked overlay is followed', async () => {
    show('sheet');
    show('confirm');
    await settled();
    tab.navigate.push('/security');
    await settled();
    expect(tab.trail).toEqual(['/', '/list', '/security']);
    await back();
    expect(tab.shown).toBe('/list');
  });

  it('removes the entry when the overlay closes by itself, also just before a link is followed', async () => {
    const close = show('sheet');
    await settled();
    close();
    close();
    tab.navigate.push('/security');
    await settled();
    expect(tab.trail).toEqual(['/', '/list', '/security']);
  });

  it('keeps one entry through quick open, close, open and when one overlay replaces another', async () => {
    show('a')();
    const close = show('b');
    await settled();
    close();
    show('c');
    expect(tab.trail).toEqual(['/', '/list', '+']);
    await settled();
    expect(tab.trail).toEqual(['/', '/list', '+']);
    expect(tab.entries).toHaveLength(3);
  });

  it('reopening while the entry is still being removed ends with one entry', async () => {
    const close = show('a');
    await settled();
    close();
    await Promise.resolve();
    show('b');
    await settled();
    expect(open).toEqual(['b']);
    expect(tab.trail).toEqual(['/', '/list', '+']);
  });

  it('skips a closed overlay on Forward and after a reload', async () => {
    show('sheet');
    await settled();
    await back();
    tab.go(1);
    await settled();
    expect(tab.trail).toEqual(['/', '/list']);

    show('sheet');
    await settled();
    reload();
    await settled();
    expect(tab.trail).toEqual(['/', '/list']);
    await back();
    expect(tab.shown).toBe('/');
  });

  it('navigate(-1) and the section switch count from the page, not from the overlay', async () => {
    tab.navigate.push('/security');
    show('sheet');
    await settled();
    expect(tab.overlays.pageIndex()).toBe(2);
    tab.navigate.go(-1);
    await settled();
    expect(tab.trail).toEqual(['/', '/list']);

    show('drawer');
    await settled();
    tab.overlays.rewind(() => {
      tab.navigate.replace('/');
      tab.navigate.push('/trades');
    });
    await settled();
    expect(tab.trail).toEqual(['/', '/trades']);
    expect(tab.shown).toBe('/trades');
  });

  it('a Back pressed while a section opens from the drawer stays in the app', async () => {
    show('drawer');
    await settled();
    expect(tab.overlays.startsAt('/')).toBe(true);
    tab.overlays.rewind(() => tab.navigate.replace('/trades'), 1);
    tab.go(-1);
    await settled();
    expect(tab.at).toBe(0);
    expect(tab.shown).toBe('/');
    tab.go(1);
    await settled();
    expect(tab.trail).toEqual(['/', '/trades']);

    reload();
    expect(tab.overlays.startsAt('/')).toBe(false);
  });

  it('gives an overlay that refuses to close its entry back', async () => {
    show('busy', { refuses: true });
    await settled();
    await back();
    expect(tab.trail).toEqual(['/', '/list', '+']);
    expect(tab.shown).toBe('/list');
  });

  it('keeps an overlay on top of a query change on its page', async () => {
    show('sheet');
    await settled();
    tab.navigate.replace('/list');
    await settled();
    expect(tab.trail).toEqual(['/', '/list', '+']);
  });

  it('gives up on a step whose target the browser has dropped', async () => {
    const keepOnlyCurrentEntry = () => {
      tab.entries = [tab.entries[tab.at]];
      tab.at = 0;
    };
    tab.overlays.rewind(() => tab.navigate.replace('/first'));
    keepOnlyCurrentEntry();
    await vi.advanceTimersByTimeAsync(2000);
    expect(tab.trail).toEqual(['/first']);

    const close = show('sheet');
    await settled();
    keepOnlyCurrentEntry();
    close();
    await vi.advanceTimersByTimeAsync(2000);
    expect(tab.trail).toEqual(['/first']);
  });

  it('holds for any order of opening, closing, navigating, Back, Forward and reload', async () => {
    let seed = 7;
    const random = (n: number) => (seed = (seed * 48271) % 2147483647) % n;
    for (let run = 0; run < 60; run++) {
      open = [];
      closers = [];
      tab = new Tab();
      let pages = 0;
      /** What the components do; may come before the step before it has landed. */
      const inApp = [
        () => show('sheet'),
        () => show('dialog'),
        () => closers.at(-1)?.(),
        () => tab.navigate.push(`/page-${++pages}`),
      ];
      const inBrowser = [
        () => tab.overlays.pageIndex() > 0 && tab.navigate.go(-1),
        () => tab.at > 0 && tab.go(-1),
        () => tab.go(1),
        reload,
      ];
      for (let i = 0; i < 25; i++) {
        for (let n = random(4); n > 0; n--) inApp[random(inApp.length)]();
        await settled();
        inBrowser[random(inBrowser.length)]();
        await settled();
        const trail = tab.trail.filter((path) => path !== '+');
        expect(tab.trail).toEqual([...trail, ...open.map(() => '+')]);
        expect(tab.shown).toBe(trail.at(-1));
        expect(tab.overlays.pageIndex()).toBe(trail.length - 1);
      }
    }
  });
});

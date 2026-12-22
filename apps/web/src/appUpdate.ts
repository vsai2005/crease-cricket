/**
 * The offline copy and updates (worker: tools/build_pwa.mjs). An open page keeps the version it started with. It is never
 * reloaded by an update, because that ended matches. The next time the game is opened, the new version loads.
 */
const LOAD_WAIT_MS = 60_000;
/** Phones keep a tab open for days, so an open page also looks for updates itself, at most this often. */
const CHECK_EVERY_MS = 30 * 60_000;

/** Asks a waiting worker to take over. It accepts when it belongs to the version of `script`, or when none is given. */
export function askToTakeOver(worker: Pick<ServiceWorker, 'postMessage'>, script?: string): Promise<boolean> {
  return new Promise(resolve => {
    const channel = new MessageChannel();
    channel.port1.onmessage = event => { channel.port1.close(); resolve(event.data === true); };
    worker.postMessage({ type: 'crease:take-over', script }, [channel.port2]);
  });
}

/** Files this page has loaded, by path. The worker keeps the optional ones among them for offline play. */
export function loadedFiles(entries: readonly { name: string }[], origin: string): string[] {
  return [...new Set(entries.map(e => new URL(e.name, origin)).filter(u => u.origin === origin).map(u => u.pathname))];
}
/** Once the game has loaded: ask the worker, as soon as there is one, to save what this device used. */
export async function keepLoadedFiles(container: Pick<ServiceWorkerContainer, 'ready'>, files: string[]): Promise<void> {
  (await container.ready).active?.postMessage({ type: 'crease:keep', files });
}

export interface AppUpdates {
  /** Looks for a new version. Call it only outside a match: the download would compete with the game. */
  check(): void;
  /** Loads the new version. Only on the player's request. */
  apply(): void;
}

/**
 * @param script The address of the running script, which names this page's version.
 * @param onReady Called when a newer version than this page is saved and ready.
 */
export function startAppUpdates(container: ServiceWorkerContainer, script: string, onReady: () => void): AppUpdates {
  let registration: ServiceWorkerRegistration | undefined, checked = 0;

  const saved = async (worker: ServiceWorker) => {
    // Without a controller this is the first visit: the worker takes over by itself.
    if (container.controller && !await askToTakeOver(worker, script)) onReady();
  };
  const watch = (worker: ServiceWorker | null) => {
    worker?.addEventListener('statechange', () => { if (worker.state === 'installed') void saved(worker); });
  };
  const register = async () => {
    try {
      registration = await container.register('/sw.js', { updateViaCache: 'none' });
      checked = Date.now();
      // Saved on an earlier visit. If this page is a different version it is the newer one, so there is nothing to offer.
      if (registration.waiting) void askToTakeOver(registration.waiting, script);
      watch(registration.installing);
      registration.addEventListener('updatefound', () => watch(registration!.installing));
      await registration.update();
    } catch { /* Offline, or the browser refuses workers. The game itself does not need one. */ }
  };
  // The offline copy reuses the files the game has just loaded, so it starts after them.
  const late = setTimeout(register, LOAD_WAIT_MS);
  addEventListener('crease:loaded', () => { clearTimeout(late); void register(); }, { once: true });
  // A part of the game that loads on demand is missing on the server: the site was updated after this page opened.
  addEventListener('vite:preloadError', () => { if (navigator.onLine) onReady(); });

  return {
    check() {
      if (!registration || Date.now() - checked < CHECK_EVERY_MS) return;
      checked = Date.now();
      registration.update().catch(() => undefined);
    },
    apply() {
      const reload = () => location.reload();
      const waiting = registration?.waiting;
      if (!waiting) return reload();
      container.addEventListener('controllerchange', reload, { once: true });
      void askToTakeOver(waiting);
      setTimeout(reload, 3000); // in case the worker does not answer
    },
  };
}

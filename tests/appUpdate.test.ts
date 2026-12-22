import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { startAppUpdates } from '../apps/web/src/appUpdate';

const SCRIPT = '/assets/game-AAAAAAAA.js';

/** A worker of the version that contains `script`. */
class FakeWorker extends EventTarget {
  state = 'installing';
  readonly asked: Array<string | undefined> = [];
  constructor(private readonly script: string) { super(); }
  postMessage(message: { type: string; script?: string }, [port]: MessagePort[]) {
    expect(message.type).toBe('crease:take-over');
    this.asked.push(message.script);
    port!.postMessage(!message.script || message.script === this.script);
  }
  installed() { this.state = 'installed'; this.dispatchEvent(new Event('statechange')); }
}

class FakeRegistration extends EventTarget {
  waiting: FakeWorker | null = null;
  installing: FakeWorker | null = null;
  readonly update = vi.fn(async () => undefined);
  found(worker: FakeWorker) { this.installing = worker; this.dispatchEvent(new Event('updatefound')); }
}

const page = new EventTarget(), registration = { current: new FakeRegistration() };
function open(controlled = true) {
  const container = Object.assign(new EventTarget(), {
    controller: controlled ? {} : null, register: vi.fn(async () => registration.current),
  });
  const onReady = vi.fn(), updates = startAppUpdates(container as unknown as ServiceWorkerContainer, SCRIPT, onReady);
  return { container, onReady, updates };
}
const settle = () => new Promise(resolve => setTimeout(resolve, 20));

beforeEach(() => {
  registration.current = new FakeRegistration();
  vi.stubGlobal('addEventListener', page.addEventListener.bind(page));
  vi.stubGlobal('location', { reload: vi.fn() });
});
afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); });

describe('updates of an open page', () => {
  it('waits for the game to load, then takes the worker of its own version without a reload', async () => {
    const { container, onReady } = open();
    expect(container.register).not.toHaveBeenCalled();
    page.dispatchEvent(new Event('crease:loaded'));
    await settle();
    const worker = new FakeWorker(SCRIPT);
    registration.current.found(worker);
    worker.installed();
    await settle();
    expect(worker.asked).toEqual([SCRIPT]);
    container.dispatchEvent(new Event('controllerchange'));
    expect(onReady).not.toHaveBeenCalled();
    expect(location.reload).not.toHaveBeenCalled();
  });

  it('offers a newer version and reloads only when the player asks', async () => {
    const { container, onReady, updates } = open();
    page.dispatchEvent(new Event('crease:loaded'));
    await settle();
    const worker = new FakeWorker('/assets/game-BBBBBBBB.js');
    registration.current.found(worker);
    worker.installed();
    registration.current.waiting = worker;
    await settle();
    expect(onReady).toHaveBeenCalledOnce();
    expect(location.reload).not.toHaveBeenCalled();
    updates.apply();
    expect(worker.asked).toEqual([SCRIPT, undefined]);
    expect(location.reload).not.toHaveBeenCalled(); // first the new worker takes over, so the reload is served from its files
    container.dispatchEvent(new Event('controllerchange'));
    expect(location.reload).toHaveBeenCalledOnce();
  });

  it('offers nothing on the first visit, or for a version older than the page', async () => {
    const first = open(false);
    page.dispatchEvent(new Event('crease:loaded'));
    await settle();
    const worker = new FakeWorker(SCRIPT);
    registration.current.found(worker);
    worker.installed();
    await settle();
    expect(first.onReady).not.toHaveBeenCalled();

    registration.current = new FakeRegistration();
    registration.current.waiting = new FakeWorker('/assets/game-00000000.js');
    const later = open();
    page.dispatchEvent(new Event('crease:loaded'));
    await settle();
    expect(registration.current.waiting.asked).toEqual([SCRIPT]);
    expect(later.onReady).not.toHaveBeenCalled();
  });

  it('looks again at most every half hour', async () => {
    const { updates } = open(), now = vi.spyOn(Date, 'now');
    now.mockReturnValue(1e12);
    updates.check(); // not registered yet
    page.dispatchEvent(new Event('crease:loaded'));
    await settle();
    expect(registration.current.update).toHaveBeenCalledTimes(1);
    now.mockReturnValue(1e12 + 29 * 60_000);
    updates.check();
    expect(registration.current.update).toHaveBeenCalledTimes(1);
    now.mockReturnValue(1e12 + 31 * 60_000);
    updates.check();
    updates.check();
    expect(registration.current.update).toHaveBeenCalledTimes(2);
    now.mockRestore();
  });
});

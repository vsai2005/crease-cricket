/**
 * The Back button of the browser and of Android. The game is one page, so Back used to close it in the middle of a
 * match. Each step into the game now adds an entry to the browser's history, and Back takes that step back: settings
 * close, a running match pauses, a paused match or a menu returns to the lobby. Back in the lobby leaves, as usual.
 *
 * Entries are only added when the player goes a step in, normally with a tap: browsers skip entries that a page adds
 * without one.
 */
type History = Pick<globalThis.History, 'state' | 'pushState' | 'go'>;
const depthOf = (state: unknown) => {
  const depth = (state as { creaseDepth?: unknown } | null)?.creaseDepth;
  return Number.isInteger(depth) && (depth as number) > 0 ? depth as number : 0;
};

export class BackButton {
  private depth = 0;
  /** We asked for a move ourselves; its popstate is still to come. */
  private moving = false;
  constructor(private readonly history: History, private readonly onBack: () => void) {}

  /** How many steps into the game the player is; 0 is the lobby. */
  setDepth(depth: number): void {
    this.depth = depth;
    if (this.moving) return;
    const now = depthOf(this.history.state);
    for (let d = now + 1; d <= depth; d++) this.history.pushState({ creaseDepth: d }, '');
    if (now > depth) { this.moving = true; this.history.go(depth - now); }
  }

  /** The browser moved to another entry. */
  popped(): void {
    if (this.moving) { this.moving = false; this.setDepth(this.depth); }
    else if (depthOf(this.history.state) < this.depth) this.onBack();
    else this.setDepth(this.depth); // Forward: there is nothing ahead.
  }
}

// The third umpire and the change of batters, in the real game: a batter wrongly given out asks for a review and stays; one who is out walks
// off and the next comes in. Seed 12: the second ball hits the pad of a batter who does nothing, going down the leg side, and the umpire errs.
import { expect, test, type Page } from '@playwright/test';

const match = async (page: Page, seed: number) => {
  await page.goto(`/?probe=1&seed=${seed}&gfx=performance`);
  await page.getByRole('button', { name: 'Quick match' }).click();
  const start = page.getByRole('button', { name: /Start the (over|match)/ }); await start.waitFor();
  await page.evaluate(async () => { await (window as any).__arena.ready; }); await start.click();
  await page.waitForFunction(() => (window as any).__engine.current.options.overs > 1 && (window as any).__engine.current.options.reviews === 2);
};
/** Plays without a stroke, as fast as the machine can, until ball `n` is in the bowler's hand. */
const until = (page: Page, n: number) => page.evaluate(n => { const g = (window as any).__engine.current; for (let i = 0; i < 40000; i++) { const s = g.getSnapshot(); if (s.history.length >= n && s.phase === 'ready') return; if (s.review) g.askReview(false); if (s.phase === 'ready') g.start(); g.update(1 / 60); } }, n);

test('a wrong LBW is overturned by a review', async ({ page }) => {
  test.setTimeout(150_000);
  const errors: string[] = []; page.on('pageerror', e => errors.push(String(e)));
  await match(page, 12); await until(page, 1);
  await expect(page.getByRole('alertdialog')).toContainText('GIVEN OUT', { timeout: 40_000 });
  await page.getByRole('button', { name: /REVIEW/ }).click();
  const board = page.getByRole('complementary', { name: 'Third umpire' });
  await expect(board).toContainText('FAIR BALL'); await expect(board).not.toContainText('MISSING'); // one check after the other
  await expect(board).toContainText('MISSING', { timeout: 30_000 });
  await expect(page.locator('.review-answer')).toContainText('NOT OUT'); await expect(page.locator('.review-answer')).toContainText('OVERTURNED');
  await page.waitForFunction(() => (window as any).__engine.current.getSnapshot().phase === 'ready', null, { timeout: 20_000 });
  expect(await page.evaluate(() => { const s = (window as any).__engine.current.getSnapshot(); return [s.wickets, s.balls, s.reviewsLeft.batting]; })).toEqual([0, 2, 2]); // a review that was right is kept
  expect(errors).toEqual([]);
});

test('who is out walks off, and the next batter comes in before the next ball', async ({ page }) => {
  test.setTimeout(150_000);
  const errors: string[] = []; page.on('pageerror', e => errors.push(String(e)));
  await match(page, 2026); await until(page, 3); // the fourth ball is an LBW
  await page.getByRole('button', { name: 'WALK OFF' }).click({ timeout: 40_000 });
  const card = page.locator('.walk-card');
  await page.keyboard.press('k'); // past the celebration or the replay, if there is one
  await expect(card).toContainText('RAYDEN', { timeout: 30_000 }); await expect(card).toHaveClass(/gone/);
  await expect(card).toContainText('Coming in at number 3', { timeout: 15_000 });
  expect(await page.evaluate(() => (window as any).__engine.current.getSnapshot().phase)).toBe('ready'); // nobody bowls meanwhile
  await expect(card).toHaveCount(0, { timeout: 15_000 });
  await page.waitForFunction(() => (window as any).__engine.current.getSnapshot().phase === 'bowling', null, { timeout: 20_000 });
  expect(errors).toEqual([]);
});

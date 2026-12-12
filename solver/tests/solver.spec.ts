/* Solver page end-to-end specs: type or click a board in, solve it, share it. */
import { test as base, expect } from '@playwright/test';

const test = base.extend<{ pageErrors: string[] }>({
  pageErrors: [async ({ page }, use) => {
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
    await use(errors);
    expect(errors, 'no page errors').toEqual([]);
  }, { auto: true }],
});

test.describe('solver page', () => {
  test('typing a Quiltwork board fills the editor, and Solve draws the one solution', async ({ page }) => {
    await page.goto('/solver/');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Solve your own board');
    await page.getByLabel('As text').fill('3w . .\n6w . .\n. . .');
    await expect(page.getByLabel('Rows', { exact: true })).toHaveValue('3');
    await expect(page.getByLabel('Row 1, column 1')).toHaveValue('3w');
    await expect(page.getByLabel('Row 2, column 1')).toHaveValue('6w');
    await page.getByRole('button', { name: 'Solve' }).click();
    await expect(page.locator('#verdict')).toHaveText(/One solution/);
    await expect(page.locator('#stats')).toHaveText(/^dlx: .* ms, [\d,]+ nodes?$/);
    await expect(page.locator('#solution .qcell')).toHaveCount(9);
    // The two patches are drawn with a seam between them.
    expect(await page.locator('#solution .qcell.sr, #solution .qcell.sb').count()).toBeGreaterThan(0);
  });

  test('clicking squares builds a board, and the strategy picker reports time and nodes', async ({ page }) => {
    await page.goto('/solver/');
    await page.getByRole('button', { name: 'Clear' }).click();
    await page.getByLabel('Rows', { exact: true }).fill('2');
    await page.getByLabel('Rows', { exact: true }).dispatchEvent('change');
    await page.getByLabel('Columns', { exact: true }).fill('2');
    await page.getByLabel('Columns', { exact: true }).dispatchEvent('change');
    await expect(page.locator('#editor input')).toHaveCount(4);
    await page.getByLabel('Row 1, column 1').fill('2');
    await page.getByLabel('Row 2, column 2').fill('2');
    await expect(page.getByLabel('As text')).toHaveValue('2 .\n. 2');
    for (const strategy of ['naive', 'mrv', 'dlx', 'logic']) {
      await page.getByLabel('Strategy').selectOption(strategy);
      await page.getByRole('button', { name: 'Solve' }).click();
      await expect(page.locator('#verdict')).toHaveText(/More than one solution/);
      await expect(page.locator('#stats')).toHaveText(new RegExp(`^${strategy}: `));
    }
  });

  test('Twine: solve, then step and play through the explained merges', async ({ page }) => {
    await page.goto('/solver/');
    await page.getByRole('radio', { name: 'Twine' }).click();
    await page.getByLabel('As text').fill('2 2 4\n8 4 4\n8 16 16');
    await expect(page.getByLabel('Columns', { exact: true })).toBeHidden();
    await page.getByRole('button', { name: 'Solve' }).click();
    await expect(page.locator('#verdict')).toHaveText(/Can be finished/);
    await expect(page.locator('#solution .tile')).toHaveCount(9);
    await expect(page.locator('#step-count')).toHaveText('Merge 1 of 8');
    await expect(page.locator('#step-text')).toHaveText(/^Merge the 2 at row 1/);
    await expect(page.locator('#solution .tcell.src')).toHaveCount(1);
    await expect(page.locator('#solution .tcell.dst')).toHaveCount(1);
    await page.getByRole('button', { name: 'Next' }).click();
    await expect(page.locator('#solution .tile')).toHaveCount(8);
    await page.getByRole('button', { name: 'Back' }).click();
    await expect(page.locator('#solution .tile')).toHaveCount(9);
    await page.getByRole('button', { name: 'Play' }).click();
    await expect(page.locator('#step-text')).toHaveText('One tile left. Done.', { timeout: 15_000 });
    await expect(page.locator('#solution .tile')).toHaveCount(1);
    await expect(page.locator('#solution .tile')).toHaveText('64');
    // Jump straight to a merge from the list.
    await page.locator('#move-list button').nth(2).click();
    await expect(page.locator('#step-count')).toHaveText('Merge 4 of 8');
  });

  test('an invalid board shows an error and marks the square', async ({ page }) => {
    await page.goto('/solver/');
    await page.getByLabel('As text').fill('4 .\n. zz');
    await page.getByRole('button', { name: 'Solve' }).click();
    await expect(page.locator('#verdict')).toHaveText(/can’t be read.*Row 2, column 2/);
    await expect(page.locator('#verdict')).toHaveClass(/bad/);
    await expect(page.getByLabel('Row 2, column 2')).toHaveClass(/bad/);
    await expect(page.locator('#solution')).toBeEmpty();
    // Fixing the square clears the mark.
    await page.getByLabel('Row 2, column 2').fill('');
    await expect(page.getByLabel('Row 2, column 2')).not.toHaveClass(/bad/);

    await page.getByRole('radio', { name: 'Twine' }).click();
    await page.getByLabel('As text').fill('2 4\n4 2');
    await page.getByRole('button', { name: 'Solve' }).click();
    await expect(page.locator('#verdict')).toHaveText(/Cannot be finished/);
  });

  test('the URL hash shares the board and strategy, and opening it solves at once', async ({ page }) => {
    await page.goto('/solver/');
    await page.getByRole('radio', { name: 'Twine' }).click();
    await page.getByLabel('As text').fill('8 +3\nx2 1');
    await page.getByLabel('Strategy').selectOption('memo');
    await page.getByRole('button', { name: 'Solve' }).click();
    await expect(page).toHaveURL(/#g=twine&b=8,%2B3\/x2,1&s=memo$/);
    const url = page.url();

    const other = await page.context().newPage();
    await other.goto(url);
    await expect(other.getByRole('radio', { name: 'Twine' })).toHaveAttribute('aria-checked', 'true');
    await expect(other.getByLabel('Strategy')).toHaveValue('memo');
    await expect(other.getByLabel('Row 1, column 2')).toHaveValue('+3');
    await expect(other.locator('#verdict')).toHaveText(await page.locator('#verdict').innerText());
    await expect(other.locator('#stats')).toHaveText(/^memo: /);
    await other.close();
  });

  test('the homepage links to the solver, and it is precached for offline use', async ({ page, request }) => {
    await page.goto('/');
    await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Solver' }).click();
    await expect(page).toHaveURL(/\/solver\/$/);
    const sw = await (await request.get('/sw.js')).text();
    expect(sw).toContain('"/solver/"');
    expect(sw).toContain('"/solver/app.js"');
    const sitemap = await (await request.get('/sitemap.xml')).text();
    expect(sitemap).toContain('/solver/</loc>');
  });

  test('works on a phone @mobile', async ({ page }) => {
    await page.goto('/solver/#g=quiltwork&b=3w,.,./6w,.,./.,.,.');
    await expect(page.locator('#verdict')).toHaveText(/One solution/);
    const box = (await page.locator('#solution').boundingBox())!;
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(page.viewportSize()!.width);
    await page.getByLabel('Row 1, column 1').tap();
    await expect(page.getByLabel('Row 1, column 1')).toBeFocused();
  });
});

import { expect, test, type Page } from '@playwright/test';

// A first visit opens on the course list (the gate). `?courses=all` adds the CLI preview.
// The title's Change course switches later. Each
// course's voyage reaches Anchorage Cay with its own quest line, chapter and save. Locally this runs on WebGPU;
// CI's Chromium has no WebGPU, so it forces the WebGL2 backend on SwiftShader (slow: a whole voyage).
const CI = Boolean(process.env.CI);
const query = CI ? '/?debug&webgl&forceGpu&tier=lite' : '/?debug';
// Software rendering's cost grows with pixels: on CI the whole voyage warms at a quarter of the area.
if (CI) test.use({ viewport: { width: 800, height: 450 } });
// A whole voyage builds and warms on CI's software renderer (minutes on a shared runner): give it
// room, and no retry, so a stuck voyage fails once with its progress instead of twice.
if (CI) test.describe.configure({ retries: 0 });

type Flow = {
  getState(): { screen: string; course: string; progress: { value: number; message: string } };
  skipOpening(): void;
  debugOpening: { prompting: boolean; time: number } | null;
  learn: { getState(): { tracker: { chapter: string } | null }; progress: { course: string } };
};

const flow = (page: Page) => page.evaluate(() => (window as unknown as { __flow: Flow }).__flow.getState());

async function voyage(page: Page, course: string, chapter: string, all = false) {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(all ? `${query}&courses=all` : query);
  await page.evaluate(() => localStorage.clear());
  await page.addInitScript(() => performance.setResourceTimingBufferSize(1000));
  await page.reload();
  await page.waitForFunction(() => Boolean((window as unknown as { __flow?: Flow }).__flow), null, {
    timeout: CI ? 120_000 : 45_000,
  });
  await expect(page.locator('#loading')).toHaveCount(0, { timeout: CI ? 20_000 : 8_000 });

  await expect(page.getByRole('heading', { name: 'Choose your course' })).toBeVisible();
  await expect(page.locator('[data-course="copilot-cli"]')).toHaveCount(all ? 1 : 0);
  await expect(
    page.locator('[data-course^="external-"]').filter({ hasText: 'Trigonometry at Sea' }),
  ).toBeVisible();
  await page.click(`[data-course="${course}"]`);
  await page.getByRole('button', { name: /New Voyage/ }).click();
  await expect(page.getByRole('heading', { name: 'Choose your captain' })).toBeVisible();
  expect((await flow(page)).course).toBe(course);

  const captain = page.getByRole('radio', { name: /long-haired/ });
  const name = page.getByRole('textbox', { name: 'Your name' });
  const ship = page.getByRole('textbox', { name: /Your ship/ });
  if (!all) {
    await captain.click();
    await name.fill('Mira');
    await expect(ship).toHaveValue('Mira’s Brigantine');
    await page.getByRole('button', { name: 'Back' }).first().click();
    await page.getByRole('button', { name: /New Voyage/ }).click();
    await expect(captain).toBeChecked();
    await expect(name).toHaveValue('Mira');
    await name.fill('Rowan');
    await expect(ship).toHaveValue('Rowan’s Brigantine');
    await ship.fill('Sea Sprite');
    await expect(ship).toHaveValue('Sea Sprite');
    await expect(ship).toBeFocused();
  }

  await page.getByRole('button', { name: 'Set sail' }).click();
  // Past the cabin and the living chart (Esc and the Skip button do this for a player).
  await page.waitForFunction(
    () => (window as unknown as { __flow: Flow }).__flow.getState().screen !== 'captain',
  );
  await page.waitForTimeout(1500);
  await page.evaluate(() => (window as unknown as { __flow: Flow }).__flow.skipOpening());
  // As a player would, skip again if the cabin still waits on the chest (CI's software renderer is
  // too slow for the chest to open by itself). On a timeout, say where the opening stood.
  const deadline = Date.now() + (CI ? 900_000 : 120_000);
  for (;;) {
    const at = await page.evaluate(() => {
      const f = (window as unknown as { __flow: Flow }).__flow;
      const o = f.debugOpening;
      if (o?.prompting) f.skipOpening();
      const { screen, progress } = f.getState();
      return { screen, progress, opening: o ? { time: o.time, prompting: o.prompting } : null };
    });
    if (at.screen === 'playing') break;
    if (Date.now() > deadline) throw new Error(`The voyage never reached Anchorage: ${JSON.stringify(at)}`);
    await page.waitForTimeout(2000);
  }
  // A cached second fetch still costs a full download when the HTTP cache isn't available.
  const terrainRequests = await page.evaluate(
    () =>
      performance
        .getEntriesByType('resource')
        .filter((r) => new URL(r.name).pathname.endsWith('/testcove/terrain.bin')).length,
  );
  expect(terrainRequests).toBe(1);
  // Anchorage's tasks are this course's chapter, and the voyage is saved under this course's keys.
  await page.waitForFunction(
    (ch) => (window as unknown as { __flow: Flow }).__flow.learn.getState().tracker?.chapter.includes(ch),
    chapter,
    { timeout: 60_000 },
  );
  const keys = await page.evaluate(() => Object.keys(localStorage));
  expect(keys).toContain(`kraken-isles.${course}.progress.v1`);
  expect(keys).toContain('kraken-isles.course');
  expect(await page.evaluate(() => localStorage.getItem('kraken-isles.course'))).toBe(course);
  if (!all) {
    // A remembered course skips the gate: the title opens on it, and Change course picks another.
    await page.goto(`${query}&courses=all`);
    const change = page.getByRole('button', { name: 'Change course' });
    await change.click({ timeout: CI ? 120_000 : 45_000 });
    await page.click('[data-course="copilot-cli"]');
    await page.getByRole('button', { name: /New Voyage/ }).click();
    await expect(name).toHaveValue('');
    await expect(page.getByRole('radio', { name: /bearded/ })).toBeChecked();
    await page.getByRole('button', { name: 'Back' }).first().click();
    await change.click();
    await page.click(`[data-course="${course}"]`);
    await page.getByRole('button', { name: /New Voyage/ }).click();
    await expect(captain).toBeChecked();
    await expect(captain).toBeFocused();
    await expect(name).toHaveValue('Rowan');
    await expect(ship).toHaveValue('Sea Sprite');
    await name.fill('Mira');
    await expect(ship).toHaveValue('Sea Sprite');
  }
  expect(errors).toEqual([]);
}

test('New Voyage: the Copilot app course reaches Anchorage Cay', async ({ page }) => {
  test.setTimeout(CI ? 1_200_000 : 180_000);
  await voyage(page, 'copilot-app', 'Chapter 00 · Setup');
});

test('The showcase loads just the manifest at the picker and starts the voiced trigonometry course', async ({
  page,
}) => {
  test.setTimeout(CI ? 180_000 : 60_000);
  const requests: string[] = [];
  page.on('request', (request) => {
    const path = new URL(request.url()).pathname;
    if (path.includes('/showcase/trigonometry/')) requests.push(path);
  });
  await page.goto(query);
  const trig = page.locator('[data-course^="external-"]').filter({ hasText: 'Trigonometry at Sea' });
  await expect(trig).toBeVisible({ timeout: CI ? 120_000 : 45_000 });
  await expect(trig).toContainText('8 chapters');
  await expect(trig).toContainText('voiced');
  expect(requests).toEqual(['/showcase/trigonometry/course.json']);
  const id = await trig.getAttribute('data-course');
  await trig.click();
  await page.getByRole('button', { name: /New Voyage/ }).click();
  expect((await flow(page)).course).toBe(id);
  await expect(page.getByRole('heading', { name: 'Choose your captain' })).toBeVisible();
});

test('course list (?courses=all): the unlisted Copilot CLI course reaches Anchorage Cay', async ({
  page,
}) => {
  test.setTimeout(CI ? 1_200_000 : 180_000);
  await voyage(page, 'copilot-cli', 'Chapter 00 · Quick Start', true);
});

// Every menu with a Back button keeps a speaker button beside it, not over it (a click on Back once
// muted the game on a phone held sideways, where the screen's corner button covered it). The gate's
// course list has no Back, so its speaker stays in the corner.
test('menus: Back and the speaker button sit side by side, both clickable', async ({ page }) => {
  test.setTimeout(CI ? 300_000 : 60_000);
  await page.goto(`${query}&courses=all`);
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  await page.waitForFunction(() => Boolean((window as unknown as { __flow?: Flow }).__flow), null, {
    timeout: CI ? 120_000 : 45_000,
  });
  const mute = page.getByRole('button', { name: /^(Mute|Unmute) sound$/ });
  const back = page.locator('.ci-panel-corner .ci-back');
  const speaker = page.locator('.ci-panel-corner .ci-sound-btn');
  const onTop = (button: typeof back) =>
    button.evaluate((el) => {
      const r = el.getBoundingClientRect();
      return el.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2));
    });
  await expect(page.getByRole('heading', { name: 'Choose your course' })).toBeVisible();
  await expect(page.locator('.ci-back')).toHaveCount(0);
  await expect(mute).toHaveCount(1);
  await page.click('[data-course="copilot-app"]');
  const menus: [string, RegExp][] = [
    ['course list', /Change course/],
    ['settings', /^Settings$/],
    ['about', /About this course/],
    ['credits', /^Credits$/],
    ['captain', /New Voyage/],
  ];
  for (const size of [
    { width: 1280, height: 720 },
    { width: 844, height: 390 },
  ]) {
    await page.setViewportSize(size);
    for (const [menu, opener] of menus) {
      const where = `${menu} at ${size.width}×${size.height}`;
      await page.getByRole('button', { name: opener }).click();
      // Focusing the selected portrait can scroll the panel after the first paint.
      if (menu === 'captain') await expect(page.getByRole('radio', { checked: true })).toBeFocused();
      await expect(back, where).toBeVisible();
      await expect(mute, where).toHaveCount(1);
      expect(await onTop(back), `${where}: Back`).toBe(true);
      expect(await onTop(speaker), `${where}: speaker`).toBe(true);
      await back.click();
      await expect(page.getByRole('button', { name: opener })).toBeVisible();
    }
  }
  await page.getByRole('button', { name: /^Settings$/ }).click();
  await speaker.click();
  await expect(speaker).toHaveAccessibleName('Unmute sound');
  await back.click();
  await expect(page.getByRole('button', { name: 'Unmute sound' })).toHaveCount(1);
});

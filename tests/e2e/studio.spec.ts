import { expect, test } from '@playwright/test';
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { tsImport } from 'tsx/esm/api';
import course from '../../examples/trigonometry/topic.json' with { type: 'json' };
import astronomy from '../../examples/astronomy/topic.json' with { type: 'json' };

async function listen(server: Server) {
  await new Promise<void>((done, fail) => {
    server.once('error', fail);
    server.listen(0, '127.0.0.1', done);
  });
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
}

test('Course library: rename, duplicate, restore and permanently delete only the selected copy', async ({
  page,
}) => {
  const { createStudio }: typeof import('../../tools/topic/studio') = await tsImport(
    '../../tools/topic/studio.ts',
    import.meta.url,
  );
  const workspace = mkdtempSync(join(tmpdir(), 'isles-library-'));
  const studio = createStudio({ workspace });
  const server = createServer((req, res) => void studio.handle(req, res));
  const button = (name: string | RegExp) =>
    page.getByRole('button', { name, exact: typeof name === 'string' });
  const options = (title: string) => button(`Course options for ${title}, 8 islands`);
  const title = page.getByLabel('Course title', { exact: true });
  try {
    await page.goto(await listen(server));
    await button(/Build It Yourself/).click();
    await page.keyboard.press('Escape');
    await expect(page.locator('.project')).toHaveCount(0);
    await button(/Example.*Trigonometry at Sea/i).click();
    await expect(title).toHaveValue(course.brief.title);
    const id = new URL(page.url()).searchParams.get('project')!;
    const { project }: typeof import('../../tools/topic/projects') = await tsImport(
      '../../tools/topic/projects.ts',
      import.meta.url,
    );
    const saved = project(workspace, id);
    const folder = join(saved.packages, `${saved.state().package}-kokoro`);
    mkdirSync(folder);
    writeFileSync(
      join(folder, 'course.json'),
      JSON.stringify({ title: course.brief.title, version: course.brief.version }),
    );
    await button(/‹ Courses/).click();
    await expect(page.locator('.project')).toContainText('Ready to play');
    const play = button('Play');
    const before = await play.boundingBox();
    await options(course.brief.title).click();
    await button('Rename').click();
    await page.getByLabel('New course title').fill('Harbor survey');
    await button('Rename').click();
    await expect(page.locator('.project')).toContainText(`Plays as “${course.brief.title}”`);
    expect((await play.boundingBox())?.x).toBe(before?.x);
    expect((await play.boundingBox())?.width).toBe(before?.width);
    await expect(play).toHaveAccessibleDescription(/Plays as “Trigonometry at Sea”/);
    await options('Harbor survey').click();
    await button('Duplicate').click();
    await button('Duplicate').click();
    await expect(title).toHaveValue('Harbor survey copy');
    await button(/‹ Courses/).click();
    await expect(page.locator('.project')).toHaveCount(2);
    const widths = await page
      .locator('.project')
      .evaluateAll((cards) => cards.map((card) => card.getBoundingClientRect().width));
    expect(widths[0]).toBe(widths[1]);
    await page.setViewportSize({ width: 390, height: 844 });
    const copy = options('Harbor survey copy');
    const trash = async () => {
      await copy.click();
      await button('Move to trash').click();
      await button('Move to trash').click();
      await expect(copy).toHaveCount(0);
      await page.getByText('Trash (1)', { exact: true }).click();
    };
    await trash();
    await button('Restore').click();
    await page.getByRole('dialog').getByRole('button', { name: 'Restore' }).click();
    await expect(copy).toBeVisible();
    await page.reload();
    await trash();
    await button('Delete permanently').click();
    await button('Cancel').click();
    await button('Delete permanently').click();
    await page.getByRole('dialog').getByRole('button', { name: 'Delete permanently' }).click();
    await expect(page.getByText(/Permanently deleted/)).toBeVisible();
    await page.reload();
    await expect(page.locator('.project')).toHaveCount(1);
    await expect(page.getByText(/^Trash \(/)).toHaveCount(0);
    await page.locator('.project').click();
    await expect(title).toHaveValue('Harbor survey');
    await page
      .getByRole('navigation', { name: 'Course steps' })
      .getByRole('button', { name: /Edit/ })
      .click();
    await expect(page.getByRole('button', { name: 'Dialogue' })).toBeVisible();
    await page.getByLabel(/I’ve reviewed this island/).check();
    await expect(page.locator('.saveState')).toHaveText('Saved');
    await page.reload();
    await expect(page.getByLabel(/I’ve reviewed this island/)).toBeChecked();
    await button('Dialogue').click();
    await page.getByLabel('Spoken dialogue').fill('A different welcome.');
    await expect(page.getByLabel(/I’ve reviewed this island/)).not.toBeChecked();
    await page.getByLabel('Current island').selectOption('7');
    await button('Practice').click();
    await page.getByLabel('Learning objective', { exact: true }).selectOption('4');
    await page.getByLabel('Situation', { exact: true }).fill('');
    await expect(button('Next incomplete item')).toBeVisible();
    await expect(page.locator('.mobile option:checked')).not.toContainText('Ready for review');
    await page.reload();
    await expect(page.getByLabel('Situation', { exact: true })).toHaveValue('');
    await button('Next incomplete item').click();
    await expect(page.getByLabel('Situation', { exact: true })).toBeFocused();
    await button('Project options').click();
    const exportFile = page.waitForEvent('download');
    await button('Download editable project').click();
    const recovery = join(workspace, 'partial.json');
    await (await exportFile).saveAs(recovery);
    await page.goto(new URL(page.url()).origin);
    await page.getByLabel('Open course file').setInputFiles(recovery);
    await expect(title).toHaveValue('Harbor survey');
    await title.fill('Only metadata changed');
    await page.locator('.steps button').nth(3).click();
    await expect(button('Next incomplete item')).toBeVisible();
    await page.locator('.steps button').first().click();
    await expect(title).toHaveValue('Only metadata changed');
  } finally {
    await studio.close();
    server.close();
    rmSync(workspace, { recursive: true, force: true });
  }
});

test('Concept Explorer: edit a step, explore both angles and deliver the cargo without leaving Studio', async ({
  page,
}) => {
  const { createStudio }: typeof import('../../tools/topic/studio') = await tsImport(
    '../../tools/topic/studio.ts',
    import.meta.url,
  );
  const { callStudio }: typeof import('../../tools/topic/agent/client') = await tsImport(
    '../../tools/topic/agent/client.ts',
    import.meta.url,
  );
  const workspace = mkdtempSync(join(tmpdir(), 'isles-explorer-'));
  const studio = createStudio({ workspace });
  const server = createServer((req, res) => void studio.handle(req, res));
  try {
    const url = await listen(server);
    const port = Number(new URL(url).port);
    const { project } = await callStudio(port, 'create', { content: course });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto(`${url}/?project=${project}&island=thousand-bough&page=2#Review`);
    await page.getByText(/Concept Explorer ·/).click();
    await page.getByLabel('Step title').fill('Across the ravine');
    await page.getByLabel('Camera at cue', { exact: true }).selectOption('left');
    await expect(page.locator('.saveState')).toHaveText('Saved');
    await page.reload();
    await page.getByText(/Concept Explorer ·/).click();
    await expect(page.getByLabel('Step title')).toHaveValue('Across the ravine');
    await expect(page.getByLabel('Camera at cue', { exact: true })).toHaveValue('left');
    await page.getByRole('button', { name: /Preview 3D/ }).click();
    const modal = page.getByRole('dialog', { name: 'The Canopy Cable Challenge' });
    const button = (name: string | RegExp) =>
      modal.getByRole('button', { name, exact: typeof name === 'string' });
    await expect(modal.getByRole('heading', { name: 'Across the ravine' })).toBeVisible();
    await expect(modal.locator('.cx-meter')).toContainText('Run ?');
    const diagram = modal.getByRole('img', { name: /Right triangle/ });
    await expect(diagram).toHaveAccessibleName(/Run \?/);
    await expect(modal.locator('.cx-meter')).not.toContainText('36.87');
    const orbit = modal.getByRole('group', { name: /Rotate with arrow keys/ });
    const run = modal.locator('.cx-rule path').first();
    const angled = await run.getAttribute('d');
    await button('Front view').click();
    const straight = await run.getAttribute('d');
    expect(straight).not.toBe(angled);
    await expect(run).toHaveAttribute('d', /^M[\d.]+ ([\d.]+)L[\d.]+ \1$/);
    await orbit.press('ArrowRight');
    await expect(run).not.toHaveAttribute('d', straight!);
    await orbit.press('Home');
    await expect(run).toHaveAttribute('d', angled!);
    await modal.getByLabel('Story step').selectOption('1');
    await expect(modal.locator('.cx-reading')).toHaveText('36.87°');
    await expect(diagram).toContainText('Adjacent = x');
    await modal.getByLabel('Story step').selectOption('4');
    await expect(run).toHaveAttribute('d', straight!);
    await expect(modal.locator('.cx-work')).toContainText('x = 5 × cos(36.87°)');
    await expect(modal.locator('.cx-meter')).toContainText('Run ?');
    await modal.getByLabel('Story step').selectOption('6');
    await expect(modal.locator('.cx-work')).toContainText('Run ≈ 4 m');
    await modal.getByLabel('Story step').selectOption('14');
    await expect(modal.locator('.cx-work')).toContainText('tan θ = 3 ÷ 4 = 0.75');
    await expect(modal.locator('.cx-meter')).not.toContainText('36.87');
    await modal.getByLabel('Story step').selectOption('17');
    await expect(modal.locator('.cx-work')).toContainText('θ = tan⁻¹(0.75)');
    await expect(modal.locator('.cx-work')).toContainText('Angle ≈ 36.87°');
    await button(/Measure$/).click();
    const record = button('Record angle and solve');
    await expect(record).toBeDisabled();
    await expect(diagram).not.toHaveAccessibleName(/36.87/);
    const sight = modal.getByRole('slider', { name: /Inclinometer/ });
    for (let i = 0; i < 36; i++) await sight.press('ArrowRight');
    await expect(record).toBeDisabled();
    await button('Raise 1°').click();
    await expect(modal.locator('.cx-reading')).toHaveText('36.87°');
    await record.click();
    await expect(modal.locator('.cx-work')).toContainText('Angle 36.87° · Cable 5 m');
    await button('Cosine').click();
    await modal.getByLabel('Missing value').fill('4');
    await button('Check').click();
    await expect(modal.locator('.cx-work')).toContainText('Run ≈ 4 m');
    await button('Measure again').click();
    await expect(record).toBeDisabled();
    await button(/Watch$/).click();
    await expect(button('Still steps')).toBeVisible();
    await button(/Explore$/).click();
    await expect(modal.locator('.cx-equation')).toContainText('0.6');
    const lab = await run.getAttribute('d');
    const box = (await orbit.boundingBox())!;
    await page.mouse.move(box.x + 70, box.y + 70);
    await page.mouse.down();
    await page.mouse.move(box.x + 160, box.y + 120);
    await page.mouse.up();
    await expect(run).not.toHaveAttribute('d', lab!);
    const turned = await run.getAttribute('d');
    await page.mouse.wheel(0, -100);
    await expect(run).not.toHaveAttribute('d', turned!);
    await expect(modal.locator('.cx-equation')).toContainText('0.6');
    await button('Reset view').click();
    await expect(run).toHaveAttribute('d', lab!);
    await button('3D view').click();
    await expect(button('3D view')).toHaveAttribute('aria-pressed', 'true');
    await button('Zoom in').click();
    await expect(modal.locator('.cx-zoom')).toContainText('110%');
    await button('Reset view').click();
    await expect(modal.locator('.cx-zoom')).toContainText('100%');
    await modal.getByLabel('Size', { exact: true }).press('End');
    await expect(modal.locator('.cx-equation')).toContainText('6 ÷ 10');
    await button('Stand at B').click();
    await expect(modal.locator('.cx-equation')).toContainText('8 ÷ 10');
    await button('Try it →').click();
    await expect(button('Front view')).toHaveAttribute('aria-pressed', 'true');
    await button('Cable').click();
    await expect(modal.getByText(/That side is the hypotenuse/)).toBeVisible();
    for (const choice of ['Rise', 'Rise']) {
      await button(choice).click();
      await button('Next challenge →').click();
    }
    await button('Sine').click();
    await expect(modal.getByText(/Sine uses opposite/)).toBeVisible();
    await button('Cosine').click();
    await button('Walk me through it').click();
    await expect(modal.locator('.cx-work')).toContainText('cos θ = adjacent');
    await modal.getByText('Calculator · DEG').click();
    for (const key of ['3', '0', 'cos', '×', '1', '2']) await button(key).click();
    await expect(button('Use result to 1 decimal place')).toBeDisabled();
    await page.keyboard.press('Enter');
    await expect(modal.getByLabel('Calculator display')).toContainText('10.3923');
    await expect(modal.getByLabel('Missing value')).toHaveValue('');
    await button('Clear').click();
    for (const key of ['1', '4', '×', '6', '0', 'cos', '= Calculate']) await button(key).click();
    await button('Use result to 1 decimal place').click();
    await expect(modal.getByLabel('Missing value')).toBeFocused();
    await expect(modal.getByLabel('Missing value')).toHaveValue('7.0');
    await button('Check').click();
    await button('Next challenge →').click();
    await button('Tangent').click();
    await modal.getByLabel('Missing value').fill('53.1');
    await button('Check').click();
    await button('Next challenge →').click();
    await button('6 ÷ 10').click();
    await button('Next challenge →').click();
    await button('9 ÷ 12').click();
    await button('Next challenge →').click();
    await button('Tangent').click();
    await modal.getByLabel('Missing value').fill('40');
    await button('Check').click();
    await button('Next challenge →').click();
    await expect(modal.locator('.cx-work')).not.toContainText('cos');
    await button('Cosine').click();
    await modal.getByLabel('Missing value').fill('7');
    await button('Check').click();
    await expect(modal.getByRole('alert')).toContainText('shorter');
    await modal.getByLabel('Missing value').fill('11.6');
    await button('Check').click();
    await expect(modal.getByText('Delivery complete')).toBeVisible();
    await button(/Solve$/).click();
    await modal.getByLabel('Hide a measurement').selectOption('angle');
    await expect(modal.locator('.cx-meter')).toContainText('θ at A ?');
    await button('Tangent').click();
    await modal.getByLabel('Missing value').fill('30');
    await button('Check').click();
    await expect(modal.locator('.cx-work')).toContainText('Angle ≈ 30°');
    await page.keyboard.press('Escape');
    await expect(modal).toHaveCount(0);
    await expect(page.getByLabel('Step title')).toHaveValue('Across the ravine');
  } finally {
    await studio.close();
    server.close();
    rmSync(workspace, { recursive: true, force: true });
  }
});

test('Seasons: compare both hemispheres, experiment with tilt and predict before revealing', async ({
  page,
}) => {
  const { createStudio }: typeof import('../../tools/topic/studio') = await tsImport(
    '../../tools/topic/studio.ts',
    import.meta.url,
  );
  const { callStudio }: typeof import('../../tools/topic/agent/client') = await tsImport(
    '../../tools/topic/agent/client.ts',
    import.meta.url,
  );
  const workspace = mkdtempSync(join(tmpdir(), 'isles-seasons-'));
  const studio = createStudio({ workspace });
  const server = createServer((req, res) => void studio.handle(req, res));
  try {
    const url = await listen(server);
    const { project } = await callStudio(Number(new URL(url).port), 'create', { content: astronomy });
    await page.goto(`${url}/?project=${project}&island=meridian&page=5#Review`);
    await page.getByText(/Concept Explorer · Seasons/).click();
    await page.getByLabel('Step title').fill('A pair of ports');
    await expect(page.locator('.saveState')).toHaveText('Saved');
    await page.getByRole('button', { name: /Preview 3D/ }).click();
    const modal = page.getByRole('dialog', { name: 'Why Do We Have Seasons?' });
    const button = (name: string | RegExp) =>
      modal.getByRole('button', { name, exact: typeof name === 'string' });
    await expect(modal.getByRole('heading', { name: 'A pair of ports' })).toBeVisible();
    await expect(modal.locator('.cx-loading')).toHaveCount(0, { timeout: 15000 });
    await expect(modal.getByRole('img')).toHaveAccessibleName(
      /North: circle on the solid path. South: diamond on the dashed path/,
    );
    await expect(modal.locator('.ss-north .ss-badge')).toHaveText('N');
    await expect(modal.locator('.ss-south .ss-badge')).toHaveText('S');
    await modal.getByLabel('Story step').selectOption('4');
    await expect(modal.locator('.ss-north')).toContainText('73.5°');
    await button(/Explore$/).click();
    await expect(modal.locator('.ss-north')).toContainText('14.9 h');
    await button('December').click();
    await expect(modal.locator('.ss-south')).toContainText('14.9 h');
    await button('No tilt').click();
    await expect(modal.locator('.ss-north')).toContainText('12.0 h');
    await expect(modal.locator('.ss-south')).toContainText('12.0 h');
    await modal.getByLabel('Daily spin').press('Home');
    await expect(modal.locator('.ss-north')).toContainText('Night');
    await button('Try it →').click();
    await expect(modal.locator('.ss-ports')).not.toContainText('14.9');
    await button('South').click();
    await expect(modal.getByRole('status')).toContainText('isn’t right');
    for (const choice of ['North', 'South', 'Equal']) {
      await button(choice).click();
      await button('Next challenge →').click();
    }
    await button('South').click();
    await expect(button('Explore again')).toBeVisible();
    await button(/Try it$/).click();
    await expect(modal.locator('.ss-ports')).not.toContainText('14.9');
    await expect(button('North')).toBeEnabled();
    await page.keyboard.press('Escape');
    await expect(modal).toHaveCount(0);
  } finally {
    await studio.close();
    server.close();
    rmSync(workspace, { recursive: true, force: true });
  }
});

test('Course agent: show suggestions live and accept one without replacing the rest', async ({ page }) => {
  const { createStudio }: typeof import('../../tools/topic/studio') = await tsImport(
    '../../tools/topic/studio.ts',
    import.meta.url,
  );
  const { callStudio }: typeof import('../../tools/topic/agent/client') = await tsImport(
    '../../tools/topic/agent/client.ts',
    import.meta.url,
  );
  const workspace = mkdtempSync(join(tmpdir(), 'isles-agent-'));
  let previewed: unknown;
  const { startPreview }: typeof import('../../tools/topic/preview') = await tsImport(
    '../../tools/topic/preview.ts',
    import.meta.url,
  );
  const studio = createStudio({
    workspace,
    preview: async (directory, mount) => {
      previewed = JSON.parse(readFileSync(join(directory, 'topic.json'), 'utf8'));
      return startPreview(directory, 0, mount);
    },
  });
  const server = createServer((req, res) => void studio.handle(req, res));
  const button = (name: string | RegExp) => page.getByRole('button', { name });
  try {
    const url = await listen(server);
    const port = Number(new URL(url).port);
    await page.goto(url);
    await button(/Use my agent/).click();
    await expect(page.getByLabel('Prompt for your agent')).toHaveValue(new RegExp(`Studio port: ${port}`));
    await page.keyboard.press('Escape');
    const { project, stamp } = await callStudio(port, 'create', { content: course });
    await page.locator('.project').click({ timeout: 10000 });
    await page.locator('.steps button').nth(3).click();
    await button('Practice').click();
    await button('Use my agent').click();
    const prompt = await page.getByLabel('Prompt for your agent').inputValue();
    for (const text of [project, stamp, 'anchorage', course.brief.route[0].goals[0].id, 'Practice'])
      expect(prompt).toContain(text);
    await page.keyboard.press('Escape');
    const value = 'Measure the rope from one end to the other.';
    await callStudio(port, 'propose', {
      project,
      base: stamp,
      changes: [
        { label: 'Clarify the rope', edits: [{ op: 'set', path: '/lessons/0/tasks/0/dialogue', value }] },
        {
          label: 'Change the title',
          edits: [{ op: 'set', path: '/brief/title', value: 'A different title' }],
        },
      ],
    });
    await button('Review changes').click({ timeout: 10000 });
    await expect(page.getByText(value, { exact: true })).toBeVisible();
    await page.getByLabel('Clarify the rope').check();
    const expected = structuredClone(course);
    expected.lessons[0].tasks[0].dialogue = value;
    const popup = page.waitForEvent('popup');
    await button('Preview selected in game').click();
    const preview = await popup;
    await preview.waitForURL(/package=.*__studio__/);
    await preview.close();
    expect(previewed).toMatchObject({ brief: { title: course.brief.title }, lessons: expected.lessons });
    expect(JSON.stringify(previewed)).not.toContain('"guidance":');
    expect((await callStudio(port, 'read', { project })).draft).toEqual(course);
    await button('Accept selected (1)').click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await button('Review changes').click();
    await expect(page.getByLabel('Change the title')).toBeVisible();
    page.once('dialog', (dialog) => void dialog.accept());
    await button('Discard').click();
    await expect(button('Review changes')).toHaveCount(0);
    const saved = await callStudio(port, 'read', { project });
    expect(saved.draft).toEqual(expected);
    expect(saved.pending).toBeNull();
  } finally {
    await studio.close();
    server.close();
    rmSync(workspace, { recursive: true, force: true });
  }
});

// Only the language model is a fixture. Both HTTP servers, the editor, compiler, package and game are real.
test('Course Studio: turn an idea into an edited, playable course and reopen its source', async ({
  page,
}) => {
  test.setTimeout(process.env.CI ? 1_200_000 : 360_000);
  // Use the same TS and JSON loader as the CLI, not Playwright's test-file transform.
  const { createStudio }: typeof import('../../tools/topic/studio') = await tsImport(
    '../../tools/topic/studio.ts',
    import.meta.url,
  );
  const { startPreview }: typeof import('../../tools/topic/preview') = await tsImport(
    '../../tools/topic/preview.ts',
    import.meta.url,
  );
  const workspace = mkdtempSync(join(tmpdir(), 'isles-studio-e2e-'));
  const idea =
    'Teach trigonometry with no prior knowledge. Start with a rope, then use the eight islands to survey a beacon and predict a tide.';
  const prompts: string[] = [];
  const provider = createServer((req, res) => {
    let text = '';
    req.setEncoding('utf8');
    req.on('data', (chunk) => {
      text += chunk;
    });
    req.on('end', () => {
      const { messages } = JSON.parse(text);
      prompts.push(messages[1].content);
      const result = messages[0].content.includes('Improve only the requested material')
        ? { dialogue: 'Here is a new way to measure the rope.' }
        : prompts.length === 1
          ? { ...course.brief, title: 'Initial course title' }
          : { briefing: course.briefing, lessons: course.lessons };
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ choices: [{ message: { content: JSON.stringify(result) } }] }));
    });
  });
  let opened = '';
  const studio = createStudio({
    workspace,
    preview: (directory, mount) => startPreview(directory, 0, mount),
    openFolder: async (dir) => {
      opened = dir;
    },
  });
  const server = createServer((req, res) => void studio.handle(req, res));
  const button = (name: string | RegExp) =>
    page.getByRole('button', { name, exact: typeof name === 'string' });
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  try {
    const endpoint = await listen(provider);
    const url = await listen(server);
    await page.goto(url);
    await button(/Start with an idea/).click();
    await button('Open settings').click();
    await page.getByLabel('Endpoint URL', { exact: true }).fill(endpoint);
    await page.getByLabel('API key', { exact: true }).fill('local-fixture-only');
    await page.getByLabel('Remember on this device').uncheck();
    await button('Save settings').click();
    await page.getByLabel('Course idea', { exact: true }).fill(idea);
    await button('Generate course plan').click();
    await button('Use suggestion').click();
    const title = page.getByLabel('Course title', { exact: true });
    await expect(title).toHaveValue('Initial course title');
    await title.fill(course.brief.title);
    await button('Plan islands →').click();
    await expect(page.locator('.ports button')).toHaveCount(8);
    await button('Create lessons →').click();
    await button(/Generate lessons/).click();
    await button('Generate suggestion').click();
    await button('Review suggestion').click();
    await button('Use suggestion').click();
    await page.locator('.ports button').nth(4).click();
    await page.locator('[data-page="3"] summary').click();
    await button('Preview').click();
    await expect(page.getByLabel('Lesson page', { exact: true })).toHaveValue('3');
    for (let i = 0; i < 4; i++) await page.getByRole('dialog').getByRole('button', { name: '+15°' }).click();
    await expect(page.locator('dialog .ci-sight figcaption')).toContainText('tan is undefined');
    await page.keyboard.press('Escape');
    await expect(button('Preview')).toBeFocused();
    await page.locator('.ports button').first().click();
    await button('Dialogue').click();
    const dialogue = page.getByLabel('Spoken dialogue');
    const edited = 'Count the spaces between marks. Try it on the next stretch of rope.';
    await dialogue.fill(edited);
    await button(/Suggest dialogue/).click();
    await button('Get suggestion').click();
    await expect(page.locator('dialog .compare')).toContainText(edited);
    await expect(page.locator('dialog .compare')).toContainText('new way to measure');
    await button('Discard').click();
    await expect(dialogue).toHaveValue(edited);
    await button('Practice').click();
    await button('Preview').click();
    await page.getByText('6 m', { exact: true }).click();
    await button('Check answer').click();
    await expect(page.locator('dialog [role=status]')).toContainText('Correct!');
    await page.keyboard.press('Escape');
    await page.locator('.ports button').last().click();
    await button('Practice').click();
    await button('Preview').click();
    await expect(page.locator('dialog .ci-sight')).toBeVisible();
    await button('Choose another location').click();
    await expect(page.getByLabel('Preview island')).toHaveValue('7');
    await expect(page.getByLabel('Start at', { exact: true })).toHaveValue('practice');
    await page.getByLabel('Activity', { exact: true }).selectOption('3');
    if (process.env.CI) {
      // The game reads location.search. Rewriting only the network request leaves it on Medium.
      await page.context().route(/\/devpages\/play\.html\?.*tier=medium/, (route) =>
        route.fulfill({
          status: 302,
          headers: { location: route.request().url().replace('tier=medium', 'tier=lite&webgl') },
        }),
      );
    }
    const newPreview = page.waitForEvent('popup');
    await button(/Open game preview/).click();
    const checkpoint = await newPreview;
    try {
      checkpoint.on('pageerror', (e) => errors.push(e.message));
      if (process.env.CI) {
        await checkpoint.setViewportSize({ width: 800, height: 450 });
        await expect(checkpoint).toHaveURL(/tier=lite&webgl/);
      }
      await expect(
        checkpoint.getByText(course.lessons[7].tasks[3].practice.prompt, { exact: true }),
      ).toBeVisible({ timeout: process.env.CI ? 600000 : 150000 });
      await expect(checkpoint.locator('.ci-dial')).toBeVisible();
      await checkpoint.getByRole('button', { name: 'Next activity' }).click();
      await expect(
        checkpoint.getByText(course.lessons[7].tasks[4].practice.prompt, { exact: true }),
      ).toBeVisible({ timeout: process.env.CI ? 600000 : 120000 });
    } finally {
      await checkpoint.close();
    }
    if (await page.getByRole('dialog').count()) await page.keyboard.press('Escape');
    await button('Build & share →').click();
    const audio = page.getByLabel('Course audio');
    await expect(audio).toHaveValue('captions');
    await audio.selectOption('kokoro');
    await page.getByLabel('Speaker', { exact: true }).selectOption('Nell');
    await expect(page.getByRole('blockquote')).toHaveText(edited);
    await page.getByLabel('Kokoro voice').selectOption('bf_emma');
    await expect(button(/Preview free with Kokoro/)).toBeEnabled();
    await expect(button('Build course')).toBeVisible();
    await audio.selectOption('elevenlabs');
    await expect(page.getByText(/Add your ElevenLabs key/)).toBeVisible();
    await page.getByLabel(/I reviewed/).check();
    await expect(page.getByLabel(/I authorize/)).toBeDisabled();
    await expect(button('Build course')).toBeDisabled();
    await button('Configure ElevenLabs').click();
    await page.getByLabel('ElevenLabs API key').fill('voice-fixture-only');
    await page.getByLabel('Remember in the system credential store').uncheck();
    await button('Save voice settings').click();
    await expect(page.getByLabel(/I authorize/)).not.toBeChecked();
    await expect(button('Build course')).toBeDisabled();
    await audio.selectOption('captions');
    await page.getByLabel(/I reviewed the lessons/).check();
    await button('Build course').click();
    const play = button(/Play course/);
    await expect(play).toBeVisible({ timeout: 90_000 });
    const id = new URL(page.url()).searchParams.get('project')!;
    const folder = join(workspace, 'projects', id, 'packages');
    const [name] = readdirSync(folder);
    const source = join(folder, name, 'topic.json');
    const built = JSON.parse(readFileSync(source, 'utf8'));
    expect(built.lessons[0].tasks[0].dialogue).toBe(edited);
    expect(built.voices.kokoro.Nell).toBe('bf_emma');
    expect(JSON.stringify(built)).not.toContain('fixture-only');
    expect(built.lessons).toHaveLength(8);
    expect(prompts).toHaveLength(3);
    expect(prompts[0]).toBe(idea);
    expect(prompts[1]).toContain(course.brief.title);
    await button('Open package folder').click();
    await expect.poll(() => opened).toBe(join(folder, name));
    const archive = page.waitForEvent('download');
    await button(/Download course pack/).click();
    const zip = join(workspace, 'trig.zip');
    await (await archive).saveAs(zip);
    if (process.env.CI)
      await page.context().route('**/?package=/__lesson/', (route) =>
        route.fulfill({
          status: 302,
          headers: { location: route.request().url() + '&forceGpu&webgl&tier=lite' },
        }),
      );
    const next = page.waitForEvent('popup');
    await play.click();
    const game = await next;
    try {
      await expect(game.getByText(course.brief.title, { exact: true }).first()).toBeVisible({
        timeout: 120_000,
      });
      await expect(game.getByRole('button', { name: /New Voyage/ })).toBeVisible();
      // A direct Explorer link must work even when the 3D island cannot start.
      const lesson = new URL('/devpages/play.html', game.url());
      lesson.search = '?package=/__lesson/&studio=1&island=thousand-bough&at=explorer:1&shot=1&tier=medium';
      const worldRequests: string[] = [];
      await game.route('**/packs/testcove/**', (route) => {
        worldRequests.push(route.request().url());
        return route.abort();
      });
      await game.goto(lesson.href);
      const explorer = game.getByRole('dialog', { name: 'The Canopy Cable Challenge' });
      await expect(explorer.getByRole('button', { name: /Play captions/ })).toBeVisible();
      expect(worldRequests).toEqual([]);
      await game.keyboard.press('Escape');
      await expect(game.getByRole('heading', { name: 'Choose your angle' })).toBeVisible();
      await expect(game.getByRole('link', { name: 'Open this page on the island' })).toHaveAttribute(
        'href',
        /at=page%3A1/,
      );
      lesson.searchParams.set('at', 'explorer:0');
      await game.goto(lesson.href);
      await expect(game.getByText(/This page has no 3D lesson/)).toBeVisible();
      await expect(game.getByRole('button', { name: 'Try again' })).toBeEnabled();
    } finally {
      await game.close();
    }
    await page.goto(url);
    await page.locator('input[type=file]').setInputFiles(join(folder, name, 'course.json'));
    await expect(page.getByRole('alert')).toContainText('topic.json');
    await expect(page.locator('.project')).toHaveCount(1);
    const picker = page.waitForEvent('filechooser');
    await button('Open course').click();
    await (await picker).setFiles(source);
    await expect(title).toHaveValue(course.brief.title);
    expect(new URL(page.url()).searchParams.get('project')).not.toBe(id);
    await page.locator('.steps button').nth(3).click();
    await button('Dialogue').click();
    await expect(dialogue).toHaveValue(edited);
    await button('Project options').click();
    const download = page.waitForEvent('download');
    await button('Download editable project').click();
    const backup = join(workspace, 'backup.json');
    await (await download).saveAs(backup);
    expect(JSON.parse(readFileSync(backup, 'utf8'))).toEqual({ brief: built.brief, draft: built });
    await page.goto(url);
    await page.getByLabel('Open course file').setInputFiles(backup);
    await expect(title).toHaveValue(course.brief.title);
    await page.locator('.steps button').last().click();
    await expect(audio).toHaveValue('captions');
    await expect(page.getByLabel('Kokoro voice')).toHaveCount(0);
    await audio.selectOption('kokoro');
    await page.getByLabel('Speaker', { exact: true }).selectOption('Nell');
    await expect(page.getByLabel('Kokoro voice')).toHaveValue('bf_emma');
    await page.goto(url);
    await page.getByLabel('Open course file').setInputFiles(zip);
    await expect(title).toHaveValue(course.brief.title);
    await page.locator('.steps button').nth(3).click();
    await button('Dialogue').click();
    await expect(dialogue).toHaveValue(edited);
    if (process.env.CI) await page.setViewportSize({ width: 800, height: 450 });
    await page.goto(process.env.CI ? '/?courses=all&forceGpu&webgl&tier=lite' : '/?courses=all');
    // The file input mounts before the title has finished rendering its warm-up frames.
    await expect(page.locator('#loading')).toHaveCount(0, { timeout: 120_000 });
    const upload = page.getByLabel('Course pack ZIP');
    await upload.waitFor({ state: 'attached', timeout: 120000 });
    await upload.setInputFiles(zip);
    await expect(page.locator('#ci-course-url-status')).toContainText('Imported Trigonometry at Sea', {
      timeout: process.env.CI ? 120_000 : 30_000,
    });
    const imported = page
      .locator('.ci-course-card')
      .filter({ has: page.locator('.ci-course-remove') })
      .locator('[data-course^="external-"]')
      .filter({ hasText: course.brief.title });
    await expect(imported).toHaveCount(1);
    await page.reload();
    await expect(page.locator('#loading')).toHaveCount(0, { timeout: 120_000 });
    await expect(imported).toBeVisible({ timeout: 120000 });
    await imported.click();
    await expect(button(/New Voyage/)).toBeVisible();
    await button('Change course').click();
    await button(/Remove Trigonometry at Sea from the list/).click();
    await expect(imported).toHaveCount(0);
    expect(errors).toEqual([]);
  } finally {
    await studio.settled();
    await studio.close();
    server.close();
    provider.close();
    rmSync(workspace, { recursive: true, force: true });
  }
});

// Renders a course's visuals as a student sees them: each plot and measurement diagram at its start and
// after a student presses its control, and each 3D Explorer step. It uses the game's own components in
// a headless Chrome on a local file, so it needs no server.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { buildSync } from 'esbuild';
import { chromium, type Page } from '@playwright/test';
import type { Draft } from '../topic';
import type { Shown } from './visual-page';

export interface Frame {
  /** A short ID the learner and the author model see, such as L2.P3.b, L4.P2.D3 or L6.P1.S4. */
  id: string;
  island: string;
  lesson: number;
  /** Zero-based section index. */
  section: number;
  kind: 'plot' | 'figure' | 'diagram' | 'explorer';
  /** What the picture shows, such as "start", "after 3 presses of +5°" or "step 4: Label x". */
  state: string;
  /** Narration for an Explorer step. */
  say?: string;
  /** Relative to the output folder. */
  file: string;
}

const TOOL = (path: string) => fileURLToPath(new URL(path, import.meta.url));
const PRESSES = 8;
let bundle: string;

function html() {
  bundle ??= buildSync({
    entryPoints: [TOOL('./visual-page.tsx')],
    bundle: true,
    minify: true,
    write: false,
    jsx: 'automatic',
    loader: { '.css': 'text' },
    define: { 'process.env.NODE_ENV': '"production"' },
  }).outputFiles[0].text;
  const css = ['../../../src/ui/ui.css', '../../../src/ui/learn/learn.css']
    .map((path) => readFileSync(TOOL(path), 'utf8'))
    .join('\n');
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><style>${css}
    body{margin:0;padding:12px;background:#0b2a38;color:#f4efe2;font:16px system-ui}.ci-learn>.ci-sight{width:640px}</style></head>
    <body><div id="app"></div><script>${bundle.replaceAll('</script', '<\\/script')}</script></body></html>`;
}

const show = (page: Page, shown: Shown) =>
  page.evaluate((s) => (window as never as { show: (s: Shown) => void }).show(s), shown);
const settle = (page: Page) =>
  page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));

const after = (n: number, label: string) => `after ${n} ${n === 1 ? 'press' : 'presses'} of "${label}"`;

/** Presses the control that moves a plot forward, and keeps the start, middle and last states. */
async function interactive(page: Page, shoot: (state: string) => Promise<void>) {
  const figure = page.locator('figure.ci-sight').first();
  await figure.waitFor();
  await shoot('start');
  const buttons = figure.locator('.ci-sight-controls button');
  const labels = await buttons.allInnerTexts();
  const forward = labels.findIndex((t) => /^(?:A )?\+|^Next/.test(t.trim()));
  if (forward < 0) return;
  const label = labels[forward].trim();
  const button = buttons.nth(forward);
  let pressed = 0;
  const middle = Math.ceil(PRESSES / 2);
  while (pressed < PRESSES && (await button.isEnabled())) {
    await button.click();
    pressed++;
    if (pressed === middle) await shoot(after(pressed, label));
  }
  if (pressed && pressed !== middle) await shoot(after(pressed, label));
}

export async function renderVisuals(draft: Draft, out: string, log: (line: string) => void = () => {}) {
  const dir = join(out, 'visuals');
  mkdirSync(dir, { recursive: true });
  const file = join(dir, 'page.html');
  writeFileSync(file, html());
  const browser = await chromium.launch({ channel: 'chrome' });
  const frames: Frame[] = [];
  try {
    const context = await browser.newContext({
      viewport: { width: 1280, height: 720 },
      deviceScaleFactor: 2,
      reducedMotion: 'reduce',
    });
    const page = await context.newPage();
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await page.goto(`${pathToFileURL(file).href}?webgl`);
    for (const [l, lesson] of draft.lessons.entries())
      for (const [s, section] of lesson.sections.entries()) {
        const base = { island: lesson.island, lesson: l, section: s };
        const prefix = `L${l + 1}.P${s + 1}`;
        for (const kind of ['figure', 'plot'] as const) {
          const value = section[kind];
          if (!value) continue;
          await show(page, kind === 'plot' ? { plot: section.plot! } : { figure: section.figure! });
          let n = 0;
          await interactive(page, async (state) => {
            const id = `${prefix}${kind === 'figure' ? '.F' : ''}.${'abc'[n++]}`;
            const name = `${id}.jpg`;
            await settle(page);
            await page
              .locator('figure.ci-sight')
              .first()
              .screenshot({ path: join(dir, name), type: 'jpeg', quality: 85 });
            frames.push({ ...base, id, kind, state, file: `visuals/${name}` });
          });
        }
        if (section.diagram) {
          await show(page, { diagram: section.diagram });
          const figure = page.locator('figure.ci-diagram').first();
          await figure.waitFor();
          for (const [k, step] of section.diagram.steps.entries()) {
            if (k) await figure.getByRole('button', { name: 'Next step' }).click();
            await settle(page);
            const id = `${prefix}.D${k + 1}`;
            const name = `${id}.jpg`;
            await figure.screenshot({ path: join(dir, name), type: 'jpeg', quality: 85 });
            frames.push({
              ...base,
              id,
              kind: 'diagram',
              state: `step ${k + 1}: ${step.caption}`,
              file: `visuals/${name}`,
            });
          }
        }
        const explorer = section.explorer;
        if (!explorer) continue;
        log(`Rendering the 3D lesson on ${lesson.island} page ${s + 1}.`);
        // The last click leaves the pointer over the dialog, and a hover style isn't what a learner sees.
        await page.mouse.move(0, 0);
        for (const [k, step] of explorer.steps.entries()) {
          await show(page, { explorer, step: k });
          const dialog = page.locator('dialog.cx');
          await dialog.waitFor();
          await page.locator('.cx-loading').waitFor({ state: 'detached', timeout: 30_000 });
          await settle(page);
          await page.waitForTimeout(400);
          const shot = async (id: string, state: string) => {
            const name = `${id}.jpg`;
            await dialog.screenshot({ path: join(dir, name), type: 'jpeg', quality: 80 });
            frames.push({ ...base, id, kind: 'explorer', state, say: step.say, file: `visuals/${name}` });
          };
          await shot(`${prefix}.S${k + 1}`, `step ${k + 1}: ${step.title}`);
          // A long step scrolls its text, so the rest of it gets a second picture.
          const scrolled = await page.evaluate(`(() => {
            const text = document.querySelector('dialog.cx .cx-scroll');
            if (!text || text.scrollHeight <= text.clientHeight + 1) return false;
            text.scrollTop = text.scrollHeight;
            return true;
          })()`);
          if (scrolled) {
            await settle(page);
            await shot(`${prefix}.S${k + 1}.end`, `step ${k + 1}: ${step.title}, text scrolled to the end`);
          }
        }
      }
    if (errors.length) throw new Error(`The visuals page failed: ${errors.join('; ')}`);
  } finally {
    await browser.close();
  }
  return frames;
}

/** The pictures for one section, as model input. */
export function pictures(out: string, frames: Frame[]) {
  return frames.map((f) => ({
    lesson: f.lesson,
    label: `Picture ${f.id} (${f.kind}, ${f.state})${f.say ? `. Narration: ${f.say}` : ''}:`,
    url: `data:image/jpeg;base64,${readFileSync(join(out, f.file), 'base64')}`,
  }));
}

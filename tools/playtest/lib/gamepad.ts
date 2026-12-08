/**
 * The gamepad cells (docs/specs/PLAYTESTS.md §6.4, §8 Input parity): a scripted pad (`--input=pad`,
 * an init script's `navigator.getGamepads`) drives the menus from the title to the island, the way a
 * player with only a pad does: the d-pad moves the focus, A presses, B goes back, START pauses. The
 * helm, a battle, a choice card and the crate yard run through the same pad in the other cells
 * (`passage`, and an island's L2 play with `--input=pad`).
 */
import { PAD, type Game } from './game';

const screen = (g: Game) => g.js<string>('window.__flow.getState().screen');
const focused = (g: Game) => g.js<string>("(document.activeElement?.textContent ?? '').trim()");

/** Steps the d-pad down until the focused control's text starts with `label`; false if it never does. */
async function focusOn(g: Game, label: RegExp, max = 12): Promise<boolean> {
  for (let i = 0; i < max; i++) {
    if (label.test(await focused(g))) return true;
    await g.padPress(PAD.DOWN);
  }
  return label.test(await focused(g));
}

async function expectScreen(g: Game, want: string, what: string): Promise<boolean> {
  const ok = await g.waitFor(`window.__flow.getState().screen === ${JSON.stringify(want)}`, 8000);
  if (!ok) g.report.fail('pad', `${what}: the screen is ${await screen(g)}, not ${want}`);
  return ok;
}

/**
 * From the title to the first island on the pad alone: Settings and back, Controls and back, New
 * Voyage, Set sail, the opening (A at its chest), then START to pause and B to play on.
 */
export async function padMenus(g: Game): Promise<boolean> {
  const fail = (m: string) => g.report.fail('pad', m);
  const before = await focused(g);
  await g.padPress(PAD.DOWN);
  if ((await focused(g)) === before) {
    fail(`the title menu: the d-pad doesn't move the focus (on "${before}")`);
    return false;
  }
  for (const [label, want] of [
    [/^Settings/, 'settings'],
    [/^Controls/, 'controls'],
  ] as const) {
    if (!(await focusOn(g, label))) {
      fail(`the title menu: the d-pad never reached ${label}`);
      return false;
    }
    g.act('pad', { press: 'A', on: label.source });
    await g.padPress(PAD.A);
    if (!(await expectScreen(g, want, `A on ${label.source}`))) return false;
    await g.shot(`pad-${want}`);
    await g.padPress(PAD.B);
    // A press the menu missed (headless frames can stall around a screenshot): a player presses again.
    if (!(await g.waitFor(`window.__flow.getState().screen === 'title'`, 3000))) {
      g.report.note(`pad: B on ${want} needed a second press`);
      await g.padPress(PAD.B);
    }
    if (!(await expectScreen(g, 'title', `B on ${want}`))) return false;
  }
  if (!(await focusOn(g, /^New Voyage/))) {
    fail('the title menu: the d-pad never reached New Voyage');
    return false;
  }
  await g.padPress(PAD.A);
  await g.wait(600);
  if ((await screen(g)) === 'course') {
    await g.padPress(PAD.A);
    await g.wait(600);
  }
  if (!(await expectScreen(g, 'captain', 'A on New Voyage'))) return false;
  if (!(await focusOn(g, /Set sail/, 20))) {
    fail('the captain screen: the d-pad never reached Set sail');
    return false;
  }
  await g.shot('pad-captain');
  await g.padPress(PAD.A);
  const t0 = Date.now();
  while ((await screen(g)) !== 'playing') {
    if (Date.now() - t0 > 300_000) {
      fail(`the opening never ended on the pad (${await screen(g)})`);
      return false;
    }
    if (await g.js<boolean>('!!window.__flow.debugOpening?.prompting')) await g.padPress(PAD.A);
    await g.wait(700);
  }
  await g.ready();
  // Past the welcome (A through its lines), then the pause menu and back.
  for (
    let i = 0;
    i < 120 && (await g.js<boolean>('!!(window.__dev.state()?.dialogue || window.__dev.state()?.welcome)'));
    i++
  ) {
    await g.padPress(PAD.A);
    await g.wait(500);
  }
  await g.wait(1500);
  await g.padPress(PAD.START);
  if (!(await expectScreen(g, 'paused', 'START while playing'))) return false;
  await g.shot('pad-paused');
  await g.padPress(PAD.B);
  return expectScreen(g, 'playing', 'B on the pause menu');
}

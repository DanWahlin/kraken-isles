# Kraken Isles player playtest suite: plan

Status: approved. P0 and P1 are done. P2 (the real driver) is nearly done: the `--journey` first-timer passes the
title, Anchorage and the first battle with no shortcuts and plays every Port Meridian puzzle. See §15.

## 0. Summary

- One runner, `npm run playtest`, plays simulated players through every course pack: islands, quests, puzzles,
  cards, battles, sailing, saves and settings.
- The runner reads the course pack. It does not name a course, quest, NPC or island in code. A new course runs
  with no runner change after `npm run content:check` passes.
- Five layers: data checks (L0), fast island play with debug shortcuts (L1), real journeys with real inputs only
  (L2), a persona matrix (L3), and exploratory AI play with Microsoft Decision 1.1 (L4).
- Ten personas: first-timer, struggling learner, explorer, speedrunner, distracted or returning player,
  accessibility player, completionist, battle player, low-end player and course switcher.
- Oracles check progress, softlocks, guidance text, saves, voice, errors, hitches, residency, layout and coverage.
- PR runs stay small (≤ 12 min on CI). Nightly runs on a GPU Mac run the full set. Each run writes traces,
  screenshots and a review page where you can add time-stamped comments.

## 1. Purpose

Find problems that a player sees before a player sees them: blockers, softlocks, unclear next steps, wrong guidance,
broken content, lost saves, and regressions in input and accessibility. Do this for the GitHub Copilot app course
now, and for each new course without new test code.

## 2. Goals and non-goals

Goals:

| Id  | Goal                                                                                                    |
| --- | ------------------------------------------------------------------------------------------------------- |
| G1  | A scripted player plays every quest step, puzzle, card, battle wave and island of every pack at least once. |
| G2  | Different player types do different things: wrong answers, hints, wrong order, reloads, quits, skips.   |
| G3  | The main journeys use real inputs at the real entry point (`index.html`), with no teleports or state writes. |
| G4  | Scenarios come from pack data. A new course needs no runner code.                                       |
| G5  | Runs are repeatable. The same seed gives the same actions. A failure can run again from its seed.       |
| G6  | Each run gives a clear report: trace, screenshots, video (nightly) and a review page.                   |
| G7  | A small set gates each PR. The full set runs each night on a GPU machine.                               |

Non-goals:

- This is not research with real users. A script does not feel confusion. Use the suite with real playtest
  sessions, not in place of them.
- This is not a performance gate. `check:perf`, `check:memory` and `check:frame-budgets` own performance. The suite
  records hitches and errors only.
- This is not a visual diff suite. `tools/shots.mjs` owns frozen screenshots.
- The scripted players don't play by touch. `npm run check:touch` (tools/touchtest.mjs) plays ashore, at the
  helm and through battle 1 with real multi-touch on three phone sizes (sideways) and a tablet.
- Teaching accuracy (chapter citations) stays with `content:check`.

## 3. What exists now

| Tool                                  | What it does                                                    | Gap                                                                  |
| ------------------------------------- | --------------------------------------------------------------- | -------------------------------------------------------------------- |
| `tools/usertest.mjs`                  | Real clicks and keys from the title to the first objective (30 checks) | One player type. Anchorage start only.                         |
| `tools/lib/island-play.mjs` + 8 island scripts | Plays each island's chapter                            | Uses teleports and quest writes. Hardcodes copilot-app ids (`Q5.1`, NPC ids, `T${n}.x`, `C${n}.`, `B${n}.`, `priorCount`, `wrongFirst` pairs). Eight separate entry points. |
| `tools/battletest.mjs`                | Real Space and R in battles; `--only=play|skip`; battle measurement (programs, the kraken's beat) | Plays its waves with `tools/lib/battle-play.mjs`, the method the runner's battle driver shares. |
| `tools/wayfindtest.mjs`               | Walks compass legs with a simulated walker along `graph.route`  | In-page simulation; the runner's `--reach` walks the real captain.  |
| `npm run playtest -- --layer=2`, `--journey`, `--reach`, `--battles`, `--gamepad` | L2: the walker, the helm, the chart, battles, quiz buttons and a scripted pad (P2, §6.4) | See §15 for what passes. |
| `tools/clitest.mjs`, `tests/e2e/courses.spec.ts` | Second course smoke test to Anchorage              | Anchorage only.                                                      |
| `tools/cardtest.mjs`                  | Cards on screen at 1280×720, 1920×1080, 844×390 and reduced motion | Not part of a play journey.                                      |
| `files/simulate-voyages.mjs` (session scratch) | Four personas with real UI at Anchorage                | Scratch file. Not in the repo.                                       |

The gaps: no shared runner, no persona model, no scenarios from data, no softlock watchdog, no matrix and no single
report.

## 4. Course data that the runner reads

| Pack          | Listed | Voice | Islands | Quests | Steps | Targets | Puzzles | Puzzles with no quest | Battles | App tasks | Reflections |
| ------------- | ------ | ----- | ------- | ------ | ----- | ------- | ------- | --------------------- | ------- | --------- | ----------- |
| `copilot-app` | yes    | yes   | 8       | 75     | 212   | 137     | 31      | 3                     | 6       | 48        | 8           |
| `copilot-cli` | no     | no    | 1       | 7      | 16    | 9       | 7       | 5                     | 0       | 3         | 1           |

`copilot-app` puzzle mechanics: circuit 11, ceremony 8, classify 3, checklist 2, route 2, choose-tool 2, procedure 1,
match 1, budget 1.

Sources in `courses/<id>/`:

- `course.json`: `islands` (order, `chapter`, `label`, `arrival`), `hooks.battles` (plan id → waves with `quiz` and
  `raiders`, the `won` line), `voice`, `listed`.
- `quests/<island>.json`: `quests[]` (`id`, `steps`), `targets` (`"<quest>:<step>"` → `ids` and `label`, for example
  `Q0.2:start` → `npc:nell`, "Nell Tidewell"), `beats`, `story`, `scripts`, `signs`.
- `puzzles/*.json`: `mechanic`, `quest`, and the data that holds each right answer.
- `learning.json`: `appTasks`, `objectives`, `reflections`, `learned`.
- `chapters/*.json`: the quizzes that battles and recaps use.

## 5. Terms

| Term     | Meaning                                                                                         |
| -------- | ----------------------------------------------------------------------------------------------- |
| Layer    | How much the runner may cheat (section 7).                                                      |
| Persona  | A policy that selects actions, with seeded random choices (section 9).                         |
| Scenario | A start (new voyage, save fixture or island) + a goal + a persona.                              |
| Cell     | One scenario on one backend, tier, viewport and input device.                                   |
| Probe    | Read-only access to game state.                                                                 |
| Shortcut | A debug write: teleport, set a quest, give an answer. Only L1 may use shortcuts.                |
| Oracle   | A check that runs during or after a cell.                                                       |

## 6. Architecture

```mermaid
flowchart LR
  Pack[courses/&lt;id&gt;/] --> Model[Course model]
  Model --> Planner
  Persona --> Planner
  Planner --> Driver[Driver: keys, mouse, gamepad, touch]
  Driver --> Game[Browser: index.html?debug]
  Game --> Probes[Probes and event log]
  Probes --> Planner
  Probes --> Oracles
  Oracles --> Report[Report and review page]
```

### 6.1 Files

The files that exist now (P0 and P1). The runner is TypeScript and runs with `tsx`.

```
tools/playtest/
  run.ts                  CLI: npm run playtest -- --course=<id> [--island=<id>|all] [--persona=<id>[,<id>…]|all]
                          [--seed=7] [--backend=webgpu|webgl] [--tier=<tier>] [--headed] [--reduced] [--allparts] [--base=<url>]
                          [--layer=1|2] [--input=keys|pad]
                          modes (L2): --journey[=<islands>] [--chart] [--battle=win|breakoff|skip] · --reach
                          · --battles[=win,breakoff,kraken,skip] · --gamepad
  course-model.test.ts    L0: each listed course's voyage graph (targets, quest order, puzzles, battles, a solver for each mechanic)
  lib/course-model.ts     pack → voyage graph (islands, quests, steps, targets, puzzles, cards, battles)
  lib/game.ts             the play page in Chrome: open, probes, the event log, the hitch probe, the action hash
  lib/act.ts              a player's hands: walk to a target, talk, use, board, go ashore, sail, read a card
  lib/drive.ts            the drive loop: answers the dialogue, quiz and card that the game shows
  lib/play-island.ts      one island by one persona, start to finish, and its oracles
  lib/personas.ts         the personas (data)
  lib/solvers/            one file for each puzzle mechanic; index.ts selects one by the puzzle's hooks
  lib/report.ts           trace.jsonl, screenshots, summary.json, junit.xml, the walker's stuck places
  lib/walker.ts           L2: walk a route (the compass's, or the same routes to any spot) with the mouse and WASD
  lib/helm.ts             L2: sail the sea lanes with the helm keys, dock at the destination's prompt
  lib/battle.ts           L2: a battle by plan (win, breakoff into Calm seas, skip), with tools/lib/battle-play.mjs
  lib/passage.ts          L2: board, sail to the next island, its battle, dock (from a fixture)
  lib/journey.ts          L2: the title, New Voyage, the opening, islands, passages and a chart jump, no shortcuts
  lib/reach.ts            L2: the compass reach check (§10 Reach)
  lib/gamepad.ts          L2: the menus on a scripted pad (`Game` maps keys to the pad with `--input=pad`)
  courses/<id>.json       test-only notes for a course (cards to put off, quizzes to answer wrong once, the fork form)
```

The run folder is `playtest-results/<stamp>/` (git-ignored). Later phases add the parts that are not here yet: the
planner and the driver's gamepad and touch parts, the watchdog, save fixtures, the review page and the matrices
(`matrix/pr.json`, `nightly.json`, `release.json`).

The suite uses the shared helpers that exist now: `tools/lib/browser.mjs` (`launchChrome`, `collectLogs`,
`waitForTitle`), `learning-cards.mjs` (`answerCard`, `cardState`), `setup-forms.mjs` and `islands.mjs`.

### 6.2 Course model

The model reads the pack files in section 4 and writes a `VoyageGraph` to the run folder:

- Island order, with each island's chapter.
- For each island: the quests in pack order, each step, the target ids and label for each step, the beats (who to
  talk to and when), story conditions and scripts.
- Puzzles: id → mechanic, quest and the right answer.
- Cards: app tasks, objectives and reflections for each chapter.
- Battles: plan id → waves (quiz ids and raiders) and whether the kraken comes (a `kraken` part in the battle's
  hooks; in `copilot-app` it is the third battle, `passage-thousand-bough-keelhaven`).
- The `voice` flag.

The planner does not guess the next step. It reads the quest state from a probe, then gets the target from
`targets["<quest>:<step>"]`. Thus a content change that adds or moves a step does not break the runner.

### 6.3 Planner

The loop for each cell:

1. Read state (probes and new events).
2. Select a goal: usually the tracked quest's step target. The persona can change it (a detour, a wrong answer,
   a reload, a skip).
3. The driver does the goal with player inputs.
4. Wait for an event or a state change. Do not use fixed sleeps. The watchdog limits the wait.

### 6.4 Driver (player inputs)

| Part       | How it plays                                                                                                                                        |
| ---------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| Keyboard and mouse | `page.keyboard` and `page.mouse` on the canvas: E to interact, number keys for choices, Esc, M for the chart, Space to fire, R to bring the ship round. |
| Walker     | Follows the compass route. It reads the next waypoint (probe), turns the captain to it and holds W. It lets go in reach of the target. It uses the real walker and collisions (the method of `wayfindtest.mjs`). If it is stuck, it tries a short side step, then Unstuck, as a player does, and reports the place. |
| Helm and chart | Sails with the helm keys, or opens the chart (M) and selects the destination, as a player does.                                              |
| Dialogue   | Reads at the persona's speed, or skips. Selects choices by number key or click.                                                                     |
| Cards      | "I did it", Later, "What did you see?", reflections, seals and the certificate (reuses `answerCard`).                                              |
| Battle     | Aims and fires with real keys, brings the ship round, answers the wave quiz, can lose on purpose.                                                  |
| Gamepad    | An init script replaces `navigator.getGamepads` with a scripted pad. It covers the helm, battle run, choice card, crate yard and menus (`pad-focus`, `menu-pad`). |
| Touch      | Playwright `hasTouch` and taps for UI and cards at 844×390. Gameplay by touch: `npm run check:touch`.                                                    |

L2, L3 and L4 use only these inputs. They may read probes. They may not write state.

**What the L2 driver does now (P2).** Every part above but touch is in the runner:

- **Walker** (`lib/walker.ts`): each tick reads the next waypoint (`debug.compass().leg`, or `debug.route(x, y, z)`
  for a spot the compass isn't on), turns the camera with a right-button mouse drag and holds W (Shift on a long leg,
  short steps near the end). A talk, card or scene on the way goes to the drive loop. Up or down a level, it takes a
  ride's prompt (a lift, the lighthouse stair), and looks for one nearby when the route runs into a wall. When it stops
  getting nearer it eases off the keys, slides along the obstacle (W with A or D), goes round a round one (a
  lighthouse's lamp room), and only then pushes for the game's Unstuck offer and takes it (E, or the pause menu's
  Unstuck). Each stuck place goes to the case's `stuck` list and the run's `summary.json`. `goTo` stands at a
  solver's spot facing a heading, or walks at a thing until it takes the focus.
- **Helm** (`lib/helm.ts`): raises the sails (W), steers with A and D along `debug.seaRoute()` (the compass's sea
  lanes). Upwind it sails close-hauled (55° off the wind) on the tack nearest the course and goes about when
  that tack stops gaining; stopped, it bears away to a beam reach for 12 s. It takes the at-sea Unstuck, and docks
  with E only at the destination's own dock prompt (`dockLabel`). A battle on the way goes to the battle driver.
- **Chart** (`chartJump` in `lib/journey.ts`): M, the island on the archipelago, "Travel to …".
- **Dialogue and quizzes**: E through lines; L2 answers each quiz with its own buttons (an option; each box then
  Check; each ordering item moved with its arrows, read back from the screen, then Check; each pair then Check), with
  a player's beat before Check, and "Try again" after a wrong answer.
- **Battle** (`lib/battle.ts`): the briefing (Enter), R for the helmsman, Space when she bears, the question with the
  arrows and E, the reward. `breakoff` holds fire until the hull breaks off, twice, then clicks "Try calm seas".
  Fighting to win, a break-off is a note (the battle's own rules start the wave again).
- **Gamepad** (`--input=pad`): an init script makes `navigator.getGamepads` return a scripted standard pad. `Game`
  maps each key with a pad input to it (WASD → left stick, E/Space/Enter → A, R → Y, Q → X, M → Back, Esc → Start,
  arrows → d-pad, the mouse look → right stick); a key with none is pressed on the keyboard and listed. A choice card
  is picked with the d-pad and A; a battle's question with the stick and A.

### 6.5 Probes

Probes that exist now: `window.__flow.getState()`, `session.debug.state()` (mode, position, surface, focus,
dialogue, docked), `window.__isles.hitches()` and `stalls()`, `debug.residency()`, learning state, and the DOM
(the tracker `.ci-tracker`, captions, cards).

Small new hooks (section 12) make the runner simpler and more stable. The most useful is an event log: the game
writes quest steps, cards, battles, saves and island loads to a ring buffer, and oracles read it.

### 6.6 Puzzle solvers

One solver for each mechanic: ceremony, circuit, route, procedure, classify, choose-tool, checklist, budget and
match. A solver reads the right answer from the pack's puzzle file and plays it through the real puzzle UI. Each
solver has four modes:

- `solve`: the right answer.
- `wrongFirst(n)`: n wrong answers, then the right one.
- `abandon`: Esc part of the way, walk away, then come back.
- `hint`: ask Wingman, then solve.

If a pack uses a mechanic with no solver, the coverage oracle fails with "no solver for mechanic X". L0 checks
the same thing before a browser starts (`course-model.test.ts`).

### 6.7 Determinism

- `setVoyageSeed` (`src/learn/option-order.ts`) fixes the answer order. The persona's random choices use a seed.
  Each cell records its seed, and `--seed=` plays it again.
- Wait for events and state, never for a clock (the lesson from `budgettest` and issue 260).
- Each cell has a fixed viewport, tier and backend.
- `--pace=fast` cuts the time that the persona reads and waits but keeps each line's shortest display time.
  `--pace=real` uses the persona's real reading speed (L4 and spot checks).

### 6.8 Runner rules learned in P1

These rules come from failures in the first island runs. Each one is in the runner now.

- **A quest that has not started:** before a quest starts, its step is `undefined`, and the model reads
  `start`. A puzzle that names no steps (a ceremony) plays only a quest that has started, because the quest's NPC
  or target starts it (`stepPuzzle` in `play-island.ts`).
- **A practice:** a quest of another NPC can send you to a puzzle at one step (`lesson.practice`), and the
  puzzle sets the next step when you finish (`lesson.practiced`). The course model reads both (`PracticeRef`).
  The runner gives the practice step to the puzzle's solver and the next step to the quest's NPC (`namesStep`
  in `solvers/common.ts`).
- **An overlay in a talk (a hoist):** a puzzle with no quest that opens inside a talk is answered by the
  driver's `every` at each step. It counts as played the first time it acts (`overlays` in `play-island.ts`).
- **Settle before the follow-through:** a solve can start its debrief at once (a quiz or a page in a script).
  `followThrough` lets it finish before it reads the step. Otherwise the talk walks up to the NPC during the
  script, where no prompt shows.
- **Talk only when the game is quiet:** `talk()` waits until no dialogue, welcome or script runs. A script
  makes the game ignore a new talk.
- **The choice card's `waiting` state:** after a pick, the card shows the result or the reason for one to
  two seconds. During that time the card is open and not busy, but it accepts no pick. The `card` hook gives
  `waiting` (an ask is open), and the driver picks only when `waiting` is true. Without it, the driver tapped
  every 500 ms and never got to its "done" check.
- **Circuit stations take time:** a station can take many picks (a sounding's planks, a petition's tiles), each
  with its message. The driver gives each station 30 s before it fails as stuck, not 2 s.
- **L2 (P2) rules:** dock only at the destination's own prompt (the island you leave still offers its own pier as
  you sail out). Let a quiz panel render before Check (it takes the new answer on its next render: an E a frame after
  the last click checks the old one). A starfish or spot with no height is on the ground under it. Don't push into a
  wall for 4 s while trying to use the thing behind it: the game's Unstuck offer then takes the E until you've walked
  4 m away (`src/game/session/unstuck.ts`; the walker eases off the keys before that).
- **A circuit is not a ceremony:** a puzzle that names no steps plays every step of its quest except `done`.
  A circuit names its steps only through its laps, so that rule gave it the quest's `start`. The solver found no
  lap and fell to the follow-through, which answered only the first station and then waited 90 s. The ceremony
  rule now applies only to a puzzle with no steps, no laps and no practices (`owns` in `solvers/common.ts`). An
  L0 test fails when a circuit owns a step that it does not name.

## 7. Layers

| Layer | Name             | Entry                 | Shortcuts                                          | Speed                | Use                                        |
| ----- | ---------------- | --------------------- | -------------------------------------------------- | -------------------- | ------------------------------------------ |
| L0    | Data checks      | Vitest (`npm test`)   | not applicable                                     | seconds              | Each PR                                    |
| L1    | Island play      | play page             | Teleport near a target, travel, set earlier quests | 1–4 min each island  | Breadth: every island, puzzle and card     |
| L2    | Real journey     | `index.html?debug`    | None                                               | 45–90 min full voyage (estimate) | Depth: a player's real path       |
| L3    | Persona matrix   | `index.html?debug` + save fixture | None after the fixture loads         | 3–10 min each cell   | Player types × islands × devices           |
| L4    | Exploratory AI   | `index.html?debug`    | None                                               | slow                 | Confusion and surprise. Never a gate.      |

L0 checks (fast, no browser):

- The course model builds for each pack.
- Each quest step that needs a target has one, and each target has a label.
- Each puzzle's mechanic has a solver.
- Each battle wave's quiz is in a chapter file.
- Each app task and reflection belongs to a chapter that has an island.

L1 replaces the per-island configs in `island-play.mjs`. It uses shortcuts only to reach the start of a step, and
it plays the step itself (talk, interact, puzzle, card) through the real UI.

L3 starts each cell from a save fixture: a real L2 run saves `localStorage` at each island start. Do not write
fixtures by hand. Make them again when the pack `version` or `lock.json` changes.

L4 sends a screenshot, the visible text and the list of allowed actions to Decision 1.1, with the goal "learn and
finish this island as a new player". It records what the model does and what it says ("I can't find where to go").
It reads `AI_DECISION_ENDPOINT`, `AI_DECISION_KEY` and `AI_DECISION_MODEL` from `.env` in `tools/` only. Each run
has a call limit (for example 500).

## 8. Scenario catalogue

The runner makes these scenarios from the course model. `<island>`, `<puzzle>` and `<plan>` come from pack data.

| Area          | Scenarios                                                                                                                       |
| ------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| Onboarding    | New Voyage with defaults; name entry edge cases (empty, 40 characters, emoji, spaces only); skip the opening; reduced-motion opening; reload during the opening; Continue after the opening. |
| Island chapter | `<island>` golden path; wrong answers first; NPCs in wrong order; reload after each quest step change; quit to the title and Continue part way. |
| Puzzles       | `<puzzle>` solve, wrong first, abandon and return, reload part way. Puzzles with no quest: find and play them.                   |
| Cards         | App task: "I did it", Later, then come back from the Later list; reflection; seal; the course certificate; the "where you left off" card. |
| Battles       | `<plan>` win; break off two times, then Calm seas is offered (BATTLES.md §4.6); the kraken (each battle with a `kraken` part); skip; reload during a battle; gamepad only. |
| Sailing and travel | Sail with the helm to the next island; chart travel; try a locked island (gate message); leave an island and come back (residency). |
| Wayfinding    | The compass reaches every target in the pack; Unstuck from known hard places.                                                    |
| Collectibles  | All chests, bottles and starfish. The counts agree with the island data.                                                        |
| Settings      | Reduced motion, subtitle size, audio at zero, subtitles off.                                                                    |
| Multiple courses | Change course and come back; saves stay apart (`kraken-isles.<course>.save.v1`); an unlisted course through `?courses=all`.   |
| Robustness    | Tab hidden for 60 s during a dialogue; window resize with a card open; network off after load (no softlock); pause and resume during a script. |
| Input parity  | Keyboard only through Anchorage; gamepad only through Anchorage and one battle; touch on every card type.                       |

For `copilot-app`, the full set is about 300 cells for one backend. Nightly runs select a rotating pairwise sample
(section 10).

## 9. Personas

A persona is a data file: weights and settings, plus a seed. Examples of settings: reading speed, wrong-answer
rate, skip rate, detour rate, reload rate, input device.

| Persona               | What it does                                                                                     | What it finds                                              |
| --------------------- | ------------------------------------------------------------------------------------------------ | ---------------------------------------------------------- |
| First-timer           | Follows the tracker and compass. Reads every line. Uses default settings.                        | Gaps in onboarding, unclear next steps, long gaps with no guidance. |
| Struggling learner    | Gives 1–2 wrong answers first. Asks Wingman for hints. Opens the Logbook. Puts app tasks off with Later. | Hint quality, wrong-answer feedback, return from Later. |
| Explorer              | Goes off the route. Talks to every NPC in any order. Tries locked islands. Walks into water and cliffs. Interacts two times. | Gate messages, softlocks, holes in collisions, beats out of order. |
| Speedrunner           | Skips every line. Presses E, Space and Esc fast. Skips battles and arrivals.                     | Triggers that run two times, skipped state, race conditions. |
| Distracted or returning | Pauses. Hides the tab. Reloads during dialogue, puzzles and battles. Continues on a later day. Quits to the title and comes back. | Save and restore, the resume card. |
| Accessibility         | Keyboard only, gamepad only, reduced motion, large subtitles, audio off.                         | Input parity, focus order, 44 px targets, motion settings. |
| Completionist         | Gets all chests, bottles, starfish, signs, Logbook pages and Market items.                       | Counts, reachability. |
| Battle player         | Wins. Loses two times on purpose. Fights the kraken. Skips.                                      | Battle rules, a quiz for each wave. |
| Low-end player        | Lite tier, WebGL2, 1280×720, CPU throttle.                                                       | Tier paths, layout, hitches on Lite. |
| Course switcher       | Plays course A, changes to course B, then back.                                                  | Saves that mix or are lost. |

## 10. Oracles

| Oracle         | Check                                                                                                                                     | Result if bad |
| -------------- | ----------------------------------------------------------------------------------------------------------------------------------------- | ------------- |
| Progress       | Each step moves on. Each island's last quest finishes. The seal and reflection come.                                                      | Fail          |
| Softlock watchdog | No progress event in the time for the goal (walk 90 s, dialogue 30 s, puzzle 120 s). Writes a screenshot, the state and the last 50 trace lines. | Fail |
| Guidance       | The tracker text contains the target label from the pack. The compass target ids are in `targets[step].ids`. The chart label for the target contains the target label (the Nell case). | Fail |
| Reach          | The walker gets in reach of every target by the compass route (L2).                                                                       | Fail          |
| Text           | No raw ids on screen (quest ids such as `Q0.2`, script keys such as `nell.papers`, `undefined`, `null`, `{`). No empty captions.         | Fail          |
| Copy style     | Visible text without contractions ("do not", "you will").                                                                                 | Warning       |
| Voice          | If `voice` is true, each voiced caption's voice starts in 4 s (`VOICE_WAIT`). If `voice` is false, no voice request.                       | Fail          |
| Saves          | After a reload, quest steps, puzzles, chests, bottles and starfish are the same. Continue goes to the same island. Each course has its own save key. | Fail |
| Errors         | No console errors, page errors, WebGPU validation errors or failed requests (except a known list).                                        | Fail          |
| Hitches        | `__isles.hitches()` is empty after warm-up. `stalls()` goes in the report only.                                                           | Fail / report |
| Residency      | An island that you left is freed after its grace time, and never during a battle, script or puzzle (`debug.residency()`).                 | Fail          |
| Layout and access | An open card is on the screen and clear of the HUD (the `cardtest` logic). Targets are 44 px or more. Focus shows with keyboard only. Reduced motion stops camera shake and flyovers. | Fail |
| Coverage       | Each quest step, puzzle, card, battle wave and mechanic was played by at least one cell. The report lists what was not. P1 does steps, puzzles and mechanics (`lib/coverage.ts`); cards and battle waves come with P2. | Fail (listed courses) / report (unlisted) |
| Experience     | Time for each quest, wrong answers for each puzzle, hints used, distance walked for each step, time with no guidance. A step that takes 3 times the median is marked. | Report |

**The hitch probe.** A hitch fail names its cause. Before the page loads, `lib/game.ts` wraps `onBeforeRender` and
`onAfterRender` on `Object3D.prototype`. three builds a shader and counts a geometry inside an object's draw, so
growth between the two calls belongs to that object. The report gives each cause the run's step, the object's path
(its name and its named parents), its material and a `why`:

- `hidden at warm-up`: the geometry was in the scene when the probe started, so the warm did not draw it. Show it
  to the warm with `userData.prewarm`. `revealPrewarm` holds it visible for the whole warm, even if its owner's
  update hides it each frame.
- `built in play`: the geometry was made after the warm. Reuse one buffer, or warm it when it is added.
- Empty: the growth came between draws (a compile, or a pass that is not an object's draw). Growth after a
  frame's last draw is named by the next draw within half a second.

Each line also says where it landed: the captain's island, mode and place, and the step the run was on (a watch in
the page reads the hitch list as it grows). `--battles` checks the hitch guard after each battle, like an island.

## 11. Run tiers and matrix

Dimensions: course × island × persona × backend (WebGPU, WebGL2) × tier (Lite, Low, Medium, High) × viewport
(1280×720, 1920×1080, 844×390 for UI) × input (keyboard and mouse, keyboard only, gamepad, touch UI).

The full product has thousands of cells. The suite uses pairwise selection: each pair of values occurs in at least
one cell. The nightly seed changes, so the sample turns over each night.

| Tier      | Where                                               | What                                                                                                          | Time       | Gate |
| --------- | --------------------------------------------------- | ------------------------------------------------------------------------------------------------------------- | ---------- | ---- |
| PR        | GitHub-hosted CI (SwiftShader, WebGL2, Lite, 800×450) | L0; L1 Anchorage golden path for each listed course; one battle skip; one reload test.                       | ≤ 12 min   | Yes  |
| Nightly   | A GPU Mac (launchd on this Mac, or a self-hosted runner) | L1 all islands, all courses, both backends; L2 first-timer full voyage; L3 pairwise sample of about 40 cells. | 3–5 h (estimate) | Report |
| Release   | On demand                                           | Full L3; L4 on each island.                                                                                   | 1 day      | Report |
| Local     | Your machine                                        | Any cell: `npm run playtest -- --course=copilot-app --island=keelhaven --persona=explorer --layer=2 --seed=42 --headed` | minutes | not applicable |

GitHub-hosted runners have no GPU. Real WebGPU runs need the Mac.

A built topic package (docs/adding-a-course.md) plays the same way. Serve it with
`npm run topic -- preview <folder>`, then run `npm run playtest -- --package=<folder>`. The runner reads the
package's files, loads the game with `?package=/__lesson/` (`--package-url=` changes the path) and gives a later
island the seals of the islands before it. To test the passages and earned progress instead, add
`--journey=all`. The journey starts a new voyage at the package's dedicated title, checks its
course ID and version, walks and sails the route without fixtures, and checks the final seals.
`--journey=N` stops after N islands; bare `--journey` plays up to two. Missing coverage fails
a package journey. `--gamepad` still needs the bundled course picker.

For a package, `--journey=all --layer=1` starts on the play page and takes movement shortcuts.
Unlike separate island runs, it keeps one save and grants no quests or seals. Each island must
unlock the next. Use this for course edits, not for navigation, the title or the opening.

Journey players use the course's answers. A passing journey shows that the game can be finished,
not that a beginner can learn the subject. Run the [separate assessment](../adding-a-course.md#evaluate-a-course)
to compare fresh learners before and after the lessons on independent problems. Test optional Explorers separately.

## 12. Game-side changes (small, debug only)

All of these are read-only or attributes. None changes gameplay. They are available only in dev builds or with
`?debug`, like `window.__flow`. A test makes sure that a production page without `?debug` has none of them.

1. **Event log:** a ring buffer of game events with times: quest step, card open and close, puzzle open, solve and
   close, battle start, wave and end, save written, island load and free, dialogue line, voice start.
2. `debug.compass()`: the current target ids and label, the next waypoint and the route length.
3. `debug.quests()`: quest id → step (if `state()` does not give it already).
4. `debug.targets()`: interactable ids near the player, with positions and "in reach".
5. `data-choice` (or `data-id`) on every option button in puzzles, quizzes and cards. `SeaChoice.tsx` and
   `ChannelRouting.tsx` have `data-choice` now. Add it to the other puzzle UIs.
6. For the L2 walker and helm (P2): `debug.compass().leg` (the gold marker's next waypoint), `debug.route(x, y, z)`
   (the next waypoint on foot to any spot, by the compass's walking routes), `debug.seaRoute(x, z)` (the same at sea)
   and a `label` on each of `debug.near()`'s interactions (so the walker can find a lift or a stair's prompt).

## 13. Course neutrality

- Runner code never names a course, quest, NPC or island id. Extend the scan in `src/course/neutral.test.ts` to
  `tools/playtest/`.
- `tools/playtest/courses/<id>.json` holds test-only notes for a course if they are necessary (for example, known
  parts that are not finished). Course words stay in the pack.
- Steps to add a course to the suite: `content:check` passes → L0 passes → L1 runs → L2 makes fixtures → add the
  course to `matrix/*.json`. Update `docs/adding-a-course.md` §5 and the "Proving behaviour is identical" part of
  `docs/specs/COURSE-PACKS.md`.
- `copilot-cli` is not finished (one island, five puzzles with no quest). For an unlisted course, the coverage
  oracle reports what it cannot reach. It does not fail.
- A course is listed for coverage when its `tools/playtest/courses/<id>.json` has `"gateCoverage": true`. Then
  each gap is a fail in the run's `coverage` case.

### 13.1 How coverage counts

The oracle counts the cases of one run, all personas together (not the runner's own cases). It writes
`coverage` to `summary.json` and prints `steps a/b · puzzles a/b · mechanics a/b`.

- **Steps:** each step of the run's islands' quests. A step counts when the step loop reached it, or when the
  session's event log set it (a script sets steps that the step loop does not see). Steps of optional quests
  count only when a persona in the run plays optional quests (first-timer, explorer).
- **Puzzles:** a solver played it, or the case saw it played another way:
  - A ceremony (a script cue with no puzzle object) counts when the event log shows its quest at `done`.
  - A quest-less puzzle with a `solved` debug hook (a rounds card played inside a talk, like Rook's
    dispatch board) counts when the hook returns true.
  - A quest-less `match` puzzle counts when the route solver plays the round that holds it.
  - A quest-less overlay in a talk (a hoist) counts the first time it acts.
- **Mechanics:** the distinct mechanics of the counted puzzles.
- The event log is a ring of 200 events. If a case drains it too late, the case notes how many events it lost.

## 14. Migration of the tools that exist now

- Keep the tools that exist now until the suite does all their checks. Then make each one a thin wrapper or
  remove it.
- `island-play.mjs` and the island scripts → L1 from the course model. Remove the hardcoded ids.
- `usertest.mjs` → the L2 first-timer onboarding scenario.
- `battletest.mjs` → the battle driver and battle scenarios. Keep the tool for battle measurement.
- `files/simulate-voyages.mjs` (scratch) → personas.
- `cardtest.mjs` stays for layout at many views. Its check becomes an oracle.
- `tests/e2e/courses.spec.ts` stays as the e2e smoke test.

## 15. Phases

| Phase | Work                                                                                                   | Accept when                                                                                                   | Size |
| ----- | ------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------- | ---- |
| P0    | Runner CLI, course model, event log hook, probes, run folder, watchdog, error and hitch oracles, L0 checks. | L1 Anchorage golden path passes for `copilot-app` and `copilot-cli` from pack data. The neutral scan passes. The same seed two times gives the same actions. | L |
| P1    | L1 for all islands. Nine solvers with all four modes.                                                  | All 8 islands pass. All 31 puzzles are played. The old island scripts' checks pass in the suite. Coverage is 100 % of `copilot-app` steps. | L |
| P2    | Real driver: walker, helm and chart, dialogue, cards, battles, gamepad.                               | A first-timer goes from the title through Anchorage, the first battle and Port Meridian with no shortcuts. The compass reaches all 137 targets. Battle win, break-off with Calm seas, kraken and skip pass. | L |
| P3    | Personas, save fixtures, reload after each step, pairwise matrix.                                      | All ten personas run. Reload after each step change passes on each island. The nightly set finishes in under 5 h. | M |
| P4    | Reports, review page, trends, CI wiring.                                                               | The PR job is green in ≤ 12 min. Comments on the review page save to a file. A failed cell runs again once from its seed. | M |
| P5    | L4 with Decision 1.1.                                                                                  | One run for each island stays in its call limit and gives findings with screenshots. The key stays in `tools/`. `check:secrets` passes. | M |
| P6    | Documents: `docs/specs/PLAYTESTS.md`, `docs/adding-a-course.md` §5, the command list in the instructions. | A new contributor can run any cell from the documents.                                                    | S |

## 16. Reports

- Run folder: `playtest-results/<date-time>/` (add to `.gitignore`).
- Each run: `summary.json`, `junit.xml` (CI), `graph.json`, and for each cell: `trace.jsonl` (time, action, input,
  state digest, events), screenshots at each step change and on failure, `console.log`, and a video (nightly).
- Review page: `npm run playtest:review` opens a page with each cell's timeline, screenshots and video. You add
  comments at a time. The page saves them to `comments.json`, and an agent reads the file to fix each comment.
- Flakes: a failed cell runs again once with the same seed. If it passes, it is marked flaky and is still in the
  report. `known-issues.json` can mute a known failure with an issue link and an end date.
- Trends: nightly runs add a line to `history.jsonl`: pass rate, time for each island, hitch counts, and where the
  walker got stuck (a map of stuck places for each island, which is also useful level-design data).

### 16.1 Unscripted explorer (`npm run explore`)

The playtest suite knows each puzzle's answers, so it proves an island can be finished. The explorer
(`tools/explorer.mjs`) does not. It shows where a first-time player hesitates. It is optional and is not a CI gate.

- **How it plays:** a few times a second it reads only what a player can see (the tracker's task, the compass, the
  prompt, an open talk, question or card and its buttons, what is near). It asks a decision model
  (`tools/lib/decision.mjs`, a Microsoft Foundry Microsoft-Decision-1 deployment) for the next move, then presses real
  keys and clicks. It never reads the pack's answers, never teleports, and never calls the debug hooks that move a
  quest on. Before play it marks the earlier islands done and puts the ship at the island's quay, as the scripted runs
  do.
- **What it reports:** stuck moments (walking into something, standing about, walking without getting nearer, a move
  the model was unsure of, a wrong answer), each with a still image (`tools/lib/explorer-trail.mjs`).
- **Prerequisites:** a dev server with HMR off (`npx vite --config tools/vite.nohmr.config.mjs`), and
  `AI_DECISION_ENDPOINT`, `AI_DECISION_KEY` and `AI_DECISION_MODEL` in the environment, the project's `.env`
  (git-ignored) or `~/.env`, read in that order. The key is sent only in the
  `api-key` header and is never logged.
- **Run:** `npm run explore -- --island=tidewheel --minutes=10 [--max-decisions=180] [--mode=human|accelerated|completion] [--base=http://localhost:5301] [--watch] [--tier=high]
  [--webgl] [--out=tmp/explorer/<island>]`.
  The optional decision limit counts successful model choices, not local actions or retries. The first
  limit reached ends the run. Human and accelerated runs have no default decision limit.
- **Human simulation** (default): the explorer pauses to read cards and asks the model when to advance
  dialogue and how to walk. Use this mode to study hesitation. It observes about every 300 ms.
- **Accelerated:** `npm run explore -- --island=anchorage --mode=accelerated --minutes=2`.
  The explorer records captions and advances them with E, follows the compass, stows pages, takes
  **Later** for external work and skips artificial reading delays. The game can still hold a line
  before a question. Progress towards the marker resets the hint timer. The explorer keeps walking
  locally when a hint is available. The model chooses answers, detours and ambiguous actions. The explorer remembers
  rejected answers across hints and avoids repeating the same prompt without progress. It observes
  about every 120 ms. `--tick=<ms>` overrides either interval. This mode does not measure learner pace.
  If the model request fails after the client's retries, the run saves a report and exits with an error.
- **Completion:** `npm run explore -- --island=meridian --mode=completion --tier=high`.
  This is an assisted playthrough, not a first-time learner test. It uses accelerated controls and
  stops after 90 seconds without new progress, 30 minutes in total or 900 model decisions. `--minutes`
  and `--max-decisions` override the two totals. A new task step, a new conversation or station, or a
  shorter distance to a marker counts as progress. Reopening a familiar panel does not reset the timer.
  An incomplete run exits with an error after writing its report. The score counts required tasks only.
  The explorer can request Wingman's help (including a crate push or the crew sailing to a buoy)
  and use the game's Unstuck prompt. The webpage reports these separately. The text-only explorer
  cannot read the painted crate labels. After a failed approach, it can use Wingman's step-by-step
  help for the entire yard. It plans Gate Board turns from visible tile, gate and wheel labels, and
  clicks each tile in the game. It can advance timed demonstrations and defer optional external work.
- **Puzzle controls:** all modes can use controls beyond the first 12. Accelerated and completion
  runs use the quiz's visible per-row feedback to correct selections and avoid submitting rejected
  orders. They do not read the answer key. Keep `--mode=accelerated --minutes=6 --max-decisions=180`
  for the short benchmark. Do not compare that score directly with completion runs.
- **Output:** `tmp/explorer/<island>/` (human), `tmp/explorer/<island>-accelerated/` or `tmp/explorer/<island>-completion/`:
  `report.html`, `summary.md`, `report.json`, `trail.jsonl` and `stills/`. Each run replaces its output directory.
  Use distinct `--out` paths to keep multiple runs. The report separates model decisions from local
  moves. Each trail row has a `source` (`model` or `local`); local moves have no probability.
- **Cost and repeatability:** each run makes many model calls, and two runs can differ. Use it to find where players get
  lost, then fix the island and confirm with `npm run playtest`.
- **Tests:** `src/dev/explorer.test.ts` covers the model client (with a mocked fetch) and the trail's steering, stuck
  watch, episodes and summary.

### 16.2 Explorer webpage

Open `report.html` directly in a browser. Each run creates this standalone page. To rebuild it or
compare studies, run these commands from the repository root. Rendering saved results makes no model calls.

```bash
npm run explore:report -- --runs=tmp/explorer/anchorage-accelerated
npm run explore:report -- --runs=tmp/study/after --before=tmp/study/before
```

Each input is a single run or a folder with one subfolder per run. Keep pilots outside the study folders.
For example, save two runs per island with `--out=tmp/study/after/anchorage-1`, then `--out=tmp/study/after/anchorage-2`,
and repeat for the other islands. Use the same naming order in both studies. The command writes
`report.html` in `--runs`. It compares matching islands, run counts, modes, recorded limits and required
task IDs. Each run needs `report.json` and `trail.jsonl`. The page embeds the final `stills/end.png` if present.

The first box counts required task attempts across runs. A task that was active but incomplete is
different from a task the explorer never reached. The page also counts distinct tasks completed at
least once. The cost estimate uses recorded input tokens and the linked Microsoft Decision Global
Standard list price, not the number of calls or your Azure bill.

To include selected screenshots and commentary, add `--highlights=review.json`. Image paths are
relative to that JSON file. Use only local screenshots that are safe to share.

```json
{
  "notes": "Both studies used the same time limit.",
  "pairs": [{
    "title": "The harbour route",
    "caption": "The captain reached the stage on the second route.",
    "before": { "file": "before/meridian-1/stills/end.png", "label": "Before" },
    "after": { "file": "after/meridian-1/stills/end.png", "label": "After" }
  }]
}
```

## 17. Risks

| Risk                                            | Mitigation                                                                                   |
| ----------------------------------------------- | -------------------------------------------------------------------------------------------- |
| Timing makes tests flaky.                       | Wait for events, not clocks. Run a failure again once from its seed. Track flakes.           |
| Real walking is slow.                           | L1 for breadth, L2 for depth, save fixtures, `--pace=fast`.                                  |
| Hooks change game behaviour.                    | Hooks are read-only and debug-only. A test makes sure production has none.                  |
| Content changes break tests.                    | Scenarios come from data. Fixtures are made again when the pack changes.                     |
| SwiftShader on CI is slow.                      | A small PR set on Lite. The full set runs on the Mac.                                         |
| A scripted pass is not the same as fun.         | Real playtest sessions, L4 notes and experience metrics.                                     |
| AI runs cost money and are not repeatable.      | L4 is never a gate. It has a call limit. It saves its screenshots and choices.               |
| Perf tools and playtests share the GPU.         | Do not run them at the same time. The suite does not gate on performance.                    |

## 18. Decisions

| Decision          | Choice                                                                    |
| ----------------- | ------------------------------------------------------------------------- |
| Plan location     | This file, `docs/specs/PLAYTESTS.md`.                                      |
| Nightly host      | To be decided before P4 (launchd on a Mac, or a self-hosted Mac runner). |
| Nightly failures  | Report only. The run does not open GitHub issues.                         |
| PR gate time      | ≤ 12 min (proposed).                                                       |
| L4 frequency      | To be decided before P5.                                                   |
| First step        | P0 and P1, then a check-in.                                                |

For `--journey`, the runner enables `?courses=all` when the requested pack is unlisted and checks
the selected course before setting sail. `--journey=8` requests all eight app islands. The CLI
preview has one playable island; use `--course=copilot-cli --journey=1`.

## First-time learner pilot

Invite five beginners to play individually. Get consent before taking notes. Use a fresh browser
profile and a practice repository. Do not record names, accounts, repository details or sign-in
screens. Let each person decide when to stop. Do not demonstrate the controls.

1. Start at New Voyage. Note the time to the first action the player identifies as a success.
2. Ask the player to do one practical task. Observe how they switch to the real tool, check the
   result and return. Record where they pause, skip text or need help. Do not count a tick as proof.
3. Ask them to stop partway through the next task. On their return, observe whether they can
   find the first unfinished step without a hint from the observer.
4. After a Seal, ask what changed in the world and what they did to cause it. Do not suggest examples.
5. The next day, ask them to apply one concept to a different task without reading the guide.
   Note what they remember and whether they choose to play again.

Report counts out of five, observed obstacles and direct comments separately. Keep scripted
playtest results separate. Prioritize a blocker even if only one person encounters it.

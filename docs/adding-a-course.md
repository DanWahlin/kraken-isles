# Adding a course

## Create a portable course

Use this workflow for a subject such as trigonometry. You do not need a GitHub repository for the
lesson source, an entry in the game catalog, or a new game build for each course. Run the commands
from the game repository root with its dependencies installed. Run `npm run bake` before the first
local preview in a new checkout.

### Use the Course Studio

The Course Studio runs locally. You can plan, write, review and play a course without a terminal
after you start the server. You do not need an AI service for manual editing or the example.

```bash
npm run topic -- studio              # workspace tmp/studio, http://127.0.0.1:5310/
npm run topic -- studio my-course --port=5320
```

Select **Continue editing** for a saved project. To create a separate project, choose **Start with
an idea**, **Trigonometry at Sea** (a complete editable copy) or **Build It Yourself** → **Start from scratch**.

1. **Course.** Describe the subject and audience. The course card updates as you type. Use the
   information buttons for examples. **Advanced settings** contains the ID, version, language and rights.
2. **Islands.** Choose an island from the gallery. Each island is one chapter. Add a learning
   objective for each skill, select an instructor and decide how the player practices. Each
   objective has its own practice question and a separate final question (the Trial).
   Use the route list or the mobile selector to change islands. **Island options** lets you copy goals
   to an unused island. Choose new locations and puzzles there.
3. **Draft.** Select **Write lessons myself** or **Generate lessons**. Review a suggestion before
   you apply it. If the plan changes later, **Update existing lessons** keeps compatible work
   and creates blank questions where needed. Alternatively, generate a new draft.
4. **Review.** Edit one island at a time. Add at least five lesson pages and a glossary entry,
   edit dialogue and choose the supporting page for each objective. Edit the practice and Trial
   answers and feedback. **Player preview** lets you try the questions and diagrams without a build.
5. **Build & Play.** Confirm the current content and rights, then select **Build course**.
   Choose **Start preview** for the version you want, then **Play this course**. The game uses
   `http://127.0.0.1:5311/`. Building does not publish anything.

The Studio saves changes after a short pause. Wait for **Saved** before closing the tab.
**Undo** reverses recent edits. Under **Project options** (•••), duplicate a course, restore
one of the last 50 saves or import/export JSON. If another tab changed the project, download
your edits or save a separate copy before reloading.

Existing courses stay at the workspace root. New courses live in `projects/<project-id>/`.
Each course keeps `brief.json`, `draft.json`, `draft.previous.json`, `draft.approved.json`,
earlier saves in `history/` and built versions in `packages/`. Back up this folder separately.

#### Start with an idea (optional)

1. Select **AI settings** (the gear on a small screen). Enter an OpenAI-compatible API base URL
   (for example, `https://api.openai.com/v1`) or a full `/chat/completions` URL, the API key
   and the model ID. Use HTTPS except for a local server on the loopback address. Select **Save settings**.
2. In **Start with an idea**, describe the topic, audience and objectives. Select **Generate course plan**.
   The local server sends the idea and the course format and island guide to the selected provider.
   It uses Bearer authentication. The provider can charge for the request. This initial step does not
   send an existing course.
3. Check the route, instructors, puzzles, copyright and license. Select **Use suggestion** to create
   a project. You can edit every field before you generate lessons.

Optional AI actions in an existing project send the plan to the provider. On **Islands**, ask
for an improved objective, an activity, a difficulty adjustment or another island. On **Draft**,
check for gaps or generate lessons. On **Review**, regenerate one island from its plan.
Generation uses your configured model or the signed-in Copilot CLI. Check generated material for
accuracy. A suggestion does not replace your work until you accept it.

With **Remember on this device** selected, the browser stores only the endpoint and model ID in
`localStorage`. The local Studio server stores the key for that endpoint in macOS Keychain,
Windows Credential Manager or Linux Secret Service (for example, GNOME Keyring). Use the same
browser profile, Studio URL and workspace to reconnect after a restart. A different endpoint
requires a new key. You can change the model without entering the key again.

All tabs on the same server share the active connection. Select **Clear settings** to remove
the stored key and browser preferences. For session-only use, clear **Remember on this device**
before saving. This also works on systems without a persistent credential store, such as headless
Linux. You can edit courses without a key.

Limits:

- To use Copilot CLI (`copilot`), install it and sign in first.
- Speech needs `ffmpeg`, `ffprobe`, Rhubarb and access to the configured voices. Without speech, the course shows captions.
- The studio only answers pages on this computer (`127.0.0.1`). Each start makes a new session
  token, so reload the page after you restart the studio.
- It builds and plays a package. To publish one, follow [Build, preview and publish](#build-preview-and-publish).

### Plan the route and draft the lessons

Start with [Trigonometry at Sea](../examples/trigonometry/topic.json). This is a complete editable
draft. To start a different course, copy its `brief` object into a new JSON file. `prompt` and `draft`
accept either a brief or a full draft. They use **only the brief**, not previous lesson edits.

```bash
npm run topic -- map
npm run topic -- prompt examples/trigonometry/topic.json
npm run topic -- draft examples/trigonometry/topic.json draft.json
```

`map` lists the eight islands, instructors (`npc` IDs), 31 native puzzle sites, their mechanics,
playable `stations` and treasure locations. Use `brief.route` to select the islands and their order. Each island can appear
once. The first island opens immediately. Its Seal opens the next one. You can omit Anchorage.

The title screen shows `brief.title` on a ribbon under "KRAKEN ISLES" and on a long pennant that flies
from the ship's main mast. A long title gets smaller letters on the pennant, so keep it short (about 24
characters or fewer reads best). `brief.tagline` is a short line under the
title on the course list, for example "Measure a light you cannot reach."

Add an optional `brief.why`: one or two sentences on why the topic matters. The game introduces the
course in three places. The course card shows `why` and the first three goal objectives as "You'll learn
to". The title's **About this course** screen shows `why`, the first six objectives and `audience`. In Juno's cabin briefing, the
`why` follows your `briefing` line, and then a line that names the islands on the route. Don't repeat
`why` or the route in your `briefing`. Write each `objective` as a verb phrase ("Calculate the height
of a beacon above level ground."), because it reads after "You'll learn to".

Each goal needs a unique `id`, a measurable `objective`, an `npc` on that island and a practice
`activity`. Add `guidance` to specify examples, depth or misconceptions for the AI. An optional
`site` must match the instructor in `map`. A `site` alone gives a conversation its setting. Add a
`puzzle` to use a physical station. These challenges do not run the original course's scripts,
repository checks, software setup, markets or passage battles.

`prompt` prints the AI instructions without calling a model. `draft` sends the brief and the selected
island guide to the signed-in GitHub Copilot CLI. This can consume usage credits. It writes a new
file, never replaces an existing one, and does not generate speech. You can skip both commands and
edit the example directly. Use only material you have permission to publish.

### Assign a playable station

Choose a row from `stations` in the island guide. The 16 stations include the two lighthouse sites
and 14 existing puzzle sites. Each station lists the instructor, the compatible mechanics and the
effect. Other `sites` are conversation settings only. Use each physical station at most once.
For example, add this goal to Tidewheel's `goals`:

```json
{
  "id": "height",
  "objective": "Calculate a beacon height from an angle and a horizontal distance.",
  "npc": "ansel",
  "site": "the-lever",
  "activity": "numeric",
  "puzzle": {
    "mechanic": "measurement",
    "difficulty": "standard",
    "rule": "height-from-elevation",
    "variants": [{ "distance": 30, "angle": 35, "reference": 2 }]
  }
}
```

After Ansel's lesson, the compass directs the player to the great lever. A correct calculation
starts the wheel works. An incorrect answer leaves the task open. The player returns to Ansel
to continue. Only a passed Trial awards the island Seal.

| `mechanic` | Practice `activity` | Interaction |
| --- | --- | --- |
| `choice` | `mc` or `scenario` | Choose one response. |
| `classify` | `multi` | Select every item that belongs in a group. |
| `sequence` | `ordering` | Put steps in the correct order. |
| `match` | `matching` | Pair the related items. |
| `measurement` | `numeric` | Calculate a height or cable length. |
| `dial` | `mc` | Turn a physical control, then confirm its position. |

Use `guided` to display the first hint immediately, `standard` for hints on request or after misses,
or `expert` to omit station hints and the measurement diagram. Provide text equivalents for figures.
All three use the same grading rules. A Trial is a separate question, not another station.

For a measurement, give the practice question a `figure`, `unit: "m"`, `decimals`, `tolerance` and
the rounded answer for the first reading. `height-from-elevation` calculates horizontal distance
times the tangent of the angle plus eye height. `cable-length` calculates the hypotenuse from the
same distance and angle. The eye height is not part of the cable. The readings model a survey, not
the dimensions of a mesh. Use distances up to 100,000 m and angles from 1° to 89°. Add up to 15
alternative readings in `variants`. An omitted `reference` inherits the figure's eye height.
The game selects a reading per voyage, saves it and keeps it on retries and reloads. If a package
update removes the saved reading, the game selects a new one. Do not write a reading's distance,
angle or eye height in the prompt, hints, alt text or feedback. When a measurement has `variants`,
the content checks reject these numbers.

For a dial, use the exact `positions` IDs in the listed order. Each station's `stops` field says what
its positions are, and an optional `finish` field gives the only position that completes the
station (`src/course/challenges.ts`). On Tidewheel, the clock turns from 8 through 12. On Sunspire,
the beam can point at six landmarks and must finish on `spire`. Use plain labels that match the
physical stops. A course cannot supply JavaScript, a new formula,
a camera position or a new world effect. These require a game adapter.

### Review and edit

```bash
npm run topic -- review examples/trigonometry/topic.json review.html
```

Open `review.html` locally. Select each island and check the lesson against its objectives. Edit the lesson text,
spoken lines, questions, hints and answer keys. Select **Download edited draft**. This saves a new
JSON file, not changes to the original. To change the route, edit the JSON. Run `review` on that file
again. Omit the HTML filename for a terminal review.

Each island needs at least five sections for its notice board, a glossary and one task per objective
in the planned order. `section` is a one-based reference. Each task includes dialogue, a practice
question and a different Trial question. The tool checks the assignments, question structure and
answer references. **Verify the facts, calculations, citations and difficulty yourself.** The generated
section hashes identify the source text, not its accuracy.

| Activity | Required answer data |
| --- | --- |
| `mc`, `scenario` | `options` with IDs and text, `answer` ID. A scenario adds `situation`. |
| `multi` | `options` and `answers` (IDs) |
| `matching`, `ordering` | `pairs` of left and right options, or `items` in correct order |
| `numeric` | Numeric `answer`, absolute `tolerance`, exact `decimals` (0–6) and fixed `unit` |

Use `[[math:tan θ|tangent of theta]]` for readable notation with a spoken equivalent. This is not
a formula evaluator. For an interactive sight, add `figure` to a section or a question. Supply
`alt`, `distance` in metres and `angle` in degrees between 0 and 90. Optionally set `station` to the
second horizontal distance and `reference` to the instrument height in metres. Only lesson pages
display the calculated rise and height.

### Build, preview and publish

Copy the `--approve` value from `review` for the exact draft you approved. Any content edit changes
the value. Replace `HASH` below. Choose a new output folder for each build.

```bash
npm run topic -- review examples/trigonometry/topic.json
npm run topic -- build examples/trigonometry/topic.json tmp/beacons --approve=HASH
npm run topic -- preview tmp/beacons
```

The preview prints two URLs. The first shows the course list with the built-in courses and your
package. The second opens only your package. Both use the same saves. Press Ctrl+C to stop the preview. By default the build makes timed captions.
For speech, first configure the [voice tools](voices.md), FFmpeg, Rhubarb and the cast's speech
providers. Add `--speech` to `build` only after approval. This can use paid Azure Speech and
ElevenLabs services. It uses the existing character cast and audio cache, creates WebM and M4A
audio, word timings and mouth cues, and checks the manifest. Failures stop the build before it
installs the output folder.

Publish the **contents** of the output folder on a static HTTPS host. All files are public, including
`topic.json` with the brief, guidance and answer keys. Do not put credentials or private notes in it.
`course.json` loads at the title, `core.json` with the voyage, and `parts/` as lessons open.
`course/` holds the source documents and `voice/` holds captions and audio. For a different host,
allow cross-origin GET requests from the game origin on all these files. Use the final folder URL,
without redirects, credentials, query parameters or fragments. For example:

```text
https://game.example/isles/?package=https%3A%2F%2Fschool.example%2Fbeacons%2F
```

This link opens only your course. To show the course in the game's course list, next to the
built-in courses, the game's site owner adds the folder URL to the site's `catalog.json`:

```json
{ "packages": [{ "url": "https://school.example/beacons/" }] }
```

A relative URL resolves against `catalog.json`. The list can hold 16 packages. If a package does not
load, the list leaves it out and the other courses still show.

A player can also add your course without the site owner. On the course list (the first screen on a
first visit, or **Change course** or **Add a course** on the title), the player pastes the folder URL
into **Add a course**. The browser keeps only the URL, so your host must allow cross-origin GET
requests from the game's origin. **Remove** takes the course off that player's list, but keeps its
saves. Each course with a saved voyage gets
its own **Continue voyage** button in the list. Package saves use the folder URL,
course ID and version. Keep these stable for compatible edits. Increase `version` when you reorder
tasks or change the route so existing progress does not apply to different lessons.

## Build a course into the game

The game is the same for every course. A **course pack** (`courses/<id>/`) holds everything a course
says: its chapters, quests, NPC lines, quizzes, puzzle content, signs and voice lines
([COURSE-PACKS.md](specs/COURSE-PACKS.md), [content-data.md](content-data.md)). This page is the
shortest path to a new one. `courses/copilot-cli/` is the small example to copy: one island
(Anchorage Cay), one chapter, captions only.

## 1. Check the license

Only use a course whose license lets you copy and adapt it (both courses today are MIT © GitHub). Add its
notice to `THIRD_PARTY_NOTICES.md` and a row for its snapshot to `ASSETS.md`.

## 2. Make the pack

```bash
cp -R courses/copilot-cli courses/<id>
rm -rf courses/<id>/public courses/<id>/lock.json
```

Then edit, in `courses/<id>/`:

- **`course.json`**: `id` (the folder's name), `title`, `tagline`, `description`, `language`;
  `source` (`kind: "github"` with `repo` and `ref`, or `kind: "bundled"` without them; both need
  `license`, `copyright`, and every chapter folder with its `short` name and title);
  `"voyage": "route"` to open the islands in order, each on the previous island's Seal (every topic
  package has it; the source kind doesn't change how islands open);
  `islands` (each island you use, its chapter, chart label, minutes, topics and
  arrival lines); `"voice": false` for captions only; `hooks` (the cabin briefing, each island's welcome
  and tips, the sailing line).
- **`chapters/<chapter>.json`**: at least a page, a quiz, a glossary term and a Trial (the Seal), and
  a chest for each chest and bottle the game places on your islands (Anchorage: `C0.1` beside Nell,
  bottles `B0.1`–`B0.4`; those ids are the game's spots, what's in them is yours).
- **`quests/anchorage.json`**: the quests (any ids you like), a script for each quest-giving NPC,
  `beats` (who says what, when), barks and the `story`: which of your quests each condition and event
  the game asks for means (`firstVisit`, `trialStarted`, `sealed`, `gangwayDown`; `landed`, `setSail`).
  The CLI pack shows the shape.
- **`puzzles/<name>.json`**: content for each Anchorage puzzle the course can teach honestly, with the
  `quest` it plays in (that quest needs the steps the puzzle sets and waits on, `PUZZLE_STEPS` in
  `src/course/puzzles.ts`, under the same names or the ones you map them to in `steps`, and every
  quest ends at `done`, which can't be renamed), or `"disabled": true` (the site stays scenery).
  Name things with your own ids; where a puzzle acts a concept out, bind each of yours to the game's
  with `"acts"` (the crane's cargo, the helms' modes…: [content-data.md](content-data.md)).
- **`labels.json`**, **`boards.json`**, **`voice/lines.json`** (every line's id, speaker and text).
- Leave out `market.json` and `models.json` unless the course teaches models, and `voice/cast.json` for a
  text-only pack.
- **Optional, for the learning systems** ([content-data.md](content-data.md), COURSE-PACKS.md §11):
  `learning.json` (the steps a learner takes in the real tool, handed off from your scripts with
  `{ "appTask": "<id>" }` on a card with **I did it** and **Later**; each chapter's learning objectives,
  quoted, with what covers them, for the Logbook's Course map; a reflection before each Seal; the
  Logbook's line for a quest whose app part isn't confirmed yet), and `course.json` → `recap` for
  Wingman's spaced recap of the quizzes a player has met. Without them the game has no app cards,
  checklist, map or recap for the course, and nothing breaks. Where a task leaves public evidence on
  GitHub (a fork, a branch, a pull request), give it a `check`: players who opt in can confirm it
  without a token.

**Teaching accuracy:** every teaching line cites its course chapter and section. Don't invent commands,
flags or UI names: use only what the course says. Player copy uses friendly contractions.

## 3. Snapshot, captions and checks

For a **bundled** source, skip `course:sync`. The source travels with the pack: put `README.md`,
`GLOSSARY.md`, `LICENSE` and each chapter's `<short>/README.md` under `public/course/`. For example,
`{ "id": "00-lesson", "short": "ch00", "title": "Tides" }` maps `00-lesson` citations to
`public/course/ch00/README.md`. Use `##` headings for board topics and glossary terms. Optional
`source.appendices` names map to `appendices/<name>.md`. Generate the lock from these documents
with `src/learn/course/lock.ts` (`chapterLock`, `glossaryLock`, `appendixLock`); use `bundled/<id>`
for the lock’s `repo`, a version for `ref` and a 40-character lowercase hex content digest for `sha`.
The game reads the packaged documents only, even if a live commit is requested.

```bash
node tools/course/sync.mjs --course=<id> --chapters=00     # snapshot + lock.json
npm run course:refs -- 00 --course=<id>                    # anchors and hashes to cite
npx tsx tools/voice/generate.ts --course <id>              # captions (text-only) or audio (voiced)
npm run content:check -- --course=<id>
npx tsx tools/course/drift.ts --course=<id> --previous=courses/<id>/lock.json --report=<dir> --out=<dir>/drift.md
```

The drift report lists bolded UI names you used that the chapter doesn't mention: fix each one.

## 4. Wire it in

- Add one line to `COURSES` in `src/course/catalog.ts` (import its `course.json`).
- Add the pack's load parts to `tools/budgets.json` ([COURSE-PACKS.md](specs/COURSE-PACKS.md) §2):
  `course-<id>` (its core chunk, ≤ 48 KB gz) and one row per chapter part,
  `{ "asset": "course-<id>-<chapter>", "maxGzipKB": 28 }`. `npm run content:check -- --course=<id>`
  shows each part's size, and fails on a part without a row. Add a row each time a chapter gets its
  `chapters/<chapter>.json` or its island its `quests/<island>.json`.
- `npm run build` writes the service worker's allow-list from every pack's `source.repo`; the weekly
  refresh picks the pack up by itself (`tools/course-pack/list.mjs`).

## 5. Test it

```bash
npm run typecheck && npm run lint && npm test
npm run build && npm run check:budgets && npm run check:secrets
npm run test:e2e                                           # tests/e2e/courses.spec.ts plays each course
```

In the dev server, `play.html?pack=<id>` opens the pack on Anchorage. Keep `"listed": false` in its
`course.json` until it's ready: players won't see it, and `?courses=all` on the title lists it for you.
Remove the flag (and add the course to `tests/e2e/courses.spec.ts`'s listed run) to ship it. Each course has its own save (`kraken-isles.<id>.save.v1`).

## What a course can't change yet

The islands, characters and puzzle mechanics are the game's, and so are the story's names (what the
game asks each island), the steps each puzzle sets and the ids its mechanic acts out. Your quest ids,
their order and steps, and every id you bind to the game's, are yours. A course that needs something the game doesn't ask for (a new story condition, a puzzle with a
new mechanic) needs code first: see "Still course-specific in code after step 5" in
[COURSE-PACKS.md](specs/COURSE-PACKS.md).

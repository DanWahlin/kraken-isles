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

#### Use your AI agent

Open this repository in your AI agent. Keep Course Studio running. Select **Use my agent** in
the library to create a course, or in the editor to work on the current activity. Describe the
task, select **Copy prompt for my agent**, and paste the prompt into your agent. For example:

> Teach astronomy to a complete beginner on five islands. Include worked examples, puzzles,
> and a final assessment. Let me review the course before you build it with free voices.

Your agent writes the course. You do not need an additional Studio AI key. Use only a trusted
agent: it can read the courses and private notes in the selected workspace. To isolate a course,
start Studio with a separate workspace and port. Do not expose Studio to the network.

The [course author skill](../.github/skills/kraken-course-author/SKILL.md) works with the
command-line interface (CLI) or a local Model Context Protocol (MCP) client. To use the CLI,
run these commands from the repository root after `npm install`:

```bash
npm run --silent course:agent -- help
npm run --silent course:agent -- list --port=5310
```

The second command must return `ok: true` and the correct Studio URL. For an MCP client, add a
local **stdio** server with the repository root as the working directory, `npm` as the command
and `["run", "--silent", "course:mcp", "--", "--port=5310"]` as the arguments. Use your Studio
port in both cases. Verify that `course_list` returns your courses. No MCP configuration is
necessary if your agent can run the CLI.

New courses appear in the library. For an existing course, select **Review changes**. Compare
the old and new content. Check one or more groups and select **Preview selected in game** to
try them without saving. **Accept selected** leaves the other groups for later. **Discard**
removes all remaining suggestions. If the saved course changed, discard the old proposal and
ask your agent to read the course again. Accepted edits enter the normal version history.

After you approve a revision, your agent can build with captions or free Kokoro voices, run
scripted players and export a local ZIP. A sample link expires after five minutes or when you
request another sample. Use Studio for paid ElevenLabs generation. The agent tools do not
expose credentials, accept proposals, delete courses or publish files.

#### Evaluate a course

Keep three questions separate. Do not combine them into one quality score.

1. **Can an author deliver it?** Create a separate project. Validate, review, build and
   export the same revision. `npm test -- src/course/studio.test.ts -t "builds the full example"`
   runs this path with the complete trigonometry draft, captions and an isolated workspace.
   It does not test how well an AI writes a new course from a blank brief.
2. **Can a player finish it?** Call `course_playtest` with the saved `project`, build `name`,
   `journey: true` and `persona: "speedrunner"` for the required route. Omit `layer` and `island`.
   Poll `course_status` until it finishes. Inspect `report.passed`, coverage and failures.
   The player uses the answer key, even during a continuous voyage with real controls.
   Alternatively, serve the build with `npm run topic -- preview <folder>` and run
   `npm run playtest -- --package=<folder> --journey=all --persona=speedrunner` in another terminal.
   For a faster check during editing, add `--layer=1` (or `layer: 1` with `journey: true`).
   This run skips the title, moves directly to tasks and travels between unlocked quays.
   It must earn every seal on one save. It does not test walking or sailing.
3. **Does the course teach it?** Measure what a fresh learner can do before and after the
   lessons, on problems that the course author did not write. Each step uses a separate agent,
   so no agent grades its own work:

   | Step | Agent | Sees |
   | --- | --- | --- |
   | Write the benchmark | A fresh writer | The objectives from `course_benchmark` only |
   | Baseline | Fresh learner 1 | The baseline packet: the questions, no lessons |
   | Course | Fresh learner 2, same model | The course packet: lessons and questions |
   | Judge rubric answers | A fresh grader | The `judge` list from `course_score` only |

   Give a learner only its packet file. Do not give it the repository, the ZIP, the benchmark,
   another packet or earlier attempts. Score its first response without edits.

##### With the agent tools

With Course Studio running and a saved build:

1. Call `course_benchmark` with `project`. Give the result to a fresh writer agent. It returns
   `{version, scope, references, items}` with one new problem for each objective.
2. Call `course_save_benchmark` with `project` and `content`. Studio checks it against the saved
   lessons and keeps it in the project, outside every build. A second save needs `replace: true`.
   Keep the same benchmark for comparisons.
3. Call `course_packet` with `project`, the build `name` and `condition: "baseline"`. Studio writes
   the packet to a new private folder and returns its path. Give that file to fresh learner 1.
4. Call `course_score` with `project`, `name`, the learner's JSON as `responses` and `learner` (its
   model name). Then repeat steps 3 and 4 with `condition: "course"` and fresh learner 2.
   A course run is compared with the latest baseline of the same learner.
5. If `judge` in the result is not empty, give only that list to a fresh grader. Send its verdicts
   with `course_judge` and the `run` ID: `{"2": {"correct": true, "reason": "…"}}`.
6. Read the `gain` and open the instructor report at `report`. `course_results` lists every run
   and the latest gain.

##### From the command line

With the exported ZIP at `tmp/course.zip` (or `--topic=<topic.json>` for an unbuilt draft):

```bash
B=examples/trigonometry/benchmark.json
npm run --silent course:benchmark -- --zip=tmp/course.zip --benchmark=$B --baseline > tmp/baseline.json
npm run --silent course:benchmark -- --zip=tmp/course.zip --benchmark=$B > tmp/student.json
# Save each fresh learner's response as tmp/before.json and tmp/after.json.
npm run --silent course:benchmark -- --zip=tmp/course.zip --benchmark=$B --responses=tmp/after.json --judge
npm run --silent course:benchmark -- --zip=tmp/course.zip --benchmark=$B --responses=tmp/after.json --before=tmp/before.json --html > tmp/gain.html
```

`--judge` prints the rubric answers for a grader. Pass its verdicts with `--judgements=<file>`
(and `--before-judgements=<file>` for the baseline). Without `--before`, the last command scores
one run. Without `--html`, it prints JSON. Both instructor formats contain solutions. Do not give
them to a learner.

##### The benchmark

The [applied trigonometry benchmark](../examples/trigonometry/benchmark.json) covers the eight-island
introductory route, not a full high school syllabus. The [Night Watch benchmark](../examples/astronomy/benchmark.json)
was written by a separate agent from the objectives only. Each benchmark maps every objective to
one new problem and a public reference. The questions and scoring rules are local, not an external exam.

Each item has `objective`, `reference`, `prompt`, `answer` and `method`. The answer type sets the marking:

- `number`: a value, an optional `unit` with `aliases`, and an optional `tolerance`. Without a
  tolerance, the response must round to the value at its decimal places. Common unit names,
  thousands separators and scientific notation (`3e8`, `3 × 10^8`) are accepted. A wrong unit fails.
- `choice`: 2 to 8 options, shown to the learner. The response is the exact option text.
- `text`: accepted short forms, ignoring case, spacing and the minus sign used.
- `rubric`: required ideas (`criteria`, each with phrases in `any`), how many to `pass`, and
  misconception phrases to `reject`. Matching is approximate, so a fresh grader should judge each answer.

Version 1 benchmarks (rows of five strings) still work as exact text answers. Keep the benchmark
out of the player ZIP and out of `public/`.

The packet includes page text, glossary, instructor lines and Explorer narration. It does not
simulate the visuals, practice feedback or player navigation. Trials must be numeric or single
choice without a figure. Missing responses count against the total. An incomplete submission,
a different assessment ID or an unmapped objective fails the command.

##### Read the results

- **Gain:** new problems correct before and after, and the normalized gain (the share of
  unsolved problems that the course taught). Trials are reported the same way.
- **Objectives:** `learned` (wrong before, right after), `known` (right both times),
  `regressed` and `notLearned`. Investigate `regressed` and `notLearned` first.
- **Ceiling:** if the baseline solves 80% or more, the gain cannot show what the course taught.
  General-purpose models already know most school subjects. The Night Watch trial scored 10/10
  before and after. Use a learner or a topic that the model does not know, for example an invented
  system with consistent rules.
- **Review:** inspect wrong, missing and weakly supported answers, and rubric marks with no verdict.
  Verify explanations against the lesson and the method. `support` is a self-report, not a grade.
  Repeated measurements are a prompt to investigate, not proof of a defect.

An AI learner's gain measures what the packet text teaches that model. It does not measure the
game, the visuals or a human student. To measure human learning, compare equivalent unseen tasks
before and after instruction with real beginners, then check retention later.

##### Improve a course automatically

`npm run course:improve` runs the measure, diagnose, revise and measure-again loop without an
agent session. It calls model deployments directly and never changes the original course.

```bash
npm run course:improve -- --topic=examples/astronomy/topic.json \
  --benchmark=examples/astronomy/benchmark.json --rounds=2 --learners=3
npm run course:improve -- --project=<key> --studio   # a Studio project and its saved benchmark
```

Set these in the environment, the project's `.env` or `~/.env`. Only `tools/` reads them.

| Setting | Use |
| --- | --- |
| `AI_COURSE_ENDPOINT` | An OpenAI-compatible base URL with a Responses API (for Azure: `https://<name>.openai.azure.com/openai/v1`) |
| `AI_COURSE_KEY` | The API key |
| `AI_COURSE_AUTHOR_MODEL` | Writes form B, the fictional world, diagnoses and edits, checks facts and grades rubric answers. Use the strongest model |
| `AI_COURSE_LEARNER_MODEL` | The learners |
| `AI_COURSE_SMALL_MODEL` | Learners with less prior knowledge |

**The learners.** Each learner starts with no memory, reads one packet and answers once. Three
kinds of learner reduce the ceiling problem:

- **Counterfactual:** the course and both forms are rewritten into a consistent fictional world,
  with new names, places, units and numbers. Prior knowledge helps less, so the lessons must teach.
- **Grounded:** the real course, but a correct answer counts only if the learner quotes the lesson
  text that supports it.
- **Small:** the counterfactual course with the small model.

Choose them with `--methods=counterfactual,grounded,small` (all three by default).

**A round.** Form A is the benchmark. The author model writes form B, a parallel held-out form,
from the objectives and form A only (or supply one with `--form-b`). For the weakest objectives on
form A (`--limit`, 4 by default), the author diagnoses the lesson from the learners' wrong answers
and reasoning. Then it edits section text and glossary entries. The loop measures the edited course
with new learners and keeps it only if form B rises by more than the noise and no objective falls
by half or more. Otherwise it reverts. It stops after `--rounds` (3), after two rounds without a
gain, when every learner solves every problem, or when `--budget` tokens (6 million) are spent.

**Safeguards.** The reviser never sees a test problem or form B. Diagnoses and edits that repeat
wording or numbers from any form are removed. The author model checks each edit for facts. A lesson
can't grow past `--growth` times the original (1.3), and every draft must pass the course checks.

**Results.** The output folder (`tmp/improve/<course>-<time>`, or `--out`) holds `report.html`,
the final `topic.json`, `summary.json` and each round's measurements. The report shows each
round, the room to learn for each kind of learner, the diagnoses, the kept and refused edits, and
each changed section before and after. If a learner already solves 85% or more of form B before
the lessons, the report marks a ceiling. With `--studio`, a kept revision becomes a new Studio
project named "<title> (improved)". Review the changes before you use them: they are edits by a
model, measured on model learners.

The Night Watch pilot (2 rounds, 3 learners, 670,000 tokens, about 9 minutes) kept one edit that
added a missing step to the "day" objective and reverted a second round whose gain was within the
noise. Before the lessons, counterfactual learners solved 77% of form B and small-model learners
67%; after, both solved 90%. On the real course, learners solved 93% before the lessons.

##### Review the visuals

`npm run course:visuals` checks the plots, measurement diagrams and 3D lessons. It uses the same
`AI_COURSE_*` settings and the installed Chrome. It needs no server.

```bash
npm run course:visuals -- --topic=examples/trigonometry/topic.json \
  --benchmark=examples/trigonometry/benchmark.json
npm run course:visuals -- --project=<key> --audit-only   # pictures and audit only, no learners
```

1. **Pictures.** The game's own components render each plot and diagram at its start and after
   4 and 8 presses of its forward control (fewer if the control stops), plus each step of a 3D
   lesson. The pictures are in the `visuals` folder.
2. **Audit.** The author model looks at each lesson's pictures with the page text and the
   narration. It reports these problems, each with a fix:
   - `mismatch`: a picture disagrees with the text or the narration.
   - `unreadable`: a label is too small, cut off or overlapping, or a control is off the screen.
   - `color-only`: a meaning is shown only by color.
   - `undefined`: a term or symbol appears before the lesson introduces it.
   - `misleading`: wrong geometry or scale.
   - `off-objective`: the picture doesn't show what its page teaches.
   - `clutter`: too much is shown for a beginner to find what matters.

   For each objective, it also judges whether a beginner needs a visual, whether the teaching
   page's visual serves it, and which listed model to use if it doesn't.
3. **Learners.** Fresh learners of each model (`--roles=learner,small`, `--learners=3`) answer the
   benchmark with no lessons, with the text only, and with the text and pictures. A request can
   carry 50 pictures, so a learner studies a large course in parts. Each part has all the lesson
   text, plus the questions and pictures of some lessons. The text-only learners use the same
   parts. A skipped question is asked once more. If a learner still doesn't answer it, it counts
   as wrong, and the report shows the share left unanswered.

`report.html` lists the flagged objectives first: "Needs a visual", "Visual doesn't serve it",
"Pictures lowered scores" and "Still weak with pictures". It then lists each picture problem with
its picture. If the learners solve 85% or more with no lessons, the report marks a ceiling. In
that case, rely on the audit.

The trigonometry pilot rendered 119 pictures in about a minute. The whole run used 1.4 million
tokens in about 6 minutes. Both learner models solved 96% or more with no lessons, so the learner
results showed little. Two audit runs found 22 and 21 high-severity problems, and the main ones were the same. Examples:
- The law of sines plot highlighted side b and B = 60° while its text said "Match 10 m with 30°".
- The measurement diagram rescaled as the angle changed, so the fixed run seemed to shrink.
- At 1280×720, the 3D lesson's play and step buttons were below the screen on long steps.
- The unit-circle plot showed sine, cosine and tangent on a page that teaches only degrees and
  radians.

These defects are fixed in the shared components: each plot step now emphasizes the sides and
angles that its text names, the measurement diagram keeps one scale for all angles, and the 3D
lesson's text scrolls above its controls. The renderer also takes a second picture of a step whose
text scrolls, so the audit sees the end of it.

The audit is a model's judgement. Check each finding against its picture before you change the
course.

##### Add diagrams where a page needs one

Add `--add` to design diagrams for the pages that need them. To use an earlier review instead of
a new one, use `--review=<its folder>`:

```bash
npm run course:visuals -- --topic=examples/trigonometry/topic.json --audit-only --add
npm run course:visuals -- --topic=examples/trigonometry/topic.json --review=tmp/visuals/<run>
```

1. **Pages.** A page is chosen when the audit says that one of its objectives needs a visual
   (essential or helpful) that it doesn't get, or when it finds a high `off-objective` or
   `misleading` problem in the page's plot. Essential needs come first, up to `--limit=8` pages.
   A page with a 3D lesson keeps it and is skipped.
2. **Design.** The author model designs a `diagram` from the page text, the earlier pages, the
   terms introduced so far, the objectives and the audit's reasons. It never sees the
   benchmark. A design is refused before it is drawn if it fails the schema or the diagram
   checks, shows a number from the page's own practice question or Trial that the course hasn't
   shown by that page, or repeats words or numbers that only the benchmark uses.
3. **Check.** The game's component draws each step, and a separate audit looks at the pictures
   with the page. It doesn't see why the page was chosen. It reports the same kinds of problem,
   and says whether the diagram serves the objectives.
4. **Revise.** The designer gets the problems and tries again, up to `--rounds=2` more times.
5. **Keep or drop.** A diagram is kept only if the last check says that it serves the objectives
   and finds no high problem, and no medium `mismatch`, `misleading`, `undefined`, `unreadable`
   or `clutter` problem. If the audit found a high `off-objective` or `misleading` problem in the
   page's plot, the diagram replaces the plot. Otherwise the plot stays and the diagram is added.

The course with the kept diagrams is in `topic.json` in the output folder. The original doesn't
change. With `--studio`, it's also saved as a new Studio project. The "New diagrams" section of
`report.html` shows each page before, every design with its problems, and the verdict. Look at
the kept diagrams before you use them. The check is a model's judgement, and the learners in this
review can't show that students learn from a picture.

The trigonometry pilot chose 8 pages from the earlier audit and kept all 8 diagrams after 12
designs, with about 130,000 tokens. Five of them replaced plots that the audit found off the
objective (for example, the ambiguous-case plot never showed the case where only one triangle
fits). The other three were added next to their plots. The kept diagrams are in
`examples/trigonometry/topic.json`. An earlier run kept two pages with crowded labels, because
the check then allowed medium `unreadable` problems. That's why such problems now drop a design.

#### Work in Studio

The library shows the duration, completed and reviewed islands, and the latest build. Select **Play**
to open that build. **Continue editing** resumes the last step, island, objective, tab and page in
this browser. **Open course** accepts a plan (`brief.json`), draft (`draft.json`), Studio backup,
`topic.json` or Studio player ZIP. It creates a separate project. A player ZIP restores the public
lessons and activities, not private notes or recordings. The game's `course.json` is a manifest.

To start a new project, choose **Start with an idea**, **Trigonometry at Sea** (an editable copy
of all eight islands) or **Build It Yourself** → **Start from scratch**. For a new blank project,
enter a title and select **Create course**. Canceling does not create a project.

1. **Course details.** Describe the subject and audience. The course card updates as you type. Use the
   information buttons for examples. **Advanced settings** contains the ID, version, language and rights.
2. **Plan islands.** Choose an island from the gallery. Each island is one chapter. Add a learning
   objective for each skill, select an instructor and decide how the player practices. Each
   objective has its own practice question and a separate final question (the Trial).
   Use the route list or the mobile selector to change islands. **Island options** lets you copy goals
   to an unused island. Choose new locations and puzzles there.
3. **Create lessons.** Select **Write lessons myself** or **Generate lessons**. Review a suggestion before
   you apply it. Changes to the title and descriptions carry through automatically. If you change
   the route or activity structure, **Update existing lessons** keeps compatible work
   and creates blank questions where needed. Alternatively, generate a new draft.
4. **Edit & test.** Edit one island at a time. Add at least five lesson pages and a glossary entry,
   edit dialogue and choose the supporting page for each objective. Edit the practice and Trial
   answers and feedback. Select **Next incomplete item** or expand the list and choose **Fix**.
   Mark each island as reviewed after checking its content. Editing its lesson clears that mark.
5. **Build & share.** Check the release summary. Review marks are reminders, not automatic proof of accuracy.
   Select [course audio](#choose-course-audio). Confirm the current content and rights, then select **Build course**.
   Under **Playable versions**, select **Play course** for the version you want. The game uses
   `http://127.0.0.1:5311/`. Building does not publish anything.

The Studio saves changes after a short pause. Wait for **Saved** before closing the tab.
**Undo** reverses recent edits. Under **Project options** (•••), select **Download editable project**
to keep the plan, lessons, private guidance, review marks and voice choices, even before you finish.
You can reopen an incomplete backup and correct it before building. The file does not include audio or
API keys. You can also duplicate a course or restore one of the last 50 saves. If another tab changed the project, download
your edits or save a separate copy before reloading.

#### Try the draft in the game

Select **Preview** to check the current page or activity inside Studio. Select **Play this page**,
**Play this activity**, **Play this island** or **From beginning** to open the game. To start
elsewhere, select **Choose another location**.
The plan must have a compatible draft. If you changed the route, update the lessons first.

1. Choose **Beginning of the course** for the title and opening. Or choose **Island arrival** and an island.
2. To go directly to an activity, select **Lesson page**, **Instructor dialogue**, **Practice or puzzle**,
   **Full island Trial** or **Trial question**. Select the page or objective. Puzzle entries include the station name.
3. Select **Open game preview**. Allow pop-ups from Studio. The game opens in a new tab.

Studio uses the current edits and temporary captions. It does not create a release, generate voices
or change your normal voyage. A jump gives you the earlier Seals in memory. If other lessons are
unfinished, Studio can run the selected complete island alone. In the preview tab, **Restart** repeats
the current starting point. **Next activity** advances. Leave the editor tab open, make changes there,
then select **Reload edits** in the game. **← Studio** closes the preview tab. The minus button hides the toolbar.
Only one version runs at a time. Starting a different version replaces the previous preview.

#### Create a narrated 3D lesson

In **Edit & test**, select **Lesson** and open a page. Select **Add 3D lesson** or expand
**Concept Explorer** on an existing page. Select a template that fits the learning objective.
Both templates share narration, captions, camera controls, guided checks and independent practice.

**Seasons.** Open the [astronomy example](../examples/astronomy/topic.json) at Port Meridian,
page 5, “Compare two ports.” Set one latitude for both hemispheres. The model compares ideal
daylight hours and the Sun's angle above the horizon at local noon. It assumes a circular orbit,
a 24-hour day and no atmospheric refraction. It does not predict temperature.

1. Select a storyboard step. Choose the orbit position, axial tilt and visual action. Set the
   cue to words in the narration. For a spin, the globe makes one turn from the cue to the end.
2. In **Explore**, compare June and December. Select **No tilt** and repeat. The small map keeps
   the axis pointed in one direction. The close-up keeps the Sun on the left in **Front view**.
   Use **Daily spin** to move both ports. Select **Noon light** to compare the ground each beam covers.
3. For each challenge, ask which port has more daylight or a higher Sun at noon. The player
   calculates the answer. Use a different tilt or date in **Prove it**. Check that the explanation
   still matches the readings after an edit.

**Canopy cable.** The [trigonometry example](../examples/trigonometry/topic.json) has a complete
storyboard on Thousand-Bough Isle, page 2, “Choose your angle.”

1. Set the horizontal run and vertical rise in meters. Use different lengths for ratio questions.
   The table calculates the cable length, reference angles and ratios. Check the numbers in the
   narration and feedback after you change the lengths.
2. Select a storyboard step. Set its visual action, narration and optional cue phrase. Use words
   from the narration for the cue. **Camera at cue** defaults to **Automatic**. The lesson opens
   straight on. A platform switch turns toward B. The next explanation returns to the front.
   To direct a shot, select **Front view**, **3D view**, **From the left** or **From the right**.
   Select **Wait for the learner** to pause between steps.
3. Select **Preview 3D**. **Play story** uses the free English Kokoro voice assigned to Wingman,
   not the paid service. On other languages or offline review pages, use captions. Select a step
   to start there. Use **Still steps** for the final view of each action without animation.
4. In **Measure**, use the slider or the 1° buttons to aim from A at B.
   The inclinometer snaps to the cable within half a degree. Select **Record angle and solve**.
   Use the recorded angle and the known cable length to calculate the gap.
5. In **Explore**, switch between A and B. Change the size and the angle separately. In **Solve**,
   select a missing side or angle. Pick the ratio, enter the answer in tenths, or select
   **Walk me through it**. On the degree calculator, enter the angle before the function.
   For example, press `14 × 60 cos`, then select **= Calculate** or press Enter.
   Select **Use result to 1 decimal place** to fill in the answer before you select **Check**. In **Try it**,
   the first half of the challenges show hints. **Prove it** shows help after an incorrect answer.
   These exercises do not change Trial scores. The final success sends the cargo up the cable.
6. In **Preview** → **Choose another location**, select **3D lesson** to open the captioned
   demonstration without loading the island. Close it and select **Open this page on the island**
   to see the lesson in the game. To hear the packaged narration, build the course with voices. A player can open the
   demonstration from its Logbook page or select **Show me again** in a linked practice question.

**Camera controls.** Use **Front view** to see true angles and lengths in proportion. Use **3D view**
to see depth. Drag to rotate and use the wheel, pinch or +/− buttons to zoom. With the scene in focus,
use the arrow keys, +/− and Home. On a gamepad, use the right stick and triggers. Rotation stops
before the triangle turns edge-on. The measurements do not change. **Reset view** restores the view
for the current point in the narration or the front view in practice. Each new step or problem clears
manual camera changes.

Each page can contain one `explorer` object. Both `cable` and `seasons` support 1–20 steps and
2–12 challenges. The [chapter schema](../courses/schemas/chapter.schema.json) lists the allowed
actions. The player supplies the rendering and controls. Course files contain no executable code.

For each worked example, start with **Hide the unknown**. Set **Missing value for this example**
and explain where each given, measured or calculated value comes from. Use the six visual actions
through **Reveal the result** in order. To measure an angle for a missing adjacent side,
insert **Measure the angle at A** immediately after **Hide the unknown**. Enter six distinct
phrases from the narration in order. These cues highlight A, trace the angle, show the reading,
highlight the level side, name the adjacent leg and label it x. In **Demonstrate calculator keys**,
select **Match each key to a spoken phrase**. Kokoro estimates word timing within each sentence.

Do not calculate an input from the missing value. For a second example, start another
**Hide the unknown** step, select **angle** and give both leg lengths from a survey.
Now the learner can use inverse tangent without knowing the angle first. For an independent task, choose
a **Calculate** target with a new cable length and angle. The player computes the answer from
the displayed givens. The [Concept Explorer skill](../.github/skills/concept-explorer/SKILL.md)
includes a teaching and review checklist for any subject. Agents that do not discover repository
skills can read the file directly. The Studio agent review flags missing steps and practice gaps.

#### Share a course ZIP

1. In **Build & share**, find the correct version and audio under **Playable versions**.
2. Select **Download course pack (ZIP)**. To inspect the files instead, select **Open package folder**.
   The ZIP excludes `topic.json`, private guidance and review marks. It contains public lesson data,
   recorded voices and the answer data the game needs for offline grading. It is not a secure exam format.
3. In the main game, open **Add a course** or **Change course**. Select **Import course ZIP** and choose
   the ZIP without extracting it. Select the imported course in the list. A dedicated `?package=` link
   does not show the course list.

The game must run on HTTPS or localhost with browser storage and service workers enabled. The course
does not need its own server. The browser keeps the imported files on this device. **Remove** deletes
those files, not your voyage. Import the same ZIP to resume. A different ZIP has separate saves.
For packages over 64 MiB (compressed or expanded) or 2,048 files, use a hosted folder instead.

#### Manage saved courses

On **Courses**, select **•••** beside a course. Select **Rename** to change the title in the plan
and draft. **Play** still opens the last build. If its title differs, the card shows **Plays as**
and the title you will see in the game. Build again in **Build & share** to use the new title.
Select **Duplicate** to edit a separate copy without
copying the original history or builds.

Select **Move to trash** to stop the course preview and remove the course from the library.
The plan, draft, history and builds stay together in `.trash/`. Open **Trash** to restore a course.
**Delete permanently** removes the selected local copy, including its generated audio, after
confirmation. It does not delete exported files or published copies.

The original workspace course stays at the workspace root until you move it to Trash.
New and restored courses live in `projects/<project-id>/`.
Each course keeps `brief.json`, `draft.json`, `draft.previous.json`, `draft.approved.json`,
earlier saves in `history/` and built versions in `packages/`. Back up this folder separately.

#### Start with an idea (optional)

If you already use the signed-in Copilot CLI, select **Start with an idea** → **Use Copilot CLI instead**
and start at step 2. Otherwise, configure an endpoint:

1. Select **Settings** → **Course writer** (the gear on a small screen). Enter an OpenAI-compatible API base URL
   (for example, `https://api.openai.com/v1`) or a full `/chat/completions` URL, the API key
   and the model ID. Use HTTPS except for a local server on the loopback address. Select **Save settings**.
2. In **Start with an idea**, describe your topic or choose an example prompt. Optionally specify
   the audience, difficulty, total minutes and number of islands. Select **Generate course plan**.
   The local server sends the idea and the course format and island guide to the selected provider.
   An API endpoint uses Bearer authentication. The provider can charge for the request. This initial step does not
   send an existing course.
3. Check the route, instructors, puzzles, copyright and license. Select **Use suggestion** to create
   a project. You can edit every field before you generate lessons.

On **Plan islands**, ask for an improved objective, activity, difficulty adjustment or another island.
On **Create lessons**, check a plan for gaps or generate lessons. **Review course quality** sends the
full draft to the writer to check facts, prerequisites, progression, calculations and unclear questions.
On **Edit & test**, regenerate one island or request suggestions for just the selected dialogue,
question, explanation or hints. Field requests send the objective, notes, linked page and task.
Compare **Before** and **After**, including answers and feedback, before replacing your work.
Generation uses your configured model or the signed-in Copilot CLI. Check generated material for
accuracy. A suggestion does not replace your work until you accept it.

With **Remember on this device** selected, the browser stores the endpoint and model ID in
`localStorage`. The local Studio server stores the key for that endpoint in macOS Keychain,
Windows Credential Manager or Linux Secret Service (for example, GNOME Keyring). Use the same
browser profile, Studio URL and workspace to reconnect after a restart. A different endpoint
requires a new key. You can change the model without entering the key again.

All tabs on the same server share the active connection. Select **Clear settings** to remove
the stored key and browser preferences. For session-only use, clear **Remember on this device**
before saving. This also works on systems without a persistent credential store, such as headless
Linux. You can edit courses without a key.

#### Choose course audio

1. In **Edit & test**, edit the introduction, island arrivals and **Dialogue**. For English dialogue,
   select **Preview free with Kokoro** to hear a line. The first use downloads the model.
2. In **Build & share**, select **Course audio**. **Captions only** is the default. **Free voices · Kokoro** generates English speech
   locally, without a key. Choose Heart, Emma or Daniel for each speaker.
3. For either voice option, select a speaker and a line. **Full script** includes the directions
   and replies that the game adds. **Lines to record** excludes cached and repeated recordings.
4. For paid speech, select **Configure ElevenLabs** or **Settings** → **Voices**. Enter an ElevenLabs API key and select
   **Save voice settings**. Clear **Remember in the system credential store** for session-only use.
   The browser stores only a preference to reconnect. The key is separate from the course writer's key.
5. Select **Premium voices · ElevenLabs** and choose the voices. Check the new character count
   and adjust the rate under **How the estimate works** to match your plan. The estimate is not
   a quote or account balance. The free sample still uses
   Kokoro. Only an explicitly authorized paid build sends the script to ElevenLabs and uses credits.
   If the voice settings change in another tab, reload Studio and approve the build again.
   Review the voice license before distribution.

Each audio option produces a separate package. A voice build can take several minutes.
Unchanged recordings are cached locally. Kokoro word times are estimates. Rhubarb uses the
actual recordings for mouth movements.

#### Requirements and limits

- To use Copilot CLI (`copilot`), install it and sign in first.
- Voice builds need `ffmpeg`, `ffprobe` and Rhubarb (`npm run toolchain`). A free line preview does not.
- The studio only answers pages on this computer (`127.0.0.1`). Each start makes a new session
  token, so reload the page after you restart the studio.
- It builds and plays a package. To publish one, follow [Build, preview and publish](#build-preview-and-publish).

### Plan the route and draft the lessons

Use [Trigonometry at Sea](../examples/trigonometry/topic.json) for the full eight-island course. It starts with
lengths and turns and ends with a beacon survey and a tide model. Each of the 40 objectives has
a practice question and a separate Trial question.
To start a different course, copy its `brief` object into a new JSON file. `prompt` and `draft`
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
`alt`, `distance` in meters and `angle` in degrees between 0 and 90. Optionally set `station` to the
second horizontal distance and `reference` to the instrument height in meters. Only lesson pages
display the calculated rise and height. For other interactive diagrams, select a section's
`plot` from the [plot list](../src/learn/plots.ts). For example, `slope` changes the run at a
fixed slope. `scale` changes both legs of a triangle by the same factor. `tide` shows a
12-hour cycle from 1 to 5 m, starting at high tide. Match the values in the text to the diagram.

For a picture that no plot shows, give a section a `diagram` (any subject; see
[`src/learn/diagram.ts`](../src/learn/diagram.ts)). It has an `alt` description, base `shapes` and
1 to 8 `steps`. Shapes are `point`, `segment`, `polygon`, `angle` (set `right` for a square
corner), `circle`, `arc`, `curve`, `axes`, `dimension` (a measurement line with its label) and
`text`, with coordinates in the diagram's own units (x to the right, y up). Each step has a
`caption` and can `focus` or `hide` base shapes by `id`, or add its own `shapes`. A focused shape
has a thicker line and a bold label, so emphasis doesn't rely on color. Every step uses the same
scale: `equal` keeps true proportions for geometry, and `fit` stretches a graph whose axes measure
different things (the default for axes whose spans differ by more than 2 to 1). Labels move apart
by themselves, but keep each step to about eight short labels.

```json
{
  "alt": "A triangle with sides 5 m, 12 m and 13 m",
  "shapes": [
    { "type": "polygon", "points": [[0, 0], [12, 0], [12, 5]] },
    { "type": "segment", "from": [0, 0], "to": [12, 5], "label": "13 m", "id": "long" },
    { "type": "angle", "at": [12, 0], "from": [0, 0], "to": [12, 5], "right": true, "id": "square" }
  ],
  "steps": [
    { "caption": "Three measured sides. Is the corner at C square?", "hide": ["square"] },
    { "caption": "5² + 12² = 169 = 13², so it is.", "focus": ["long", "square"] }
  ]
}
```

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
For local English speech, install FFmpeg and Rhubarb and add `--kokoro` to `build`.
For the original game cast, first configure the [voice tools](voices.md), FFmpeg, Rhubarb and the cast's speech
providers. Add `--speech` to `build` only after approval. This can use paid Azure Speech and
ElevenLabs services. It uses the existing character cast and audio cache, creates WebM and M4A
audio, word timings and mouth cues, and checks the manifest. Failures stop the build before it
installs the output folder.

Publish the **contents** of the output folder on a static HTTPS host. Omit `topic.json`:
the player does not need it, and older builds can include author notes in it.
All hosted files are public. Do not put credentials or private notes in them.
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

The site's **Trigonometry at Sea** showcase uses this path. To update it, edit
`examples/trigonometry/topic.json`, build with Kokoro and evaluate the exported player ZIP.
Replace the contents of `public/showcase/trigonometry/` with the extracted player files.
Keep the benchmark and instructor report outside `public/`. Run
`npm test -- src/course/studio.test.ts` to compare the shipped lessons with the editable source.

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

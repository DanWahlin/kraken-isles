# Kraken Isles: which puzzles deserve an A?

## Implementation status (2026-12-01)

Each change was played with the automated first-timer right after it was made. Every island passed, in both courses.

| Puzzle | What changed | Played |
|---|---|---|
| Practice Session | Rook's dispatch board: three orders on session cards (base branch, attached issue), sample values, then where the changes go. Bridge: the session details in the app. The passive readout is gone. | Thousand-Bough ✓ |
| First Words | Juno gives a command first (`git --version`; CLI: `copilot`), then the request. The brief line that gave the answer away is removed. New Juno lines voiced. | Anchorage ✓, CLI ✓ |
| The Bard's Re-take | Chart and take drawn as aligned bars of beats and strummed. Find the bar, pick the focused fix, check the play-back, then a second verse with a different fault. Bridge: the Changes tab. | Keelhaven ✓ |
| Song Chart, Drum Song | Rounds from the course's own analogies: what goes on the chart (skill) and that you still check the result; what you program (saved prompt), a manual run first, a human reviews. | Guildcrest ✓, Tidewheel ✓ |
| Gear Song, Board Song | One-button performances. The fake three-step choice is gone. | Sunspire ✓, Inkwell ✓ |
| Borrowed Board | Move the one issue Calla asks about (#4), not "how many". | Inkwell ✓ |
| Gears & Bells | The peg and tide stations read sample run logs: a duplicate run (two hours selected) and a missed run (computer asleep). The tide's subtitle no longer gives the answer. | Tidewheel ✓ |
| Suri's Mill Race | New question at the gate: the check ran and failed on purpose, versus workflows off. | Anchorage ✓ |
| Crate Yard | "Explain this repo's worktrees" (project) now pairs with "Explain worktrees, in general" (chat). | Meridian ✓ |
| Model Market | Each result shows a sample of what came back, so a short or overspent hire shows in the work. | Meridian ✓ |
| Flag Hoist | The four flag orders name the job, not the kind of context. Ines's orders re-voiced. | Thousand-Bough ✓ |

**Not changed, on purpose:** Bo's Gear Rack already has the stale-Node rule, the sign-in check and a transfer question in the first battle (N0.3); letting players pick which check to run is a larger interaction change. Lost Letters already has the provider-versus-one-task-model pair; cutting letters would drop Settings areas the chapter covers. Paint Your Sails, Christening and Soundcheck stay as story.

**Shared parts added:** a `rounds` puzzle mechanic (`src/game/puzzles/rounds.ts`, schema `puzzle-rounds.schema.json`), session-style fields and aligned beat bars on the choice card, and evidence lines (`detail`) on circuit stations.

**Recommendation: redesign 13 of the 18 B/C puzzles. Remove the other five from the learning score, not from the world.** Painting a ship, discovering a musician, and earning a song give people reasons to care about the voyage. Adding a quiz to justify them would make the game worse.

The strongest design to copy is Three Helms. The player does not just identify Plan mode. They see a route across a shoal and can ask for a different route before the ship moves. The decision changes the voyage. Apply that test to each redesign: **What can the player notice? What can they decide? What changes because of that decision?**

## The eight C puzzles: rebuild three, keep five as story

| Puzzle | Decision | What to change and what success looks like |
|---|---|---|
| **Practice Session** · Thousand-Bough | **Replace the passive readout. First priority.** | The terminal can count as played when it appears near Rook. Its values come from the player's real setup (`askSetup` after app task A2.2). Give Rook two session manifests and one work order. Both sessions use the same base branch, but only one has the right working branch and attached issue. Let the player send the crew, see where the order lands, and recall it without penalty. Always use the game's own sample branches and issues; the player's real values stay on the optional app card. **Success:** with new branch names and issue numbers, the player identifies the right session and points to the evidence. |
| **The Bard's Re-take** · Keelhaven | **Rebuild as an evidence puzzle.** | The cue accepts bar 2 every time. Its opening plays the same strum three times. Give the player a reference and a take with one omitted or extra beat. Let them compare, patch one bar, and replay both. Show the beats as countable marks as well as sounds; do not require musical training or a timed press. **Success:** on a new take, the player finds the fault and verifies that the repaired bar matches. Chapter 03 uses this record, play back, re-take picture for the inner loop: inspect the diff, then accept the change or ask for a revision. |
| **Drum Song** · Tidewheel | **Replace the fixed sequence with a small machine the player programs.** | Today the game supplies the pattern and the fix. Instead, let the player pin the recurring bars to the drum and leave the final flourish for the bandleader. On the second verse the leader changes the ending. A drum programmed to do everything plays the wrong ending; a bounded pattern still works. **Success:** the player can choose what to automate and what to leave under human control in a second arrangement. No rhythm score. |
| **Paint Your Sails** · Anchorage | **Keep as optional customization.** | The live preview and later repaint already do the useful work. Offer “Keep these sails” beside the color choices. Either route advances Nell's setup quest. Keep the link to the app's theme setting, but do not use a color choice as evidence of setup knowledge. **Success:** a player can leave immediately or recognize their chosen sails from the pier. |
| **Christening** · Anchorage | **Keep as the payoff for the trial.** | Nell reveals the ship name chosen earlier. That is a reward, not another test. Keep the coconut, name reveal, and transition to the helm. Let a returning player shorten the scene without losing the name or sailing instruction. **Success:** both paths reveal the right name and let the player board. Applies to both courses. |
| **Lyra's Soundcheck** · Anchorage | **Keep as an optional discovery.** | Following the lute to the lagoon gives curious players something the main route did not demand. Keep Lyra's conversation and give players who cannot hear the music an equivalent visual clue. Do not add a question at the hammock. **Success:** players can discover her with sound off, and players who sail past miss no prerequisite. |
| **Gear Song** · Sunspire | **Remove the standalone exercise; keep the performance.** | Opening the shutter but getting no reply in **Mirror Beams** already teaches the difference between enabling a tool and establishing a connection. Pressing the single “Connect the gear” button adds no second decision. Use the clear vocal as a short payoff for the first successful connection; keep the track available in the Songbook. **Success:** the player earns the music through the meaningful action, not through three extra confirmations. |
| **Board Song** · Inkwell | **Fold the performance into the board lesson.** | Rather than select the only offered fix, let one real change on the shared board cue the musicians. For example, move the bridge after the chorus and let the band follow that order. Use this as feedback inside **Two Hands, One Chart**, not as another required station. **Success:** change the order again and the performance reflects the board, not a fixed success clip. If that is costly, keep the waltz as a reward and cut the interaction. |

## The ten B puzzles: preserve the good mechanic and change the decision

| Puzzle | Keep | Change needed for an A |
|---|---|---|
| **Bo's Gear Rack** · Anchorage | The gear, terminal output, and stale Node.js result. | Replace most “run next check” presses with a repair ticket. In one kit Node is below the course's stated LTS; in another the versions are fine but GitHub CLI is not signed in. Players select the relevant simulated check, read its result, repair that item, and rerun it. An unrelated repair leaves the fault visible. **Proof:** diagnose the other kit without Bo naming the tool. |
| **First Words** · Anchorage | The tube, the hatch, and the shell's intelligible error. | Teach the reverse case. Give Juno two short jobs in a different order: ask for a repository overview and check the installed Git version. Route one to the agent and one to Terminal. Let the player recover at the other fitting immediately. **Proof:** correctly route a new pair without highlighting the tube. For the CLI pack, use its own chapter sequence: start `copilot` at the shell, then send the greeting at the Copilot prompt. Simulate both; do not require an account. |
| **Suri's Mill Race** · Anchorage | The visible water, branching outlets, and optional tile puzzle. | Make the ending a diagnosis, not a demand to turn everything green. With the fork's gate closed, neither check runs. With both outlets fed, one practice check still fails **by design**. Let the player read the two outcomes and decide whether the mill needs another repair. **Proof:** distinguish “did not run” from “ran and failed.” Keep the required Actions lever on the crane route; keep the extra mill puzzle optional. |
| **Crate Yard** · Meridian | Physical sorting, wrong-plate feedback, and undo. | Replace seven required sorts with a short set built around one revealing pair: “Explain worktrees in general” versus “Explain how **this repository** uses worktrees.” Neither edits files; only one needs the repository. Place that pair near the plates. Keep the harder spatial layout as an optional freight challenge. **Proof:** sort a new read-only task correctly because of its context, not because its label says “fix.” |
| **Model Market** · Meridian | The purse, several valid hires, and retrying the same job. | Put two short simulated work products on the counter, not just cost stamps. A cheap answer can settle a simple question; a costly answer to a harder job can still omit a constraint. Let players accept, verify, or retry, then compare the evidence and the remaining purse. **Proof:** on a new order, they neither buy maximum effort by habit nor accept a weak result because it was expensive. Label starfish as game currency, not product pricing. |
| **Lost Letters** · Meridian | Letters from named captains, specific feedback, and the “Not in Settings” tray. | Make three contrasting letters the main task; leave the rest in Pell's optional mailbag. Pair “connect my company's model provider” with “use a stronger model for this one job.” Both mention models, but the second goes back in the tray. Let that captain respond to the destination the player chose. **Proof:** file an unfamiliar letter by the captain's need and scope, not by a keyword. |
| **Flag Hoist** · Thousand-Bough | The mast and the flags' actual `@`, `#`, `/`, and `&` symbols. | Replace some single-symbol orders with one cargo manifest. For a Book App job, send the named issue and the requested project folder; leave unrelated files aboard. For the next order, the needed letter is outside the repository, so the correct action is an attachment, not another flag. Show exactly what arrived. **Proof:** assemble the smallest *sufficient* context for a new job. Do not penalize other combinations that genuinely meet the order. |
| **Song Chart** · Guildcrest | A visible chart that two musicians can reuse. | Give the player two instructions: a reusable count-in, and a one-off solo for tonight. Let them place each on the guild chart or on tonight's slip. Play a second song: an instruction filed in the wrong place makes the solo recur or the count-in disappear. **Proof:** the player repairs the scope of the instruction, not the musicians. This teaches reusable skills; it is distinct from Inkwell's lesson about shared current state. |
| **Borrowed Board** · Inkwell | Checking the plugin identity, troubleshooting the missing canvas, and the runner returning a card to Ready. | The current station asks **how many** cards to move. Give the player a board with three issues and one named request. Have them actually move that issue to Plan using drag **or** select-and-move. Show one runner per moved card and its matching plan on return. **Proof:** plan only the requested issue, then identify its result among the cards. Keep setup help available; do not repeat all install questions on a retry. |
| **Gears & Bells** · Tidewheel | The clock dial, removable hour peg, and morning log. | Let the clock run the schedule the player actually sets. Leaving both hour pegs produces two log entries; an asleep local host produces none. Advance the clock immediately, inspect the log, change one setting, and run another simulated morning. **Proof:** meet a different captain's requested time and distinguish a duplicate run from a missed one. Do not teach “08:00” as the universally correct answer. |

## Learn it here, do it in the app later

**Goal:** the player understands each concept from what they see in the game. They do not need the Copilot app (or another course's tool) open to solve a puzzle. Later, they repeat the work in the real tool.

The game already supports the second half. Each chapter's `appTasks` in `learning.json` show a "Do this in the Copilot app" card with steps, a course link, and an optional "What did you see?" question. The automated first-timer finished every island without the app, so the cards do not block progress. One puzzle breaks the goal today: Practice Session shows the player's real branch and issue. The redesign above fixes that.

Each redesign must meet three rules:

1. **Solve in the game.** Use simulated values, output, and boards. Do not read the player's account, repository, or real settings to decide the answer.
2. **Show the real thing, simplified.** When the island object stands for app UI, the solved state shows both: the island object next to a simple drawing of the matching app element, with the course's exact UI names. Example: the Flag Hoist cargo appears as context chips in a drawn prompt box.
3. **Hand off at the end.** After the bridge, show the existing app card for later. Never require it.

| Redesign | Solve in game? | How it looks like the real tool | Bridge work needed |
|---|---|---|---|
| Practice Session | Yes, after the change | Two session-detail cards: base branch, working branch, attached issue | Draw the cards like the app's session details |
| First Words | Yes | Agent tube vs. Terminal hatch; real command and error text | Small: label the two fittings with the app's names (CLI pack: shell vs. Copilot prompt) |
| Bo's Gear Rack | Yes | Simulated terminal output | None |
| Lost Letters | Yes | Bins named for real Settings sections | None |
| Flag Hoist | Yes | Real `@`, `#`, `/`, `&` symbols | Show the cargo as chips in a drawn prompt box |
| Model Market | Yes | Model categories and effort dial from the course | Label results as samples, not real model output |
| Borrowed Board | Yes | Kanban columns **Plan** and **Ready** | Draw the board like the course's canvas |
| Gears & Bells | Yes | Clock = schedule, log = run history | Label the log with the course's run-history terms |
| Crate Yard | Yes | Task text on crates | Small: name each plate after its app choice |
| The Bard's Re-take | Yes | **Metaphor only** | Add a bridge: the two takes become a before/after diff in a drawn **Changes** view |
| Suri's Mill Race | Yes | **Metaphor only** | Add a bridge: a drawn checks list that shows "skipped" vs. "failed" |
| Song Chart | Yes | **Metaphor only** | Add a bridge: guild chart = skill file, tonight's slip = one prompt |
| Drum Song | Yes | **Metaphor only** | Add a bridge: drum = automation prompt and schedule, leader = your review |

**Multi-course rule:** keep the bridge in the course pack, next to the puzzle (for example, a `bridge` field with the island object, the real UI name, a drawing or course image, and the chapter section). Mechanics stay generic. A CLI course draws a terminal; another course draws its own tool. Use a course screenshot only if the course license allows it; otherwise use a simple drawing. Do not invent UI names.

**Test it:** the pilot transfer question already fits this goal. After the puzzle, show the bridge drawing alone, with new values and no island objects, and ask the player to pick the right answer.

## What to build first

1. **Practice Session and First Words.** Both can reuse an existing surface. One replaces “stood nearby” with evidence of a decision. The other removes the “always use the tube” shortcut and benefits both course packs.
2. **The Bard's Re-take.** Prototype one complete, accessible example of learning through inspection, correction, and replay. If beginners enjoy finding the second fault without needing a musical hint, use that approach for Drum Song. Do not build several music games before testing one.
3. **Borrowed Board and Gears & Bells.** These have the largest gap between what the lesson says and what the player does. Moving a card and debugging a clock are more useful than answering questions about those actions. Shorten the existing stations to pay for the new play time.

Keep the original quest transitions, earned rewards, Songbook access, and old saves when a scene changes role. In reports, distinguish **story seen**, **solved with help**, and **solved independently**. None means “mastered the course.” Keep new scenarios in the course pack and link new teaching feedback to the relevant chapter section.

## How to decide whether a redesign earned an A

Use the automated first-timer to check the correct path, a credible wrong path, recovery, accessible controls, and saved progress. Use beginners to judge learning and fun. A bot that knows the answer key cannot do that.

For a first pilot, alternate the old and new designs across comparable beginners. Give each player a new, unhinted example **outside the island metaphor** afterward, such as selecting a session from two session-detail cards. Suggested decision rule for each redesigned puzzle: **at least four of five beginners solve the new example and explain the evidence; at least four of five rate the interaction 4/5 or better for enjoyment.** Also record where they guess, stop, or ask for help. A five-player round guides the next edit; it is not proof about all players. For optional story scenes, ask whether players wanted the moment and whether it interrupted their goal. Do not give them a transfer test.

### Basis for the recommendations

- The completed first-timer runs cover 31 app entries and two active CLI variants. The grades and redesigns are design judgments, not results from human players.
- The current tasks, feedback, and chapter references are in `courses/copilot-app/puzzles/` and `courses/copilot-cli/puzzles/`. The matching source lessons are in each pack's `public/course/`. The CLI pack does not need the app-only activities enabled.
- `src/game/puzzles/practice-session.ts` (`createPracticeSession`) and `tools/playtest/lib/play-island.ts` (`sidePlays`) explain why a terminal readout or finished ceremony can count without an independent solution.
- `src/game/keelhaven-session.ts:130–175` implements the fixed-bar re-take. `src/game/frame-island-content.ts:164–208` implements the three single-option prompts shared by Song Chart, Gear Song, Board Song, and Drum Song. These are reasons to change the decision structure, not the music or the island art.

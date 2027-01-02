import { z } from 'zod';
import { localVoices } from '../voices';
import { starts, type Start } from '../preview-link';

const project = z
  .string()
  .regex(/^(home|[0-9a-f-]{36})$/)
  .describe('Studio project key from list, not the course slug.');
const base = z
  .string()
  .regex(/^[a-f0-9]{24}$/)
  .describe('Current stamp from read. Re-read after a conflict.');
const title = z.string().trim().min(1).max(150);
const name = z.string().min(1).describe('Exact saved build name from read.');
const island = z.string().min(1).describe('Island ID from map.');
const data = z.record(z.string(), z.unknown());
const path = z
  .string()
  .min(2)
  .max(240)
  .describe('JSON pointer in the draft, e.g. /lessons/2/tasks/0/dialogue. Array indices start at zero.');
const edit = z.discriminatedUnion('op', [
  z.strictObject({ op: z.literal('set'), path, value: z.json() }),
  z.strictObject({ op: z.literal('insert'), path, value: z.json() }),
  z.strictObject({ op: z.literal('remove'), path }),
  z.strictObject({ op: z.literal('move'), path, to: z.number().int().nonnegative() }),
]);
const group = z.strictObject({
  label: z.string().trim().min(1).max(180),
  edits: z.array(edit).min(1).max(100),
});
export type Group = z.infer<typeof group>;

// One contract for CLI help, MCP discovery and server-side checks.
const commands = {
  list: z.strictObject({}).describe('List Studio courses, project keys and review progress.'),
  map: z
    .strictObject({ island: island.optional() })
    .describe('List islands, instructors, compatible activities and puzzle stations.'),
  guide: z
    .strictObject({ project: project.optional() })
    .describe(
      'Get the plan schema and lesson writing instructions. Generate the content yourself without an API key.',
    ),
  read: z
    .strictObject({ project, island: island.optional() })
    .describe(
      'Read the current plan, lessons, stamp, history, build names and pending proposal. Optionally read one island.',
    ),
  create: z
    .strictObject({ content: data })
    .describe(
      'Create a separate project from a brief or a draft {brief, briefing, lessons}. Never overwrites an existing project.',
    ),
  duplicate: z
    .strictObject({ project, base, title })
    .describe('Copy the current project under a new title without copying builds or review marks.'),
  restore: z
    .strictObject({ project, base, snapshot: z.string() })
    .describe('Recover a listed history snapshot as a separate project. The original stays unchanged.'),
  rename: z.strictObject({ project, base, title }).describe('Propose a title change for instructor review.'),
  propose: z
    .strictObject({ project, base, changes: z.array(group).min(1).max(100) })
    .describe(
      'Stage selectable change groups. Use set, insert, remove or move on draft fields. Pair route and lesson changes in one group. Only the instructor can apply them.',
    ),
  validate: z
    .strictObject({ project: project.optional(), content: data.optional(), pending: z.boolean().optional() })
    .describe(
      'Validate a project, its pending changes or supplied content. Return precise repair locations.',
    ),
  review: z
    .strictObject({ project, pending: z.boolean().optional() })
    .describe(
      'Get a teaching review checklist and automatic findings. You must check the facts and answers yourself.',
    ),
  preview: z
    .strictObject({
      project,
      pending: z.boolean().optional(),
      island: island.optional(),
      start: z.enum(Object.keys(starts) as Start[]).optional(),
      item: z.number().int().positive().optional(),
    })
    .describe(
      'Open a captioned preview of the draft. For a puzzle choose practice. For a 3D storyboard choose explorer with its island and page number. Page and objective numbers start at one.',
    ),
  voices: z
    .strictObject({
      project: project.optional(),
      provider: z.enum(['kokoro', 'elevenlabs']).optional(),
      creditsPerCharacter: z.number().positive().optional(),
    })
    .describe(
      'List public voices or estimate new and cached lines for a saved course. Never returns credentials.',
    ),
  sample: z
    .strictObject({
      project,
      line: z.string().min(1),
      voice: z.enum(Object.keys(localVoices)).optional(),
    })
    .describe('Prepare one local Kokoro sample of a saved line. Returns a local audio link.'),
  build: z
    .strictObject({
      project,
      approve: z.string().regex(/^[a-f0-9]{16}$/),
      audio: z.enum(['captions', 'kokoro']).optional(),
    })
    .describe('Build an instructor-approved revision locally. No paid voices or publishing. Poll status.'),
  playtest: z
    .strictObject({
      project,
      name,
      island: island.optional(),
      persona: z.enum(['first-timer', 'struggling', 'speedrunner', 'explorer']).optional(),
      layer: z.union([z.literal(1), z.literal(2)]).optional(),
      journey: z.boolean().optional(),
    })
    .describe(
      'Run a scripted player on a saved package. Set journey: true and omit island for one continuous save. This uses real controls from the title by default. Set layer: 1 to skip the title and use movement shortcuts without granting progress. Uses the answer key, not a learning assessment. Poll status for results.',
    ),
  status: z
    .strictObject({ project })
    .describe('Read build or playtest progress and the result of the latest job.'),
  export: z
    .strictObject({ project, name })
    .describe('Export a player ZIP for a saved build into that project. Private author files are excluded.'),
  benchmark: z
    .strictObject({ project })
    .describe(
      'Get the objectives and instructions for an independent benchmark writer, and the saved benchmark status. Give the writer this result only, never the lessons.',
    ),
  save_benchmark: z
    .strictObject({ project, content: data, replace: z.boolean().optional() })
    .describe(
      'Check a benchmark against the saved lessons and keep it privately in the project, outside builds. Set replace: true to change a saved one. New runs cannot be compared with runs of the old one.',
    ),
  packet: z
    .strictObject({ project, name, condition: z.enum(['baseline', 'course']) })
    .describe(
      'Write a student packet for a saved build to a new private folder. baseline has the questions only; course adds the lessons. Give each packet file to a different fresh learner with no other files or tools.',
    ),
  score: z
    .strictObject({
      project,
      name,
      responses: data.describe("The learner's first JSON response, unedited."),
      learner: z
        .string()
        .trim()
        .min(1)
        .max(120)
        .optional()
        .describe('Learner model or label, e.g. its model name.'),
    })
    .describe(
      'Score a learner response for a build and keep the run. A course run is compared with the latest baseline of the same learner. Returns totals, review items, the gain and an instructor report path.',
    ),
  judge: z
    .strictObject({
      project,
      run: z
        .string()
        .regex(/^\d+-[0-9a-f-]{36}$/)
        .describe('Run ID from score or results.'),
      judgements: z
        .record(
          z.string(),
          z.strictObject({ correct: z.boolean(), reason: z.string().trim().min(1).max(600) }),
        )
        .describe("A separate grader's verdict for each rubric item, by question ID."),
    })
    .describe(
      'Record verdicts on rubric answers from a separate grader that saw only the judge list from score. Replaces earlier verdicts for the run and rescores it.',
    ),
  results: z
    .strictObject({ project })
    .describe('List saved evaluation runs and the gain of the latest course run.'),
  backup: z
    .strictObject({ project })
    .describe(
      'Save a private, editable Studio backup of the current plan, lessons and review marks. Do not share it with players.',
    ),
};
type Command = keyof typeof commands;
const names = Object.keys(commands) as Command[];
export type EvaluationCommand = Extract<
  Command,
  'benchmark' | 'save_benchmark' | 'packet' | 'score' | 'judge' | 'results'
>;
export type Request = { [K in Command]: { name: K; args: z.infer<(typeof commands)[K]> } }[Command];

export function parseCommand(name: unknown, input: unknown): Request {
  if (typeof name !== 'string' || !Object.hasOwn(commands, name)) throw new Error('Unknown course tool.');
  const parsed = commands[name as Command].safeParse(input);
  if (!parsed.success)
    throw new Error(parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; '));
  // The schema was selected by the same key, so the argument type follows the command name.
  return { name, args: parsed.data } as Request;
}
export function describeTools() {
  return names.map((name) => {
    const schema = z.toJSONSchema(commands[name], { target: 'draft-7' });
    return {
      name,
      description: commands[name].description,
      inputSchema: { ...schema, type: 'object' as const },
    };
  });
}

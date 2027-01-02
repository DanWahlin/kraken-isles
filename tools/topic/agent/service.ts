import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { CHALLENGE_TYPES } from '../../../src/course/challenges';
import { courseZip } from '../archive';
import chapterSchema from '../../../courses/schemas/chapter.schema.json';
import { lessonGuide } from '../draft';
import { titledCourse } from '../document';
import { checkPoint, checkpoint, previewLink } from '../preview-link';
import { draftStatus, editableDocument, project, problem, Refusal, type Document } from '../projects';
import type { Job } from '../studio';
import { activities, atlas, briefSchema, checkBrief, type Draft } from '../topic';
import {
  localVoices,
  paidVoices,
  selectedVoice,
  recordingEstimate,
  supportsKokoro,
  type ScriptInfo,
} from '../voices';
import { parseCommand } from './commands';
import { candidate, pending, stage } from './changes';
import { playtest } from './playtest';
import { evaluation } from './evaluate';
import { stages, workedReview } from '../../../src/learn/explorer';
import { plots } from '../../../src/learn/plots';

interface Host {
  workspace: string;
  origin: string;
  start: (id: string, kind: Job['kind'], work: (job: Job) => Promise<string | undefined>) => void;
  job: (id: string) => Job | null;
  lines: (id: string) => ScriptInfo;
  sample: (text: string, voice: string) => Promise<string>;
  build: (
    id: string,
    payload: { approve: string; speech: 'captions' | 'kokoro' },
  ) => { started: boolean; name: string };
  live: (id: string, draft: Draft, island?: string) => Promise<{ url: string; mount: string }>;
}

function document(content: Record<string, unknown>): Document {
  const draft = 'brief' in content ? content : null;
  const brief = draft ? draft.brief : content;
  return editableDocument(brief, draft);
}

function evaluate(doc: Document) {
  const planError = problem(checkBrief, doc.brief);
  const status = draftStatus(doc.draft);
  return {
    ...status,
    valid: !planError && !!status.revision,
    planError,
    draftError: doc.draft ? status.draftError : 'Write the lessons before building.',
  };
}

function quality(doc: Document) {
  const warnings: string[] = [];
  const prompts = new Set<string>();
  for (const lesson of doc.draft?.lessons ?? []) {
    for (const { title, explorer } of lesson.sections) {
      if (!explorer) continue;
      const label = `${lesson.island}/${title}`;
      for (const warning of workedReview(explorer)) warnings.push(`${label}: ${warning}`);
    }
    for (const task of lesson.tasks) {
      for (const q of [task.practice, task.trial]) {
        const prompt = q.prompt.trim().toLowerCase();
        if (prompts.has(prompt))
          warnings.push(`${lesson.island}/${task.goal}: repeated question: ${q.prompt}`);
        prompts.add(prompt);
        if (q.explain.correct.trim() === q.explain.wrong.trim())
          warnings.push(`${lesson.island}/${task.goal}: identical feedback for right and wrong answers.`);
      }
    }
  }
  return {
    ...evaluate(doc),
    warnings,
    reviewInstructions:
      'Read the lessons in order. Verify facts, calculations, prerequisites, worked examples, feedback and progression. Apply the concept-explorer skill: trace every number to a given, measurement or calculation. Check for circular reasoning and answer leaks. Introduce symbols on the diagram before using them. Match each visual change to the narration. Explain each operation and require a new independent application. Report issues by island and objective. Propose changes; do not mark instructor review. Automated checks do not establish factual accuracy.',
  };
}

export async function agentRequest(host: Host, tool: unknown, input: unknown) {
  const { name, args } = parseCommand(tool, input);
  const id = 'project' in args ? args.project : undefined;
  const course = project(host.workspace, id ?? 'home');
  const link = (key: string) => `${host.origin}/?project=${key}`;
  function create(doc: Document) {
    const key = course.create(doc);
    return {
      project: key,
      studio: link(key),
      stamp: project(host.workspace, key).current().stamp,
      ...evaluate(doc),
    };
  }
  function current(proposed = false): Document {
    if (proposed) {
      const proposal = pending(course);
      if (!proposal) throw new Refusal(404, 'No agent changes are pending.');
      return candidate(course, proposal.base, proposal.changes);
    }
    const saved = course.current();
    if (!saved.brief) throw new Refusal(404, 'No course in this project.');
    if (saved.stale) throw new Refusal(409, 'Update the existing lessons in Studio first.');
    return { brief: saved.brief, draft: saved.draft };
  }
  switch (name) {
    case 'list':
      return {
        studio: host.origin,
        courses: course.courses().map((c) => ({ ...c, studio: link(c.key) })),
      };
    case 'map': {
      const { island } = args;
      const islands = atlas.filter((a) => !island || a.island === island);
      if (!islands.length) throw new Refusal(404, 'Unknown island.');
      return { activities, mechanics: CHALLENGE_TYPES, islands };
    }
    case 'guide':
      return {
        briefSchema,
        plots,
        explorerSchema: chapterSchema.$defs.explorer,
        instructions:
          lessonGuide(id ? current().brief : undefined) +
          `\nUse the concept-explorer skill. Select a model from explorerSchema.anyOf for lessons[i].sections[j].explorer. Each cue must occur in say. The first half of checks are guided, rounded up. Confirm every spoken measurement. Preview with start: explorer and a one-based page item.
For cable, start each worked example with a problem step: set origin (source of the known values) and unknown. Show ${stages.join(', ')} in order. To measure the angle for adjacent, insert measure after problem with six beats: A, aim, reading, level side, adjacent, x. For calculate, use five beats, one per calculator key. Each beat is a distinct phrase from say in spoken order. Introduce symbols visually before using them. Omit camera for automatic framing or select a view at the cue. Use front for precise measurements. Run and rise are in meters. Use find-<unknown> with a fresh angle (degrees) and cable (meters) for independent application.
For seasons, latitude is shared by two opposite hemispheres. Phase in degrees: 0 March equinox, 90 June solstice, 180 September equinox, 270 December solstice, 360 next March. Set tilt in degrees. Compare the same tilt in June and December, then test zero tilt. Ask which port has more daylight or a higher noon Sun. Do not supply an answer key: the model computes north, south or equal.`,
      };
    case 'read': {
      const { island } = args;
      const { brief, document: draft, stamp, revision, reviewed, stale, history, builds } = course.state();
      if (!brief) throw new Refusal(404, 'No course in this project.');
      const index = brief.route.findIndex((s) => s.island === island);
      if (island && index < 0) throw new Refusal(404, 'Island not in this course.');
      const proposal = pending(course);
      return {
        project: id,
        studio: link(course.id),
        stamp,
        revision,
        reviewed,
        stale,
        history,
        builds,
        pending: proposal && {
          id: proposal.id,
          base: proposal.base,
          labels: proposal.changes.map((g) => g.label),
        },
        ...(island
          ? { index, stop: brief.route[index], lesson: draft?.lessons.find((l) => l.island === island) }
          : { brief, draft }),
      };
    }
    case 'create':
      return create(document(args.content));
    case 'restore': {
      const { base, snapshot } = args;
      course.guard(base);
      const doc = course.snapshot(snapshot);
      return create({ brief: doc.brief, draft: doc.draft });
    }
    case 'duplicate': {
      const { base, title } = args;
      course.guard(base);
      return create(titledCourse(current(), title, true));
    }
    case 'rename':
    case 'propose': {
      const changes =
        name === 'propose'
          ? args.changes
          : [
              {
                label: 'Rename course',
                edits: [{ op: 'set' as const, path: '/brief/title', value: args.title }],
              },
            ];
      const proposal = stage(course, args.base, changes);
      return {
        pending: proposal.id,
        changes: changes.map((c) => c.label),
        studio: link(course.id),
        next: 'The instructor must review these changes in Studio. The saved course is unchanged.',
      };
    }
    case 'validate': {
      const { content, pending: proposed } = args;
      if (!!content === !!id) throw new Refusal(400, 'Specify content or project, not both.');
      if (content && proposed) throw new Refusal(400, 'Pending changes require a project.');
      return evaluate(content ? document(content) : current(proposed));
    }
    case 'review':
      return quality(current(args.pending));
    case 'preview': {
      const { pending: proposed, island, start = island ? 'arrival' : 'beginning', item = 1 } = args;
      const { draft } = current(proposed);
      if (!draft) throw new Error('Write the lessons first.');
      const point = { island: island ?? '', at: checkpoint(start, item - 1) };
      checkPoint(draft, point);
      const result = await host.live(course.id, draft, start === 'beginning' ? undefined : island);
      return {
        url: previewLink(result, point),
        studio:
          start === 'explorer'
            ? `${link(course.id)}&island=${point.island}&page=${item}#Review`
            : link(course.id),
      };
    }
    case 'voices': {
      const voices = { kokoro: localVoices, elevenlabs: paidVoices };
      if (!id) return voices;
      const { provider = 'kokoro', creditsPerCharacter = 1 } = args;
      const info = host.lines(id);
      const { lines, characters, estimatedCredits } = recordingEstimate(info, provider, creditsPerCharacter);
      return {
        voices,
        provider,
        lines,
        characters,
        estimatedCredits,
        creditsPerCharacter,
        paidGeneration: 'Studio confirmation only',
      };
    }
    case 'sample': {
      const { line, voice } = args;
      const { draft } = current();
      if (!draft || !supportsKokoro(draft.brief.language))
        throw new Error('Kokoro previews require an English draft.');
      const info = host.lines(course.id);
      const entry = info.lines.find((l) => l.id === line);
      if (!entry) throw new Error('Select a line from voices.');
      const selected = voice ?? selectedVoice(draft.voices, 'kokoro', entry.speaker);
      const url = await host.sample(entry.text, selected);
      return { url, line, voice: selected };
    }
    case 'build': {
      const { approve, audio = 'captions' } = args;
      return host.build(course.id, { approve, speech: audio });
    }
    case 'backup': {
      const { brief, draft, reviewed } = course.current();
      if (!brief) throw new Refusal(404, 'No course in this project.');
      const path = course.file(`backup-${randomUUID()}`);
      writeFileSync(path, JSON.stringify({ brief, draft, reviewed }, null, 2), { flag: 'wx', mode: 0o600 });
      return { path, private: true, studio: link(course.id) };
    }
    case 'export': {
      const { name: build } = args;
      const archive = courseZip(course.buildFolder(build));
      const path = join(course.packages, `${build}-${randomUUID()}.zip`);
      writeFileSync(path, archive, { flag: 'wx' });
      return { path, bytes: archive.length };
    }
    case 'playtest': {
      const { name: build, island, persona = 'first-timer', journey = false, layer = journey ? 2 : 1 } = args;
      if (journey && island) throw new Refusal(400, 'A journey plays the full route. Omit island.');
      const directory = course.buildFolder(build);
      if (island && !atlas.some((a) => a.island === island)) throw new Refusal(400, 'Unknown island.');
      host.start(course.id, 'playtest', (job) =>
        playtest(directory, { island, journey, persona, layer }, job),
      );
      return { started: true, project: id };
    }
    case 'benchmark':
    case 'save_benchmark':
    case 'packet':
    case 'score':
    case 'judge':
    case 'results':
      return evaluation(course, name, args);
    case 'status': {
      const job = host.job(course.id);
      if (!job || job.project !== id) return { running: false, kind: null };
      const { kind, running, started, progress, error, result, report } = job;
      return { kind, running, started, progress, error, result, report };
    }
  }
}

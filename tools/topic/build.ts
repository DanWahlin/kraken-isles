import { execFileSync } from 'node:child_process';
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
} from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { gzipSync } from 'node:zlib';
import { splitPack } from '../../src/course/split';
import { checkContent } from '../content/check';
import { packFiles } from '../course-pack/files';
import { coursePaths, ROOT } from '../course-pack/read';
import type { CastEntry } from '../voice/lines';
import { compile, write } from './compile';
import { checkDraft, hash, type Draft } from './topic';
import { selectedVoice, supportsKokoro, type VoiceProvider } from './voices';

export function revision(draft: Draft) {
  return hash(JSON.stringify(draft)).slice(0, 16);
}

function validateMedia(dir: string, spoken: boolean) {
  const read = (name: string) => JSON.parse(readFileSync(join(dir, name), 'utf8'));
  const lips = read('lipsync.json').lines;
  for (const line of read('manifest.json').lines) {
    const { id, text, speaker, duration, words } = line;
    if (!(duration > 0) || read(`${id}.json`).text !== text)
      throw new Error(`Missing or stale caption: ${id}`);
    if (!spoken) continue;
    for (const ext of ['webm', 'm4a'])
      if (!statSync(join(dir, `${id}.${ext}`)).size) throw new Error(`Empty ${ext} audio: ${id}`);
    if (
      !words.length ||
      words.some(
        (w: { start: number; end: number }) =>
          !(w.start >= 0 && w.end >= w.start && w.end <= duration + 0.001),
      )
    )
      throw new Error(`Invalid speech timing: ${id}`);
    if (speaker !== 'Wingman' && !lips[id]) throw new Error(`Missing mouth cues: ${id}`);
  }
}

export function buildPackage(
  draft: Draft,
  destination: string,
  approval: string,
  speech: boolean | VoiceProvider,
  apiKey?: string,
) {
  checkDraft(draft);
  if (approval !== revision(draft))
    throw new Error('Review the current draft and supply its --approve value.');
  const out = resolve(destination);
  if (existsSync(out)) throw new Error(`Choose a new output folder: ${out} already exists.`);
  mkdirSync(dirname(out), { recursive: true });
  const root = mkdtempSync(join(dirname(out), '.topic-'));
  try {
    const { id } = draft.brief;
    const paths = coursePaths(id, root);
    cpSync(join(ROOT, 'courses/schemas'), join(root, 'courses/schemas'), { recursive: true });
    const { meta, lines } = compile(draft, paths.dir);
    const voice = (script: string, ...args: string[]) =>
      execFileSync(
        process.execPath,
        ['--import', 'tsx', `tools/voice/${script}.ts`, '--course', id, ...args],
        {
          cwd: ROOT,
          env: { ...process.env, KRAKEN_PACK_ROOT: root },
          ...(args.includes('--eleven-key-stdin')
            ? { input: apiKey, stdio: ['pipe', 'inherit', 'inherit'] as ['pipe', 'inherit', 'inherit'] }
            : { stdio: 'inherit' }),
        },
      );
    const check = () => {
      const issues = checkContent(root, {}, id);
      if (issues.length) throw new Error(issues.map((x) => `${x.file} ${x.path} ${x.message}`).join('\n'));
    };
    // Run all content and budget checks with free captions before any billable operation.
    voice('generate');
    check();
    const { core, parts } = splitPack(meta, packFiles(paths.dir));
    function emit(filename: string, value: unknown, limit: number) {
      const json = JSON.stringify(value);
      if (gzipSync(json).length > limit * 1024 || Buffer.byteLength(json) > (limit === 48 ? 512 : 256) * 1024)
        throw new Error(`${filename} exceeds its ${limit} KiB compressed package budget`);
      write(join(paths.public, filename), json);
    }
    emit('core.json', core, 48);
    for (const [chapter, part] of Object.entries(parts)) emit(`parts/${chapter}.json`, part, 28);
    if (Buffer.byteLength(JSON.stringify(meta)) > 65536) throw new Error('course.json exceeds 64 KiB');
    if (speech) {
      if (speech === 'elevenlabs' && !apiKey) throw new Error('Set your ElevenLabs API key before building.');
      if (speech === 'kokoro' && !supportsKokoro(draft.brief.language))
        throw new Error('These Kokoro voices support English courses only.');
      const cast: Record<string, CastEntry> =
        speech === true
          ? JSON.parse(readFileSync(join(coursePaths().dir, 'voice/cast.json'), 'utf8')).speakers
          : {};
      const speakers = Object.fromEntries(
        lines.map(({ speaker }) => {
          if (typeof speech === 'string')
            return [speaker, { tts: speech, voice: selectedVoice(draft.voices, speech, speaker) }];
          if (!cast[speaker]) throw new Error(`Missing voice for ${speaker}`);
          return [speaker, cast[speaker]];
        }),
      );
      if (!existsSync(join(ROOT, '.tools/rhubarb', process.platform === 'win32' ? 'rhubarb.exe' : 'rhubarb')))
        throw new Error('Run npm run toolchain for Rhubarb first.');
      for (const command of ['ffmpeg', 'ffprobe']) execFileSync(command, ['-version'], { stdio: 'ignore' });
      if (speech === true && Object.values(speakers).some((s) => s.tts === 'elevenlabs')) {
        execFileSync('elevenlabs', ['--version'], { stdio: 'ignore' });
        execFileSync('elevenlabs', ['auth', 'status'], { stdio: 'ignore' });
      }
      meta.voice = true;
      write(paths.course, meta);
      write(join(paths.dir, 'voice/cast.json'), { speakers });
      voice('generate', ...(speech === 'elevenlabs' ? ['--eleven-key-stdin'] : []));
      voice('lipsync');
      check();
    }
    voice('generate', '--check');
    validateMedia(paths.voice, !!speech);
    write(join(paths.public, 'course.json'), meta);
    // Compatibility for authors who open topic.json directly. Never publish private writing guidance.
    const portable = structuredClone(draft);
    for (const stop of portable.brief.route) for (const goal of stop.goals) delete goal.guidance;
    write(join(paths.public, 'topic.json'), portable);
    renameSync(paths.public, out);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

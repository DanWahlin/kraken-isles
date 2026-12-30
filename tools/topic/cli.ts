import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { buildPackage, revision } from './build';
import { CHALLENGE_TYPES } from '../../src/course/challenges';
import { draftPrompt, generateDraft } from './draft';
import { startPreview } from './preview';
import { reviewPage, startStudio } from './studio';
import { activities, atlas, checkBrief, checkDraft, review } from './topic';

const {
  positionals: [cmd, input, out],
  values,
} = parseArgs({
  allowPositionals: true,
  options: {
    approve: { type: 'string' },
    speech: { type: 'boolean' },
    kokoro: { type: 'boolean' },
    'eleven-key-stdin': { type: 'boolean' },
    port: { type: 'string' },
  },
});
const read = (path: string): unknown => JSON.parse(readFileSync(path, 'utf8'));
if (cmd === 'map')
  console.log(JSON.stringify({ activities, mechanics: CHALLENGE_TYPES, islands: atlas }, null, 2));
else if (cmd === 'preview' && input) {
  const { url } = await startPreview(input, Number(values.port ?? 5301));
  console.log(`Course list with the built-in courses: ${url}`);
  console.log(`This course only: ${url}?package=/__lesson/`);
} else if (cmd === 'studio') {
  await startStudio(input ?? 'tmp/studio', Number(values.port ?? 5310));
} else if ((cmd === 'draft' || cmd === 'prompt') && input) {
  const file = read(input);
  const brief = file && typeof file === 'object' && 'brief' in file ? file.brief : file;
  checkBrief(brief);
  if (cmd === 'prompt') console.log(draftPrompt(brief));
  else {
    if (!out || existsSync(out)) throw new Error('Choose a new draft filename.');
    const draft = await generateDraft(brief);
    writeFileSync(out, JSON.stringify(draft, null, 2) + '\n', { flag: 'wx' });
    console.log(`Edit ${out}, then run npm run topic -- review ${out}`);
    checkDraft(draft);
  }
} else if ((cmd === 'review' || cmd === 'build') && input) {
  const draft = read(input);
  checkDraft(draft);
  if (cmd === 'review') {
    console.log(review(draft));
    if (out) {
      writeFileSync(out, reviewPage(draft), { flag: 'wx' });
      console.log(`Open ${out} to edit and download the draft.`);
    }
    console.log(`\nAfter you approve this content: --approve=${revision(draft)}`);
  } else {
    if (!out) throw new Error('Specify a new package folder.');
    const paid = values['eleven-key-stdin'];
    if ([paid, values.kokoro, values.speech].filter(Boolean).length > 1)
      throw new Error('Choose one speech provider.');
    buildPackage(
      draft,
      out,
      values.approve ?? '',
      paid ? 'elevenlabs' : values.kokoro ? 'kokoro' : !!values.speech,
      paid ? readFileSync(0, 'utf8').trim() : undefined,
    );
    console.log(`Package ready. Run npm run topic -- preview ${out}`);
  }
} else
  throw new Error(
    'Use studio [WORKSPACE] [--port=5310] | map | prompt BRIEF | draft BRIEF NEW_FILE | review DRAFT [NEW_HTML] | build DRAFT NEW_FOLDER --approve=HASH [--kokoro|--speech] | preview FOLDER',
  );

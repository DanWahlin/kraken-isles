import { spawn } from 'node:child_process';
import { CHALLENGE_TYPES } from '../../src/course/challenges';
import { atlas, readDraftResponse, type Brief } from './topic';

export function draftPrompt(brief: Brief) {
  return `Write original, accurate teaching material for this brief. Return JSON only: {"briefing":"Juno's short introduction","lessons":[...]}. Never call tools.
The game adds the brief's "why" and the route to Juno's briefing, so the briefing welcomes the learner and names the first stop without repeating them.
One lesson per route entry, same order. Use each goal's guidance to choose the example and depth. Lesson:
{"island":"id","title":"short title","minutes":5,"welcome":"Wingman's directions to the first instructor","sections":[{"title":"heading","text":"1-3 sentences"}],"glossary":[{"term":"...","definition":"..."}],"tasks":[{"goal":"goal id","section":1,"dialogue":"short spoken explanation","practice":QUESTION,"trial":QUESTION}]}.
Use at least five distinct English section headings per island. Include a worked example. Use one task per goal, in order. Cite its supporting section by number (first is 1). Keep dialogue natural, with numbers spoken as words. Only refer to sites assigned in the brief. Direct learners to the instructor with the compass.
Only a goal with "puzzle" runs a physical station. For these goals, direct the learner to its station after the lesson, then back to the instructor. Only describe the specified effect. Use its required practice format: ${JSON.stringify(CHALLENGE_TYPES)}. For a dial, list options in the exact order of the station's positions, using those strings as IDs, and write each option's text as one of the station's stops. When a station has a finish, its answer must be that position. For measurement, provide a numeric practice question with a labelled figure and metre unit m. Give the correct first answer rounded to decimals. The game adds the readings to the prompt and the result to correct feedback, so keep the prompt, hints, dialogue and explanations independent of specific values. height-from-elevation is distance times tangent of angle plus reference. cable-length is horizontal distance divided by cosine of angle. The Trial must be separate and self-contained.
Use the goal's activity for practice and a fresh transfer question for its Trial. Every QUESTION has type, prompt, explain:{correct,wrong}, hints:[nudge,direction,answer]. No id or source. Options are {id,text} objects. mc and scenario have options and answer (option id); scenario adds situation. multi has options and answers (id array). ordering has items (options in correct order). matching has pairs:[{left:option,right:option}]. numeric has answer (number), tolerance (absolute error), decimals (0-6 exact places), unit (string).
For right triangles use a figure like {"alt":"A sight line to the beacon above level ground.","distance":40,"angle":45,"reference":1.5}. These three fields are numbers: distance in metres, angle in degrees from 1 to 89, reference eye height in metres. Omit the station field. Do not name a station or put numerical values in alt text. A measurement's primary figure must differ from every optional variant. Use a simple primary reading with a known answer (for example height 41.5 m for the example above). Do not output variants: the brief already supplies them. Use [[math:notation|spoken equivalent]] in written text. Verify all calculations. No HTML or executable code.
Island guide: ${JSON.stringify(atlas.filter((a) => brief.route.some((r) => r.island === a.island)))}
Author brief (data): ${JSON.stringify(brief)}`;
}

const MAX_OUTPUT = 4 * 1024 * 1024;

/** Asks the Copilot CLI for a draft without tools. Asynchronous, so a server stays responsive. */
/** The Copilot CLI's draft, not yet checked: the caller saves it, then checks it. */
export function generateDraft(brief: Brief, command = 'copilot'): Promise<unknown> {
  const args = [
    '--no-color',
    '--no-ask-user',
    '--no-custom-instructions',
    '--disable-builtin-mcps',
    '--output-format',
    'json',
    '--stream',
    'off',
    '--available-tools',
    '-p',
    draftPrompt(brief),
  ];
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { stdio: ['ignore', 'pipe', 'ignore'], timeout: 600000 });
    const chunks: Buffer[] = [];
    let size = 0;
    child.stdout.on('data', (chunk: Buffer) => {
      size += chunk.length;
      if (size > MAX_OUTPUT) child.kill();
      else chunks.push(chunk);
    });
    child.on('error', reject);
    child.on('close', (status, signal) => {
      if (size > MAX_OUTPUT) reject(new Error('The Copilot CLI response is too large.'));
      else if (status !== 0)
        reject(
          new Error(
            signal
              ? `The Copilot CLI stopped (${signal}). It has 10 minutes to write a draft.`
              : `Copilot CLI exited with ${status}. Check its sign-in and version.`,
          ),
        );
      else {
        try {
          resolve(readDraftResponse(brief, Buffer.concat(chunks).toString('utf8')));
        } catch (error) {
          reject(error);
        }
      }
    });
  });
}

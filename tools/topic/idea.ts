import { CHALLENGE_TYPES } from '../../src/course/challenges';
import { atlas, briefSchema, checkBrief, readModelJson, type Brief } from './topic';

export interface AiSettings {
  endpoint: string;
  model: string;
  key: string;
}

const defaults = { version: 1, language: 'en', copyright: 'Course author', license: 'All rights reserved' };

export function aiConnection({ endpoint, model }: Record<string, unknown>) {
  const url = typeof endpoint === 'string' && URL.canParse(endpoint) ? new URL(endpoint) : null;
  if (
    !url ||
    (url.protocol !== 'https:' &&
      !(url.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname))) ||
    url.username ||
    url.password ||
    url.search ||
    url.hash
  )
    throw new Error(
      'Enter an HTTPS endpoint without credentials, query or fragment. HTTP is only for localhost.',
    );
  if (typeof model !== 'string' || !model.trim()) throw new Error('Enter the model ID.');
  url.pathname = url.pathname.replace(/\/+$/, '');
  if (url.pathname === '/') url.pathname = '/v1';
  if (!url.pathname.endsWith('/chat/completions')) url.pathname += '/chat/completions';
  return { endpoint: url.href, model: model.trim() };
}

export function aiSettings(input: Record<string, unknown>): AiSettings {
  const connection = aiConnection(input);
  const { key } = input;
  if (typeof key !== 'string' || !/^[!-~]+$/.test(key.trim())) throw new Error('Enter a valid API key.');
  return { ...connection, key: key.trim() };
}

function instructions() {
  const islands = atlas.map(({ island, name, instructors, stations }) => ({
    island,
    name,
    instructors: instructors.map((n) => n.id),
    stations: stations.map(({ site, npc, effect, mechanics }) => ({ site, npc, effect, mechanics })),
  }));
  return `Create an editable Kraken Isles course brief from the author's idea. Return one JSON object matching this schema, not a draft, wrapper or Markdown:
${JSON.stringify(briefSchema)}
Use a short title, a one-line tagline, a description of what players do, why the topic matters, and an audience with prerequisites. Do not invent a rights holder or grant a license. Unless the author specifies otherwise, use ${JSON.stringify(defaults)}.
Plan a logical route with each island at most once. Give each goal a globally unique id, a measurable objective starting with a verb, concrete guidance for the lesson writer, and one instructor id from its island as npc. Use the exact ids in this guide:
${JSON.stringify(islands)}
Include a playable puzzle where it fits. Choose a station on the same island, use its exact npc and site, and use each station only once. Set puzzle to {"mechanic":"choice","difficulty":"guided"} or another allowed mechanic and difficulty (guided, standard, expert). Match activity to mechanic: ${JSON.stringify(CHALLENGE_TYPES)}. Only for measurement add rule "height-from-elevation" or "cable-length" inside puzzle. For conversation goals omit site and puzzle. No HTML or code.`;
}

export async function askModel(
  { endpoint, model, key }: AiSettings,
  system: string,
  prompt: string,
): Promise<unknown> {
  const signal = AbortSignal.timeout(300_000);
  const response = await fetch(endpoint, {
    method: 'POST',
    headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
    redirect: 'error',
    signal,
    body: JSON.stringify({
      model,
      messages: [
        { role: 'system', content: system },
        { role: 'user', content: prompt },
      ],
    }),
  }).catch(() => {
    throw new Error(
      signal.aborted ? 'The AI request timed out.' : 'Cannot reach the AI endpoint. Check the URL.',
    );
  });
  if (!response.ok || !response.body) {
    await response.body?.cancel();
    if (response.status === 401 || response.status === 403)
      throw new Error('Check the API key and model access.');
    if (response.status === 429) throw new Error('The AI service reached its usage limit. Try again later.');
    throw new Error(`The AI service returned HTTP ${response.status}. Check the endpoint and model.`);
  }

  // Do not return raw provider errors or JSON parser excerpts to the browser.
  try {
    const chunks: Uint8Array[] = [];
    let size = 0;
    for await (const chunk of response.body) {
      size += chunk.byteLength;
      if (size > 1024 * 1024) throw new Error('Response too large');
      chunks.push(chunk);
    }
    const content = JSON.parse(Buffer.concat(chunks).toString('utf8'))?.choices?.[0]?.message?.content;
    if (typeof content !== 'string') throw new Error('Missing message');
    const answer = readModelJson(content);
    if (key.length >= 8 && JSON.stringify(answer).includes(key)) throw new Error('Unexpected credentials');
    return answer;
  } catch {
    if (signal.aborted) throw new Error('The AI request timed out.');
    throw new Error('The AI service did not return usable JSON. Try a shorter or more specific request.');
  }
}

export async function proposeBrief(settings: AiSettings, prompt: string): Promise<Brief> {
  const answer = await askModel(settings, instructions(), prompt);
  let brief = answer && typeof answer === 'object' && 'brief' in answer ? answer.brief : answer;
  if (brief && typeof brief === 'object' && !Array.isArray(brief)) brief = { ...defaults, ...brief };
  checkBrief(brief);
  return brief;
}

/** Apply only the requested part of a proposed plan. Never let an assistant rewrite unrelated work. */
export async function suggest(
  settings: AiSettings,
  brief: Brief,
  action: string,
  island: number,
  goal: number,
) {
  const plan = structuredClone(brief);
  const stop = plan.route[island];
  const target = stop?.goals[goal];
  if (action === 'check') {
    const answer = await askModel(
      settings,
      'Review the course plan for missing prerequisites, repetition, gaps and difficulty. Return JSON {"feedback":"specific observations and recommendations in plain text"}.',
      JSON.stringify(plan),
    );
    if (
      !answer ||
      typeof answer !== 'object' ||
      !('feedback' in answer) ||
      typeof answer.feedback !== 'string' ||
      !answer.feedback.trim()
    )
      throw new Error('The provider did not return a course review.');
    return { feedback: answer.feedback };
  }
  const request =
    action === 'island'
      ? 'Add one new island at the end, building on the previous objectives.'
      : action === 'objective'
        ? 'Improve only the measurable objective and guidance'
        : action === 'activity'
          ? 'Suggest a compatible playable station, instructor and puzzle'
          : action === 'difficulty'
            ? 'Adapt the difficulty and teaching guidance to this audience'
            : null;
  if (!request || (action !== 'island' && !target)) throw new Error('Select an objective first.');
  const proposal = await proposeBrief(
    settings,
    `${request}${action === 'island' ? '' : ` for goal ${target.id} on ${stop.island}`}. Return the complete updated brief, preserving existing IDs and order. Plan: ${JSON.stringify(plan)}`,
  );
  if (action === 'island') {
    const extra = proposal.route.find((r) => !plan.route.some((s) => s.island === r.island));
    if (!extra) throw new Error('No new island was suggested.');
    plan.route.push(extra);
  } else {
    const next = proposal.route.find((r) => r.island === stop.island)?.goals.find((g) => g.id === target.id);
    if (!next) throw new Error('The AI did not return the selected objective.');
    if (action === 'objective') target.objective = next.objective;
    if (action === 'activity') {
      target.npc = next.npc;
      target.site = next.site;
      target.puzzle = next.puzzle;
      target.activity = next.activity;
    } else {
      if (next.guidance) target.guidance = next.guidance;
      if (action === 'difficulty' && target.puzzle && next.puzzle)
        target.puzzle.difficulty = next.puzzle.difficulty;
    }
  }
  checkBrief(plan);
  return { brief: plan };
}

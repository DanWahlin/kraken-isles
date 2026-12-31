import { readFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { callStudio } from './client';
import { describeTools } from './commands';

try {
  const {
    positionals: [name = 'help', json, ...extra],
    values,
  } = parseArgs({
    allowPositionals: true,
    options: { port: { type: 'string' }, input: { type: 'string' } },
  });
  if (extra.length) throw new Error('Supply one JSON object after the tool name.');
  if (values.input && json !== undefined) throw new Error('Supply JSON or --input, not both.');
  const raw = values.input ? readFileSync(values.input === '-' ? 0 : values.input, 'utf8') : json;
  const result =
    name === 'help'
      ? { tools: describeTools() }
      : await callStudio(Number(values.port ?? 5310), name, raw ? JSON.parse(raw) : {});
  console.log(JSON.stringify({ ok: true, result }));
} catch (error) {
  console.log(
    JSON.stringify({
      ok: false,
      error:
        error instanceof SyntaxError
          ? 'Invalid JSON input.'
          : error instanceof Error
            ? error.message
            : String(error),
    }),
  );
  process.exitCode = 1;
}

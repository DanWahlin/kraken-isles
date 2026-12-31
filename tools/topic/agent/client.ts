import { parseCommand } from './commands';

/** Local transport only. The short-lived agent capability never enters a tool result or a file. */
export async function callStudio(port: number, name: string, args: unknown) {
  if (!Number.isInteger(port) || port < 1 || port > 65535)
    throw new Error('Choose a valid local Studio port.');
  const input = parseCommand(name, args).args;
  const url = `http://127.0.0.1:${port}/agent`;
  const options = { redirect: 'error', credentials: 'omit', signal: AbortSignal.timeout(120_000) } as const;
  const headers = { 'X-Kraken-Agent': '1' };
  const hello = await fetch(url, { ...options, headers }).catch(() => {
    throw new Error(`Start Course Studio with npm run topic -- studio --port=${port}, then try again.`);
  });
  const capability = hello.headers.get('x-course-session');
  if (!hello.ok || !capability)
    throw new Error(`No compatible Course Studio on port ${port}. Restart Studio.`);
  const response = await fetch(url, {
    ...options,
    method: 'POST',
    headers: { ...headers, 'Content-Type': 'application/json', 'X-Course-Session': capability },
    body: JSON.stringify({ name, input }),
  });
  const result = await response.json();
  if (!response.ok) throw new Error(result.error ?? `Studio request failed (${response.status}).`);
  return result;
}

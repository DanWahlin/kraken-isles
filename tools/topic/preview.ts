import { createReadStream, existsSync, realpathSync, statSync } from 'node:fs';
import { join, sep } from 'node:path';

/** Serves the game with one built package at /__lesson/. Returns the course list's URL. */
export async function startPreview(directory: string, port = 5301, mount = '/__lesson/') {
  const root = realpathSync(directory);
  for (const file of ['course.json', 'core.json', 'voice/manifest.json']) statSync(join(root, file));
  const { createServer } = await import('vite');
  const server = await createServer({
    server: { host: '127.0.0.1', port, strictPort: true, hmr: false },
    plugins: [
      {
        name: 'topic-preview',
        transformIndexHtml() {
          return mount.startsWith('/__studio__/')
            ? [
                {
                  tag: 'script',
                  attrs: { type: 'module', src: '/src/dev/studio-toolbar.ts' },
                  injectTo: 'body',
                },
              ]
            : [];
        },
        configureServer(s) {
          // The site's catalog lists the package, so the course list shows it beside the built-in courses.
          s.middlewares.use('/catalog.json', (_req, res) => {
            res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
            res.end(JSON.stringify({ packages: [{ url: mount }] }));
          });
          s.middlewares.use(mount.slice(0, -1), (req, res) => {
            const path = req.url?.split('?')[0] ?? '';
            const mime: Record<string, string> = {
              json: 'application/json',
              md: 'text/plain',
              webm: 'audio/webm',
              m4a: 'audio/mp4',
            };
            const ext = path.split('.').pop()!;
            const type =
              path === '/course/LICENSE' ? 'text/plain' : Object.hasOwn(mime, ext) ? mime[ext] : null;
            const file = join(root, path);
            if (
              !/^\/(?:[\w-]+\/)*[\w.-]+$/.test(path) ||
              !type ||
              path === '/topic.json' ||
              !existsSync(file) ||
              !realpathSync(file).startsWith(root + sep) ||
              !statSync(file).isFile()
            ) {
              res.writeHead(404).end();
              return;
            }
            res.writeHead(200, {
              'Content-Type': type,
              'Cache-Control': 'no-store',
              'X-Content-Type-Options': 'nosniff',
            });
            createReadStream(file)
              .on('error', (e) => res.destroy(e))
              .pipe(res);
          });
        },
      },
    ],
  });
  await server.listen();
  return { url: server.resolvedUrls!.local[0], close: () => server.close() };
}

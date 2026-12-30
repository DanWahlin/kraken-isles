import { MAX_ARCHIVE_BYTES } from './archive';
import { unpackCourse } from './unpack';
import { addOwnPackage, ownPackages, PLAYABLE_IDS } from './catalog';
import { AddCourseError, checkImportedPackage } from './published';

// All readers (including audio and links to the source lessons) use the same folder URLs as hosted packs.
async function enableImports() {
  const workers = navigator.serviceWorker;
  await workers.register(import.meta.env.DEV ? './sw.js?imports' : './sw.js');
  if (workers.controller) return;
  await new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => {
      cleanup();
      reject(new AddCourseError('Reload the game to enable ZIP import.'));
    }, 10000);
    function cleanup() {
      clearTimeout(timer);
      workers.removeEventListener('controllerchange', ready);
    }
    function ready() {
      cleanup();
      resolve();
    }
    workers.addEventListener('controllerchange', ready);
  });
}

export async function importCourseZip(file: File) {
  if (!navigator.serviceWorker || !window.caches || !crypto.subtle)
    throw new AddCourseError('ZIP import needs browser storage and HTTPS or localhost.');
  if (file.size > MAX_ARCHIVE_BYTES) throw new AddCourseError('Choose a course ZIP no larger than 64 MiB.');
  const data = await file.arrayBuffer();
  const digest = await crypto.subtle.digest('SHA-256', data);
  const id = Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
  const base = new URL(`./__course_zip__/${id}/`, location.href).href;
  if (ownPackages().some((p) => p.url === base && p.id))
    throw new AddCourseError('That course is already on your list.');
  let files;
  try {
    files = unpackCourse(new Uint8Array(data));
  } catch (error) {
    if (error instanceof Error) throw new AddCourseError(error.message);
    throw new AddCourseError('Could not read that ZIP. Download the course pack from Studio again.');
  }
  await enableImports();
  const cache = await caches.open(base);
  try {
    for (const [path, bytes] of Object.entries(files)) {
      if (path === 'topic.json') continue;
      const type = path.endsWith('.json')
        ? 'application/json'
        : path.endsWith('.webm')
          ? 'audio/webm'
          : path.endsWith('.m4a')
            ? 'audio/mp4'
            : 'text/plain; charset=utf-8';
      await cache.put(
        base + path,
        new Response(bytes, {
          headers: {
            'Content-Type': type,
            'X-Content-Type-Options': 'nosniff',
            'Content-Security-Policy': "default-src 'none'",
          },
        }),
      );
    }
    const course = await checkImportedPackage(base);
    for (const chapter of course.source.chapters) {
      if (!files[`course/${chapter.short}/README.md`]?.length) throw new Error('Missing lesson source.');
    }
    const manifest = JSON.parse(new TextDecoder().decode(files['voice/manifest.json']));
    if (!Array.isArray(manifest.lines) || !manifest.lines.length) throw new Error('Missing captions.');
    for (const { id } of manifest.lines) {
      for (const ext of course.voice !== false ? ['json', 'webm', 'm4a'] : ['json']) {
        if (!files[`voice/${id}.${ext}`]?.length) throw new Error('Missing voice file.');
      }
    }
    if (PLAYABLE_IDS.includes(course.id)) throw new AddCourseError('That course is already on your list.');
    addOwnPackage(base, course);
    return { base, course };
  } catch (error) {
    await caches.delete(base);
    if (error instanceof AddCourseError) throw error;
    if (error instanceof DOMException && error.name === 'QuotaExceededError')
      throw new AddCourseError('Not enough browser storage. Remove another imported course first.');
    throw new AddCourseError('This course is incomplete or invalid. Download a new ZIP from Course Studio.');
  }
}

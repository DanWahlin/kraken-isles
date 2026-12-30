import { execFile } from 'node:child_process';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { zipSync } from 'fflate';
import {
  checkArchiveFiles,
  MAX_ARCHIVE_BYTES,
  MAX_ARCHIVE_FILES,
  packageFile,
} from '../../src/course/archive';

export function courseZip(directory: string) {
  const files: Record<string, Uint8Array> = {};
  let bytes = 0,
    count = 0;
  function collect(prefix: string) {
    for (const item of readdirSync(join(directory, prefix), { withFileTypes: true }).sort((a, b) =>
      a.name < b.name ? -1 : a.name > b.name ? 1 : 0,
    )) {
      const path = prefix + item.name;
      if (item.isDirectory() && /^(?:parts|voice|course|course\/ch\d\d)$/.test(path)) collect(path + '/');
      if (!item.isFile() || !packageFile(path) || path === 'topic.json') continue;
      bytes += statSync(join(directory, path)).size;
      if (++count > MAX_ARCHIVE_FILES || bytes > MAX_ARCHIVE_BYTES)
        throw new Error('This course is too large for ZIP import. Share the package folder instead.');
      files[path] = readFileSync(join(directory, path));
    }
  }
  collect('');
  checkArchiveFiles(files);
  // Stable ZIP timestamps keep re-imports of this build on the same saved voyage.
  const archive = zipSync(files, { level: 1, mtime: new Date(2000, 0, 1) });
  if (archive.byteLength > MAX_ARCHIVE_BYTES)
    throw new Error('This ZIP exceeds 64 MiB. Share the package folder instead.');
  return archive;
}

export async function openFolder(directory: string) {
  const command =
    process.platform === 'darwin' ? 'open' : process.platform === 'win32' ? 'explorer.exe' : 'xdg-open';
  await promisify(execFile)(command, [directory]);
}

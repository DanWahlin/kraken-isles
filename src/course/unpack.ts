import { unzipSync } from 'fflate';
import { checkArchiveFiles, MAX_ARCHIVE_BYTES, MAX_ARCHIVE_FILES, packageFile } from './archive';

export function unpackCourse(data: Uint8Array) {
  const paths = new Set<string>();
  let bytes = 0;
  if (data.length > MAX_ARCHIVE_BYTES) throw new Error('Choose a course ZIP no larger than 64 MiB.');
  const files = unzipSync(data, {
    filter({ name, size, originalSize, compression }) {
      if (!packageFile(name) || paths.has(name) || (!compression && size !== originalSize))
        throw new Error('Choose a ZIP from Course Studio with the course files at the top level.');
      paths.add(name);
      bytes += originalSize;
      if (!Number.isSafeInteger(bytes) || bytes > MAX_ARCHIVE_BYTES || paths.size > MAX_ARCHIVE_FILES)
        throw new Error('This course exceeds the import limit of 64 MiB or 2,048 files.');
      return true;
    },
  });
  checkArchiveFiles(files);
  return files;
}

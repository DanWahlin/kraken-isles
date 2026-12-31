/** The portable package is data, never a site or a project directory. */
export const MAX_ARCHIVE_BYTES = 64 * 1024 * 1024;
export const MAX_ARCHIVE_FILES = 2048;

export function checkArchiveFiles(files: Record<string, Uint8Array>) {
  for (const name of [
    'course.json',
    'core.json',
    'course/README.md',
    'voice/manifest.json',
    'voice/lipsync.json',
  ]) {
    if (!files[name]?.length) throw new Error(`Incomplete course ZIP. Missing ${name}.`);
  }
}

export function packageFile(path: string): boolean {
  return /^(?:(?:course|core|topic)\.json|parts\/[\w-]+\.json|course\/(?:LICENSE|GLOSSARY\.md|(?:ch\d\d\/)?README\.md)|voice\/[\w-]+(?:\.[\w-]+)*\.(?:json|m4a|webm))$/.test(
    path,
  );
}

export function importedBase(url: string): boolean {
  return (
    /\/__course_zip__\/[a-f0-9]{64}\/$/.test(url) &&
    url.startsWith(new URL('./__course_zip__/', location.href).href)
  );
}

import type { VoiceLineDefinition } from '../voice/lines';

/** Only public voice choices belong in a draft. Keys stay on the Studio server. */
export const localVoices = {
  af_heart: 'Heart · American English',
  bf_emma: 'Emma · British English',
  bm_daniel: 'Daniel · British English',
};
export const paidVoices = {
  EXAVITQu4vr4xnSDxMaL: 'Sarah',
  XB0fDUnXU5powFXDhCwa: 'Charlotte',
  onwK4e9ZLuTAKqWW03F9: 'Daniel',
  JBFqnCBsd6RMkjVDRZzb: 'George',
};
export const audioModes = {
  captions: 'Captions only',
  kokoro: 'Free voices · Kokoro',
  elevenlabs: 'Premium voices · ElevenLabs',
};
export type AudioMode = keyof typeof audioModes;
export type VoiceProvider = Exclude<AudioMode, 'captions'>;
export type Casting = Partial<Record<VoiceProvider, Record<string, string>>>;
export type RecordingStatus = 'cached' | 'reuse' | 'record';
export type ScriptInfo = {
  lines: readonly VoiceLineDefinition[];
  revision: string;
} & Record<VoiceProvider, readonly RecordingStatus[]>;

export function supportsKokoro(language: string) {
  return /^en(?:-|$)/.test(language);
}

export function recordingEstimate(info: ScriptInfo, provider: VoiceProvider, rate: number) {
  const lines = info.lines.map((line, i) => ({ ...line, status: info[provider][i] }));
  const pending = lines.filter((line) => line.status === 'record');
  const characters = pending.reduce((sum, line) => sum + [...line.text].length, 0);
  return {
    lines,
    pending,
    characters,
    estimatedCredits: provider === 'kokoro' ? 0 : Math.ceil(characters * rate),
  };
}
const daniel = new Set(
  'Wingman Ezra Bo Pim Tobias Anders Oren Pell Oak Fen Rook Stroud Arlo Aidan Ewan Fergus Idris Samir Nikos Doran Tobin Ansel Silas'.split(
    ' ',
  ),
);
const emma = new Set('Juno Mina Saffi Lyra Hester Elspeth Brigid Paloma Thea Greta'.split(' '));
export function selectedVoice(cast: Casting | undefined, provider: VoiceProvider, speaker: string) {
  const assigned = cast?.[provider]?.[speaker];
  if (assigned && Object.hasOwn(provider === 'kokoro' ? localVoices : paidVoices, assigned)) return assigned;
  if (provider === 'kokoro')
    return daniel.has(speaker) ? 'bm_daniel' : emma.has(speaker) ? 'bf_emma' : 'af_heart';
  return daniel.has(speaker)
    ? 'onwK4e9ZLuTAKqWW03F9'
    : emma.has(speaker)
      ? 'XB0fDUnXU5powFXDhCwa'
      : 'EXAVITQu4vr4xnSDxMaL';
}

export function buildName(name: string, mode: AudioMode) {
  return mode === 'captions' ? name : `${name}-${mode}`;
}

import type { KokoroTTS } from 'kokoro-js';
import { localVoices } from '../topic/voices';
import { ELEVENLABS_MODEL } from './lines';
import type { WordTiming } from '../../src/audio/voice/alignment';

let model: Promise<KokoroTTS> | undefined;
function isVoice(id: string): id is keyof typeof localVoices {
  return Object.hasOwn(localVoices, id);
}

/** Kokoro supplies audio but no word boundaries. Estimate within each synthesized sentence;
 * Rhubarb derives mouth cues independently from the actual recording. */
export async function kokoro(text: string, voice: string) {
  if (!isVoice(voice)) throw new Error('Choose a Kokoro voice.');
  model ??= import('kokoro-js')
    .then(({ KokoroTTS }) =>
      KokoroTTS.from_pretrained('onnx-community/Kokoro-82M-v1.0-ONNX', { device: 'cpu', dtype: 'q8' }),
    )
    .catch(() => {
      model = undefined;
      throw new Error('Kokoro could not load. Connect to the internet for its first model download.');
    });
  const tts = await model;
  const chunks: Float32Array[] = [];
  const words: WordTiming[] = [];
  let samples = 0;
  const phrases = text
    .trim()
    .split(/(?<=[.!?])\s+/)
    .flatMap((sentence) => {
      const groups: string[] = [];
      for (const word of sentence.split(/\s+/)) {
        const last = groups.at(-1);
        if (word.length > 250) throw new Error('Shorten the long word in this spoken line.');
        if (!last || last.length + word.length >= 250) groups.push(word);
        else groups[groups.length - 1] += ' ' + word;
      }
      return groups;
    });
  for (const phrase of phrases) {
    const { audio, sampling_rate } = await tts.generate(phrase, { voice });
    if (!audio.length || sampling_rate !== 24000) throw new Error('Kokoro returned invalid audio.');
    const tokens = phrase.split(/\s+/);
    const total = tokens.reduce((sum, w) => sum + w.length + 1, 0);
    let at = 0;
    for (const word of tokens) {
      const start = (samples + (audio.length * at) / total) / 24000;
      at += word.length + 1;
      words.push({ word, start, end: (samples + (audio.length * at) / total) / 24000 });
    }
    chunks.push(audio);
    samples += audio.length;
  }
  if (!samples) throw new Error('Kokoro returned no speech.');
  const wav = Buffer.alloc(44 + samples * 2);
  wav.write('RIFF');
  wav.writeUInt32LE(wav.length - 8, 4);
  wav.write('WAVEfmt ', 8);
  wav.writeUInt32LE(16, 16);
  wav.writeUInt16LE(1, 20);
  wav.writeUInt16LE(1, 22);
  wav.writeUInt32LE(24000, 24);
  wav.writeUInt32LE(48000, 28);
  wav.writeUInt16LE(2, 32);
  wav.writeUInt16LE(16, 34);
  wav.write('data', 36);
  wav.writeUInt32LE(samples * 2, 40);
  let offset = 44;
  for (const chunk of chunks)
    for (const sample of chunk) {
      wav.writeInt16LE(Math.round(Math.max(-1, Math.min(1, sample)) * 32767), offset);
      offset += 2;
    }
  return { wav, words };
}

export async function elevenSpeech(text: string, voice: string, apiKey: string, modelId = ELEVENLABS_MODEL) {
  const { ElevenLabsClient } = await import('@elevenlabs/elevenlabs-js');
  const client = new ElevenLabsClient({ apiKey });
  const data = await client.textToSpeech
    .convertWithTimestamps(
      voice,
      {
        text,
        modelId,
        outputFormat: 'pcm_24000',
      },
      { maxRetries: 0, timeoutInSeconds: 120 },
    )
    .catch((e: unknown) => {
      const status = e && typeof e === 'object' && 'statusCode' in e ? Number(e.statusCode) : 0;
      throw new Error(
        `ElevenLabs could not generate speech${status ? ` (HTTP ${status})` : ''}. Check the key, voice access and credit balance.`,
      );
    });
  const a = data.alignment;
  if (!a?.characters.length || !data.audioBase64)
    throw new Error('ElevenLabs returned no audio or timing data.');
  return {
    audio_base64: data.audioBase64,
    alignment: {
      characters: a.characters,
      character_start_times_seconds: a.characterStartTimesSeconds,
      character_end_times_seconds: a.characterEndTimesSeconds,
    },
  };
}

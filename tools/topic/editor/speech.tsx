import { useEffect, useState } from 'react';
import type { Draft } from '../topic';
import {
  audioModes,
  localVoices,
  paidVoices,
  selectedVoice,
  recordingEstimate,
  supportsKokoro,
  type ScriptInfo,
  type AudioMode,
  type Casting,
} from '../voices';
import { Field, Select } from './controls';
import { api, describe, speechPreference } from './workspace';
import type { State } from './model';

export function VoiceSettings({
  state,
  done,
}: {
  state: State;
  done: (value: Pick<State, 'speech'>, warning: string) => void;
}) {
  const [key, setKey] = useState('');
  const [remember, keep] = useState(!state.speech.configured || state.speech.remembered);
  const [busy, wait] = useState(false);
  const [error, fail] = useState('');
  async function save(clear: boolean) {
    wait(true);
    try {
      const speech = await api<State['speech']>(
        'speech-key',
        clear ? {} : { key, remember },
        clear ? 'DELETE' : 'PUT',
      );
      setKey('');
      let warning = '';
      try {
        if (speech.remembered) localStorage.setItem(speechPreference(state.scope), 'yes');
        else localStorage.removeItem(speechPreference(state.scope));
      } catch {
        warning = 'Voice settings changed, but your browser could not remember this choice.';
      }
      done({ speech }, warning);
    } catch (e) {
      fail(describe(e));
      wait(false);
    }
  }
  return (
    <form
      autoComplete="off"
      onSubmit={(e) => {
        e.preventDefault();
        void save(false);
      }}
    >
      <p>
        <b>Kokoro is free.</b> Preview or build English voices locally without a key. The first use downloads
        the model.
      </p>
      <p className="note">
        ElevenLabs is optional. Saving a key does not generate speech. Only a confirmed paid build sends lines
        to ElevenLabs.
      </p>
      <Field
        label="ElevenLabs API key"
        type="password"
        value={key}
        required={!state.speech.configured}
        change={setKey}
      />
      {state.speech.configured && <small>A key is set. Leave blank to keep it.</small>}
      <label className="check">
        <input type="checkbox" checked={remember} onChange={(e) => keep(e.target.checked)} />
        Remember in the system credential store
      </label>
      {error && (
        <p role="alert" className="problem">
          {error}
        </p>
      )}
      <div className="row">
        <button disabled={busy}>Save voice settings</button>
        {state.speech.configured && (
          <button type="button" className="text danger" disabled={busy} onClick={() => void save(true)}>
            Clear ElevenLabs key
          </button>
        )}
      </div>
    </form>
  );
}

export function Listen({ text, voice }: { text: string; voice: string }) {
  const [audio, setAudio] = useState('');
  const [busy, wait] = useState(false);
  const [error, fail] = useState('');
  async function generate() {
    wait(true);
    fail('');
    try {
      const result = await api<{ audio: string }>('listen', { text, voice });
      setAudio(result.audio);
    } catch (e) {
      fail(describe(e));
    } finally {
      wait(false);
    }
  }
  return (
    <div className="row">
      {audio ? (
        <audio controls autoPlay src={audio} aria-label="Kokoro voice preview" />
      ) : (
        <button
          type="button"
          className="quiet"
          disabled={busy || !text.trim()}
          onClick={() => void generate()}
        >
          {busy ? 'Preparing local audio…' : '▶ Preview free with Kokoro'}
        </button>
      )}
      {error && (
        <p className="problem" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}

export function VoicePanel({
  lastBuild,
  draft,
  revision,
  configured,
  mode,
  select,
  change,
  configure,
  info,
  ready,
}: {
  draft: Draft;
  lastBuild: number;
  revision: string;
  configured: boolean;
  mode: AudioMode;
  select: (m: AudioMode) => void;
  change: (cast: Casting) => void;
  configure: () => void;
  info: ScriptInfo | null;
  ready: (script: ScriptInfo | null) => void;
}) {
  const [rate, setRate] = useState('1');
  const lines = info?.revision === revision ? info.lines : [];
  const [speaker, choose] = useState('');
  const [line, pick] = useState('');
  const [error, fail] = useState('');
  const cast = draft.voices ?? {};
  useEffect(() => {
    let cancelled = false;
    void api<ScriptInfo>('lines')
      .then((result) => {
        if (cancelled) return;
        if (result.revision !== revision)
          throw new Error('The course changed. Reload to review the current script.');
        fail('');
        ready(result);
      })
      .catch((e) => {
        if (!cancelled) {
          ready(null);
          fail(describe(e));
        }
      });
    return () => {
      cancelled = true;
    };
  }, [revision, ready, lastBuild]);
  const people = [...new Set(lines.map((l) => l.speaker))];
  const who = people.includes(speaker) ? speaker : people[0];
  const script = lines.filter((l) => l.speaker === who);
  const sample = script.find((l) => l.id === line) ?? script[0];
  const local = selectedVoice(cast, 'kokoro', who);
  const english = supportsKokoro(draft.brief.language);
  const estimate =
    mode !== 'captions' && info?.revision === revision ? recordingEstimate(info, mode, Number(rate)) : null;
  return (
    <fieldset>
      <legend>Voices · optional</legend>
      <Select
        label="Course audio"
        value={mode}
        options={Object.entries(audioModes).map(([v, t]) => [v as AudioMode, t])}
        change={select}
      />
      <p className="note">
        {mode === 'captions'
          ? 'Show the spoken lines as text. No voice generation or credits.'
          : mode === 'kokoro'
            ? 'Speech runs locally. The first use downloads a model. No API key or voice credits needed.'
            : 'ElevenLabs uses credits. The free Kokoro sample is a different voice, not a sample of ElevenLabs.'}
      </p>
      {mode === 'elevenlabs' && !configured && (
        <div className="problem">
          Add your ElevenLabs key or choose Kokoro for free.{' '}
          <button className="quiet" onClick={configure}>
            Configure ElevenLabs
          </button>
        </div>
      )}
      {!english && <p className="note">Kokoro previews and builds currently support English only.</p>}
      {error && (
        <p className="problem" role="alert">
          {error}
        </p>
      )}
      {estimate && sample && (
        <>
          <p>
            {estimate.pending.length} new recordings ·{' '}
            {estimate.lines.filter((l) => l.status === 'cached').length} cached ·{' '}
            {estimate.lines.filter((l) => l.status === 'reuse').length} repeated
          </p>
          {mode === 'elevenlabs' && (
            <>
              <p className="good">
                {estimate.characters.toLocaleString()} new characters ·{' '}
                {Number(rate) > 0 && Number.isFinite(estimate.estimatedCredits)
                  ? `Estimated ${estimate.estimatedCredits.toLocaleString()} credits`
                  : 'Enter your credit rate'}
              </p>
              <details>
                <summary>How the estimate works</summary>
                <p>
                  Only new lines count. The estimate assumes one credit per character. Check your API plan and
                  voice rates. Actual usage can differ.
                </p>
                <Field
                  label="Estimated credits per character"
                  type="number"
                  min={0}
                  value={rate}
                  change={setRate}
                />
              </details>
            </>
          )}
          <details>
            <summary>Lines to record ({estimate.pending.length})</summary>
            {estimate.pending.map((l) => (
              <p key={l.id}>
                <b>{l.speaker}:</b> {l.text}
              </p>
            ))}
          </details>
          <div className="grid">
            <Select
              label="Speaker"
              value={who}
              options={people.map((s) => [s, `${s} (${lines.filter((l) => l.speaker === s).length})`])}
              change={(s) => {
                choose(s);
                pick('');
              }}
            />
            {english && mode === 'kokoro' && (
              <Select
                label="Kokoro voice"
                value={local}
                options={Object.entries(localVoices)}
                change={(voice) => change({ ...cast, kokoro: { ...cast.kokoro, [who]: voice } })}
              />
            )}
            {mode === 'elevenlabs' && (
              <Select
                label="ElevenLabs voice"
                value={selectedVoice(cast, 'elevenlabs', who)}
                options={Object.entries(paidVoices)}
                change={(voice) => change({ ...cast, elevenlabs: { ...cast.elevenlabs, [who]: voice } })}
              />
            )}
          </div>
          <Select
            label="Spoken line"
            value={sample.id}
            options={script.map((l, i) => [l.id, `${i + 1}. ${l.text}`])}
            change={pick}
          />
          <blockquote>{sample.text}</blockquote>
          {english && (
            <Listen key={`${local}-${sample.id}-${sample.text}`} text={sample.text} voice={local} />
          )}
          <details>
            <summary>
              Full script · {lines.length} lines ·{' '}
              {lines.reduce((n, l) => n + l.text.length, 0).toLocaleString()} characters
            </summary>
            {estimate.lines.map((l) => (
              <p key={l.id}>
                <b>{l.speaker}:</b> {l.text}{' '}
                <small>
                  {l.status === 'cached'
                    ? 'Cached'
                    : l.status === 'reuse'
                      ? 'Reuse this recording'
                      : 'Record'}
                </small>
              </p>
            ))}
          </details>
        </>
      )}
    </fieldset>
  );
}

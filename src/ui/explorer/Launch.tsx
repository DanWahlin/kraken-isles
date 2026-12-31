import { createContext, lazy, Suspense, useContext, useMemo, useState } from 'react';
import { explorerLine, type Explorer } from '../../learn/explorer';
import { chooseVoiceFormat, type VoiceWordTiming } from '../../audio/voice/player';
import type { Narration } from './transport';

const Cable = lazy(() => import('./Explorer'));
const Seasons = lazy(() => import('./Seasons'));
export const ExplorerSettings = createContext({ volume: 1, reduced: false });

export function ExplorerLaunch({
  lesson,
  pageId,
  base,
  sample,
  initial = 0,
  label,
  autoOpen = false,
}: {
  lesson: Explorer;
  pageId?: string;
  base?: string;
  sample?: Narration;
  initial?: number;
  label?: string;
  autoOpen?: boolean;
}) {
  const [open, show] = useState(autoOpen);
  const settings = useContext(ExplorerSettings);
  const narrate = useMemo<Narration | undefined>(() => {
    if (!open) return;
    if (sample) return sample;
    if (!pageId || !base) return;
    const format = chooseVoiceFormat(document.createElement('audio'));
    return async (index, step) => {
      const stem = base + explorerLine(pageId, index);
      const response = await fetch(stem + '.json');
      if (!response.ok) throw new Error('Missing narration timings');
      const line: { text: string; words: VoiceWordTiming[] } = await response.json();
      if (line.text !== step.say || !Array.isArray(line.words))
        throw new Error('Narration does not match this step');
      return { url: `${stem}.${format}`, words: line.words };
    };
  }, [open, sample, pageId, base]);
  const player = { narrate, initial, ...settings, close: () => show(false) };
  return (
    <>
      <button type="button" className="ci-btn primary" aria-haspopup="dialog" onClick={() => show(true)}>
        {label ?? `▶ Explore in 3D · ${lesson.title}`}
      </button>
      {open && (
        <Suspense fallback={<span role="status">Opening the 3D table…</span>}>
          {lesson.model === 'seasons' ? (
            <Seasons {...player} lesson={lesson} />
          ) : (
            <Cable {...player} lesson={lesson} />
          )}
        </Suspense>
      )}
    </>
  );
}

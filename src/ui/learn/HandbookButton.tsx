import { useState } from 'react';
import { COURSE } from '../../course/catalog';
import type { LearnStore } from '../../learn/store';

export function HandbookButton({ store }: { store: LearnStore }) {
  const [state, setState] = useState<'idle' | 'saving' | 'error'>('idle');
  const save = async () => {
    setState('saving');
    const voyage = store.progress.data;
    try {
      const { handbook } = await import('../../learn/handbook');
      if (voyage !== store.progress.data) throw new Error('Voyage changed');
      const html = await handbook(store);
      const url = URL.createObjectURL(new Blob([html], { type: 'text/html;charset=utf-8' }));
      const link = document.createElement('a');
      link.href = url;
      link.download = `kraken-isles-${COURSE.id}-handbook.html`;
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 30000);
      setState('idle');
    } catch (error) {
      console.error('Could not create the handbook', error);
      setState('error');
    }
  };
  return (
    <>
      <button
        className="ci-btn ghost ci-lj-btn"
        type="button"
        disabled={state === 'saving'}
        onClick={() => void save()}
      >
        {state === 'saving' ? 'Preparing handbook…' : 'Download handbook'}
      </button>
      {state === 'error' && (
        <span role="alert">The handbook couldn’t load. Check your connection and try again.</span>
      )}
    </>
  );
}

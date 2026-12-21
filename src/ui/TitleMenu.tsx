import { useCallback, useEffect, useMemo, useRef } from 'react';
import type { GameBridge, Screen } from './bridge';
import { PanelSound, SoundButton } from './SoundButton';
import { TitleHint } from './components/TitleHint';
import { focusable, initialFocusable } from './hooks/focus';
import { titleMenuPad, useMenuPad } from './hooks/menu-pad';
import { useBridgeState } from './hooks/useBridgeState';
import { AboutScreen } from './screens/AboutScreen';
import { CaptainSelect } from './screens/CaptainSelect';
import { CourseSelect } from './screens/CourseSelect';
import { ChartScreen } from './screens/ChartScreen';
import { ControlsScreen } from './screens/ControlsScreen';
import { CreditsScreen } from './screens/CreditsScreen';
import { PausedScreen } from './screens/PausedScreen';
import { SettingsScreen } from './screens/SettingsScreen';
import { TitleScreen } from './screens/TitleScreen';
import { VoyageLoading } from './screens/VoyageLoading';

/** Menus whose panel has a Back button (the course list at the gate has none): their speaker button sits beside it, not in the screen's corner. */
const PANEL_BACK: ReadonlySet<Screen> = new Set([
  'course',
  'captain',
  'chart',
  'settings',
  'controls',
  'credits',
  'about',
]);

interface TitleMenuProps {
  bridge: GameBridge;
}

export function TitleMenu({ bridge }: TitleMenuProps) {
  const state = useBridgeState(bridge);
  const rootRef = useRef<HTMLDivElement>(null);
  // A gamepad drives the menus as the arrows, Enter and Esc do: the d-pad moves, A presses, B is Esc.
  const padBack = useCallback(() => {
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', bubbles: true }));
  }, []);
  useMenuPad(padBack, titleMenuPad(state.screen));

  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    const id = window.setTimeout(() => {
      // Don't steal focus if the player has already started editing a name or moving through the menu.
      if (!root.contains(document.activeElement)) initialFocusable(root)?.focus();
    }, 60);
    return () => window.clearTimeout(id);
  }, [state.screen]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target instanceof HTMLElement ? event.target : null;
      const editing = target?.matches('input, select, textarea') ?? false;
      // N mutes and unmutes on every screen (but not while typing a name).
      if (!editing && event.code === 'KeyN' && !event.repeat && !event.metaKey && !event.ctrlKey) {
        bridge.updateSettings({ muted: !bridge.getState().settings.muted });
      }
      // While playing, the game's input layer owns Esc (pause) and M (chart).
      if (state.screen === 'playing') return;
      if (event.key === 'Escape') {
        if (state.screen === 'paused') bridge.resume();
        else if (state.screen !== 'title' && state.screen !== 'captain' && state.screen !== 'voyage-loading')
          bridge.back();
      }
      if (event.key.toLowerCase() === 'm') {
        if (state.screen === 'chart') bridge.back();
        else if (state.screen === 'paused') bridge.openChart();
      }
      if (!editing && (event.key === 'ArrowDown' || event.key === 'ArrowUp') && rootRef.current) {
        const focusables = focusable(rootRef.current);
        if (focusables.length === 0) return;
        event.preventDefault();
        const current =
          document.activeElement instanceof HTMLElement ? focusables.indexOf(document.activeElement) : -1;
        const delta = event.key === 'ArrowDown' ? 1 : -1;
        focusables[(current + delta + focusables.length) % focusables.length].focus();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [bridge, state.screen]);

  const { muted } = state.settings;
  const toggleMute = useCallback(() => bridge.updateSettings({ muted: !muted }), [bridge, muted]);
  const panelBack = PANEL_BACK.has(state.screen) && !(state.screen === 'course' && state.courseGate);
  const sound = useMemo(() => ({ muted, onToggle: toggleMute }), [muted, toggleMute]);

  return (
    <PanelSound.Provider value={sound}>
      <div ref={rootRef} className={`ci-ui ci-screen-${state.screen}`} aria-live="polite">
        {state.screen === 'title' && <TitleScreen state={state} bridge={bridge} />}
        {state.screen === 'title' && <TitleHint />}
        {state.screen === 'course' && <CourseSelect state={state} bridge={bridge} />}
        {/* Back keeps the draft for this course without changing the saved voyage. */}
        {(state.screen === 'title' || state.screen === 'course' || state.screen === 'captain') && (
          <CaptainSelect key={state.course} bridge={bridge} state={state} />
        )}
        {state.screen === 'voyage-loading' && <VoyageLoading state={state} bridge={bridge} />}
        {state.screen === 'paused' && <PausedScreen state={state} bridge={bridge} />}
        {state.screen === 'chart' && <ChartScreen state={state} bridge={bridge} />}
        {state.screen === 'settings' && <SettingsScreen state={state} bridge={bridge} />}
        {state.screen === 'controls' && <ControlsScreen bridge={bridge} />}
        {state.screen === 'credits' && <CreditsScreen bridge={bridge} />}
        {state.screen === 'about' && <AboutScreen bridge={bridge} />}
        {/* In play the purse (or, in a cinematic, the learn layer) has its own speaker button. */}
        {state.screen !== 'playing' && !panelBack && (
          <SoundButton className="ci-corner-sound" muted={muted} onToggle={toggleMute} />
        )}
      </div>
    </PanelSound.Provider>
  );
}

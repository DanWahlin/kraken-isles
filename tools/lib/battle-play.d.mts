import type { Page } from '@playwright/test';

/** Evaluates `js` in the page with `s` bound to the live game session. */
export type SessionEval = <T = unknown>(js: string) => Promise<T>;

export interface BattleSnapshot {
  phase: string;
  wave: number;
  hull: number;
  breakOffs: number;
  calm: boolean;
  assist: boolean;
  bears: [number, number];
  [k: string]: unknown;
}

/** The player's hands (the keyboard by default). */
export interface Hands {
  tap(code: string): Promise<void>;
  press(code: string): Promise<void>;
}
export function keyboardHands(page: Page): Hands;

export function battleSnap(S: SessionEval): Promise<BattleSnapshot | null>;
export function tapKey(page: Page, code: string): Promise<void>;
export function waitPhase(
  page: Page,
  S: SessionEval,
  phases: readonly string[],
  ms?: number,
): Promise<BattleSnapshot | null>;
export function rightIndex(page: Page, S: SessionEval, wave: number): Promise<number>;
export function answerQuestion(
  page: Page,
  S: SessionEval,
  wave: number,
  opts?: { wrong?: boolean; hands?: Hands },
): Promise<boolean>;
export function pickBonus(page: Page, wave: number, hands?: Hands): Promise<void>;
export function fightWave(
  page: Page,
  S: SessionEval,
  opts?: {
    ms?: number;
    step?: () => Promise<boolean>;
    canFire?: () => boolean;
    hurry?: () => Promise<void>;
    onFire?: (first: boolean) => Promise<void>;
    onHit?: (first: boolean) => Promise<void>;
    onStrike?: (first: boolean) => Promise<void>;
    holdFire?: boolean;
    hands?: Hands;
  },
): Promise<{ fired: boolean; hit: boolean; struck: boolean; phase: string | null }>;

/** Types for learning-cards.mjs, so the TypeScript tools (tools/playtest/) can call it. */
import type { Page } from '@playwright/test';

export interface CardState {
  appTask: { id: string; phase: string } | null;
  reflection: string | null;
  badge: string | null;
  resume: boolean;
}

export const cardState: () => CardState;
export function cardOpen(c: CardState): boolean;
export function answerCard(
  page: Page,
  c: CardState,
  options: {
    shot: (name: string) => Promise<unknown>;
    fail: (message: string) => unknown;
    seen: Set<string>;
    plan?: { later?: string[] };
  },
): Promise<string | null>;
export function passLearningPauses(page: Page, ms?: number): Promise<{ resume: boolean; recap: boolean }>;

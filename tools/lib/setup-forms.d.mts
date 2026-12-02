/** Types for setup-forms.mjs, so the TypeScript tools (tools/playtest/) can call it. */
import type { Page } from '@playwright/test';

export type SetupAnswer = 'skip' | string | number | { pick: string; name?: string };
export type SetupPlan = Record<string, SetupAnswer>;

export const SETUP_VALUES: SetupPlan;
export function setupPlan(flag?: string): SetupPlan;
export function answerSetupForm(
  page: Page,
  form: { kind: string },
  plan: SetupPlan,
  options: { shot: (name: string) => Promise<unknown>; fail: (message: string) => unknown },
): Promise<unknown>;
export function logbookPage(
  page: Page,
  id: string,
  shot: (name: string) => Promise<unknown>,
): Promise<string>;

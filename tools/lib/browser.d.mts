/** Types for browser.mjs, so the TypeScript tools (tools/playtest/) can call it. */
import type { Browser, Page } from '@playwright/test';

export function parseFlags(argv?: string[]): Record<string, string | true>;
export function parseSize(
  s: string | undefined,
  fallback?: { width: number; height: number },
): { width: number; height: number };
export const GPU_ARGS: string[];
export const MOUSE_SENSITIVITY: number;
export function dragCamera(page: Page, dx: number, dy: number): Promise<void>;
export const UNCAPPED_GPU_ARGS: string[];
export function launchChrome(options?: {
  gpu?: boolean;
  autoplay?: boolean;
  uncapped?: boolean;
}): Promise<Browser>;
export function collectLogs(page: Page, options?: { types?: string[]; logs?: string[] }): string[];
export function waitForTitle(page: Page, timeout?: number, course?: string): Promise<number>;
export function watchPage(page: Page, port?: number): Promise<() => Promise<void>>;

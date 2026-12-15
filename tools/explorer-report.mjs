// Rebuild a standalone page from one explorer run or a folder of runs. No browser or model needed.
import { parseFlags } from './lib/browser.mjs';
import { writeExplorerReport } from './lib/explorer-report.mjs';

const { runs, before, highlights } = parseFlags();
if (!runs || [runs, before, highlights].some((v) => v !== undefined && (typeof v !== 'string' || !v)))
  throw new Error('Use --runs=<folder> [--before=<folder>] [--highlights=<file.json>]');
console.log(`Report: ${await writeExplorerReport(runs, before, highlights)}`);

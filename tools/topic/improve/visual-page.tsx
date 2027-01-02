// The page that tools/topic/improve/visuals.ts opens in a headless browser: the game's own plot,
// measurement diagram, course diagram and 3D Explorer components, one visual at a time, as a student sees them.
import { flushSync } from 'react-dom';
import { createRoot } from 'react-dom/client';
import { ExplorerLaunch, ExplorerSettings } from '../../../src/ui/explorer/Launch';
import { DiagramView } from '../../../src/ui/learn/DiagramView';
import { FunctionPlot } from '../../../src/ui/learn/FunctionPlot';
import { SightTriangle } from '../../../src/ui/learn/SightTriangle';
import type { Diagram } from '../../../src/learn/diagram';
import type { Explorer } from '../../../src/learn/explorer';
import type { Page, SightFigure } from '../../../src/learn/types';

export type Shown =
  | { plot: NonNullable<Page['plot']> }
  | { figure: SightFigure }
  | { diagram: Diagram }
  | { explorer: Explorer; step: number };

const root = createRoot(document.getElementById('app')!);
let count = 0;
// flushSync: the old visual is gone from the page before show() returns.
(window as unknown as { show: (shown: Shown) => void }).show = (shown) =>
  flushSync(() =>
    root.render(
      <div className="ci-learn" key={++count}>
        {'plot' in shown ? (
          <FunctionPlot plot={shown.plot} />
        ) : 'figure' in shown ? (
          <SightTriangle figure={shown.figure} practice />
        ) : 'diagram' in shown ? (
          <DiagramView diagram={shown.diagram} />
        ) : (
          <ExplorerSettings.Provider value={{ volume: 0, reduced: true }}>
            <ExplorerLaunch lesson={shown.explorer} initial={shown.step} autoOpen />
          </ExplorerSettings.Provider>
        )}
      </div>,
    ),
  );

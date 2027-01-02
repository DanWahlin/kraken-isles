import { useId, useMemo, useState } from 'react';
import { diagramProblem, layoutDiagram, VIEW, type Diagram, type Mark } from '../../learn/diagram';

const ink = '#ebf7fa';
const gold = '#ffda8c';
const back = '#092536';
const dash = { solid: undefined, dashed: '7 5', dotted: '2 4' } as const;

function draw(mark: Mark, i: number, hatch: string) {
  const focus = mark.emphasis === 'focus',
    faint = mark.emphasis === 'faint';
  const color = focus ? gold : ink;
  if (mark.kind === 'dot')
    return (
      <circle
        key={i}
        cx={mark.x}
        cy={mark.y}
        r={focus ? 6 : 4.5}
        fill={color}
        stroke={back}
        strokeWidth="2"
      />
    );
  if (mark.kind === 'label')
    return (
      <text
        key={i}
        x={mark.x}
        y={mark.y}
        dy="0.35em"
        fill={color}
        opacity={faint ? 0.75 : 1}
        stroke={back}
        strokeWidth="4"
        paintOrder="stroke"
        textAnchor="middle"
        fontSize={mark.small ? 11 : 14}
        fontWeight={focus ? 800 : 650}
      >
        {mark.text}
      </text>
    );
  return (
    <path
      key={i}
      d={mark.d}
      fill={mark.fill === 'shade' ? color : mark.fill === 'hatch' ? `url(#${hatch})` : 'none'}
      fillOpacity={mark.fill === 'shade' ? 0.14 : 1}
      stroke={color}
      strokeOpacity={faint ? 0.5 : 1}
      strokeWidth={mark.thin ? 1.2 : focus ? 4 : faint ? 1.5 : 2.2}
      strokeDasharray={dash[mark.style]}
      strokeLinejoin="round"
      strokeLinecap="round"
    />
  );
}

/** A course's own diagram, one step at a time, with its caption read out as the step changes. */
export function DiagramView({ diagram }: { diagram: Diagram }) {
  const [step, set] = useState(0);
  const hatch = `ci-hatch-${useId().replace(/:/g, '')}`;
  // An unchecked diagram (a Studio draft) could throw or draw for ever; say why instead.
  const problem = useMemo(() => diagramProblem(diagram), [diagram]);
  if (problem)
    return (
      <figure className="ci-diagram">
        <figcaption>This diagram can't be drawn: {problem}</figcaption>
      </figure>
    );
  const last = diagram.steps.length - 1;
  const caption = diagram.steps[Math.min(step, last)].caption;
  return (
    <figure className="ci-sight ci-math-plot ci-diagram">
      <svg
        viewBox={`0 0 ${VIEW.width} ${VIEW.height}`}
        role="img"
        aria-label={`${diagram.alt}. ${caption}`}
        style={{ background: back, borderRadius: 12, font: '650 14px system-ui' }}
      >
        <defs>
          <pattern
            id={hatch}
            width="8"
            height="8"
            patternUnits="userSpaceOnUse"
            patternTransform="rotate(45)"
          >
            <path d="M0 0V8" stroke={ink} strokeOpacity=".35" strokeWidth="2" />
          </pattern>
        </defs>
        {layoutDiagram(diagram, step).map((m, i) => draw(m, i, hatch))}
      </svg>
      <figcaption>
        <div aria-live="polite">
          {last > 0 && `Step ${step + 1} of ${last + 1}: `}
          {caption}
        </div>
        {last > 0 && (
          <div className="ci-sight-controls">
            <button type="button" className="ci-btn" disabled={!step} onClick={() => set(step - 1)}>
              Previous step
            </button>
            <button type="button" className="ci-btn" disabled={step >= last} onClick={() => set(step + 1)}>
              Next step
            </button>
            <button type="button" className="ci-btn" onClick={() => set(0)}>
              Reset
            </button>
          </div>
        )}
      </figcaption>
    </figure>
  );
}

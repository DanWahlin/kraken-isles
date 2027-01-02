import { describe, expect, it } from 'vitest';
import chapterSchema from '../../courses/schemas/chapter.schema.json';
import { validate } from '../util/json-schema';
import { diagramProblem, layoutDiagram, type Diagram, type Mark } from './diagram';

const triangle: Diagram = {
  alt: 'A right triangle',
  shapes: [
    {
      type: 'polygon',
      points: [
        [0, 0],
        [12, 0],
        [12, 5],
      ],
      id: 'tri',
    },
    { type: 'point', at: [0, 0], label: 'A', place: 'sw' },
    { type: 'point', at: [12, 0], label: 'C', place: 'se' },
    { type: 'point', at: [12, 5], label: 'B', place: 'ne' },
    { type: 'dimension', from: [0, 0], to: [12, 0], label: '12 m', side: 'right' },
    { type: 'segment', from: [0, 0], to: [12, 5], label: '13 m', id: 'ab' },
    { type: 'angle', at: [12, 0], from: [0, 0], to: [12, 5], right: true, id: 'right' },
  ],
  steps: [
    { caption: 'Three sides.', hide: ['right'] },
    { caption: 'The longest side.', focus: ['ab'], shapes: [{ type: 'point', at: [30, 20], label: 'Far' }] },
  ],
};
const paths = (marks: Mark[]) => marks.flatMap((m) => (m.kind === 'path' ? [m] : []));
const labels = (marks: Mark[]) => marks.flatMap((m) => (m.kind === 'label' ? [m] : []));

describe('course diagrams', () => {
  it('fits the chapter schema and finds what the schema can’t', () => {
    expect(validate(chapterSchema.$defs.diagram, triangle, chapterSchema)).toEqual([]);
    expect(diagramProblem(triangle)).toBeUndefined();
    const broken = (change: Partial<Diagram>) => diagramProblem({ ...triangle, ...change });
    expect(broken({ steps: [{ caption: 'x', focus: ['nope'] }] })).toMatch(/no base shape has the ID “nope”/);
    expect(broken({ shapes: [{ type: 'segment', from: [1, 1], to: [1, 1] }] })).toMatch(/two different ends/);
    expect(broken({ shapes: [...triangle.shapes, { type: 'point', at: [0, 0], id: 'ab' }] })).toMatch(
      /used twice/,
    );
    expect(broken({ steps: Array.from({ length: 9 }, () => ({ caption: 'x' })) })).toMatch(/1 to 8 steps/);
  });

  it('keeps one scale across steps, and shows each step’s emphasis and hidden shapes', () => {
    const [first, second] = [layoutDiagram(triangle, 0), layoutDiagram(triangle, 1)];
    // The far point added in step 2 shrinks the triangle in both steps alike.
    expect(paths(first)[0].d).toBe(paths(second)[0].d);
    expect(paths(first).length).toBe(paths(second).length - 1); // the right-angle mark is hidden in step 1
    expect(labels(second).find((l) => l.text === '13 m')?.emphasis).toBe('focus');
    expect(labels(first).find((l) => l.text === '13 m')?.emphasis).toBe('normal');
  });

  it('places labels inside the picture without overlapping each other', () => {
    const placed = labels(layoutDiagram(triangle, 0)).map((l) => {
      const w = l.text.length * 8 + 6;
      return { x0: l.x - w / 2, x1: l.x + w / 2, y0: l.y - 8, y1: l.y + 8 };
    });
    for (const [i, a] of placed.entries()) {
      expect(a.x0).toBeGreaterThanOrEqual(0);
      expect(a.x1).toBeLessThanOrEqual(400);
      for (const b of placed.slice(i + 1))
        expect(a.x0 < b.x1 && b.x0 < a.x1 && a.y0 < b.y1 && b.y0 < a.y1).toBe(false);
    }
  });

  it('stretches a graph whose axes measure different things, and keeps geometry true', () => {
    const graph = (scale?: Diagram['scale']): Diagram => ({
      alt: 'A graph',
      scale,
      shapes: [
        { type: 'axes', x: [0, 24], y: [0, 6] },
        { type: 'segment', from: [0, 0], to: [24, 6] },
      ],
      steps: [{ caption: 'Rising.' }],
    });
    const slope = (d: Diagram) => {
      const drawn = paths(layoutDiagram(d, 0));
      const [x0, y0, x1, y1] = drawn[drawn.length - 1].d.match(/-?[\d.]+/g)!.map(Number);
      return Math.abs((y1 - y0) / (x1 - x0));
    };
    expect(slope(graph())).toBeCloseTo(190 / 340, 2);
    expect(slope(graph('equal'))).toBeCloseTo(0.25, 2);
  });
});

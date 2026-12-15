// Completion runs use only the same on-screen information and controls as a player.
// Returning to a familiar panel or alternating between two targets isn't progress.
export function createProgressWatch(seconds) {
  const seen = new Set();
  const distances = new Map();
  let last = 0;
  return ({ t, step, milestone, target, distance }) => {
    const key = JSON.stringify([step, milestone]);
    if (!seen.has(key)) {
      seen.add(key);
      last = t;
    }
    if (target && Number.isFinite(distance)) {
      const route = JSON.stringify([step, target]);
      if (distance < (distances.get(route) ?? Infinity) - 1) {
        distances.set(route, distance);
        last = t;
      }
    }
    return t - last >= seconds;
  };
}

// Find an ordering consistent with every visible tick and cross so far. Keep the current
// order where possible. Each click moves one item one place; re-read the list after it.
function arrange(items, decisions) {
  const order = [];
  const used = new Set();
  function place(i) {
    if (i === items.length) return true;
    for (const item of items) {
      if (used.has(item) || decisions[i].get(item) === false) continue;
      if (decisions[i].has(item) || ![...decisions[i].values()].includes(true)) {
        order[i] = item;
        used.add(item);
        if (place(i + 1)) return true;
        used.delete(item);
      }
    }
    return false;
  }
  return place(0) ? order : null;
}

export function createQuizMemory() {
  const memory = new Map();
  return ({ key, type, rows, verdict }) => {
    const labels = rows.map((r) => r.label);
    const id = JSON.stringify([key, type, [...labels].sort()]);
    if (!memory.has(id)) memory.set(id, { marks: rows.map(() => new Map()) });
    const record = memory.get(id);
    if (verdict) {
      if (type === 'multi') {
        // A red cross on a checked box means remove it. A red ! on an empty one means add it.
        record.selected = new Set(
          rows.filter((r) => r.selected !== (r.mark === 'wrong')).map((r) => r.label),
        );
      } else {
        rows.forEach((r, i) => {
          if (r.mark) record.marks[i].set(r.label, r.mark === 'right');
        });
        record.order = arrange(labels, record.marks);
      }
      return;
    }
    if (record.selected) {
      const toggle = rows.findIndex((r) => record.selected.has(r.label) !== r.selected);
      return toggle < 0 ? 'check' : toggle;
    }
    if (record.order) {
      const i = labels.findIndex((label, j) => label !== record.order[j]);
      return i < 0 ? 'check' : labels.indexOf(record.order[i]);
    }
  };
}

// Trace disjoint paths from the visible open gates to the wheels with matching labels.
// Each straight tile must continue straight and each elbow must turn. No board key or game state.
export function nextTile({ gates, wheels, cells }) {
  const sides = ['north', 'east', 'south', 'west'];
  const moves = [
    [-1, 0],
    [0, 1],
    [1, 0],
    [0, -1],
  ];
  const sources = gates.flatMap((gate, col) => (gate ? [col] : []));
  const path = new Map();
  function connect(i, row, col, entry) {
    if (row === cells.length) {
      if (wheels[col] !== gates[sources[i]]) return false;
      return i + 1 === sources.length || connect(i + 1, 0, sources[i + 1], 0);
    }
    const tile = cells[row]?.[col];
    if (!tile || tile.label.endsWith('rock') || path.has(tile)) return false;
    const straight = tile.label.includes('straight');
    for (const delta of straight ? [2] : [1, 3]) {
      const exit = (entry + delta) % 4;
      path.set(tile, [sides[entry], sides[exit]]);
      const [dr, dc] = moves[exit];
      if (connect(i, row + dr, col + dc, (exit + 2) % 4)) return true;
      path.delete(tile);
    }
    return false;
  }
  if (!sources.length || !connect(0, 0, sources[0], 0)) return;
  for (const [tile, ports] of path) if (!ports.every((side) => tile.label.includes(side))) return tile.index;
  return 'open';
}

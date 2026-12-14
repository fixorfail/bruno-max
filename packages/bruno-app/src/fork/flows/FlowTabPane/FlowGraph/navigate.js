/**
 * 002 §5.2 — finding a step without the pointer: by what it is called, and by where it is drawn.
 *
 * Both read the laid-out graph rather than the description, so what they answer is what is on the
 * drawing — a sub-flow's steps are candidates only while it is expanded.
 */

const centre = (node) => ({ x: node.x + node.width / 2, y: node.y + node.height / 2 });

/** Everything a reader might type to mean a step: its id, its name, its operation, its library. */
const haystack = (node) =>
  [node.id, node.name, node.operation?.method, node.operation?.path, node.operation?.api, node.uses]
    .filter(Boolean)
    .join(' ')
    .toLowerCase();

/**
 * The steps a query names, in the order they are drawn. Every word must be found, in any order, so
 * `post order` finds `POST /orders` without the reader reproducing the punctuation between them.
 */
export const matchSteps = (nodes, query) => {
  const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) {
    return [];
  }
  return nodes.filter((node) => words.every((word) => haystack(node).includes(word))).map((node) => node.id);
};

const nearest = (from, candidates) => {
  const origin = centre(from);
  const distance = (node) => Math.abs(centre(node).x - origin.x) + Math.abs(centre(node).y - origin.y);
  return [...candidates].sort((a, b) => distance(a) - distance(b))[0];
};

/**
 * The step an arrow key moves the selection to, or `undefined` at the edge of the drawing.
 *
 * Left and right follow the flow: to a step this one's edges come from or go to, the nearest when
 * there are several, and to the nearest step in the next column when it has none that way — so a
 * step nothing depends on is not a dead end. Up and down move within a column, which is the one
 * direction edges never run (§5.2).
 */
export const neighbour = (nodes, edges, id, key) => {
  const current = nodes.find((node) => node.id === id);
  if (!current) {
    return nodes[0]?.id;
  }
  const byId = new Map(nodes.map((node) => [node.id, node]));

  if (key === 'ArrowUp' || key === 'ArrowDown') {
    const column = nodes.filter((node) => node.x === current.x).sort((a, b) => a.y - b.y);
    return column[column.indexOf(current) + (key === 'ArrowDown' ? 1 : -1)]?.id;
  }

  const forward = key === 'ArrowRight';
  const beyond = (node) => (forward ? node.x > current.x : node.x < current.x);
  const linked = edges
    .filter((edge) => (forward ? edge.from : edge.to) === id)
    .map((edge) => byId.get(forward ? edge.to : edge.from))
    .filter((node) => node && beyond(node));
  const candidates = linked.length ? linked : nodes.filter(beyond);
  return candidates.length ? nearest(current, candidates).id : undefined;
};

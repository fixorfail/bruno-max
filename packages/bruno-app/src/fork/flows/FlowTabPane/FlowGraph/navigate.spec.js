import { matchSteps, neighbour } from './navigate';

const box = (id, x, y, extra = {}) => ({ id, x, y, width: 220, height: 96, ...extra });

/**
 *   login ── order ── ship
 *        └── audit
 */
const nodes = [
  box('login', 0, 0, { operation: { api: 'auth', method: 'POST', path: '/sessions' } }),
  box('order', 300, 0, { name: 'Create the order', operation: { api: 'orders', method: 'POST', path: '/orders' } }),
  box('audit', 300, 140, { uses: './audit.flow.yml' }),
  box('ship', 600, 0, { operation: { api: 'orders', method: 'GET', path: '/orders/{id}/shipment' } })
];
const edges = [
  { from: 'login', to: 'order' },
  { from: 'login', to: 'audit' },
  { from: 'order', to: 'ship' }
];

describe('finding a step by what it is called', () => {
  it('matches the id, the name, the operation and the library', () => {
    expect(matchSteps(nodes, 'audit')).toEqual(['audit']);
    expect(matchSteps(nodes, 'create the')).toEqual(['order']);
    expect(matchSteps(nodes, '/sessions')).toEqual(['login']);
    expect(matchSteps(nodes, 'audit.flow')).toEqual(['audit']);
  });

  it('wants every word, in any order and any case', () => {
    expect(matchSteps(nodes, 'orders post')).toEqual(['order']);
    expect(matchSteps(nodes, 'ORDERS')).toEqual(['order', 'ship']);
  });

  it('answers in the order the steps are drawn', () => {
    expect(matchSteps(nodes, 'o')).toEqual(['login', 'order', 'audit', 'ship']);
  });

  it('matches nothing for an empty query, rather than everything', () => {
    expect(matchSteps(nodes, '   ')).toEqual([]);
  });
});

describe('moving the selection with the arrow keys', () => {
  const move = (id, key) => neighbour(nodes, edges, id, key);

  it('follows an edge forward and back', () => {
    expect(move('order', 'ArrowRight')).toBe('ship');
    expect(move('order', 'ArrowLeft')).toBe('login');
  });

  it('takes the nearest of several steps an edge leads to', () => {
    expect(move('login', 'ArrowRight')).toBe('order');
  });

  /** A step nothing depends on is not a dead end. */
  it('goes to the next column when the step has no edge that way', () => {
    expect(move('audit', 'ArrowRight')).toBe('ship');
  });

  it('moves within a column on up and down', () => {
    expect(move('order', 'ArrowDown')).toBe('audit');
    expect(move('audit', 'ArrowUp')).toBe('order');
  });

  it('stops at the edge of the drawing', () => {
    expect(move('ship', 'ArrowRight')).toBeUndefined();
    expect(move('login', 'ArrowLeft')).toBeUndefined();
    expect(move('order', 'ArrowUp')).toBeUndefined();
  });

  it('starts from the first step when nothing is selected', () => {
    expect(move(null, 'ArrowRight')).toBe('login');
  });
});

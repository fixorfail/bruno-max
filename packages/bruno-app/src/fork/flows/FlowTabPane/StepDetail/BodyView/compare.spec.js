import { diffBodies, filterJson, isJson } from './compare';

describe('the wide view’s filter', () => {
  const body = JSON.stringify({ data: { items: [{ id: 'a', qty: 1 }, { id: 'b', qty: 2 }] } });

  it('asks a filter only of a JSON body', () => {
    expect(isJson(body)).toBe(true);
    expect(isJson('<order/>')).toBe(false);
    expect(isJson('')).toBe(false);
    expect(isJson(undefined)).toBe(false);
  });

  it('answers with every match as a list, and how many there are', () => {
    expect(filterJson(body, '$.data.items[*].id')).toEqual({ text: JSON.stringify(['a', 'b'], null, 2), count: 2 });
  });

  it('answers with an empty list for a path that selects nothing', () => {
    expect(filterJson(body, '$.data.missing')).toEqual({ text: '[]', count: 0 });
  });

  it('says so when the body is not JSON', () => {
    expect(filterJson('<order/>', '$.a')).toEqual({ error: 'The body is not JSON' });
  });
});

describe('the wide view’s comparison', () => {
  it('marks the lines each body has alone', () => {
    const rows = diffBodies(JSON.stringify({ sku: 'W-1', qty: 2 }), JSON.stringify({ sku: 'W-1', qty: 3, id: 'ord_1' }));

    expect(rows).toEqual([
      { side: 'both', text: '{' },
      { side: 'request', text: '  "qty": 2,' },
      { side: 'response', text: '  "id": "ord_1",' },
      { side: 'response', text: '  "qty": 3,' },
      { side: 'both', text: '  "sku": "W-1"' },
      { side: 'both', text: '}' }
    ]);
  });

  /** The order a server wrote its keys in is not a difference. */
  it('finds no difference between two bodies that differ only in key order and spacing', () => {
    const rows = diffBodies('{"a":1,"b":{"c":2,"d":3}}', '{ "b": { "d": 3, "c": 2 }, "a": 1 }');

    expect(rows.every((row) => row.side === 'both')).toBe(true);
  });

  it('compares bodies that are not JSON line by line as written', () => {
    expect(diffBodies('a\nb', 'a\nc')).toEqual([
      { side: 'both', text: 'a' },
      { side: 'request', text: 'b' },
      { side: 'response', text: 'c' }
    ]);
  });
});

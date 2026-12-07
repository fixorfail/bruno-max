import { selectFlowNetworkRequests, flowRequestsWithin } from './networkRequests';

/**
 * 002 §8.5 — what the DevTools network tab lists once a flow is running.
 *
 * The assertions are about the flow half of the panel's list: that a flow request arrives in the
 * timeline shape the panel already reads, attributed to the collection that scopes it, and shown only
 * under the panel's own workspace and clear rules.
 */

const requestLog = (timestamp, overrides = {}) => ({
  runId: 'run-a',
  stepId: 'create',
  iteration: 0,
  attempt: 1,
  collectionRoot: '/workspace/collections/payments',
  workspaceRoot: '/workspace',
  timestamp,
  request: { url: 'https://api.example.com/things?page=2', method: 'POST', headers: {}, data: null },
  response: { status: 201, headers: {}, data: {}, dataBuffer: null, size: 12, duration: 42 },
  ...overrides
});

const state = ({ requestLogs = [] } = {}) => ({
  collections: {
    collections: [
      { uid: 'collection-1', name: 'Payments', pathname: '/workspace/collections/payments' },
      { uid: 'scratch-1', name: 'Scratch', pathname: '/workspace/.scratch' }
    ]
  },
  flows: { requestLogs },
  workspaces: { workspaces: [{ uid: 'ws-1', pathname: '/workspace', scratchCollectionUid: 'scratch-1' }] }
});

const select = (requestLogs) => selectFlowNetworkRequests(state({ requestLogs }));

describe('the flow requests in the DevTools list', () => {
  it('carries a flow request in the shape the panel already reads', () => {
    const [entry] = select([requestLog(20)]);

    expect(entry.type).toBe('request');
    expect(entry.data.request.url).toBe('https://api.example.com/things?page=2');
    expect(entry.data.response.status).toBe(201);
    expect(entry.data.timestamp).toBe(20);
    expect(entry.timestamp).toBe(20);
  });

  it('attributes a collection-scoped flow to its collection', () => {
    const [entry] = select([requestLog(20)]);

    expect(entry.collectionUid).toBe('collection-1');
  });

  it('matches a collection whose path differs only in separators or a trailing slash', () => {
    const [entry] = select([requestLog(20, { collectionRoot: '\\workspace\\collections\\payments\\' })]);

    expect(entry.collectionUid).toBe('collection-1');
  });

  /**
   * A workspace-scoped flow has no collection of its own (002 §7.2), so its rows borrow the
   * workspace's scratch collection — the same one its tab does. A row without any collection reaches
   * the details panel's response viewer, which dereferences `collection.uid`.
   */
  it('gives a workspace-scoped flow request the workspace scratch collection', () => {
    const [entry] = select([requestLog(20, { collectionRoot: undefined })]);

    expect(entry.collectionUid).toBe('scratch-1');
  });

  it('falls back to the scratch collection when the named collection is no longer open', () => {
    const [entry] = select([requestLog(20, { collectionRoot: '/workspace/collections/closed' })]);

    expect(entry.collectionUid).toBe('scratch-1');
  });

  it('gives every attempt of a poll its own row', () => {
    const requests = select([requestLog(20), requestLog(30, { attempt: 2 })]);

    expect(requests.map((entry) => entry.itemUid)).toEqual(['run-a:create:0:1', 'run-a:create:0:2']);
  });

  it('lists nothing when the store was built without the flow reducer', () => {
    const { flows, ...withoutFlows } = state();

    expect(selectFlowNetworkRequests(withoutFlows)).toEqual([]);
  });
});

describe('which flow requests the panel shows', () => {
  const entries = select([
    requestLog(10),
    requestLog(20, { collectionRoot: undefined }),
    requestLog(30, { collectionRoot: undefined, workspaceRoot: '/elsewhere' })
  ]);

  it('keeps only the rows of the collections the panel scoped to', () => {
    const shown = flowRequestsWithin(entries, [{ uid: 'collection-1' }], 0);

    expect(shown.map((entry) => entry.timestamp)).toEqual([10]);
  });

  it('includes a workspace-scoped flow through the scratch collection the panel already lists', () => {
    const shown = flowRequestsWithin(entries, [{ uid: 'collection-1' }, { uid: 'scratch-1' }], 0);

    expect(shown.map((entry) => entry.timestamp)).toEqual([10, 20]);
  });

  it('drops a row sent at or before the panel was last cleared', () => {
    const shown = flowRequestsWithin(entries, [{ uid: 'collection-1' }, { uid: 'scratch-1' }], 10);

    expect(shown.map((entry) => entry.timestamp)).toEqual([20]);
  });
});

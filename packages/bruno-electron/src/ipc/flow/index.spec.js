jest.mock('electron', () => ({ ipcMain: { handle: jest.fn(), on: jest.fn() } }));
// The engine's own reader and writer are real here: they are the format's only serializer (001
// §5.1), and a properties handler tested against a stub of them would assert its own plumbing.
jest.mock('@bruno-max/flow', () => ({
  ...jest.requireActual('@bruno-max/flow'),
  runFlow: jest.fn(),
  describeFlow: jest.fn(),
  listRuns: jest.fn(),
  listSuites: jest.fn(),
  readRun: jest.fn(),
  readCapture: jest.fn()
}));
/** Every file the ports were asked to write, so a suite's roster can be read back as bytes. */
const mockWrites = [];
// The real port is covered by `ports.spec.js`; here it only has to hand back the reporter so a
// scenario can drive `onRequest` the way a dispatched request would, and a `readFile` that names
// what it read so §4.3's draft overlay can be told apart from a read of the disk.
jest.mock('./ports', () => ({
  createPorts: ({ onRequest }) => ({
    onRequest,
    readFile: async (target) => Buffer.from(`on disk: ${target}`),
    writeFile: async (target, data) => {
      mockWrites.push({ target, data });
    },
    listDirectory: async () => [],
    readSpec: async () => ({ text: '', from: 'file' })
  })
}));

const { ipcMain } = require('electron');
const { runFlow, SUITE_DIRECTORY } = require('@bruno-max/flow');
const registerFlowIpc = require('./index');
const { startRun, cancelRun, shutdown } = require('./index');

const makeWindow = () => ({ isDestroyed: () => false, webContents: { send: jest.fn() } });

const runRequest = (entry) => ({ entry, scope: { workspaceRoot: '/workspace' }, tiers: {} });

/**
 * A run that announces itself, emits what the test asks for, and then waits to be cancelled — the
 * shape every scenario below needs from the engine.
 */
const scriptedRun = (runId, events = []) => (options) => {
  options.onEvent({ type: 'run:start', runId, flow: options.entry, iterationCount: 1 });
  for (const event of events) {
    options.onEvent(event);
  }
  return new Promise((resolve) => {
    options.signal.addEventListener('abort', () => resolve({ runId, status: 'cancelled' }));
  });
};

describe('the flow IPC host', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    runFlow.mockReset();
    ipcMain.on.mockClear();
    ipcMain.handle.mockClear();
  });

  afterEach(() => {
    jest.runOnlyPendingTimers();
    jest.useRealTimers();
  });

  /** 002-C U5.4 */
  it('cancels the run it was given and no other', async () => {
    runFlow.mockImplementation((options) => scriptedRun(options.entry === 'a.flow.yml' ? 'run-a' : 'run-b')(options));

    const win = makeWindow();
    const { runId: a } = await startRun(win, runRequest('a.flow.yml'));
    const { runId: b } = await startRun(win, runRequest('b.flow.yml'));

    expect(cancelRun({ runId: a })).toBe(true);
    expect(runFlow.mock.calls[0][0].signal.aborted).toBe(true);
    expect(runFlow.mock.calls[1][0].signal.aborted).toBe(false);

    cancelRun({ runId: b });
  });

  /** 002-C U5.4 */
  it('resolves false for a run this process is not executing', () => {
    expect(cancelRun({ runId: 'a-run-the-cli-started' })).toBe(false);
  });

  /** 002-C U5.5 */
  it('batches events per run, never mixing two', async () => {
    const stepEvent = (id) => ({ type: 'step:start', id, index: 0 });
    runFlow.mockImplementationOnce(scriptedRun('run-a', [stepEvent('one'), stepEvent('two')]));
    runFlow.mockImplementationOnce(scriptedRun('run-b', [stepEvent('three')]));

    const win = makeWindow();
    await startRun(win, runRequest('a.flow.yml'));
    await startRun(win, runRequest('b.flow.yml'));
    jest.advanceTimersByTime(20);

    const batches = win.webContents.send.mock.calls.filter(([channel]) => channel === 'main:flow-run-event');
    expect(batches).toHaveLength(2);

    const [{ runId: firstRun, events: firstEvents }] = batches.find(([, payload]) => payload.runId === 'run-a').slice(1);
    expect(firstRun).toBe('run-a');
    expect(firstEvents.map((event) => event.type)).toEqual(['run:start', 'step:start', 'step:start']);
    expect(firstEvents.slice(1).map((event) => event.id)).toEqual(['one', 'two']);

    const [{ events: secondEvents }] = batches.find(([, payload]) => payload.runId === 'run-b').slice(1);
    expect(secondEvents.every((event) => event.id === undefined || event.id === 'three')).toBe(true);

    cancelRun({ runId: 'run-a' });
    cancelRun({ runId: 'run-b' });
  });

  /** 002-C U5.9 */
  it('batches request logs, and across runs rather than per run', async () => {
    const sendRequests = (runId) => (options) => {
      options.onEvent({ type: 'run:start', runId, flow: options.entry, iterationCount: 1 });
      options.ports.onRequest({ runId, stepId: 'create', iteration: 0, attempt: 1 });
      options.ports.onRequest({ runId, stepId: 'create', iteration: 0, attempt: 2 });
      return new Promise((resolve) => {
        options.signal.addEventListener('abort', () => resolve({ runId, status: 'cancelled' }));
      });
    };
    runFlow.mockImplementationOnce(sendRequests('run-a'));
    runFlow.mockImplementationOnce(sendRequests('run-b'));

    const win = makeWindow();
    await startRun(win, runRequest('a.flow.yml'));
    await startRun(win, runRequest('b.flow.yml'));
    jest.advanceTimersByTime(20);

    const batches = win.webContents.send.mock.calls.filter(([channel]) => channel === 'main:flow-request-log-batch');
    expect(batches).toHaveLength(1);
    expect(batches[0][1].requests.map((log) => `${log.runId}:${log.attempt}`)).toEqual([
      'run-a:1',
      'run-a:2',
      'run-b:1',
      'run-b:2'
    ]);

    cancelRun({ runId: 'run-a' });
    cancelRun({ runId: 'run-b' });
  });

  it('drops a queued batch rather than sending to a window that is gone', async () => {
    runFlow.mockImplementationOnce((options) => {
      options.onEvent({ type: 'run:start', runId: 'run-a', flow: options.entry, iterationCount: 1 });
      options.ports.onRequest({ runId: 'run-a', stepId: 'create', iteration: 0, attempt: 1 });
      return new Promise((resolve) => {
        options.signal.addEventListener('abort', () => resolve({ runId: 'run-a', status: 'cancelled' }));
      });
    });

    const win = makeWindow();
    win.isDestroyed = () => true;
    await startRun(win, runRequest('a.flow.yml'));
    jest.advanceTimersByTime(20);

    expect(win.webContents.send).not.toHaveBeenCalled();
    cancelRun({ runId: 'run-a' });
  });

  /** 002-C U5.8 */
  it('leaves a run alone when quit is only initiated', async () => {
    runFlow.mockImplementation(scriptedRun('run-a'));
    // Registering for real is the point: the defect was a `main:start-quit-flow` listener that
    // aborted every run, and `ConfirmAppClose` lets the user dismiss that dialog and stay.
    registerFlowIpc(makeWindow());

    const { runId } = await startRun(makeWindow(), runRequest('a.flow.yml'));
    for (const [channel, handler] of ipcMain.on.mock.calls) {
      if (channel === 'main:start-quit-flow') handler();
    }

    expect(runFlow.mock.calls[0][0].signal.aborted).toBe(false);
    cancelRun({ runId });
  });

  /** 002-C U5.8 */
  it('aborts every run at shutdown and waits for its cleanup to finish', async () => {
    let cleanupFinished = false;
    runFlow.mockImplementation(
      (options) =>
        new Promise((resolve) => {
          options.onEvent({ type: 'run:start', runId: 'run-a', flow: options.entry, iterationCount: 1 });
          options.signal.addEventListener('abort', () => {
            // 001 §11.3 keeps `status: [cancelled]` steps running after the abort; the run resolves
            // only once that cleanup is done, and shutdown has to wait for it.
            setTimeout(() => {
              cleanupFinished = true;
              resolve({ runId: 'run-a', status: 'cancelled' });
            }, 50);
          });
        })
    );

    await startRun(makeWindow(), runRequest('a.flow.yml'));
    const shuttingDown = shutdown();
    jest.advanceTimersByTime(50);
    await shuttingDown;

    expect(runFlow.mock.calls[0][0].signal.aborted).toBe(true);
    expect(cleanupFinished).toBe(true);
  });

  /**
   * 001 §14.5 — what a reader of the run sees as its provenance. The renderer sends each tier by
   * name and value (002 §7.2); the names are what the run records, and the app is the host.
   */
  it('tells the engine which host started the run and against which environments', async () => {
    runFlow.mockImplementation(scriptedRun('run-a'));

    await startRun(makeWindow(), {
      entry: 'a.flow.yml',
      scope: { workspaceRoot: '/workspace' },
      tiers: {
        environment: { name: 'staging', variables: [] },
        globalEnvironment: { name: 'shared', variables: [] }
      }
    });

    expect(runFlow.mock.calls[0][0].origin).toEqual({
      host: 'app',
      environment: 'staging',
      globalEnvironment: 'shared'
    });
  });

  /** A tier nobody selected has no key: the manifest is JSON, and an absent environment is not one named nothing. */
  it('names only the environments the run actually had', async () => {
    runFlow.mockImplementation(scriptedRun('run-a'));

    await startRun(makeWindow(), runRequest('a.flow.yml'));

    expect(runFlow.mock.calls[0][0].origin).toEqual({ host: 'app' });
  });

  /**
   * 001 §14.4 — the host's half of provenance redaction. Which environment entries are `secret: true`
   * is the part the engine cannot work out for itself, so the run is handed their values.
   */
  it('hands the engine the values its environments marked secret', async () => {
    runFlow.mockImplementation(scriptedRun('run-a'));

    await startRun(makeWindow(), {
      entry: 'a.flow.yml',
      scope: { workspaceRoot: '/workspace' },
      tiers: {
        environment: {
          name: 'staging',
          variables: [
            { name: 'token', value: 'abracadabra', enabled: true, secret: true },
            { name: 'baseUrl', value: 'https://staging', enabled: true }
          ]
        }
      }
    });

    expect(runFlow.mock.calls[0][0].secrets).toEqual(['abracadabra']);
  });

  it('rejects a flow that fails before it has a run identity', async () => {
    runFlow.mockRejectedValue(new Error('flows/broken.flow.yml: could not be parsed'));

    await expect(startRun(makeWindow(), runRequest('broken.flow.yml'))).rejects.toThrow('could not be parsed');
  });

  it('refuses a request with no workspace root', async () => {
    await expect(startRun(makeWindow(), { entry: 'a.flow.yml', scope: {}, tiers: {} })).rejects.toThrow(
      'workspaceRoot'
    );
  });
});

/**
 * 002 §4.3 — the raw editor's host. It reads and writes one file and describes text that is not on
 * disk yet, and the preload forwards any channel to it, so what it refuses matters as much as what
 * it does.
 */
describe('the raw YAML editor host', () => {
  const fs = require('fs');
  const { describeFlow } = require('@bruno-max/flow');
  const { describeFlowHandler, readFlowSourceHandler, writeFlowSourceHandler } = require('./index');

  const scope = { workspaceRoot: '/workspace' };
  const entry = '/workspace/flows/checkout.flow.yml';

  beforeEach(() => {
    describeFlow.mockReset();
  });

  it('describes the file on disk when there is no draft', async () => {
    describeFlow.mockImplementation(async ({ ports }) => (await ports.readFile(entry)).toString('utf8'));

    await expect(describeFlowHandler({ entry, scope })).resolves.toBe(`on disk: ${entry}`);
  });

  /** Only the entry is answered from memory: sub-flows and specs still come off the disk (§4.3). */
  it('answers the entry from the draft and everything else from disk', async () => {
    describeFlow.mockImplementation(async ({ ports }) => ({
      entry: (await ports.readFile(entry)).toString('utf8'),
      subflow: (await ports.readFile('/workspace/flows/login.flow.yml')).toString('utf8')
    }));

    await expect(describeFlowHandler({ entry, scope, content: 'steps: []' })).resolves.toEqual({
      entry: 'steps: []',
      subflow: 'on disk: /workspace/flows/login.flow.yml'
    });
  });

  it('reads and writes the flow as text', async () => {
    jest.spyOn(fs.promises, 'readFile').mockResolvedValue(Buffer.from('steps: []', 'utf8'));
    jest.spyOn(fs.promises, 'writeFile').mockResolvedValue(undefined);

    await expect(readFlowSourceHandler({ entry, scope })).resolves.toBe('steps: []');
    await writeFlowSourceHandler({ entry, scope, content: 'steps: []' });

    expect(fs.promises.writeFile).toHaveBeenCalledWith(entry, 'steps: []', 'utf8');
    fs.promises.readFile.mockRestore();
    fs.promises.writeFile.mockRestore();
  });

  it('refuses a path that is not a flow', async () => {
    await expect(writeFlowSourceHandler({ entry: '/workspace/notes.txt', scope, content: '' })).rejects.toThrow(
      'not a flow file'
    );
  });

  /** The scope root is not a string prefix: `/workspace-two` starts with `/workspace`. */
  it('refuses a flow outside the scope it named', async () => {
    const outside = '/workspace/../elsewhere/x.flow.yml';

    await expect(readFlowSourceHandler({ entry: outside, scope })).rejects.toThrow('outside its scope');
    await expect(readFlowSourceHandler({ entry: '/workspace-two/x.flow.yml', scope })).rejects.toThrow(
      'outside its scope'
    );
  });

  it('refuses a write with no text', async () => {
    await expect(writeFlowSourceHandler({ entry, scope })).rejects.toThrow('needs text');
  });
});

/**
 * 002-C U5.12 — 001 §6.4's implicit `collection` auth profile, which only a host can supply.
 *
 * The collection is written to disk rather than stubbed: the whole of what this does is read a
 * collection the way the request path's `setAuthHeaders` reads one, and a mocked reader would assert
 * that `collection.bru` was parsed by the test's own idea of the format.
 */
describe('a run\'s implicit collection auth profile (002-C U5.12)', () => {
  const fs = require('fs');
  const os = require('os');
  const path = require('path');

  let collectionRoot;

  const writeCollection = (auth) => {
    collectionRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'flow-auth-'));
    fs.writeFileSync(path.join(collectionRoot, 'bruno.json'), JSON.stringify({ version: '1', name: 'payments' }));
    fs.writeFileSync(path.join(collectionRoot, 'collection.bru'), auth);
    return collectionRoot;
  };

  const profileFor = async (scope) => {
    runFlow.mockReset();
    runFlow.mockImplementation(scriptedRun('run-auth'));
    const { runId } = await startRun(makeWindow(), { entry: 'checkout.flow.yml', scope, tiers: {} });
    const { authProfiles } = runFlow.mock.calls[0][0];
    cancelRun({ runId });
    return authProfiles;
  };

  afterEach(() => {
    if (collectionRoot) {
      fs.rmSync(collectionRoot, { recursive: true, force: true });
      collectionRoot = undefined;
    }
  });

  /**
   * The profile's fields are flat — `mode:` beside that mode's own fields — because that is how a
   * flow author writes one and how the engine nests it back when it resolves a step's auth. Bruno
   * stores collection auth already nested, so the host is the side that undoes the nesting.
   */
  it('hands the collection\'s own auth over as the profile named collection', async () => {
    const root = writeCollection('auth {\n  mode: bearer\n}\n\nauth:bearer {\n  token: {{authToken}}\n}\n');

    const authProfiles = await profileFor({ workspaceRoot: '/workspace', collectionRoot: root });

    expect(authProfiles.collection.fields).toEqual({ mode: 'bearer', token: '{{authToken}}' });
  });

  /** The credential is handed over as written; §6.4 resolves `{{authToken}}` in the flow's scope. */
  it('leaves an interpolation in a credential for the engine to resolve', async () => {
    const root = writeCollection('auth {\n  mode: basic\n}\n\nauth:basic {\n  username: bruno\n  password: {{pw}}\n}\n');

    const authProfiles = await profileFor({ workspaceRoot: '/workspace', collectionRoot: root });

    expect(authProfiles.collection.fields).toEqual({ mode: 'basic', username: 'bruno', password: '{{pw}}' });
  });

  /**
   * A collection that authenticates with nothing still has a profile: `auth: collection` is then a
   * reference that resolves everywhere rather than one that errors depending on whether anybody had
   * filled the collection's auth in.
   */
  it('supplies a none profile for a collection that declares no auth', async () => {
    const root = writeCollection('auth {\n  mode: none\n}\n');

    const authProfiles = await profileFor({ workspaceRoot: '/workspace', collectionRoot: root });

    expect(authProfiles.collection.fields).toEqual({ mode: 'none' });
  });

  /** A collection whose root file will not parse must not stop a flow that never mentions auth. */
  it('supplies a none profile rather than failing on a collection it cannot read', async () => {
    const root = writeCollection('auth {\n');

    const authProfiles = await profileFor({ workspaceRoot: '/workspace', collectionRoot: root });

    expect(authProfiles.collection.fields).toEqual({ mode: 'none' });
  });

  /** 002 §7.2: a workspace-scoped flow has no collection, so there is no profile to imply. */
  it('supplies none at all for a workspace-scoped run', async () => {
    expect(await profileFor({ workspaceRoot: '/workspace' })).toBeUndefined();
  });
});

/** 002 §4.1 — the Create Flow form's two handlers. */
describe('creating a flow', () => {
  const fs = require('fs');
  const os = require('os');
  const path = require('path');
  const { flowsFolderHandler, createFlowHandler } = require('./index');

  let scopeRoot;

  beforeEach(() => {
    scopeRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'flow-create-'));
  });

  afterEach(() => {
    fs.rmSync(scopeRoot, { recursive: true, force: true });
  });

  it('names the scope flows folder without creating it', () => {
    expect(flowsFolderHandler({ scopeRoot })).toBe(path.join(scopeRoot, 'flows'));
    expect(fs.existsSync(path.join(scopeRoot, 'flows'))).toBe(false);
  });

  it('refuses to name a folder for no scope', () => {
    expect(() => flowsFolderHandler({})).toThrow('needs a scope root');
  });

  const yaml = require('js-yaml');

  const create = async (request) => {
    const directory = path.join(scopeRoot, 'flows');
    const pathname = await createFlowHandler({ directory, filename: 'checkout.flow.yml', ...request });
    return { pathname, text: fs.readFileSync(pathname, 'utf8') };
  };

  /** The first flow of a workspace lands in a directory nothing has made yet. */
  it('creates the directory the flow is written into', async () => {
    const { pathname, text } = await create({ properties: { name: 'Checkout' } });

    expect(pathname).toBe(path.join(scopeRoot, 'flows', 'checkout.flow.yml'));
    expect(yaml.load(text)).toEqual({ version: 1, meta: { name: 'Checkout' } });
  });

  /**
   * 002-C R4: the renderer sends what the flow declares and the host writes the document, through
   * the engine's own `meta:` writer — so the app is not a second writer of a format 001 §5.1 bought
   * exactly one of.
   */
  it('writes the version, the name and the description', async () => {
    const { text } = await create({
      properties: { name: 'Checkout', description: 'the happy path', tags: ['smoke'] }
    });

    expect(yaml.load(text)).toEqual({
      version: 1,
      meta: { name: 'Checkout', description: 'the happy path', tags: ['smoke'] }
    });
  });

  /** An empty `description:` says the author declined to describe the flow; the absent key says it. */
  it('omits a description and a tag list that were left blank', async () => {
    const { text } = await create({ properties: { name: 'Checkout', description: '   ', tags: [] } });

    expect(yaml.load(text).meta).toEqual({ name: 'Checkout' });
  });

  /** `library: false` and an absent key are the same flow, so only one of them is ever written. */
  it('writes the library flag only when it is set', async () => {
    expect(yaml.load((await create({ properties: { name: 'Login', library: true } })).text).meta)
      .toEqual({ name: 'Login', library: true });

    scopeRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'flow-create-'));
    expect(yaml.load((await create({ properties: { name: 'Login', library: false } })).text).meta)
      .toEqual({ name: 'Login' });
  });

  /** A name with a colon in it is the case a hand-written template gets wrong. */
  it('quotes a name YAML would otherwise read as a mapping', async () => {
    const { text } = await create({ properties: { name: 'checkout: v2' } });

    expect(yaml.load(text).meta.name).toBe('checkout: v2');
  });

  /**
   * 001 §6.2 resolves a binding against the flow's own directory, so the absolute path the form sends
   * is written relative to where the file is about to land — by the host, which is the side whose
   * `path` knows what a separator is here.
   */
  it('binds each spec by a path relative to the flow', async () => {
    const { text } = await create({
      properties: { name: 'Checkout' },
      apis: [
        { alias: 'auth-v2', source: path.join(scopeRoot, 'apispec', 'auth-v2.yaml') },
        { alias: 'payments', source: path.join(scopeRoot, 'flows', 'payments.yaml') }
      ]
    });

    expect(yaml.load(text).apis).toEqual({
      'auth-v2': '../apispec/auth-v2.yaml',
      'payments': './payments.yaml'
    });
  });

  /**
   * 002-C U5.13 — 002 §4.4's single serializer, asserted as text rather than as parsed YAML.
   *
   * Every case above reads the file back through `yaml.load`, which is exactly the assertion that
   * cannot tell one writer from another: a hand-assembled skeleton and the engine's document parse
   * to the same tree while differing in key order, quoting and where `meta:` sits. The bytes are the
   * only thing that says main is not writing the format itself.
   */
  it('writes exactly what the engine writes, byte for byte', async () => {
    const { writeNewFlowDocument } = jest.requireActual('@bruno-max/flow');
    const properties = { name: 'Checkout', description: 'the happy path', tags: ['smoke'], library: true };
    const { text } = await create({
      properties,
      apis: [{ alias: 'payments', source: path.join(scopeRoot, 'flows', 'payments.yaml') }]
    });

    expect(text).toBe(writeNewFlowDocument({ properties, apis: { payments: './payments.yaml' } }));
  });

  it('writes no apis block when nothing was selected', async () => {
    const { text } = await create({ properties: { name: 'Checkout' }, apis: [] });

    expect(yaml.load(text).apis).toBeUndefined();
  });

  /** The only thing the form knows about a file already there is that the author did not mean it. */
  it('refuses to overwrite a flow that already exists', async () => {
    await create({ properties: { name: 'Checkout' } });

    await expect(create({ properties: { name: 'Something else' } })).rejects.toThrow('a flow already exists at');
    const onDisk = fs.readFileSync(path.join(scopeRoot, 'flows', 'checkout.flow.yml'), 'utf8');
    expect(yaml.load(onDisk)).toEqual({ version: 1, meta: { name: 'Checkout' } });
  });

  /** `scanFlows` matches on the extension, so a file written without it is created and then unseen. */
  it('refuses a filename the watcher would never report', async () => {
    await expect(createFlowHandler({ directory: scopeRoot, filename: 'checkout.yml', properties: {} })).rejects.toThrow(
      'not a valid flow filename'
    );
  });

  it('refuses a filename that is a path', async () => {
    await expect(
      createFlowHandler({ directory: scopeRoot, filename: '../escaped.flow.yml', properties: {} })
    ).rejects.toThrow('not a valid flow filename');
  });

  it('refuses a create with no directory', async () => {
    await expect(createFlowHandler({ filename: 'a.flow.yml', properties: {} })).rejects.toThrow('needs a directory');
  });
});

/** 002 §4.4 — the properties dialog: the `meta:` block, and the file's own name. */
describe('a flow\'s properties', () => {
  const fs = require('fs');
  const os = require('os');
  const path = require('path');
  const { readFlowPropertiesHandler, updateFlowPropertiesHandler } = require('./index');

  const NONE = { tags: [], library: false };

  let scopeRoot;
  let scope;
  let entry;

  const FLOW = 'version: 1\nmeta:\n  name: Checkout\n\nsteps:\n  - id: charge # the one that matters\n';

  beforeEach(() => {
    scopeRoot = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'flow-props-')));
    scope = { workspaceRoot: scopeRoot };
    entry = path.join(scopeRoot, 'checkout.flow.yml');
    fs.writeFileSync(entry, FLOW, 'utf8');
  });

  afterEach(() => {
    fs.rmSync(scopeRoot, { recursive: true, force: true });
  });

  it('reads the meta block and the filename the dialog opens with', async () => {
    expect(await readFlowPropertiesHandler({ entry, scope })).toEqual({
      filename: 'checkout.flow.yml',
      name: 'Checkout',
      ...NONE
    });
  });

  /** The raw editor is where text that does not parse gets fixed; a form cannot offer to. */
  it('refuses to read a flow that is not a YAML document', async () => {
    fs.writeFileSync(entry, 'version: 1\nsteps:\n  - id: a\n   bad indent\n', 'utf8');

    await expect(readFlowPropertiesHandler({ entry, scope })).rejects.toThrow('is not a YAML document');
  });

  it('writes the meta block and leaves the rest of the file alone', async () => {
    const pathname = await updateFlowPropertiesHandler({
      entry,
      scope,
      filename: 'checkout.flow.yml',
      properties: { name: 'Checkout v2', description: 'Settles it.', tags: ['smoke'], library: false }
    });

    expect(pathname).toBe(entry);
    expect(fs.readFileSync(entry, 'utf8')).toBe(
      'version: 1\nmeta:\n  name: Checkout v2\n  description: Settles it.\n  tags:\n    - smoke\n\nsteps:\n  - id: charge # the one that matters\n'
    );
  });

  it('renames the file, in place, and reports where it went', async () => {
    const pathname = await updateFlowPropertiesHandler({
      entry,
      scope,
      filename: 'settlement.flow.yml',
      properties: { ...NONE, name: 'Settlement' }
    });

    expect(pathname).toBe(path.join(scopeRoot, 'settlement.flow.yml'));
    expect(fs.existsSync(entry)).toBe(false);
    expect(fs.readFileSync(pathname, 'utf8')).toContain('name: Settlement');
  });

  /** `rename` overwrites its target silently, and the target is somebody else's flow. */
  it('refuses to rename over a flow that already exists', async () => {
    fs.writeFileSync(path.join(scopeRoot, 'settlement.flow.yml'), 'version: 1\n', 'utf8');

    await expect(
      updateFlowPropertiesHandler({ entry, scope, filename: 'settlement.flow.yml', properties: NONE })
    ).rejects.toThrow('a flow already exists at');
    expect(fs.readFileSync(path.join(scopeRoot, 'settlement.flow.yml'), 'utf8')).toBe('version: 1\n');
  });

  it('refuses a filename that is a path, and one the watcher would never report', async () => {
    await expect(
      updateFlowPropertiesHandler({ entry, scope, filename: '../escaped.flow.yml', properties: NONE })
    ).rejects.toThrow('not a valid flow filename');
    await expect(
      updateFlowPropertiesHandler({ entry, scope, filename: 'checkout.yml', properties: NONE })
    ).rejects.toThrow('not a valid flow filename');
  });

  /** The same two rules §4.3's editor depends on: it is a flow, and it is inside the named scope. */
  it('refuses a flow outside its scope, and a file that is not a flow', async () => {
    await expect(
      readFlowPropertiesHandler({ entry: path.join(scopeRoot, '..', 'elsewhere.flow.yml'), scope })
    ).rejects.toThrow('outside its scope');
    await expect(readFlowPropertiesHandler({ entry: path.join(scopeRoot, 'notes.txt'), scope })).rejects.toThrow(
      'not a flow file'
    );
  });
});

/**
 * 002 §4.5 — a script is editable as text through the same two channels a flow is.
 *
 * The guard is the point of these. The preload forwards any channel with no allowlist, so "a `.js`
 * inside the scope" would make every helper the user has ever npm-installed writable from the
 * renderer; the rule is `.js` **and** under `flows/scripts/`.
 */
/**
 * 002 §4.7 — duplicating a flow: the source's own document, under a new name and a new `meta:`.
 */
describe('duplicating a flow', () => {
  const fs = require('fs');
  const os = require('os');
  const path = require('path');
  const { duplicateFlowHandler } = require('./index');

  let scopeRoot;
  let scope;
  let entry;

  const SOURCE = `version: 1

meta:
  name: Checkout
  tags:
    - smoke

apis:
  payments: ./specs/payments.yml

# the step the duplicate exists to keep
steps:
  - id: create_order
    operation: payments#createOrder
    body:
      catalog: !file ./fixtures/catalog.json
`;

  beforeEach(() => {
    scopeRoot = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'flow-duplicate-')));
    scope = { workspaceRoot: scopeRoot };
    entry = path.join(scopeRoot, 'flows', 'checkout.flow.yml');
    fs.mkdirSync(path.dirname(entry), { recursive: true });
    fs.writeFileSync(entry, SOURCE, 'utf8');
  });

  afterEach(() => {
    fs.rmSync(scopeRoot, { recursive: true, force: true });
  });

  const duplicate = (properties, filename = 'checkout-copy.flow.yml') =>
    duplicateFlowHandler({ entry, scope, directory: path.dirname(entry), filename, properties });

  const meta = { name: 'Checkout copy', description: '', tags: ['smoke'], library: false };

  it('writes the copy beside the original and reports where it went', async () => {
    const written = await duplicate(meta);

    expect(written).toBe(path.join(scopeRoot, 'flows', 'checkout-copy.flow.yml'));
    expect(fs.readFileSync(written, 'utf8')).toContain('name: Checkout copy');
  });

  /** The whole point of copying the document rather than rebuilding it from the form. */
  it('carries over everything outside meta, verbatim', async () => {
    const written = await duplicate(meta);
    const content = fs.readFileSync(written, 'utf8');

    expect(content).toContain('apis:\n  payments: ./specs/payments.yml');
    expect(content).toContain('# the step the duplicate exists to keep');
    expect(content).toContain('operation: payments#createOrder');
    // §5.4's local tags survive, which is what a serializer of the host's own would have destroyed.
    expect(content).toContain('catalog: !file ./fixtures/catalog.json');
  });

  it('leaves the original untouched', async () => {
    await duplicate(meta);

    expect(fs.readFileSync(entry, 'utf8')).toBe(SOURCE);
  });

  it('takes every meta field from the form, and drops the ones it left empty', async () => {
    const written = await duplicate({ name: 'Nightly', description: 'Runs nightly', tags: [], library: true });
    const content = fs.readFileSync(written, 'utf8');

    expect(content).toContain('name: Nightly');
    expect(content).toContain('description: Runs nightly');
    expect(content).toContain('library: true');
    expect(content).not.toContain('tags:');
  });

  it('refuses to overwrite a flow already there', async () => {
    await duplicate(meta);

    await expect(duplicate(meta)).rejects.toThrow('a flow already exists at');
  });

  it('refuses a filename that is not a flow filename', async () => {
    await expect(duplicate(meta, 'checkout-copy.yml')).rejects.toThrow('not a valid flow filename');
  });

  it('refuses a source outside the scope', async () => {
    const outside = path.join(scopeRoot, '..', 'elsewhere.flow.yml');

    await expect(
      duplicateFlowHandler({ entry: outside, scope, directory: path.dirname(entry), filename: 'x.flow.yml', properties: meta })
    ).rejects.toThrow();
  });

  it('refuses a source that is not a YAML document', async () => {
    fs.writeFileSync(entry, 'steps: [\n  - id: broken\n', 'utf8');

    await expect(duplicate(meta)).rejects.toThrow('is not a YAML document');
  });
});

/**
 * 002 §4.6a — the connector file is editable through the same channel as a script and a fixture.
 *
 * It is neither of those and it is not a flow, so every existing guard on the channel refused it:
 * the row opened and the editor reported that the file could not be read.
 */
describe('the connector file', () => {
  const fs = require('fs');
  const os = require('os');
  const path = require('path');
  const { readFlowSourceHandler, writeFlowSourceHandler } = require('./index');

  let scopeRoot;
  let scope;
  let flowsDir;
  let entry;

  beforeEach(() => {
    scopeRoot = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'flow-connectors-')));
    scope = { workspaceRoot: scopeRoot };
    flowsDir = path.join(scopeRoot, 'flows');
    fs.mkdirSync(flowsDir, { recursive: true });
    entry = path.join(flowsDir, 'connectors.yml');
    fs.writeFileSync(entry, 'version: 1\nconnectors: {}\n', 'utf8');
  });

  afterEach(() => {
    fs.rmSync(scopeRoot, { recursive: true, force: true });
  });

  it('reads and writes it as text', async () => {
    expect(await readFlowSourceHandler({ entry, scope })).toContain('connectors');

    await writeFlowSourceHandler({ entry, scope, content: 'version: 1\napis: {}\n' });

    expect(fs.readFileSync(entry, 'utf8')).toBe('version: 1\napis: {}\n');
  });

  /** Exactly that path: a `connectors.yml` deeper down is not the file a run reads. */
  it('refuses one in a subdirectory', async () => {
    const nested = path.join(flowsDir, 'nested', 'connectors.yml');
    fs.mkdirSync(path.dirname(nested), { recursive: true });
    fs.writeFileSync(nested, 'version: 1\n', 'utf8');

    await expect(readFlowSourceHandler({ entry: nested, scope })).rejects.toThrow('not a flow file');
  });

  it('refuses one outside the scope', async () => {
    await expect(
      readFlowSourceHandler({ entry: path.join(scopeRoot, '..', 'flows', 'connectors.yml'), scope })
    ).rejects.toThrow('not a flow file');
  });

  /** A `connectors.yml` under `flows/fixtures/` is a fixture, and stays one. */
  it('leaves one under fixtures/ to the fixture guard', async () => {
    const fixture = path.join(flowsDir, 'fixtures', 'connectors.yml');
    fs.mkdirSync(path.dirname(fixture), { recursive: true });
    fs.writeFileSync(fixture, 'rows: []\n', 'utf8');

    expect(await readFlowSourceHandler({ entry: fixture, scope })).toContain('rows');
  });
});

describe('a flow script', () => {
  const fs = require('fs');
  const os = require('os');
  const path = require('path');
  const { readFlowSourceHandler, writeFlowSourceHandler } = require('./index');

  let scopeRoot;
  let scope;
  let scriptsDir;
  let entry;

  beforeEach(() => {
    scopeRoot = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'flow-script-')));
    scope = { workspaceRoot: scopeRoot };
    scriptsDir = path.join(scopeRoot, 'flows', 'scripts');
    fs.mkdirSync(scriptsDir, { recursive: true });
    entry = path.join(scriptsDir, 'text.js');
    fs.writeFileSync(entry, 'const lastFour = (v) => String(v).slice(-4);\n', 'utf8');
  });

  afterEach(() => {
    fs.rmSync(scopeRoot, { recursive: true, force: true });
  });

  it('reads and writes it as text', async () => {
    expect(await readFlowSourceHandler({ entry, scope })).toContain('lastFour');

    await writeFlowSourceHandler({ entry, scope, content: 'const a = 1;\n' });

    expect(fs.readFileSync(entry, 'utf8')).toBe('const a = 1;\n');
  });

  it('reads one nested inside the scripts directory', async () => {
    const nested = path.join(scriptsDir, 'money', 'format.js');
    fs.mkdirSync(path.dirname(nested), { recursive: true });
    fs.writeFileSync(nested, 'const cents = 1;\n', 'utf8');

    expect(await readFlowSourceHandler({ entry: nested, scope })).toContain('cents');
  });

  /** The whole reason the rule names a directory rather than an extension. */
  it('refuses a .js outside flows/scripts, inside the scope though it is', async () => {
    const loose = path.join(scopeRoot, 'flows', 'helper.js');
    fs.writeFileSync(loose, 'const a = 1;\n', 'utf8');

    await expect(readFlowSourceHandler({ entry: loose, scope })).rejects.toThrow('outside the scope flows/scripts');
    await expect(writeFlowSourceHandler({ entry: loose, scope, content: '' })).rejects.toThrow(
      'outside the scope flows/scripts'
    );
  });

  it('refuses a .js in another scope, and one reached by climbing out', async () => {
    await expect(
      readFlowSourceHandler({ entry: path.join(scopeRoot, '..', 'elsewhere.js'), scope })
    ).rejects.toThrow('outside the scope flows/scripts');
    await expect(
      readFlowSourceHandler({ entry: path.join(scriptsDir, '..', '..', '..', 'secrets.js'), scope })
    ).rejects.toThrow('outside the scope flows/scripts');
  });

  /** A sibling scope whose path starts with this one's is not inside it. */
  it('refuses a script in a scope whose path merely shares a prefix', async () => {
    const sibling = `${scopeRoot}-two`;
    await expect(
      readFlowSourceHandler({ entry: path.join(sibling, 'flows', 'scripts', 'text.js'), scope })
    ).rejects.toThrow('outside the scope flows/scripts');
  });

  it('still refuses a file that is neither a flow nor a script', async () => {
    await expect(readFlowSourceHandler({ entry: path.join(scriptsDir, 'notes.md'), scope })).rejects.toThrow(
      'not a flow file'
    );
  });

  it('needs a scope, like every other channel naming a file', async () => {
    await expect(readFlowSourceHandler({ entry, scope: {} })).rejects.toThrow('needs a workspaceRoot');
  });

  /** 002 §4.5's rename — the name, and nothing else a script does not have. */
  describe('renaming it', () => {
    const { renameFlowScriptHandler } = require('./index');

    it('renames it in place and reports where it went', async () => {
      const pathname = await renameFlowScriptHandler({ entry, scope, filename: 'digits.js' });

      expect(pathname).toBe(path.join(scriptsDir, 'digits.js'));
      expect(fs.existsSync(entry)).toBe(false);
      expect(fs.readFileSync(pathname, 'utf8')).toContain('lastFour');
    });

    /** The directory is what makes a `.js` a listed script, so a rename must not leave it. */
    it('keeps it in the directory it was in, including a nested one', async () => {
      const nested = path.join(scriptsDir, 'money', 'format.js');
      fs.mkdirSync(path.dirname(nested), { recursive: true });
      fs.writeFileSync(nested, 'const cents = 1;\n', 'utf8');

      const pathname = await renameFlowScriptHandler({ entry: nested, scope, filename: 'cents.js' });

      expect(pathname).toBe(path.join(scriptsDir, 'money', 'cents.js'));
    });

    it('refuses to rename over a script already there', async () => {
      fs.writeFileSync(path.join(scriptsDir, 'digits.js'), 'const a = 1;\n', 'utf8');

      await expect(renameFlowScriptHandler({ entry, scope, filename: 'digits.js' })).rejects.toThrow(
        'a script already exists at'
      );
      expect(fs.readFileSync(path.join(scriptsDir, 'digits.js'), 'utf8')).toBe('const a = 1;\n');
    });

    it('refuses a filename that is a path, and one that is not .js', async () => {
      await expect(renameFlowScriptHandler({ entry, scope, filename: '../escaped.js' })).rejects.toThrow(
        'not a valid script filename'
      );
      await expect(renameFlowScriptHandler({ entry, scope, filename: 'text.txt' })).rejects.toThrow(
        'not a valid script filename'
      );
    });

    it('refuses a source outside flows/scripts', async () => {
      const loose = path.join(scopeRoot, 'flows', 'helper.js');
      fs.writeFileSync(loose, 'const a = 1;\n', 'utf8');

      await expect(renameFlowScriptHandler({ entry: loose, scope, filename: 'other.js' })).rejects.toThrow(
        'outside the scope flows/scripts'
      );
    });

    it('renaming to the same name changes nothing', async () => {
      expect(await renameFlowScriptHandler({ entry, scope, filename: 'text.js' })).toBe(entry);
      expect(fs.existsSync(entry)).toBe(true);
    });
  });
});

/**
 * 002 §4.6 — the fixture corpus under `flows/fixtures/`, editable as text through the same channel.
 */
describe('a flow fixture', () => {
  const fs = require('fs');
  const os = require('os');
  const path = require('path');
  const { readFlowSourceHandler, writeFlowSourceHandler } = require('./index');

  let scopeRoot;
  let scope;
  let fixturesDir;

  beforeEach(() => {
    scopeRoot = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'flow-fixture-')));
    scope = { workspaceRoot: scopeRoot };
    fixturesDir = path.join(scopeRoot, 'flows', 'fixtures');
    fs.mkdirSync(fixturesDir, { recursive: true });
  });

  afterEach(() => {
    fs.rmSync(scopeRoot, { recursive: true, force: true });
  });

  const fixture = (name, content) => {
    const target = path.join(fixturesDir, name);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, content);
    return target;
  };

  it('reads and writes it as text', async () => {
    const entry = fixture('catalog.json', '{ "items": [] }\n');

    expect(await readFlowSourceHandler({ entry, scope })).toContain('items');

    await writeFlowSourceHandler({ entry, scope, content: '{ "items": [1] }\n' });

    expect(fs.readFileSync(entry, 'utf8')).toBe('{ "items": [1] }\n');
  });

  it('reads one nested inside the fixtures directory, whatever its extension', async () => {
    expect(await readFlowSourceHandler({ entry: fixture('orders/large.csv', 'id,total\n'), scope })).toContain('total');
    expect(await readFlowSourceHandler({ entry: fixture('notes', 'no extension\n'), scope })).toContain('extension');
  });

  /**
   * A `.js` here is data a flow reads, not a `use:` helper — testing the extension first would send
   * it to the script guard, which refuses it for sitting outside `flows/scripts/`.
   */
  it('reads a .js fixture rather than refusing it as a stray script', async () => {
    expect(await readFlowSourceHandler({ entry: fixture('seed.js', 'module.exports = 1;\n'), scope })).toContain(
      'module.exports'
    );
  });

  /** The rule is the directory, exactly as it is for a script. */
  it('refuses a data file outside flows/fixtures, inside the scope though it is', async () => {
    const loose = path.join(scopeRoot, 'flows', 'catalog.json');
    fs.writeFileSync(loose, '{}\n');

    await expect(readFlowSourceHandler({ entry: loose, scope })).rejects.toThrow('not a flow file');
  });

  it('refuses one reached by climbing out of the fixtures directory', async () => {
    const outside = path.join(fixturesDir, '..', '..', '..', 'secrets.json');

    await expect(readFlowSourceHandler({ entry: outside, scope })).rejects.toThrow('not a flow file');
  });

  /**
   * §4.6 lists a fixture whatever its type, and 001 §7.4's own example attaches a `.pdf`. Decoding
   * one as UTF-8 would fill the editor with replacement characters and the next save would write
   * them back over the file, with nothing on screen having said so.
   */
  it('refuses to read a file that is not text', async () => {
    const entry = fixture('contract.pdf', Buffer.from([0x25, 0x50, 0x44, 0x46, 0x00, 0x01, 0x02]));

    await expect(readFlowSourceHandler({ entry, scope })).rejects.toThrow('not text');
  });

  it('reads a text file holding bytes that are merely unusual', async () => {
    const entry = fixture('unicode.json', '{ "name": "Ünïcødé — ✓" }\n');

    expect(await readFlowSourceHandler({ entry, scope })).toContain('Ünïcødé');
  });
});

/**
 * 001 §14.5's invocation, made by the app: several flows, one after another, into one suite
 * directory — what re-running the flows that did not pass is.
 */
describe('a suite of flows', () => {
  const fs = require('fs');
  const os = require('os');
  const path = require('path');
  const { runFlow, listSuites } = require('@bruno-max/flow');
  const { startSuite, cancelSuite, listSuitesHandler, shutdown } = require('./index');

  let scopeRoot;
  let scope;
  let checkout;
  let refund;

  /** A run that announces itself, reports an outcome and returns — the ordinary case. */
  const finishedRun = (runId, status, captureDir) => (options) => {
    const result = { runId, status, ...(captureDir ? { captureDir } : {}) };
    options.onEvent({ type: 'run:start', runId, flow: options.entry, iterationCount: 1 });
    options.onEvent({ type: 'run:end', result });
    return Promise.resolve(result);
  };

  /** A run that keeps going until it is aborted, so a cancel has something to land on. */
  const runUntilCancelled = (runId, captureDir) => (options) => {
    options.onEvent({ type: 'run:start', runId, flow: options.entry, iterationCount: 1 });
    return new Promise((resolve) => {
      options.signal.addEventListener('abort', () => resolve({ runId, status: 'cancelled', captureDir }));
    });
  };

  const windowWatchingForTheEnd = () => {
    let settle;
    const ended = new Promise((resolve) => {
      settle = resolve;
    });
    const send = jest.fn((channel, payload) => {
      if (channel === 'main:flow-suite-event' && payload.event.type === 'suite:end') {
        settle(payload.event);
      }
    });
    return { win: { isDestroyed: () => false, webContents: { send } }, ended };
  };

  const suiteEventsOf = (win) =>
    win.webContents.send.mock.calls
      .filter(([channel]) => channel === 'main:flow-suite-event')
      .map(([, payload]) => payload.event);

  const manifestIn = (dir) => {
    const written = mockWrites.find((write) => write.target === path.join(dir, 'suite.json'));
    return written && JSON.parse(written.data.toString('utf8'));
  };

  const flowFile = (name, meta) => {
    const target = path.join(scopeRoot, 'flows', `${name}.flow.yml`);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, `version: 1\nmeta:\n  name: ${meta}\n  tags:\n    - smoke\n\nsteps: []\n`, 'utf8');
    return target;
  };

  /**
   * A flow filed under a collection inside the workspace — the second scope a selection can span,
   * and the one an entry names when the suite's is the workspace.
   */
  const collectionFlow = () => {
    const collectionRoot = path.join(scopeRoot, 'payments');
    const entry = path.join(collectionRoot, 'flows', 'settle.flow.yml');
    fs.mkdirSync(path.dirname(entry), { recursive: true });
    fs.writeFileSync(entry, 'version: 1\nmeta:\n  name: Settle\n\nsteps: []\n', 'utf8');
    return { entry, scope: { workspaceRoot: scopeRoot, collectionRoot } };
  };

  const request = (overrides) => ({
    suiteId: 'suite-one',
    scope,
    flows: [{ entry: checkout }, { entry: refund }],
    tiers: {},
    ...overrides
  });

  beforeEach(() => {
    jest.useFakeTimers();
    runFlow.mockReset();
    listSuites.mockReset();
    mockWrites.length = 0;
    scopeRoot = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'flow-suite-')));
    scope = { workspaceRoot: scopeRoot };
    checkout = flowFile('checkout', 'Checkout');
    refund = flowFile('refund', 'Refund');
  });

  afterEach(() => {
    jest.runOnlyPendingTimers();
    jest.useRealTimers();
    fs.rmSync(scopeRoot, { recursive: true, force: true });
  });

  /**
   * 003 §2 in the app. The renderer says how many flows may be in flight; absent means one, so a
   * suite from a renderer that knows nothing about this runs exactly as it did.
   */
  describe('parallel', () => {
    /** A run that reports when it starts and finishes only when told, so overlap is observable. */
    const heldRun = (runId, held) => (options) => {
      options.onEvent({ type: 'run:start', runId, flow: options.entry, iterationCount: 1 });
      held.started.push(options.entry);
      return new Promise((resolve) => {
        held.release.push(() => {
          const result = { runId, status: 'passed', captureDir: `/runs/${runId}` };
          options.onEvent({ type: 'run:end', result });
          resolve(result);
        });
      });
    };

    /** `startSuite` resolves once the suite is launched; the workers start a few microtasks later. */
    const settle = async () => {
      for (let tick = 0; tick < 12; tick += 1) await Promise.resolve();
    };

    it('runs one flow at a time when the renderer asks for nothing', async () => {
      const held = { started: [], release: [] };
      runFlow.mockImplementation(heldRun('run-a', held));
      const { win, ended } = windowWatchingForTheEnd();

      await startSuite(win, request({ suiteId: 'suite-solo' }));
      await settle();

      // The second flow has not been taken off the roster while the first is unfinished.
      expect(held.started).toEqual([checkout]);
      held.release.forEach((release) => release());
      await settle();
      held.release.forEach((release) => release());
      await ended;
    });

    it('overlaps flows when the renderer asks for two', async () => {
      const held = { started: [], release: [] };
      runFlow.mockImplementation(heldRun('run-a', held));
      const { win, ended } = windowWatchingForTheEnd();

      await startSuite(win, request({ suiteId: 'suite-pair', parallel: 2 }));
      await settle();

      expect([...held.started].sort()).toEqual([checkout, refund].sort());
      held.release.forEach((release) => release());
      await ended;
    });
  });

  /** The defect this exists to prevent: a suite of one per flow, five flows deep in the capture root. */
  it('opens one suite directory and runs every flow into it', async () => {
    runFlow.mockImplementationOnce(finishedRun('run-a', 'passed', '/runs/a'));
    runFlow.mockImplementationOnce(finishedRun('run-b', 'passed', '/runs/b'));
    const { win, ended } = windowWatchingForTheEnd();

    const { suiteId, dir } = await startSuite(win, request());
    await ended;

    expect(suiteId).toBe('suite-one');
    expect(path.dirname(dir)).toBe(path.join(scopeRoot, '.bruno-runs'));
    /**
     * Against the engine's own pattern rather than a hand-written one. This assertion used to spell
     * out the suffix, which meant it asserted `suit` — the first four characters of this test's
     * `suite-one` — and so passed while the app was naming directories `listRuns` refuses to descend
     * into. The contract is that the name is listable, and `SUITE_DIRECTORY` is the only thing that
     * says so.
     */
    expect({ name: path.basename(dir), listable: SUITE_DIRECTORY.test(path.basename(dir)) })
      .toEqual({ name: path.basename(dir), listable: true });
    expect(runFlow.mock.calls.map(([options]) => options.entry)).toEqual([checkout, refund]);
    for (const [options] of runFlow.mock.calls) {
      expect(options.overrides.capture.dir).toBe(dir);
    }
  });

  /**
   * 001 §14.4's set is a fact about the invocation, not about a flow in it — an invocation resolves
   * one set of tiers, so every flow of a suite is masked against the same values a single run is.
   */
  it('gives every flow of the suite the same secret values a single run gets', async () => {
    runFlow.mockImplementationOnce(finishedRun('run-a', 'passed', '/runs/a'));
    runFlow.mockImplementationOnce(finishedRun('run-b', 'passed', '/runs/b'));
    const { win, ended } = windowWatchingForTheEnd();

    await startSuite(
      win,
      request({
        tiers: {
          environment: { name: 'staging', variables: [{ name: 'token', value: 'abracadabra', enabled: true, secret: true }] }
        }
      })
    );
    await ended;

    expect(runFlow.mock.calls.map(([options]) => options.secrets)).toEqual([['abracadabra'], ['abracadabra']]);
  });

  it('announces the roster, each flow as it runs, and the end of the suite', async () => {
    runFlow.mockImplementationOnce(finishedRun('run-a', 'passed', '/runs/a'));
    runFlow.mockImplementationOnce(finishedRun('run-b', 'failed', '/runs/b'));
    const { win, ended } = windowWatchingForTheEnd();

    const { dir } = await startSuite(win, request());
    await ended;

    const events = suiteEventsOf(win);
    expect(events.map((event) => event.type)).toEqual([
      'suite:start',
      'suite:flow-start',
      'suite:flow-end',
      'suite:flow-start',
      'suite:flow-end',
      'suite:end'
    ]);
    // 003 §4: each flow carries its own scope, because a selection can span a workspace and the
    // collections inside it and the strip that offers to open one cannot assume the suite's.
    expect(events[0].flows).toEqual([
      { entry: checkout, id: 'flows/checkout', name: 'Checkout', scope: { workspaceRoot: scopeRoot } },
      { entry: refund, id: 'flows/refund', name: 'Refund', scope: { workspaceRoot: scopeRoot } }
    ]);
    expect(events[1]).toEqual({ type: 'suite:flow-start', entry: checkout, runId: 'run-a' });
    expect(events[2]).toEqual({ type: 'suite:flow-end', entry: checkout, outcome: 'passed', runId: 'run-a' });
    expect(events[4]).toEqual({ type: 'suite:flow-end', entry: refund, outcome: 'failed', runId: 'run-b' });
    expect(events[5]).toEqual({ type: 'suite:end', finishedAt: expect.any(String), exitCode: 1, dir });
  });

  /** Each flow's own tab folds this stream without learning that a suite is running it. */
  it('leaves the per-flow event stream exactly as a single run emits it', async () => {
    runFlow.mockImplementationOnce(finishedRun('run-a', 'passed', '/runs/a'));
    runFlow.mockImplementationOnce(finishedRun('run-b', 'passed', '/runs/b'));
    const { win, ended } = windowWatchingForTheEnd();

    await startSuite(win, request());
    await ended;

    const batches = win.webContents.send.mock.calls.filter(([channel]) => channel === 'main:flow-run-event');
    expect(batches.map(([, payload]) => payload.runId)).toEqual(['run-a', 'run-b']);
    expect(batches[0][1].events.map((event) => event.type)).toEqual(['run:start', 'run:end']);
  });

  /** The point of re-running what did not pass is learning which of them are still broken. */
  it('keeps going after a flow fails, and writes the roster with both outcomes', async () => {
    runFlow.mockImplementationOnce(finishedRun('run-a', 'failed', '/runs/a'));
    runFlow.mockImplementationOnce(finishedRun('run-b', 'passed', '/runs/b'));
    const { win, ended } = windowWatchingForTheEnd();

    const { dir } = await startSuite(win, request());
    await ended;

    expect(runFlow).toHaveBeenCalledTimes(2);
    expect(manifestIn(dir).flows).toEqual([
      { file: checkout, id: 'flows/checkout', name: 'Checkout', tags: ['smoke'], outcome: 'failed', runDir: 'a' },
      { file: refund, id: 'flows/refund', name: 'Refund', tags: ['smoke'], outcome: 'passed', runDir: 'b' }
    ]);
    expect(manifestIn(dir).exitCode).toBe(1);
  });

  /** §14.6's `invalid`: a flow that produced no verdict is still a line in the roster. */
  it('records a flow the engine refused, and runs the next one anyway', async () => {
    runFlow.mockImplementationOnce(() => Promise.reject(new Error('checkout.flow.yml: could not be parsed')));
    runFlow.mockImplementationOnce(finishedRun('run-b', 'passed', '/runs/b'));
    const { win, ended } = windowWatchingForTheEnd();

    const { dir } = await startSuite(win, request());
    await ended;

    expect(suiteEventsOf(win).map((event) => event.type)).toEqual([
      'suite:start',
      'suite:flow-end',
      'suite:flow-start',
      'suite:flow-end',
      'suite:end'
    ]);
    expect(manifestIn(dir).flows.map((flow) => [flow.outcome, flow.runDir])).toEqual([
      ['invalid', undefined],
      ['passed', 'b']
    ]);
    expect(manifestIn(dir).exitCode).toBe(2);
  });

  /**
   * 001 §12.6: a flow the file parks is decided before the run, so it gets a lone `suite:flow-end`
   * carrying its reason, and the suite still exits 0.
   */
  it('skips a flow its meta.skip parks, without running it', async () => {
    fs.writeFileSync(
      checkout,
      'version: 1\nmeta:\n  name: Checkout\n  skip:\n    reason: Vendor sandbox down\n\nsteps: []\n',
      'utf8'
    );
    runFlow.mockImplementationOnce(finishedRun('run-b', 'passed', '/runs/b'));
    const { win, ended } = windowWatchingForTheEnd();

    const { dir } = await startSuite(win, request());
    await ended;

    expect(runFlow.mock.calls.map(([options]) => options.entry)).toEqual([refund]);
    const events = suiteEventsOf(win);
    expect(events.map((event) => event.type)).toEqual([
      'suite:start',
      'suite:flow-end',
      'suite:flow-start',
      'suite:flow-end',
      'suite:end'
    ]);
    expect(events[1]).toEqual({
      type: 'suite:flow-end',
      entry: checkout,
      outcome: 'skipped',
      skip: { reason: 'Vendor sandbox down' }
    });
    expect(manifestIn(dir).flows.map((flow) => flow.outcome)).toEqual(['skipped', 'passed']);
    expect(manifestIn(dir).exitCode).toBe(0);
  });

  describe('cancelled mid-suite', () => {
    const cancelDuring = async () => {
      runFlow.mockImplementationOnce(runUntilCancelled('run-a', '/runs/a'));
      runFlow.mockImplementationOnce(finishedRun('run-b', 'passed', '/runs/b'));
      const { win, ended } = windowWatchingForTheEnd();

      const started = await startSuite(win, request());
      expect(cancelSuite({ suiteId: 'suite-one' })).toBe(true);
      await ended;

      return { win, ...started };
    };

    it('aborts the flow in flight and starts none of the rest', async () => {
      const { win } = await cancelDuring();

      expect(runFlow).toHaveBeenCalledTimes(1);
      expect(runFlow.mock.calls[0][0].signal.aborted).toBe(true);
      expect(suiteEventsOf(win).map((event) => event.type)).toEqual([
        'suite:start',
        'suite:flow-start',
        'suite:flow-end',
        'suite:end'
      ]);
    });

    /**
     * A roster that quietly dropped the flows the cancel never reached would tell its next reader
     * the suite was smaller than it was — and a cancelled suite is exactly the one somebody reruns.
     */
    it('writes the roster, with the flows that never ran recorded as cancelled', async () => {
      const { dir } = await cancelDuring();

      expect(manifestIn(dir).flows).toEqual([
        { file: checkout, id: 'flows/checkout', name: 'Checkout', tags: ['smoke'], outcome: 'cancelled', runDir: 'a' },
        { file: refund, id: 'flows/refund', name: 'Refund', tags: ['smoke'], outcome: 'cancelled' }
      ]);
      expect(manifestIn(dir).exitCode).toBe(4);
    });

    /** `cancelRun`'s rule, one level up: being asked to cancel a suite that ended is a race, not an error. */
    it('reports false for a suite this process is not running', () => {
      expect(cancelSuite({ suiteId: 'a-suite-the-cli-ran' })).toBe(false);
    });
  });

  /** 002 §4.2's quit path: the cleanup 001 §11.3 promises, plus the roster naming what never ran. */
  it('waits for an in-flight suite at shutdown and still writes its roster', async () => {
    runFlow.mockImplementationOnce(runUntilCancelled('run-a', '/runs/a'));
    runFlow.mockImplementationOnce(finishedRun('run-b', 'passed', '/runs/b'));
    const { win, ended } = windowWatchingForTheEnd();

    const { dir } = await startSuite(win, request());
    const quitting = shutdown();
    await ended;
    await quitting;

    expect(runFlow).toHaveBeenCalledTimes(1);
    expect(manifestIn(dir).flows.map((flow) => flow.outcome)).toEqual(['cancelled', 'cancelled']);
  });

  it('records the host, the environments and the suite it re-ran', async () => {
    runFlow.mockImplementation(finishedRun('run-a', 'passed', '/runs/a'));
    const { win, ended } = windowWatchingForTheEnd();

    const { dir } = await startSuite(
      win,
      request({
        flows: [{ entry: checkout }],
        tiers: { environment: { name: 'staging', variables: [] } },
        retryOf: 'suite-2026-08-05T14-22-01Z-a3f9'
      })
    );
    await ended;

    expect(manifestIn(dir)).toMatchObject({
      suiteId: 'suite-one',
      origin: { host: 'app', environment: 'staging' },
      retryOf: 'suite-2026-08-05T14-22-01Z-a3f9',
      exitCode: 0
    });
  });

  /** §12.5's params are declared by the flow that consumes them, so each carries its own or none. */
  it('runs each flow with its own params', async () => {
    runFlow.mockImplementation(finishedRun('run-a', 'passed', '/runs/a'));
    const { win, ended } = windowWatchingForTheEnd();

    await startSuite(win, request({ flows: [{ entry: checkout, params: { orderId: '7' } }, { entry: refund }] }));
    await ended;

    expect(runFlow.mock.calls.map(([options]) => options.params)).toEqual([{ orderId: '7' }, undefined]);
  });

  /**
   * A selection can span a workspace and the collections inside it, and §7.2 resolves a flow's
   * environment, its `.env` and its scripts' `require` against the scope it belongs to — so an entry
   * runs in its own. The invocation still has one directory, in the suite's scope.
   */
  it('runs a flow in the scope its entry named, into the suite scope\'s directory', async () => {
    const settle = collectionFlow();
    runFlow.mockImplementation(finishedRun('run-a', 'passed', '/runs/a'));
    const { win, ended } = windowWatchingForTheEnd();

    const { dir } = await startSuite(
      win,
      request({ flows: [{ entry: checkout }, { entry: settle.entry, scope: settle.scope }] })
    );
    await ended;

    expect(runFlow.mock.calls.map(([options]) => options.scope)).toEqual([scope, settle.scope]);
    expect(path.dirname(dir)).toBe(path.join(scopeRoot, '.bruno-runs'));
    for (const [options] of runFlow.mock.calls) {
      expect(options.overrides.capture.dir).toBe(dir);
    }
    // Identity is relative to the flow's own scope, so the roster calls a flow what its sidebar does.
    expect(manifestIn(dir).flows.map((flow) => flow.id)).toEqual(['flows/checkout', 'flows/settle']);
  });

  /** §10's retry sends `{ entry, params }` and no scope at all: every entry belongs to the suite's. */
  it('runs every flow in the suite scope when no entry names one', async () => {
    runFlow.mockImplementation(finishedRun('run-a', 'passed', '/runs/a'));
    const { win, ended } = windowWatchingForTheEnd();

    const { dir } = await startSuite(win, request());
    await ended;

    expect(runFlow.mock.calls.map(([options]) => options.scope)).toEqual([scope, scope]);
    expect(manifestIn(dir).flows).toEqual([
      { file: checkout, id: 'flows/checkout', name: 'Checkout', tags: ['smoke'], outcome: 'passed', runDir: 'a' },
      { file: refund, id: 'flows/refund', name: 'Refund', tags: ['smoke'], outcome: 'passed', runDir: 'a' }
    ]);
  });

  /**
   * Against its own scope rather than the suite's — otherwise a per-flow scope would be a way to
   * name a narrow root and still run whatever the wider one contains.
   */
  it('refuses an entry outside the scope its own entry named', async () => {
    const settle = collectionFlow();
    const { win } = windowWatchingForTheEnd();

    await expect(
      startSuite(
        win,
        request({
          flows: [
            { entry: settle.entry, scope: settle.scope },
            { entry: checkout, scope: settle.scope }
          ]
        })
      )
    ).rejects.toThrow('outside its scope');
    expect(runFlow).not.toHaveBeenCalled();
  });

  it('refuses an entry whose own scope has no workspaceRoot', async () => {
    const { win } = windowWatchingForTheEnd();

    await expect(startSuite(win, request({ flows: [{ entry: checkout, scope: {} }] }))).rejects.toThrow(
      'workspaceRoot'
    );
    expect(runFlow).not.toHaveBeenCalled();
  });

  /** Every entry is checked before any of them runs: a half-executed selection is unreportable. */
  it('refuses a flow outside the scope, and runs nothing at all', async () => {
    const { win } = windowWatchingForTheEnd();

    await expect(
      startSuite(win, request({ flows: [{ entry: checkout }, { entry: '/elsewhere/x.flow.yml' }] }))
    ).rejects.toThrow('outside its scope');
    expect(runFlow).not.toHaveBeenCalled();
  });

  it('refuses a suite with no scope, no id and no flows', async () => {
    const { win } = windowWatchingForTheEnd();

    await expect(startSuite(win, request({ scope: {} }))).rejects.toThrow('workspaceRoot');
    await expect(startSuite(win, request({ suiteId: '' }))).rejects.toThrow('needs a suiteId');
    await expect(startSuite(win, request({ flows: [] }))).rejects.toThrow('needs flows to run');
  });

  /** Two suites under one id would collide in the map the cancel and the quit path both read. */
  it('refuses a second suite under an id already running', async () => {
    runFlow.mockImplementation(runUntilCancelled('run-a', '/runs/a'));
    const { win } = windowWatchingForTheEnd();

    await startSuite(win, request());

    await expect(startSuite(win, request())).rejects.toThrow('already running as suite-one');
    cancelSuite({ suiteId: 'suite-one' });
  });

  /** 002 §10's list, one level up — what "the newest suite for this scope" is read from. */
  it('lists the suites of a scope through the engine', async () => {
    listSuites.mockResolvedValue([{ dir: '/w/.bruno-runs/suite-a', startedAt: '2026-08-05T14:22:01Z', flows: [] }]);

    await expect(listSuitesHandler({ scopeRoot: '/w' })).resolves.toEqual([
      { dir: '/w/.bruno-runs/suite-a', startedAt: '2026-08-05T14:22:01Z', flows: [] }
    ]);
    expect(listSuites.mock.calls[0][0].scopeRoot).toBe('/w');
    expect(typeof listSuites.mock.calls[0][0].ports.listDirectory).toBe('function');
  });

  /**
   * 002 §11.2: the two history reads carry the scope root the renderer sent, unchanged, to the
   * engine — which is where the containment check lives. The handler forwards and adds nothing,
   * because a second check here could disagree with the engine's.
   */
  it('hands the scope root through to the engine on both history reads', async () => {
    const { readRun, readCapture } = require('@bruno-max/flow');
    const { readRunHandler, readCaptureHandler } = require('./index');
    readRun.mockResolvedValue({ dir: '/w/.bruno-runs/suite-a/run-1', capturedSteps: [] });
    readCapture.mockResolvedValue({ stepId: 'login', attempt: 1 });

    await readRunHandler({ scopeRoot: '/w', dir: '/w/.bruno-runs/suite-a/run-1', stepIds: ['login'] });
    await readCaptureHandler({ scopeRoot: '/w', dir: '/w/.bruno-runs/suite-a/run-1', stepId: 'login', attempt: 1 });

    expect(readRun.mock.calls[0][0]).toMatchObject({ scopeRoot: '/w', dir: '/w/.bruno-runs/suite-a/run-1', stepIds: ['login'] });
    expect(readCapture.mock.calls[0][0]).toMatchObject({ scopeRoot: '/w', dir: '/w/.bruno-runs/suite-a/run-1', stepId: 'login', attempt: 1 });
  });
});

/**
 * L13.1 — a capture is read by the iteration of a loop as well as by its attempt (006 §8).
 *
 * The engine nests the two differently, so a host that named only the attempt would be reading the
 * first iteration's file whichever iteration the reader had chosen.
 */
describe('L13.1 — the host boundary names the iteration of a loop', () => {
  it('hands loopIteration through to the engine beside the dataset iteration', async () => {
    const { readCapture } = require('@bruno-max/flow');
    const { readCaptureHandler } = require('./index');
    readCapture.mockResolvedValue({ stepId: 'call_each', loopIteration: 2, attempt: 1 });

    await readCaptureHandler({
      scopeRoot: '/w',
      dir: '/w/.bruno-runs/suite-a/run-1',
      stepId: 'call_each',
      iteration: 1,
      loopIteration: 2,
      attempt: 1
    });

    expect(readCapture.mock.calls.pop()[0]).toMatchObject({ stepId: 'call_each', iteration: 1, loopIteration: 2, attempt: 1 });
  });
});

/**
 * 005-C §8, B6 — the host boundary the three new channels add: a structured edit, the step editor's
 * read, and the operations picker. `applyFlowEdits`, `readFlowEditModel` and `listFlowOperations` are
 * the engine's own real functions here, for `readFlowProperties`/`writeFlowProperties`'s reason above
 * — a handler tested against a stub of its own engine call would assert its own plumbing.
 */
describe('the host boundary (005-C B6)', () => {
  const os = require('os');
  const path = require('path');
  const fs = require('fs');

  const FLOW = 'version: 1\nmeta:\n  name: Checkout\n\nsteps:\n  - id: charge\n    operation: get /health\n';

  let scopeRoot;
  let scope;
  let entry;
  let applyFlowEditHandler;
  let readFlowEditModelHandler;
  let listFlowOperationsHandler;
  let stepRequestExampleHandler;

  beforeEach(() => {
    scopeRoot = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'flow-b6-')));
    scope = { workspaceRoot: scopeRoot };
    entry = path.join(scopeRoot, 'checkout.flow.yml');
    fs.writeFileSync(entry, FLOW, 'utf8');

    // The file-level `./ports` mock above answers every `readSpec` with the same empty document,
    // which cannot tell a readable binding from a missing one (B6.5) or load the real fixtures this
    // block writes to disk (B6.3). A fresh module registry with the real ports underneath — the ones
    // `ports.spec.js` already covers — is what lets `listFlowOperations` do its own OpenAPI reads.
    jest.resetModules();
    jest.doMock('./ports', () => ({
      createPorts: () => ({
        readFile: (target) => fs.promises.readFile(target),
        readSpec: async (source) => ({ text: await fs.promises.readFile(source, 'utf8'), from: 'file' })
      })
    }));
    ({ applyFlowEditHandler, readFlowEditModelHandler, listFlowOperationsHandler, stepRequestExampleHandler } = require('./index'));
  });

  afterEach(() => {
    fs.rmSync(scopeRoot, { recursive: true, force: true });
  });

  /** B6.1 — pins 005 §9.4's transform-not-write shape. */
  it('flow-apply-edit writes no file', () => {
    const before = fs.readFileSync(entry);

    const result = applyFlowEditHandler({
      entry,
      scope,
      content: FLOW,
      edits: [{ kind: 'step.patch', id: 'charge', patch: { set: { timeout: 5000 } } }]
    });

    expect(result).toEqual({
      ok: true,
      text: FLOW.replace('operation: get /health\n', 'operation: get /health\n    timeout: 5000\n'),
      changed: true
    });
    expect(fs.readFileSync(entry)).toEqual(before);
  });

  /** B6.2 — as 002 §11.3's read channels do. */
  it('rejects an entry outside the scope, and one that is not a flow, on all three handlers', async () => {
    const outside = path.join(scopeRoot, '..', 'elsewhere.flow.yml');
    const notes = path.join(scopeRoot, 'notes.txt');
    fs.writeFileSync(notes, 'not a flow', 'utf8');
    const edits = [{ kind: 'step.patch', id: 'charge', patch: { set: { timeout: 1 } } }];

    expect(() => applyFlowEditHandler({ entry: outside, scope, content: FLOW, edits })).toThrow('outside its scope');
    expect(() => applyFlowEditHandler({ entry: notes, scope, content: FLOW, edits })).toThrow('not a flow file');

    await expect(readFlowEditModelHandler({ entry: outside, scope })).rejects.toThrow('outside its scope');
    await expect(readFlowEditModelHandler({ entry: notes, scope })).rejects.toThrow('not a flow file');

    expect(() => listFlowOperationsHandler({ entry: outside, scope })).toThrow('outside its scope');
    expect(() => listFlowOperationsHandler({ entry: notes, scope })).toThrow('not a flow file');

    expect(() => stepRequestExampleHandler({ entry: outside, scope, stepId: 'charge' })).toThrow('outside its scope');
    expect(() => stepRequestExampleHandler({ entry: notes, scope, stepId: 'charge' })).toThrow('not a flow file');
  });

  /** B6.3 — the draft overlay reaches both reads. */
  it('answers the edit model and the operations picker from the draft, not the file on disk', async () => {
    fs.writeFileSync(
      path.join(scopeRoot, 'payments.yml'),
      'openapi: 3.0.0\npaths:\n  /charges:\n    post:\n      operationId: createCharge\n',
      'utf8'
    );
    const draft
      = 'version: 1\napis:\n  payments: ./payments.yml\nsteps:\n  - id: charge\n    operation: payments#createCharge\n';

    const model = await readFlowEditModelHandler({ entry, scope, content: draft });
    expect(model.apis.map((api) => api.alias)).toEqual(['payments']);

    const operations = await listFlowOperationsHandler({ entry, scope, content: draft });
    expect(operations.apis).toHaveLength(1);
    expect(operations.apis[0].alias).toBe('payments');
    expect(operations.apis[0].operations.map((operation) => operation.operationId)).toEqual(['createCharge']);

    // 005 §6.7 — the same draft, read for the step's own operation rather than the whole picker.
    const example = await stepRequestExampleHandler({ entry, scope, content: draft, stepId: 'charge' });
    expect(example).toEqual({ reason: 'no-request-body' });
  });

  /**
   * B6.8 — 001 §8.6's names, which the editor's linter has to be told or it underlines them.
   *
   * The model is read from text and a library is a file, so this half is the host's: the same ports
   * the draft reads through, resolving what each library declares.
   */
  it('answers the edit model with every name a script may call', async () => {
    fs.mkdirSync(path.join(scopeRoot, 'scripts'));
    fs.writeFileSync(
      path.join(scopeRoot, 'scripts', 'helpers.js'),
      'const lastFour = (v) => String(v).slice(-4);\nfunction digitsOnly(v) { return v; }\n',
      'utf8'
    );
    const draft = `${FLOW}functions:\n  use:\n    - ./scripts/helpers.js\n  label: (v) => v\n`;

    const model = await readFlowEditModelHandler({ entry, scope, content: draft });

    expect(model.functionNames).toEqual(expect.arrayContaining(['lastFour', 'digitsOnly', 'label']));
  });

  /**
   * A helper file mid-rename is reported as `unresolved-function-library` on the flow, by validate.
   * Failing the model over it would take the whole step editor down with it.
   */
  it('keeps the edit model when a library file cannot be read', async () => {
    const draft = `${FLOW}functions:\n  use:\n    - ./scripts/not-here.js\n  label: (v) => v\n`;

    const model = await readFlowEditModelHandler({ entry, scope, content: draft });

    expect(model.steps.map((step) => step.id)).toEqual(['charge']);
    expect(model.functionNames).toEqual(['label']);
  });

  /** B6.4 — as 002 §4.1c's create writes it. */
  it('relativizes an absolute api.add source before it reaches the engine', () => {
    const specPath = path.join(scopeRoot, 'payments.yml');

    const result = applyFlowEditHandler({
      entry,
      scope,
      content: FLOW,
      edits: [{ kind: 'api.add', binding: { alias: 'payments', source: specPath } }]
    });

    expect(result.ok).toBe(true);
    expect(result.text).toContain('payments: ./payments.yml');
  });

  /** B6.6 — as 001 §12.2 resolves it: against the flow within its own root, from the workspace beyond it. */
  it('relativizes an absolute uses: target before it reaches the engine', () => {
    const insert = (uses) => ({ kind: 'step.insert', step: { uses } });

    const beside = applyFlowEditHandler({ entry, scope, content: FLOW, edits: [insert(path.join(scopeRoot, 'shared', 'sign-in.flow.yml'))] });
    expect(beside.ok).toBe(true);
    expect(beside.text).toContain('  - id: sign_in\n    uses: ./shared/sign-in.flow.yml\n');

    const collectionRoot = path.join(scopeRoot, 'collections', 'payments');
    const collectionEntry = path.join(collectionRoot, 'flows', 'charge.flow.yml');
    const collectionScope = { workspaceRoot: scopeRoot, collectionRoot };
    const library = path.join(scopeRoot, 'flows', 'shared', 'sign-in.flow.yml');

    const reached = applyFlowEditHandler({ entry: collectionEntry, scope: collectionScope, content: FLOW, edits: [insert(library)] });
    expect(reached.ok).toBe(true);
    expect(reached.text).toContain('uses: workspace:flows/shared/sign-in.flow.yml\n');

    const elsewhere = applyFlowEditHandler({ entry, scope, content: FLOW, edits: [insert(path.join(scopeRoot, '..', 'elsewhere.flow.yml'))] });
    expect(elsewhere.ok).toBe(true);
    expect(elsewhere.text).toContain(`uses: ${path.join(scopeRoot, '..', 'elsewhere.flow.yml')}\n`);
  });

  /** B6.7 — as 001 §8.6 resolves a `use:` entry: against the flow's own directory. */
  it('relativizes an absolute functions.use source before it reaches the engine', () => {
    const script = path.join(scopeRoot, 'scripts', 'helpers.js');

    const used = applyFlowEditHandler({ entry, scope, content: FLOW, edits: [{ kind: 'functions.use', source: script }] });
    expect(used.ok).toBe(true);
    expect(used.text).toContain('functions:\n  use: [ ./scripts/helpers.js ]\n');

    const unused = applyFlowEditHandler({ entry, scope, content: used.text, edits: [{ kind: 'functions.unuse', source: script }] });
    expect(unused.ok).toBe(true);
    expect(unused.text).toBe(FLOW);
  });

  /** B6.5 */
  it('does not empty the picker when one binding is unreadable', async () => {
    fs.writeFileSync(
      path.join(scopeRoot, 'payments.yml'),
      'openapi: 3.0.0\npaths:\n  /charges:\n    post:\n      operationId: createCharge\n',
      'utf8'
    );
    const draft
      = 'version: 1\napis:\n  payments: ./payments.yml\n  shipping: ./missing.yml\nsteps:\n  - id: charge\n    operation: payments#createCharge\n';

    const operations = await listFlowOperationsHandler({ entry, scope, content: draft });

    expect(operations.apis).toHaveLength(2);
    const payments = operations.apis.find((api) => api.alias === 'payments');
    const shipping = operations.apis.find((api) => api.alias === 'shipping');

    expect(payments.error).toBeUndefined();
    expect(payments.operations.map((operation) => operation.operationId)).toEqual(['createCharge']);
    expect(shipping.error).toBeTruthy();
    expect(shipping.operations).toEqual([]);
  });
});

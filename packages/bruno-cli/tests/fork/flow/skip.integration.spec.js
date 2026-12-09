/**
 * `bru flow run` over a flow that `meta.skip:` parks — 001 §12.6, §14.2 and §14.8.
 *
 * It runs the CLI as a process because the exit code is half the contract: a skipped flow exits 0,
 * and a skip with no reason is not a skip at all but a validation error that exits 2.
 */
const { spawn } = require('child_process');
const fs = require('fs');
const http = require('http');
const os = require('os');
const path = require('path');

const { SUITE_DIRECTORY } = require('@bruno-max/flow');

const BRU = path.join(__dirname, '..', '..', '..', 'bin', 'bru.js');

const write = (root, file, body) => {
  fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
  fs.writeFileSync(path.join(root, file), body);
};

const listen = (server) =>
  new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(server.address().port)));

/** Never `spawnSync`: the API the flow calls is served from this process. */
const run = (args, cwd) =>
  new Promise((resolve) => {
    const child = spawn(process.execPath, [BRU, ...args], { cwd });
    let output = '';
    child.stdout.on('data', (chunk) => {
      output += chunk;
    });
    child.stderr.on('data', (chunk) => {
      output += chunk;
    });
    child.on('close', (status) => resolve({ status, output }));
  });

const latestSuite = (root) => {
  const captureRoot = path.join(root, '.bruno-runs');
  const [dir] = fs.readdirSync(captureRoot).filter((entry) => SUITE_DIRECTORY.test(entry)).sort().reverse();
  return {
    manifest: JSON.parse(fs.readFileSync(path.join(captureRoot, dir, 'suite.json'), 'utf8')),
    report: (name) => fs.readFileSync(path.join(captureRoot, dir, name), 'utf8')
  };
};

/** Each case spawns `bin/bru.js`, which costs a Node start and a real filesystem walk. */
jest.setTimeout(30000);

describe('bru flow run over a skipped flow', () => {
  let server;
  let port;
  let hits = 0;
  const staged = [];

  beforeAll(async () => {
    server = http.createServer((request, response) => {
      hits += 1;
      const failing = request.url.startsWith('/bad');
      response.writeHead(failing ? 500 : 200, { 'content-type': 'application/json' });
      response.end(JSON.stringify({ ok: !failing }));
    });
    port = await listen(server);
  });

  afterAll(() => {
    if (server) server.close();
    for (const root of staged) fs.rmSync(root, { recursive: true, force: true });
  });

  const flow = (operation, skip) =>
    [
      'version: 1',
      ...(skip === undefined ? [] : ['meta:', `  skip: ${skip}`]),
      'apis:',
      '  skip-api: ../apispec/skip-v1.yml',
      'steps:',
      '  - id: call',
      `    operation: skip-api#${operation}`,
      '    assert:',
      '      - res.status eq 200',
      ''
    ].join('\n');

  const operation = (name, route) =>
    [
      `  ${route}:`,
      '    get:',
      `      operationId: ${name}`,
      '      responses:',
      '        \'200\':',
      '          description: OK',
      ''
    ].join('\n');

  /** A workspace of its own per case. The skipped flow calls the failing route, so running it fails. */
  const stage = () => {
    const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'flow-skip-run-')));
    staged.push(root);

    write(root, 'workspace.yml', 'name: skip\n');
    write(
      root,
      'apispec/skip-v1.yml',
      [
        'openapi: 3.0.3',
        'info: { title: Skip API, version: 1.0.0 }',
        'servers:',
        `  - url: http://127.0.0.1:${port}`,
        'paths:',
        operation('ok', '/ok'),
        operation('bad', '/bad')
      ].join('\n')
    );

    write(root, 'flows/a-passes.flow.yml', flow('ok'));
    write(root, 'flows/b-skipped.flow.yml', flow('bad', '{ reason: "Vendor sandbox down, see PAY-123" }'));

    return root;
  };

  it('skips the flow in a directory run, says why, and exits 0', async () => {
    const root = stage();
    hits = 0;
    const result = await run(['flow', 'run', 'flows/', '--reporter-junit-flows'], root);

    expect(result.status).toBe(0);
    expect(result.output).toContain('skipped · Vendor sandbox down, see PAY-123');
    // Only the passing flow sent a request.
    expect(hits).toBe(1);

    const { manifest, report } = latestSuite(root);
    expect(manifest.flows.map((entry) => [entry.id, entry.outcome])).toEqual([
      ['flows/a-passes', 'passed'],
      ['flows/b-skipped', 'skipped']
    ]);
    expect(report('report-junit-flows.xml')).toContain('<skipped message="Vendor sandbox down, see PAY-123"/>');
  });

  it('skips the flow when it is named on the command line', async () => {
    const root = stage();
    const result = await run(['flow', 'run', 'flows/b-skipped.flow.yml'], root);

    expect(result.status).toBe(0);
    expect(latestSuite(root).manifest.flows[0].outcome).toBe('skipped');
  });

  it('runs the flow as an ordinary one under --run-skipped', async () => {
    const root = stage();
    const result = await run(['flow', 'run', 'flows/b-skipped.flow.yml', '--run-skipped'], root);

    expect(result.status).toBe(1);
    expect(latestSuite(root).manifest.flows[0].outcome).toBe('failed');
  });

  it('does not re-run a skipped flow under --retries', async () => {
    const root = stage();
    const result = await run(['flow', 'run', 'flows/', '--retries', '2', '--reporter-json'], root);

    expect(result.status).toBe(0);
    const { report } = latestSuite(root);
    const json = JSON.parse(report('report.json'));
    expect(json.summary.flows).toEqual({ total: 2, passed: 1, failed: 0, cancelled: 0, invalid: 0, skipped: 1, flaky: 0 });
    expect(json.flows[1]).toMatchObject({ outcome: 'skipped', skip: { reason: 'Vendor sandbox down, see PAY-123' } });
    expect(json.flows[1]).not.toHaveProperty('attempt');
  });

  // A skip that says nothing is the failure the required reason prevents.
  it('reports a skip with no reason as invalid, and exits 2', async () => {
    const root = stage();
    write(root, 'flows/b-skipped.flow.yml', flow('bad', 'true'));
    const result = await run(['flow', 'run', 'flows/b-skipped.flow.yml'], root);

    expect(result.status).toBe(2);
    expect(result.output).toContain('schema-violation');
    expect(latestSuite(root).manifest.flows[0].outcome).toBe('invalid');
  });

  it('marks the skipped flow in bru flow list', async () => {
    const root = stage();
    const result = await run(['flow', 'list', 'flows/'], root);

    expect(result.status).toBe(0);
    expect(result.output).toContain('flow, skipped');
    expect(result.output).toContain('2 flows · 1 skipped');
  });
});

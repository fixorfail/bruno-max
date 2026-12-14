const fs = require('fs');
const os = require('os');
const path = require('path');
const { locateRun } = require('./runLocation');

/** 002 §10 — a run or a suite opened from a location no workspace owns. */
describe('locating a run somebody picked', () => {
  let scopeRoot;
  let captureRoot;
  let suiteDir;
  let runDir;
  const listSuites = jest.fn();

  beforeEach(() => {
    scopeRoot = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'flow-open-')));
    captureRoot = path.join(scopeRoot, '.bruno-runs');
    suiteDir = path.join(captureRoot, '20260101-a1b2');
    runDir = path.join(suiteDir, 'checkout-1');
    fs.mkdirSync(runDir, { recursive: true });
    fs.writeFileSync(path.join(runDir, 'run.json'), '{}');
    listSuites.mockReset().mockResolvedValue([{ dir: suiteDir }, { dir: path.join(captureRoot, 'older') }]);
  });

  afterEach(() => fs.rmSync(scopeRoot, { recursive: true, force: true }));

  it('opens a run directory as a run, rooted where its .bruno-runs is', async () => {
    await expect(locateRun({ pathname: runDir, listSuites })).resolves.toEqual({ kind: 'run', dir: runDir, scopeRoot });
  });

  it('opens a direct child of .bruno-runs as a suite', async () => {
    await expect(locateRun({ pathname: suiteDir, listSuites })).resolves.toEqual({ kind: 'suite', dir: suiteDir, scopeRoot });
  });

  it('opens the newest suite when the capture directory itself is picked, or the folder holding it', async () => {
    const newest = { kind: 'suite', dir: suiteDir, scopeRoot };

    await expect(locateRun({ pathname: captureRoot, listSuites })).resolves.toEqual(newest);
    await expect(locateRun({ pathname: scopeRoot, listSuites })).resolves.toEqual(newest);
    expect(listSuites).toHaveBeenCalledWith(scopeRoot);
  });

  it('says so when the capture directory holds no runs', async () => {
    listSuites.mockResolvedValue([]);

    await expect(locateRun({ pathname: captureRoot, listSuites })).rejects.toThrow(/No runs were found/);
  });

  /** A run copied out without its `.bruno-runs` parent has no root for 002 §11.2 to contain it in. */
  it('refuses a directory that is not in a .bruno-runs, naming what to pick', async () => {
    const loose = path.join(scopeRoot, 'somewhere');
    fs.mkdirSync(loose);
    fs.writeFileSync(path.join(loose, 'run.json'), '{}');

    await expect(locateRun({ pathname: loose, listSuites })).rejects.toThrow(/Pick a \.bruno-runs folder/);
  });

  it('refuses a directory inside a run, and a path that is not a directory', async () => {
    const inner = path.join(runDir, 'steps');
    fs.mkdirSync(inner);

    await expect(locateRun({ pathname: inner, listSuites })).rejects.toThrow(/Pick a/);
    await expect(locateRun({ pathname: path.join(runDir, 'run.json'), listSuites })).rejects.toThrow(/Pick a/);
    await expect(locateRun({ pathname: undefined, listSuites })).rejects.toThrow(/Pick a/);
  });
});

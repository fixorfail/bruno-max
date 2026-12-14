const fs = require('fs');
const path = require('path');
const { CAPTURE_DIRNAME } = require('@bruno-max/flow');

/**
 * 002 §10 — what a directory somebody picked is, in 001 §14.5's layout: a suite, a run, or neither.
 *
 * A run made elsewhere arrives as a copy of a `.bruno-runs/` directory, or of something inside one,
 * at a path no workspace owns. 002 §11.2's reads take a `scopeRoot` and refuse a `dir` outside
 * `<scopeRoot>/.bruno-runs`; nothing in that rule says the root must be a workspace. So an opened
 * location is given a root of its own — the directory holding the `.bruno-runs` it was found in —
 * and is then read by the same handlers, under the same containment, as a local run.
 *
 * That is also the limit of what can be opened: a run directory copied out *without* its
 * `.bruno-runs` parent has no root to be contained in, and is refused with a message saying what to
 * pick instead.
 */

const UNRECOGNISED = `Pick a ${CAPTURE_DIRNAME} folder, or a suite or run folder inside one`;

const isDirectory = (pathname) => {
  try {
    return fs.statSync(pathname).isDirectory();
  } catch (error) {
    return false;
  }
};

/** The root whose `.bruno-runs` holds `pathname`, or is directly inside it; `undefined` for neither. */
const scopeRootFor = (pathname) => {
  const parts = pathname.split(path.sep);
  const at = parts.lastIndexOf(CAPTURE_DIRNAME);
  if (at > 0) {
    return parts.slice(0, at).join(path.sep) || path.sep;
  }
  return isDirectory(path.join(pathname, CAPTURE_DIRNAME)) ? pathname : undefined;
};

/**
 * `listSuites` is passed in rather than imported: it is the engine's reader with this host's ports
 * already bound, and the caller has both.
 */
const locateRun = async ({ pathname, listSuites }) => {
  if (typeof pathname !== 'string' || !pathname || !isDirectory(pathname)) {
    throw new Error(UNRECOGNISED);
  }

  const picked = path.resolve(pathname);
  const scopeRoot = scopeRootFor(picked);
  if (!scopeRoot) {
    throw new Error(UNRECOGNISED);
  }

  const captureRoot = path.join(scopeRoot, CAPTURE_DIRNAME);

  // The whole capture directory, or the folder holding it: its newest suite, which is what "the
  // run I was sent" most often is. Every run is in a suite's roster — `listSuites` rebuilds one for
  // a run made alone (001 §14.5).
  if (picked === scopeRoot || picked === captureRoot) {
    const [newest] = await listSuites(scopeRoot);
    if (!newest) {
      throw new Error(`No runs were found in ${captureRoot}`);
    }
    return { kind: 'suite', dir: newest.dir, scopeRoot };
  }

  if (fs.existsSync(path.join(picked, 'run.json'))) {
    return { kind: 'run', dir: picked, scopeRoot };
  }

  // A suite directory is a direct child of the capture directory, with or without a `suite.json`.
  if (path.dirname(picked) === captureRoot) {
    return { kind: 'suite', dir: picked, scopeRoot };
  }

  throw new Error(UNRECOGNISED);
};

module.exports = { locateRun };

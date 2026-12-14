/**
 * 002 §10 — where a directory under `.bruno-runs/` is contained.
 *
 * §11.2's reads take a `scopeRoot` and refuse a `dir` outside `<scopeRoot>/.bruno-runs`. A record
 * tab is keyed on such a directory and on nothing else, so the root is read back out of the path:
 * it is whatever holds the `.bruno-runs` the directory is in. That is the workspace or collection
 * for a local run, and the folder a capture was copied into for one made elsewhere — the same rule
 * for both, which is what lets one pane read either.
 *
 * The directory name is 001 §14.5's and is spelled here, as `actions.js` spells a suite's id: the
 * engine is the main process's, and the renderer imports nothing from it.
 */
const CAPTURE_DIRNAME = '.bruno-runs';

const SEPARATORS = /[\\/]/;

export const basenameOf = (dir) => (dir || '').split(SEPARATORS).filter(Boolean).pop() || '';

/** The scope root of a suite or run directory, or `undefined` for a path in no `.bruno-runs`. */
export const scopeRootOfCapture = (dir) => {
  const at = (dir || '').search(new RegExp(`[\\\\/]${CAPTURE_DIRNAME.replace('.', '\\.')}([\\\\/]|$)`));
  return at > 0 ? dir.slice(0, at) : undefined;
};

/** A suite directory is a direct child of `.bruno-runs`; a run's parent is its suite. */
export const suiteDirOfRun = (runDir) => runDir.replace(/[\\/][^\\/]+[\\/]?$/, '');

/** A run directory, from the suite it is in and the basename its roster line records. */
export const runDirIn = (suiteDir, runDir) => `${suiteDir}${suiteDir.includes('\\') ? '\\' : '/'}${runDir}`;

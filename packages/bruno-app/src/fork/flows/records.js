import find from 'lodash/find';
import { addTab } from 'providers/ReduxStore/slices/tabs';
import { uuid } from 'utils/common';
import { basenameOf, scopeRootOfCapture } from './runLocation';

/**
 * 002 §10's record tabs — opening one, and reading what it shows.
 *
 * Apart from `actions.js` because these reach upstream's `addTab`, and that module is in
 * `fork/registry.js`'s eager graph, which `registry.spec.js` pins clear of upstream modules. This
 * one is imported only by components, which the registry loads lazily.
 */

const ipc = () => window.ipcRenderer;

/**
 * §10's record tabs live in the active workspace's strip. A suite or a run opened from a directory
 * belongs to no flow the sidebar lists, and for one made elsewhere to no workspace either — but the
 * strip renders per collection (`collectionScope.js`), so a tab needs one, and the workspace the
 * reader is in is the one they opened it from.
 */
const activeStripUid = (state) =>
  find(state.workspaces.workspaces, (workspace) => workspace.uid === state.workspaces.activeWorkspaceUid)?.scratchCollectionUid;

const openRecordTab = ({ type, dir, tabName }) => (dispatch, getState) => {
  const collectionUid = activeStripUid(getState());
  if (!collectionUid) {
    return;
  }
  dispatch(addTab({ uid: uuid(), type, pathname: dir, tabName, collectionUid, preview: false }));
};

/** §10: a suite's results, in a tab keyed on the suite's directory. */
export const openSuiteTab = (dir) => openRecordTab({ type: 'flow-suite', dir, tabName: `Suite ${basenameOf(dir)}` });

/** §10: a run with no flow in the workspace to open into, in a tab keyed on the run's directory. */
export const openRunTab = (dir, name) => openRecordTab({ type: 'flow-run', dir, tabName: name || `Run ${basenameOf(dir)}` });

/** §10: a stored run read from its own directory, under the root that directory names. */
export const readRunAt = (dir) => async () =>
  ipc().invoke('renderer:flow-read-run', { scopeRoot: scopeRootOfCapture(dir), dir, stepIds: [] });

/**
 * §10: a run or a suite opened from wherever it is on disk — a capture copied from another machine,
 * or downloaded from a build.
 *
 * The picker is upstream's own directory dialog. What was picked is the main process's to say: it
 * can read the directory and the renderer cannot. Resolves to `undefined` when the dialog was
 * dismissed, and rejects with the host's message when the directory is not a capture.
 */
export const openRunFromDisk = () => async (dispatch) => {
  const pathname = await ipc().invoke('renderer:browse-directory');
  if (!pathname) {
    return undefined;
  }
  const located = await ipc().invoke('renderer:flow-locate-run', { pathname });
  dispatch(located.kind === 'suite' ? openSuiteTab(located.dir) : openRunTab(located.dir));
  return located;
};

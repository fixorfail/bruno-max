import { createSelector } from '@reduxjs/toolkit';
import { collectionUidForScope } from './collectionScope';

/**
 * The flow half of the DevTools network tab's list — 002 §8.5.
 *
 * A flow's requests leave the app through the dispatch port (002 §7.3) rather than through
 * `send-http-request`, so they reach neither a collection's `timeline` nor the request store, and
 * the panel could not see them at all. `Console/index.js` builds the panel's list and passes it to
 * `NetworkTab`, so it is the one place these rows are merged in.
 *
 * A flow request is mapped into the timeline entry the panel already reads rather than the panel
 * being taught a second shape: nothing downstream of the merge needs to know flows exist.
 */

/**
 * Every row carries a collection, including a workspace-scoped flow's — see `collectionScope`. The
 * details panel resolves the collection from it and hands it to the response viewer, which reaches
 * for `collection.uid`; a row without one crashes that viewer rather than merely reading as
 * unattributed.
 */
const flowEntries = (requestLogs, collections, workspaces) =>
  requestLogs.map((log) => {
    const collectionUid = collectionUidForScope({
      collectionRoot: log.collectionRoot,
      workspaceRoot: log.workspaceRoot,
      collections,
      workspaces
    });

    return {
      type: 'request',
      collectionUid,
      folderUid: null,
      // The panel keys a row and its selection on this; an attempt is the finest thing that can be
      // selected, so it is what makes the id unique — a poll's twenty attempts are twenty rows.
      itemUid: `${log.runId}:${log.stepId}:${log.iteration}:${log.attempt}`,
      timestamp: log.timestamp,
      data: {
        request: log.request,
        response: log.response,
        timestamp: log.timestamp
      }
    };
  });

/**
 * The flow reducer is read through a fallback so that a store assembled without `forkReducers` —
 * which is how upstream's own panel specs build one — renders the collection half rather than
 * throwing. Keeping that tolerance here is what stops the fork from having to edit those specs.
 */
export const selectFlowNetworkRequests = createSelector(
  [
    (state) => state.flows?.requestLogs || [],
    (state) => state.collections.collections,
    (state) => state.workspaces?.workspaces || []
  ],
  flowEntries
);

/**
 * The panel lists only the active workspace's collections, and only what was sent since it was last
 * cleared. The caller passes the collections it already scoped to, so a flow row is shown under
 * exactly the rules a collection's own row is, and those rules stay written once, in the panel.
 */
export const flowRequestsWithin = (flowRequests, collections, clearedAt) => {
  const collectionUids = new Set(collections.map((collection) => collection.uid));
  return flowRequests.filter((entry) => collectionUids.has(entry.collectionUid) && entry.timestamp > clearedAt);
};

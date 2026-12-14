import React, { useEffect, useState } from 'react';
import { useDispatch, useSelector } from 'react-redux';
import find from 'lodash/find';
import { addTab } from 'providers/ReduxStore/slices/tabs';
import { uuid } from 'utils/common';
import { listFlowSuites, openPastRun, scopeRootOf } from '../actions';
import { collectionUidForScope } from '../collectionScope';
import { flowLabel } from '../flowTree';
import { openRunTab, openSuiteTab, readRunAt } from '../records';
import { basenameOf, runDirIn, scopeRootOfCapture } from '../runLocation';
import { elapsed } from '../FlowTabPane/RunControls';
import StyledWrapper from './StyledWrapper';

/** 001 §14.2's outcomes, in the order a reader looks for them: what went wrong first. */
const OUTCOMES = ['failed', 'invalid', 'cancelled', 'skipped', 'passed'];

const when = (stamp) => (stamp ? stamp.replace('T', ' ').replace(/\.\d+Z$/, '') : '');

const samePath = (left, right) => left.replace(/\\/g, '/') === right.replace(/\\/g, '/');

/** A suite's own duration, from the two stamps its manifest carries. Absent while either is. */
const suiteDuration = (suite) => {
  const ms = Date.parse(suite.finishedAt) - Date.parse(suite.startedAt);
  return Number.isFinite(ms) ? elapsed(ms) : undefined;
};

/**
 * 002 §10 — one suite, whole.
 *
 * A suite's results are otherwise spread over the places that each show a part: §4.1's count in the
 * sidebar, 003 §4's strip above a graph, and a tab per flow. This is the roster itself — every flow
 * the suite selected, including the ones that never opened a run directory, which are exactly the
 * ones no other surface can show.
 *
 * **Nothing here is derived that the engine reports** (002-C R4). The roster and each outcome are
 * `suite.json`'s; a flow's step counts and its duration are that run's own `summary.json`, read per
 * row. The one thing computed is the count per outcome, which is a count of the rows on screen.
 *
 * The tab is keyed on the suite's directory, and its scope root is read back out of that path —
 * so a suite copied from another machine is read exactly as a local one is.
 */
const FlowSuiteTabPane = ({ tab }) => {
  const dispatch = useDispatch();
  const dir = tab.pathname;
  const scopeRoot = scopeRootOfCapture(dir);
  const flows = useSelector((state) => state.flows.flows);
  const collections = useSelector((state) => state.collections.collections);
  const workspaces = useSelector((state) => state.workspaces.workspaces);
  const suiteState = useSelector((state) => state.flows.suiteRun?.state);

  const [suites, setSuites] = useState(null);
  const [error, setError] = useState(null);
  /** Each run's own summary, by run directory. A row draws its outcome before this arrives. */
  const [runs, setRuns] = useState({});

  useEffect(() => {
    let current = true;
    dispatch(listFlowSuites(scopeRoot))
      .then((listed) => current && setSuites(listed || []))
      .catch((failure) => current && setError(failure?.message || 'The suite could not be read'));
    return () => {
      current = false;
    };
    // Re-listed when a suite ends, so a suite watched while it ran settles into its record.
  }, [dispatch, scopeRoot, suiteState]);

  const suite = find(suites, (entry) => samePath(entry.dir, dir));
  const runDirs = suite ? suite.flows.filter((record) => record.runDir).map((record) => runDirIn(suite.dir, record.runDir)) : [];
  const runDirsKey = runDirs.join('\n');

  useEffect(() => {
    let current = true;
    runDirsKey.split('\n').filter(Boolean).forEach((runDir) => {
      dispatch(readRunAt(runDir))
        .then((stored) => current && setRuns((known) => ({ ...known, [runDir]: stored })))
        // A run that cannot be read leaves its row with the outcome the roster gave it.
        .catch(() => {});
    });
    return () => {
      current = false;
    };
  }, [dispatch, runDirsKey]);

  if (error) {
    return (
      <StyledWrapper>
        <div className="flow-suite-message" data-testid="flow-suite-error">
          {error}
        </div>
      </StyledWrapper>
    );
  }

  if (!suites) {
    return (
      <StyledWrapper>
        <div className="flow-suite-message">Reading the suite…</div>
      </StyledWrapper>
    );
  }

  if (!suite) {
    return (
      <StyledWrapper>
        <div className="flow-suite-message" data-testid="flow-suite-missing">
          {`No suite is recorded at ${dir}.`}
        </div>
      </StyledWrapper>
    );
  }

  const counts = OUTCOMES.map((outcome) => ({ outcome, count: suite.flows.filter((record) => record.outcome === outcome).length })).filter(
    (entry) => entry.count
  );
  const retried = suite.retryOf ? find(suites, (entry) => basenameOf(entry.dir) === suite.retryOf) : undefined;
  const origin = suite.origin ? [suite.origin.host, suite.origin.environment, suite.origin.globalEnvironment].filter(Boolean).join(' · ') : '';

  /**
   * A row opens its flow's run. Into the flow's own tab when the flow is one this workspace lists
   * and the suite is that flow's scope's — §10's rule, where the run sits beside the editor and the
   * run control. Otherwise into a tab of the run alone: a suite from elsewhere names files that are
   * not here, and a path that happens to match one is not that flow's history.
   */
  const openRun = (record) => {
    const runDir = runDirIn(suite.dir, record.runDir);
    const flow = find(flows, (entry) => samePath(entry.pathname, record.file) && samePath(scopeRootOf(entry), scopeRoot));
    if (!flow) {
      dispatch(openRunTab(runDir, record.name));
      return;
    }

    dispatch(
      addTab({
        uid: uuid(),
        type: 'flow',
        pathname: flow.pathname,
        tabName: flowLabel(flow),
        collectionUid: collectionUidForScope({ collectionRoot: flow.collectionRoot, workspaceRoot: flow.workspaceRoot, collections, workspaces }),
        preview: false
      })
    );
    dispatch(openPastRun({ flow, entry: { dir: runDir }, stepIds: [] }));
  };

  return (
    <StyledWrapper data-testid="flow-suite-tab">
      <div className="flow-suite-header">
        <div className="flow-suite-title">
          <h2>Suite</h2>
          <span className="flow-suite-when">{when(suite.startedAt)}</span>
          {suiteDuration(suite) ? <span className="flow-suite-when">{suiteDuration(suite)}</span> : null}
          {origin ? <span className="flow-suite-origin">{origin}</span> : null}
          {typeof suite.exitCode === 'number' ? <span className="flow-suite-when">{`exit ${suite.exitCode}`}</span> : null}
        </div>

        <div className="flow-suite-counts" data-testid="flow-suite-counts">
          <span>{`${suite.flows.length} flows`}</span>
          {counts.map(({ outcome, count }) => (
            <span key={outcome} className={`flow-suite-outcome ${outcome}`} data-testid={`flow-suite-count-${outcome}`}>
              {`${count} ${outcome}`}
            </span>
          ))}
        </div>

        <div className="flow-suite-notes">
          {suite.retryOf ? (
            <span data-testid="flow-suite-retry-of">
              {'Reran what did not pass in '}
              {retried ? (
                <button type="button" className="flow-suite-link" onClick={() => dispatch(openSuiteTab(retried.dir))}>
                  {suite.retryOf}
                </button>
              ) : (
                suite.retryOf
              )}
            </span>
          ) : null}
          {/* §10: a roster rebuilt from run directories can only under-count — what it is missing
              are the flows that never ran. Said, so a short roster is not read as a short suite. */}
          {suite.partial ? <span data-testid="flow-suite-partial">Rebuilt from its run folders: a flow that never started is not listed.</span> : null}
        </div>

        {suites.length > 1 ? (
          <label className="flow-suite-history">
            Suite
            <select value={suite.dir} onChange={(event) => dispatch(openSuiteTab(event.target.value))} data-testid="flow-suite-selector">
              {suites.map((entry) => (
                <option key={entry.dir} value={entry.dir}>
                  {`${when(entry.startedAt)} · ${entry.flows.length} flows`}
                </option>
              ))}
            </select>
          </label>
        ) : null}
      </div>

      <div className="flow-suite-body">
        <table>
          <thead>
            <tr>
              <th>Flow</th>
              <th>Outcome</th>
              <th>Steps</th>
              <th>Duration</th>
              <th>Attempt</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {suite.flows.map((record) => {
              const stored = record.runDir ? runs[runDirIn(suite.dir, record.runDir)] : undefined;
              const summary = stored?.summary;
              return (
                <tr key={record.file} data-outcome={record.outcome} data-testid={`flow-suite-row-${record.id}`}>
                  <td>
                    <div className="flow-suite-name">{record.name}</div>
                    <div className="flow-suite-id">{record.id}</div>
                  </td>
                  <td>
                    <span className={`flow-suite-outcome ${record.outcome}`}>{record.outcome}</span>
                    {record.flaky ? <span className="flow-suite-flaky" title="An earlier attempt failed and a later one passed">flaky</span> : null}
                  </td>
                  <td>{summary ? `${summary.passed}/${summary.total} passed${summary.failed ? ` · ${summary.failed} failed` : ''}` : ''}</td>
                  <td>{elapsed(stored?.result?.duration) || ''}</td>
                  <td>{record.attempt || 1}</td>
                  <td>
                    {record.runDir ? (
                      <button type="button" className="flow-suite-link" onClick={() => openRun(record)} data-testid={`flow-suite-open-${record.id}`}>
                        Open run
                      </button>
                    ) : (
                      // 001 §14.5: a flow that failed validation, or was skipped, never opened a run.
                      <span className="flow-suite-none">no run</span>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </StyledWrapper>
  );
};

export default FlowSuiteTabPane;

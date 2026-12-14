import React, { useEffect, useRef, useState } from 'react';
import { useDispatch, useSelector } from 'react-redux';
import { usePersistedState } from 'hooks/usePersistedState';
import { useTrailingSplit } from 'fork/hooks/useTrailingSplit';
import { readRunAt } from '../records';
import { basenameOf, scopeRootOfCapture } from '../runLocation';
import { iterationSelected, pastRunLoaded, stepSelected } from '../slice';
import FlowGraph from '../FlowTabPane/FlowGraph';
import IterationStrip from '../FlowTabPane/IterationStrip';
import StepDetail from '../FlowTabPane/StepDetail';
import { elapsed } from '../FlowTabPane/RunControls';
import StyledWrapper from './StyledWrapper';

/** The inspector's width and its limits — §9's, shared with the flow tab through the same key. */
const MIN_GRAPH_WIDTH = 320;
const MIN_INSPECTOR_WIDTH = 320;
const DEFAULT_INSPECTOR_WIDTH = 400;

/**
 * 002 §10 — a run read from its own directory, with no flow in the workspace behind it.
 *
 * A stored run normally opens into its flow's tab (§10), where the run selector, the editor and the
 * run control stand beside it. A run made elsewhere, or of a flow since deleted, has no such tab to
 * open into: the flow is not in any scope the sidebar lists. Everything it needs is in the
 * directory all the same — 001 §14.5 records the description the run executed — so this pane is
 * §5's graph and §9's pane over that record, and nothing that would act on a file.
 *
 * The run is folded into the store under the directory's own path, by the reducer that folds any
 * stored run. A path under `.bruno-runs/` is no flow's pathname, so it collides with none; and the
 * same step selection, iteration and capture reads then work unchanged.
 */
const FlowRunTabPane = ({ tab }) => {
  const dispatch = useDispatch();
  const dir = tab.pathname;
  const scopeRoot = scopeRootOfCapture(dir);
  const run = useSelector((state) => state.flows.runs[dir]);
  const selectedStep = useSelector((state) => state.flows.selectedStep[dir]);
  const [error, setError] = useState(null);
  const [expandedSubflows, setExpandedSubflows] = useState([]);

  const splitRef = useRef(null);
  const [inspectorWidth, setInspectorWidth] = usePersistedState({ key: 'flows-inspector-width', default: DEFAULT_INSPECTOR_WIDTH });
  const { dragging, dragSize, dragbarProps } = useTrailingSplit({
    axis: 'horizontal',
    containerRef: splitRef,
    size: inspectorWidth,
    onSizeChange: setInspectorWidth,
    minLeading: MIN_GRAPH_WIDTH,
    minTrailing: MIN_INSPECTOR_WIDTH
  });

  const loaded = Boolean(run);
  useEffect(() => {
    if (loaded) {
      return undefined;
    }
    let current = true;
    dispatch(readRunAt(dir))
      .then((stored) => current && dispatch(pastRunLoaded({ pathname: dir, stored })))
      .catch((failure) => current && setError(failure?.message || 'The run could not be read'));
    return () => {
      current = false;
    };
  }, [dispatch, dir, loaded]);

  if (error) {
    return (
      <StyledWrapper>
        <div className="flow-run-message" data-testid="flow-run-error">
          {error}
        </div>
      </StyledWrapper>
    );
  }

  if (!run) {
    return (
      <StyledWrapper>
        <div className="flow-run-message">Reading the run…</div>
      </StyledWrapper>
    );
  }

  const description = run.description;
  const iteration = run.selectedIteration || 0;
  const nodeStates = run.steps?.[iteration] || {};
  const origin = run.origin ? [run.origin.host, run.origin.environment, run.origin.globalEnvironment].filter(Boolean).join(' · ') : '';

  const toggleSubflow = (id) =>
    setExpandedSubflows((current) => (current.includes(id) ? current.filter((entry) => entry !== id) : [...current, id]));

  return (
    <StyledWrapper data-testid="flow-run-tab">
      <div className="flow-run-header">
        <span className="flow-run-name">{description?.name || basenameOf(dir)}</span>
        <span className={`flow-run-status ${run.status || ''}`} data-testid="flow-run-tab-status">
          {run.status || run.state}
        </span>
        {run.summary ? (
          <span className="flow-run-counts">
            {`${run.summary.total} steps · ${run.summary.passed} passed · ${run.summary.failed} failed · ${run.summary.skipped} skipped`}
          </span>
        ) : null}
        {elapsed(run.duration) ? <span className="flow-run-counts">{elapsed(run.duration)}</span> : null}
        {origin ? <span className="flow-run-origin">{origin}</span> : null}
        <span className="flow-run-dir" title={dir}>
          {/* The row truncates from the left (`direction: rtl`), which would also carry the path's
              leading separator to its end; the mark keeps the text itself left-to-right. */}
          {`\u200e${dir}`}
        </span>
      </div>

      <IterationStrip run={run} onSelect={(index) => dispatch(iterationSelected({ pathname: dir, iteration: index }))} />

      {description ? (
        <div className={`flow-run-split${dragging ? ' is-dragging' : ''}`} ref={splitRef}>
          <FlowGraph
            description={description}
            nodeStates={nodeStates}
            running={false}
            diagnostics={description.diagnostics || []}
            selectedStep={selectedStep}
            expandedSubflows={expandedSubflows}
            showDataEdges
            paramValues={run.params}
            varValues={run.vars?.[iteration]}
            onSelectStep={(stepId) => dispatch(stepSelected({ pathname: dir, stepId }))}
            onFocusInspector={() => splitRef.current.querySelector('[data-flow-inspector]')?.focus()}
            onToggleSubflow={toggleSubflow}
          />
          {selectedStep ? (
            <>
              <div
                className="flow-run-split-handle"
                role="separator"
                aria-orientation="vertical"
                title="Drag to resize · double-click to reset"
                {...dragbarProps}
              />
              <StepDetail
                stepId={selectedStep}
                node={nodeStates[selectedStep]}
                declaredOutputs={description.nodes?.find((entry) => entry.id === selectedStep)?.outputs}
                running={false}
                scopeRoot={scopeRoot}
                runDir={run.dir}
                iteration={description.dataset ? iteration : undefined}
                onExpandSubflow={expandedSubflows.includes(selectedStep) ? undefined : () => toggleSubflow(selectedStep)}
                width={dragging ? dragSize : inspectorWidth}
              />
            </>
          ) : null}
        </div>
      ) : (
        // 001 §14.5 records the graph a run executed; one written before it did has nothing to draw
        // from, and there is no flow here to fall back on.
        <div className="flow-run-message" data-testid="flow-run-no-graph">
          This run did not record the flow it executed, so its graph cannot be drawn.
        </div>
      )}
    </StyledWrapper>
  );
};

export default FlowRunTabPane;

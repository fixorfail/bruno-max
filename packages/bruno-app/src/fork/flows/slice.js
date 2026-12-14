import { createSlice } from '@reduxjs/toolkit';

/**
 * API Flows renderer state — 002 §4 and §8.
 *
 * **Run state is keyed by flow path, not by tab** (§4.2). Closing the tab of a running flow does not
 * cancel it, and reopening reattaches; a run whose lifetime was a component's would drop events
 * exactly when 001 §11.3's cleanup steps are still running and nothing is watching.
 *
 * Nothing here computes flow semantics. Nodes, edges and ranks arrive from `describeFlow`, statuses
 * and reasons from `FlowEvent`s, bodies from `readCapture` — 002-C R4 asserts that this file grows
 * no parser and no status derivation of its own.
 */

/**
 * 002 §8.5. The panel is a debugging surface for the run in front of you, not a run archive — the
 * capture is that — so the oldest entries fall off rather than a long run growing the store without
 * bound. Comparable to the `logs` slice's own `MAX_LOGS`.
 */
const MAX_REQUEST_LOGS = 500;

const initialState = {
  /** The watcher's tree (002 §11.3's `FlowTreeEntry`), flat — the sidebar groups it by scope. */
  flows: [],
  /**
   * 002 §4.1d: the folders under each watched `flows/`, flat, as `{ pathname, workspaceRoot,
   * collectionRoot }`. Apart from `flows` because every reader of that list takes an entry for a file
   * it can open, and only the sidebar draws a folder — the one no file places being the empty one.
   */
  folders: [],
  /**
   * 002 §4.1d: the folders made from the `Libraries` label in this session. Libraries and flows share
   * `flows/`, so nothing on disk says an empty folder is for libraries; this is what keeps one under
   * that label until a library is put in it. Session state, like `folderExpansion`: after a restart an
   * empty folder shows under the flows.
   */
  libraryFolders: [],
  /** pathname -> { description, error, loading } from `describeFlow` (002 §11.1). */
  descriptions: {},
  /** pathname -> the state of the run being watched, folded from events (002 §8). */
  runs: {},
  /** runId -> pathname, so a batch of events finds its flow without the sender repeating it. */
  flowByRunId: {},
  /** pathname -> the stepId whose detail pane is open (002 §9). */
  selectedStep: {},
  /**
   * §8.4: the step a run's end selected, by flow — kept apart from `selectedStep` because §9's pane
   * treats the two differently. A step the reader chose opens where the pane was left; one the run
   * chose opens on what explains the failure. Cleared by any selection the reader makes.
   */
  runSelectedStep: {},
  /**
   * pathname -> the run panel's configuration (002 §7.2) — params, concurrency, dataset.
   *
   * Keyed by path for the reason `sources` is: `RequestTabPanel` renders only the focused tab, so a
   * configuration held in the pane's own `useState` is discarded by every tab switch. A library
   * flow's params are typed by hand before each run (§12.5), and losing them silently on the way to
   * another tab is indistinguishable from never having typed them.
   *
   * **Only `concurrency` and `dataset` are persisted** (`fork/snapshot.js`, 002 §7.2). The snapshot is
   * plaintext under `userData`, and a flow's params and variable overrides routinely hold a password —
   * those two live in memory for the life of the session and no longer.
   */
  configurations: {},
  /**
   * 002 §4.2: the workspace roots whose flow tabs have already been reopened from the snapshot.
   *
   * A workspace-scoped flow tab is the one tab upstream's snapshot cannot restore — it belongs to the
   * workspace's scratch collection, which the serializer skips and the hydration excludes by uid — so
   * the fork reopens those itself, once per scope.
   */
  restoredTabScopes: [],
  /** Every request the dispatch port sent, oldest first, for the DevTools network tab (002 §8.5). */
  requestLogs: [],
  /**
   * pathname -> the raw-editing session for that flow (002 §4.3).
   *
   * Keyed by path rather than held in the pane, for the reason §4.2 keeps run state here: a tab is a
   * view of a flow, not the thing itself, and an unsaved edit that a tab switch discarded would be
   * the one kind of state loss no editor is allowed.
   */
  sources: {},
  /**
   * 002 §4.1a: absolute folder path -> whether the sidebar is showing what is inside it.
   *
   * **A folder absent from this map is collapsed**, which is what upstream's collection folders do
   * (`slices/collections` creates every folder item `collapsed: true`) and therefore what a reader of
   * this sidebar already expects a folder to do. It also keeps the map to the folders someone has
   * actually opened rather than a key per directory on disk.
   *
   * Held here rather than in the section, because `SidebarSection` unmounts its children when it is
   * collapsed: state owned by the component would forget every open folder each time the section was
   * shut, which is the one gesture most likely to precede reopening it.
   */
  folderExpansion: {},
  /**
   * 002 §6 and §11.1: pathname -> the place in the flow's document a surface has asked to be shown,
   * as `{ line, column, nonce }`.
   *
   * **Held here rather than passed**, because the asking and the scrolling routinely happen in two
   * different tabs: §6 makes the document the primary diagnostic surface, and a diagnostic listed on
   * §4.2's run view has to reach §4.3's editor — which may not even be open yet when it is clicked.
   *
   * `nonce` is what makes asking twice for the same line two requests. Without it, clicking the same
   * diagnostic after scrolling away is a no-op, which is exactly when somebody clicks it.
   */
  documentAnchors: {},
  /**
   * 002 §10's suite run — the flows of a past suite being re-run, folded from `main:flow-suite-event`.
   *
   * **One at a time, and `null` when none is.** The host opens a single suite directory and runs the
   * roster through it in order, so a second suite started while one is in flight is not a state
   * anything can produce; the control that starts one becomes Cancel for as long as it runs.
   *
   * This holds only what the section header answers — which flow is where, and how far along the
   * suite is. Each flow's own outcomes arrive on the unchanged per-flow stream and are folded into
   * `runs` exactly as a single run's are, so there is no second viewer to drift from the first.
   */
  suiteRun: null
};

/**
 * 002 §4.3's editing session. `saved` is what is believed to be on disk, so *dirty* is a comparison
 * rather than a flag — a flag has to be cleared by every path that changes either side, and the one
 * that forgets leaves the tab claiming an edit that was written minutes ago.
 *
 * `opened` is the text this session started from, and it is what 005 §7.4's revert goes back to. It
 * is a third text rather than `saved` because the two part company at the first save: with auto-save
 * on they part company within a second, and a revert to `saved` would then discard nothing. It moves
 * only when the buffer is replaced from disk, since text the file no longer holds is not something
 * to offer to restore.
 */
const emptySource = () => ({ content: '', saved: '', opened: '', loading: true, saving: false });

/**
 * 005 §7.3 — how much of a draft's past the designer keeps. Texts rather than edits, because the
 * engine owns what an edit *means* and the renderer holds only what it produced; a count and a byte
 * cap so a long session over a large flow does not grow the store without bound.
 */
const HISTORY_ENTRIES = 50;
const HISTORY_BYTES = 2 * 1024 * 1024;

const pushHistory = (source, previous) => {
  const past = [...(source.history?.past || []), previous];
  let bytes = past.reduce((total, text) => total + text.length, 0);
  while (past.length > HISTORY_ENTRIES || (bytes > HISTORY_BYTES && past.length > 1)) {
    bytes -= past.shift().length;
  }
  source.history = { past, future: [] };
};

const emptyRun = ({ runId, iterationCount, captureDir, description, params, origin }) => ({
  runId,
  dir: captureDir,
  /**
   * §10: who started this run and against which environments, reported at `run:start` (001 §14.5).
   * A run recorded before the field existed, or started by a host that supplied none, has none —
   * the view says nothing rather than guessing which environment it ran against.
   */
  origin,
  /**
   * §5.6: what this run was started with, reported at `run:start` rather than read back from the
   * capture. The inputs node switches from boxes to a record the moment a run begins, and a node
   * waiting on the artifact would show a live run as having been started with nothing.
   */
  params,
  /** Filled per iteration from `iteration:vars`, keyed the way `steps` is. */
  vars: {},
  /**
   * The graph this run is executing — 001 §14.5's snapshot, reported at `run:start`.
   *
   * Pinning it is what keeps a run being watched from being redrawn out from under itself: §4.3
   * makes editing the file a two-second operation, and the watcher clears the stored description on
   * the save, so without this the running graph would follow the edit rather than the run.
   */
  description,
  state: 'running',
  status: undefined,
  summary: undefined,
  /**
   * §7.1: the moment 001 §11.3's cleanup grace expires, set when the run enters that phase.
   *
   * Its presence is what the run control reads, rather than a state of its own: cleanup is still the
   * run executing — `status: [cancelled]` steps report through the same stream — so a fourth value in
   * `state` would have every reader that asks "is this run in flight" answer no while it still is.
   */
  cleanupDeadline: undefined,
  /** §14.5's whole-run milliseconds, reported at `run:end`. */
  duration: undefined,
  /**
   * §4.1: the pass/fail mark this run leaves on the flow's sidebar row and tab label, and whether
   * the reader has been back to the flow since. Opening the flow clears it; the next run's end
   * raises it again.
   */
  outcomeSeen: false,
  iterationCount,
  selectedIteration: 0,
  /**
   * §8.3's strip: iteration index -> the outcome that iteration reported at `iteration:end`.
   *
   * The engine's own word rather than one folded out of the steps — R4 keeps status derivation out
   * of the renderer, and under `dataset.parallel > 1` the strip's whole job is to say which rows are
   * still going, which an aggregate computed here would have to guess at.
   */
  iterationStatus: {},
  // { [iteration]: { [stepId]: node } } — 001 §13.2 keys a step event by id *and* iteration, and
  // under `dataset.parallel > 1` two iterations of the same step are genuinely in flight at once.
  steps: {}
});

/**
 * 001 §13.2's `decidedBy`, keyed by iteration the way `steps` is.
 *
 * The run-level list is the union across iterations, and this view is drawn one iteration at a time
 * (§8.3) — so naming a step the *displayed* iteration ran perfectly well would be the summary
 * pointing at the wrong row. An iteration reports its own causes; this only re-keys them.
 */
const decidedByIteration = (result) =>
  Object.fromEntries((result.iterations || []).map((iteration) => [iteration.index, iteration.decidedBy || []]));

const nodesFor = (run, iteration) => {
  run.steps[iteration] = run.steps[iteration] || {};
  return run.steps[iteration];
};

/**
 * The step a failed run is opened on: the first that failed, in the order the run reached them, and
 * otherwise the first the engine says decided the verdict (001 §13.2) — a run can fail through a
 * step that did not, which §8.4's chips exist for.
 *
 * A sub-flow's internals are passed over. They are drawn only while their `uses:` step is expanded
 * (§5.4), and selecting a step that is not on the drawing would open the pane on nothing visible;
 * the `uses:` step fails with them and is.
 */
const firstFailure = (run) => {
  const iteration = run.selectedIteration || 0;
  const nodes = run.steps[iteration] || {};
  const internal = new Set((run.description?.nodes || []).filter((node) => node.parent).map((node) => node.id));
  const failed = Object.keys(nodes).find((id) => nodes[id].state === 'failed' && !internal.has(id));
  return failed || (run.decidedBy[iteration] || []).find((id) => !internal.has(id));
};

/**
 * 002 §8.2's node states. The four terminal ones are 001 §14.6's, unrenamed — R6 asserts the UI
 * paraphrases none of them, so a step's status is stored exactly as the engine reported it.
 */
const applyEvent = (state, event) => {
  if (event.type === 'run:start') {
    state.flowByRunId[event.runId] = event.flow;
    // 001 §13.2 reports the directory at run start, not only at run end, so §9 can open a
    // *running* step's capture. Absent when capture is disabled.
    state.runs[event.flow] = emptyRun(event);
    return;
  }

  const pathname = state.flowByRunId[event.runId];
  const run = pathname ? state.runs[pathname] : undefined;
  if (!run) {
    return;
  }

  switch (event.type) {
    case 'step:start':
      nodesFor(run, event.index)[event.id] = { state: 'running', operation: event.operation };
      break;

    case 'step:attempt': {
      const node = nodesFor(run, event.index)[event.id] || {};
      // The first attempt is the step simply running; `retrying` starts at the second, which is
      // what keeps a 20-attempt poll from reading as a hang (§8.2).
      node.attempt = event.attempt;
      node.state = event.attempt > 1 ? 'retrying' : 'running';
      // 006 §8: an attempt of a loop names its iteration, and the attempts of several iterations
      // interleave under `concurrency` — so the number above says nothing about whose it is. Kept
      // per iteration, which is what lets the pane offer an iteration's attempts while it runs.
      if (event.iteration !== undefined) {
        node.iterationAttempts = { ...node.iterationAttempts, [event.iteration]: event.attempt };
      }
      nodesFor(run, event.index)[event.id] = node;
      break;
    }

    // 006 §8: an iteration of a `loop:` step starts. The newest one is what the node says it is on,
    // as `attempt` is the newest attempt; `of` is absent for a cursor, which cannot say.
    case 'step:iteration': {
      const node = nodesFor(run, event.index)[event.id] || { state: 'running' };
      node.iteration = event.iteration;
      node.iterationOf = event.of;
      nodesFor(run, event.index)[event.id] = node;
      break;
    }

    case 'step:end': {
      const {
        status,
        reason,
        message,
        attempts,
        durationMs,
        rateLimitWaitMs,
        assertions,
        validation,
        outputs,
        capturePath,
        kind,
        loop
      } = event.result;
      nodesFor(run, event.index)[event.id] = {
        state: status,
        reason,
        // 001 §14.6's occurrence beside its rule: `reason` is the vocabulary, this is what happened.
        message,
        attempts,
        // 006 §4's summary of a step with `loop:`, which replaces what the iteration events said
        // while it ran. Absent on every other step.
        loop,
        durationMs,
        // 004 §7: how much of `durationMs` was the flow's own pacing rather than the API's latency.
        // Absent on every step of a flow that declares no `rateLimit:`.
        rateLimitWaitMs,
        assertions,
        validation,
        outputs,
        capturePath,
        kind
      };
      break;
    }

    case 'iteration:start':
      nodesFor(run, event.index);
      break;

    // §8.3: this row is done, and 001 §14.6's word for how. An iteration with a bucket and no entry
    // here is one still in flight, which is the whole of what the strip has to distinguish.
    case 'iteration:end':
      run.iterationStatus[event.index] = event.status;
      break;

    case 'iteration:vars':
      // §7.3 resolves `vars:` per iteration, so this arrives once per row and never replaces
      // another iteration's values.
      run.vars[event.index] = event.vars;
      break;

    /**
     * §7.1: cancellation has entered 001 §11.3's cleanup grace. The run control shows that state
     * explicitly — a flow whose `status: [cancelled]` steps keep working for up to 30 seconds after
     * a cancel is exactly when a UI that showed nothing would read as hung.
     */
    case 'run:cleanup':
      run.cleanupDeadline = event.deadline;
      break;

    case 'run:end':
      run.state = 'complete';
      run.status = event.result.status;
      run.summary = event.result.summary;
      // §8.4's elapsed time. The engine's own, rather than a renderer clock: a run watched from a
      // tab opened halfway through would otherwise be timed from when somebody started looking.
      run.duration = event.result.duration;
      run.cleanupDeadline = undefined;
      // §4.1: an outcome nobody has been back to the flow for is what the sidebar mark is about.
      run.outcomeSeen = false;
      run.decidedBy = decidedByIteration(event.result);
      /**
       * §13.2's run diagnostics — what happened during the run that did not stop it, and the reason
       * a run that failed on its own has to give. Nothing else in the store carries them: the tab's
       * other diagnostics describe the *file* (§6), which is a different question with the same word.
       */
      run.diagnostics = event.result.diagnostics || [];
      // §8.4: a run that ends failed opens on its failure. Only into an empty selection — a reader
      // with a step open has said what they are reading, and the verdict is not a reason to move it.
      if (run.status === 'failed' && !state.selectedStep[pathname]) {
        const failure = firstFailure(run);
        if (failure) {
          state.selectedStep[pathname] = failure;
          state.runSelectedStep[pathname] = failure;
        }
      }
      break;

    default:
      break;
  }
};

/**
 * 002 §11.3's suite stream, which runs alongside the per-flow one rather than replacing it.
 *
 * A suite is a roster and an order; a flow's *result* is the per-flow stream's, and folding an
 * outcome out of `suite:flow-end` into `runs` would be a second, weaker account of a run beside the
 * one every flow tab is already showing.
 */
const applySuiteEvent = (state, suiteId, event) => {
  if (event.type === 'suite:start') {
    state.suiteRun = {
      suiteId,
      startedAt: event.startedAt,
      state: 'running',
      flows: event.flows.map((flow) => ({ ...flow, state: 'pending' }))
    };
    return;
  }

  // A suite the host is still finishing after this one replaced it has nothing left to say here:
  // the header reports the suite in flight, and one at a time is what the runner offers.
  const suite = state.suiteRun;
  if (!suite || suite.suiteId !== suiteId) {
    return;
  }

  if (event.type === 'suite:end') {
    suite.dir = event.dir;
    /**
     * A cancel is the renderer's own fact — `suite:end` reports the same shape whether the suite ran
     * out of flows or was stopped — so an end must not overwrite it. Everything the cancel did stop
     * is recorded as `cancelled` in the manifest, which is where a run that was stopped is read back
     * from; this only keeps the header from calling it complete.
     */
    suite.state = suite.state === 'cancelled' ? 'cancelled' : 'complete';
    return;
  }

  const flow = suite.flows.find((entry) => entry.entry === event.entry);
  if (!flow) {
    return;
  }

  if (event.type === 'suite:flow-start') {
    flow.state = 'running';
    return;
  }

  if (event.type === 'suite:flow-end') {
    flow.state = 'done';
    // 001 §14.6's outcome, unrenamed — R6 asserts the UI paraphrases none of them.
    flow.outcome = event.outcome;
    // 001 §12.6's reason, the one thing a skipped chip can say beyond its outcome.
    if (event.skip) {
      flow.skip = event.skip;
    }
  }
};

/**
 * §6: every stored description is dropped, whatever changed.
 *
 * **Invalidating the file that changed is not enough, because a flow's diagnostics are not derived
 * from that file alone.** A sub-flow decides its callers' `unknown-param` and their reads of its
 * exports; an OpenAPI document decides every `unknown-operation` and `unknown-field` in every flow
 * that binds it; `flows/scripts/` and `flows/fixtures/` decide whether a `functions.use:` or a
 * `!file` resolves. Keyed invalidation left each of those reporting the *old* file until the flow
 * that read them happened to be touched, which is a validator that lies about work already done.
 *
 * Dropping all of them costs one describe per *open tab* — the reducer only clears state, and
 * `FlowTabPane` re-describes what it is mounted on. Precision here would mean tracking which files
 * each description was built from, which is a `describeFlow` contract change; this is the whole of
 * what correctness needs, and the accounting can follow if a describe ever becomes expensive.
 *
 * A draft is invalidated with them. §4.3's raw editor holds its own answer keyed on the text it
 * asked about, so a document that changed underneath it — its text untouched — would keep the
 * diagnostics of a question nobody would ask again; clearing the key is what re-arms that describe.
 */
const invalidateDescriptions = (state) => {
  state.descriptions = {};
  for (const source of Object.values(state.sources)) {
    source.describedContent = undefined;
  }
};

const slice = createSlice({
  name: 'flows',
  initialState,
  reducers: {
    /** `renderer:flow-watch-scope` resolved: what was already on disk for one scope. */
    flowsLoaded: (state, action) => {
      const { workspaceRoot, collectionRoot, flows } = action.payload;
      const isOtherScope = (flow) => flow.workspaceRoot !== workspaceRoot || flow.collectionRoot !== collectionRoot;
      state.flows = [...state.flows.filter(isOtherScope), ...flows];
    },

    /** `renderer:flow-list-folders` resolved: the folders already on disk for one scope (§4.1d). */
    foldersLoaded: (state, action) => {
      const { workspaceRoot, collectionRoot, folders } = action.payload;
      const isOtherScope = (folder) => folder.workspaceRoot !== workspaceRoot || folder.collectionRoot !== collectionRoot;
      state.folders = [...state.folders.filter(isOtherScope), ...folders];
    },

    /**
     * `main:flow-folder-updated` (§4.1d). No description is invalidated: a folder holds nothing a flow
     * reads, and the files that moved with one report themselves.
     */
    flowFolderUpdated: (state, action) => {
      const { event, entry } = action.payload;
      const others = state.folders.filter((folder) => folder.pathname !== entry.pathname);
      state.folders = event === 'unlinkDir' ? others : [...others, entry];
      if (event === 'unlinkDir') {
        state.libraryFolders = state.libraryFolders.filter((pathname) => pathname !== entry.pathname);
      }
    },

    /** §4.1d: a folder the `Libraries` label made, drawn under that label while it is empty. */
    libraryFolderCreated: (state, action) => {
      const { pathname } = action.payload;
      if (!state.libraryFolders.includes(pathname)) {
        state.libraryFolders.push(pathname);
      }
    },

    /** `main:flow-tree-updated` (002 §11.3). */
    flowTreeUpdated: (state, action) => {
      const { event, entry } = action.payload;
      const others = state.flows.filter((flow) => flow.pathname !== entry.pathname);

      state.flows = event === 'unlinkFile' ? others : [...others, entry];
      invalidateDescriptions(state);
    },

    /**
     * `main:flow-dependency-changed` (002 §11.3): a file no row of the sidebar stands for, which
     * some open flow's diagnostics may nonetheless be derived from — an OpenAPI document the watcher
     * follows by path, or a `flows/connectors.yml`.
     */
    flowDependencyChanged: (state) => {
      invalidateDescriptions(state);
    },

    /**
     * §4.3: the file changed underneath a raw editor that has no unsaved work, so the editor takes
     * the file's text.
     *
     * `loading` is deliberately not touched. Bruno's own save fires the same watcher event, so this
     * runs after every save — going back through the loading state would flash the pane on each one.
     * `saved` moves with `content` because the two now agree: this *is* what is on disk.
     */
    sourceRefreshed: (state, action) => {
      const { pathname, content } = action.payload;
      const source = state.sources[pathname];
      if (source) {
        // Text from disk that differs from the buffer is text nobody here has checked; the same text
        // — Bruno's own save coming back through the watcher — keeps the verdict it already has, or
        // every save would drop the editor for the length of a describe.
        if (source.content !== content) {
          source.parses = undefined;
        }
        source.content = content;
        source.saved = content;
        // §7.4: the session starts again from what the file now says. Reverting to the text it held
        // before would put back a document the file has moved away from, which is not a revert.
        source.opened = content;
        source.staleOnDisk = false;
        source.error = undefined;
        // The buffer was replaced from disk; a structured undo restoring text from before that
        // would discard what the file now says (005 §7.3).
        delete source.history;
      }
    },

    /**
     * The file changed underneath an editor that *does* have unsaved work. Taking the file's text
     * would discard it, and 002 §4.3 makes that the one loss an editor is not allowed — so the
     * editor keeps what was typed and the pane says the two have diverged.
     */
    sourceDivergedOnDisk: (state, action) => {
      const source = state.sources[action.payload.pathname];
      if (source) {
        source.staleOnDisk = true;
      }
    },

    describeStarted: (state, action) => {
      const { pathname } = action.payload;
      state.descriptions[pathname] = { loading: true };
    },

    describeSucceeded: (state, action) => {
      const { pathname, description } = action.payload;
      state.descriptions[pathname] = { loading: false, description };
    },

    describeFailed: (state, action) => {
      const { pathname, error } = action.payload;
      state.descriptions[pathname] = { loading: false, error };
    },

    /** A batch from `main:flow-run-event` — §8.1 batches per frame, order preserved within one. */
    runEventsReceived: (state, action) => {
      for (const event of action.payload.events) {
        applyEvent(state, { ...event, runId: action.payload.runId });
      }
    },

    /** One event from `main:flow-suite-event` — §11.3's suite stream, beside the per-flow one. */
    suiteEventReceived: (state, action) => {
      const { suiteId, event } = action.payload;
      applySuiteEvent(state, suiteId, event);
    },

    /**
     * The suite was stopped from here. Recorded on the way out rather than waiting for `suite:end`,
     * which reports a stopped suite and an exhausted one identically — the renderer is the only side
     * that knows which of the two this was.
     */
    suiteRunCancelled: (state, action) => {
      const suite = state.suiteRun;
      if (suite && suite.suiteId === action.payload.suiteId) {
        suite.state = 'cancelled';
      }
    },

    /**
     * §10: a past run opens into the same view as a live one, so it is folded into the same shape.
     * Building a second, weaker viewer for stored runs would guarantee the two drift.
     */
    pastRunLoaded: (state, action) => {
      const { pathname, stored } = action.payload;
      const steps = {};
      const iterationStatus = {};

      for (const iteration of stored.result?.iterations || []) {
        iterationStatus[iteration.index] = iteration.status;
        steps[iteration.index] = Object.fromEntries(
          iteration.steps.map((step) => [
            step.id,
            {
              state: step.status,
              reason: step.reason,
              message: step.message,
              attempts: step.attempts,
              loop: step.loop,
              durationMs: step.durationMs,
              assertions: step.assertions,
              validation: step.validation,
              outputs: step.outputs,
              kind: step.kind,
              // §9 reads a step's capture only where the run recorded one; a stored run says so the
              // same way a live one does (001 §13.2).
              capturePath: step.capturePath
            }
          ])
        );
      }

      // An interrupted run has no `summary.json`, so the only evidence is which steps have a
      // capture. Those render as having run; the rest stay pending. Neither claims an outcome.
      if (!stored.result) {
        steps[0] = Object.fromEntries(stored.capturedSteps.map((id) => [id, { state: 'ran' }]));
      }

      state.runs[pathname] = {
        runId: stored.runId,
        dir: stored.dir,
        state: stored.state,
        status: stored.status,
        summary: stored.summary,
        /** §8.4's elapsed, from the same field a live run reports. Absent for an interrupted run. */
        duration: stored.result?.duration,
        /**
         * §4.1's mark is about a run that ended while nobody was looking. Opening one from the
         * selector *is* looking, so a restored run never raises it.
         */
        outcomeSeen: true,
        diagnostics: stored.result?.diagnostics || [],
        // A run stored before `decidedBy` existed reports none, and an interrupted one has no
        // `summary.json` to report it in; neither is a run that nothing decided.
        decidedBy: stored.result ? decidedByIteration(stored.result) : {},
        iterationCount: stored.result?.iterations.length || 1,
        selectedIteration: 0,
        /** §8.3's strip, from the same field a live run reports at `iteration:end`. */
        iterationStatus,
        steps,
        /**
         * The graph this run executed (001 §14.5), which the tab draws instead of the flow's current
         * one. Painting a run's outcomes onto today's nodes drops a step renamed since, shows one
         * added since as never-started, and draws edges the run never had. Absent for a run written
         * before snapshots existed, which falls back to the current graph as it always did.
         */
        description: stored.description,
        source: stored.source,
        /**
         * §5.6: what this run was started with, secrets already masked by the engine (001 §14.4).
         * `undefined` for a run recorded before inputs were — the panel says "not recorded" rather
         * than drawing empty boxes, which would claim nothing was supplied.
         */
        params: stored.params,
        /** §5.6: `vars:` as each iteration resolved them, keyed by iteration the way `steps` is. */
        vars: stored.vars,
        /** A live run's provenance and a stored one's are the same record — 001 §14.5's manifest. */
        origin: stored.origin
      };
      state.flowByRunId[stored.runId] = pathname;
    },

    /**
     * §10: back to `current` in the run selector — the flow as it stands, with no run open.
     *
     * The tab draws the run it holds in preference to the file (§10's pinned graph), so returning to
     * the current flow is dropping the run rather than selecting a different one. `flowByRunId` goes
     * with it: it is what routes a run's events into this entry, and a mapping left behind would
     * fold late events into a run the view no longer has.
     *
     * A run in progress is not closed here. Its events have nowhere else to land and nothing
     * restores it mid-run, so the only way to leave one is to let it end (or cancel it); the
     * selector locks for the same reason.
     */
    runClosed: (state, action) => {
      const { pathname } = action.payload;
      const run = state.runs[pathname];
      if (!run || run.state === 'running') {
        return;
      }

      delete state.flowByRunId[run.runId];
      delete state.runs[pathname];
    },

    /**
     * §4.1: the flow was opened, so its finished run's pass/fail mark has been seen.
     *
     * The run itself is untouched — §10 keeps it on the tab, and the selector still lists it. What
     * is cleared is the *ambient* statement about it, which exists for the run you walked away from
     * and has nothing left to say once you are back.
     */
    runOutcomeSeen: (state, action) => {
      const run = state.runs[action.payload.pathname];
      if (run) {
        run.outcomeSeen = true;
      }
    },

    iterationSelected: (state, action) => {
      const { pathname, iteration } = action.payload;
      state.runs[pathname].selectedIteration = iteration;
    },

    /** §7.2's run panel, edited. The whole configuration is replaced: the panel owns it as a unit. */
    configurationChanged: (state, action) => {
      const { pathname, configuration } = action.payload;
      state.configurations[pathname] = configuration;
    },

    /**
     * §7.2: the run configuration as the last session left it, read back from the snapshot.
     *
     * **A configuration already in the store wins.** This arrives asynchronously, and a flow the
     * reader has already configured this session must not have their typing replaced by what was on
     * disk when the app started.
     */
    configurationsRestored: (state, action) => {
      for (const [pathname, configuration] of Object.entries(action.payload.configurations)) {
        if (!state.configurations[pathname]) {
          state.configurations[pathname] = configuration;
        }
      }
    },

    /**
     * §4.2: the workspace-scoped flow tabs of one scope have been reopened, so nothing reopens them
     * again.
     *
     * Recorded per scope rather than once, because scopes are watched as they open and a second
     * workspace's tabs are restored when *it* opens. Without the mark, every later watch of a scope
     * would reopen tabs the reader had since closed.
     */
    flowTabsRestored: (state, action) => {
      state.restoredTabScopes.push(action.payload.workspaceRoot);
    },

    /** `stepId` is null when the selection is cleared — clicking the selected node again (002 §9). */
    /** §4.1a: one folder row clicked. */
    folderToggled: (state, action) => {
      const { key } = action.payload;
      state.folderExpansion[key] = !state.folderExpansion[key];
    },

    /**
     * §4.1a's header actions, over the folders the section is currently showing.
     *
     * They take the keys rather than clearing the map, because the store holds every scope watched
     * since launch (§4.1) and the section shows one workspace's: collapsing what is in front of you
     * must not silently shut the folders of a workspace you are about to switch back to.
     */
    foldersExpanded: (state, action) => {
      for (const key of action.payload.keys) {
        state.folderExpansion[key] = true;
      }
    },

    foldersCollapsed: (state, action) => {
      for (const key of action.payload.keys) {
        delete state.folderExpansion[key];
      }
    },

    /**
     * §6 and §11.1: show this place in the flow's document.
     *
     * Asked for by a diagnostic that names a line (§6 anchors them there) and by a node click, which
     * §11.1 says scrolls the document to the step — which is what `FlowNode.position` is returned
     * for. A request with no position is not one: nothing here guesses a line.
     */
    documentAnchored: (state, action) => {
      const { pathname, line, column } = action.payload;
      if (typeof line !== 'number') {
        return;
      }

      const previous = state.documentAnchors[pathname];
      state.documentAnchors[pathname] = { line, column, nonce: (previous?.nonce || 0) + 1 };
    },

    stepSelected: (state, action) => {
      const { pathname, stepId } = action.payload;
      state.selectedStep[pathname] = stepId;
      delete state.runSelectedStep[pathname];
    },

    /** 002 §4.3 — the file's text, read when the raw editor opens. */
    sourceLoaded: (state, action) => {
      const { pathname, content } = action.payload;
      state.sources[pathname] = { ...emptySource(), content, saved: content, opened: content, loading: false };
    },

    sourceLoadFailed: (state, action) => {
      const { pathname, error } = action.payload;
      state.sources[pathname] = { ...emptySource(), loading: false, error };
    },

    /**
     * **Whether the draft parses is derived by the pane, not stored here.** It used to be a field on
     * the source, written only by this reducer — so every *other* path that moves `content`
     * (`sourceRefreshed` above, after a save or an edit made outside Bruno) left behind a verdict on
     * text that was no longer in the editor. One transient half-typed line then pinned "not saving"
     * for the rest of the session, over a file that had since been fixed on disk.
     *
     * The panes ask their own parser at render (§4.3's YAML, §4.5's JavaScript), which is also the
     * only place that knows which language this path is in. There is nothing to keep in step.
     */
    sourceEdited: (state, action) => {
      const { pathname, content } = action.payload;
      /**
       * A keystroke is text nobody has checked, so the verdict on the previous text does not carry
       * to this one — `parses` is unknown until the engine answers (002 §4.3). A *structured* edit
       * below keeps the verdict: the engine wrote that text and refused it if it did not parse, so
       * the draft is known to parse before the describe confirms it, and nothing that is gated on
       * the verdict — the affordances, the step editor — drops out while the answer is in flight.
       */
      const source = { ...(state.sources[pathname] || emptySource()), content, error: undefined, parses: undefined };
      // 005 §7.3: a hand-typed line ends the structured history. An undo that restored text from
      // before it would silently discard the line — the one loss an editor is not allowed.
      delete source.history;
      state.sources[pathname] = source;
    },

    /**
     * 005 §7.1 — the engine applied a structured edit to the draft, and this is the text it produced.
     *
     * The same move a keystroke makes, with two differences: the text it replaces goes onto §7.3's
     * history, and the last refusal is cleared, since an edit that landed answers whatever the
     * previous one was refused for.
     */
    structuredEdit: (state, action) => {
      const { pathname, content, previous } = action.payload;
      const source = state.sources[pathname];
      if (!source) {
        return;
      }
      pushHistory(source, previous);
      source.content = content;
      source.error = undefined;
      source.editError = undefined;
      source.parses = true;
    },

    /** The engine declined an edit, or the buffer moved while one was in flight (005 §7.2). */
    editRefused: (state, action) => {
      const { pathname, message } = action.payload;
      const source = state.sources[pathname];
      if (source) {
        source.editError = message;
      }
    },

    /**
     * 005 §9.2's model of the draft, kept beside the text it was read from — `modelContent` is to
     * the model what `describedContent` is to the description: the way a pane tells an answer about
     * the text on screen from one about the text three edits ago.
     */
    editModelRead: (state, action) => {
      const { pathname, model, content } = action.payload;
      const source = state.sources[pathname];
      // Dropped when the buffer has moved on, for `sourceDescribed`'s reason — and here the cost of
      // recording it is worse: the editor re-seeds its fields from the model, so a stale one landing
      // last would take a row the author just typed back out of the table.
      if (source && source.content === content) {
        source.model = model;
        source.modelContent = content;
      }
    },

    /**
     * 005 §7.4 — the draft goes back to the text the session started from.
     *
     * The text is restored into the *draft*, and the file is not written: that is §7.3's rule for
     * undoing past a save, and a revert is the same move over a longer reach. Where auto-save is on
     * it writes the restored text the way it writes any other edit, so the one path that touches the
     * file stays the one path that touches the file.
     *
     * The discarded draft goes onto the history, so ⌘Z takes a revert back like any other edit — as
     * far as the history still reaches, which a hand-typed line ends (§7.3). That is why the surface
     * asks before doing this.
     */
    sourceReverted: (state, action) => {
      const source = state.sources[action.payload.pathname];
      if (!source || source.content === source.opened) {
        return;
      }
      pushHistory(source, source.content);
      source.content = source.opened;
      source.error = undefined;
      source.editError = undefined;
      // Every text the session started from was read from the file, which the engine had parsed.
      source.parses = true;
    },

    editUndone: (state, action) => {
      const source = state.sources[action.payload.pathname];
      const past = source?.history?.past || [];
      if (!past.length) {
        return;
      }
      const previous = past[past.length - 1];
      source.history = { past: past.slice(0, -1), future: [...source.history.future, source.content] };
      source.content = previous;
      source.editError = undefined;
      // Every text on the history was a draft the engine wrote or one it answered for.
      source.parses = true;
    },

    editRedone: (state, action) => {
      const source = state.sources[action.payload.pathname];
      const future = source?.history?.future || [];
      if (!future.length) {
        return;
      }
      const next = future[future.length - 1];
      source.history = { past: [...source.history.past, source.content], future: future.slice(0, -1) };
      source.content = next;
      source.editError = undefined;
      source.parses = true;
    },

    /**
     * The draft's own graph, kept beside the draft rather than in `descriptions`.
     *
     * `descriptions` is what the run view draws, and it describes the file **on disk** — the one a
     * run would execute. Folding an unsaved draft into it would redraw the run view from text no run
     * can reach, and abandoning the edit would leave that drawing behind, since only a watcher event
     * clears the entry. Two descriptions of one flow is the honest shape here: they differ exactly
     * while the editor is ahead of the file, and saving is what makes them agree.
     */
    sourceDescribed: (state, action) => {
      const { pathname, description, content } = action.payload;
      const source = state.sources[pathname];
      // An answer about text no longer in the buffer is dropped, not recorded: two surfaces can ask
      // about successive drafts, and the older answer landing last would draw the older graph and
      // mark the newer text as unanswered.
      if (!source || source.content !== content) {
        return;
      }

      /**
       * The text this description was taken from, so the pane can tell a verdict on what is in the
       * editor from a verdict on what was in it three keystrokes ago. §4.3 asks the *engine* whether
       * a draft parses (002-C R4 leaves the renderer no parser of its own), and an engine answers
       * over IPC — so unlike a synchronous check the answer arrives late and has to say what it is
       * about.
       */
      source.describedContent = content;
      source.describeError = undefined;
      // 001 §14.6's own code for text that is not a document. The engine reports it as an anchored
      // diagnostic rather than by failing, which is what lets a broken flow open at all (§6).
      source.parses = !description.diagnostics.some((entry) => entry.code === 'parse-error');

      /**
       * §6's set, kept beside the description rather than inside it, because the two answer about
       * different text once a draft stops parsing: the drawing holds the last graph that could be
       * built, and the diagnostics are about what is in the editor now — which is where the anchored
       * `parse-error` is, and the whole of what §6 requires a broken flow to open into.
       */
      source.diagnostics = description.diagnostics;

      /**
       * **The last draft that parsed is what stays on the graph.** A document that did not parse
       * describes as an empty shell, and drawing it would blank the graph on every half-typed line —
       * §4.3 holds the drawing still instead and says that it is holding still. A flow that has never
       * parsed has no description at all, which is §6's empty graph for a broken file.
       */
      if (source.parses) {
        source.description = description;
      }
    },

    sourceDescribeFailed: (state, action) => {
      const { pathname, error } = action.payload;
      const source = state.sources[pathname];
      if (source) {
        source.describeError = error;
      }
    },

    sourceSaving: (state, action) => {
      const source = state.sources[action.payload.pathname];
      if (source) {
        source.saving = true;
      }
    },

    /**
     * What was written, not what is in the editor now: a save is asynchronous and the keystrokes
     * during it are genuinely unsaved. Recording the editor's current text instead is how an edit
     * made mid-save is marked clean and then lost.
     */
    sourceSaved: (state, action) => {
      const { pathname, content } = action.payload;
      const source = state.sources[pathname];
      if (source) {
        source.saved = content;
        source.saving = false;
        source.error = undefined;
        // Whatever the file held a moment ago, it holds this now.
        source.staleOnDisk = false;
      }
    },

    sourceSaveFailed: (state, action) => {
      const { pathname, error } = action.payload;
      const source = state.sources[pathname];
      if (source) {
        source.saving = false;
        source.error = error;
      }
    },

    /**
     * 002 §4.4: the flow moved, and everything this slice holds about it is keyed by where it was.
     *
     * A rename is the one change a watcher event cannot carry through. `unlinkFile` and `addFile`
     * arrive as two unrelated facts — a flow gone, a flow appeared — and folding them that way drops
     * the run being watched, the params typed into the run panel and the raw editor's session, all
     * of which belong to a file that never stopped existing. The dialog knows both paths, so it says
     * so once and every keyed map moves together.
     *
     * `flows` itself is left to the watcher. It is the tree, the tree is what is on disk, and two
     * writers of it would disagree the first time a rename failed halfway.
     */
    flowPathRenamed: (state, action) => {
      const { from, to } = action.payload;
      if (from === to) {
        return;
      }

      for (const keyed of [
        state.descriptions,
        state.runs,
        state.selectedStep,
        state.runSelectedStep,
        state.configurations,
        state.sources,
        state.documentAnchors
      ]) {
        if (keyed[from] !== undefined) {
          keyed[to] = keyed[from];
          delete keyed[from];
        }
      }

      // §8's events address a run by id and are resolved to a flow through this map, so a run still
      // in flight during the rename keeps reaching the flow it belongs to.
      for (const [runId, pathname] of Object.entries(state.flowByRunId)) {
        if (pathname === from) {
          state.flowByRunId[runId] = to;
        }
      }
    },

    /** A batch from `main:flow-request-log-batch` — §8.5. */
    requestLogsReceived: (state, action) => {
      state.requestLogs.push(...action.payload.requests);
      if (state.requestLogs.length > MAX_REQUEST_LOGS) {
        state.requestLogs = state.requestLogs.slice(-MAX_REQUEST_LOGS);
      }
    }
  }
});

export const {
  flowsLoaded,
  foldersLoaded,
  flowFolderUpdated,
  libraryFolderCreated,
  flowTreeUpdated,
  flowDependencyChanged,
  flowPathRenamed,
  describeStarted,
  describeSucceeded,
  describeFailed,
  runEventsReceived,
  suiteEventReceived,
  suiteRunCancelled,
  pastRunLoaded,
  runClosed,
  runOutcomeSeen,
  iterationSelected,
  configurationChanged,
  configurationsRestored,
  flowTabsRestored,
  folderToggled,
  foldersExpanded,
  foldersCollapsed,
  documentAnchored,
  stepSelected,
  requestLogsReceived,
  sourceLoaded,
  sourceLoadFailed,
  sourceRefreshed,
  sourceDivergedOnDisk,
  sourceEdited,
  sourceDescribed,
  sourceDescribeFailed,
  sourceSaving,
  sourceSaved,
  sourceSaveFailed,
  sourceReverted,
  structuredEdit,
  editRefused,
  editModelRead,
  editUndone,
  editRedone
} = slice.actions;

export default slice.reducer;

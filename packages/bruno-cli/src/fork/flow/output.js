/**
 * Console output — 001 §14.7.
 *
 * Stdout is for humans; reporters are for machines. Nothing here is a stable format — only the exit
 * code (§14.2) and the reporter files are — so what this module owes is a handful of properties
 * rather than a wording: no ANSI where a log file will keep it, a failure block that names the step
 * and why, and a summary in declaration order however the live lines interleaved.
 *
 * Colour and the writer are injected rather than reached for, so the properties are assertable
 * without a terminal.
 */
const UNICODE_MARKS = { success: '✓', failed: '✗', skipped: '○', cancelled: '⊘' };

// A Windows console printing mojibake is worse than a plain character (§14.7).
const ASCII_MARKS = { success: '+', failed: 'x', skipped: '-', cancelled: '!' };

const LEVELS = { silent: 0, quiet: 1, normal: 2, verbose: 3 };

// The width every step-line column is padded to, including the in-flight placeholder that a TTY
// row is later rewritten into — the two must line up or the rewrite reads as a layout shift.
const COLUMN = 24;

// §8.5's three origins, padded to the widest of them so the file paths beside them line up.
const ORIGIN_COLUMN = 'collection'.length;

const CURSOR_UP = (n) => `\u001b[${n}A`;
const CURSOR_DOWN = (n) => `\u001b[${n}B`;
const CLEAR_LINE = '\u001b[2K';

const duration = (ms) => (ms >= 1000 ? `${(ms / 1000).toFixed(1)}s` : `${Math.round(ms)}ms`);

/**
 * `NO_COLOR` and `FORCE_COLOR` are honoured as conventions rather than as one more flag, and a
 * non-TTY never gets escapes at all: a colour code in an archived CI log is corruption, and no
 * environment variable is allowed to put one there (§14.7's TTY/CI table).
 *
 * `--no-color` is the strongest signal — it is the user asking this run, right now — so it wins
 * over `FORCE_COLOR` rather than the other way round. `FORCE_COLOR` otherwise outranks `NO_COLOR`,
 * matching the convention both variables come from.
 */
const wantsColour = ({ tty, noColor, env = process.env }) => {
  if (!tty || noColor) return false;
  const forced = env.FORCE_COLOR;
  if (forced === '0' || forced === 'false') return false;
  if (forced !== undefined) return true;
  return !env.NO_COLOR;
};

/**
 * §14.7's operation column for a step that names no operation, which is a `uses:` step — §5.3 has a
 * step declare `operation:` or `uses:` and never neither. Repeating the id there would print the
 * same word twice in adjacent columns; what a reader wants instead is that this one line stands for
 * a whole flow, and how much of the run is behind it.
 *
 * `steps` is absent from a `step:start` an engine older than the field emitted, which still leaves
 * the kind worth naming.
 */
const subFlowLabel = (steps) =>
  steps === undefined ? 'sub-flow' : `sub-flow (${steps} ${steps === 1 ? 'step' : 'steps'})`;

/**
 * 006 §9: how far a loop has gone — `iteration 3/8`, or `iteration 3` where the source cannot say
 * how many values it holds, as a cursor cannot. A loop that ran nothing says that.
 */
const loopProgress = (count, of) => {
  if (count === 0) return 'no iterations';
  return of === undefined ? `iteration ${count}` : `iteration ${count}/${of}`;
};

const stemOf = (segments, depth) => segments.slice(-depth).join('/');

/**
 * §5.2's display rule over the flows being listed: a flow is shown by the final segment of its id,
 * and by as much of the path as tells it apart when that segment alone does not.
 *
 * Widened a segment at a time and only for the ids that collide, so one pair of `login`s does not
 * lengthen every other row. Two ids can share every segment only by being the same flow, which the
 * selection deduplicated, so the widening terminates on the whole id at worst.
 */
const displayNames = (ids) => {
  const segments = new Map(ids.map((id) => [id, id.split('/')]));

  return new Map(
    ids.map((id) => {
      const own = segments.get(id);
      let depth = 1;
      while (
        depth < own.length
        && ids.some((other) => other !== id && stemOf(segments.get(other), depth) === stemOf(own, depth))
      ) {
        depth += 1;
      }

      return [id, stemOf(own, depth)];
    })
  );
};

const createReporter = ({
  write = (line) => process.stdout.write(`${line}\n`),
  tty = Boolean(process.stdout.isTTY),
  noColor = false,
  unicode = true,
  verbosity = 'normal',
  env = process.env
} = {}) => {
  const colour = wantsColour({ tty, noColor, env });
  const marks = unicode ? UNICODE_MARKS : ASCII_MARKS;
  const level = LEVELS[verbosity] === undefined ? LEVELS.normal : LEVELS[verbosity];

  const paint = (code, text) => (colour ? `\u001b[${code}m${text}\u001b[0m` : text);
  const line = (text = '') => {
    if (level > LEVELS.silent) write(text);
  };

  const rowKey = (event) => `${event.index}:${event.id}`;

  // §14.7's TTY column: `step:start` registers the row a later rewrite targets, and every row
  // stays counted forever once printed — a rewrite replaces its content in place rather than
  // removing it, so the next placeholder's position is always `order.length`.
  const operations = new Map();
  const liveRows = new Map();
  const order = [];

  // A sub-flow is one step to its caller (§12); --verbose expands it to its internal steps. Applies
  // equally to the in-flight placeholder, or a collapsed sub-flow's internals would flash on screen
  // before being overwritten.
  const stepVisible = (id) => level >= LEVELS.normal && (level >= LEVELS.verbose || !id.includes('/'));

  const renderStepLine = (step, column) => {
    const mark = marks[step.status];
    const painted
      = step.status === 'failed' ? paint(31, mark) : step.status === 'success' ? paint(32, mark) : paint(90, mark);
    // A step that did not run has no duration worth printing, and one that ran and failed has no
    // use for the word "skipped" in front of its reason.
    const detail = step.status === 'skipped' ? `skipped · ${step.reason}` : duration(step.durationMs);
    // A loop (006 §9) is one line. It sends one request per iteration, so only the requests beyond
    // that are retries worth naming.
    const attempts = step.attempts > (step.loop ? step.loop.count : 1) ? `  ${step.attempts} attempts` : '';
    const looped = step.loop ? `  ${loopProgress(step.loop.count, step.loop.of)}` : '';
    // 004 §7: how much of the step's duration was its own politeness rather than the API's latency.
    // Dimmed and only when there was some — a flow that declares no `rateLimit:` never sees it.
    const paced = step.rateLimitWaitMs ? `  ${paint(90, `+${duration(step.rateLimitWaitMs)} paced`)}` : '';
    const why = step.status === 'failed' ? `  ${step.reason}` : '';
    // A skip gets its message on its own line, because a skip has no failure block to carry it and
    // `unresolved-dependency` on its own names nothing to go and fix (§14.6). A failure's message is
    // in the block below, where the assertions and schema errors that go with it already are.
    const note = step.status === 'skipped' && step.message ? `  ${paint(90, step.message)}` : '';
    // The operation, not a resolved URL, identifies a step (§14.7) — what the flow file names, not
    // what interpolation made of it. A step the reporter never saw start falls back to its id.
    const label = column || step.id;
    return `  ${painted} ${step.id.padEnd(COLUMN)} ${label.padEnd(COLUMN)} ${detail}${looped}${attempts}${paced}${why}${note}`;
  };

  const inFlightLine = (id, label, progress = '') => {
    const mark = paint(90, unicode ? '⋯' : '.');
    return `  ${mark} ${id.padEnd(COLUMN)} ${label.padEnd(COLUMN)} running${progress ? `  ${progress}` : ''}`;
  };

  /**
   * §14.7's `--verbose`: previews are otherwise never inlined, and only a step's *passing*
   * assertions appear here — a failing one is already in its failure block below, and a block that
   * said everything twice would stop being read.
   */
  const verboseLines = (step, preview) => {
    const extra = [];
    for (const assertion of step.assertions.filter((entry) => entry.passed)) {
      extra.push(`      ${paint(32, marks.success)} ${assertion.expr}`);
    }
    // Arrives pre-truncated to `capturePreviewBytes` and pre-masked (§14.4, §14.5) — printed as
    // given, never cut or redacted again here.
    if (preview?.request) {
      for (const row of preview.request.split('\n')) extra.push(`    ${unicode ? '→' : '>'} ${row}`);
    }
    if (preview?.response) {
      for (const row of preview.response.split('\n')) extra.push(`    ${unicode ? '←' : '<'} ${row}`);
    }
    return extra;
  };

  /**
   * On a TTY, an in-flight row is rewritten where it stands rather than appended a second time
   * (§14.7's TTY column): cursor up to it, clear it, print, cursor back down by one less than it
   * went up — the trailing newline every `write` appends supplies the last row, landing back on the
   * fresh line below the bottom-most row exactly as if nothing above had moved.
   */
  const rewriteRow = (position, text) => {
    const up = order.length - position;
    const down = up - 1;
    write(`${CURSOR_UP(up)}\r${CLEAR_LINE}${text}${down > 0 ? CURSOR_DOWN(down) : ''}`);
  };

  const stepLine = (event) => {
    const step = event.result;
    if (!stepVisible(step.id)) return;

    const key = rowKey(event);
    const text = renderStepLine(step, operations.get(key));
    const extra = level >= LEVELS.verbose ? verboseLines(step, event.preview) : [];

    const position = liveRows.get(key);
    if (tty && position !== undefined) {
      rewriteRow(position, text);
    } else {
      line(text);
    }
    for (const row of extra) line(row);
  };

  const failureBlock = (step) => {
    line();
    line(`  ${paint(31, step.id)} · ${step.reason}`);
    const failedAssertions = step.assertions.filter((entry) => !entry.passed);
    // §14.6's message, except where the lines below already are it: an `assertion-failed` message is
    // the same comparison the block expands underneath, and a block that says everything twice
    // stops being read.
    if (step.message && !failedAssertions.length) line(`    ${step.message}`);
    // The message of a loop names the iteration. Where it is not shown, the block names it instead
    // (006 §9), in the words that the flow and the capture directory use.
    if (failedAssertions.length && step.loop && step.loop.index !== undefined) {
      line(`    loop.index ${step.loop.index} · value ${JSON.stringify(step.loop.value)}`);
    }
    for (const assertion of failedAssertions) {
      line(`    ${assertion.expr}`);
      line(`      expected  ${JSON.stringify(assertion.expected)}`);
      line(`      actual    ${JSON.stringify(assertion.actual)}`);
    }
    for (const error of step.validation?.request?.errors || []) {
      line(`    request ${error.path} ${error.message}`);
    }
    if (step.capturePath) line(`    capture  ${step.capturePath}`);
  };

  return {
    /** Driven by the §13.2 event stream, so a hung run shows where it hung. */
    onEvent: (event) => {
      if (event.type === 'iteration:start' && event.row) {
        line(`  iteration ${event.index + 1} · ${Object.values(event.row).join(' · ')}`);
      }
      if (event.type === 'step:start') {
        const label = event.operation || subFlowLabel(event.steps);
        operations.set(rowKey(event), label);
        // Only a TTY gets a placeholder row: off one, a step that never settles still shows nothing
        // until it does, and §14.7's CI column asks for append-only lines rather than one that would
        // sit unfinished in an archived log forever.
        if (tty && stepVisible(event.id)) {
          const key = rowKey(event);
          liveRows.set(key, order.length);
          order.push(key);
          write(inFlightLine(event.id, label));
        }
      }
      // 006 §8: a TTY row says which iteration is in flight. Off a TTY there is no row to rewrite,
      // and the line of the step at its end says how far the loop went.
      if (event.type === 'step:iteration' && tty && stepVisible(event.id)) {
        const key = rowKey(event);
        const position = liveRows.get(key);
        if (position !== undefined) {
          rewriteRow(position, inFlightLine(event.id, operations.get(key) || event.id, loopProgress(event.iteration + 1, event.of)));
        }
      }
      if (event.type === 'step:end') stepLine(event);
    },

    flowStarted: (file) => {
      line();
      line(paint(1, file));
      line();
    },

    /**
     * 001 §12.6: a flow the suite did not run. The reason is printed whatever the verbosity short
     * of `--silent`, because it is the only thing a reader of the log can act on.
     */
    flowSkipped: (file, reason) => {
      line();
      line(paint(1, file));
      line();
      line(`  ${paint(90, marks.skipped)} skipped · ${reason}`);
    },

    flowFinished: (result) => {
      // The summary lists steps in declaration order however the live lines interleaved, so
      // anything diffed or archived has a deterministic form.
      const failures = result.iterations.flatMap((iteration) =>
        iteration.steps.filter((step) => step.status === 'failed')
      );
      for (const step of failures) failureBlock(step);

      /**
       * §11.2's `failOnUnresolved` fails a run through a step that is *skipped*, so a red run can
       * have no failure block at all and a summary line reading `0 failed`. §13.2's `decidedBy` names
       * the steps the verdict fell on; the ones with a block above already said it.
       *
       * The reason and message are repeated from the step's own line because `--quiet` prints no
       * step lines, and a CI log that names a step without saying what it did is a lookup nobody can
       * perform after the fact.
       */
      const steps = result.iterations.flatMap((iteration) => iteration.steps);
      const decided = (result.decidedBy || [])
        .filter((id) => !failures.some((step) => step.id === id))
        .map((id) => steps.find((step) => step.id === id))
        .filter(Boolean);

      for (const step of decided) {
        line();
        line(`  ${paint(31, `run ${result.status}`)} · ${step.id} ${step.status} · ${step.reason}`);
        if (step.message) line(`    ${step.message}`);
      }

      if (level < LEVELS.quiet) return;
      const { summary } = result;
      line();
      line(
        `  ${summary.failed} failed · ${summary.passed} passed · ${summary.skipped} skipped`
        + (summary.cancelled ? ` · ${summary.cancelled} cancelled` : '')
      );
    },

    /**
     * 001 §8.6's library, listed under `bru flow validate`.
     *
     * §8.5 names the cost a shared declaration pays — what a step can do is no longer visible by
     * reading the step — and answers it by printing what resolved and where it came from. A library
     * is the same trade over arbitrary code, so it is answered the same way: the functions a script
     * may call, and the file each one came from.
     *
     * Nothing is printed for a flow that declares none, which is most of them.
     */
    functions: (file, entries) => {
      if (!entries.length || level < LEVELS.normal) return;
      line();
      line(`${paint(1, file)}`);
      for (const entry of entries) {
        // A raw source file declares whatever it declares, and nothing here parses JavaScript to
        // find out — so it is listed as the file it is rather than as names it might not have.
        const name = entry.name || paint(90, '(source)');
        line(`  ${name.padEnd(24)} ${paint(90, entry.from)}`);
      }
    },

    /**
     * 001 §8.5's outputs, listed under `bru flow validate` beside the script library and paying for
     * the same thing: a connector file declares an operation's outputs for every flow that targets
     * it, so what a step publishes is no longer visible by reading the step. Each name is printed
     * with the layer that had the last say over it and the file that layer is — which is what keeps
     * a shared declaration findable without opening every file the flow binds.
     *
     * A step that resolved nothing is left out rather than printed empty: a `uses:` step publishes
     * its sub-flow's exports and declares no outputs of its own (§12), and rows saying so would be
     * most of the listing in a flow that composes sub-flows.
     */
    outputs: (file, steps) => {
      const declaring = steps.filter((step) => step.outputs.length);
      if (!declaring.length || level < LEVELS.normal) return;
      line();
      line(`${paint(1, file)}`);
      for (const step of declaring) {
        line(`  ${step.id}`);
        for (const output of step.outputs) {
          line(`    ${output.name.padEnd(24)} ${paint(90, `${output.origin.padEnd(ORIGIN_COLUMN)}  ${output.file}`)}`);
        }
      }
    },

    /**
     * 001 §14.7's listing — the flows a `run` with the same arguments would execute.
     *
     * A table a person reads, and deliberately not one to parse: §14.7 makes stdout human output and
     * machine output the reporters' job, so there is no `--json` here to become a second format to
     * keep in step with them.
     *
     * `kind` is the column §12.5 asks for. A library flow is skipped by a directory run, and a flow
     * silently not running is the thing it exists to prevent — so the ordinary kind is greyed and the
     * marked rows are what a scan lands on. §12.6's skip is marked in the same column for the same
     * reason: a run with these arguments does not execute that flow either. `file` carries the whole path however short the displayed
     * name came out, which is what keeps the listing from being the only place the answer is.
     */
    listing: (rows) => {
      const names = displayNames(rows.map((row) => row.id));
      const cells = rows.map((row) => ({
        name: names.get(row.id),
        kind: `${row.library ? 'library' : 'flow'}${row.skip ? ', skipped' : ''}`,
        steps: String(row.steps),
        // A Windows console printing mojibake is worse than a plain character (§14.7).
        tags: row.tags.length ? row.tags.join(', ') : unicode ? '—' : '-',
        file: row.file
      }));

      const widthOf = (key, header) => Math.max(header.length, ...cells.map((cell) => cell[key].length));
      const name = widthOf('name', 'id');
      const kind = widthOf('kind', 'kind');
      const steps = widthOf('steps', 'steps');
      const tags = widthOf('tags', 'tags');

      line(
        paint(1, `${'id'.padEnd(name)}  ${'kind'.padEnd(kind)}  ${'steps'.padStart(steps)}  ${'tags'.padEnd(tags)}  file`)
      );
      for (const cell of cells) {
        // Padded before it is painted: an escape sequence counts towards a string's length and would
        // put every column after it out by the width of the colour code.
        const marked = cell.kind === 'flow' ? paint(90, cell.kind.padEnd(kind)) : cell.kind.padEnd(kind);
        line(
          `${cell.name.padEnd(name)}  ${marked}  ${cell.steps.padStart(steps)}  ${cell.tags.padEnd(tags)}  `
          + paint(90, cell.file)
        );
      }

      const libraries = rows.filter((row) => row.library).length;
      const skipped = rows.filter((row) => row.skip).length;
      line();
      line(
        `${rows.length} ${rows.length === 1 ? 'flow' : 'flows'}`
        + (libraries ? ` · ${libraries} ${libraries === 1 ? 'library' : 'libraries'}` : '')
        + (skipped ? ` · ${skipped} skipped` : '')
      );
    },

    diagnostics: (file, entries) => {
      if (!entries.length) return;
      line();
      line(`${paint(1, file)}`);
      for (const entry of entries) {
        const label = entry.severity === 'error' ? paint(31, 'error') : paint(33, 'warning');
        // The line the rule fired on, when the engine could anchor it (§13.2). A diagnostic over a
        // hundred-step flow is close to unusable without one, and the file heading is already above.
        const where = entry.line === undefined ? '' : `${paint(90, `${entry.line}:${entry.column}`)}  `;
        line(`  ${label}  ${where}${entry.code}  ${entry.message}`);
      }
    }
  };
};

module.exports = { createReporter, wantsColour, UNICODE_MARKS, ASCII_MARKS };

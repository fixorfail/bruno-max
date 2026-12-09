/**
 * Reading a `.flow.yml` into the model the rest of the engine runs on — 001 §5.
 *
 * Parsing resolves §5.4's local tags to values with identity, and normalization applies every
 * default §5.2 and §5.3 name so no later stage has to ask whether a field was written. The two
 * belong together: a stage that saw the raw document would have to re-derive the implicit sequence
 * (§9.1) or a step's effective flags, and two derivations drift.
 */
import * as YAML from 'yaml';

import type { SkipReason, StepStatus } from './types/result';

/** §7.2's removal token. `null` keeps its ordinary meaning and sends a literal JSON null. */
export const DROP = Symbol('bruno.flow.drop');

/** §7.4's file reference. A class, so a hostile body cannot forge one by shape (§5.4). */
export class FileRef {
  path: string;
  filename?: string;
  contentType?: string;

  constructor(data: string | { path: string; filename?: string; contentType?: string }) {
    const fields = typeof data === 'string' ? { path: data } : data;
    this.path = fields.path;
    this.filename = fields.filename;
    this.contentType = fields.contentType;
  }
}

/** §7.4's three options, and the whole of them — a fourth key is a typo (§5.4). */
const FILE_OPTIONS = ['path', 'filename', 'contentType'];

/**
 * §5.4's local tags. Both `!file` forms build the same class, so the projected model is identical
 * whichever spelling an author used, and neither can be forged by an ordinary mapping of the same
 * shape.
 *
 * The tag list is built per parse rather than shared, because the mapping form reports: §5.4 makes
 * a `!file` carrying a key other than its three options a **parse error** rather than an ignored
 * one, and the constructor reading three fields and dropping the rest is how `filenmae:` uploads
 * under the wrong name in silence. The collector is where those land, since a tag's `resolve` has
 * the node — and so the offset — that a later pass over the resolved value no longer does.
 */
const tagsFor = (found: { message: string; offset: number }[]): YAML.CollectionTag[] =>
  [
    {
      tag: '!file',
      collection: 'map',
      resolve: (map: YAML.YAMLMap) => {
        const fields = map.toJSON();
        for (const key of Object.keys(fields)) {
          if (FILE_OPTIONS.includes(key)) continue;
          found.push({
            message: `!file has no ${key} option — it takes ${FILE_OPTIONS.join(', ')}`,
            offset: map.range ? map.range[0] : 0
          });
        }
        return new FileRef(fields);
      }
    },
    { tag: '!file', resolve: (value: string) => new FileRef(value) },
    { tag: '!...', resolve: () => DROP }
  ] as YAML.CollectionTag[];

/**
 * `merge: true` is load-bearing rather than incidental. `js-yaml` resolved a `<<:` merge key by
 * default and this parser does not, so a flow sharing step config through an anchor would silently
 * gain a literal `<<` field instead — a committed file changing meaning, which §15 forbids.
 */
const OPTIONS: YAML.ParseOptions & YAML.DocumentOptions & YAML.SchemaOptions = {
  merge: true,
  /**
   * **The parser never writes to the host's console.** Its default is to route advisories through
   * `process.emitWarning`, which lands in whatever stream the host happens to own: the CLI's, whose
   * output §14.7 defines and which reporters are parsed from, or the Electron main process's, where
   * nobody is reading. §13.1 has the engine report through its return value and nothing else, and a
   * dependency printing on its behalf is the same violation whoever wrote the line.
   *
   * What the library would have said is not lost — the conditions worth knowing about are checked
   * below and returned as parse errors, anchored at the line that caused them.
   */
  logLevel: 'silent'
};

/**
 * An interpolation left unquoted, which YAML reads as a mapping rather than as text.
 *
 * `token: {{ token }}` is a map whose one key is the map `{ token }`, so the step receives an object
 * where its author wrote a reference and the value is never interpolated at all. It is the one YAML
 * subtlety this format walks into by construction — `{{...}}` is 001 §7.3's syntax and `{` opens a
 * flow mapping — and it is silent in every direction otherwise: the file parses, the flow runs, and
 * the request goes out carrying `{"{ token }": null}`.
 *
 * A key can only be a collection through this mistake in a flow document; nothing in §5.4 has one.
 */
const unquotedInterpolations = (document: YAML.Document, lineCounter: YAML.LineCounter): ParseError[] => {
  const found: ParseError[] = [];

  YAML.visit(document, {
    Pair: (unused, pair) => {
      if (!YAML.isCollection(pair.key) || !pair.key.range) {
        return undefined;
      }
      const { line, col } = lineCounter.linePos(pair.key.range[0]);
      found.push({
        message: 'an interpolation must be quoted: {{ ... }} unquoted is read as YAML mapping syntax',
        line,
        column: col
      });
      return undefined;
    }
  });

  return found;
};

/** 1-based, matching `Diagnostic.line` / `column` (§13.2) and `FlowNode.position` (002 §11.1). */
export type Position = { line: number; column: number };

/**
 * Where each node of the document sits in its file. Addressed by the path through the *projected*
 * model, so a caller asks for `['steps', 3, 'assert', 0]` and never handles a YAML node.
 */
export type Positions = { at(path: (string | number)[]): Position | undefined };

/** A syntax error, with the place it was found. §14.3 reports these; nothing runs past one. */
export type ParseError = { message: string } & Position;

export type ParsedDocument = {
  model: Record<string, unknown>;
  positions: Positions;
  errors: ParseError[];
};

/**
 * One `depends` entry (§9.1). `skipReasons` narrows what a `skipped` parent must have been skipped
 * for; absent, every skip reason satisfies a `status` that includes `skipped`.
 */
export type DependencyEntry = { on: string; status: StepStatus[]; skipReasons?: SkipReason[] };

export type Depends = {
  mode: 'all' | 'any';
  entries: DependencyEntry[];
  /**
   * The edge came from §9.1's implicit sequence rather than from the file. Normalization otherwise
   * erases the difference, and 002 §5.3 needs it: `depends: [previous]` and no `depends:` at all
   * produce the same entries, and drawing them identically hides the rule that surprises authors.
   */
  implicit: boolean;
};

export type RetryPolicy = {
  maxAttempts: number;
  delay: number;
  backoff: 'fixed' | 'exponential';
  maxDelay: number;
  jitter: 'none' | 'full';
  shouldRetry?: string;
};

/**
 * The `loop:` block of 006, with the defaults applied.
 *
 * `over` and `start` stay as the author wrote them: a list, a value, or a whole-value reference.
 * The engine can resolve them only when the loop starts.
 * `max` is `NaN` when the file gives no number. `NaN` is never a valid bound.
 * The validator reports it as `loop-max-missing`. A run refuses it as `invalid-request`.
 */
export type LoopSpec = {
  over?: unknown;
  start?: unknown;
  next?: string;
  as: string;
  until?: string;
  max: number;
  concurrency: number;
};

export type OutputSpec = {
  /** §8.7's fourth source: `pre` takes the value from what the step computed before its request. */
  name: string;
  from: 'body' | 'headers' | 'status' | 'pre';
  path?: string;
  script?: string;
  /**
   * §8.1's `default:`, the value for an output that was not produced. `hasDefault` carries the
   * presence: `default: null` is a default of `null`, and is not the same as no default.
   */
  hasDefault?: true;
  default?: unknown;
};

/**
 * §8.7's `pre:` block — a name and the script that produces it, in declaration order.
 *
 * An array rather than a record because the order is the evaluation order, and a throw stops the
 * rest: which ones ran is what the author has to reason about, and a record's key order is a weaker
 * promise than the list the file was written as.
 */
export type PreSpec = { name: string; script: string };

export type AssertionSpec = { expr: string; op: string; value?: string; source: string };

/**
 * §9.1's slot, and how many of its writers a reader has to descend from.
 *
 * `all` is the join shape the rule was written for: several branches may run, and a step reading the
 * slot below them must be downstream of every one, so the read is never a race against a branch still
 * in flight. `any` is the *alternative* shape — branches that exclude each other, where one writes
 * and the steps after it on that same branch read. No reader can descend from every writer there,
 * because by construction only one writer ever runs.
 *
 * The distinction is declared rather than inferred: `when:` is a runtime predicate, so whether two
 * branches truly exclude each other is not knowable here. `all` stays the default, so `any` is
 * something an author asks for.
 */
export type SlotDeclaration = { writers: 'all' | 'any' };

export type StepFlags = {
  failOnStatusCode: boolean;
  failOnUnresolved: boolean;
  validateRequest: boolean;
  validateSchema: boolean;
  strictSchema: boolean;
};

export type NormalizedStep = {
  id: string;
  name?: string;
  /**
   * §5.3's open metadata block, verbatim: no interpolation and no coercion, because the engine
   * reads no key of it — a reporter does (`meta.testId` is the case id JUnit carries). `{}` both
   * when absent and when the file wrote a non-mapping; `NormalizedFlow.malformedMeta` is what
   * separates those two, for the one caller that has to.
   */
  meta: Record<string, unknown>;
  kind: 'operation' | 'subflow';
  operation?: { alias: string; operationId: string };
  uses?: string;
  args: Record<string, unknown>;
  auth?: string;
  depends: Depends;
  when: (string | { script: string })[];
  body?: unknown;
  bodyFile?: string;
  /** §8.7, evaluated after `when:` and before the request is materialized. */
  pre: PreSpec[];
  query: Record<string, unknown>;
  headers: Record<string, unknown>;
  pathParams: Record<string, unknown>;
  contentType?: string;
  outputs: OutputSpec[];
  /**
   * The inherited connector entries this step drops with `!...` (§8.5). Names rather than outputs,
   * because a suppression declares nothing: it exists only against what a connector file supplies,
   * and resolving the two together is `connectors.ts`'s.
   */
  suppressedOutputs: string[];
  shared: { slot: string; output: string }[];
  assert: AssertionSpec[];
  retry: RetryPolicy;
  /** Absent when the step sends one request. That is the case for nearly every step. */
  loop?: LoopSpec;
  flags: StepFlags;
  /**
   * §10.1's null tolerance for this step's response check, resolved — the step's own `strictNulls:`
   * where it wrote one, otherwise its binding's (§6.2), otherwise strict.
   *
   * Not one of `flags`, because it is not resolved the way those are. A flag is the step's own value
   * over the flow's `config:`; this one is the step's over the *binding's*, and a binding is
   * whichever API the step talks to — a flow may bind two, and one file-wide answer for both would
   * be a statement about no document in particular. `Connectors.apply` resolves it, so `undefined`
   * here means a flow that was read but never applied, which is strict.
   */
  strictNulls?: boolean;
  timeout?: number;
  maxDuration?: number;
  /** Where the step's node starts, so a diagnostic and a graph node can point at it. */
  position?: Position;
};

/**
 * §6.2's declared pacing for a binding — how fast this flow is willing to call the service.
 *
 * A client-side politeness limit, and only that: nothing here reads a 429 or a `Retry-After`,
 * because a limit inferred from rejections is a limit you only find by being rude first, and it
 * would make a run's rate depend on what the server did the last time. 004 §4.
 *
 * `burst` is the bucket's capacity. At its default of 1 the bucket holds one token, which is strict
 * even spacing — the shape an author means by "no faster than N per minute". A larger burst lets a
 * flow open at full speed and settle to the rate, which is what an API that publishes a burst
 * allowance is describing.
 */
export type RateLimit = {
  requests: number;
  per: 'second' | 'minute' | 'hour';
  burst: number;
};

export type ApiBinding = {
  alias: string;
  source: string;
  baseUrl?: string;
  auth?: string;
  defaultHeaders: Record<string, unknown>;
  defaultQuery: Record<string, unknown>;
  /**
   * §6.2's presentation colour. It changes nothing about what a flow *does* — it is carried here
   * because the binding is the thing being coloured and the file is the only place an author can say
   * so; 002 §5.1 is the reader.
   */
  color?: string;
  /**
   * §6.2's `rateLimit:`, as authored or as a connector file supplied it (§8.5). Absent means this
   * binding declares no pacing — which is not the same as "unpaced": 004 §6 shares one bucket per
   * resolved document across the run, so a binding without a limit is still paced when another
   * binding in the same run declared one for the same document.
   */
  rateLimit?: RateLimit;
  /**
   * §10.1's `strictNulls:` for every step through this binding — authored here, or supplied once for
   * every flow in a scope by a connector file (§8.5).
   *
   * It belongs to the binding because it is a property of the *service*: whether an API serializes
   * an absent value as `null` is true of the document, not of the flow that happens to call it.
   * Absent means strict, which is what a document that says nothing about null already means.
   */
  strictNulls?: boolean;
  /**
   * A `baseUrl:` a connector file supplied (§8.5) — **never authored**, and never written back out.
   *
   * It is a field of its own rather than filled into `baseUrl` because §6.3 ranks it differently: a
   * scope file's host is a default for a flow that named none, and loses to the flow's own
   * `config.baseUrl`. Everything else a connector file supplies has no flow-level counterpart to
   * lose to, and is filled in place.
   */
  inheritedBaseUrl?: string;
};

/**
 * §8.6's script library: the functions every `script:` in this flow can call.
 *
 * `use` is the files it draws them from, in order, and `define` is what the flow itself declares —
 * the same block, because a library assembled from files and one written inline are the same thing
 * to a script that calls it.
 */
export type FunctionLibrary = {
  use: string[];
  define: Record<string, string>;
};

export type FlowConfig = StepFlags & {
  baseUrl?: string;
  concurrency: number;
  maxRunDuration?: number;
  cleanupGrace: number;
  retry?: Partial<RetryPolicy>;
  /** §14.4's denylist additions. */
  redactHeaders: string[];
  /** §14.5's inline preview cap, in bytes; 8 KB unless the flow says otherwise (§5.2). */
  capturePreviewBytes: number;
  /** §8.2's largest body, in bytes, that an output script gets as `res.base64`; 10 MB by default. */
  scriptBytesLimit: number;
};

/**
 * §5.5's stage boundary: a name, and the step whose column the rule is drawn before. Membership is
 * the run of the step list from here to the next boundary, so a stage names one step however many
 * it covers — adding a step inside a stage is not an edit to `stages:`.
 */
export type StageBoundary = { name: string; from: string };

export type NormalizedFlow = {
  /** Absolute path; a flow's identity is its path (§5.2). */
  file: string;
  version: number;
  meta: { name?: string; description?: string; testId?: string; tags: string[]; library: boolean };
  apis: Record<string, ApiBinding>;
  functions: FunctionLibrary;
  config: FlowConfig;
  authProfiles: Record<string, Record<string, unknown>>;
  /**
   * Where a profile came from, for the profiles a connector file supplied (§8.5) — keyed by name,
   * absent for every profile the flow declared itself.
   *
   * It exists for one message. A step inheriting a binding's `auth:` never mentions the profile, and
   * the profile never mentions the flow: a `{{shared.x}}` inside one surfaces as a diagnostic about
   * a step that reads a slot nothing in the file it is in refers to. Naming the file that wrote the
   * profile is the difference between that and a diagnostic the author can act on.
   */
  authProfileOrigins: Record<string, string>;
  vars: Record<string, unknown>;
  /** §9.1's slots, by name, with the rule a reader of each one answers to. */
  shared: Record<string, SlotDeclaration>;
  dataset?: { source: string; parallel: number };
  params: Record<string, { required: boolean; default?: unknown; secret: boolean }>;
  exports: Record<string, string>;
  /** Retained so a caller can anchor to a node no step owns — an `apis:` binding, say. */
  positions: Positions;
  /** Non-empty means nothing else here is trustworthy; §14.3 reports these and stops. */
  errors: ParseError[];
  /**
   * Ids of steps whose `meta:` was something other than a mapping. Normalizing it to `{}` gives
   * every reader one shape at the cost of the fact that the author wrote something else, and
   * `validateFlow` is the only thing that needs that fact back (§14.6's `invalid-step-meta`).
   */
  malformedMeta: string[];
  /**
   * The projected document (§5.4) as written, retained for the checks that are about what the file
   * *says* rather than about what it means.
   *
   * `malformedMeta` is the same fact one field at a time: normalization applies every default so no
   * later stage has to ask whether a field was written, and §14.3 is the one caller that has to ask.
   * A `retry:` on a `uses:` step (§12.4) and a `depends: { all: [] }` (§9.1) are indistinguishable
   * from their defaults once normalized, and both are errors — so the alternative to keeping the
   * document is a normalized field per rule, invented for a reader that already had the document.
   */
  raw: Record<string, unknown>;
  steps: NormalizedStep[];
  /**
   * §5.5's stages, in the order the file declares them. Presentation only: nothing below reads
   * these, and a flow with the block deleted runs identically — 002 §5.5 is the sole reader.
   */
  stages: StageBoundary[];
};

export const asRecord = (value: unknown): Record<string, unknown> =>
  value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : {};

const asArray = <T>(value: unknown): T[] => {
  if (Array.isArray(value)) return value as T[];
  return value === undefined || value === null ? [] : [value as T];
};

const DEFAULT_STATUS: StepStatus[] = ['success'];

/**
 * A step with no `depends` depends on the step immediately above it (§9.1), so a plain list is a
 * plain sequence and an author who never writes `depends` never has to think about the graph.
 */
const normalizeDepends = (raw: unknown, previous?: string): Depends => {
  const entry = (item: unknown): DependencyEntry => {
    if (typeof item === 'string') return { on: item, status: DEFAULT_STATUS };
    const mapping = asRecord(item);
    const status = asArray<StepStatus>(mapping.status);
    return {
      on: String(mapping.on),
      status: status.length ? status : DEFAULT_STATUS,
      ...(mapping.skipReason === undefined ? {} : { skipReasons: asArray<SkipReason>(mapping.skipReason) })
    };
  };

  if (raw === undefined) {
    return {
      mode: 'all',
      entries: previous ? [{ on: previous, status: DEFAULT_STATUS }] : [],
      implicit: previous !== undefined
    };
  }
  if (Array.isArray(raw)) return { mode: 'all', entries: raw.map(entry), implicit: false };

  const mapping = asRecord(raw);
  if (Array.isArray(mapping.any)) return { mode: 'any', entries: mapping.any.map(entry), implicit: false };
  return { mode: 'all', entries: asArray(mapping.all).map(entry), implicit: false };
};

/**
 * §8.1's block, which §8.5's connector files share: the same shapes declare an output wherever it is
 * written. `!...` is not an output but the removal of an inherited one (§8.5), so it is reported
 * beside the declarations rather than among them — a suppression carried as an output with no path
 * would be "declared and never produced", which is the opposite of what the author wrote.
 */
export const normalizeOutputs = (raw: unknown): { outputs: OutputSpec[]; suppressed: string[] } => {
  const entries = Object.entries(asRecord(raw));
  const outputs = entries.filter(([, value]) => value !== DROP).map(([name, value]): OutputSpec => {
    if (typeof value === 'string') return { name, from: 'body' as const, path: value.replace(/^\$\./, '') };
    const mapping = asRecord(value);
    // `in`, not `!== undefined`: a YAML `default: null` is a default, and an absent key is none.
    const fallback = 'default' in mapping ? { hasDefault: true as const, default: mapping.default } : {};
    if (typeof mapping.script === 'string') return { name, from: 'body' as const, script: mapping.script, ...fallback };
    const from = (mapping.from as OutputSpec['from']) || 'body';
    return {
      name,
      from,
      // §8.7: `path` names which `pre` value to take and defaults to the output's own name, so
      // promoting one under the name it already has is `{ from: pre }` and nothing else.
      path:
        mapping.path === undefined
          ? (from === 'pre' ? name : undefined)
          : String(mapping.path).replace(/^\$\./, ''),
      ...fallback
    };
  });
  return { outputs, suppressed: entries.filter(([, value]) => value === DROP).map(([name]) => name) };
};

/** §8.7. A value is the script, as `functions:` entries are — the block has no other shape. */
const normalizePre = (raw: unknown): PreSpec[] =>
  Object.entries(asRecord(raw)).map(([name, script]) => ({ name, script: String(script) }));

/**
 * §9.1's declarations. The list form names slots and takes the default rule; the mapping form gives
 * each slot its own — `chargeId: { writers: all }`.
 *
 * A step's own `shared:` block is a different statement in the same word (which output feeds which
 * slot), and `normalizeShared` below is that one. The two never meet: one declares, one publishes.
 */
const normalizeSlots = (raw: unknown): Record<string, SlotDeclaration> => {
  if (Array.isArray(raw)) {
    return Object.fromEntries(raw.map((slot) => [String(slot), { writers: 'all' as const }]));
  }

  return Object.fromEntries(
    Object.entries(asRecord(raw)).map(([slot, declared]) => [
      slot,
      { writers: asRecord(declared).writers === 'any' ? ('any' as const) : ('all' as const) }
    ])
  );
};

const normalizeShared = (raw: unknown): { slot: string; output: string }[] => {
  if (Array.isArray(raw)) return raw.map((slot) => ({ slot: String(slot), output: String(slot) }));
  return Object.entries(asRecord(raw)).map(([slot, output]) => ({ slot, output: String(output) }));
};

/**
 * `<expr> <op> <value>`, the triple §10.2 compiles to. The operator is the first token that is a
 * known operator name, so an expression may contain spaces and a value may be a quoted string
 * carrying one.
 */
export const OPERATORS = new Set([
  'eq', 'neq', '==', '!=', 'gt', 'gte', 'lt', 'lte', 'in', 'notIn', 'contains', 'notContains',
  'length', 'matches', 'notMatches', 'startsWith', 'endsWith', 'between', 'isEmpty', 'isNotEmpty',
  'isNull', 'isUndefined', 'isDefined', 'isTruthy', 'isFalsy', 'isJson', 'isNumber', 'isString',
  'isBoolean', 'isArray'
]);

export const parseAssertion = (raw: unknown): AssertionSpec => {
  if (raw && typeof raw === 'object') {
    const mapping = asRecord(raw);
    const value = mapping.value === undefined ? undefined : String(mapping.value);
    return {
      expr: String(mapping.expr),
      op: String(mapping.op),
      value,
      source: `${mapping.expr} ${mapping.op}${value === undefined ? '' : ` ${value}`}`
    };
  }

  const source = String(raw).trim();
  const tokens = source.split(/\s+/);
  const at = tokens.findIndex((token, index) => index > 0 && OPERATORS.has(token));
  if (at === -1) return { expr: source, op: 'isTruthy', source };

  return {
    expr: tokens.slice(0, at).join(' '),
    op: tokens[at],
    value: tokens.slice(at + 1).join(' ') || undefined,
    source
  };
};

const normalizeRetry = (raw: unknown, fallback?: Partial<RetryPolicy>): RetryPolicy => {
  const mapping = { ...fallback, ...asRecord(raw) } as Record<string, unknown>;
  return {
    maxAttempts: mapping.maxAttempts === undefined ? 1 : Number(mapping.maxAttempts),
    delay: mapping.delay === undefined ? 0 : Number(mapping.delay),
    backoff: mapping.backoff === 'exponential' ? 'exponential' : 'fixed',
    maxDelay: mapping.maxDelay === undefined ? 30000 : Number(mapping.maxDelay),
    jitter: mapping.jitter === 'full' ? 'full' : 'none',
    shouldRetry: mapping.shouldRetry === undefined ? undefined : String(mapping.shouldRetry)
  };
};

/** A step with no `loop:` gets `undefined`. It is not a loop of one iteration. */
const normalizeLoop = (raw: unknown): LoopSpec | undefined => {
  if (raw === undefined || raw === null) return undefined;

  const mapping = asRecord(raw);
  return {
    over: mapping.over,
    start: mapping.start,
    next: mapping.next === undefined ? undefined : String(mapping.next),
    as: mapping.as === undefined ? 'value' : String(mapping.as),
    until: mapping.until === undefined ? undefined : String(mapping.until),
    max: typeof mapping.max === 'number' ? mapping.max : Number.NaN,
    concurrency: mapping.concurrency === undefined ? 1 : Number(mapping.concurrency)
  };
};

/**
 * §6.2's `rateLimit:`. Absent yields `undefined` rather than a policy of "unlimited", because a
 * binding that declares nothing must not out-argue one that does (004 §6's strictest-wins merge).
 *
 * Numbers are read the way `normalizeRetry` reads its own — `Number()` and no further judgement.
 * A `requests: "{{rps}}"` becomes `NaN` here and is named by `validate`'s `invalid-rate-limit`,
 * which is where the author is told; normalization's job is the shape, not the verdict.
 */
const normalizeRateLimit = (raw: unknown): RateLimit | undefined => {
  if (raw === undefined || raw === null) return undefined;

  const mapping = asRecord(raw);
  const per = mapping.per === 'minute' || mapping.per === 'hour' ? mapping.per : 'second';
  return {
    requests: Number(mapping.requests),
    per,
    burst: mapping.burst === undefined ? 1 : Number(mapping.burst)
  };
};

const flag = (step: Record<string, unknown>, config: StepFlags, key: keyof StepFlags): boolean =>
  step[key] === undefined ? config[key] : Boolean(step[key]);

/**
 * §5.5. Mapping order is the order the rules are drawn in, the same way `apis:` order decides which
 * binding gets which colour (§6.2) — the file is the only place the app and `bru` both read.
 */
const normalizeStages = (raw: unknown): StageBoundary[] =>
  Object.entries(asRecord(raw)).map(([name, from]) => ({ name, from: String(from) }));

/**
 * §6.4's profiles — a flow's, and a connector file's own (§8.5), read by the one rule.
 *
 * Fields are carried verbatim: §6.4's shape is flat and mode-specific, and the engine interprets
 * only `mode`. Interpolation happens at materialization in the scope of whoever uses the profile.
 */
export const normalizeAuthProfiles = (raw: unknown): Record<string, Record<string, unknown>> =>
  Object.fromEntries(Object.entries(asRecord(raw)).map(([name, value]) => [name, asRecord(value)]));

/** §6.2's bindings — a flow's, and a connector file's own (§8.5), read by the one rule. */
export const normalizeApis = (raw: unknown): Record<string, ApiBinding> =>
  Object.fromEntries(
    Object.entries(asRecord(raw)).map(([alias, value]) => {
      const mapping = typeof value === 'string' ? { source: value } : asRecord(value);
      return [
        alias,
        {
          alias,
          source: String(mapping.source),
          baseUrl: mapping.baseUrl === undefined ? undefined : String(mapping.baseUrl),
          auth: mapping.auth === undefined ? undefined : String(mapping.auth),
          defaultHeaders: asRecord(mapping.defaultHeaders),
          defaultQuery: asRecord(mapping.defaultQuery),
          color: mapping.color === undefined ? undefined : String(mapping.color),
          rateLimit: normalizeRateLimit(mapping.rateLimit),
          strictNulls: mapping.strictNulls === undefined ? undefined : Boolean(mapping.strictNulls)
        }
      ];
    })
  );

/**
 * §8.6. `use` is reserved inside this block and everything else is a function, which is what keeps
 * the common case — a name and its source — free of a wrapper key. A flow that wants a function
 * called `use` cannot have one; the alternative was nesting every definition one level deeper to
 * leave the word free, which taxes every flow for a name nobody has asked for.
 */
const normalizeFunctions = (raw: unknown): FunctionLibrary => {
  const mapping = asRecord(raw);
  const use = mapping.use === undefined ? [] : asArray(mapping.use).map(String);

  return {
    use,
    define: Object.fromEntries(
      Object.entries(mapping)
        .filter(([name]) => name !== 'use')
        .map(([name, source]) => [name, String(source)])
    )
  };
};

/**
 * A value the format fixes as a string — §5.2's typed `meta:` keys, and §5.3's step `name:`.
 *
 * A bare `name:` is null in YAML — the author wrote the key and said nothing — and `String(null)`
 * would turn that into the literal name "null": a flow that `describeFlow` can no longer fall back
 * from to the filename, and a step that reports "null" as its human label to every reader of
 * `StepResult.name`, a JUnit testcase property among them (§14.8.1). Blank is the same statement as
 * absent, and trimming here is what keeps this agreeing with `readFlowMeta` and
 * `readFlowProperties`, which have always trimmed.
 */
const declaredText = (value: unknown): string | undefined =>
  value === undefined || value === null ? undefined : String(value).trim() || undefined;

/** §12.6's skip, as a run host reads it before validation. */
export type FlowSkip = { reason: string };

/**
 * §12.6's `meta.skip:`, read only where it states a reason.
 *
 * A skip with no reason, or in any other shape, is **not** a skip. The schema reports it as an
 * error (§5.4), so the flow goes to validation and fails there with a message. Reading it as a
 * skip would park a flow with nothing to say why, which is the one outcome the required reason
 * exists to prevent.
 */
export const declaredSkip = (value: unknown): FlowSkip | undefined => {
  const reason = asRecord(value).reason;
  return typeof reason === 'string' && reason.trim() ? { reason: reason.trim() } : undefined;
};

/** 10 MB, as a byte count. The base64 text of such a body is about 13.4 MB. */
const DEFAULT_SCRIPT_BYTES_LIMIT = 10 * 1024 * 1024;

/**
 * §12.3: `config:` is configuration, so a sub-flow inherits its caller's — as *defaults*. A key the
 * sub-flow declares itself still wins, which is what keeps a shared login flow that declares
 * `failOnStatusCode: false` behaving the same way at every call site; a caller that overrode it
 * would make a library flow mean something different depending on who invoked it, which is the
 * hazard §12.3 rules `apis:` out for.
 *
 * **`baseUrl` is the exception and never inherits**, for that same reason one step further on: a
 * sub-flow binding a different API and relying on its document's `servers[0]` (§6.3) would have its
 * requests redirected to the caller's host — the sub-flow reading as correct while calling the
 * wrong service.
 *
 * The run-wide keys — `concurrency` (§9.2), `maxRunDuration`, `cleanupGrace`, `redactHeaders`,
 * `capturePreviewBytes` — inherit here so the object says what the run will actually do, but
 * nothing reads them from a sub-flow: `runFlow` takes all five from the entry flow once.
 */
const normalizeConfig = (raw: unknown, inherited?: FlowConfig): FlowConfig => {
  const mapping = asRecord(raw);
  const bool = (key: keyof StepFlags, fallback: boolean) =>
    mapping[key] === undefined ? (inherited ? inherited[key] : fallback) : Boolean(mapping[key]);
  const value = <T>(key: keyof FlowConfig, read: () => T, fallback: T): T =>
    mapping[key] === undefined ? ((inherited?.[key] as T | undefined) ?? fallback) : read();

  return {
    baseUrl: mapping.baseUrl === undefined ? undefined : String(mapping.baseUrl),
    failOnStatusCode: bool('failOnStatusCode', true),
    failOnUnresolved: bool('failOnUnresolved', true),
    validateRequest: bool('validateRequest', true),
    validateSchema: bool('validateSchema', true),
    strictSchema: bool('strictSchema', false),
    concurrency: value('concurrency', () => Number(mapping.concurrency), 5),
    maxRunDuration: value('maxRunDuration', () => Number(mapping.maxRunDuration), undefined),
    cleanupGrace: value('cleanupGrace', () => Number(mapping.cleanupGrace), 30000),
    retry: value('retry', () => asRecord(mapping.retry) as Partial<RetryPolicy>, undefined),
    redactHeaders: value('redactHeaders', () => asArray<string>(mapping.redactHeaders).map(String), []),
    capturePreviewBytes: value('capturePreviewBytes', () => Number(mapping.capturePreviewBytes), 8192),
    scriptBytesLimit: value('scriptBytesLimit', () => Number(mapping.scriptBytesLimit), DEFAULT_SCRIPT_BYTES_LIMIT)
  };
};

const normalizeDataset = (raw: unknown): NormalizedFlow['dataset'] => {
  if (raw === undefined) return undefined;
  if (typeof raw === 'string') return { source: raw, parallel: 1 };
  const mapping = asRecord(raw);
  return { source: String(mapping.source), parallel: mapping.parallel === undefined ? 1 : Number(mapping.parallel) };
};

/**
 * §12.5's declared params.
 *
 * `secret: true` is the author saying this param's *value* must not be written down — 001 §14.4's
 * provenance mechanism, declared rather than inferred. A name-based guess (`password`, `token`) was
 * the alternative and is what `redact.ts` already does for header names; it is a denylist precisely
 * because a header name is not the author's to choose, and a param name is. Defaulting to `false`
 * keeps every flow written before this one meaning exactly what it did.
 */
const normalizeParams = (raw: unknown): NormalizedFlow['params'] =>
  Object.fromEntries(
    Object.entries(asRecord(raw)).map(([name, value]) => {
      const mapping = asRecord(value);
      return [name, { required: Boolean(mapping.required), default: mapping.default, secret: mapping.secret === true }];
    })
  );

/**
 * A flow's `meta`, from its text and nothing else — 002 §4.1's sidebar name.
 *
 * A host listing flows names every one of them, including the ones nobody has opened, and
 * `describeFlow` is the wrong instrument for that: it resolves sub-flows and OpenAPI documents, and
 * `readSpec` will fetch them over the network. This reads the document the host already has.
 *
 * It exists so a host does not parse `.flow.yml` itself. One that did would need §5.4's local tags
 * to know that `!file` is not an error — the drift is silent, because a parser without them reports
 * a perfectly good flow as unreadable and the host falls back to whatever it does for a broken file.
 *
 * Tolerant by construction: a document that does not parse has no name, which is the same answer as
 * one that declares none, and both are ordinary (002 §6). It has no skip either, so a broken file
 * goes on to validation and is reported `invalid` rather than parked as `skipped`.
 *
 * It is also each run host's read of §12.6's skip, for the reason above: the CLI and the app must
 * agree about which flows a suite runs, and one reader is how they agree.
 */
export const readFlowMeta = (text: string): { name?: string; library?: boolean; skip?: FlowSkip } => {
  const { model, errors } = parseDocument(text);
  if (errors.length) return {};

  const meta = asRecord(model.meta);
  const name = meta.name;
  const skip = declaredSkip(meta.skip);
  return {
    ...(typeof name === 'string' && name.trim() ? { name: name.trim() } : {}),
    // §12.5's flag, and only the flag: `library: true` is what excludes a flow from a glob run, and
    // a host deriving it from the presence of `params:` instead would disagree with the engine about
    // which flows `bru flow run .` executes.
    ...(meta.library === true ? { library: true } : {}),
    ...(skip ? { skip } : {})
  };
};

/**
 * One parse produces both the model and the positions, which is the whole reason this is an AST
 * parse rather than a plain load: a second pass to find line numbers would be a second reader of
 * the format, and the two would disagree the first time one of them was wrong.
 */
export const parseDocument = (text: string): ParsedDocument => {
  const lineCounter = new YAML.LineCounter();
  const tagErrors: { message: string; offset: number }[] = [];
  const document = YAML.parseDocument(text, {
    ...OPTIONS,
    customTags: tagsFor(tagErrors) as YAML.Tags,
    lineCounter
  });

  const errors = document.errors.map((error) => {
    const { line, col } = lineCounter.linePos(error.pos[0]);
    return { message: error.message.split('\n')[0], line, column: col };
  });

  // Only where the document parsed: a recovered tree's shape is not evidence of what was written.
  if (!errors.length) {
    errors.push(
      ...tagErrors.map(({ message, offset }) => {
        const { line, col } = lineCounter.linePos(offset);
        return { message, line, column: col };
      }),
      ...unquotedInterpolations(document, lineCounter)
    );
  }

  return {
    // A document with syntax errors yields **nothing**, rather than the partial tree the parser
    // recovered. Recovery is for an editor drawing squiggles; handing the engine `steps: [{id: 'a'},
    // 'stray text']` would run a flow nobody wrote (§14.3).
    model: errors.length ? {} : asRecord(document.toJS()),
    errors,
    positions: {
      at: (path) => {
        const node = path.length === 0 ? document.contents : document.getIn(path, true);
        // A node has no range when it came from a merge key or an alias rather than from source
        // text of its own; there is no line to point at, and inventing one would point at the
        // anchor a reader did not write.
        if (!YAML.isNode(node) || !node.range) return undefined;
        const { line, col } = lineCounter.linePos(node.range[0]);
        return { line, column: col };
      }
    }
  };
};

export const normalizeFlow = (
  parsed: ParsedDocument,
  file: string,
  /** The invoking flow's `config:`, where this one is a sub-flow (§12.3). */
  inheritedConfig?: FlowConfig
): NormalizedFlow => {
  const { model: document, positions, errors } = parsed;
  const config = normalizeConfig(document.config, inheritedConfig);
  const meta = asRecord(document.meta);
  const rawSteps = asArray<Record<string, unknown>>(document.steps).map(asRecord);
  const malformedMeta: string[] = [];

  const steps = rawSteps.map((raw, index): NormalizedStep => {
    const id = String(raw.id);
    const previous = index === 0 ? undefined : String(rawSteps[index - 1].id);
    const [alias, operationId] = raw.operation === undefined ? [] : String(raw.operation).split('#');

    // A bare `meta:` is the author declaring nothing, which is what an absent one already means;
    // anything else non-mapping is a mistake nobody would otherwise hear about.
    const meta = asRecord(raw.meta);
    if (raw.meta !== undefined && raw.meta !== null && meta !== raw.meta) malformedMeta.push(id);
    const { outputs, suppressed } = normalizeOutputs(raw.outputs);

    return {
      id,
      name: declaredText(raw.name),
      meta,
      kind: raw.uses === undefined ? 'operation' : 'subflow',
      operation: alias === undefined ? undefined : { alias, operationId },
      uses: raw.uses === undefined ? undefined : String(raw.uses),
      args: asRecord(raw.with),
      auth: raw.auth === undefined ? undefined : String(raw.auth),
      depends: normalizeDepends(raw.depends, previous),
      when: asArray(raw.when),
      body: raw.body,
      bodyFile: raw.bodyFile === undefined ? undefined : String(raw.bodyFile),
      query: asRecord(raw.query),
      headers: asRecord(raw.headers),
      pathParams: asRecord(raw.pathParams),
      contentType: raw.contentType === undefined ? undefined : String(raw.contentType),
      pre: normalizePre(raw.pre),
      outputs,
      suppressedOutputs: suppressed,
      shared: normalizeShared(raw.shared),
      assert: asArray(raw.assert).map(parseAssertion),
      retry: normalizeRetry(raw.retry, config.retry),
      loop: normalizeLoop(raw.loop),
      flags: {
        failOnStatusCode: flag(raw, config, 'failOnStatusCode'),
        failOnUnresolved: flag(raw, config, 'failOnUnresolved'),
        validateRequest: flag(raw, config, 'validateRequest'),
        validateSchema: flag(raw, config, 'validateSchema'),
        strictSchema: flag(raw, config, 'strictSchema')
      },
      // Left as authored — `undefined` where the step said nothing — because the value it falls back
      // to is the binding's, which is resolved a layer up.
      strictNulls: raw.strictNulls === undefined ? undefined : Boolean(raw.strictNulls),
      timeout: raw.timeout === undefined ? undefined : Number(raw.timeout),
      maxDuration: raw.maxDuration === undefined ? undefined : Number(raw.maxDuration),
      position: positions.at(['steps', index])
    };
  });

  return {
    file,
    version: Number(document.version),
    meta: {
      // Coerced, unlike a step's `meta:`, which is carried verbatim: a flow's `meta:` is §5.2's
      // closed typed block, so the shape of each key is the format's to fix. A case id like `1000`
      // is a bare number in YAML, and a report writes it as text either way.
      name: declaredText(meta.name),
      description: declaredText(meta.description),
      testId: declaredText(meta.testId),
      tags: asArray<string>(meta.tags),
      library: Boolean(meta.library)
    },
    apis: normalizeApis(document.apis),
    functions: normalizeFunctions(document.functions),
    config,
    authProfiles: normalizeAuthProfiles(document.authProfiles),
    // Only `Connectors.apply` fills this: a profile read out of the document is the document's own.
    authProfileOrigins: {},
    vars: asRecord(document.vars),
    shared: normalizeSlots(document.shared),
    dataset: normalizeDataset(document.dataset),
    params: normalizeParams(document.params),
    exports: Object.fromEntries(
      Object.entries(asRecord(document.exports)).map(([name, value]) => [name, String(value)])
    ),
    steps,
    stages: normalizeStages(document.stages),
    positions,
    errors,
    malformedMeta,
    raw: document
  };
};

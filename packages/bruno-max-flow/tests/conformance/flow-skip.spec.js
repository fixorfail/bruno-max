/**
 * R12.3 — §12.6's `meta.skip:`, as each reader of `meta:` sees it.
 *
 * A run host decides the skip, so the engine's part is to read it the same way everywhere: the
 * watcher, the listing, the flow tab's settings pane and the schema. A reader that accepted a skip the
 * schema rejects would park a flow that `bru flow validate` reports as broken.
 */
const { normalizeFlow, parseDocument, readFlowMeta } = require('../../src/document');
const { applyFlowEdits, readFlowEditModel } = require('../../src/edit');
const { readFlowProperties, readFlowSummary, writeFlowProperties } = require('../../src/meta');
const { checkDocumentSchema } = require('../../src/schema');

const SKIPPED = [
  'version: 1',
  'meta:',
  '  name: Vendor sync',
  '  skip:',
  '    reason: "  Vendor sandbox down, see PAY-123  "',
  'steps:',
  '  - id: a',
  '    operation: api#getThing',
  ''
].join('\n');

const withSkip = (skip) => `version: 1\nmeta:\n  name: probe\n  skip: ${skip}\nsteps: []\n`;
const schemaIssues = (text) => checkDocumentSchema(normalizeFlow(parseDocument(text), '/scope/a.flow.yml').raw);

describe('R12.3 — a skip is read only where it states a reason', () => {
  it('reads the reason, trimmed, in every reader', () => {
    const skip = { reason: 'Vendor sandbox down, see PAY-123' };

    expect(readFlowMeta(SKIPPED).skip).toEqual(skip);
    expect(readFlowEditModel(SKIPPED).skip).toEqual(skip);
    expect(readFlowSummary('/scope', '/scope/a.flow.yml', SKIPPED).skip).toEqual(skip);
  });

  it('reads no skip from a flow that declares none', () => {
    const text = 'version: 1\nmeta:\n  name: probe\n';

    expect(readFlowMeta(text)).not.toHaveProperty('skip');
    expect(readFlowEditModel(text)).not.toHaveProperty('skip');
    expect(readFlowSummary('/scope', '/scope/a.flow.yml', text)).not.toHaveProperty('skip');
  });

  it.each([
    ['a bare flag', 'true'],
    ['a bare string', 'Vendor sandbox down'],
    ['a mapping with no reason', '{}'],
    ['a blank reason', '{ reason: "   " }'],
    ['a reason that is not text', '{ reason: 42 }']
  ])('reads %s as no skip, and the schema rejects it', (_label, value) => {
    const text = withSkip(value);

    expect(readFlowMeta(text)).not.toHaveProperty('skip');
    expect(schemaIssues(text)).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ code: 'schema-violation', severity: 'error', node: expect.arrayContaining(['meta', 'skip']) })
      ])
    );
  });

  it('accepts a skip with a reason in the schema', () => {
    expect(schemaIssues(SKIPPED)).toEqual([]);
  });

  it('reads no skip from text that does not parse', () => {
    expect(readFlowMeta(`${SKIPPED}  bad: [\n`)).toEqual({});
  });
});

describe('R12.3 — the properties dialog leaves the skip alone', () => {
  // The flow tab's settings pane is the one place that writes a skip, so a dialog save keeps it.
  it('keeps the skip and its comment when the dialog saves other fields', () => {
    const text = 'version: 1\nmeta:\n  name: probe\n  skip:\n    reason: Down # tracked in PAY-123\nsteps: []\n';
    const written = writeFlowProperties(text, { name: 'renamed', tags: [], library: false });

    expect(written).toContain('  skip:\n    reason: Down # tracked in PAY-123\n');
    expect(readFlowMeta(written)).toEqual({ name: 'renamed', skip: { reason: 'Down' } });
  });

  it('does not read the skip, because the dialog does not edit it', () => {
    expect(readFlowProperties(SKIPPED)).not.toHaveProperty('skip');
  });
});

describe('R12.3 — the meta.skip edit writes the skip', () => {
  const BASE = 'version: 1\nmeta:\n  name: probe # the probe\nsteps: []\n';
  const edited = (text, reason) => {
    const result = applyFlowEdits(text, [{ kind: 'meta.skip', ...(reason === undefined ? {} : { reason }) }]);
    if (!result.ok) throw new Error(`${result.reason}: ${result.message}`);
    return result.text;
  };

  it('writes a skip as a mapping with its reason trimmed, and keeps the comment beside the name', () => {
    const text = edited(BASE, ' Down ');

    expect(text).toBe('version: 1\nmeta:\n  name: probe # the probe\n  skip:\n    reason: Down\nsteps: []\n');
    expect(readFlowEditModel(text).skip).toEqual({ reason: 'Down' });
  });

  it('creates meta: after version: for a flow that has none', () => {
    const text = edited('version: 1\nsteps: []\n', 'Down');

    expect(text).toBe('version: 1\nmeta:\n  skip:\n    reason: Down\nsteps: []\n');
    expect(schemaIssues(text)).toEqual([]);
  });

  it('changes only the reason of an existing skip, and keeps the comment beside it', () => {
    const text = 'version: 1\nmeta:\n  skip:\n    reason: Down # tracked in PAY-123\n';

    expect(edited(text, 'Still down')).toBe('version: 1\nmeta:\n  skip:\n    reason: Still down # tracked in PAY-123\n');
  });

  it.each([
    ['a blank reason', '   '],
    ['no reason', undefined]
  ])('removes the skip for %s', (_label, reason) => {
    const text = edited(SKIPPED, reason);

    expect(text).not.toContain('skip');
    expect(text).toContain('meta:\n  name: Vendor sync\n');
    expect(readFlowEditModel(text)).not.toHaveProperty('skip');
  });

  it('removes meta: when the skip was its last key', () => {
    expect(edited('version: 1\nmeta:\n  skip:\n    reason: Down\nsteps: []\n', '')).toBe('version: 1\nsteps: []\n');
  });

  it('replaces a skip the schema rejects with one it accepts', () => {
    const text = edited(withSkip('true'), 'Down');

    expect(readFlowMeta(text).skip).toEqual({ reason: 'Down' });
    expect(schemaIssues(text)).toEqual([]);
  });

  it('reads no skip into the edit model where the reason is missing', () => {
    expect(readFlowEditModel(withSkip('true'))).not.toHaveProperty('skip');
  });
});

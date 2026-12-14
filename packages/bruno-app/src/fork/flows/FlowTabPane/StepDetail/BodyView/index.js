import React, { useState } from 'react';
import toast from 'react-hot-toast';
import { IconCopy, IconFilter, IconSearch, IconX } from '@tabler/icons';
import BodyDiff from './BodyDiff';
import { filterJson, isJson } from './compare';
import StyledWrapper from './StyledWrapper';

/**
 * A step's request and response bodies at the width of the whole tab — 002 §9's two bodies, which
 * the inspector shows one at a time in a column sized for a form.
 *
 * It is a view of the attempt the inspector is reading, not a second reader: the inspector hands
 * down what it loaded and how to draw a body, so the two cannot disagree about which attempt is on
 * screen or how a body is formatted.
 */

/** Marks the view's root, so a key handler above it can tell that a keystroke belongs to the view. */
export const BODY_VIEW_ATTRIBUTE = 'data-flow-body-view';

const VIEWS = [
  { id: 'request', label: 'Request' },
  { id: 'response', label: 'Response' },
  { id: 'both', label: 'Side by side' },
  // Offered only when there are two bodies of text to set against each other.
  { id: 'diff', label: 'Compare' }
];

const SIDES = ['request', 'response'];

const copy = async (text) => {
  try {
    await navigator.clipboard.writeText(text);
    toast.success('Copied to clipboard');
  } catch (error) {
    toast.error('The body could not be copied');
  }
};

/**
 * Opens the search the body's editor already has. The editor binds it to a key and offers no other
 * way in, so the control asks the editor for that binding rather than keeping a second search here —
 * which is also why a body the editor does not draw (a binary, an upload) has no control.
 */
const find = (pane) => {
  const editor = pane.querySelector('.CodeMirror')?.CodeMirror;
  if (!editor) return;
  const keys = editor.getOption('extraKeys') || {};
  const openSearch = keys['Cmd-F'] || keys['Ctrl-F'];
  if (typeof openSearch !== 'function') return;
  editor.focus();
  openSearch(editor);
};

const BodyView = ({ stepId, status, sides, assertions, renderBody, onClose }) => {
  // Both bodies when there are two: the comparison is what the width is for.
  const [view, setView] = useState(sides.request && sides.response ? 'both' : sides.response ? 'response' : 'request');
  const [wrap, setWrap] = useState(true);
  /** A JSONPath per body; `undefined` is a filter that is not open, `''` one that is open and empty. */
  const [filters, setFilters] = useState({});
  const setFilter = (side, value) => setFilters((current) => ({ ...current, [side]: value }));

  const comparable = sides.request?.text !== undefined && sides.response?.text !== undefined;
  /** What a pane shows: its body, or what an open filter with a path in it selects from that body. */
  const filtered = (side) => (filters[side] ? filterJson(sides[side].text, filters[side]) : undefined);

  const shown = SIDES.filter((side) => view === 'both' || view === side);
  const failed = (assertions || []).filter((assertion) => !assertion.passed);

  // Escape closes the view and goes no further: above it, the same key clears the step selection.
  const onKeyDown = (event) => {
    if (event.key === 'Escape') {
      event.stopPropagation();
      onClose();
    }
  };

  return (
    <StyledWrapper {...{ [BODY_VIEW_ATTRIBUTE]: true }} onKeyDown={onKeyDown} data-testid="flow-body-view">
      <div className="body-view-card" role="dialog" aria-label={`Request and response of ${stepId}`}>
        <div className="body-view-header">
          <span className="body-view-step">{stepId}</span>
          {status}

          <div className="body-view-switch" role="tablist">
            {VIEWS.filter((entry) => entry.id !== 'diff' || comparable).map((entry) => (
              <button
                key={entry.id}
                type="button"
                role="tab"
                aria-selected={view === entry.id}
                className={view === entry.id ? 'active' : ''}
                onClick={() => setView(entry.id)}
                data-testid={`flow-body-view-show-${entry.id}`}
              >
                {entry.label}
              </button>
            ))}
          </div>

          <button
            type="button"
            className={`body-view-wrap${wrap ? ' active' : ''}`}
            aria-pressed={wrap}
            onClick={() => setWrap(!wrap)}
            data-testid="flow-body-view-wrap"
          >
            Wrap
          </button>

          {/* Focused on open, so Escape reaches the view before anything is clicked in it. */}
          <button
            type="button"
            className="flow-icon-button"
            aria-label="Close"
            title="Close (Esc)"
            onClick={onClose}
            autoFocus
            data-testid="flow-body-view-close"
          >
            <IconX size={16} strokeWidth={1.5} />
          </button>
        </div>

        <div className={`body-view-panes${shown.length > 1 ? ' is-split' : ''}`}>
          {view === 'diff' ? (
            <section className="body-view-pane">
              <BodyDiff request={sides.request.text} response={sides.response.text} wrap={wrap} />
            </section>
          ) : null}
          {shown.map((side) => (
            <section key={side} className="body-view-pane" data-testid={`flow-body-view-pane-${side}`}>
              <div className="body-view-pane-header">
                <span className="flow-eyebrow">{side}</span>
                <span className="body-view-summary">{sides[side]?.summary}</span>
                {isJson(sides[side]?.text) ? (
                  <button
                    type="button"
                    className={`flow-icon-button${filters[side] === undefined ? '' : ' active'}`}
                    aria-label={`Filter the ${side} body with JSONPath`}
                    aria-pressed={filters[side] !== undefined}
                    title={`Filter the ${side} body with JSONPath`}
                    onClick={() => setFilter(side, filters[side] === undefined ? '' : undefined)}
                    data-testid={`flow-body-view-filter-${side}`}
                  >
                    <IconFilter size={15} strokeWidth={1.5} />
                  </button>
                ) : null}
                {sides[side]?.text !== undefined ? (
                  <button
                    type="button"
                    className="flow-icon-button"
                    aria-label={`Find in the ${side} body`}
                    title={`Find in the ${side} body (${/Mac/i.test(navigator.platform) ? '⌘F' : 'Ctrl+F'} in the body)`}
                    onClick={(event) => find(event.currentTarget.closest('.body-view-pane'))}
                    data-testid={`flow-body-view-find-${side}`}
                  >
                    <IconSearch size={15} strokeWidth={1.5} />
                  </button>
                ) : null}
                {sides[side]?.text !== undefined ? (
                  <button
                    type="button"
                    className="flow-icon-button"
                    aria-label={`Copy the ${side} body`}
                    title={`Copy the ${side} body`}
                    onClick={() => copy(filtered(side)?.text ?? sides[side].text)}
                    data-testid={`flow-body-view-copy-${side}`}
                  >
                    <IconCopy size={15} strokeWidth={1.5} />
                  </button>
                ) : null}
              </div>
              {filters[side] === undefined ? null : (
                <div className="body-view-filter">
                  <input
                    type="text"
                    className="flow-field"
                    autoFocus
                    autoComplete="off"
                    spellCheck="false"
                    placeholder="$.data.items[*].id"
                    aria-label={`JSONPath over the ${side} body`}
                    value={filters[side]}
                    onChange={(event) => setFilter(side, event.target.value)}
                    onKeyDown={(event) => {
                      // Escape closes the filter it was pressed in, and the view stays.
                      if (event.key === 'Escape') {
                        event.stopPropagation();
                        setFilter(side, undefined);
                      }
                    }}
                    data-testid={`flow-body-view-filter-input-${side}`}
                  />
                  {filtered(side) ? (
                    <span className="body-view-filter-result" data-testid={`flow-body-view-filter-result-${side}`}>
                      {filtered(side).error || `${filtered(side).count} ${filtered(side).count === 1 ? 'match' : 'matches'}`}
                    </span>
                  ) : null}
                </div>
              )}
              <div className="body-view-pane-body">{renderBody(side, { wrap, text: filtered(side)?.text })}</div>
            </section>
          ))}
        </div>

        {/* The verdict beside the two bodies it was reached from. A failed assertion is named; the
            ones that passed are a count, because the Assertions tab is where they are read. */}
        {assertions?.length ? (
          <div className="body-view-assertions" data-testid="flow-body-view-assertions">
            <span className="flow-eyebrow">{`Assertions · ${assertions.length - failed.length} of ${assertions.length} passed`}</span>
            {failed.map((assertion, index) => (
              <span key={index} className="body-view-failed">{`✗ ${assertion.expr}`}</span>
            ))}
          </div>
        ) : null}
      </div>
    </StyledWrapper>
  );
};

export default BodyView;

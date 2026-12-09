import React, { useState } from 'react';
import toast from 'react-hot-toast';
import { IconCopy, IconX } from '@tabler/icons';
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
  { id: 'both', label: 'Side by side' }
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

const BodyView = ({ stepId, status, sides, assertions, renderBody, onClose }) => {
  // Both bodies when there are two: the comparison is what the width is for.
  const [view, setView] = useState(sides.request && sides.response ? 'both' : sides.response ? 'response' : 'request');
  const [wrap, setWrap] = useState(true);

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
            {VIEWS.map((entry) => (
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
          {shown.map((side) => (
            <section key={side} className="body-view-pane" data-testid={`flow-body-view-pane-${side}`}>
              <div className="body-view-pane-header">
                <span className="flow-eyebrow">{side}</span>
                <span className="body-view-summary">{sides[side]?.summary}</span>
                {sides[side]?.text !== undefined ? (
                  <button
                    type="button"
                    className="flow-icon-button"
                    aria-label={`Copy the ${side} body`}
                    title={`Copy the ${side} body`}
                    onClick={() => copy(sides[side].text)}
                    data-testid={`flow-body-view-copy-${side}`}
                  >
                    <IconCopy size={15} strokeWidth={1.5} />
                  </button>
                ) : null}
              </div>
              <div className="body-view-pane-body">{renderBody(side, { wrap })}</div>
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

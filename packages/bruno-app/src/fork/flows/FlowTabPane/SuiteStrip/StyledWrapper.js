import styled from 'styled-components';

/**
 * 003 §4's strip. It scrolls sideways rather than wrapping, for the reason §8.3's does: a selection
 * of thirty flows would otherwise push the graph off the tab, and the flows in flight are what the
 * strip is read for.
 *
 * Chips carry a name rather than a number, unlike an iteration's — an iteration is identified by its
 * index and a flow is not, and a strip of numbers would make the reader count to find the one they
 * were watching.
 */
const StyledWrapper = styled.div`
  display: flex;
  align-items: center;
  gap: 0.25rem;
  overflow-x: auto;
  padding: 0.375rem 1rem;
  background: var(--flow-panel);
  border-bottom: 1px solid var(--flow-line);

  .suite-label {
    flex: 0 0 auto;
    margin-right: 0.25rem;
    font-size: 0.625rem;
    font-weight: 500;
    letter-spacing: 0.09em;
    text-transform: uppercase;
    color: var(--flow-text-3);
  }

  .suite-chip {
    flex: 0 0 auto;
    max-width: 12rem;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    padding: 0 0.375rem;
    font-size: 0.7rem;
    font-weight: 600;
    line-height: 1.375rem;
    border: 1px solid transparent;
    border-radius: 7px;
    color: var(--flow-text-3);
    background: var(--flow-sunken);
    transition: border-color 0.3s var(--flow-ease);

    &.is-selected {
      border-color: currentColor;
      color: var(--flow-text);
    }

    &.passed {
      color: var(--flow-ok);
      background: var(--flow-ok-wash);
    }

    &.failed,
    &.invalid {
      color: var(--flow-danger);
      background: var(--flow-danger-wash);
    }

    &.cancelled {
      color: var(--flow-caution);
      background: var(--flow-warn-wash);
    }

    /* 001 §12.6: muted like a flow not reached yet, and dotted so the two read apart. */
    &.skipped {
      border-color: var(--flow-line-strong);
      border-style: dotted;
    }

    /* The flows in flight, which under 003 §2 is more than one at a time — the fact this strip
       exists to show, and the one a progress counter cannot. */
    &.running {
      color: var(--flow-warn);
      background: var(--flow-warn-wash);
      border-color: currentColor;
      border-style: dashed;
    }
  }
`;

export default StyledWrapper;

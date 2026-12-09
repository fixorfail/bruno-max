import styled from 'styled-components';

/**
 * 002 §8.3's strip. It scrolls sideways rather than wrapping: a dataset of two hundred rows would
 * otherwise push the graph off the tab, and the rows in flight are what the strip is read for.
 */
const StyledWrapper = styled.div`
  display: flex;
  gap: 0.25rem;
  overflow-x: auto;
  padding: 0.375rem 1rem;
  background: var(--flow-panel);
  border-bottom: 1px solid var(--flow-line);

  .iteration-chip {
    flex: 0 0 auto;
    min-width: 1.5rem;
    padding: 0 0.25rem;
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

    &.failed {
      color: var(--flow-danger);
      background: var(--flow-danger-wash);
    }

    &.cancelled {
      color: var(--flow-caution);
      background: var(--flow-warn-wash);
    }

    /* The rows in flight, which under a parallel dataset is more than one at a time — the fact the
       strip exists to show. */
    &.running {
      color: var(--flow-warn);
      background: var(--flow-warn-wash);
      border-color: currentColor;
      border-style: dashed;
    }
  }
`;

export default StyledWrapper;

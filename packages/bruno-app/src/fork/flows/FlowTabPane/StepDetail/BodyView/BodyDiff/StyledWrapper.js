import styled from 'styled-components';

/**
 * Neither side is drawn in red or green: those mean a run outcome on a flows surface (002 §8.2), and
 * a line the response has alone is not a failure. The two sides take the accent and the info blue.
 */
const StyledWrapper = styled.div`
  min-height: 0;
  display: flex;
  flex-direction: column;
  flex: 1;

  .body-diff-legend {
    display: flex;
    gap: 1rem;
    padding: 0.375rem 0.75rem;
    font-size: 0.6875rem;
    color: var(--flow-text-2);
    border-bottom: 1px solid var(--flow-line);
  }

  .body-diff-lines {
    flex: 1;
    min-height: 0;
    margin: 0;
    padding: 0.5rem 0;
    overflow: auto;
    font-family: var(--flow-mono);
    font-size: 0.75rem;
    line-height: 1.55;
  }

  .body-diff-line {
    display: flex;
    padding: 0 0.75rem;
    color: var(--flow-text-2);

    &.is-wrapped .body-diff-text {
      white-space: pre-wrap;
      overflow-wrap: anywhere;
    }
  }

  .body-diff-mark {
    flex: 0 0 1.25rem;
    user-select: none;
    color: var(--flow-text-3);
  }

  .body-diff-text {
    white-space: pre;
  }

  .body-diff-request,
  .body-diff-legend .is-request {
    color: var(--flow-accent);
  }

  .body-diff-request {
    background: var(--flow-accent-wash);
  }

  .body-diff-response,
  .body-diff-legend .is-response {
    color: var(--flow-info);
  }

  .body-diff-response {
    background: color-mix(in srgb, var(--flow-info) 12%, transparent);
  }

  .body-diff-same {
    padding: 1rem 0.75rem;
    font-size: 0.75rem;
    color: var(--flow-text-2);
  }
`;

export default StyledWrapper;

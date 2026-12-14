import styled from 'styled-components';
import { flowControls, flowVars } from '../tokens';

const StyledWrapper = styled.div`
  ${flowVars}
  ${flowControls}
  display: flex;
  flex-direction: column;
  height: 100%;
  overflow: hidden;
  color: var(--flow-text);
  background: var(--flow-canvas);
  font-size: 0.8125rem;

  .flow-suite-header {
    display: grid;
    grid-template-columns: 1fr auto;
    gap: 0.5rem 1rem;
    align-items: center;
    padding: 1rem 1.25rem;
    background: var(--flow-panel);
    border-bottom: 1px solid var(--flow-line);
  }

  /* Both in the first column whether or not the selector beside them is drawn. */
  .flow-suite-title,
  .flow-suite-counts {
    grid-column: 1;
  }

  .flow-suite-title {
    display: flex;
    align-items: baseline;
    gap: 0.75rem;
    font-variant-numeric: tabular-nums;

    h2 {
      font-size: 1rem;
      font-weight: 600;
      letter-spacing: -0.01em;
    }
  }

  .flow-suite-when,
  .flow-suite-origin {
    font-size: 0.75rem;
    color: var(--flow-text-2);
  }

  .flow-suite-history {
    grid-row: 1 / span 2;
    grid-column: 2;
    display: inline-flex;
    align-items: center;
    gap: 0.5rem;
    font-size: 0.75rem;
    color: var(--flow-text-2);
  }

  .flow-suite-counts {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    font-size: 0.75rem;
    font-variant-numeric: tabular-nums;
    color: var(--flow-text-2);
  }

  .flow-suite-notes {
    grid-column: 1 / -1;
    display: flex;
    gap: 1rem;
    font-size: 0.75rem;
    color: var(--flow-text-2);

    &:empty {
      display: none;
    }
  }

  .flow-suite-outcome {
    padding: 0.125rem 0.5rem;
    font-size: 0.6875rem;
    font-weight: 600;
    background: var(--flow-sunken);
    border-radius: 999px;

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
  }

  .flow-suite-flaky {
    margin-left: 0.375rem;
    font-size: 0.6875rem;
    color: var(--flow-caution);
  }

  .flow-suite-body {
    flex: 1;
    min-height: 0;
    overflow: auto;
    padding: 1rem 1.25rem;
  }

  table {
    width: 100%;
    border-collapse: separate;
    border-spacing: 0;
    background: var(--flow-panel);
    border: 1px solid var(--flow-line);
    border-radius: 12px;
    overflow: hidden;
  }

  th,
  td {
    padding: 0.625rem 0.875rem;
    text-align: left;
    font-variant-numeric: tabular-nums;
    border-bottom: 1px solid var(--flow-line);
  }

  tbody tr:last-child td {
    border-bottom: 0;
  }

  th {
    font-size: 0.6875rem;
    font-weight: 500;
    text-transform: uppercase;
    letter-spacing: 0.06em;
    color: var(--flow-text-3);
    background: var(--flow-sunken);
  }

  .flow-suite-name {
    font-weight: 500;
  }

  .flow-suite-id {
    font-family: var(--flow-mono);
    font-size: 0.6875rem;
    color: var(--flow-text-3);
  }

  .flow-suite-link {
    color: var(--flow-accent);
    border-bottom: 1px dotted currentColor;

    &:hover {
      border-bottom-style: solid;
    }
  }

  .flow-suite-none {
    color: var(--flow-text-3);
  }

  .flow-suite-message {
    padding: 2rem 1.25rem;
    color: var(--flow-text-2);
  }
`;

export default StyledWrapper;

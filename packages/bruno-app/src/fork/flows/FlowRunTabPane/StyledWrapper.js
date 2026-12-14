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

  .flow-run-header {
    display: flex;
    align-items: center;
    gap: 0.75rem;
    padding: 0.625rem 1rem;
    font-size: 0.75rem;
    font-variant-numeric: tabular-nums;
    color: var(--flow-text-2);
    background: var(--flow-panel);
    border-bottom: 1px solid var(--flow-line);
    white-space: nowrap;
  }

  .flow-run-name {
    font-size: 0.875rem;
    font-weight: 600;
    letter-spacing: -0.01em;
    color: var(--flow-text);
  }

  .flow-run-status {
    padding: 0.1875rem 0.625rem;
    font-size: 0.6875rem;
    font-weight: 600;
    text-transform: uppercase;
    letter-spacing: 0.06em;
    background: var(--flow-sunken);
    border-radius: 999px;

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
  }

  /* Where the record is, which is the one thing that tells two runs of one flow apart here. Last on
     the row and the part that gives way: it is a path, and its end is what identifies it. */
  .flow-run-dir {
    margin-left: auto;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    direction: rtl;
    font-family: var(--flow-mono);
    font-size: 0.6875rem;
    color: var(--flow-text-3);
  }

  .flow-run-message {
    padding: 2rem 1rem;
    font-size: 0.8125rem;
    color: var(--flow-text-2);
  }

  .flow-run-split {
    /* The containing block of §9's wide body view, as the flow tab's split is. */
    position: relative;
    display: flex;
    flex: 1;
    min-height: 0;

    &.is-dragging {
      cursor: col-resize;
      user-select: none;
    }
  }

  /* The flow tab's handle (FlowTabPane/StyledWrapper.js), kept the same: one inspector, two tabs. */
  .flow-run-split-handle {
    position: relative;
    flex: 0 0 auto;
    width: 10px;
    cursor: col-resize;

    &::after {
      content: '';
      position: absolute;
      top: 50%;
      left: 3px;
      width: 4px;
      height: 40px;
      margin-top: -20px;
      border-radius: 2px;
      background: var(--flow-edge);
      opacity: 0.5;
      transition: opacity 0.3s var(--flow-ease), background-color 0.3s var(--flow-ease);
    }

    &:hover::after,
    .is-dragging > &::after {
      opacity: 1;
      background: var(--flow-accent);
    }
  }
`;

export default StyledWrapper;

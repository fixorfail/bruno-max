import styled from 'styled-components';

/**
 * Covers the graph and the inspector, and nothing else of the tab.
 *
 * Positioned against `.flow-split` in the flow tab's stylesheet, which is the nearest positioned
 * ancestor: the inspector this is rendered inside is deliberately not positioned, or its hidden
 * overflow would clip the view to the inspector's own box.
 */
const StyledWrapper = styled.div`
  position: absolute;
  inset: 0;
  /* Above the inspector's own raised controls, which it is drawn over. */
  z-index: 10;
  display: flex;
  padding: 0.75rem;
  background: var(--flow-scrim);

  .body-view-card {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
    overflow: hidden;
    color: var(--flow-text);
    background: var(--flow-panel);
    border: 1px solid var(--flow-line-strong);
    border-radius: 16px;
    box-shadow: var(--flow-shadow);
  }

  .body-view-header {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.5rem 0.75rem;
    padding: 0.75rem 1rem;
    border-bottom: 1px solid var(--flow-line);
  }

  .body-view-step {
    font-size: 1rem;
    font-weight: 600;
    letter-spacing: -0.02em;
  }

  .body-view-switch {
    display: flex;
    margin-left: auto;
    padding: 3px;
    background: var(--flow-sunken);
    border: 1px solid var(--flow-line);
    border-radius: 10px;

    button {
      padding: 0.1875rem 0.75rem;
      font-size: 0.75rem;
      color: var(--flow-text-2);
      border-radius: 7px;
      transition: background-color 0.3s var(--flow-ease), color 0.3s var(--flow-ease);

      &.active {
        font-weight: 500;
        color: var(--flow-text);
        background: var(--flow-raised);
        box-shadow: var(--flow-shadow);
      }
    }
  }

  .body-view-wrap {
    padding: 0.25rem 0.625rem;
    font-size: 0.75rem;
    color: var(--flow-text-2);
    border-radius: 9px;
    transition: background-color 0.3s var(--flow-ease), color 0.3s var(--flow-ease);

    &.active {
      font-weight: 500;
      color: var(--flow-accent);
      background: var(--flow-accent-wash);
    }
  }

  .body-view-panes {
    flex: 1;
    min-height: 0;
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    gap: 0.75rem;
    padding: 0.875rem 1rem;

    &.is-split {
      grid-template-columns: repeat(2, minmax(0, 1fr));
    }
  }

  .body-view-pane {
    min-width: 0;
    min-height: 0;
    display: flex;
    flex-direction: column;
    background: var(--flow-sunken);
    border: 1px solid var(--flow-line-strong);
    border-radius: 12px;
    overflow: hidden;
  }

  .body-view-pane-header {
    display: flex;
    align-items: center;
    gap: 0.625rem;
    padding: 0.375rem 0.5rem 0.375rem 0.75rem;
    border-bottom: 1px solid var(--flow-line);
  }

  .body-view-filter {
    display: flex;
    align-items: center;
    gap: 0.625rem;
    padding: 0.375rem 0.5rem 0.375rem 0.75rem;
    border-bottom: 1px solid var(--flow-line);

    input {
      flex: 1;
      min-width: 0;
      font-family: var(--flow-mono);
      font-size: 0.75rem;
    }
  }

  .body-view-filter-result {
    font-size: 0.6875rem;
    color: var(--flow-text-2);
    white-space: nowrap;
  }

  .body-view-pane-header .flow-icon-button.active {
    color: var(--flow-accent);
    background: var(--flow-accent-wash);
  }

  .body-view-summary {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-family: var(--flow-mono);
    font-size: 0.6875rem;
    color: var(--flow-text-2);
  }

  /* The body fills the pane and scrolls inside it, so a long capture keeps its lines virtualized. */
  .body-view-pane-body {
    flex: 1;
    min-height: 0;
    overflow: auto;
    padding: 0.5rem 0.75rem;

    .detail-body {
      height: 100%;
      margin: -0.5rem -0.75rem;
      background: transparent;
      border: 0;
      border-radius: 0;
    }
  }

  .body-view-assertions {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.375rem 1rem;
    padding: 0.625rem 1rem;
    background: var(--flow-sunken);
    border-top: 1px solid var(--flow-line);
  }

  .body-view-failed {
    font-family: var(--flow-mono);
    font-size: 0.6875rem;
    color: var(--flow-danger);
  }
`;

export default StyledWrapper;

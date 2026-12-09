import styled from 'styled-components';

/**
 * 002 §7.2's panel. It sits inline with §7.1's control while shut and drops below the toolbar when
 * opened, so opening it never moves the run button out from under the pointer.
 */
const StyledWrapper = styled.div`
  display: contents;

  .run-config-toggle {
    display: inline-flex;
    align-items: center;
    gap: 0.25rem;
    font-size: 0.75rem;
    color: var(--flow-text-2);

    &:hover,
    &.is-open {
      color: var(--flow-text);
    }
  }

  .run-config-summary {
    margin-left: 0.25rem;
    padding: 0 0.4rem;
    border: 1px solid var(--flow-line-strong);
    border-radius: 999px;
  }

  /* Full width of the toolbar's wrap, so the panel is a row of its own under the controls. */
  .run-config-panel {
    flex-basis: 100%;
    display: flex;
    flex-wrap: wrap;
    align-items: stretch;
    gap: 0.75rem;
    margin: 0.25rem 0 0.125rem;
  }

  /* Each setting is a box of its own. Without an edge the fields read as more of the toolbar above
     and below them, and as one long row of inputs rather than as three settings. */
  .run-config-field {
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: 0.5rem;
    padding: 0.75rem 1rem 0.875rem;
    background: var(--flow-sunken);
    border: 1px solid var(--flow-line);
    border-radius: 12px;
  }

  .run-config-label {
    font-size: 0.625rem;
    font-weight: 500;
    text-transform: uppercase;
    letter-spacing: 0.09em;
    color: var(--flow-text-3);
  }

  .run-config-row {
    display: flex;
    align-items: center;
    gap: 0.5rem;
  }

  .run-config-param-name {
    min-width: 6rem;
    font-size: 0.75rem;

    .required {
      color: var(--flow-danger);
    }
  }

  input[type='text'],
  input[type='password'],
  input[type='number'] {
    width: 9rem;
    padding: 0.3125rem 0.625rem;
    font-size: 0.75rem;
    color: var(--flow-text);
    background: var(--flow-panel);
    border: 1px solid var(--flow-line-strong);
    border-radius: 8px;
    transition: border-color 0.3s var(--flow-ease), box-shadow 0.3s var(--flow-ease);

    &:focus {
      outline: none;
      border-color: var(--flow-accent);
      box-shadow: 0 0 0 3px var(--flow-accent-wash);
    }

    &:disabled {
      opacity: 0.5;
    }
  }

  input.run-config-wide {
    width: 14rem;
  }

  .run-config-add,
  .run-config-remove {
    font-size: 0.6875rem;
    color: var(--flow-text-2);
    transition: color 0.3s var(--flow-ease), background-color 0.3s var(--flow-ease), border-color 0.3s var(--flow-ease);

    &:hover:not(:disabled) {
      color: var(--flow-text);
    }

    &:focus-visible {
      outline: none;
      box-shadow: 0 0 0 2px var(--flow-accent);
    }

    &:disabled {
      opacity: 0.5;
      cursor: not-allowed;
    }
  }

  .run-config-remove {
    display: inline-flex;
    padding: 0.3125rem;
    border-radius: 7px;

    &:hover:not(:disabled) {
      color: var(--flow-danger);
      background: var(--flow-danger-wash);
    }
  }

  /* Drawn as the empty row it adds, so it is told apart from the rows above it at a glance. */
  .run-config-add {
    margin-top: 0.125rem;
    padding: 0.25rem 0.75rem;
    border: 1px dashed var(--flow-line-strong);
    border-radius: 999px;

    &::before {
      content: '+ ';
    }

    &:hover:not(:disabled) {
      color: var(--flow-accent);
      border-color: var(--flow-accent);
      background: var(--flow-accent-wash);
    }
  }
`;

export default StyledWrapper;

import styled from 'styled-components';

const StyledWrapper = styled.div`
  display: flex;
  align-items: center;
  gap: 0.75rem;
  flex-wrap: wrap;
  padding: 0.625rem 1rem;
  background: var(--flow-panel);
  border-bottom: 1px solid var(--flow-line);

  .run-control {
    display: inline-flex;
    align-items: center;
    gap: 0.375rem;
    padding: 0.4375rem 0.875rem;
    font-weight: 600;
    border: 1px solid var(--flow-line-strong);
    border-radius: 999px;
    transition: background-color 0.3s var(--flow-ease), transform 0.3s var(--flow-ease);

    &:active:not(:disabled) {
      transform: scale(0.98);
    }

    &:disabled,
    &.is-disabled {
      opacity: 0.5;
      cursor: not-allowed;
    }
  }

  /* §7.1's split control: Run, and the other ways to run. Two elements rather than one with a menu
     inside it, because the ordinary run must stay a single click — the menu is for the run you take
     a decision about, and taking that decision must never be on the path to the one you don't. */
  .run-split {
    display: inline-flex;
    align-items: stretch;

    /* The one solid control on the tab: running the flow is what the tab is for. */
    .run-control {
      color: var(--flow-on-accent);
      background: var(--flow-accent-solid);
      border-color: transparent;
    }

    .run {
      padding-right: 0.75rem;
      border-top-right-radius: 0;
      border-bottom-right-radius: 0;

      &:hover:not(:disabled) {
        background: var(--flow-accent);
      }
    }

    /* One hairline between the halves rather than two borders, so they read as one control. */
    .run-options {
      padding: 0.4375rem 0.625rem 0.4375rem 0.5rem;
      border-left: 1px solid rgba(255, 255, 255, 0.25);
      border-top-left-radius: 0;
      border-bottom-left-radius: 0;
      cursor: pointer;
    }

    &:hover .run-options:not(.is-disabled),
    &.is-open .run-options {
      background: var(--flow-accent);
    }
  }

  .run-control.cancel {
    color: var(--flow-danger);
    border-color: var(--flow-danger);

    &:hover {
      background: var(--flow-danger-wash);
    }
  }

  /* §7.1's cleanup window. Not a button: there is nothing left to ask for — the cancel has been
     accepted and 001 §11.3's grace is what is left — so it states rather than offers. */
  .run-control.cleanup {
    color: var(--flow-caution);
    border-color: transparent;
    background: var(--flow-warn-wash);
    cursor: default;
  }

  .run-option {
    display: inline-flex;
    align-items: center;
    gap: 0.25rem;
    color: var(--flow-text-2);
    font-size: 0.75rem;

    input[type='number'],
    input[type='text'] {
      width: 5rem;
      padding: 0.125rem 0.25rem;
      background: var(--flow-sunken);
      border: 1px solid var(--flow-line-strong);
      border-radius: 7px;
    }

    .required {
      color: var(--flow-danger);
    }
  }

  .run-progress {
    display: inline-flex;
    align-items: center;
    gap: 0.5rem;
    margin-left: auto;
    font-size: 0.75rem;
    font-variant-numeric: tabular-nums;
    color: var(--flow-text-2);
  }

  .run-progress-track {
    width: 7rem;
    height: 4px;
    border-radius: 2px;
    background: var(--flow-line-strong);
    overflow: hidden;
  }

  .run-progress-fill {
    display: block;
    height: 100%;
    border-radius: 2px;
    background: var(--flow-accent);
    transition: width 240ms var(--flow-ease);
  }

  .run-summary {
    display: inline-flex;
    align-items: center;
    gap: 0.75rem;
    margin-left: auto;
    font-size: 0.75rem;
    font-variant-numeric: tabular-nums;
    color: var(--flow-text-2);
  }

  /* The verdict is a pill in the outcome's colour and wash; the counts beside it are plain text. */
  .run-status {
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

  .run-elapsed {
    font-family: var(--flow-mono);
  }

  /* The step the verdict fell on, where the counts beside it account for none of it (§8.4). It is a
     button because it goes somewhere — the step detail that explains it. */
  .run-cause {
    color: var(--flow-danger);
    border-bottom: 1px dotted currentColor;

    &:hover {
      opacity: 0.8;
    }
  }
`;

export default StyledWrapper;

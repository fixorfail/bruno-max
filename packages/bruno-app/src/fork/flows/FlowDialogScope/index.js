import styled from 'styled-components';
import { flowControls, flowVars } from '../tokens';

/**
 * Draws a dialog the flows screens open in the flows design.
 *
 * The dialog itself is upstream's `Modal`, which takes its look from the app theme and offers no
 * hook to change it. A modal renders where it is mounted, so this wraps one and restyles its chrome
 * from the outside — every rule here is scoped under the wrapper, and upstream's stylesheet is
 * untouched. It adds no box of its own.
 */
const FlowDialogScope = styled.div`
  ${flowVars}
  ${flowControls}
  display: contents;

  .bruno-modal {
    color: var(--flow-text);
    background-color: var(--flow-scrim);
  }

  .bruno-modal .bruno-modal-backdrop:before {
    opacity: 0;
  }

  .bruno-modal .bruno-modal-card {
    overflow: hidden;
    background: var(--flow-panel);
    border: 1px solid var(--flow-line-strong);
    border-radius: 18px;
    box-shadow: var(--flow-shadow);
  }

  .bruno-modal .bruno-modal-header {
    padding: 0.875rem 1.125rem;
    font-size: 0.9375rem;
    font-weight: 600;
    letter-spacing: -0.01em;
    color: var(--flow-text);
    background-color: var(--flow-panel);
    border-bottom: 1px solid var(--flow-line);

    .close {
      color: var(--flow-text-2);
      border-radius: 9px;

      &:hover {
        color: var(--flow-text);
        background-color: var(--flow-accent-wash);
      }
    }
  }

  .bruno-modal .bruno-modal-content,
  .bruno-modal .bruno-modal-footer {
    color: var(--flow-text);
    background-color: var(--flow-panel);
  }

  .bruno-modal .bruno-modal-content .bruno-form {
    color: var(--flow-text);
  }

  .bruno-modal .bruno-modal-content .textbox {
    color: var(--flow-text);
    background-color: var(--flow-sunken);
    border: 1px solid var(--flow-line-strong);
    border-radius: 9px;
    transition: border-color 0.3s var(--flow-ease), box-shadow 0.3s var(--flow-ease);

    &:focus {
      border: 1px solid var(--flow-accent) !important;
      box-shadow: 0 0 0 3px var(--flow-accent-wash);
    }
  }

  /* The confirm button is the one accent in the dialog, as Run is the one in the tab. Cancel and a
     link take the fork's text colours, so nothing in the card is left in the app's palette. */
  .bruno-modal .bruno-modal-footer .submit button {
    color: var(--flow-on-accent);
    background: var(--flow-accent-solid);
    border-color: var(--flow-accent-solid);
    border-radius: 999px;
    transition: filter 0.3s var(--flow-ease), transform 0.3s var(--flow-ease);

    &:hover:not(:disabled) {
      filter: brightness(1.08);
    }

    &:active:not(:disabled) {
      transform: scale(0.98);
    }
  }

  .bruno-modal .bruno-modal-footer :not(.submit) > button {
    color: var(--flow-text-2);
    border-radius: 999px;

    &:hover:not(:disabled) {
      color: var(--flow-text);
      background: var(--flow-accent-wash);
    }
  }

  .bruno-modal .bruno-modal-content .text-link {
    color: var(--flow-accent);
  }

  .bruno-modal input[type='radio'],
  .bruno-modal input[type='checkbox'] {
    accent-color: var(--flow-accent-solid);
  }
`;

export default FlowDialogScope;

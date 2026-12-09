import styled from 'styled-components';
import Inspector from '../Inspector';

/** The sheet's chrome is `Inspector`'s; what is styled here is the run record drawn into it. */
const StyledWrapper = styled(Inspector)`
  .detail-step {
    font-size: 1rem;
    font-weight: 600;
    letter-spacing: -0.02em;
  }

  /* A pill, in the colour and wash the graph gives the same outcome. */
  .detail-status {
    padding: 0.125rem 0.5rem;
    font-size: 0.6875rem;
    font-weight: 600;
    color: var(--flow-text-2);
    background: var(--flow-sunken);
    border-radius: 999px;

    &.success {
      color: var(--flow-ok);
      background: var(--flow-ok-wash);
    }

    &.failed {
      color: var(--flow-danger);
      background: var(--flow-danger-wash);
    }

    /* A statement about the report rather than about the step, so it does not wear a status colour. */
    &.unreported {
      font-style: italic;
    }
  }

  /* A loop's iteration (006 §9) is chosen beside the attempt it contains, and looks like it. */
  .detail-attempt,
  .detail-iteration {
    font-size: 0.75rem;
    color: var(--flow-text-2);
    background: var(--flow-raised);
    border: 1px solid var(--flow-line-strong);
    border-radius: 999px;
    padding: 0.125rem 0.5rem;
  }

  /* The same two colours the graph's halo uses for the same two states, so the pane and the node
     being read agree about what is happening to the step. */
  .detail-spinner {
    color: var(--flow-warn);

    &.retrying {
      color: var(--flow-caution);
    }
  }

  .detail-duration {
    margin-left: auto;
    font-family: var(--flow-mono);
    font-size: 0.6875rem;
    color: var(--flow-text-2);
  }

  .detail-paced {
    font-size: 0.75rem;
    color: var(--flow-text-2);
  }

  /* Wraps rather than truncates: a schema failure names every field it rejected, and half of that
     list is not a shorter version of the answer. */
  .detail-message {
    padding: 0 1rem 0.5rem;
    font-size: 0.75rem;
    line-height: 1.4;
    color: var(--flow-text-2);
    overflow-wrap: anywhere;

    &.failed {
      color: var(--flow-danger);
    }
  }

  .detail-message-toggle {
    margin-top: 0.25rem;
    color: var(--flow-text-2);
    text-decoration: underline;
    text-underline-offset: 2px;

    &:hover {
      color: var(--flow-text);
    }
  }

  /* §14.6's message is one sentence for most reasons and a list for the schema ones, where a comma
     run of paths is unreadable at exactly the moment it matters most. */
  /* Expanded, the list scrolls in a box of its own rather than pushing the tabs off the pane: the
     message explains the outcome, and the request that caused it is below. */
  .detail-message-list {
    margin: 0.25rem 0 0;
    padding-left: 1rem;
    list-style: disc;

    &.is-expanded {
      max-height: 14rem;
      overflow-y: auto;
    }

    li {
      padding: 0.0625rem 0;
    }
  }

  .detail-row {
    display: flex;
    gap: 0.5rem;
    font-size: 0.75rem;
    padding: 0.0625rem 0;
  }

  .detail-label {
    color: var(--flow-text-2);
    min-width: 6rem;
  }

  .detail-value {
    word-break: break-all;
  }

  .detail-empty {
    color: var(--flow-text-2);
    font-size: 0.75rem;
  }

  /* Reads as the continuation of the sentence above it, because that is what it is — where the
     steps it names can be seen. */
  .detail-expand {
    margin-left: 0.375rem;
    color: var(--flow-text-2);
    border-bottom: 1px dotted currentColor;

    &:hover {
      color: var(--flow-text);
    }
  }

  /* A definite height, so CodeMirror is the scroller and keeps virtualizing its lines. Sizing it to
     its content puts every line of a large captured body in the DOM, and 001 §14.5 caps the size of
     a capture nowhere. A definite height also settles the percentage chain the editor sizes itself
     through: it is h-full over an editor-container at 100%, which resolve to nothing over a parent
     that has no height of its own.

     The height is set inline, measured from the content, so the box is as tall as the body it holds
     and the pane is the only thing that scrolls. Past the cap it stays definite and the editor
     scrolls inside it, which is what keeps a very large capture from putting every line in the DOM. */
  .detail-body {
    position: relative;
    margin-top: 0.5rem;
    background: var(--flow-sunken);
    border: 1px solid var(--flow-line-strong);
    border-radius: 9px;
    overflow: hidden;

    .CodeMirror {
      background: transparent;
      height: 100%;
    }
  }

  /* Over the editor's top corner, above CodeMirror's own layers. */
  .detail-body-expand {
    position: absolute;
    top: 0.25rem;
    right: 0.25rem;
    z-index: 5;
    background: var(--flow-raised);
    border: 1px solid var(--flow-line);
  }

  .detail-parts {
    margin-top: 0.5rem;
  }

  .detail-table {
    font-size: 0.75rem;
    width: 100%;

    th {
      padding: 0 0.5rem 0.375rem 0;
      text-align: left;
      font-size: 0.625rem;
      font-weight: 500;
      letter-spacing: 0.09em;
      text-transform: uppercase;
      color: var(--flow-text-3);
    }

    td {
      padding: 0.375rem 0.5rem 0.375rem 0;
      vertical-align: top;
      font-family: var(--flow-mono);
      font-size: 0.6875rem;
      border-top: 1px solid var(--flow-line);
    }

    tr.passed td:first-child {
      color: var(--flow-ok);
    }

    tr.failed td:first-child {
      color: var(--flow-danger);
    }
  }

  .detail-headers,
  .detail-outputs {
    margin-top: 0.75rem;
  }

  /* An output that found nothing is a row, not an absence — drawn as the word rather than as a
     value, so it does not read as the string "undefined" the API sent back. */
  .detail-unresolved {
    color: var(--flow-text-2);
    font-style: italic;
  }

  .detail-headers > .detail-label,
  .detail-outputs > .detail-label {
    display: block;
    margin-bottom: 0.125rem;
  }
`;

export default StyledWrapper;

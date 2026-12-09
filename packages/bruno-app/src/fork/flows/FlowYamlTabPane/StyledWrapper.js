import styled from 'styled-components';
import { flowControls, flowVars } from '../tokens';

const StyledWrapper = styled.div`
  ${flowVars}
  ${flowControls}
  display: flex;
  flex-direction: column;
  height: 100%;
  min-height: 0;
  color: var(--flow-text);
  background: var(--flow-canvas);
  /* Whatever is inside scrolls within its own half — §5's graph or the editor. The pane itself never
     grows past the tab, which is the same rule §4.2's run view keeps. */
  overflow: hidden;

  .yaml-toolbar {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    padding: 0.625rem 1rem;
    font-size: 0.75rem;
    background: var(--flow-panel);
    border-bottom: 1px solid var(--flow-line);
  }

  .yaml-filename {
    font-size: 0.8125rem;
    font-weight: 600;
    letter-spacing: -0.01em;
  }

  /* The tab is marked (§4.3), and the view says the same thing where the editing happens. */
  .yaml-badge {
    color: var(--flow-text-2);
    font-size: 0.625rem;
    text-transform: uppercase;
    letter-spacing: 0.09em;
    border: 1px solid var(--flow-line-strong);
    border-radius: 999px;
    padding: 0 0.4375rem;
  }

  .yaml-toolbar-right {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    margin-left: auto;
  }

  .yaml-state {
    color: var(--flow-text-2);

    &.dirty {
      color: var(--flow-warn);
    }

    &.error {
      color: var(--flow-danger);
    }
  }

  .yaml-save {
    font-weight: 600;
    color: var(--flow-on-accent);
    background: var(--flow-accent-solid);
    border-radius: 999px;
    padding: 0.25rem 0.875rem;
    transition: background-color 0.3s var(--flow-ease);

    &:hover:not(:disabled) {
      background: var(--flow-accent);
    }

    &:disabled {
      opacity: 0.5;
      cursor: default;
    }
  }

  .yaml-split {
    display: flex;
    flex-direction: column;
    flex: 1;
    min-height: 0;
  }

  /* The graph is what absorbs spare room and scrolls inside it — §5.2 draws at its own size rather
     than scaling to fit, so this is the box that scrolls, in both directions. */
  .yaml-graph {
    flex: 1;
    min-height: 0;
    overflow: auto;
  }

  .yaml-split-handle {
    flex: 0 0 auto;
    height: 5px;
    cursor: row-resize;
    background: var(--flow-line-strong);
    opacity: 0.5;
    transition: opacity 0.3s var(--flow-ease), background-color 0.3s var(--flow-ease);

    &:hover {
      opacity: 1;
      background: var(--flow-accent);
    }
  }

  /* While dragging, the cursor outruns the 5px target — the whole split holds the gesture's cursor,
     and text selection under it would otherwise turn the drag into a highlight. */
  .yaml-split.is-dragging {
    cursor: row-resize;
    user-select: none;

    .yaml-split-handle {
      opacity: 1;
      background: var(--flow-accent);
    }
  }

  /*
   * A definite height, handed down by the split, so CodeMirror is the scroller and keeps
   * virtualizing its lines rather than putting every line of the file in the DOM.
   *
   * The editor must fill that height exactly. Taller and it scrolls nothing — its own viewport is
   * bigger than the box showing it, so the lines past the fold are unreachable rather than scrolled
   * to; shorter and the box has dead space under it. Hiding the overflow is the backstop for the
   * first case: whatever the editor does with its height, it cannot escape the split.
   */
  .yaml-editor {
    flex: 0 0 auto;
    min-height: 0;
    overflow: hidden;
    border-top: 1px solid var(--flow-line-strong);

    .CodeMirror {
      height: 100%;
    }

    /*
     * 002 §6's marks, in the fork's own gutter column (diagnosticGutter.js) to the left of the line
     * numbers. CodeMirror names a gutter's column after its id, and gives it no width of its own —
     * a column narrower than the mark clips it, and one wider pushes the text away from the numbers
     * that address it.
     */
    .CodeMirror-gutter.flow-diagnostics {
      width: 0.75rem;
    }

    .flow-gutter-marker {
      width: 0.75rem;
      text-align: center;
      cursor: pointer;
      /* The dot carries the severity, so it is drawn at the weight of a bullet rather than of text:
         large enough to read as a mark at a glance in either theme, small enough not to sit taller
         than the line it is on. */
      font-size: 0.6875rem;
      line-height: inherit;

      &.error {
        color: var(--flow-danger);
      }

      &.warning {
        color: var(--flow-caution);
      }
    }
  }

  /* 002 §6's list, under the graph and above the editor it anchors into — between the two things it
     talks about, rather than at one end of the tab away from both. */
  .yaml-diagnostics {
    display: flex;
    flex-direction: column;
    max-height: 8rem;
    overflow-y: auto;
    background: var(--flow-panel);
    border-top: 1px solid var(--flow-line-strong);
  }

  .yaml-diagnostic {
    display: flex;
    align-items: baseline;
    gap: 0.5rem;
    padding: 0.125rem 1rem;
    text-align: left;
    font-size: 0.75rem;
    color: var(--flow-text-2);

    &.error .yaml-diagnostic-code {
      color: var(--flow-danger);
    }

    &.warning .yaml-diagnostic-code {
      color: var(--flow-caution);
    }
  }

  button.yaml-diagnostic:hover {
    background: var(--flow-accent-wash);
  }

  .yaml-diagnostic-message {
    flex: 1 1 auto;
  }

  .yaml-diagnostic-line {
    flex: 0 0 auto;
    font-variant-numeric: tabular-nums;
  }
`;

export default StyledWrapper;

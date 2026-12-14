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

  .flow-toolbar {
    display: flex;
    align-items: center;
    /* A row too narrow for its controls moves whole controls to a second line. Without this they
       all shrink instead, and each label breaks between its own words. */
    flex-wrap: wrap;
    gap: 0.375rem 0.625rem;
    padding: 0.375rem 1rem;
    font-size: 0.75rem;
    color: var(--flow-text-2);
    background: var(--flow-panel);
    border-bottom: 1px solid var(--flow-line);

    label {
      display: inline-flex;
      align-items: center;
      gap: 0.375rem;
      white-space: nowrap;
    }

    /* A toggle is drawn as a chip that is lit while it is on. The checkbox stays in the markup and
       keeps the keyboard and the accessible name; only its box is not drawn. */
    label:has(> input[type='checkbox']) {
      position: relative;
      padding: 0.25rem 0.625rem;
      border-radius: 9px;
      cursor: pointer;
      transition: background-color 0.3s var(--flow-ease), color 0.3s var(--flow-ease);

      &:hover {
        color: var(--flow-text);
      }

      &:has(> input:checked) {
        font-weight: 500;
        color: var(--flow-accent);
        background: var(--flow-accent-wash);
      }

      &:has(> input:focus-visible) {
        box-shadow: 0 0 0 2px var(--flow-accent);
      }

      /* Over the whole chip, so a click anywhere on it lands on the checkbox itself. */
      input {
        position: absolute;
        inset: 0;
        width: 100%;
        height: 100%;
        margin: 0;
        opacity: 0;
        cursor: pointer;
      }
    }

    select {
      padding: 0.1875rem 0.5rem;
      color: var(--flow-text);
      background: var(--flow-sunken);
      border: 1px solid var(--flow-line-strong);
      border-radius: 7px;
    }
  }

  /* §10's provenance, beside the selector that names which run is on screen. A pill rather than
     another word on the row, because it describes the run the row is choosing rather than being one
     more control on it. */
  .flow-run-origin {
    padding: 0.0625rem 0.375rem;
    border: 1px solid var(--flow-line-strong);
    border-radius: 999px;
    color: var(--flow-text-2);
    white-space: nowrap;
    cursor: default;
  }

  /* 001 §12.6: a pill like the origin above, cut short with an ellipsis, since the reason is prose. */
  .flow-skip-notice {
    max-width: 24rem;
    overflow: hidden;
    text-overflow: ellipsis;
    padding: 0.0625rem 0.375rem;
    border: 1px dotted var(--flow-line-strong);
    border-radius: 999px;
    color: var(--flow-text-2);
    white-space: nowrap;
    cursor: default;
  }

  /* 005 §4: the draft's save state, or why the graph is not editable, at the end of the row the
     other controls are on — pushed there by the row, beside the warnings count. */
  .flow-designer-state,
  .flow-designer-readonly {
    display: inline-flex;
    align-items: center;
    gap: 0.5rem;
    margin-left: auto;
    white-space: nowrap;
  }

  .flow-designer-readonly {
    color: var(--flow-text-2);
  }

  .flow-designer-save,
  .flow-designer-edit {
    border: 1px solid var(--flow-line-strong);
    border-radius: 7px;
    padding: 0.1875rem 0.625rem;
    color: var(--flow-text);
    transition: border-color 0.3s var(--flow-ease);

    &:hover:not(:disabled) {
      border-color: var(--flow-accent);
    }

    &:disabled {
      opacity: 0.5;
      cursor: default;
    }
  }

  .flow-loading,
  .flow-error {
    padding: 0.5rem 1rem;
    font-size: 0.75rem;
    color: var(--flow-text-2);
  }

  .flow-error {
    color: var(--flow-danger);
  }

  /* Graph beside the inspector, with the handle between them. This is the box the drag clamps
     against, so the toolbar and the diagnostics sit outside it and never count toward either
     minimum. */
  .flow-split {
    /* The containing block of the wide body view, which the step record opens over both panes. */
    position: relative;
    display: flex;
    flex: 1;
    min-height: 0;
    background: var(--flow-canvas);
  }

  /* The target is wider than the grip it draws: 4px is too narrow to catch, and a wide bar would
     read as a border between the canvas and the panel that floats on it. §10's run tab draws the
     same handle (FlowRunTabPane/StyledWrapper.js): one inspector, two tabs. */
  .flow-split-handle {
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

    &:hover::after {
      opacity: 1;
      background: var(--flow-accent);
    }
  }

  /* While dragging, the cursor outruns the target — the whole pane holds the gesture's cursor, and
     text selection under it would otherwise turn the drag into a highlight. */
  &.is-dragging,
  .flow-split.is-dragging {
    cursor: col-resize;
    user-select: none;
  }

  .flow-split.is-dragging .flow-split-handle::after {
    opacity: 1;
    background: var(--flow-accent);
  }

  .flow-diagnostics {
    padding: 0.5rem 1rem;
    font-size: 0.75rem;
    max-height: 10rem;
    overflow: auto;
    background: var(--flow-panel);
    border-bottom: 1px solid var(--flow-line);
  }

  .diagnostic-counts {
    display: flex;
    gap: 0.75rem;
    margin-bottom: 0.25rem;

    /* The run's own, which are neither the file's errors nor its warnings. */
    .run-diagnostics-label {
      color: var(--flow-text-2);
    }

    .error {
      color: var(--flow-danger);
    }

    .warning {
      color: var(--flow-caution);
    }
  }

  .diagnostic {
    display: flex;
    gap: 0.5rem;
    padding: 0.0625rem 0;
    color: var(--flow-text-2);
  }

  .diagnostic.error .diagnostic-code {
    color: var(--flow-danger);
  }

  .diagnostic.warning .diagnostic-code {
    color: var(--flow-caution);
  }

  /* A control rather than a label: it opens §4.3's editor on the line, which is where §6 puts the
     primary reading of a diagnostic. */
  .diagnostic-line {
    margin-left: auto;
    border-bottom: 1px dotted currentColor;

    &:hover {
      color: var(--flow-text);
    }
  }

  /* §6's warnings: a count at the end of the toolbar, its list one hover away. Right-aligned by the
     row rather than placed over the graph, so it keeps its distance from the drawing whatever the
     drawing does. Positioned only so the list has something to hang from. */
  .flow-warnings {
    position: relative;
    margin-left: auto;
    color: var(--flow-caution);
    cursor: default;
  }

  /* One push to the end of the row, not two: after the save state the count follows it directly, or
     the two auto margins split the spare room and strand the save state in the middle. */
  .flow-inspector-toggle {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 1.75rem;
    height: 1.75rem;
    border-radius: 8px;
    color: var(--flow-text-3);
    transition: background 160ms var(--flow-ease), color 160ms var(--flow-ease);

    &:hover {
      background: var(--flow-accent-wash);
      color: var(--flow-text);
    }

    &[aria-pressed='true'] {
      color: var(--flow-accent);
    }
  }

  .flow-designer-state ~ .flow-warnings,
  .flow-designer-readonly ~ .flow-warnings {
    margin-left: 0;
  }

  .flow-warnings-count {
    border-bottom: 1px dotted currentColor;
    white-space: nowrap;
  }

  .flow-warnings-list {
    display: none;
    position: absolute;
    /* Below its own count, and over the graph beneath the toolbar — which needs the stacking order
       stated, because the graph comes after this in the document. */
    top: 100%;
    margin-top: 0.25rem;
    z-index: 2;
    /* Opening leftward: the count is already at the right edge, and a panel that grew rightward
       would open off the tab. */
    right: 0;
    width: max-content;
    /* Wide enough for a rule and its message on one line, and never wider than the graph it covers,
       whose room is the thing this whole arrangement is protecting. */
    max-width: min(32rem, 80vw);
    padding: 0.5rem 0.75rem;
    background: var(--flow-raised);
    border: 1px solid var(--flow-line-strong);
    border-radius: 12px;
    box-shadow: var(--flow-shadow);
  }

  /* Focus as well as hover, so the list is reachable from the keyboard rather than pointer-only. */
  .flow-warnings:hover .flow-warnings-list,
  .flow-warnings:focus-within .flow-warnings-list {
    display: block;
  }

  .flow-warnings-list .diagnostic {
    /* The panel is the one place a diagnostic wraps rather than being cut: it is as wide as it gets
       here, and a message trimmed at the edge of a hover is a message nobody can finish reading. */
    display: grid;
    grid-template-columns: auto 1fr auto;
    gap: 0.5rem;
    align-items: baseline;
  }
`;

export default StyledWrapper;

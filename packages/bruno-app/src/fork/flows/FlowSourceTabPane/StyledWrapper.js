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
  overflow: hidden;

  .script-toolbar {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    padding: 0.625rem 1rem;
    font-size: 0.75rem;
    background: var(--flow-panel);
    border-bottom: 1px solid var(--flow-line);
  }

  .script-filename {
    font-size: 0.8125rem;
    font-weight: 600;
    letter-spacing: -0.01em;
  }

  .script-badge {
    color: var(--flow-text-2);
    font-size: 0.625rem;
    text-transform: uppercase;
    letter-spacing: 0.09em;
    border: 1px solid var(--flow-line-strong);
    border-radius: 999px;
    padding: 0 0.4375rem;
  }

  .script-toolbar-right {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    margin-left: auto;
  }

  .script-state {
    color: var(--flow-text-2);

    &.error {
      color: var(--flow-danger);
    }
  }

  .script-save {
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

  /*
   * The editor takes the whole pane below the toolbar rather than a dragged half — there is no graph
   * to share the space with. It must fill that height exactly: taller and its own viewport outgrows
   * the box showing it, so the lines past the fold are unreachable rather than scrolled to.
   */
  .script-editor {
    flex: 1;
    min-height: 0;
    overflow: hidden;
    border-top: 1px solid var(--flow-line-strong);

    .CodeMirror {
      height: 100%;
    }
  }
`;

export default StyledWrapper;

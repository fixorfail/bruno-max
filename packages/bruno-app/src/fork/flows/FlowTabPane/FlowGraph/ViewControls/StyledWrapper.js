import styled from 'styled-components';

/**
 * Over the drawing at the bottom right — the legend has the top right, and a run moves left to
 * right along the top of a short flow. The box between the two controls takes no pointer, so a
 * click beside the map still reaches the step under it.
 */
const StyledWrapper = styled.div`
  position: absolute;
  right: 0.75rem;
  bottom: 0.75rem;
  z-index: 1;
  display: flex;
  flex-direction: column;
  align-items: flex-end;
  gap: 0.5rem;
  pointer-events: none;

  .flow-minimap,
  .flow-zoom {
    pointer-events: auto;
    background: var(--flow-glass);
    border: 1px solid var(--flow-line-strong);
    box-shadow: var(--flow-shadow);
  }

  .flow-minimap {
    border-radius: 10px;
    cursor: pointer;
  }

  .flow-minimap-node {
    fill: var(--flow-text-3);
    opacity: 0.55;

    &[data-selected] {
      fill: var(--flow-accent);
      opacity: 1;
    }
  }

  /* Drawn in the map's own units, which shrink with it: the stroke must not. */
  .flow-minimap-window {
    fill: var(--flow-accent-wash);
    stroke: var(--flow-accent);
    stroke-width: 1.5px;
    vector-effect: non-scaling-stroke;
    pointer-events: none;
  }

  .flow-zoom {
    display: inline-flex;
    align-items: center;
    padding: 0.125rem;
    border-radius: 999px;
    color: var(--flow-text-2);
    font-size: 0.6875rem;

    button {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      min-width: 1.625rem;
      height: 1.625rem;
      border-radius: 999px;
      color: inherit;
      transition: background 160ms var(--flow-ease), color 160ms var(--flow-ease);

      &:hover {
        background: var(--flow-accent-wash);
        color: var(--flow-text);
      }
    }

    .flow-zoom-level {
      min-width: 2.75rem;
      padding: 0 0.25rem;
      font-family: var(--flow-mono);
      font-variant-numeric: tabular-nums;
    }
  }
`;

export default StyledWrapper;

import styled from 'styled-components';

/**
 * A card that floats on the canvas beside the graph. The margin is the card's own, so the canvas
 * shows on three sides of it and the panel reads as an object on the drawing's surface.
 */
const StyledWrapper = styled.div`
  display: flex;
  flex-direction: column;
  /* Focused from the graph by Enter; the card is not a control and draws no ring of its own. */
  outline: none;
  /* Never sized by flex distribution: the graph is what absorbs spare room. The width is the one the
     split hands down; the width here is the one a reset returns to, and the floor for a render that
     has no split beside it. */
  flex: 0 0 auto;
  width: 25rem;
  min-width: 20rem;
  margin: 0.75rem 0.75rem 0.75rem 0;
  overflow: hidden;
  color: var(--flow-text);
  background: var(--flow-panel);
  border: 1px solid var(--flow-line-strong);
  border-radius: 16px;
  box-shadow: var(--flow-shadow);

  .sheet-header {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.5rem 0.75rem;
    padding: 0.875rem 1rem 0.625rem;
  }

  .sheet-tabs {
    display: flex;
    gap: 1rem;
    padding: 0 1rem;
    overflow-x: auto;
    border-bottom: 1px solid var(--flow-line);

    button {
      padding: 0.5rem 0;
      font-size: 0.75rem;
      /* The tab's name is its Playwright selector and its state value; capitalization is how it
         reads, not what it is. */
      text-transform: capitalize;
      color: var(--flow-text-2);
      border-bottom: 2px solid transparent;
      white-space: nowrap;
      transition: color 0.3s var(--flow-ease), border-color 0.3s var(--flow-ease);

      &:hover {
        color: var(--flow-text);
      }

      &.active {
        font-weight: 600;
        color: var(--flow-text);
        border-bottom-color: var(--flow-accent);
      }
    }
  }

  /* The scrollport for everything below the tabs. Without the zero min-height a flex item refuses
     to shrink below its content, so the auto overflow never engages and the rows simply overflow
     the panel — taking whatever is rendered last out of reach behind the hidden overflow. */
  .sheet-body {
    flex: 1;
    min-height: 0;
    padding: 0.875rem 1rem;
    overflow: auto;
  }
`;

export default StyledWrapper;

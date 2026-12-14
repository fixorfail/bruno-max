import styled from 'styled-components';

/** Over the drawing at the top left: the legend has the top right, and the view controls the bottom. */
const StyledWrapper = styled.div`
  position: absolute;
  top: 0.5rem;
  left: 0.75rem;
  z-index: 1;
  display: inline-flex;
  align-items: center;
  gap: 0.125rem;
  padding: 0.125rem;
  color: var(--flow-text-2);
  font-size: 0.75rem;
  background: var(--flow-glass);
  border: 1px solid var(--flow-line-strong);
  border-radius: 999px;
  box-shadow: var(--flow-shadow);

  &.is-open {
    padding-left: 0.625rem;
    gap: 0.25rem;
  }

  input {
    width: 11rem;
    padding: 0.25rem;
    color: var(--flow-text);
    background: transparent;
    border: 0;
    outline: none;

    &::placeholder {
      color: var(--flow-text-3);
    }
  }

  .flow-search-count {
    font-variant-numeric: tabular-nums;
    color: var(--flow-text-3);
    white-space: nowrap;
  }

  button {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 1.625rem;
    height: 1.625rem;
    border-radius: 999px;
    color: inherit;
    transition: background 160ms var(--flow-ease), color 160ms var(--flow-ease);

    &:hover:not(:disabled) {
      background: var(--flow-accent-wash);
      color: var(--flow-text);
    }

    &:disabled {
      opacity: 0.4;
      cursor: default;
    }
  }
`;

export default StyledWrapper;

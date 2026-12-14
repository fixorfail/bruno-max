import styled from 'styled-components';

const StyledWrapper = styled.div`
  position: absolute;
  top: 50%;
  left: 50%;
  transform: translate(-50%, -50%);
  width: min(26rem, calc(100% - 2rem));
  padding: 1.25rem 1.5rem;
  color: var(--flow-text);
  background: var(--flow-panel);
  border: 1px solid var(--flow-line);
  border-radius: 16px;
  box-shadow: var(--flow-shadow);

  h3 {
    margin-bottom: 0.75rem;
    font-size: 0.9375rem;
    font-weight: 600;
  }

  ol {
    counter-reset: flow-empty;
    display: flex;
    flex-direction: column;
    gap: 0.625rem;
  }

  li {
    counter-increment: flow-empty;
    display: flex;
    align-items: center;
    gap: 0.625rem;
    font-size: 0.8125rem;
    color: var(--flow-text-2);

    &::before {
      content: counter(flow-empty);
      flex: none;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      width: 1.375rem;
      height: 1.375rem;
      font-size: 0.6875rem;
      font-weight: 600;
      color: var(--flow-text-2);
      background: var(--flow-sunken);
      border: 1px solid var(--flow-line);
      border-radius: 999px;
    }

    &[data-done]::before {
      content: '✓';
      color: var(--flow-accent);
      border-color: var(--flow-accent);
    }
  }

  .flow-empty-step {
    flex: 1;
  }

  button {
    flex: none;
    padding: 0.3125rem 0.75rem;
    font-size: 0.75rem;
    font-weight: 500;
    color: var(--flow-accent);
    background: var(--flow-accent-wash);
    border: 1px dashed var(--flow-accent);
    border-radius: 999px;
    transition: background-color 0.3s var(--flow-ease), color 0.3s var(--flow-ease);

    &:hover,
    &.primary {
      color: var(--flow-on-accent);
      background: var(--flow-accent-solid);
      border-style: solid;
    }
  }
`;

export default StyledWrapper;

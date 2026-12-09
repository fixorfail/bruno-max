import styled from 'styled-components';

const StyledWrapper = styled.span`
  display: inline-flex;
  align-items: center;
  gap: 0.5rem;
  color: var(--flow-text-2);

  .dirty {
    color: var(--flow-warn);
  }

  .error {
    color: var(--flow-danger);
  }

  .save-state-revert {
    border: 1px solid var(--flow-line-strong);
    border-radius: 999px;
    padding: 0.125rem 0.625rem;
    color: var(--flow-text-2);
  }
`;

export default StyledWrapper;

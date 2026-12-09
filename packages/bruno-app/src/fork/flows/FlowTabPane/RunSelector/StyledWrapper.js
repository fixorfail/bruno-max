import styled from 'styled-components';

const StyledWrapper = styled.div`
  label {
    display: inline-flex;
    align-items: center;
    gap: 0.25rem;
    font-size: 0.75rem;
    color: var(--flow-text-2);
  }

  select {
    color: var(--flow-text);
    background: var(--flow-sunken);
    border: 1px solid var(--flow-line-strong);
    border-radius: 7px;
    padding: 0.1875rem 0.5rem;
  }
`;

export default StyledWrapper;

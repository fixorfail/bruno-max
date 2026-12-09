import styled from 'styled-components';
import FlowDialogScope from '../FlowDialogScope';

const StyledWrapper = styled(FlowDialogScope)`
  .flow-library-option {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    cursor: pointer;
  }

  .flow-field-hint,
  .flow-file-hint {
    margin-top: 0.125rem;
    color: var(--flow-text-2);
    font-size: 0.75rem;
  }

  .flow-file-extension {
    color: var(--flow-text-2);
    font-size: 0.75rem;
  }
`;

export default StyledWrapper;

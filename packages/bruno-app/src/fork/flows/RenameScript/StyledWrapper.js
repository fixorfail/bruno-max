import styled from 'styled-components';
import FlowDialogScope from '../FlowDialogScope';

const StyledWrapper = styled(FlowDialogScope)`
  .script-file-extension {
    color: var(--flow-text-2);
    font-size: 0.75rem;
  }

  .script-file-hint {
    margin-top: 0.375rem;
    color: var(--flow-text-2);
    font-size: 0.75rem;
  }
`;

export default StyledWrapper;

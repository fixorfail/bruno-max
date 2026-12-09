import styled from 'styled-components';
import FlowDialogScope from '../FlowDialogScope';

const StyledWrapper = styled(FlowDialogScope)`
  .flow-spec-list {
    max-height: 12rem;
    overflow-y: auto;
    border: 1px solid var(--flow-line-strong);
    border-radius: 3px;
  }

  .flow-spec-option {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    padding: 0.25rem 0.5rem;
    cursor: pointer;

    &:hover {
      background: var(--flow-accent-wash);
    }
  }

  /* The alias, shown beside the title rather than instead of it: an author picking a spec by its
     OpenAPI title still has to type the alias in every step that uses it. */
  .flow-spec-alias {
    margin-left: auto;
    color: var(--flow-text-2);
    font-size: 0.75rem;
  }

  .flow-library-option {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    cursor: pointer;
  }

  .flow-library-hint {
    margin-top: 0.125rem;
    color: var(--flow-text-2);
    font-size: 0.75rem;
  }

  .flow-spec-empty {
    padding: 0.5rem;
    color: var(--flow-text-2);
    font-size: 0.75rem;
  }

  .flow-file-extension {
    color: var(--flow-text-2);
    font-size: 0.75rem;
  }
`;

export default StyledWrapper;

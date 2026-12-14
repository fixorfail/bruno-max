import React from 'react';
import { IconChevronDown, IconChevronUp, IconSearch, IconX } from '@tabler/icons';
import StyledWrapper from './StyledWrapper';

/**
 * 002 §5.2's find box. Closed it is one control over the top left of the drawing; open it is a
 * field, how many steps the query names and which of them is selected, and the way to the next.
 *
 * It holds no state of its own: the graph owns the query, because the query is also what dims the
 * steps it does not name.
 */
const StepSearch = ({ query, matches, position, onOpen, onQueryChange, onStep, onClose }) => {
  if (query === null) {
    return (
      <StyledWrapper>
        <button type="button" className="flow-search-open" onClick={onOpen} aria-label="Find a step" title="Find a step" data-testid="flow-search-open">
          <IconSearch size={14} strokeWidth={1.5} />
        </button>
      </StyledWrapper>
    );
  }

  return (
    <StyledWrapper className="is-open" role="search">
      <IconSearch size={14} strokeWidth={1.5} />
      <input
        type="text"
        autoFocus
        spellCheck={false}
        value={query}
        placeholder="Find a step"
        aria-label="Find a step"
        onChange={(event) => onQueryChange(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === 'Enter') {
            event.preventDefault();
            onStep(event.shiftKey ? -1 : 1);
          }
          if (event.key === 'Escape') {
            event.preventDefault();
            event.stopPropagation();
            onClose();
          }
        }}
        data-testid="flow-search-input"
      />
      {query.trim() ? (
        <span className="flow-search-count" data-testid="flow-search-count">
          {matches.length ? `${position >= 0 ? position + 1 : '–'} / ${matches.length}` : 'No steps'}
        </span>
      ) : null}
      <button type="button" onClick={() => onStep(-1)} disabled={!matches.length} aria-label="Previous match" data-testid="flow-search-previous">
        <IconChevronUp size={14} strokeWidth={1.5} />
      </button>
      <button type="button" onClick={() => onStep(1)} disabled={!matches.length} aria-label="Next match" data-testid="flow-search-next">
        <IconChevronDown size={14} strokeWidth={1.5} />
      </button>
      <button type="button" onClick={onClose} aria-label="Close the find box" data-testid="flow-search-close">
        <IconX size={14} strokeWidth={1.5} />
      </button>
    </StyledWrapper>
  );
};

export default StepSearch;

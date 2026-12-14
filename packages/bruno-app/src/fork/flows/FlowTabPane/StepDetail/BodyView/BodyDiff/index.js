import React, { useMemo } from 'react';
import { diffBodies } from '../compare';
import StyledWrapper from './StyledWrapper';

/**
 * 002 §9 — the request body against the response body, line by line. What a step sent and what it
 * got back are the two things the wide view already holds side by side; this is the reading of them
 * that says where they part.
 */

const MARKS = { request: '−', response: '+', both: '' };

const BodyDiff = ({ request, response, wrap }) => {
  const rows = useMemo(() => diffBodies(request, response), [request, response]);
  const differs = rows.some((row) => row.side !== 'both');

  return (
    <StyledWrapper data-testid="flow-body-view-diff">
      <div className="body-diff-legend">
        <span className="is-request">− only in the request</span>
        <span className="is-response">+ only in the response</span>
      </div>
      {differs ? (
        <pre className="body-diff-lines">
          {rows.map((row, index) => (
            <div
              key={index}
              className={`body-diff-line body-diff-${row.side}${wrap ? ' is-wrapped' : ''}`}
              data-side={row.side}
            >
              <span className="body-diff-mark">{MARKS[row.side]}</span>
              <span className="body-diff-text">{row.text}</span>
            </div>
          ))}
        </pre>
      ) : (
        <div className="body-diff-same" data-testid="flow-body-view-diff-same">
          The two bodies are the same.
        </div>
      )}
    </StyledWrapper>
  );
};

export default BodyDiff;

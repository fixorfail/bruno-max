import React from 'react';
import StyledWrapper from './StyledWrapper';

/**
 * 005 §5.1: a flow with no steps has no edge to put a `+` on, so what it needs is drawn alone where
 * the first step will be — as HTML rather than a mark in an empty SVG, which has no size to centre
 * anything in.
 *
 * It names the three things that make a flow, in the order they are done, and each is the control
 * that does it. Adding a request is what the canvas is for, but its picker offers the operations of
 * the APIs the flow binds; on a flow that binds none, the control that has to come first is on the
 * legend, which an empty canvas does not otherwise point at.
 */
const EmptyFlow = ({ hasApi, onAddApi, onInsertStep }) => (
  <StyledWrapper data-testid="flow-empty">
    <h3>Start this flow</h3>
    <ol>
      <li data-done={hasApi || undefined}>
        <span className="flow-empty-step">Bind the API it calls</span>
        <button type="button" onClick={onAddApi} data-testid="flow-empty-add-api">
          {hasApi ? 'Bind another' : '+ Bind an API'}
        </button>
      </li>
      <li>
        <span className="flow-empty-step">Add its first request</span>
        <button type="button" className={hasApi ? 'primary' : ''} onClick={onInsertStep} data-testid="flow-insert-first">
          + Add the first request
        </button>
      </li>
      <li>
        <span className="flow-empty-step">Run it, and read each step&apos;s request and response here</span>
      </li>
    </ol>
  </StyledWrapper>
);

export default EmptyFlow;

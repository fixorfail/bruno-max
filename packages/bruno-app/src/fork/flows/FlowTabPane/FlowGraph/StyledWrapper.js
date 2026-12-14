import styled, { keyframes } from 'styled-components';

/**
 * One lap of the halo (§8.2). The offset covers the outline's whole length — the component measures
 * it onto `--halo-outline` — so the dash arrives back where it started and the loop has no seam.
 */
const haloSpin = keyframes`
  to {
    stroke-dashoffset: calc(var(--halo-outline) * -1);
  }
`;

/**
 * §5.3's edge treatments are the load-bearing part of this stylesheet: an implicit sequence edge is
 * muted where a declared one is not, and a data edge is dashed. Drawing them identically would hide
 * the one thing about 001 §9.1 that surprises authors.
 */
const edgeFlow = keyframes`
  to {
    stroke-dashoffset: -10;
  }
`;

const StyledWrapper = styled.div`
  /* The box the graph area occupies. It scrolls *inside* — the .flow-graph-viewport below — so that the
     legend can be positioned against this one and stay put while the drawing moves under it. */
  position: relative;
  flex: 1;
  min-height: 0;
  /* The inspector sits beside the graph and keeps its width, so the graph is the one that gives way. */
  min-width: 0;
  display: flex;

  /* The graph takes the room the tab has left and scrolls inside it, on both axes — §5.2 runs the
     ranks rightward, so a long flow is wide rather than tall. Sizing this box to the SVG instead
     pushes the step detail (§9) past the tab's hidden overflow, where it is clipped rather than
     scrolled to; the zero min-height is what lets this box shrink at all.

     The SVG itself is deliberately left at its own width. It carries explicit width and height, so
     capping it would scale a twelve-step flow down to unreadable instead of letting this box
     scroll to it. */
  /* Over the drawing, at its top: the state a key started has to be readable where the keys go. */
  .flow-connect-hint {
    position: absolute;
    top: 0.75rem;
    left: 50%;
    z-index: 2;
    transform: translateX(-50%);
    padding: 0.375rem 0.875rem;
    border: 1px solid var(--flow-accent);
    border-radius: 999px;
    background: var(--flow-panel);
    color: var(--flow-text);
    font-size: 0.75rem;
    white-space: nowrap;
    box-shadow: var(--flow-shadow);
  }

  .flow-graph-viewport {
    flex: 1;
    min-height: 0;
    min-width: 0;
    overflow: auto;
    /* The top is deeper than the sides: the legend floats there, and rank 0 starts below it instead
       of under it. */
    padding: 3rem 1rem 1rem;
    /* The dots move with the drawing, so a scroll reads as the canvas moving under the pointer. */
    background-color: var(--flow-canvas);
    background-image: radial-gradient(var(--flow-dot) 1px, transparent 1.5px);
    background-size: 22px 22px;
    background-attachment: local;
    outline: none;

    /* §5.2: the whole box holds the gesture's cursor, and a drag across a label is not a selection. */
    &.is-panning {
      cursor: grabbing;
      user-select: none;
    }

    /* Only for the keyboard: a ring on every click of the canvas would frame the drawing each time
       a step was selected. */
    &:focus-visible {
      box-shadow: inset 0 0 0 2px var(--flow-accent-wash);
    }
  }

  .edge path {
    fill: none;
    stroke: var(--flow-edge);
    stroke-width: 1.5;
  }

  /* The arrowhead is one shared marker, so it keeps the neutral edge colour on every edge. */
  .flow-graph marker path {
    fill: var(--flow-edge);
  }

  /* An edge into a step that is executing: the dashes travel toward the step. */
  .edge-flowing path {
    stroke: var(--flow-warn);
    stroke-dasharray: 5 5;
    animation: ${edgeFlow} 0.7s linear infinite;
  }

  @media (prefers-reduced-motion: reduce) {
    .edge-flowing path {
      animation: none;
    }
  }

  .edge-sequence path {
    opacity: 0.45;
  }

  .edge-data path {
    stroke-dasharray: 4 3;
  }

  .edge-undeclared path {
    stroke: var(--flow-caution);
  }

  .edge-slot path {
    stroke-dasharray: 2 3;
  }

  /* Outlined in the canvas colour and filled over it, so a label that an edge passes behind is cut
     out of the line instead of struck through by it. */
  .edge-label {
    fill: var(--flow-text-2);
    font-family: var(--flow-mono);
    font-size: 9.5px;
    stroke: var(--flow-canvas);
    stroke-width: 3.5px;
    stroke-linejoin: round;
    paint-order: stroke;
  }

  /* The value that never arrived (§5.3). The mark is on the label rather than on the stroke because
     the label is what names the missing value and is the target the hover explanation hangs off. */
  .edge-unproduced .edge-label,
  .edge-label-unproduced {
    fill: var(--flow-danger);
  }

  /* A whole name, drawn over the boxes it is too wide to fit between: the outline is what keeps it
     legible where it crosses one. */
  .edge-labels-full {
    pointer-events: none;
  }

  .edge-label-full {
    fill: var(--flow-text);
    stroke-width: 5px;
  }

  /**
   * §5.3's focus. Everything that does not touch the step under the pointer — or the step §9's pane
   * is reading — recedes rather than disappearing: a drawing that hid the rest would stop saying how
   * much else is going on, and the question being asked is *which of these lines is mine*.
   *
   * A line fades further than a box, because a box that faded as far would take the step's name with
   * it and the reader would lose where they are on the drawing.
   */
  .edge,
  .node,
  .slot,
  .slot-label {
    transition: opacity 0.3s var(--flow-ease);
  }

  .edge.dimmed {
    opacity: 0.12;
  }

  .node.dimmed,
  .slot.dimmed,
  .slot-label.dimmed {
    opacity: 0.3;
  }

  .node {
    cursor: pointer;
  }

  /* 005 §5's controls, drawn over the edges and the selected box. Purple for §5.1's reason — every
     other hue on the graph already means an outcome — and filled, so they read as controls on the
     drawing rather than as marks in it. */
  .flow-insert,
  .flow-delete {
    cursor: pointer;

    circle {
      fill: var(--flow-accent-solid);
      stroke: var(--flow-accent-wash);
      stroke-width: 4;
      paint-order: stroke;
    }

    .flow-glyph {
      fill: none;
      stroke: var(--flow-on-accent);
      stroke-width: 1.75;
      stroke-linecap: round;
      pointer-events: none;
    }

    &:hover circle,
    &:focus-visible circle {
      fill: var(--flow-accent);
    }

    &:focus {
      outline: none;
    }
  }

  /* §5.4's ports: quiet until a connector is being dragged, when the in-port that would take it
     lights up. Small on purpose — they sit on the box's edge, where the node's own click lives. */
  .flow-port {
    fill: var(--flow-raised);
    stroke: var(--flow-text-2);
    stroke-width: 1;
    opacity: 0.6;
  }

  .flow-port-out {
    cursor: crosshair;
  }

  .flow-port:hover,
  .flow-port.is-target {
    opacity: 1;
    stroke: var(--flow-accent);
    stroke-width: 2;
  }

  .flow-connector-preview {
    stroke: var(--flow-accent);
    stroke-width: 1.5;
    stroke-dasharray: 4 3;
    pointer-events: none;
  }

  .flow-edge-remove {
    cursor: pointer;

    circle {
      fill: var(--flow-raised);
      stroke: var(--flow-text-2);
      stroke-width: 1;
    }

    .flow-glyph {
      fill: none;
      stroke: var(--flow-text-2);
      stroke-width: 1.25;
      stroke-linecap: round;
      pointer-events: none;
    }

    &:hover circle,
    &:focus-visible circle {
      stroke: var(--flow-danger);
    }

    &:hover .flow-glyph,
    &:focus-visible .flow-glyph {
      stroke: var(--flow-danger);
    }

    &:focus {
      outline: none;
    }
  }

  .flow-delete circle {
    fill: var(--flow-raised);
    stroke: var(--flow-danger);
    stroke-width: 1.5;
  }

  .flow-delete .flow-glyph {
    stroke: var(--flow-danger);
  }

  .flow-delete:hover .flow-glyph,
  .flow-delete:focus-visible .flow-glyph {
    stroke: var(--flow-on-accent);
  }

  .flow-delete:hover circle,
  .flow-delete:focus-visible circle {
    fill: var(--flow-danger);
  }

  /*
   * 005 §5.1: a \`+\` between two steps shows only while the pointer is in the gap, or while the \`+\`
   * has keyboard focus. Opacity rather than visibility, so the control keeps its place and can still
   * take focus and a click. The hover area has no fill, and \`pointer-events: all\` is what lets it
   * take the pointer anyway.
   */
  .flow-insert-hover {
    fill: transparent;
    pointer-events: all;
  }

  .flow-insert-between .flow-insert {
    opacity: 0;
    transition: opacity 0.3s var(--flow-ease);
  }

  .flow-insert-between:hover .flow-insert,
  .flow-insert-between .flow-insert:focus-visible {
    opacity: 1;
  }

  /* 002 §5.6's side panels — the inputs to the left of the drawing and the exports to its right, in
     the same box the steps are drawn in so they read as part of the drawing rather than as control
     strips that happen to sit beside it. One set of rules for both: they are the same panel at
     opposite ends, and two copies of this would drift on the first change made to either. */
  .flow-panel .panel-box {
    fill: var(--flow-raised);
    stroke: var(--flow-line-strong);
    stroke-width: 1;
    filter: var(--flow-node-shadow);
  }

  /* 005 §6.8: a panel that opens a settings tab shows that it is a control. */
  .flow-panel[data-editable='true'] {
    cursor: pointer;

    &:hover .panel-box {
      stroke: var(--flow-accent);
    }
  }

  .panel-body {
    padding: 0.5rem 0.625rem;
    font-size: 0.6875rem;
    color: var(--flow-text-2);
  }

  .panel-title {
    font-weight: 600;
    color: var(--flow-text);
    margin-bottom: 0.25rem;
  }

  .panel-section-label {
    text-transform: uppercase;
    letter-spacing: 0.09em;
    font-size: 0.5625rem;
    font-weight: 500;
    color: var(--flow-text-3);
    margin-top: 0.25rem;
  }

  .panel-row {
    display: flex;
    flex-direction: column;
    gap: 0.0625rem;
    padding: 0.1875rem 0;
  }

  .panel-name {
    color: var(--flow-text);
  }

  .panel-required {
    color: var(--flow-danger);
    margin-left: 0.125rem;
  }

  .panel-input {
    width: 100%;
    padding: 0.125rem 0.25rem;
    font-size: 0.6875rem;
    color: var(--flow-text);
    background: var(--flow-sunken);
    border: 1px solid var(--flow-line-strong);
    border-radius: 6px;

    &:focus {
      outline: none;
      border-color: var(--flow-accent);
      box-shadow: 0 0 0 3px var(--flow-accent-wash);
    }
  }

  /* A recorded value is text rather than a disabled input: a box you cannot type in still looks
     like one you should be able to, and this is a fact about a run that already happened. */
  .panel-value {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-family: var(--flow-mono);
  }

  /* An export the run has not produced yet. It is the ordinary state of the panel before and during
     a run, so it recedes rather than being marked: there is nothing wrong here, only nothing yet. */
  .panel-value.pending {
    opacity: 0.6;
  }

  .node-box {
    fill: var(--flow-raised);
    stroke: var(--flow-line-strong);
    stroke-width: 1;
    filter: var(--flow-node-shadow);
    transition: stroke 0.3s var(--flow-ease);
  }

  .node:hover .node-box {
    stroke: var(--flow-text-3);
  }

  /**
   * Purple because every other hue on this graph already means an outcome — green passed, yellow
   * running, danger and warning failed — and a strip in any of them would read as a status the step
   * does not have. Selection uses purple as a *stroke*; this is a fill, so the two do not collide.
   */
  .node-pre-strip {
    fill: var(--flow-accent);
    stroke: none;
  }

  /* The wash outside the stroke is the selection's ring. It is a second stroke painted under the
     first one, because an SVG rect takes no box-shadow. */
  .node.selected .node-box {
    stroke: var(--flow-accent);
    stroke-width: 2;
    filter: drop-shadow(0 0 0.5px var(--flow-accent)) drop-shadow(0 0 7px var(--flow-accent-wash));
  }

  .node[data-status='running'] .node-box,
  .node[data-status='retrying'] .node-box {
    stroke: var(--flow-warn);
    stroke-width: 2;
  }

  .node[data-status='success'] .node-box {
    stroke: var(--flow-ok);
  }

  .node[data-status='failed'] .node-box {
    stroke: var(--flow-danger);
  }

  .node[data-status='skipped'] .node-box,
  .node[data-status='cancelled'] .node-box {
    opacity: 0.55;
  }

  /* §8.2: a step with a request in flight. The colour property carries the glow, because a
     drop-shadow with no colour of its own is taken from it — so the ring and its bloom cannot end up
     set to two different colours. */
  .node-halo {
    fill: none;
    stroke-width: 2;
    stroke-linecap: round;
    color: var(--flow-warn);
    stroke: currentColor;
    /* Stacked rather than one wide blur: the tight pass keeps the arc itself a defined line while
       the wide one is the bloom around it. A single blur that reached as far would be a smudge. */
    filter: drop-shadow(0 0 2px currentColor) drop-shadow(0 0 6px currentColor);
    animation: ${haloSpin} 1.6s linear infinite;
  }

  /* §8.2 keeps retrying a state of its own because a poll that reads as running for a minute is
     indistinguishable from a hang. The colour change is that distinction at a glance, from across
     the graph, without reading the attempt count on the node. */
  .node[data-status='retrying'] .node-halo {
    color: var(--flow-caution);
  }

  /* The colour still says the step is in flight; only the motion goes. */
  @media (prefers-reduced-motion: reduce) {
    .node-halo {
      animation: none;
      stroke-dasharray: none;
    }
  }

  /* The box's text, in HTML through a foreignObject — SVG text does not wrap, so anything longer
     than the box used to run out of it. */
  .node-content {
    height: 100%;
    /* Containing block for the pre: strip's hover target below. */
    position: relative;
    /* The box is a click target (§5.1) and a drag across it should not start selecting its label. */
    user-select: none;
    padding: 0.25rem 0.625rem;
    display: flex;
    flex-direction: column;
    gap: 0.125rem;
    /* The last resort: whatever the content is, it stays inside the box it describes. */
    overflow: hidden;

    /* anywhere, rather than break-word: the case is a single token wider than the box — a step id
       nobody spaced, or a path with one long segment — and break-word leaves that overflowing, since
       it only breaks where there was no break opportunity at all. */
    div,
    span {
      overflow-wrap: anywhere;
      line-height: 1.25;
    }
  }

  /* The pre: strip is an SVG <path> and carries a <title>, but no pointer ever reaches it: the two
     foreignObjects tile the whole box, and HTML in a foreignObject takes the pointer across its
     entire rect whether or not anything is painted there. That is why the footer's and the node's
     own <title> elements never show either, and why the footer markers — plain HTML title
     attributes — are the one tooltip on this box that does.

     So the strip borrows the mechanism that works: an empty HTML element over the strip's column,
     carrying the title attribute. It is a hover target only — the colour underneath is still the
     path's — and it is scoped to the strip so the tooltip belongs to the strip rather than to the
     whole step. Its width is set inline from PRE_STRIP_WIDTH so the two cannot drift apart. */
  .node-pre-hit {
    position: absolute;
    left: 0;
    top: 0;
    height: 100%;
  }

  .node-id {
    color: var(--flow-text);
    font-size: 13px;
    font-weight: 600;
    letter-spacing: -0.01em;
    /* Two lines of a name, then an ellipsis: the box has three things to show and a name is allowed
       to take the room of one of them, not all of it. */
    display: -webkit-box;
    -webkit-line-clamp: 2;
    -webkit-box-orient: vertical;
    overflow: hidden;
    /* Clear of the markers and the diagnostic badge, which are drawn over this corner. */
    padding-right: 1.75rem;
  }

  /* The method keeps the colour a reader knows it by from any API client. A status owns green, amber
     and red on the box's border; the method is a word in the text, so the two do not collide. */
  .node-method {
    font-weight: 600;
    color: var(--flow-text-2);

    &[data-method='GET'],
    &[data-method='HEAD'] {
      color: var(--flow-ok);
    }

    &[data-method='POST'] {
      color: var(--flow-warn);
    }

    &[data-method='PUT'],
    &[data-method='PATCH'] {
      color: var(--flow-info);
    }

    &[data-method='DELETE'] {
      color: var(--flow-danger);
    }
  }

  .node-operation {
    color: var(--flow-text-3);
    font-family: var(--flow-mono);
    font-size: 10px;
    display: -webkit-box;
    -webkit-line-clamp: 2;
    -webkit-box-orient: vertical;
    overflow: hidden;
  }

  /* The run's word about this step sits on the last line, with a poll's attempt count beside it. */
  .node-status-row {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: 0.375rem;
    margin-top: auto;
    font-size: 10px;
    font-weight: 500;
    color: var(--flow-text-2);
  }

  .node[data-status='success'] .node-status {
    color: var(--flow-ok);
  }

  .node[data-status='failed'] .node-status {
    color: var(--flow-danger);
  }

  .node[data-status='running'] .node-status {
    color: var(--flow-warn);
  }

  .node[data-status='retrying'] .node-status {
    color: var(--flow-caution);
  }

  .node-attempts {
    flex: none;
  }

  /* §5.1's footer bar. The tint carries the binding's colour, and only the tint does: the colour
     identifies a service and does not have to be the loudest thing on the box. Untinted, the bar is
     still a bar — the markers have a place of their own whether or not the flow binds more than one
     API. */
  .node-footer {
    fill: var(--flow-line-strong);
    fill-opacity: 0.28;
  }

  /* A tinted band rather than a solid one, and the band alone — the divider above it stays neutral.
     One quiet statement per box reads as a distinction; the same colour twice per box, across a
     graph of eighteen of them, reads as decoration. */
  .node-footer[data-api] {
    fill-opacity: 0.22;
  }

  .node-footer-edge {
    stroke: var(--flow-line-strong);
    stroke-width: 1;
    opacity: 0.7;
  }

  /* The footer's markers, from the right. A gap rather than a pitch: a retry count and a when are wider
     than any fixed step, and a fixed one put them on top of each other on exactly the steps carrying
     the most to say. Nothing wraps — a marker with no room is clipped by the bar rather than pushed
     onto a line the box does not have. */
  .node-markers {
    height: 100%;
    display: flex;
    align-items: center;
    justify-content: flex-end;
    gap: 0.375rem;
    padding: 0 0.625rem;
    overflow: hidden;
    user-select: none;
  }

  /* Bold, because 10px muted glyphs on a tinted band are the smallest thing on the box and the
     tint takes contrast away from them. Weight rather than size: the bar's height is what keeps the
     step's own three lines their room. */
  .node-marker {
    color: var(--flow-text-2);
    font-family: var(--flow-mono);
    font-size: 9.5px;
    font-weight: 600;
    line-height: 1;
    white-space: nowrap;
  }

  .node-badge.error {
    fill: var(--flow-danger);
  }

  .node-badge.warning {
    fill: var(--flow-caution);
  }

  .slot rect {
    fill: none;
    stroke: var(--flow-text-2);
    stroke-dasharray: 3 2;
  }

  .slot text {
    fill: var(--flow-text-2);
    font-size: 14px;
  }

  /* The lane is a row of identical squares, and the glyph alone was readable only while there was
     one of them. §9.1's slots are told apart by name or not at all. */
  .slot-label {
    fill: var(--flow-text-2);
    font-size: 10px;
  }

  /* §5.4: where an expanded sub-flow is. A wash rather than a fill — the boxes standing on it keep
     their own background, and the band has to read as ground behind a dozen of them without
     competing with any. The boundary is drawn as well as the tint, because a wash alone disappears
     against a busy stretch of graph. */
  .subflow-band {
    fill-opacity: 0.07;
    stroke-opacity: 0.35;
    stroke-width: 1;
  }

  /* A container past the palette takes no colour of its own and still needs its boundary. */
  .subflow-band.uncoloured {
    fill: var(--flow-text-2);
    stroke: var(--flow-text-2);
  }

  /* Outside the box, so the border underneath goes on carrying the step's outcome (§8.2). */
  .subflow-ring {
    fill: none;
    stroke-width: 2;
    stroke-opacity: 0.85;
  }

  /* §5.5: the divider between one stage and the next. Dashed and faint — it is the only line on this
     drawing that is not a relationship between two steps, and a solid rule at edge strength would be
     read as one. */
  .stage-rule {
    stroke: var(--flow-text-2);
    stroke-width: 1;
    stroke-dasharray: 3 5;
    stroke-opacity: 0.4;
  }

  /* The name of the region to its right, in the strip above the drawing. Tracked out and upper-case
     so it reads as a heading over the graph rather than as one more label on it. */
  .stage-label {
    fill: var(--flow-text-3);
    font-size: 10px;
    font-weight: 500;
    letter-spacing: 0.09em;
    text-transform: uppercase;
  }

  /* Italic, because it is the view telling the reader what it can do rather than anything the flow
     says — every other word on this drawing comes out of the file or the run. */
  .node-hint {
    fill: var(--flow-text-2);
    font-size: 10px;
    font-style: italic;
  }
`;

export default StyledWrapper;

import React from 'react';
import { IconArrowsMaximize, IconMinus, IconPlus } from '@tabler/icons';
import StyledWrapper from './StyledWrapper';

const MINIMAP_WIDTH = 168;
const MINIMAP_MAX_HEIGHT = 96;

/**
 * 002 §5.2's view controls: the scale, and a map of the whole drawing with the part on screen
 * marked on it.
 *
 * The map is only there while the drawing overflows its box. A flow that fits has nothing off
 * screen to find, and a map of it would cover the corner of the canvas to say so.
 *
 * `viewBox` is the drawing's own — the map is the same picture at a smaller size, so a step is
 * where it is on the canvas and `box`, measured from the drawing's top-left corner, needs only the
 * viewBox's origin added to land on it.
 */
const ViewControls = ({ zoom, box, viewBox, nodes, selectedStep, onZoomIn, onZoomOut, onReset, onFit, onCenter }) => {
  const mapHeight = Math.min(MINIMAP_MAX_HEIGHT, (MINIMAP_WIDTH * viewBox.height) / viewBox.width);

  const centerOnPointer = (event) => {
    const matrix = event.currentTarget.getScreenCTM?.();
    if (!matrix) {
      return;
    }
    const point = new DOMPoint(event.clientX, event.clientY).matrixTransform(matrix.inverse());
    onCenter({ x: point.x - viewBox.x, y: point.y - viewBox.y });
  };

  return (
    <StyledWrapper data-testid="flow-graph-view-controls">
      {box.overflows && viewBox.width > 0 ? (
        <svg
          className="flow-minimap"
          viewBox={`${viewBox.x} ${viewBox.y} ${viewBox.width} ${viewBox.height}`}
          width={MINIMAP_WIDTH}
          height={mapHeight}
          role="img"
          aria-label="Map of the flow"
          data-testid="flow-minimap"
          onPointerDown={(event) => {
            event.currentTarget.setPointerCapture?.(event.pointerId);
            centerOnPointer(event);
          }}
          onPointerMove={(event) => {
            if (event.buttons === 1) centerOnPointer(event);
          }}
        >
          {nodes.map((node) => (
            <rect
              key={node.id}
              className="flow-minimap-node"
              data-selected={node.id === selectedStep || undefined}
              x={node.x}
              y={node.y}
              width={node.width}
              height={node.height}
              rx="8"
            />
          ))}
          <rect
            className="flow-minimap-window"
            data-testid="flow-minimap-window"
            x={viewBox.x + box.left}
            y={viewBox.y + box.top}
            width={box.width}
            height={box.height}
            rx="6"
          />
        </svg>
      ) : null}

      <div className="flow-zoom" role="group" aria-label="Zoom">
        <button type="button" onClick={onZoomOut} aria-label="Zoom out" title="Zoom out (−)" data-testid="flow-zoom-out">
          <IconMinus size={14} strokeWidth={1.5} />
        </button>
        <button
          type="button"
          className="flow-zoom-level"
          onClick={onReset}
          aria-label="Reset zoom to 100%"
          title="Reset to 100% (0)"
          data-testid="flow-zoom-level"
        >
          {`${Math.round(zoom * 100)}%`}
        </button>
        <button type="button" onClick={onZoomIn} aria-label="Zoom in" title="Zoom in (+)" data-testid="flow-zoom-in">
          <IconPlus size={14} strokeWidth={1.5} />
        </button>
        <button type="button" onClick={onFit} aria-label="Fit the flow to the view" title="Fit to view (1)" data-testid="flow-zoom-fit">
          <IconArrowsMaximize size={14} strokeWidth={1.5} />
        </button>
      </div>
    </StyledWrapper>
  );
};

export default ViewControls;

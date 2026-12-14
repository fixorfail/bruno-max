import { useCallback, useRef, useState } from 'react';

/**
 * 002 §5.2 — dragging the canvas to pan it.
 *
 * A press on empty canvas already means *clear the selection* (005 §6.8), so the two are told apart
 * by distance: a press that travels less than `DRAG_THRESHOLD` before release is a click, and one
 * that travels further is a drag and is **not** also a click. The threshold is in screen pixels and
 * not in the drawing's units — it is about the hand, which does not change with the scale.
 */
export const DRAG_THRESHOLD = 4;

export const isDrag = (from, to) => Math.hypot(to.x - from.x, to.y - from.y) >= DRAG_THRESHOLD;

/**
 * `onMouseDown` goes on the drawing; `isBackground` says whether a press landed on empty canvas,
 * which is the caller's rule and the same one its click uses. `endedDrag` answers once for the click
 * that follows a drag's release, which the browser still delivers.
 *
 * The move and release listeners are on the window for the length of one gesture, so a drag that
 * leaves the box keeps panning and a release outside it still ends it.
 */
export const useCanvasPan = ({ containerRef, isBackground }) => {
  const [panning, setPanning] = useState(false);
  const dragged = useRef(false);

  const onMouseDown = useCallback(
    (event) => {
      const container = containerRef.current;
      if (event.button !== 0 || !container || !isBackground(event)) {
        return;
      }

      const start = { x: event.clientX, y: event.clientY, scrollLeft: container.scrollLeft, scrollTop: container.scrollTop };
      dragged.current = false;

      const onMove = (move) => {
        if (!dragged.current && !isDrag(start, { x: move.clientX, y: move.clientY })) {
          return;
        }
        if (!dragged.current) {
          dragged.current = true;
          setPanning(true);
        }
        container.scrollLeft = start.scrollLeft - (move.clientX - start.x);
        container.scrollTop = start.scrollTop - (move.clientY - start.y);
      };

      const onUp = () => {
        window.removeEventListener('mousemove', onMove);
        window.removeEventListener('mouseup', onUp);
        setPanning(false);
      };

      window.addEventListener('mousemove', onMove);
      window.addEventListener('mouseup', onUp);
    },
    [containerRef, isBackground]
  );

  const endedDrag = useCallback(() => {
    const was = dragged.current;
    dragged.current = false;
    return was;
  }, []);

  return { panning, onMouseDown, endedDrag };
};

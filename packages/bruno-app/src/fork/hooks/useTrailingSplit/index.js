import { useCallback, useEffect, useRef, useState } from 'react';

/**
 * Drag-to-resize for a split whose **trailing** pane owns the size: the bottom pane of a vertical
 * split, or the right pane of a horizontal one.
 *
 * Upstream's `useDragResize` does the same job for a split whose left pane owns the size, and has the
 * same controlled shape: the caller owns the persisted value and passes it in, the hook owns the
 * transient drag state and the clamping. Reading one should teach you the other.
 *
 * **It is a near-duplicate on purpose.** Widening `hooks/useDragResize` to take an axis and an owner
 * is the better call in a repository that owns its own code; here it would put fork behavior in an
 * upstream file and be re-merged forever (`.claude/rules/architecture.md`). The duplication is a few
 * dozen lines that never conflict, against an upstream edit that conflicts at every merge.
 *
 * `containerRef` is the element the split divides, so `minLeading` is the room reserved for
 * everything before the handle and `minTrailing` the room reserved for the pane being dragged.
 */
const extentOf = (rect, axis) => (rect ? (axis === 'horizontal' ? rect.width : rect.height) : 0);

export function useTrailingSplit({ axis = 'vertical', containerRef, size, onSizeChange, minLeading, minTrailing }) {
  // Mirrors the live size so mouseup can read the final value without taking `dragSize` as a
  // dep, which would re-create the handler on every mousemove and re-run the attach effect.
  const dragSizeRef = useRef(null);
  const [dragging, setDragging] = useState(false);
  const [dragSize, setDragSize] = useState(null);

  const clamp = useCallback(
    (value) => {
      const extent = extentOf(containerRef.current?.getBoundingClientRect(), axis);
      if (!extent) return value;
      return Math.max(minTrailing, Math.min(value, extent - minLeading));
    },
    [containerRef, axis, minLeading, minTrailing]
  );

  const handleMouseMove = useCallback(
    (event) => {
      const rect = containerRef.current?.getBoundingClientRect();
      if (!rect) return;
      event.preventDefault();
      // The trailing pane owns the size, so the size is the distance from the cursor to the far edge.
      const clamped = clamp(axis === 'horizontal' ? rect.right - event.clientX : rect.bottom - event.clientY);
      dragSizeRef.current = clamped;
      setDragSize(clamped);
    },
    [containerRef, axis, clamp]
  );

  const handleMouseUp = useCallback(
    (event) => {
      event.preventDefault();
      const finalSize = dragSizeRef.current;
      dragSizeRef.current = null;
      setDragging(false);
      setDragSize(null);
      if (finalSize != null && onSizeChange) {
        onSizeChange(finalSize);
      }
    },
    [onSizeChange]
  );

  const onMouseDown = useCallback(
    (event) => {
      event.preventDefault();
      const extent = extentOf(containerRef.current?.getBoundingClientRect(), axis);
      const seed = size != null ? size : extent ? extent / 2 : null;
      const seedClamped = seed != null ? clamp(seed) : null;
      dragSizeRef.current = seedClamped;
      setDragSize(seedClamped);
      setDragging(true);
    },
    [containerRef, axis, size, clamp]
  );

  /** Double-click clears the explicit size, handing the pane back to its stylesheet. */
  const onDoubleClick = useCallback(
    (event) => {
      event.preventDefault();
      if (onSizeChange) onSizeChange(null);
    },
    [onSizeChange]
  );

  useEffect(() => {
    if (!dragging) return undefined;
    // On the document rather than the handle: a fast drag outruns a 4px target and would otherwise
    // drop out of the gesture.
    document.addEventListener('mousemove', handleMouseMove);
    document.addEventListener('mouseup', handleMouseUp);
    return () => {
      document.removeEventListener('mousemove', handleMouseMove);
      document.removeEventListener('mouseup', handleMouseUp);
    };
  }, [dragging, handleMouseMove, handleMouseUp]);

  // Re-clamp a persisted size when the container shrinks — a pane sized in a large window must not
  // survive into a small one at a size that leaves the graph nothing. The ref keeps the observer
  // from being torn down on every size change.
  const sizeRef = useRef(size);
  sizeRef.current = size;
  const hasSize = size != null;
  useEffect(() => {
    if (!hasSize || !containerRef.current) return undefined;
    const observer = new ResizeObserver(() => {
      const clamped = clamp(sizeRef.current);
      if (clamped !== sizeRef.current && onSizeChange) {
        onSizeChange(clamped);
      }
    });
    observer.observe(containerRef.current);
    return () => observer.disconnect();
  }, [hasSize, clamp, onSizeChange, containerRef]);

  return { dragging, dragSize, dragbarProps: { onMouseDown, onDoubleClick } };
}

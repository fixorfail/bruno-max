import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';

/**
 * 002 §5.2 — the graph is drawn at its own size and scrolls inside its box. Zoom changes that size
 * and nothing else: the drawing is one SVG with a viewBox, so drawing it larger or smaller is a
 * matter of its `width` and `height`, and the box it scrolls in is still the pan. Everything that
 * reads the drawing off the screen — `follow.js`, the edit layer's pointer mapping — measures
 * rendered boxes, so it follows the scale without knowing there is one.
 *
 * **The default is 100%, and *fit* never goes past it.** §5.2 refuses to scale a flow down to fit
 * because a twelve-step flow scaled to the tab is unreadable; that holds for the view a flow opens
 * in. Fitting is something the reader asks for, to see the shape of the whole, and a flow smaller
 * than its box is left at its own size rather than blown up to fill it.
 */

export const ZOOM_MIN = 0.25;
export const ZOOM_MAX = 2;
export const ZOOM_DEFAULT = 1;

/** The stops the controls step through; the wheel moves between them continuously. */
const ZOOM_STOPS = [0.25, 0.33, 0.5, 0.67, 0.75, 0.9, 1, 1.25, 1.5, 2];

/** How much one wheel notch changes the scale, as an exponent, so in and out are symmetric. */
const WHEEL_SENSITIVITY = 0.0015;

export const clampZoom = (zoom) => Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, zoom));

/** The next stop above or below — from wherever the wheel left the scale, not from the nearest stop. */
export const stepZoom = (zoom, direction) => {
  if (direction > 0) {
    return ZOOM_STOPS.find((stop) => stop > zoom + 0.001) || ZOOM_MAX;
  }
  return [...ZOOM_STOPS].reverse().find((stop) => stop < zoom - 0.001) || ZOOM_MIN;
};

/**
 * The scale at which the whole drawing is inside its box. `content` is the drawing at 100% and
 * `viewport` the room it has, with the box's own padding already taken out.
 */
export const fitZoom = (content, viewport) => {
  if (!content.width || !content.height || !viewport.width || !viewport.height) {
    return ZOOM_DEFAULT;
  }
  return clampZoom(Math.min(ZOOM_DEFAULT, viewport.width / content.width, viewport.height / content.height));
};

/**
 * Where to scroll so the point of the drawing under `anchor` is still under it at the new scale.
 * One axis: `scroll` is the box's scroll offset, `inset` the padding before the drawing starts, and
 * `anchor` a distance from the box's own edge.
 */
export const anchoredScroll = ({ scroll, anchor, inset, from, to }) => ((scroll + anchor - inset) / from) * to + inset - anchor;

/** The part of the drawing the box is showing, in the drawing's own units at 100%. */
const EMPTY_BOX = { left: 0, top: 0, width: 0, height: 0, overflows: false };

const measure = (container, zoom) => {
  const drawing = container.firstElementChild;
  if (!drawing) {
    return EMPTY_BOX;
  }
  const view = container.getBoundingClientRect();
  const box = drawing.getBoundingClientRect();
  return {
    // The drawing's own offset is what takes the padding out, whatever the stylesheet sets it to.
    left: (view.left - box.left) / zoom,
    top: (view.top - box.top) / zoom,
    width: container.clientWidth / zoom,
    height: container.clientHeight / zoom,
    overflows: container.scrollWidth > container.clientWidth + 1 || container.scrollHeight > container.clientHeight + 1
  };
};

const sameBox = (a, b) =>
  a.overflows === b.overflows
  && ['left', 'top', 'width', 'height'].every((key) => Math.abs(a[key] - b[key]) < 0.5);

/**
 * The graph's scale, and the window onto the drawing that the minimap draws.
 *
 * `containerRef` is the scrolling box and `content` the drawing's size at 100%. The scale is the
 * tab's and is not persisted: a flow opens at the size §5.2 promises, and a scale carried over from
 * a larger flow would open a small one as a thumbnail.
 */
export const useGraphZoom = ({ containerRef, content }) => {
  const [zoom, setZoom] = useState(ZOOM_DEFAULT);
  const [box, setBox] = useState(EMPTY_BOX);
  // What the next scale change holds still: the point of the box the gesture was made at.
  const anchor = useRef(null);
  const zoomRef = useRef(zoom);

  const sync = useCallback(() => {
    const container = containerRef.current;
    if (!container) {
      return;
    }
    const next = measure(container, zoomRef.current);
    setBox((previous) => (sameBox(previous, next) ? previous : next));
  }, [containerRef]);

  const zoomTo = useCallback(
    (next, point) => {
      const container = containerRef.current;
      const from = zoomRef.current;
      const to = clampZoom(typeof next === 'function' ? next(from) : next);
      if (to === from) {
        return;
      }
      if (container) {
        const drawing = container.firstElementChild;
        const view = container.getBoundingClientRect();
        const drawn = drawing ? drawing.getBoundingClientRect() : view;
        anchor.current = {
          from,
          x: point ? point.x - view.left : container.clientWidth / 2,
          y: point ? point.y - view.top : container.clientHeight / 2,
          insetX: drawn.left - view.left + container.scrollLeft,
          insetY: drawn.top - view.top + container.scrollTop,
          scrollLeft: container.scrollLeft,
          scrollTop: container.scrollTop
        };
      }
      zoomRef.current = to;
      setZoom(to);
    },
    [containerRef]
  );

  // Before paint, so the drawing is never shown at the new scale and the old scroll position.
  useLayoutEffect(() => {
    const container = containerRef.current;
    const held = anchor.current;
    anchor.current = null;
    if (container && held) {
      container.scrollLeft = anchoredScroll({ scroll: held.scrollLeft, anchor: held.x, inset: held.insetX, from: held.from, to: zoom });
      container.scrollTop = anchoredScroll({ scroll: held.scrollTop, anchor: held.y, inset: held.insetY, from: held.from, to: zoom });
    }
    sync();
  }, [zoom, content.width, content.height, containerRef, sync]);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) {
      return undefined;
    }

    /**
     * Ctrl or ⌘ with the wheel, which is also what a trackpad pinch arrives as. A plain wheel stays
     * the scroll it has always been. Registered here rather than as a prop because React listens for
     * the wheel passively, and a passive listener cannot stop the page from zooming too.
     */
    const onWheel = (event) => {
      if (!event.ctrlKey && !event.metaKey) {
        return;
      }
      event.preventDefault();
      zoomTo((current) => current * Math.exp(-event.deltaY * WHEEL_SENSITIVITY), { x: event.clientX, y: event.clientY });
    };

    container.addEventListener('wheel', onWheel, { passive: false });
    container.addEventListener('scroll', sync, { passive: true });
    const observer = typeof ResizeObserver === 'function' ? new ResizeObserver(sync) : null;
    observer?.observe(container);

    return () => {
      container.removeEventListener('wheel', onWheel);
      container.removeEventListener('scroll', sync);
      observer?.disconnect();
    };
  }, [containerRef, sync, zoomTo]);

  const fit = useCallback(() => {
    const container = containerRef.current;
    if (!container) {
      return;
    }
    const drawing = container.firstElementChild;
    const view = container.getBoundingClientRect();
    const drawn = drawing ? drawing.getBoundingClientRect() : view;
    // The padding on the near sides is the drawing's offset at rest; the far sides are given the same.
    const insetX = drawn.left - view.left + container.scrollLeft;
    const insetY = drawn.top - view.top + container.scrollTop;
    zoomTo(
      fitZoom(
        { width: content.width, height: content.height },
        { width: container.clientWidth - insetX * 2, height: container.clientHeight - insetY - insetX }
      )
    );
  }, [containerRef, content.width, content.height, zoomTo]);

  /** Puts the point of the drawing, in its own units at 100%, at the middle of the box. */
  const centerOn = useCallback(
    ({ x, y }) => {
      const container = containerRef.current;
      if (!container) {
        return;
      }
      const scale = zoomRef.current;
      const drawing = container.firstElementChild;
      const view = container.getBoundingClientRect();
      const drawn = drawing ? drawing.getBoundingClientRect() : view;
      container.scrollLeft = x * scale + (drawn.left - view.left + container.scrollLeft) - container.clientWidth / 2;
      container.scrollTop = y * scale + (drawn.top - view.top + container.scrollTop) - container.clientHeight / 2;
    },
    [containerRef]
  );

  return {
    zoom,
    box,
    zoomIn: () => zoomTo((current) => stepZoom(current, 1)),
    zoomOut: () => zoomTo((current) => stepZoom(current, -1)),
    reset: () => zoomTo(ZOOM_DEFAULT),
    fit,
    centerOn
  };
};

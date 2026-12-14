import { ZOOM_MAX, ZOOM_MIN, anchoredScroll, clampZoom, fitZoom, stepZoom } from './zoom';

describe('graph zoom', () => {
  it('keeps the scale inside its limits', () => {
    expect(clampZoom(0.01)).toBe(ZOOM_MIN);
    expect(clampZoom(9)).toBe(ZOOM_MAX);
    expect(clampZoom(0.8)).toBe(0.8);
  });

  describe('stepping', () => {
    it('moves to the next stop in the direction asked', () => {
      expect(stepZoom(1, 1)).toBe(1.25);
      expect(stepZoom(1, -1)).toBe(0.9);
    });

    /** The wheel leaves the scale between stops, and a step from there must not skip one. */
    it('steps from wherever the scale is, not from the nearest stop', () => {
      expect(stepZoom(0.8, 1)).toBe(0.9);
      expect(stepZoom(0.8, -1)).toBe(0.75);
    });

    it('stops at the limits', () => {
      expect(stepZoom(ZOOM_MAX, 1)).toBe(ZOOM_MAX);
      expect(stepZoom(ZOOM_MIN, -1)).toBe(ZOOM_MIN);
    });
  });

  describe('fitting', () => {
    it('scales a drawing wider than its box down to the box', () => {
      expect(fitZoom({ width: 2000, height: 300 }, { width: 1000, height: 600 })).toBe(0.5);
    });

    it('takes the tighter of the two axes', () => {
      expect(fitZoom({ width: 1000, height: 1200 }, { width: 1000, height: 600 })).toBe(0.5);
    });

    /** 002 §5.2: a flow smaller than its box is drawn at its own size, not blown up to fill it. */
    it('never goes past 100%', () => {
      expect(fitZoom({ width: 300, height: 100 }, { width: 1000, height: 600 })).toBe(1);
    });

    it('stops at the smallest scale for a drawing too large to fit at any', () => {
      expect(fitZoom({ width: 100000, height: 300 }, { width: 1000, height: 600 })).toBe(ZOOM_MIN);
    });

    it('leaves the scale alone before anything has been measured', () => {
      expect(fitZoom({ width: 0, height: 0 }, { width: 1000, height: 600 })).toBe(1);
    });
  });

  /** The point under the pointer is the one thing a zoom must not move. */
  describe('anchoring', () => {
    const pointOfDrawing = ({ scroll, anchor, inset, zoom }) => (scroll + anchor - inset) / zoom;

    it('keeps the anchored point of the drawing under the anchor', () => {
      const before = { scroll: 400, anchor: 250, inset: 16, from: 1, to: 2 };
      const scroll = anchoredScroll(before);

      expect(pointOfDrawing({ scroll, anchor: 250, inset: 16, zoom: 2 })).toBeCloseTo(
        pointOfDrawing({ scroll: 400, anchor: 250, inset: 16, zoom: 1 })
      );
    });

    it('does not move a view whose scale did not change', () => {
      expect(anchoredScroll({ scroll: 400, anchor: 250, inset: 16, from: 1.5, to: 1.5 })).toBeCloseTo(400);
    });
  });
});

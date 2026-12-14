import React, { useRef } from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { DRAG_THRESHOLD, isDrag, useCanvasPan } from './pan';

describe('telling a drag from a click (002 §5.2)', () => {
  it('is a click until the pointer has travelled the threshold, in any direction', () => {
    expect(isDrag({ x: 10, y: 10 }, { x: 10 + DRAG_THRESHOLD - 1, y: 10 })).toBe(false);
    expect(isDrag({ x: 10, y: 10 }, { x: 10 + DRAG_THRESHOLD, y: 10 })).toBe(true);
    expect(isDrag({ x: 10, y: 10 }, { x: 7, y: 7 })).toBe(true);
  });
});

describe('dragging the canvas', () => {
  const onClear = jest.fn();

  const Canvas = () => {
    const ref = useRef(null);
    const pan = useCanvasPan({ containerRef: ref, isBackground: (event) => event.target.dataset.background === 'yes' });
    return (
      <div ref={ref} data-testid="box" data-panning={pan.panning || undefined}>
        <div
          data-testid="canvas"
          data-background="yes"
          onMouseDown={pan.onMouseDown}
          onClick={() => {
            if (!pan.endedDrag()) onClear();
          }}
        >
          <span data-testid="node">step</span>
        </div>
      </div>
    );
  };

  const setup = () => {
    onClear.mockReset();
    render(<Canvas />);
    const box = screen.getByTestId('box');
    box.scrollLeft = 100;
    box.scrollTop = 50;
    return { box, canvas: screen.getByTestId('canvas') };
  };

  it('scrolls the box against the pointer, and is not also a click', () => {
    const { box, canvas } = setup();

    fireEvent.mouseDown(canvas, { button: 0, clientX: 200, clientY: 200 });
    fireEvent.mouseMove(window, { clientX: 170, clientY: 190 });

    expect(box.scrollLeft).toBe(130);
    expect(box.scrollTop).toBe(60);
    expect(box).toHaveAttribute('data-panning', 'true');

    fireEvent.mouseUp(window);
    fireEvent.click(canvas);

    expect(box).not.toHaveAttribute('data-panning');
    expect(onClear).not.toHaveBeenCalled();
  });

  it('leaves a press that barely moved as the click it was', () => {
    const { box, canvas } = setup();

    fireEvent.mouseDown(canvas, { button: 0, clientX: 200, clientY: 200 });
    fireEvent.mouseMove(window, { clientX: 201, clientY: 201 });
    fireEvent.mouseUp(window);
    fireEvent.click(canvas);

    expect(box.scrollLeft).toBe(100);
    expect(onClear).toHaveBeenCalledTimes(1);
  });

  it('answers for one click only, so the next press on the canvas clears again', () => {
    const { canvas } = setup();

    fireEvent.mouseDown(canvas, { button: 0, clientX: 200, clientY: 200 });
    fireEvent.mouseMove(window, { clientX: 150, clientY: 200 });
    fireEvent.mouseUp(window);
    fireEvent.click(canvas);
    fireEvent.click(canvas);

    expect(onClear).toHaveBeenCalledTimes(1);
  });

  it('does not start from a step, or from another button', () => {
    const { box, canvas } = setup();

    fireEvent.mouseDown(screen.getByTestId('node'), { button: 0, clientX: 200, clientY: 200 });
    fireEvent.mouseMove(window, { clientX: 100, clientY: 100 });
    fireEvent.mouseUp(window);
    fireEvent.mouseDown(canvas, { button: 2, clientX: 200, clientY: 200 });
    fireEvent.mouseMove(window, { clientX: 100, clientY: 100 });

    expect(box.scrollLeft).toBe(100);
  });
});

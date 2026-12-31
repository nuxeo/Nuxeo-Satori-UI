import { signal } from '@angular/core';

import { NxsChartPointer } from './chart-pointer';

const key = (name: string): KeyboardEvent =>
  new KeyboardEvent('keydown', { key: name, cancelable: true });

describe('NxsChartPointer', () => {
  const count = signal(3);
  let pointer: NxsChartPointer;

  beforeEach(() => {
    count.set(3);
    pointer = new NxsChartPointer(() => count());
  });

  it('shows nothing until the pointer or the keyboard arrives', () => {
    expect(pointer.active()).toBeNull();
  });

  it('follows the pointer, and hides when it leaves', () => {
    pointer.hover(2);
    expect(pointer.active()).toBe(2);
    expect(pointer.isFromKeyboard()).toBe(false);
    pointer.leave();
    expect(pointer.active()).toBeNull();
  });

  it('shows the first mark on keyboard focus, and the one shown last on focusing again', () => {
    pointer.focus();
    expect(pointer.active()).toBe(0);
    // Focus reads the chart's own description; the mark is announced only once a key moves it.
    expect(pointer.isFromKeyboard()).toBe(false);
    pointer.keydown(key('ArrowRight'));
    pointer.blur();
    expect(pointer.active()).toBeNull();
    pointer.focus();
    expect(pointer.active()).toBe(1);
  });

  it('moves with the arrow keys, Home and End, stopping at the ends', () => {
    pointer.focus();
    for (const [name, expected] of [
      ['ArrowLeft', 0],
      ['ArrowRight', 1],
      ['ArrowDown', 2],
      ['ArrowRight', 2],
      ['ArrowUp', 1],
      ['Home', 0],
      ['End', 2],
    ] as const) {
      const event = key(name);
      pointer.keydown(event);
      expect(pointer.active()).toBe(expected);
      expect(event.defaultPrevented).toBe(true);
    }
  });

  it('leaves other keys alone, Tab included', () => {
    pointer.focus();
    const tab = key('Tab');
    pointer.keydown(tab);
    expect(tab.defaultPrevented).toBe(false);
    expect(pointer.active()).toBe(0);
  });

  it('hides on Escape until the next key, and lets Escape through when nothing shows', () => {
    pointer.focus();
    const escape = key('Escape');
    pointer.keydown(escape);
    expect(escape.defaultPrevented).toBe(true);
    expect(pointer.active()).toBeNull();
    const again = key('Escape');
    pointer.keydown(again);
    expect(again.defaultPrevented).toBe(false);
    pointer.keydown(key('ArrowRight'));
    expect(pointer.active()).toBe(1);
  });

  it('lets the pointer win while it is over a mark, and a key take over from it', () => {
    pointer.focus();
    pointer.hover(2);
    expect(pointer.active()).toBe(2);
    pointer.keydown(key('ArrowRight'));
    expect(pointer.active()).toBe(1);
    expect(pointer.isFromKeyboard()).toBe(true);
  });

  it('hides a hovered tooltip on Escape from the page, until the pointer reaches another mark', () => {
    expect(pointer.escape()).toBe(false); // nothing shows: the key is left to others
    pointer.hover(1);
    expect(pointer.escape()).toBe(true);
    expect(pointer.active()).toBeNull();
    pointer.hover(1); // the pointer still moving over the same mark
    expect(pointer.active()).toBeNull();
    pointer.hover(2);
    expect(pointer.active()).toBe(2);
    pointer.escape();
    pointer.leave();
    pointer.hover(2); // left and came back
    expect(pointer.active()).toBe(2);
  });

  /** An element whose focus, like a click's, is not `:focus-visible`. */
  const clicked = (): HTMLElement => {
    const element = document.createElement('div');
    Object.defineProperty(element, 'matches', { configurable: true, value: () => false });
    return element;
  };

  it('shows nothing on focus from a click until a key is pressed', () => {
    pointer.focus(clicked());
    expect(pointer.active()).toBeNull();
    pointer.keydown(key('ArrowRight'));
    expect(pointer.active()).toBe(1);
  });

  it('keeps the tooltip of the mark under the pointer when that mark is clicked', () => {
    pointer.hover(1);
    pointer.focus(clicked());
    expect(pointer.active()).toBe(1);
  });

  it('after a click, shows and announces nothing once the pointer leaves', () => {
    pointer.hover(0);
    pointer.focus(clicked());
    pointer.leave();
    pointer.hover(1);
    pointer.leave();
    expect(pointer.active()).toBeNull();
    expect(pointer.isFromKeyboard()).toBe(false);
  });

  it('announces a key move, and not the same mark again when the pointer passes over', () => {
    pointer.focus();
    pointer.keydown(key('ArrowRight'));
    expect(pointer.isFromKeyboard()).toBe(true);
    pointer.hover(2);
    pointer.leave();
    expect(pointer.active()).toBe(1);
    expect(pointer.isFromKeyboard()).toBe(false);
  });

  it('never points past the data when it shrinks, and ignores keys with no marks', () => {
    pointer.focus();
    pointer.keydown(key('End'));
    count.set(2);
    expect(pointer.active()).toBeNull();
    pointer.keydown(key('ArrowLeft'));
    expect(pointer.active()).toBe(0);
    count.set(0);
    const right = key('ArrowRight');
    pointer.keydown(right);
    expect(right.defaultPrevented).toBe(false);
    expect(pointer.active()).toBeNull();
  });
});

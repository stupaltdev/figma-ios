import { describe, expect, it } from 'vitest';
import { textEditingSign, type FocusState } from '../../src/keyboard';

const el = {} as HTMLElement;
const other = {} as HTMLElement;
const base: FocusState = { el, x: 0, y: 0, width: 1, height: 1, value: '', selectionStart: 0, selectionEnd: 0, cursor: 'default' };

describe('textEditingSign', () => {
  it('is null when nothing about the focused input changed', () => {
    expect(textEditingSign(base, { ...base })).toBeNull();
    expect(textEditingSign(base, { ...base, x: 1.5 })).toBeNull();
  });

  it('is null without a focused text input', () => {
    expect(textEditingSign(base, { ...base, el: null, x: 300 })).toBeNull();
  });

  it('sees focus moving to another input', () => {
    expect(textEditingSign(base, { ...base, el: other })).toMatch(/focus moved/);
    expect(textEditingSign({ ...base, el: null }, base)).toMatch(/focus moved/);
  });

  it('sees the input moving to the caret or changing size', () => {
    expect(textEditingSign(base, { ...base, x: 420, y: 300 })).toMatch(/moved/);
    expect(textEditingSign(base, { ...base, height: 18 })).toMatch(/moved/);
  });

  it('sees text, selection and cursor changes', () => {
    expect(textEditingSign(base, { ...base, value: 'Hello' })).toMatch(/changed/);
    expect(textEditingSign(base, { ...base, selectionEnd: 5 })).toMatch(/selection/);
    expect(textEditingSign(base, { ...base, cursor: 'text' })).toMatch(/text cursor/);
    expect(textEditingSign({ ...base, cursor: 'text' }, { ...base, cursor: 'text' })).toBeNull();
    expect(textEditingSign(base, { ...base, cursor: 'context-menu' })).toBeNull();
  });
});

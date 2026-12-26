import type { CommandName } from './types';

export interface KeySpec {
  key: string;
  code: string;
  /** Legacy keyCode/which, which some web apps still read. */
  keyCode: number;
  meta?: boolean;
  shift?: boolean;
  alt?: boolean;
  ctrl?: boolean;
}

export type ModifierName = 'shift' | 'alt' | 'meta' | 'ctrl';

/** The editor's own keyboard shortcuts (Mac layout) that gesture commands send. */
export const commandShortcuts: Record<CommandName, KeySpec | null> = {
  undo: { key: 'z', code: 'KeyZ', keyCode: 90, meta: true },
  redo: { key: 'z', code: 'KeyZ', keyCode: 90, meta: true, shift: true },
  zoomToFit: { key: '!', code: 'Digit1', keyCode: 49, shift: true },
  toggleUI: { key: '\\', code: 'Backslash', keyCode: 220, meta: true },
  // Shown by the native app; nothing to send to the page.
  editMenu: null,
};

export const modifierKeys: Record<ModifierName, KeySpec> = {
  shift: { key: 'Shift', code: 'ShiftLeft', keyCode: 16 },
  alt: { key: 'Alt', code: 'AltLeft', keyCode: 18 },
  meta: { key: 'Meta', code: 'MetaLeft', keyCode: 91 },
  ctrl: { key: 'Control', code: 'ControlLeft', keyCode: 17 },
};

/** Order modifiers are pressed in (released in reverse). */
export const modifierOrder: readonly ModifierName[] = ['meta', 'ctrl', 'alt', 'shift'];

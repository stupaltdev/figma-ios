/** Where an input sample came from. */
export type PointerKind = 'pen' | 'touch';

/** `hover` is a Pencil moving above the screen without touching it. */
export type SamplePhase = 'down' | 'move' | 'up' | 'cancel' | 'hover';

/** One raw input sample, in CSS pixels and milliseconds. */
export interface InputSample {
  id: number;
  kind: PointerKind;
  phase: SamplePhase;
  x: number;
  y: number;
  t: number;
  pressure?: number;
  tiltX?: number;
  tiltY?: number;
  /** Contact size in CSS px. Fingers only; used for palm rejection. */
  width?: number;
  height?: number;
}

export type Button = 0 | 2;
export type CommandName = 'undo' | 'redo' | 'zoomToFit' | 'toggleUI' | 'editMenu';
export type PanPhase = 'begin' | 'change' | 'end' | 'momentum' | 'momentumEnd';
export type ZoomPhase = 'begin' | 'change' | 'end';
export type FeedbackKind = 'holdStart' | 'holdCancel' | 'holdFire';

export interface PenData {
  pressure?: number;
  tiltX?: number;
  tiltY?: number;
}

/**
 * What the engine asks for. The dispatcher turns these into DOM events;
 * the native app uses `feedback` and `command` for the hold ring, haptics and menus.
 */
export type Action =
  | { type: 'hover'; x: number; y: number; t: number; source: PointerKind }
  | ({ type: 'press'; button: Button; x: number; y: number; t: number; clickCount: number; source: PointerKind } & PenData)
  | ({ type: 'drag'; x: number; y: number; t: number; source: PointerKind } & PenData)
  | { type: 'release'; button: Button; x: number; y: number; t: number; clickCount: number; source: PointerKind }
  | { type: 'contextMenu'; x: number; y: number; t: number; source: PointerKind }
  /** dx/dy are how far the content should move, in the finger's direction. */
  | { type: 'pan'; phase: PanPhase; x: number; y: number; dx: number; dy: number; t: number }
  /** scale is relative to the previous zoom action of the same gesture. */
  | { type: 'zoom'; phase: ZoomPhase; x: number; y: number; scale: number; t: number }
  | { type: 'command'; name: CommandName; x: number; y: number; t: number }
  | { type: 'modifier'; key: 'shift'; down: boolean; t: number }
  | { type: 'feedback'; kind: FeedbackKind; x: number; y: number; t: number; source: PointerKind; duration: number };

export interface EngineConfig {
  /** One-finger drag selects and moves (for use without a Pencil) instead of panning. */
  touchEdits: boolean;
  /** How far a finger may move (px) before a tap becomes a drag or pan. */
  slop: number;
  /** How far the Pencil may wander (px) and still count as a press and hold. */
  penHoldSlop: number;
  /** Finger press and hold → right-click (ms). */
  holdDelay: number;
  /** Pencil press and hold → right-click (ms). 0 turns it off. */
  penHoldDelay: number;
  /** Delay before the hold ring appears (ms). */
  holdFeedbackDelay: number;
  doubleTapTime: number;
  doubleTapDistance: number;
  /** Longest 2/3/4-finger tap (ms, first finger down to first finger up). */
  multiTapTime: number;
  /** Two or three fingers held still this long start repeating undo or redo (ms). */
  repeatDelay: number;
  repeatInterval: number;
  /** Change in finger distance (px) before a pinch starts zooming. */
  pinchSlop: number;
  /** Three-finger downward travel (px) that opens the Edit menu. */
  swipeDistance: number;
  /** Contacts wider than this (px) are treated as a palm and ignored. */
  palmSize: number;
  /** A finger resting on the screen while the Pencil draws holds Shift. */
  restingFingerShift: boolean;
  momentum: boolean;
  /** How quickly momentum fades (ms); larger glides further. */
  momentumTimeConstant: number;
  /** Lift speed (px/ms) needed to start momentum. */
  momentumMinSpeed: number;
  /** A fast pinch in zooms to fit. */
  quickPinch: boolean;
  quickPinchTime: number;
  quickPinchScale: number;
}

export const defaultEngineConfig: EngineConfig = {
  touchEdits: false,
  slop: 10,
  penHoldSlop: 6,
  holdDelay: 500,
  penHoldDelay: 500,
  holdFeedbackDelay: 180,
  doubleTapTime: 350,
  doubleTapDistance: 30,
  multiTapTime: 350,
  repeatDelay: 600,
  repeatInterval: 180,
  pinchSlop: 12,
  swipeDistance: 60,
  palmSize: 80,
  restingFingerShift: true,
  momentum: true,
  momentumTimeConstant: 400,
  momentumMinSpeed: 0.25,
  quickPinch: true,
  quickPinchTime: 300,
  quickPinchScale: 0.6,
};

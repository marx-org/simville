/**
 * 10 §10.1/10.7 keyboard, focus and motion: the normative camera mapping,
 * shortcuts that ignore focused inputs, modal focus trap/restore and the
 * reduced-motion option that disables smooth panning and bubble pops.
 */

import type { CameraKeyAction } from '../scene/camera-controls.ts';

/** Normative mapping (10 §10.1 camera controls table). */
export const CAMERA_KEY_MAP: Record<string, CameraKeyAction> = {
  q: 'rotate-left',
  e: 'rotate-right',
  r: 'tilt-up',
  f: 'tilt-down',
  home: 'reset-view',
  w: 'move-forward',
  a: 'move-left',
  s: 'move-back',
  d: 'move-right',
  ' ': 'pause',
  c: 'collider-debug',
  escape: 'close-modal',
};

export type FocusableElement = { tagName: string; contentEditable?: boolean };

/** Keyboard shortcuts ignore focused inputs (10 §10.7). */
export function shortcutAllowed(el: FocusableElement): boolean {
  if (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA') return false;
  if (el.contentEditable === true) return false;
  return true;
}

export type FocusTrap = {
  activate(doc: { readonly activeElement: unknown }, focusTarget: unknown): void;
  deactivate(doc: { readonly activeElement: unknown }): void;
};

type Focusable = { focus(): void };
const focusElement = (el: unknown): void => {
  if (el && typeof (el as Focusable).focus === 'function') (el as Focusable).focus();
};

/** Modals trap and restore focus via .focus(); document.activeElement is read-only in browsers. */
export function createFocusTrap(): FocusTrap {
  let previous: unknown = null;
  return {
    activate(doc, focusTarget) {
      previous = doc.activeElement;
      focusElement(focusTarget);
    },
    deactivate() {
      focusElement(previous);
      previous = null;
    },
  };
}

export type MotionPreferences = { smoothPan: boolean; bubblePop: boolean };

/** Reduced motion disables smooth panning and bubble pop animations (10 §10.7). */
export function prefersReducedMotion(prefs: { reducedMotion: boolean }): MotionPreferences {
  return {
    smoothPan: !prefs.reducedMotion,
    bubblePop: !prefs.reducedMotion,
  };
}

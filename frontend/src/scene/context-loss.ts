/**
 * 17 §17.6 / 13 §13.6: WebGL context loss and rebuild recovery. The renderer
 * pauses on loss (default-prevented), rebuilds on restore and resumes only
 * after the scene is rebuilt — never a blank permanent canvas.
 */

export type ContextStatus = 'ok' | 'lost' | 'rebuilding';

export type ContextLossMachine = {
  status(): ContextStatus;
  /** contextlost: preventDefault + pause rendering. */
  onLost(): void;
  /** contextrestored: begin rebuild. */
  onRestored(): void;
  /** rebuild finished: resume. */
  onRebuilt(): void;
  /** Rendering is allowed only in the ok state. */
  canRender(): boolean;
};

export function createContextLossMachine(): ContextLossMachine {
  let status: ContextStatus = 'ok';
  return {
    status: () => status,
    onLost() {
      status = 'lost';
    },
    onRestored() {
      if (status === 'lost') status = 'rebuilding';
    },
    onRebuilt() {
      if (status === 'rebuilding') status = 'ok';
    },
    canRender: () => status === 'ok',
  };
}

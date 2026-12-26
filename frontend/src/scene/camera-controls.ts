export type OrbitState = {
  theta: number;
  phi: number;
  radius: number;
  target: { x: number; z: number };
};

/** 17 §17.4: bounded primitive orbit camera. */
export const ORBIT_LIMITS = {
  minPhi: 0.15,
  maxPhi: 1.45,
  minRadius: 10,
  maxRadius: 250,
} as const;

const ROTATE_SPEED = 0.005;
const ZOOM_SPEED = 0.002;

export function orbitFromPointer(state: OrbitState, dx: number, dy: number, dWheel: number): OrbitState {
  const theta = state.theta - dx * ROTATE_SPEED;
  const phi = Math.max(ORBIT_LIMITS.minPhi, Math.min(ORBIT_LIMITS.maxPhi, state.phi + dy * ROTATE_SPEED));
  const radius = Math.max(ORBIT_LIMITS.minRadius,
    Math.min(ORBIT_LIMITS.maxRadius, state.radius * (1 + dWheel * ZOOM_SPEED)));
  return { theta, phi, radius, target: state.target };
}

export function cameraPositionFromOrbit(state: OrbitState): { x: number; y: number; z: number } {
  const sinPhi = Math.sin(state.phi);
  return {
    x: state.target.x + state.radius * sinPhi * Math.sin(state.theta),
    y: state.radius * Math.cos(state.phi),
    z: state.target.z + state.radius * sinPhi * Math.cos(state.theta),
  };
}

/** 10 §10.1 normative key actions. */
export type CameraKeyAction =
  | 'rotate-left' | 'rotate-right' | 'tilt-up' | 'tilt-down' | 'reset-view'
  | 'move-forward' | 'move-back' | 'move-left' | 'move-right'
  | 'pause' | 'collider-debug' | 'close-modal';

/** Prototype diorama angle (#47): tilted 3/4 view, framed on the whole village. */
export const DEFAULT_ORBIT: OrbitState = { theta: -0.27, phi: 0.85, radius: 130, target: { x: 0, z: 0 } };

const KEY_ROTATE = 0.12;
const KEY_TILT = 0.08;
const KEY_MOVE = 5;

/**
 * Apply a keyboard action to the orbit. Movement is camera-relative on the
 * ground plane; pause/collider/close are non-visual actions handled by the
 * caller and leave the orbit untouched.
 */
export function applyCameraKey(orbit: OrbitState, action: CameraKeyAction): OrbitState {
  switch (action) {
    case 'rotate-left':
      return { ...orbit, theta: orbit.theta - KEY_ROTATE };
    case 'rotate-right':
      return { ...orbit, theta: orbit.theta + KEY_ROTATE };
    case 'tilt-up':
      return { ...orbit, phi: Math.max(ORBIT_LIMITS.minPhi, orbit.phi - KEY_TILT) };
    case 'tilt-down':
      return { ...orbit, phi: Math.min(ORBIT_LIMITS.maxPhi, orbit.phi + KEY_TILT) };
    case 'reset-view':
      return { ...DEFAULT_ORBIT, target: { ...DEFAULT_ORBIT.target } };
    case 'move-forward':
    case 'move-back': {
      const dir = action === 'move-forward' ? 1 : -1;
      return {
        ...orbit,
        target: {
          x: orbit.target.x + dir * KEY_MOVE * Math.sin(orbit.theta),
          z: orbit.target.z + dir * KEY_MOVE * Math.cos(orbit.theta),
        },
      };
    }
    case 'move-left':
    case 'move-right': {
      const dir = action === 'move-right' ? 1 : -1;
      return {
        ...orbit,
        target: {
          x: orbit.target.x + dir * KEY_MOVE * Math.cos(orbit.theta),
          z: orbit.target.z - dir * KEY_MOVE * Math.sin(orbit.theta),
        },
      };
    }
    case 'pause':
    case 'collider-debug':
    case 'close-modal':
      return orbit;
  }
}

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

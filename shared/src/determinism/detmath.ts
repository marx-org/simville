/** 03 §3.14 pinned fixed-algorithm math; no native transcendental Math calls. */
export const LN2 = 0.6931471805599453;
export const PI = 3.141592653589793;
const SQRT2_M1 = 0.41421356237309515;

function assertFinite(x: number, name: string): void {
  if (typeof x !== 'number' || !Number.isFinite(x)) throw new Error(`${name}: finite number required`);
}

/** Exact power-of-two scaling for integer exponent k: repeated exact ×2 / ÷2. */
function ldexp(m: number, k: number): number {
  let r = m;
  while (k > 0) { r *= 2; k--; }
  while (k < 0) { r /= 2; k++; }
  return r;
}

/** exp clamps x to [-80, 80], k = floor(x/ln2 + .5), r = x - k*ln2, 21-term series. */
export function exp(x: number): number {
  assertFinite(x, 'exp');
  const clamped = Math.max(-80, Math.min(80, x));
  const k = Math.floor(clamped / LN2 + 0.5);
  const r = clamped - k * LN2;
  let term = 1;
  let sum = 1;
  for (let n = 1; n <= 20; n++) {
    term = (term * r) / n;
    sum += term;
  }
  return ldexp(sum, k);
}

/** log normalizes positive x to [1,2), 40-term atanh series. */
export function log(x: number): number {
  assertFinite(x, 'log');
  if (x <= 0) throw new Error('log: positive argument required');
  let m = x;
  let k = 0;
  while (m >= 2) { m /= 2; k++; }
  while (m < 1) { m *= 2; k--; }
  const z = (m - 1) / (m + 1);
  const z2 = z * z;
  let zpow = z;
  let sum = 0;
  for (let j = 0; j < 40; j++) {
    sum += zpow / (2 * j + 1);
    zpow *= z2;
  }
  return 2 * sum + k * LN2;
}

/** sqrt normalizes nonnegative x to [1,4), 32 Newton iterations from 1. */
export function sqrt(x: number): number {
  assertFinite(x, 'sqrt');
  if (x === 0) return 0;
  if (x < 0) throw new Error('sqrt: nonnegative argument required');
  let m = x;
  let k = 0; // powers of 4
  while (m >= 4) { m /= 4; k++; }
  while (m < 1) { m *= 4; k--; }
  let g = 1;
  for (let i = 0; i < 32; i++) g = 0.5 * (g + m / g);
  return ldexp(g, k);
}

export function sigmoid(x: number): number {
  assertFinite(x, 'sigmoid');
  return 1 / (1 + exp(-x));
}

/** Zero to positive exponent; 0^0 = 1; negative base only with integer exponent. */
export function pow(base: number, exponent: number): number {
  assertFinite(base, 'pow.base');
  assertFinite(exponent, 'pow.exponent');
  if (exponent === 0) return 1;
  if (base === 0) {
    if (exponent > 0) return 0;
    throw new Error('pow: zero base with negative exponent');
  }
  if (base < 0) {
    if (!Number.isInteger(exponent)) throw new Error('pow: negative base requires integer exponent');
    let e = Math.abs(exponent);
    let result = 1;
    let b = base;
    while (e > 0) {
      if (e % 2 === 1) result *= b;
      b *= b;
      e = Math.floor(e / 2);
    }
    return exponent < 0 ? 1 / result : result;
  }
  return exp(exponent * log(base));
}

function trigSeries(r: number): [number, number] {
  const r2 = r * r;
  let sinTerm = r;
  let cosTerm = 1;
  let sinSum = 0;
  let cosSum = 0;
  for (let n = 0; n < 20; n++) {
    const sign = n % 2 === 0 ? 1 : -1;
    sinSum += sign * sinTerm;
    cosSum += sign * cosTerm;
    sinTerm = (sinTerm * r2) / ((2 * n + 2) * (2 * n + 3));
    cosTerm = (cosTerm * r2) / ((2 * n + 1) * (2 * n + 2));
  }
  return [sinSum, cosSum];
}

/** Reduce modulo 2pi to [-pi,pi], mirror to [-pi/2,pi/2], 20-term alternating Taylor recurrences. */
export function sin(x: number): number {
  assertFinite(x, 'sin');
  return trigReduced(x)[0];
}

export function cos(x: number): number {
  assertFinite(x, 'cos');
  return trigReduced(x)[1];
}

function trigReduced(x: number): [number, number] {
  let r = x - Math.floor(x / (2 * PI)) * (2 * PI);
  if (r > PI) r -= 2 * PI;
  if (r < -PI) r += 2 * PI;
  if (r > PI / 2) {
    const [s, c] = trigSeries(PI - r);
    return [s, -c];
  }
  if (r < -PI / 2) {
    const [s, c] = trigSeries(-PI - r);
    return [s, -c];
  }
  return trigSeries(r);
}

function atanSmall(z: number): number {
  const z2 = z * z;
  let zpow = z;
  let sum = 0;
  for (let j = 0; j < 40; j++) {
    sum += (j % 2 === 0 ? 1 : -1) * (zpow / (2 * j + 1));
    zpow *= z2;
  }
  return sum;
}

/** Reciprocal/quadrant and pi/4 reduction to |z| <= sqrt(2)-1, then 40 odd alternating terms. */
export function atan(x: number): number {
  assertFinite(x, 'atan');
  if (x < 0) return -atan(-x);
  let acc = 0;
  let z = x;
  while (z > SQRT2_M1) {
    acc += PI / 4;
    z = (z - 1) / (z + 1);
  }
  return acc + atanSmall(z);
}

/** Signed quadrant atan2; both zero keeps priorHeading when supplied, otherwise rejects. */
export function atan2(y: number, x: number, priorHeading?: number): number {
  assertFinite(y, 'atan2.y');
  assertFinite(x, 'atan2.x');
  if (x > 0) return atan(y / x);
  if (x < 0) return atan(y / x) + (y >= 0 ? PI : -PI);
  if (y > 0) return PI / 2;
  if (y < 0) return -PI / 2;
  if (priorHeading !== undefined) {
    assertFinite(priorHeading, 'atan2.priorHeading');
    return priorHeading;
  }
  throw new Error('atan2(0,0): priorHeading required');
}

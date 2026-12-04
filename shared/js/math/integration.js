/**
 * Core Biomechanical Numerical Integration & Descriptive Statistics
 * Strict SI units; g = 9.81 m·s⁻² (CCCU Biomechanics Suite standard).
 */

export const GRAVITY = 9.81; // m·s⁻²

export function mean(values, start = 0, end = values.length) {
  const s = Math.max(0, start);
  const e = Math.min(values.length, end);
  if (e <= s) return 0;
  let sum = 0;
  for (let i = s; i < e; i++) sum += values[i];
  return sum / (e - s);
}

export function stdDev(values, start = 0, end = values.length) {
  const s = Math.max(0, start);
  const e = Math.min(values.length, end);
  const n = e - s;
  if (n < 2) return 0;
  const m = mean(values, s, e);
  let sumSq = 0;
  for (let i = s; i < e; i++) {
    const d = values[i] - m;
    sumSq += d * d;
  }
  return Math.sqrt(sumSq / (n - 1));
}

/**
 * Cumulative trapezoidal integration of y(t) starting from index `startIdx` with initial value `y0`.
 * Samples before `startIdx` are held at `y0`.
 */
export function cumulativeTrapezoid(time, y, startIdx = 0, y0 = 0) {
  const n = time.length;
  const out = new Float64Array(n);
  for (let i = 0; i <= Math.min(startIdx, n - 1); i++) {
    out[i] = y0;
  }
  for (let i = startIdx + 1; i < n; i++) {
    const dt = time[i] - time[i - 1];
    out[i] = out[i - 1] + 0.5 * (y[i - 1] + y[i]) * dt;
  }
  return out;
}

/**
 * Definite trapezoidal integral of y(t) over inclusive index range [iStart, iEnd].
 */
export function trapezoidArea(time, y, iStart, iEnd) {
  const s = Math.max(0, iStart);
  const e = Math.min(time.length - 1, iEnd);
  if (e <= s) return 0;
  let area = 0;
  for (let i = s; i < e; i++) {
    area += 0.5 * (y[i] + y[i + 1]) * (time[i + 1] - time[i]);
  }
  return area;
}

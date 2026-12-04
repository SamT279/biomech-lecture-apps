/**
 * Projectile Motion & Release Mechanics Physics Engine
 * - Exact analytical vacuum equations (release height != landing height supported)
 * - Exact analytical optimal release angle theta_opt = atan(v0 / sqrt(v0^2 + 2g*dh))
 * - 4th-order Runge-Kutta (RK4) quadratic aerodynamic drag solver
 * - Relative sensitivity analysis (speed vs. angle vs. release height)
 *
 * Strict SI units; g = 9.81 m·s⁻². Pure ES module (zero DOM dependencies).
 */

import { GRAVITY } from './integration.js';

const DEG = Math.PI / 180;
const RAD_TO_DEG = 180 / Math.PI;
export const AIR_DENSITY_DEFAULT = 1.225; // kg·m⁻³ (sea level, 15 °C)

/**
 * Exact analytical vacuum optimal release angle (deg) for arbitrary release/landing heights.
 * When releaseHeightM > landingHeightM (e.g. shot put, long jump), theta_opt < 45°.
 * When releaseHeightM === landingHeightM, theta_opt === 45°.
 * When releaseHeightM < landingHeightM (e.g. shooting up at a hoop), theta_opt > 45°.
 */
export function optimalVacuumAngleDeg(speedMs, releaseHeightM, landingHeightM = 0) {
  const dh = releaseHeightM - landingHeightM;
  const v2 = speedMs * speedMs;
  const denomSq = v2 + 2 * GRAVITY * dh;
  if (denomSq <= 0) return 60;
  return Math.atan(speedMs / Math.sqrt(denomSq)) * RAD_TO_DEG;
}

/**
 * Exact analytical vacuum projectile trajectory and summary metrics.
 */
export function solveProjectileVacuum({
  speedMs = 13.5,
  angleDeg = 42,
  releaseHeightM = 2.1,
  landingHeightM = 0,
  numPoints = 140,
} = {}) {
  const rad = angleDeg * DEG;
  const vx0 = speedMs * Math.cos(rad);
  const vy0 = speedMs * Math.sin(rad);
  const dh = releaseHeightM - landingHeightM;

  const disc = vy0 * vy0 + 2 * GRAVITY * dh;
  const reachesLanding = disc >= 0;
  const flightTime = reachesLanding ? (vy0 + Math.sqrt(disc)) / GRAVITY : Math.max(0.1, (2 * Math.max(0, vy0)) / GRAVITY);
  const rangeM = vx0 * flightTime;
  const tApex = Math.max(0, vy0 / GRAVITY);
  const apexHeightM = releaseHeightM + (vy0 > 0 ? (vy0 * vy0) / (2 * GRAVITY) : 0);
  const apexX = vx0 * tApex;

  const vyImp = vy0 - GRAVITY * flightTime;
  const impactSpeedMs = Math.hypot(vx0, vyImp);
  const impactAngleDeg = Math.atan2(Math.abs(vyImp), Math.max(1e-6, vx0)) * RAD_TO_DEG;

  const x = new Array(numPoints);
  const y = new Array(numPoints);
  const tArr = new Array(numPoints);
  for (let i = 0; i < numPoints; i++) {
    const t = (i / (numPoints - 1)) * flightTime;
    tArr[i] = t;
    x[i] = vx0 * t;
    y[i] = releaseHeightM + vy0 * t - 0.5 * GRAVITY * t * t;
  }

  return {
    x,
    y,
    t: tArr,
    rangeM,
    flightTime,
    apexHeightM,
    apexX,
    tApex,
    impactSpeedMs,
    impactAngleDeg,
    optimalAngleDeg: optimalVacuumAngleDeg(speedMs, releaseHeightM, landingHeightM),
    reachesLanding,
  };
}

/**
 * 4th-order Runge-Kutta (RK4) projectile solver with quadratic aerodynamic drag:
 *   a_drag = -(0.5 * rho * Cd * A / m) * |v| * v
 */
export function solveProjectileDrag({
  speedMs = 13.5,
  angleDeg = 42,
  releaseHeightM = 2.1,
  landingHeightM = 0,
  massKg = 7.26,
  areaM2 = 0.0113,
  dragCoeff = 0.47,
  airDensity = AIR_DENSITY_DEFAULT,
  dt = 0.002,
} = {}) {
  const rad = angleDeg * DEG;
  const k = (0.5 * airDensity * dragCoeff * areaM2) / Math.max(1e-5, massKg);

  const deriv = (vx, vy) => {
    const v = Math.hypot(vx, vy);
    return {
      ax: -k * v * vx,
      ay: -GRAVITY - k * v * vy,
    };
  };

  let t = 0;
  let px = 0;
  let py = releaseHeightM;
  let vx = speedMs * Math.cos(rad);
  let vy = speedMs * Math.sin(rad);

  const rawX = [px];
  const rawY = [py];
  const rawT = [t];

  let apexHeightM = py;
  let apexX = 0;
  let tApex = 0;
  const maxSteps = 20000; // up to 40 s flight cap

  for (let step = 0; step < maxSteps; step++) {
    const prevX = px;
    const prevY = py;
    const prevT = t;
    const prevVx = vx;
    const prevVy = vy;

    // RK4 stages
    const d1 = deriv(vx, vy);
    const k1x = vx;
    const k1y = vy;

    const vx2 = vx + 0.5 * dt * d1.ax;
    const vy2 = vy + 0.5 * dt * d1.ay;
    const d2 = deriv(vx2, vy2);

    const vx3 = vx + 0.5 * dt * d2.ax;
    const vy3 = vy + 0.5 * dt * d2.ay;
    const d3 = deriv(vx3, vy3);

    const vx4 = vx + dt * d3.ax;
    const vy4 = vy + dt * d3.ay;
    const d4 = deriv(vx4, vy4);

    px += (dt / 6) * (k1x + 2 * vx2 + 2 * vx3 + vx4);
    py += (dt / 6) * (k1y + 2 * vy2 + 2 * vy3 + vy4);
    vx += (dt / 6) * (d1.ax + 2 * d2.ax + 2 * d3.ax + d4.ax);
    vy += (dt / 6) * (d1.ay + 2 * d2.ay + 2 * d3.ay + d4.ay);
    t += dt;

    if (py > apexHeightM) {
      apexHeightM = py;
      apexX = px;
      tApex = t;
    }

    // Check downward crossing of landingHeightM
    if (py <= landingHeightM && prevVy <= 0 && step > 0) {
      const frac = prevY === py ? 0 : (prevY - landingHeightM) / (prevY - py);
      px = prevX + frac * (px - prevX);
      py = landingHeightM;
      t = prevT + frac * (t - prevT);
      vx = prevVx + frac * (vx - prevVx);
      vy = prevVy + frac * (vy - prevVy);
      rawX.push(px);
      rawY.push(py);
      rawT.push(t);
      break;
    }

    if (step % 3 === 0) {
      rawX.push(px);
      rawY.push(py);
      rawT.push(t);
    }
  }

  return {
    x: rawX,
    y: rawY,
    t: rawT,
    rangeM: px,
    flightTime: t,
    apexHeightM,
    apexX,
    tApex,
    impactSpeedMs: Math.hypot(vx, vy),
    impactAngleDeg: Math.atan2(Math.abs(vy), Math.max(1e-6, vx)) * RAD_TO_DEG,
  };
}

/**
 * Compute optimal release angle (deg) numerically when drag is enabled, or analytically in vacuum.
 */
export function findOptimalAngleDeg(params, useDrag = false) {
  if (!useDrag) {
    return optimalVacuumAngleDeg(params.speedMs, params.releaseHeightM, params.landingHeightM || 0);
  }
  let bestAngle = 35;
  let bestRange = -Infinity;
  for (let a = 15; a <= 55; a += 1) {
    const r = solveProjectileDrag({ ...params, angleDeg: a, dt: 0.005 }).rangeM;
    if (r > bestRange) {
      bestRange = r;
      bestAngle = a;
    }
  }
  // Refine to 0.2 deg around peak
  for (let a = bestAngle - 1; a <= bestAngle + 1; a += 0.2) {
    const r = solveProjectileDrag({ ...params, angleDeg: a, dt: 0.004 }).rangeM;
    if (r > bestRange) {
      bestRange = r;
      bestAngle = a;
    }
  }
  return bestAngle;
}

/**
 * Sensitivity analysis: compare range gained from +5% release speed, +5% release height,
 * and shifting to optimal release angle.
 */
export function computeReleaseSensitivity(params, useDrag = false) {
  const solve = (p) => (useDrag ? solveProjectileDrag(p) : solveProjectileVacuum(p));
  const base = solve(params).rangeM;
  const plusSpeed = solve({ ...params, speedMs: params.speedMs * 1.05 }).rangeM;
  const plusHeight = solve({
    ...params,
    releaseHeightM: params.releaseHeightM + Math.max(0.05, params.releaseHeightM * 0.05),
  }).rangeM;
  const optAngle = findOptimalAngleDeg(params, useDrag);
  const atOptAngle = solve({ ...params, angleDeg: optAngle }).rangeM;

  return {
    baseRangeM: base,
    optAngleDeg: optAngle,
    deltaSpeedM: plusSpeed - base,
    deltaSpeedPct: base > 0 ? ((plusSpeed - base) / base) * 100 : 0,
    deltaHeightM: plusHeight - base,
    deltaHeightPct: base > 0 ? ((plusHeight - base) / base) * 100 : 0,
    deltaOptAngleM: atOptAngle - base,
    deltaOptAnglePct: base > 0 ? ((atOptAngle - base) / base) * 100 : 0,
  };
}

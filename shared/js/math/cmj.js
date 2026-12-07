/**
 * Countermovement Jump (CMJ) Synthetic Generator & Biomechanical Solver
 * Aligned with Owen et al. (2014), McMahon et al. (2018), and Chavda et al. (2018).
 * Pure ES module (zero DOM dependencies) for Node unit testing and browser execution.
 */

import { GRAVITY, mean, stdDev, cumulativeTrapezoid, trapezoidArea } from './integration.js';

/**
 * Deterministic PRNG (Mulberry32) + Box-Muller Gaussian noise so slider updates stay stable.
 */
function createGaussianRng(seed = 1337) {
  let a = seed >>> 0;
  const nextUniform = () => {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return () => {
    const u1 = Math.max(1e-9, nextUniform());
    const u2 = nextUniform();
    return Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
  };
}

/**
 * Smooth raised-sine / asymmetric bell shape on u in [0, 1], zero at endpoints.
 */
function smoothLobe(u, skew = 0.5) {
  if (u <= 0 || u >= 1) return 0;
  // Asymmetric beta-like smooth bump
  const a = 1.6 + (1 - skew) * 1.4;
  const b = 1.6 + skew * 1.4;
  return Math.pow(u, a) * Math.pow(1 - u, b);
}

/**
 * Generate a biomechanically accurate synthetic CMJ vertical GRF waveform Fz(t).
 * Guarantees Newtonian consistency:
 *  - Braking impulse cancels unweighting impulse so v = 0 at lowest CoM.
 *  - Propulsive net impulse equals m * sqrt(2 * g * targetJumpHeightM).
 *  - Flight duration equals exact ballistic time including any landingTuckM.
 */
export function generateSyntheticCmj({
  massKg = 75,
  targetJumpHeightM = 0.38,
  cmDepthM = 0.32,
  landingTuckM = 0.0,
  landingDurationS = 0.17, // 0.07 s (stiff) to 0.34 s (compliant) — same net landing impulse m*v_land!
  sampleRate = 1000,
  noiseSdN = 1.2,
  seed = 2026,
} = {}) {
  const bw = massKg * GRAVITY;
  const vToTarget = Math.sqrt(2 * GRAVITY * Math.max(0.05, targetJumpHeightM));

  // Realistic phase timings (s) scaled gently with countermovement depth
  const tQuiet = 1.05;
  const depthScale = Math.max(0.65, Math.min(1.45, cmDepthM / 0.32));
  const durUnweight = 0.28 * depthScale;
  const durBrake = 0.22 * depthScale;
  const durProp = 0.27 * Math.pow(depthScale, 0.5);

  // Exact ballistic flight duration when landing CoM is `landingTuckM` lower than takeoff CoM
  const tuck = Math.max(-0.08, Math.min(0.25, landingTuckM));
  const disc = Math.max(0, vToTarget * vToTarget + 2 * GRAVITY * tuck);
  const durFlight = (vToTarget + Math.sqrt(disc)) / GRAVITY;
  const durLanding = 0.58;

  const tOnset = tQuiet;
  const tUnwEnd = tOnset + durUnweight;
  const tBrakeEnd = tUnwEnd + durBrake;
  const tTakeoff = tBrakeEnd + durProp;
  const tLanding = tTakeoff + durFlight;
  const tTotal = tLanding + durLanding;

  const dt = 1 / sampleRate;
  const n = Math.floor(tTotal * sampleRate) + 1;
  const time = new Float64Array(n);
  const fz = new Float64Array(n);

  for (let i = 0; i < n; i++) {
    time[i] = i * dt;
    fz[i] = bw;
  }

  // Target eccentric peak downward velocity calibrated so CoM lowers by ~cmDepthM
  // Approximate displacement during eccentric phase: cmDepth ≈ 0.5 * |v_min| * (durUnweight + durBrake)
  const targetVMin = -(2 * cmDepthM) / (durUnweight + durBrake);
  const targetEccImpulse = massKg * Math.abs(targetVMin); // N·s

  // Build unit-shape templates on exact discrete grid so discrete integrals match targets precisely
  const unwShape = new Float64Array(n);
  const brakeShape = new Float64Array(n);
  const propNetShape = new Float64Array(n);

  const iOnset = Math.round(tOnset * sampleRate);
  const iUnwEnd = Math.round(tUnwEnd * sampleRate);
  const iBrakeEnd = Math.round(tBrakeEnd * sampleRate);
  const iTakeoff = Math.round(tTakeoff * sampleRate);
  const iLanding = Math.round(tLanding * sampleRate);

  for (let i = iOnset; i <= iUnwEnd && i < n; i++) {
    const u = (i - iOnset) / Math.max(1, iUnwEnd - iOnset);
    unwShape[i] = smoothLobe(u, 0.52);
  }
  const unwArea = trapezoidArea(time, unwShape, iOnset, iUnwEnd) || 1;
  // Cap unweighting force so Fz stays >= 0.08 * BW (feet stay on force plate)
  let unwMaxShape = 0;
  for (let i = iOnset; i <= iUnwEnd; i++) if (unwShape[i] > unwMaxShape) unwMaxShape = unwShape[i];
  const maxSafeEccImpulse = (0.88 * bw / (unwMaxShape || 1)) * unwArea;
  const eccImpulse = Math.min(targetEccImpulse, maxSafeEccImpulse);
  const unwScale = eccImpulse / unwArea;

  for (let i = iOnset; i <= iUnwEnd && i < n; i++) {
    fz[i] = bw - unwScale * unwShape[i];
  }

  // Braking phase: positive net force above BW, smooth transition into propulsion
  for (let i = iUnwEnd; i <= iBrakeEnd && i < n; i++) {
    const u = (i - iUnwEnd) / Math.max(1, iBrakeEnd - iUnwEnd);
    // Rising smooth curve ending at positive value (continuous into propulsion)
    brakeShape[i] = Math.sin(u * Math.PI * 0.5) * (0.45 + 0.55 * Math.sin(u * Math.PI * 0.72));
  }
  const brakeArea = trapezoidArea(time, brakeShape, iUnwEnd, iBrakeEnd) || 1;
  const brakeScale = eccImpulse / brakeArea;

  for (let i = iUnwEnd; i <= iBrakeEnd && i < n; i++) {
    fz[i] = bw + brakeScale * brakeShape[i];
  }
  const fzAtLowestCom = fz[Math.min(iBrakeEnd, n - 1)];

  // Propulsion phase: starts continuously at fzAtLowestCom, peaks smoothly, drops cleanly to 0 at iTakeoff.
  // Construct Fz_prop(u) = baseCurve(u) + k * bump(u), where baseCurve transitions from fzAtLowestCom to 0,
  // and solve for k so exact net propulsive impulse = massKg * vToTarget.
  const propBase = new Float64Array(n);
  const propBump = new Float64Array(n);
  for (let i = iBrakeEnd; i <= iTakeoff && i < n; i++) {
    const u = (i - iBrakeEnd) / Math.max(1, iTakeoff - iBrakeEnd);
    // Smooth start from fzAtLowestCom (u=0) with crisp realistic toe-off slope down to 0 (u=1)
    const decay = 1 - Math.pow(u, 2.4);
    propBase[i] = fzAtLowestCom * decay;
    // Mid-propulsion force bump (zero at u=0 and u=1)
    propBump[i] = smoothLobe(u, 0.42);
    propNetShape[i] = propBase[i] - bw;
  }
  const baseNetImpulse = trapezoidArea(time, propNetShape, iBrakeEnd, iTakeoff);
  const bumpArea = trapezoidArea(time, propBump, iBrakeEnd, iTakeoff) || 1;
  const targetPropImpulse = massKg * vToTarget;
  const bumpScale = (targetPropImpulse - baseNetImpulse) / bumpArea;

  for (let i = iBrakeEnd; i <= iTakeoff && i < n; i++) {
    const val = propBase[i] + bumpScale * propBump[i];
    fz[i] = Math.max(0, val);
  }
  // Ensure clean takeoff transition right at iTakeoff
  if (iTakeoff < n) fz[iTakeoff] = 0;

  // Exact airborne flight phase: Fz = 0
  for (let i = iTakeoff; i < iLanding && i < n; i++) {
    fz[i] = 0;
  }

  // Landing phase: momentum-conserving double-peak impact where net landing impulse == m * vLand.
  // Shorter landingDurationS (stiff) => higher peak Fz & loading rate for the exact same impulse!
  const vLand = Math.sqrt(disc);
  const landDur = Math.max(0.065, Math.min(0.36, landingDurationS));
  const targetLandNetImpulse = massKg * vLand; // N·s above BW
  const iLandEnd = Math.min(n - 1, iLanding + Math.round(landDur * sampleRate));
  const landShape = new Float64Array(n);
  for (let i = iLanding; i <= iLandEnd && i < n; i++) {
    const u = (i - iLanding) / Math.max(1, iLandEnd - iLanding);
    // Forefoot initial spike (stronger on stiff landings) + main heel/absorption peak
    const stiffWeight = Math.max(0, Math.min(1, (0.22 - landDur) / 0.15));
    const p1 = (0.45 + 0.55 * stiffWeight) * Math.exp(-Math.pow((u - 0.14) / 0.085, 2));
    const p2 = 0.95 * Math.exp(-Math.pow((u - 0.42) / 0.22, 2));
    const taper = Math.sin(Math.PI * u);
    landShape[i] = Math.max(0, (p1 + p2) * Math.pow(taper, 0.55));
  }
  const landArea = trapezoidArea(time, landShape, iLanding, iLandEnd) || 1;
  const landScale = targetLandNetImpulse / landArea;

  for (let i = iLanding; i < n; i++) {
    const tL = (i - iLanding) * dt;
    if (i <= iLandEnd) {
      const ramp = Math.min(1, tL / Math.max(0.008, landDur * 0.09));
      fz[i] = bw * ramp + landScale * landShape[i];
    } else {
      const postT = (i - iLandEnd) * dt;
      // Gentle damped settle back to quiet standing BW
      const settle = -0.10 * bw * Math.sin(Math.min(Math.PI, postT / 0.14 * Math.PI)) * Math.exp(-postT / 0.12);
      fz[i] = Math.max(0, bw + settle);
    }
  }

  // Add realistic sensor noise (smaller during airborne baseline, standard on loaded plate)
  if (noiseSdN > 0) {
    const randn = createGaussianRng(seed);
    for (let i = 0; i < n; i++) {
      const inFlight = i >= iTakeoff && i < iLanding;
      const sigma = inFlight ? Math.min(noiseSdN * 0.35, 1.5) : noiseSdN;
      fz[i] = fz[i] + randn() * sigma;
    }
  }

  return {
    time: Array.from(time),
    fz: Array.from(fz),
    sampleRate,
    truth: {
      massKg,
      bw,
      targetJumpHeightM,
      vToTarget,
      cmDepthM,
      landingTuckM: tuck,
      flightTimeTrue: durFlight,
      tOnset: time[iOnset],
      tTakeoff: time[iTakeoff],
      tLanding: time[Math.min(iLanding, n - 1)],
    },
  };
}

/**
 * Analyse any CMJ vertical GRF trial (synthetic or real Kistler/generic CSV).
 */
export function analyseCmj({
  time,
  fz,
  sampleRate = 1000,
  weighingDurationS = 1.0,
  bwBiasN = 0,
  onsetMethod = '5sd',       // '5sd' | '20n' | '5pct' | 'manual'
  onsetManualN = 20,
  flightMethod = 'fixed',    // 'fixed' | '5sd_flight'
  flightThresholdN = 20,
} = {}) {
  const n = Math.min(time.length, fz.length);
  if (n < 20) {
    throw new Error('Force-time trace is too short to analyse.');
  }

  // 1. Locate flight phase coarsely first (< 50 N or < 10% of initial standing force)
  const roughWeighEnd = Math.min(n - 1, Math.max(10, Math.floor(0.5 * sampleRate)));
  const roughBw = mean(fz, 0, roughWeighEnd);
  const coarseFlightThresh = Math.max(30, Math.min(120, roughBw * 0.12));

  // Find longest contiguous run below coarseFlightThresh (actual flight phase)
  let bestStart = -1;
  let bestLen = 0;
  let curStart = -1;
  for (let i = 0; i < n; i++) {
    if (fz[i] < coarseFlightThresh) {
      if (curStart === -1) curStart = i;
    } else if (curStart !== -1) {
      const len = i - curStart;
      if (len > bestLen) {
        bestLen = len;
        bestStart = curStart;
      }
      curStart = -1;
    }
  }
  if (curStart !== -1 && n - curStart > bestLen) {
    bestLen = n - curStart;
    bestStart = curStart;
  }

  const hasFlight = bestStart > 10 && bestLen >= Math.max(5, Math.floor(0.12 * sampleRate));
  const coarseTakeoffIdx = hasFlight ? bestStart : Math.floor(n * 0.7);
  const coarseLandingIdx = hasFlight ? bestStart + bestLen : Math.floor(n * 0.85);

  // 2. Refine flight threshold (fixed N or 5 SD of central flight phase)
  let effectiveFlightThreshold = flightThresholdN;
  let flightBaselineMean = 0;
  let flightBaselineSd = 0;
  if (hasFlight) {
    const margin = Math.max(2, Math.floor(bestLen * 0.2));
    const fStart = coarseTakeoffIdx + margin;
    const fEnd = Math.max(fStart + 3, coarseLandingIdx - margin);
    flightBaselineMean = mean(fz, fStart, fEnd);
    flightBaselineSd = stdDev(fz, fStart, fEnd);
    if (flightMethod === '5sd_flight') {
      effectiveFlightThreshold = Math.max(5, Math.abs(flightBaselineMean) + 5 * Math.max(flightBaselineSd, 0.5));
    }
  }

  // Refine takeoff & landing around coarse flight bounds
  let takeoffIdx = coarseTakeoffIdx;
  let landingIdx = coarseLandingIdx;
  if (hasFlight) {
    const midFlight = Math.floor((coarseTakeoffIdx + coarseLandingIdx) / 2);
    // Walk backward from midFlight until force >= effectiveFlightThreshold
    let idx = midFlight;
    while (idx > 1 && fz[idx] < effectiveFlightThreshold) idx--;
    takeoffIdx = Math.min(n - 2, idx + 1);

    // Walk forward from midFlight until force >= effectiveFlightThreshold
    idx = midFlight;
    while (idx < n - 1 && fz[idx] < effectiveFlightThreshold) idx++;
    landingIdx = idx;
  }

  // 3. Locate main propulsive/braking force peak before takeoff, then find the unweighting trough BEFORE that peak
  const searchStart = Math.max(5, Math.floor(takeoffIdx * 0.15));
  let peakPreTakeoffIdx = Math.floor(takeoffIdx * 0.85);
  let peakPreTakeoffForce = -Infinity;
  for (let i = searchStart; i < takeoffIdx; i++) {
    if (fz[i] > peakPreTakeoffForce) {
      peakPreTakeoffForce = fz[i];
      peakPreTakeoffIdx = i;
    }
  }

  let minUnweightIdx = Math.max(searchStart, Math.floor(peakPreTakeoffIdx * 0.6));
  let minUnweightForce = Infinity;
  for (let i = searchStart; i < peakPreTakeoffIdx; i++) {
    if (fz[i] < minUnweightForce) {
      minUnweightForce = fz[i];
      minUnweightIdx = i;
    }
  }

  // Weighing window: default first weighingDurationS (clamped safely before unweighting drop)
  const maxWeighIdx = Math.max(10, Math.min(n - 1, Math.floor(weighingDurationS * sampleRate)));
  const safeWeighEnd = Math.max(
    10,
    Math.min(maxWeighIdx, Math.max(15, minUnweightIdx - Math.floor(0.25 * sampleRate)))
  );

  const bwMeasured = mean(fz, 0, safeWeighEnd);
  const bwSd = stdDev(fz, 0, safeWeighEnd);
  const bwUsed = Math.max(100, bwMeasured + bwBiasN);
  const massKg = bwUsed / GRAVITY;

  // 4. Movement onset threshold (Owen et al. 2014 / McMahon et al. 2018)
  let onsetDeltaN;
  if (onsetMethod === '5sd') {
    onsetDeltaN = Math.max(5, 5 * bwSd);
  } else if (onsetMethod === '20n') {
    onsetDeltaN = 20;
  } else if (onsetMethod === '5pct') {
    onsetDeltaN = 0.05 * bwUsed;
  } else {
    onsetDeltaN = Math.max(2, onsetManualN);
  }
  const onsetThresholdForce = bwUsed - onsetDeltaN;

  // Search backward from minUnweightIdx to find the exact crossing below onsetThresholdForce
  let thresholdCrossIdx = safeWeighEnd;
  for (let i = minUnweightIdx; i >= 1; i--) {
    if (fz[i] >= onsetThresholdForce) {
      thresholdCrossIdx = i;
      break;
    }
  }
  // Owen et al. (2014) / McMahon et al. (2018): for the 5 SD method, shift movement onset
  // 30 ms prior to the BW - 5 SD threshold crossing so integration begins when v ≈ 0.
  const preShiftSamples = onsetMethod === '5sd' ? Math.round(0.030 * sampleRate) : 0;
  const onsetIdx = Math.max(1, Math.min(thresholdCrossIdx - preShiftSamples, minUnweightIdx - 1));

  // 5. Net acceleration, CoM velocity, and CoM displacement via trapezoidal integration
  const netForce = new Float64Array(n);
  const acc = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    netForce[i] = fz[i] - bwUsed;
    acc[i] = netForce[i] / massKg;
  }
  const velocity = cumulativeTrapezoid(time, acc, onsetIdx, 0);
  const displacement = cumulativeTrapezoid(time, velocity, onsetIdx, 0);

  // 6. Identify key biomechanical events between onset and takeoff
  let peakNegVelIdx = onsetIdx;
  let peakNegVel = 0;
  for (let i = onsetIdx; i <= takeoffIdx; i++) {
    if (velocity[i] < peakNegVel) {
      peakNegVel = velocity[i];
      peakNegVelIdx = i;
    }
  }

  // Lowest CoM: velocity crosses from negative back to >= 0 after peakNegVelIdx
  let lowestComIdx = peakNegVelIdx;
  let foundZeroCross = false;
  for (let i = peakNegVelIdx; i <= takeoffIdx; i++) {
    if (velocity[i] >= 0) {
      lowestComIdx = i;
      foundZeroCross = true;
      break;
    }
  }
  if (!foundZeroCross) {
    // Fallback to minimum displacement between peakNegVelIdx and takeoffIdx
    let minS = Infinity;
    for (let i = peakNegVelIdx; i <= takeoffIdx; i++) {
      if (displacement[i] < minS) {
        minS = displacement[i];
        lowestComIdx = i;
      }
    }
  }

  // 7. Metrics
  const vTakeoff = velocity[takeoffIdx];
  const jumpHeightIm = vTakeoff > 0 ? (vTakeoff * vTakeoff) / (2 * GRAVITY) : 0;
  const flightTime = hasFlight ? Math.max(0, time[landingIdx] - time[takeoffIdx]) : 0;
  const jumpHeightFt = (GRAVITY * flightTime * flightTime) / 8;
  const heightDiff = jumpHeightFt - jumpHeightIm;

  const unweightingImpulse = trapezoidArea(time, netForce, onsetIdx, peakNegVelIdx);
  const brakingImpulse = trapezoidArea(time, netForce, peakNegVelIdx, lowestComIdx);
  const propulsiveImpulse = trapezoidArea(time, netForce, lowestComIdx, takeoffIdx);
  const netImpulse = trapezoidArea(time, netForce, onsetIdx, takeoffIdx);

  const timeToTakeoff = Math.max(0, time[takeoffIdx] - time[onsetIdx]);
  const rsiMod = timeToTakeoff > 0 ? jumpHeightIm / timeToTakeoff : 0;
  const cmDepthM = Math.max(0, -displacement[lowestComIdx]);

  let peakPropulsiveForce = 0;
  for (let i = lowestComIdx; i <= takeoffIdx; i++) {
    if (fz[i] > peakPropulsiveForce) peakPropulsiveForce = fz[i];
  }
  let peakLandingForce = 0;
  let peakLandingIdx = landingIdx;
  for (let i = landingIdx; i < n; i++) {
    if (fz[i] > peakLandingForce) {
      peakLandingForce = fz[i];
      peakLandingIdx = i;
    }
  }
  const timeToPeakLand = Math.max(1 / sampleRate, time[peakLandingIdx] - time[landingIdx]);
  const landingLoadingRateBwS = (peakLandingForce / bwUsed) / timeToPeakLand;
  // Estimate net landing braking impulse (positive net force after landing until force drops back to BW)
  let landEndIdx = Math.min(n - 1, peakLandingIdx + Math.round(0.25 * sampleRate));
  for (let i = peakLandingIdx + 1; i < n; i++) {
    if (fz[i] <= bwUsed) {
      landEndIdx = i;
      break;
    }
  }
  const landingNetImpulse = trapezoidArea(time, netForce, landingIdx, landEndIdx);

  // 8. Phase definitions: Core (4 phases) & Advanced (6 phases — McMahon et al., 2018)
  const t0 = time[0];
  const tOnset = time[onsetIdx];
  const tPeakNegVel = time[peakNegVelIdx];
  const tLowestCom = time[lowestComIdx];
  const tTakeoff = time[takeoffIdx];
  const tLanding = time[landingIdx];
  const tEnd = time[n - 1];

  const phasesCore = [
    { id: 'weighing', label: 'Weighing', shortLabel: 'Weigh', x0: t0, x1: tOnset, color: 'rgba(100, 116, 139, 0.08)', textColor: '#334155' },
    { id: 'eccentric', label: 'Eccentric', shortLabel: 'Ecc.', x0: tOnset, x1: tLowestCom, color: 'rgba(213, 94, 0, 0.10)', textColor: '#9A3412' },
    { id: 'concentric', label: 'Concentric', shortLabel: 'Conc.', x0: tLowestCom, x1: tTakeoff, color: 'rgba(0, 158, 115, 0.12)', textColor: '#065F46' },
    { id: 'flight', label: 'Flight', shortLabel: 'Flight', x0: tTakeoff, x1: tLanding, color: 'rgba(230, 159, 0, 0.13)', textColor: '#92400E' },
  ];

  const phasesAdvanced = [
    { id: 'weighing', label: 'Weighing', shortLabel: 'Weigh', x0: t0, x1: tOnset, color: 'rgba(100, 116, 139, 0.08)', textColor: '#334155' },
    { id: 'unweighting', label: 'Unweighting', shortLabel: 'Unw.', x0: tOnset, x1: tPeakNegVel, color: 'rgba(213, 94, 0, 0.11)', textColor: '#9A3412' },
    { id: 'braking', label: 'Braking', shortLabel: 'Brake', x0: tPeakNegVel, x1: tLowestCom, color: 'rgba(204, 121, 167, 0.14)', textColor: '#86198F' },
    { id: 'propulsion', label: 'Propulsion', shortLabel: 'Prop.', x0: tLowestCom, x1: tTakeoff, color: 'rgba(0, 158, 115, 0.12)', textColor: '#065F46' },
    { id: 'flight', label: 'Flight', shortLabel: 'Flight', x0: tTakeoff, x1: tLanding, color: 'rgba(230, 159, 0, 0.13)', textColor: '#92400E' },
    { id: 'landing', label: 'Landing', shortLabel: 'Land', x0: tLanding, x1: tEnd, color: 'rgba(0, 114, 178, 0.09)', textColor: '#075985' },
  ];

  return {
    time,
    fz,
    netForce: Array.from(netForce),
    acceleration: Array.from(acc),
    velocity: Array.from(velocity),
    displacement: Array.from(displacement),
    events: {
      weighEndIdx: safeWeighEnd,
      onsetIdx,
      peakNegVelIdx,
      lowestComIdx,
      takeoffIdx,
      landingIdx,
      tOnset,
      tPeakNegVel,
      tLowestCom,
      tTakeoff,
      tLanding,
    },
    thresholds: {
      bwMeasured,
      bwUsed,
      bwSd,
      bwBiasN,
      onsetDeltaN,
      onsetThresholdForce,
      flightThresholdN: effectiveFlightThreshold,
      flightBaselineMean,
      flightBaselineSd,
    },
    metrics: {
      massKg,
      vTakeoff,
      jumpHeightIm,
      jumpHeightFt,
      heightDiff,
      flightTime,
      timeToTakeoff,
      rsiMod,
      cmDepthM,
      unweightingImpulse,
      brakingImpulse,
      propulsiveImpulse,
      netImpulse,
      peakPropulsiveForce,
      peakLandingForce,
      peakLandingBw: peakLandingForce / bwUsed,
      landingLoadingRateBwS,
      landingNetImpulse,
      landingDurationMs: (time[landEndIdx] - time[landingIdx]) * 1000,
      unweightingDuration: tPeakNegVel - tOnset,
      brakingDuration: tLowestCom - tPeakNegVel,
      propulsionDuration: tTakeoff - tLowestCom,
      eccentricDuration: tLowestCom - tOnset,
    },
    phasesCore,
    phasesAdvanced,
    hasFlight,
  };
}

/**
 * Butterworth Low-Pass Filter (Single-Pass & Zero-Lag Dual-Pass `filtfilt`),
 * Winter's (2009) Dual-Pass Cutoff Correction, Winter's Residual Analysis,
 * Frequency Response, and Central-Difference Differentiation.
 *
 * Pure ES module (zero DOM dependencies) for Node testing and browser apps.
 */

/**
 * Compute Winter's (2009) dual-pass cutoff correction factor C so that applying
 * `passes` passes of a single-pass `singleOrder` Butterworth filter yields an
 * exact -3 dB (-3.01 dB, gain 0.7071) cutoff at the requested `fc`.
 *
 * For singleOrder = 2, passes = 2 (effective 4th-order zero-lag):
 *   C = (2^(1/2) - 1)^(-1/4) ≈ 1.24658  (i.e. fc_adj = fc / 0.8022)
 */
export function winterCutoffCorrection(singleOrder = 2, passes = 2) {
  if (passes <= 1) return 1;
  return Math.pow(Math.pow(2, 1 / passes) - 1, -1 / (2 * singleOrder));
}

/**
 * Design cascaded 1st/2nd-order digital low-pass Butterworth sections via
 * bilinear transform with exact frequency pre-warping.
 */
export function designLowpassButterworthSections(cutoffHz, sampleRate, singleOrder = 2) {
  const nyquist = sampleRate / 2;
  const fc = Math.max(0.05, Math.min(nyquist * 0.94, cutoffHz));
  const K = Math.tan((Math.PI * fc) / sampleRate);
  const K2 = K * K;
  const sections = [];

  if (singleOrder === 1) {
    const norm = 1 / (1 + K);
    sections.push({
      b0: K * norm,
      b1: K * norm,
      b2: 0,
      a1: (K - 1) * norm,
      a2: 0,
    });
    return sections;
  }

  const numBiquads = Math.floor(singleOrder / 2);
  for (let m = 0; m < numBiquads; m++) {
    // Butterworth left-half-plane pole angles: cos(theta_m) gives damping coefficient q_m = 2 cos(theta_m)
    const theta = (Math.PI * (2 * m + 1)) / (2 * singleOrder);
    const q = 2 * Math.cos(theta);
    const norm = 1 / (1 + q * K + K2);
    const b0 = K2 * norm;
    sections.push({
      b0,
      b1: 2 * b0,
      b2: b0,
      a1: 2 * (K2 - 1) * norm,
      a2: (1 - q * K + K2) * norm,
    });
  }
  return sections;
}

function filterSectionForward(x, sec) {
  const n = x.length;
  const y = new Float64Array(n);
  const { b0, b1, b2, a1, a2 } = sec;
  // Initialise steady-state memory at x[0] so constant signals have zero start transient
  const x0 = x[0];
  let x1 = x0;
  let x2 = x0;
  let y1 = x0;
  let y2 = x0;

  for (let i = 0; i < n; i++) {
    const xi = x[i];
    const yi = b0 * xi + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2;
    y[i] = yi;
    x2 = x1;
    x1 = xi;
    y2 = y1;
    y1 = yi;
  }
  return y;
}

function applySectionsForward(x, sections) {
  let cur = x;
  for (const sec of sections) {
    cur = filterSectionForward(cur, sec);
  }
  return cur;
}

function oddReflectPad(signal, padLen) {
  const n = signal.length;
  const p = Math.min(padLen, n - 1);
  const out = new Float64Array(n + 2 * p);
  const first = signal[0];
  const last = signal[n - 1];

  for (let i = 0; i < p; i++) {
    out[i] = 2 * first - signal[p - i];
  }
  for (let i = 0; i < n; i++) {
    out[p + i] = signal[i];
  }
  for (let i = 0; i < p; i++) {
    out[p + n + i] = 2 * last - signal[n - 2 - i];
  }
  return { padded: out, padLen: p };
}

/**
 * Single-pass causal Butterworth low-pass filter (introduces phase lag).
 */
export function butterworthSinglePass(signal, sampleRate, cutoffHz, order = 2) {
  const n = signal.length;
  if (n < 4) return Array.from(signal);
  const sections = designLowpassButterworthSections(cutoffHz, sampleRate, order);
  const padLen = Math.min(n - 1, Math.max(24, Math.round((3 * sampleRate) / Math.max(1, cutoffHz))));
  const { padded, padLen: p } = oddReflectPad(signal, padLen);
  const filtered = applySectionsForward(padded, sections);
  return Array.from(filtered.subarray(p, p + n));
}

/**
 * Zero-lag dual-pass Butterworth low-pass filter (`filtfilt`).
 * `effectiveOrder` must be 2, 4, or 8 (implemented as 1st, 2nd, or 4th order applied forward + backward).
 * By default applies Winter's (2009) dual-pass cutoff correction so -3 dB sits exactly at `cutoffHz`.
 */
export function butterworthDualPass(
  signal,
  sampleRate,
  cutoffHz,
  { effectiveOrder = 4, applyWinterCorrection = true } = {}
) {
  const n = signal.length;
  if (n < 4) return Array.from(signal);

  const singleOrder = Math.max(1, Math.round(effectiveOrder / 2));
  const correction = applyWinterCorrection ? winterCutoffCorrection(singleOrder, 2) : 1;
  const nyquist = sampleRate / 2;
  const adjCutoff = Math.min(nyquist * 0.94, cutoffHz * correction);

  const sections = designLowpassButterworthSections(adjCutoff, sampleRate, singleOrder);
  const padLen = Math.min(n - 1, Math.max(30, Math.round((3 * sampleRate) / Math.max(1, cutoffHz))));
  const { padded, padLen: p } = oddReflectPad(signal, padLen);

  // Forward pass
  const fwd = applySectionsForward(padded, sections);

  // Reverse
  const revIn = new Float64Array(fwd.length);
  for (let i = 0; i < fwd.length; i++) {
    revIn[i] = fwd[fwd.length - 1 - i];
  }

  // Backward pass
  const revOut = applySectionsForward(revIn, sections);

  // Un-reverse and un-pad
  const out = new Array(n);
  const total = revOut.length;
  for (let i = 0; i < n; i++) {
    out[i] = revOut[total - 1 - (p + i)];
  }
  return out;
}

/**
 * Analytical magnitude response |H(f)| of the dual-pass Butterworth filter
 * across frequencies `freqsHz`, useful for Bode/roll-off inspection.
 */
export function butterworthMagnitudeResponse(freqsHz, cutoffHz, { effectiveOrder = 4, applyWinterCorrection = true } = {}) {
  const singleOrder = Math.max(1, Math.round(effectiveOrder / 2));
  const correction = applyWinterCorrection ? winterCutoffCorrection(singleOrder, 2) : 1;
  const fcAdj = cutoffHz * correction;
  return freqsHz.map((f) => {
    const ratio = f / Math.max(1e-6, fcAdj);
    const magSingle = 1 / Math.sqrt(1 + Math.pow(ratio, 2 * singleOrder));
    const magDual = magSingle * magSingle;
    return {
      freq: f,
      gain: magDual,
      db: 20 * Math.log10(Math.max(1e-6, magDual)),
    };
  });
}

/**
 * Central-difference numerical derivative dy/dt (forward/backward difference at endpoints).
 */
export function centralDifference(time, y) {
  const n = Math.min(time.length, y.length);
  const d = new Array(n).fill(0);
  if (n < 2) return d;
  d[0] = (y[1] - y[0]) / Math.max(1e-9, time[1] - time[0]);
  for (let i = 1; i < n - 1; i++) {
    d[i] = (y[i + 1] - y[i - 1]) / Math.max(1e-9, time[i + 1] - time[i - 1]);
  }
  d[n - 1] = (y[n - 1] - y[n - 2]) / Math.max(1e-9, time[n - 1] - time[n - 2]);
  return d;
}

/**
 * Root-mean-square residual between raw and filtered signals.
 */
export function rmsResidual(raw, filtered) {
  const n = Math.min(raw.length, filtered.length);
  if (n === 0) return 0;
  let sumSq = 0;
  for (let i = 0; i < n; i++) {
    const diff = raw[i] - filtered[i];
    sumSq += diff * diff;
  }
  return Math.sqrt(sumSq / n);
}

/**
 * Winter's (2009) Residual Analysis across cutoff frequencies.
 * Fits a linear asymptote to the high-frequency noise region [fitMinHz, fitMaxHz],
 * projects back to f = 0 Hz (intercept R0), and solves for optimal cutoff fc_opt
 * where R(fc_opt) = R0.
 */
export function computeWinterResidual(
  signal,
  sampleRate,
  {
    effectiveOrder = 4,
    maxFreqHz = null,
    stepHz = null,
    fitMinHz = null,
    fitMaxHz = null,
  } = {}
) {
  const nyquist = sampleRate / 2;
  const fMax = Math.min(nyquist * 0.44, maxFreqHz || (sampleRate <= 150 ? 25 : sampleRate <= 300 ? 40 : 80));
  const step = stepHz || (fMax <= 30 ? 0.5 : fMax <= 50 ? 1 : 2);

  const freqs = [];
  const residuals = [];
  for (let fc = Math.max(1, step); fc <= fMax + 1e-6; fc += step) {
    const filt = butterworthDualPass(signal, sampleRate, fc, { effectiveOrder, applyWinterCorrection: true });
    freqs.push(Number(fc.toFixed(2)));
    residuals.push(rmsResidual(signal, filt));
  }

  // Linear noise asymptote fit on high-frequency tail
  const loFit = fitMinHz !== null ? fitMinHz : fMax * 0.52;
  const hiFit = fitMaxHz !== null ? fitMaxHz : fMax;

  const fitPts = [];
  for (let i = 0; i < freqs.length; i++) {
    if (freqs[i] >= loFit && freqs[i] <= hiFit) {
      fitPts.push({ x: freqs[i], y: residuals[i] });
    }
  }
  // Fallback to last 4 points if narrow range
  if (fitPts.length < 3) {
    fitPts.length = 0;
    for (let i = Math.max(0, freqs.length - 5); i < freqs.length; i++) {
      fitPts.push({ x: freqs[i], y: residuals[i] });
    }
  }

  let sx = 0;
  let sy = 0;
  let sxx = 0;
  let sxy = 0;
  for (const p of fitPts) {
    sx += p.x;
    sy += p.y;
    sxx += p.x * p.x;
    sxy += p.x * p.y;
  }
  const m = fitPts.length;
  const denom = m * sxx - sx * sx || 1;
  const slope = (m * sxy - sx * sy) / denom;
  const intercept = Math.max(0, (sy - slope * sx) / m);

  // Project intercept horizontally across residual curve to find optimal fc where R(fc) = intercept
  let optimalFc = freqs[0];
  let found = false;
  for (let i = 0; i < freqs.length - 1; i++) {
    const r0 = residuals[i];
    const r1 = residuals[i + 1];
    if (r0 >= intercept && r1 <= intercept) {
      const frac = r0 === r1 ? 0 : (r0 - intercept) / (r0 - r1);
      optimalFc = freqs[i] + frac * (freqs[i + 1] - freqs[i]);
      found = true;
      break;
    }
  }
  if (!found) {
    // Pick frequency closest to intercept
    let bestErr = Infinity;
    for (let i = 0; i < freqs.length; i++) {
      const err = Math.abs(residuals[i] - intercept);
      if (err < bestErr) {
        bestErr = err;
        optimalFc = freqs[i];
      }
    }
  }

  return {
    freqs,
    residuals,
    fitMinHz: loFit,
    fitMaxHz: hiFit,
    slope,
    intercept,
    optimalFc,
  };
}

/**
 * Deterministic Gaussian PRNG for reproducible synthetic biomechanics signals.
 */
function createGaussianRng(seed = 9001) {
  let a = seed >>> 0;
  const nextU = () => {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return () => {
    const u1 = Math.max(1e-9, nextU());
    const u2 = nextU();
    return Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
  };
}

/**
 * Generate realistic biomechanical signals with known clean ground truth + controllable noise.
 */
export function generateFilteringSignal(
  preset = 'gait-kinematics',
  { noiseAmplitude = null, seed = 2026 } = {}
) {
  const randn = createGaussianRng(seed);

  if (preset === 'impact-grf') {
    // Running vertical GRF (1000 Hz): active stance peak + sharp 18–25 Hz passive heel-strike transient
    const sampleRate = 1000;
    const duration = 0.85;
    const n = Math.floor(duration * sampleRate) + 1;
    const time = new Array(n);
    const clean = new Array(n);
    const raw = new Array(n);
    const noiseSd = noiseAmplitude !== null ? noiseAmplitude : 22;

    for (let i = 0; i < n; i++) {
      const t = i / sampleRate;
      time[i] = t;
      // Stance window: 0.20 s to 0.46 s (260 ms ground contact)
      let f = 0;
      if (t >= 0.20 && t <= 0.46) {
        const u = (t - 0.20) / 0.26;
        // Active propulsion dome (~2.5 BW ≈ 1850 N)
        const active = 1850 * Math.pow(Math.sin(Math.PI * u), 1.35);
        // Passive heel-strike impact transient at t = 0.224 s (~1450 N sharp spike)
        const impact = 1150 * Math.exp(-Math.pow((t - 0.226) / 0.011, 2));
        f = active + impact;
      }
      clean[i] = f;
      raw[i] = f + randn() * noiseSd;
    }

    return {
      time,
      clean,
      raw,
      sampleRate,
      unit: 'N',
      deriv1Unit: 'N·s⁻¹',
      deriv2Unit: 'N·s⁻²',
      yLabel: 'Vertical GRF, Fz (N)',
      deriv1Label: 'Loading Rate, dFz/dt (N·s⁻¹)',
      deriv2Label: '2nd Derivative (N·s⁻²)',
      defaultCutoff: 35,
      recommendedMaxResidualFreq: 90,
      noiseSd,
    };
  }

  if (preset === 'kick-whip') {
    // Rapid distal knee extension angle in football kicking (200 Hz)
    const sampleRate = 200;
    const duration = 1.1;
    const n = Math.floor(duration * sampleRate) + 1;
    const time = new Array(n);
    const clean = new Array(n);
    const raw = new Array(n);
    const noiseSd = noiseAmplitude !== null ? noiseAmplitude : 1.1;

    for (let i = 0; i < n; i++) {
      const t = i / sampleRate;
      time[i] = t;
      // Backswing flexion followed by explosive extension snap around t = 0.55 s
      const backswing = 42 + 48 * Math.exp(-Math.pow((t - 0.36) / 0.14, 2));
      const snap = -74 * (1 / (1 + Math.exp(-(t - 0.53) / 0.022)));
      const follow = 32 * (1 / (1 + Math.exp(-(t - 0.68) / 0.045)));
      const deg = 18 + backswing + snap + follow;
      clean[i] = deg;
      raw[i] = deg + randn() * noiseSd;
    }

    return {
      time,
      clean,
      raw,
      sampleRate,
      unit: 'deg',
      deriv1Unit: 'deg·s⁻¹',
      deriv2Unit: 'deg·s⁻²',
      yLabel: 'Knee Flexion Angle (deg)',
      deriv1Label: 'Angular Velocity (deg·s⁻¹)',
      deriv2Label: 'Angular Acceleration (deg·s⁻²)',
      defaultCutoff: 14,
      recommendedMaxResidualFreq: 40,
      noiseSd,
    };
  }

  // Default: 'gait-kinematics' — Classic Winter (2009) sagittal knee flexion angle during walking (100 Hz)
  const sampleRate = 100;
  const duration = 2.0;
  const n = Math.floor(duration * sampleRate) + 1;
  const time = new Array(n);
  const clean = new Array(n);
  const raw = new Array(n);
  const noiseSd = noiseAmplitude !== null ? noiseAmplitude : 1.4;

  for (let i = 0; i < n; i++) {
    const t = i / sampleRate;
    time[i] = t;
    const w = 2 * Math.PI * 0.95; // ~0.95 Hz stride frequency
    // Realistic human gait knee flexion harmonic synthesis (stance loading + swing peak ~62 deg)
    const angle =
      23.5
      - 16.5 * Math.cos(w * t + 0.5)
      + 17.0 * Math.sin(2 * w * t - 0.9)
      + 6.2 * Math.cos(3 * w * t - 0.4)
      - 2.4 * Math.sin(4 * w * t + 0.3);
    clean[i] = angle;
    raw[i] = angle + randn() * noiseSd;
  }

  return {
    time,
    clean,
    raw,
    sampleRate,
    unit: 'deg',
    deriv1Unit: 'deg·s⁻¹',
    deriv2Unit: 'deg·s⁻²',
    yLabel: 'Sagittal Knee Angle (deg)',
    deriv1Label: 'Angular Velocity (deg·s⁻¹)',
    deriv2Label: 'Angular Acceleration (deg·s⁻²)',
    defaultCutoff: 6,
    recommendedMaxResidualFreq: 25,
    noiseSd,
  };
}

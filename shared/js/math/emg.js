/**
 * Surface EMG (sEMG) Signal Generation, SENIAM Processing Pipeline, and FFT PSD
 * Stages:
 *  1. Raw sEMG (+ optional DC offset, <10 Hz motion artefact, 50 Hz UK mains hum)
 *  2. DC Offset Removal (mean subtraction)
 *  3. Bandpass Filter (default 20–450 Hz zero-lag 4th-order Butterworth, + optional 50 Hz notch)
 *  4. Full-Wave Rectification (|x|)
 *  5. Linear Envelope (zero-lag low-pass Butterworth or centred Moving RMS)
 *  6. %MVC Normalisation
 *
 * Pure ES module (zero DOM dependencies).
 */

import { mean } from './integration.js';
import { butterworthDualPass, winterCutoffCorrection } from './butterworth.js';

function createGaussianRng(seed = 5050) {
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

function oddReflectPad(signal, padLen) {
  const n = signal.length;
  const p = Math.min(padLen, n - 1);
  const out = new Float64Array(n + 2 * p);
  const first = signal[0];
  const last = signal[n - 1];
  for (let i = 0; i < p; i++) out[i] = 2 * first - signal[p - i];
  for (let i = 0; i < n; i++) out[p + i] = signal[i];
  for (let i = 0; i < p; i++) out[p + n + i] = 2 * last - signal[n - 2 - i];
  return { padded: out, padLen: p };
}

function filterBiquadForward(x, { b0, b1, b2, a1, a2 }) {
  const n = x.length;
  const y = new Float64Array(n);
  let x1 = 0;
  let x2 = 0;
  let y1 = 0;
  let y2 = 0;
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

function runZeroLagBiquad(signal, sec, padLen) {
  const n = signal.length;
  const { padded, padLen: p } = oddReflectPad(signal, padLen);
  const fwd = filterBiquadForward(padded, sec);
  const revIn = new Float64Array(fwd.length);
  for (let i = 0; i < fwd.length; i++) revIn[i] = fwd[fwd.length - 1 - i];
  const revOut = filterBiquadForward(revIn, sec);
  const out = new Array(n);
  const total = revOut.length;
  for (let i = 0; i < n; i++) out[i] = revOut[total - 1 - (p + i)];
  return out;
}

/**
 * Zero-lag 4th-order (2nd-order dual-pass) high-pass Butterworth filter
 * with Winter's dual-pass cutoff correction.
 */
export function butterworthHighpassDualPass(signal, sampleRate, cutoffHz) {
  const n = signal.length;
  if (n < 8 || cutoffHz <= 0) return Array.from(signal);
  // For high-pass dual-pass: single-pass cutoff shifts DOWN by 1 / C so -3 dB sits at cutoffHz
  const corr = winterCutoffCorrection(2, 2);
  const fcAdj = Math.max(0.5, Math.min(sampleRate * 0.45, cutoffHz / corr));
  const K = Math.tan((Math.PI * fcAdj) / sampleRate);
  const K2 = K * K;
  const q = Math.SQRT2;
  const norm = 1 / (1 + q * K + K2);
  const sec = {
    b0: norm,
    b1: -2 * norm,
    b2: norm,
    a1: 2 * (K2 - 1) * norm,
    a2: (1 - q * K + K2) * norm,
  };
  const padLen = Math.min(n - 1, Math.max(40, Math.round((2 * sampleRate) / Math.max(1, cutoffHz))));
  return runZeroLagBiquad(signal, sec, padLen);
}

/**
 * Zero-lag biquad notch filter (default 50 Hz UK mains interference).
 */
export function notchFilterDualPass(signal, sampleRate, notchHz = 50, qFactor = 12) {
  const n = signal.length;
  if (n < 8 || notchHz <= 0 || notchHz >= sampleRate / 2) return Array.from(signal);
  const w0 = (2 * Math.PI * notchHz) / sampleRate;
  const cosW0 = Math.cos(w0);
  const alpha = Math.sin(w0) / (2 * qFactor);
  const norm = 1 / (1 + alpha);
  const sec = {
    b0: norm,
    b1: -2 * cosW0 * norm,
    b2: norm,
    a1: -2 * cosW0 * norm,
    a2: (1 - alpha) * norm,
  };
  return runZeroLagBiquad(signal, sec, Math.min(n - 1, 100));
}

/**
 * Centred moving-window RMS envelope (Konrad, 2005).
 */
export function movingRmsEnvelope(signal, sampleRate, windowMs = 100) {
  const n = signal.length;
  const half = Math.max(1, Math.round(((windowMs / 1000) * sampleRate) / 2));
  // Prefix sum of squares for O(N) performance
  const prefix = new Float64Array(n + 1);
  for (let i = 0; i < n; i++) {
    prefix[i + 1] = prefix[i] + signal[i] * signal[i];
  }
  const out = new Array(n);
  for (let i = 0; i < n; i++) {
    const lo = Math.max(0, i - half);
    const hi = Math.min(n, i + half + 1);
    out[i] = Math.sqrt((prefix[hi] - prefix[lo]) / Math.max(1, hi - lo));
  }
  return out;
}

/**
 * Generate realistic 1000 Hz surface EMG trial (2 contraction bursts + controllable artefacts).
 */
export function generateSyntheticEmg({
  sampleRate = 1000,
  durationS = 4.0,
  dcOffsetMv = 0.12,
  motionArtefactMv = 0.35,
  mains50HzMv = 0.0,
  burst1PctMvc = 45,
  burst2PctMvc = 80,
  mvcPeakEnvMv = 0.45,
  emdMs = 55, // Electromechanical Delay (20–100 ms; excitation-contraction coupling + SEC stretch)
  seed = 2026,
} = {}) {
  const n = Math.floor(durationS * sampleRate) + 1;
  const time = new Array(n);
  const randn = createGaussianRng(seed);

  // Create unit physiological broadband sEMG carrier (30–280 Hz shaped spectrum)
  const white = new Array(n);
  for (let i = 0; i < n; i++) {
    time[i] = i / sampleRate;
    white[i] = randn();
  }
  const hpCarrier = butterworthHighpassDualPass(white, sampleRate, 35);
  const carrier = butterworthDualPass(hpCarrier, sampleRate, 240, { effectiveOrder: 4 });
  // Normalise carrier mean absolute value so rectified amplitude scales predictably with target %MVC
  let sumAbs = 0;
  for (let i = 0; i < n; i++) sumAbs += Math.abs(carrier[i]);
  const meanAbs = sumAbs / n || 1;

  // Smooth physiological activation profile: burst 1 (0.7–1.6 s) & burst 2 (2.2–3.2 s)
  const trueActivationPct = new Array(n);
  const cleanEmg = new Array(n);
  const raw = new Array(n);

  for (let i = 0; i < n; i++) {
    const t = time[i];
    const b1 =
      burst1PctMvc *
      (1 / (1 + Math.exp(-(t - 0.72) / 0.045))) *
      (1 / (1 + Math.exp((t - 1.58) / 0.055)));
    const b2 =
      burst2PctMvc *
      (1 / (1 + Math.exp(-(t - 2.18) / 0.04))) *
      (1 / (1 + Math.exp((t - 3.15) / 0.05)));
    const actPct = Math.min(100, b1 + b2);
    trueActivationPct[i] = actPct;

    const targetEnvMv = (actPct / 100) * mvcPeakEnvMv;
    // Slight baseline thermal noise (~0.008 mV)
    const emgVal = (carrier[i] / meanAbs) * targetEnvMv + randn() * 0.008;
    cleanEmg[i] = emgVal;

    // Artefacts: DC offset + slow cable-sway motion (<5 Hz) + UK 50 Hz mains (+ subtle 150 Hz harmonic)
    const motion =
      motionArtefactMv *
      (0.65 * Math.sin(2 * Math.PI * 1.35 * t + 0.4) + 0.35 * Math.sin(2 * Math.PI * 3.2 * t - 0.8));
    const mains =
      mains50HzMv * (Math.sin(2 * Math.PI * 50 * t) + 0.18 * Math.sin(2 * Math.PI * 150 * t + 0.5));

    raw[i] = emgVal + dcOffsetMv + motion + mains;
  }

  // Mechanical muscle force (%MVC) shifted by Electromechanical Delay (emdMs)
  // with realistic first-order excitation-contraction coupling dynamics (tau ≈ 45 ms)
  const delaySamples = Math.max(0, Math.round((emdMs / 1000) * sampleRate));
  const muscleForcePct = new Array(n).fill(0);
  const alphaForce = (1 / sampleRate) / (0.045 + 1 / sampleRate);
  for (let i = 1; i < n; i++) {
    const src = i >= delaySamples ? trueActivationPct[i - delaySamples] : 0;
    muscleForcePct[i] = muscleForcePct[i - 1] + alphaForce * (src - muscleForcePct[i - 1]);
  }

  return {
    time,
    raw,
    cleanEmg,
    trueActivationPct,
    muscleForcePct,
    emdMs,
    sampleRate,
    mvcPeakEnvMv,
  };
}

/**
 * Run the full 6-stage SENIAM surface EMG processing pipeline and return every intermediate stage.
 */
export function runEmgPipeline({
  time,
  raw,
  sampleRate = 1000,
  highpassHz = 20,
  lowpassHz = 450,
  applyNotch50Hz = false,
  envelopeMethod = 'butterworth', // 'butterworth' | 'rms'
  envelopeCutoffHz = 6,
  rmsWindowMs = 100,
  mvcReferenceMv = 0.45,
} = {}) {
  // Stage 1: Raw
  const stage1Raw = Array.from(raw);

  // Stage 2: DC Offset Removal (zero-mean)
  const dcMean = mean(stage1Raw);
  const stage2ZeroMean = stage1Raw.map((v) => v - dcMean);

  // Stage 3: Bandpass Filter (high-pass -> low-pass, plus optional 50 Hz UK mains notch)
  let stage3Bandpass = butterworthHighpassDualPass(stage2ZeroMean, sampleRate, highpassHz);
  if (lowpassHz < sampleRate * 0.48) {
    stage3Bandpass = butterworthDualPass(stage3Bandpass, sampleRate, lowpassHz, {
      effectiveOrder: 4,
      applyWinterCorrection: true,
    });
  }
  if (applyNotch50Hz) {
    stage3Bandpass = notchFilterDualPass(stage3Bandpass, sampleRate, 50, 12);
  }

  // Stage 4: Full-Wave Rectification
  const stage4Rectified = stage3Bandpass.map((v) => Math.abs(v));

  // Stage 5: Linear Envelope (low-pass Butterworth on rectified signal OR Moving RMS on bandpass signal)
  let stage5Envelope;
  if (envelopeMethod === 'rms') {
    stage5Envelope = movingRmsEnvelope(stage3Bandpass, sampleRate, rmsWindowMs);
  } else {
    const lp = butterworthDualPass(stage4Rectified, sampleRate, envelopeCutoffHz, {
      effectiveOrder: 4,
      applyWinterCorrection: true,
    });
    stage5Envelope = lp.map((v) => Math.max(0, v));
  }

  // Stage 6: %MVC Normalisation
  const mvcRef = Math.max(0.05, mvcReferenceMv);
  const stage6PctMvc = stage5Envelope.map((v) => (v / mvcRef) * 100);

  // Summary metrics
  const peakEnvMv = Math.max(...stage5Envelope);
  const peakPctMvc = Math.max(...stage6PctMvc);
  const baselineSamples = Math.min(stage5Envelope.length, Math.floor(0.5 * sampleRate));
  const baselineNoiseMv = mean(stage5Envelope, 0, baselineSamples);
  const snrDb = 20 * Math.log10(Math.max(1e-4, peakEnvMv) / Math.max(1e-4, baselineNoiseMv));

  return {
    time,
    stages: {
      1: stage1Raw,
      2: stage2ZeroMean,
      3: stage3Bandpass,
      4: stage4Rectified,
      5: stage5Envelope,
      6: stage6PctMvc,
    },
    metrics: {
      dcMean,
      peakEnvMv,
      peakPctMvc,
      baselineNoiseMv,
      snrDb,
    },
  };
}

/**
 * In-place Radix-2 Cooley–Tukey FFT (zero external dependencies) for Power Spectral Density.
 */
function fftRadix2(re, im) {
  const n = re.length;
  // Bit-reversal permutation
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      [re[i], re[j]] = [re[j], re[i]];
      [im[i], im[j]] = [im[j], im[i]];
    }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const half = len >> 1;
    const ang = (-2 * Math.PI) / len;
    const wRe = Math.cos(ang);
    const wIm = Math.sin(ang);
    for (let i = 0; i < n; i += len) {
      let curRe = 1;
      let curIm = 0;
      for (let j = 0; j < half; j++) {
        const uRe = re[i + j];
        const uIm = im[i + j];
        const vRe = re[i + j + half] * curRe - im[i + j + half] * curIm;
        const vIm = re[i + j + half] * curIm + im[i + j + half] * curRe;
        re[i + j] = uRe + vRe;
        im[i + j] = uIm + vIm;
        re[i + j + half] = uRe - vRe;
        im[i + j + half] = uIm - vIm;
        const nextRe = curRe * wRe - curIm * wIm;
        curIm = curRe * wIm + curIm * wRe;
        curRe = nextRe;
      }
    }
  }
}

/**
 * Compute one-sided Hann-windowed Power Spectral Density (PSD) plus
 * Median Frequency (MDF) and Mean Power Frequency (MNF).
 */
export function computePsd(signal, sampleRate = 1000) {
  const nRaw = signal.length;
  let nFft = 256;
  while (nFft < nRaw && nFft < 4096) nFft <<= 1;
  const len = Math.min(nRaw, nFft);

  const re = new Float64Array(nFft);
  const im = new Float64Array(nFft);
  const avg = mean(signal, 0, len);

  let winPower = 0;
  for (let i = 0; i < len; i++) {
    const w = 0.5 * (1 - Math.cos((2 * Math.PI * i) / Math.max(1, len - 1)));
    winPower += w * w;
    re[i] = (signal[i] - avg) * w;
  }

  fftRadix2(re, im);

  const half = nFft >> 1;
  const freqs = new Array(half + 1);
  const power = new Array(half + 1);
  const scale = 2 / (sampleRate * Math.max(1e-9, winPower));

  let totalPower = 0;
  let weightedSum = 0;
  for (let k = 0; k <= half; k++) {
    const f = (k * sampleRate) / nFft;
    const p = (re[k] * re[k] + im[k] * im[k]) * (k === 0 || k === half ? scale * 0.5 : scale);
    freqs[k] = f;
    power[k] = p;
    if (f >= 5) {
      totalPower += p;
      weightedSum += f * p;
    }
  }

  // Median Frequency (MDF) where cumulative power reaches 50%
  let cum = 0;
  let mdfHz = 0;
  const target = totalPower * 0.5;
  for (let k = 0; k <= half; k++) {
    if (freqs[k] < 5) continue;
    cum += power[k];
    if (cum >= target) {
      mdfHz = freqs[k];
      break;
    }
  }
  const mnfHz = totalPower > 0 ? weightedSum / totalPower : 0;

  return { freqs, power, mdfHz, mnfHz };
}

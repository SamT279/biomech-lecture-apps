import test from 'node:test';
import assert from 'node:assert/strict';
import {
  winterCutoffCorrection,
  butterworthDualPass,
  butterworthSinglePass,
  computeWinterResidual,
  centralDifference,
  rmsResidual,
  generateFilteringSignal,
} from '../shared/js/math/butterworth.js';

test('Winter dual-pass cutoff correction factor matches Winter (2009) 1/0.802 ≈ 1.2466', () => {
  const c4 = winterCutoffCorrection(2, 2); // 4th-order zero-lag
  assert.ok(Math.abs(c4 - 1.24658) < 0.001, `Expected ~1.2466, got ${c4}`);
  assert.equal(winterCutoffCorrection(2, 1), 1);
});

test('Dual-pass 4th-order Butterworth achieves exact -3 dB (0.7071) attenuation at fc with zero phase lag', () => {
  const fs = 500;
  const fc = 10;
  const n = 2000;
  const signal = new Array(n);
  for (let i = 0; i < n; i++) {
    signal[i] = Math.sin(2 * Math.PI * fc * (i / fs));
  }

  const dual = butterworthDualPass(signal, fs, fc, { effectiveOrder: 4, applyWinterCorrection: true });
  const single = butterworthSinglePass(signal, fs, fc, 2);

  // Measure steady-state amplitude & phase in central window [500..1500]
  let peakDual = 0;
  let corrZeroLag = 0;
  let energySig = 0;
  let energyDual = 0;
  for (let i = 500; i < 1500; i++) {
    if (Math.abs(dual[i]) > peakDual) peakDual = Math.abs(dual[i]);
    corrZeroLag += signal[i] * dual[i];
    energySig += signal[i] * signal[i];
    energyDual += dual[i] * dual[i];
  }

  // Exact -3 dB gain = 1/sqrt(2) ≈ 0.7071
  assert.ok(Math.abs(peakDual - Math.SQRT1_2) < 0.015, `Expected gain ~0.7071 at fc, got ${peakDual}`);

  // Cosine similarity at zero lag should be ~1.0 (zero phase shift!)
  const cosSimDual = corrZeroLag / Math.sqrt(energySig * energyDual);
  assert.ok(cosSimDual > 0.999, `Expected zero phase lag (cosSim > 0.999), got ${cosSimDual}`);

  // Single-pass filter at fc has 90° phase shift -> cosine similarity near 0!
  let corrSingle = 0;
  let energySingle = 0;
  for (let i = 500; i < 1500; i++) {
    corrSingle += signal[i] * single[i];
    energySingle += single[i] * single[i];
  }
  const cosSimSingle = corrSingle / Math.sqrt(energySig * energySingle);
  assert.ok(Math.abs(cosSimSingle) < 0.12, `Expected ~90 deg phase lag on single-pass at fc, got cosSim ${cosSimSingle}`);
});

test('Winter residual analysis identifies ~5–8 Hz optimal cutoff on noisy 100 Hz gait kinematics', () => {
  const sig = generateFilteringSignal('gait-kinematics', { noiseAmplitude: 1.5, seed: 42 });
  const res = computeWinterResidual(sig.raw, sig.sampleRate, { effectiveOrder: 4, maxFreqHz: 25 });

  assert.ok(res.optimalFc >= 4.0 && res.optimalFc <= 9.5, `Expected optimal fc in 4..9.5 Hz, got ${res.optimalFc}`);
  // Intercept should roughly estimate injected noise SD (~1.5 deg)
  assert.ok(res.intercept > 0.7 && res.intercept < 2.2, `Expected noise intercept ~1.5, got ${res.intercept}`);

  // Filtering at optimal fc dramatically improves 2nd-derivative (acceleration) accuracy vs raw
  const filt = butterworthDualPass(sig.raw, sig.sampleRate, res.optimalFc, { effectiveOrder: 4 });
  const accClean = centralDifference(sig.time, centralDifference(sig.time, sig.clean));
  const accRaw = centralDifference(sig.time, centralDifference(sig.time, sig.raw));
  const accFilt = centralDifference(sig.time, centralDifference(sig.time, filt));

  const errRaw = rmsResidual(accClean.slice(15, -15), accRaw.slice(15, -15));
  const errFilt = rmsResidual(accClean.slice(15, -15), accFilt.slice(15, -15));
  assert.ok(errFilt < errRaw * 0.1, `Expected filtered acceleration RMS (${errFilt}) << raw (${errRaw})`);
});

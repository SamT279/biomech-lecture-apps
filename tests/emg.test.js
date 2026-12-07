import test from 'node:test';
import assert from 'node:assert/strict';
import {
  generateSyntheticEmg,
  runEmgPipeline,
  butterworthHighpassDualPass,
  notchFilterDualPass,
  computePsd,
} from '../shared/js/math/emg.js';

test('sEMG high-pass filter removes <5 Hz motion artefact while preserving 100 Hz EMG band', () => {
  const fs = 1000;
  const n = 2000;
  const sig = new Array(n);
  for (let i = 0; i < n; i++) {
    const t = i / fs;
    sig[i] = 1.0 * Math.sin(2 * Math.PI * 2 * t) + 0.5 * Math.sin(2 * Math.PI * 100 * t);
  }
  const hp = butterworthHighpassDualPass(sig, fs, 20);
  // Measure 2 Hz vs 100 Hz power via PSD
  const psdBefore = computePsd(sig, fs);
  const psdAfter = computePsd(hp, fs);
  const idx2Hz = psdAfter.freqs.findIndex((f) => f >= 1.9);
  const idx100Hz = psdAfter.freqs.findIndex((f) => f >= 99.5);

  assert.ok(psdAfter.power[idx2Hz] < psdBefore.power[idx2Hz] * 0.005, '2 Hz motion artefact should be strongly attenuated');
  assert.ok(psdAfter.power[idx100Hz] > psdBefore.power[idx100Hz] * 0.9, '100 Hz EMG signal should pass cleanly');
});

test('50 Hz UK mains notch filter strongly attenuates 50 Hz interference peak', () => {
  const fs = 1000;
  const n = 2048;
  const sig = new Array(n);
  for (let i = 0; i < n; i++) {
    const t = i / fs;
    sig[i] = Math.sin(2 * Math.PI * 50 * t) + 0.4 * Math.sin(2 * Math.PI * 120 * t);
  }
  const notched = notchFilterDualPass(sig, fs, 50, 12);
  const psdBefore = computePsd(sig, fs);
  const psdAfter = computePsd(notched, fs);
  const i50 = psdAfter.freqs.findIndex((f) => Math.abs(f - 50) < 0.8);
  const i120 = psdAfter.freqs.findIndex((f) => Math.abs(f - 120) < 0.8);

  assert.ok(psdAfter.power[i50] < psdBefore.power[i50] * 0.01, '50 Hz UK mains peak should drop >20 dB');
  assert.ok(psdAfter.power[i120] > psdBefore.power[i120] * 0.9, '120 Hz EMG should remain intact');
});

test('Full 6-stage sEMG pipeline recovers realistic %MVC burst levels despite DC offset and motion artefact', () => {
  const trial = generateSyntheticEmg({
    dcOffsetMv: 0.25,
    motionArtefactMv: 0.55,
    mains50HzMv: 0.0,
    burst1PctMvc: 40,
    burst2PctMvc: 80,
    mvcPeakEnvMv: 0.45,
  });

  const out = runEmgPipeline({
    time: trial.time,
    raw: trial.raw,
    sampleRate: trial.sampleRate,
    highpassHz: 20,
    lowpassHz: 450,
    envelopeMethod: 'butterworth',
    envelopeCutoffHz: 6,
    mvcReferenceMv: trial.mvcPeakEnvMv,
  });

  // Stage 2 mean must be ~0
  const mean2 = out.stages[2].reduce((a, b) => a + b, 0) / out.stages[2].length;
  assert.ok(Math.abs(mean2) < 1e-6);
  // Stage 4 must be strictly non-negative
  assert.ok(out.stages[4].every((v) => v >= 0));
  // Stage 6 peak should reflect ~80% MVC burst cleanly
  assert.ok(out.metrics.peakPctMvc >= 60 && out.metrics.peakPctMvc <= 105, `Expected peak ~80% MVC, got ${out.metrics.peakPctMvc}`);
  assert.ok(out.metrics.snrDb > 15, `Expected clean SNR > 15 dB after bandpass, got ${out.metrics.snrDb}`);
});

test('Electromechanical Delay (EMD) shifts mechanical muscle force onset later than neural drive', () => {
  const trial = generateSyntheticEmg({ emdMs: 70, sampleRate: 1000 });
  const iEmgOnset = trial.trueActivationPct.findIndex((v) => v > 15);
  const iForceOnset = trial.muscleForcePct.findIndex((v) => v > 15);
  const lagMs = iForceOnset - iEmgOnset;
  assert.ok(lagMs >= 70 && lagMs <= 140, `Expected mechanical force lag >= 70 ms, got ${lagMs} ms`);
});

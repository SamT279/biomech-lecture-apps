import test from 'node:test';
import assert from 'node:assert/strict';
import { generateSyntheticCmj, analyseCmj } from '../shared/js/math/cmj.js';
import { GRAVITY } from '../shared/js/math/integration.js';

test('Clean textbook CMJ: Impulse-Momentum and Flight-Time jump heights agree closely', () => {
  const trial = generateSyntheticCmj({
    massKg: 75,
    targetJumpHeightM: 0.40,
    cmDepthM: 0.32,
    landingTuckM: 0.0,
    sampleRate: 1000,
    noiseSdN: 0.0,
  });

  const res = analyseCmj({
    time: trial.time,
    fz: trial.fz,
    sampleRate: trial.sampleRate,
    onsetMethod: '5sd',
    flightMethod: 'fixed',
    flightThresholdN: 10,
  });

  assert.equal(res.hasFlight, true);
  assert.ok(Math.abs(res.metrics.massKg - 75) < 0.05, `Expected mass ~75 kg, got ${res.metrics.massKg}`);
  assert.ok(Math.abs(res.metrics.jumpHeightIm - 0.40) < 0.01, `Expected h_IM ~0.40 m, got ${res.metrics.jumpHeightIm}`);
  assert.ok(Math.abs(res.metrics.jumpHeightFt - 0.40) < 0.01, `Expected h_FT ~0.40 m, got ${res.metrics.jumpHeightFt}`);
  assert.ok(Math.abs(res.metrics.heightDiff) < 0.012, `Expected |h_FT - h_IM| < 0.012 m, got ${res.metrics.heightDiff}`);

  // Conservation of momentum: eccentric braking impulse cancels unweighting impulse
  assert.ok(
    Math.abs(res.metrics.unweightingImpulse + res.metrics.brakingImpulse) < 3.0,
    `Expected unweighting + braking impulse ~0, got ${res.metrics.unweightingImpulse + res.metrics.brakingImpulse}`
  );
  // Core (4 phases) and Advanced (6 phases) structure
  assert.equal(res.phasesCore.length, 4);
  assert.equal(res.phasesAdvanced.length, 6);
});

test('Landing tuck inflates Flight-Time jump height while Impulse-Momentum remains accurate', () => {
  const trial = generateSyntheticCmj({
    massKg: 75,
    targetJumpHeightM: 0.38,
    cmDepthM: 0.30,
    landingTuckM: 0.09, // 9 cm knee tuck on landing
    sampleRate: 1000,
    noiseSdN: 0.5,
  });

  const res = analyseCmj({
    time: trial.time,
    fz: trial.fz,
    sampleRate: trial.sampleRate,
    onsetMethod: '5sd',
    flightMethod: 'fixed',
    flightThresholdN: 20,
  });

  assert.ok(Math.abs(res.metrics.jumpHeightIm - 0.38) < 0.015, `h_IM should stay ~0.38 m, got ${res.metrics.jumpHeightIm}`);
  assert.ok(res.metrics.jumpHeightFt > res.metrics.jumpHeightIm + 0.04, `h_FT (${res.metrics.jumpHeightFt}) should significantly exceed h_IM (${res.metrics.jumpHeightIm})`);
  assert.ok(res.metrics.heightDiff > 0.04);
});

test('Body weight error (+15 N) causes substantial Impulse-Momentum underestimation while Flight-Time is unaffected', () => {
  const trial = generateSyntheticCmj({
    massKg: 75,
    targetJumpHeightM: 0.38,
    cmDepthM: 0.32,
    landingTuckM: 0.0,
    sampleRate: 1000,
    noiseSdN: 0.5,
  });

  const clean = analyseCmj({ time: trial.time, fz: trial.fz, sampleRate: 1000, bwBiasN: 0 });
  const biased = analyseCmj({ time: trial.time, fz: trial.fz, sampleRate: 1000, bwBiasN: 15 });

  // Flight time does not depend on BW estimate
  assert.ok(Math.abs(biased.metrics.jumpHeightFt - clean.metrics.jumpHeightFt) < 0.002);
  // Overestimating BW makes net impulse artificially negative, shrinking v_TO and h_IM
  assert.ok(biased.metrics.jumpHeightIm < clean.metrics.jumpHeightIm - 0.035,
    `Expected +15 N BW bias to drop h_IM by >3.5 cm, dropped by ${(clean.metrics.jumpHeightIm - biased.metrics.jumpHeightIm).toFixed(4)} m`);
});

test('Onset threshold sensitivity: higher threshold shifts onset later and shortens time-to-takeoff', () => {
  const trial = generateSyntheticCmj({
    massKg: 80,
    targetJumpHeightM: 0.35,
    cmDepthM: 0.30,
    sampleRate: 1000,
    noiseSdN: 1.0,
  });

  const strict = analyseCmj({ time: trial.time, fz: trial.fz, sampleRate: 1000, onsetMethod: '5sd' });
  const coarse = analyseCmj({ time: trial.time, fz: trial.fz, sampleRate: 1000, onsetMethod: '5pct' });

  assert.ok(coarse.events.tOnset > strict.events.tOnset, '5% BW threshold should trigger later than 5 SD threshold');
  assert.ok(coarse.metrics.timeToTakeoff < strict.metrics.timeToTakeoff);
  assert.equal(GRAVITY, 9.81);
});

test('Stiff vs compliant landing preserves net landing impulse while slashing peak GRF and loading rate', () => {
  const stiffTrial = generateSyntheticCmj({ massKg: 75, targetJumpHeightM: 0.38, landingDurationS: 0.08, noiseSdN: 0.5 });
  const compTrial = generateSyntheticCmj({ massKg: 75, targetJumpHeightM: 0.38, landingDurationS: 0.28, noiseSdN: 0.5 });
  const stiff = analyseCmj({ time: stiffTrial.time, fz: stiffTrial.fz, sampleRate: 1000 });
  const comp = analyseCmj({ time: compTrial.time, fz: compTrial.fz, sampleRate: 1000 });

  // Peak force and loading rate are dramatically higher in stiff landing
  assert.ok(stiff.metrics.peakLandingForce > comp.metrics.peakLandingForce * 1.8);
  assert.ok(stiff.metrics.landingLoadingRateBwS > comp.metrics.landingLoadingRateBwS * 2.5);
  // Net landing impulse is conserved (~m * v_land) across both styles
  const impDiffPct = Math.abs(stiff.metrics.landingNetImpulse - comp.metrics.landingNetImpulse) / stiff.metrics.landingNetImpulse;
  assert.ok(impDiffPct < 0.15, `Expected similar landing impulse, stiff=${stiff.metrics.landingNetImpulse.toFixed(1)}, comp=${comp.metrics.landingNetImpulse.toFixed(1)}`);
});

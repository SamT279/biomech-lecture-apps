import test from 'node:test';
import assert from 'node:assert/strict';
import { solveCodMechanics } from '../shared/js/math/cod.js';

test('Wide foot plant, dynamic knee valgus, and lateral trunk lean dramatically elevate KAM and CMAS', () => {
  const safe = solveCodMechanics({
    bodyMassKg: 72,
    approachSpeedMs: 5.0,
    cutAngleDeg: 90,
    pfcBrakingShare: 0.58,
    footPlantWidthM: 0.24,
    kneeValgusDeg: 2,
    trunkLeanDeg: -6,
    kneeFlexDeg: 52,
  });
  const risky = solveCodMechanics({
    bodyMassKg: 72,
    approachSpeedMs: 5.8,
    cutAngleDeg: 90,
    pfcBrakingShare: 0.22,
    footPlantWidthM: 0.46,
    kneeValgusDeg: 17,
    trunkLeanDeg: 16,
    kneeFlexDeg: 22,
  });

  assert.ok(risky.metrics.kamNm > safe.metrics.kamNm * 2.2, `Expected risky KAM (${risky.metrics.kamNm}) >> safe (${safe.metrics.kamNm})`);
  assert.ok(risky.metrics.cmas >= 7 && safe.metrics.cmas <= 3);
  assert.equal(risky.metrics.riskTier.level, 'alert');
  assert.equal(safe.metrics.riskTier.level, 'good');
});

test('Shifting braking into Penultimate Foot Contact (PFC) lowers Final Foot Contact braking and KAM', () => {
  const lowPfc = solveCodMechanics({ pfcBrakingShare: 0.20, footPlantWidthM: 0.36, kneeValgusDeg: 10 });
  const highPfc = solveCodMechanics({ pfcBrakingShare: 0.60, footPlantWidthM: 0.36, kneeValgusDeg: 10 });

  assert.ok(highPfc.metrics.pfcToFfcRatio > lowPfc.metrics.pfcToFfcRatio * 3);
  assert.ok(highPfc.metrics.peakBrakeFfcBw < lowPfc.metrics.peakBrakeFfcBw);
  assert.ok(highPfc.metrics.kamNm < lowPfc.metrics.kamNm);
});

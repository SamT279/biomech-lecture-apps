import test from 'node:test';
import assert from 'node:assert/strict';
import { solveBicepsCurl, solveSquat, solveDeadlift } from '../shared/js/math/joint-moments.js';

test('Biceps Curl: 90 deg maximises external moment arm and exhibits 3rd-class lever force multiplication', () => {
  const at90 = solveBicepsCurl({ bodyMassKg: 75, statureM: 1.75, loadMassKg: 10, elbowFlexDeg: 90, insertionDistM: 0.045 });
  const at30 = solveBicepsCurl({ bodyMassKg: 75, statureM: 1.75, loadMassKg: 10, elbowFlexDeg: 30, insertionDistM: 0.045 });
  const at135 = solveBicepsCurl({ bodyMassKg: 75, statureM: 1.75, loadMassKg: 10, elbowFlexDeg: 135, insertionDistM: 0.045 });

  // Maximum external moment occurs at 90 deg (horizontal forearm)
  assert.ok(at90.moments.elbowExternal > at30.moments.elbowExternal * 1.8);
  assert.ok(at90.moments.elbowExternal > at135.moments.elbowExternal * 1.2);

  // Exact static equilibrium check: F_muscle * d_muscle === M_external
  assert.ok(Math.abs(at90.forces.fMuscle * at90.momentArms.dMuscle - at90.moments.elbowExternal) < 1e-6);

  // 3rd-class lever: biceps tension >> dumbbell weight (typically 7–9×)
  assert.ok(at90.forces.fMuscle > at90.forces.wLoad * 6, `Expected F_biceps > 6× load, got ${at90.forces.fMuscle} vs ${at90.forces.wLoad}`);
  assert.ok(at90.metrics.mechanicalAdvantage < 0.25);
});

test('Back Squat: shifting from upright (high-bar) to hip-dominant (low-bar) increases Hip:Knee moment ratio', () => {
  const upright = solveSquat({
    bodyMassKg: 80,
    loadMassKg: 100,
    kneeFlexDeg: 95,
    trunkLeanDeg: 18,
    shinAngleDeg: 30,
  });
  const hipDominant = solveSquat({
    bodyMassKg: 80,
    loadMassKg: 100,
    kneeFlexDeg: 95,
    trunkLeanDeg: 50,
    shinAngleDeg: 10,
  });

  assert.ok(hipDominant.moments.hipTotal > upright.moments.hipTotal, 'Forward trunk lean must increase hip moment');
  assert.ok(upright.moments.kneeTotal > hipDominant.moments.kneeTotal, 'Forward shin/knee travel must increase knee moment');
  assert.ok(hipDominant.metrics.hipKneeRatio > upright.metrics.hipKneeRatio * 1.8);
});

test('Deadlift: moving bar away from shins & leaning forward dramatically raises L5/S1 disc compression', () => {
  const goodForm = solveDeadlift({
    bodyMassKg: 75,
    loadMassKg: 60,
    trunkAngleDeg: 30,
    barForwardOffsetM: 0.02,
  });
  const poorForm = solveDeadlift({
    bodyMassKg: 75,
    loadMassKg: 60,
    trunkAngleDeg: 75,
    barForwardOffsetM: 0.22,
  });

  // Static equilibrium check: F_erector * r_erector === M_L5S1
  assert.ok(Math.abs(goodForm.forces.fErector * goodForm.momentArms.rErector - goodForm.moments.l5s1Total) < 1e-6);

  assert.ok(poorForm.moments.l5s1Total > goodForm.moments.l5s1Total * 2.0);
  assert.ok(poorForm.forces.discCompression > goodForm.forces.discCompression + 2500);
  assert.equal(poorForm.metrics.aboveNioshLimit, true);
});

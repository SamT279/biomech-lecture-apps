import test from 'node:test';
import assert from 'node:assert/strict';
import {
  optimalVacuumAngleDeg,
  solveProjectileVacuum,
  solveProjectileDrag,
  computeReleaseSensitivity,
} from '../shared/js/math/projectile.js';
import { GRAVITY } from '../shared/js/math/integration.js';

test('Level-ground vacuum projectile matches classic v0^2 * sin(2*theta) / g and 45 deg optimum', () => {
  const opt = optimalVacuumAngleDeg(20, 0, 0);
  assert.ok(Math.abs(opt - 45) < 1e-6);

  const res = solveProjectileVacuum({ speedMs: 20, angleDeg: 45, releaseHeightM: 0, landingHeightM: 0 });
  const expectedRange = (20 * 20) / GRAVITY;
  assert.ok(Math.abs(res.rangeM - expectedRange) < 1e-6);
  assert.ok(Math.abs(res.apexHeightM - (20 * 20 * 0.5) / (2 * GRAVITY)) < 1e-6);
});

test('Elevated release (Shot Put, h0 = 2.1 m) puts optimal release angle cleanly below 45 deg', () => {
  const opt = optimalVacuumAngleDeg(13.5, 2.1, 0);
  assert.ok(opt > 40 && opt < 43.5, `Expected shot put opt angle ~42 deg, got ${opt}`);

  const atOpt = solveProjectileVacuum({ speedMs: 13.5, angleDeg: opt, releaseHeightM: 2.1 });
  const at45 = solveProjectileVacuum({ speedMs: 13.5, angleDeg: 45, releaseHeightM: 2.1 });
  assert.ok(atOpt.rangeM > at45.rangeM, 'Optimal angle (<45 deg) must out-throw 45 deg from elevated release');
});

test('RK4 aerodynamic drag barely affects dense shot put but strongly shortens light football & shuttlecock', () => {
  // Shot put: 7.26 kg steel sphere
  const shotVac = solveProjectileVacuum({ speedMs: 13.5, angleDeg: 42, releaseHeightM: 2.1 });
  const shotDrag = solveProjectileDrag({
    speedMs: 13.5,
    angleDeg: 42,
    releaseHeightM: 2.1,
    massKg: 7.26,
    areaM2: Math.PI * 0.06 * 0.06,
    dragCoeff: 0.47,
  });
  const shotLossPct = ((shotVac.rangeM - shotDrag.rangeM) / shotVac.rangeM) * 100;
  assert.ok(shotLossPct > 0 && shotLossPct < 2.0, `Expected shot put drag loss <2%, got ${shotLossPct}%`);

  // Football long kick: 0.43 kg, r = 0.11 m
  const ballVac = solveProjectileVacuum({ speedMs: 26, angleDeg: 38, releaseHeightM: 0.1 });
  const ballDrag = solveProjectileDrag({
    speedMs: 26,
    angleDeg: 38,
    releaseHeightM: 0.1,
    massKg: 0.43,
    areaM2: Math.PI * 0.11 * 0.11,
    dragCoeff: 0.25,
  });
  const ballLossPct = ((ballVac.rangeM - ballDrag.rangeM) / ballVac.rangeM) * 100;
  assert.ok(ballLossPct > 18 && ballLossPct < 45, `Expected football drag loss ~20–40%, got ${ballLossPct}%`);
});

test('Release sensitivity: +5% release speed outperforms +5% release height by a huge margin', () => {
  const sens = computeReleaseSensitivity({ speedMs: 13.5, angleDeg: 42, releaseHeightM: 2.1 }, false);
  assert.ok(sens.deltaSpeedM > sens.deltaHeightM * 5, 'Speed sensitivity should vastly exceed height sensitivity');
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { simulateIsokineticTest, classifySapegaAsymmetry, hillVelocityFactor } from '../shared/js/math/isokinetic.js';

test('Hill torque-velocity relationship: concentric torque falls with speed while eccentric exceeds isometric', () => {
  const t60 = hillVelocityFactor(60);
  const t180 = hillVelocityFactor(180);
  const t300 = hillVelocityFactor(300);
  const tEcc = hillVelocityFactor(-60);

  assert.ok(tEcc > 1.05, 'Eccentric torque should exceed isometric');
  assert.ok(t60 > t180 && t180 > t300, 'Concentric torque must decrease as angular velocity rises');
});

test('Disabling Gravity Compensation underestimates quadriceps, overestimates hamstrings, and inflates H:Q ratio', () => {
  const compOn = simulateIsokineticTest({ bodyMassKg: 75, velocityDegS: 180, gravityCompOn: true });
  const compOff = simulateIsokineticTest({ bodyMassKg: 75, velocityDegS: 180, gravityCompOn: false });

  assert.ok(compOff.metrics.quad.peak < compOn.metrics.quad.peak - 5, 'Uncorrected quad peak should drop');
  assert.ok(compOff.metrics.ham.peak > compOn.metrics.ham.peak + 5, 'Uncorrected ham peak should rise');
  assert.ok(
    compOff.metrics.hqConventional > compOn.metrics.hqConventional + 0.08,
    `Expected inflated H:Q without gravity comp (${compOff.metrics.hqConventional.toFixed(2)} vs ${compOn.metrics.hqConventional.toFixed(2)})`
  );
});

test('Sapega (1990) asymmetry classification maps <10%, 10–20%, and >20% accurately', () => {
  assert.equal(classifySapegaAsymmetry(6).level, 'good');
  assert.equal(classifySapegaAsymmetry(15).level, 'warn');
  assert.equal(classifySapegaAsymmetry(24).level, 'alert');
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { solveTissueLoading, TISSUES } from '../shared/js/math/tissue-mechanics.js';

test('Stress equals F / A and halving cross-sectional area doubles stress', () => {
  const wide = solveTissueLoading({ tissueId: 'tendon', loadMode: 'tension', forceN: 2000, areaMm2: 100 });
  const narrow = solveTissueLoading({ tissueId: 'tendon', loadMode: 'tension', forceN: 2000, areaMm2: 50 });

  assert.ok(Math.abs(wide.metrics.appliedStressMpa - 20) < 1e-6);
  assert.ok(Math.abs(narrow.metrics.appliedStressMpa - 40) < 1e-6);
});

test('Bone is much stiffer and more brittle than Ligament; plastic loading creates permanent set', () => {
  const bone = solveTissueLoading({ tissueId: 'bone', loadMode: 'tension', forceN: 20000, areaMm2: 320 });
  const ligPlastic = solveTissueLoading({ tissueId: 'ligament', loadMode: 'tension', forceN: 1450, areaMm2: 45 });

  assert.ok(bone.metrics.effectiveModulusMpa > ligPlastic.metrics.effectiveModulusMpa * 25);
  assert.ok(TISSUES.ligament.failureStrainPct > TISSUES.bone.failureStrainPct * 5);
  assert.equal(ligPlastic.metrics.regime.id, 'plastic');
  assert.ok(ligPlastic.metrics.permanentSetPct > 0.5, 'Plastic loading must leave permanent set');
});

test('Poisson effect: compression produces positive transverse bulge while tension narrows specimen', () => {
  const discComp = solveTissueLoading({ tissueId: 'disc', loadMode: 'compression', forceN: 3200, areaMm2: 1400 });
  const tendTens = solveTissueLoading({ tissueId: 'tendon', loadMode: 'tension', forceN: 3000, areaMm2: 80 });

  assert.ok(discComp.metrics.transverseStrainPct > 0, 'Compressed lumbar disc must bulge laterally (+transverse strain)');
  assert.ok(tendTens.metrics.transverseStrainPct < 0, 'Stretched tendon must narrow laterally (-transverse strain)');
});

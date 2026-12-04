import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { parseForceCsv } from '../shared/js/csv-parser.js';
import { analyseCmj } from '../shared/js/math/cmj.js';

test('Parses Kistler BioWare / MARS tab-delimited multi-line metadata export', () => {
  const kistlerSample = [
    'BioWare Version:\t5.4.8.0',
    'Measurement:\tCMJ_Trial_01',
    'Sampling Rate [Hz]:\t1000',
    'Plate Type:\t9286BA',
    '',
    'abs time (s)\tFx\tFy\tFz',
    '(s)\t(N)\t(N)\t(N)',
    '0.000\t1.2\t-0.5\t740.1',
    '0.001\t1.1\t-0.4\t740.4',
    '0.002\t1.3\t-0.5\t739.8',
    '0.003\t1.2\t-0.6\t740.0',
    '0.004\t1.0\t-0.4\t740.2',
    '0.005\t1.1\t-0.5\t739.9',
    '0.006\t1.2\t-0.5\t740.3',
    '0.007\t1.1\t-0.4\t740.1',
    '0.008\t1.0\t-0.5\t740.0',
    '0.009\t1.1\t-0.5\t739.7',
    '0.010\t1.2\t-0.4\t740.2',
  ].join('\n');

  const parsed = parseForceCsv(kistlerSample);
  assert.equal(parsed.format, 'kistler-bioware');
  assert.equal(parsed.sampleRate, 1000);
  assert.equal(parsed.fz.length, 11);
  assert.ok(Math.abs(parsed.fz[0] - 740.1) < 1e-6);
  assert.ok(Math.abs(parsed.time[10] - 0.010) < 1e-6);
});

test('Parses generic 2-column CSV (time, Fz) and detects sample rate', () => {
  const rows = ['time,Fz'];
  for (let i = 0; i < 20; i++) {
    rows.push(`${(i * 0.002).toFixed(3)},${(700 + i).toFixed(1)}`);
  }
  const parsed = parseForceCsv(rows.join('\n'));
  assert.equal(parsed.format, 'generic-csv');
  assert.equal(parsed.sampleRate, 500);
  assert.equal(parsed.fz.length, 20);
  assert.equal(parsed.fz[5], 705);
});

test('Auto-inverts negative vertical force polarity with clear warning', () => {
  const rows = ['t,Vertical_Force'];
  for (let i = 0; i < 30; i++) {
    rows.push(`${(i * 0.001).toFixed(3)},-750.5`);
  }
  const parsed = parseForceCsv(rows.join('\n'));
  assert.equal(parsed.invertedDetected, true);
  assert.ok(parsed.fz[0] > 700);
  assert.ok(parsed.warnings.length > 0);
});

test('End-to-end: parses bundled Kistler 1000 Hz sample CSV and solves CMJ metrics accurately', () => {
  const raw = fs.readFileSync(new URL('../shared/data/sample-cmj-kistler.csv', import.meta.url), 'utf8');
  const parsed = parseForceCsv(raw);
  assert.equal(parsed.format, 'kistler-bioware');
  assert.equal(parsed.sampleRate, 1000);
  const res = analyseCmj({ time: parsed.time, fz: parsed.fz, sampleRate: parsed.sampleRate });
  assert.equal(res.hasFlight, true);
  assert.ok(Math.abs(res.metrics.massKg - 78.4) < 0.25);
  assert.ok(Math.abs(res.metrics.jumpHeightIm - 0.365) < 0.015);
  // Subtle 3 cm landing tuck makes h_FT slightly exceed h_IM
  assert.ok(res.metrics.jumpHeightFt > res.metrics.jumpHeightIm + 0.008);
});

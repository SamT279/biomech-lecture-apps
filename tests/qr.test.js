import test from 'node:test';
import assert from 'node:assert/strict';
import {
  encodeQrMatrix,
  qrToSvg,
  computeFormatBits,
  computeVersionBits,
  rsComputeRemainder,
} from '../shared/js/qr.js';

test('QR Format & Version BCH bits match ISO/IEC 18004 specification', () => {
  // ECC Level M (00), Mask 0 (000) -> 0x5412
  assert.equal(computeFormatBits(0), 0x5412);
  // Version information BCH(18, 6) exact spec constants
  assert.equal(computeVersionBits(7), 0x07C94);
  assert.equal(computeVersionBits(8), 0x085BC);
  assert.equal(computeVersionBits(9), 0x09A99);
  assert.equal(computeVersionBits(10), 0x0A4D3);
});

test('QR Reed-Solomon remainder satisfies standard Version 1-M test vector', () => {
  // Standard RS test: appending remainder makes full polynomial divisible by generator (remainder = 0)
  const data = [32, 91, 11, 120, 209, 114, 220, 77, 67, 64, 236, 17, 236, 17, 236, 17];
  const ec = rsComputeRemainder(data, 10);
  assert.equal(ec.length, 10);
  const full = [...data, ...ec];
  const check = rsComputeRemainder(full, 10);
  assert.deepEqual(Array.from(check), new Array(10).fill(0));
});

test('Encodes short and long GitHub Pages URLs across Versions 1–10 with valid finder & timing patterns', () => {
  const urls = [
    'https://cccu.ac.uk',
    'https://toddy.github.io/biomech-lecture-apps/apps/cmj-impulse/',
    'https://toddy.github.io/biomech-lecture-apps/apps/cmj-impulse/?level=advanced&mode=projector&preset=landing-tuck',
  ];

  for (const url of urls) {
    const qr = encodeQrMatrix(url);
    assert.ok(qr.version >= 1 && qr.version <= 10);
    assert.equal(qr.size, qr.version * 4 + 17);
    assert.equal(qr.matrix.length, qr.size);

    // Verify top-left 7x7 finder outer ring and 3x3 centre are dark
    for (let i = 0; i < 7; i++) {
      assert.equal(qr.matrix[0][i], 1);
      assert.equal(qr.matrix[6][i], 1);
      assert.equal(qr.matrix[i][0], 1);
      assert.equal(qr.matrix[i][6], 1);
    }
    assert.equal(qr.matrix[3][3], 1);
    // Fixed dark module at (size - 8, 8)
    assert.equal(qr.matrix[qr.size - 8][8], 1);
    // Timing patterns alternate
    assert.equal(qr.matrix[6][8], 1);
    assert.equal(qr.matrix[6][9], 0);

    const svg = qrToSvg(url);
    assert.ok(svg.startsWith('<svg') && svg.includes('<path d="M'));
  }
});

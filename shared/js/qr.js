/**
 * Self-Hosted Pure-JS QR Code Encoder (ISO/IEC 18004)
 * Byte mode, Error Correction Level M, Versions 1–10 (up to 213 UTF-8 bytes).
 * Zero external dependencies — generates crisp slide-ready SVG and high-res PNG QR codes.
 */

// Version specs for ECC Level M: [version, dataCodewords, ecPerBlock, [[blockCount, dataPerBlock], ...]]
const VERSION_SPECS_M = [
  null,
  { v: 1, totalData: 16, ecPerBlock: 10, groups: [[1, 16]], align: [] },
  { v: 2, totalData: 28, ecPerBlock: 16, groups: [[1, 28]], align: [6, 18] },
  { v: 3, totalData: 44, ecPerBlock: 26, groups: [[1, 44]], align: [6, 22] },
  { v: 4, totalData: 64, ecPerBlock: 18, groups: [[2, 32]], align: [6, 26] },
  { v: 5, totalData: 86, ecPerBlock: 24, groups: [[2, 43]], align: [6, 30] },
  { v: 6, totalData: 108, ecPerBlock: 16, groups: [[4, 27]], align: [6, 34] },
  { v: 7, totalData: 124, ecPerBlock: 18, groups: [[4, 31]], align: [6, 22, 38] },
  { v: 8, totalData: 154, ecPerBlock: 22, groups: [[2, 38], [2, 39]], align: [6, 24, 42] },
  { v: 9, totalData: 182, ecPerBlock: 22, groups: [[3, 36], [2, 37]], align: [6, 26, 46] },
  { v: 10, totalData: 216, ecPerBlock: 26, groups: [[4, 43], [1, 44]], align: [6, 28, 50] },
];

// GF(256) lookup tables with primitive polynomial 0x11D
const GF_EXP = new Uint8Array(512);
const GF_LOG = new Uint8Array(256);
(() => {
  let x = 1;
  for (let i = 0; i < 255; i++) {
    GF_EXP[i] = x;
    GF_LOG[x] = i;
    x <<= 1;
    if (x & 0x100) x ^= 0x11D;
  }
  for (let i = 255; i < 512; i++) {
    GF_EXP[i] = GF_EXP[i - 255];
  }
})();

function gfMul(a, b) {
  if (a === 0 || b === 0) return 0;
  return GF_EXP[GF_LOG[a] + GF_LOG[b]];
}

function rsGeneratorPoly(degree) {
  let poly = [1];
  for (let i = 0; i < degree; i++) {
    const next = new Array(poly.length + 1).fill(0);
    const factor = GF_EXP[i];
    for (let j = 0; j < poly.length; j++) {
      next[j] ^= poly[j];
      next[j + 1] ^= gfMul(poly[j], factor);
    }
    poly = next;
  }
  return poly;
}

export function rsComputeRemainder(data, ecCount) {
  const gen = rsGeneratorPoly(ecCount);
  const res = new Uint8Array(ecCount);
  for (let i = 0; i < data.length; i++) {
    const factor = data[i] ^ res[0];
    res.copyWithin(0, 1);
    res[ecCount - 1] = 0;
    if (factor !== 0) {
      for (let j = 0; j < ecCount; j++) {
        res[j] ^= gfMul(gen[j + 1], factor);
      }
    }
  }
  return res;
}

export function computeFormatBits(maskPattern) {
  // ECC Level M = 0b00
  const data = (0b00 << 3) | (maskPattern & 0b111);
  let rem = data << 10;
  for (let i = 4; i >= 0; i--) {
    if (rem & (1 << (i + 10))) {
      rem ^= 0x537 << i;
    }
  }
  return ((data << 10) | rem) ^ 0x5412;
}

export function computeVersionBits(version) {
  let rem = version << 12;
  for (let i = 5; i >= 0; i--) {
    if (rem & (1 << (i + 12))) {
      rem ^= 0x1F25 << i;
    }
  }
  return (version << 12) | rem;
}

function utf8Bytes(str) {
  if (typeof TextEncoder !== 'undefined') {
    return Array.from(new TextEncoder().encode(str));
  }
  const bytes = [];
  for (let i = 0; i < str.length; i++) {
    const c = str.charCodeAt(i);
    if (c < 0x80) bytes.push(c);
    else if (c < 0x800) bytes.push(0xC0 | (c >> 6), 0x80 | (c & 0x3F));
    else bytes.push(0xE0 | (c >> 12), 0x80 | ((c >> 6) & 0x3F), 0x80 | (c & 0x3F));
  }
  return bytes;
}

function selectVersion(byteLen) {
  for (let v = 1; v <= 10; v++) {
    const countBits = v <= 9 ? 8 : 16;
    const overheadBits = 4 + countBits;
    const totalBits = VERSION_SPECS_M[v].totalData * 8;
    if (overheadBits + byteLen * 8 <= totalBits) {
      return VERSION_SPECS_M[v];
    }
  }
  throw new Error('URL is too long for QR Version 10 (max 213 bytes). Shorten query parameters or base URL.');
}

function encodeDataCodewords(bytes, spec) {
  const bits = [];
  const pushBits = (val, len) => {
    for (let i = len - 1; i >= 0; i--) bits.push((val >> i) & 1);
  };

  // Byte mode indicator = 0100
  pushBits(0b0100, 4);
  const countBits = spec.v <= 9 ? 8 : 16;
  pushBits(bytes.length, countBits);
  for (const b of bytes) pushBits(b, 8);

  const capacityBits = spec.totalData * 8;
  // Terminator (up to 4 zero bits)
  const termLen = Math.min(4, capacityBits - bits.length);
  for (let i = 0; i < termLen; i++) bits.push(0);
  // Pad to byte boundary
  while (bits.length % 8 !== 0) bits.push(0);

  const codewords = [];
  for (let i = 0; i < bits.length; i += 8) {
    let byte = 0;
    for (let j = 0; j < 8; j++) byte = (byte << 1) | bits[i + j];
    codewords.push(byte);
  }

  // Pad codewords alternating 0xEC, 0x11
  let padToggle = true;
  while (codewords.length < spec.totalData) {
    codewords.push(padToggle ? 0xEC : 0x11);
    padToggle = !padToggle;
  }

  // Split into RS blocks & interleave
  const dataBlocks = [];
  const ecBlocks = [];
  let offset = 0;
  for (const [count, len] of spec.groups) {
    for (let b = 0; b < count; b++) {
      const slice = codewords.slice(offset, offset + len);
      offset += len;
      dataBlocks.push(slice);
      ecBlocks.push(rsComputeRemainder(slice, spec.ecPerBlock));
    }
  }

  const interleaved = [];
  const maxDataLen = Math.max(...dataBlocks.map((b) => b.length));
  for (let i = 0; i < maxDataLen; i++) {
    for (const block of dataBlocks) {
      if (i < block.length) interleaved.push(block[i]);
    }
  }
  for (let i = 0; i < spec.ecPerBlock; i++) {
    for (const ec of ecBlocks) {
      interleaved.push(ec[i]);
    }
  }
  return interleaved;
}

function buildBaseMatrix(spec) {
  const size = spec.v * 4 + 17;
  const modules = Array.from({ length: size }, () => new Uint8Array(size));
  const isFunction = Array.from({ length: size }, () => new Uint8Array(size));

  const setFunc = (r, c, dark) => {
    if (r < 0 || r >= size || c < 0 || c >= size) return;
    modules[r][c] = dark ? 1 : 0;
    isFunction[r][c] = 1;
  };

  // Finder patterns + 1-module white separator
  const drawFinder = (r0, c0) => {
    for (let dr = -1; dr <= 7; dr++) {
      for (let dc = -1; dc <= 7; dc++) {
        const r = r0 + dr;
        const c = c0 + dc;
        if (r < 0 || r >= size || c < 0 || c >= size) continue;
        const dist = Math.max(Math.abs(dr - 3), Math.abs(dc - 3));
        const dark = dist !== 2 && dist !== 4;
        setFunc(r, c, dark);
      }
    }
  };
  drawFinder(0, 0);
  drawFinder(0, size - 7);
  drawFinder(size - 7, 0);

  // Timing patterns
  for (let i = 8; i < size - 8; i++) {
    setFunc(6, i, i % 2 === 0);
    setFunc(i, 6, i % 2 === 0);
  }

  // Alignment patterns
  const align = spec.align;
  for (let i = 0; i < align.length; i++) {
    for (let j = 0; j < align.length; j++) {
      const r = align[i];
      const c = align[j];
      // Skip corners overlapping finders
      if ((i === 0 && j === 0) || (i === 0 && j === align.length - 1) || (i === align.length - 1 && j === 0)) {
        continue;
      }
      for (let dr = -2; dr <= 2; dr++) {
        for (let dc = -2; dc <= 2; dc++) {
          const dist = Math.max(Math.abs(dr), Math.abs(dc));
          setFunc(r + dr, c + dc, dist !== 1);
        }
      }
    }
  }

  // Reserve format information cells + fixed dark module
  for (let i = 0; i <= 8; i++) {
    if (i !== 6) {
      setFunc(8, i, false);
      setFunc(i, 8, false);
    }
  }
  for (let i = 0; i < 8; i++) {
    setFunc(8, size - 1 - i, false);
    setFunc(size - 1 - i, 8, false);
  }
  setFunc(size - 8, 8, true); // dark module

  // Version info for Version >= 7
  if (spec.v >= 7) {
    const vBits = computeVersionBits(spec.v);
    for (let i = 0; i < 18; i++) {
      const bit = Boolean((vBits >> i) & 1);
      const r = Math.floor(i / 3);
      const c = size - 11 + (i % 3);
      setFunc(r, c, bit);
      setFunc(c, r, bit);
    }
  }

  return { size, modules, isFunction };
}

function placeDataBits(base, codewords) {
  const { size, modules, isFunction } = base;
  let bitIdx = 0;
  const totalBits = codewords.length * 8;
  let upward = true;

  for (let col = size - 1; col >= 1; col -= 2) {
    if (col === 6) col = 5; // skip vertical timing column
    for (let step = 0; step < size; step++) {
      const row = upward ? size - 1 - step : step;
      for (let dc = 0; dc < 2; dc++) {
        const c = col - dc;
        if (isFunction[row][c]) continue;
        let bit = 0;
        if (bitIdx < totalBits) {
          bit = (codewords[bitIdx >> 3] >> (7 - (bitIdx & 7))) & 1;
          bitIdx++;
        }
        modules[row][c] = bit;
      }
    }
    upward = !upward;
  }
}

function maskCondition(mask, r, c) {
  switch (mask) {
    case 0: return (r + c) % 2 === 0;
    case 1: return r % 2 === 0;
    case 2: return c % 3 === 0;
    case 3: return (r + c) % 3 === 0;
    case 4: return (Math.floor(r / 2) + Math.floor(c / 3)) % 2 === 0;
    case 5: return ((r * c) % 2) + ((r * c) % 3) === 0;
    case 6: return (((r * c) % 2) + ((r * c) % 3)) % 2 === 0;
    case 7: return (((r + c) % 2) + ((r * c) % 3)) % 2 === 0;
    default: return false;
  }
}

function applyMaskAndFormat(base, mask) {
  const { size, modules, isFunction } = base;
  const out = modules.map((row) => new Uint8Array(row));

  for (let r = 0; r < size; r++) {
    for (let c = 0; c < size; c++) {
      if (!isFunction[r][c] && maskCondition(mask, r, c)) {
        out[r][c] ^= 1;
      }
    }
  }

  const fmt = computeFormatBits(mask);
  // Copy 1: around top-left finder
  for (let i = 0; i <= 5; i++) out[8][i] = (fmt >> (14 - i)) & 1;
  out[8][7] = (fmt >> 8) & 1;
  out[8][8] = (fmt >> 7) & 1;
  out[7][8] = (fmt >> 6) & 1;
  for (let i = 9; i < 15; i++) out[14 - i][8] = (fmt >> (14 - i)) & 1;

  // Copy 2: bottom-left & top-right
  for (let i = 0; i < 7; i++) out[size - 1 - i][8] = (fmt >> (14 - i)) & 1;
  for (let i = 7; i < 15; i++) out[8][size - 15 + i] = (fmt >> (14 - i)) & 1;
  out[size - 8][8] = 1;

  return out;
}

function penaltyScore(grid) {
  const n = grid.length;
  let score = 0;

  // Rule 1: runs of 5+ identical modules in rows & cols
  for (let r = 0; r < n; r++) {
    let run = 1;
    for (let c = 1; c < n; c++) {
      if (grid[r][c] === grid[r][c - 1]) {
        run++;
        if (run === 5) score += 3;
        else if (run > 5) score += 1;
      } else {
        run = 1;
      }
    }
  }
  for (let c = 0; c < n; c++) {
    let run = 1;
    for (let r = 1; r < n; r++) {
      if (grid[r][c] === grid[r - 1][c]) {
        run++;
        if (run === 5) score += 3;
        else if (run > 5) score += 1;
      } else {
        run = 1;
      }
    }
  }

  // Rule 2: 2x2 blocks
  for (let r = 0; r < n - 1; r++) {
    for (let c = 0; c < n - 1; c++) {
      const v = grid[r][c];
      if (v === grid[r][c + 1] && v === grid[r + 1][c] && v === grid[r + 1][c + 1]) {
        score += 3;
      }
    }
  }

  // Rule 4: dark/light balance
  let dark = 0;
  for (let r = 0; r < n; r++) {
    for (let c = 0; c < n; c++) dark += grid[r][c];
  }
  const pct = (dark * 100) / (n * n);
  score += Math.floor(Math.abs(pct - 50) / 5) * 10;

  return score;
}

export function encodeQrMatrix(text) {
  const bytes = utf8Bytes(String(text));
  const spec = selectVersion(bytes.length);
  const codewords = encodeDataCodewords(bytes, spec);
  const base = buildBaseMatrix(spec);
  placeDataBits(base, codewords);

  let bestMask = 0;
  let bestScore = Infinity;
  let bestMatrix = null;
  for (let mask = 0; mask < 8; mask++) {
    const candidate = applyMaskAndFormat(base, mask);
    const score = penaltyScore(candidate);
    if (score < bestScore) {
      bestScore = score;
      bestMask = mask;
      bestMatrix = candidate;
    }
  }

  return { version: spec.v, size: base.size, mask: bestMask, matrix: bestMatrix };
}

export function qrToSvg(text, { quietZone = 4, darkColor = '#002244', lightColor = '#FFFFFF', ariaLabel } = {}) {
  const { size, matrix } = encodeQrMatrix(text);
  const full = size + quietZone * 2;
  const rects = [];
  for (let r = 0; r < size; r++) {
    for (let c = 0; c < size; c++) {
      if (matrix[r][c]) {
        rects.push(`M${c + quietZone},${r + quietZone}h1v1h-1z`);
      }
    }
  }
  const label = (ariaLabel || `QR code for ${text}`).replace(/"/g, '&quot;');
  return [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${full} ${full}" shape-rendering="crispEdges" role="img" aria-label="${label}">`,
    `<rect width="${full}" height="${full}" fill="${lightColor}"/>`,
    `<path d="${rects.join('')}" fill="${darkColor}"/>`,
    `</svg>`,
  ].join('');
}

/**
 * Renders a slide-ready high-resolution PNG data URL with crisp quiet zone and optional caption.
 */
export function qrToSlidePngDataUrl(text, { title = '', subtitle = '', scale = 12, quietZone = 4 } = {}) {
  const { size, matrix } = encodeQrMatrix(text);
  const qrPx = (size + quietZone * 2) * scale;
  const captionH = title || subtitle ? 88 : 0;
  const canvas = document.createElement('canvas');
  canvas.width = qrPx;
  canvas.height = qrPx + captionH;
  const ctx = canvas.getContext('2d');

  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  ctx.fillStyle = '#002244';
  for (let r = 0; r < size; r++) {
    for (let c = 0; c < size; c++) {
      if (matrix[r][c]) {
        ctx.fillRect((c + quietZone) * scale, (r + quietZone) * scale, scale, scale);
      }
    }
  }

  if (captionH > 0) {
    ctx.fillStyle = '#003366';
    ctx.font = '700 22px system-ui, -apple-system, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    ctx.fillText(title, canvas.width / 2, qrPx + 8, canvas.width - 32);

    if (subtitle) {
      ctx.fillStyle = '#475569';
      ctx.font = '500 14px ui-monospace, SFMono-Regular, Menlo, monospace';
      ctx.fillText(subtitle, canvas.width / 2, qrPx + 42, canvas.width - 32);
    }
  }

  return canvas.toDataURL('image/png');
}

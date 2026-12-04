/**
 * Browser-local & Node-compatible Force-Plate CSV / TSV Parser.
 * Supports:
 *  - Kistler BioWare / MARS exports (multi-line metadata header + tab/comma columns)
 *  - Generic 2-column or multi-column CSV/TSV files (time, Fz)
 *  - Single-column Fz files with optional fallback sample rate
 *
 * 100% client-side: no network calls, zero external dependencies.
 */

function detectDelimiter(lines) {
  const sample = lines.slice(0, Math.min(lines.length, 60));
  const counts = { '\t': 0, ',': 0, ';': 0 };
  for (const line of sample) {
    for (const d of Object.keys(counts)) {
      const parts = line.split(d);
      if (parts.length >= 2) {
        // Prefer lines that contain multiple numeric tokens
        const numTokens = parts.filter((p) => p.trim() !== '' && Number.isFinite(Number(p.trim()))).length;
        if (numTokens >= 2) counts[d] += numTokens;
      }
    }
  }
  let best = ',';
  let bestScore = -1;
  for (const [d, score] of Object.entries(counts)) {
    if (score > bestScore) {
      bestScore = score;
      best = d;
    }
  }
  return bestScore > 0 ? best : ',';
}

function splitRow(line, delimiter) {
  return line.split(delimiter).map((cell) => cell.trim().replace(/^"|"$/g, ''));
}

function isNumericRow(cells) {
  if (cells.length === 0) return false;
  let numericCount = 0;
  let nonEmptyCount = 0;
  for (const cell of cells) {
    if (cell === '') continue;
    nonEmptyCount++;
    if (Number.isFinite(Number(cell))) numericCount++;
  }
  return nonEmptyCount >= 1 && numericCount / nonEmptyCount >= 0.75;
}

function matchTimeColumn(headers) {
  const patterns = [
    /^abs\s*time/i,
    /^time\b/i,
    /^t(\s*\(s\))?$/i,
    /^elapsed/i,
    /^sec(onds?)?$/i,
  ];
  for (const pat of patterns) {
    const idx = headers.findIndex((h) => pat.test(h));
    if (idx >= 0) return idx;
  }
  return -1;
}

function matchFzColumn(headers) {
  const patterns = [
    /^fz\b/i,
    /\bfz\b/i,
    /^f_?z\b/i,
    /vertical.*force/i,
    /grf.*z/i,
    /^force\s*z/i,
    /^force\b/i,
    /^grf\b/i,
  ];
  for (const pat of patterns) {
    const idx = headers.findIndex((h) => pat.test(h));
    if (idx >= 0) return idx;
  }
  return -1;
}

function median(values) {
  if (!values.length) return NaN;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0 ? (sorted[mid - 1] + sorted[mid]) / 2 : sorted[mid];
}

/**
 * Parse raw CSV/TSV text into { time, fz, sampleRate, format, metadata, columns, warnings }.
 */
export function parseForceCsv(rawText, options = {}) {
  const fallbackSampleRate = options.fallbackSampleRate || 1000;
  const normalized = String(rawText || '').replace(/^\uFEFF/, '').replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  const allLines = normalized.split('\n');
  const nonEmptyLines = allLines.map((l) => l.trim()).filter((l) => l.length > 0);

  if (nonEmptyLines.length < 5) {
    throw new Error('File has too few rows to contain a valid force-time trial.');
  }

  const delimiter = detectDelimiter(nonEmptyLines);
  const metadata = {};
  let format = 'generic-csv';

  // Detect Kistler BioWare / MARS preamble hints
  const preambleText = nonEmptyLines.slice(0, 30).join('\n');
  if (/bioware|kistler|mars|abs\s*time\s*\(s\)/i.test(preambleText)) {
    format = 'kistler-bioware';
  }

  // Locate first sustained block of numeric data rows
  let dataStartIdx = -1;
  for (let i = 0; i < nonEmptyLines.length - 3; i++) {
    const r0 = splitRow(nonEmptyLines[i], delimiter);
    const r1 = splitRow(nonEmptyLines[i + 1], delimiter);
    const r2 = splitRow(nonEmptyLines[i + 2], delimiter);
    if (isNumericRow(r0) && isNumericRow(r1) && isNumericRow(r2)) {
      dataStartIdx = i;
      break;
    }
  }

  if (dataStartIdx === -1) {
    throw new Error('Could not find numeric data rows. Check that the file uses comma or tab delimiters.');
  }

  // Extract metadata key-value pairs before header
  let headerRowIdx = -1;
  for (let i = dataStartIdx - 1; i >= 0; i--) {
    const cells = splitRow(nonEmptyLines[i], delimiter);
    // Skip unit-only rows like "(s), (N), (N), (N)" or "s, N, N, N"
    const isUnitsRow = cells.length >= 2 && cells.every((c) => c === '' || /^\(?[a-zA-Z%/·^-]{1,8}\)?$/.test(c));
    if (isUnitsRow && i > 0) {
      continue;
    }
    if (cells.length >= 2 && (matchFzColumn(cells) >= 0 || matchTimeColumn(cells) >= 0 || i === dataStartIdx - 1)) {
      headerRowIdx = i;
      break;
    }
  }

  const metaEnd = headerRowIdx >= 0 ? headerRowIdx : dataStartIdx;
  for (let i = 0; i < metaEnd; i++) {
    const line = nonEmptyLines[i];
    const kvMatch = line.match(/^([^:,\t]+)[:,\t]\s*(.+)$/);
    if (kvMatch) {
      const key = kvMatch[1].trim();
      const val = kvMatch[2].trim().split(delimiter)[0].trim();
      if (key && val) metadata[key] = val;
    }
  }

  const columns = headerRowIdx >= 0 ? splitRow(nonEmptyLines[headerRowIdx], delimiter) : [];
  const firstDataCells = splitRow(nonEmptyLines[dataStartIdx], delimiter);
  const colCount = firstDataCells.length;

  let timeCol = columns.length ? matchTimeColumn(columns) : -1;
  let fzCol = columns.length ? matchFzColumn(columns) : -1;
  const warnings = [];

  if (colCount === 1) {
    timeCol = -1;
    fzCol = 0;
    warnings.push(`Single-column file detected; generating time vector at ${fallbackSampleRate} Hz.`);
  } else {
    if (timeCol === -1) timeCol = 0;
    if (fzCol === -1) {
      fzCol = timeCol === 0 ? 1 : 0;
      warnings.push(`Could not find an explicit "Fz" header; using column ${fzCol + 1} as vertical force.`);
    }
  }

  // Allow explicit sampling rate from Kistler metadata if present
  let metaSampleRate = null;
  for (const [k, v] of Object.entries(metadata)) {
    if (/sampl(ing|e)\s*rate|freq/i.test(k)) {
      const parsed = parseFloat(v);
      if (Number.isFinite(parsed) && parsed >= 20 && parsed <= 20000) {
        metaSampleRate = parsed;
      }
    }
  }

  const rawTime = [];
  const fz = [];
  for (let i = dataStartIdx; i < nonEmptyLines.length; i++) {
    const cells = splitRow(nonEmptyLines[i], delimiter);
    if (cells.length <= fzCol) continue;
    const fVal = Number(cells[fzCol]);
    if (!Number.isFinite(fVal)) continue;

    if (timeCol >= 0 && cells.length > timeCol) {
      const tVal = Number(cells[timeCol]);
      if (!Number.isFinite(tVal)) continue;
      rawTime.push(tVal);
    }
    fz.push(fVal);
  }

  if (fz.length < 10) {
    throw new Error('Fewer than 10 valid force samples found in the CSV file.');
  }

  let time;
  let sampleRate = metaSampleRate || fallbackSampleRate;

  if (rawTime.length === fz.length) {
    // Normalise time to start at 0 s
    const t0 = rawTime[0];
    time = rawTime.map((t) => t - t0);
    const dts = [];
    const limit = Math.min(time.length - 1, 200);
    for (let i = 0; i < limit; i++) {
      const dt = time[i + 1] - time[i];
      if (dt > 0) dts.push(dt);
    }
    const medDt = median(dts);
    if (Number.isFinite(medDt) && medDt > 0) {
      // Detect if time column was actually sample index (dt >= 0.5) or milliseconds (dt >= 0.5 & <= 20)
      if (medDt >= 0.5 && metaSampleRate) {
        time = fz.map((_, i) => i / metaSampleRate);
        sampleRate = metaSampleRate;
      } else {
        sampleRate = Math.round(1 / medDt);
      }
    }
  } else {
    time = fz.map((_, i) => i / sampleRate);
  }

  // Detect inverted vertical force polarity (e.g., negative Fz convention)
  const initialSlice = fz.slice(0, Math.min(fz.length, Math.max(20, Math.floor(sampleRate * 0.5))));
  const initialMean = initialSlice.reduce((a, b) => a + b, 0) / initialSlice.length;
  let invertedDetected = false;
  if (initialMean < -100) {
    invertedDetected = true;
    warnings.push('Negative vertical force polarity detected; inverted to upward-positive (+Fz) convention.');
    for (let i = 0; i < fz.length; i++) fz[i] = -fz[i];
  }

  return {
    time,
    fz,
    sampleRate,
    format,
    metadata,
    columns,
    timeCol,
    fzCol,
    invertedDetected,
    warnings,
  };
}

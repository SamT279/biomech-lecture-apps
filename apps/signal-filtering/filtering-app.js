import { initAppShell, showToast } from '../../shared/js/app-shell.js';
import { TimeSeriesChart, SyncedChartGroup } from '../../shared/js/chart-canvas.js';
import {
  winterCutoffCorrection,
  butterworthDualPass,
  butterworthSinglePass,
  butterworthMagnitudeResponse,
  computeWinterResidual,
  centralDifference,
  rmsResidual,
  generateFilteringSignal,
} from '../../shared/js/math/butterworth.js';
import { parseForceCsv } from '../../shared/js/csv-parser.js';

const PRESETS = {
  gait: {
    label: 'Gait Kinematics (100 Hz)',
    signalType: 'gait-kinematics',
    cutoffHz: 6.0,
    noiseAmplitude: 1.4,
    effectiveOrder: 4,
    applyWinterCorrection: true,
    showClean: true,
    showSinglePass: false,
    derivOrder: 2,
    prompt: {
      question: 'Drag the Cutoff Frequency down to 2 Hz and then up to 20 Hz. What is the fundamental trade-off between over-smoothing and under-smoothing, and how does Winter’s residual plot help you pick the sweet spot?',
      answer: 'At 2 Hz, noise disappears but the true knee-flexion peak is badly blunted (signal distortion — notice the residual climbs sharply up the left side of Winter’s curve). At 20 Hz, the peak height is preserved but marker noise leaks through. Winter’s residual method fits a straight line to the high-frequency noise tail, projects it to 0 Hz to estimate pure noise RMS (R₀), and picks the cutoff where residual equals R₀ (~6 Hz for walking gait).',
    },
  },
  'impact-oversmooth': {
    label: 'Over-Smoothing Impact GRF',
    signalType: 'impact-grf',
    cutoffHz: 6.0,
    noiseAmplitude: 22,
    effectiveOrder: 4,
    applyWinterCorrection: true,
    showClean: true,
    showSinglePass: false,
    derivOrder: 1,
    prompt: {
      question: 'A student blindly applies a classic "6 Hz kinematic filter" to a 1000 Hz running vertical GRF trace. Look at the heel-strike passive impact peak (~0.23 s): what happened to it, and where should f_c actually sit?',
      answer: 'The passive heel-strike impact transient contains energy up to 20–35 Hz. Filtering running GRF at 6 Hz wipes out the passive impact peak by hundreds of Newtons and artificially lowers vertical loading rate (dFz/dt)! Click "Snap to Winter Optimal f_c" (or slide up to ~35–45 Hz) to preserve the impact transient while stripping away high-frequency plate noise.',
    },
  },
  'phase-shift': {
    label: 'Single-Pass Phase Lag',
    signalType: 'kick-whip',
    cutoffHz: 8.0,
    noiseAmplitude: 1.1,
    effectiveOrder: 4,
    applyWinterCorrection: true,
    showClean: true,
    showSinglePass: true,
    derivOrder: 1,
    prompt: {
      question: 'Compare the amber dashed curve (Single-Pass Butterworth) against the red solid curve (Zero-Lag Dual-Pass Butterworth) during the rapid kicking extension at 0.55 s. Why is single-pass filtering unacceptable for aligning kinematics with EMG or force-plate events?',
      answer: 'A single-pass causal IIR filter delays every sample in time (phase shift), shifting the peak knee extension and velocity noticeably later! Passing the signal forward and then backward in reverse cancels the phase shift identically to zero lag — which is why dual-pass ("filtfilt") filtering is mandatory in biomechanics.',
    },
  },
  'deriv-explosion': {
    label: 'Differentiation Noise Boost',
    signalType: 'gait-kinematics',
    forceLevel: 'advanced',
    cutoffHz: 6.0,
    noiseAmplitude: 1.4,
    effectiveOrder: 4,
    applyWinterCorrection: true,
    showClean: true,
    showSinglePass: false,
    derivOrder: 2,
    prompt: {
      question: 'In the top plot, 1.4° of marker noise looks tiny and harmless. Now look at the 2nd Derivative (Angular Acceleration) plot below: why did the raw grey trace explode into huge spikes?',
      answer: 'Differentiating a sinusoidal noise component of frequency f multiplies its amplitude by 2πf for velocity and (2πf)² for acceleration! A tiny 1° ripple at 40 Hz is amplified thousands of times relative to a 1 Hz gait wave. Filtering position data BEFORE differentiating is essential for computing clean joint accelerations and inverse-dynamics joint moments.',
    },
  },
  'kistler-csv': {
    label: 'Sample Kistler CSV',
    signalType: 'kistler-csv',
    forceLevel: 'advanced',
    cutoffHz: 25.0,
    effectiveOrder: 4,
    applyWinterCorrection: true,
    showClean: false,
    showSinglePass: false,
    derivOrder: 1,
    prompt: {
      question: 'You have loaded a 1000 Hz Kistler CMJ force-plate trial. Inspect Winter’s residual plot and check how low you can filter before distorting the sharp landing impact spike (~2.5 s) vs. the slower push-off phase (~1.2–1.8 s).',
      answer: 'In real force-plate trials, quiet standing and countermovement push-off are relatively low-frequency (<15 Hz), whereas landing impact contains much higher-frequency transients (30–60 Hz). Notice how Winter’s residual plot helps you justify your chosen cutoff transparently in a lab report or dissertation.',
    },
  },
};

const state = {
  source: 'synthetic', // 'synthetic' | 'csv'
  activePreset: 'gait',
  signalType: 'gait-kinematics',
  csvTrial: null,
  csvName: '',
  cutoffHz: 6.0,
  noiseAmplitude: 1.4,
  effectiveOrder: 4,
  applyWinterCorrection: true,
  showClean: true,
  showSinglePass: false,
  fitMinHz: null,
  derivOrder: 2,
  cachedResidual: null,
  residualKey: '',
};

const els = {
  cutoff: document.getElementById('ctrl-cutoff'),
  noise: document.getElementById('ctrl-noise'),
  noiseWrap: document.getElementById('noise-control-wrap'),
  showClean: document.getElementById('ctrl-show-clean'),
  showSingle: document.getElementById('ctrl-show-single'),
  order: document.getElementById('ctrl-order'),
  winterCorr: document.getElementById('ctrl-winter-corr'),
  winterCorrHint: document.getElementById('val-winter-corr-hint'),
  fitMin: document.getElementById('ctrl-fit-min'),
  derivMode: document.getElementById('ctrl-deriv-mode'),

  valCutoff: document.getElementById('val-cutoff'),
  valNoise: document.getElementById('val-noise'),
  valFitMin: document.getElementById('val-fit-min'),

  kpiFc: document.getElementById('kpi-fc'),
  kpiOrderSub: document.getElementById('kpi-order-sub'),
  kpiOptFc: document.getElementById('kpi-opt-fc'),
  kpiInterceptSub: document.getElementById('kpi-intercept-sub'),
  kpiResRms: document.getElementById('kpi-res-rms'),
  kpiResSub: document.getElementById('kpi-res-sub'),
  kpiErrLabel: document.getElementById('kpi-err-label'),
  kpiTrueErr: document.getElementById('kpi-true-err'),
  kpiErrSub: document.getElementById('kpi-err-sub'),

  signalChartTitle: document.getElementById('signal-chart-title'),
  derivChartTitle: document.getElementById('deriv-chart-title'),
  legendClean: document.getElementById('legend-clean'),
  legendSingle: document.getElementById('legend-single'),
  legendDerivClean: document.getElementById('legend-deriv-clean'),

  promptBadge: document.getElementById('prompt-badge'),
  promptQuestion: document.getElementById('prompt-question'),
  promptAnswer: document.getElementById('prompt-answer'),
  btnReveal: document.getElementById('btn-reveal-answer'),

  csvBanner: document.getElementById('csv-source-banner'),
  csvLabel: document.getElementById('csv-source-label'),
  csvWarnings: document.getElementById('csv-warnings'),
  csvDropzone: document.getElementById('csv-dropzone'),
  csvFileInput: document.getElementById('csv-file-input'),
  btnLoadKistler: document.getElementById('btn-load-kistler'),
  btnBackSynthetic: document.getElementById('btn-back-synthetic'),
  btnSnapOptimal: document.getElementById('btn-snap-optimal'),
  btnReset: document.getElementById('btn-reset'),
  presetBtns: Array.from(document.querySelectorAll('[data-preset]')),
};

const signalChart = new TimeSeriesChart(document.getElementById('chart-signal'));
const derivChart = new TimeSeriesChart(document.getElementById('chart-deriv'));
const residualChart = new TimeSeriesChart(document.getElementById('chart-residual'));
const bodeChart = new TimeSeriesChart(document.getElementById('chart-bode'));
const timeGroup = new SyncedChartGroup([signalChart, derivChart]);

const shell = initAppShell({
  onLevelChange: () => {
    updateAndRender();
    requestAnimationFrame(() => {
      timeGroup.renderAll();
      residualChart.render();
      bodeChart.render();
    });
  },
  onProjectorChange: () => {
    requestAnimationFrame(() => {
      timeGroup.renderAll();
      residualChart.render();
      bodeChart.render();
    });
  },
});

function getActiveSignal() {
  if (state.source === 'csv' && state.csvTrial) {
    const fs = state.csvTrial.sampleRate;
    return {
      time: state.csvTrial.time,
      raw: state.csvTrial.fz,
      clean: null,
      sampleRate: fs,
      unit: 'N',
      deriv1Unit: 'N·s⁻¹',
      deriv2Unit: 'N·s⁻²',
      yLabel: 'Signal / Vertical GRF (N)',
      deriv1Label: '1st Derivative (N·s⁻¹)',
      deriv2Label: '2nd Derivative (N·s⁻²)',
      recommendedMaxResidualFreq: Math.min(Math.floor(fs * 0.4), 90),
    };
  }
  return generateFilteringSignal(state.signalType, { noiseAmplitude: state.noiseAmplitude });
}

function configureRangesForSignal(sig) {
  const maxFc = Math.min(Math.floor(sig.sampleRate * 0.42), sig.recommendedMaxResidualFreq || 40);
  const stepFc = maxFc <= 30 ? 0.5 : 1;
  els.cutoff.min = String(stepFc);
  els.cutoff.max = String(maxFc);
  els.cutoff.step = String(stepFc);
  state.cutoffHz = Math.max(stepFc, Math.min(maxFc, state.cutoffHz));

  const fitMinLo = Math.max(2, Math.round(maxFc * 0.25));
  const fitMinHi = Math.max(fitMinLo + 2, Math.round(maxFc * 0.8));
  els.fitMin.min = String(fitMinLo);
  els.fitMin.max = String(fitMinHi);
  els.fitMin.step = String(stepFc);
  if (state.fitMinHz === null || state.fitMinHz < fitMinLo || state.fitMinHz > fitMinHi) {
    state.fitMinHz = Math.round(maxFc * 0.52);
  }

  // Noise slider range scales cleanly between kinematic degrees and force Newtons
  if (state.signalType === 'impact-grf') {
    els.noise.min = '0';
    els.noise.max = '80';
    els.noise.step = '2';
  } else {
    els.noise.min = '0';
    els.noise.max = '5';
    els.noise.step = '0.1';
  }
}

function syncControls(sig) {
  const isCsv = state.source === 'csv';
  els.cutoff.value = String(state.cutoffHz);
  els.valCutoff.textContent = `${state.cutoffHz.toFixed(1)} Hz`;

  els.noise.value = String(state.noiseAmplitude);
  els.valNoise.textContent = `${Number(state.noiseAmplitude).toFixed(sig.unit === 'N' ? 0 : 1)} ${sig.unit}`;
  els.noiseWrap.classList.toggle('is-disabled', isCsv);

  els.showClean.checked = state.showClean && !isCsv;
  els.showClean.disabled = isCsv;
  els.showSingle.checked = state.showSinglePass;
  els.order.value = String(state.effectiveOrder);
  els.winterCorr.checked = state.applyWinterCorrection;

  const singleOrd = Math.max(1, Math.round(state.effectiveOrder / 2));
  const corr = winterCutoffCorrection(singleOrd, 2);
  els.winterCorrHint.innerHTML = state.applyWinterCorrection
    ? `Single-pass f<sub>c</sub>* = f<sub>c</sub> × ${corr.toFixed(3)} so −3 dB sits exactly at f<sub>c</sub>.`
    : `Uncorrected dual-pass: effective −3 dB shifts down to ${(state.cutoffHz / corr).toFixed(1)} Hz.`;

  els.fitMin.value = String(state.fitMinHz);
  els.valFitMin.textContent = `${Number(state.fitMinHz).toFixed(1)} Hz`;
  els.derivMode.value = String(state.derivOrder);
  els.csvBanner.hidden = !isCsv;
}

function setPrompt(badge, q, a) {
  els.promptBadge.textContent = badge;
  els.promptQuestion.textContent = q;
  els.promptAnswer.textContent = a;
  els.promptAnswer.hidden = true;
  els.btnReveal.setAttribute('aria-expanded', 'false');
  els.btnReveal.textContent = 'Reveal explanation';
}

function updatePresetButtons() {
  els.presetBtns.forEach((btn) => {
    btn.setAttribute('aria-pressed', String(btn.dataset.preset === state.activePreset));
  });
}

async function loadBundledKistlerSample() {
  try {
    const res = await fetch('../../shared/data/sample-cmj-kistler.csv');
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const text = await res.text();
    loadCsvText(text, 'sample-cmj-kistler.csv (Kistler 1000 Hz)');
  } catch (err) {
    showToast(`Could not load sample CSV: ${err.message}`);
  }
}

function loadCsvText(rawText, filename) {
  try {
    const parsed = parseForceCsv(rawText);
    state.source = 'csv';
    state.csvTrial = parsed;
    state.csvName = filename;
    state.fitMinHz = null;
    state.residualKey = '';
    els.csvLabel.innerHTML = `<strong>${filename}</strong> · ${parsed.format === 'kistler-bioware' ? 'Kistler BioWare' : 'Generic CSV'} · ${parsed.sampleRate} Hz`;
    if (parsed.warnings.length) {
      els.csvWarnings.textContent = parsed.warnings.join(' ');
      els.csvWarnings.hidden = false;
    } else {
      els.csvWarnings.hidden = true;
    }
    updateAndRender();
    showToast(`Loaded ${filename} locally (${parsed.sampleRate} Hz)`);
  } catch (err) {
    els.csvWarnings.textContent = err.message;
    els.csvWarnings.hidden = false;
    showToast('Could not parse CSV file');
  }
}

async function applyPreset(key) {
  const p = PRESETS[key];
  if (!p) return;
  state.activePreset = key;
  updatePresetButtons();

  if (p.forceLevel && shell.state.level !== p.forceLevel) {
    shell.setLevel(p.forceLevel);
  }

  state.cutoffHz = p.cutoffHz;
  if (p.noiseAmplitude !== undefined) state.noiseAmplitude = p.noiseAmplitude;
  state.effectiveOrder = p.effectiveOrder;
  state.applyWinterCorrection = p.applyWinterCorrection;
  state.showClean = p.showClean;
  state.showSinglePass = p.showSinglePass;
  state.derivOrder = p.derivOrder;
  state.fitMinHz = null;
  state.residualKey = '';

  setPrompt(`What to look for · ${p.label}`, p.prompt.question, p.prompt.answer);

  if (p.signalType === 'kistler-csv') {
    await loadBundledKistlerSample();
  } else {
    state.source = 'synthetic';
    state.signalType = p.signalType;
    els.csvWarnings.hidden = true;
    updateAndRender();
  }
}

function updateAndRender() {
  const isAdvanced = shell.state.level === 'advanced';
  const sig = getActiveSignal();
  configureRangesForSignal(sig);
  syncControls(sig);

  const filtered = butterworthDualPass(sig.raw, sig.sampleRate, state.cutoffHz, {
    effectiveOrder: state.effectiveOrder,
    applyWinterCorrection: state.applyWinterCorrection,
  });

  const singlePass = state.showSinglePass
    ? butterworthSinglePass(sig.raw, sig.sampleRate, state.cutoffHz, Math.max(1, Math.round(state.effectiveOrder / 2)))
    : null;

  // Cache Winter residual sweep unless source/noise/order/fitMin changes
  const maxResFreq = sig.recommendedMaxResidualFreq || 30;
  const rKey = `${state.source}|${state.signalType}|${state.csvName}|${state.noiseAmplitude}|${state.effectiveOrder}|${state.fitMinHz}`;
  if (state.residualKey !== rKey || !state.cachedResidual) {
    state.cachedResidual = computeWinterResidual(sig.raw, sig.sampleRate, {
      effectiveOrder: state.effectiveOrder,
      maxFreqHz: maxResFreq,
      fitMinHz: state.fitMinHz,
      fitMaxHz: maxResFreq,
    });
    state.residualKey = rKey;
  }
  const winter = state.cachedResidual;

  // Compute KPIs
  const dec = sig.unit === 'N' ? 1 : 2;
  const curResidual = rmsResidual(sig.raw, filtered);
  els.kpiFc.textContent = `${state.cutoffHz.toFixed(1)} Hz`;
  els.kpiOrderSub.textContent = `${state.effectiveOrder}th-order zero-lag · fs = ${sig.sampleRate} Hz`;

  els.kpiOptFc.textContent = `${winter.optimalFc.toFixed(1)} Hz`;
  els.kpiInterceptSub.textContent = `Est. noise RMS (R₀): ${winter.intercept.toFixed(dec)} ${sig.unit}`;

  els.kpiResRms.textContent = `${curResidual.toFixed(dec)} ${sig.unit}`;
  els.kpiResSub.textContent = `RMS(raw − filtered)`;

  if (sig.clean) {
    const errFilt = rmsResidual(sig.clean, filtered);
    const errRaw = rmsResidual(sig.clean, sig.raw);
    els.kpiErrLabel.textContent = 'True Signal Error (RMSE)';
    els.kpiTrueErr.textContent = `${errFilt.toFixed(dec)} ${sig.unit}`;
    els.kpiErrSub.textContent = `vs. raw error: ${errRaw.toFixed(dec)} ${sig.unit}`;
  } else {
    const peakRaw = Math.max(...sig.raw);
    const peakFilt = Math.max(...filtered);
    els.kpiErrLabel.textContent = 'Peak Attenuation';
    els.kpiTrueErr.textContent = `${(peakFilt - peakRaw).toFixed(1)} ${sig.unit}`;
    els.kpiErrSub.textContent = `Peak: ${peakFilt.toFixed(0)} vs ${peakRaw.toFixed(0)} ${sig.unit}`;
  }

  // Update legend visibility
  els.legendClean.hidden = !(state.showClean && sig.clean);
  els.legendSingle.hidden = !state.showSinglePass;
  els.legendDerivClean.hidden = !sig.clean;

  // Render Chart 1: Signal
  const xDomain = [sig.time[0], sig.time[sig.time.length - 1]];
  let yMin = Infinity;
  let yMax = -Infinity;
  for (let i = 0; i < sig.raw.length; i++) {
    if (sig.raw[i] < yMin) yMin = sig.raw[i];
    if (sig.raw[i] > yMax) yMax = sig.raw[i];
  }
  const yPad = Math.max(1, (yMax - yMin) * 0.12);

  const signalSeries = [
    { name: 'Raw', unit: sig.unit, decimals: dec, x: sig.time, y: sig.raw, color: '#94A3B8', width: 1.4 },
    { name: 'Zero-Lag', unit: sig.unit, decimals: dec, x: sig.time, y: filtered, color: '#D55E00', width: 2.5 },
  ];
  if (state.showClean && sig.clean) {
    signalSeries.push({
      name: 'Clean Truth',
      unit: sig.unit,
      decimals: dec,
      x: sig.time,
      y: sig.clean,
      color: '#009E73',
      width: 2.0,
      dash: [6, 4],
    });
  }
  if (singlePass) {
    signalSeries.push({
      name: 'Single-Pass',
      unit: sig.unit,
      decimals: dec,
      x: sig.time,
      y: singlePass,
      color: '#E69F00',
      width: 2.0,
      dash: [4, 4],
    });
  }

  signalChart.setData({
    xDomain,
    yDomain: [yMin - yPad, yMax + yPad],
    xLabel: 'Time (s)',
    yLabel: sig.yLabel,
    series: signalSeries,
  });

  // Render Chart 2: Winter Residual Plot
  const resMaxY = Math.max(winter.intercept * 1.6, ...winter.residuals) * 1.12;
  const lineX = [0, maxResFreq];
  const lineY = [winter.intercept, Math.max(0, winter.intercept + winter.slope * maxResFreq)];

  residualChart.setData({
    xDomain: [0, maxResFreq],
    yDomain: [0, resMaxY || 1],
    xLabel: 'Cutoff Frequency, f_c (Hz)',
    yLabel: `Residual RMS (${sig.unit})`,
    bands: [
      {
        x0: winter.fitMinHz,
        x1: winter.fitMaxHz,
        label: 'Noise fit region',
        shortLabel: 'Fit',
        color: 'rgba(204, 121, 167, 0.10)',
        textColor: '#86198F',
      },
    ],
    hLines: [
      {
        y: winter.intercept,
        label: `R₀ = ${winter.intercept.toFixed(dec)} ${sig.unit}`,
        color: '#CC79A7',
        dash: [4, 4],
        align: 'right',
      },
    ],
    vLines: [
      { x: winter.optimalFc, label: `Opt ${winter.optimalFc.toFixed(1)} Hz`, color: '#009E73', row: 0 },
      { x: state.cutoffHz, label: `f_c ${state.cutoffHz.toFixed(1)} Hz`, color: '#D55E00', row: 1 },
    ],
    points: [{ x: winter.optimalFc, y: winter.intercept, color: '#009E73' }],
    series: [
      {
        name: 'Residual RMS',
        unit: sig.unit,
        decimals: dec,
        x: winter.freqs,
        y: winter.residuals,
        color: '#0072B2',
        width: 2.4,
      },
      {
        name: 'Noise Line',
        unit: sig.unit,
        decimals: dec,
        x: lineX,
        y: lineY,
        color: '#CC79A7',
        width: 1.8,
        dash: [6, 4],
        hideInTooltip: true,
      },
    ],
  });

  // Advanced Charts: Derivative + Magnitude Response
  if (isAdvanced) {
    const rawD1 = centralDifference(sig.time, sig.raw);
    const filtD1 = centralDifference(sig.time, filtered);
    const cleanD1 = sig.clean ? centralDifference(sig.time, sig.clean) : null;

    const use2nd = state.derivOrder === 2;
    const rawD = use2nd ? centralDifference(sig.time, rawD1) : rawD1;
    const filtD = use2nd ? centralDifference(sig.time, filtD1) : filtD1;
    const cleanD = cleanD1 ? (use2nd ? centralDifference(sig.time, cleanD1) : cleanD1) : null;
    const dUnit = use2nd ? sig.deriv2Unit : sig.deriv1Unit;
    const dLabel = use2nd ? sig.deriv2Label : sig.deriv1Label;

    els.derivChartTitle.textContent = use2nd
      ? 'Noise Amplification Under Differentiation (2nd Derivative / Acceleration)'
      : 'Noise Amplification Under Differentiation (1st Derivative / Velocity)';

    // Clip Y domain sensibly around filtered signal (×3.2) so raw noise explosion is dramatic without flattening filtered trace
    let fMin = Infinity;
    let fMax = -Infinity;
    for (let i = 4; i < filtD.length - 4; i++) {
      if (filtD[i] < fMin) fMin = filtD[i];
      if (filtD[i] > fMax) fMax = filtD[i];
    }
    const span = Math.max(10, fMax - fMin);
    const dYMin = fMin - span * 0.75;
    const dYMax = fMax + span * 0.75;

    const derivSeries = [
      { name: 'Raw Deriv', unit: dUnit, decimals: 0, x: sig.time, y: rawD, color: '#CBD5E1', width: 1.2 },
      { name: 'Filtered Deriv', unit: dUnit, decimals: 0, x: sig.time, y: filtD, color: '#D55E00', width: 2.3 },
    ];
    if (cleanD) {
      derivSeries.push({
        name: 'True Deriv',
        unit: dUnit,
        decimals: 0,
        x: sig.time,
        y: cleanD,
        color: '#009E73',
        width: 1.9,
        dash: [6, 4],
      });
    }

    derivChart.setData({
      xDomain,
      yDomain: [dYMin, dYMax],
      xLabel: 'Time (s)',
      yLabel: dLabel,
      hLines: [{ y: 0, color: '#64748B', dash: [4, 4] }],
      series: derivSeries,
    });

    // Magnitude response |H(f)|
    const bodeMaxF = Math.min(sig.sampleRate / 2, Math.max(maxResFreq, state.cutoffHz * 2.5));
    const freqs = [];
    for (let i = 0; i <= 140; i++) freqs.push((i / 140) * bodeMaxF);
    const resp = butterworthMagnitudeResponse(freqs, state.cutoffHz, {
      effectiveOrder: state.effectiveOrder,
      applyWinterCorrection: state.applyWinterCorrection,
    });

    bodeChart.setData({
      xDomain: [0, bodeMaxF],
      yDomain: [0, 1.08],
      xLabel: 'Frequency (Hz)',
      yLabel: 'Magnitude Gain |H(f)|',
      hLines: [
        { y: Math.SQRT1_2, label: '−3 dB (0.707)', color: '#D55E00', dash: [5, 4], align: 'right' },
      ],
      vLines: [
        { x: state.cutoffHz, label: `f_c = ${state.cutoffHz.toFixed(1)} Hz`, color: '#0072B2', row: 0 },
      ],
      series: [
        {
          name: '|H(f)|',
          unit: '',
          decimals: 3,
          x: resp.map((r) => r.freq),
          y: resp.map((r) => r.gain),
          color: '#0072B2',
          width: 2.4,
        },
      ],
    });
  }
}

// ---------- Event Listeners ----------
els.cutoff.addEventListener('input', () => {
  state.cutoffHz = Number(els.cutoff.value);
  updateAndRender();
});

els.noise.addEventListener('input', () => {
  state.noiseAmplitude = Number(els.noise.value);
  state.residualKey = '';
  updateAndRender();
});

els.showClean.addEventListener('change', () => {
  state.showClean = els.showClean.checked;
  updateAndRender();
});

els.showSingle.addEventListener('change', () => {
  state.showSinglePass = els.showSingle.checked;
  updateAndRender();
});

els.order.addEventListener('change', () => {
  state.effectiveOrder = Number(els.order.value);
  state.residualKey = '';
  updateAndRender();
});

els.winterCorr.addEventListener('change', () => {
  state.applyWinterCorrection = els.winterCorr.checked;
  updateAndRender();
});

els.fitMin.addEventListener('input', () => {
  state.fitMinHz = Number(els.fitMin.value);
  state.residualKey = '';
  updateAndRender();
});

els.derivMode.addEventListener('change', () => {
  state.derivOrder = Number(els.derivMode.value);
  updateAndRender();
});

els.btnSnapOptimal.addEventListener('click', () => {
  if (state.cachedResidual) {
    state.cutoffHz = Number(state.cachedResidual.optimalFc.toFixed(1));
    updateAndRender();
    showToast(`Snapped cutoff to Winter optimal ${state.cutoffHz.toFixed(1)} Hz`);
  }
});

els.presetBtns.forEach((btn) => {
  btn.addEventListener('click', () => applyPreset(btn.dataset.preset));
});

els.btnReset.addEventListener('click', () => applyPreset('gait'));

els.btnReveal.addEventListener('click', () => {
  const willShow = els.promptAnswer.hidden;
  els.promptAnswer.hidden = !willShow;
  els.btnReveal.setAttribute('aria-expanded', String(willShow));
  els.btnReveal.textContent = willShow ? 'Hide explanation' : 'Reveal explanation';
});

els.btnLoadKistler.addEventListener('click', () => applyPreset('kistler-csv'));

els.btnBackSynthetic.addEventListener('click', () => {
  state.source = 'synthetic';
  state.fitMinHz = null;
  state.residualKey = '';
  els.csvWarnings.hidden = true;
  updateAndRender();
});

els.csvFileInput.addEventListener('change', async (e) => {
  const file = e.target.files?.[0];
  if (!file) return;
  const text = await file.text();
  state.activePreset = null;
  updatePresetButtons();
  setPrompt(
    'Custom Lab CSV Loaded',
    `Inspect Winter’s residual plot for ${file.name}: where does the linear noise asymptote project to R₀, and how much peak attenuation occurs if you filter too aggressively?`,
    'All filtering and residual analysis happened 100% locally in your browser. Adjust the Noise-Line Fit Start slider to check how sensitive optimal f_c is to your linear tail selection.'
  );
  loadCsvText(text, file.name);
  e.target.value = '';
});

els.csvDropzone.addEventListener('dragover', (e) => {
  e.preventDefault();
  els.csvDropzone.classList.add('is-dragover');
});
els.csvDropzone.addEventListener('dragleave', () => {
  els.csvDropzone.classList.remove('is-dragover');
});
els.csvDropzone.addEventListener('drop', async (e) => {
  e.preventDefault();
  els.csvDropzone.classList.remove('is-dragover');
  const file = e.dataTransfer?.files?.[0];
  if (!file) return;
  const text = await file.text();
  state.activePreset = null;
  updatePresetButtons();
  loadCsvText(text, file.name);
});

const initialPreset = shell.state.preset && PRESETS[shell.state.preset] ? shell.state.preset : 'gait';
applyPreset(initialPreset);

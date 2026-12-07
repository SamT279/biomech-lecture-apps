import { initAppShell } from '../../shared/js/app-shell.js';
import { TimeSeriesChart, SyncedChartGroup } from '../../shared/js/chart-canvas.js';
import { generateSyntheticEmg, runEmgPipeline, computePsd } from '../../shared/js/math/emg.js';

const STAGE_INFO = {
  1: {
    name: 'Raw sEMG',
    title: 'Stage 1: Raw Surface EMG (Unprocessed Electrode Recording)',
    explain: 'Raw bipolar sEMG oscillates around zero, contaminated by DC offset, slow cable-sway motion artefact, and any 50 Hz UK mains hum.',
    unit: 'mV',
    color: '#0072B2',
  },
  2: {
    name: 'DC Offset Removed',
    title: 'Stage 2: DC Offset Removal (Zero-Mean Centring)',
    explain: 'Subtracting the signal mean centres the trace around 0 mV so subsequent rectification does not convert DC bias into fake muscle activity.',
    unit: 'mV',
    color: '#0072B2',
  },
  3: {
    name: 'Bandpass Filtered',
    title: 'Stage 3: Zero-Lag Bandpass Filter (SENIAM 20–450 Hz)',
    explain: 'High-pass filtering removes <20 Hz motion/cable sway and ECG; low-pass filtering removes high-frequency thermal & aliasing noise.',
    unit: 'mV',
    color: '#009E73',
  },
  4: {
    name: 'Full-Wave Rectified',
    title: 'Stage 4: Full-Wave Rectification — |x(t)|',
    explain: 'Because raw sEMG has zero mean, taking the absolute value flips negative deflections positive so amplitude can be smoothed into an envelope.',
    unit: 'mV',
    color: '#E69F00',
  },
  5: {
    name: 'Linear Envelope',
    title: 'Stage 5: Smoothed Amplitude Envelope (Butterworth or Moving RMS)',
    explain: 'Low-pass filtering the rectified signal (or computing Moving RMS) extracts a smooth activation curve tracking neural drive.',
    unit: 'mV',
    color: '#D55E00',
  },
  6: {
    name: '%MVC Normalised',
    title: 'Stage 6: Amplitude Normalisation (%MVC)',
    explain: 'Dividing by a participant’s Maximal Voluntary Contraction (MVC) reference converts arbitrary millivolts into comparable %MVC across muscles and people.',
    unit: '%MVC',
    color: '#CC79A7',
  },
};

const PRESETS = {
  walkthrough: {
    label: 'Clean Pipeline Walkthrough',
    stage: 1,
    params: {
      useDc: true,
      dcOffsetMv: 0.15,
      useMotion: true,
      motionArtefactMv: 0.35,
      useMains: false,
      mains50HzMv: 0.28,
      highpassHz: 20,
      lowpassHz: 450,
      applyNotch50Hz: false,
      envelopeMethod: 'butterworth',
      envelopeCutoffHz: 6,
      rmsWindowMs: 100,
      mvcReferenceMv: 0.45,
      showEmd: false,
      emdMs: 55,
    },
    prompt: {
      question: 'Click through Stages 1 → 6 using "Next Stage". Why MUST we remove DC offset and high-pass filter (Stage 3) BEFORE full-wave rectification (Stage 4)?',
      answer: 'Full-wave rectification takes |x(t)|. If DC offset or slow cable-sway waves are still present when you rectify, they get folded above zero and become permanent positive baseline amplitude — inflating resting EMG and corrupting your %MVC envelope! Removing offset and high-pass filtering at 20 Hz first strips away baseline drift cleanly.',
    },
  },
  'mains-50hz': {
    label: '50 Hz UK Mains Hum',
    stage: 3,
    forceLevel: 'advanced',
    params: {
      useDc: true,
      dcOffsetMv: 0.10,
      useMotion: false,
      motionArtefactMv: 0.0,
      useMains: true,
      mains50HzMv: 0.32,
      highpassHz: 20,
      lowpassHz: 450,
      applyNotch50Hz: false,
      envelopeMethod: 'butterworth',
      envelopeCutoffHz: 6,
      rmsWindowMs: 100,
      mvcReferenceMv: 0.45,
    },
    prompt: {
      question: 'Strong 50 Hz UK mains hum is contaminating the recording. Look at Stage 3 and the FFT Power Spectral Density plot below: why did the 20–450 Hz SENIAM bandpass NOT remove it, and what is the catch with toggling on the 50 Hz Notch Filter?',
      answer: '50 Hz sits squarely inside the physiological 20–450 Hz sEMG band, so a standard bandpass lets it straight through — inflating the quiet baseline on Stage 5/6! A 50 Hz notch filter kills the hum, but it also carves a hole out of genuine 50 Hz motor-unit power. That is why SENIAM recommends preventing mains hum at the source (skin abrasion, alcohol prep, good reference electrode, shielded leads) rather than relying on notch filters.',
    },
  },
  'motion-sway': {
    label: 'Severe Motion Artefact',
    stage: 1,
    params: {
      useDc: true,
      dcOffsetMv: 0.12,
      useMotion: true,
      motionArtefactMv: 0.72,
      useMains: false,
      mains50HzMv: 0.0,
      highpassHz: 20,
      lowpassHz: 450,
      applyNotch50Hz: false,
      envelopeMethod: 'butterworth',
      envelopeCutoffHz: 6,
      rmsWindowMs: 100,
      mvcReferenceMv: 0.45,
    },
    prompt: {
      question: 'In Stage 1, huge slow cable-sway waves almost bury the first 45% MVC burst. Step to Stage 3 (Bandpass 20–450 Hz) — how does the filter separate the muscle bursts from the much larger motion artefact?',
      answer: 'Even though the motion artefact is larger in amplitude than the EMG, they live in completely different frequency bands: cable sway sits below 5–10 Hz while surface EMG sits between 20 and 450 Hz! The 20 Hz high-pass filter cleanly slices off the slow baseline sway while leaving the muscle bursts intact.',
    },
  },
  'envelope-compare': {
    label: 'Envelope Smoothing Trade-Off',
    stage: 5,
    params: {
      useDc: true,
      dcOffsetMv: 0.12,
      useMotion: true,
      motionArtefactMv: 0.25,
      useMains: false,
      mains50HzMv: 0.0,
      highpassHz: 20,
      lowpassHz: 450,
      applyNotch50Hz: false,
      envelopeMethod: 'butterworth',
      envelopeCutoffHz: 6,
      rmsWindowMs: 100,
      mvcReferenceMv: 0.45,
    },
    prompt: {
      question: 'On Stage 5 (Linear Envelope), drag the Envelope Low-Pass Cutoff from 2 Hz up to 20 Hz, and compare against Moving RMS (100 ms). How does smoothing cutoff affect onset timing vs. curve smoothness?',
      answer: 'A very low envelope cutoff (2 Hz) or wide RMS window (200 ms) makes a silky smooth curve, but smears out rapid burst onsets and blunts short peak activations. A higher cutoff (12–20 Hz) tracks fast explosive tasks (like sprinting or jumps) more sharply but retains more ripple. Typical biomechanics choices are 6 Hz (gait/isometrics) to 10–15 Hz (rapid ballistic tasks).',
    },
  },
  'emd-delay': {
    label: 'Electromechanical Delay (EMD)',
    stage: 6,
    params: {
      useDc: true,
      dcOffsetMv: 0.12,
      useMotion: true,
      motionArtefactMv: 0.25,
      useMains: false,
      mains50HzMv: 0.0,
      highpassHz: 20,
      lowpassHz: 450,
      applyNotch50Hz: false,
      envelopeMethod: 'butterworth',
      envelopeCutoffHz: 6,
      rmsWindowMs: 100,
      mvcReferenceMv: 0.45,
      showEmd: true,
      emdMs: 65,
    },
    prompt: {
      question: 'Look closely at the onset of Burst 1 (~0.72 s) and Burst 2 (~2.18 s): the electrical sEMG (%MVC) rises BEFORE mechanical muscle force appears. What causes this 20–100 ms Electromechanical Delay (EMD)?',
      answer: 'EMD is NOT nerve conduction lag — it is the time required for excitation–contraction coupling (action potential propagation, Ca²⁺ release, cross-bridge cycling) plus taking up slack in the series elastic component (tendon and aponeurosis) before external joint force can be detected! Notice why EMD matters when synchronising EMG with force plates or high-speed video.',
    },
  },
};

const state = {
  activePreset: 'walkthrough',
  stage: 1,
  params: { ...PRESETS.walkthrough.params },
};

const els = {
  toggleDc: document.getElementById('ctrl-toggle-dc'),
  dc: document.getElementById('ctrl-dc'),
  valDc: document.getElementById('val-dc'),
  toggleMotion: document.getElementById('ctrl-toggle-motion'),
  motion: document.getElementById('ctrl-motion'),
  valMotion: document.getElementById('val-motion'),
  toggleMains: document.getElementById('ctrl-toggle-mains'),
  mains: document.getElementById('ctrl-mains'),
  valMains: document.getElementById('val-mains'),

  envMethod: document.getElementById('ctrl-env-method'),
  wrapEnvFc: document.getElementById('wrap-env-fc'),
  envFc: document.getElementById('ctrl-env-fc'),
  valEnvFc: document.getElementById('val-env-fc'),
  wrapRmsMs: document.getElementById('wrap-rms-ms'),
  rmsMs: document.getElementById('ctrl-rms-ms'),
  valRmsMs: document.getElementById('val-rms-ms'),
  showEmd: document.getElementById('ctrl-show-emd'),
  emd: document.getElementById('ctrl-emd'),
  valEmd: document.getElementById('val-emd'),

  hp: document.getElementById('ctrl-hp'),
  valHp: document.getElementById('val-hp'),
  lp: document.getElementById('ctrl-lp'),
  valLp: document.getElementById('val-lp'),
  notch: document.getElementById('ctrl-notch'),
  mvc: document.getElementById('ctrl-mvc'),
  valMvc: document.getElementById('val-mvc'),

  stepBtns: Array.from(document.querySelectorAll('[data-stage]')),
  btnPrev: document.getElementById('btn-prev-stage'),
  btnNext: document.getElementById('btn-next-stage'),
  stageExplain: document.getElementById('stage-explain'),

  kpiStage: document.getElementById('kpi-stage'),
  kpiStageName: document.getElementById('kpi-stage-name'),
  kpiMvc: document.getElementById('kpi-mvc'),
  kpiEnvSub: document.getElementById('kpi-env-sub'),
  kpiSnr: document.getElementById('kpi-snr'),
  kpiDcSub: document.getElementById('kpi-dc-sub'),
  kpiMdf: document.getElementById('kpi-mdf'),
  kpiMnfSub: document.getElementById('kpi-mnf-sub'),

  mainChartTitle: document.getElementById('main-chart-title'),
  mainChartLegend: document.getElementById('main-chart-legend'),
  psdTitle: document.getElementById('psd-title'),

  promptBadge: document.getElementById('prompt-badge'),
  promptQuestion: document.getElementById('prompt-question'),
  promptAnswer: document.getElementById('prompt-answer'),
  btnReveal: document.getElementById('btn-reveal-answer'),

  presetBtns: Array.from(document.querySelectorAll('[data-preset]')),
  btnReset: document.getElementById('btn-reset'),
};

const stageChart = new TimeSeriesChart(document.getElementById('chart-stage'));
const rawRefChart = new TimeSeriesChart(document.getElementById('chart-raw-ref'));
const psdChart = new TimeSeriesChart(document.getElementById('chart-psd'));
const timeGroup = new SyncedChartGroup([stageChart, rawRefChart]);

const shell = initAppShell({
  onLevelChange: () => {
    updateAndRender();
    requestAnimationFrame(() => {
      timeGroup.renderAll();
      psdChart.render();
    });
  },
  onProjectorChange: () => {
    requestAnimationFrame(() => {
      timeGroup.renderAll();
      psdChart.render();
    });
  },
});

function syncControls() {
  const p = state.params;
  els.toggleDc.checked = p.useDc;
  els.dc.value = String(p.dcOffsetMv);
  els.dc.disabled = !p.useDc;
  els.valDc.textContent = p.useDc ? `${p.dcOffsetMv.toFixed(2)} mV` : 'Off';

  els.toggleMotion.checked = p.useMotion;
  els.motion.value = String(p.motionArtefactMv);
  els.motion.disabled = !p.useMotion;
  els.valMotion.textContent = p.useMotion ? `${p.motionArtefactMv.toFixed(2)} mV` : 'Off';

  els.toggleMains.checked = p.useMains;
  els.mains.value = String(p.mains50HzMv);
  els.mains.disabled = !p.useMains;
  els.valMains.textContent = p.useMains ? `${p.mains50HzMv.toFixed(2)} mV` : 'Off';

  els.envMethod.value = p.envelopeMethod;
  els.wrapEnvFc.hidden = p.envelopeMethod !== 'butterworth';
  els.wrapRmsMs.hidden = p.envelopeMethod !== 'rms';
  els.envFc.value = String(p.envelopeCutoffHz);
  els.valEnvFc.textContent = `${p.envelopeCutoffHz} Hz`;
  els.rmsMs.value = String(p.rmsWindowMs);
  els.valRmsMs.textContent = `${p.rmsWindowMs} ms`;
  els.showEmd.checked = Boolean(p.showEmd);
  els.emd.value = String(p.emdMs || 55);
  els.emd.disabled = !p.showEmd;
  els.valEmd.textContent = p.showEmd ? `${p.emdMs || 55} ms` : 'Off';

  els.hp.value = String(p.highpassHz);
  els.valHp.textContent = `${p.highpassHz} Hz`;
  els.lp.value = String(p.lowpassHz);
  els.valLp.textContent = `${p.lowpassHz} Hz`;
  els.notch.checked = p.applyNotch50Hz;
  els.mvc.value = String(p.mvcReferenceMv);
  els.valMvc.textContent = `${p.mvcReferenceMv.toFixed(2)} mV`;

  els.stepBtns.forEach((btn) => {
    const s = Number(btn.dataset.stage);
    btn.classList.toggle('is-done', s < state.stage);
    if (s === state.stage) btn.setAttribute('aria-current', 'step');
    else btn.removeAttribute('aria-current');
  });
  els.btnPrev.disabled = state.stage <= 1;
  els.btnNext.disabled = state.stage >= 6;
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

function applyPreset(key) {
  const preset = PRESETS[key];
  if (!preset) return;
  state.activePreset = key;
  state.stage = preset.stage;
  Object.assign(state.params, preset.params);
  updatePresetButtons();
  if (preset.forceLevel && shell.state.level !== preset.forceLevel) {
    shell.setLevel(preset.forceLevel);
  }
  setPrompt(`What to look for · ${preset.label}`, preset.prompt.question, preset.prompt.answer);
  syncControls();
  updateAndRender();
}

function updateAndRender() {
  const p = state.params;
  const isAdvanced = shell.state.level === 'advanced';

  const trial = generateSyntheticEmg({
    sampleRate: 1000,
    durationS: 4.0,
    dcOffsetMv: p.useDc ? p.dcOffsetMv : 0,
    motionArtefactMv: p.useMotion ? p.motionArtefactMv : 0,
    mains50HzMv: p.useMains ? p.mains50HzMv : 0,
    burst1PctMvc: 45,
    burst2PctMvc: 80,
    mvcPeakEnvMv: 0.45,
    emdMs: p.emdMs || 55,
  });

  const pipe = runEmgPipeline({
    time: trial.time,
    raw: trial.raw,
    sampleRate: trial.sampleRate,
    highpassHz: p.highpassHz,
    lowpassHz: p.lowpassHz,
    applyNotch50Hz: p.applyNotch50Hz,
    envelopeMethod: p.envelopeMethod,
    envelopeCutoffHz: p.envelopeCutoffHz,
    rmsWindowMs: p.rmsWindowMs,
    mvcReferenceMv: p.mvcReferenceMv,
  });

  const activeSig = pipe.stages[state.stage];
  const info = STAGE_INFO[state.stage];
  const xDomain = [trial.time[0], trial.time[trial.time.length - 1]];

  // KPIs
  els.kpiStage.textContent = `${state.stage} / 6`;
  els.kpiStageName.textContent = `${info.name} (1000 Hz)`;
  els.stageExplain.textContent = info.explain;

  els.kpiMvc.textContent = `${pipe.metrics.peakPctMvc.toFixed(1)}%`;
  els.kpiEnvSub.textContent = `Peak envelope: ${pipe.metrics.peakEnvMv.toFixed(2)} mV`;
  els.kpiSnr.textContent = `${pipe.metrics.snrDb.toFixed(1)} dB`;
  els.kpiDcSub.textContent = `Raw DC mean: ${pipe.metrics.dcMean >= 0 ? '+' : ''}${pipe.metrics.dcMean.toFixed(2)} mV`;

  // Main Stage Chart
  els.mainChartTitle.textContent = info.title;
  const series = [];
  let yMin = Infinity;
  let yMax = -Infinity;

  if (state.stage === 5) {
    series.push({
      name: 'Rectified',
      unit: 'mV',
      decimals: 3,
      x: trial.time,
      y: pipe.stages[4],
      color: 'rgba(148, 163, 184, 0.55)',
      width: 1.0,
      hideInTooltip: true,
    });
    series.push({
      name: p.envelopeMethod === 'rms' ? `RMS (${p.rmsWindowMs} ms)` : `Envelope (${p.envelopeCutoffHz} Hz)`,
      unit: 'mV',
      decimals: 3,
      x: trial.time,
      y: activeSig,
      color: info.color,
      width: 2.8,
    });
    els.mainChartLegend.innerHTML = `
      <span class="legend-item"><span class="legend-swatch" style="background:#CBD5E1;"></span>Rectified |x|</span>
      <span class="legend-item"><span class="legend-swatch" style="background:var(--series-vermilion);"></span>Smoothed Envelope</span>
    `;
    yMin = 0;
    yMax = Math.max(0.6, Math.max(...pipe.stages[4]) * 1.05);
  } else if (state.stage === 6) {
    series.push({
      name: 'True Neural Drive',
      unit: '%MVC',
      decimals: 1,
      x: trial.time,
      y: trial.trueActivationPct,
      color: '#009E73',
      width: 1.9,
      dash: [6, 4],
    });
    series.push({
      name: 'sEMG %MVC',
      unit: '%MVC',
      decimals: 1,
      x: trial.time,
      y: activeSig,
      color: info.color,
      width: 2.8,
    });
    if (p.showEmd) {
      series.push({
        name: `Muscle Force (+${p.emdMs || 55} ms EMD)`,
        unit: '%MVC',
        decimals: 1,
        x: trial.time,
        y: trial.muscleForcePct,
        color: '#0072B2',
        width: 2.5,
      });
    }
    els.mainChartLegend.innerHTML = `
      <span class="legend-item"><span class="legend-swatch" style="background:var(--series-purple);"></span>Normalised sEMG (%MVC)</span>
      <span class="legend-item"><span class="legend-swatch legend-swatch--dashed" style="color:var(--series-green);"></span>True Neural Drive</span>
      ${p.showEmd ? `<span class="legend-item"><span class="legend-swatch" style="background:var(--series-blue);"></span>Muscle Force (+${p.emdMs || 55} ms EMD)</span>` : ''}
    `;
    yMin = 0;
    yMax = Math.max(110, Math.max(...activeSig) * 1.15);
  } else {
    series.push({
      name: info.name,
      unit: info.unit,
      decimals: 3,
      x: trial.time,
      y: activeSig,
      color: info.color,
      width: 1.4,
    });
    els.mainChartLegend.innerHTML = `
      <span class="legend-item"><span class="legend-swatch" style="background:${info.color};"></span>${info.name} (${info.unit})</span>
    `;
    for (let i = 0; i < activeSig.length; i++) {
      if (activeSig[i] < yMin) yMin = activeSig[i];
      if (activeSig[i] > yMax) yMax = activeSig[i];
    }
    const pad = Math.max(0.15, (yMax - yMin) * 0.12);
    if (state.stage === 4) {
      yMin = 0;
      yMax = yMax + pad;
    } else {
      const sym = Math.max(Math.abs(yMin), Math.abs(yMax)) + pad;
      yMin = -sym;
      yMax = sym;
    }
  }

  const hLines = state.stage === 6
    ? [{ y: 100, label: '100% MVC Reference', color: '#334155', dash: [6, 4], align: 'right' }]
    : [{ y: 0, color: '#475569', dash: [5, 4] }];

  const bands = [
    { x0: 0.72, x1: 1.58, label: 'Burst 1 (~45% MVC)', shortLabel: 'Burst 1', color: 'rgba(0, 114, 178, 0.06)', textColor: '#334155' },
    { x0: 2.18, x1: 3.15, label: 'Burst 2 (~80% MVC)', shortLabel: 'Burst 2', color: 'rgba(0, 158, 115, 0.07)', textColor: '#065F46' },
  ];

  stageChart.setData({
    xDomain,
    yDomain: [yMin, yMax],
    xLabel: 'Time (s)',
    yLabel: state.stage === 6 ? 'Activation (%MVC)' : 'Surface EMG Amplitude (mV)',
    bands,
    hLines,
    series,
  });

  // Core reference chart: Raw sEMG
  if (!isAdvanced) {
    let rMax = 0.5;
    for (let i = 0; i < trial.raw.length; i++) rMax = Math.max(rMax, Math.abs(trial.raw[i]));
    rawRefChart.setData({
      xDomain,
      yDomain: [-rMax * 1.15, rMax * 1.15],
      xLabel: 'Time (s)',
      yLabel: 'Raw sEMG (mV)',
      hLines: [{ y: 0, color: '#64748B', dash: [4, 4] }],
      series: [{ name: 'Raw', unit: 'mV', decimals: 3, x: trial.time, y: trial.raw, color: '#64748B', width: 1.2 }],
    });
  }

  // Advanced PSD chart (computed on Stage 1, 2, or 3 — or Stage 3 when viewing Stages 4–6 so spectrum stays meaningful)
  const psdSourceStage = state.stage <= 3 ? state.stage : 3;
  const psd = computePsd(pipe.stages[psdSourceStage], trial.sampleRate);
  els.kpiMdf.textContent = `${psd.mdfHz.toFixed(0)} Hz`;
  els.kpiMnfSub.textContent = `Mean freq (MNF): ${psd.mnfHz.toFixed(0)} Hz`;

  if (isAdvanced) {
    els.psdTitle.textContent = `Power Spectral Density (FFT) — Stage ${psdSourceStage}: ${STAGE_INFO[psdSourceStage].name}`;
    const maxF = 400;
    const xs = [];
    const ys = [];
    let pMax = 1e-6;
    for (let i = 0; i < psd.freqs.length; i++) {
      if (psd.freqs[i] > maxF) break;
      xs.push(psd.freqs[i]);
      ys.push(psd.power[i]);
      if (psd.power[i] > pMax) pMax = psd.power[i];
    }

    psdChart.setData({
      xDomain: [0, maxF],
      yDomain: [0, pMax * 1.15],
      xLabel: 'Frequency (Hz)',
      yLabel: 'Power Density (mV²·Hz⁻¹)',
      bands: [
        { x0: 0, x1: p.highpassHz, label: 'Motion band', shortLabel: '<HP', color: 'rgba(213, 94, 0, 0.09)', textColor: '#9A3412' },
      ],
      vLines: [
        { x: 50, label: '50 Hz UK Mains', color: '#D55E00', row: 0 },
        { x: psd.mdfHz, label: `MDF ${psd.mdfHz.toFixed(0)} Hz`, color: '#009E73', row: 1 },
      ],
      series: [{ name: 'PSD', unit: 'mV²/Hz', decimals: 5, x: xs, y: ys, color: '#CC79A7', width: 2.0 }],
    });
  }
}

// ---------- Event Listeners ----------
els.stepBtns.forEach((btn) => {
  btn.addEventListener('click', () => {
    state.stage = Number(btn.dataset.stage);
    syncControls();
    updateAndRender();
  });
});

els.btnPrev.addEventListener('click', () => {
  if (state.stage > 1) {
    state.stage--;
    syncControls();
    updateAndRender();
  }
});

els.btnNext.addEventListener('click', () => {
  if (state.stage < 6) {
    state.stage++;
    syncControls();
    updateAndRender();
  }
});

function bindControl(el, event, fn) {
  el.addEventListener(event, () => {
    fn();
    syncControls();
    updateAndRender();
  });
}

bindControl(els.toggleDc, 'change', () => { state.params.useDc = els.toggleDc.checked; });
bindControl(els.dc, 'input', () => { state.params.dcOffsetMv = Number(els.dc.value); });
bindControl(els.toggleMotion, 'change', () => { state.params.useMotion = els.toggleMotion.checked; });
bindControl(els.motion, 'input', () => { state.params.motionArtefactMv = Number(els.motion.value); });
bindControl(els.toggleMains, 'change', () => { state.params.useMains = els.toggleMains.checked; });
bindControl(els.mains, 'input', () => { state.params.mains50HzMv = Number(els.mains.value); });

bindControl(els.envMethod, 'change', () => { state.params.envelopeMethod = els.envMethod.value; });
bindControl(els.envFc, 'input', () => { state.params.envelopeCutoffHz = Number(els.envFc.value); });
bindControl(els.rmsMs, 'input', () => { state.params.rmsWindowMs = Number(els.rmsMs.value); });
bindControl(els.showEmd, 'change', () => {
  state.params.showEmd = els.showEmd.checked;
  if (state.params.showEmd && state.stage < 6) state.stage = 6;
});
bindControl(els.emd, 'input', () => { state.params.emdMs = Number(els.emd.value); });
bindControl(els.hp, 'input', () => { state.params.highpassHz = Number(els.hp.value); });
bindControl(els.lp, 'input', () => { state.params.lowpassHz = Number(els.lp.value); });
bindControl(els.notch, 'change', () => { state.params.applyNotch50Hz = els.notch.checked; });
bindControl(els.mvc, 'input', () => { state.params.mvcReferenceMv = Number(els.mvc.value); });

els.presetBtns.forEach((btn) => {
  btn.addEventListener('click', () => applyPreset(btn.dataset.preset));
});
els.btnReset.addEventListener('click', () => applyPreset('walkthrough'));

els.btnReveal.addEventListener('click', () => {
  const willShow = els.promptAnswer.hidden;
  els.promptAnswer.hidden = !willShow;
  els.btnReveal.setAttribute('aria-expanded', String(willShow));
  els.btnReveal.textContent = willShow ? 'Hide explanation' : 'Reveal explanation';
});

const initialPreset = shell.state.preset && PRESETS[shell.state.preset] ? shell.state.preset : 'walkthrough';
applyPreset(initialPreset);

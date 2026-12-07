import { initAppShell, showToast } from '../../shared/js/app-shell.js';
import { TimeSeriesChart, SyncedChartGroup } from '../../shared/js/chart-canvas.js';
import { generateSyntheticCmj, analyseCmj } from '../../shared/js/math/cmj.js';
import { GRAVITY } from '../../shared/js/math/integration.js';
import { parseForceCsv } from '../../shared/js/csv-parser.js';

const PRESETS = {
  textbook: {
    label: 'Textbook CMJ',
    source: 'synthetic',
    params: {
      massKg: 75,
      targetJumpHeightM: 0.38,
      cmDepthM: 0.32,
      landingTuckM: 0.0,
      landingDurationS: 0.17,
      bwBiasN: 0,
      onsetMethod: '5sd',
      onsetManualN: 25,
      flightMethod: 'fixed',
      flightThresholdN: 20,
      sampleRate: 1000,
      noiseSdN: 1.2,
    },
    prompt: {
      question: 'Look at the red (−) unweighting area and the green (+) braking + propulsion area on the Force–Time trace. Why must the positive area above Body Weight exceed the negative area below Body Weight for the athlete to jump?',
      answer: 'By the Impulse–Momentum theorem (J_net = m · Δv), the athlete starts from rest (v = 0). The negative unweighting impulse accelerates the centre of mass downward, and the initial portion of the positive area (braking impulse) merely brings velocity back to zero at the bottom of the countermovement. Only the surplus positive impulse (propulsive impulse) generates upward takeoff velocity v_TO. Because takeoff and landing postures match here (0 cm tuck), Flight-Time and Impulse–Momentum jump heights agree closely.',
    },
  },
  'landing-tuck': {
    label: 'Landing Tuck Trap',
    source: 'synthetic',
    params: {
      massKg: 75,
      targetJumpHeightM: 0.38,
      cmDepthM: 0.32,
      landingTuckM: 0.09,
      landingDurationS: 0.18,
      bwBiasN: 0,
      onsetMethod: '5sd',
      onsetManualN: 25,
      flightMethod: 'fixed',
      flightThresholdN: 20,
      sampleRate: 1000,
      noiseSdN: 1.2,
    },
    prompt: {
      question: 'This athlete produces the exact same takeoff velocity (0.38 m true jump height), but bends their knees and ankles slightly (9 cm CoM tuck) before touching down. Before clicking Reveal: which jump-height method gets fooled, and in which direction?',
      answer: 'Flight-Time jump height (h_FT = g·t²/8) assumes the centre of mass is at the exact same height at landing as at takeoff. Tucking the legs delays touchdown, artificially lengthening flight time and inflating h_FT by ~4–5 cm! Impulse–Momentum (h_IM) is calculated strictly before takeoff and is completely immune to landing posture — which is why it is the laboratory gold standard.',
    },
  },
  'bw-error': {
    label: 'Weighing Error (+12 N)',
    source: 'synthetic',
    params: {
      massKg: 75,
      targetJumpHeightM: 0.38,
      cmDepthM: 0.32,
      landingTuckM: 0.0,
      landingDurationS: 0.17,
      bwBiasN: 12,
      onsetMethod: '5sd',
      onsetManualN: 25,
      flightMethod: 'fixed',
      flightThresholdN: 20,
      sampleRate: 1000,
      noiseSdN: 1.2,
    },
    prompt: {
      question: 'Only +12 N (~1.2 kg, ~1.6% of body weight) of weighing offset error has been added — as happens if an athlete shifts weight or the plate is poorly zeroed. Why does Impulse–Momentum jump height drop by ~4 cm while Flight-Time barely changes?',
      answer: 'Net force is F_z − BW_est. Overestimating BW by +12 N subtracts 12 N at every single millisecond across the ~0.77 s push-off, creating a spurious negative impulse of −9.2 N·s (Δv ≈ −0.12 m·s⁻¹). Because h_IM scales with v_TO², a small velocity drift causes a large jump-height error! Switch to Advanced mode and look at the CoM Displacement plot to see the tell-tale integration drift.',
    },
  },
  'threshold-test': {
    label: 'Threshold Sensitivity',
    source: 'synthetic',
    forceLevel: 'advanced',
    params: {
      massKg: 78,
      targetJumpHeightM: 0.36,
      cmDepthM: 0.34,
      landingTuckM: 0.0,
      landingDurationS: 0.17,
      bwBiasN: 0,
      onsetMethod: '5pct',
      onsetManualN: 40,
      flightMethod: 'fixed',
      flightThresholdN: 20,
      sampleRate: 1000,
      noiseSdN: 2.0,
    },
    prompt: {
      question: 'Movement onset is currently set to a coarse BW − 5% BW (~38 N) threshold. Toggle between "BW − 5 SD (Owen/McMahon −30 ms)" and "BW − 5% BW" in the sidebar: what happens to Time-to-Takeoff, RSI-modified, and h_IM?',
      answer: 'A coarser onset threshold detects movement later, after the athlete has already started accelerating downward! Missing that early negative unweighting impulse both artificially shortens Time-to-Takeoff (inflating RSI-mod) and biases the integrated takeoff velocity slightly upward because integration falsely assumes v = 0 at the late threshold crossing. This is why Owen et al. (2014) and McMahon et al. (2018) recommend starting integration 30 ms before the BW − 5 SD crossing.',
    },
  },
  'stiff-landing': {
    label: 'Stiff vs. Compliant Landing',
    source: 'synthetic',
    params: {
      massKg: 75,
      targetJumpHeightM: 0.38,
      cmDepthM: 0.32,
      landingTuckM: 0.0,
      landingDurationS: 0.075,
      bwBiasN: 0,
      onsetMethod: '5sd',
      onsetManualN: 25,
      flightMethod: 'fixed',
      flightThresholdN: 20,
      sampleRate: 1000,
      noiseSdN: 1.2,
    },
    prompt: {
      question: 'This athlete lands "stiffly" (75 ms braking duration), generating a massive >6 BW impact spike. Drag the "Landing Cushioning" slider up to 280 ms (compliant landing): does total landing impulse (m·v) change, or only peak force and loading rate?',
      answer: 'By the Impulse–Momentum theorem (J = F · t = m · Δv), stopping the same falling body from the same jump height ALWAYS requires the exact same net landing impulse! Extending braking duration from 75 ms (stiff) to 280 ms (compliant knee/hip flexion) spreads that identical impulse over nearly 4× the time — slashing peak impact force from >6 BW down to ~2.3 BW and dramatically reducing ACL / musculoskeletal loading rate!',
    },
  },
  'kistler-sample': {
    label: 'Sample Kistler CSV',
    source: 'kistler-sample',
    forceLevel: 'advanced',
    params: {
      bwBiasN: 0,
      onsetMethod: '5sd',
      onsetManualN: 25,
      flightMethod: 'fixed',
      flightThresholdN: 20,
    },
    prompt: {
      question: 'You are inspecting a 1000 Hz Kistler BioWare force-plate trial (78.4 kg athlete). Compare h_IM vs. h_FT and inspect the 6 McMahon et al. phases: why is h_FT slightly higher than h_IM in most real lab trials?',
      answer: 'Even when instructed to land straight-legged, most participants slightly flex their ankles and knees (~2–4 cm) prior to impact to cushion landing forces. That tiny landing tuck adds ~10–15 ms to flight time, making h_FT ~1.5–2.5 cm higher than h_IM. Try dragging your own Kistler BioWare or generic CSV onto the dropzone to inspect real CCCU lab data!',
    },
  },
};

const state = {
  source: 'synthetic', // 'synthetic' | 'csv'
  activePreset: 'textbook',
  csvTrial: null,
  csvName: '',
  params: { ...PRESETS.textbook.params },
  showImpulse: true,
};

// DOM references
const els = {
  mass: document.getElementById('ctrl-mass'),
  height: document.getElementById('ctrl-height'),
  depth: document.getElementById('ctrl-depth'),
  tuck: document.getElementById('ctrl-tuck'),
  landDur: document.getElementById('ctrl-land-dur'),
  bwBias: document.getElementById('ctrl-bw-bias'),
  showImpulse: document.getElementById('ctrl-show-impulse'),
  onsetMethod: document.getElementById('ctrl-onset-method'),
  onsetManual: document.getElementById('ctrl-onset-manual'),
  manualOnsetWrap: document.getElementById('manual-onset-wrap'),
  flightMethod: document.getElementById('ctrl-flight-method'),
  flightN: document.getElementById('ctrl-flight-n'),
  fixedFlightWrap: document.getElementById('fixed-flight-wrap'),
  fs: document.getElementById('ctrl-fs'),
  noise: document.getElementById('ctrl-noise'),

  valMass: document.getElementById('val-mass'),
  valTrueBw: document.getElementById('val-true-bw'),
  valHeight: document.getElementById('val-height'),
  valDepth: document.getElementById('val-depth'),
  valTuck: document.getElementById('val-tuck'),
  valLandDur: document.getElementById('val-land-dur'),
  valBwBias: document.getElementById('val-bw-bias'),
  valOnsetManual: document.getElementById('val-onset-manual'),
  valFlightN: document.getElementById('val-flight-n'),
  valFs: document.getElementById('val-fs'),
  valNoise: document.getElementById('val-noise'),

  kpiHim: document.getElementById('kpi-him'),
  kpiHimSub: document.getElementById('kpi-him-sub'),
  kpiHft: document.getElementById('kpi-hft'),
  kpiHftSub: document.getElementById('kpi-hft-sub'),
  kpiDiff: document.getElementById('kpi-diff'),
  kpiDiffTag: document.getElementById('kpi-diff-tag'),
  kpiVto: document.getElementById('kpi-vto'),
  kpiImpulseSub: document.getElementById('kpi-impulse-sub'),
  kpiRsiMod: document.getElementById('kpi-rsimod'),
  kpiTttSub: document.getElementById('kpi-ttt-sub'),

  promptBadge: document.getElementById('prompt-badge'),
  promptQuestion: document.getElementById('prompt-question'),
  promptAnswer: document.getElementById('prompt-answer'),
  btnReveal: document.getElementById('btn-reveal-answer'),

  phaseTableBody: document.getElementById('phase-table-body'),
  syntheticControls: document.getElementById('synthetic-controls'),
  csvBanner: document.getElementById('csv-source-banner'),
  csvSourceLabel: document.getElementById('csv-source-label'),
  csvWarnings: document.getElementById('csv-warnings'),
  csvDropzone: document.getElementById('csv-dropzone'),
  csvFileInput: document.getElementById('csv-file-input'),
  btnLoadKistler: document.getElementById('btn-load-kistler'),
  btnBackSynthetic: document.getElementById('btn-back-synthetic'),
  btnReset: document.getElementById('btn-reset'),
  presetBtns: Array.from(document.querySelectorAll('[data-preset]')),
};

// Initialise Charts
const forceChart = new TimeSeriesChart(document.getElementById('chart-force'));
const velChart = new TimeSeriesChart(document.getElementById('chart-velocity'));
const dispChart = new TimeSeriesChart(document.getElementById('chart-displacement'));
const chartGroup = new SyncedChartGroup([forceChart, velChart, dispChart]);

// Initialise Shared App Shell
const shell = initAppShell({
  onLevelChange: () => {
    updateAndRender();
    // Ensure newly revealed displacement canvas measures its fresh size
    requestAnimationFrame(() => chartGroup.renderAll());
  },
  onProjectorChange: () => {
    requestAnimationFrame(() => chartGroup.renderAll());
  },
});

function syncControlsFromState() {
  const p = state.params;
  els.mass.value = p.massKg;
  els.height.value = p.targetJumpHeightM;
  els.depth.value = p.cmDepthM;
  els.tuck.value = (p.landingTuckM * 100).toFixed(1);
  els.landDur.value = String(Math.round((p.landingDurationS || 0.17) * 1000));
  els.bwBias.value = p.bwBiasN;
  els.showImpulse.checked = state.showImpulse;
  els.onsetMethod.value = p.onsetMethod;
  els.onsetManual.value = p.onsetManualN;
  els.flightMethod.value = p.flightMethod;
  els.flightN.value = p.flightThresholdN;
  els.fs.value = String(p.sampleRate);
  els.noise.value = p.noiseSdN;

  els.valMass.textContent = `${Number(p.massKg).toFixed(1)} kg`;
  els.valTrueBw.textContent = `${(p.massKg * GRAVITY).toFixed(1)} N`;
  els.valHeight.textContent = `${Number(p.targetJumpHeightM).toFixed(2)} m`;
  els.valDepth.textContent = `${Number(p.cmDepthM).toFixed(2)} m`;
  els.valTuck.textContent = `${(p.landingTuckM * 100).toFixed(1)} cm`;
  const durMs = Math.round((p.landingDurationS || 0.17) * 1000);
  els.valLandDur.textContent = `${durMs} ms (${durMs <= 105 ? 'Stiff' : durMs >= 240 ? 'Compliant' : 'Moderate'})`;
  els.valBwBias.textContent = `${p.bwBiasN >= 0 ? '+' : ''}${Number(p.bwBiasN).toFixed(1)} N`;
  els.valOnsetManual.textContent = `${p.onsetManualN} N`;
  els.valFlightN.textContent = `${p.flightThresholdN} N`;
  els.valFs.textContent = `${p.sampleRate} Hz`;
  els.valNoise.textContent = `${Number(p.noiseSdN).toFixed(1)} N`;

  els.manualOnsetWrap.hidden = p.onsetMethod !== 'manual';
  els.fixedFlightWrap.hidden = p.flightMethod !== 'fixed';

  const isCsv = state.source === 'csv';
  els.syntheticControls.classList.toggle('is-disabled', isCsv);
  document.querySelectorAll('.synthetic-only-adv').forEach((node) => {
    node.classList.toggle('is-disabled', isCsv);
  });
  els.csvBanner.hidden = !isCsv;
}

function setPrompt(badgeText, questionText, answerText) {
  els.promptBadge.textContent = badgeText;
  els.promptQuestion.textContent = questionText;
  els.promptAnswer.textContent = answerText;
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
    els.csvSourceLabel.innerHTML = `<strong>${filename}</strong> · ${parsed.format === 'kistler-bioware' ? 'Kistler BioWare' : 'Generic CSV'} · ${parsed.sampleRate} Hz · ${parsed.fz.length} samples`;

    if (parsed.warnings.length > 0) {
      els.csvWarnings.textContent = parsed.warnings.join(' ');
      els.csvWarnings.hidden = false;
    } else {
      els.csvWarnings.hidden = true;
    }

    syncControlsFromState();
    updateAndRender();
    showToast(`Loaded ${filename} locally (${parsed.sampleRate} Hz)`);
  } catch (err) {
    els.csvWarnings.textContent = err.message;
    els.csvWarnings.hidden = false;
    showToast('Could not parse CSV file');
  }
}

async function applyPreset(presetKey) {
  const preset = PRESETS[presetKey];
  if (!preset) return;
  state.activePreset = presetKey;
  updatePresetButtons();

  if (preset.forceLevel && shell.state.level !== preset.forceLevel) {
    shell.setLevel(preset.forceLevel);
  }

  Object.assign(state.params, preset.params);
  setPrompt(`What to look for · ${preset.label}`, preset.prompt.question, preset.prompt.answer);

  if (preset.source === 'kistler-sample') {
    await loadBundledKistlerSample();
  } else {
    state.source = 'synthetic';
    els.csvWarnings.hidden = true;
    syncControlsFromState();
    updateAndRender();
  }
}

function updateAndRender() {
  const isAdvanced = shell.state.level === 'advanced';
  const p = state.params;

  let trial;
  if (state.source === 'csv' && state.csvTrial) {
    trial = state.csvTrial;
  } else {
    trial = generateSyntheticCmj({
      massKg: p.massKg,
      targetJumpHeightM: p.targetJumpHeightM,
      cmDepthM: p.cmDepthM,
      landingTuckM: p.landingTuckM,
      landingDurationS: p.landingDurationS || 0.17,
      sampleRate: p.sampleRate,
      noiseSdN: p.noiseSdN,
    });
  }

  const res = analyseCmj({
    time: trial.time,
    fz: trial.fz,
    sampleRate: trial.sampleRate,
    bwBiasN: p.bwBiasN,
    onsetMethod: p.onsetMethod,
    onsetManualN: p.onsetManualN,
    flightMethod: p.flightMethod,
    flightThresholdN: p.flightThresholdN,
  });

  renderKpis(res);
  renderCharts(res, isAdvanced);
  renderPhaseTable(res);
}

function renderKpis(res) {
  const m = res.metrics;
  els.kpiHim.textContent = `${m.jumpHeightIm.toFixed(3)} m`;
  els.kpiHimSub.textContent = `${(m.jumpHeightIm * 100).toFixed(1)} cm · BW used: ${res.thresholds.bwUsed.toFixed(1)} N`;

  els.kpiHft.textContent = `${m.jumpHeightFt.toFixed(3)} m`;
  els.kpiHftSub.textContent = `${(m.jumpHeightFt * 100).toFixed(1)} cm · t_flight = ${(m.flightTime * 1000).toFixed(0)} ms`;

  const diffCm = m.heightDiff * 100;
  els.kpiDiff.textContent = `${diffCm >= 0 ? '+' : ''}${diffCm.toFixed(1)} cm`;

  const absDiff = Math.abs(diffCm);
  els.kpiDiffTag.className = 'discrepancy-tag';
  if (absDiff <= 1.2) {
    els.kpiDiffTag.classList.add('discrepancy-tag--good');
    els.kpiDiffTag.textContent = 'Close agreement';
  } else if (absDiff <= 3.0) {
    els.kpiDiffTag.classList.add('discrepancy-tag--warn');
    els.kpiDiffTag.textContent = diffCm > 0 ? 'FT slightly inflated' : 'IM slightly higher';
  } else {
    els.kpiDiffTag.classList.add('discrepancy-tag--alert');
    if (Math.abs(res.thresholds.bwBiasN) >= 5) {
      els.kpiDiffTag.textContent = 'BW integration drift!';
    } else if (diffCm > 0) {
      els.kpiDiffTag.textContent = 'Landing tuck / FT bias!';
    } else {
      els.kpiDiffTag.textContent = 'Large method divergence!';
    }
  }

  els.kpiVto.textContent = `${m.vTakeoff.toFixed(2)} m·s⁻¹`;
  els.kpiImpulseSub.textContent = `Net impulse: ${m.netImpulse.toFixed(1)} N·s`;

  els.kpiRsiMod.textContent = `${m.rsiMod.toFixed(2)}`;
  els.kpiTttSub.textContent = `Time to takeoff: ${(m.timeToTakeoff * 1000).toFixed(0)} ms`;
}

function renderCharts(res, isAdvanced) {
  const { time, fz, velocity, displacement, events, thresholds } = res;
  const xDomain = [time[0], time[time.length - 1]];
  const bands = isAdvanced ? res.phasesAdvanced : res.phasesCore;

  // Dynamic Y bounds with comfortable headroom
  let fMax = 0;
  for (let i = 0; i < fz.length; i++) if (fz[i] > fMax) fMax = fz[i];
  const fYMax = Math.ceil((Math.max(fMax, thresholds.bwUsed * 2.5) * 1.12) / 200) * 200;

  let vMin = 0;
  let vMax = 1;
  for (let i = 0; i <= Math.min(events.landingIdx, velocity.length - 1); i++) {
    if (velocity[i] < vMin) vMin = velocity[i];
    if (velocity[i] > vMax) vMax = velocity[i];
  }
  const vPad = Math.max(0.4, (vMax - vMin) * 0.16);

  const forceHLines = [
    {
      y: thresholds.bwUsed,
      label: `BW = ${thresholds.bwUsed.toFixed(0)} N`,
      color: '#334155',
      dash: [6, 4],
      align: 'left',
    },
  ];
  if (isAdvanced) {
    forceHLines.push(
      {
        y: thresholds.onsetThresholdForce,
        label: `Onset (${thresholds.onsetThresholdForce.toFixed(0)} N)`,
        color: '#CC79A7',
        dash: [2, 3],
        align: 'right',
      },
      {
        y: thresholds.flightThresholdN,
        label: `Flight (${thresholds.flightThresholdN.toFixed(0)} N)`,
        color: '#E69F00',
        dash: [4, 3],
        align: 'right',
      }
    );
  }

  const vLines = [
    { x: events.tOnset, label: 'Onset', color: '#475569', row: 0 },
    { x: events.tLowestCom, label: 'v = 0', color: '#009E73', row: 1 },
    { x: events.tTakeoff, label: 'Takeoff', color: '#D55E00', row: 0 },
    { x: events.tLanding, label: 'Landing', color: '#0072B2', row: 0 },
  ];
  if (isAdvanced) {
    vLines.splice(1, 0, { x: events.tPeakNegVel, label: 'Peak −v', color: '#CC79A7', row: 0 });
  }

  forceChart.setData({
    xDomain,
    yDomain: [-80, fYMax],
    xLabel: 'Time (s)',
    yLabel: 'Vertical GRF, Fz (N)',
    bands,
    hLines: forceHLines,
    vLines,
    series: [
      {
        name: 'Fz',
        unit: 'N',
        decimals: 1,
        x: time,
        y: fz,
        color: '#0072B2',
        width: 2.2,
        fillBaseline: state.showImpulse ? thresholds.bwUsed : undefined,
        fillRange: [events.tOnset, events.tTakeoff],
        positiveFill: 'rgba(0, 158, 115, 0.22)',
        negativeFill: 'rgba(213, 94, 0, 0.22)',
      },
    ],
  });

  // Plot velocity cleanly through landing (clip post-landing noise where integration isn't meaningful)
  const velEndIdx = Math.min(time.length, events.landingIdx + Math.round(0.08 * (1 / Math.max(1e-4, time[1] - time[0]))));
  const tVel = time.slice(0, velEndIdx);
  const yVel = velocity.slice(0, velEndIdx);

  velChart.setData({
    xDomain,
    yDomain: [vMin - vPad, vMax + vPad],
    xLabel: 'Time (s)',
    yLabel: 'CoM Velocity, v (m·s⁻¹)',
    bands,
    hLines: [{ y: 0, label: 'v = 0 m·s⁻¹', color: '#334155', dash: [6, 4], align: 'left' }],
    vLines: [
      { x: events.tLowestCom, color: '#009E73', dash: [4, 4] },
      { x: events.tTakeoff, color: '#D55E00', dash: [4, 4] },
      { x: events.tLanding, color: '#0072B2', dash: [4, 4] },
    ],
    points: [
      { x: events.tLowestCom, y: velocity[events.lowestComIdx], color: '#009E73' },
      { x: events.tTakeoff, y: velocity[events.takeoffIdx], color: '#D55E00' },
    ],
    series: [
      {
        name: 'v(t)',
        unit: 'm·s⁻¹',
        decimals: 2,
        x: tVel,
        y: yVel,
        color: '#D55E00',
        width: 2.3,
      },
    ],
  });

  if (isAdvanced) {
    const yDisp = displacement.slice(0, velEndIdx);
    let sMin = -0.35;
    let sMax = 0.45;
    for (let i = 0; i < yDisp.length; i++) {
      if (yDisp[i] < sMin) sMin = yDisp[i];
      if (yDisp[i] > sMax) sMax = yDisp[i];
    }
    const sPad = Math.max(0.08, (sMax - sMin) * 0.16);

    dispChart.setData({
      xDomain,
      yDomain: [sMin - sPad, sMax + sPad],
      xLabel: 'Time (s)',
      yLabel: 'CoM Displacement, s (m)',
      bands,
      hLines: [{ y: 0, label: 'Standing CoM (0 m)', color: '#334155', dash: [6, 4], align: 'left' }],
      vLines: [
        { x: events.tLowestCom, color: '#009E73', dash: [4, 4] },
        { x: events.tTakeoff, color: '#D55E00', dash: [4, 4] },
        { x: events.tLanding, color: '#0072B2', dash: [4, 4] },
      ],
      points: [
        { x: events.tLowestCom, y: displacement[events.lowestComIdx], color: '#009E73' },
        { x: events.tTakeoff, y: displacement[events.takeoffIdx], color: '#D55E00' },
      ],
      series: [
        {
          name: 's(t)',
          unit: 'm',
          decimals: 3,
          x: tVel,
          y: yDisp,
          color: '#009E73',
          width: 2.3,
        },
      ],
    });
  }
}

function renderPhaseTable(res) {
  const { events, metrics } = res;
  const rows = [
    {
      name: 'Unweighting',
      window: `${events.tOnset.toFixed(3)} – ${events.tPeakNegVel.toFixed(3)}`,
      dur: metrics.unweightingDuration * 1000,
      imp: metrics.unweightingImpulse,
      note: 'Fz < BW; CoM accelerates downward to peak −v',
    },
    {
      name: 'Braking',
      window: `${events.tPeakNegVel.toFixed(3)} – ${events.tLowestCom.toFixed(3)}`,
      dur: metrics.brakingDuration * 1000,
      imp: metrics.brakingImpulse,
      note: 'Fz > BW while descending; arrests downward velocity to v = 0',
    },
    {
      name: 'Propulsion',
      window: `${events.tLowestCom.toFixed(3)} – ${events.tTakeoff.toFixed(3)}`,
      dur: metrics.propulsionDuration * 1000,
      imp: metrics.propulsiveImpulse,
      note: `Generates v_TO = ${metrics.vTakeoff.toFixed(2)} m·s⁻¹ (Peak Fz: ${metrics.peakPropulsiveForce.toFixed(0)} N)`,
    },
    {
      name: 'Total Push-Off (Onset → TO)',
      window: `${events.tOnset.toFixed(3)} – ${events.tTakeoff.toFixed(3)}`,
      dur: metrics.timeToTakeoff * 1000,
      imp: metrics.netImpulse,
      note: `CoM depth = ${(metrics.cmDepthM * 100).toFixed(1)} cm · RSI-mod = ${metrics.rsiMod.toFixed(2)}`,
      bold: true,
    },
    {
      name: 'Flight',
      window: `${events.tTakeoff.toFixed(3)} – ${events.tLanding.toFixed(3)}`,
      dur: metrics.flightTime * 1000,
      imp: null,
      note: `h_FT = ${metrics.jumpHeightFt.toFixed(3)} m`,
    },
    {
      name: 'Landing Absorption',
      window: `${events.tLanding.toFixed(3)} – ${(events.tLanding + metrics.landingDurationMs / 1000).toFixed(3)}`,
      dur: metrics.landingDurationMs,
      imp: metrics.landingNetImpulse,
      note: `Peak ${metrics.peakLandingForce.toFixed(0)} N (${metrics.peakLandingBw.toFixed(1)} BW) · Rate ${metrics.landingLoadingRateBwS.toFixed(0)} BW·s⁻¹`,
    },
  ];

  els.phaseTableBody.innerHTML = rows
    .map((r) => {
      const style = r.bold ? ' style="font-weight:700;background:var(--bg-subtle);"' : '';
      const impStr = r.imp === null ? '—' : `${r.imp >= 0 ? '+' : ''}${r.imp.toFixed(1)}`;
      return `<tr${style}>
        <td>${r.name}</td>
        <td class="tabular">${r.window}</td>
        <td class="num">${r.dur.toFixed(0)}</td>
        <td class="num">${impStr}</td>
        <td>${r.note}</td>
      </tr>`;
    })
    .join('');
}

// ---------- Event Listeners ----------
function bindSlider(input, handler) {
  input.addEventListener('input', () => {
    state.activePreset = null;
    updatePresetButtons();
    handler(Number(input.value));
    syncControlsFromState();
    updateAndRender();
  });
}

bindSlider(els.mass, (v) => { state.params.massKg = v; });
bindSlider(els.height, (v) => { state.params.targetJumpHeightM = v; });
bindSlider(els.depth, (v) => { state.params.cmDepthM = v; });
bindSlider(els.tuck, (v) => { state.params.landingTuckM = v / 100; });
bindSlider(els.landDur, (v) => { state.params.landingDurationS = v / 1000; });
bindSlider(els.bwBias, (v) => { state.params.bwBiasN = v; });
bindSlider(els.onsetManual, (v) => { state.params.onsetManualN = v; });
bindSlider(els.flightN, (v) => { state.params.flightThresholdN = v; });
bindSlider(els.noise, (v) => { state.params.noiseSdN = v; });

els.showImpulse.addEventListener('change', () => {
  state.showImpulse = els.showImpulse.checked;
  updateAndRender();
});

els.onsetMethod.addEventListener('change', () => {
  state.params.onsetMethod = els.onsetMethod.value;
  syncControlsFromState();
  updateAndRender();
});

els.flightMethod.addEventListener('change', () => {
  state.params.flightMethod = els.flightMethod.value;
  syncControlsFromState();
  updateAndRender();
});

els.fs.addEventListener('change', () => {
  state.params.sampleRate = Number(els.fs.value);
  syncControlsFromState();
  updateAndRender();
});

els.presetBtns.forEach((btn) => {
  btn.addEventListener('click', () => applyPreset(btn.dataset.preset));
});

els.btnReset.addEventListener('click', () => applyPreset('textbook'));

els.btnReveal.addEventListener('click', () => {
  const willShow = els.promptAnswer.hidden;
  els.promptAnswer.hidden = !willShow;
  els.btnReveal.setAttribute('aria-expanded', String(willShow));
  els.btnReveal.textContent = willShow ? 'Hide explanation' : 'Reveal explanation';
});

els.btnLoadKistler.addEventListener('click', () => applyPreset('kistler-sample'));

els.btnBackSynthetic.addEventListener('click', () => {
  state.source = 'synthetic';
  els.csvWarnings.hidden = true;
  syncControlsFromState();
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
    `Inspect ${file.name}: check whether Quiet Weighing (first 1.0 s) is flat, compare h_IM vs. h_FT, and test how onset/flight thresholds change the result.`,
    'In real lab trials, small discrepancies between h_IM and h_FT usually reflect either slight ankle/knee flexion at landing (inflating h_FT) or slight movement/zero-offset during the weighing window (biasing h_IM).'
  );
  loadCsvText(text, file.name);
  e.target.value = '';
});

// Drag & Drop CSV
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
  setPrompt(
    'Custom Lab CSV Loaded',
    `Inspect ${file.name}: check whether Quiet Weighing is stable, compare h_IM vs. h_FT, and test threshold sensitivity.`,
    'All processing happened 100% locally in your browser. Try shifting the onset threshold or adding a small Body Weight offset to see how sensitive impulse–momentum integration is to weighing accuracy.'
  );
  loadCsvText(text, file.name);
});

// Initial Boot
const initialPreset = shell.state.preset && PRESETS[shell.state.preset] ? shell.state.preset : 'textbook';
applyPreset(initialPreset);

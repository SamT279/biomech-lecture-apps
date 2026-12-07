import { initAppShell } from '../../shared/js/app-shell.js';
import { FreeBodyCanvas } from '../../shared/js/diagram-canvas.js';
import { TimeSeriesChart } from '../../shared/js/chart-canvas.js';
import { solveCodMechanics } from '../../shared/js/math/cod.js';

const PRESETS = {
  'safe-90': {
    label: 'Safe 90° Cut (High PFC Braking)',
    params: { approachSpeedMs: 5.0, cutAngleDeg: 90, pfcBrakingShare: 0.56, footPlantWidthM: 0.25, kneeValgusDeg: 3, trunkLeanDeg: -6, kneeFlexDeg: 50, bodyMassKg: 72 },
    prompt: {
      question: 'This athlete brakes strongly during the Penultimate Foot Contact (PFC), keeps a narrow foot plant, leans into the new direction (−6°), and lands with 50° knee flexion. Why does the GRF vector pass right near the knee joint centre?',
      answer: 'With minimal knee valgus, a narrow lateral plant, and trunk lean directed into the cut, the frontal-plane moment arm r between the GRF vector and the knee joint stays tiny (<3 cm). Because KAM = F · r, keeping both r small AND reducing F via strong penultimate braking dramatically protects the ACL!',
    },
  },
  'high-risk-valgus': {
    label: 'High-Risk ACL Mechanism (Olsen et al., 2004)',
    params: { approachSpeedMs: 5.8, cutAngleDeg: 90, pfcBrakingShare: 0.22, footPlantWidthM: 0.45, kneeValgusDeg: 17, trunkLeanDeg: 16, kneeFlexDeg: 20, bodyMassKg: 72 },
    prompt: {
      question: 'This replicates the classic non-contact ACL injury mechanism (wide foot plant, extended stiff knee 20°, dynamic valgus 17°, lateral trunk lean over the plant leg). Look at the frontal diagram: which two factors multiply together to drive KAM sky-high?',
      answer: 'Both F and r explode simultaneously! (1) Poor penultimate braking + stiff 20° knee flexion forces huge peak GRF (F > 3.5 BW) at Final Foot Contact; (2) medial knee collapse + lateral trunk lean pushes the GRF vector far lateral to the knee joint (r > 12 cm). Multiplying high F × large r drives KAM above 3–4 N·m·kg⁻¹ and CMAS into the High-Risk zone!',
    },
  },
  'poor-pfc': {
    label: 'Poor Penultimate Braking',
    params: { approachSpeedMs: 5.4, cutAngleDeg: 90, pfcBrakingShare: 0.18, footPlantWidthM: 0.35, kneeValgusDeg: 9, trunkLeanDeg: 6, kneeFlexDeg: 38, bodyMassKg: 72 },
    prompt: {
      question: 'Look at the AP Braking Force trace (Fy) on the right: almost all deceleration is left to the Final Foot Contact (PFC:FFC ratio < 0.3). Drag "Penultimate (PFC) Braking Share" from 18% up to 58% — what happens to KAM and FFC braking force?',
      answer: 'Eccentrically strong athletes absorb a large share of horizontal momentum during the penultimate step (PFC), entering the turning step (FFC) at lower residual speed. That drops FFC braking force and frontal GRF — lowering Knee Abduction Moment while actually enabling a quicker, more controlled exit (Jones et al., 2015; Dos Santos et al., 2019).',
    },
  },
  'sharp-180': {
    label: '180° Pivot Turn',
    params: { approachSpeedMs: 4.4, cutAngleDeg: 180, pfcBrakingShare: 0.55, footPlantWidthM: 0.32, kneeValgusDeg: 6, trunkLeanDeg: -4, kneeFlexDeg: 48, bodyMassKg: 72 },
    forceLevel: 'advanced',
    prompt: {
      question: 'In a 180° turn (shuttle / 505 test), the athlete must completely arrest forward velocity to 0 m·s⁻¹ before reversing direction. Why is penultimate braking even more crucial in 180° turns than in shallow 45° sidesteps?',
      answer: 'By Newton’s laws, a 180° turn requires eliminating 100% of approach momentum before re-accelerating in the opposite direction. Greater penultimate horizontal braking forces correlate strongly with faster 180° COD times (Graham-Smith, 2005/2009, r = 0.67) and prevent excessive peak knee loads on the pivot leg.',
    },
  },
  'shallow-45': {
    label: 'Fast 45° Sidestep (Performance vs. Injury Conflict)',
    params: { approachSpeedMs: 6.4, cutAngleDeg: 45, pfcBrakingShare: 0.32, footPlantWidthM: 0.38, kneeValgusDeg: 9, trunkLeanDeg: 4, kneeFlexDeg: 34, bodyMassKg: 72 },
    forceLevel: 'advanced',
    prompt: {
      question: 'A 45° sidestep allows much higher approach speed (6.4 m·s⁻¹) than a 180° turn. Why do McBurnie et al. (2018) and Dos Santos et al. (2021) describe a "performance–injury conflict" in fast cutting?',
      answer: 'To cut as fast as possible, athletes maintain high entry speed, plant wide laterally to generate rapid lateral impulse, and minimise ground contact time — all of which increase multiplanar knee joint loads (KAM). Coaching optimal alignment (trunk lean into the cut, controlling knee valgus, strong eccentric braking) is how we manage that trade-off!',
    },
  },
};

const state = {
  activePreset: 'safe-90',
  params: { ...PRESETS['safe-90'].params },
};

const els = {
  speed: document.getElementById('ctrl-speed'),
  valSpeed: document.getElementById('val-speed'),
  angle: document.getElementById('ctrl-angle'),
  valAngle: document.getElementById('val-angle'),
  pfc: document.getElementById('ctrl-pfc'),
  valPfc: document.getElementById('val-pfc'),
  width: document.getElementById('ctrl-width'),
  valWidth: document.getElementById('val-width'),
  valgus: document.getElementById('ctrl-valgus'),
  valValgus: document.getElementById('val-valgus'),
  trunk: document.getElementById('ctrl-trunk'),
  valTrunk: document.getElementById('val-trunk'),
  flex: document.getElementById('ctrl-flex'),
  valFlex: document.getElementById('val-flex'),
  mass: document.getElementById('ctrl-mass'),
  valMass: document.getElementById('val-mass'),

  kpiKam: document.getElementById('kpi-kam'),
  kpiKamSub: document.getElementById('kpi-kam-sub'),
  kpiCmas: document.getElementById('kpi-cmas'),
  kpiRiskTag: document.getElementById('kpi-risk-tag'),
  kpiRatio: document.getElementById('kpi-ratio'),
  kpiBrakeSub: document.getElementById('kpi-brake-sub'),
  kpiGrf: document.getElementById('kpi-grf'),
  kpiCtSub: document.getElementById('kpi-ct-sub'),
  cmasFlags: document.getElementById('cmas-flags'),

  promptBadge: document.getElementById('prompt-badge'),
  promptQuestion: document.getElementById('prompt-question'),
  promptAnswer: document.getElementById('prompt-answer'),
  btnReveal: document.getElementById('btn-reveal-answer'),

  presetBtns: Array.from(document.querySelectorAll('[data-preset]')),
  btnReset: document.getElementById('btn-reset'),
};

const fbdCanvas = new FreeBodyCanvas(document.getElementById('canvas-cod'));
const brakingChart = new TimeSeriesChart(document.getElementById('chart-braking'));
const tradeChart = new TimeSeriesChart(document.getElementById('chart-tradeoff'));

const shell = initAppShell({
  onLevelChange: () => {
    updateAndRender();
    requestAnimationFrame(() => {
      fbdCanvas.render();
      brakingChart.render();
      tradeChart.render();
    });
  },
  onProjectorChange: () => {
    requestAnimationFrame(() => {
      fbdCanvas.render();
      brakingChart.render();
      tradeChart.render();
    });
  },
});

function syncControls() {
  const p = state.params;
  els.speed.value = String(p.approachSpeedMs);
  els.valSpeed.textContent = `${p.approachSpeedMs.toFixed(1)} m·s⁻¹`;
  els.angle.value = String(p.cutAngleDeg);
  els.valAngle.textContent = `${p.cutAngleDeg}°`;
  els.pfc.value = String(Math.round(p.pfcBrakingShare * 100));
  els.valPfc.textContent = `${Math.round(p.pfcBrakingShare * 100)}%`;
  els.width.value = String(Math.round(p.footPlantWidthM * 100));
  els.valWidth.textContent = `${Math.round(p.footPlantWidthM * 100)} cm`;
  els.valgus.value = String(p.kneeValgusDeg);
  els.valValgus.textContent = `${p.kneeValgusDeg}°`;
  els.trunk.value = String(p.trunkLeanDeg);
  els.valTrunk.textContent = `${p.trunkLeanDeg >= 0 ? '+' : ''}${p.trunkLeanDeg}°`;
  els.flex.value = String(p.kneeFlexDeg);
  els.valFlex.textContent = `${p.kneeFlexDeg}°`;
  els.mass.value = String(p.bodyMassKg);
  els.valMass.textContent = `${p.bodyMassKg} kg`;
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
  els.presetBtns.forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.preset === state.activePreset)));
}

function applyPreset(key) {
  const preset = PRESETS[key];
  if (!preset) return;
  state.activePreset = key;
  Object.assign(state.params, preset.params);
  updatePresetButtons();
  if (preset.forceLevel && shell.state.level !== preset.forceLevel) shell.setLevel(preset.forceLevel);
  setPrompt(`What to look for · ${preset.label}`, preset.prompt.question, preset.prompt.answer);
  syncControls();
  updateAndRender();
}

function updateAndRender() {
  const p = state.params;
  const isAdvanced = shell.state.level === 'advanced';
  const res = solveCodMechanics(p);
  const m = res.metrics;

  els.kpiKam.textContent = `${m.kamNorm.toFixed(2)} N·m·kg⁻¹`;
  els.kpiKamSub.textContent = `${m.kamNm.toFixed(0)} N·m · lever r = ${m.leverArmCm.toFixed(1)} cm`;

  els.kpiCmas.textContent = `${m.cmas} / 11`;
  els.kpiRiskTag.className = `risk-pill risk-pill--${m.riskTier.level}`;
  els.kpiRiskTag.textContent = m.riskTier.label;

  els.kpiRatio.textContent = m.pfcToFfcRatio.toFixed(2);
  els.kpiBrakeSub.textContent = `PFC: −${m.peakBrakePfcBw.toFixed(2)} BW · FFC: −${m.peakBrakeFfcBw.toFixed(2)} BW`;

  els.kpiGrf.textContent = `${m.fFrontalBw.toFixed(2)} BW`;
  els.kpiCtSub.textContent = `FFC contact: ${m.ffcContactMs.toFixed(0)} ms`;

  els.cmasFlags.innerHTML = m.cmasFlags.length
    ? m.cmasFlags.map((f) => `<span class="cmas-chip">${f}</span>`).join('')
    : '<span class="cmas-chip cmas-chip--clear">Clean multi-planar alignment — low CMAS risk</span>';

  // Frontal-plane FBD
  const { pelvis, hipR, hipL, shoulder, head, kneePlant, footPlant, kneeSwing, footSwing, com } = res.joints;
  const vecScale = Math.min(180, Math.max(90, m.fFrontalBw * 44));
  const grfColor = m.riskTier.level === 'alert' ? '#D55E00' : m.riskTier.level === 'warn' ? '#E69F00' : '#009E73';

  fbdCanvas.setScene({
    bounds: { xMin: -0.58, xMax: 0.72, yMin: -0.05, yMax: 1.72 },
    showGround: true,
    segments: [
      { x1: hipL.x, y1: hipL.y, x2: hipR.x, y2: hipR.y, color: '#003366', width: 10 },
      { x1: pelvis.x, y1: pelvis.y, x2: shoulder.x, y2: shoulder.y, color: '#003366', width: 14 },
      { x1: hipR.x, y1: hipR.y, x2: kneePlant.x, y2: kneePlant.y, color: '#1E40AF', width: 10 },
      { x1: kneePlant.x, y1: kneePlant.y, x2: footPlant.x, y2: footPlant.y, color: '#1E40AF', width: 9 },
      { x1: hipL.x, y1: hipL.y, x2: kneeSwing.x, y2: kneeSwing.y, color: '#94A3B8', width: 8 },
      { x1: kneeSwing.x, y1: kneeSwing.y, x2: footSwing.x, y2: footSwing.y, color: '#94A3B8', width: 7 },
    ],
    loads: [
      { x: head.x, y: head.y, radiusPx: 14, fill: '#E2E8F0', stroke: '#003366' },
      { x: com.x, y: com.y, radiusPx: 6, fill: '#C59B27', stroke: '#7D5E00' },
    ],
    joints: [
      { x: hipR.x, y: hipR.y, radiusPx: 5.5 },
      { x: kneePlant.x, y: kneePlant.y, fill: '#FFFFFF', stroke: grfColor, label: 'Plant Knee', dx: -82, dy: 0 },
      { x: footPlant.x, y: footPlant.y, radiusPx: 5.5, label: 'FFC Plant', dx: 12, dy: -6 },
    ],
    torqueArcs: [
      {
        x: kneePlant.x,
        y: kneePlant.y,
        radiusPx: Math.min(34, 16 + m.kamNorm * 6),
        momentNm: m.kamNm,
        color: grfColor,
        label: `KAM ${m.kamNorm.toFixed(2)}`,
      },
    ],
    vectors: [
      {
        x: footPlant.x,
        y: footPlant.y,
        vxPx: res.grfUnit.x * vecScale,
        vyPx: res.grfUnit.y * vecScale,
        color: grfColor,
        width: 3.4,
        label: `GRF = ${m.fFrontalBw.toFixed(1)} BW`,
        lx: 48,
        ly: -12,
      },
    ],
    badges: [
      {
        text: `← Cut Direction (${p.cutAngleDeg}°) · r = ${m.leverArmCm.toFixed(1)} cm`,
        x: 138,
        y: 22,
        bg: '#E8F0F8',
        border: '#003366',
        color: '#003366',
      },
    ],
  });

  // AP Braking Force Trace
  const bt = res.brakingTrace;
  const minFy = Math.min(-1.5, ...bt.fyBw) * 1.18;
  const maxFy = Math.max(0.8, ...bt.fyBw) * 1.25;
  brakingChart.setData({
    xDomain: [0, bt.time[bt.time.length - 1]],
    yDomain: [minFy, maxFy],
    xLabel: 'Time (s)',
    yLabel: 'AP Force, Fy (BW · −Braking)',
    bands: [
      { x0: bt.pfcWindow[0], x1: bt.pfcWindow[1], label: 'Penultimate (PFC)', shortLabel: 'PFC', color: 'rgba(0, 158, 115, 0.11)', textColor: '#065F46' },
      { x0: bt.ffcWindow[0], x1: bt.ffcWindow[1], label: 'Final Contact (FFC)', shortLabel: 'FFC', color: 'rgba(213, 94, 0, 0.11)', textColor: '#9A3412' },
    ],
    hLines: [{ y: 0, color: '#334155', dash: [5, 4] }],
    series: [
      {
        name: 'AP Force Fy',
        unit: 'BW',
        decimals: 2,
        x: bt.time,
        y: bt.fyBw,
        color: '#0072B2',
        width: 2.5,
        fillBaseline: 0,
        positiveFill: 'rgba(0, 158, 115, 0.18)',
        negativeFill: 'rgba(213, 94, 0, 0.20)',
      },
    ],
  });

  if (isAdvanced) {
    tradeChart.setData({
      xDomain: [30, 180],
      yDomain: [2.5, 7.4],
      xLabel: 'Cutting Angle (deg)',
      yLabel: 'Typical Max Approach Speed (m·s⁻¹)',
      vLines: [{ x: p.cutAngleDeg, label: `${p.cutAngleDeg}°`, color: '#D55E00', row: 0 }],
      points: [{ x: p.cutAngleDeg, y: p.approachSpeedMs, color: '#D55E00' }],
      series: [
        { name: 'Feasible Speed Envelope', unit: 'm·s⁻¹', decimals: 1, x: res.tradeOff.angles, y: res.tradeOff.maxSpeedMs, color: '#0072B2', width: 2.5 },
      ],
    });
  }
}

function bind(el, fn) {
  el.addEventListener('input', () => {
    state.activePreset = null;
    updatePresetButtons();
    fn(Number(el.value));
    syncControls();
    updateAndRender();
  });
}

bind(els.speed, (v) => { state.params.approachSpeedMs = v; });
bind(els.angle, (v) => { state.params.cutAngleDeg = v; });
bind(els.pfc, (v) => { state.params.pfcBrakingShare = v / 100; });
bind(els.width, (v) => { state.params.footPlantWidthM = v / 100; });
bind(els.valgus, (v) => { state.params.kneeValgusDeg = v; });
bind(els.trunk, (v) => { state.params.trunkLeanDeg = v; });
bind(els.flex, (v) => { state.params.kneeFlexDeg = v; });
bind(els.mass, (v) => { state.params.bodyMassKg = v; });

els.presetBtns.forEach((b) => b.addEventListener('click', () => applyPreset(b.dataset.preset)));
els.btnReset.addEventListener('click', () => applyPreset('safe-90'));
els.btnReveal.addEventListener('click', () => {
  const willShow = els.promptAnswer.hidden;
  els.promptAnswer.hidden = !willShow;
  els.btnReveal.setAttribute('aria-expanded', String(willShow));
  els.btnReveal.textContent = willShow ? 'Hide explanation' : 'Reveal explanation';
});

const initialPreset = shell.state.preset && PRESETS[shell.state.preset] ? shell.state.preset : 'safe-90';
applyPreset(initialPreset);

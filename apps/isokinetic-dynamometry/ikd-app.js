import { initAppShell } from '../../shared/js/app-shell.js';
import { TimeSeriesChart } from '../../shared/js/chart-canvas.js';
import { simulateIsokineticTest } from '../../shared/js/math/isokinetic.js';

const PRESETS = {
  'healthy-60': {
    label: 'Healthy Baseline (60°·s⁻¹)',
    params: { velocityDegS: 60, gravityCompOn: true, quadStrengthFactor: 1.0, hamStrengthFactor: 1.0, asymPct: 6, bodyMassKg: 75, showLoadRange: true },
    prompt: {
      question: 'At 60°·s⁻¹, notice the smooth, high torque bell curves across most of the 10°–90° range of motion, with Conventional H:Q near 0.60. Why is 60°·s⁻¹ the classic clinical speed for measuring maximum concentric strength?',
      answer: 'At 60°·s⁻¹, the limb reaches the preset velocity almost immediately (wide constant-velocity load range) and cross-bridges have ample time to attach (high point on the Hill force–velocity curve), yielding highly reliable peak torque and work measurements (r = 0.93–0.99).',
    },
  },
  'fast-180': {
    label: 'Fast Speed (180°·s⁻¹) & Load Range',
    params: { velocityDegS: 180, gravityCompOn: true, quadStrengthFactor: 1.0, hamStrengthFactor: 1.0, asymPct: 6, bodyMassKg: 75, showLoadRange: true },
    forceLevel: 'advanced',
    prompt: {
      question: 'Compare 180°·s⁻¹ (or slide up to 300°·s⁻¹) against 60°·s⁻¹: why does Peak Torque drop, why does the Angle of Peak Torque shift closer to full extension, and why does the green "constant-velocity load range" shrink?',
      answer: 'Two mechanisms combine: (1) Hill’s force–velocity relationship lowers maximal concentric force at higher shortening velocities; (2) the limb starts from rest with zero dynamometer resistance until it accelerates up to 180–300°·s⁻¹, eating up 15–25° of ROM before true isokinetic loading even begins (often creating an initial impact overshoot bump!).',
    },
  },
  'grav-off': {
    label: 'Gravity Compensation OFF Trap',
    params: { velocityDegS: 180, gravityCompOn: false, quadStrengthFactor: 1.0, hamStrengthFactor: 0.78, asymPct: 8, bodyMassKg: 75, showLoadRange: true },
    prompt: {
      question: 'This athlete actually has a 22% hamstring weakness (true H:Q = 0.48), YET with Gravity Compensation turned OFF at 180°·s⁻¹, the dynamometer reports a "healthy" H:Q ratio above 0.65! Toggle Gravity Compensation ON — why did forgetting limb weight completely hide the injury risk?',
      answer: 'The lower leg + dynamometer arm weighs ~15 N·m near full extension (T_grav = T_max · cos θ). During knee extension, the quadriceps must lift that weight AGAINST gravity (reducing measured Q torque); during knee flexion, gravity ASSISTS the hamstrings (inflating measured H torque). At high speeds where muscle torque is smaller, omitting gravity correction massively inflates H:Q!',
    },
  },
  'acl-rehab': {
    label: 'Post-ACL Quad Deficit',
    params: { velocityDegS: 60, gravityCompOn: true, quadStrengthFactor: 0.74, hamStrengthFactor: 0.98, asymPct: 26, bodyMassKg: 75, showLoadRange: true },
    prompt: {
      question: 'Six months post-ACL reconstruction, this athlete shows a 26% bilateral quadriceps deficit and an elevated H:Q ratio (~0.78). According to Sapega (1990), is this athlete cleared to return to sport?',
      answer: 'No — Sapega (1990) classifies bilateral deficits >20% as "probably abnormal" and recommends <10% bilateral deficit before full return to activity. Notice also that an abnormally HIGH H:Q ratio here does not mean "super strong hamstrings" — it is a red flag caused by severe quadriceps weakness!',
    },
  },
  'ham-weak': {
    label: 'Hamstring Strain Risk',
    params: { velocityDegS: 180, gravityCompOn: true, quadStrengthFactor: 1.15, hamStrengthFactor: 0.75, asymPct: 14, bodyMassKg: 75, showLoadRange: true },
    forceLevel: 'advanced',
    prompt: {
      question: 'Look at this quad-dominant sprinter/footballer at 180°·s⁻¹: Conventional H:Q drops below 0.45 and Functional Hecc:Qcon falls well below 1.0. Why is the Functional Eccentric Hamstring : Concentric Quadriceps ratio critical for sprinting?',
      answer: 'During late swing phase of sprinting, the hamstrings must contract ECCENTRICALLY at high angular velocity to decelerate rapid concentric knee extension by the quadriceps. If eccentric hamstring capacity cannot match concentric quadriceps torque (Functional H:Q << 1.0), hamstring strain risk rises sharply.',
    },
  },
};

const state = {
  activePreset: 'healthy-60',
  params: { ...PRESETS['healthy-60'].params },
};

const els = {
  speedPills: Array.from(document.querySelectorAll('[data-speed]')),
  vel: document.getElementById('ctrl-vel'),
  valVel: document.getElementById('val-vel'),
  grav: document.getElementById('ctrl-grav'),
  quad: document.getElementById('ctrl-quad'),
  valQuad: document.getElementById('val-quad'),
  ham: document.getElementById('ctrl-ham'),
  valHam: document.getElementById('val-ham'),
  asym: document.getElementById('ctrl-asym'),
  valAsym: document.getElementById('val-asym'),
  mass: document.getElementById('ctrl-mass'),
  valMass: document.getElementById('val-mass'),
  loadRange: document.getElementById('ctrl-load-range'),

  kpiQpeak: document.getElementById('kpi-qpeak'),
  kpiQsub: document.getElementById('kpi-qsub'),
  kpiHpeak: document.getElementById('kpi-hpeak'),
  kpiHsub: document.getElementById('kpi-hsub'),
  kpiHq: document.getElementById('kpi-hq'),
  kpiHqSub: document.getElementById('kpi-hq-sub'),
  kpiAsym: document.getElementById('kpi-asym'),
  kpiSapegaTag: document.getElementById('kpi-sapega-tag'),
  legendTrueRef: document.getElementById('legend-true-ref'),
  summaryBody: document.getElementById('ikd-summary-body'),

  promptBadge: document.getElementById('prompt-badge'),
  promptQuestion: document.getElementById('prompt-question'),
  promptAnswer: document.getElementById('prompt-answer'),
  btnReveal: document.getElementById('btn-reveal-answer'),

  presetBtns: Array.from(document.querySelectorAll('[data-preset]')),
  btnReset: document.getElementById('btn-reset'),
};

const angleChart = new TimeSeriesChart(document.getElementById('chart-angle-torque'));
const tvChart = new TimeSeriesChart(document.getElementById('chart-tv'));

const shell = initAppShell({
  onLevelChange: () => {
    updateAndRender();
    requestAnimationFrame(() => {
      angleChart.render();
      tvChart.render();
    });
  },
  onProjectorChange: () => {
    requestAnimationFrame(() => {
      angleChart.render();
      tvChart.render();
    });
  },
});

function syncControls() {
  const p = state.params;
  els.vel.value = String(p.velocityDegS);
  els.valVel.textContent = `${p.velocityDegS}°·s⁻¹`;
  els.speedPills.forEach((b) => b.setAttribute('aria-pressed', String(Number(b.dataset.speed) === p.velocityDegS)));
  els.grav.checked = p.gravityCompOn;
  els.quad.value = String(Math.round(p.quadStrengthFactor * 100));
  els.valQuad.textContent = `${Math.round(p.quadStrengthFactor * 100)}%`;
  els.ham.value = String(Math.round(p.hamStrengthFactor * 100));
  els.valHam.textContent = `${Math.round(p.hamStrengthFactor * 100)}%`;
  els.asym.value = String(p.asymPct);
  els.valAsym.textContent = `${p.asymPct}%`;
  els.mass.value = String(p.bodyMassKg);
  els.valMass.textContent = `${p.bodyMassKg} kg`;
  els.loadRange.checked = p.showLoadRange;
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
  els.presetBtns.forEach((btn) => btn.setAttribute('aria-pressed', String(btn.dataset.preset === state.activePreset)));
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

  const res = simulateIsokineticTest({
    bodyMassKg: p.bodyMassKg,
    velocityDegS: p.velocityDegS,
    gravityCompOn: p.gravityCompOn,
    quadStrengthFactor: p.quadStrengthFactor,
    hamStrengthFactor: p.hamStrengthFactor,
    contralateralQuadDeficitPct: p.asymPct,
    showLoadRangeArtefact: p.showLoadRange,
  });

  const m = res.metrics;
  els.kpiQpeak.textContent = `${m.quad.peak.toFixed(0)} N·m`;
  els.kpiQsub.textContent = `${m.quad.relPeak.toFixed(2)} N·m·kg⁻¹ · peak at ${m.quad.peakAngle}°`;

  els.kpiHpeak.textContent = `${m.ham.peak.toFixed(0)} N·m`;
  els.kpiHsub.textContent = `${m.ham.relPeak.toFixed(2)} N·m·kg⁻¹ · peak at ${m.ham.peakAngle}°`;

  els.kpiHq.textContent = m.hqConventional.toFixed(2);
  els.kpiHqSub.textContent = p.gravityCompOn
    ? `Functional Hecc:Qcon = ${m.hqFunctional.toFixed(2)}`
    : `True H:Q = ${m.hqConventionalTrue.toFixed(2)} (inflated +${m.hqGravityError.toFixed(2)}!)`;

  els.kpiAsym.textContent = `${m.bilateralAsymPct}%`;
  els.kpiSapegaTag.className = `sapega-badge sapega-badge--${m.sapega.level}`;
  els.kpiSapegaTag.textContent = m.sapega.status;

  els.legendTrueRef.hidden = p.gravityCompOn;

  const series = [
    { name: 'Quads (Ext)', unit: 'N·m', decimals: 1, x: res.angles, y: res.qMeasured, color: '#0072B2', width: 2.8 },
    { name: 'Hams (Flex)', unit: 'N·m', decimals: 1, x: res.angles, y: res.hMeasured, color: '#D55E00', width: 2.8 },
  ];
  if (!p.gravityCompOn) {
    series.push(
      { name: 'True Quads', unit: 'N·m', decimals: 1, x: res.angles, y: res.qTrue, color: '#009E73', width: 1.8, dash: [6, 4] },
      { name: 'True Hams', unit: 'N·m', decimals: 1, x: res.angles, y: res.hTrue, color: '#009E73', width: 1.8, dash: [3, 4] }
    );
  }
  if (isAdvanced) {
    series.push({
      name: 'Hams Eccentric',
      unit: 'N·m',
      decimals: 1,
      x: res.angles,
      y: res.hEccTrue,
      color: '#CC79A7',
      width: 2.1,
      dash: [5, 4],
    });
  }

  const maxT = Math.max(180, ...res.qMeasured, ...res.qTrue, ...(isAdvanced ? res.hEccTrue : [0])) * 1.15;
  const bands = p.showLoadRange
    ? [
        {
          x0: res.loadRange.extEndIsoDeg,
          x1: res.loadRange.extStartIsoDeg,
          label: `Constant-velocity load range (${p.velocityDegS}°·s⁻¹)`,
          shortLabel: 'Isokinetic',
          color: 'rgba(0, 158, 115, 0.09)',
          textColor: '#065F46',
        },
      ]
    : [];

  angleChart.setData({
    xDomain: [10, 90],
    yDomain: [0, maxT],
    xLabel: 'Knee Flexion Angle (deg · 0° = Full Extension)',
    yLabel: 'Knee Joint Torque (N·m)',
    bands,
    points: [
      { x: m.quad.peakAngle, y: m.quad.peak, color: '#0072B2' },
      { x: m.ham.peakAngle, y: m.ham.peak, color: '#D55E00' },
    ],
    series,
  });

  if (isAdvanced) {
    const tvMax = Math.max(250, ...res.tvCurve.torque) * 1.14;
    const curPeakAtVel = res.tvCurve.torque.reduce(
      (best, val, idx) => (Math.abs(res.tvCurve.velocities[idx] - p.velocityDegS) < Math.abs(best.diff) ? { diff: res.tvCurve.velocities[idx] - p.velocityDegS, val } : best),
      { diff: Infinity, val: m.quadTrue.peak }
    ).val;

    tvChart.setData({
      xDomain: [-180, 300],
      yDomain: [0, tvMax],
      xLabel: 'Angular Velocity (deg·s⁻¹ · −Eccentric / +Concentric)',
      yLabel: 'Quadriceps Peak Torque (N·m)',
      bands: [
        { x0: -180, x1: 0, label: 'Eccentric', shortLabel: 'Ecc.', color: 'rgba(204, 121, 167, 0.09)', textColor: '#86198F' },
        { x0: 0, x1: 300, label: 'Concentric', shortLabel: 'Conc.', color: 'rgba(0, 114, 178, 0.06)', textColor: '#075985' },
      ],
      vLines: [
        { x: 0, label: 'Isometric', color: '#475569', row: 0 },
        { x: p.velocityDegS, label: `${p.velocityDegS}°·s⁻¹`, color: '#D55E00', row: 1 },
      ],
      points: [{ x: p.velocityDegS, y: curPeakAtVel, color: '#D55E00' }],
      series: [{ name: 'Quad Torque', unit: 'N·m', decimals: 0, x: res.tvCurve.velocities, y: res.tvCurve.torque, color: '#0072B2', width: 2.6 }],
    });

    els.summaryBody.innerHTML = [
      ['Peak Torque', `${m.quad.peak.toFixed(1)} N·m`, `${m.ham.peak.toFixed(1)} N·m`],
      ['Relative Peak Torque', `${m.quad.relPeak.toFixed(2)} N·m·kg⁻¹`, `${m.ham.relPeak.toFixed(2)} N·m·kg⁻¹`],
      ['Angle of Peak Torque', `${m.quad.peakAngle}°`, `${m.ham.peakAngle}°`],
      ['Total Mechanical Work', `${m.quad.workJ.toFixed(1)} J`, `${m.ham.workJ.toFixed(1)} J`],
      ['Mean Concentric Power', `${m.quad.meanPowerW.toFixed(0)} W`, `${m.ham.meanPowerW.toFixed(0)} W`],
      ['Eccentric Peak (matched v)', '—', `${m.hamEcc.peak.toFixed(1)} N·m`],
      ['Gravity Torque at 0°', `−${m.maxGravTorque.toFixed(1)} N·m`, `+${m.maxGravTorque.toFixed(1)} N·m`],
    ]
      .map(([k, qv, hv]) => `<tr><td><strong>${k}</strong></td><td class="num">${qv}</td><td class="num">${hv}</td></tr>`)
      .join('');
  }
}

// ---------- Listeners ----------
els.speedPills.forEach((btn) => {
  btn.addEventListener('click', () => {
    state.activePreset = null;
    updatePresetButtons();
    state.params.velocityDegS = Number(btn.dataset.speed);
    syncControls();
    updateAndRender();
  });
});

function bind(el, ev, fn) {
  el.addEventListener(ev, () => {
    state.activePreset = null;
    updatePresetButtons();
    fn();
    syncControls();
    updateAndRender();
  });
}

bind(els.vel, 'input', () => { state.params.velocityDegS = Number(els.vel.value); });
bind(els.grav, 'change', () => { state.params.gravityCompOn = els.grav.checked; });
bind(els.quad, 'input', () => { state.params.quadStrengthFactor = Number(els.quad.value) / 100; });
bind(els.ham, 'input', () => { state.params.hamStrengthFactor = Number(els.ham.value) / 100; });
bind(els.asym, 'input', () => { state.params.asymPct = Number(els.asym.value); });
bind(els.mass, 'input', () => { state.params.bodyMassKg = Number(els.mass.value); });
bind(els.loadRange, 'change', () => { state.params.showLoadRange = els.loadRange.checked; });

els.presetBtns.forEach((b) => b.addEventListener('click', () => applyPreset(b.dataset.preset)));
els.btnReset.addEventListener('click', () => applyPreset('healthy-60'));
els.btnReveal.addEventListener('click', () => {
  const willShow = els.promptAnswer.hidden;
  els.promptAnswer.hidden = !willShow;
  els.btnReveal.setAttribute('aria-expanded', String(willShow));
  els.btnReveal.textContent = willShow ? 'Hide explanation' : 'Reveal explanation';
});

const initialPreset = shell.state.preset && PRESETS[shell.state.preset] ? shell.state.preset : 'healthy-60';
applyPreset(initialPreset);

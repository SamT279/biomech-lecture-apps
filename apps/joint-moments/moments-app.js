import { initAppShell } from '../../shared/js/app-shell.js';
import { FreeBodyCanvas } from '../../shared/js/diagram-canvas.js';
import { TimeSeriesChart } from '../../shared/js/chart-canvas.js';
import { solveBicepsCurl, solveSquat, solveDeadlift } from '../../shared/js/math/joint-moments.js';
import { GRAVITY } from '../../shared/js/math/integration.js';

const PRESETS = {
  'curl-90': {
    label: 'Biceps Curl (90° Peak Torque)',
    exercise: 'biceps-curl',
    params: { loadMassKg: 10, elbowFlexDeg: 90, bodyMassKg: 75, statureM: 1.75, muscleArmCm: 4.5 },
    prompt: {
      question: 'You are holding a 10 kg dumbbell (~98 N) statically with the forearm horizontal (90°). Before clicking Reveal: roughly how much tension must the biceps brachii generate to hold it still — ~100 N, ~300 N, or ~800 N?',
      answer: 'Around 750–830 N (~8× the dumbbell’s weight)! The elbow is a 3rd-class lever: the dumbbell acts ~35 cm from the elbow axis while the biceps inserts only ~4.5 cm away (mechanical advantage ≈ 0.13). That short internal moment arm sacrifices force economy in exchange for high hand speed and large range of motion. Drag Elbow Angle toward 30° or 130° to see the horizontal moment arm shrink.',
    },
  },
  'squat-highbar': {
    label: 'Upright High-Bar / Front Squat',
    exercise: 'squat',
    params: { loadMassKg: 80, kneeFlexDeg: 95, trunkLeanDeg: 18, shinAngleDeg: 30, bodyMassKg: 75, statureM: 1.75 },
    prompt: {
      question: 'With an upright torso (18° lean) and generous ankle dorsiflexion (30° shin angle), look at the horizontal distances from the barbell to the hip vs. the knee. Which joint carries the larger extensor demand?',
      answer: 'Pushing the knees forward keeps the hip closer underneath the barbell (shorter hip moment arm) while lengthening the horizontal moment arm to the knee — creating a knee-dominant (quadriceps-biased) squat with a low Hip : Knee moment ratio (~0.8–1.1). Compare directly against Preset 3 (Low-Bar Squat) with the exact same 80 kg barbell and 95° knee flexion!',
    },
  },
  'squat-lowbar': {
    label: 'Hip-Dominant Low-Bar Squat',
    exercise: 'squat',
    params: { loadMassKg: 80, kneeFlexDeg: 95, trunkLeanDeg: 48, shinAngleDeg: 10, bodyMassKg: 75, statureM: 1.75 },
    prompt: {
      question: 'Same 80 kg barbell, same 95° knee flexion — but now the shins stay near-vertical (10°) and the trunk leans forward (48°). Why does restricting "knees over toes" dramatically shift load from the knees onto the hips and lower back?',
      answer: 'Keeping the shins vertical pushes the hips far posterior to the barbell line, dramatically lengthening the hip moment arm while bringing the knees closer to the line of action of the bar. Total system weight is unchanged, so torque is redistributed from the knee extensors directly onto the hip extensors and lumbar spine!',
    },
  },
  'deadlift-close': {
    label: 'Safe Close-Bar Lift',
    exercise: 'deadlift',
    params: { loadMassKg: 60, trunkAngleDeg: 32, barForwardOffsetCm: 2, bodyMassKg: 75, statureM: 1.75, erectorArmCm: 5.5 },
    prompt: {
      question: 'Here the lifter keeps a relatively upright torso (32°) and holds the 60 kg load close to the shins (+2 cm). Notice that L5/S1 disc compression is still several thousand Newtons — where does most of that compression actually come from?',
      answer: 'Over 80% of L5/S1 spinal compression comes from your own erector spinae muscles pulling downward across the lumbar spine to balance the external flexion moment! Because the erector spinae has a tiny ~5.5 cm internal lever arm, even a modest 200 N·m flexion moment requires ~3,600 N of muscle tension — which compresses the L5/S1 intervertebral disc.',
    },
  },
  'deadlift-far': {
    label: 'Far-Bar Stoop Lift (L5/S1 Risk)',
    exercise: 'deadlift',
    params: { loadMassKg: 60, trunkAngleDeg: 72, barForwardOffsetCm: 20, bodyMassKg: 75, statureM: 1.75, erectorArmCm: 5.5 },
    prompt: {
      question: 'Same 60 kg load, but now lifted with a horizontal back (72°) and the bar held 20 cm forward of the shoulders. Before clicking Reveal: roughly how much does L5/S1 disc compression jump compared to Preset 4?',
      answer: 'L5/S1 external flexion moment more than doubles (to >500 N·m), driving erector spinae tension and disc compression past 9,000 N — nearly 3× the classic 3,400 N NIOSH action limit! Drag the "Bar Distance" slider back down to 0 cm to see how dramatically hugging the load to the shins reduces lumbar moment even before changing trunk angle.',
    },
  },
};

const state = {
  activePreset: 'curl-90',
  exercise: 'biceps-curl',
  showMomentArms: true,
  showVectors: true,
  params: {
    bodyMassKg: 75,
    statureM: 1.75,
    loadMassKg: 10,
    elbowFlexDeg: 90,
    muscleArmCm: 4.5,
    kneeFlexDeg: 95,
    trunkLeanDeg: 32,
    shinAngleDeg: 22,
    trunkAngleDeg: 55,
    barForwardOffsetCm: 4,
    erectorArmCm: 5.5,
  },
};

const els = {
  exerciseTabs: Array.from(document.querySelectorAll('[data-exercise]')),
  presetBtns: Array.from(document.querySelectorAll('[data-preset]')),
  btnReset: document.getElementById('btn-reset'),

  controlsCurl: document.getElementById('controls-curl'),
  controlsSquat: document.getElementById('controls-squat'),
  controlsDeadlift: document.getElementById('controls-deadlift'),
  advLeverWrap: document.getElementById('adv-lever-wrap'),

  lblLoad: document.getElementById('lbl-load'),
  load: document.getElementById('ctrl-load'),
  valLoad: document.getElementById('val-load'),
  valLoadN: document.getElementById('val-load-n'),

  elbow: document.getElementById('ctrl-elbow'),
  valElbow: document.getElementById('val-elbow'),

  knee: document.getElementById('ctrl-knee'),
  valKnee: document.getElementById('val-knee'),
  trunkSquat: document.getElementById('ctrl-trunk-squat'),
  valTrunkSquat: document.getElementById('val-trunk-squat'),
  shin: document.getElementById('ctrl-shin'),
  valShin: document.getElementById('val-shin'),

  trunkDl: document.getElementById('ctrl-trunk-dl'),
  valTrunkDl: document.getElementById('val-trunk-dl'),
  barOffset: document.getElementById('ctrl-bar-offset'),
  valBarOffset: document.getElementById('val-bar-offset'),

  showArms: document.getElementById('ctrl-show-arms'),
  showVectors: document.getElementById('ctrl-show-vectors'),

  bodyMass: document.getElementById('ctrl-body-mass'),
  valBodyMass: document.getElementById('val-body-mass'),
  stature: document.getElementById('ctrl-stature'),
  valStature: document.getElementById('val-stature'),
  lblMuscleArm: document.getElementById('lbl-muscle-arm'),
  muscleArm: document.getElementById('ctrl-muscle-arm'),
  valMuscleArm: document.getElementById('val-muscle-arm'),

  kpi1Label: document.getElementById('kpi1-label'),
  kpi1Val: document.getElementById('kpi1-val'),
  kpi1Sub: document.getElementById('kpi1-sub'),
  kpi2Label: document.getElementById('kpi2-label'),
  kpi2Val: document.getElementById('kpi2-val'),
  kpi2Sub: document.getElementById('kpi2-sub'),
  kpi3Label: document.getElementById('kpi3-label'),
  kpi3Val: document.getElementById('kpi3-val'),
  kpi3Sub: document.getElementById('kpi3-sub'),
  kpi4Label: document.getElementById('kpi4-label'),
  kpi4Val: document.getElementById('kpi4-val'),
  kpi4Sub: document.getElementById('kpi4-sub'),

  diagramTitle: document.getElementById('diagram-title'),
  diagramSubtitle: document.getElementById('diagram-subtitle'),
  sweepTitle: document.getElementById('sweep-title'),
  sweepSubtitle: document.getElementById('sweep-subtitle'),
  accountingBody: document.getElementById('accounting-body'),

  promptBadge: document.getElementById('prompt-badge'),
  promptQuestion: document.getElementById('prompt-question'),
  promptAnswer: document.getElementById('prompt-answer'),
  btnReveal: document.getElementById('btn-reveal-answer'),
};

const fbdCanvas = new FreeBodyCanvas(document.getElementById('canvas-fbd'));
const sweepChart = new TimeSeriesChart(document.getElementById('chart-sweep'));

const shell = initAppShell({
  onLevelChange: () => {
    updateAndRender();
    requestAnimationFrame(() => {
      fbdCanvas.render();
      sweepChart.render();
    });
  },
  onProjectorChange: () => {
    requestAnimationFrame(() => {
      fbdCanvas.render();
      sweepChart.render();
    });
  },
});

function configureExerciseUi() {
  const ex = state.exercise;
  els.controlsCurl.hidden = ex !== 'biceps-curl';
  els.controlsSquat.hidden = ex !== 'squat';
  els.controlsDeadlift.hidden = ex !== 'deadlift';
  els.advLeverWrap.hidden = ex === 'squat';

  els.exerciseTabs.forEach((btn) => {
    btn.setAttribute('aria-pressed', String(btn.dataset.exercise === ex));
  });

  if (ex === 'biceps-curl') {
    els.lblLoad.textContent = 'Dumbbell Mass';
    els.load.min = '0';
    els.load.max = '40';
    els.load.step = '1';
    state.params.loadMassKg = Math.min(40, state.params.loadMassKg);
    els.lblMuscleArm.textContent = 'Biceps Insertion Distance';
    els.muscleArm.min = '3.0';
    els.muscleArm.max = '6.5';
    els.muscleArm.value = String(state.params.muscleArmCm);
  } else if (ex === 'squat') {
    els.lblLoad.textContent = 'Barbell Load';
    els.load.min = '0';
    els.load.max = '200';
    els.load.step = '5';
  } else {
    els.lblLoad.textContent = 'Barbell / Box Load';
    els.load.min = '0';
    els.load.max = '220';
    els.load.step = '5';
    els.lblMuscleArm.textContent = 'Erector Spinae Lever Arm';
    els.muscleArm.min = '4.0';
    els.muscleArm.max = '7.5';
    els.muscleArm.value = String(state.params.erectorArmCm);
  }
}

function syncControls() {
  const p = state.params;
  els.load.value = String(p.loadMassKg);
  els.valLoad.textContent = `${p.loadMassKg} kg`;
  els.valLoadN.textContent = `${(p.loadMassKg * GRAVITY).toFixed(1)} N`;

  els.elbow.value = String(p.elbowFlexDeg);
  els.valElbow.textContent = `${p.elbowFlexDeg}°`;

  els.knee.value = String(p.kneeFlexDeg);
  els.valKnee.textContent = `${p.kneeFlexDeg}°`;
  els.trunkSquat.value = String(p.trunkLeanDeg);
  els.valTrunkSquat.textContent = `${p.trunkLeanDeg}°`;
  els.shin.value = String(p.shinAngleDeg);
  els.valShin.textContent = `${p.shinAngleDeg}°`;

  els.trunkDl.value = String(p.trunkAngleDeg);
  els.valTrunkDl.textContent = `${p.trunkAngleDeg}°`;
  els.barOffset.value = String(p.barForwardOffsetCm);
  els.valBarOffset.textContent = `${p.barForwardOffsetCm} cm`;

  els.bodyMass.value = String(p.bodyMassKg);
  els.valBodyMass.textContent = `${p.bodyMassKg} kg`;
  els.stature.value = p.statureM.toFixed(2);
  els.valStature.textContent = `${p.statureM.toFixed(2)} m`;

  const armVal = state.exercise === 'deadlift' ? p.erectorArmCm : p.muscleArmCm;
  els.muscleArm.value = String(armVal);
  els.valMuscleArm.textContent = `${Number(armVal).toFixed(1)} cm`;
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
  state.exercise = preset.exercise;
  Object.assign(state.params, preset.params);
  updatePresetButtons();
  setPrompt(`What to look for · ${preset.label}`, preset.prompt.question, preset.prompt.answer);
  configureExerciseUi();
  syncControls();
  updateAndRender();
}

function renderBicepsCurl() {
  const p = state.params;
  const res = solveBicepsCurl({
    bodyMassKg: p.bodyMassKg,
    statureM: p.statureM,
    loadMassKg: p.loadMassKg,
    elbowFlexDeg: p.elbowFlexDeg,
    insertionDistM: p.muscleArmCm / 100,
  });

  // KPIs
  els.kpi1Label.textContent = 'External Elbow Moment';
  els.kpi1Val.textContent = `${res.moments.elbowExternal.toFixed(1)} N·m`;
  els.kpi1Sub.textContent = `Load: ${res.moments.elbowFromLoad.toFixed(1)} · Arm: ${res.moments.elbowFromSegment.toFixed(1)} N·m`;

  els.kpi2Label.textContent = 'Internal Biceps Force';
  els.kpi2Val.textContent = `${res.forces.fMuscle.toFixed(0)} N`;
  els.kpi2Sub.textContent = p.loadMassKg > 0 ? `${res.metrics.loadMultiplier.toFixed(1)}× dumbbell weight` : 'Forearm weight only';

  els.kpi3Label.textContent = 'Load Moment Arm (d_load)';
  els.kpi3Val.textContent = `${(res.momentArms.dLoad * 100).toFixed(1)} cm`;
  els.kpi3Sub.textContent = `Biceps arm: ${(res.momentArms.dMuscle * 100).toFixed(1)} cm`;

  els.kpi4Label.textContent = 'Mechanical Advantage';
  els.kpi4Val.textContent = `${res.metrics.mechanicalAdvantage.toFixed(2)}`;
  els.kpi4Sub.textContent = '3rd-class lever (MA < 1)';

  els.diagramTitle.textContent = '2D Sagittal Free-Body Diagram — Biceps Curl';
  els.diagramSubtitle.textContent = 'Elbow axis at origin; biceps pulls upward at short anatomical moment arm.';

  const { shoulder, elbow, grip, segCom, insertion, origin } = res.joints;
  const loadVecPx = Math.min(95, Math.max(24, res.forces.wLoad * 0.42));
  const muscVecPx = Math.min(115, Math.max(30, res.forces.fMuscle * 0.095));

  const vectors = [];
  if (state.showVectors) {
    if (res.forces.wLoad > 0) {
      vectors.push({
        x: grip.x,
        y: grip.y,
        vxPx: 0,
        vyPx: -loadVecPx,
        color: '#D55E00',
        label: `W_load = ${res.forces.wLoad.toFixed(0)} N`,
        ly: 16,
      });
    }
    vectors.push({
      x: segCom.x,
      y: segCom.y,
      vxPx: 0,
      vyPx: -26,
      color: '#E69F00',
      width: 2.2,
      headLen: 8,
      label: `W_arm = ${res.forces.wSeg.toFixed(0)} N`,
      ly: 16,
    });
    vectors.push({
      x: insertion.x,
      y: insertion.y,
      vxPx: res.forces.muscleUnit.x * muscVecPx,
      vyPx: res.forces.muscleUnit.y * muscVecPx,
      color: '#CC79A7',
      width: 3.2,
      label: `F_biceps = ${res.forces.fMuscle.toFixed(0)} N`,
      lx: 58,
      ly: -8,
    });
  }

  const momentArms = state.showMomentArms
    ? [
        {
          x1: elbow.x,
          x2: grip.x,
          yRef: elbow.y,
          y2: grip.y,
          yBar: Math.min(elbow.y, grip.y) - 0.14,
          color: '#0072B2',
          label: `d_load = ${(res.momentArms.dLoad * 100).toFixed(1)} cm`,
        },
      ]
    : [];

  fbdCanvas.setScene({
    bounds: { xMin: -0.16, xMax: 0.50, yMin: -0.44, yMax: 0.44 },
    showGround: false,
    segments: [
      { x1: shoulder.x, y1: shoulder.y, x2: elbow.x, y2: elbow.y, color: '#003366', width: 11 },
      { x1: elbow.x, y1: elbow.y, x2: grip.x, y2: grip.y, color: '#1E40AF', width: 9 },
      { x1: origin.x, y1: origin.y, x2: insertion.x, y2: insertion.y, color: 'rgba(204,121,167,0.45)', width: 4 },
    ],
    loads: [
      { x: grip.x, y: grip.y, radiusPx: 14 + p.loadMassKg * 0.25, fill: '#334155', label: `${p.loadMassKg}kg` },
    ],
    joints: [
      { x: shoulder.x, y: shoulder.y, label: 'Shoulder', dx: -68 },
      { x: elbow.x, y: elbow.y, label: 'Elbow', dx: -52 },
      { x: insertion.x, y: insertion.y, radiusPx: 4.5, fill: '#CC79A7', stroke: '#86198F' },
    ],
    momentArms,
    torqueArcs: state.showVectors
      ? [{ x: elbow.x, y: elbow.y, radiusPx: 26, momentNm: res.moments.elbowExternal, color: '#D55E00', label: `${res.moments.elbowExternal.toFixed(1)} N·m` }]
      : [],
    vectors,
  });

  // Sensitivity sweep across elbow angle 10°–140°
  const angles = [];
  const moments = [];
  for (let a = 10; a <= 140; a += 2) {
    const s = solveBicepsCurl({
      bodyMassKg: p.bodyMassKg,
      statureM: p.statureM,
      loadMassKg: p.loadMassKg,
      elbowFlexDeg: a,
      insertionDistM: p.muscleArmCm / 100,
    });
    angles.push(a);
    moments.push(s.moments.elbowExternal);
  }
  const maxM = Math.max(10, ...moments) * 1.15;
  els.sweepTitle.textContent = 'Elbow Moment vs. Elbow Flexion Angle';
  els.sweepSubtitle.textContent = 'Moment peaks at 90° (horizontal forearm) where gravity’s perpendicular lever arm is longest.';
  sweepChart.setData({
    xDomain: [10, 140],
    yDomain: [0, maxM],
    xLabel: 'Elbow Flexion Angle (deg)',
    yLabel: 'External Elbow Moment (N·m)',
    vLines: [{ x: p.elbowFlexDeg, label: `${p.elbowFlexDeg}°`, color: '#D55E00', row: 0 }],
    points: [{ x: p.elbowFlexDeg, y: res.moments.elbowExternal, color: '#D55E00' }],
    series: [{ name: 'Elbow Moment', unit: 'N·m', decimals: 1, x: angles, y: moments, color: '#0072B2', width: 2.5 }],
  });

  renderAccounting([
    ['External Load Weight (W_load)', `${res.forces.wLoad.toFixed(1)} N`, `Acts vertically at d_load = ${(res.momentArms.dLoad * 100).toFixed(1)} cm`],
    ['Forearm + Hand Weight (W_seg)', `${res.forces.wSeg.toFixed(1)} N`, `2.2% body mass (Winter, 2009) at d_seg = ${(res.momentArms.dSeg * 100).toFixed(1)} cm`],
    ['Total External Elbow Moment', `${res.moments.elbowExternal.toFixed(2)} N·m`, 'Must be matched by internal elbow flexor torque'],
    ['Anatomical Biceps Moment Arm', `${(res.momentArms.dMuscle * 100).toFixed(2)} cm`, 'Perpendicular distance from elbow axis to biceps line of action'],
    ['Required Biceps Force (F_biceps)', `${res.forces.fMuscle.toFixed(0)} N`, `${res.metrics.loadMultiplier.toFixed(1)}× the dumbbell weight`],
    ['Elbow Joint Reaction Force |R|', `${res.forces.jointReaction.mag.toFixed(0)} N`, 'Net compressive + shear load borne by humerus/ulna articulation'],
  ]);
}

function renderSquat() {
  const p = state.params;
  const res = solveSquat({
    bodyMassKg: p.bodyMassKg,
    statureM: p.statureM,
    loadMassKg: p.loadMassKg,
    kneeFlexDeg: p.kneeFlexDeg,
    trunkLeanDeg: p.trunkLeanDeg,
    shinAngleDeg: p.shinAngleDeg,
  });

  els.kpi1Label.textContent = 'Hip Extensor Moment (Bilateral)';
  els.kpi1Val.textContent = `${res.moments.hipTotal.toFixed(0)} N·m`;
  els.kpi1Sub.textContent = `${res.moments.hipPerLeg.toFixed(0)} N·m per leg · d_hip = ${(res.momentArms.dBarHip * 100).toFixed(1)} cm`;

  els.kpi2Label.textContent = 'Knee Extensor Moment (Bilateral)';
  els.kpi2Val.textContent = `${res.moments.kneeTotal.toFixed(0)} N·m`;
  els.kpi2Sub.textContent = `${res.moments.kneePerLeg.toFixed(0)} N·m per leg · d_knee = ${(res.momentArms.dBarKnee * 100).toFixed(1)} cm`;

  const ratioStr = Number.isFinite(res.metrics.hipKneeRatio) ? `${res.metrics.hipKneeRatio.toFixed(2)} : 1` : 'Hip-only';
  els.kpi3Label.textContent = 'Hip : Knee Moment Ratio';
  els.kpi3Val.textContent = ratioStr;
  els.kpi3Sub.textContent = res.metrics.hipKneeRatio > 1.35 ? 'Hip-dominant strategy' : res.metrics.hipKneeRatio < 0.9 ? 'Knee-dominant strategy' : 'Balanced hip/knee share';

  els.kpi4Label.textContent = 'Total Vertical GRF';
  els.kpi4Val.textContent = `${res.forces.grf.toFixed(0)} N`;
  els.kpi4Sub.textContent = res.cop.inBaseOfSupport ? 'Static CoP within base of support' : 'CoP outside foot — unstable posture!';

  els.diagramTitle.textContent = '2D Sagittal Free-Body Diagram — Back Squat';
  els.diagramSubtitle.textContent = 'Compare barbell horizontal moment arms to the Hip (d_hip) vs. Knee (d_knee).';

  const { ankle, knee, hip, shoulder, head, bar } = res.joints;
  const footHeel = { x: ankle.x - 0.06, y: 0.01 };
  const footToe = { x: ankle.x + 0.19, y: 0.01 };

  const vectors = [];
  if (state.showVectors) {
    if (res.forces.wBar > 0) {
      vectors.push({
        x: bar.x,
        y: bar.y,
        vxPx: 0,
        vyPx: -Math.min(115, Math.max(30, res.forces.wBar * 0.065)),
        color: '#D55E00',
        label: `W_bar = ${res.forces.wBar.toFixed(0)} N`,
        ly: 16,
      });
    }
    vectors.push({
      x: res.cop.x,
      y: 0,
      vxPx: 0,
      vyPx: Math.min(100, Math.max(38, res.forces.grf * 0.045)),
      color: '#009E73',
      label: `GRF = ${res.forces.grf.toFixed(0)} N`,
      ly: -14,
    });
  }

  const momentArms = state.showMomentArms
    ? [
        {
          x1: hip.x,
          x2: bar.x,
          yRef: hip.y,
          y2: bar.y,
          yBar: hip.y - 0.10,
          color: '#CC79A7',
          label: `d_hip = ${(res.momentArms.dBarHip * 100).toFixed(0)} cm`,
        },
        {
          x1: bar.x,
          x2: knee.x,
          yRef: bar.y,
          y2: knee.y,
          yBar: knee.y - 0.12,
          color: '#0072B2',
          label: `d_knee = ${(res.momentArms.dBarKnee * 100).toFixed(0)} cm`,
        },
      ]
    : [];

  const badges = !res.cop.inBaseOfSupport
    ? [{ text: 'CoP outside foot!', bg: '#FEF2F2', border: '#D55E00', color: '#9A3412' }]
    : [];

  fbdCanvas.setScene({
    bounds: { xMin: -0.58, xMax: 0.56, yMin: -0.05, yMax: 1.55 },
    showGround: true,
    segments: [
      { x1: footHeel.x, y1: footHeel.y, x2: footToe.x, y2: footToe.y, color: '#334155', width: 9 },
      { x1: ankle.x, y1: ankle.y, x2: knee.x, y2: knee.y, color: '#003366', width: 10 },
      { x1: knee.x, y1: knee.y, x2: hip.x, y2: hip.y, color: '#1E40AF', width: 11 },
      { x1: hip.x, y1: hip.y, x2: shoulder.x, y2: shoulder.y, color: '#003366', width: 13 },
    ],
    loads: [
      { x: head.x, y: head.y, radiusPx: 14, fill: '#E2E8F0', stroke: '#003366' },
      { x: bar.x, y: bar.y, radiusPx: 14 + p.loadMassKg * 0.05, fill: '#334155', label: `${p.loadMassKg}` },
    ],
    joints: [
      { x: ankle.x, y: ankle.y, label: 'Ankle', dx: -48 },
      { x: knee.x, y: knee.y, label: 'Knee', dx: 12 },
      { x: hip.x, y: hip.y, label: 'Hip', dx: -38 },
      { x: shoulder.x, y: shoulder.y },
    ],
    momentArms,
    torqueArcs: state.showVectors
      ? [
          { x: hip.x, y: hip.y, radiusPx: 22, momentNm: res.moments.hipTotal, color: '#CC79A7' },
          { x: knee.x, y: knee.y, radiusPx: 20, momentNm: res.moments.kneeTotal, color: '#0072B2' },
        ]
      : [],
    vectors,
    badges,
  });

  // Sensitivity sweep: Hip vs Knee moment as Forward Trunk Lean varies 10°–60°
  const leans = [];
  const hipM = [];
  const kneeM = [];
  for (let tl = 10; tl <= 60; tl += 2) {
    const s = solveSquat({
      bodyMassKg: p.bodyMassKg,
      statureM: p.statureM,
      loadMassKg: p.loadMassKg,
      kneeFlexDeg: p.kneeFlexDeg,
      trunkLeanDeg: tl,
      shinAngleDeg: p.shinAngleDeg,
    });
    leans.push(tl);
    hipM.push(s.moments.hipTotal);
    kneeM.push(s.moments.kneeTotal);
  }
  const yMin = Math.min(0, ...hipM, ...kneeM) - 20;
  const yMax = Math.max(100, ...hipM, ...kneeM) * 1.15;

  els.sweepTitle.textContent = 'Hip vs. Knee Moment Across Trunk Lean';
  els.sweepSubtitle.textContent = 'Increasing forward trunk lean raises Hip extensor torque while lowering Knee torque.';
  sweepChart.setData({
    xDomain: [10, 60],
    yDomain: [yMin, yMax],
    xLabel: 'Forward Trunk Lean (deg)',
    yLabel: 'Bilateral Joint Moment (N·m)',
    hLines: [{ y: 0, color: '#64748B', dash: [4, 4] }],
    vLines: [{ x: p.trunkLeanDeg, label: `${p.trunkLeanDeg}°`, color: '#334155', row: 0 }],
    points: [
      { x: p.trunkLeanDeg, y: res.moments.hipTotal, color: '#CC79A7' },
      { x: p.trunkLeanDeg, y: res.moments.kneeTotal, color: '#0072B2' },
    ],
    series: [
      { name: 'Hip Moment', unit: 'N·m', decimals: 0, x: leans, y: hipM, color: '#CC79A7', width: 2.5 },
      { name: 'Knee Moment', unit: 'N·m', decimals: 0, x: leans, y: kneeM, color: '#0072B2', width: 2.5, dash: [6, 4] },
    ],
  });

  renderAccounting([
    ['Hip Extensor Moment (Total / Per Leg)', `${res.moments.hipTotal.toFixed(1)} / ${res.moments.hipPerLeg.toFixed(1)} N·m`, `Bar horizontal distance to hip: ${(res.momentArms.dBarHip * 100).toFixed(1)} cm`],
    ['Knee Extensor Moment (Total / Per Leg)', `${res.moments.kneeTotal.toFixed(1)} / ${res.moments.kneePerLeg.toFixed(1)} N·m`, `Bar horizontal distance to knee: ${(res.momentArms.dBarKnee * 100).toFixed(1)} cm`],
    ['Ankle Plantarflexor Moment (Total)', `${res.moments.ankleTotal.toFixed(1)} N·m`, `System CoM is ${(res.momentArms.dComAnkle * 100).toFixed(1)} cm anterior to ankle`],
    ['Hip : Knee Moment Ratio', ratioStr, 'Higher ratio = hip-dominant (low-bar); lower = knee-dominant (high-bar/front)'],
    ['System Vertical GRF (Static)', `${res.forces.grf.toFixed(0)} N`, `Body weight (${(p.bodyMassKg * GRAVITY).toFixed(0)} N) + Barbell (${res.forces.wBar.toFixed(0)} N)`],
  ]);
}

function renderDeadlift() {
  const p = state.params;
  const res = solveDeadlift({
    bodyMassKg: p.bodyMassKg,
    statureM: p.statureM,
    loadMassKg: p.loadMassKg,
    trunkAngleDeg: p.trunkAngleDeg,
    barForwardOffsetM: p.barForwardOffsetCm / 100,
    erectorMomentArmM: p.erectorArmCm / 100,
  });

  els.kpi1Label.textContent = 'L5/S1 Flexion Moment';
  els.kpi1Val.textContent = `${res.moments.l5s1Total.toFixed(0)} N·m`;
  els.kpi1Sub.textContent = `Load: ${res.moments.l5s1FromLoad.toFixed(0)} · Trunk: ${res.moments.l5s1FromHat.toFixed(0)} N·m`;

  els.kpi2Label.textContent = 'Erector Spinae Force';
  els.kpi2Val.textContent = `${res.forces.fErector.toFixed(0)} N`;
  els.kpi2Sub.textContent = `Internal lever arm: ${(res.momentArms.rErector * 100).toFixed(1)} cm`;

  els.kpi3Label.textContent = 'L5/S1 Disc Compression';
  els.kpi3Val.textContent = `${(res.forces.discCompression / 1000).toFixed(2)} kN`;
  els.kpi3Sub.textContent = res.metrics.aboveNioshLimit ? 'Exceeds 3.4 kN NIOSH action limit' : 'Below 3.4 kN NIOSH action limit';

  els.kpi4Label.textContent = 'Bar Moment Arm to L5/S1';
  els.kpi4Val.textContent = `${(res.momentArms.dBarL5 * 100).toFixed(1)} cm`;
  els.kpi4Sub.textContent = `Anterior shear: ${res.forces.discShear.toFixed(0)} N`;

  els.diagramTitle.textContent = '2D Sagittal Free-Body Diagram — Deadlift / Lifting';
  els.diagramSubtitle.textContent = 'Watch how keeping the bar close to the shins & elevating the torso lowers L5/S1 moment.';

  const { ankle, knee, hip, l5s1, shoulder, head, bar } = res.joints;
  const footHeel = { x: ankle.x - 0.06, y: 0.01 };
  const footToe = { x: ankle.x + 0.19, y: 0.01 };

  const vectors = [];
  if (state.showVectors) {
    if (res.forces.wBar > 0) {
      vectors.push({
        x: bar.x,
        y: bar.y,
        vxPx: 0,
        vyPx: -Math.min(95, Math.max(28, res.forces.wBar * 0.065)),
        color: '#D55E00',
        label: `W_load = ${res.forces.wBar.toFixed(0)} N`,
        ly: 16,
      });
    }
    // Erector spinae pull vector parallel to trunk posterior to L5/S1
    const trRad = (p.trunkAngleDeg * Math.PI) / 180;
    vectors.push({
      x: l5s1.x - 0.045 * Math.cos(trRad),
      y: l5s1.y + 0.045 * Math.sin(trRad),
      vxPx: -Math.sin(trRad) * 65,
      vyPx: -Math.cos(trRad) * 65,
      color: '#CC79A7',
      width: 3,
      label: `F_es = ${(res.forces.fErector / 1000).toFixed(1)} kN`,
      lx: -46,
      ly: 14,
    });
  }

  const momentArms = state.showMomentArms
    ? [
        {
          x1: l5s1.x,
          x2: bar.x,
          yRef: l5s1.y,
          y2: bar.y,
          yBar: Math.max(shoulder.y, l5s1.y) + 0.22,
          color: '#0072B2',
          label: `d_L5S1 = ${(res.momentArms.dBarL5 * 100).toFixed(0)} cm`,
        },
      ]
    : [];

  const badges = res.metrics.aboveNioshLimit
    ? [{ text: 'Compression > 3.4 kN NIOSH limit', bg: '#FEF2F2', border: '#D55E00', color: '#9A3412', x: 138, y: 22 }]
    : [{ text: 'Below 3.4 kN NIOSH limit', bg: '#ECFDF5', border: '#009E73', color: '#065F46', x: 118, y: 22 }];

  fbdCanvas.setScene({
    bounds: { xMin: -0.58, xMax: 0.78, yMin: -0.05, yMax: 1.50 },
    showGround: true,
    segments: [
      { x1: footHeel.x, y1: footHeel.y, x2: footToe.x, y2: footToe.y, color: '#334155', width: 9 },
      { x1: ankle.x, y1: ankle.y, x2: knee.x, y2: knee.y, color: '#003366', width: 10 },
      { x1: knee.x, y1: knee.y, x2: hip.x, y2: hip.y, color: '#1E40AF', width: 11 },
      { x1: hip.x, y1: hip.y, x2: shoulder.x, y2: shoulder.y, color: '#003366', width: 13 },
      { x1: shoulder.x, y1: shoulder.y, x2: bar.x, y2: bar.y, color: '#475569', width: 7 },
    ],
    loads: [
      { x: head.x, y: head.y, radiusPx: 14, fill: '#E2E8F0', stroke: '#003366' },
      { x: bar.x, y: bar.y, radiusPx: 18, fill: '#334155', label: `${p.loadMassKg}` },
    ],
    joints: [
      { x: ankle.x, y: ankle.y },
      { x: knee.x, y: knee.y },
      { x: hip.x, y: hip.y, label: 'Hip', dx: -36 },
      { x: l5s1.x, y: l5s1.y, fill: '#D55E00', stroke: '#9A3412', label: 'L5/S1', dx: -54, dy: -12 },
      { x: shoulder.x, y: shoulder.y },
    ],
    momentArms,
    torqueArcs: state.showVectors
      ? [{ x: l5s1.x, y: l5s1.y, radiusPx: 22, momentNm: res.moments.l5s1Total, color: '#D55E00' }]
      : [],
    vectors,
    badges,
  });

  // Sensitivity sweep: L5/S1 Disc Compression (kN) across Bar Forward Offset 0–28 cm
  const offsets = [];
  const compKn = [];
  for (let cm = 0; cm <= 28; cm += 1) {
    const s = solveDeadlift({
      bodyMassKg: p.bodyMassKg,
      statureM: p.statureM,
      loadMassKg: p.loadMassKg,
      trunkAngleDeg: p.trunkAngleDeg,
      barForwardOffsetM: cm / 100,
      erectorMomentArmM: p.erectorArmCm / 100,
    });
    offsets.push(cm);
    compKn.push(s.forces.discCompression / 1000);
  }
  const yMax = Math.max(4.5, ...compKn) * 1.15;

  els.sweepTitle.textContent = 'L5/S1 Disc Compression vs. Bar Distance';
  els.sweepSubtitle.textContent = 'Even 10–20 cm of forward bar drift adds thousands of Newtons to spinal compression.';
  sweepChart.setData({
    xDomain: [0, 28],
    yDomain: [0, yMax],
    xLabel: 'Bar Offset Forward of Shoulders (cm)',
    yLabel: 'L5/S1 Disc Compression (kN)',
    hLines: [{ y: 3.4, label: 'NIOSH Action Limit (3.4 kN)', color: '#D55E00', dash: [6, 4], align: 'right' }],
    vLines: [{ x: p.barForwardOffsetCm, label: `${p.barForwardOffsetCm} cm`, color: '#0072B2', row: 0 }],
    points: [{ x: p.barForwardOffsetCm, y: res.forces.discCompression / 1000, color: '#D55E00' }],
    series: [{ name: 'Compression', unit: 'kN', decimals: 2, x: offsets, y: compKn, color: '#0072B2', width: 2.5 }],
  });

  renderAccounting([
    ['L5/S1 Moment from External Load', `${res.moments.l5s1FromLoad.toFixed(1)} N·m`, `W_load (${res.forces.wBar.toFixed(0)} N) × d_bar (${(res.momentArms.dBarL5 * 100).toFixed(1)} cm)`],
    ['L5/S1 Moment from Upper Body (HAT)', `${res.moments.l5s1FromHat.toFixed(1)} N·m`, `W_HAT (${res.forces.wHat.toFixed(0)} N) × d_HAT (${(res.momentArms.dHatL5 * 100).toFixed(1)} cm)`],
    ['Total L5/S1 Flexion Moment', `${res.moments.l5s1Total.toFixed(1)} N·m`, 'Balanced by erector spinae + passive spinal tissues'],
    ['Erector Spinae Muscle Tension', `${res.forces.fErector.toFixed(0)} N`, `M_L5S1 / ${(res.momentArms.rErector * 100).toFixed(1)} cm internal moment arm`],
    ['L5/S1 Disc Compression Force', `${res.forces.discCompression.toFixed(0)} N (${(res.forces.discCompression / 1000).toFixed(2)} kN)`, res.metrics.aboveNioshLimit ? 'Above 3,400 N NIOSH action limit' : 'Within 3,400 N NIOSH action limit'],
    ['L5/S1 Anterior Shear Force', `${res.forces.discShear.toFixed(0)} N`, 'Upper-body + bar weight component perpendicular to spine'],
  ]);
}

function renderAccounting(rows) {
  els.accountingBody.innerHTML = rows
    .map(([k, v, note]) => `<tr><td><strong>${k}</strong></td><td class="num">${v}</td><td>${note}</td></tr>`)
    .join('');
}

function updateAndRender() {
  if (state.exercise === 'biceps-curl') renderBicepsCurl();
  else if (state.exercise === 'squat') renderSquat();
  else renderDeadlift();
}

// ---------- Event Listeners ----------
function bindSlider(input, setter) {
  input.addEventListener('input', () => {
    state.activePreset = null;
    updatePresetButtons();
    setter(Number(input.value));
    syncControls();
    updateAndRender();
  });
}

bindSlider(els.load, (v) => { state.params.loadMassKg = v; });
bindSlider(els.elbow, (v) => { state.params.elbowFlexDeg = v; });
bindSlider(els.knee, (v) => { state.params.kneeFlexDeg = v; });
bindSlider(els.trunkSquat, (v) => { state.params.trunkLeanDeg = v; });
bindSlider(els.shin, (v) => { state.params.shinAngleDeg = v; });
bindSlider(els.trunkDl, (v) => { state.params.trunkAngleDeg = v; });
bindSlider(els.barOffset, (v) => { state.params.barForwardOffsetCm = v; });
bindSlider(els.bodyMass, (v) => { state.params.bodyMassKg = v; });
bindSlider(els.stature, (v) => { state.params.statureM = v; });
bindSlider(els.muscleArm, (v) => {
  if (state.exercise === 'deadlift') state.params.erectorArmCm = v;
  else state.params.muscleArmCm = v;
});

els.showArms.addEventListener('change', () => {
  state.showMomentArms = els.showArms.checked;
  updateAndRender();
});

els.showVectors.addEventListener('change', () => {
  state.showVectors = els.showVectors.checked;
  updateAndRender();
});

els.exerciseTabs.forEach((btn) => {
  btn.addEventListener('click', () => {
    const ex = btn.dataset.exercise;
    if (ex === 'biceps-curl') applyPreset('curl-90');
    else if (ex === 'squat') applyPreset('squat-highbar');
    else applyPreset('deadlift-close');
  });
});

els.presetBtns.forEach((btn) => {
  btn.addEventListener('click', () => applyPreset(btn.dataset.preset));
});

els.btnReset.addEventListener('click', () => applyPreset('curl-90'));

els.btnReveal.addEventListener('click', () => {
  const willShow = els.promptAnswer.hidden;
  els.promptAnswer.hidden = !willShow;
  els.btnReveal.setAttribute('aria-expanded', String(willShow));
  els.btnReveal.textContent = willShow ? 'Hide explanation' : 'Reveal explanation';
});

const initialPreset = shell.state.preset && PRESETS[shell.state.preset] ? shell.state.preset : 'curl-90';
applyPreset(initialPreset);

/**
 * 2D Sagittal Joint Moments & Free-Body Statics Engine
 * Exercises:
 *  1. Biceps Curl (Elbow flexor 3rd-class lever, exact anatomical biceps moment arm)
 *  2. Back Squat (Ankle, Knee, Hip & L5/S1 moments via Winter 2009 anthropometry)
 *  3. Deadlift / Lifting (L5/S1 moment, erector spinae tension, disc compression & shear)
 *
 * Strict SI units; g = 9.81 m·s⁻². Pure ES module (zero DOM dependencies).
 */

import { GRAVITY } from './integration.js';

const DEG = Math.PI / 180;

/**
 * 1. BICEPS CURL (Elbow Flexion Free-Body Model)
 * - Elbow sits at (0, 0), Shoulder at (0, L_ua) directly above.
 * - Forearm rotates by `elbowFlexDeg` from 0° (hanging straight down) to 140° (flexed up);
 *   90° = forearm horizontal pointing right (+x).
 */
export function solveBicepsCurl({
  bodyMassKg = 75,
  statureM = 1.75,
  loadMassKg = 10,
  elbowFlexDeg = 90,
  insertionDistM = 0.045, // 4.5 cm distal to elbow axis
} = {}) {
  const theta = Math.max(5, Math.min(145, elbowFlexDeg)) * DEG;
  const L_ua = 0.186 * statureM;              // upper arm length (Winter, 2009)
  const L_fa = 0.146 * statureM;              // forearm length
  const L_hand = 0.054 * statureM;            // wrist to grip centre
  const L_grip = L_fa + L_hand;               // ~0.35 m for 1.75 m
  const L_segCom = 0.43 * L_grip;             // forearm + hand combined CoM

  const massSeg = 0.022 * bodyMassKg;         // forearm + hand mass (Winter, 2009)
  const wSeg = massSeg * GRAVITY;
  const wLoad = loadMassKg * GRAVITY;

  // Joint & point coordinates (m), +x forward/right, +y upward
  const elbow = { x: 0, y: 0 };
  const shoulder = { x: 0, y: L_ua };
  // Unit vector along forearm from elbow toward hand
  const ux = Math.sin(theta);
  const uy = -Math.cos(theta);

  const grip = { x: L_grip * ux, y: L_grip * uy };
  const segCom = { x: L_segCom * ux, y: L_segCom * uy };
  const insertion = { x: insertionDistM * ux, y: insertionDistM * uy };
  // Biceps proximal attachment slightly anterior (+0.015 m) to humerus axis near shoulder
  const origin = { x: 0.015, y: L_ua * 0.92 };

  // Horizontal moment arms from elbow axis (vertical gravity lines)
  const dLoad = Math.abs(grip.x - elbow.x);
  const dSeg = Math.abs(segCom.x - elbow.x);

  // External elbow-extending moment (N·m)
  const mLoad = wLoad * dLoad;
  const mSeg = wSeg * dSeg;
  const mExternal = mLoad + mSeg;

  // Exact anatomical biceps line-of-action unit vector (insertion -> origin)
  const mx = origin.x - insertion.x;
  const my = origin.y - insertion.y;
  const mLen = Math.hypot(mx, my) || 1;
  const mux = mx / mLen;
  const muy = my / mLen;

  // Perpendicular internal moment arm d_muscle = |r_ins x u_muscle|
  const dMuscle = Math.max(0.008, Math.abs(insertion.x * muy - insertion.y * mux));
  const fMuscle = mExternal / dMuscle;

  // Joint reaction force at elbow: R + F_muscle + W_seg + W_load = 0
  const rx = -(fMuscle * mux);
  const ry = -(fMuscle * muy - wSeg - wLoad);
  const jointReactionMag = Math.hypot(rx, ry);

  // Mechanical advantage of the 3rd-class lever
  const mechanicalAdvantage = dLoad > 1e-4 ? dMuscle / dLoad : 0;

  return {
    exercise: 'biceps-curl',
    joints: { shoulder, elbow, grip, segCom, insertion, origin },
    moments: {
      elbowExternal: mExternal,
      elbowFromLoad: mLoad,
      elbowFromSegment: mSeg,
    },
    momentArms: {
      dLoad,
      dSeg,
      dMuscle,
    },
    forces: {
      wLoad,
      wSeg,
      fMuscle,
      muscleUnit: { x: mux, y: muy },
      jointReaction: { x: rx, y: ry, mag: jointReactionMag },
    },
    metrics: {
      mechanicalAdvantage,
      loadMultiplier: wLoad > 1 ? fMuscle / wLoad : 0,
      elbowFlexDeg,
    },
  };
}

/**
 * 2. BACK SQUAT (2D Sagittal Ankle–Knee–Hip–Trunk Static Equilibrium Model)
 * - Ankle sits at (0, 0.07 m); foot rests flat on ground (y = 0).
 * - User controls Knee Flexion Angle, Forward Trunk Lean (from vertical), Shin Angle
 *   (dorsiflexion from vertical), and Barbell Load.
 * - Uses exact top-down static equilibrium (identical to bottom-up with CoP = system CoM!).
 */
export function solveSquat({
  bodyMassKg = 75,
  statureM = 1.75,
  loadMassKg = 80,
  kneeFlexDeg = 95,       // 0 = straight leg, 95 = parallel, 125 = deep
  trunkLeanDeg = 32,      // angle forward from vertical
  shinAngleDeg = 22,      // dorsiflexion forward from vertical
} = {}) {
  // Winter (2009) segment lengths & mass fractions (bilateral totals)
  const L_shank = 0.246 * statureM;
  const L_thigh = 0.245 * statureM;
  const L_trunk = 0.288 * statureM;
  const ankleH = 0.045 * statureM;

  const mHat = 0.678 * bodyMassKg;
  const mThighs = 0.200 * bodyMassKg;
  const mShanks = 0.093 * bodyMassKg;
  const mFeet = 0.029 * bodyMassKg;

  const wBar = loadMassKg * GRAVITY;
  const wHat = mHat * GRAVITY;
  const wThighs = mThighs * GRAVITY;
  const wShanks = mShanks * GRAVITY;
  const wFeet = mFeet * GRAVITY;
  const wTotal = wBar + wHat + wThighs + wShanks + wFeet;

  // Segment angles measured from vertical (+x = forward/right, +y = up)
  const shinRad = Math.max(0, Math.min(42, shinAngleDeg)) * DEG;
  const kneeFlexRad = Math.max(5, Math.min(135, kneeFlexDeg)) * DEG;
  const trunkRad = Math.max(5, Math.min(70, trunkLeanDeg)) * DEG;

  // Ankle -> Knee (leaning forward by shinRad)
  const ankle = { x: 0, y: ankleH };
  const knee = {
    x: ankle.x + L_shank * Math.sin(shinRad),
    y: ankle.y + L_shank * Math.cos(shinRad),
  };

  // Thigh angle backward from vertical = kneeFlexRad - shinRad
  const thighBackRad = kneeFlexRad - shinRad;
  const hip = {
    x: knee.x - L_thigh * Math.sin(thighBackRad),
    y: knee.y + L_thigh * Math.cos(thighBackRad),
  };

  // Hip -> Shoulder (leaning forward by trunkRad from vertical)
  const shoulder = {
    x: hip.x + L_trunk * Math.sin(trunkRad),
    y: hip.y + L_trunk * Math.cos(trunkRad),
  };
  const head = {
    x: shoulder.x + 0.095 * statureM * Math.sin(trunkRad * 0.7),
    y: shoulder.y + 0.095 * statureM * Math.cos(trunkRad * 0.7),
  };
  const bar = { x: shoulder.x - 0.02, y: shoulder.y + 0.03 };

  // Segment CoM positions (Winter, 2009 proportions)
  const hatCom = {
    x: hip.x + 0.626 * (shoulder.x - hip.x),
    y: hip.y + 0.626 * (shoulder.y - hip.y),
  };
  const thighCom = {
    x: hip.x + 0.433 * (knee.x - hip.x),
    y: hip.y + 0.433 * (knee.y - hip.y),
  };
  const shankCom = {
    x: knee.x + 0.433 * (ankle.x - knee.x),
    y: knee.y + 0.433 * (ankle.y - knee.y),
  };
  const footCom = { x: ankle.x + 0.055, y: ankleH * 0.5 };

  // System CoM x-position (= static Centre of Pressure under feet!)
  const xComSys =
    (wBar * bar.x + wHat * hatCom.x + wThighs * thighCom.x + wShanks * shankCom.x + wFeet * footCom.x) /
    wTotal;

  // Exact static external moments (bilateral totals, N·m; positive = flexion demand requiring extensor torque)
  // Hip extensor demand: bar & HAT anterior to hip (+x)
  const mHipTotal = wBar * (bar.x - hip.x) + wHat * (hatCom.x - hip.x);

  // Knee extensor demand: knee is anterior to the gravity line of bar + HAT + thighs (knee.x > x_load)
  const mKneeTotal =
    wBar * (knee.x - bar.x) + wHat * (knee.x - hatCom.x) + wThighs * (knee.x - thighCom.x);

  // Ankle plantarflexor demand: system CoM anterior to ankle
  const mAnkleTotal = wTotal * (xComSys - ankle.x);

  // Effective horizontal moment arms of the barbell (and combined upper load) relative to joints
  const dBarHip = bar.x - hip.x;
  const dBarKnee = knee.x - bar.x;

  // Per-leg extensor moments
  const mHipPerLeg = mHipTotal / 2;
  const mKneePerLeg = mKneeTotal / 2;
  const mAnklePerLeg = mAnkleTotal / 2;

  const hipKneeRatio =
    Math.abs(mKneeTotal) > 5 ? Math.abs(mHipTotal) / Math.abs(mKneeTotal) : Infinity;

  // Foot polygon bounds for balance indicator (-0.06 m heel to +0.18 m toe)
  const inBaseOfSupport = xComSys >= -0.06 && xComSys <= 0.19;

  return {
    exercise: 'squat',
    joints: { ankle, knee, hip, shoulder, head, bar, hatCom, thighCom, shankCom },
    cop: { x: xComSys, y: 0, inBaseOfSupport },
    moments: {
      hipTotal: mHipTotal,
      kneeTotal: mKneeTotal,
      ankleTotal: mAnkleTotal,
      hipPerLeg: mHipPerLeg,
      kneePerLeg: mKneePerLeg,
      anklePerLeg: mAnklePerLeg,
    },
    momentArms: {
      dBarHip,
      dBarKnee,
      dComAnkle: xComSys - ankle.x,
    },
    forces: {
      wBar,
      wHat,
      wTotal,
      grf: wTotal,
    },
    metrics: {
      hipKneeRatio,
      kneeFlexDeg,
      trunkLeanDeg,
      shinAngleDeg,
    },
  };
}

/**
 * 3. DEADLIFT / LIFTING MECHANICS (L5/S1 Lumbar Spine & Hip Moment Model)
 * - Shows why keeping the load close to the shins and maintaining an upright torso
 *   dramatically lowers L5/S1 flexion moment, erector spinae force, and disc compression.
 */
export function solveDeadlift({
  bodyMassKg = 75,
  statureM = 1.75,
  loadMassKg = 60,
  trunkAngleDeg = 55,       // forward lean from vertical (0 = upright, 90 = horizontal back)
  barForwardOffsetM = 0.04, // extra distance of bar anterior to shins (0 = touching shins, 0.30 = far away)
  erectorMomentArmM = 0.055,// 5.5 cm anatomical erector spinae lever arm (McGill / Chaffin)
} = {}) {
  const L_shank = 0.246 * statureM;
  const L_thigh = 0.245 * statureM;
  const L_trunk = 0.288 * statureM;
  const ankleH = 0.045 * statureM;

  const mHat = 0.678 * bodyMassKg;
  const wHat = mHat * GRAVITY;
  const wBar = loadMassKg * GRAVITY;

  const trunkRad = Math.max(10, Math.min(85, trunkAngleDeg)) * DEG;
  // Kinematic posture link: deeper upright squat (smaller trunk angle) bends knees more
  const kneeBendFrac = Math.max(0.15, Math.min(1, 1 - (trunkAngleDeg - 15) / 75));
  const shinRad = (8 + 16 * kneeBendFrac) * DEG;
  const thighBackRad = (20 + 55 * kneeBendFrac) * DEG;

  const ankle = { x: 0, y: ankleH };
  const knee = {
    x: ankle.x + L_shank * Math.sin(shinRad),
    y: ankle.y + L_shank * Math.cos(shinRad),
  };
  const hip = {
    x: knee.x - L_thigh * Math.sin(thighBackRad),
    y: knee.y + L_thigh * Math.cos(thighBackRad),
  };
  // L5/S1 sits ~0.07 m superior-posterior along trunk from hip joint
  const l5s1 = {
    x: hip.x + 0.07 * Math.sin(trunkRad),
    y: hip.y + 0.07 * Math.cos(trunkRad),
  };
  const shoulder = {
    x: hip.x + L_trunk * Math.sin(trunkRad),
    y: hip.y + L_trunk * Math.cos(trunkRad),
  };
  const head = {
    x: shoulder.x + 0.095 * statureM * Math.sin(trunkRad * 0.8),
    y: shoulder.y + 0.095 * statureM * Math.cos(trunkRad * 0.8),
  };

  // Bar position: hangs naturally beneath the shoulders plus any forward reach offset from the body
  const barX = shoulder.x + barForwardOffsetM;
  const barY = Math.max(0.225, shoulder.y - 0.36 * statureM); // standard Olympic plate radius 0.225 m
  const bar = { x: barX, y: barY };

  const hatCom = {
    x: l5s1.x + 0.56 * (shoulder.x - l5s1.x),
    y: l5s1.y + 0.56 * (shoulder.y - l5s1.y),
  };

  // Horizontal moment arms from L5/S1 and Hip
  const dBarL5 = Math.max(0.02, bar.x - l5s1.x);
  const dHatL5 = Math.max(0, hatCom.x - l5s1.x);
  const dBarHip = Math.max(0.02, bar.x - hip.x);
  const dHatHip = Math.max(0, hatCom.x - hip.x);

  const mL5Load = wBar * dBarL5;
  const mL5Hat = wHat * dHatL5;
  const mL5Total = mL5Load + mL5Hat;
  const mHipTotal = wBar * dBarHip + wHat * dHatHip;

  // Erector spinae internal extensor force (N)
  const rEs = Math.max(0.035, Math.min(0.08, erectorMomentArmM));
  const fErector = mL5Total / rEs;

  // L5/S1 disc compression (parallel to spine) and anterior shear (perpendicular to spine)
  const upperWeight = wBar + wHat;
  const discCompression = fErector + upperWeight * Math.cos(trunkRad);
  const discShear = upperWeight * Math.sin(trunkRad);
  const nioshLimitN = 3400;

  return {
    exercise: 'deadlift',
    joints: { ankle, knee, hip, l5s1, shoulder, head, bar, hatCom },
    moments: {
      l5s1Total: mL5Total,
      l5s1FromLoad: mL5Load,
      l5s1FromHat: mL5Hat,
      hipTotal: mHipTotal,
    },
    momentArms: {
      dBarL5,
      dHatL5,
      dBarHip,
      rErector: rEs,
    },
    forces: {
      wBar,
      wHat,
      fErector,
      discCompression,
      discShear,
      nioshLimitN,
    },
    metrics: {
      aboveNioshLimit: discCompression > nioshLimitN,
      trunkAngleDeg,
      barForwardOffsetCm: barForwardOffsetM * 100,
    },
  };
}

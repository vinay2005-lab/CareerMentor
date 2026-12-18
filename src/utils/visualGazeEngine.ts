import type { GazeCategory, VisualTurnSummary } from '../types';

export interface NormalizedLandmarkPoint {
  x: number;
  y: number;
  z?: number;
}

export interface HeadPoseAngles {
  yawDeg: number;
  pitchDeg: number;
  rollDeg: number;
}

export type CalibrationPointId =
  | 'camera_center'
  | 'screen_center'
  | 'left'
  | 'right'
  | 'upper'
  | 'lower';

export const CALIBRATION_POINTS: Array<{
  id: CalibrationPointId;
  title: string;
  instruction: string;
  anchorX: number;
  anchorY: number;
}> = [
  {
    id: 'camera_center',
    title: '1. Webcam Lens',
    instruction: 'Look directly at your webcam lens for ~1.5 seconds.',
    anchorX: 50,
    anchorY: 4,
  },
  {
    id: 'screen_center',
    title: '2. Screen Center',
    instruction: 'Look at the dot in the middle of your interview window.',
    anchorX: 50,
    anchorY: 50,
  },
  {
    id: 'left',
    title: '3. Left Edge',
    instruction: 'Look toward the left target dot while keeping your shoulders relaxed.',
    anchorX: 12,
    anchorY: 50,
  },
  {
    id: 'right',
    title: '4. Right Edge',
    instruction: 'Look toward the right target dot naturally.',
    anchorX: 88,
    anchorY: 50,
  },
  {
    id: 'upper',
    title: '5. Top Edge',
    instruction: 'Look toward the upper edge of your display.',
    anchorX: 50,
    anchorY: 16,
  },
  {
    id: 'lower',
    title: '6. Lower Edge',
    instruction: 'Look downward toward the bottom edge / desk area.',
    anchorX: 50,
    anchorY: 86,
  },
];

export interface EyeFeatureVector {
  irisX: number;
  irisY: number;
  eyeOpenness: number;
  headYawDeg: number;
  headPitchDeg: number;
  headRollDeg: number;
  faceCenterX: number;
  faceCenterY: number;
}

export interface CalibrationPointCentroid {
  irisX: number;
  irisY: number;
  headYawDeg: number;
  headPitchDeg: number;
  sampleCount: number;
  spread: number;
}

export interface GazeCalibrationProfile {
  calibratedAt: string;
  quality: 'high' | 'moderate' | 'poor' | 'uncalibrated';
  cameraVsScreenSeparable: boolean;
  cameraScreenSeparationScore: number;
  meanSpread: number;
  lightingOk: boolean;
  points: Partial<Record<CalibrationPointId, CalibrationPointCentroid>>;
  warningMessage: string | null;
}

export interface FrameGazeMeasurement {
  timestampMs: number;
  faceCount: number;
  lightingQuality: 'good' | 'dim' | 'poor';
  meanLuminance: number;
  category: GazeCategory;
  rawCategory: GazeCategory;
  confidence: number;
  isBlink: boolean;
  isAvailable: boolean;
  unavailableReason: string | null;
  headPose: HeadPoseAngles | null;
  features: EyeFeatureVector | null;
}

export interface VisualBehaviorPatternEvent {
  patternLabel: string;
  category: GazeCategory;
  timestampMs: number;
  durationMs: number;
  confidence: number;
  note: string;
}

// MediaPipe FaceMesh 478-landmark indices
const LEFT_OUTER = 33;
const LEFT_INNER = 133;
const LEFT_UPPER = 159;
const LEFT_LOWER = 145;
const LEFT_IRIS = [468, 469, 470, 471, 472];

const RIGHT_INNER = 362;
const RIGHT_OUTER = 263;
const RIGHT_UPPER = 386;
const RIGHT_LOWER = 374;
const RIGHT_IRIS = [473, 474, 475, 476, 477];

const NOSE_TIP = 1;
const FOREHEAD = 10;
const CHIN = 152;
const LEFT_CHEEK = 234;
const RIGHT_CHEEK = 454;

function avgPoints(landmarks: NormalizedLandmarkPoint[], indices: number[]): NormalizedLandmarkPoint | null {
  let sx = 0;
  let sy = 0;
  let sz = 0;
  let count = 0;
  for (const idx of indices) {
    const p = landmarks[idx];
    if (!p || !Number.isFinite(p.x) || !Number.isFinite(p.y)) continue;
    sx += p.x;
    sy += p.y;
    sz += p.z ?? 0;
    count += 1;
  }
  if (count === 0) return null;
  return { x: sx / count, y: sy / count, z: sz / count };
}

export function extractHeadPoseFromMatrix(matrixData?: ArrayLike<number> | null): HeadPoseAngles | null {
  if (!matrixData || matrixData.length < 16) return null;
  // MediaPipe stores 4x4 transformation matrix in column-major order
  const r00 = matrixData[0];
  const r10 = matrixData[1];
  const r20 = matrixData[2];
  const r21 = matrixData[6];
  const r22 = matrixData[10];

  const sy = Math.sqrt(r00 * r00 + r10 * r10);
  const singular = sy < 1e-6;
  let pitchRad: number;
  let yawRad: number;
  let rollRad: number;

  if (!singular) {
    pitchRad = Math.atan2(r21, r22);
    yawRad = Math.atan2(-r20, sy);
    rollRad = Math.atan2(r10, r00);
  } else {
    pitchRad = Math.atan2(-matrixData[9], matrixData[5]);
    yawRad = Math.atan2(-r20, sy);
    rollRad = 0;
  }

  const radToDeg = 180 / Math.PI;
  return {
    yawDeg: Number((yawRad * radToDeg).toFixed(1)),
    pitchDeg: Number((pitchRad * radToDeg).toFixed(1)),
    rollDeg: Number((rollRad * radToDeg).toFixed(1)),
  };
}

export function extractHeadPoseFromLandmarks(landmarks: NormalizedLandmarkPoint[]): HeadPoseAngles {
  const nose = landmarks[NOSE_TIP];
  const leftCheek = landmarks[LEFT_CHEEK];
  const rightCheek = landmarks[RIGHT_CHEEK];
  const forehead = landmarks[FOREHEAD];
  const chin = landmarks[CHIN];

  if (!nose || !leftCheek || !rightCheek || !forehead || !chin) {
    return { yawDeg: 0, pitchDeg: 0, rollDeg: 0 };
  }

  const cheekSpan = Math.max(0.02, Math.abs(rightCheek.x - leftCheek.x));
  const cheekMidX = (leftCheek.x + rightCheek.x) / 2;
  const yawNorm = (nose.x - cheekMidX) / (cheekSpan / 2);

  const faceHeight = Math.max(0.02, Math.abs(chin.y - forehead.y));
  const faceMidY = forehead.y + faceHeight * 0.46;
  const pitchNorm = (nose.y - faceMidY) / (faceHeight / 2);

  const rollRad = Math.atan2(rightCheek.y - leftCheek.y, rightCheek.x - leftCheek.x);
  return {
    yawDeg: Number(Math.max(-65, Math.min(65, yawNorm * 38)).toFixed(1)),
    pitchDeg: Number(Math.max(-55, Math.min(55, pitchNorm * 42)).toFixed(1)),
    rollDeg: Number(((rollRad * 180) / Math.PI).toFixed(1)),
  };
}

export function extractEyeFeatures(
  landmarks: NormalizedLandmarkPoint[],
  matrixData?: ArrayLike<number> | null
): EyeFeatureVector | null {
  if (!landmarks || landmarks.length < 474) return null;

  const lOuter = landmarks[LEFT_OUTER];
  const lInner = landmarks[LEFT_INNER];
  const lUpper = landmarks[LEFT_UPPER];
  const lLower = landmarks[LEFT_LOWER];
  const lIris = avgPoints(landmarks, LEFT_IRIS) ?? landmarks[468];

  const rInner = landmarks[RIGHT_INNER];
  const rOuter = landmarks[RIGHT_OUTER];
  const rUpper = landmarks[RIGHT_UPPER];
  const rLower = landmarks[RIGHT_LOWER];
  const rIris = avgPoints(landmarks, RIGHT_IRIS) ?? landmarks[473];

  if (!lOuter || !lInner || !lUpper || !lLower || !lIris || !rInner || !rOuter || !rUpper || !rLower || !rIris) {
    return null;
  }

  const lWidth = Math.max(0.004, Math.hypot(lInner.x - lOuter.x, lInner.y - lOuter.y));
  const rWidth = Math.max(0.004, Math.hypot(rOuter.x - rInner.x, rOuter.y - rInner.y));

  // Normalized horizontal position within each eye box [-1, +1] where 0 = center
  const lMidX = (lOuter.x + lInner.x) / 2;
  const rMidX = (rInner.x + rOuter.x) / 2;
  const lRx = ((lIris.x - lMidX) / (lWidth / 2));
  const rRx = ((rIris.x - rMidX) / (rWidth / 2));
  const irisX = Number(((lRx + rRx) / 2).toFixed(4));

  // Normalized vertical openness & vertical iris displacement relative to eye corners
  const lSpanY = Math.abs(lLower.y - lUpper.y);
  const rSpanY = Math.abs(rLower.y - rUpper.y);
  const eyeOpenness = Number((((lSpanY / lWidth) + (rSpanY / rWidth)) / 2).toFixed(4));

  const lCornerMidY = (lOuter.y + lInner.y) / 2;
  const rCornerMidY = (rInner.y + rOuter.y) / 2;
  // Positive irisY means iris moved downward (higher image Y), negative means upward
  const lRy = (lIris.y - lCornerMidY) / Math.max(0.003, lWidth * 0.28);
  const rRy = (rIris.y - rCornerMidY) / Math.max(0.003, rWidth * 0.28);
  const irisY = Number(((lRy + rRy) / 2).toFixed(4));

  const pose = extractHeadPoseFromMatrix(matrixData) ?? extractHeadPoseFromLandmarks(landmarks);
  const nose = landmarks[NOSE_TIP] ?? { x: 0.5, y: 0.5 };

  return {
    irisX,
    irisY,
    eyeOpenness,
    headYawDeg: pose.yawDeg,
    headPitchDeg: pose.pitchDeg,
    headRollDeg: pose.rollDeg,
    faceCenterX: Number(nose.x.toFixed(4)),
    faceCenterY: Number(nose.y.toFixed(4)),
  };
}

export function buildCalibrationProfile(
  samplesByPoint: Partial<Record<CalibrationPointId, EyeFeatureVector[]>>,
  lightingOk: boolean
): GazeCalibrationProfile {
  const points: Partial<Record<CalibrationPointId, CalibrationPointCentroid>> = {};
  const spreads: number[] = [];

  for (const pt of CALIBRATION_POINTS) {
    const raw = (samplesByPoint[pt.id] ?? []).filter((f) => f.eyeOpenness >= 0.14);
    if (raw.length === 0) continue;

    const meanIrisX = raw.reduce((a, b) => a + b.irisX, 0) / raw.length;
    const meanIrisY = raw.reduce((a, b) => a + b.irisY, 0) / raw.length;
    const meanYaw = raw.reduce((a, b) => a + b.headYawDeg, 0) / raw.length;
    const meanPitch = raw.reduce((a, b) => a + b.headPitchDeg, 0) / raw.length;

    const variance =
      raw.reduce(
        (acc, f) =>
          acc +
          (f.irisX - meanIrisX) ** 2 +
          (f.irisY - meanIrisY) ** 2 +
          ((f.headYawDeg - meanYaw) / 30) ** 2 +
          ((f.headPitchDeg - meanPitch) / 30) ** 2,
        0
      ) / raw.length;
    const spread = Number(Math.sqrt(variance).toFixed(4));
    spreads.push(spread);

    points[pt.id] = {
      irisX: Number(meanIrisX.toFixed(4)),
      irisY: Number(meanIrisY.toFixed(4)),
      headYawDeg: Number(meanYaw.toFixed(2)),
      headPitchDeg: Number(meanPitch.toFixed(2)),
      sampleCount: raw.length,
      spread,
    };
  }

  const capturedCount = Object.keys(points).length;
  const meanSpread =
    spreads.length > 0 ? Number((spreads.reduce((a, b) => a + b, 0) / spreads.length).toFixed(4)) : 1;

  const camPt = points.camera_center;
  const scrPt = points.screen_center;
  const separation =
    camPt && scrPt
      ? Math.hypot(
          (camPt.irisY - scrPt.irisY) * 1.4,
          (camPt.irisX - scrPt.irisX) * 0.9,
          (camPt.headPitchDeg - scrPt.headPitchDeg) / 16
        )
      : 0;
  const cameraVsScreenSeparable = Boolean(camPt && scrPt && separation >= 0.14);

  let quality: GazeCalibrationProfile['quality'] = 'uncalibrated';
  let warningMessage: string | null = null;

  if (capturedCount < 4 || !camPt || !scrPt) {
    quality = 'uncalibrated';
    warningMessage =
      'Calibration incomplete. Complete all 6 calibration points so camera gaze and screen gaze can be separated.';
  } else if (!lightingOk || meanSpread > 0.42) {
    quality = 'poor';
    warningMessage = 'Eye-gaze measurement unavailable or unreliable. Please adjust camera and lighting.';
  } else if (capturedCount === 6 && meanSpread <= 0.22) {
    quality = 'high';
  } else {
    quality = 'moderate';
    if (!cameraVsScreenSeparable) {
      warningMessage =
        'Camera lens and screen center sit very close vertically — camera-vs-screen confidence is reduced.';
    }
  }

  return {
    calibratedAt: new Date().toISOString(),
    quality,
    cameraVsScreenSeparable,
    cameraScreenSeparationScore: Number(separation.toFixed(3)),
    meanSpread,
    lightingOk,
    points,
    warningMessage,
  };
}

function calibrationDistance(a: EyeFeatureVector, b: CalibrationPointCentroid): number {
  return Math.hypot(
    (a.irisX - b.irisX) * 1.25,
    (a.irisY - b.irisY) * 1.45,
    (a.headYawDeg - b.headYawDeg) / 14,
    (a.headPitchDeg - b.headPitchDeg) / 12
  );
}

export function classifyGazeFrame(params: {
  features: EyeFeatureVector | null;
  faceCount: number;
  meanLuminance: number;
  calibration: GazeCalibrationProfile | null;
  timestampMs: number;
}): FrameGazeMeasurement {
  const { features, faceCount, meanLuminance, calibration, timestampMs } = params;
  const lightingQuality: FrameGazeMeasurement['lightingQuality'] =
    meanLuminance < 32 ? 'poor' : meanLuminance < 55 ? 'dim' : 'good';

  if (faceCount <= 0 || !features) {
    return {
      timestampMs,
      faceCount,
      lightingQuality,
      meanLuminance,
      category: 'unavailable',
      rawCategory: 'unavailable',
      confidence: 0,
      isBlink: false,
      isAvailable: false,
      unavailableReason: faceCount <= 0 ? 'Face not visible in frame' : 'Eye landmarks unavailable',
      headPose: null,
      features: null,
    };
  }

  const headPose: HeadPoseAngles = {
    yawDeg: features.headYawDeg,
    pitchDeg: features.headPitchDeg,
    rollDeg: features.headRollDeg,
  };

  if (lightingQuality === 'poor') {
    return {
      timestampMs,
      faceCount,
      lightingQuality,
      meanLuminance,
      category: 'unavailable',
      rawCategory: 'unavailable',
      confidence: 0.15,
      isBlink: false,
      isAvailable: false,
      unavailableReason: 'Poor lighting prevents reliable iris tracking',
      headPose,
      features,
    };
  }

  // Blink detection: eyelids nearly shut -> do not misclassify as downward gaze!
  if (features.eyeOpenness < 0.13) {
    return {
      timestampMs,
      faceCount,
      lightingQuality,
      meanLuminance,
      category: 'unavailable',
      rawCategory: 'unavailable',
      confidence: 0.25,
      isBlink: true,
      isAvailable: false,
      unavailableReason: 'Transient eye blink',
      headPose,
      features,
    };
  }

  // Off-screen / extreme head turn guard regardless of calibration
  if (
    Math.abs(features.headYawDeg) > 32 ||
    features.headPitchDeg > 28 ||
    features.headPitchDeg < -26 ||
    features.faceCenterX < 0.12 ||
    features.faceCenterX > 0.88
  ) {
    const offCat: GazeCategory =
      features.headPitchDeg > 26
        ? 'downward'
        : Math.abs(features.headYawDeg) > 34
        ? 'off_screen'
        : features.headYawDeg < -22
        ? 'leftward'
        : features.headYawDeg > 22
        ? 'rightward'
        : 'off_screen';
    return {
      timestampMs,
      faceCount,
      lightingQuality,
      meanLuminance,
      category: offCat,
      rawCategory: offCat,
      confidence: 0.84,
      isBlink: false,
      isAvailable: true,
      unavailableReason: null,
      headPose,
      features,
    };
  }

  if (calibration && calibration.quality === 'poor') {
    return {
      timestampMs,
      faceCount,
      lightingQuality,
      meanLuminance,
      category: 'unavailable',
      rawCategory: 'unavailable',
      confidence: 0.2,
      isBlink: false,
      isAvailable: false,
      unavailableReason: 'Eye-gaze measurement unavailable or unreliable. Please adjust camera and lighting.',
      headPose,
      features,
    };
  }

  if (calibration && (calibration.quality === 'high' || calibration.quality === 'moderate')) {
    const candidates: Array<{ pt: CalibrationPointId; cat: GazeCategory; dist: number }> = [];
    const ptMap: Array<[CalibrationPointId, GazeCategory]> = [
      ['camera_center', 'camera_directed'],
      ['screen_center', 'screen_directed'],
      ['left', 'leftward'],
      ['right', 'rightward'],
      ['upper', 'upward'],
      ['lower', 'downward'],
    ];

    for (const [ptId, cat] of ptMap) {
      const centroid = calibration.points[ptId];
      if (centroid) {
        candidates.push({ pt: ptId, cat, dist: calibrationDistance(features, centroid) });
      }
    }

    candidates.sort((a, b) => a.dist - b.dist);
    const best = candidates[0];
    const second = candidates[1];

    if (best) {
      if (best.dist > 1.85) {
        return {
          timestampMs,
          faceCount,
          lightingQuality,
          meanLuminance,
          category: 'off_screen',
          rawCategory: 'off_screen',
          confidence: 0.72,
          isBlink: false,
          isAvailable: true,
          unavailableReason: null,
          headPose,
          features,
        };
      }

      const margin = second ? Math.max(0, second.dist - best.dist) : 0.4;
      let conf = Math.min(0.95, Math.max(0.42, 0.78 - best.dist * 0.18 + margin * 0.25));
      if (lightingQuality === 'dim') conf *= 0.85;
      if (calibration.quality === 'moderate') conf *= 0.9;

      // Also check explicit downward shift relative to screen_center baseline (catches eyes-only downward reading!)
      const scr = calibration.points.screen_center;
      const lower = calibration.points.lower;
      let finalCat = best.cat;
      if (scr && !lower && features.irisY - scr.irisY > 0.28) {
        finalCat = 'downward';
      } else if (scr && features.irisY - scr.irisY > 0.34 && features.headPitchDeg - scr.headPitchDeg > 7) {
        finalCat = 'downward';
      }

      return {
        timestampMs,
        faceCount,
        lightingQuality,
        meanLuminance,
        category: finalCat,
        rawCategory: finalCat,
        confidence: Number(conf.toFixed(2)),
        isBlink: false,
        isAvailable: true,
        unavailableReason: null,
        headPose,
        features,
      };
    }
  }

  // Conservative uncalibrated geometric estimate (honestly marks screen vs extreme gaze, lower confidence)
  let uncalCategory: GazeCategory = 'screen_directed';
  let uncalConfidence = 0.48;
  if (features.irisY > 0.32 || features.headPitchDeg > 13) {
    uncalCategory = 'downward';
    uncalConfidence = 0.56;
  } else if (features.irisY < -0.32 || features.headPitchDeg < -13) {
    uncalCategory = 'upward';
    uncalConfidence = 0.52;
  } else if (features.irisX < -0.28 || features.headYawDeg < -14) {
    uncalCategory = 'leftward';
    uncalConfidence = 0.54;
  } else if (features.irisX > 0.28 || features.headYawDeg > 14) {
    uncalCategory = 'rightward';
    uncalConfidence = 0.54;
  } else if (Math.abs(features.irisY) < 0.12 && Math.abs(features.irisX) < 0.14 && Math.abs(features.headPitchDeg) < 6) {
    // Only mark camera_directed uncalibrated when dead-center iris & level head; otherwise screen_directed
    uncalCategory = 'screen_directed';
    uncalConfidence = 0.44;
  }

  return {
    timestampMs,
    faceCount,
    lightingQuality,
    meanLuminance,
    category: uncalCategory,
    rawCategory: uncalCategory,
    confidence: Number((lightingQuality === 'dim' ? uncalConfidence * 0.8 : uncalConfidence).toFixed(2)),
    isBlink: false,
    isAvailable: true,
    unavailableReason: null,
    headPose,
    features,
  };
}

export class VisualBehaviorTracker {
  private frames: FrameGazeMeasurement[] = [];
  private recentWindow: GazeCategory[] = [];
  private calibration: GazeCalibrationProfile | null = null;
  private lastTimestampMs = 0;

  setCalibration(profile: GazeCalibrationProfile | null) {
    this.calibration = profile;
  }

  getCalibration(): GazeCalibrationProfile | null {
    return this.calibration;
  }

  resetTurn() {
    this.frames = [];
    this.recentWindow = [];
    this.lastTimestampMs = 0;
  }

  recordFrame(measurement: FrameGazeMeasurement): FrameGazeMeasurement {
    // Temporal smoothing over last 5 non-blink frames to eliminate single-frame jitter
    let smoothedCat = measurement.category;
    if (!measurement.isBlink) {
      this.recentWindow.push(measurement.category);
      if (this.recentWindow.length > 5) this.recentWindow.shift();
      if (this.recentWindow.length >= 3) {
        const counts = new Map<GazeCategory, number>();
        for (const c of this.recentWindow) {
          counts.set(c, (counts.get(c) ?? 0) + 1);
        }
        let bestCat = measurement.category;
        let bestCount = 0;
        for (const [c, cnt] of counts.entries()) {
          if (cnt > bestCount) {
            bestCount = cnt;
            bestCat = c;
          }
        }
        if (bestCount >= 2) {
          smoothedCat = bestCat;
        }
      }
    }

    const finalFrame: FrameGazeMeasurement = {
      ...measurement,
      category: smoothedCat,
    };
    this.frames.push(finalFrame);
    this.lastTimestampMs = Math.max(this.lastTimestampMs, measurement.timestampMs);
    return finalFrame;
  }

  summarizeTurn(sampleIntervalMs = 250): VisualTurnSummary {
    const totalFrames = this.frames.length;
    const nonBlink = this.frames.filter((f) => !f.isBlink);
    const eligible = nonBlink.filter((f) => f.isAvailable && f.category !== 'unavailable');
    const unavailableFrames = nonBlink.filter((f) => !f.isAvailable || f.category === 'unavailable');

    const calQuality = this.calibration?.quality ?? 'uncalibrated';
    const cameraVsScreenSeparable = this.calibration?.cameraVsScreenSeparable ?? false;

    const validCoveragePct =
      nonBlink.length > 0 ? Math.round((eligible.length / nonBlink.length) * 100) : 0;
    const unavailableDurationMs = unavailableFrames.length * sampleIntervalMs;
    const unavailablePct =
      nonBlink.length > 0 ? Math.round((unavailableFrames.length / nonBlink.length) * 100) : 100;

    const poorLightingFrames = nonBlink.filter((f) => f.lightingQuality === 'poor').length;
    const multipleFacesFrames = nonBlink.filter((f) => f.faceCount > 1).length;

    const unreliableReason =
      calQuality === 'poor'
        ? 'Eye-gaze measurement unavailable or unreliable. Please adjust camera and lighting.'
        : poorLightingFrames > nonBlink.length * 0.45 && nonBlink.length > 0
        ? 'Eye-gaze measurement unavailable or unreliable due to poor lighting.'
        : nonBlink.length > 0 && validCoveragePct < 20
        ? 'Insufficient visual evidence — face tracking was unavailable for most of the turn.'
        : null;

    const hasSufficientEvidence = eligible.length >= 4 && validCoveragePct >= 20 && calQuality !== 'poor';

    const pct = (predicate: (f: FrameGazeMeasurement) => boolean) =>
      hasSufficientEvidence
        ? Math.round((eligible.filter(predicate).length / eligible.length) * 100)
        : null;

    const yaws = eligible.map((f) => f.headPose?.yawDeg).filter((v): v is number => typeof v === 'number');
    const pitches = eligible.map((f) => f.headPose?.pitchDeg).filter((v): v is number => typeof v === 'number');
    const rolls = eligible.map((f) => f.headPose?.rollDeg).filter((v): v is number => typeof v === 'number');

    const avg = (arr: number[]) =>
      arr.length > 0 ? Number((arr.reduce((a, b) => a + b, 0) / arr.length).toFixed(1)) : null;

    const meanConfidence =
      eligible.length > 0
        ? Number((eligible.reduce((a, b) => a + b.confidence, 0) / eligible.length).toFixed(2))
        : 0;

    // Detect honest descriptive behavior patterns across timeline (Parts 2.5 & 4)
    const patterns: VisualBehaviorPatternEvent[] = [];

    const collectEpisodes = (
      predicate: (f: FrameGazeMeasurement) => boolean,
      minFrames: number
    ): Array<{ startMs: number; endMs: number; durationMs: number; avgConf: number; category: GazeCategory }> => {
      const episodes: Array<{ startMs: number; endMs: number; durationMs: number; avgConf: number; category: GazeCategory }> = [];
      let cur: FrameGazeMeasurement[] = [];
      for (const f of nonBlink) {
        if (predicate(f)) {
          cur.push(f);
        } else if (cur.length >= minFrames) {
          const startMs = cur[0].timestampMs;
          const endMs = cur[cur.length - 1].timestampMs + sampleIntervalMs;
          episodes.push({
            startMs,
            endMs,
            durationMs: Math.max(sampleIntervalMs, endMs - startMs),
            avgConf: Number((cur.reduce((a, b) => a + b.confidence, 0) / cur.length).toFixed(2)),
            category: cur[0].category,
          });
          cur = [];
        } else {
          cur = [];
        }
      }
      if (cur.length >= minFrames) {
        const startMs = cur[0].timestampMs;
        const endMs = cur[cur.length - 1].timestampMs + sampleIntervalMs;
        episodes.push({
          startMs,
          endMs,
          durationMs: Math.max(sampleIntervalMs, endMs - startMs),
          avgConf: Number((cur.reduce((a, b) => a + b.confidence, 0) / cur.length).toFixed(2)),
          category: cur[0].category,
        });
      }
      return episodes;
    };

    // 1. Repeated downward gaze (>= 2 episodes >= 1.2s OR >= 22% downward)
    const downwardEps = collectEpisodes((f) => f.isAvailable && f.category === 'downward', 4);
    const downPct = pct((f) => f.category === 'downward') ?? 0;
    if (downwardEps.length >= 2 || (hasSufficientEvidence && downPct >= 22)) {
      const totalDownMs = downwardEps.reduce((a, e) => a + e.durationMs, 0);
      patterns.push({
        patternLabel: 'Repeated downward gaze',
        category: 'downward',
        timestampMs: downwardEps[0]?.startMs ?? nonBlink[0]?.timestampMs ?? 0,
        durationMs: totalDownMs || Math.round((downPct / 100) * eligible.length * sampleIntervalMs),
        confidence: downwardEps[0]?.avgConf ?? meanConfidence,
        note: `Downward gaze observed across ${downwardEps.length} interval(s) (${downPct}% of tracked frames). May reflect looking at desk notes or lower screen area.`,
      });
    }

    // 2. Sustained off-camera gaze (leftward / rightward / upward / off_screen >= 3.0s)
    const offCamEps = collectEpisodes(
      (f) =>
        f.isAvailable &&
        (f.category === 'leftward' || f.category === 'rightward' || f.category === 'upward' || f.category === 'off_screen'),
      Math.max(4, Math.round(3000 / sampleIntervalMs))
    );
    for (const ep of offCamEps.slice(0, 3)) {
      patterns.push({
        patternLabel: 'Sustained off-camera gaze',
        category: ep.category,
        timestampMs: ep.startMs,
        durationMs: ep.durationMs,
        confidence: ep.avgConf,
        note: `Sustained ${ep.category.replace('_', ' ')} gaze for ${(ep.durationMs / 1000).toFixed(1)}s.`,
      });
    }

    // 3. Repeated left/right gaze shifts
    let lateralSwitches = 0;
    let prevLat: 'leftward' | 'rightward' | null = null;
    for (const f of eligible) {
      if (f.category === 'leftward' || f.category === 'rightward') {
        if (prevLat && prevLat !== f.category) lateralSwitches += 1;
        prevLat = f.category;
      }
    }
    if (lateralSwitches >= 3) {
      patterns.push({
        patternLabel: 'Repeated left/right gaze shifts',
        category: 'off_screen',
        timestampMs: eligible[0]?.timestampMs ?? 0,
        durationMs: eligible.length * sampleIntervalMs,
        confidence: meanConfidence,
        note: `${lateralSwitches} alternating left/right horizontal gaze shifts recorded.`,
      });
    }

    // 4. Possible external visual attention (combined downward + lateral/off-screen with reliable calibration)
    if (
      hasSufficientEvidence &&
      (calQuality === 'high' || calQuality === 'moderate') &&
      (downwardEps.length >= 2 || downPct >= 20) &&
      (offCamEps.length >= 1 || lateralSwitches >= 3)
    ) {
      patterns.push({
        patternLabel: 'Possible external visual attention',
        category: 'off_screen',
        timestampMs: downwardEps[0]?.startMs ?? offCamEps[0]?.startMs ?? 0,
        durationMs: (downwardEps[0]?.durationMs ?? 0) + (offCamEps[0]?.durationMs ?? 0),
        confidence: Number(Math.min(0.88, meanConfidence * 0.95).toFixed(2)),
        note: 'Combined pattern of repeated downward gaze and off-camera shifts observed under reliable calibration; descriptive observation only.',
      });
    }

    // 5. Prolonged face absence
    const absenceEps = collectEpisodes(
      (f) => f.faceCount <= 0,
      Math.max(4, Math.round(3000 / sampleIntervalMs))
    );
    for (const ep of absenceEps.slice(0, 2)) {
      patterns.push({
        patternLabel: 'Prolonged face absence',
        category: 'unavailable',
        timestampMs: ep.startMs,
        durationMs: ep.durationMs,
        confidence: 0.9,
        note: `No face detected in frame for ${(ep.durationMs / 1000).toFixed(1)}s.`,
      });
    }

    // 6. Face tracking interruptions (>= 3 transitions to no face)
    let dropouts = 0;
    for (let i = 1; i < nonBlink.length; i++) {
      if (nonBlink[i - 1].faceCount > 0 && nonBlink[i].faceCount <= 0) dropouts += 1;
    }
    if (dropouts >= 3) {
      patterns.push({
        patternLabel: 'Face tracking interruption',
        category: 'unavailable',
        timestampMs: nonBlink[0]?.timestampMs ?? 0,
        durationMs: unavailableDurationMs,
        confidence: 0.85,
        note: `Face tracking dropped out ${dropouts} times during this turn.`,
      });
    }

    // 7. Multiple faces observed
    if (multipleFacesFrames >= 2) {
      const firstMulti = nonBlink.find((f) => f.faceCount > 1);
      patterns.push({
        patternLabel: 'Multiple faces observed',
        category: 'unavailable',
        timestampMs: firstMulti?.timestampMs ?? 0,
        durationMs: multipleFacesFrames * sampleIntervalMs,
        confidence: 0.9,
        note: `More than one face appeared in ${multipleFacesFrames} frame(s).`,
      });
    }

    // 8. Poor lighting / Insufficient visual evidence
    if (poorLightingFrames > nonBlink.length * 0.35 && nonBlink.length > 0) {
      patterns.push({
        patternLabel: 'Poor lighting',
        category: 'unavailable',
        timestampMs: nonBlink[0]?.timestampMs ?? 0,
        durationMs: poorLightingFrames * sampleIntervalMs,
        confidence: 0.88,
        note: 'Low scene luminance prevented continuous landmark confidence.',
      });
    } else if (!hasSufficientEvidence && nonBlink.length > 0) {
      patterns.push({
        patternLabel: 'Insufficient visual evidence',
        category: 'unavailable',
        timestampMs: nonBlink[0]?.timestampMs ?? 0,
        durationMs: unavailableDurationMs,
        confidence: 0.8,
        note: unreliableReason || 'Not enough valid calibrated frames to summarize eye-gaze behavior.',
      });
    }

    return {
      calibrationQuality: calQuality,
      cameraVsScreenSeparable,
      eligibleFrames: eligible.length,
      totalFrames: nonBlink.length,
      validCoveragePct,
      unavailableDurationMs,
      cameraDirectedPct: pct((f) => f.category === 'camera_directed'),
      screenDirectedPct: pct((f) => f.category === 'screen_directed'),
      downwardPct: pct((f) => f.category === 'downward'),
      lateralPct: pct((f) => f.category === 'leftward' || f.category === 'rightward' || f.category === 'upward'),
      offScreenPct: pct((f) => f.category === 'off_screen'),
      unavailablePct,
      avgHeadYawDeg: avg(yaws),
      avgHeadPitchDeg: avg(pitches),
      avgHeadRollDeg: avg(rolls),
      multipleFacesFrames,
      poorLightingFrames,
      meanConfidence,
      unreliableReason,
      patterns,
    };
  }
}

export function computeFrameMeanLuminance(video: HTMLVideoElement, canvas: HTMLCanvasElement): number {
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx || video.videoWidth <= 0 || video.videoHeight <= 0) return 0;
  const w = 48;
  const h = 36;
  if (canvas.width !== w) canvas.width = w;
  if (canvas.height !== h) canvas.height = h;
  ctx.drawImage(video, 0, 0, w, h);
  const data = ctx.getImageData(0, 0, w, h).data;
  let total = 0;
  const count = w * h;
  for (let i = 0; i < data.length; i += 4) {
    total += 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
  }
  return Math.round(total / count);
}

export interface FaceLandmarkerInstance {
  detectForVideo: (
    video: HTMLVideoElement,
    timestampMs: number
  ) => {
    faceLandmarks?: NormalizedLandmarkPoint[][];
    facialTransformationMatrixes?: Array<{ data?: ArrayLike<number> }>;
  };
  close?: () => void;
}

export async function createBrowserFaceLandmarker(): Promise<{
  landmarker: FaceLandmarkerInstance | null;
  error: string | null;
}> {
  try {
    const vision = await import('@mediapipe/tasks-vision');
    const wasmBases = ['/mediapipe/wasm', 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@latest/wasm'];
    let resolver: Awaited<ReturnType<typeof vision.FilesetResolver.forVisionTasks>> | null = null;

    for (const base of wasmBases) {
      try {
        resolver = await vision.FilesetResolver.forVisionTasks(base);
        break;
      } catch {
        // try next source
      }
    }

    if (!resolver) {
      return {
        landmarker: null,
        error: 'Eye-gaze measurement unavailable or unreliable. Unable to initialize vision runtime.',
      };
    }

    const modelPaths = [
      '/mediapipe/face_landmarker.task',
      'https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task',
    ];

    for (const modelAssetPath of modelPaths) {
      for (const delegate of ['GPU', 'CPU'] as const) {
        try {
          const instance = await vision.FaceLandmarker.createFromOptions(resolver, {
            baseOptions: { modelAssetPath, delegate },
            runningMode: 'VIDEO',
            numFaces: 2,
            outputFacialTransformationMatrixes: true,
            outputFaceBlendshapes: false,
            minFaceDetectionConfidence: 0.45,
            minFacePresenceConfidence: 0.45,
            minTrackingConfidence: 0.45,
          });
          return { landmarker: instance as unknown as FaceLandmarkerInstance, error: null };
        } catch {
          // try CPU fallback or next model asset
        }
      }
    }

    return {
      landmarker: null,
      error: 'Eye-gaze measurement unavailable or unreliable. Please adjust camera and lighting.',
    };
  } catch {
    return {
      landmarker: null,
      error: 'Eye-gaze measurement unavailable or unreliable. Vision module failed to load.',
    };
  }
}

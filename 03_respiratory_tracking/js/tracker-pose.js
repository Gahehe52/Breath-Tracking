// Metode B: landmark bahu dari MediaPipe Pose Landmarker.
// Landmark 11 = bahu kiri subjek, 12 = bahu kanan subjek.
// Koordinat dikembalikan ternormalisasi (0..1) terhadap ukuran frame; y=0 di atas, y=1 di bawah.
// Modul ini hanya mendeteksi. Pengubahan ke sinyal napas dilakukan di tahap lain.

import { loadMediaPipe } from "./mediapipe.js";
import { shoulderSample } from "./signal.js";

const MIN_VISIBILITY = 0.5; // di bawah ini bahu dianggap tidak terlihat

// Daftar sumber model, dicoba berurutan. Yang pertama adalah tautan resmi di dokumentasi MediaPipe.
// Opsi paling andal untuk penilaian: unduh file .task lalu taruh di repo (mis. models/pose_landmarker_lite.task)
// dan jadikan itu sumber pertama.
const MODEL_URLS = [
  "https://huggingface.co/litert-community/MediaPipe-PoseLandmarker-Lite/resolve/main/pose_landmarker_lite.task",
  "https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/latest/pose_landmarker_lite.task",
];

const LEFT_SHOULDER = 11;
const RIGHT_SHOULDER = 12;

let landmarker = null;

/** Memuat model sekali saja. Mencoba GPU dulu, lalu CPU jika gagal. */
export async function loadPose() {
  if (landmarker) return;

  const { mod, vision } = await loadMediaPipe();
  const { PoseLandmarker } = mod;

  const create = (modelUrl, delegate) =>
    PoseLandmarker.createFromOptions(vision, {
      baseOptions: { modelAssetPath: modelUrl, delegate },
      runningMode: "VIDEO",
      numPoses: 1,
    });

  let lastError = null;
  for (const url of MODEL_URLS) {
    for (const delegate of ["GPU", "CPU"]) {
      try {
        landmarker = await create(url, delegate);
        return;
      } catch (err) {
        console.warn(`Gagal memuat model (${delegate}) dari ${url}:`, err);
        lastError = err;
      }
    }
  }
  throw new Error(
    "Gagal memuat model pose dari semua sumber. Periksa koneksi internet. Detail: " +
      ((lastError && lastError.message) || "tidak diketahui")
  );
}

/**
 * Mendeteksi bahu pada satu frame video.
 * @returns {{left, right} | null}  masing-masing {x, y, visibility}; null jika tidak ada orang.
 */
export function detectShoulders(video, timestampMs) {
  if (!landmarker) return null;

  const result = landmarker.detectForVideo(video, timestampMs);
  const pose = result.landmarks && result.landmarks[0];
  if (!pose) return null;

  const pick = (i) => ({ x: pose[i].x, y: pose[i].y, visibility: pose[i].visibility ?? 0 });
  return { left: pick(LEFT_SHOULDER), right: pick(RIGHT_SHOULDER) };
}

export function closePose() {
  if (landmarker) {
    landmarker.close();
    landmarker = null;
  }
}

/**
 * Pembungkus Metode B dengan antarmuka yang sama seperti ClassicTracker, supaya main.js bisa
 * berganti metode tanpa tahu detailnya:
 *   load(), reset(), process(video, nowMs, w, h) -> {value, note}, draw(ctx, w, h)
 */
export class PoseTracker {
  constructor() {
    this.id = "pose";
    this.label = "Metode B (Pose)";
    this.last = null;
  }

  load() {
    return loadPose();
  }

  reset() {
    this.last = null;
  }

  process(video, nowMs, w, h) {
    const s = detectShoulders(video, nowMs);
    this.last = s;
    if (!bothVisible(s)) {
      return { value: null, note: "Bahu belum terdeteksi penuh. Mundur sedikit atau perbaiki cahaya." };
    }
    const sample = shoulderSample(s, w, h);
    if (!sample) return { value: null, note: "Lebar bahu tidak valid." };
    return {
      value: sample.value,
      note: `sinyal: ${sample.value.toFixed(4)} · lebar bahu: ${sample.shoulderWidthPx.toFixed(0)} px`,
    };
  }

  draw(ctx, w, h) {
    const s = this.last;
    if (!s) return;

    if (bothVisible(s)) {
      ctx.beginPath();
      ctx.moveTo(s.left.x * w, s.left.y * h);
      ctx.lineTo(s.right.x * w, s.right.y * h);
      ctx.lineWidth = 3;
      ctx.strokeStyle = "#22c55e";
      ctx.stroke();
    }
    for (const [p, color] of [[s.left, "#22c55e"], [s.right, "#3b82f6"]]) {
      ctx.beginPath();
      ctx.arc(p.x * w, p.y * h, 8, 0, 2 * Math.PI);
      ctx.fillStyle = color;
      ctx.fill();
      ctx.lineWidth = 2;
      ctx.strokeStyle = "#fff";
      ctx.stroke();
    }
  }
}

function bothVisible(s) {
  return !!s && s.left.visibility >= MIN_VISIBILITY && s.right.visibility >= MIN_VISIBILITY;
}
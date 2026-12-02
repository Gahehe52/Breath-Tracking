// Metode B: landmark bahu dari MediaPipe Pose Landmarker.
// Landmark 11 = bahu kiri subjek, 12 = bahu kanan subjek.
// Koordinat dikembalikan ternormalisasi (0..1) terhadap ukuran frame; y=0 di atas, y=1 di bawah.
// Modul ini hanya mendeteksi. Pengubahan ke sinyal napas dilakukan di tahap lain.

const MP_VERSION = "0.10.14";
const WASM_URL = `https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${MP_VERSION}/wasm`;
const BUNDLE_URL = `https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${MP_VERSION}/vision_bundle.mjs`;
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

  const { PoseLandmarker, FilesetResolver } = await import(BUNDLE_URL);
  const vision = await FilesetResolver.forVisionTasks(WASM_URL);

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
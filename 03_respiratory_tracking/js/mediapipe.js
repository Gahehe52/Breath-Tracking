// Pemuat MediaPipe Tasks Vision yang dipakai bersama oleh Metode B (pose) dan deteksi wajah Metode A.
// WASM dan bundle hanya diunduh satu kali.

const MP_VERSION = "0.10.14";
const WASM_URL = `https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${MP_VERSION}/wasm`;
const BUNDLE_URL = `https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${MP_VERSION}/vision_bundle.mjs`;

let cached = null;

/** @returns {Promise<{mod: object, vision: object}>} mod = isi bundle (PoseLandmarker, FaceDetector, ...) */
export function loadMediaPipe() {
  if (!cached) {
    cached = (async () => {
      const mod = await import(BUNDLE_URL);
      const vision = await mod.FilesetResolver.forVisionTasks(WASM_URL);
      return { mod, vision };
    })().catch((err) => {
      cached = null; // izinkan coba lagi jika gagal (mis. koneksi putus)
      throw err;
    });
  }
  return cached;
}
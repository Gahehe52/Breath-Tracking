// Akses webcam. Hanya mengurus stream kamera, tanpa logika tracking.

let stream = null;

/**
 * Meminta izin kamera lalu menghubungkan stream ke elemen <video>.
 * Melempar error dengan pesan bahasa Indonesia jika gagal.
 */
export async function startCamera(video) {
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
    throw new Error("Browser tidak mendukung akses kamera. Gunakan browser terbaru lewat HTTPS.");
  }

  try {
    stream = await navigator.mediaDevices.getUserMedia({
      video: {
        width: { ideal: 640 },
        height: { ideal: 480 },
        facingMode: "user",
      },
      audio: false,
    });
  } catch (err) {
    throw new Error(describeError(err));
  }

  video.srcObject = stream;
  await video.play();
  return { width: video.videoWidth, height: video.videoHeight };
}

/** Menghentikan semua track kamera dan melepas stream dari <video>. */
export function stopCamera(video) {
  if (stream) {
    stream.getTracks().forEach((track) => track.stop());
    stream = null;
  }
  video.srcObject = null;
}

export function isCameraActive() {
  return stream !== null;
}

function describeError(err) {
  switch (err && err.name) {
    case "NotAllowedError":
    case "SecurityError":
      return "Izin kamera ditolak. Izinkan akses kamera di pengaturan browser lalu coba lagi.";
    case "NotFoundError":
    case "OverconstrainedError":
      return "Kamera tidak ditemukan pada perangkat ini.";
    case "NotReadableError":
      return "Kamera sedang dipakai aplikasi lain. Tutup aplikasi tersebut lalu coba lagi.";
    default:
      return "Gagal mengaktifkan kamera: " + ((err && err.message) || "kesalahan tidak diketahui");
  }
}
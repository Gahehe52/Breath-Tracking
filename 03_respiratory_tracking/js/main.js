// Entry point aplikasi.
// Modul yang direncanakan (ditambah bertahap):
//   camera.js          - akses webcam (sudah ada)
//   tracker-classic.js - Metode A (optical flow pada ROI bahu)
//   tracker-pose.js    - Metode B (MediaPipe Pose, landmark 11 & 12)
//   signal.js          - preprocessing sinyal (detrend, filter, smoothing)
//   rate.js            - estimasi laju napas (peak / FFT)
//   chart.js           - grafik sinyal real-time

import { startCamera, stopCamera } from "./camera.js";

const video = document.getElementById("video");
const overlay = document.getElementById("overlay");
const placeholder = document.getElementById("placeholder");
const btnStart = document.getElementById("btn-start");
const btnStop = document.getElementById("btn-stop");
const statusEl = document.getElementById("status");

function setStatus(message, isError = false) {
  statusEl.textContent = message;
  statusEl.classList.toggle("error", isError);
}

function setRunning(running) {
  btnStart.disabled = running;
  btnStop.disabled = !running;
  placeholder.hidden = running;
}

btnStart.addEventListener("click", async () => {
  btnStart.disabled = true;
  setStatus("Meminta izin kamera...");
  try {
    const { width, height } = await startCamera(video);
    // Canvas overlay disamakan dengan resolusi video agar koordinat titik bahu nanti sejajar
    overlay.width = width;
    overlay.height = height;
    setRunning(true);
    setStatus("Kamera aktif. Pastikan kedua bahu terlihat di layar.");
  } catch (err) {
    setRunning(false);
    setStatus(err.message, true);
  }
});

btnStop.addEventListener("click", () => {
  stopCamera(video);
  overlay.getContext("2d").clearRect(0, 0, overlay.width, overlay.height);
  setRunning(false);
  setStatus("Kamera dihentikan.");
});
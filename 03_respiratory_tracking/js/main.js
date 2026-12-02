// Entry point aplikasi.
// Modul yang direncanakan (ditambah bertahap):
//   camera.js          - akses webcam (sudah ada)
//   tracker-pose.js    - Metode B (MediaPipe Pose, landmark 11 & 12) (sudah ada)
//   tracker-classic.js - Metode A (optical flow pada ROI bahu)
//   signal.js          - preprocessing sinyal (detrend, filter, smoothing)
//   rate.js            - estimasi laju napas (peak / FFT)
//   chart.js           - grafik sinyal real-time

import { startCamera, stopCamera } from "./camera.js";
import { loadPose, detectShoulders } from "./tracker-pose.js";

const MIN_VISIBILITY = 0.5; // di bawah ini bahu dianggap tidak terlihat

const video = document.getElementById("video");
const overlay = document.getElementById("overlay");
const ctx = overlay.getContext("2d");
const placeholder = document.getElementById("placeholder");
const btnStart = document.getElementById("btn-start");
const btnStop = document.getElementById("btn-stop");
const statusEl = document.getElementById("status");
const readoutEl = document.getElementById("readout");

let running = false;
let rafId = null;
let lastVideoTime = -1;

function setStatus(message, isError = false) {
  statusEl.textContent = message;
  statusEl.classList.toggle("error", isError);
}

function setRunning(value) {
  running = value;
  btnStart.disabled = value;
  btnStop.disabled = !value;
  placeholder.hidden = value;
}

function drawPoint(p, color) {
  ctx.beginPath();
  ctx.arc(p.x * overlay.width, p.y * overlay.height, 8, 0, 2 * Math.PI);
  ctx.fillStyle = color;
  ctx.fill();
  ctx.lineWidth = 2;
  ctx.strokeStyle = "#fff";
  ctx.stroke();
}

function drawShoulders(s) {
  ctx.clearRect(0, 0, overlay.width, overlay.height);
  if (!s) return;

  const bothVisible = s.left.visibility >= MIN_VISIBILITY && s.right.visibility >= MIN_VISIBILITY;
  if (bothVisible) {
    ctx.beginPath();
    ctx.moveTo(s.left.x * overlay.width, s.left.y * overlay.height);
    ctx.lineTo(s.right.x * overlay.width, s.right.y * overlay.height);
    ctx.lineWidth = 3;
    ctx.strokeStyle = "#22c55e";
    ctx.stroke();
  }
  drawPoint(s.left, "#22c55e");
  drawPoint(s.right, "#3b82f6");
}

function updateReadout(s) {
  if (!s || s.left.visibility < MIN_VISIBILITY || s.right.visibility < MIN_VISIBILITY) {
    readoutEl.textContent = "Bahu belum terdeteksi penuh. Mundur sedikit atau perbaiki cahaya.";
    return;
  }
  const meanY = (s.left.y + s.right.y) / 2;
  readoutEl.textContent =
    `y kiri: ${s.left.y.toFixed(4)} · y kanan: ${s.right.y.toFixed(4)} · y rata-rata: ${meanY.toFixed(4)}`;
}

function loop() {
  if (!running) return;

  // MediaPipe mewajibkan timestamp naik terus; proses hanya jika ada frame video baru
  if (video.currentTime !== lastVideoTime && video.readyState >= 2) {
    lastVideoTime = video.currentTime;
    const shoulders = detectShoulders(video, performance.now());
    drawShoulders(shoulders);
    updateReadout(shoulders);
  }
  rafId = requestAnimationFrame(loop);
}

btnStart.addEventListener("click", async () => {
  btnStart.disabled = true;
  try {
    setStatus("Memuat model pose (pertama kali butuh beberapa detik)...");
    await loadPose();

    setStatus("Meminta izin kamera...");
    const { width, height } = await startCamera(video);
    // Canvas overlay disamakan dengan resolusi video agar koordinat titik bahu sejajar
    overlay.width = width;
    overlay.height = height;

    lastVideoTime = -1;
    setRunning(true);
    setStatus("Metode B (Pose) aktif. Pastikan kedua bahu terlihat di layar.");
    loop();
  } catch (err) {
    setRunning(false);
    setStatus(err.message, true);
  }
});

btnStop.addEventListener("click", () => {
  setRunning(false);
  cancelAnimationFrame(rafId);
  stopCamera(video);
  ctx.clearRect(0, 0, overlay.width, overlay.height);
  readoutEl.textContent = "";
  setStatus("Kamera dihentikan.");
});
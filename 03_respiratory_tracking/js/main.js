// Entry point aplikasi.
// Modul yang direncanakan (ditambah bertahap):
//   camera.js          - akses webcam (sudah ada)
//   tracker-pose.js    - Metode B (MediaPipe Pose, landmark 11 & 12) (sudah ada)
//   signal.js          - titik -> sinyal + buffer (sudah ada)
//   preprocess.js      - resample, detrend, band-pass, Savitzky-Golay (sudah ada)
//   rate.js            - laju napas dari jarak antar-puncak (sudah ada)
//   chart.js           - grafik sinyal real-time (sudah ada)
//   tracker-classic.js - Metode A (optical flow pada ROI bahu)

import { startCamera, stopCamera } from "./camera.js";
import { loadPose, detectShoulders } from "./tracker-pose.js";
import { shoulderSample, SignalBuffer } from "./signal.js";
import { preprocess } from "./preprocess.js";
import { estimateRate } from "./rate.js";
import { SignalChart } from "./chart.js";

const MIN_VISIBILITY = 0.5; // di bawah ini bahu dianggap tidak terlihat
const WINDOW_SECONDS = 30; // lebar jendela grafik & jendela analisis
const ANALYSIS_INTERVAL_MS = 1000; // laju napas diperbarui tiap 1 detik

const video = document.getElementById("video");
const overlay = document.getElementById("overlay");
const ctx = overlay.getContext("2d");
const placeholder = document.getElementById("placeholder");
const btnStart = document.getElementById("btn-start");
const btnStop = document.getElementById("btn-stop");
const statusEl = document.getElementById("status");
const readoutEl = document.getElementById("readout");

const rateValueEl = document.getElementById("rate-value");
const rateNoteEl = document.getElementById("rate-note");

const buffer = new SignalBuffer(60);
const chart = new SignalChart(document.getElementById("chart"), WINDOW_SECONDS);
const chartFiltered = new SignalChart(document.getElementById("chart-filtered"), WINDOW_SECONDS, "#16a34a");

let running = false;
let rafId = null;
let lastVideoTime = -1;
let startTime = 0;
let lastAnalysis = 0;
let filtered = []; // {t, value} hasil preprocessing, diperbarui tiap analisis
let peaks = [];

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

function bothVisible(s) {
  return !!s && s.left.visibility >= MIN_VISIBILITY && s.right.visibility >= MIN_VISIBILITY;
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

  if (bothVisible(s)) {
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

function resetRate(note) {
  filtered = [];
  peaks = [];
  rateValueEl.textContent = "--";
  rateNoteEl.textContent = note;
}

function analyze() {
  const processed = preprocess(buffer.recent(WINDOW_SECONDS));
  if (!processed) {
    resetRate("Mengumpulkan data... (bahu harus terlihat terus)");
    return;
  }
  filtered = processed.times.map((t, i) => ({ t, value: processed.smoothed[i] }));

  const result = estimateRate(processed.smoothed, processed.times, processed.fs);
  peaks = result.peaks;
  if (result.bpm === null) {
    rateValueEl.textContent = "--";
    rateNoteEl.textContent = result.reason;
  } else {
    rateValueEl.textContent = result.bpm.toFixed(1);
    rateNoteEl.textContent = result.reason || `Dihitung dari ${result.peaks.length} puncak napas dalam ${WINDOW_SECONDS} detik terakhir.`;
  }
}

function loop() {
  if (!running) return;

  // MediaPipe mewajibkan timestamp naik terus; proses hanya jika ada frame video baru
  if (video.currentTime !== lastVideoTime && video.readyState >= 2) {
    lastVideoTime = video.currentTime;
    const now = performance.now();
    const shoulders = detectShoulders(video, now);
    drawShoulders(shoulders);

    if (bothVisible(shoulders)) {
      const sample = shoulderSample(shoulders, overlay.width, overlay.height);
      if (sample) {
        buffer.push((now - startTime) / 1000, sample.value);
        readoutEl.textContent =
          `sinyal: ${sample.value.toFixed(4)} · lebar bahu: ${sample.shoulderWidthPx.toFixed(0)} px`;
      }
    } else {
      readoutEl.textContent = "Bahu belum terdeteksi penuh. Mundur sedikit atau perbaiki cahaya.";
    }
    if (now - lastAnalysis >= ANALYSIS_INTERVAL_MS) {
      lastAnalysis = now;
      analyze();
    }
    chart.draw(buffer.recent(WINDOW_SECONDS));
    chartFiltered.draw(filtered, peaks);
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

    buffer.clear();
    resetRate("Mengumpulkan data...");
    lastVideoTime = -1;
    startTime = performance.now();
    lastAnalysis = startTime;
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
  chart.clear();
  chartFiltered.clear();
  resetRate("Mulai kamera untuk mengukur.");
  setStatus("Kamera dihentikan.");
});

chart.draw([]);
chartFiltered.draw([]);
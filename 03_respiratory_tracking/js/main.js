// Entry point aplikasi.
// Modul:
//   camera.js          - akses webcam
//   mediapipe.js       - pemuat MediaPipe bersama
//   tracker-pose.js    - Metode B (MediaPipe Pose, landmark 11 & 12)
//   tracker-classic.js - Metode A (Lucas-Kanade pada ROI bahu dari kotak wajah), memakai lk.js
//   signal.js          - titik -> sinyal + buffer
//   preprocess.js      - resample, detrend, band-pass, Savitzky-Golay
//   rate.js            - laju napas dari jarak antar-puncak
//   chart.js           - grafik sinyal real-time
//
// Setiap tracker punya antarmuka sama: load(), reset(), process(video, nowMs, w, h) -> {value, note}, draw(ctx, w, h)

import { startCamera, stopCamera } from "./camera.js";
import { PoseTracker } from "./tracker-pose.js";
import { ClassicTracker } from "./tracker-classic.js";
import { SignalBuffer } from "./signal.js";
import { preprocess } from "./preprocess.js";
import { estimateRate } from "./rate.js";
import { SignalChart } from "./chart.js";

const WINDOW_SECONDS = 30; // lebar jendela grafik & jendela analisis
const ANALYSIS_INTERVAL_MS = 1000; // laju napas diperbarui tiap 1 detik

const video = document.getElementById("video");
const overlay = document.getElementById("overlay");
const ctx = overlay.getContext("2d");
const placeholder = document.getElementById("placeholder");
const btnStart = document.getElementById("btn-start");
const btnStop = document.getElementById("btn-stop");
const btnRecal = document.getElementById("btn-recalibrate");
const statusEl = document.getElementById("status");
const readoutEl = document.getElementById("readout");
const rateValueEl = document.getElementById("rate-value");
const rateNoteEl = document.getElementById("rate-note");
const methodInputs = document.querySelectorAll('input[name="method"]');

const trackers = { classic: new ClassicTracker(), pose: new PoseTracker() };
const buffer = new SignalBuffer(60);
const chart = new SignalChart(document.getElementById("chart"), WINDOW_SECONDS);
const chartFiltered = new SignalChart(document.getElementById("chart-filtered"), WINDOW_SECONDS, "#16a34a");

let current = trackers[document.querySelector('input[name="method"]:checked').value];
let running = false;
let switching = false; // true selama model metode baru dimuat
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
  btnRecal.disabled = !value;
  placeholder.hidden = value;
}

function resetRate(note) {
  filtered = [];
  peaks = [];
  rateValueEl.textContent = "--";
  rateNoteEl.textContent = note;
}

/** Bersihkan semua data pengukuran (dipakai saat mulai, ganti metode, dan kalibrasi ulang). */
function resetMeasurement(note = "Mengumpulkan data...") {
  current.reset();
  buffer.clear();
  resetRate(note);
  readoutEl.textContent = "";
  lastVideoTime = -1;
  startTime = performance.now();
  lastAnalysis = startTime;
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
    rateNoteEl.textContent =
      result.reason || `Dihitung dari ${result.peaks.length} puncak napas dalam ${WINDOW_SECONDS} detik terakhir.`;
  }
}

function loop() {
  if (!running) return;

  // MediaPipe mewajibkan timestamp naik terus; proses hanya jika ada frame video baru
  if (!switching && video.currentTime !== lastVideoTime && video.readyState >= 2) {
    lastVideoTime = video.currentTime;
    const now = performance.now();

    const { value, note } = current.process(video, now, overlay.width, overlay.height);
    ctx.clearRect(0, 0, overlay.width, overlay.height);
    current.draw(ctx, overlay.width, overlay.height);
    readoutEl.textContent = note;
    if (value !== null) buffer.push((now - startTime) / 1000, value);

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
    setStatus(`Memuat model untuk ${current.label} (pertama kali butuh beberapa detik)...`);
    await current.load();

    setStatus("Meminta izin kamera...");
    const { width, height } = await startCamera(video);
    // Canvas overlay disamakan dengan resolusi video agar koordinat sejajar
    overlay.width = width;
    overlay.height = height;

    resetMeasurement();
    setRunning(true);
    setStatus(`${current.label} aktif. Pastikan kedua bahu terlihat di layar.`);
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

btnRecal.addEventListener("click", () => {
  resetMeasurement();
  setStatus(`${current.label}: kalibrasi ulang. Duduk tegak dan diam.`);
});

for (const input of methodInputs) {
  input.addEventListener("change", async () => {
    const next = trackers[input.value];
    if (next === current) return;

    current = next;
    if (!running) {
      setStatus(`${current.label} dipilih. Klik "Mulai Kamera".`);
      return;
    }

    // Ganti metode saat kamera berjalan: muat model jika perlu, lalu mulai ukur dari nol
    switching = true;
    setStatus(`Beralih ke ${current.label}...`);
    try {
      await current.load();
      resetMeasurement();
      setStatus(`${current.label} aktif.`);
    } catch (err) {
      setStatus(err.message, true);
    } finally {
      switching = false;
    }
  });
}

chart.draw([]);
chartFiltered.draw([]);
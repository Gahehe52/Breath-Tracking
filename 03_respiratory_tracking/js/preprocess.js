// Preprocessing sinyal napas.
// Urutan (sesuai rancangan): resample -> detrend -> band-pass 0,1-0,7 Hz -> Savitzky-Golay.
// Semua tahap dikembalikan agar bisa dibandingkan (sebelum vs sesudah) untuk README.

export const PARAMS = {
  fs: 10, // Hz, frekuensi sampling seragam setelah resample
  lowCutHz: 0.1, // batas bawah band-pass (6 napas/menit)
  highCutHz: 0.7, // batas atas band-pass (42 napas/menit)
  sgWindow: 9, // jendela Savitzky-Golay (sampel, harus ganjil) = 0,9 dtk pada 10 Hz
  sgOrder: 2, // orde polinomial Savitzky-Golay
  maxGapSec: 1.5, // jeda lebih lama dari ini dianggap pelacakan terputus; jeda ditahan datar (dianggap tidak bernapas)
  padSec: 5, // panjang padding refleksi untuk filter dua arah (mengurangi efek tepi)
};

/**
 * @param {{t:number, value:number}[]} samples sampel mentah (t detik, tidak seragam); boleh diawali satu sampel jangkar sebelum tStart
 * @param {number} tStart awal jendela analisis (detik)
 * @param {number} tEnd akhir jendela analisis = "sekarang" (detik), bukan waktu sampel terakhir
 * @returns {null | {fs, times, resampled, detrended, bandpassed, smoothed, lostSec}}
 *          lostSec = berapa detik sejak sampel nyata terakhir (pelacakan terputus jika besar)
 */
export function preprocess(samples, tStart, tEnd, params = PARAMS) {
  if (!samples.length) return null;

  const filled = bridgeGaps(samples, tEnd, params.maxGapSec);
  const t0 = Math.max(tStart, filled[0].t);
  if (tEnd - t0 < (params.sgWindow + 2) / params.fs) return null;

  const { times, values } = resample(filled, params.fs, t0, tEnd);
  const detrended = detrend(values);
  const bandpassed = bandpass(detrended, params.fs, params.lowCutHz, params.highCutHz, params.padSec);
  const smoothed = savitzkyGolay(bandpassed, params.sgWindow, params.sgOrder);

  return {
    fs: params.fs,
    times,
    resampled: values,
    detrended,
    bandpassed,
    smoothed,
    lostSec: tEnd - samples[samples.length - 1].t,
  };
}

/**
 * Pelacakan boleh terputus; pengukuran TIDAK ikut berhenti. Setiap jeda lebih dari maxGap:
 *  - ditahan datar di nilai terakhir (tidak ada gerakan = tidak ada napas), dan
 *  - sampel setelah jeda digeser agar sambung tanpa lompatan (posisi baru bukan "napas", jadi tidak boleh jadi puncak palsu).
 * Jeda di ujung (sampai tEnd) juga ditahan datar.
 */
function bridgeGaps(samples, tEnd, maxGap) {
  const out = [{ t: samples[0].t, value: samples[0].value }];
  let offset = 0;
  for (let i = 1; i < samples.length; i++) {
    const prev = out[out.length - 1];
    const cur = samples[i];
    if (cur.t - samples[i - 1].t > maxGap) {
      out.push({ t: cur.t - 0.001, value: prev.value }); // tahan datar sampai tepat sebelum data kembali
      offset = prev.value - cur.value; // sambungkan tanpa lompatan
    }
    out.push({ t: cur.t, value: cur.value + offset });
  }
  const last = out[out.length - 1];
  if (tEnd > last.t && (tEnd - last.t > maxGap || out.length === 1)) out.push({ t: tEnd, value: last.value });
  return out;
}

/** Interpolasi linear ke grid waktu seragam dari t0 sampai tEnd (nilai di luar sampel ditahan di ujung). */
export function resample(samples, fs, t0 = samples[0].t, tEnd = samples[samples.length - 1].t) {
  const n = Math.floor((tEnd - t0) * fs) + 1;
  const times = new Array(n);
  const values = new Array(n);
  let j = 0;
  for (let i = 0; i < n; i++) {
    const t = t0 + i / fs;
    while (j < samples.length - 2 && samples[j + 1].t < t) j++;
    const a = samples[j];
    const b = samples[j + 1];
    const span = b.t - a.t;
    const w = span > 0 ? Math.min(Math.max((t - a.t) / span, 0), 1) : 0;
    times[i] = t;
    values[i] = a.value + w * (b.value - a.value);
  }
  return { times, values };
}

/** Detrend linear: hapus garis lurus terbaik (drift pelan akibat badan bergeser) sekaligus rata-rata. */
export function detrend(values) {
  const n = values.length;
  let sx = 0, sy = 0, sxx = 0, sxy = 0;
  for (let i = 0; i < n; i++) {
    sx += i;
    sy += values[i];
    sxx += i * i;
    sxy += i * values[i];
  }
  const denom = n * sxx - sx * sx;
  const slope = denom === 0 ? 0 : (n * sxy - sx * sy) / denom;
  const intercept = (sy - slope * sx) / n;
  return values.map((v, i) => v - (intercept + slope * i));
}

// --- Band-pass: high-pass + low-pass Butterworth orde 2 (biquad), dijalankan maju lalu mundur ---

function biquad(type, fc, fs) {
  const w0 = (2 * Math.PI * fc) / fs;
  const cos = Math.cos(w0);
  const alpha = Math.sin(w0) / (2 * Math.SQRT1_2); // Q = 1/sqrt(2) -> Butterworth
  const a0 = 1 + alpha;
  let b0, b1, b2;
  if (type === "low") {
    b0 = (1 - cos) / 2; b1 = 1 - cos; b2 = (1 - cos) / 2;
  } else {
    b0 = (1 + cos) / 2; b1 = -(1 + cos); b2 = (1 + cos) / 2;
  }
  return { b0: b0 / a0, b1: b1 / a0, b2: b2 / a0, a1: (-2 * cos) / a0, a2: (1 - alpha) / a0 };
}

function runBiquad(x, c) {
  const y = new Array(x.length);
  let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
  for (let i = 0; i < x.length; i++) {
    const out = c.b0 * x[i] + c.b1 * x1 + c.b2 * x2 - c.a1 * y1 - c.a2 * y2;
    y[i] = out;
    x2 = x1; x1 = x[i];
    y2 = y1; y1 = out;
  }
  return y;
}

/** Filter dua arah (zero-phase) supaya puncak tidak bergeser waktunya. Padding "odd reflection" meredam transien di tepi. */
function filtfilt(x, coeffs, padSamples) {
  const n = x.length;
  const pad = Math.min(padSamples, n - 1);
  const head = [], tail = [];
  for (let i = pad; i >= 1; i--) head.push(2 * x[0] - x[i]);
  for (let i = 1; i <= pad; i++) tail.push(2 * x[n - 1] - x[n - 1 - i]);
  let y = head.concat(x, tail);
  for (const c of coeffs) y = runBiquad(y, c);
  y.reverse();
  for (const c of coeffs) y = runBiquad(y, c);
  y.reverse();
  return y.slice(pad, pad + n);
}

export function bandpass(x, fs, lowHz, highHz, padSec) {
  const coeffs = [biquad("high", lowHz, fs), biquad("low", highHz, fs)];
  return filtfilt(x, coeffs, Math.round(padSec * fs));
}

// --- Savitzky-Golay: regresi polinomial lokal, menghaluskan tanpa meratakan puncak ---

const sgCache = new Map();

function sgCoefficients(window, order) {
  const key = `${window}:${order}`;
  if (sgCache.has(key)) return sgCache.get(key);

  const h = (window - 1) / 2;
  const m = order + 1;
  // Baris pertama dari (A^T A)^-1 A^T, dengan A[i][j] = (i - h)^j
  const A = [];
  for (let i = -h; i <= h; i++) A.push(Array.from({ length: m }, (_, j) => Math.pow(i, j)));
  const AtA = Array.from({ length: m }, (_, r) =>
    Array.from({ length: m }, (_, c) => A.reduce((s, row) => s + row[r] * row[c], 0))
  );
  const inv = invert(AtA);
  const coeffs = A.map((row) => row.reduce((s, v, j) => s + inv[0][j] * v, 0));
  sgCache.set(key, coeffs);
  return coeffs;
}

function invert(M) {
  const n = M.length;
  const a = M.map((row, i) => row.concat(Array.from({ length: n }, (_, j) => (i === j ? 1 : 0))));
  for (let col = 0; col < n; col++) {
    let piv = col;
    for (let r = col + 1; r < n; r++) if (Math.abs(a[r][col]) > Math.abs(a[piv][col])) piv = r;
    [a[col], a[piv]] = [a[piv], a[col]];
    const d = a[col][col];
    for (let c = 0; c < 2 * n; c++) a[col][c] /= d;
    for (let r = 0; r < n; r++) {
      if (r === col) continue;
      const f = a[r][col];
      for (let c = 0; c < 2 * n; c++) a[r][c] -= f * a[col][c];
    }
  }
  return a.map((row) => row.slice(n));
}

export function savitzkyGolay(x, window, order) {
  const n = x.length;
  const h = (window - 1) / 2;
  const coeffs = sgCoefficients(window, order);
  const at = (i) => x[i < 0 ? -i : i >= n ? 2 * (n - 1) - i : i]; // refleksi genap di tepi
  const y = new Array(n);
  for (let i = 0; i < n; i++) {
    let s = 0;
    for (let k = -h; k <= h; k++) s += coeffs[k + h] * at(i + k);
    y[i] = s;
  }
  return y;
}
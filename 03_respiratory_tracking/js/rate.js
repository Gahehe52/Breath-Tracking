// Estimasi laju napas (napas/menit) dari sinyal yang sudah dipreprocess, lewat jarak antar-puncak.

export const RATE_PARAMS = {
  minSeconds: 15, // data minimum sebelum angka ditampilkan
  minPeaks: 3, // minimal puncak (=2 interval) agar median interval bermakna
  minPeakDistanceSec: 1.4, // batas atas laju = 60/1,4 ~ 43 napas/menit (selaras dengan band-pass 0,7 Hz)
  minPeakStd: 0.3, // puncak harus lebih tinggi dari 0,3 x simpangan baku sinyal (menolak riak kecil)
  minSignalStd: 0.002, // simpangan baku minimum (satuan lebar bahu); di bawah ini dianggap tidak ada napas. PERLU DI-TUNING dengan uji nyata
  edgeTrimSec: 1, // puncak di 1 detik pertama/terakhir diabaikan (efek tepi filter)
  unstableCv: 0.35, // koefisien variasi interval di atas ini = ritme tidak stabil
};

/**
 * @param {number[]} signal sinyal terfilter (rata-rata ~0)
 * @param {number[]} times  waktu tiap sampel (detik)
 * @param {number} fs
 * @returns {{bpm:number|null, peaks:{t:number,value:number}[], reason:string, stable:boolean}}
 */
export function estimateRate(signal, times, fs, params = RATE_PARAMS) {
  const duration = times[times.length - 1] - times[0];
  if (duration < params.minSeconds) {
    return fail(`Mengumpulkan data... (${Math.floor(duration)}/${params.minSeconds} dtk)`);
  }

  const std = stdDev(signal);
  if (std < params.minSignalStd) {
    return fail("Gerakan napas tidak terdeteksi. Pastikan bahu terlihat dan tubuh diam.");
  }

  const peaks = findPeaks(signal, times, fs, params, std);
  if (peaks.length < params.minPeaks) {
    return { ...fail("Puncak napas belum cukup. Coba bernapas sedikit lebih dalam."), peaks };
  }

  const intervals = [];
  for (let i = 1; i < peaks.length; i++) intervals.push(peaks[i].t - peaks[i - 1].t);
  const med = median(intervals);
  const cv = stdDev(intervals) / mean(intervals);

  return {
    bpm: 60 / med,
    peaks,
    reason: cv > params.unstableCv ? "Ritme napas tidak stabil, angka kurang andal." : "",
    stable: cv <= params.unstableCv,
  };
}

function fail(reason) {
  return { bpm: null, peaks: [], reason, stable: false };
}

/** Maksimum lokal di atas ambang, dengan jarak minimum antar-puncak (puncak lebih tinggi menang). */
export function findPeaks(signal, times, fs, params, std = stdDev(signal)) {
  const n = signal.length;
  const trim = Math.round(params.edgeTrimSec * fs);
  const minDist = Math.round(params.minPeakDistanceSec * fs);
  const threshold = params.minPeakStd * std;

  const candidates = [];
  for (let i = Math.max(1, trim); i < n - 1 - trim; i++) {
    if (signal[i] > signal[i - 1] && signal[i] >= signal[i + 1] && signal[i] > threshold) candidates.push(i);
  }

  candidates.sort((a, b) => signal[b] - signal[a]);
  const accepted = [];
  for (const i of candidates) {
    if (accepted.every((j) => Math.abs(i - j) >= minDist)) accepted.push(i);
  }
  accepted.sort((a, b) => a - b);
  return accepted.map((i) => ({ t: times[i], value: signal[i] }));
}

const mean = (a) => a.reduce((s, v) => s + v, 0) / a.length;
const stdDev = (a) => {
  const m = mean(a);
  return Math.sqrt(a.reduce((s, v) => s + (v - m) ** 2, 0) / a.length);
};
const median = (a) => {
  const s = [...a].sort((x, y) => x - y);
  const mid = s.length >> 1;
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
};
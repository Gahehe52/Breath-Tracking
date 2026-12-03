// Estimasi laju napas (napas/menit) dari sinyal yang sudah dipreprocess, lewat jarak antar-puncak.
//  - estimateRate(): satu jendela -> bpm dari median interval puncak (tanpa ingatan antar-analisis)
//  - RateTracker   : menjaga angka tampilan antar-analisis; jika puncak berhenti datang, angka turun bertahap sampai 0

import { bandConcentration } from "./spectrum.js";

export const RATE_PARAMS = {
  lowHz: 0.1, // band napas untuk uji periodisitas (sama dengan band-pass)
  highHz: 0.7,
  minConcentration: 0.4, // energi spektrum harus menumpuk di satu frekuensi; di bawah ini = getaran acak, bukan napas. Bisa diatur di panel Pengaturan deteksi
  minSeconds: 15, // data minimum sebelum angka ditampilkan
  minPeaks: 3, // minimal puncak (=2 interval) agar median interval bermakna
  minPeakDistanceSec: 1.4, // batas atas laju = 60/1,4 ~ 43 napas/menit (selaras dengan band-pass 0,7 Hz)
  minPeakStd: 0.3, // puncak harus lebih tinggi dari 0,3 x simpangan baku sinyal (menolak riak kecil)
  minSignalStd: 0.0003, // simpangan baku minimum (satuan lebar bahu); di bawah ini sinyal dianggap datar. Bisa diatur di panel Pengaturan deteksi
  edgeTrimSec: 1, // puncak di 1 detik pertama/terakhir diabaikan (efek tepi filter)
  unstableCv: 0.45, // ketidakteraturan interval puncak di atas ini = acak -> dianggap bukan napas. Bisa diatur di panel Pengaturan deteksi
  stallFactor: 1.5, // napas dianggap tertunda jika puncak berikutnya lewat dari 1,5 x interval normal
  zeroAfterSec: 15, // setelah tertunda, angka turun linear ke 0 dalam sekian detik
};

/**
 * Urutan gerbang: data cukup? -> ada gerakan (amplitudo)? -> gerakannya berpola napas (periodisitas)? -> cukup puncak?
 * @param {{smoothed:number[], detrended:number[], times:number[], fs:number}} processed keluaran preprocess()
 * @returns {{bpm:number|null, peaks:{t:number,value:number}[], reason:string, stable:boolean,
 *            std:number, concentration:number, cv:number, fftBpm:number,
 *            state:"collecting"|"flat"|"noise"|"few"|"ok"}}
 */
export function estimateRate(processed, params = RATE_PARAMS) {
  const { smoothed: signal, times, fs } = processed;
  const duration = times[times.length - 1] - times[0];
  if (duration < params.minSeconds) {
    return fail("collecting", `Mengumpulkan data... (${Math.floor(duration)}/${params.minSeconds} dtk)`);
  }

  const std = stdDev(signal);
  const { concentration, peakHz } = bandConcentration(processed.detrended, fs, params.lowHz, params.highHz);
  // Puncak kandidat selalu dihitung dan dikembalikan, walau akhirnya ditolak, agar bisa digambar dan dilihat
  const peaks = std > 0 ? findPeaks(signal, times, fs, params, std) : [];

  const intervals = [];
  for (let i = 1; i < peaks.length; i++) intervals.push(peaks[i].t - peaks[i - 1].t);
  const med = intervals.length ? median(intervals) : 0;
  // Keteraturan diukur dengan MAD (tahan pencilan): satu interval panjang akibat jeda pelacakan tidak boleh
  // membuat napas yang sebenarnya teratur dianggap acak. Dikali 1,4826 agar setara simpangan baku.
  const cv = intervals.length ? (1.4826 * median(intervals.map((v) => Math.abs(v - med)))) / med : 0;

  const diag = { peaks, std, concentration, cv, fftBpm: peakHz * 60 };

  if (std < params.minSignalStd) {
    return { ...fail("flat", "Tidak ada gerakan napas terdeteksi (sinyal datar)."), ...diag };
  }
  if (concentration < params.minConcentration) {
    return { ...fail("noise", "Gerakan tidak berpola napas (getaran atau gerak badan), dianggap tidak bernapas."), ...diag };
  }
  if (peaks.length < params.minPeaks) {
    return { ...fail("few", "Puncak napas belum cukup. Coba bernapas sedikit lebih dalam."), ...diag };
  }
  // Puncak dari getaran acak jaraknya tidak teratur; napas sungguhan teratur. Interval terlalu acak = bukan napas.
  if (cv > params.unstableCv) {
    return { ...fail("noise", "Interval puncak tidak teratur (getaran atau gerak badan), dianggap tidak bernapas."), ...diag };
  }

  return { bpm: 60 / med, reason: "", stable: true, ...diag, state: "ok" };
}

function fail(state, reason) {
  return { bpm: null, peaks: [], reason, stable: false, std: 0, concentration: 0, cv: 0, fftBpm: 0, state };
}

/**
 * Menjaga angka laju antar-analisis. Prinsip: angka hanya boleh bertahan selama napas masih "datang tepat waktu".
 * Jika puncak berikutnya terlambat dari 1,5 x interval normal, angka diturunkan linear hingga 0 dalam zeroAfterSec.
 * Begitu puncak baru muncul, angka kembali normal sendiri (tidak ada status yang macet).
 */
export class RateTracker {
  constructor(params = RATE_PARAMS) {
    this.p = params;
    this.reset();
  }

  reset() {
    this.base = null; // bpm terakhir yang dihitung dari puncak
    this.interval = 0; // detik per napas pada base
    this.lastPeakT = 0; // waktu puncak terakhir yang terdeteksi
  }

  /**
   * @param result keluaran estimateRate
   * @param {number} tEnd waktu sampel terakhir pada jendela analisis (detik)
   * @returns {{bpm:number|null, note:string}} bpm null = belum ada angka yang bisa ditampilkan
   */
  update(result, tEnd) {
    if (result.state === "collecting") {
      this.reset();
      return { bpm: null, note: result.reason };
    }

    if (result.state === "ok") {
      this.base = result.bpm;
      this.interval = 60 / result.bpm;
      this.lastPeakT = result.peaks[result.peaks.length - 1].t;
    }

    if (this.base === null) {
      // Belum pernah ada napas terukur. Sinyal datar atau hanya getaran = memang tidak ada napas -> 0, bukan macet di pesan.
      if (result.state === "flat" || result.state === "noise") return { bpm: 0, note: result.reason };
      return { bpm: null, note: result.reason };
    }

    // Puncak baru hanya bisa dikenali setelah edgeTrimSec detik, jadi tenggat itu ikut diberi kelonggaran
    const stalled = tEnd - this.lastPeakT - this.p.edgeTrimSec - this.p.stallFactor * this.interval;
    if (stalled <= 0) return { bpm: this.base, note: result.state === "ok" ? result.reason : "" };

    const factor = Math.max(0, 1 - stalled / this.p.zeroAfterSec);
    return {
      bpm: this.base * factor,
      note: factor > 0 ? "Napas melambat atau berhenti, angka turun bertahap." : "Tidak ada napas terdeteksi.",
    };
  }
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
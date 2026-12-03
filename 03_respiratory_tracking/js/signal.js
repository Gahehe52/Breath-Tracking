// Titik bahu -> satu angka per frame -> buffer berbasis waktu.
// Preprocessing ada di preprocess.js, estimasi laju napas di rate.js.

/**
 * Mengubah posisi kedua bahu menjadi satu nilai sinyal napas untuk satu frame.
 *
 * Langkah:
 *  1. y rata-rata bahu kiri & kanan (dalam piksel; y piksel makin besar ke bawah).
 *  2. Dibagi lebar bahu (jarak kiri-kanan, dalam piksel) agar tidak bergantung jarak ke kamera.
 *  3. Dikali -1 supaya bahu naik (tarik napas) = nilai naik.
 *
 * Koordinat MediaPipe ternormalisasi per sumbu (x dibagi lebar frame, y dibagi tinggi frame),
 * jadi harus dikembalikan ke piksel dulu sebelum menghitung jarak, kalau tidak rasio aspek ikut mengubah hasil.
 *
 * @returns {number|null} null jika lebar bahu tidak valid
 */
export function shoulderSample(shoulders, frameWidth, frameHeight) {
  const dx = (shoulders.right.x - shoulders.left.x) * frameWidth;
  const dy = (shoulders.right.y - shoulders.left.y) * frameHeight;
  const shoulderWidthPx = Math.hypot(dx, dy);
  if (shoulderWidthPx < 1) return null;

  const meanYPx = ((shoulders.left.y + shoulders.right.y) / 2) * frameHeight;
  return { value: -meanYPx / shoulderWidthPx, shoulderWidthPx };
}

/** Buffer sampel (waktu dalam detik, nilai). Sampel yang lebih tua dari maxSeconds dibuang. */
export class SignalBuffer {
  constructor(maxSeconds = 60) {
    this.maxSeconds = maxSeconds;
    this.samples = [];
  }

  push(t, value) {
    this.samples.push({ t, value });
    const oldest = t - this.maxSeconds;
    while (this.samples.length && this.samples[0].t < oldest) {
      this.samples.shift();
    }
  }

  /** Sampel dalam `seconds` detik terakhir, dihitung dari sampel terakhir (untuk menggambar grafik). */
  recent(seconds) {
    if (!this.samples.length) return [];
    const from = this.samples[this.samples.length - 1].t - seconds;
    return this.samples.filter((s) => s.t >= from);
  }

  /**
   * Sampel pada jendela [tNow - seconds, tNow] dihitung dari waktu SEKARANG (bukan dari sampel terakhir),
   * ditambah satu sampel jangkar tepat sebelum jendela agar nilai awal jendela diketahui.
   * Jika pelacakan sudah lama terputus, hasilnya hanya jangkar itu.
   */
  window(tNow, seconds) {
    const n = this.samples.length;
    if (!n) return [];
    const from = tNow - seconds;
    let i = this.samples.findIndex((s) => s.t >= from);
    if (i === -1) i = n;
    return this.samples.slice(Math.max(0, i - 1));
  }

  get length() {
    return this.samples.length;
  }

  clear() {
    this.samples = [];
  }
}
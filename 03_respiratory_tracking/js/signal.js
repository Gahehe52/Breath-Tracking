// Titik bahu -> satu angka per frame -> buffer berbasis waktu.
// Preprocessing (detrend, filter, smoothing) akan ditambahkan di berkas ini pada tahap berikutnya.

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

  /** Sampel dalam `seconds` detik terakhir. */
  recent(seconds) {
    if (!this.samples.length) return [];
    const from = this.samples[this.samples.length - 1].t - seconds;
    return this.samples.filter((s) => s.t >= from);
  }

  clear() {
    this.samples = [];
  }
}
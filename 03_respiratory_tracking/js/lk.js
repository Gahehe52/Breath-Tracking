// Lucas-Kanade (model translasi global) pada satu patch ROI, ditulis sendiri tanpa OpenCV.
// Asumsi: seluruh isi ROI bergeser (u, v) piksel antara dua frame berurutan.
//   Ix*u + Iy*v = -It  ->  diselesaikan dengan kuadrat terkecil atas semua piksel ROI:
//   [ΣIx²   ΣIxIy] [u]     [ΣIxIt]
//   [ΣIxIy  ΣIy² ] [v] = - [ΣIyIt]

/** RGBA (ImageData.data) -> grayscale Float32 (0..255). */
export function toGray(rgba, w, h) {
  const g = new Float32Array(w * h);
  for (let i = 0, p = 0; i < g.length; i++, p += 4) {
    g[i] = 0.299 * rgba[p] + 0.587 * rgba[p + 1] + 0.114 * rgba[p + 2];
  }
  return g;
}

/**
 * Preprocessing sebelum tracking: kurangi rata-rata (kebal terhadap perubahan kecerahan global)
 * lalu blur box 3x3 ringan (menekan noise sensor sebelum diturunkan jadi gradien).
 */
export function prepare(gray, w, h) {
  let mean = 0;
  for (let i = 0; i < gray.length; i++) mean += gray[i];
  mean /= gray.length;

  const out = new Float32Array(w * h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let s = 0, c = 0;
      for (let dy = -1; dy <= 1; dy++) {
        const yy = y + dy;
        if (yy < 0 || yy >= h) continue;
        for (let dx = -1; dx <= 1; dx++) {
          const xx = x + dx;
          if (xx < 0 || xx >= w) continue;
          s += gray[yy * w + xx];
          c++;
        }
      }
      out[y * w + x] = s / c - mean;
    }
  }
  return out;
}

/**
 * @param {Float32Array} prev frame sebelumnya (sudah lewat prepare)
 * @param {Float32Array} cur  frame sekarang (sudah lewat prepare)
 * @returns {{u:number, v:number} | null} pergeseran isi ROI dalam piksel (v>0 = ke bawah); null jika ROI tanpa tekstur
 */
export function estimateShift(prev, cur, w, h) {
  let a = 0, b = 0, c = 0, d = 0, e = 0, n = 0;
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const i = y * w + x;
      // gradien = rata-rata beda-pusat kedua frame
      const ix = (prev[i + 1] - prev[i - 1] + cur[i + 1] - cur[i - 1]) / 4;
      const iy = (prev[i + w] - prev[i - w] + cur[i + w] - cur[i - w]) / 4;
      const it = cur[i] - prev[i];
      a += ix * ix;
      b += ix * iy;
      c += iy * iy;
      d += ix * it;
      e += iy * it;
      n++;
    }
  }
  if (n === 0) return null;

  const det = a * c - b * b;
  // Tekstur terlalu lemah / hanya satu arah (masalah aperture) -> tidak bisa diselesaikan
  if ((a + c) / n < 1 || det < 1e-6 * (a + c) * (a + c)) return null;

  return { u: (-c * d + b * e) / det, v: (b * d - a * e) / det };
}
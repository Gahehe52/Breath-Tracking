// Ukuran "seberapa periodik" sebuah sinyal, tidak bergantung pada besar amplitudo.
//
// Napas = gelombang hampir sinusoidal -> energi spektrum menumpuk di SATU frekuensi.
// Getaran landmark / gerak badan acak = energi menyebar di seluruh band.
// Konsentrasi = (energi dalam +-halfWidthHz di sekitar puncak) / (energi seluruh band).
//   ~ sinus bersih -> mendekati 1; noise acak -> kecil.

/**
 * @param {number[]} values sinyal seragam (sudah di-detrend)
 * @returns {{concentration:number, peakHz:number}}
 */
export function bandConcentration(values, fs, lowHz, highHz, halfWidthHz = 0.06, stepHz = 0.01) {
  const n = values.length;
  const mean = values.reduce((s, v) => s + v, 0) / n;
  // Jendela Hann: menekan kebocoran spektrum akibat jendela analisis yang terpotong
  const x = values.map((v, i) => (v - mean) * (0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (n - 1))));

  const freqs = [];
  const power = [];
  for (let f = lowHz; f <= highHz + 1e-9; f += stepHz) {
    let re = 0, im = 0;
    const w = (2 * Math.PI * f) / fs;
    for (let i = 0; i < n; i++) {
      re += x[i] * Math.cos(w * i);
      im -= x[i] * Math.sin(w * i);
    }
    freqs.push(f);
    power.push(re * re + im * im);
  }

  const total = power.reduce((s, p) => s + p, 0);
  if (total <= 0) return { concentration: 0, peakHz: 0 };

  let peak = 0;
  for (let k = 1; k < power.length; k++) if (power[k] > power[peak]) peak = k;

  let near = 0;
  for (let k = 0; k < power.length; k++) if (Math.abs(freqs[k] - freqs[peak]) <= halfWidthHz) near += power[k];

  return { concentration: near / total, peakHz: freqs[peak] };
}
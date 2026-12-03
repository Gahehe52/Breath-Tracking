// Grafik sinyal real-time di canvas (tanpa library).

const GAP_SECONDS = 0.5; // jeda lebih dari ini = garis diputus (bahu sempat tidak terdeteksi)
const MIN_SPAN = 0.005; // rentang sumbu y minimum agar noise kecil tidak diperbesar berlebihan

export class SignalChart {
  constructor(canvas, windowSeconds = 30, color = "#2563eb") {
    this.canvas = canvas;
    this.ctx = canvas.getContext("2d");
    this.windowSeconds = windowSeconds;
    this.color = color;
  }

  #fitSize() {
    const dpr = window.devicePixelRatio || 1;
    const w = Math.round(this.canvas.clientWidth * dpr);
    const h = Math.round(this.canvas.clientHeight * dpr);
    if (this.canvas.width !== w || this.canvas.height !== h) {
      this.canvas.width = w;
      this.canvas.height = h;
    }
    return { w, h, dpr };
  }

  clear() {
    const { w, h } = this.#fitSize();
    this.ctx.clearRect(0, 0, w, h);
  }

  /**
   * @param {{t:number, value:number}[]} samples sampel dalam jendela waktu yang ingin ditampilkan
   * @param {{t:number, value:number}[]} markers titik yang ditandai (mis. puncak napas)
   * @param {string} markerColor warna penanda
   */
  draw(samples, markers = [], markerColor = "#dc2626") {
    const { w, h, dpr } = this.#fitSize();
    const ctx = this.ctx;
    const textColor = getComputedStyle(this.canvas).color;
    ctx.clearRect(0, 0, w, h);

    const padL = 8 * dpr, padR = 8 * dpr, padT = 8 * dpr, padB = 20 * dpr;
    const plotW = w - padL - padR;
    const plotH = h - padT - padB;

    // Bingkai dan label waktu
    ctx.strokeStyle = textColor;
    ctx.globalAlpha = 0.25;
    ctx.lineWidth = dpr;
    ctx.strokeRect(padL, padT, plotW, plotH);
    ctx.globalAlpha = 0.7;
    ctx.fillStyle = textColor;
    ctx.font = `${11 * dpr}px system-ui, sans-serif`;
    ctx.textBaseline = "alphabetic";
    ctx.textAlign = "left";
    ctx.fillText(`-${this.windowSeconds} dtk`, padL, h - 5 * dpr);
    ctx.textAlign = "right";
    ctx.fillText("sekarang", w - padR, h - 5 * dpr);
    ctx.globalAlpha = 1;

    if (samples.length < 2) {
      ctx.globalAlpha = 0.6;
      ctx.textAlign = "center";
      ctx.fillText("Menunggu data...", w / 2, padT + plotH / 2);
      ctx.globalAlpha = 1;
      return;
    }

    const tEnd = samples[samples.length - 1].t;
    const tStart = tEnd - this.windowSeconds;

    let min = Infinity, max = -Infinity;
    for (const s of samples) {
      if (s.value < min) min = s.value;
      if (s.value > max) max = s.value;
    }
    const span = Math.max(max - min, MIN_SPAN);
    const mid = (max + min) / 2;
    const yMin = mid - span * 0.6;
    const yMax = mid + span * 0.6;

    const x = (t) => padL + ((t - tStart) / this.windowSeconds) * plotW;
    const y = (v) => padT + (1 - (v - yMin) / (yMax - yMin)) * plotH;

    ctx.beginPath();
    ctx.strokeStyle = this.color;
    ctx.lineWidth = 2 * dpr;
    ctx.lineJoin = "round";
    let prevT = null;
    for (const s of samples) {
      if (prevT === null || s.t - prevT > GAP_SECONDS) ctx.moveTo(x(s.t), y(s.value));
      else ctx.lineTo(x(s.t), y(s.value));
      prevT = s.t;
    }
    ctx.stroke();

    ctx.fillStyle = markerColor;
    for (const m of markers) {
      if (m.t < tStart || m.t > tEnd) continue;
      ctx.beginPath();
      ctx.arc(x(m.t), y(m.value), 4 * dpr, 0, 2 * Math.PI);
      ctx.fill();
    }
  }
}
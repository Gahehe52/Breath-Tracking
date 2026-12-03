// Metode A (klasik): optical flow Lucas-Kanade pada dua ROI bahu, tanpa model pose.
//
// Alur:
//  1. Kalibrasi: deteksi wajah (BlazeFace) beberapa frame, ambil median kotaknya.
//  2. Dari kotak wajah, tentukan ROI bahu kiri & kanan (kunci, tidak berubah sampai kalibrasi ulang).
//  3. Tiap frame: potong ROI -> grayscale -> kurangi rata-rata + blur -> Lucas-Kanade -> pergeseran vertikal v.
//  4. Rata-rata v kedua ROI, dibagi lebar bahu perkiraan, lalu DIJUMLAHKAN dari waktu ke waktu menjadi posisi y(t).
//     (Tanda dibalik: bahu naik = sinyal naik, sama seperti Metode B.)

import { loadMediaPipe } from "./mediapipe.js";
import { toGray, prepare, estimateShift } from "./lk.js";

const FACE_MODEL_URLS = [
  "https://huggingface.co/litert-community/MediaPipe-FaceDetector-BlazeFace-Short-Range/resolve/main/blaze_face_short_range.tflite",
];

export const CLASSIC_PARAMS = {
  calibrationFrames: 8, // jumlah deteksi wajah yang dimedian untuk mengunci ROI
  // Geometri ROI relatif terhadap kotak wajah (fw = lebar, fh = tinggi). PERLU DI-TUNING dengan uji nyata.
  roiCenterDx: 1.0, // pusat ROI kiri/kanan = pusat wajah ± 1,0 fw
  roiWidth: 1.0, // lebar ROI = 1,0 fw
  roiCenterDy: 1.7, // pusat ROI vertikal = atas wajah + 1,7 fh (kira-kira garis bahu)
  roiHeight: 0.9, // tinggi ROI = 0,9 fh
  shoulderToFace: 2.7, // lebar bahu ~ 2,7 x lebar wajah (untuk normalisasi, setara Metode B)
  maxStepPx: 3, // pergeseran per frame di atas ini dianggap gerak badan/kesalahan dan diabaikan
  // Pemulihan otomatis (agar ROI tidak "macet" di tempat lama ketika pengguna bergeser)
  recheckEveryMs: 500, // seberapa sering wajah dicek ulang setelah ROI terkunci
  relockShift: 0.35, // wajah bergeser lebih dari 0,35 x lebar wajah -> ROI dikunci ulang
  relockScale: 0.25, // ukuran wajah berubah lebih dari 25% (maju/mundur) -> ROI dikunci ulang
  relockConfirm: 2, // harus terjadi 2 kali pengecekan berturut-turut (menolak deteksi sesaat yang meleset)
  lostRecalibrateSec: 3, // ROI tak menghasilkan data selama ini -> kalibrasi dari awal
};

export class ClassicTracker {
  constructor(params = CLASSIC_PARAMS) {
    this.id = "classic";
    this.label = "Metode A (Klasik)";
    this.p = params;
    this.detector = null;
    this.canvas = document.createElement("canvas");
    this.ctx = this.canvas.getContext("2d", { willReadFrequently: true });
    this.reset();
  }

  async load() {
    if (this.detector) return;
    const { mod, vision } = await loadMediaPipe();
    let lastError = null;
    for (const url of FACE_MODEL_URLS) {
      for (const delegate of ["GPU", "CPU"]) {
        try {
          this.detector = await mod.FaceDetector.createFromOptions(vision, {
            baseOptions: { modelAssetPath: url, delegate },
            runningMode: "VIDEO",
          });
          return;
        } catch (err) {
          console.warn(`Gagal memuat model wajah (${delegate}) dari ${url}:`, err);
          lastError = err;
        }
      }
    }
    throw new Error(
      "Gagal memuat model deteksi wajah. Periksa koneksi internet. Detail: " +
        ((lastError && lastError.message) || "tidak diketahui")
    );
  }

  /** Dipanggil saat mulai, ganti metode, atau kalibrasi ulang. */
  reset() {
    this.last = null; // kotak wajah terakhir terdeteksi (untuk digambar saat kalibrasi)
    this.faces = []; // kotak wajah selama kalibrasi
    this.face = null; // kotak wajah terkunci {x,y,w,h} piksel
    this.rois = null; // [{x,y,w,h}, {x,y,w,h}] piksel (kiri layar, kanan layar)
    this.prev = [null, null];
    this.position = 0; // posisi vertikal kumulatif (satuan lebar bahu)
    this.lastCheck = 0; // waktu pengecekan ulang wajah terakhir
    this.movedCount = 0; // berapa kali berturut-turut wajah terlihat bergeser dari posisi terkunci
    this.invalidSince = null; // sejak kapan ROI tidak menghasilkan data
  }

  process(video, nowMs, w, h) {
    if (!this.rois) return this.#calibrate(video, nowMs, w, h);
    this.#maybeRelock(video, nowMs, w, h);

    const vs = [];
    for (let k = 0; k < 2; k++) {
      const r = this.rois[k];
      if (this.canvas.width !== r.w) this.canvas.width = r.w; // set ukuran hanya jika berubah (hindari alokasi ulang tiap frame)
      if (this.canvas.height !== r.h) this.canvas.height = r.h;
      this.ctx.drawImage(video, r.x, r.y, r.w, r.h, 0, 0, r.w, r.h);
      const frame = prepare(toGray(this.ctx.getImageData(0, 0, r.w, r.h).data, r.w, r.h), r.w, r.h);

      const prev = this.prev[k];
      this.prev[k] = frame;
      if (!prev) continue;

      const shift = estimateShift(prev, frame, r.w, r.h);
      if (shift && Math.abs(shift.v) <= this.p.maxStepPx) vs.push(shift.v);
    }

    if (vs.length === 0) {
      if (this.invalidSince === null) this.invalidSince = nowMs;
      if (nowMs - this.invalidSince > this.p.lostRecalibrateSec * 1000) {
        // ROI sudah lama tidak berguna: buang dan cari wajah dari awal (posisi kumulatif dipertahankan)
        const position = this.position;
        this.reset();
        this.position = position;
        return { value: null, note: "ROI hilang. Mencari ulang wajah dan bahu..." };
      }
      return { value: null, note: "ROI bahu kurang bertekstur atau ada gerakan besar. Duduk diam dan perbaiki cahaya." };
    }
    this.invalidSince = null;

    const shoulderWidthPx = this.face.w * this.p.shoulderToFace;
    const meanV = vs.reduce((s, v) => s + v, 0) / vs.length;
    this.position += -meanV / shoulderWidthPx; // v>0 = turun, jadi dibalik
    return {
      value: this.position,
      note: `sinyal: ${this.position.toFixed(4)} · ROI valid: ${vs.length}/2 · v: ${meanV.toFixed(3)} px/frame`,
    };
  }

  /** Deteksi wajah pada satu frame. @returns {{x,y,w,h}|null} dalam piksel */
  #detectFace(video, nowMs, w, h) {
    const result = this.detector.detectForVideo(video, nowMs);
    const det = result.detections && result.detections[0];
    if (!det || !det.boundingBox) return null;
    let { originX: x, originY: y, width: bw, height: bh } = det.boundingBox;
    if (bw <= 1 && bh <= 1) { x *= w; y *= h; bw *= w; bh *= h; } // jaga-jaga jika ternormalisasi
    return { x, y, w: bw, h: bh };
  }

  /** Setelah ROI terkunci, wajah dicek berkala. Jika pengguna sudah pindah posisi, ROI dikunci ulang di tempat baru. */
  #maybeRelock(video, nowMs, w, h) {
    const p = this.p;
    if (nowMs - this.lastCheck < p.recheckEveryMs) return;
    this.lastCheck = nowMs;

    const box = this.#detectFace(video, nowMs, w, h);
    this.last = box;
    if (!box) return; // wajah sesaat tidak terlihat: pertahankan ROI lama

    const f = this.face;
    const dx = Math.abs(box.x + box.w / 2 - (f.x + f.w / 2)) / f.w;
    const dy = Math.abs(box.y + box.h / 2 - (f.y + f.h / 2)) / f.w;
    const ds = Math.abs(box.w - f.w) / f.w;
    const moved = dx > p.relockShift || dy > p.relockShift || ds > p.relockScale;
    this.movedCount = moved ? this.movedCount + 1 : 0;
    if (this.movedCount < p.relockConfirm) return;

    this.movedCount = 0;
    const rois = this.#buildRois(box, w, h);
    if (!rois) return; // posisi baru membuat bahu keluar layar: tetap pakai ROI lama
    this.face = box;
    this.rois = rois;
    this.prev = [null, null]; // frame pembanding harus dimulai ulang di ROI baru
  }

  #calibrate(video, nowMs, w, h) {
    const box = this.#detectFace(video, nowMs, w, h);
    if (box) this.faces.push(box);
    this.last = box;

    const need = this.p.calibrationFrames;
    if (this.faces.length < need) {
      return { value: null, note: `Mengkalibrasi ROI bahu: hadap kamera dan duduk diam (${this.faces.length}/${need})` };
    }

    const med = (key) => {
      const s = this.faces.map((f) => f[key]).sort((a, b) => a - b);
      return s[s.length >> 1];
    };
    this.face = { x: med("x"), y: med("y"), w: med("w"), h: med("h") };
    this.rois = this.#buildRois(this.face, w, h);
    if (!this.rois) {
      this.faces = [];
      this.face = null;
      return { value: null, note: "Bahu di luar layar. Mundur atau turunkan kamera agar bahu terlihat." };
    }
    return { value: null, note: "ROI bahu terkunci. Mengukur..." };
  }

  #buildRois(face, w, h) {
    const p = this.p;
    const cx = face.x + face.w / 2;
    const cy = face.y + p.roiCenterDy * face.h;
    const rw = p.roiWidth * face.w;
    const rh = p.roiHeight * face.h;

    const make = (centerX) => {
      const x0 = Math.max(0, Math.round(centerX - rw / 2));
      const y0 = Math.max(0, Math.round(cy - rh / 2));
      const x1 = Math.min(w, Math.round(centerX + rw / 2));
      const y1 = Math.min(h, Math.round(cy + rh / 2));
      return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
    };
    const rois = [make(cx - p.roiCenterDx * face.w), make(cx + p.roiCenterDx * face.w)];
    // ROI harus cukup besar dan cukup terlihat di dalam frame
    return rois.every((r) => r.w >= 16 && r.h >= 16 && r.w >= 0.6 * rw && r.h >= 0.6 * rh) ? rois : null;
  }

  draw(ctx, w, h) {
    if (!this.rois) {
      if (this.last) {
        ctx.lineWidth = 2;
        ctx.strokeStyle = "#f59e0b";
        ctx.strokeRect(this.last.x, this.last.y, this.last.w, this.last.h);
      }
      return;
    }
    ctx.lineWidth = 3;
    ctx.strokeStyle = "#22c55e";
    for (const r of this.rois) ctx.strokeRect(r.x, r.y, r.w, r.h);
    ctx.lineWidth = 1;
    ctx.strokeStyle = "rgba(255,255,255,0.6)";
    ctx.strokeRect(this.face.x, this.face.y, this.face.w, this.face.h);
  }
}
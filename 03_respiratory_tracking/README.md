# Respiratory Tracking dari Gerak Bahu

> STM IF25-40305 · Tugas 3 · Nama: Muhammad Ghama Al Fajri · NIM: 123140182

**URL app:** https://breath-tracking.vercel.app/

**Video demo:** https://youtu.be/U7l7oDDYH4c

**Repo:** https://github.com/Gahehe52/Breath-Tracking

**Folder tugas:** https://github.com/Gahehe52/Breath-Tracking/tree/main/03_respiratory_tracking

**Platform deploy:** Vercel

Aplikasi webcam live yang melacak gerak vertikal bahu, mengubahnya menjadi sinyal napas, lalu menghitung laju napas (napas per menit). Ada dua metode tracking yang bisa dipilih langsung di app:

- **Metode A (Klasik):** optical flow Lucas-Kanade pada ROI bahu yang ditentukan otomatis dari kotak wajah.
- **Metode B (Pose):** landmark bahu (titik 11 & 12) dari MediaPipe Pose Landmarker.

Seluruh pemrosesan berjalan di browser. Pustaka yang dipakai: MediaPipe Tasks Vision (v0.10.14) untuk deteksi wajah dan pose. Lucas-Kanade, filter, dan estimasi laju ditulis sendiri tanpa OpenCV.

## Cara Pakai

1. Buka URL app di browser (HTTPS) dan pastikan ada koneksi internet untuk memuat model saat pertama kali.
2. Duduk tegak menghadap kamera, jarak sekitar 50–80 cm. Kedua bahu dan bagian atas dada harus terlihat penuh, dengan cahaya cukup dan merata (hindari cahaya dari belakang).
3. Pilih metode di bagian **Metode tracking** (A · Klasik atau B · Pose).
4. Klik **Mulai Kamera**, lalu izinkan akses kamera.
5. Duduk diam dan bernapas normal. Angka laju napas muncul setelah data terkumpul sekitar 15 detik.
6. Baca hasilnya:
   - **Video + overlay:** Metode A menampilkan dua kotak ROI bahu (hijau) dan kotak wajah; Metode B menampilkan titik bahu kiri (hijau) dan kanan (biru).
   - **Sinyal mentah (30 detik terakhir):** posisi vertikal bahu, garis naik = bahu naik (tarik napas).
   - **Sinyal terfilter + puncak napas:** titik merah = puncak yang dihitung sebagai napas, titik abu-abu = kandidat puncak yang ditolak.
   - **Angka napas/menit** beserta baris status diagnostik.
7. **Kalibrasi Ulang** dipakai jika posisi duduk berubah banyak. **Hentikan** mematikan kamera.
8. Opsional: panel **Pengaturan deteksi (lanjutan)** mengatur tiga ambang (amplitudo minimum, periodisitas minimum, ketidakteraturan maksimum). Tombol **Kembalikan default** mengembalikan nilainya.

### Menjalankan secara lokal

App memakai ES module dan kamera, jadi harus dibuka lewat server lokal (bukan `file://`):

```bash
cd 03_respiratory_tracking
python -m http.server 8000
# buka http://localhost:8000
```

### Struktur folder

```
03_respiratory_tracking/
├── index.html
├── vercel.json          # header Permissions-Policy (kamera), nosniff, no-referrer
├── css/style.css
├── js/
│   ├── main.js            # alur utama, UI, ganti metode
│   ├── camera.js          # akses webcam
│   ├── mediapipe.js       # pemuat MediaPipe bersama
│   ├── tracker-classic.js # Metode A
│   ├── lk.js              # Lucas-Kanade (ditulis sendiri)
│   ├── tracker-pose.js    # Metode B
│   ├── signal.js          # titik bahu -> sinyal + buffer
│   ├── preprocess.js      # resample, detrend, band-pass, Savitzky-Golay
│   ├── spectrum.js        # uji periodisitas (konsentrasi energi spektrum)
│   ├── rate.js            # laju napas dari jarak antar-puncak
│   └── chart.js           # grafik real-time
└── img/                   # grafik sebelum/sesudah dan tangkapan layar
```

## Rancangan Pipeline

```
Webcam live (ideal 640x480, hanya di browser)
   │
   ├─ Metode A: wajah (BlazeFace, median 8 frame) → 2 ROI bahu → grayscale,
   │            kurangi rata-rata, blur 3x3 → Lucas-Kanade → pergeseran vertikal v
   │            → rata-rata v kedua ROI ÷ (2,7 × lebar wajah) → dijumlahkan jadi y(t)
   │
   └─ Metode B: MediaPipe Pose → landmark 11 & 12 (visibility ≥ 0,5)
                → y rata-rata kiri & kanan ÷ lebar bahu (piksel) → y(t)

              Sinyal y(t) (tanda dibalik: bahu naik = nilai naik), buffer 60 dtk
                                    │   tiap 1 detik, jendela 30 detik terakhir
                                    ▼
   Jeda pelacakan > 1,5 dtk ditahan datar → resample 10 Hz (interpolasi linear)
        → detrend linear → band-pass 0,1–0,7 Hz (Butterworth orde 2, dua arah)
        → Savitzky-Golay (jendela 9, orde 2)
                                    │
                                    ▼
   Gerbang kualitas: data ≥ 15 dtk → amplitudo → periodisitas spektrum → ≥ 3 puncak → keteraturan interval
                                    │
                                    ▼
   Cari puncak (jarak min 1,4 dtk) → median interval → napas/menit = 60 ÷ median
                                    │
                                    ▼
   RateTracker: angka turun bertahap ke 0 jika napas berikutnya terlambat
```

| Tahap | Pilihan saya | Alasan |
|-------|--------------|--------|
| Tracking (Metode A) | Optical flow Lucas-Kanade model translasi global pada dua ROI bahu (kiri & kanan). ROI ditentukan otomatis dari kotak wajah BlazeFace (median 8 frame), lalu dikunci. | Tanpa model pose. ROI otomatis dari wajah sehingga tidak perlu memilih manual. Seluruh isi ROI diasumsikan bergeser bersama (u, v), dan hanya pergeseran vertikal v yang dipakai. Pergeseran per frame di atas 3 px dianggap gerak badan atau kesalahan dan diabaikan. ROI dikunci ulang otomatis jika wajah bergeser > 0,35 lebar wajah atau ukurannya berubah > 25%. |
| Tracking (Metode B) | MediaPipe Pose Landmarker (model lite), landmark bahu kiri (11) dan kanan (12), satu orang. Frame dilewati jika visibility salah satu bahu < 0,5. | Sesuai metode B pada ketentuan tugas; langsung memberi posisi bahu tanpa menentukan ROI sendiri. |
| Titik → sinyal | Metode B: y rata-rata bahu kiri & kanan dalam piksel, dibagi lebar bahu (jarak kiri–kanan dalam piksel), dikali −1. Metode A: rata-rata v kedua ROI dibagi lebar bahu perkiraan (2,7 × lebar wajah), lalu dijumlahkan dari waktu ke waktu menjadi posisi y(t), tanda dibalik. | Rata-rata dua bahu mengurangi noise satu titik. Pembagian lebar bahu membuat sinyal tidak bergantung jarak ke kamera. Tanda dibalik agar bahu naik = sinyal naik. Pada metode B koordinat dikembalikan ke piksel sebelum menghitung lebar bahu agar rasio aspek frame tidak ikut mengubah hasil. |
| Preprocessing | Jeda ditahan datar → resample 10 Hz → detrend linear → band-pass 0,1–0,7 Hz (dua arah) → Savitzky-Golay. Rinciannya ada di tabel di bawah. | Lihat tabel detail preprocessing. |
| Hitung laju napas | Median jarak antar-puncak pada sinyal terfilter, jendela geser 30 detik, diperbarui tiap 1 detik. Laju = 60 ÷ median interval. | Median tahan terhadap interval pencilan. Spektrum (DFT) tidak dipakai untuk angka utama, hanya untuk uji periodisitas dan ditampilkan sebagai diagnostik (FFT di baris status). |

Jarak antar puncak dipilih karena sudah cukup akurat merepresentasikan pernapasan dan cocok untuk deteksi real time

### Detail preprocessing (urutan sesuai kode)

| No | Langkah | Parameter | Alasan |
|----|---------|-----------|--------|
| 1 | Prapemrosesan frame (hanya Metode A): grayscale, kurangi rata-rata ROI, blur box 3×3 | blur 3×3 | Mengurangi rata-rata membuat tracking kebal terhadap perubahan kecerahan global. Blur ringan menekan noise sensor sebelum diturunkan menjadi gradien. |
| 2 | Menjembatani jeda pelacakan | jeda > 1,5 dtk | Pelacakan boleh terputus tetapi pengukuran tidak ikut berhenti. Jeda ditahan datar (tidak ada gerakan = tidak ada napas), dan sampel sesudah jeda digeser agar sambung tanpa lompatan sehingga posisi baru tidak menjadi puncak palsu. |
| 3 | Resample ke grid waktu seragam | 10 Hz, interpolasi linear | Frame datang dengan jarak waktu tidak seragam, sedangkan filter dan spektrum butuh sampling seragam. |
| 4 | Detrend linear | garis lurus terbaik dikurangkan | Membuang drift pelan akibat badan bergeser dan sekaligus rata-rata. Pada Metode A posisi adalah hasil penjumlahan pergeseran per frame, sehingga drift kumulatif mudah muncul. |
| 5 | Band-pass Butterworth orde 2 (high-pass + low-pass) dijalankan maju lalu mundur, dengan padding refleksi | 0,1–0,7 Hz (6–42 napas/menit), padding 5 dtk | Dua arah (zero-phase) agar puncak tidak bergeser waktunya. Padding refleksi meredam transien di tepi jendela. Band dipilih mencakup rentang napas yang wajar. |
| 6 | Savitzky-Golay | jendela 9 sampel (0,9 dtk pada 10 Hz), orde 2 | Regresi polinomial lokal yang menghaluskan tanpa meratakan puncak. |

### Gerbang kualitas sebelum angka ditampilkan

Angka laju napas hanya ditampilkan jika semua gerbang berikut lolos, berurutan:

| Gerbang | Ambang (default) | Gunanya |
|---------|------------------|---------|
| Data cukup | ≥ 15 detik | Menunggu jendela cukup panjang. |
| Ada gerakan | simpangan baku sinyal ≥ 0,0003 (satuan lebar bahu) | Di bawahnya sinyal dianggap datar, laju 0. |
| Berpola napas | konsentrasi energi spektrum ≥ 0,4 | Napas berupa gelombang hampir sinus sehingga energi menumpuk di satu frekuensi; getaran acak menyebar di seluruh band. |
| Cukup puncak | ≥ 3 puncak (2 interval) | Median interval baru bermakna. |
| Teratur | ketidakteraturan interval ≤ 0,45 (MAD × 1,4826 ÷ median) | Puncak dari getaran acak jaraknya tidak teratur. MAD dipakai agar satu interval panjang akibat jeda pelacakan tidak membuat napas teratur dianggap acak. |

Sesudah itu `RateTracker` menjaga angka antar-analisis: jika puncak berikutnya terlambat lebih dari 1,5 × interval normal, angka turun linear ke 0 dalam 15 detik, dan kembali normal sendiri begitu puncak baru muncul.

## Parameter Penting

**Umum (`main.js`, `signal.js`, `camera.js`)**

| Parameter | Nilai |
|-----------|-------|
| Resolusi kamera | 640x480 (ideal), kamera depan laptop |
| Jendela grafik & analisis | 30 detik |
| Pembaruan laju napas | tiap 1 detik |
| Buffer sinyal | 60 detik |

**Preprocessing (`preprocess.js`)**

| Parameter | Nilai |
|-----------|-------|
| Frekuensi resample | 10 Hz |
| Band-pass | 0,1–0,7 Hz |
| Savitzky-Golay | jendela 9, orde 2 |
| Jeda dianggap putus | > 1,5 detik |
| Padding refleksi filter | 5 detik |

**Estimasi laju (`rate.js`, `spectrum.js`)**

| Parameter | Nilai |
|-----------|-------|
| Data minimum | 15 detik |
| Jumlah puncak minimum | 3 |
| Jarak minimum antar-puncak | 1,4 detik (batas atas ≈ 43 napas/menit) |
| Tinggi puncak minimum | 0,3 × simpangan baku sinyal |
| Puncak di tepi diabaikan | 1 detik pertama dan terakhir |
| Amplitudo minimum | 0,0003 |
| Periodisitas minimum | 0,4 |
| Ketidakteraturan maksimum | 0,45 |
| Napas dianggap tertunda | > 1,5 × interval normal |
| Turun ke 0 dalam | 15 detik |
| Spektrum | jendela Hann, 0,1–0,7 Hz, langkah 0,01 Hz, lebar sekitar puncak ±0,06 Hz |

**Metode A (`tracker-classic.js`, `lk.js`)**

| Parameter | Nilai |
|-----------|-------|
| Model wajah | MediaPipe FaceDetector (BlazeFace short-range) |
| Frame kalibrasi wajah | 8 (diambil median) |
| Pusat ROI kiri/kanan | pusat wajah ± 1,0 × lebar wajah |
| Lebar / tinggi ROI | 1,0 × lebar wajah / 0,9 × tinggi wajah |
| Pusat ROI vertikal | atas wajah + 1,7 × tinggi wajah |
| Lebar bahu perkiraan | 2,7 × lebar wajah |
| Pergeseran per frame maksimum | 3 px |
| Cek ulang wajah | tiap 500 ms |
| Kunci ulang ROI | wajah bergeser > 0,35 lebar wajah atau ukuran berubah > 25%, terjadi 2 kali berturut-turut |
| Kalibrasi ulang total | ROI tak menghasilkan data > 3 detik |

**Metode B (`tracker-pose.js`)**

| Parameter | Nilai |
|-----------|-------|
| Model | Pose Landmarker lite, 1 orang |
| Landmark | 11 (bahu kiri), 12 (bahu kanan) |
| Visibility minimum | 0,5 |
| Delegate | GPU dulu, CPU jika gagal |

## Uji Mandiri

Kondisi uji: menggunakan kamera laptop dengan posisi duduk berjarak normal dari laptop.
 
Setiap metode diuji dalam sesi sendiri, sehingga hitungan manualnya juga terpisah.
 
| No | Metode | Kecepatan napas | Hitungan manual (napas/menit) | App (napas/menit) | Galat absolut | Galat (%) |
|----|--------|-----------------|-------------------------------|-------------------|---------------|-----------|
| 1 | A (Klasik) | Normal | 36 | 35,3 | 0,7 | 1,9 |
| 2 | A (Klasik) | Cepat | 42 | 42,9 | 0,9 | 2,1 |
| 3 | B (Pose) | Normal | 32 | 31,6 | 0,4 | 1,3 |
| 4 | B (Pose) | Cepat | 42 | 30,5 | 11,5 | 27,4 |
 
| Metode | Rata-rata galat absolut | Rata-rata galat (%) |
|--------|-------------------------|---------------------|
| A (Klasik) | 0,8 napas/menit | 2,0 |
| B (Pose) | 6,0 napas/menit | 14,3 |
 
Catatan: pada napas cepat, Metode B butuh waktu cukup lama sebelum angka muncul (stagnan di 0) dan hasilnya jauh di bawah hitungan manual.

## Kesimpulan
Metode A merupakan metode terbaik yang lebih reliable dan akurat. Meskipun dasarnya hanya pada posisi wajah sehingga pada pakaian tertentu mungkin saja dapat menurunkan performa tetapi pergerakannya dan hasil grafiknya jauh lebih baik. Sedangkan model B memiliki banyak kekurangan di antaranya kesulitan deteksi napas yang lebih cepat dan seringkali landmark bahu tidak stabil (bergetar) yang memungkinkan terdeteksi sebagai napas padahal bukan.

## Keterbatasan

Dari rancangan dan kode:

- Butuh koneksi internet untuk memuat pustaka dan model MediaPipe (dari jsDelivr dan Hugging Face / Google Storage) saat pertama kali dibuka.
- Butuh HTTPS (atau localhost) dan izin kamera.
- Kedua bahu harus terlihat penuh. Metode B berhenti mengukur jika visibility bahu < 0,5.
- Hanya satu orang yang dilacak.
- Metode A bergantung pada deteksi wajah dan geometri ROI tetap relatif terhadap wajah (lebar bahu diperkirakan 2,7 × lebar wajah), sehingga ROI bisa meleset pada postur atau pakaian tertentu. ROI baru berpindah jika wajah bergeser cukup jauh.
- Metode A membutuhkan tekstur pada ROI bahu (ROI polos atau hanya bertekstur satu arah tidak bisa dihitung).
- Batas atas laju yang bisa dibaca ≈ 43 napas/menit dan batas bawah sekitar 6 napas/menit (sesuai band-pass dan jarak minimum antar-puncak).
- Angka baru muncul setelah sekitar 15 detik data.
- Gerak badan besar dianggap bukan napas (angka diturunkan, bukan dihitung).

Dari hasil uji: dapat dilihat bahwa model B kurang andal dan akurat dibanding model A terutama pada skenario pernapasan cepat (meskipun batas atas deteksi hanya sekitar 43 napas per menit karena band-pass), tetapi dapat berguna pada skenario baju polos yang mungkin saja akan mengganggu performa model A.

## Privasi
Video diproses sepenuhnya di browser pengguna. Tidak ada frame yang disimpan atau diunggah. Yang diunduh dari internet hanya pustaka dan model MediaPipe.

## Bagian yang Dibantu AI
Kode Aplikasi web seperti UI, Kamera, Grafik, ataupun sambungan MediaPipe/OpenCV dan debugging dilakukan oleh AI. Peran Saya adalah merancang pipeline, melakukan uji mandiri, dan membantu memberikan solusi apabila ada kesalahan ataupun kekurangan pada aplikasi yang berkaitan dengan hasil pengerjaan non teknis. Adapun di luar hal-hal tersebut ataupun topik yang overlap dilakukan dengan diskusi bersama AI.
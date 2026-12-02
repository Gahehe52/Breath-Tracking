// Entry point aplikasi.
// Modul yang direncanakan (ditambah bertahap):
//   camera.js          - akses webcam & loop frame
//   tracker-classic.js - Metode A (optical flow pada ROI bahu)
//   tracker-pose.js    - Metode B (MediaPipe Pose, landmark 11 & 12)
//   signal.js          - preprocessing sinyal (detrend, filter, smoothing)
//   rate.js            - estimasi laju napas (peak / FFT)
//   chart.js           - grafik sinyal real-time
//   ui.js              - kontrol, status, petunjuk

console.log("Respiratory Tracking: scaffold siap.");

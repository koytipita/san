// Ton ve hız değiştirici (Web Worker). Perdeyi yarım ses adımlarıyla kaydırır ve/veya şarkıyı
// perdesini bozmadan yavaşlatır.
// Yöntem: WSOLA ile süre esnetme (perde aynı kalır), sonra yeniden örnekleme (perde kayar, süre hedefe oturur).
// Girdi: { id, channels: [Float32Array...], sampleRate, semitones, speed (1 = normal, 0.6 = %60 hız) }
// Çıktı: { id, channels: [Float32Array...] } (uzunluk = girdi uzunluğu / speed)

self.onmessage = (e) => {
  const { id, channels, sampleRate, semitones, speed = 1 } = e.data;
  const ratio = Math.pow(2, semitones / 12);
  const outLen = Math.round(channels[0].length / speed);
  const stretched = wsola(channels, ratio / speed, sampleRate, (p) => self.postMessage({ id, progress: p * 0.9 }));
  const out = stretched.map((ch) => resample(ch, ratio, outLen));
  self.postMessage({ id, progress: 1 });
  self.postMessage({ id, channels: out }, out.map((c) => c.buffer));
};

function wsola(channels, factor, sr, onProgress) {
  const len = channels[0].length;
  const N = Math.round(0.05 * sr) & ~1;       // çerçeve uzunluğu (~50 ms)
  const Hs = N / 2;                            // çıkış adımı
  const Ha = Hs / factor;                      // giriş adımı
  const D = Math.round(0.012 * sr);            // en iyi eşleşme için arama aralığı (± ~12 ms)
  const DEC = 4;                               // korelasyonu seyreltilmiş sinyalde hesapla (hız için)
  const outLen = Math.ceil(len * factor) + N;
  const out = channels.map(() => new Float32Array(outLen));
  const win = new Float32Array(N);
  for (let i = 0; i < N; i++) win[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / N);

  // korelasyon için tek kanallı karışım
  const mono = new Float32Array(len);
  for (const ch of channels) for (let i = 0; i < len; i++) mono[i] += ch[i] / channels.length;

  let prev = 0; // önceki çerçevenin girişteki konumu
  const frames = Math.floor((outLen - N) / Hs);
  const cmpLen = Hs; // örtüşen bölge
  for (let k = 0; k < frames; k++) {
    const nominal = Math.round(k * Ha);
    let best = nominal;
    if (k > 0) {
      const tmpl = prev + Hs; // önceki çerçevenin doğal devamı
      const lo = Math.max(0, nominal - D), hi = Math.min(len - N - 1, nominal + D);
      let bestScore = -Infinity;
      for (let p = lo; p <= hi; p += DEC) { // kaba arama
        const s = match(mono, tmpl, p, cmpLen, DEC);
        if (s > bestScore) { bestScore = s; best = p; }
      }
      const c = best;
      for (let p = Math.max(lo, c - DEC + 1); p <= Math.min(hi, c + DEC - 1); p++) { // ince arama
        const s = match(mono, tmpl, p, cmpLen, 1);
        if (s > bestScore) { bestScore = s; best = p; }
      }
    }
    if (best + N > len) best = Math.max(0, len - N);
    const o = k * Hs;
    for (let c = 0; c < channels.length; c++) {
      const src = channels[c], dst = out[c];
      for (let i = 0; i < N; i++) dst[o + i] += src[best + i] * win[i];
    }
    prev = best;
    if ((k & 511) === 0) onProgress(k / frames);
  }
  return out;
}

function match(x, a, b, n, step) {
  if (a + n >= x.length || b + n >= x.length) return 0;
  let xy = 0, yy = 1e-9;
  for (let i = 0; i < n; i += step) { const y = x[b + i]; xy += x[a + i] * y; yy += y * y; }
  return xy / Math.sqrt(yy);
}

function resample(x, ratio, outLen) {
  const y = new Float32Array(outLen);
  for (let i = 0; i < outLen; i++) {
    const pos = i * ratio, j = Math.floor(pos), f = pos - j;
    const a = x[j] || 0, b = x[j + 1] || 0;
    y[i] = a + (b - a) * f;
  }
  return y;
}

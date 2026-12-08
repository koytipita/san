"use strict";
// Şarkı sözleri: heceleri nota çubuklarının altına, o anki satırı ekranın altına yazar.
// Sözler şarkı json'unda "lyrics" anahtarında durur (hazirlik/sozler.py üretir). Sözsüz json'larda hiçbir şey çizilmez.
//   lyrics: { lines: [{ start, end, text }], syllables: [{ start, end, text, line, word_end? }] }

const Sozler = (() => {
  const BAND = 52;            // alttaki söz şeridinin yüksekliği (px)
  const KEY = "sanPratigiSozler";
  let lines = [], syls = [];
  let on = localStorage.getItem(KEY) !== "0";
  const box = () => document.getElementById("showLyrics");

  function load(raw) {
    const ly = raw && raw.lyrics;
    const ok = ly && Array.isArray(ly.syllables) && ly.syllables.length > 0;
    syls = ok ? ly.syllables.filter((s) => isFinite(s.start) && isFinite(s.end) && typeof s.text === "string")
      .sort((a, b) => a.start - b.start) : [];
    lines = ok && Array.isArray(ly.lines) ? ly.lines : [];
    const el = box();
    if (el) {
      el.disabled = !syls.length;
      el.parentElement.title = syls.length ? "Şarkı sözlerini notaların altında göster"
        : "Bu şarkının json dosyasında söz yok. Colab defterindeki söz adımıyla eklenebilir.";
    }
  }
  const active = () => on && syls.length > 0;
  const band = () => (active() ? BAND : 0);

  // t anında söylenen hecenin sırası (yoksa -1)
  function at(t) {
    let lo = 0, hi = syls.length - 1, ans = -1;
    while (lo <= hi) { const m = (lo + hi) >> 1; if (syls[m].start <= t) { ans = m; lo = m + 1; } else hi = m - 1; }
    return ans >= 0 && t < syls[ans].end ? ans : -1;
  }
  const lineIdx = (t) => {
    let cur = -1;
    for (let i = 0; i < lines.length; i++) if (lines[i].start - 1.2 <= t) cur = i;
    if (cur < 0 || t <= lines[cur].end + 1.0) return cur;
    // satır bitti: sıradaki yakındaysa onu göster, uzun ara varsa şeridi boş bırak
    return lines[cur + 1] && lines[cur + 1].start - t <= 4 ? cur + 1 : -1;
  };

  // o: { g, t, x(tt), tMin, tMax, gutter, W, H, under(tt) -> çubuğun alt kenarı (y) }
  function draw(o) {
    if (!active()) return;
    const { g, t } = o;
    const cur = at(t);
    g.save();
    g.font = "600 12px system-ui, sans-serif"; g.textBaseline = "top"; g.textAlign = "left";
    g.lineWidth = 3; g.lineJoin = "round"; g.strokeStyle = "#14161b"; // çubuk ya da çizgi üstünde de okunsun
    const placed = []; // üst üste binmesin diye çizilen kutular
    for (let i = 0; i < syls.length; i++) {
      const s = syls[i];
      if (s.end < o.tMin - 1 || s.start > o.tMax) continue;
      const label = s.text + (s.word_end ? "" : "-");
      const w = g.measureText(label).width;
      let px = o.x(s.start);
      if (px < o.gutter + 2) continue;
      const py = Math.min(o.H - BAND - 16, o.under(s.start) + 2);
      for (const b of placed) if (Math.abs(b.y - py) < 14 && px < b.r + 3 && px + w > b.l) px = b.r + 3;
      if (px > o.W) continue;
      placed.push({ l: px, r: px + w, y: py });
      g.fillStyle = i === cur ? "#ffffff" : s.end < t ? "rgba(200,207,220,.45)" : "rgba(220,226,236,.85)";
      g.strokeText(label, px, py);
      g.fillText(label, px, py);
    }
    caption(o, cur);
    g.restore();
  }

  // Ekranın altında o anki satır: söylenmiş heceler renkli, sıradaki satır soluk
  function caption(o, cur) {
    const { g, t, W, H, gutter } = o;
    const y0 = H - BAND;
    g.fillStyle = "#171a20"; g.fillRect(gutter, y0, W - gutter, BAND);
    g.fillStyle = "#2c313b"; g.fillRect(gutter, y0, W - gutter, 1);
    const li = lineIdx(t);
    if (li < 0) return;
    const mid = gutter + (W - gutter) / 2;
    const row = syls.filter((s) => s.line === li);
    g.textBaseline = "middle";
    if (row.length) {
      g.font = "600 18px system-ui, sans-serif";
      const parts = row.map((s) => s.text + (s.word_end ? " " : ""));
      const widths = parts.map((p) => g.measureText(p).width);
      const total = widths.reduce((a, b) => a + b, 0);
      let px = Math.max(gutter + 8, mid - total / 2);
      row.forEach((s, k) => {
        const idx = syls.indexOf(s);
        g.fillStyle = idx === cur ? "#6aa7ff" : s.start <= t ? "#e6e8ec" : "#8a93a3";
        g.fillText(parts[k], px, y0 + 19);
        px += widths[k];
      });
    }
    const next = lines[li + 1];
    if (next) {
      g.font = "13px system-ui, sans-serif"; g.fillStyle = "#5d6576"; g.textAlign = "center";
      g.fillText(next.text, mid, y0 + 40);
    }
  }

  function bind() {
    const el = box();
    if (!el) return;
    el.checked = on;
    el.onchange = () => { on = el.checked; localStorage.setItem(KEY, on ? "1" : "0"); };
  }
  document.readyState === "loading" ? document.addEventListener("DOMContentLoaded", bind) : bind();

  return { load, draw, band, active };
})();

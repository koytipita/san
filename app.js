"use strict";
// Şan pratiği: kayan nota ekranı + mikrofondan anlık perde takibi.

const NOTE_NAMES = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];
const noteName = (m) => NOTE_NAMES[((m % 12) + 12) % 12] + (Math.floor(m / 12) - 1);
const $ = (id) => document.getElementById(id);
const COLORS = { good: "#3ccf7a", near: "#f2c84b", bad: "#ef5d5d" };
const PHRASE_GAP = 0.4;      // bu kadar sessizlik bölüm sınırı olabilir (sn)
const PHRASE_MIN = 6, PHRASE_MAX = 20; // bölüm uzunluğu hedefi (sn)
const TIMING_GRACE = 0.08;   // nota geçişlerinde bu kadar erken/geç kalmak hata sayılmaz (sn)
const SHORT_NOTE = 0.12;     // sadeleştirmede "kısa" sayılan nota (sn)
const NOW_X = 0.28;          // "şimdi" çizgisinin ekrandaki yeri (genişliğin oranı)
const FIXED_LATENCY = 0.03;  // mikrofon girişi + analiz penceresi için sabit pay (sn)

// ---------- durum ----------
const S = {
  ctx: null, song: null,           // song: { name, raw, notes, phrases, f0, hop, duration }
  buffers: { inst: null, voc: null }, // orijinal AudioBuffer'lar
  shifted: {},                     // "yarımSes|hız" -> { inst, voc } (bkz. verKey)
  transpose: 0, speed: 1, octave: "0", tol: 50, // speed: 1 = normal, 0.6 = %60 hız

  playing: false, startCtx: 0, startPos: 0, pos: 0,
  sources: [], gains: { inst: null, voc: null },
  mic: null, analyser: null, micBuf: null, gate: 0.25,
  trail: [],                        // { t, midi (gösterim), cents, cls }
  loop: null,                       // { a, b, idx }
  stats: [],                        // nota başına { hit, total }
  cur: { target: null, sung: null, cents: null },
  latencyMs: 0, pxPerSec: 140,
};

// ---------- ayarlar ----------
const saved = JSON.parse(localStorage.getItem("sanPratigi") || "{}");
function save() {
  localStorage.setItem("sanPratigi", JSON.stringify({
    volInst: $("volInst").value, volVoc: $("volVoc").value, lat: $("lat").value, gate: $("gate").value,
    zoom: $("zoom").value, tol: $("tolSel").value, showF0: $("showF0").checked, simplify: $("simplify").checked,
  }));
}
for (const k of ["volInst", "volVoc", "lat", "gate", "zoom"]) if (saved[k] != null) $(k).value = saved[k];
if (saved.tol) $("tolSel").value = saved.tol;
if (saved.showF0 != null) $("showF0").checked = saved.showF0;
if (saved.simplify != null) $("simplify").checked = saved.simplify;

// ---------- şarkı listesi (sarkilar/ klasörü) ----------
const library = {}; // ad -> { json, inst, voc } (URL ya da File)
function classify(name) {
  const low = name.toLowerCase();
  if (low.endsWith(".json")) return { base: name.slice(0, -5), kind: "json" };
  if (!/\.(mp3|wav|ogg|m4a|flac)$/.test(low)) return null;
  const stem = name.replace(/\.[^.]+$/, "");
  const m = stem.match(/^(.*?)[_ -]*\(?(altyapi|altyapı|instrumental|vokal|vocals?)\)?([_ -].*)?$/i);
  if (!m) return null;
  return { base: m[1], kind: /vok|voc/i.test(m[2]) ? "voc" : "inst" };
}
function addToLibrary(name, ref) {
  const c = classify(name);
  if (!c) return;
  (library[c.base] ||= {})[c.kind] = ref;
}
function refreshSongList(select) {
  const sel = $("songSel");
  sel.innerHTML = '<option value="">Şarkı seç…</option>';
  for (const name of Object.keys(library).sort()) {
    if (!library[name].json) continue;
    const o = document.createElement("option");
    o.value = name; o.textContent = name + (library[name].inst ? "" : " (altyapı yok)");
    sel.appendChild(o);
  }
  if (select) { sel.value = select; loadSong(select); }
}
// 1) Yerel sunucu (baslat dosyaları): sarkilar/ klasörünün listesini oku.
async function scanServerFolder() {
  try {
    const r = await fetch("sarkilar/");
    if (!r.ok) return 0;
    const html = await r.text();
    const doc = new DOMParser().parseFromString(html, "text/html");
    let n = 0;
    for (const a of doc.querySelectorAll("a[href]")) {
      const href = a.getAttribute("href");
      if (href.includes("/") || href.startsWith("?")) continue;
      addToLibrary(decodeURIComponent(href), "sarkilar/" + href);
      n++;
    }
    return n;
  } catch (_) { return 0; }
}

// 2) Python'suz açılış (ör. GitHub Pages): bilgisayardaki şarkı klasörü seçilir.
//    Chrome/Edge klasörü hatırlar (bir sonraki açılışta tek tıkla izin), Safari/Firefox her açılışta yeniden seçtirir.
const canPickDir = "showDirectoryPicker" in window;
const DB = {
  open() {
    return new Promise((res, rej) => {
      const r = indexedDB.open("sanPratigi", 1);
      r.onupgradeneeded = () => r.result.createObjectStore("kv");
      r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
    });
  },
  async get(k) {
    const db = await this.open();
    return new Promise((res, rej) => { const r = db.transaction("kv").objectStore("kv").get(k); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
  },
  async set(k, v) {
    const db = await this.open();
    return new Promise((res, rej) => { const t = db.transaction("kv", "readwrite"); t.objectStore("kv").put(v, k); t.oncomplete = res; t.onerror = () => rej(t.error); });
  },
  async del(k) {
    const db = await this.open();
    return new Promise((res, rej) => { const t = db.transaction("kv", "readwrite"); t.objectStore("kv").delete(k); t.oncomplete = res; t.onerror = () => rej(t.error); });
  },
};
async function readDirHandle(dir, depth = 0) {
  let n = 0;
  for await (const entry of dir.values()) {
    if (entry.kind === "file") {
      if (classify(entry.name)) { addToLibrary(entry.name, await entry.getFile()); n++; }
    } else if (depth < 2 && !entry.name.startsWith(".")) {
      n += await readDirHandle(entry, depth + 1); // ör. seçilen klasörün içindeki "sarkilar"
    }
  }
  return n;
}
async function openDirHandle(dir) {
  const n = await readDirHandle(dir);
  folderInfo(n ? `Klasör: ${dir.name}` : `"${dir.name}" klasöründe şarkı dosyası bulunamadı`);
  refreshSongList();
  return n;
}
async function pickFolder() {
  if (!canPickDir) { $("dirInput").click(); return; }
  try {
    const dir = await window.showDirectoryPicker({ id: "sarkilar", mode: "read" });
    await DB.set("songDir", dir).catch(() => {});
    await openDirHandle(dir);
  } catch (err) { if (err.name !== "AbortError") alert("Klasör açılamadı: " + err.message); }
}
// Daha önce seçilen klasör (yalnız Chrome/Edge). İzin hâlâ geçerliyse doğrudan yüklenir,
// değilse düğme "klasörü yeniden aç" olur; tarayıcı izni ancak bir tıklamayla istenebiliyor.
async function restoreFolder() {
  if (!canPickDir) return 0;
  const dir = await DB.get("songDir").catch(() => null);
  if (!dir) return 0;
  if ((await dir.queryPermission({ mode: "read" })) === "granted") return openDirHandle(dir);
  $("dirBtn").textContent = `"${dir.name}" klasörünü aç`;
  $("dirBtn").onclick = async () => {
    if ((await dir.requestPermission({ mode: "read" })) === "granted") {
      $("dirBtn").textContent = "Klasör seç…"; $("dirBtn").onclick = pickFolder;
      await openDirHandle(dir);
    } else pickFolder();
  };
  return 0;
}
function folderInfo(msg) { $("dirInfo").textContent = msg; }
$("dirBtn").onclick = pickFolder;
$("dirInput").onchange = (e) => {
  let n = 0;
  for (const f of e.target.files) if (classify(f.name)) { addToLibrary(f.name, f); n++; }
  const top = e.target.files[0]?.webkitRelativePath?.split("/")[0];
  folderInfo(n ? `Klasör: ${top || ""}` : "Seçilen klasörde şarkı dosyası bulunamadı");
  refreshSongList();
};

async function scanFolder() {
  const n = await scanServerFolder();
  if (n) { $("dirBtn").classList.add("hidden"); refreshSongList(); return; } // yerel sunucuda klasör zaten okunuyor
  $("dropServer").classList.add("hidden"); $("dropPick").classList.remove("hidden");
  await restoreFolder();
}

$("fileBtn").onclick = () => $("fileInput").click();
$("fileInput").onchange = (e) => addFiles(e.target.files);
const drop = $("stage");
drop.addEventListener("dragover", (e) => { e.preventDefault(); $("drop").classList.add("drag"); });
drop.addEventListener("dragleave", () => $("drop").classList.remove("drag"));
drop.addEventListener("drop", (e) => { e.preventDefault(); $("drop").classList.remove("drag"); addFiles(e.dataTransfer.files); });
function addFiles(files) {
  let first = null;
  for (const f of files) {
    addToLibrary(f.name, f);
    const c = classify(f.name);
    if (c && c.kind === "json") first = c.base;
  }
  refreshSongList(first || undefined);
  if (!first) alert("Bir .json nota dosyası da seçmelisin.");
}
$("songSel").onchange = (e) => e.target.value && loadSong(e.target.value);

// ---------- yükleme ----------
async function readRef(ref, as) {
  if (ref instanceof File) return as === "json" ? JSON.parse(await ref.text()) : ref.arrayBuffer();
  const r = await fetch(ref);
  if (!r.ok) throw new Error(ref + " okunamadı");
  return as === "json" ? r.json() : r.arrayBuffer();
}
function ensureCtx() {
  if (!S.ctx) {
    S.ctx = new AudioContext({ latencyHint: "interactive" });
    S.gains.inst = S.ctx.createGain(); S.gains.inst.connect(S.ctx.destination);
    S.gains.voc = S.ctx.createGain(); S.gains.voc.connect(S.ctx.destination);
    applyVolumes();
  }
  return S.ctx;
}
// item: library kaydı ya da üretilmiş içerik { raw, instBuf, vocBuf } (ör. egzersiz.js)
async function loadSong(name, item = library[name]) {
  stop();
  busy("Şarkı yükleniyor…", name);
  try {
    const ctx = ensureCtx();
    const raw = item.raw || await readRef(item.json, "json");
    const [inst, voc] = await Promise.all([
      item.instBuf || (item.inst ? readRef(item.inst).then((b) => ctx.decodeAudioData(b)) : null),
      item.vocBuf || (item.voc ? readRef(item.voc).then((b) => ctx.decodeAudioData(b)) : null),
    ]);
    S.buffers = { inst, voc };
    S.shifted = { [verKey(0, 1)]: { inst, voc } };
    const duration = Math.max(inst?.duration || 0, voc?.duration || 0, raw.notes.at(-1).end + 1);
    S.song = { name, raw, f0: raw.f0_midi || [], hop: raw.hop || 0.01, duration };
    buildNotes();
    Sozler.load(raw);
    S.transpose = 0; wantT = 0; $("tVal").textContent = "0";
    S.speed = 1; wantSpeed = 1; $("speedSel").value = "1";
    seek(0);
    $("drop").classList.add("hidden");
    $("playBtn").disabled = false; $("loopBtn").disabled = false; $("seek").disabled = false;
    $("seek").max = duration;
    document.dispatchEvent(new CustomEvent("sarkiyuklendi")); // aralik.js ton önerisini günceller
    if (!inst) note("Bu şarkının altyapı dosyası yok, sadece vokal çalınacak. Rehber vokal sesini açabilirsin.");
  } catch (err) {
    console.error(err);
    alert("Şarkı yüklenemedi: " + err.message);
  } finally { busy(null); }
}
function note(msg) { $("hint").textContent = "ℹ"; $("hint").title = msg; console.info(msg); }

// Kısa notaları komşusuna kat, bölümleri çıkar
function buildNotes() {
  let notes = S.song.raw.notes.map((n) => ({ start: n.start, end: n.end, midi: n.midi }));
  if ($("simplify").checked && !S.song.raw.exercise) {
    let changed = true;
    while (changed) {
      changed = false;
      for (let i = 0; i < notes.length; i++) {
        const n = notes[i];
        if (n.end - n.start >= SHORT_NOTE) continue;
        const prev = notes[i - 1], next = notes[i + 1];
        const gp = prev ? n.start - prev.end : Infinity, gn = next ? next.start - n.end : Infinity;
        if (Math.min(gp, gn) > 0.05) continue; // yalnız duran kısa notalar kalsın
        if (gp <= gn) prev.end = n.end; else next.start = n.start;
        notes.splice(i, 1); changed = true; break;
      }
    }
  }
  S.song.notes = notes;
  S.song.phrases = S.song.raw.phrases || makePhrases(notes); // egzersizler bölümlerini kendisi verir
  S.stats = notes.map(() => ({ hit: 0, total: 0 }));
  S.trail = [];
  renderPhrases();
}
// Notaları çalışılabilir uzunlukta bölümlere ayır (6-20 sn, mümkünse nefes yerlerinden)
function makePhrases(notes) {
  const seg = (a, b) => ({ first: a, last: b, a: notes[a].start, b: notes[b].end });
  let parts = [];
  let s0 = 0;
  for (let i = 1; i <= notes.length; i++) {
    if (i === notes.length || notes[i].start - notes[i - 1].end > PHRASE_GAP) { parts.push(seg(s0, i - 1)); s0 = i; }
  }
  // çok uzun parçaları en büyük boşluktan böl
  const split = (p) => {
    if (p.b - p.a <= PHRASE_MAX || p.last === p.first) return [p];
    let best = -1, gap = 0.15;
    for (let i = p.first + 1; i <= p.last; i++) {
      const g = notes[i].start - notes[i - 1].end;
      const mid = Math.abs((notes[i].start - p.a) / (p.b - p.a) - 0.5) < 0.35; // ortaya yakın olsun
      if (mid && g > gap) { gap = g; best = i; }
    }
    if (best < 0) return [p];
    return [...split(seg(p.first, best - 1)), ...split(seg(best, p.last))];
  };
  parts = parts.flatMap(split);
  // kısa parçaları birleştir
  const out = [];
  for (const p of parts) {
    const last = out.at(-1);
    if (last && (last.b - last.a < PHRASE_MIN) && p.b - last.a <= PHRASE_MAX + 5) { last.last = p.last; last.b = p.b; }
    else out.push({ ...p });
  }
  if (out.length > 1 && out.at(-1).b - out.at(-1).a < 3) { const l = out.pop(); out.at(-1).last = l.last; out.at(-1).b = l.b; }
  return out;
}
$("simplify").onchange = () => { save(); if (S.song) { buildNotes(); } };

// ---------- ton (yarım ses) ve hız ----------
// Şarkı zamanı (notalar, perde çizgisi, puan) hep orijinal hızdaki saniyedir; yavaşlatılmış ses
// tamponunda bir an şarkı zamanı / hız saniyesine düşer.
const worker = new Worker("ton-isci.js");
const verKey = (t, sp) => `${t}|${sp}`;
let jobId = 0;
function shiftBuffer(buf, semis, speed, label) {
  if (!buf) return Promise.resolve(null);
  const id = ++jobId;
  const channels = [];
  for (let c = 0; c < buf.numberOfChannels; c++) channels.push(buf.getChannelData(c).slice());
  return new Promise((resolve) => {
    const h = (e) => {
      if (e.data.id !== id) return;
      if (e.data.progress != null) { $("busySub").textContent = `${label}: %${Math.round(e.data.progress * 100)}`; return; }
      worker.removeEventListener("message", h);
      const out = S.ctx.createBuffer(e.data.channels.length, e.data.channels[0].length, buf.sampleRate);
      e.data.channels.forEach((ch, i) => out.copyToChannel(ch, i));
      resolve(out);
    };
    worker.addEventListener("message", h);
    worker.postMessage({ id, channels, sampleRate: buf.sampleRate, semitones: semis, speed }, channels.map((c) => c.buffer));
  });
}
let wantT = 0, wantSpeed = 1, shifting = false;
function setTranspose(v) {
  if (!S.song) return;
  wantT = Math.max(-6, Math.min(6, v));
  $("tVal").textContent = (wantT > 0 ? "+" : "") + wantT;
  applyVersion();
}
function setSpeed(v) {
  if (!S.song) return;
  wantSpeed = Math.max(0.6, Math.min(1, Math.round(v * 10) / 10));
  $("speedSel").value = String(wantSpeed);
  applyVersion();
}
// İstenen ton + hız sürümünü hazırla (gerekirse işçide) ve aynı yerden devam et
async function applyVersion() {
  if (shifting) return; // hazırlanan iş bitince son istenen sürüme geçilir
  shifting = true;
  const wasPlaying = S.playing, pos = songTime();
  const toneChanged = wantT !== S.transpose;
  stop();
  while (wantT !== S.transpose || wantSpeed !== S.speed) {
    const t = wantT, sp = wantSpeed, k = verKey(t, sp);
    if (!S.shifted[k]) {
      const parts = [];
      if (t) parts.push(`${t > 0 ? "+" : ""}${t} yarım ses`);
      if (sp !== 1) parts.push(`%${Math.round(sp * 100)} hız`);
      busy(`Ses hazırlanıyor (${parts.join(", ")})…`, "");
      const inst = await shiftBuffer(S.buffers.inst, t, sp, "Altyapı");
      const voc = await shiftBuffer(S.buffers.voc, t, sp, "Vokal");
      // bellek: yalnız orijinal ve son hazırlanan birkaç sürüm tutulur
      const keep = new Set([verKey(0, 1), verKey(S.transpose, S.speed), k]);
      for (const old of Object.keys(S.shifted)) if (!keep.has(old)) delete S.shifted[old];
      S.shifted[k] = { inst, voc };
    }
    if (t === wantT && sp === wantSpeed) { S.transpose = t; S.speed = sp; }
  }
  busy(null);
  shifting = false;
  if (toneChanged) resetFrom(0); // yalnız hız değişince puanlar korunur
  seek(pos);
  if (wasPlaying) play();
}
$("tUp").onclick = () => setTranspose(wantT + 1);
$("tDown").onclick = () => setTranspose(wantT - 1);
$("speedSel").onchange = (e) => setSpeed(+e.target.value);
$("octSel").onchange = (e) => { S.octave = e.target.value; resetFrom(0); };
$("tolSel").onchange = (e) => { S.tol = +e.target.value; save(); };
S.tol = +$("tolSel").value;

// Hedef perde (transpoze + oktav uygulanmış)
const octShift = () => (S.octave === "free" ? 0 : 12 * +S.octave);
const targetMidi = (n) => n.midi + S.transpose + octShift();

// ---------- çalma ----------
function play() {
  if (!S.song || S.playing) return;
  const ctx = ensureCtx();
  ctx.resume();
  startMic();
  if (S.pos >= S.song.duration - 0.1) seek(0);
  const set = S.shifted[verKey(S.transpose, S.speed)];
  S.sources = [];
  const t0 = ctx.currentTime + 0.05;
  for (const k of ["inst", "voc"]) {
    if (!set[k]) continue;
    const src = ctx.createBufferSource();
    src.buffer = set[k];
    src.connect(S.gains[k]);
    src.start(t0, S.pos / S.speed); // yavaş tamponda aynı an daha ileride
    S.sources.push(src);
  }
  S.startCtx = t0; S.startPos = S.pos; S.playing = true;
  $("playBtn").textContent = "⏸ Durdur";
  document.dispatchEvent(new CustomEvent("calma", { detail: { playing: true } })); // kayit.js
}
function stop() {
  for (const s of S.sources) { try { s.stop(); } catch (_) {} }
  S.sources = [];
  const was = S.playing;
  if (S.playing) S.pos = songTime();
  S.playing = false;
  $("playBtn").textContent = "▶ Başlat";
  if (was) document.dispatchEvent(new CustomEvent("calma", { detail: { playing: false } })); // kayit.js
}
function songTime() {
  if (!S.playing) return S.pos;
  return Math.max(0, S.startPos + (S.ctx.currentTime - S.startCtx) * S.speed);
}
function seek(t) {
  const was = S.playing;
  stop();
  S.pos = Math.max(0, Math.min(t, S.song ? S.song.duration : 0));
  resetFrom(S.pos);
  if (was) play();
}
// t'den sonraki skorları ve izleri sil (geri sarınca yeniden puanlansın)
function resetFrom(t) {
  if (!S.song) return;
  S.song.notes.forEach((n, i) => { if (n.end > t) S.stats[i] = { hit: 0, total: 0 }; });
  S.trail = S.trail.filter((p) => p.t < t);
  updatePhraseStats();
}
$("playBtn").onclick = () => (S.playing ? stop() : play());
$("seek").oninput = (e) => seek(+e.target.value);
$("loopBtn").onclick = toggleLoop;
function toggleLoop() {
  if (!S.song) return;
  if (S.loop) { S.loop = null; }
  else {
    const t = songTime();
    let idx = S.song.phrases.findIndex((p) => t < p.b + 0.5);
    if (idx < 0) idx = S.song.phrases.length - 1;
    setLoop(idx);
    return;
  }
  $("loopBtn").classList.toggle("on", !!S.loop);
  renderPhraseHighlight();
}
function setLoop(idx) {
  const p = S.song.phrases[idx];
  S.loop = { a: Math.max(0, p.a - (p.pre ?? 1.0)), b: p.b + (p.post ?? 0.6), idx };
  $("loopBtn").classList.add("on");
  seek(S.loop.a);
  renderPhraseHighlight();
}
function applyVolumes() {
  if (!S.gains.inst) return;
  S.gains.inst.gain.value = +$("volInst").value;
  S.gains.voc.gain.value = Math.pow(+$("volVoc").value, 2); // kısık ayarlarda daha ince kontrol
}
$("volInst").oninput = () => { applyVolumes(); save(); };
$("volVoc").oninput = () => { applyVolumes(); save(); };
$("lat").oninput = () => { S.latencyMs = +$("lat").value; $("latVal").textContent = S.latencyMs + " ms"; save(); };
$("gate").oninput = () => { S.gate = +$("gate").value; save(); };
$("zoom").oninput = () => { S.pxPerSec = +$("zoom").value; save(); };
$("showF0").onchange = save;
$("autoLat").onclick = () => {
  const L = findLag();
  if (L == null) { alert("Senkronu bulmak için önce en az 15-20 saniye şarkıyla birlikte söylemelisin."); return; }
  $("lat").value = Math.round((S.latencyMs - (L * 1000) / S.speed) / 10) * 10; // L şarkı zamanında, gecikme gerçek zamanda
  $("lat").oninput();
};
// Son söylenenleri şarkıcının çizgisiyle karşılaştırıp en iyi zaman kaymasını bul
function findLag() {
  if (!S.song || !S.song.f0.length) return null;
  const pts = S.trail.slice(-1500), f0 = S.song.f0, hop = S.song.hop, shift = S.transpose + octShift();
  if (pts.length < 300) return null;
  let best = null;
  for (let L = -0.3; L <= 0.5; L += 0.01) {
    let ok = 0, n = 0;
    for (const p of pts) {
      const v = f0[Math.round((p.t + L) / hop)];
      if (!v) continue;
      n++;
      let d = p.midi - (v + shift);
      if (S.octave === "free") d -= 12 * Math.round(d / 12);
      if (Math.abs(d) < 0.5) ok++;
    }
    if (n > 200 && (!best || ok / n > best.r)) best = { L, r: ok / n };
  }
  return best && best.r > 0.4 ? best.L : null;
}
$("lat").oninput(); $("gate").oninput(); $("zoom").oninput();

document.addEventListener("keydown", (e) => {
  if (e.target.tagName === "SELECT" || e.target.tagName === "INPUT" && e.target.type !== "range") return;
  if (e.code === "Space") { e.preventDefault(); S.playing ? stop() : play(); }
  else if (e.code === "ArrowRight") { e.preventDefault(); seek(songTime() + 5); }
  else if (e.code === "ArrowLeft") { e.preventDefault(); seek(songTime() - 5); }
  else if (e.code === "KeyL") toggleLoop();
  else if (e.code === "BracketLeft") setSpeed(wantSpeed - 0.1);
  else if (e.code === "BracketRight") setSpeed(wantSpeed + 0.1);
});

// ---------- mikrofon ve perde bulma ----------
async function startMic() {
  if (S.mic) return;
  try {
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false },
    });
    S.mic = S.ctx.createMediaStreamSource(stream);
    S.analyser = S.ctx.createAnalyser();
    S.analyser.fftSize = 2048;
    S.micBuf = new Float32Array(S.analyser.fftSize);
    S.mic.connect(S.analyser);
  } catch (err) {
    alert("Mikrofona erişilemedi: " + err.message + "\nTarayıcının adres çubuğundaki mikrofon iznini kontrol et. Sayfa ya https adresinden ya da baslat dosyasıyla (localhost) açılmalı.");
  }
}

// YIN perde bulma. Dönen değer: { hz, conf } ya da null
function yin(buf, sr) {
  const minHz = 70, maxHz = 1100;
  const tauMax = Math.min(Math.floor(sr / minHz), buf.length >> 1);
  const tauMin = Math.floor(sr / maxHz);
  const W = buf.length - tauMax;
  const d = yin.d && yin.d.length === tauMax + 1 ? yin.d : (yin.d = new Float32Array(tauMax + 1));
  d[0] = 1;
  let running = 0;
  for (let tau = 1; tau <= tauMax; tau++) {
    let s = 0;
    for (let i = 0; i < W; i++) { const x = buf[i] - buf[i + tau]; s += x * x; }
    running += s;
    d[tau] = running > 0 ? (s * tau) / running : 1;
  }
  let tau = -1;
  for (let t = tauMin; t <= tauMax; t++) {
    if (d[t] < 0.15) {
      while (t + 1 <= tauMax && d[t + 1] < d[t]) t++;
      tau = t; break;
    }
  }
  if (tau < 0) { // eşik altına inmediyse en derin çukur yeterince derinse onu al
    let mi = tauMin;
    for (let t = tauMin; t <= tauMax; t++) if (d[t] < d[mi]) mi = t;
    if (d[mi] > 0.3) return null;
    tau = mi;
  }
  // parabolik ara değer
  const a = d[tau - 1] ?? d[tau], b = d[tau], c = d[tau + 1] ?? d[tau];
  const den = a + c - 2 * b;
  const shift = den !== 0 ? (a - c) / (2 * den) : 0;
  return { hz: sr / (tau + shift), conf: 1 - b };
}

const recent = [];
let lastFrameT = null;
function analyse() {
  if (!S.analyser) return null;
  S.analyser.getFloatTimeDomainData(S.micBuf);
  let rms = 0;
  for (const x of S.micBuf) rms += x * x;
  rms = Math.sqrt(rms / S.micBuf.length);
  const level = Math.min(1, Math.max(0, (20 * Math.log10(rms + 1e-9) + 60) / 60)); // -60..0 dB -> 0..1
  $("meter").firstElementChild.style.width = level * 100 + "%";
  $("meter").firstElementChild.style.background = level >= S.gate ? COLORS.good : "#556";
  if (level < S.gate) { recent.length = 0; return null; }
  const r = yin(S.micBuf, S.ctx.sampleRate);
  if (!r) { recent.length = 0; return null; }
  const m = 69 + 12 * Math.log2(r.hz / 440);
  recent.push(m); if (recent.length > 3) recent.shift();
  const sorted = [...recent].sort((x, y) => x - y);
  return sorted[sorted.length >> 1]; // son 3 ölçümün medyanı
}

function noteAt(t) {
  const notes = S.song.notes;
  let lo = 0, hi = notes.length - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (notes[mid].end <= t) lo = mid + 1;
    else if (notes[mid].start > t) hi = mid - 1;
    else return mid;
  }
  return -1;
}

// Sungu hedefe göre değerlendir; serbest oktavda en yakın oktava katla
function judge(sung, target) {
  let diff = (sung - target) * 100;
  let shown = sung;
  if (S.octave === "free") {
    const k = Math.round(diff / 1200);
    diff -= k * 1200; shown = sung - 12 * k;
  }
  const a = Math.abs(diff);
  const cls = a <= S.tol ? "good" : a <= Math.max(100, S.tol * 2) ? "near" : "bad";
  return { cents: diff, shown, cls };
}

// Zamanlamada küçük kaymaları affet: ts çevresindeki notalardan en uygununa göre değerlendir
function judgeNear(sung, ts) {
  const notes = S.song.notes;
  let best = null;
  const from = Math.max(0, nextNote(ts - TIMING_GRACE) - 1);
  for (let i = from; i < notes.length && notes[i].start <= ts + TIMING_GRACE; i++) {
    if (notes[i].end < ts - TIMING_GRACE) continue;
    const j = judge(sung, targetMidi(notes[i]));
    if (!best || Math.abs(j.cents) < Math.abs(best.cents)) best = j;
  }
  // Şarkıcının kendi çizgisine (kayma, vibrato) uyuyorsa da doğru say
  if (best && Math.abs(best.cents) > S.tol && S.song.f0.length) {
    const f0 = S.song.f0, hop = S.song.hop, shift = S.transpose + octShift();
    for (let dt = -TIMING_GRACE; dt <= TIMING_GRACE + 1e-6; dt += 0.02) {
      const v = f0[Math.round((ts + dt) / hop)];
      if (!v) continue;
      const j = judge(sung, v + shift);
      if (Math.abs(j.cents) <= S.tol) return { ...j, cents: 0, viaLine: true };
    }
  }
  return best;
}
function nextNote(t) {
  const notes = S.song.notes;
  let lo = 0, hi = notes.length;
  while (lo < hi) { const m = (lo + hi) >> 1; if (notes[m].start < t) lo = m + 1; else hi = m; }
  return lo;
}

function tick() {
  const now = songTime();
  if (S.playing && S.song) {
    if (S.loop && now >= S.loop.b) { seek(S.loop.a); }
    else if (now >= S.song.duration) { stop(); S.pos = S.song.duration; showResult(); }
  }
  const t = songTime();
  if (S.song) {
    // söylenen sesin ait olduğu şarkı anı: çıkış gecikmesi + giriş/analiz payı + kullanıcı ayarı
    const lag = (S.ctx?.outputLatency || S.ctx?.baseLatency || 0) + FIXED_LATENCY + S.latencyMs / 1000;
    const ts = t - lag * S.speed; // gecikme gerçek saniye; yavaşta şarkı zamanında daha kısa
    const sung = S.mic ? analyse() : null;
    const idx = noteAt(ts);
    const target = idx >= 0 ? targetMidi(S.song.notes[idx]) : null;
    S.cur = { target, sung, cents: null, ts };
    const dt = lastFrameT == null ? 0 : Math.min(0.1, Math.max(0, ts - lastFrameT));
    lastFrameT = S.playing ? ts : null;
    if (sung != null) {
      let p = { t: ts, midi: sung, cls: "free" };
      const j = judgeNear(sung, ts);
      if (j) {
        p = { t: ts, midi: j.shown, cls: j.cls };
        S.cur.cents = j.cents; S.cur.shown = j.shown;
      }
      if (S.playing) S.trail.push(p);
    }
    // şarkıcının da ses vermediği anlar (ünsüz, nefes) puana katılmaz
    const refVoiced = !S.song.f0.length || [-0.04, 0, 0.04].some((d) => S.song.f0[Math.round((ts + d) / S.song.hop)] > 0);
    if (S.playing && idx >= 0 && dt > 0 && refVoiced && ts > S.song.notes[idx].start + 0.04) {
      const st = S.stats[idx];
      st.total += dt;
      if (S.cur.cents != null && Math.abs(S.cur.cents) <= S.tol) st.hit += dt;
      const d = (S.dbg ||= { hit: 0, voiceless: 0, off: 0 });
      d[sung == null ? "voiceless" : Math.abs(S.cur.cents) <= S.tol ? "hit" : "off"] += dt;
    }
    updateHud(t);
  }
  draw(t);
  requestAnimationFrame(tick);
}

// ---------- arayüz ----------
const fmt = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;
let lastPhraseUpdate = 0;
function updateHud(t) {
  $("time").textContent = `${fmt(t)} / ${fmt(S.song.duration)}`;
  if (document.activeElement !== $("seek")) $("seek").value = t;
  const { target, sung, cents } = S.cur;
  $("target").textContent = target != null ? noteName(Math.round(target)) : "–";
  const shown = S.cur.shown ?? sung;
  $("yours").textContent = sung != null ? noteName(Math.round(shown)) : "–";
  const h = $("hint");
  if (cents != null) {
    const a = Math.abs(cents);
    const cls = a <= S.tol ? "good" : a <= Math.max(100, S.tol * 2) ? "near" : "bad";
    h.style.color = COLORS[cls];
    h.textContent = a <= S.tol ? "✓ Tam" : cents < 0 ? (a > 150 ? "↑ Çok pes" : "↑ Biraz pes") : (a > 150 ? "↓ Çok tiz" : "↓ Biraz tiz");
    $("yours").style.color = COLORS[cls];
  } else {
    h.style.color = ""; $("yours").style.color = "";
    h.textContent = S.playing ? (target != null ? "Söyle" : "…") : "–";
  }
  const tot = S.stats.reduce((a, s) => a + s.total, 0), hit = S.stats.reduce((a, s) => a + s.hit, 0);
  $("score").textContent = tot > 0.5 ? `%${Math.round((100 * hit) / tot)}` : "–";
  if (performance.now() - lastPhraseUpdate > 400) { lastPhraseUpdate = performance.now(); updatePhraseStats(); renderPhraseHighlight(); }
}

function renderPhrases() {
  const box = $("phrases");
  box.innerHTML = "";
  S.song.phrases.forEach((p, i) => {
    const el = document.createElement("div");
    el.className = "phrase";
    el.innerHTML = `<span>${phraseName(i)} <span class="t">${fmt(p.a)}–${fmt(p.b)}</span></span><span class="p">–</span><div class="bar"><i></i></div>`;
    el.onclick = () => { if (S.loop) setLoop(i); else seek(Math.max(0, p.a - (p.pre ?? 1))); };
    box.appendChild(el);
  });
}
const phraseName = (i) => S.song.phrases[i].label || `Bölüm ${i + 1}`;
function phraseScore(p) {
  let hit = 0, tot = 0;
  for (let i = p.first; i <= p.last; i++) { hit += S.stats[i].hit; tot += S.stats[i].total; }
  return tot > 0.3 ? hit / tot : null;
}
function updatePhraseStats() {
  if (!S.song) return;
  const els = $("phrases").children;
  S.song.phrases.forEach((p, i) => {
    const el = els[i]; if (!el) return;
    const sc = phraseScore(p);
    el.querySelector(".p").textContent = sc == null ? "–" : `%${Math.round(sc * 100)}`;
    const bar = el.querySelector(".bar i");
    bar.style.width = sc == null ? "0" : sc * 100 + "%";
    bar.style.background = sc == null ? "" : sc >= 0.7 ? COLORS.good : sc >= 0.4 ? COLORS.near : COLORS.bad;
  });
}
function renderPhraseHighlight() {
  if (!S.song) return;
  const t = songTime();
  const cur = S.loop ? S.loop.idx : S.song.phrases.findIndex((p) => t >= p.a - 1 && t <= p.b + 0.5);
  [...$("phrases").children].forEach((el, i) => {
    const on = i === cur;
    if (on && !el.classList.contains("cur")) el.scrollIntoView({ block: "nearest" });
    el.classList.toggle("cur", on);
  });
}
function showResult() {
  const tot = S.stats.reduce((a, s) => a + s.total, 0), hit = S.stats.reduce((a, s) => a + s.hit, 0);
  $("resTitle").textContent = S.song.raw.exercise ? "Egzersiz bitti" : "Şarkı bitti";
  $("resTotal").textContent = tot > 0 ? `%${Math.round((100 * hit) / tot)}` : "ölçülemedi";
  const weak = S.song.phrases.map((p, i) => ({ i, s: phraseScore(p) })).filter((x) => x.s != null)
    .sort((a, b) => a.s - b.s).slice(0, 3);
  $("resWeak").textContent = weak.length ? "En çok zorlandığın bölümler: " + weak.map((w) => `${phraseName(w.i)} (%${Math.round(w.s * 100)})`).join(", ") : "";
  $("result").classList.remove("hidden");
}
$("resClose").onclick = () => $("result").classList.add("hidden");
function busy(msg, sub) {
  $("busy").classList.toggle("hidden", !msg);
  if (msg) { $("busyMsg").textContent = msg; $("busySub").textContent = sub || ""; }
}

// ---------- çizim ----------
const cv = $("cv"), g = cv.getContext("2d");
function draw(t) {
  const dpr = window.devicePixelRatio || 1;
  const W = cv.clientWidth, H = cv.clientHeight;
  if (cv.width !== Math.round(W * dpr) || cv.height !== Math.round(H * dpr)) { cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr); }
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  g.fillStyle = "#14161b"; g.fillRect(0, 0, W, H);
  if (!S.song) return;

  const notes = S.song.notes;
  const shift = S.transpose + octShift();
  let lo = Infinity, hi = -Infinity;
  for (const n of notes) { lo = Math.min(lo, n.midi); hi = Math.max(hi, n.midi); }
  lo += shift - 3; hi += shift + 3;
  const gutter = 44;
  const rowH = (H - 10 - Sozler.band()) / (hi - lo + 1);
  const y = (m) => 5 + (hi - m + 0.5) * rowH;
  const pps = S.pxPerSec;
  const nowX = gutter + (W - gutter) * NOW_X;
  const x = (tt) => nowX + (tt - t) * pps;
  const tMin = t - (nowX - gutter) / pps, tMax = t + (W - nowX) / pps;

  // satırlar
  g.font = "11px system-ui, sans-serif"; g.textBaseline = "middle";
  for (let m = Math.ceil(lo); m <= hi; m++) {
    const black = [1, 3, 6, 8, 10].includes(((m % 12) + 12) % 12);
    g.fillStyle = black ? "#181b21" : "#1b1e25";
    g.fillRect(gutter, y(m) - rowH / 2, W - gutter, rowH);
    if (m % 12 === 0) { g.fillStyle = "#2c313b"; g.fillRect(gutter, y(m) + rowH / 2 - 1, W - gutter, 1); }
    if (rowH >= 9 || m % 12 === 0) { g.fillStyle = m % 12 === 0 ? "#c9cfd9" : "#7c8596"; g.fillText(noteName(m), 6, y(m)); }
  }

  // döngü alanı
  if (S.loop) {
    g.fillStyle = "rgba(106,167,255,.06)";
    g.fillRect(Math.max(gutter, x(S.loop.a)), 0, x(S.loop.b) - Math.max(gutter, x(S.loop.a)), H);
  }

  // hedef notalar
  const curIdx = noteAt(t);
  for (let i = 0; i < notes.length; i++) {
    const n = notes[i];
    if (n.end < tMin || n.start > tMax) continue;
    const st = S.stats[i];
    const x0 = Math.max(gutter, x(n.start)), x1 = x(n.end);
    if (x1 <= gutter) continue;
    let fill = "#3a5a8c";
    if (n.end < t && st.total > 0.05) {
      const r = st.hit / st.total;
      fill = r >= 0.7 ? "#2a6e49" : r >= 0.4 ? "#7a6a2e" : "#7a3434";
    }
    if (i === curIdx) fill = "#5a8fe0";
    g.fillStyle = fill;
    roundRect(x0, y(n.midi + shift) - rowH * 0.42, x1 - x0, rowH * 0.84, Math.min(5, rowH * 0.3));
    if (x1 - x0 > 26 && rowH > 11) {
      g.fillStyle = "rgba(255,255,255,.75)"; g.fillText(noteName(n.midi + shift), x0 + 4, y(n.midi + shift));
    }
  }

  // şarkı sözleri (json'da varsa): heceler çubukların altında, o anki satır en altta
  Sozler.draw({ g, t, x, tMin, tMax, gutter, W, H, under: (tt) => {
    let i = noteAt(tt);
    if (i < 0) i = Math.min(notes.length - 1, nextNote(tt));
    return y(notes[i].midi + shift) + rowH * 0.42;
  } });

  // şarkıcının gerçek perde çizgisi
  if ($("showF0").checked && S.song.f0.length) {
    const hop = S.song.hop, f0 = S.song.f0;
    g.strokeStyle = "rgba(255,255,255,.22)"; g.lineWidth = 1.2; g.beginPath();
    let pen = false;
    const i0 = Math.max(0, Math.floor(tMin / hop)), i1 = Math.min(f0.length - 1, Math.ceil(tMax / hop));
    for (let i = i0; i <= i1; i++) {
      const v = f0[i];
      if (!v) { pen = false; continue; }
      const px = x(i * hop), py = y(v + shift);
      if (px < gutter) { pen = false; continue; }
      pen ? g.lineTo(px, py) : g.moveTo(px, py); pen = true;
    }
    g.stroke();
  }

  // senin sesin
  for (const p of S.trail) {
    if (p.t < tMin || p.t > tMax) continue;
    const px = x(p.t);
    if (px < gutter) continue;
    g.fillStyle = p.cls === "free" ? "#9aa3b5" : COLORS[p.cls];
    g.fillRect(px - 1.5, y(p.midi) - 1.5, 3, 3);
  }

  // şimdi çizgisi ve anlık nokta
  g.fillStyle = "rgba(255,255,255,.5)"; g.fillRect(nowX - 1, 0, 2, H);
  if (S.cur.sung != null) {
    const shown = S.cur.shown ?? S.cur.sung;
    const cls = S.cur.cents == null ? null : Math.abs(S.cur.cents) <= S.tol ? "good" : Math.abs(S.cur.cents) <= Math.max(100, S.tol * 2) ? "near" : "bad";
    g.fillStyle = cls ? COLORS[cls] : "#c8cfdc";
    g.beginPath(); g.arc(x(S.cur.ts), y(shown), 7, 0, Math.PI * 2); g.fill();
  }
}
function roundRect(x0, y0, w, h, r) {
  g.beginPath();
  g.moveTo(x0 + r, y0); g.arcTo(x0 + w, y0, x0 + w, y0 + h, r); g.arcTo(x0 + w, y0 + h, x0, y0 + h, r);
  g.arcTo(x0, y0 + h, x0, y0, r); g.arcTo(x0, y0, x0 + w, y0, r); g.closePath(); g.fill();
}

// ---------- başlat ----------
scanFolder();
requestAnimationFrame(tick);
window.__S = S; // test ve hata ayıklama için

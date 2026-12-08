"use strict";
// Isınma ve egzersiz modu: gam, arpej, siren gibi hazır egzersizler ve öğretmenin verdiği,
// nota nota yazılan egzersizler. Egzersiz her turda yarım ses yükselir (ya da iner).
// mp3 yok: piyano altyapısı ve rehber ses tarayıcıda üretilir (OfflineAudioContext).
// Üretilen "şarkı" app.js'teki loadSong'a verilir; kayan ekran, puanlama ve bölümler aynen çalışır.

(() => {
  const SR = 44100;
  const CUE_BEATS = 2;   // her turdan önce yeni kök sesin çalındığı süre (vuruş)
  const GAP_BEATS = 1;   // turlar arası nefes (vuruş)
  const STORE = "sanPratigiEgzersiz";

  // ---------- hazır egzersizler ----------
  // i: kök sese göre yarım ses, d: vuruş, to: kayarak varılan yarım ses (siren), rest: sus
  const N = (i, d = 1) => ({ i, d });
  const seq = (arr, last = 2) => arr.map((i, k) => N(i, k === arr.length - 1 ? last : 1));
  const BUILTIN = [
    { id: "gam5", name: "Beşli gam (1-2-3-4-5-4-3-2-1)", pattern: seq([0, 2, 4, 5, 7, 5, 4, 2, 0]) },
    { id: "gam5m", name: "Minör beşli gam (1-2-♭3-4-5-4-♭3-2-1)", pattern: seq([0, 2, 3, 5, 7, 5, 3, 2, 0]) },
    { id: "gam8", name: "Majör gam, bir oktav (1…8…1)", pattern: seq([0, 2, 4, 5, 7, 9, 11, 12, 11, 9, 7, 5, 4, 2, 0]) },
    { id: "arp3", name: "Arpej (1-3-5-3-1)", pattern: seq([0, 4, 7, 4, 0]) },
    { id: "arp8", name: "Oktav arpeji (1-3-5-8-5-3-1)", pattern: seq([0, 4, 7, 12, 7, 4, 0]) },
    { id: "stacc", name: "Kesik arpej (1-3-5-8-5-3-1, staccato)",
      pattern: [0, 4, 7, 12, 7, 4, 0].flatMap((i, k, a) => (k < a.length - 1 ? [N(i, 0.5), { rest: true, d: 0.5 }] : [N(i, 2)])) },
    { id: "okt", name: "Oktav sıçraması (1-8-1)", pattern: [N(0, 1), N(12, 1), N(0, 2)] },
    { id: "siren", name: "Siren (1 ↗ 8 ↘ 1, kayarak)", pattern: [{ i: 0, to: 12, d: 4 }, { i: 12, to: 0, d: 4 }] },
    { id: "uzun", name: "Uzun ton (1, 4 vuruş)", pattern: [N(0, 4)] },
  ];

  // ---------- öğretmenin egzersizi: yazım ----------
  // "Do Re Mi Fa Sol:2"  ya da  "C4 E4 G4 C5 G4 E4 C4:2"  ya da  "Do3~Do4:4"  (~ kayarak), "-" sus.
  // Oktav yazılmazsa bir önceki notaya en yakın oktav alınır (ilk nota 4. oktav).
  // ":2" iki vuruş, ":1/2" ya da ":0.5" yarım vuruş. "|" ölçü çizgisi olarak yok sayılır.
  const SOLFEJ = { do: 0, re: 2, mi: 4, fa: 5, sol: 7, la: 9, si: 11, c: 0, d: 2, e: 4, f: 5, g: 7, a: 9, b: 11, h: 11 };
  const NOTE_RE = /^(sol|do|re|mi|fa|la|si|[a-h])(#|♯|b|♭)?(-?\d)?$/i;
  function parseDur(s) {
    if (s == null || s === "") return 1;
    const m = s.match(/^(\d+(?:[.,]\d+)?)(?:\/(\d+))?$/);
    if (!m) return NaN;
    const v = parseFloat(m[1].replace(",", ".")) / (m[2] ? +m[2] : 1);
    return v > 0 && v <= 16 ? v : NaN;
  }
  function parseNote(s, prev) {
    const m = s.match(NOTE_RE);
    if (!m) return null;
    const pc = SOLFEJ[m[1].toLowerCase()] + (m[2] ? (/[#♯]/.test(m[2]) ? 1 : -1) : 0);
    if (m[3] != null) return 12 * (+m[3] + 1) + pc;
    const ref = prev ?? 60;
    let best = null;
    for (let o = 0; o <= 8; o++) { const v = 12 * (o + 1) + pc; if (best == null || Math.abs(v - ref) < Math.abs(best - ref)) best = v; }
    return best;
  }
  // Dönen: { base, pattern } ya da { error }
  function parseExercise(text) {
    const tokens = text.replace(/[|,;]/g, " ").split(/\s+/).filter(Boolean);
    const abs = [];
    let prev = null;
    for (const tok of tokens) {
      const [body, durS, extra] = tok.split(":");
      const d = parseDur(durS);
      if (extra != null || Number.isNaN(d)) return { error: `"${tok}" anlaşılmadı: süre ":2" ya da ":1/2" gibi yazılmalı.` };
      if (/^[-_]+$/.test(body)) { abs.push({ rest: true, d }); continue; }
      const parts = body.split("~");
      if (parts.length > 2) return { error: `"${tok}" anlaşılmadı: kayma iki nota arasında olur, ör. Do4~Sol4.` };
      const a = parseNote(parts[0], prev);
      const b = parts[1] != null ? parseNote(parts[1], a) : null;
      if (a == null || (parts[1] != null && b == null)) return { error: `"${tok}" bir nota değil. Örnek: Do4, Re#, Sib3, C4, F#4.` };
      abs.push(b != null ? { m: a, to: b, d } : { m: a, d });
      prev = b ?? a;
    }
    const first = abs.find((x) => !x.rest);
    if (!first) return { error: "En az bir nota yazmalısın." };
    const base = first.m;
    const pattern = abs.map((x) => (x.rest ? x : x.to != null ? { i: x.m - base, to: x.to - base, d: x.d } : { i: x.m - base, d: x.d }));
    return { base, pattern };
  }

  // ---------- egzersizi zaman çizelgesine dök ----------
  // Dönen: { raw (app.js'in json biçimi), events (ses üretimi için) }
  function build(pattern, roots, bpm) {
    const beat = 60 / bpm;
    const notes = [], phrases = [], cues = [], tones = [];
    let t = 0.5;
    for (const root of roots) {
      const cueStart = t;
      cues.push({ t, root, d: CUE_BEATS * beat * 0.9 });
      t += CUE_BEATS * beat;
      const first = notes.length;
      for (const el of pattern) {
        const dur = el.d * beat;
        if (el.rest) { t += dur; continue; }
        const m0 = root + el.i;
        if (el.to != null && el.to !== el.i) {
          // kayma: ekranda yarım ses basamakları, rehber ses ve şarkıcı çizgisi düz kayar
          const m1 = root + el.to, n = Math.abs(m1 - m0), dir = Math.sign(m1 - m0), seg = dur / (n + 1);
          for (let k = 0; k <= n; k++) notes.push({ start: t + k * seg, end: t + (k + 1) * seg - (k === n ? 0.03 : 0), midi: m0 + dir * k });
          tones.push({ t, end: t + dur - 0.03, m0, m1, edge: seg / 2 });
        } else {
          const end = t + dur - Math.min(0.06, dur * 0.2);
          notes.push({ start: t, end, midi: m0 });
          tones.push({ t, end, m0, m1: m0, edge: 0 });
        }
        t += dur;
      }
      if (notes.length > first) {
        const a = notes[first].start, b = notes.at(-1).end;
        phrases.push({ first, last: notes.length - 1, a, b, pre: a - cueStart + 0.1, post: GAP_BEATS * beat * 0.5, label: "Kök " + noteName(root) });
      }
      t += GAP_BEATS * beat;
    }
    const duration = t + 0.5;
    // şarkıcı çizgisi (f0_midi): puanlamada kaymaları ve "ses var mı" kontrolünü sağlar
    const hop = 0.01, f0 = new Array(Math.ceil(duration / hop)).fill(0);
    for (const s of tones) {
      for (let i = Math.ceil(s.t / hop); i * hop < s.end; i++) {
        const tt = i * hop;
        let v = s.m0;
        if (s.m1 !== s.m0) {
          const g0 = s.t + s.edge, g1 = s.end - s.edge;
          v = tt <= g0 ? s.m0 : tt >= g1 ? s.m1 : s.m0 + ((s.m1 - s.m0) * (tt - g0)) / (g1 - g0);
        }
        f0[i] = Math.round(v * 100) / 100;
      }
    }
    return { raw: { exercise: true, hop, notes, f0_midi: f0, phrases }, cues, tones, duration };
  }

  // ---------- ses üretimi ----------
  const hz = (m) => 440 * Math.pow(2, (m - 69) / 12);
  function wave(ctx, amps) {
    const re = new Float32Array(amps.length + 1), im = new Float32Array(amps.length + 1);
    amps.forEach((a, k) => (im[k + 1] = a));
    return ctx.createPeriodicWave(re, im);
  }
  // Piyanoya benzer vuruşlu ses: kök sesi (tur başında) ve egzersizin notaları
  async function renderPiano(plan) {
    const ctx = new OfflineAudioContext(1, Math.ceil(plan.duration * SR), SR);
    const out = ctx.createDynamicsCompressor(); out.connect(ctx.destination);
    const master = ctx.createGain(); master.gain.value = 0.5; master.connect(out);
    const pw = wave(ctx, [1, 0.55, 0.32, 0.2, 0.12, 0.08, 0.05, 0.03]);
    const strike = (m, t, d, vel) => {
      const o = ctx.createOscillator(), f = ctx.createBiquadFilter(), gn = ctx.createGain();
      o.setPeriodicWave(pw); o.frequency.value = hz(m);
      f.type = "lowpass"; f.Q.value = 0.3;
      f.frequency.setValueAtTime(Math.min(12000, hz(m) * 10), t);
      f.frequency.setTargetAtTime(hz(m) * 2.5, t, 0.25);
      const g = gn.gain;
      g.setValueAtTime(0, t); g.linearRampToValueAtTime(vel, t + 0.006);
      g.setTargetAtTime(vel * 0.35, t + 0.006, 0.35);
      g.setTargetAtTime(0, t + d, 0.07);
      o.connect(f); f.connect(gn); gn.connect(master);
      o.start(t); o.stop(t + d + 0.5);
    };
    for (const c of plan.cues) for (const [m, v] of [[c.root - 12, 0.35], [c.root, 0.4], [c.root + 7, 0.25], [c.root + 12, 0.25]]) strike(m, c.t, c.d, v);
    for (const s of plan.tones) {
      strike(s.m0, s.t, s.m1 === s.m0 ? s.end - s.t : 0.25, 0.45);
      if (s.m1 !== s.m0) strike(s.m1, s.end - s.edge * 2, 0.3, 0.35);
    }
    return ctx.startRendering();
  }
  // Rehber ses: notayı sürekli ve tam perdede veren yumuşak bir "ses" (sirende kayar)
  async function renderGuide(plan) {
    const ctx = new OfflineAudioContext(1, Math.ceil(plan.duration * SR), SR);
    const master = ctx.createGain(); master.gain.value = 0.55; master.connect(ctx.destination);
    const pw = wave(ctx, [1, 0.45, 0.22, 0.1, 0.05]);
    for (const s of plan.tones) {
      const o = ctx.createOscillator(), gn = ctx.createGain();
      o.setPeriodicWave(pw);
      o.frequency.setValueAtTime(hz(s.m0), s.t);
      if (s.m1 !== s.m0) {
        o.frequency.setValueAtTime(hz(s.m0), s.t + s.edge);
        o.frequency.exponentialRampToValueAtTime(hz(s.m1), s.end - s.edge);
      }
      const g = gn.gain;
      g.setValueAtTime(0, s.t); g.linearRampToValueAtTime(0.6, s.t + 0.03);
      g.setValueAtTime(0.6, s.end - 0.03); g.linearRampToValueAtTime(0, s.end);
      o.connect(gn); gn.connect(master);
      o.start(s.t); o.stop(s.end + 0.05);
    }
    return ctx.startRendering();
  }

  // ---------- ayarlar ve öğretmen egzersizleri ----------
  const st = Object.assign({ ex: "gam5", start: 48, steps: 5, dir: "updown", bpm: 100, custom: [] }, JSON.parse(localStorage.getItem(STORE) || "{}"));
  const persist = () => localStorage.setItem(STORE, JSON.stringify(st));
  const findEx = (id) => {
    if (id.startsWith("c:")) {
      const c = st.custom.find((x) => x.name === id.slice(2));
      if (!c) return null;
      const p = parseExercise(c.text);
      return p.error ? null : { id, name: c.name, pattern: p.pattern, base: p.base, custom: c };
    }
    return BUILTIN.find((x) => x.id === id) || null;
  };
  function rootsFor(start, steps, dir) {
    const up = Array.from({ length: steps + 1 }, (_, k) => start + k);
    if (dir === "down") return up.map((m) => 2 * start - m);
    if (dir === "updown") return [...up, ...up.slice(0, -1).reverse()];
    return up;
  }

  // ---------- arayüz ----------
  const css = document.createElement("style");
  css.textContent = `
    #egz .box { max-width: 620px; width: calc(100% - 40px); max-height: calc(100% - 30px); overflow-y: auto; }
    #egz .row { display: grid; grid-template-columns: 150px 1fr; gap: 8px 12px; align-items: center; margin: 10px 0; }
    #egz .row label { color: var(--dim); }
    #egz input[type=text], #egz textarea { background: var(--bg); color: var(--text); border: 1px solid var(--line); border-radius: 6px; padding: 6px 10px; font: inherit; width: 100%; }
    #egz textarea { min-height: 64px; resize: vertical; font-family: ui-monospace, Menlo, Consolas, monospace; }
    #egz .btns { display: flex; gap: 8px; justify-content: flex-end; margin-top: 14px; flex-wrap: wrap; }
    #egz details { border-top: 1px solid var(--line); margin-top: 14px; padding-top: 10px; }
    #egz summary { cursor: pointer; font-weight: 600; }
    #egz .ok { color: var(--good); } #egz .err { color: var(--bad); }
    #egz code { background: var(--line); border-radius: 4px; padding: 0 4px; }`;
  document.head.appendChild(css);

  const btn = document.createElement("button");
  btn.id = "egzBtn"; btn.textContent = "Egzersiz…"; btn.title = "Isınma ve egzersizler: gam, arpej, siren, öğretmeninin egzersizleri";
  $("fileBtn").after(btn);

  const noteOpts = Array.from({ length: 37 }, (_, k) => 36 + k).map((m) => `<option value="${m}">${noteName(m)}</option>`).join("");
  const panel = document.createElement("div");
  panel.id = "egz"; panel.className = "overlay hidden";
  panel.innerHTML = `<div class="box">
    <h3>Isınma ve egzersiz</h3>
    <p>Egzersiz her turda yarım ses yükselir. Her turdan önce piyano yeni kök sesi çalar. Notalar aynı kayan ekranda puanlanır;
       sağdaki listede her tur ayrı bir bölümdür.</p>
    <div class="row"><label for="egzSel">Egzersiz</label><select id="egzSel"></select></div>
    <div class="row"><label for="egzStart">Başlangıç (kök) notası</label><select id="egzStart">${noteOpts}</select></div>
    <div class="row"><label for="egzSteps">Kaç yarım ses yükselsin</label><span><input id="egzSteps" type="number" min="0" max="24" style="width:70px">
      <select id="egzDir"><option value="up">yukarı</option><option value="updown">yukarı, sonra geri in</option><option value="down">aşağı insin</option></select></span></div>
    <div class="row"><label for="egzBpm">Tempo (vuruş/dk)</label><input id="egzBpm" type="number" min="40" max="200" step="5" style="width:70px"></div>
    <p id="egzSum" style="font-size:12px"></p>
    <div class="btns"><button id="egzDel" class="hidden">Bu egzersizi sil</button><span class="spacer"></span><button id="egzClose">Kapat</button><button id="egzGo" class="primary">Başlat</button></div>
    <details id="egzCustom">
      <summary>Öğretmenimin egzersizi</summary>
      <p>Notaları sırayla yaz. <code>Do Re Mi Fa Sol Fa Mi Re Do:2</code> ya da <code>C4 E4 G4 C5 G4 E4 C4:2</code>.
         <code>:2</code> iki vuruş, <code>:1/2</code> yarım vuruş; <code>-</code> sus; <code>Do4~Do5:4</code> kayarak çıkış (siren).
         Diyez <code>#</code>, bemol <code>b</code> (ör. <code>Sib</code>, <code>F#4</code>). Oktav yazmazsan önceki notaya en yakın olanı alınır.
         Yazdığın ilk nota başlangıç notası olur; sonra yukarıdan değiştirebilirsin.</p>
      <div class="row"><label for="egzName">Ad</label><input id="egzName" type="text" placeholder="ör. Hocanın 1-3-5 egzersizi"></div>
      <div class="row" style="align-items:start"><label for="egzText">Notalar</label><textarea id="egzText" spellcheck="false" placeholder="Do Mi Sol Mi Do:2"></textarea></div>
      <p id="egzCheck" style="font-size:12px"></p>
      <div class="btns"><button id="egzSave">Kaydet</button></div>
    </details>
  </div>`;
  $("stage").appendChild(panel);

  function fillSelect() {
    const sel = $("egzSel");
    sel.innerHTML = `<optgroup label="Hazır">${BUILTIN.map((e) => `<option value="${e.id}">${e.name}</option>`).join("")}</optgroup>` +
      (st.custom.length ? `<optgroup label="Öğretmenimin">${st.custom.map((c) => `<option value="c:${esc(c.name)}">${esc(c.name)}</option>`).join("")}</optgroup>` : "");
    sel.value = findEx(st.ex) ? st.ex : "gam5";
  }
  const esc = (s) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
  function readForm() {
    st.ex = $("egzSel").value;
    st.start = +$("egzStart").value;
    st.steps = Math.max(0, Math.min(24, Math.round(+$("egzSteps").value || 0)));
    st.dir = $("egzDir").value;
    st.bpm = Math.max(40, Math.min(200, +$("egzBpm").value || 100));
    persist();
  }
  function summary() {
    const ex = findEx($("egzSel").value);
    if (!ex) { $("egzSum").textContent = ""; return; }
    const start = +$("egzStart").value, steps = Math.max(0, Math.round(+$("egzSteps").value || 0));
    const roots = rootsFor(start, steps, $("egzDir").value);
    const ints = ex.pattern.filter((x) => !x.rest).flatMap((x) => [x.i, x.to ?? x.i]);
    const lo = Math.min(...roots) + Math.min(...ints), hi = Math.max(...roots) + Math.max(...ints);
    const beats = ex.pattern.reduce((a, x) => a + x.d, 0) + CUE_BEATS + GAP_BEATS;
    const secs = Math.round((roots.length * beats * 60) / (+$("egzBpm").value || 100));
    $("egzSum").textContent = `${roots.length} tur, kök ${noteName(roots[0])} → ${noteName(Math.max(...roots))}. Ses aralığı ${noteName(lo)}–${noteName(hi)}, yaklaşık ${fmt(secs)}.`;
    $("egzDel").classList.toggle("hidden", !ex.custom);
  }
  function syncForm() {
    fillSelect();
    $("egzStart").value = st.start; $("egzSteps").value = st.steps; $("egzDir").value = st.dir; $("egzBpm").value = st.bpm;
    summary();
  }
  function onPick() {
    const ex = findEx($("egzSel").value);
    if (ex?.custom) {
      $("egzStart").value = ex.base;
      $("egzName").value = ex.custom.name; $("egzText").value = ex.custom.text; checkText();
    }
    summary();
  }
  function checkText() {
    const text = $("egzText").value.trim(), el = $("egzCheck");
    if (!text) { el.textContent = ""; el.className = ""; return null; }
    const p = parseExercise(text);
    if (p.error) { el.textContent = p.error; el.className = "err"; return null; }
    const pitched = p.pattern.filter((x) => !x.rest);
    const beats = p.pattern.reduce((a, x) => a + x.d, 0);
    const ints = pitched.flatMap((x) => [x.i, x.to ?? x.i]);
    el.textContent = `✓ ${pitched.length} nota, ${+beats.toFixed(2)} vuruş, ${noteName(p.base + Math.min(...ints))}–${noteName(p.base + Math.max(...ints))}`;
    el.className = "ok";
    return p;
  }
  $("egzSel").onchange = onPick;
  for (const id of ["egzStart", "egzSteps", "egzDir", "egzBpm"]) $(id).oninput = summary;
  $("egzText").oninput = checkText;
  $("egzSave").onclick = () => {
    const name = $("egzName").value.trim(), text = $("egzText").value.trim();
    if (!name) { $("egzCheck").textContent = "Egzersize bir ad ver."; $("egzCheck").className = "err"; return; }
    const p = checkText();
    if (!p) return;
    const old = st.custom.find((c) => c.name === name);
    if (old) old.text = text; else st.custom.push({ name, text });
    st.ex = "c:" + name; st.start = p.base;
    persist(); syncForm(); onPick();
  };
  $("egzDel").onclick = () => {
    const ex = findEx($("egzSel").value);
    if (!ex?.custom || !confirm(`"${ex.name}" silinsin mi?`)) return;
    st.custom = st.custom.filter((c) => c !== ex.custom);
    st.ex = "gam5"; persist(); syncForm();
  };
  const open = () => { syncForm(); panel.classList.remove("hidden"); };
  const close = () => panel.classList.add("hidden");
  btn.onclick = open;
  $("egzClose").onclick = close;
  $("egzGo").onclick = () => { readForm(); close(); ensureCtx(); start(); };

  // ---------- egzersizi yükle ----------
  let last = null;
  async function start() {
    const ex = findEx(st.ex);
    if (!ex) return;
    const roots = rootsFor(st.start, st.steps, st.dir);
    const label = `Egzersiz: ${ex.name}`;
    busy("Egzersiz hazırlanıyor…", ex.name);
    try {
      const plan = build(ex.pattern, roots, st.bpm);
      const [instBuf, vocBuf] = await Promise.all([renderPiano(plan), renderGuide(plan)]);
      last = label;
      const sel = $("songSel");
      sel.querySelector('option[value="__egz"]')?.remove();
      const o = document.createElement("option");
      o.value = "__egz"; o.textContent = label;
      sel.appendChild(o);
      await loadSong(label, { raw: plan.raw, instBuf, vocBuf });
      sel.value = "__egz";
      if (S.song?.raw === plan.raw) play();
    } catch (err) {
      console.error(err);
      busy(null);
      alert("Egzersiz hazırlanamadı: " + err.message);
    }
  }
  // Şarkı listesinde egzersiz seçilirse son ayarlarla yeniden kur
  const songChange = $("songSel").onchange;
  $("songSel").onchange = (e) => {
    if (e.target.value === "__egz") { if (last) start(); return; }
    songChange(e);
  };

  window.__egz = { parseExercise, build, rootsFor, BUILTIN }; // test için
})();

"use strict";
// Ses aralığı testi (C1) ve otomatik ton önerisi (C2).
// app.js'ten sonra yüklenir; onun ortak parçalarını kullanır: S, $, ensureCtx, startMic, yin, noteName,
// stop, setTranspose, resetFrom, wantT. Ortak dosyalara dokunuş: index.html'de bir <script>, app.js'te
// şarkı yüklenince atılan "sarkiyuklendi" olayı.

(() => {
  const ARALIK_KEY = "sanAralik";
  const MIDI_MIN = 38, MIDI_MAX = 84;   // YIN'in (70-1100 Hz) güvenle ölçtüğü aralık: D2-C6
  const SIREN_SURE = 20;                // siren kaydının en uzun süresi (sn)
  const GAM_TON = 1.0, GAM_DINLE = 2.6; // gamda örnek nota süresi ve söyleme penceresi (sn)
  const GAM_TUT = 0.6;                  // notayı bu kadar tutturmak "rahat" sayılır (sn)
  const GAM_CENT = 60;                  // gamda kabul edilen sapma (cent)

  // ---------- profil ----------
  function aralikOku() {
    try { const v = JSON.parse(localStorage.getItem(ARALIK_KEY) || "{}"); return { olcumler: v.olcumler || [] }; }
    catch (_) { return { olcumler: [] }; }
  }
  function aralikYaz(v) { localStorage.setItem(ARALIK_KEY, JSON.stringify(v)); }
  function sonProfil() { return aralikOku().olcumler.at(-1) || null; }
  const tarihYaz = (ms) => new Date(ms).toLocaleDateString("tr-TR", { day: "numeric", month: "short", year: "numeric" });
  const yarimSes = (n) => `${n} yarım ses`;

  // ---------- şarkının gerçekte söylenen aralığı ----------
  // Ham en pes / en tiz nota, ayıklamadaki hatalar ve süs notaları yüzünden yanıltıcı. Notaları süreleriyle
  // ağırlıklandırıp yüzdelik alıyoruz: %10-%90 "çekirdek" aralık, %2-%98 "uçlar" (kısa süslemeler hariç).
  function sarkiAraligi(notes) {
    const ns = notes.filter((n) => n.end > n.start).map((n) => ({ m: n.midi, d: n.end - n.start })).sort((a, b) => a.m - b.m);
    const top = ns.reduce((a, n) => a + n.d, 0);
    if (!ns.length || top <= 0) return null;
    const yuzde = (p) => {
      let acc = 0;
      for (const n of ns) { acc += n.d; if (acc >= p * top) return n.m; }
      return ns.at(-1).m;
    };
    return {
      p2: yuzde(0.02), p10: yuzde(0.1), p50: yuzde(0.5), p90: yuzde(0.9), p98: yuzde(0.98),
      min: ns[0].m, max: ns.at(-1).m,
    };
  }

  // ---------- ton önerisi ----------
  // Şarkı aralığını kişinin rahat aralığına en iyi oturtan ton (−6..+6) ve oktav (−1, 0, +1).
  // Ceza: çekirdek aralığın taşması çok, uçların taşması orta; ortalanma, ton miktarı ve oktav değişimi az.
  // Ton değişimi müziği de kaydırır ve sesi biraz bozar; bu yüzden gerekmedikçe küçük tutulur.
  function tonOner(sa, prof, serbestOktav) {
    const tas = (a, b) => Math.max(0, prof.pes - a) + Math.max(0, b - prof.tiz);
    const merkezK = (prof.pes + prof.tiz) / 2, merkezS = (sa.p10 + sa.p90) / 2;
    let en = null;
    for (const o of [-1, 0, 1]) for (let t = -6; t <= 6; t++) {
      const s = t + 12 * o;
      const cekirdek = tas(sa.p10 + s, sa.p90 + s), uc = tas(sa.p2 + s, sa.p98 + s);
      const ceza = 10 * cekirdek + 3 * uc + 0.3 * Math.abs(merkezS + s - merkezK) + 0.4 * Math.abs(t) + (serbestOktav ? 0 : 0.5 * Math.abs(o));
      if (!en || ceza < en.ceza - 1e-9) en = { t, o, s, ceza, cekirdek, uc };
    }
    return en;
  }

  // ---------- öneri rozeti (başlıkta, Ton denetiminin yanında) ----------
  const oneriEl = document.createElement("span");
  oneriEl.className = "ctrl aralik-oneri";
  $("tVal").closest(".ctrl").after(oneriEl);
  const araBtn = document.createElement("button");
  araBtn.textContent = "Ses aralığım";
  araBtn.title = "Siren ve gamla en pes ve en tiz rahat notanı ölç; şarkılar için ton önerisi buna göre yapılır";
  araBtn.onclick = () => testAc();
  $("dirInfo").before(araBtn);

  let sonOneri = null;
  function oneriGuncelle() {
    oneriEl.innerHTML = "";
    oneriEl.title = "";
    sonOneri = null;
    if (!S.song || S.song.raw.exercise) return; // egzersizler (egzersiz.js) zaten sesin aralığında kurulur
    const sa = sarkiAraligi(S.song.raw.notes);
    if (!sa) return;
    const prof = sonProfil();
    const sarkiMetni = `Şarkının söylenen aralığı (sürelere göre %10-%90): ${noteName(sa.p10)}-${noteName(sa.p90)}` +
      ` · uçlar (%2-%98): ${noteName(sa.p2)}-${noteName(sa.p98)} · ham en pes/en tiz: ${noteName(sa.min)}-${noteName(sa.max)}`;
    if (!prof) {
      const b = document.createElement("button");
      b.textContent = "Ton önerisi için aralığını ölç";
      b.onclick = () => testAc();
      oneriEl.title = sarkiMetni;
      oneriEl.append(b);
      return;
    }
    const serbest = S.octave === "free";
    const o = tonOner(sa, prof, serbest);
    sonOneri = o;
    const kayS = S.transpose + (serbest ? 0 : 12 * +S.octave);
    const simdi = { cekirdek: Math.max(0, prof.pes - (sa.p10 + kayS)) + Math.max(0, sa.p90 + kayS - prof.tiz) };
    const ayni = wantT === o.t && (serbest || +S.octave === o.o);
    let uyari = "";
    if (o.cekirdek > 0) uyari = ` En uygun tonda bile şarkının çekirdek aralığı senin rahat aralığından ${yarimSes(o.cekirdek)} taşıyor.`;
    else if (o.uc > 0) uyari = ` Birkaç uç nota rahat aralığının ${yarimSes(o.uc)} dışında kalıyor.`;
    oneriEl.title = `${sarkiMetni}\nSenin rahat aralığın: ${noteName(prof.pes)}-${noteName(prof.tiz)} (${tarihYaz(prof.tarih)} ölçümü).${uyari}`;
    const etiket = document.createElement("span");
    if (ayni) {
      etiket.textContent = o.cekirdek > 0 ? "⚠ En uygun tondasın" : "✓ Aralığına uygun";
      etiket.style.color = o.cekirdek > 0 ? "var(--near)" : "var(--good)";
      oneriEl.append(etiket);
      return;
    }
    const isaret = (n) => (n > 0 ? "+" : n < 0 ? "−" : "") + Math.abs(n);
    let metin = `Öneri: Ton ${isaret(o.t)}`;
    if (!serbest && o.o !== +S.octave) metin += `, Oktav ${isaret(o.o)}`;
    etiket.textContent = metin;
    if (simdi.cekirdek > 0) etiket.style.color = "var(--near)";
    const b = document.createElement("button");
    b.textContent = "Uygula";
    b.className = "primary";
    b.onclick = () => oneriUygula(o);
    oneriEl.append(etiket, b);
  }
  function oneriUygula(o) {
    if (S.octave !== "free" && +S.octave !== o.o) {
      $("octSel").value = String(o.o);
      S.octave = String(o.o);
      resetFrom(0);
    }
    setTranspose(o.t);
    oneriGuncelle();
  }
  document.addEventListener("sarkiyuklendi", oneriGuncelle);
  // Ton/oktav elle değişince rozet güncel kalsın
  let izlenen = "";
  setInterval(() => {
    const k = `${S.song?.name}|${wantT}|${S.octave}|${aralikOku().olcumler.length}`;
    if (k !== izlenen) { izlenen = k; oneriGuncelle(); }
  }, 400);

  // ---------- test penceresi ----------
  const stil = document.createElement("style");
  stil.textContent = `
    .aralik-oneri button { padding: 4px 9px; }
    #aralikPen { position: fixed; inset: 0; z-index: 20; display: flex; align-items: center; justify-content: center; background: rgba(10,12,16,.86); }
    #aralikPen .box { background: var(--panel); border: 1px solid var(--line); border-radius: 10px; padding: 20px 24px; width: min(620px, 94vw); max-height: 92vh; overflow-y: auto; }
    #aralikPen h3 { margin: 0 0 10px; }
    #aralikPen p { color: var(--dim); margin: 6px 0; }
    #aralikPen .satir { display: flex; gap: 8px; flex-wrap: wrap; margin-top: 14px; }
    #aralikPen .buyuk { font-size: 40px; font-weight: 700; text-align: center; margin: 10px 0 2px; }
    #aralikPen .orta { text-align: center; color: var(--dim); min-height: 1.4em; }
    #aralikPen .ibre { position: relative; height: 10px; background: var(--line); border-radius: 5px; margin: 10px 0; }
    #aralikPen .ibre i { position: absolute; top: -3px; width: 4px; height: 16px; border-radius: 2px; background: var(--dim); }
    #aralikPen .ibre b { position: absolute; left: 50%; top: -5px; width: 2px; height: 20px; background: var(--text); opacity: .5; }
    #aralikPen .dolum { height: 6px; background: var(--line); border-radius: 3px; overflow: hidden; }
    #aralikPen .dolum i { display: block; height: 100%; width: 0; background: var(--good); }
    #aralikPen canvas { width: 100%; height: 150px; background: var(--bg); border-radius: 6px; }
    #aralikPen table { width: 100%; border-collapse: collapse; margin-top: 8px; font-size: 13px; }
    #aralikPen td, #aralikPen th { padding: 4px 6px; border-bottom: 1px solid var(--line); text-align: left; }
    #aralikPen th { color: var(--dim); font-weight: 600; }
    #aralikPen .ayar { display: inline-flex; align-items: center; gap: 4px; }
    #aralikPen .ayar b { min-width: 3em; text-align: center; font-size: 20px; }
  `;
  document.head.append(stil);

  const pen = document.createElement("div");
  pen.id = "aralikPen";
  pen.className = "hidden";
  pen.innerHTML = '<div class="box"></div>';
  document.body.append(pen);
  const kutu = pen.firstElementChild;
  let testIptal = null; // çalışan adımı durdurmak için

  function testAc() {
    stop();
    pen.classList.remove("hidden");
    girisGoster();
  }
  function testKapat() {
    if (testIptal) testIptal();
    pen.classList.add("hidden");
    oneriGuncelle();
  }
  // Pencere açıkken uygulamanın kısayolları (boşluk = başlat vb.) çalışmasın
  window.addEventListener("keydown", (e) => {
    if (pen.classList.contains("hidden")) return;
    if (e.code === "Escape") testKapat();
    if (["Space", "ArrowLeft", "ArrowRight", "KeyL"].includes(e.code) && e.target.tagName !== "BUTTON") e.preventDefault();
    e.stopPropagation();
  }, true);

  function dugme(metin, fn, birincil) {
    const b = document.createElement("button");
    b.textContent = metin; b.onclick = fn;
    if (birincil) b.className = "primary";
    return b;
  }
  function sayfa(html, dugmeler) {
    kutu.innerHTML = html;
    const s = document.createElement("div");
    s.className = "satir";
    s.append(...dugmeler);
    kutu.append(s);
  }

  function girisGoster() {
    const v = aralikOku();
    const p = v.olcumler.at(-1);
    sayfa(`
      <h3>Ses aralığı testi</h3>
      ${p ? `<p>Şu anki rahat aralığın: <b>${noteName(p.pes)}-${noteName(p.tiz)}</b> (${yarimSes(p.tiz - p.pes)}, ${tarihYaz(p.tarih)}).</p>` : ""}
      <p>İki adım, toplam 2-3 dakika:</p>
      <p><b>1. Siren:</b> Rahat bir "vuu" sesiyle en pesten en tize kayarak çık, sonra geri in. Zorlamadan, iki üç kez.</p>
      <p><b>2. Gam:</b> Bir nota çalar, sen aynı notayı söylersin. Önce aşağı, sonra yukarı yarım ses yarım ses ilerler.
         Sesin zorlanmaya, kısılmaya başladığı yerde <b>Rahat değil</b>'e bas. Ulaşabildiğin değil, <b>rahat</b> söyleyebildiğin aralık ölçülür.</p>
      <p>Sessiz bir yerde dene. Örnek notayı hoparlörden duyman sorun değil; o çalarken mikrofon dinlenmez.</p>
      ${v.olcumler.length ? '<h3 style="margin-top:16px">Geçmiş</h3><canvas id="araGrafik"></canvas>' + gecmisTablo(v.olcumler) : ""}
    `, [dugme("Teste başla", sirenBasla, true), dugme("Kapat", testKapat)]);
    if (v.olcumler.length) { gecmisCiz($("araGrafik"), v.olcumler); gecmisSilBagla(); }
  }

  function gecmisTablo(ol) {
    const ilk = ol[0];
    const satirlar = ol.map((o, i) => {
      const fark = i ? (o.tiz - o.pes) - (ilk.tiz - ilk.pes) : null;
      return `<tr><td>${tarihYaz(o.tarih)}</td><td><b>${noteName(o.pes)}-${noteName(o.tiz)}</b></td><td>${o.tiz - o.pes}</td>` +
        `<td>${o.sirenPes != null ? noteName(o.sirenPes) + "-" + noteName(o.sirenTiz) : "–"}</td>` +
        `<td>${fark == null ? "" : fark > 0 ? `<span style="color:var(--good)">+${fark}</span>` : fark}</td>` +
        `<td><button data-sil="${i}" title="Bu ölçümü sil" style="padding:1px 7px">×</button></td></tr>`;
    }).reverse().join("");
    return `<table><tr><th>Tarih</th><th>Rahat aralık</th><th>Yarım ses</th><th>Siren (uçlar)</th><th>İlk ölçüme göre</th><th></th></tr>${satirlar}</table>`;
  }
  function gecmisSilBagla() {
    for (const b of kutu.querySelectorAll("[data-sil]")) b.onclick = () => {
      const v = aralikOku();
      v.olcumler.splice(+b.dataset.sil, 1);
      aralikYaz(v);
      girisGoster();
    };
  }
  // Her ölçüm bir dikey çubuk: koyu = siren uçları, renkli = rahat aralık. Zamanla genişleme göze görünür.
  function gecmisCiz(c, ol) {
    const dpr = window.devicePixelRatio || 1, W = c.clientWidth, H = c.clientHeight;
    c.width = W * dpr; c.height = H * dpr;
    const x = c.getContext("2d");
    x.scale(dpr, dpr);
    let lo = Infinity, hi = -Infinity;
    for (const o of ol) { lo = Math.min(lo, o.pes, o.sirenPes ?? o.pes); hi = Math.max(hi, o.tiz, o.sirenTiz ?? o.tiz); }
    lo -= 2; hi += 2;
    const sol = 36, y = (m) => H - 8 - ((m - lo) / (hi - lo)) * (H - 16);
    x.font = "11px system-ui"; x.textBaseline = "middle";
    for (let m = Math.ceil(lo); m <= hi; m++) {
      if (m % 12 !== 0 && m % 12 !== 7) continue; // C ve G çizgileri
      x.fillStyle = m % 12 === 0 ? "#2c313b" : "#22262e";
      x.fillRect(sol, y(m), W - sol, 1);
      x.fillStyle = "#8a93a3"; x.fillText(noteName(m), 2, y(m));
    }
    const n = ol.length, bw = Math.min(28, (W - sol - 10) / n * 0.6);
    ol.forEach((o, i) => {
      const cx = sol + ((i + 0.5) / n) * (W - sol);
      if (o.sirenPes != null) { x.fillStyle = "#3a4150"; x.fillRect(cx - bw / 2, y(o.sirenTiz + 0.5), bw, y(o.sirenPes - 0.5) - y(o.sirenTiz + 0.5)); }
      x.fillStyle = i === n - 1 ? "#6aa7ff" : "#4a6e9e";
      x.fillRect(cx - bw / 3, y(o.tiz + 0.5), (bw * 2) / 3, y(o.pes - 0.5) - y(o.tiz + 0.5));
    });
  }

  // ---------- mikrofon okuma ----------
  let okuBuf = null;
  function perdeOku() {
    if (!S.analyser) return null;
    if (!okuBuf || okuBuf.length !== S.analyser.fftSize) okuBuf = new Float32Array(S.analyser.fftSize);
    S.analyser.getFloatTimeDomainData(okuBuf);
    let rms = 0;
    for (const v of okuBuf) rms += v * v;
    rms = Math.sqrt(rms / okuBuf.length);
    const seviye = Math.min(1, Math.max(0, (20 * Math.log10(rms + 1e-9) + 60) / 60));
    if (seviye < Math.min(S.gate, 0.35)) return { seviye, midi: null };
    const r = yin(okuBuf, S.ctx.sampleRate);
    if (!r || r.conf < 0.8) return { seviye, midi: null };
    return { seviye, midi: 69 + 12 * Math.log2(r.hz / 440) };
  }
  async function mikHazir() {
    const ctx = ensureCtx();
    await ctx.resume();
    await startMic();
    return !!S.analyser;
  }
  // fn(dt) her 25 ms'de bir çağrılır; testIptal ile durur
  function dongu(fn) {
    let son = performance.now();
    const id = setInterval(() => { const s = performance.now(); fn((s - son) / 1000); son = s; }, 25);
    return () => clearInterval(id);
  }

  // ---------- 1. adım: siren ----------
  async function sirenBasla() {
    if (!(await mikHazir())) return;
    const kayit = [];
    let sure = 0, son3 = [];
    sayfa(`
      <h3>1. Siren</h3>
      <p>"vuu" sesiyle en pesten en tize kayarak çık, sonra geri in. İki üç kez yap, bitince <b>Bitti</b>'ye bas.</p>
      <div class="buyuk" id="araNota">–</div>
      <div class="orta" id="araUc">En pes – · En tiz –</div>
      <div class="dolum"><i id="araSure"></i></div>
    `, [dugme("Bitti", () => bitir(), true), dugme("Vazgeç", () => { durdur(); girisGoster(); })]);
    const durdur = dongu((dt) => {
      sure += dt;
      $("araSure").style.width = Math.min(100, (sure / SIREN_SURE) * 100) + "%";
      const o = perdeOku();
      if (!o || o.midi == null || o.midi < MIDI_MIN - 1 || o.midi > MIDI_MAX + 1) { son3 = []; $("araNota").textContent = "–"; return; }
      son3.push(o.midi); if (son3.length > 3) son3.shift();
      if (son3.length < 3) return;
      const m = [...son3].sort((a, b) => a - b)[1];
      kayit.push(m);
      $("araNota").textContent = noteName(Math.round(m));
      const s = [...kayit].sort((a, b) => a - b);
      $("araUc").textContent = `En pes ${noteName(Math.round(s[Math.floor(s.length * 0.03)]))} · En tiz ${noteName(Math.round(s[Math.floor(s.length * 0.97)]))}`;
      if (sure >= SIREN_SURE) bitir();
    });
    testIptal = durdur;
    function bitir() {
      durdur(); testIptal = null;
      if (kayit.length < 40) { // ~1 sn'den az ses
        sayfa(`<h3>1. Siren</h3><p>Yeterince ses duyamadım. Mikrofon iznini ve altta "Mikrofon" eşiğini kontrol edip yeniden dene.</p>`,
          [dugme("Yeniden dene", sirenBasla, true), dugme("Geri", girisGoster)]);
        return;
      }
      const s = kayit.sort((a, b) => a - b);
      const q = (p) => Math.round(s[Math.min(s.length - 1, Math.floor(s.length * p))]);
      const siren = { pes: q(0.03), tiz: q(0.97), orta: q(0.5) };
      gamBasla(siren);
    }
  }

  // ---------- 2. adım: gam ----------
  function tonCal(midi, sn) {
    const ctx = S.ctx, t = ctx.currentTime + 0.02;
    const osc = ctx.createOscillator(), g2 = ctx.createGain();
    osc.type = "triangle";
    osc.frequency.value = 440 * Math.pow(2, (midi - 69) / 12);
    g2.gain.setValueAtTime(0, t);
    g2.gain.linearRampToValueAtTime(0.3, t + 0.04);
    g2.gain.setValueAtTime(0.3, t + sn - 0.15);
    g2.gain.linearRampToValueAtTime(0, t + sn);
    osc.connect(g2); g2.connect(ctx.destination);
    osc.start(t); osc.stop(t + sn + 0.05);
    return osc;
  }
  function gamBasla(siren) {
    // Sirenin ortasından başla; aşağı in, sonra ortanın bir üstünden yukarı çık.
    const bas = Math.max(MIDI_MIN, Math.min(MIDI_MAX, siren.orta));
    const sonuc = { pes: null, tiz: null };
    let yon = -1, nota = bas, deneme = 0, iptal = false, osc = null, durdur = null;

    sayfa(`
      <h3>2. Gam <span id="araYon" style="color:var(--dim);font-weight:400"></span></h3>
      <p id="araYonerge">Dinle…</p>
      <div class="buyuk" id="araHedef">–</div>
      <div class="orta" id="araSen">&nbsp;</div>
      <div class="ibre"><b></b><i id="araIbre" style="left:50%"></i></div>
      <div class="dolum"><i id="araTut"></i></div>
      <p class="orta" id="araDurum" style="margin-top:10px"></p>
    `, [
      dugme("Rahat değil", () => sinir(), true),
      dugme("Tekrar çal", () => adim(true)),
      dugme("Vazgeç", () => { bitir(); girisGoster(); }),
    ]);
    const bitir = () => { iptal = true; durdur?.(); try { osc?.stop(); } catch (_) {} testIptal = null; };
    testIptal = bitir;

    function yazYon() {
      $("araYon").textContent = yon < 0 ? "· aşağı" : "· yukarı";
      $("araDurum").textContent = `Rahat: ${sonuc.pes != null ? noteName(sonuc.pes) : "?"} - ${sonuc.tiz != null ? noteName(sonuc.tiz) : "?"}`;
    }
    // Rahat değil: bu yönde sınır bulundu
    function sinir() {
      durdur?.(); try { osc?.stop(); } catch (_) {}
      if (yon < 0) { yon = 1; nota = bas + 1; deneme = 0; adim(); }
      else tamam();
    }
    function basarili() {
      if (yon < 0) sonuc.pes = nota; else { sonuc.tiz = nota; if (sonuc.pes == null) sonuc.pes = nota; }
      if (sonuc.tiz == null && yon < 0 && nota === bas) sonuc.tiz = bas;
      deneme = 0;
      nota += yon;
      if (nota < MIDI_MIN || nota > MIDI_MAX) { $("araYonerge").textContent = "Ölçebildiğim sınıra geldin."; return setTimeout(sinir, 900); }
      setTimeout(() => adim(), 500);
    }
    function basarisiz() {
      deneme++;
      if (deneme < 2) { $("araYonerge").textContent = "Tutturamadım, bir daha deneyelim."; setTimeout(() => adim(true), 900); }
      else sinir();
    }
    function adim(tekrar) {
      if (iptal) return;
      durdur?.(); try { osc?.stop(); } catch (_) {}
      yazYon();
      $("araHedef").textContent = noteName(nota);
      $("araHedef").style.color = "";
      $("araSen").innerHTML = "&nbsp;";
      $("araTut").style.width = "0";
      $("araYonerge").textContent = tekrar ? "Tekrar dinle…" : "Dinle…";
      osc = tonCal(nota, GAM_TON);
      const basla = setTimeout(dinle, GAM_TON * 1000 + 80);
      durdur = () => clearTimeout(basla);
    }
    function dinle() {
      if (iptal) return;
      $("araYonerge").textContent = "Şimdi söyle";
      let gecen = 0, tut = 0;
      durdur = dongu((dt) => {
        gecen += dt;
        const o = perdeOku();
        if (o && o.midi != null) {
          let c = (o.midi - nota) * 100;
          $("araSen").textContent = `Sen: ${noteName(Math.round(o.midi))} (${c > 0 ? "+" : ""}${Math.round(c)} cent)`;
          const iyi = Math.abs(c) <= GAM_CENT;
          $("araIbre").style.left = 50 + Math.max(-48, Math.min(48, c / 4)) + "%";
          $("araIbre").style.background = iyi ? "var(--good)" : Math.abs(c) <= 150 ? "var(--near)" : "var(--bad)";
          if (iyi) tut += dt;
          $("araTut").style.width = Math.min(100, (tut / GAM_TUT) * 100) + "%";
        }
        if (tut >= GAM_TUT) { durdur(); $("araHedef").style.color = "var(--good)"; basarili(); }
        else if (gecen >= GAM_DINLE) { durdur(); basarisiz(); }
      });
    }
    function tamam() {
      bitir();
      let { pes, tiz } = sonuc;
      if (pes == null || tiz == null) { // gam hiç tutmadıysa sirenden tahmin et (uçlardan biraz içeride)
        pes = pes ?? Math.min(siren.orta, siren.pes + 2);
        tiz = tiz ?? Math.max(siren.orta, siren.tiz - 2);
      }
      sonucGoster({ pes, tiz, sirenPes: siren.pes, sirenTiz: siren.tiz, gam: sonuc.pes != null && sonuc.tiz != null });
    }
    adim();
  }

  // ---------- sonuç ve kayıt ----------
  function sonucGoster(r) {
    const ayar = (k) => `<span class="ayar"><button data-k="${k}" data-d="-1">−</button><b id="ara_${k}">${noteName(r[k])}</b><button data-k="${k}" data-d="1">+</button></span>`;
    const yaz = () => { $("ara_pes").textContent = noteName(r.pes); $("ara_tiz").textContent = noteName(r.tiz); $("araGenis").textContent = yarimSes(r.tiz - r.pes); };
    sayfa(`
      <h3>Sonuç</h3>
      <p>Rahat aralığın:</p>
      <div style="display:flex;gap:18px;align-items:center;justify-content:center;margin:8px 0">
        <span>En pes ${ayar("pes")}</span><span>En tiz ${ayar("tiz")}</span>
      </div>
      <p class="orta">Genişlik: <b id="araGenis"></b> · Siren uçları: ${noteName(r.sirenPes)}-${noteName(r.sirenTiz)}</p>
      ${r.gam ? "" : "<p>Gam adımı tamamlanmadığı için aralık sirenden tahmin edildi; istersen elle düzelt.</p>"}
      <p>İstersen kaydetmeden önce ± ile düzeltebilirsin. Ton önerileri bu aralığa göre yapılır.</p>
    `, [dugme("Kaydet", () => {
      const v = aralikOku();
      v.olcumler.push({ tarih: Date.now(), pes: r.pes, tiz: r.tiz, sirenPes: r.sirenPes, sirenTiz: r.sirenTiz });
      aralikYaz(v);
      oneriGuncelle();
      girisGoster();
    }, true), dugme("Baştan", sirenBasla), dugme("Kaydetmeden kapat", testKapat)]);
    for (const b of kutu.querySelectorAll("[data-k]")) b.onclick = () => {
      const k = b.dataset.k, d = +b.dataset.d;
      r[k] = Math.max(MIDI_MIN - 6, Math.min(MIDI_MAX + 6, r[k] + d));
      if (r.pes > r.tiz) r[k === "pes" ? "tiz" : "pes"] = r[k];
      yaz();
    };
    yaz();
  }

  window.__aralik = { sarkiAraligi, tonOner, aralikOku, sonProfil }; // test ve başka modüller için
})();

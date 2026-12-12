"use strict";
// Performans kaydı: söylerken mikrofondaki sesin ile duyduğun altyapı birlikte kaydedilir,
// sonra "Kayıtlar" penceresinden dinlenir, indirilir ya da silinir. Kayıtlar tarayıcıda saklanır (IndexedDB).
//
// Kayıt, o an kulaklıktan duyduğun sesi alır: ton, hız, bölüm tekrarı ve egzersizler kendiliğinden uyar.
// Şarkı durdurulunca kayıt da duraklar, devam edince sürer; şarkı bitince kayıt kendiliğinden kapanır.
// Senin sesin kulaklıktaki müzikten biraz geç gelir (çıkış + giriş gecikmesi). Bu yüzden kayda giden
// altyapı, ekrandaki "Senkron" ayarıyla aynı gecikme kadar geciktirilir; sesin ile müzik kayıtta üst üste oturur.
// app.js'ten sonra yüklenir; onun ortak parçalarını kullanır: S, $, DB, ensureCtx, startMic, play, stop, fmt, busy.

(() => {
  const AYAR = "sanPratigiKayit";
  const LISTE = "kayitListesi";      // DB'de kayıtların bilgileri (dizi)
  const KAYIT = (id) => "kayit:" + id; // DB'de kaydın sesi (Blob)
  const ayar = Object.assign({ altyapi: 0.7, ses: 1.2, rehber: false }, JSON.parse(localStorage.getItem(AYAR) || "{}"));
  const ayarSakla = () => localStorage.setItem(AYAR, JSON.stringify(ayar));

  // Tarayıcının kaydedebildiği biçim: Chrome/Edge/Firefox webm (opus), Safari mp4 (aac)
  const BICIM = typeof MediaRecorder === "undefined" ? null
    : ["audio/webm;codecs=opus", "audio/mp4", "audio/webm", "audio/ogg;codecs=opus"].find((t) => MediaRecorder.isTypeSupported(t)) || "";
  const uzanti = (tip) => (/mp4|aac/.test(tip) ? "m4a" : /ogg/.test(tip) ? "ogg" : "webm");

  // ---------- ses yolu ----------
  // altyapı (duyulan seviye) -> altyapiG -> gecikme -> hedef
  // mikrofon -> sesG -> hedef
  let yol = null;
  function yolKur() {
    const ctx = ensureCtx();
    if (!yol) {
      const hedef = ctx.createMediaStreamDestination();
      const altyapiG = ctx.createGain(), sesG = ctx.createGain(), rehberG = ctx.createGain();
      const gecikme = ctx.createDelay(1.5);
      S.gains.inst.connect(altyapiG); altyapiG.connect(gecikme);
      S.gains.voc.connect(rehberG); rehberG.connect(gecikme);
      gecikme.connect(hedef); sesG.connect(hedef);
      yol = { hedef, altyapiG, sesG, rehberG, gecikme, mic: null };
    }
    if (S.mic && yol.mic !== S.mic) { S.mic.connect(yol.sesG); yol.mic = S.mic; }
    yol.altyapiG.gain.value = ayar.altyapi;
    yol.rehberG.gain.value = ayar.rehber ? ayar.altyapi : 0;
    yol.sesG.gain.value = ayar.ses;
    // ekrandaki senkronla aynı gecikme (gerçek saniye); FIXED_LATENCY'nin içinde analiz penceresi de var, kayıt için kabaca yeter
    const lag = (ctx.outputLatency || ctx.baseLatency || 0) + FIXED_LATENCY + S.latencyMs / 1000;
    yol.gecikme.delayTime.value = Math.max(0, Math.min(1.4, lag));
    return yol;
  }

  // ---------- kayıt ----------
  let k = null; // { rec, parcalar, bilgi, sure, basla }
  async function baslat() {
    if (!S.song) return;
    if (BICIM == null) { alert("Bu tarayıcı ses kaydını desteklemiyor. Chrome, Edge ya da güncel Safari kullan."); return; }
    ensureCtx(); S.ctx.resume();
    await startMic();
    if (!S.mic) return; // izin verilmedi (startMic uyarıyı gösterdi)
    const y = yolKur();
    const rec = new MediaRecorder(y.hedef.stream, BICIM ? { mimeType: BICIM, audioBitsPerSecond: 128000 } : {});
    const parcalar = []; // son parça kayıt kapanırken gelir; k o an boş olabilir
    rec.ondataavailable = (e) => { if (e.data.size) parcalar.push(e.data); };
    k = {
      rec, parcalar, sure: 0, basla: null,
      bilgi: { sarki: S.song.name, egzersiz: !!S.song.raw.exercise, ton: S.transpose, hiz: S.speed, oktav: S.octave,
        baslangic: S.pos, tarih: Date.now() },
    };
    rec.start(1000);
    if (S.playing) k.basla = performance.now();
    else { rec.pause(); play(); }
    arayuz();
  }
  // bittiMi: şarkı sona kadar çalındı. ac: bitince Kayıtlar penceresi açılsın
  async function bitir(bittiMi, ac = true) {
    if (!k) return;
    const { rec, parcalar, bilgi } = k;
    if (k.basla != null) k.sure += (performance.now() - k.basla) / 1000;
    const sure = k.sure;
    k = null;
    arayuz();
    const bitti = new Promise((res) => (rec.onstop = res));
    rec.stop();
    await bitti;
    if (sure < 1) return; // yanlışlıkla basıldı
    const tot = S.stats.reduce((a, s) => a + s.total, 0), hit = S.stats.reduce((a, s) => a + s.hit, 0);
    const blob = new Blob(parcalar, { type: rec.mimeType || BICIM || "audio/webm" });
    const kayit = {
      ...bilgi, id: String(bilgi.tarih), sure, tip: blob.type, boyut: blob.size,
      isabet: tot > 0.5 ? Math.round((100 * hit) / tot) : null,
      tonDegisti: S.transpose !== bilgi.ton || S.speed !== bilgi.hiz, tamami: !!bittiMi,
    };
    await sakla(kayit, blob);
    sonKayit = kayit.id;
    if (bittiMi) {
      // şarkı sonu penceresine "kaydı dinle" düğmesi
      $("resKayit").classList.remove("hidden");
    } else if (ac) pencereAc(kayit.id);
  }

  document.addEventListener("calma", (e) => {
    if (!k) return;
    if (e.detail.playing) {
      if (k.rec.state === "paused") k.rec.resume();
      k.basla = performance.now();
    } else {
      if (k.rec.state === "recording") k.rec.pause();
      if (k.basla != null) { k.sure += (performance.now() - k.basla) / 1000; k.basla = null; }
      if (S.song && S.pos >= S.song.duration - 0.05) bitir(true); // şarkı bitti
    }
  });
  document.addEventListener("sarkiyuklendi", () => bitir(false, false)); // başka şarkı/egzersiz açıldı

  // ---------- saklama ----------
  let liste = [];       // en yeni başta
  const bellek = {};    // DB'ye yazılamazsa (ör. gizli sekme) sesler burada kalır
  let sonKayit = null;
  async function listeOku() {
    liste = (await DB.get(LISTE).catch(() => null)) || [];
    sayac();
  }
  async function sakla(kayit, blob) {
    liste.unshift(kayit);
    try {
      await DB.set(KAYIT(kayit.id), blob);
      await DB.set(LISTE, liste);
    } catch (err) {
      console.warn("Kayıt tarayıcıya yazılamadı, yalnız bu oturumda duracak:", err);
      bellek[kayit.id] = blob; kayit.gecici = true;
    }
    sayac();
  }
  async function sesAl(id) { return bellek[id] || DB.get(KAYIT(id)).catch(() => null); }
  async function sil(id) {
    liste = liste.filter((x) => x.id !== id);
    delete bellek[id];
    await DB.del(KAYIT(id)).catch(() => {});
    await DB.set(LISTE, liste.filter((x) => !x.gecici)).catch(() => {});
    sayac();
  }

  // ---------- arayüz ----------
  const css = document.createElement("style");
  css.textContent = `
    #kayitBtn.kayitta { background: var(--bad); border-color: var(--bad); color: #fff; font-weight: 600; }
    #kayitBtn .nokta { color: var(--bad); }
    #kayitBtn.kayitta .nokta { color: #fff; }
    #kyt .box { max-width: 640px; width: calc(100% - 40px); max-height: calc(100% - 30px); overflow-y: auto; }
    #kyt .ayar { display: grid; grid-template-columns: auto 1fr auto; gap: 6px 12px; align-items: center; margin: 8px 0 14px; }
    #kyt .ayar label { color: var(--dim); }
    #kyt .ayar input[type=range] { accent-color: var(--accent); }
    #kyt .k { border: 1px solid var(--line); border-radius: 8px; padding: 8px 10px; margin: 8px 0; }
    #kyt .k.yeni { border-color: var(--accent); }
    #kyt .k .ust { display: flex; gap: 8px; align-items: baseline; flex-wrap: wrap; }
    #kyt .k .ad { font-weight: 600; }
    #kyt .k .t { color: var(--dim); font-size: 12px; }
    #kyt .k .alt { display: flex; gap: 8px; align-items: center; margin-top: 6px; }
    #kyt .k audio { flex: 1; min-width: 0; height: 36px; }
    #kyt .btns { display: flex; gap: 8px; justify-content: flex-end; margin-top: 14px; }`;
  document.head.appendChild(css);

  const btn = document.createElement("button");
  btn.id = "kayitBtn"; btn.disabled = true;
  btn.title = "Söylerken sesini altyapıyla birlikte kaydet (R). Şarkı durunca kayıt da duraklar; bitirmek için yeniden bas";
  btn.onclick = () => (k ? bitir(false) : baslat());
  $("loopBtn").after(btn);
  const listeBtn = document.createElement("button");
  listeBtn.id = "kayitlarBtn";
  listeBtn.title = "Kaydettiğin performansları dinle, indir ya da sil";
  listeBtn.onclick = () => pencereAc();
  btn.after(listeBtn);

  // şarkı sonu penceresine düğme
  const resBtn = document.createElement("button");
  resBtn.id = "resKayit"; resBtn.className = "hidden"; resBtn.textContent = "Kaydı dinle";
  resBtn.style.marginRight = "8px";
  resBtn.onclick = () => { $("result").classList.add("hidden"); pencereAc(sonKayit); };
  $("resClose").before(resBtn);
  $("resClose").addEventListener("click", () => resBtn.classList.add("hidden"));

  function arayuz() {
    btn.disabled = !S.song;
    btn.classList.toggle("kayitta", !!k);
    if (k) {
      const s = k.sure + (k.basla != null ? (performance.now() - k.basla) / 1000 : 0);
      btn.innerHTML = `■ Kaydı bitir ${fmt(s)}` + (k.basla == null ? " (duraklatıldı)" : "");
    } else btn.innerHTML = `<span class="nokta">●</span> Kaydet`;
  }
  function sayac() { listeBtn.textContent = liste.length ? `Kayıtlar (${liste.length})` : "Kayıtlar"; }
  setInterval(() => k && arayuz(), 250);
  document.addEventListener("sarkiyuklendi", arayuz);

  const pen = document.createElement("div");
  pen.id = "kyt"; pen.className = "overlay hidden";
  pen.innerHTML = `<div class="box">
    <h3>Kayıtlarım</h3>
    <p>Kaydet düğmesiyle (ya da <kbd>R</kbd>) şarkı başlar ve sesin altyapıyla birlikte kaydedilir. Ton, hız ve bölüm tekrarı kayda aynen girer.
       Kayıtlar bu tarayıcıda saklanır; derse götürmek için indir.</p>
    <div class="ayar">
      <label for="kytAlt">Kayıtta altyapı</label><input id="kytAlt" type="range" min="0" max="1.5" step="0.05"><b id="kytAltV"></b>
      <label for="kytSes">Kayıtta sesim</label><input id="kytSes" type="range" min="0" max="3" step="0.05"><b id="kytSesV"></b>
      <label for="kytReh">Rehber vokal</label><label style="grid-column: span 2"><input id="kytReh" type="checkbox"> kayda girsin (duyduğun seviyede)</label>
    </div>
    <div id="kytListe"></div>
    <div class="btns"><button id="kytKapat" class="primary">Kapat</button></div>
  </div>`;
  $("stage").appendChild(pen);
  const yuzde = (v) => `%${Math.round(v * 100)}`;
  function ayarGoster() {
    $("kytAlt").value = ayar.altyapi; $("kytAltV").textContent = yuzde(ayar.altyapi);
    $("kytSes").value = ayar.ses; $("kytSesV").textContent = yuzde(ayar.ses);
    $("kytReh").checked = ayar.rehber;
  }
  $("kytAlt").oninput = (e) => { ayar.altyapi = +e.target.value; ayarSakla(); ayarGoster(); if (yol) yolKur(); };
  $("kytSes").oninput = (e) => { ayar.ses = +e.target.value; ayarSakla(); ayarGoster(); if (yol) yolKur(); };
  $("kytReh").onchange = (e) => { ayar.rehber = e.target.checked; ayarSakla(); if (yol) yolKur(); };
  $("kytKapat").onclick = pencereKapat;

  const urller = [];
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
  const tarihYaz = (t) => new Date(t).toLocaleString("tr-TR", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
  function ayrinti(x) {
    const p = [];
    if (!x.egzersiz) p.push(`Ton ${x.ton > 0 ? "+" : ""}${x.ton}`);
    if (x.hiz !== 1) p.push(`%${Math.round(x.hiz * 100)} hız`);
    if (x.oktav && x.oktav !== "0") p.push(x.oktav === "free" ? "serbest oktav" : `oktav ${x.oktav > 0 ? "+" : ""}${x.oktav}`);
    if (x.tonDegisti) p.push("kayıtta ton/hız değişti");
    if (x.isabet != null) p.push(`isabet %${x.isabet}`);
    if (!x.tamami && x.baslangic > 1) p.push(`başlangıç ${fmt(x.baslangic)}`);
    if (x.gecici) p.push("yalnız bu oturumda");
    return p.join(" · ");
  }
  async function pencereAc(yeni) {
    stop();
    ayarGoster();
    for (const u of urller.splice(0)) URL.revokeObjectURL(u);
    const kutu = $("kytListe");
    kutu.innerHTML = liste.length ? "" : `<p style="color:var(--dim)">Henüz kayıt yok. Bir şarkı açıp <b>● Kaydet</b>'e bas.</p>`;
    for (const x of liste) {
      const el = document.createElement("div");
      el.className = "k" + (x.id === yeni ? " yeni" : "");
      el.innerHTML = `<div class="ust"><span class="ad">${esc(x.sarki)}</span><span class="t">${tarihYaz(x.tarih)} · ${fmt(x.sure)}</span></div>
        <div class="t">${esc(ayrinti(x))}</div>
        <div class="alt"><audio controls preload="metadata"></audio><a class="indir"><button>İndir</button></a><button class="sil">Sil</button></div>`;
      kutu.appendChild(el);
      const blob = await sesAl(x.id);
      const au = el.querySelector("audio");
      if (!blob) { au.replaceWith(Object.assign(document.createElement("span"), { textContent: "Ses bulunamadı", className: "t" })); continue; }
      const url = URL.createObjectURL(blob); urller.push(url);
      au.src = url;
      sureyiDuzelt(au);
      au.onplay = () => { stop(); for (const o of kutu.querySelectorAll("audio")) if (o !== au) o.pause(); };
      const a = el.querySelector(".indir");
      a.href = url;
      a.download = `${x.sarki}_${new Date(x.tarih).toISOString().slice(0, 16).replace(/[T:]/g, "-")}.${uzanti(x.tip)}`;
      el.querySelector(".sil").onclick = async () => {
        if (!confirm(`"${x.sarki}" kaydı (${tarihYaz(x.tarih)}) silinsin mi?`)) return;
        au.pause(); await sil(x.id); el.remove();
        if (!liste.length) pencereAc();
      };
      if (x.id === yeni) el.scrollIntoView({ block: "nearest" });
    }
    pen.classList.remove("hidden");
  }
  function pencereKapat() {
    for (const a of pen.querySelectorAll("audio")) a.pause();
    pen.classList.add("hidden");
  }
  // Chrome'un MediaRecorder webm'inde süre bilgisi yok: oynatıcı süreyi "∞" görür ve ileri saramaz.
  // Sona atlatınca tarayıcı süreyi hesaplar; sonra başa dönülür.
  function sureyiDuzelt(au) {
    au.addEventListener("loadedmetadata", function f() {
      au.removeEventListener("loadedmetadata", f);
      if (au.duration !== Infinity) return;
      au.addEventListener("timeupdate", function g() { au.removeEventListener("timeupdate", g); au.currentTime = 0; });
      au.currentTime = 1e101;
    });
  }

  // Kısayol: R kaydı başlatır/bitirir. Pencere açıkken uygulamanın kısayolları çalışmasın.
  window.addEventListener("keydown", (e) => {
    if (!pen.classList.contains("hidden")) {
      if (e.code === "Escape") pencereKapat();
      if (["Space", "ArrowLeft", "ArrowRight", "KeyL", "KeyR", "BracketLeft", "BracketRight"].includes(e.code) && e.target.tagName !== "BUTTON") {
        if (e.target.tagName !== "AUDIO") e.preventDefault();
      }
      e.stopPropagation();
      return;
    }
    if (document.querySelector("#stage .overlay:not(.hidden)")) return; // başka bir pencere açık
    if (e.code === "KeyR" && !e.metaKey && !e.ctrlKey && !e.altKey && S.song && !["INPUT", "SELECT", "TEXTAREA"].includes(e.target.tagName)) {
      e.preventDefault(); btn.click();
    }
  }, true);

  arayuz();
  listeOku();
  window.__kayit = { get aktif() { return k; }, get liste() { return liste; }, baslat, bitir, pencereAc }; // test için
})();

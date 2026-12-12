# Şan pratiği

Tarayıcıda çalışan şan pratiği ekranı: kayan nota çubukları, mikrofondan anlık perde karşılaştırma,
vokalsiz altyapı, kısık rehber vokal, yarım ses ton değiştirme ve oktav seçimi, performansı altyapıyla birlikte kaydedip dinleme.

- **Uygulama:** https://koytipita.github.io/san/ adresinden Python'suz açılır; şarkı klasörü "Klasör seç" ile bilgisayardan okunur.
  Kodu depo kökünde (`index.html`, `app.js`, `ton-isci.js`; kayıt `kayit.js`). Yerel açılış dahil ayrıntılar [BENIOKU.md](BENIOKU.md) içinde.
- **Şarkı hazırlama:** [`hazirlik/sarki_hazirla.ipynb`](hazirlik/sarki_hazirla.ipynb) Colab defteri bir mp3'ten vokali ayırır,
  perde eğrisini çıkarır, notalara böler ve istenirse sözleri Whisper ile zamanlı çıkarıp hecelere ayırır ([`hazirlik/sozler.py`](hazirlik/sozler.py)).
  [Colab'da aç](https://colab.research.google.com/github/koytipita/san/blob/master/hazirlik/sarki_hazirla.ipynb) (T4 GPU seç). Nota çıkarma kodu [`hazirlik/extract_notes.py`](hazirlik/extract_notes.py).
- **Şarkılar** (`sarkilar/` altındaki json ve mp3'ler) telif nedeniyle depoya girmez.

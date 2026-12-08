# Şan pratiği: canlı pratik ekranı

## Açmak
### En kolayı: internetten (Python gerekmez)
1. Chrome, Edge ya da Safari'de **https://koytipita.github.io/san/** adresini aç.
2. Üstteki **Klasör seç…** düğmesiyle şarkılarının durduğu klasörü seç (ör. bu klasördeki `sarkilar`).
   Dosyalar bilgisayarından çıkmaz, yalnız sayfa okur.
   - **Chrome / Edge** klasörü hatırlar. Sonraki açılışlarda düğmede klasörün adı yazar, bir tıkla izin verirsin.
   - **Safari** klasörü hatırlamaz, her açılışta yeniden seçersin.
3. Mikrofon izni sorulunca izin ver.

### Ya da yerel olarak (internet gerekmez)
- **Windows:** `baslat.bat` dosyasına çift tıkla. Tarayıcı kendiliğinden açılır. Siyah pencereyi pratik bitene kadar kapatma.
- **macOS:** `baslat.command` dosyasına çift tıkla. Terminal penceresi açılır, tarayıcı kendiliğinden gelir. Pratik bitene kadar Terminal'i kapatma.
  - İlk açılışta "geliştiricisi doğrulanamadı" uyarısı çıkarsa: dosyaya **sağ tıkla → Aç → Aç**. Bu yalnız bir kez gerekir.
  - Python yoksa macOS "geliştirici araçlarını yükle" diye sorabilir, **Yükle** de. Ya da python.org'dan Python kur.
  - Safari'de de çalışır ama Chrome daha sorunsuz.
- **Linux:** Terminal'de bu klasöre gelip `sh baslat.sh` yaz.
- Tarayıcı mikrofon izni isteyince izin ver. Chrome ya da Edge önerilir.
- **Kulaklık tak.** Yoksa mikrofon hoparlörden gelen müziği de duyar.

## Şarkı eklemek
Colab defterinden inen zip'i aç ve içindekileri `sarkilar` klasörüne kopyala. Her şarkı için şu üç dosya yeter:
`ad.json`, `ad_altyapi.mp3`, `ad_vokal.mp3`. Sayfayı yenileyince şarkı listede görünür (internetten açtıysan klasörü yeniden seç).
İstersen dosyaları "Dosya aç" düğmesiyle de seçebilirsin.

## Kullanım
- **Ton − / +:** Şarkıyı yarım ses yarım ses kaydırır (müzik ve notalar birlikte). Her yeni ton ilk seçildiğinde birkaç saniye hazırlanır.
- **Hız:** Şarkıyı tonunu bozmadan %60–%100 hızda çalar; zor geçişleri yavaş çalış (`[` `]` tuşları da olur). Notalar, puan ve rehber vokal aynı hıza uyar. Ton gibi, her yeni hız ilk seçildiğinde birkaç saniye hazırlanır.
- **Oktav:** Yalnız hedef notaları kaydırır. "Serbest" seçilirse hangi oktavda söylersen söyle doğru sayılır.
- **Altyapı / Rehber vokal:** İki ayrı ses seviyesi. Rehber vokal başlangıçta çok kısık.
- **Senkron:** Sesin ekranda geç görünüyorsa ayarla. En kolayı: 20 saniye kadar söyle, sonra **Otomatik**'e bas.
- **Bölümler:** Sağdaki listeye tıklayınca o bölüme gider. **Bölümü tekrarla** (L tuşu) o bölümü döngüye alır.
- **Sözler:** Şarkının json'unda söz varsa heceler nota çubuklarının altında, o anki satır ekranın altında görünür; söylenen hece mavi yanar. Alttaki **Sözler** kutusuyla kapatılır. Söz eklemek için Colab defterindeki **5b** adımı (yeni şarkı) ya da **Eski şarkıya söz ekle** bölümü (hazır şarkı) kullanılır.
- Renkler: yeşil = doğru nota (50 cent içinde), sarı = yakın, kırmızı = uzak. Toleransı üstten değiştirebilirsin.
- Kısayollar: Boşluk başlat/durdur, ← → 5 saniye geri/ileri, [ ] hızı azalt/artır.

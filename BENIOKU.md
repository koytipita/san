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
- **Ses aralığım:** Siren ve gamla en pes ve en tiz *rahat* notanı ölçer (2-3 dakika). Ölçümler tarayıcıda saklanır; geçmiş tablosu ve grafiği aralığının zamanla nasıl genişlediğini gösterir.
- **Ton önerisi:** Aralığını ölçtüysen, şarkı açılınca Ton düğmelerinin yanında "Öneri: Ton −3" gibi bir öneri çıkar; **Uygula** ile tek tıkla geçer.
  Öneri şarkının en pes/en tiz notasına değil, notaların süresine göre en çok söylenen aralığa (%10-%90) bakar; kısa süs notaları ve ayıklama hataları öneriyi bozmaz.
  Ayrıntılar öneri yazısının üzerine gelince görünür.
- **Oktav:** Yalnız hedef notaları kaydırır. "Serbest" seçilirse hangi oktavda söylersen söyle doğru sayılır.
- **Altyapı / Rehber vokal:** İki ayrı ses seviyesi. Rehber vokal başlangıçta çok kısık.
- **Senkron:** Sesin ekranda geç görünüyorsa ayarla. En kolayı: 20 saniye kadar söyle, sonra **Otomatik**'e bas.
- **Bölümler:** Sağdaki listeye tıklayınca o bölüme gider. **Bölümü tekrarla** (L tuşu) o bölümü döngüye alır.
- **Sözler:** Şarkının json'unda söz varsa heceler nota çubuklarının altında, o anki satır ekranın altında görünür; söylenen hece mavi yanar. Alttaki **Sözler** kutusuyla kapatılır. Söz eklemek için Colab defterindeki **5b** adımı (yeni şarkı) ya da **Eski şarkıya söz ekle** bölümü (hazır şarkı) kullanılır.
- **Kaydet (R tuşu):** Söylerken sesini altyapıyla birlikte kaydeder; şarkı kendiliğinden başlar. Şarkıyı durdurunca kayıt da duraklar, devam edince sürer.
  Şarkı bitince kayıt kendiliğinden kapanır ve sonuç penceresinde **Kaydı dinle** çıkar; ortada bitirmek için düğmeye yeniden bas.
  Ton, hız, oktav ve bölüm tekrarı kayda duyduğun gibi girer; egzersizler de kaydedilebilir.
- **Kayıtlar:** Kayıtları dinler, indirir (Chrome/Edge'de `.webm`, Safari'de `.m4a`) ya da silersin. Her kaydın yanında ton, hız ve isabet yazar.
  Kayıtlar bu tarayıcıda saklanır, sayfayı kapatınca kaybolmaz; derse götürmek için indir.
  Pencereden kayıttaki altyapı ve ses seviyesini ayarlayabilir, istersen rehber vokali de kayda katabilirsin.
  Sesin kayıtta müziğin gerisinde kalıyorsa önce **Senkron** ayarını düzelt: kayıt aynı gecikme ayarını kullanır.
- Renkler: yeşil = doğru nota (50 cent içinde), sarı = yakın, kırmızı = uzak. Toleransı üstten değiştirebilirsin.
- Kısayollar: Boşluk başlat/durdur, ← → 5 saniye geri/ileri, [ ] hızı azalt/artır.

## Isınma ve egzersizler
Üstteki **Egzersiz…** düğmesi şarkı gerektirmeyen ısınma egzersizlerini açar. Ses dosyası gerekmez: piyano ve rehber ses sayfada üretilir.
- **Hazır egzersizler:** beşli gam (majör ve minör), bir oktav majör gam, arpejler (1-3-5-3-1, 1-3-5-8-5-3-1, kesik), oktav sıçraması, siren (kayarak 1 → 8 → 1) ve uzun ton.
- **Ton ton yükselme:** başlangıç (kök) notasını, kaç yarım ses yükseleceğini ve yönü (yukarı / yukarı sonra geri / aşağı) seç. Her turdan önce piyano yeni kök sesi çalar.
- Puanlama şarkılardakiyle aynı ekranda yapılır. Sağdaki listede her tur ayrı bölümdür ("Kök C3", "Kök C#3"…); **Bölümü tekrarla** ile zorlandığın turu döngüye alabilirsin.
- **Altyapı** sesi piyanoyu, **Rehber vokal** sesi notaları sürekli veren rehber sesi ayarlar.
- **Öğretmenimin egzersizi:** notaları sırayla yazıp kaydet, listede kalır. Örnekler: `Do Re Mi Fa Sol Fa Mi Re Do:2`, `C4 E4 G4 C5 G4 E4 C4:2`, `Do3~Do4:4` (kayarak).
  `:2` iki vuruş, `:1/2` yarım vuruş, `-` sus, `#` diyez, `b` bemol (ör. `Sib`). Oktav yazılmazsa önceki notaya en yakın olanı alınır.

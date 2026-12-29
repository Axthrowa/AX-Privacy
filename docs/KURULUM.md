# Kurulum

Sürüm 6.7.1. Mağaza paketi yoktur. Zip’ler `npm run build` ardından `npm run pack` ile `dist/` içine yazılır:

- `dist/ax-privacy-6.7.1-chrome.zip` — Chromium 121 ve üstü (Brave, Chrome, Edge)
- `dist/ax-privacy-6.7.1-firefox.zip` — Firefox 140 ve üstü (Android 142 ve üstü)

Zip’i açın. `manifest.json` klasörün içinde durmalı.

## Brave, Chrome veya Edge

1. `brave://extensions`, `chrome://extensions` veya `edge://extensions` açın.
2. Geliştirici modunu açın.
3. "Paketlenmemiş öğe yükle" deyin ve zip’i açtığınız klasörü seçin.
4. Araç çubuğundaki AX simgesinden açma/kapama ve site duraklatma yapılır. Ayrıntı panel için simgeye sağ tıklayıp seçeneklere gidin.

Bu kurulum mağaza güncellemesi almaz. Yeni sürüm için klasörü değiştirip eklentiler sayfasında yenileye basın.

## Firefox

1. `about:debugging#/runtime/this-firefox` açın.
2. "Geçici eklenti yükle" deyin ve açılmış klasördeki `manifest.json` dosyasını seçin.
3. Geçici yükleme Firefox kapanınca kalkar. Kalıcı kurulum Mozilla imzası ister; bu zip imzalı değildir.

Android ve mağaza yayını bu pakette yoktur.

## İlk açılış

Koruma açıktır. Çerez bildirimi reddi, canvas ve ses parmak izi gürültüsü, GPC, bağlantı temizleme, YouTube ve Twitch reklam kalkanı, "Sponsorlu" işaretleme ve SponsorBlock ile sponsor bölümü atlama açıktır. Üçüncü taraf çerez silme, üçüncü taraf betik engeli ve reklamı sessize alma kapalıdır. Liste metinleri paketin içindedir; kurulumdan yaklaşık bir dakika sonra listelerin güncel hâli bir kez indirilir, sonra 12 saatte bir. Bunu panelde Listeler sekmesinden kapatabilirsiniz.

# AX Privacy 6.0 — Hata Düzeltme, Yenilik ve Arayüz Planı

20.12.2026 · temel sürüm 5.8.2

## Özet

Bu planın üç hedefi var:

1. **Giriş pencereleri engellenmesin.** Sitenin giriş, ödeme ve paylaşım için açtığı pencereler reklam sayılmayacak. Yanlış engel olursa kullanıcı tek tıkla geri alabilecek.
2. **Araç çubuğundaki sayı anlamlı olsun.** Sayı, reklam olmayan sitede (Trendyol, Gemini) kendi kendine artmayacak.
3. **Eklenti bir adım ileri gitsin.** Yeni popup ve panel seçenekleri, kendi kendini düzelten uyumluluk katmanı ve yanlış engeli ölçen test kapısı.

Karar sırası değişmez: güvenlik > gizlilik > filtre doğruluğu > performans > uyumluluk > kullanıcı deneyimi. Bu sürümde uyumluluk hataları "filtre doğruluğu" hatası sayılır: giriş penceresini kapatan kalkan yanlış çalışan kalkandır.

## Tespit: kök nedenler

Aşağıdakiler kod okunarak bulundu. Canlı sitede ölçülmedi; Faz 0 bunu doğrular.

### A. Giriş pencereleri neden engelleniyor

Karar `shouldBlockOpen` içinde veriliyor (`src/engines/popup/click.ts:126`). Tıklamadan sonraki 5 saniyede başka siteye açılan her pencere, aşağıdaki dar kapılardan geçemezse engelleniyor.

| # | Neden | Yer | Etkilenen örnek |
| --- | --- | --- | --- |
| A1 | Güvenilen hedef listesi elle yazılmış 23 alan adı | `click.ts:49` `TRUSTED_DESTINATIONS` | Steam, Epic, Spotify, e-Devlet (`giris.turkiye.gov.tr`), Firebase (`*.firebaseapp.com`), Cognito, Azure B2C, Keycloak, iyzico, PayTR, banka 3D Secure |
| A2 | Sitenin kendi kodu başka adlı CDN'deyse "yabancı betik" sayılıyor | `click.ts:96` `foreignCaller` | Trendyol'un kodu `cdn.dsmcdn.com` üzerinde; ad eşleşmediği için sitenin kendi giriş düğmesi reklam betiği gibi görülüyor |
| A3 | Önce boş pencere açıp sonra adrese gönderen akışlar | `click.ts:38` (boş adres = yabancı), hedef bilinmediği için güven listesi hiç uygulanmıyor | MSAL (Microsoft), Firebase, ödeme SDK'ları, 3D Secure |
| A4 | Tıklanan şey "düğme" sayılmazsa doğrudan engel | `popups.ts:169` `isControl`; pencerenin %70'ini kaplayan katman içindeki tıklama düğme sayılmıyor | Tam ekran giriş kutusu içindeki "Google ile devam et" |
| A5 | Pencere özellikleri (genişlik/yükseklik), adresin biçimi (`client_id`, `redirect_uri`, `/oauth`, `SAMLRequest`) ve düğme metni ("Giriş yap") hiç kullanılmıyor | `click.ts` | Tüm OAuth/SAML akışları |
| A6 | Engel sessiz: kullanıcıya bildirim yok, "yine de aç" yok, site başına izin yok | `popups.ts:125` sahte pencere döner; ayarlarda yalnız genel `shields.popups` anahtarı var | Kullanıcı tek çare olarak kalkanı tümden kapatıyor |

Temel tasarım hatası: kalkan **şüphede engelliyor**. Arka plandaki ikinci savunma (`src/background/popup-guard.ts:53`) zaten açılan sekmeyi izleyip reklam adresine giderse kapatabiliyor; sayfa tarafı buna güvenmiyor.

### B. Sayfa içi giriş kutuları (pencere açmayan)

AX-Brain şifre ya da e-posta alanı olan öğeye dokunmuyor (`src/engines/brain/scorer.ts:107`). Ama şu kutular korumasız:

- Yalnız telefon numarası ya da tek kullanımlık kod isteyen giriş (`input[type=tel]`), Türkiye'deki alışveriş sitelerinde yaygın.
- Yalnız "Google / Apple ile devam et" düğmeleri olan kutu. `hasCloseNoForm` özelliği (`brain.ts:364`) bunu reklam işareti sayıyor: kapatma düğmesi var, form yok.
- Google One Tap gibi köşede duran üçüncü taraf iframe: sabit konum + geç eklenme + üçüncü taraf çerçeve, reklam profiline benziyor.

### C. Sayaç neden artıyor

Rozetteki sayı eklentinin değil tarayıcınındır: `displayActionCountAsBadgeText: true` (`src/background/index.ts:532`). Tarayıcı, engelleyen **ve başlık değiştiren** her kural eşleşmesini tek tek sayar; aynı isteğin tekrarını da.

- **Trendyol:** `collect.trendyol.com`, `demeter-tr-core-collect.trendyol.com`, `metrics.trendyol.com` izleyici listelerinde (uBlock Privacy, EasyPrivacy). Site her kaydırma ve ürün gösteriminde buraya istek atıyor; her biri +1.
- **Gemini:** `google.com/log`, `gen_204`, `play.google.com/log`, `ogads-pa.googleapis.com` listelerde. Sayfa açık kaldıkça birkaç saniyede bir ölçüm isteği gidiyor; her biri +1.
- **Her sitede:** çerez silen ve başlık kısan kurallar (`src/engines/core/control.ts:215`, `:263`, `:309`) da sayıya giriyor. Kodda bunu daraltan yorumlar var ama kök neden duruyor.

Yani sayı "engellenen reklam" değil, "kural eşleşmesi" sayısı. Engellenenler gerçek izleyici istekleri; hata engelde değil, sayının anlamında.

## Faz 0 — Ölç ve yeniden üret (kod değişmeden önce)

> **Durum (5.9.0):** Giriş akışı fikstürleri `e2e/login-flows.spec.ts` içinde. Taban ölçümü: 5.8.2 altı akıştan 0'ını açıyor, 5.9.0 6'sını. Pop-under senaryoları mevcut testlerde (`click-popup.test.ts`, `scriptlets.spec.ts`) duruyor. Sayaç ölçümü Faz 2 ile yapıldı.
>
> **Canlı giriş listesi (6.3.0, `node e2e/login-check.ts`, Brave, oturumsuz):** 30 sitenin 18'i açıldı, hiçbirinde eklenti pencere engellemedi. 11'inde Google, Facebook ya da Apple düğmesi giriş sayfasına ulaştı: Notion, Figma, SoundCloud, Dropbox, Stack Overflow, Duolingo, Deezer, Atlassian, TikTok, Vimeo, Trello. Kalan 7'sinde denenebilecek bir giriş düğmesi bulunamadı. 12 site otomatik tarayıcıyı reddetti, elle denenmeli: n11, Trendyol, Hepsiburada, Çiçeksepeti, Ekşi Sözlük, Yemeksepeti, Canva, Medium, Udemy, Quora, Goodreads, IMDb. Oturum açılmadığı için profil menüleri bu ölçümde yok.

Her hata önce kırmızı bir testle sabitlenir.

- [x] **Giriş akışı fikstürleri** (`e2e/login-flows.spec.ts`, yerel sayfalar): üçüncü taraf SDK'dan açılan pencere; önce boş pencere sonra adres; başka adlı CDN'deki site kodundan bilinmeyen kimlik sağlayıcıya pencere; `target=_blank` formla SAML gönderimi; betikle tıklanan bağlantı; tam ekran kutu içindeki düğmeden pencere; pencere özellikli (`width=500,height=600`) çağrı. Bugün kaçının engellendiği kaydedilir.
- [x] **Pop-under derlemi:** ayrı tablo yazılmadı. Senaryolar testlerde duruyor; `npm run gate` tarayıcıdakileri birlikte koşar ve biri kaçarsa sürüm paketlenmez.
- [x] **Sayaç ölçümü** (`e2e/badge-check.ts`, CI dışı, `live-check.ts` gibi): paketlenmemiş derlemede `onRuleMatchedDebug` ile Trendyol ve Gemini'de 60 saniyelik kural eşleşme dökümü, kural kimliği ve kaynak türü başına. Çıktı `docs/badge-check.json`. Tespit C'yi sayıyla doğrular.
- [x] **Canlı giriş listesi** (`e2e/login-check.ts`, elle): 30 site, giriş düğmesine basınca pencere ya da kutu açılıyor mu. Kullanıcının bildirdiği siteler listenin başına yazılır.

## Faz 1 — Pencere kararı v2 (5.9.0)

> **Durum: yapıldı, şu sapmalarla.**
>
> - **1.1 / 1.3:** Üç sonuçlu dönüş yok; karar evet/hayır kaldı. Arka plan koruması açılan her sekmeyi zaten izliyor, yani "aç" ile "aç ve izle" aynı şey. Tanınmayan üçüncü taraf betik **engelli kaldı**: dönen alan adı kullanan gerçek pop-under'lar yalnız bu kuralla yakalanıyor. Engeli giriş kanıtı kaldırıyor. Reklam sunucusu listesine bakılmıyor, çünkü o betikler zaten ağda engelleniyor.
> - **1.2:** Pencere boyutu kanıt sayılmadı (pop-under'lar da boyut veriyor). Güven listesi elle genişletildi ve `PROTECTED_HOSTS` ile birleştirildi; derleme zamanı dosyası gerekmedi.
> - **1.5:** Bildirim 8 saniye. Panelde site adları 5.8.1 kuralı gereği "Site 1" diye görünüyor.

### 1.1 Üç sonuçlu karar

`shouldBlockOpen` artık `boolean` değil, nedenleriyle birlikte `'allow' | 'watch' | 'block'` döner.

- **block:** yalnız olumlu reklam kanıtı varsa. Pop-under adres imzası, yer tutucu resim/betik penceresi, sayfanın kendi adresini açma, görünmez tam sayfa katman, oynatıcı üstüne tıklama, çağıran betiğin bilinen reklam sunucusundan gelmesi.
- **allow:** giriş/ödeme/paylaşım kanıtı varsa (1.2).
- **watch:** ikisi de yoksa pencere açılır; arka plan koruması (`popup-guard.ts`) sekmeyi 5 saniye izler, reklam adresine ya da listelerin engellediği adrese giderse kapatır. Bu yol bugün zaten çalışıyor; kapsamı `AD_HOSTS` eşleşmesiyle genişletilir.

"Şüphede engelle" yerine "şüphede aç ve doğrula". Bedeli: gri bölgedeki bir reklam sekmesi kapanmadan önce bir an görünebilir. Eski davranış "Sıkı" kipinde kalır (1.5).

### 1.2 Giriş ve ödeme kanıtları

Herhangi biri yeterli:

- **Adres biçimi:** yol parçası `oauth`, `authorize`, `login`, `signin`, `sso`, `saml`, `openid`, `checkout`, `3ds`, `acs`; ya da sorguda `client_id` + `redirect_uri`, `response_type`, `SAMLRequest`, `scope=openid`.
- **Bilinen hedef:** elle yazılan 23 girdi kaldırılır. Liste derleme zamanında üretilir (`engines/popup/trusted-destinations.json`): mevcut `PROTECTED_HOSTS` (ödeme, giriş, kamu) + Türkiye eki (e-Devlet, iyzico, PayTR, BKM, bankaların 3D Secure alan adları) + oyun/medya kimlik sağlayıcıları (Steam, Epic, Spotify, Twitch, Discord).
- **Pencere biçimi:** çağrıda küçük boyut verilmiş (`width`/`height` ≤ 900) ve tıklanan şey bir düğme.
- **Düğme metni:** tıklanan öğenin metni ya da `aria-label` değeri giriş/ödeme/paylaşım sözcüğü taşıyor ("giriş", "oturum aç", "sign in", "log in", "continue with", "öde", "pay", "paylaş", "share").

### 1.3 "Yabancı betik" sınaması düzeltilir

`foreignCaller` bugün "sitenin adını taşımayan her betik yabancıdır" diyor. Yenisi: çağıran betik yalnız **bilinen reklam sunucusundaysa** (`AD_HOSTS`, `src/engines/core/ad-hosts.ts`) reklam kanıtıdır. Tanınmayan üçüncü taraf betik `watch` sonucuna gider, `block` değil. Trendyol'un `dsmcdn.com` üzerindeki kodu böylece engel nedeni olmaz.

### 1.4 Boş pencere

Adresi sonradan verilen pencere (`window.open('')`, `about:blank`) düğmeye tıklamadan geliyorsa `watch`; hedefi arka plan görür ve reklamsa kapatır. Düğme dışı tıklamadan geliyorsa bugünkü gibi engellenir.

### 1.5 Geri bildirim ve izin (A6)

- **Sayfada bildirim:** engel olunca sağ altta 6 saniyelik kutu: "Pencere engellendi: `ornek.com` — [Aç] [Bu sitede hep izin ver]". AX-Brain'in geri al kutusuyla aynı bileşen (`src/content/brain-scan.ts:192`). Düğmeler yalnız gerçek tıklamayla çalışır (`isTrusted`). MAIN dünyasından yalıtılmış dünyaya haber, `brain-signals.ts` içindeki olay köprüsüyle gider.
- **Site başına izin:** `settings.popupAllow: string[]`. İzinli sitede yalnız kesin pop-under imzaları engellenir.
- **Hassasiyet:** `shields.popupMode: 'relaxed' | 'balanced' | 'strict'`. Dengeli varsayılan (yukarıdaki kurallar); Sıkı bugünkü davranış; Gevşek yalnız `block` kanıtı ve liste eşleşmesi.
- **Popup'ta liste:** bu sayfada engellenen pencereler, her biri için Aç ve İzin ver.

### Dokunulacak dosyalar

`src/engines/popup/click.ts`, `src/content/popups.ts`, `src/background/popup-guard.ts`, `src/shared/types.ts`, `src/shared/messages.ts`, `src/background/router.ts`, `src/storage/settings.ts` (ayar göçü), `src/tests/popup.test.ts`, `scripts/build.ts` (liste üretimi).

### Kabul ölçütü

Faz 0 giriş fikstürlerinin tamamı açılır; pop-under derleminden kaçan yok; canlı 30 sitede engellenen giriş 0.

## Faz 2 — Sayaç v2 (5.9.1)

> **Durum: yapıldı (5.9.3 olarak çıktı), şu sapmalarla.**
>
> - **Ölçüm (`e2e/badge-check.ts`, Brave, oturumsuz, 2 dakika):** Gemini 5.9.2'de 321 → 330, 5.9.3'te 1 ve sabit. Hürriyet 16 → 3. Trendyol başsız tarayıcıya hata sayfası döndüğü için ölçülemedi; tekrar eden izleyici senaryosu `adblock.spec.ts` içinde.
> - Artışın çoğu tekrar değil, hiçbir şey engellemeyen başlık kurallarıydı (Gemini'de ~300).
> - `webRequest` zorunlu olunca ağ öğrenimi herkeste açılacaktı; ayrı ayara (`privacy.learnTrackers`, varsayılan kapalı) bağlandı.
> - Popup'ta reklam / izleyici kırılımı yok: `getMatchedRules` izin veren kuralları da sayıyor ve hangisinin engellediğini söylemiyor. Aynı nedenle "yalnız reklam" seçeneği yok; ayar açık / kapalı.
> - Sınır 500 yerine 999.
> - **Uyanıklık oranı (6.3.0, `node e2e/resource-check.ts`): %24, sınır %45.** 6.2.0'da %99'du: sayaç, sahte adres rozeti ve yenileme sezgisi her sayfa açılışını dinliyordu. Artık sayfa yalnız bildirecek bir şey varsa haber verir (`page-events.ts`); sayaç hangi sayfayı saydığını kendisi bilir; daha önce açılmış sitede AX-Brain modeli depodan okunur ve filtre listelerini bekler.
>   - Ölçüm de değişti: sayfa artık IP adresi yerine site adıyla açılır (listeler çıplak IP'ye kural vermez) ve kurulumdan bir dakika sonraki tek seferlik liste güncellemesi dışarıda tutulur. 6.2.0 bu yeni yöntemle ölçülmedi.
>   - Kapsam dışı: ayrıntılı raporlar açıkken oran %99. Listelerin kaçırıp AX-Brain'in gizlediği her reklam ve ilk kez açılan her site arka planı yine uyandırır.

Rozeti tarayıcı değil eklenti yazar. `displayActionCountAsBadgeText` kapatılır.

- **Ne sayılır:** bu sayfada engellenen **tekil** kaynak (alan adı + yol, sorgu hariç) + kapatılan pencere. Aynı adrese giden yüzüncü istek sayıyı değiştirmez.
- **Kaynak:** `webRequest.onErrorOccurred`, yalnız `ERR_BLOCKED_BY_CLIENT`, yalnız şu türler: `script`, `sub_frame`, `image`, `media`, `stylesheet`, `object`, `font`. `xmlhttprequest`, `ping`, `websocket`, `other` dinlenmez. Trendyol'un toplayıcıları ve Google'ın ölçüm istekleri bu türlerdedir; böylece hem sayılmaz hem service worker'ı uyandırmaz. Başlık değiştiren kurallar hata üretmediği için kendiliğinden dışarıda kalır.
- **Durum:** sekme başına sayı ve en çok 500 adres özeti `chrome.storage.session` içinde; worker uyuyup uyanınca sayı kaybolmaz. Gerçek sayfa yüklemesinde ve `pushState` ile sayfa değişiminde sıfırlanır (bugünkü `resetBlockCount` noktaları, `index.ts:156`–`167`).
- **Yeniden kullanım:** ayrıntılı raporların bugünkü `webRequest` hattı (`src/background/tab-report.ts`) genişletilir; ikinci bir dinleyici yazılmaz.
- **Popup'ta kırılım:** "7 reklam · 14 izleyici · 1 pencere". Kategori, mevcut `classifyRulesets` (`src/engines/core/stats.ts`) ile `getMatchedRules` sonucundan, kural kimliğine göre tekilleştirilerek çıkar. Tekrarlanan izleyici istekleri ayrı satırda: "Tekrarlanan izleyici isteği: 212".
- **Ayar:** `badge: 'unique' | 'ads' | 'off'` (tekil toplam / yalnız reklam / gizli).

**İzin kararı:** `webRequest` bugün isteğe bağlı. Rozetin varsayılan kurulumda doğru çalışması için zorunlu izne alınması önerilir. Yeni izin uyarısı çıkarmaz (site erişimi zaten var), güncellemede eklenti devre dışı kalmaz. İzin verilmemiş eski kurulumda tarayıcı sayısı yedek olarak kalır.

### Kabul ölçütü

Trendyol'da 60 saniye kaydırma: sayı yalnız yeni tekil kaynak gelince artar. Gemini'de sayfa oturduktan sonra 5 dakika boşta: artış 0. Service worker uyanıklık oranı ≤ %45 kalır (`docs/runtime-baseline.json` yeniden ölçülür).

## Faz 3 — Sayfa içi giriş kutuları (5.9.2)

> **Kanıt:** Faz 0 fikstüründe, içinde yalnız "Google ile devam et" düğmesi olan sabit kutuyu AX-Brain gizledi (`data-ax-hidden`). Kutuya e-posta alanı eklenince gizlemedi. Tespit B böylece doğrulandı.
>
> **Durum (5.9.2): işaretli maddeler yapıldı, şu sapmalarla.**
>
> - Koruma `exclusionReason` yerine ayrı dosyada (`engines/brain/sign-in-box.ts`) ve puanlamanın sonunda: yalnız puan alan öğelere bakılıyor. Yalnız `dialog` içinde değil, her kutuda geçerli.
> - Başka siteye ya da reklam adresine giden bağlantı korumayı kaldırıyor; yoksa "Giriş yap" yazan bahis reklamları kaçardı.
> - İstenen içerik kuralı her tıklamaya değil, yalnız giriş, ödeme ve paylaşım düğmelerine uygulanıyor. Tıklamayla açılan reklam katmanları sık görülüyor.
> - `hasCloseNoForm` değişmedi: koruma modelden sonra karar verdiği için gerekmedi, değişseydi modelin eğitildiği girdi kayardı.

- [x] `exclusionReason` (`scorer.ts:107`) genişler: `dialog`, `[role=dialog]`, `[aria-modal=true]` içinde `input[type=tel]`, `autocomplete` değeri `username` / `one-time-code` / `current-password` olan alan, ya da giriş sözcüğü taşıyan düğme varsa `auth-dialog`.
- [x] Kimlik sağlayıcı iframe'i (`accounts.google.com/gsi`, `appleid.apple.com`, `facebook.com/plugins/login`) taşıyan öğe hiç puanlanmaz.
- [x] ~~`hasCloseNoForm` (`brain.ts:364`): telefon alanı ve kimlik sağlayıcı düğmesi "form" sayılır.~~ Gerekmedi, yukarıdaki nota bakın.
- [x] **İstenen içerik kuralı:** gerçek bir tıklamadan sonraki 2 saniyede beliren katman kullanıcının istediği şeydir; AX-Brain onu gizlemez. `brain-scan.ts` içindeki `lastUserAction` bunun için zaten tutuluyor.
- [x] Yeni ağırlık gerekmedi (koruma modelden sonra karar veriyor). Gerekirse `scripts/brain-train.ts` kapısına "giriş kutusu" negatif örnekleri eklenir (kesinlik ≥ %98, yanlış gizleme ≤ %0,5 kapısı değişmez).
- [x] Liste kaynaklı gizlemeler için site istisnaları veri dosyasına yazılır (Faz 5.1).

### Kabul ölçütü

Fikstürde telefonla giriş kutusu, yalnız sosyal düğmeli kutu ve One Tap çerçevesi görünür kalır; AX-Brain e2e testlerindeki reklam katmanları gizlenmeye devam eder.

## Faz 4 — Arayüz: popup ve panel (6.0.0)

> **Durum: yapıldı, şu farklarla.**
>
> - **Giriş sorunu** bütün korumayı o sitede 10 dakika duraklatır ve sayfayı yeniler. Yalnız iki katmanı yenilemeden kapatmak mümkün değil: sayfaya girmiş betik geri alınamaz.
> - **Yapılmadı:** reklam / izleyici kırılımı (bkz. Faz 2), rozet rengi, yoğunluk, kart sırası, yan panel, "en çok engellenen 10 şirket", "bağlantıyı temiz kopyala" (http sayfalarında pano erişimi yok).
> - **Siteler tablosu yapılmadı:** site adları panelde görünmediği için ("Site 1") arama ve toplu seçim işe yaramaz.

5.8.2'de yenilenen görsel dil korunur; yeni bölümler onun üstüne eklenir.

### 4.1 Popup

```
┌──────────────────────────────────────────┐
│ AX Privacy          [Kompakt ⇄ Ayrıntılı] │
│ trendyol.com                    ● Korunuyor│
│ ┌──────────┬───────────┬───────────┐      │
│ │ 7 reklam │ 14 izleyici│ 1 pencere │      │
│ └──────────┴───────────┴───────────┘      │
│ Seviye:  Kapalı · Temel · [Optimal] · Tam  │
│ [Duraklat ▾] [Öğe seç] [Giriş sorunu] [Bozuk site]│
│ ▸ Engellenen pencere (1)   [Aç] [İzin ver] │
│ ▸ AX-Brain 3 öğe gizledi                   │
│ ▸ Koruma modülleri                         │
└──────────────────────────────────────────┘
```

- **Sayaç şeridi:** üç kutucuk; tıklanınca ayrıntı açılır.
- **Engellenen pencereler kartı:** yalnız varsa görünür.
- **Giriş sorunu düğmesi:** bu sitede pencere kalkanını ve AX-Brain'i 10 dakika kapatır, sayfayı yenilemez. Giriş bitince kendiliğinden geri açılır.
- **Duraklat menüsü:** 15 dakika / 1 saat / bu sitede hep (`pauseUntil` zaten var).
- **Kompakt görünüm:** yalnız site, durum, sayaç ve ana anahtar. Seçim hatırlanır.

### 4.2 Kontrol paneli

Panelde bugün 14 sayfa var. Yan menü dört başlıkta toplanır: **Koruma** (Özet, Reklam, Pencereler, Video, AX-Brain), **Gizlilik** (Gizlilik, İzleme, Parmak izi, Çerez), **Güvenlik** (Güvenlik, Dolandırıcılık), **Araçlar** (Siteler, Listeler, Gelişmiş, Filtre günlüğü, İstatistik, Görünüm, Hakkında).

| Yeni / değişen sayfa | İçerik |
| --- | --- |
| **Pencereler ve yönlendirme** (yeni) | Hassasiyet (Gevşek / Dengeli / Sıkı), izinli siteler, son engellenenler ve her biri için "izin ver", bildirim kutusu aç/kapa |
| **Görünüm** (yeni) | Rozet içeriği (tekil toplam / yalnız reklam / gizli), rozet rengi, tema (açık / koyu / sistem), vurgu rengi, yoğunluk (rahat / sıkı), popup'ta hangi kartların görüneceği ve sırası |
| **Siteler** (yeniden) | Tek tablo: site, seviye, pencere izni, AX-Brain, çerez, veri silme. Arama ve toplu seçim. Bugünkü duraklatılan siteler listesi bu tablonun süzgeci olur |
| **İstatistik** (genişler) | Kategori kırılımı (reklam / izleyici / pencere / çerez bildirimi), en çok engellenen 10 izleyici şirketi, haftalık yerel özet |
| **Ayar arama** (yeni, üst çubuk) | Sayfa ve ayar adlarında arama; sonuç ilgili ayara götürür |

### 4.3 Tarayıcıyla bütünleşme

- **Klavye kısayolları** (`commands`): bu siteyi duraklat, öğe seç, giriş sorunu kipi.
- **Sağ tık menüsü** (`contextMenus`, uyarısız izin): "Bu öğeyi gizle", "Bu sitede pencerelere izin ver", "Bu bağlantıyı izleme parametresiz kopyala" (`link-clean.ts` zaten var).
- **Yan panel** (`sidePanel`, Chrome): canlı filtre günlüğü sayfanın yanında. İkinci öncelik; Firefox'ta yok.

### Kabul ölçütü

`e2e/dashboard.spec.ts` yeni sayfaları kapsar; klavyeyle tam gezinme ve TR/EN metinleri eksiksiz; popup açılışı bugünkünden yavaş değil.

## Faz 5 — Yenilikler (6.0.0 ve sonrası)

> **Durum: 2, 3, 4, 5 ve 7. maddeler 6.1.0'da, 1. madde 6.2.0'da yapıldı, şu farklarla.**
>
> - **1:** `compat.json` yerine filtre söz dizimiyle yazılan `filters/ax-compat.txt`; böylece mevcut liste hattı olduğu gibi kullanılır. Dosya bu depoda durur, kurulumlar onu `main` dalından okur. Yalnız istisnalar geçerlidir. Sitenin kendi CDN adları yok: 5.9.0'daki giriş kanıtları gereksiz kıldı.
> - **3:** işaret, bir dakika içinde iki yenilemedir; "engel sayısı > 0" aranmaz. Arka plan istekleri sayaca girmez, ama siteyi en çok onların engellenmesi bozar.
> - **4:** odak değil yazma sayılır, çünkü sayfa gizli bir şifre alanına kendisi odaklanabilir. Yalnız düğme tıklamaları gevşer.
> - **5:** `npm run gate`. 6.2.0'dan beri `release.yml` (etiketle yayın) de çalıştırır; Linux'ta henüz denenmedi.
> - **6 yapılmadı:** İstatistik sayfasında 7 ve 30 günlük görünüm zaten var; "tahmini tasarruf" ölçülmeyen bir sayı olur.
> - **7:** rapor pencerelerin sitelerini ve engellenen sayısını içerir, karar nedenini içermez.

1. **Uyumluluk verisi kanalı.** Site başına istisnalar (izinli pencere hedefleri, sitenin kendi CDN alan adları, gizlenmeyecek seçiciler) `compat.json` içinde; liste güncelleme hattıyla (`src/background/list-updates.ts`) **veri** olarak gelir, kod değil. Yanlış engel sürüm beklemeden düzelir.
2. **Kendi kendini düzeltme.** Kullanıcı aynı sitede engellenen pencereyi iki kez "Aç" ile açarsa site yerelde izinliye alınır ve bildirim bunu söyler. Geri alınabilir.
3. **Bozulma sezgisi.** Engelden sonraki 10 saniyede sayfa iki kez yenilenirse ya da popup açılırsa "Bu sitede bir şey mi bozuk?" önerisi öne çıkar; mevcut katman katman sihirbaz (`src/dashboard/Fix.tsx`) çalışır.
4. **Akış koruması.** Sekmede şifre alanına odaklanıldığında ya da giriş düğmesine basıldığında 2 dakika boyunca pencere kalkanı yalnız kesin reklam imzasını engeller.
5. **Yanlış engel kapısı.** Faz 0 fikstürleri sürüm kapısı olur: giriş akışlarında engel 0, pop-under derleminde kaçak 0. Kapıyı geçmeyen sürüm paketlenmez (`npm run release`).
6. **Yerel haftalık özet.** Panelde bu hafta engellenenler, en çok izleyen şirketler, tahmini tasarruf. Bildirim göndermez, veri cihazdan çıkmaz.
7. **Tanılama paketi.** Mevcut sorun raporu (`problemReport`) pencere kararının nedenlerini ve sayaç kırılımını da içerir; sayfa adresi yine yazılmaz.

Bilinçli olarak eklenmeyenler: hesap ve bulut eşitleme, uzaktan kod, kullanıcıdan otomatik veri toplama.

## Sıra ve sürümler

| Sürüm | İçerik | Bağımlılık |
| --- | --- | --- |
| 5.9.0 | Faz 0 + Faz 1 (pencere kararı v2, bildirim, site izni) | — |
| 5.9.1 | Faz 2 (sayaç v2) | İzin kararı |
| 5.9.2 | Faz 3 (sayfa içi giriş kutuları) | Faz 0 fikstürleri |
| 6.0.0 | Faz 4 (arayüz) + Faz 5 madde 1–5 | 5.9.x ayarları |
| 6.1.0 | Faz 5 madde 6–7, yan panel | — |

Her sürüm tek başına yayınlanabilir. Faz 1 ve Faz 2 birbirinden bağımsızdır ve aynı anda yürütülebilir.

## Riskler

| Risk | Etki | Önlem |
| --- | --- | --- |
| "Aç ve doğrula" reklam sekmesini bir an gösterir | Kısa görsel rahatsızlık | Kesin imzalar yine anında engellenir; Sıkı kip eski davranışı verir |
| Giriş sözcükleri ve adres biçimi reklamcılarca taklit edilir | Pop-under kaçağı | Tek kanıt yalnız `watch` sonucuna yükseltir; arka plan hedefi yine denetler |
| `webRequest` zorunlu izin | Mağaza incelemesi, uyanma sayısı | Yalnız yedi kaynak türü dinlenir; uyanıklık oranı ölçümle kapıda |
| Sayaç küçülünce "daha az engelliyor" algısı | Kullanıcı güveni | Popup'ta kırılım ve tekrarlanan istek satırı; değişiklik günlüğünde açıklama |
| Ayar şeması değişir (`popupAllow`, `popupMode`, `badge`) | Eski ayarların kaybı | `storage/settings.ts` göçü + `settings.test.ts` |

## Açık kararlar

Plan aşağıdaki varsayımlarla yazıldı; yanıt farklıysa ilgili faz değişir.

1. **Engellenen giriş hangi türde?** Yeni pencere/sekme mi (Faz 1), sayfa içinde açılan kutu mu (Faz 3)? Hangi sitelerde? Varsayım: ikisi de; Faz 1 önce.
2. **`webRequest` zorunlu izne alınsın mı?** Varsayım: evet.
3. **Arayüz:** 5.8.2 tasarımı genişletilsin mi, görsel dil baştan mı kurulsun? Varsayım: genişletilsin.

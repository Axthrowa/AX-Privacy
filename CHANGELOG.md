# Değişiklik günlüğü

Eski sürümlerin ayrıntıları `docs/PHASE_*.md` dosyalarında. Plan maddelerinin durumu: `docs/V5_PLAN_STATUS.md`.

## 6.7.2

- **Uyarı sayfasında "yine de aç" yalnızca o siteyi açar:** engellenen bir siteye devam edilince o alan adı tarayıcı oturumu boyunca her türden istekte serbest kalıyordu; başka siteler de onun betiklerini ve çerçevelerini yükleyebiliyordu. Artık yalnızca sekmede sayfa olarak açılması ve kendi sayfalarındaki kendi dosyaları serbest.
- **Kısa adlı ülke uzantılı sitelerde pencereler:** `www.gmx.de` ile `hilfe.gmx.de` gibi aynı sitenin alt alan adları farklı site sayılıyordu; sitenin kendi açtığı pencereler engellenebiliyor, alt alan adına yönlendirme geri çevriliyordu. Üç harfli ikinci ad yalnızca `co.uk`, `com.tr`, `gov.tr` gibi bilinen biçimlerde uzantı sayılıyor.
- Aynı anda eklenen iki oturum kuralı (yerleşik içerik yükleme ve uyarıdan devam) aynı numarayı alıp birinin sessizce başarısız olması önlendi.

## 6.7.1

- **Çerçeveler başka sitenin gizlemesini kullanmaz:** sayfa içindeki çerçevelerin (oynatıcı, yorum kutusu) gizleme sonucu yalnızca çerçevenin alan adıyla saklanıyordu. Bir sitede gizlemeyi kapatıp siteyi düzelttikten sonra aynı çerçeve başka bir sitede açılınca kayıt yeniden doluyor, ilk sitede gizleme geri geliyordu; Firefox'ta duraklatılmış sitelerin çerçevelerinde bile. Kayıt artık üstteki siteyle birlikte tutuluyor; üst site bilinmiyorsa çerçeve her seferinde arka plana soruyor.
- **AX-Brain öğrendiklerini yazamazsa kaybetmez:** izleyici kayıtlarının diske yazılması başarısız olunca o kayıtlar bir daha denenmiyordu; şimdi sonraki yazmada tekrar deneniyor. Veritabanı bir kez açılamazsa da öğrenme, eklenti yeniden başlayana kadar durmuyor.
- **SponsorBlock sunucusu yanıt vermezse beklemez:** istek 10 saniyede kesiliyor ve sunucu 5 dakika rahat bırakılıyor; önceden yanıt vermeyen sunucuya her video için yeni istek gidiyordu.
- **Sıkı güvenlik politikalı sitelerde tekrar eden hata yok:** parmak izi gürültüsü, sayfanın politikası engellediğinde aynı sayfada yeniden denenmiyor; site her çalışan için yeni bir ihlal raporu almıyor.
- Kullanılmayan bir sabit silindi; SponsorBlock önbelleği, 404 ve geri çekilme davranışı için test eklendi.

## 6.7.0

- **YouTube sponsor bölümleri varsayılan olarak atlanır:** SponsorBlock artık yeni kurulumlarda açık; önceki sürümlerden gelenlerde de bir kez açılır (ayar sürümü 8). Sponsor, kanalın kendi tanıtımı ve "abone ol" hatırlatmaları kendiliğinden atlanır; giriş, kapanış ve önizleme için düğme çıkar. Her video için sponsor.ajay.app'e video kimliğinin SHA-256 özetinin yalnızca ilk 4 karakteri gider; sunucu IP adresini görür. Video › "YouTube sponsor bölümlerini atla (SponsorBlock)" ile kapatılabilir; güncellemeden sonra kapatılırsa kapalı kalır.
- **"Sorunu bul" kaldığı adımı unutmaz:** sihirbaz bir katmanı kapatıp sayfayı yeniliyor, sonra sayfanın düzelip düzelmediğini soruyordu. Denemek için sayfaya tıklayınca açılır pencere kapanıyor, sihirbaz baştan başlıyordu; kapattığı katman ise kapalı kalıyordu. Her yeni denemede bir katman daha kapanıyor, son adımlara (gizlilik, video, ağ) hiç gelinmiyordu. Adım artık tarayıcı oturumu boyunca saklanıyor: pencereyi yeniden açınca aynı adımdan devam ediyor. "Kapat" ya da "Vazgeç ve geri al" kaydı siliyor.

## 6.6.0

- **AX-Brain seçtiğiniz reklamlardan öğrenir:** öğe seçiciyle bir reklamı engellediğinizde AX-Brain reklamın götürdüğü siteyi (örneğin bir bahis ya da kampanya sayfası) ve reklamı sunan sunucuyu not eder. Aynı yere giden resimli afişler ve aynı sunucudan gelen reklam çerçeveleri, listeler onları tanımasa bile, başka sitelerde de kendiliğinden gizlenir. Sunucu 3 farklı sitede reklam olarak işaretlenirse ağ isteği de engellenir. Siteyi bozmamak için: çok yazı içeren ya da birçok siteye bağlantı veren kutulardan, sayfanın kendi sitesinden, yaklaşık 5.900 tanınmış siteden, giriş, ödeme ve ortak CDN alanlarından hiçbir şey öğrenilmez; yazı bağlantıları ve ekranın büyük kısmını kaplayan öğeler gizlenmez; reklam verenin kendi sitesinde hiçbir şey gizlenmez. Gizlenen her öğe AX-Brain'in geri alma bildirimiyle geri getirilebilir; AX-Brain'i bir sitede durdurmak orada gizlemeyi de durdurur. AX-Brain panelinde kaç alan adı öğrenildiği görünür ve "Hepsini unut" ile silinir. Gizli pencerelerde seçilen reklamlardan bir şey öğrenilmez.
- **Reklamı yoğun sitelerde deneme:** 32 popüler, 20 indirme ve 26 dizi/TV sitesi denendi. Ölçülebilen 69 sitede AX kapalıyken 399 görünür reklam alanı ve 8.220 reklam isteği vardı; AX açıkken görünür reklam alanı kalmadı, reklam isteği 105'e indi (site başına bir iki) ve tıklamalarla açılan reklam sekmesi olmadı. Kaybolan bağlantılar incelendi: hepsi reklam, sponsorlu içerik ya da sayfayı kaplayan tanıtım penceresiydi.

## 6.5.0

- **Üçüncü taraf çerezleri varsayılan olarak engellenir:** sayfanın başka sitelere gönderdiği isteklerden (izleme pikselleri, betikler, ölçüm istekleri) Cookie ve Set-Cookie başlıkları siliniyor. Eskiden bu yalnız "Sıkı" profilde açıktı; artık "Dengeli" profilde de açık ve mevcut kurulumlarda bir kez açılıyor. Siteleri bozmaması için iki istisna var: gömülü pencereler (giriş, 3D Secure, yorumlar, oynatıcılar) kendi çerezlerini koruyor; giriş, ödeme, banka ve doğrulama (captcha) siteleri de her yerde çerezlerini koruyor. Simgedeki sayı yalnız engellenen adresleri saydığı için bu kural sayıyı artırmıyor. Bir site bozulursa o sitede gizlilik korumasını kapatmak yeterli.

## 6.4.0

- **Tanınmış sitelerde giriş pencereleri açılır:** pop-up kalkanı, sitenin kodu başka bir alandan (CDN) geldiğinde giriş, ödeme ve paylaşım pencerelerini reklam sanıp kapatabiliyordu. Yaklaşık 5.900 tanınmış sitede (benzer alan adı korumasının kullandığı liste) ve okul/üniversite alanlarında (edu.tr, k12.tr) kalkan artık "Gevşek" çalışıyor: yalnızca kesin reklam numaralarını (pop-under, sayfayı kaplayan reklam katmanı) durduruyor. Yetişkin siteleri ve herkesin sayfa açabildiği barındırma alanları bu listede yok. "Sıkı" modu seçen kullanıcıda değişiklik yok.
- **Girişte sekme geri çevrilmez:** "Giriş yap" gibi bir düğmeye tıklayınca ya da parola yazınca site sekmeyi başka bir alandaki giriş sayfasına gönderiyorsa, AX bunu reklam yönlendirmesi sanıp sekmeyi giriş sayfasına geri döndürebiliyordu; giriş döngüye giriyordu. Giriş sürerken (2 dakika) bu yönlendirme kontrolü susuyor. Sekmenin tanınmış giriş ve ödeme sitelerine (Google, Microsoft, Apple, PayPal, OAuth/SAML adresleri) gitmesi de artık hiç engellenmiyor. "Gevşek" modda bu kontrol tamamen kapalı.

## 6.3.8

- **Simgeye tıklayınca pencere hemen açılır:** açılır pencere içini çizmeden önce ayarları arka plandan bekliyordu. Arka plan uykudan uyanırken ya da başka bir işle meşgulken pencere 25 piksellik boş bir kare olarak kalıyor, açılmamış gibi görünüyordu. Ayarlar artık doğrudan tarayıcının deposundan okunuyor. Arka plan 2 saniye meşgulken pencere eskiden 2 saniyede, şimdi 0,08 saniyede doluyor.

## 6.3.7

- **Twitch'te kanalı açınca ekran kararmaz:** AX reklam sırasında reklamsız bir yedek yayın istiyordu, ama isteğe bir cihaz kimliği ekliyordu. Twitch cihaz kimliği olan isteklere sık sık kendi açılış reklamını veriyor; bazı kanallarda bütün yedekler reklamlı geliyor, AX de reklam yerine boş görüntü koyuyordu. Kimlik artık gönderilmiyor. 20 kanalda kimliksiz istenen 72 yedeğin hiçbiri reklamlı gelmedi.

## 6.3.6

- **Kick'te reklam arasında ekran kararmaz:** Kick'in oynatıcısı reklam eklenebilen bir yayın anahtarı istiyor. Aynı yayının reklamsız bir anahtarı ("aws:ads-opt-out") Kick'in kanal bilgisinde de var. AX artık oynatıcıya bu reklamsız anahtarı veriyor, yani yayına hiç reklam eklenmiyor. Eskiden reklam parçaları boş görüntüyle değiştiriliyor, ekran reklam boyunca kararıyordu. Bu yöntem yedek olarak duruyor. Kayıtlı yayınlar (VOD) bu değişikliğin dışında.

## 6.3.5

- **Twitch'te reklam arasında ekran daha az kararır:** AX reklam başlayınca reklamsız yedek yayını o an istiyordu. Twitch her yeni isteğe önce 30 saniyelik kendi reklamını veriyor, bu yüzden yedek de reklamlı geliyor, AX de boş görüntü koyuyordu. Yedekler artık yayın açılınca alınıyor ve reklamlar arasında saklanıyor; reklam geldiğinde yedeğin kendi reklamı çoktan bitmiş oluyor. Sayfayı açınca gelen ilk reklamda yayın henüz yok; o sırada ekran yine kararabilir.

## 6.3.4

- **Twitch'te reklam arasında küçük pencere çıkmaz:** Twitch reklam arasında yayını sohbetin üstünde küçük bir pencerede de oynatıyordu. AX ana oynatıcıya reklamsız yayını verdiği için bu pencere gereksizdi. AX artık bu pencerenin yayın isteğini boşaltıyor, Twitch de pencereyi açmıyor. Ana yayın etkilenmez.
- **Twitch'te reklam yazısı çıkmaz:** yayın sürerken de Twitch'in "Bu reklam arasından sonra … yayını başlayacak" yazısı, geri sayımı ve ilerleme çubuğu görünüyordu. Bunlar artık gizleniyor.

## 6.3.3

- **Çerez bildirimi araması daha erken durur:** banner bulunamayan sayfada 558 kural yarım saniyede bir, 20 kez daha aranıyordu. Sürekli değişen haber sitelerinde bu, sayfa açıldıktan sonra 10 saniye boyunca sürüyordu. Arama artık 10 denemede duruyor. 30 sitede bulunan bannerlar değişmedi; hepsi ilk 4 denemede bulunuyor. Mynet, Onedio ve Milliyet'te arama süresi %30–45 kısaldı.

## 6.3.2

- **AX-Brain uzun sayfalarda daha az işlemci harcar:** sayfa taraması, paragraf içindeki her kelimeyi ve bağlantıyı ayrı ayrı inceliyordu. Wikipedia gibi uzun yazılarda bu, sayfanın kendi betiklerinden daha fazla zaman alıyordu. Kendi kutusu olmayan düz metin artık atlanıyor, bağlantı adresleri sayfa başına bir kez çözülüyor. 18 sitede gizleme kararları değişmeden puanlama %27 kısaldı, Wikipedia'da yarıya indi.

## 6.3.1

- **Koruma "Yenile"den sonra kapanmaz:** eklentiler sayfasında "Yenile"ye basınca tarayıcı AX'in sayfa betiklerini siliyor, AX de aynı sürümde olduğu için onları geri yazmıyordu. Panel korumayı açık gösterirken Twitch, Kick ve YouTube video reklamları, sayfada reklam gizleme ve pop-up koruması çalışmıyordu; ağ engelleme sürüyordu. AX artık her başlangıçta betiklerin yerinde olup olmadığına bakar, yoksa yeniden kurar. Hata 5.7.5'te girmişti.

## 6.3.0

- **Profil menüsü artık gizlenmiyor:** avatar ya da "Hesabım" düğmesinin açtığı menü sayfanın üstünde durduğu için AX-Brain onu reklam sanıyordu. "Çıkış Yap" / "Sign out" içeren kutu artık hesap kutusu sayılır. Menü açtığını bildiren bir düğmenin (`aria-haspopup`, `aria-expanded`) hemen yanında açılan kutu da korunur. Aynı tıklamayla başka yerde açılan reklam yine gizlenir.
- **Açılmamış kutu önceden kapatılmıyor:** sayfada gizli bekleyen menü ve pencereler, daha açılmadan reklam sayılıp kapatılabiliyordu; düğmeye basınca da açılmıyorlardı. Artık ekrana geldiklerinde değerlendirilirler.
- **Arka plan boşuna uyanmıyor:** simge sayacı, sahte adres uyarısı ve yenileme sezgisi her sayfa açılışını dinliyordu. Artık sayfa yalnız bildirecek bir şey olduğunda haber verir; daha önce açılmış bir sitenin AX-Brain modeli de depodan okunur. Aynı sitede gezinirken arka planın uyanık kaldığı süre %99'dan %24'e indi.
- **Filtre listeleri AX-Brain'den önce çalışır:** listenin zaten gizleyeceği kutu için ayrıca tahmin yapılmaz.
- **Sayaç eksik saymıyor:** yeni sayfada aynı anda engellenen adreslerden yalnız biri sayılabiliyordu.

## 6.2.0

- **Yanlış engeller sürüm beklemeden düzelir:** yeni "AX Uyumluluk" listesi (`filters/ax-compat.txt`) bu depoda durur; eklenti onu öteki listelerle birlikte 12 saatte bir günceller. Bir sitede engellenen dosyayı açabilir, gizlenen kutuyu gösterebilir, sitenin pencerelerine izin verebilir (`@@*$popup,domain=site.example`). Yalnız istisnalar geçerlidir: liste hiçbir şeyi engelleyemez ya da gizleyemez. Pencere izni Sıkı kipte uygulanmaz. Şu an boştur; Listeler sayfasından kapatılabilir.
- **AX-Brain yüklenmekte olan sayfayı gizlemez:** menüsünü önce, içeriğini sonra çizen sitelerde sayfanın tamamı reklam kutusu sanılıyordu; vimeo.com/watch bomboş kalıyordu. Pencereyi dolduran sayfa kabuğu ve menü içeren öğeler artık korunur. WebP resim de artık yalnız sayfanın üstünde duran ve başka siteye giden bir kutudaysa reklam işaretidir; eskiden Turkcell'in ana görseli ve Sporx'un manşeti bu yüzden gizleniyordu.
- **Sitenin kendi üst çubuğu gizlenmez:** ana sayfaya giden logosu olan ince ve geniş çubuk artık reklam sayılmaz. sozcu.com.tr'de "Giriş Yap" düğmesini taşıyan üst çubuk, içindeki YouTube bağlantısı yüzünden gizleniyordu.
- **Kaybolan giriş bağlantıları geri geldi:** listelerin `set-constant, Object.prototype.…` kuralları sayfadaki her döngüye fazladan bir özellik sokuyor, eski jQuery kullanan sitelerin kodu sessizce duruyordu. sporx.com'da "Üye Girişi" bağlantısı hiç gelmiyordu. Özellik artık uBlock'taki gibi döngülerde görünmez.
- **Kurulumdan hemen sonra değiştirilen ayar kaybolmaz:** kurulum ve güncelleme adımı ayarları okuyup biraz sonra geri yazıyordu; arada yapılan değişiklik sessizce geri dönebiliyordu. Yük altında 60 denemenin 21'inde oluyordu, artık olmuyor.
- **Liste güncellemesi sayfa betiklerine hemen yansır:** güncellenen ya da panelden açılıp kapatılan bir listenin betik kuralları, başka bir ayar değişene kadar eski hâliyle kalıyordu.
- **Yayın kapısı:** etiketle yayınlayan GitHub iş akışı da giriş pencerelerini ve pop-under'ları sınar; geçmezse yayınlamaz.

## 6.1.1

- **Google ve Facebook giriş pencereleri artık kapanmıyor.** Adresinde `=popup` geçen her pencere kesin reklam sayılıyordu; Google (`ux_mode=popup`), Facebook (`display=popup`) ve Notion giriş pencerelerini tam da böyle adlandırır. Artık yalnız reklam adlı parametreler (`creativeId=popup`, `ad_format=popup`) ve `popunder` sayılır. Deezer, Duolingo, TikTok, Dropbox ve Notion'da eklentili ve eklentisiz karşılaştırılarak bulundu.
- **Facebook ile giriş betiği yükleniyor.** Brave Unbreak listesi Facebook ve X betiklerini engeller, sonra `$tag=fb-embeds` ve `$tag=twitter-embeds` istisnalarıyla geri açar; istisnalar derlenirken atılıyordu. Yan etkisi: Facebook düğmesi olan siteler Facebook'a, gömülü gönderisi olan siteler X'e yeniden bağlanabilir. Bunu istemeyenler Gizlilik sayfasındaki "tıklayınca yükle" seçeneğini açabilir; Sıkı profilde zaten açıktır.
- **`node e2e/login-check.ts`** gerçek giriş sayfalarını eklentili ve eklentisiz karşılaştırır; hiçbir şey yazmaz, giriş yapmaz.

## 6.1.0

- **Giriş sırasında pencereler açılır:** bir giriş düğmesine basınca ya da şifre alanına yazınca, o sayfadaki düğmeler 2 dakika pencere açabilir (hesap seçme, kod onaylama). Kesin reklam pencereleri ve boş yere tıklayınca açılanlar yine engellenir. Sıkı kipte değişiklik yok.
- **Yanlış engel kendini düzeltir:** aynı sitede engellenen pencereyi iki kez "Aç" ile açarsanız site izinlilere eklenir. Bildirim bunu söyler ve "Geri al" düğmesi verir. Sayım yalnız bellekte tutulur, tarayıcı kapanınca silinir; gizli pencerede yapılmaz.
- **"Bu sitede bir şey mi bozuk?"** bir sayfayı bir dakika içinde iki kez yenileyip popup'ı açarsanız, bozan katmanı bulan sihirbaz en üstte önerilir. Sade popup'ta da görünür.
- **Sorun raporu** bu sayfada engellenen adres sayısını ve engellenen pencerelerin sitelerini de içerir. Yine hiçbir yere gönderilmez ve sayfa adresi yazılmaz.
- **Sürüm kapısı:** `npm run release`, giriş pencereleri açılmıyorsa ya da pop-under kaçıyorsa paketlemez (`npm run gate`).

## 6.0.0

- **Panel menüsü gruplandı:** Koruma, Gizlilik, Güvenlik ve Araçlar.
- **Ayar arama:** menünün üstündeki kutu sayfaları ve ayarları bulur; Enter ilgili ayara götürür. "cerez" yazınca "Çerez" de bulunur.
- **Görünüm sayfası:** tema (koyu, açık, sistemle aynı), renk (mavi, yeşil, mor, turuncu), simge sayacı, popup'ta görünecek kartlar.
- **Pencereler sayfası:** pop-up ayarları Reklam sayfasından ayrıldı. Engellenen pencere bildirimi kapatılabilir.
- **Sade popup:** sağ üstteki ok popup'ı site, ana anahtar, kısa duraklatma ve sayaçlara indirir; seçim hatırlanır. Güvenlik uyarıları ve engellenen pencereler her zaman görünür.
- **"Giriş çalışmıyor" düğmesi:** o sitede korumayı 10 dakika kapatır, sayfayı yeniler ve kendiliğinden geri açar. 30 dakika ve 1 saat seçenekleri de var; popup korumanın ne zaman döneceğini yazar.
- **Sayaç kartı:** popup'taki kural sayısının yerinde bu sayfada engellenen adres sayısı var.
- **Klavye ve sağ tık:** Alt+Shift+P duraklatır ya da sürdürür, Alt+Shift+H öğe seçtirir, Alt+Shift+L giriş için 10 dakika duraklatır. Aynı işlemler ve "Bu sitede pencerelere izin ver" sağ tık menüsünde. Yeni `contextMenus` izni bunun için.

## 5.9.3

- **Simge sayacı reklamsız sitelerde artmaz:** sayıyı tarayıcı tutuyordu ve hiçbir şey engellemeyen başlık kurallarını, aynı adresin her tekrarını da sayıyordu. Canlı Gemini sayfasında simge 2 dakikada 330'a çıkarken gerçekte engellenen istek 17, farklı adres 2 idi. Artık eklenti sayıyor: sayfada engellenen her farklı adres ve kapatılan pencere bir kez. Arka plandaki ölçüm istekleri (`fetch`, `sendBeacon`) engellenir ama sayılmaz. Aynı sayfada yeni sayı 1 ve sabit. Sayılar bu yüzden öncekinden çok küçüktür; engelleme azalmadı.
- **Sayaç kapatılabilir:** panelin Özet sayfasında "Simgede engellenen sayısını göster". Popup, sayfadaki sayının ne anlama geldiğini yazar.
- **`webRequest` izni zorunlu oldu:** sayaç bunsuz çalışamaz. İzin yalnız izler, engellemez; ayrıntılı raporlar artık ayrıca izin istemez.
- **Ağdan izleyici öğrenme ayrı bir ayar:** eskiden bu iznin verilmesiyle açılıyordu. Şimdi panelin AX-Brain sayfasında, varsayılan kapalı. Daha önce ağdan öğrenmiş kurulumlarda açık kalır.

## 5.9.2

- **Sayfa içi giriş kutuları gizlenmez:** AX-Brain sabit duran, üstte açılan ve "devam et" yazan her kutuyu reklama benzetiyordu. Artık telefon, tek kullanımlık kod ya da kullanıcı adı alanı olan kutulara, "Giriş yap" ve "Google ile devam et" düğmelerine, Google, Apple ve Facebook giriş çerçevelerine dokunmuyor. Giriş penceresinin parçaları (ör. QR kodu) da korunur. Kutudaki bir bağlantı başka bir siteye ya da reklam adresine gidiyorsa veya kutu reklam adı taşıyorsa koruma geçmez: "Giriş yap" yazan bahis reklamları gizlenmeye devam eder.
- **İstediğiniz pencere açık kalır:** "Giriş yap", "Öde" ya da "Paylaş" düğmesine bastıktan sonraki 2 saniyede açılan kutu gizlenmez.

## 5.9.0

- **Giriş ve ödeme pencereleri açılır:** pop-up kalkanı, tanımadığı bir betiğin ya da adresin açtığı her pencereyi reklam sayıyordu. Artık giriş işaretlerine bakıyor: OAuth, OpenID ve SAML adresleri; "Giriş yap", "Google ile devam et", "Öde", "Paylaş" gibi düğme yazıları; bilinen giriş SDK'ları; sayfanın stil dosyalarını da sunan kendi CDN'i. Yerel test sayfasındaki 6 giriş akışının 5.8.2 hiçbirini açmıyordu, 5.9.0 altısını da açıyor. Pop-under adresleri, sayfayı kaplayan katmanlar ve boş alana tıklayınca açılan pencereler engellenmeye devam eder.
- **Engel artık sessiz değil:** bir düğmenin açtığı pencere engellenirse sağ altta 8 saniyelik bir bildirim çıkar: "Aç" ve "Bu sitede izin ver ve yenile". Popup'ta engellenen pencereler ve aynı izin anahtarı görünür. Gizli pencerede site izni kaydedilmez.
- **Hassasiyet ayarı:** panelin Reklam sayfasında Gevşek / Dengeli / Sıkı. Dengeli varsayılandır; Sıkı eski davranışa yakındır.
- **Bağlantıdan girişe yönlendirme:** sitenin "/login" bağlantısı tanınmayan bir kimlik sağlayıcının OAuth adresine gidiyorsa artık geri çevrilmez.

## 5.8.2

- **YouTube'da simge sayacı yayın boyunca artmaz:** üçüncü taraflara giden ayrıntılı tarayıcı bilgisini (Client Hints) silen kural her `fetch` isteğine uygulanıyordu. Canlı yayının birkaç saniyede bir gelen her video parçası (`googlevideo.com`) ve kaydırınca yüklenen her simge, engellenmediği halde sayaca ekleniyordu. Kural artık yalnız bu bilgiyi okuyabilen üçüncü taraf betiklere ve çerçevelere uygulanıyor. YouTube'un izleme kayıtları (`log_event`, `play.google.com/log`) gerçekten engellendiği için oturum açıkken kaydırırken sayılmaya devam eder.

## 5.8.1

- **Siteler sayfasında site adları görünmez:** duraklatılan ve ayarı değiştirilen siteler panelde adlarıyla değil "Site 1", "Site 2" diye listelenir; ekranı başkası görse de hangi sitelerin olduğu anlaşılmaz. Ayarlar ve "Korumayı aç" düğmesi aynı çalışır.

## 5.8.0

- **Yeni arayüz:** popup ve panel tek bir renk sisteminde birleşti: sade lacivert-gri yüzeyler, işlemler için tek mavi, "açık/korunuyor" için yeşil. Gradyanlar ve büyük harfli etiketler kalktı; metinler en az 4,5:1 kontrastla okunuyor.
- **Popup'ta açık tema:** popup artık panelde seçilen açık ya da koyu temayı izliyor. Önceden yalnız koyu renkteydi.
- **Panelde yan menü:** geniş pencerelerde sayfalar soldaki menüde, dar pencerelerde üstte kaydırılabilir sekmelerde. Her ayarın açıklaması kendi anahtarının altında, ayarlar arasında çizgi var.
- **Okunur yazı boyutu:** Chrome eklenti sayfalarında yazıyı %75'e küçültüyordu; panel 10,5 px yerine artık 14 px yazıyla açılıyor. Klavyeyle gezinmede her düğme ve bağlantıda odak çerçevesi görünür; "hareketi azalt" ayarında geçişler kapanır.

## 5.7.5

- **Kardeş sitelerin resim sunucusu reklam sunucusu sayılmaz:** AX-Brain, gizlediği kutudaki resimlerin sunucusunu 3 sitede görünce o sunucuyu her yerde engelliyordu. Aynı grubun siteleri (ör. hurimg.com kullanan Hürriyet, Posta, Fanatik) ortak bir resim sunucusu kullandığından, yanlış gizlenen bir "ilgili haberler" kutusu bütün grubun fotoğraflarını silebilirdi. Sayfanın görünür resimlerini de getiren sunucu artık öğrenilmiyor.
- **AX-Brain hareketli sayfalarda taramayı bırakmaz:** sürekli kendini yeniden çizen bir haber bandı ya da slayt, sayfa değişikliklerinin taranmasını sonsuza kadar erteliyordu. Kaydırınca gelen reklamlar bakılmadan kalıyordu. Tarama artık en geç 200 ms içinde çalışıyor.
- **Güncellemede kurulum bir kez çalışır:** her güncellemede kurallar ve filtreler iki kez baştan yazılıyordu.

## 5.7.4

- **Simge sayacı sonsuza kadar artmaz:** YouTube canlı yayın sohbetindeki her mesajla ve sayfa kaydırıldıkça yeni resimler yükleniyor, sayaç da her biri için artıyordu. Sebep reklam değildi: üçüncü taraf isteklerden ayrıntılı tarayıcı bilgisini silen başlık kuralı (Client Hints) her avatar ve küçük resimde sayaca ekleniyordu. Kural artık resim, video, yazı tipi ve stil dosyalarına uygulanmıyor.
- **Devlet sitelerinde pencereler açılır:** e-Nabız'da randevu alırken açılan pencere, reklam olmadığı halde engelleniyordu. Pop-up koruması ve AX-Brain artık devlet bölgelerinde (gov.tr, bel.tr, pol.tr, tsk.tr, .gov, .mil) çalışmıyor. Bu sitelerde reklam bulunmuyor; ağ engelleme listeleri yine de çalışır.

## 5.7.3

Yetişkin sitesi dizinindeki 324 ücretsiz tüp, OnlyFans sızıntı ve TikTok tarzı sitede AX açıkken yapılan taramada bulunan açıklar kapatıldı.

- **Tıklanan bağlantının yerine reklam açılmaz:** sitenin kendi sayfasına giden bir bağlantıya tıklanınca bazı siteler sekmeyi script ile başka bir reklam sitesine gönderiyordu (pornmz). Artık bu yönlendirme durduruluyor ve tıklanan sayfa açılıyor. Giriş ve ödeme siteleri (Google, Apple, PayPal…) her zaman geçer.
- **Video oynatıcıya tıklamak sekme açmaz:** gömülü oynatıcıdaki reklam scripti, oynatıcıya tıklanınca kendi sitesini yeni sekmede açabiliyordu, çünkü bir scriptin kendi sitesini açması giriş penceresi sayılıyordu (whereismyporn). Videonun üstüne yapılan tıklama artık hiçbir zaman pencere açma izni vermez.
- **Yeni reklam sunucuları:** ruhmcaga.in, displayendpointstarring.com, 01tube.com, mydaddy.cc, porndude.tv, findcam.com, imlmediahub.com ile video küçük resmi gibi gösterilen yapay zekâ reklamları (deepnudehd.com, deepdresszone.com, genspicy.ai) üçüncü taraf olarak engellenir.
- **Yerleşik gizleme kuralları:** engellenen bu reklam çerçevelerinin boş kutuları, video gibi görünen FapHouse bağlantıları (`/fh-out/`), tüp sitelerindeki canlı kamera banner'ları ve Stripchat beyaz etiketli kamera kutuları artık her sitede gizlenir.

## 5.7.2

- **Oynatıcısını kendisi yükleyen siteler yeniden çalışır:** eklenti hls.js, Video.js, Shaka ve dash.js adlarını sayfa açılmadan `window` üzerinde tutuyordu. `'Hls' in window` diye bakıp oynatıcıyı yalnız yoksa yükleyen sayfalar onu hiç yüklemiyor, video açılmıyordu. Artık yalnız reklam ayarı budanan oynatıcılar (JW Player, Fluid Player, KVS) önceden yakalanıyor; diğerleri sayfa yükledikten sonra fark ediliyor.

## 5.7.1

- **Arkada kalan sekmede reklam açılmaz:** bir bağlantı yeni sekmede açıldıktan sonra sayfa, geride kalan sekmeyi script, meta refresh ya da form ile başka bir siteye (reklama) gönderemez. Chromium tıklama sırasındaki script yönlendirmesini bağlantı tıklaması saydığı için arka plandaki yönlendirme koruması bunu görmüyordu; artık sayfa içinde Navigation API ile durduruluyor. Koruma tıklamadan sonraki 5 saniye boyunca, sekme arka planda kaldıysa bir dakika boyunca açık kalır. Kullanıcının kendi tıklamaları ve tıklanan bağlantının kendisi her zaman geçer. Navigation API'si olmayan eski Firefox sürümlerinde yalnız arka plan koruması çalışır.
- **Ara reklamdan sonra video sona atlamaz:** JW Player ve Video.js reklam arasında filmin `<video>` öğesini reklam işaretli kutunun içinde bırakıyordu. Reklam videosunu sonuna saran adım bu yüzden filmin kendisini sona atlatıyor, oynatıcı bozuk görünüyordu. Reklam arasının dışında oynamış bir kaynak artık hiç sarılmıyor.

## 5.7.0

- **AX-Brain reklam sunucularını kendi öğrenir:** listelerin kaçırdığı bir reklamı gizlediğinde, reklamın çerçevesini, resmini ya da videosunu veren sunucuyu not eder. Aynı sunucunun reklamı 3 farklı sitede gizlenince o sunucu her yerde ağ düzeyinde engellenir; reklam artık hiç yüklenmez. Ortak CDN'ler (WordPress, imgur, Akamai…), video oynatıcılar (JW Player, Vimeo, Dailymotion), büyük platformlar, giriş ve ödeme siteleri hiç öğrenilmez. Engel yalnız üçüncü taraf alt kaynaklara uygulanır, sayfa açılışlarına dokunmaz ve listelerdeki istisnalar önce gelir.
- **Bozarsa kendini düzeltir:** bir sitede sayfa bozulursa (gözetleyici geri alırsa) ya da kullanıcı "AX-Brain burada yanıldı" derse, o sitedeki reklam bilgisi unutulur ve gerekiyorsa engel kalkar. Reklam görmek izleme sayılmaz; çerez silme kararını etkilemez.
- Panelde "Öğrenilen izleyiciler ve reklam sunucuları" listesi ikisini birlikte gösterir; her kaydı tek tek unutabilirsiniz.

## 5.6.0

- **Kick yayın içi reklamları:** Kick, reklamları (yayıncıdan bağımsız) Amazon IVS akışının içine sunucu tarafında ekliyor; liste kuralları bunları yakalayamıyordu. Twitch'teki oynatma listesi filtresi artık Kick'te de çalışıyor: "live" olarak işaretlenmemiş her reklam parçası boş bir klibe çevrilir, reklam bitince oynatıcı canlı yayına geri atlar. Kick'te reklamsız yedek liste olmadığı için reklam süresince ekran kararır ve ses kesilir. Ayar: Video → "Twitch ve Kick video reklamlarını kaldır".
- Kick oynatıcısı worker'ını blob yerine kendi dosyasından açtığı için filtre bir blob içinden yüklenir; worker'ın göreli istekleri (wasm dosyası) gerçek adrese çözülür, yoksa oynatıcı hiç başlamıyordu.

## 5.5.0

- **Resmi devlet siteleri öne çıkar:** `gov.tr` gibi devlet alanlarındaki https sayfalarda popup en üstte vurgulu, yeşil bir "Resmi devlet sitesi" kartıyla açılır. Popup'ı açmadan da eklenti simgesinde yeşil bir ✓ rozeti görünür; simgenin üzerine gelince "Resmi devlet sitesi (gov.tr)" yazar. O sekmede rozet engellenen istek sayısının yerine geçer. Adres http ise ya da sahte görünüyorsa rozet çıkmaz.

## 5.4.0

- **Arayüz bileşenleri Radix Primitives ile:** popup ve paneldeki tüm açma/kapama anahtarları (`@radix-ui/react-switch`) ile popup'taki site ve "Tüm siteler" seviye seçicileri (`@radix-ui/react-toggle-group`) Radix bileşenlerine geçti. Seviye seçicilerde ok tuşlarıyla gezinme ve tutarlı odak artık hazır geliyor. Görünüm ve metinler aynı kaldı; kütüphane stil, font ya da dış istek getirmez.

## 5.3.3

- **Sahte giriş uyarısı atlatılamaz:** herkesin sayfa yayımlayabildiği marka adresleri (`sites.google.com`, `docs.google.com`, `script.google.com`, `forms.office.com`, `onedrive.live.com`) artık o markanın kendi sitesi sayılmaz. Önceden böyle bir sayfa başlığına "Google" da yazınca, taklit ettiği başka markanın (örneğin PayPal) uyarısı çıkmıyordu.
- **Liste güncellemesi scriptlet'leri:** sayfa, eklentinin olayını taklit edip önce kendisi gönderirse gerçek güncel kurallar o sayfada hiç çalışmıyordu. Dinleyici artık açık kalır, aynı kuralı iki kez çalıştırmaz ve sayfa dinleyicilerinden önce yakalar.
- **Kripto madenci bildirimi:** sayfa sahte "uyarı" olaylarıyla gerçek "durduruldu" bildirimini bastıramaz; her tür bir kez bildirilir.

## 5.3.2

- **Kapatılmış scriptlet kuralları:** listelerde yorum satırına alınmış (`! a.com,b.com##+js(...)`) kurallar, satırdaki ilk siteden sonraki sitelerde yine çalışıyordu (örneğin `play.max.com`, `motorsport.com`, `derstandard.de`). Yorum satırları artık hiç derlenmez; hem paketteki tablolar hem liste güncellemeleri düzelir.
- Arşivdeki eski v4 JavaScript sürümü (`legacy/`) depodan kaldırıldı; derlenmiyor ve test edilmiyordu. Git geçmişinde duruyor.

## 5.3.1

- **YouTube altyazıları:** Optimal ve Tam korumada altyazılar ekranda bir anda topluca görünebiliyordu. `trusted-edit-inbound-object` kuralları (YouTube için listede 9 tane) sayfanın her `JSON.stringify` çağrısına nesnenin bir kopyasını veriyordu; kopya sınıfın `toJSON` ve prototipini kaybettiği için YouTube'un yazdığı veri değişiyordu. Artık kopya yalnız kural gerçekten bir şey değiştirdiğinde kullanılır, sınıf nesneleri hiç kopyalanmaz (daha az iş).

## 5.3.0

- **KVS oynatıcı:** oynatıcının kendi "reklam engelleyiciyi kapatın" kontrolü (`protect_block`) kapatılır; video, yerine uyarı resmi konmadan oynar. `kt_player` sayfaya `function` bildirimiyle tanımlandığında da reklam ayarları (`adv_*`) silinir; önceden bu durumda hiç silinmiyordu, ön reklam istekleri gidiyordu.
- **Reklamı seç:** seçici sayfanın üstüne saydam bir katman koyar. Başka siteden gelen iframe reklamlar da seçilir, tıklama reklama gitmez. Sayfayı kaplayan görünmez tıklama katmanlarının altındaki öğe seçilir. Sayfa metninin yarısından fazlasını gizleyecek bir kural kaydedilmez, ne yapılacağı söylenir. "Benzerlerini de gizle" sınıfsız bir öğede yalnız aynı yerdeki kardeşlerini seçer; önceden sayfadaki tüm `div`'leri gizleyebiliyordu.

## 5.2.0

- **Tüm siteler için koruma seviyesi:** popup'ta "Tüm siteler: Optimal / Tam". Optimal genel gizlemeyi ve AX-Brain'i kapatır (daha hafif, site bozma riski düşük); Tam hepsini açar. Her site popup'taki Kapalı / Temel / Optimal / Tam ile kendi seviyesini ayrıca seçebilir; genel ayarla aynı seviyeye dönen site yeniden genel ayarı izler. Varsayılan Tam (önceki davranış).
- Giriş kilidi ve sayfa güvenlik kontrolleri kozmetik kalkandan bağımsız çalışır.
- Simgedeki engelleme sayısı, sayfayı yenilemeden adres değiştiren sitelerde (YouTube'da video değiştirmek gibi) yeni sayfada sıfırdan başlar; önceden birikiyordu.
- Sahte görünen adreste simgedeki kırmızı "!" artık her zaman görünür; önceden yalnız duraklatılmış bir site varken çalışıyordu.
- YouTube'da sayfayı kaydırdıkça simgedeki sayı artmaz: listelerin engellediği kullanım pingleri (`log_event`, `qoe`) sayfada boş başarılı yanıtla karşılanır, ağa hiç çıkmaz.
- **Video oynatıcılar:** oynatıcı reklam katmanı artık varsayılan açık (önceden beta, isteğe bağlıydı; eski profillerde bir kez açılır). Fluid Player ve KVS oynatıcıların reklam listesi silinir; herhangi bir reklam sunucusunun `/vast`, `/vast.php`, `/vmap` ... isteğine "reklam yok" yanıtı verilir, video beklemeden başlar.
- **Türk resmi siteleri:** edu.tr ve k12.tr (okul, üniversite) ve Türkiye'deki bankaların gerçek alan adları popup'ta yeşil kutuyla tanınır; bu adreslerde taklit uyarısı çıkmaz. Banka taklitleri için marka listesi genişledi.
- **Sahte site koruması:** adında belediye, bakanlık, valilik gibi kamu kurumu geçen devlet dışı adresler uyarı alır. Başlığında veya logosunda bakanlık, belediye, Cumhurbaşkanlığı, Gelir İdaresi, SGK gibi bir kurum adı geçen devlet dışı sayfalarda giriş kilitlenir. Kilit artık şifreyle birlikte kart numarası, CVV, tek kullanımlık kod ve TC Kimlik No alanlarını da kapsar; bu alanlardan biri olan sayfa da denetlenir.
- **Performans:** her sayfada çalışan betikler küçüldü: sayfa güvenliği 278 KB'tan 8 KB'a, kozmetik 181 KB'tan 13 KB'a, AX-Brain tarayıcısı 299 KB'tan 29 KB'a, çerez bildirimi 268 KB'tan 99 KB'a. Alan adı listesi (tldts) yalnız arka planda.
- Popup: emoji yerine tema rengini izleyen çizgi ikonlar, okunur yazı boyutları, hareket azaltma tercihine uyum.
- **Açılır pencereler:** videoya tıklayınca yeni sekme hiç açılmaz. Sayfanın kendini, bir resim veya betik dosyasını yeni pencerede açıp sonra reklama yönlendirmesi (pop-under) ve `creativeId=popup` gibi işaretli reklam adresleri sayfada durdurulur. Aynı sitedeki tıklanan videoyu yeni sekmede açıp eski sekmeyi reklama gönderen siteler (tab-under) için video aynı sekmede açılır, reklam yönlendirmesi durdurulur. Engellenen bir adrese açılan reklam sekmesi hemen kapatılır.
- Listelerin kaçırdığı birkaç reklam sunucusu ağ düzeyinde engellenir.
- "Reklamı seç" açılınca hiçbir şey seçmeden Esc ile kapanır.
- **"Reklam engelleyiciyi kapatın" duvarları:** sayfanın ortasını kaplayan, reklam engelleyiciyi kapatmanızı isteyen kutu (Türkçe, İngilizce, Almanca, Fransızca, İspanyolca, İtalyanca, Lehçe, Hollandaca) arka perdesiyle birlikte kaldırılır; kaydırma kilidi ve içerik bulanıklığı geri alınır. Engelleyici açık kalır. Bilinen tespit kütüphanelerine (FuckAdBlock, BlockAdBlock) "engel yok" yanıtı zaten veriliyordu.

## 5.1.0

### Güvenlik

- **Resmi devlet siteleri:** yalnız devletin alabildiği alanlardaki (gov.tr, bel.tr, pol.tr, gov.uk, .gov, gouv.fr, gob.mx, go.jp ...) adresler HTTPS'te popup'ta yeşil "Resmi devlet sitesi" olarak görünür.
- **Sahte devlet adresi:** devlet alanında olmayıp adında `gov`, `edevlet`, `devlet`, `government` gibi kelimeler geçen adresler ("turkiye-gov-tr.com", "turkiye.gov.tr.ornek.net") yüksek risk sayılır.
- **Sahte sitede giriş durur:** sahte devlet adresi, marka taklidi, başka alfabe harfli adres veya kendini bir marka gibi gösteren giriş sayfasında şifre alanları boşaltılıp kilitlenir, form gönderilmez ve sayfanın üstünde nedenleriyle bir uyarı çıkar. iframe içindeki giriş formları da kilitlenir: çerçevenin kendi adresi veya içinde durduğu sayfa sahteyse. "Yine de giriş yap" yalnız gerçek tıklamayla, o site için oturum boyunca açar.
- Sahte görünen adreste eklenti simgesinde kırmızı "!" rozeti.

## 5.0.0

### AX-Brain 2.0

- **Katman 1:** 12 yerine 48 özellik (geometri, bağlantı, içerik, hash'lenmiş kelime torbası, DOM, davranış) ve paketle gelen küçük bir MLP (48 → 32 → 1, ~1.600 parametre, saf TS). Ağırlıklar `src/engines/brain/mlp-weights.json`.
- **Çevrimdışı eğitim:** `scripts/brain-crawl.ts` Tranco ilk 10.000 + `.tr` ilk 1.000 siteyi başsız Chromium'la tarar; paketteki kozmetik filtrelerin gizleyeceği öğeler 1, kalan görünür adaylar 0 etiketi alır. Site adı yazılmaz, yalnız SHA-256 öneki. `scripts/brain-train.ts` siteye göre ayrılmış test setinde kalite kapısını (kesinlik ≥ %98, yanlış gizleme ≤ %0,5) geçmezse ağırlık yazmaz. Bu sürümün ağırlıkları: 7.602 siteden 71.164 örnek; eğitimde görülmeyen sitelerde kesinlik %98,8, yanlış gizleme %0,036, duyarlılık %49. Elle doğrulanmış altın set yok.
- **Kişisel başlık:** kullanıcının 12 özellikli lojistik modeli MLP'nin kararını kaydırır; ana ağırlıklar donuk kalır.
- **Katman 2:** ağ davranışından izleyici öğrenimi (3+ sitede çerez silme, 6+ site ve 2 sinyalde engel).
- **Katman 3:** Gemini Nano hakemi (isteğe bağlı, cihazda).
- Bozulma bekçisi, açıklanabilir gizleme ve tek tek geri alma.

### Engelleme

- Liste içinde, üst alan adı zaten listelenmişse alt alan adı kuralı atılır. Varsayılan listeler tarayıcının garanti ettiği 30.000 statik kuralı aşarsa derleyici en az görülen kuralları atar (`npm run filters -- --hits hosts.json`, tarama sıklığına göre).
- Liste güncellemelerinden gelen `+js()` satırları sürüm beklemeden sayfaya veri olarak ulaşır (uzaktan kod yok).
- Gelişmiş mod: site × üçüncü taraf × tür dinamik kural matrisi; popup'ta hücreler.
- Yeni scriptlet'ler: `trusted-*` ailesi, `json-edit-*`, `jsonl-edit-*`, `prevent-canvas`, `prevent-dialog`, `prevent-navigation` ve diğerleri. Desteklenmeyen 7 ad kaldı.
- Öğe seçici aynı kaynaklı iframe'lerin içine de girer.

### Gizlilik ve izinler

- **Paranoyak** profil: üçüncü taraf betikler engellenir, site başına izin popup'tan.
- `webRequest` artık isteğe bağlı izin: Katman 2 öğrenimi ve filtre günlüğü yalnız izin verilince çalışır.

### Arayüz

- Filtre günlüğü (isteğe bağlı izinle), istek başına onu durduran kural.
- Kural editörü: sözdizimi renklendirme, satır satır anlık hata, imlecin olduğu satırın kapsamı, eşleşme önizlemesi.
- Genel bakış: tasarruf edilen veri ve süre tahmini.
- Listeler: bölge ve son güncelleme zamanı.

### Firefox

- Surrogate dosyaları Firefox'ta yükleniyor. Önceki "yüklenmiyor" gözlemi test adresindeki port yüzündendi: yol içeren kurallar (`||host/yol`) port taşıyan adreste eşleşmiyordu.

### Test

- E2E: eklentinin kendisi gezinme, popup ve panel boyunca hiçbir dış adrese istek atmıyor (telemetri = 0).
- `e2e/tr-video-check.ts`: en çok izlenen 30 Türk yayın sitesinde video reklam isteklerinin canlı denetimi.
- Eski hattın 9 Node test betiğinin karşılıkları Vitest'te.

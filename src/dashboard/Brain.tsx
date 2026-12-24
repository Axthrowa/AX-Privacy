import { useEffect, useRef, useState } from 'react';
import { THRESHOLD_MAX, THRESHOLD_MIN } from '../engines/brain/brain.ts';
import {
  createJudge,
  NANO_OPTIONS,
  type LanguageModelApi,
  type NanoAvailability,
} from '../engines/brain/nano-judge.ts';
import { L } from '../shared/i18n.ts';
import { Toggle } from './Toggle.tsx';
import { send, type Api } from '../shared/messages.ts';
import type { Settings } from '../shared/types.ts';

type Info = Api['brain/info']['res'];

const STATE_NAME = {
  block: L('engelleniyor', 'blocked'),
  cookie: L('çerezi siliniyor', 'cookies dropped'),
  watch: L('izleniyor', 'watching'),
} as const;

/** Envelope for an exported model, so a settings backup is never mistaken for one. */
const FORMAT = 'ax-brain';

export function Brain({
  settings,
  guard,
}: {
  settings: Settings;
  guard(action: () => Promise<unknown>): Promise<void>;
}) {
  const file = useRef<HTMLInputElement>(null);
  const [info, setInfo] = useState<Info | null>(null);
  const [downloading, setDownloading] = useState(false);
  // Pages have the Prompt API; the worker does not, so the panel checks it here.
  const [available, setAvailable] = useState<NanoAvailability>('unavailable');
  const lm = (globalThis as { LanguageModel?: LanguageModelApi }).LanguageModel;
  useEffect(() => {
    void createJudge(lm).availability().then(setAvailable);
  }, [lm, downloading]);
  const reload = () => guard(async () => setInfo(await send('brain/info', {})));
  useEffect(() => {
    void send('brain/info', {})
      .then(setInfo)
      .catch(() => undefined);
  }, []);

  const learned = (settings.customRules.match(/^[^!\n]*##/gm) ?? []).length;
  const model = info?.model;

  return (
    <section id="brain">
      <h2>AX-Brain</h2>
      <p className="note">
        {L(
          'Filtre listelerinin kaçırdığı reklamları sayfada yerel olarak bulur ve gizler. Seçtiğiniz her reklamdan, "yanlış gizledi" dediğiniz her öğeden öğrenir. Hiçbir veri cihazdan çıkmaz.',
          'Finds and hides ads the filter lists missed, locally on the page. It learns from every ad you pick and every element you mark as wrongly hidden. No data leaves the device.',
        )}
      </p>
      {model && (
        <div className="cards">
          <div className="card">
            <strong>{model.sampleCount}</strong>
            <span>{L('öğrenme adımı', 'learning steps')}</span>
          </div>
          <div className="card">
            <strong>{learned}</strong>
            <span>{L('seçiciyle gizleme kuralı', 'picked hiding rules')}</span>
          </div>
          <div className="card">
            <strong>{Math.round(model.threshold * 100)}%</strong>
            <span>{L('gizleme eşiği', 'hiding threshold')}</span>
          </div>
          <div className="card">
            <strong>
              {model.sampleCount > 0 ? new Date(model.lastUpdated).toLocaleDateString() : '—'}
            </strong>
            <span>{L('son öğrenme', 'last learned')}</span>
          </div>
        </div>
      )}

      {model && (
        <label className="row">
          <span>
            <span>{L('Gizleme eşiği', 'Hiding threshold')}</span>:{' '}
            {Math.round(model.threshold * 100)}%
          </span>
          <input
            type="range"
            min={THRESHOLD_MIN * 100}
            max={THRESHOLD_MAX * 100}
            step={1}
            value={Math.round(model.threshold * 100)}
            aria-label={L('Gizleme eşiği', 'Hiding threshold')}
            onChange={(e) => {
              const threshold = Number(e.target.value) / 100;
              setInfo((i) => (i ? { ...i, model: { ...i.model, threshold } } : i));
            }}
            onPointerUp={() =>
              void guard(() => send('brain/setThreshold', { threshold: model.threshold }))
            }
            onKeyUp={() =>
              void guard(() => send('brain/setThreshold', { threshold: model.threshold }))
            }
          />
        </label>
      )}
      <p className="note">
        {L(
          'Yüksek eşik daha az ama daha emin gizler. Model tek başına yine yalnız %85 ve üstünde gizler; eşik, filtre işaretleriyle birlikte karar verir.',
          'A higher threshold hides less but more surely. The model alone still hides only at 85% and above; the threshold decides together with the filter signals.',
        )}
      </p>

      <h3>{L('Katman 3: Gemini Nano', 'Layer 3: Gemini Nano')}</h3>
      <Toggle
        label={L(
          "Kararsız kalınan öğeleri cihazdaki Gemini Nano'ya sor",
          'Ask on-device Gemini Nano about unsure elements',
        )}
        checked={info?.nano.on ?? false}
        disabled={!info || (available === 'unavailable' && !info.nano.on) || downloading}
        onChange={(on) =>
          void guard(async () => {
            // The model downloads once per browser, and only from a click: user activation.
            if (on && available !== 'available') {
              if (!lm)
                throw new Error(
                  L('Bu tarayıcıda Gemini Nano yok', 'No Gemini Nano in this browser'),
                );
              setDownloading(true);
              try {
                (await lm.create(NANO_OPTIONS)).destroy();
              } finally {
                setDownloading(false);
              }
            }
            await send('brain/setNano', { on });
            await reload();
          })
        }
      />
      <p className="note">
        {downloading
          ? L(
              'Model indiriliyor; bu birkaç dakika sürebilir.',
              'Downloading the model; this can take a few minutes.',
            )
          : available === 'unavailable'
            ? L(
                "Bu tarayıcı ya da cihaz Gemini Nano'yu desteklemiyor; katman kapalı kalır.",
                'This browser or device does not support Gemini Nano; the layer stays off.',
              )
            : L(
                'Sayfa modeli %45–75 arasında kararsız kaldığında sayfa başına en çok 3 öğe sorulur. Model cihazda çalışır; hiçbir veri dışarı çıkmaz. Yanıtlar oturum boyunca önbellekte tutulur.',
                'When the page model is unsure (45–75%), at most 3 elements per page are asked about. The model runs on the device; no data leaves it. Answers are cached for the session.',
              )}
      </p>

      <h3>{L('Kapalı olduğu siteler', 'Sites where it is off')}</h3>
      {info && info.paused.length === 0 ? (
        <p className="note">
          {L(
            'Yok. Açılır pencereden "Yanlış gizledi" dediğiniz site 7 gün burada görünür.',
            'None. A site where you say "wrongly hidden" in the popup shows here for 7 days.',
          )}
        </p>
      ) : (
        <ul className="sites">
          {info?.paused.map(({ site, until }) => (
            <li key={site}>
              <span>
                {site} <span className="muted">({new Date(until).toLocaleDateString()})</span>
              </span>
              <button
                type="button"
                className="secondary"
                onClick={() =>
                  void guard(async () => {
                    await send('brain/unpause', { site });
                    await reload();
                  })
                }
              >
                {L('Yeniden aç', 'Turn back on')}
              </button>
            </li>
          ))}
        </ul>
      )}

      <h3>{L('Öğrenilen izleyiciler ve reklam sunucuları', 'Learned trackers and ad servers')}</h3>
      <p className="note">
        {L(
          'Çerez yazan ya da adreste ziyaretçi kimliği taşıyan bir üçüncü taraf en az 3 farklı sitede görülürse çerezleri silinir; iki tür izlemeyle 6 sitede tekrar ederse engellenir. 60 gün görülmeyen kayıt unutulur. Gizli pencereler öğretmez.',
          'A third party that sets cookies or carries a visitor ID in its address on at least 3 different sites loses its cookies; seen on 6 sites with two kinds of tracking, it is blocked. A record unseen for 60 days is forgotten. Private windows teach nothing.',
        )}
      </p>
      <p className="note">
        {L(
          'Listelerin kaçırdığı bir reklamı AX-Brain gizlediğinde, reklamın çerçevesini, resmini ya da videosunu veren sunucuyu not eder. Aynı sunucunun reklamı 3 farklı sitede gizlenirse o sunucu her yerde engellenir. Ortak CDN’ler, oynatıcılar, giriş ve ödeme siteleri hiç öğrenilmez; bir sitede sayfa bozulursa ya da “AX-Brain burada yanıldı” derseniz o sitedeki reklam bilgisi unutulur ve engel kalkar. Listelerdeki istisnalar her zaman önce gelir.',
          'When AX-Brain hides an ad the lists missed, it notes the server that delivered the ad’s frame, image or video. If that server’s ads are hidden on 3 different sites, it is blocked everywhere. Shared CDNs, players, sign-in and payment sites are never learned; if a page breaks or you say AX-Brain was wrong on a site, what it learned there is forgotten and the block is lifted. List exceptions always come first.',
        )}
      </p>
      <Toggle
        label={L('İzleyicileri ağ davranışından öğren', 'Learn trackers from network behavior')}
        checked={settings.privacy.learnTrackers}
        onChange={(on) => void guard(() => send('privacy/set', { privacy: { learnTrackers: on } }))}
      />
      <p className="note">
        {L(
          'Arka plan bunun için her yanıtta uyanır ve izleyicinin görüldüğü siteleri bu cihazda tutar, bu yüzden varsayılan olarak kapalıdır.',
          'The background wakes on every response for this and keeps, on this device, the sites a tracker was seen on, so it is off by default.',
        )}
      </p>
      {info && info.trackers.length === 0 ? (
        <p className="note">{L('Henüz yok.', 'None yet.')}</p>
      ) : (
        <ul className="sites">
          {info?.trackers.map((t) => (
            <li key={t.domain}>
              <span>
                {t.domain}{' '}
                <span className="muted">
                  ({STATE_NAME[t.state]}, {t.sites} {L('site', 'sites')})
                </span>
              </span>
              <button
                type="button"
                className="secondary"
                onClick={() =>
                  void guard(async () => {
                    await send('brain/forgetTracker', { domain: t.domain });
                    await reload();
                  })
                }
              >
                {L('Unut', 'Forget')}
              </button>
            </li>
          ))}
        </ul>
      )}

      <h3>{L('Seçtiğiniz reklamlardan öğrenilenler', 'Learned from the ads you picked')}</h3>
      <p className="note">
        {L(
          'Öğe seçiciyle bir reklamı engellediğinizde AX-Brain reklamın götürdüğü siteyi ve onu sunan sunucuyu not eder; aynı yere giden afişler ve çerçeveler başka sitelerde de gizlenir. Çok yazı içeren ya da birçok siteye bağlantı veren kutulardan, sayfanın kendi sitesinden ve tanınmış sitelerden hiçbir şey öğrenilmez. Gizlenen her öğe geri alınabilir.',
          'When you block an ad with the element picker, AX-Brain notes the site the ad leads to and the server that delivered it; banners and frames going there are hidden on other sites too. Nothing is learned from boxes with much text or links to many sites, from the page’s own site, or from well-known sites. Every hidden element can be brought back.',
        )}
      </p>
      <div className="row">
        <span>
          {info?.picked ?? 0} {L('alan adı', 'domains')}
        </span>
        <button
          type="button"
          className="secondary"
          disabled={!info?.picked}
          onClick={() =>
            void guard(async () => {
              await send('brain/forgetPicked', {});
              await reload();
            })
          }
        >
          {L('Hepsini unut', 'Forget all')}
        </button>
      </div>

      <h3>{L('Kişisel model', 'Personal model')}</h3>
      <div className="row">
        <button
          type="button"
          disabled={!model}
          onClick={() => {
            if (!model) return;
            const blob = new Blob([JSON.stringify({ format: FORMAT, model }, null, 2)], {
              type: 'application/json',
            });
            const a = document.createElement('a');
            a.href = URL.createObjectURL(blob);
            a.download = 'ax-brain-model.json';
            a.click();
            URL.revokeObjectURL(a.href);
          }}
        >
          {L('Dışa aktar', 'Export')}
        </button>
        <button type="button" className="secondary" onClick={() => file.current?.click()}>
          {L('İçe aktar', 'Import')}
        </button>
        <button
          type="button"
          className="secondary"
          onClick={() => {
            if (!confirm(L('AX-Brain modeli sıfırlansın mı?', 'Reset the AX-Brain model?'))) return;
            void guard(async () => {
              await send('brain/reset', {});
              await reload();
            });
          }}
        >
          {L('Sıfırla', 'Reset')}
        </button>
        <input
          ref={file}
          type="file"
          accept="application/json"
          hidden
          aria-label={L('AX-Brain modeli', 'AX-Brain model')}
          onChange={(e) => {
            const chosen = e.target.files?.[0];
            e.target.value = '';
            if (!chosen) return;
            void guard(async () => {
              let data: unknown;
              try {
                data = JSON.parse(await chosen.text()) as unknown;
              } catch {
                throw new Error(L('Dosya JSON değil', 'The file is not JSON'));
              }
              const bag = data as { format?: unknown; model?: unknown };
              if (bag.format !== FORMAT) {
                throw new Error(L('Bu bir AX-Brain dosyası değil', 'This is not an AX-Brain file'));
              }
              await send('brain/import', { model: bag.model });
              await reload();
            });
          }}
        />
      </div>
      <p className="note">
        {L(
          'Sıfırlamak modeli ilk hâline döndürür ve öğrenilen izleyicileri unutur; seçiciyle eklediğiniz gizleme kuralları Reklam sekmesinde kalır. İçe aktarılan model güvenli sınırlara kırpılır.',
          'Reset returns the model to its starting state and forgets learned trackers; hiding rules you added with the picker stay on the Ads tab. An imported model is clamped to safe bounds.',
        )}
      </p>
    </section>
  );
}

// Texts, photos and links of the tomatrailers.com page.
// The page works with DEFAULTS alone; the panel at auth.tomatrailers.com changes them through the SiteContent entrypoint.
// Nothing here is reachable over the internet: only a Worker with a service binding can call SiteContent.

export const LANGS = ['en', 'ka', 'hy', 'az', 'ru', 'zh'];
const KEEP = 30; // saved versions kept for undo
const MEMO_MS = 30e3;

const L = (en, ka, hy, az, ru, zh) => ({ en, ka, hy, az, ru, zh });

/** What the page says before anybody edits it. Only true, general statements: the owner adds the rest. */
export const DEFAULTS = {
  seo: {
    title: L(
      'Toma Trailers: trailer and camper manufacturer in Georgia',
      'Toma Trailers: მისაბმელებისა და კემპერების მწარმოებელი საქართველოში',
      'Toma Trailers. կցորդների և քեմփերների արտադրող Վրաստանում',
      'Toma Trailers: Gürcüstanda qoşqu və kemper istehsalçısı',
      'Toma Trailers: производитель прицепов и кемперов в Грузии',
      'Toma Trailers：格鲁吉亚拖车与露营车制造商',
    ),
    description: L(
      'Cargo, motorcycle and tarp trailers and teardrop campers, made in Georgia by Toma Trailers LLC.',
      'სატვირთო, მოტოციკლის და ტენტიანი მისაბმელები და ტეარდროპ კემპერები, დამზადებული საქართველოში. Toma Trailers LLC.',
      'Բեռնատար, մոտոցիկլետի և բրեզենտե կցորդներ, teardrop քեմփերներ՝ արտադրված Վրաստանում։ Toma Trailers LLC։',
      'Yük, motosiklet və tentli qoşqular, teardrop kemperlər: Gürcüstanda Toma Trailers LLC istehsalı.',
      'Грузовые, мотоциклетные и тентованные прицепы и кемперы-капли производства Toma Trailers LLC, Грузия.',
      '货运、摩托车、篷布拖车及水滴形露营车，由格鲁吉亚 Toma Trailers LLC 制造。',
    ),
  },
  hero: {
    title: L(
      "Georgia's number one trailer manufacturer",
      'საქართველოს ნომერ პირველი მისაბმელების მწარმოებელი',
      'Վրաստանի թիվ մեկ կցորդների արտադրողը',
      'Gürcüstanın bir nömrəli qoşqu istehsalçısı',
      'Производитель прицепов номер один в Грузии',
      '格鲁吉亚第一拖车制造商',
    ),
    text: L(
      'We build cargo, motorcycle and tarp trailers and teardrop campers in Georgia.',
      'ვამზადებთ სატვირთო, მოტოციკლის და ტენტიან მისაბმელებს და ტეარდროპ კემპერებს საქართველოში.',
      'Վրաստանում արտադրում ենք բեռնատար, մոտոցիկլետի և բրեզենտե կցորդներ, ինչպես նաև teardrop քեմփերներ։',
      'Gürcüstanda yük, motosiklet və tentli qoşqular, həmçinin teardrop kemperlər istehsal edirik.',
      'Производим в Грузии грузовые, мотоциклетные и тентованные прицепы, а также кемперы-капли.',
      '我们在格鲁吉亚生产货运拖车、摩托车拖车、篷布拖车和水滴形露营车。',
    ),
    image: '',
  },
  cargo: {
    title: L('Cargo trailers', 'სატვირთო მისაბმელები', 'Բեռնատար կցորդներ', 'Yük qoşquları', 'Грузовые прицепы', '货运拖车'),
    text: L(
      'Closed trailers for goods, tools and equipment.',
      'დახურული მისაბმელები საქონლის, ხელსაწყოებისა და აღჭურვილობისთვის.',
      'Փակ կցորդներ ապրանքների, գործիքների և սարքավորումների համար։',
      'Mallar, alətlər və avadanlıq üçün qapalı qoşqular.',
      'Закрытые прицепы для товаров, инструмента и оборудования.',
      '封闭式拖车，用于运输货物、工具和设备。',
    ),
    image: '',
  },
  moto: {
    title: L('Motorcycle trailers', 'მოტოციკლის მისაბმელები', 'Մոտոցիկլետի կցորդներ', 'Motosiklet qoşquları', 'Прицепы для мотоциклов', '摩托车拖车'),
    text: L(
      'To carry a motorcycle to the track, the mountains or the workshop.',
      'მოტოციკლის გადასაყვანად ტრასაზე, მთაში ან სახელოსნოში.',
      'Մոտոցիկլետը մրցուղի, լեռներ կամ արհեստանոց տեղափոխելու համար։',
      'Motosikleti trasa, dağlara və ya emalatxanaya aparmaq üçün.',
      'Чтобы довезти мотоцикл до трассы, в горы или в мастерскую.',
      '把摩托车运到赛道、山里或修理厂。',
    ),
    image: '',
  },
  tent: {
    title: L('Tarp trailers', 'ტენტიანი მისაბმელები', 'Բրեզենտե կցորդներ', 'Tentli qoşqular', 'Тентованные прицепы', '篷布拖车'),
    text: L(
      'A tarp cover keeps the load dry and opens for loading.',
      'ტენტი ტვირთს წვიმისგან იცავს და დასატვირთად იხსნება.',
      'Բրեզենտը բեռը պաշտպանում է անձրևից և բացվում է բեռնելու համար։',
      'Tent yükü yağışdan qoruyur və yükləmək üçün açılır.',
      'Тент защищает груз от дождя и открывается для погрузки.',
      '篷布为货物挡雨，装货时可打开。',
    ),
    image: '',
  },
  campers: {
    title: L('Teardrop campers', 'ტეარდროპ კემპერები', 'Teardrop քեմփերներ', 'Teardrop kemperlər', 'Кемперы-капли', '水滴形露营车'),
    text: L(
      'A bed inside, a kitchen under the rear hatch. For travel, to buy or to rent.',
      'შიგნით საწოლი, უკანა კარის ქვეშ სამზარეულო. მოგზაურობისთვის, საყიდლად ან ქირით.',
      'Ներսում մահճակալ, հետևի դռան տակ՝ խոհանոց։ Ճանապարհորդության համար՝ գնելու կամ վարձելու։',
      'İçində çarpayı, arxa qapağın altında mətbəx. Səyahət üçün: almaq və ya icarəyə götürmək olar.',
      'Внутри кровать, под задней дверью кухня. Для путешествий: купить или арендовать.',
      '内有床铺，后舱门下是厨房。适合旅行，可购买也可租用。',
    ),
    image: '',
  },
  about: {
    title: L('About us', 'ჩვენ შესახებ', 'Մեր մասին', 'Haqqımızda', 'О нас', '关于我们'),
    text: L(
      'Toma Trailers LLC is a trailer and camper manufacturer from Georgia. We build them, sell them, and rent out campers for trips.',
      'Toma Trailers LLC მისაბმელებისა და კემპერების ქართული მწარმოებელია. ვამზადებთ, ვყიდით და კემპერებს მოგზაურობისთვის ქირით ვაძლევთ.',
      'Toma Trailers LLC-ն կցորդների և քեմփերների վրացական արտադրող է։ Արտադրում և վաճառում ենք, իսկ քեմփերները նաև վարձով ենք տալիս ճանապարհորդությունների համար։',
      'Toma Trailers LLC Gürcüstanın qoşqu və kemper istehsalçısıdır. İstehsal edir, satır, kemperləri isə səyahət üçün icarəyə veririk.',
      'Toma Trailers LLC — грузинский производитель прицепов и кемперов. Мы их делаем и продаём, а кемперы сдаём в аренду для поездок.',
      'Toma Trailers LLC 是格鲁吉亚的拖车与露营车制造商。我们生产、销售，并出租露营车供旅行使用。',
    ),
    images: [],
  },
  contact: {
    title: L('Contact us', 'დაგვიკავშირდით', 'Կապվեք մեզ հետ', 'Bizimlə əlaqə', 'Свяжитесь с нами', '联系我们'),
    text: L(
      'Send a message here and we will reply by email. Or reach us directly.',
      'მოგვწერეთ აქ და ელფოსტით გიპასუხებთ. ან დაგვიკავშირდით პირდაპირ.',
      'Գրեք մեզ այստեղ, և մենք կպատասխանենք էլ. փոստով։ Կամ կապվեք մեզ ուղղակիորեն։',
      'Bura yazın, e-poçtla cavab verəcəyik. Və ya bizimlə birbaşa əlaqə saxlayın.',
      'Напишите здесь, и мы ответим по почте. Или свяжитесь с нами напрямую.',
      '在此留言，我们会通过邮件回复。也可以直接联系我们。',
    ),
    phone: '+995599361580',
    email: 'info@tomatrailers.com',
    whatsapp: true,
    telegram: true,
    viber: true,
    wechat: '+995599361580', // WeChat ID or the number the account is found by; '' hides it
    facebook: '',
    instagram: '',
    tiktok: '',
    youtube: '',
  },
  store: {
    show: false, // the panel switches it on; tomatrailers.ge asks for a password until its owner opens it
    url: 'https://tomatrailers.ge',
    text: L(
      'Buy, sell or rent a trailer',
      'მისაბმელის ყიდვა, გაყიდვა და ქირაობა',
      'Կցորդի գնում, վաճառք և վարձույթ',
      'Qoşqu alın, satın və ya icarəyə götürün',
      'Купить, продать или арендовать прицеп',
      '拖车买卖与租赁',
    ),
    button: L('tomatrailers.ge', 'tomatrailers.ge', 'tomatrailers.ge', 'tomatrailers.ge', 'tomatrailers.ge', 'tomatrailers.ge'),
  },
};

/**
 * Texts the page said before 2026-12-19. A saved text still equal to one of these was never edited by anybody,
 * so it follows the new default; anything the owner wrote stays as written.
 */
const OLD = {
  'seo.title': L('Toma Trailers: cargo trailers and teardrop campers', 'Toma Trailers: სატვირთო მისაბმელები და ტეარდროპ კემპერები', 'Toma Trailers. բեռնատար կցորդներ և teardrop քեմփերներ', 'Toma Trailers: yük qoşquları və teardrop kemperlər', 'Toma Trailers: грузовые прицепы и кемперы-капли', 'Toma Trailers：货运拖车与水滴形露营车'),
  'seo.description': L('Cargo trailers and teardrop campers from Georgia. Call or write in WhatsApp, Telegram or Viber.', 'სატვირთო მისაბმელები და ტეარდროპ კემპერები საქართველოდან. დაგვირეკეთ ან მოგვწერეთ WhatsApp-ში, Telegram-ში ან Viber-ში.', 'Բեռնատար կցորդներ և teardrop քեմփերներ Վրաստանից։ Զանգահարեք կամ գրեք WhatsApp, Telegram կամ Viber։', 'Gürcüstandan yük qoşquları və teardrop kemperlər. Zəng edin və ya WhatsApp, Telegram, Viber-də yazın.', 'Грузовые прицепы и кемперы-капли из Грузии. Позвоните или напишите в WhatsApp, Telegram или Viber.', '来自格鲁吉亚的货运拖车与水滴形露营车。欢迎致电，或通过 WhatsApp、Telegram、Viber 联系我们。'),
  'hero.text': L('Cargo trailers and teardrop campers from Georgia.', 'სატვირთო მისაბმელები და ტეარდროპ კემპერები საქართველოდან.', 'Բեռնատար կցորդներ և teardrop քեմփերներ Վրաստանից։', 'Gürcüstandan yük qoşquları və teardrop kemperlər.', 'Грузовые прицепы и кемперы-капли из Грузии.', '来自格鲁吉亚的货运拖车与水滴形露营车。'),
  'cargo.text': L('Closed trailers for tools, goods and equipment. Tell us what you carry and we will suggest a size.', 'დახურული მისაბმელები ხელსაწყოების, საქონლის და აღჭურვილობისთვის. გვითხარით, რას გადაზიდავთ და ზომას შეგირჩევთ.', 'Փակ կցորդներ գործիքների, ապրանքների և սարքավորումների համար։ Ասեք, թե ինչ եք տեղափոխում, և մենք կառաջարկենք չափսը։', 'Alətlər, mallar və avadanlıq üçün qapalı qoşqular. Nə daşıdığınızı deyin, ölçünü biz təklif edək.', 'Закрытые прицепы для инструмента, товаров и оборудования. Расскажите, что вы возите, и мы подберём размер.', '封闭式拖车，用于运输工具、货物和设备。告诉我们您要运什么，我们为您推荐合适的尺寸。'),
  'campers.text': L('A compact camper with a bed inside and a kitchen under the rear hatch. To buy or to rent for a trip.', 'კომპაქტური კემპერი: შიგნით საწოლი, უკანა კარის ქვეშ სამზარეულო. საყიდლად ან მოგზაურობისთვის ქირით.', 'Կոմպակտ քեմփեր՝ ներսում մահճակալ, հետևի դռան տակ՝ խոհանոց։ Գնելու կամ ճանապարհորդության համար վարձելու։', 'İçində çarpayı, arxa qapağın altında mətbəx olan yığcam kemper. Almaq və ya səyahət üçün icarəyə götürmək olar.', 'Компактный кемпер: внутри кровать, под задней дверью кухня. Можно купить или взять в аренду для поездки.', '小巧的露营车：内部有床，后舱门下是厨房。可购买，也可租用出行。'),
  'about.text': L('Toma Trailers is a company from Georgia. We sell cargo trailers and teardrop campers, and rent campers for trips.', 'Toma Trailers ქართული კომპანიაა. ვყიდით სატვირთო მისაბმელებს და ტეარდროპ კემპერებს, კემპერებს მოგზაურობისთვის ქირითაც ვაძლევთ.', 'Toma Trailers-ը վրացական ընկերություն է։ Վաճառում ենք բեռնատար կցորդներ և teardrop քեմփերներ, իսկ քեմփերները նաև վարձով ենք տալիս ճանապարհորդությունների համար։', 'Toma Trailers Gürcüstan şirkətidir. Yük qoşquları və teardrop kemperlər satırıq, kemperləri səyahət üçün icarəyə də veririk.', 'Toma Trailers — компания из Грузии. Мы продаём грузовые прицепы и кемперы-капли, а кемперы также сдаём в аренду для поездок.', 'Toma Trailers 是一家格鲁吉亚公司。我们销售货运拖车和水滴形露营车，也出租露营车供旅行使用。'),
  'store.text': L('Prices, free dates and orders are on our sales site.', 'ფასები, თავისუფალი დღეები და შეკვეთა ჩვენს გაყიდვების საიტზეა.', 'Գները, ազատ օրերը և պատվերը մեր վաճառքի կայքում են։', 'Qiymətlər, boş günlər və sifariş satış saytımızdadır.', 'Цены, свободные даты и заказ — на нашем сайте продаж.', '价格、空闲日期和下单请访问我们的销售网站。'),
  'store.button': L('Buy or rent', 'ყიდვა ან ქირაობა', 'Գնել կամ վարձել', 'Al və ya icarəyə götür', 'Купить или арендовать', '购买或租用'),
};

const TEXT_MAX = { title: 120, button: 60, text: 1000, description: 300 };
const SOCIAL = ['facebook', 'instagram', 'tiktok', 'youtube'];
const IMG = /^\/img\/(?:m|u)\/[\w-]+\.(?:jpg|png|webp)$/;

const str = (v, n) => String(v ?? '').replace(/\r\n?/g, '\n').trim().slice(0, n);
const lmap = (v, d, n, old) => Object.fromEntries(LANGS.map((l) => {
  const s = v && typeof v === 'object' && typeof v[l] === 'string' ? str(v[l], n) : d[l];
  return [l, old && s === old[l] ? d[l] : s];
}));
const img = (v) => (typeof v === 'string' && IMG.test(v) ? v : '');
const https = (v) => {
  const s = str(v, 300);
  if (!s) return '';
  try { const u = new URL(s); return u.protocol === 'https:' ? u.href : null; } catch { return null; }
};

/**
 * Turns whatever the panel sends into a complete, safe content object, or explains what is wrong.
 * Missing parts keep their defaults, so an older panel never wipes a newer field.
 */
export function cleanContent(input) {
  if (!input || typeof input !== 'object') return { error: 'content must be an object' };
  const out = {}, errors = [];
  for (const [part, d] of Object.entries(DEFAULTS)) {
    const v = input[part] && typeof input[part] === 'object' ? input[part] : {};
    const o = {};
    for (const [k, dv] of Object.entries(d)) {
      if (dv && typeof dv === 'object' && !Array.isArray(dv)) o[k] = lmap(v[k], dv, TEXT_MAX[k] || 1000, OLD[`${part}.${k}`]);
      else if (Array.isArray(dv)) o[k] = (Array.isArray(v[k]) ? v[k] : []).map(img).filter(Boolean).slice(0, 12);
      else if (typeof dv === 'boolean') o[k] = typeof v[k] === 'boolean' ? v[k] : dv;
      else if (k === 'image') o[k] = img(v[k]);
      else if (k === 'url' || SOCIAL.includes(k)) {
        const u = k in v ? https(v[k]) : dv;
        if (u === null) errors.push(`${part}.${k}: an https:// address is needed`);
        o[k] = u || (k === 'url' ? dv : '');
      } else if (k === 'phone') {
        const p = k in v ? String(v[k] ?? '').replace(/[^\d+]/g, '') : dv;
        if (!/^\+\d{8,15}$/.test(p)) errors.push('contact.phone: write it with the country code, e.g. +995599361580');
        o[k] = /^\+\d{8,15}$/.test(p) ? p : dv;
      } else if (k === 'email') {
        const e = k in v ? str(v[k], 200) : dv;
        if (!/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(e)) errors.push('contact.email: not an email address');
        o[k] = /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(e) ? e : dv;
      } else o[k] = str(v[k] ?? dv, 300);
    }
    out[part] = o;
  }
  return errors.length ? { error: errors.join('; ') } : { content: out };
}

let memo = null; // { version, content, at } per isolate

/** The newest saved content with defaults for anything missing. One D1 read at most every 30 s per isolate. */
export async function loadContent(env) {
  if (memo && Date.now() - memo.at < MEMO_MS) return memo;
  const row = await env.DB.prepare('SELECT version, data, by, created FROM site_content ORDER BY version DESC LIMIT 1').first();
  let content = DEFAULTS;
  if (row) {
    try { content = cleanContent(JSON.parse(row.data)).content || DEFAULTS; } catch { content = DEFAULTS; }
  }
  memo = { version: row?.version || 0, content, by: row?.by || '', saved: row?.created || 0, at: Date.now() };
  return memo;
}
export const forgetContent = () => { memo = null; };

/** Text of `map` in `lang`, else English, else the default in `lang`. */
export const pick = (map, lang, fallback) => (map && (map[lang] || map.en)) || (fallback && (fallback[lang] || fallback.en)) || '';

/* ---------- models (the old admin's table, now edited from the panel) ---------- */
const CATS = ['cargo', 'camper'];
function cleanModel(m) {
  const t = {};
  for (const l of LANGS) {
    const x = m?.t?.[l];
    if (x && (x.n || x.d || x.f)) t[l] = { n: str(x.n, 120), d: str(x.d, 2000), f: str(x.f, 2000) };
  }
  if (!Object.values(t).some((x) => x.n)) return null;
  const images = (Array.isArray(m.img) ? m.img : []).map(img).filter(Boolean).slice(0, 20);
  return { cat: CATS.includes(m.cat) ? m.cat : 'cargo', vis: m.vis ? 1 : 0, data: JSON.stringify({ t, img: images }) };
}
const rowModel = (r) => { const d = JSON.parse(r.data); return { id: r.id, cat: r.cat, vis: !!r.vis, img: d.img || [], t: d.t || {} }; };
export async function listModels(db, onlyVisible) {
  const q = onlyVisible ? 'SELECT * FROM models WHERE vis = 1 ORDER BY sort, updated DESC' : 'SELECT * FROM models ORDER BY sort, updated DESC';
  return (await db.prepare(q).all()).results.map(rowModel);
}
/** The old site created this table on first use; keep doing so for a fresh database. */
export async function ensureModels(db) {
  await db.prepare(`CREATE TABLE IF NOT EXISTS models (
    id TEXT PRIMARY KEY, cat TEXT NOT NULL, vis INTEGER NOT NULL DEFAULT 1,
    sort INTEGER NOT NULL DEFAULT 0, data TEXT NOT NULL, updated INTEGER NOT NULL)`).run();
}

/* ---------- what the panel calls ---------- */
const TYPES = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' };
const MAX_IMAGE = 8 * 1024 * 1024;

export const site = {
  /** Everything the editor needs: the full content (defaults filled in), its version, models and the rules. */
  async get(env) {
    await ensureModels(env.DB);
    const c = await loadContent(env);
    return {
      version: c.version, by: c.by, saved: c.saved, content: c.content, defaults: DEFAULTS,
      models: await listModels(env.DB, false), langs: LANGS, url: 'https://tomatrailers.com',
      limits: { ...TEXT_MAX, images: 12, imageBytes: MAX_IMAGE, imageTypes: Object.keys(TYPES) },
    };
  },
  /** Saves a whole content object. `base` is the version the editor started from: a newer one in between is refused. */
  async save(env, { content, base, by } = {}) {
    const c = cleanContent(content);
    if (c.error) return { ok: false, error: c.error };
    const now = await env.DB.prepare('SELECT MAX(version) AS v FROM site_content').first();
    if ((now.v || 0) !== (Number(base) || 0)) return { ok: false, error: 'stale', version: now.v || 0 };
    const r = await env.DB.prepare('INSERT INTO site_content (data, by, created) VALUES (?, ?, ?)')
      .bind(JSON.stringify(c.content), str(by, 200), Date.now()).run();
    const version = r.meta.last_row_id;
    await env.DB.prepare('DELETE FROM site_content WHERE version <= ?').bind(version - KEEP).run();
    forgetContent();
    return { ok: true, version };
  },
  /** Saved versions, newest first, without their content. */
  async history(env) {
    const { results } = await env.DB.prepare('SELECT version, by, created FROM site_content ORDER BY version DESC').all();
    return { versions: results };
  },
  /** Saves an older version again as the newest one. */
  async restore(env, { version, by } = {}) {
    const old = await env.DB.prepare('SELECT data FROM site_content WHERE version = ?').bind(Number(version) || 0).first();
    if (!old) return { ok: false, error: 'no such version' };
    const now = await env.DB.prepare('SELECT MAX(version) AS v FROM site_content').first();
    return site.save(env, { content: JSON.parse(old.data), base: now.v, by });
  },
  /** Stores a photo and gives back its address for content or models. The panel should make it smaller first (about 1800 px). */
  async upload(env, { bytes, type } = {}) {
    const ext = TYPES[type];
    if (!ext) return { ok: false, error: 'JPEG, PNG or WebP expected' };
    const buf = bytes instanceof ArrayBuffer ? bytes : ArrayBuffer.isView(bytes) ? bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) : null;
    if (!buf || !buf.byteLength) return { ok: false, error: 'empty file' };
    if (buf.byteLength > MAX_IMAGE) return { ok: false, error: 'image too large (max 8 MB)' };
    const key = `u/${crypto.randomUUID()}.${ext}`;
    await env.IMAGES.put(key, buf, { metadata: { type } });
    return { ok: true, url: '/img/' + key };
  },
  async saveModel(env, { model } = {}) {
    await ensureModels(env.DB);
    const c = cleanModel(model);
    if (!c) return { ok: false, error: 'a name is needed in at least one language' };
    const id = typeof model.id === 'string' && /^[\w-]{1,64}$/.test(model.id) ? model.id : '';
    if (id) {
      const r = await env.DB.prepare('UPDATE models SET cat=?, vis=?, data=?, updated=? WHERE id=?').bind(c.cat, c.vis, c.data, Date.now(), id).run();
      if (!r.meta.changes) return { ok: false, error: 'no such model' };
    } else {
      const min = await env.DB.prepare('SELECT MIN(sort) AS s FROM models').first();
      await env.DB.prepare('INSERT INTO models (id,cat,vis,sort,data,updated) VALUES (?,?,?,?,?,?)')
        .bind(crypto.randomUUID(), c.cat, c.vis, (min.s ?? 1) - 1, c.data, Date.now()).run();
    }
    return { ok: true, models: await listModels(env.DB, false) };
  },
  async deleteModel(env, { id } = {}) {
    await ensureModels(env.DB);
    await env.DB.prepare('DELETE FROM models WHERE id=?').bind(String(id || '')).run();
    return { ok: true, models: await listModels(env.DB, false) };
  },
  /** New order of models, given as the list of their ids. */
  async orderModels(env, { ids } = {}) {
    await ensureModels(env.DB);
    const list = (Array.isArray(ids) ? ids : []).filter((x) => typeof x === 'string').slice(0, 500);
    if (list.length) await env.DB.batch(list.map((id, i) => env.DB.prepare('UPDATE models SET sort=? WHERE id=?').bind(i, id)));
    return { ok: true, models: await listModels(env.DB, false) };
  },
  /** Contact form messages, newest first, read only and without the sender's IP. A missing table is no messages. */
  async messages(env, { limit } = {}) {
    const n = Math.min(500, Math.max(1, Math.floor(Number(limit)) || 100));
    try {
      const { results } = await env.DB.prepare('SELECT id, name, email, phone, msg, lang, created FROM messages ORDER BY created DESC, id DESC LIMIT ?').bind(n).all();
      return { messages: results || [] };
    } catch {
      return { messages: [] };
    }
  },
};

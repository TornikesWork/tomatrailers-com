// The tomatrailers.com page, rendered on the server in each language: complete HTML without waiting for a script.
import { LANGS, DEFAULTS, pick } from './content.js';

export const ORIGIN = 'https://tomatrailers.com';
export const LNAME = { en: 'English', ka: 'ქართული', hy: 'Հայերեն', az: 'Azərbaycan', ru: 'Русский', zh: '中文' };
export const pathOf = (lang) => (lang === 'en' ? '/' : '/' + lang);

/** Words of the page itself; the rest comes from the content the panel edits. */
const UI = {
  en: { call: 'Call', ask: 'Ask about it', write: 'Write on WhatsApp', mail: 'Email', lang: 'Language', privacy: 'Privacy', follow: 'Follow us', models: 'Models', gone: 'This page does not exist.', home: 'Go to the home page', hello: 'Hello! I am interested in', skip: 'Skip to contacts' },
  ka: { call: 'დარეკვა', ask: 'კითხვის დასმა', write: 'მოგვწერეთ WhatsApp-ში', mail: 'ელფოსტა', lang: 'ენა', privacy: 'კონფიდენციალურობა', follow: 'გამოგვყევით', models: 'მოდელები', gone: 'ასეთი გვერდი არ არსებობს.', home: 'მთავარ გვერდზე გადასვლა', hello: 'გამარჯობა! მაინტერესებს', skip: 'კონტაქტებზე გადასვლა' },
  hy: { call: 'Զանգել', ask: 'Հարցնել', write: 'Գրել WhatsApp-ով', mail: 'Էլ. փոստ', lang: 'Լեզու', privacy: 'Գաղտնիություն', follow: 'Հետևեք մեզ', models: 'Մոդելներ', gone: 'Այս էջը գոյություն չունի։', home: 'Գլխավոր էջ', hello: 'Բարև։ Ինձ հետաքրքրում է', skip: 'Անցնել կոնտակտներին' },
  az: { call: 'Zəng et', ask: 'Soruşun', write: 'WhatsApp-da yazın', mail: 'E-poçt', lang: 'Dil', privacy: 'Məxfilik', follow: 'Bizi izləyin', models: 'Modellər', gone: 'Belə səhifə yoxdur.', home: 'Ana səhifəyə keçin', hello: 'Salam! Məni maraqlandırır:', skip: 'Əlaqəyə keçin' },
  ru: { call: 'Позвонить', ask: 'Спросить', write: 'Написать в WhatsApp', mail: 'Почта', lang: 'Язык', privacy: 'Конфиденциальность', follow: 'Мы в соцсетях', models: 'Модели', gone: 'Такой страницы нет.', home: 'На главную', hello: 'Здравствуйте! Меня интересуют', skip: 'Перейти к контактам' },
  zh: { call: '致电', ask: '咨询', write: '通过 WhatsApp 联系', mail: '邮箱', lang: '语言', privacy: '隐私政策', follow: '关注我们', models: '型号', gone: '此页面不存在。', home: '返回首页', hello: '您好！我想了解', skip: '跳到联系方式' },
};

/** Only the letters a language needs: Georgian, Armenian and Chinese pages do not download Latin display fonts and the other way round. */
const FONTS = {
  en: 'family=Unbounded:wght@500;700&family=Manrope:wght@400;600',
  az: 'family=Unbounded:wght@500;700&family=Manrope:wght@400;600',
  ru: 'family=Unbounded:wght@500;700&family=Manrope:wght@400;600',
  ka: 'family=Noto+Sans+Georgian:wdth,wght@75..100,400..800',
  hy: 'family=Noto+Sans+Armenian:wdth,wght@75..100,400..800',
  zh: '',
};

export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const para = (s) => esc(s).split(/\n{2,}/).map((p) => `<p>${p.replace(/\n/g, '<br>')}</p>`).join('');
const pretty = (tel) => {
  const m = tel.match(/^\+995(\d{3})(\d{2})(\d{2})(\d{2})$/);
  return m ? `+995 ${m[1]} ${m[2]} ${m[3]} ${m[4]}` : tel;
};

/* ---------- drawings ---------- */
export const LOGO_MARK = `<svg class="mark" viewBox="0 0 64 40" aria-hidden="true"><path d="M6 32C6 15 17 5 33 5c13 0 23 9 25 21l1 6z" fill="currentColor"/><path d="M14 27c1-9 8-15 17-15" fill="none" stroke="var(--logo-cut,#13293D)" stroke-width="3.2" stroke-linecap="round"/><circle cx="37" cy="33" r="6.2" fill="#FF4B2B"/><circle cx="37" cy="33" r="2.2" fill="var(--logo-cut,#13293D)"/><path d="M6 32H1" stroke="currentColor" stroke-width="3" stroke-linecap="round"/></svg>`;

// Two layers of one landscape: the name stands between them, so the near ridge passes in front of its letters.
const SVG = (cls) => `<svg class="land ${cls}" viewBox="0 0 1600 900" preserveAspectRatio="xMidYMax slice" aria-hidden="true">`;
const heroBack = () => `${SVG('back')}
<defs><linearGradient id="sky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#0F2233"/><stop offset=".55" stop-color="#1D3B54"/><stop offset=".86" stop-color="#6E5A5C"/><stop offset="1" stop-color="#D88A64"/></linearGradient></defs>
<rect class="sky" width="1600" height="900" fill="url(#sky)"/>
<circle class="sun" cx="1170" cy="560" r="92" fill="#FF4B2B"/>
<g class="far"><path d="M0 640 L120 560 L190 600 L300 470 L360 520 L430 430 L520 540 L600 500 L700 380 L770 450 L850 400 L960 520 L1040 470 L1130 560 L1230 450 L1320 520 L1420 430 L1520 540 L1600 500 V900 H0Z" fill="#2A4A63"/>
<path d="M700 380 L770 450 L742 438 L720 458 L700 420 L680 452 L660 440Z M430 430 L470 482 L448 474 L430 490 L414 470Z M1420 430 L1458 474 L1436 466 L1420 482 L1402 462Z M1230 450 L1262 488 L1244 482 L1228 494 L1212 478Z" fill="#E6EDF1" opacity=".9"/></g>
</svg>`;
const heroFront = () => `${SVG('front')}<g class="near"><path d="M0 720 L140 650 L260 690 L380 610 L520 680 L640 640 L780 700 L920 630 L1060 690 L1200 640 L1340 700 L1480 650 L1600 690 V900 H0Z" fill="#183247"/></g>
<path d="M0 790 Q400 770 800 785 T1600 780 V900 H0Z" fill="#0F2233"/>
<path class="road" d="M0 812 Q400 792 800 807 T1600 802" fill="none" stroke="#FF4B2B" stroke-width="3" stroke-dasharray="26 22" opacity=".75"/>
<g class="rig"><g transform="translate(820 694)">
 <path d="M10 96 C10 40 52 12 104 14 C150 16 182 50 188 96 Z" fill="#E6EDF1"/>
 <path d="M150 22 C172 36 186 62 188 96 H158 C158 66 152 42 136 26Z" fill="#B9C6CE"/>
 <rect x="64" y="46" width="34" height="40" rx="12" fill="#B9C6CE"/><ellipse cx="136" cy="54" rx="15" ry="11" fill="#1D3B54"/>
 <rect x="4" y="94" width="190" height="6" rx="3" fill="#0B1A27"/><circle cx="112" cy="104" r="15" fill="#0B1A27"/><circle cx="112" cy="104" r="5" fill="#8B98A2"/>
 <path d="M10 96 L-34 88" stroke="#0B1A27" stroke-width="5" stroke-linecap="round"/></g>
 <g transform="translate(590 712)"><path d="M8 78 V46 C8 38 14 34 22 33 L52 30 L80 6 C84 2 88 1 94 1 H168 C176 1 180 5 182 12 L190 46 V78 Z" fill="#2A4A63"/>
 <path d="M60 31 L84 10 H118 V31Z M126 10 H164 C168 10 171 12 172 16 L177 31 H126Z" fill="#0F2233" opacity=".85"/><rect x="2" y="70" width="194" height="10" rx="4" fill="#0B1A27"/>
 <rect x="8" y="44" width="10" height="7" rx="2" fill="#F3E3B0"/><rect x="184" y="44" width="8" height="10" rx="2" fill="#FF4B2B"/>
 <circle cx="50" cy="82" r="17" fill="#0B1A27"/><circle cx="50" cy="82" r="6" fill="#8B98A2"/><circle cx="152" cy="82" r="17" fill="#0B1A27"/><circle cx="152" cy="82" r="6" fill="#8B98A2"/></g>
</g>
</g></svg>`;

const cargoArt = () => `<svg viewBox="0 0 520 300" role="img" aria-label=""><path d="M30 262 H500" stroke="#13293D" stroke-width="2" opacity=".25"/>
<rect x="70" y="70" width="330" height="168" rx="10" fill="#13293D"/><rect x="70" y="70" width="330" height="12" rx="6" fill="#FF4B2B"/>
<path d="M98 102 H372 M98 140 H372 M98 178 H372 M98 216 H372" stroke="#2A4A63" stroke-width="2"/><rect x="330" y="98" width="46" height="124" rx="4" fill="none" stroke="#5E7C93" stroke-width="2"/><circle cx="366" cy="160" r="3" fill="#E6EDF1"/>
<rect x="392" y="190" width="10" height="18" rx="2" fill="#FF4B2B"/><rect x="66" y="236" width="338" height="10" rx="3" fill="#0B1A27"/>
<path d="M70 230 L20 244 H8" stroke="#0B1A27" stroke-width="8" stroke-linecap="round" fill="none"/><circle cx="12" cy="244" r="7" fill="#0B1A27"/>
<path d="M200 236 a40 40 0 0 1 80 0" fill="#E4ECF0"/><circle cx="240" cy="246" r="30" fill="#0B1A27"/><circle cx="240" cy="246" r="11" fill="#8B98A2"/></svg>`;

const camperArt = () => `<svg viewBox="0 0 520 300" role="img" aria-label=""><path d="M30 262 H500" stroke="#13293D" stroke-width="2" opacity=".25"/>
<path d="M78 232 C78 120 160 58 268 62 C366 66 432 140 446 232 Z" fill="#13293D"/>
<path d="M340 76 C396 104 436 160 446 232 H392 C392 170 376 120 330 90Z" fill="#2A4A63"/><path d="M392 232 C392 170 376 120 330 90" stroke="#FF4B2B" stroke-width="3" fill="none"/>
<rect x="170" y="122" width="62" height="92" rx="24" fill="#2A4A63" stroke="#5E7C93" stroke-width="2"/><circle cx="220" cy="170" r="4" fill="#E6EDF1"/>
<ellipse cx="300" cy="136" rx="30" ry="21" fill="#E4ECF0" opacity=".9"/><path d="M110 190 C120 140 160 104 210 96" stroke="#E6EDF1" stroke-width="4" fill="none" opacity=".55" stroke-linecap="round"/>
<rect x="70" y="228" width="384" height="10" rx="4" fill="#0B1A27"/><path d="M78 226 L28 240 H14" stroke="#0B1A27" stroke-width="8" stroke-linecap="round" fill="none"/><circle cx="18" cy="240" r="7" fill="#0B1A27"/>
<path d="M240 234 a42 42 0 0 1 84 0" fill="#E4ECF0"/><circle cx="282" cy="244" r="30" fill="#0B1A27"/><circle cx="282" cy="244" r="11" fill="#8B98A2"/><path d="M252 232 a30 30 0 0 1 60 0" stroke="#FF4B2B" stroke-width="5" fill="none"/></svg>`;

const ICON = {
  wa: 'M12 2a10 10 0 0 0-8.6 15.1L2 22l5-1.3A10 10 0 1 0 12 2zm5.3 14.1c-.2.6-1.3 1.2-1.8 1.3-.5 0-1 .2-3.3-.7-2.8-1.1-4.5-3.9-4.7-4.1-.1-.2-1.1-1.5-1.1-2.9s.7-2.1 1-2.4c.3-.3.6-.4.8-.4h.6c.2 0 .4 0 .6.5l.9 2.1c.1.2.1.4 0 .6l-.4.6-.4.5c-.1.1-.3.3-.1.6.1.3.6 1.1 1.4 1.8 1 .9 1.8 1.1 2.1 1.3.3.1.4.1.6-.1l.8-1c.2-.3.4-.2.6-.1l2 1c.3.1.5.2.5.3.1.2.1.6-.1 1.1z',
  tg: 'M21.9 4.6 18.7 19.7c-.2 1-.9 1.3-1.7.8l-4.8-3.5-2.3 2.2c-.3.3-.5.5-1 .5l.4-4.9 8.9-8c.4-.3-.1-.5-.6-.2L6.6 13.5l-4.7-1.5c-1-.3-1-1 .2-1.5l18.4-7.1c.9-.3 1.6.2 1.4 1.2z',
  vb: 'M12 1.8C6.2 1.8 2.6 4.4 2.6 10.4c0 3.4 1.2 5.8 3.4 7.2V22l3.6-2.9c.8.1 1.6.2 2.4.2 5.8 0 9.4-2.6 9.4-8.6S17.8 1.8 12 1.8zm4.9 12.6c-.3.8-1.4 1.4-2.1 1.2-1.1-.3-3.3-1.3-5-3.1-1.5-1.6-2.4-3.5-2.6-4.4-.2-.8.4-1.8 1.1-2.1.3-.1.7 0 .9.3l1 1.5c.2.3.2.7-.1 1l-.5.5c.3 1 1.6 2.4 2.7 2.8l.5-.5c.3-.3.7-.3 1-.1l1.6 1c.3.2.4.6.3.9z',
  ph: 'M6.6 10.8a15.1 15.1 0 0 0 6.6 6.6l2.2-2.2c.3-.3.7-.4 1-.2 1.1.4 2.3.6 3.6.6.6 0 1 .4 1 1V20c0 .6-.4 1-1 1A17 17 0 0 1 3 4c0-.6.4-1 1-1h3.5c.6 0 1 .4 1 1 0 1.3.2 2.5.6 3.6.1.3 0 .7-.2 1z',
  ml: 'M3 5h18v14H3zm1.5 1.5v.4l7.5 5.6 7.5-5.6v-.4zm15 2.3-7.5 5.6-7.5-5.6V17.5h15z',
  fb: 'M14 8V6.3c0-.8.2-1.3 1.4-1.3H17V2h-2.6C11.3 2 10.5 3.8 10.5 6.1V8H8v3h2.5v11H14V11h2.6l.4-3z',
  ig: 'M12 7a5 5 0 1 0 0 10 5 5 0 0 0 0-10zm0 8.2a3.2 3.2 0 1 1 0-6.4 3.2 3.2 0 0 1 0 6.4zM17.3 5.5a1.2 1.2 0 1 0 0 2.4 1.2 1.2 0 0 0 0-2.4zM12 2c-2.7 0-3 0-4.1.1C4.3 2.3 2.3 4.3 2.1 7.9 2 9 2 9.3 2 12s0 3 .1 4.1c.2 3.6 2.2 5.6 5.8 5.8 1.1.1 1.4.1 4.1.1s3 0 4.1-.1c3.6-.2 5.6-2.2 5.8-5.8.1-1.1.1-1.4.1-4.1s0-3-.1-4.1c-.2-3.6-2.2-5.6-5.8-5.8C15 2 14.7 2 12 2z',
  tt: 'M16.6 2h-3.3v13.4a2.9 2.9 0 1 1-2-2.8V9.2a6.2 6.2 0 1 0 5.3 6.2V8.6a7.9 7.9 0 0 0 4.4 1.4V6.7a4.6 4.6 0 0 1-4.4-4.7z',
  yt: 'M23 7.2a3 3 0 0 0-2.1-2.1C19 4.6 12 4.6 12 4.6s-7 0-8.9.5A3 3 0 0 0 1 7.2 31 31 0 0 0 .5 12a31 31 0 0 0 .5 4.8 3 3 0 0 0 2.1 2.1c1.9.5 8.9.5 8.9.5s7 0 8.9-.5a3 3 0 0 0 2.1-2.1 31 31 0 0 0 .5-4.8 31 31 0 0 0-.5-4.8zM9.7 15V9l5.8 3z',
};
const icon = (k) => `<svg class="i" viewBox="0 0 24 24" aria-hidden="true"><path d="${ICON[k]}"/></svg>`;

/* ---------- pieces ---------- */
function head({ lang, title, description, path, noindex }) {
  const alt = LANGS.map((l) => `<link rel="alternate" hreflang="${l}" href="${ORIGIN}${pathOf(l)}">`).join('');
  // The name is set in Unbounded in every language; pages in other scripts load only its letters of "Toma Trailers".
  const brand = FONTS[lang].includes('Unbounded') ? '' : '<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Unbounded:wght@700&text=TomaTrailers404&display=swap">';
  const fonts = `<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>${FONTS[lang] ? `<link rel="stylesheet" href="https://fonts.googleapis.com/css2?${FONTS[lang]}&display=swap">` : ''}${brand}`;
  return `<!DOCTYPE html><html lang="${lang}" data-lang="${lang}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>${esc(title)}</title><meta name="description" content="${esc(description)}">${noindex ? '<meta name="robots" content="noindex">' : `<link rel="canonical" href="${ORIGIN}${path}">${alt}<link rel="alternate" hreflang="x-default" href="${ORIGIN}/">`}
<meta name="theme-color" content="#0F2233"><meta property="og:type" content="website"><meta property="og:title" content="${esc(title)}"><meta property="og:description" content="${esc(description)}"><meta property="og:url" content="${ORIGIN}${path}"><meta property="og:site_name" content="Toma Trailers">
<link rel="icon" href="/favicon.svg" type="image/svg+xml">${fonts}<link rel="stylesheet" href="/site.css?v=4"></head>`;
}

function langMenu(lang, u) {
  return `<details class="langs"><summary aria-label="${esc(u.lang)}">${lang.toUpperCase()}</summary><ul>${LANGS.map((l) => `<li><a href="${pathOf(l)}" hreflang="${l}" lang="${l}"${l === lang ? ' aria-current="true"' : ''}>${LNAME[l]}</a></li>`).join('')}</ul></details>`;
}

const waLink = (c, text) => `https://wa.me/${c.phone.slice(1)}${text ? '?text=' + encodeURIComponent(text) : ''}`;

function product(id, part, d, lang, u, c, models, art) {
  const title = pick(part.title, lang, d.title), photo = part.image;
  const list = models.length ? `<div class="models" aria-label="${esc(u.models)}">${models.map((m) => {
    const t = m.t[lang] || m.t.en || Object.values(m.t)[0] || {};
    const feats = String(t.f || '').split('\n').map((s) => s.trim()).filter(Boolean);
    return `<article class="model">${m.img[0] ? `<img src="${esc(m.img[0])}" alt="${esc(t.n)}" loading="lazy" decoding="async">` : ''}<h4>${esc(t.n)}</h4>${t.d ? `<p>${esc(t.d)}</p>` : ''}${feats.length ? `<ul>${feats.map((f) => `<li>${esc(f)}</li>`).join('')}</ul>` : ''}<a class="ask" href="${esc(waLink(c, `${u.hello} ${t.n}`))}" rel="noopener">${esc(u.ask)}</a></article>`;
  }).join('')}</div>` : '';
  return `<section class="product" id="${id}"><div class="wrap"><div class="pic">${photo ? `<img src="${esc(photo)}" alt="${esc(title)}" loading="lazy" decoding="async">` : art()}</div>
<div class="copy"><h2>${esc(title)}</h2>${para(pick(part.text, lang, d.text))}<a class="ask" href="${esc(waLink(c, `${u.hello}: ${title}`))}" rel="noopener">${icon('wa')}${esc(u.ask)}</a></div></div>${list ? `<div class="wrap">${list}</div>` : ''}</section>`;
}

function footer(lang, u) {
  return `<footer><div class="wrap"><span class="brand">${LOGO_MARK}Toma Trailers LLC</span><nav aria-label="${esc(u.lang)}">${LANGS.map((l) => `<a href="${pathOf(l)}" hreflang="${l}" lang="${l}"${l === lang ? ' aria-current="true"' : ''}>${LNAME[l]}</a>`).join('')}</nav><a href="/privacy">${esc(u.privacy)}</a><small>© ${new Date().getUTCFullYear()}</small></div></footer>`;
}

/** The whole page in one language. */
export function renderPage(lang, content, models = []) {
  const C = content || DEFAULTS, D = DEFAULTS, u = UI[lang] || UI.en, c = C.contact;
  const title = pick(C.seo.title, lang, D.seo.title), description = pick(C.seo.description, lang, D.seo.description);
  const social = [['facebook', 'fb', 'Facebook'], ['instagram', 'ig', 'Instagram'], ['tiktok', 'tt', 'TikTok'], ['youtube', 'yt', 'YouTube']].filter(([k]) => c[k]);
  const org = { '@context': 'https://schema.org', '@type': 'Organization', name: 'Toma Trailers', url: ORIGIN + '/', telephone: c.phone, email: c.email, logo: ORIGIN + '/logo.svg', ...(social.length ? { sameAs: social.map(([k]) => c[k]) } : {}) };
  const store = C.store.show ? `<section class="store"><div class="wrap"><p>${esc(pick(C.store.text, lang, D.store.text))}</p><a class="btn" href="${esc(C.store.url)}">${esc(pick(C.store.button, lang, D.store.button))}</a></div></section>` : '';
  const aboutImgs = C.about.images.length ? `<div class="strip">${C.about.images.map((s) => `<img src="${esc(s)}" alt="" loading="lazy" decoding="async">`).join('')}</div>` : '';
  return `${head({ lang, title, description, path: pathOf(lang) })}<body>
<a class="skip" href="#contact">${esc(u.skip)}</a>
<header class="hero"><div class="top"><a class="logo" href="${pathOf(lang)}" aria-label="Toma Trailers">${LOGO_MARK}</a>${langMenu(lang, u)}</div>
${C.hero.image ? `<img class="photo" src="${esc(C.hero.image)}" alt="" fetchpriority="high">` : heroBack()}
<div class="words"><p>${esc(pick(C.hero.text, lang, D.hero.text))}</p><h1><span>Toma</span> <span>Trailers</span></h1></div>${C.hero.image ? '' : heroFront()}</header>
<main>
${product('cargo', C.cargo, D.cargo, lang, u, c, models.filter((m) => m.cat === 'cargo'), cargoArt)}
${product('campers', C.campers, D.campers, lang, u, c, models.filter((m) => m.cat === 'camper'), camperArt)}
<section class="about" id="about"><div class="wrap"><h2>${esc(pick(C.about.title, lang, D.about.title))}</h2><div class="lede">${para(pick(C.about.text, lang, D.about.text))}</div>${aboutImgs}</div></section>
${store}
<section class="contact" id="contact"><div class="wrap"><h2>${esc(pick(C.contact.title, lang, D.contact.title))}</h2>${para(pick(C.contact.text, lang, D.contact.text))}
<a class="tel" href="tel:${esc(c.phone)}" aria-label="${esc(u.call)} ${esc(pretty(c.phone))}">${esc(pretty(c.phone))}</a>
<ul class="ways">${c.whatsapp ? `<li><a href="${esc(waLink(c))}" rel="noopener" style="--c:#25D366">${icon('wa')}WhatsApp</a></li>` : ''}${c.telegram ? `<li><a href="https://t.me/${esc(c.phone)}" rel="noopener" style="--c:#2AABEE">${icon('tg')}Telegram</a></li>` : ''}${c.viber ? `<li><a href="viber://chat?number=%2B${esc(c.phone.slice(1))}" style="--c:#7360F2">${icon('vb')}Viber</a></li>` : ''}<li><a href="mailto:${esc(c.email)}" style="--c:#E6EDF1">${icon('ml')}${esc(c.email)}</a></li></ul>
${social.length ? `<ul class="social" aria-label="${esc(u.follow)}">${social.map(([k, i, n]) => `<li><a href="${esc(c[k])}" rel="noopener" aria-label="${n}">${icon(i)}</a></li>`).join('')}</ul>` : ''}</div></section>
</main>${footer(lang, u)}
${c.whatsapp ? `<a class="float" href="${esc(waLink(c))}" rel="noopener" aria-label="${esc(u.write)}">${icon('wa')}</a>` : ''}
<script type="application/ld+json">${JSON.stringify(org).replace(/</g, '\\u003c')}</script>
</body></html>`;
}

/** A real 404 in the visitor's language, with the way home. */
export function renderMissing(lang) {
  const u = UI[lang] || UI.en;
  return `${head({ lang, title: u.gone + ' · Toma Trailers', description: u.gone, path: '/', noindex: true })}<body class="missing"><main><div class="wrap">${LOGO_MARK}<h1>404</h1><p>${esc(u.gone)}</p><a class="btn" href="${pathOf(lang)}">${esc(u.home)}</a></div></main></body></html>`;
}

/** Language from a path: '/', '/ka', '/ka/' … or null when the path is not a page of the site. */
export function langOfPath(p) {
  if (p === '/' || p === '') return 'en';
  const m = p.match(/^\/([a-z]{2})\/?$/);
  return m && LANGS.includes(m[1]) && m[1] !== 'en' ? m[1] : null;
}

/** Best guess for a 404 page: the language the visitor's browser asks for first. */
export function langOfRequest(req) {
  const a = (req.headers.get('accept-language') || '').toLowerCase();
  for (const part of a.split(',')) {
    const l = part.trim().slice(0, 2);
    if (LANGS.includes(l)) return l;
  }
  return 'en';
}

export function sitemap() {
  const alt = LANGS.map((l) => `<xhtml:link rel="alternate" hreflang="${l}" href="${ORIGIN}${pathOf(l)}"/>`).join('');
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">${LANGS.map((l) => `<url><loc>${ORIGIN}${pathOf(l)}</loc>${alt}</url>`).join('')}</urlset>\n`;
}

// The tomatrailers.com page, rendered on the server in each language: complete HTML without waiting for a script.
import { LANGS, DEFAULTS, pick } from './content.js';

export const ORIGIN = 'https://tomatrailers.com';
export const LNAME = { en: 'English', ka: 'ქართული', hy: 'Հայերեն', az: 'Azərbaycanca', ru: 'Русский', zh: '中文' };
export const pathOf = (lang) => (lang === 'en' ? '/' : '/' + lang);

/** Words of the page itself; the rest comes from the content the panel edits. */
const UI = {
  en: { range: 'What we build', rights: 'All rights reserved.', call: 'Call', mail: 'Email', lang: 'Language', privacy: 'Privacy', follow: 'Follow us', models: 'Models', gone: 'This page does not exist.', home: 'Go to the home page', skip: 'Skip to contacts', name: 'Your name', email: 'Email', phone: 'Phone (optional)', msg: 'Message', send: 'Send', sent: 'Thank you. Your message is sent, we will reply by email.', fail: 'The message was not sent. Please check the fields, or email or call us.', wechat: 'Find us in WeChat by this ID:', form: 'Write to us' },
  ka: { range: 'ჩვენი წარმოება', rights: 'ყველა უფლება დაცულია.', call: 'დარეკვა', mail: 'ელფოსტა', lang: 'ენა', privacy: 'კონფიდენციალურობა', follow: 'გამოგვყევით', models: 'მოდელები', gone: 'ასეთი გვერდი არ არსებობს.', home: 'მთავარ გვერდზე გადასვლა', skip: 'კონტაქტებზე გადასვლა', name: 'თქვენი სახელი', email: 'ელფოსტა', phone: 'ტელეფონი (სურვილისამებრ)', msg: 'შეტყობინება', send: 'გაგზავნა', sent: 'გმადლობთ. შეტყობინება გაიგზავნა, ელფოსტით გიპასუხებთ.', fail: 'შეტყობინება ვერ გაიგზავნა. შეამოწმეთ ველები, ან მოგვწერეთ ელფოსტით ან დაგვირეკეთ.', wechat: 'WeChat-ში მოგვძებნეთ ამით:', form: 'მოგვწერეთ' },
  hy: { range: 'Մեր արտադրանքը', rights: 'Բոլոր իրավունքները պաշտպանված են։', call: 'Զանգել', mail: 'Էլ. փոստ', lang: 'Լեզու', privacy: 'Գաղտնիություն', follow: 'Հետևեք մեզ', models: 'Մոդելներ', gone: 'Այս էջը գոյություն չունի։', home: 'Գլխավոր էջ', skip: 'Անցնել կոնտակտներին', name: 'Ձեր անունը', email: 'Էլ. փոստ', phone: 'Հեռախոս (ըստ ցանկության)', msg: 'Հաղորդագրություն', send: 'Ուղարկել', sent: 'Շնորհակալություն։ Հաղորդագրությունն ուղարկված է, կպատասխանենք էլ. փոստով։', fail: 'Հաղորդագրությունը չուղարկվեց։ Ստուգեք դաշտերը, կամ գրեք էլ. փոստով կամ զանգահարեք։', wechat: 'Գտեք մեզ WeChat-ում այս ID-ով՝', form: 'Գրեք մեզ' },
  az: { range: 'İstehsalımız', rights: 'Bütün hüquqlar qorunur.', call: 'Zəng et', mail: 'E-poçt', lang: 'Dil', privacy: 'Məxfilik', follow: 'Bizi izləyin', models: 'Modellər', gone: 'Belə səhifə yoxdur.', home: 'Ana səhifəyə keçin', skip: 'Əlaqəyə keçin', name: 'Adınız', email: 'E-poçt', phone: 'Telefon (istəyə görə)', msg: 'Mesaj', send: 'Göndər', sent: 'Təşəkkür edirik. Mesajınız göndərildi, e-poçtla cavab verəcəyik.', fail: 'Mesaj göndərilmədi. Sahələri yoxlayın, və ya e-poçtla yazın, ya da zəng edin.', wechat: 'WeChat-da bizi bu ID ilə tapın:', form: 'Bizə yazın' },
  ru: { range: 'Что мы производим', rights: 'Все права защищены.', call: 'Позвонить', mail: 'Почта', lang: 'Язык', privacy: 'Конфиденциальность', follow: 'Мы в соцсетях', models: 'Модели', gone: 'Такой страницы нет.', home: 'На главную', skip: 'Перейти к контактам', name: 'Ваше имя', email: 'Почта', phone: 'Телефон (необязательно)', msg: 'Сообщение', send: 'Отправить', sent: 'Спасибо. Сообщение отправлено, мы ответим по почте.', fail: 'Сообщение не отправлено. Проверьте поля, или напишите на почту, или позвоните.', wechat: 'Найдите нас в WeChat по этому ID:', form: 'Напишите нам' },
  zh: { range: '我们的产品', rights: '版权所有。', call: '致电', mail: '邮箱', lang: '语言', privacy: '隐私政策', follow: '关注我们', models: '型号', gone: '此页面不存在。', home: '返回首页', skip: '跳到联系方式', name: '您的姓名', email: '邮箱', phone: '电话（选填）', msg: '留言', send: '发送', sent: '谢谢！留言已发送，我们会通过邮件回复。', fail: '留言未发送。请检查填写内容，或发邮件、致电联系我们。', wechat: '在微信中搜索此 ID 添加我们：', form: '给我们留言' },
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

const cargoArt = () => `<svg viewBox="0 0 520 300" aria-hidden="true"><path d="M30 262 H500" stroke="#13293D" stroke-width="2" opacity=".25"/>
<rect x="70" y="70" width="330" height="168" rx="10" fill="#13293D"/><rect x="70" y="70" width="330" height="12" rx="6" fill="#FF4B2B"/>
<path d="M98 102 H372 M98 140 H372 M98 178 H372 M98 216 H372" stroke="#2A4A63" stroke-width="2"/><rect x="330" y="98" width="46" height="124" rx="4" fill="none" stroke="#5E7C93" stroke-width="2"/><circle cx="366" cy="160" r="3" fill="#E6EDF1"/>
<rect x="392" y="190" width="10" height="18" rx="2" fill="#FF4B2B"/><rect x="66" y="236" width="338" height="10" rx="3" fill="#0B1A27"/>
<path d="M70 230 L20 244 H8" stroke="#0B1A27" stroke-width="8" stroke-linecap="round" fill="none"/><circle cx="12" cy="244" r="7" fill="#0B1A27"/>
<path d="M200 236 a40 40 0 0 1 80 0" fill="#E4ECF0"/><circle cx="240" cy="246" r="30" fill="#0B1A27"/><circle cx="240" cy="246" r="11" fill="#8B98A2"/></svg>`;

const camperArt = () => `<svg viewBox="0 0 520 300" aria-hidden="true"><path d="M30 262 H500" stroke="#13293D" stroke-width="2" opacity=".25"/>
<path d="M78 232 C78 120 160 58 268 62 C366 66 432 140 446 232 Z" fill="#13293D"/>
<path d="M340 76 C396 104 436 160 446 232 H392 C392 170 376 120 330 90Z" fill="#2A4A63"/><path d="M392 232 C392 170 376 120 330 90" stroke="#FF4B2B" stroke-width="3" fill="none"/>
<rect x="170" y="122" width="62" height="92" rx="24" fill="#2A4A63" stroke="#5E7C93" stroke-width="2"/><circle cx="220" cy="170" r="4" fill="#E6EDF1"/>
<ellipse cx="300" cy="136" rx="30" ry="21" fill="#E4ECF0" opacity=".9"/><path d="M110 190 C120 140 160 104 210 96" stroke="#E6EDF1" stroke-width="4" fill="none" opacity=".55" stroke-linecap="round"/>
<rect x="70" y="228" width="384" height="10" rx="4" fill="#0B1A27"/><path d="M78 226 L28 240 H14" stroke="#0B1A27" stroke-width="8" stroke-linecap="round" fill="none"/><circle cx="18" cy="240" r="7" fill="#0B1A27"/>
<path d="M240 234 a42 42 0 0 1 84 0" fill="#E4ECF0"/><circle cx="282" cy="244" r="30" fill="#0B1A27"/><circle cx="282" cy="244" r="11" fill="#8B98A2"/><path d="M252 232 a30 30 0 0 1 60 0" stroke="#FF4B2B" stroke-width="5" fill="none"/></svg>`;

const motoArt = () => `<svg viewBox="0 0 520 300" aria-hidden="true"><path d="M30 262 H500" stroke="#13293D" stroke-width="2" opacity=".25"/>
<circle cx="172" cy="166" r="34" fill="none" stroke="#13293D" stroke-width="11"/><circle cx="352" cy="166" r="34" fill="none" stroke="#13293D" stroke-width="11"/>
<circle cx="172" cy="166" r="6" fill="#5E7C93"/><circle cx="352" cy="166" r="6" fill="#5E7C93"/>
<path d="M172 166 L224 124 H298 L352 166" fill="none" stroke="#2A4A63" stroke-width="8" stroke-linejoin="round"/>
<rect x="232" y="126" width="46" height="30" rx="7" fill="#5E7C93"/><path d="M196 118 C206 100 226 96 246 98 H262 C282 96 296 102 304 110 L296 126 H206Z" fill="#13293D"/>
<path d="M352 166 L326 84 M314 80 H340" stroke="#13293D" stroke-width="7" stroke-linecap="round" fill="none"/><path d="M262 98 C272 86 288 84 300 92" stroke="#FF4B2B" stroke-width="5" fill="none" stroke-linecap="round"/>
<path d="M398 204 V176 L424 204Z" fill="#2A4A63"/><rect x="92" y="202" width="344" height="8" rx="3" fill="#FF4B2B"/><rect x="88" y="210" width="352" height="12" rx="3" fill="#0B1A27"/>
<path d="M92 216 L40 234 H24" stroke="#0B1A27" stroke-width="8" stroke-linecap="round" fill="none"/><circle cx="28" cy="234" r="7" fill="#0B1A27"/>
<path d="M226 222 a40 40 0 0 1 80 0" fill="#E4ECF0"/><circle cx="266" cy="236" r="28" fill="#0B1A27"/><circle cx="266" cy="236" r="10" fill="#8B98A2"/></svg>`;

const tentArt = () => `<svg viewBox="0 0 520 300" aria-hidden="true"><path d="M30 262 H500" stroke="#13293D" stroke-width="2" opacity=".25"/>
<path d="M76 176 V122 C76 98 94 84 120 84 H350 C376 84 394 98 394 122 V176Z" fill="#5E7C93"/>
<path d="M156 86 V174 M236 86 V174 M316 86 V174" stroke="#4A6A82" stroke-width="3"/><path d="M76 122 C76 98 94 84 120 84 H350 C376 84 394 98 394 122" fill="none" stroke="#2A4A63" stroke-width="4"/>
${[112, 196, 276, 356].map((x) => `<rect x="${x}" y="166" width="10" height="20" rx="2" fill="#FF4B2B"/>`).join('')}
<rect x="70" y="174" width="330" height="56" rx="5" fill="#13293D"/><path d="M84 202 H386" stroke="#2A4A63" stroke-width="2"/>
<rect x="392" y="190" width="10" height="16" rx="2" fill="#FF4B2B"/><rect x="66" y="228" width="338" height="10" rx="3" fill="#0B1A27"/>
<path d="M70 232 L20 246 H8" stroke="#0B1A27" stroke-width="8" stroke-linecap="round" fill="none"/><circle cx="12" cy="246" r="7" fill="#0B1A27"/>
<path d="M200 236 a40 40 0 0 1 80 0" fill="#E4ECF0"/><circle cx="240" cy="246" r="30" fill="#0B1A27"/><circle cx="240" cy="246" r="11" fill="#8B98A2"/></svg>`;

const ICON = {
  wa: 'M12 2a10 10 0 0 0-8.6 15.1L2 22l5-1.3A10 10 0 1 0 12 2zm5.3 14.1c-.2.6-1.3 1.2-1.8 1.3-.5 0-1 .2-3.3-.7-2.8-1.1-4.5-3.9-4.7-4.1-.1-.2-1.1-1.5-1.1-2.9s.7-2.1 1-2.4c.3-.3.6-.4.8-.4h.6c.2 0 .4 0 .6.5l.9 2.1c.1.2.1.4 0 .6l-.4.6-.4.5c-.1.1-.3.3-.1.6.1.3.6 1.1 1.4 1.8 1 .9 1.8 1.1 2.1 1.3.3.1.4.1.6-.1l.8-1c.2-.3.4-.2.6-.1l2 1c.3.1.5.2.5.3.1.2.1.6-.1 1.1z',
  tg: 'M21.9 4.6 18.7 19.7c-.2 1-.9 1.3-1.7.8l-4.8-3.5-2.3 2.2c-.3.3-.5.5-1 .5l.4-4.9 8.9-8c.4-.3-.1-.5-.6-.2L6.6 13.5l-4.7-1.5c-1-.3-1-1 .2-1.5l18.4-7.1c.9-.3 1.6.2 1.4 1.2z',
  vb: 'M12 1.8C6.2 1.8 2.6 4.4 2.6 10.4c0 3.4 1.2 5.8 3.4 7.2V22l3.6-2.9c.8.1 1.6.2 2.4.2 5.8 0 9.4-2.6 9.4-8.6S17.8 1.8 12 1.8zm4.9 12.6c-.3.8-1.4 1.4-2.1 1.2-1.1-.3-3.3-1.3-5-3.1-1.5-1.6-2.4-3.5-2.6-4.4-.2-.8.4-1.8 1.1-2.1.3-.1.7 0 .9.3l1 1.5c.2.3.2.7-.1 1l-.5.5c.3 1 1.6 2.4 2.7 2.8l.5-.5c.3-.3.7-.3 1-.1l1.6 1c.3.2.4.6.3.9z',
  ph: 'M6.6 10.8a15.1 15.1 0 0 0 6.6 6.6l2.2-2.2c.3-.3.7-.4 1-.2 1.1.4 2.3.6 3.6.6.6 0 1 .4 1 1V20c0 .6-.4 1-1 1A17 17 0 0 1 3 4c0-.6.4-1 1-1h3.5c.6 0 1 .4 1 1 0 1.3.2 2.5.6 3.6.1.3 0 .7-.2 1z',
  ml: 'M3 5h18v14H3zm1.5 1.5v.4l7.5 5.6 7.5-5.6v-.4zm15 2.3-7.5 5.6-7.5-5.6V17.5h15z',
  wc: 'M9.2 3C4.7 3 1 6 1 9.8c0 2.1 1.1 4 2.9 5.2L3.2 17.6l2.9-1.5c1 .3 2 .4 3.1.4h.4a5.8 5.8 0 0 1-.2-1.6c0-3.8 3.6-6.9 8-6.9h.5C17.1 5 13.5 3 9.2 3zM6.4 6.6a1.1 1.1 0 1 1 0 2.2 1.1 1.1 0 0 1 0-2.2zm5.6 0a1.1 1.1 0 1 1 0 2.2 1.1 1.1 0 0 1 0-2.2zM17.4 9.7c-3.6 0-6.6 2.5-6.6 5.5s3 5.5 6.6 5.5c.8 0 1.5-.1 2.2-.3l2.3 1.2-.6-2c1.6-1 2.7-2.6 2.7-4.4 0-3-3-5.5-6.6-5.5zm-2.2 2.9a.9.9 0 1 1 0 1.8.9.9 0 0 1 0-1.8zm4.4 0a.9.9 0 1 1 0 1.8.9.9 0 0 1 0-1.8z',
  fb: 'M14 8V6.3c0-.8.2-1.3 1.4-1.3H17V2h-2.6C11.3 2 10.5 3.8 10.5 6.1V8H8v3h2.5v11H14V11h2.6l.4-3z',
  ig: 'M12 7a5 5 0 1 0 0 10 5 5 0 0 0 0-10zm0 8.2a3.2 3.2 0 1 1 0-6.4 3.2 3.2 0 0 1 0 6.4zM17.3 5.5a1.2 1.2 0 1 0 0 2.4 1.2 1.2 0 0 0 0-2.4zM12 2c-2.7 0-3 0-4.1.1C4.3 2.3 2.3 4.3 2.1 7.9 2 9 2 9.3 2 12s0 3 .1 4.1c.2 3.6 2.2 5.6 5.8 5.8 1.1.1 1.4.1 4.1.1s3 0 4.1-.1c3.6-.2 5.6-2.2 5.8-5.8.1-1.1.1-1.4.1-4.1s0-3-.1-4.1c-.2-3.6-2.2-5.6-5.8-5.8C15 2 14.7 2 12 2z',
  tt: 'M16.6 2h-3.3v13.4a2.9 2.9 0 1 1-2-2.8V9.2a6.2 6.2 0 1 0 5.3 6.2V8.6a7.9 7.9 0 0 0 4.4 1.4V6.7a4.6 4.6 0 0 1-4.4-4.7z',
  yt: 'M23 7.2a3 3 0 0 0-2.1-2.1C19 4.6 12 4.6 12 4.6s-7 0-8.9.5A3 3 0 0 0 1 7.2 31 31 0 0 0 .5 12a31 31 0 0 0 .5 4.8 3 3 0 0 0 2.1 2.1c1.9.5 8.9.5 8.9.5s7 0 8.9-.5a3 3 0 0 0 2.1-2.1 31 31 0 0 0 .5-4.8 31 31 0 0 0-.5-4.8zM9.7 15V9l5.8 3z',
};
const icon = (k) => `<svg class="i" viewBox="0 0 24 24" aria-hidden="true"><path${k === 'wc' ? ' fill-rule="evenodd"' : ''} d="${ICON[k]}"/></svg>`;


/* ---------- flags: drawn once in a hidden sprite, shown with <use> (emoji flags do not show on Windows) ---------- */
const starPts = (cx, cy, r, n = 5, k = 0.382) => Array.from({ length: n * 2 }, (_, i) => {
  const a = -Math.PI / 2 + (i * Math.PI) / n, q = i % 2 ? r * k : r;
  return `${(cx + q * Math.cos(a)).toFixed(2)},${(cy + q * Math.sin(a)).toFixed(2)}`;
}).join(' ');
const bands = (...c) => c.map((f, i) => `<rect y="${(i * 20) / c.length}" width="30" height="${20 / c.length + 0.01}" fill="${f}"/>`).join('');
const usStripes = Array.from({ length: 6 }, (_, i) => `<rect y="${((2 * i + 1) * 20) / 13}" width="30" height="${20 / 13}" fill="#fff"/>`).join('');
const FLAGS = {
  // English: the American flag and the British one, cut along the diagonal.
  en: `<clipPath id="fc-us"><path d="M0 0H30L0 20Z"/></clipPath><clipPath id="fc-uk"><path d="M30 0V20H0Z"/></clipPath>
<g clip-path="url(#fc-us)"><rect width="30" height="20" fill="#B22234"/>${usStripes}<rect width="13" height="${(20 * 7) / 13}" fill="#3C3B6E"/>${[2, 5, 8, 11].flatMap((x) => [2, 5, 8].map((y) => `<circle cx="${x}" cy="${y + (x % 2 ? 0 : 0)}" r=".7" fill="#fff"/>`)).join('')}</g>
<g clip-path="url(#fc-uk)"><rect width="30" height="20" fill="#012169"/><path d="M0 0L30 20M30 0L0 20" stroke="#fff" stroke-width="4"/><path d="M0 0L30 20M30 0L0 20" stroke="#C8102E" stroke-width="1.4"/><path d="M15 0V20M0 10H30" stroke="#fff" stroke-width="6.4"/><path d="M15 0V20M0 10H30" stroke="#C8102E" stroke-width="3.8"/></g>
<path d="M30 0L0 20" stroke="#fff" stroke-width=".7"/>`,
  ka: `<rect width="30" height="20" fill="#fff"/><path d="M15 0V20M0 10H30" stroke="#F00" stroke-width="3.4"/>${[[7, 5], [23, 5], [7, 15], [23, 15]].map(([x, y]) => `<path d="M${x} ${y - 2.3}V${y + 2.3}M${x - 2.3} ${y}H${x + 2.3}" stroke="#F00" stroke-width="1.5"/>`).join('')}`,
  hy: bands('#D90012', '#0033A0', '#F2A800'),
  az: `${bands('#00B5E2', '#EF3340', '#509E2F')}<circle cx="13.6" cy="10" r="3" fill="#fff"/><circle cx="14.4" cy="10" r="2.45" fill="#EF3340"/><polygon points="${starPts(17.2, 10, 1.35, 8, 0.5)}" fill="#fff"/>`,
  ru: bands('#fff', '#0039A6', '#D52B1E'),
  zh: `<rect width="30" height="20" fill="#EE1C25"/><polygon points="${starPts(5, 5, 3)}" fill="#FFDE00"/>${[[10, 2], [12, 4], [12, 7], [10, 9]].map(([x, y]) => `<polygon points="${starPts(x, y, 1)}" fill="#FFDE00"/>`).join('')}`,
};
const FLAG_SPRITE = `<svg class="sprite" aria-hidden="true">${Object.entries(FLAGS).map(([l, d]) => `<symbol id="f-${l}" viewBox="0 0 30 20">${d}</symbol>`).join('')}</svg>`;
const flag = (l) => `<svg class="flag" viewBox="0 0 30 20" aria-hidden="true"><use href="#f-${l}"/></svg>`;
const langLink = (l, lang) => `<a href="${pathOf(l)}" hreflang="${l}" lang="${l}"${l === lang ? ' aria-current="true"' : ''}>${flag(l)}<span>${LNAME[l]}</span></a>`;

/* ---------- pieces ---------- */
function head({ lang, title, description, path, noindex }) {
  const alt = LANGS.map((l) => `<link rel="alternate" hreflang="${l}" href="${ORIGIN}${pathOf(l)}">`).join('');
  // The name is set in Unbounded in every language; pages in other scripts load only its letters of "Toma Trailers".
  const brand = FONTS[lang].includes('Unbounded') ? '' : '<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Unbounded:wght@700&text=TomaTrailers404.ge&display=swap">';
  const fonts = `<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>${FONTS[lang] ? `<link rel="stylesheet" href="https://fonts.googleapis.com/css2?${FONTS[lang]}&display=swap">` : ''}${brand}`;
  return `<!DOCTYPE html><html lang="${lang}" data-lang="${lang}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>${esc(title)}</title><meta name="description" content="${esc(description)}">${noindex ? '<meta name="robots" content="noindex">' : `<link rel="canonical" href="${ORIGIN}${path}">${alt}<link rel="alternate" hreflang="x-default" href="${ORIGIN}/">`}
<meta name="theme-color" content="#0F2233"><meta property="og:type" content="website"><meta property="og:title" content="${esc(title)}"><meta property="og:description" content="${esc(description)}"><meta property="og:url" content="${ORIGIN}${path}"><meta property="og:site_name" content="Toma Trailers">
<link rel="icon" href="/favicon.svg" type="image/svg+xml">${fonts}<link rel="stylesheet" href="/site.css?v=7"></head>`;
}

function langMenu(lang, u) {
  return `<details class="langs"><summary aria-label="${esc(u.lang)}: ${LNAME[lang]}">${flag(lang)}<span>${LNAME[lang]}</span></summary><ul>${LANGS.map((l) => `<li>${langLink(l, lang)}</li>`).join('')}</ul></details>`;
}

const waLink = (c) => `https://wa.me/${c.phone.slice(1)}`;

/** One of the four products: its photo from the panel, or a drawing until there is one. */
function item(id, part, d, lang, art) {
  const title = pick(part.title, lang, d.title);
  return `<li class="item" id="${id}"><figure>${part.image ? `<img src="${esc(part.image)}" alt="${esc(title)}" loading="lazy" decoding="async">` : art()}</figure><h3>${esc(title)}</h3><p>${esc(pick(part.text, lang, d.text))}</p></li>`;
}

function modelList(models, lang, u) {
  if (!models.length) return '';
  return `<div class="models" aria-label="${esc(u.models)}">${models.map((m) => {
    const t = m.t[lang] || m.t.en || Object.values(m.t)[0] || {};
    const feats = String(t.f || '').split('\n').map((x) => x.trim()).filter(Boolean);
    return `<article class="model">${m.img[0] ? `<img src="${esc(m.img[0])}" alt="${esc(t.n)}" loading="lazy" decoding="async">` : ''}<h4>${esc(t.n)}</h4>${t.d ? `<p>${esc(t.d)}</p>` : ''}${feats.length ? `<ul>${feats.map((f) => `<li>${esc(f)}</li>`).join('')}</ul>` : ''}</article>`;
  }).join('')}</div>`;
}

function footer(lang, u) {
  return `<footer><div class="wrap"><span class="brand">${LOGO_MARK}Toma Trailers</span><nav aria-label="${esc(u.lang)}">${LANGS.map((l) => langLink(l, lang)).join('')}</nav><a href="/privacy">${esc(u.privacy)}</a><small>© ${Math.max(2027, new Date().getUTCFullYear())} Toma Trailers LLC. ${esc(u.rights)}</small></div></footer>`;
}

/** The whole page in one language. */
export function renderPage(lang, content, models = [], { note = '' } = {}) {
  const C = content || DEFAULTS, D = DEFAULTS, u = UI[lang] || UI.en, c = C.contact;
  const title = pick(C.seo.title, lang, D.seo.title), description = pick(C.seo.description, lang, D.seo.description);
  const social = [['facebook', 'fb', 'Facebook'], ['instagram', 'ig', 'Instagram'], ['tiktok', 'tt', 'TikTok'], ['youtube', 'yt', 'YouTube']].filter(([k]) => c[k]);
  const org = { '@context': 'https://schema.org', '@type': 'Organization', name: 'Toma Trailers', url: ORIGIN + '/', telephone: c.phone, email: c.email, logo: ORIGIN + '/logo.svg', ...(social.length ? { sameAs: social.map(([k]) => c[k]) } : {}) };
  const H = { ...D.hero, ...C.hero };
  const store = C.store.show ? `<a class="store" href="${esc(C.store.url)}" rel="noopener">${LOGO_MARK}<span><b>${esc(pick(C.store.button, lang, D.store.button))}</b><small>${esc(pick(C.store.text, lang, D.store.text))}</small></span></a>` : '';
  const aboutImgs = C.about.images.length ? `<div class="strip">${C.about.images.map((x) => `<img src="${esc(x)}" alt="" loading="lazy" decoding="async">`).join('')}</div>` : '';
  return `${head({ lang, title, description, path: pathOf(lang) })}<body>${FLAG_SPRITE}
<a class="skip" href="#contact">${esc(u.skip)}</a>
<header class="hero"><div class="top wrap"><a class="logo" href="${pathOf(lang)}">${LOGO_MARK}<span>Toma Trailers</span></a>${langMenu(lang, u)}</div>
<div class="claim wrap"><h1>${esc(pick(H.title, lang, D.hero.title))}</h1><p>${esc(pick(H.text, lang, D.hero.text))}</p><a class="btn" href="#contact">${esc(pick(C.contact.title, lang, D.contact.title))}</a></div>
${H.image ? `<div class="wrap"><img class="photo" src="${esc(H.image)}" alt="" fetchpriority="high"></div>` : ''}</header>
<main>
<section class="range" aria-labelledby="range-h"><div class="wrap"><h2 id="range-h">${esc(u.range)}</h2><ul class="items">
${item('cargo', C.cargo, D.cargo, lang, cargoArt)}${item('moto', C.moto, D.moto, lang, motoArt)}${item('tent', C.tent, D.tent, lang, tentArt)}${item('campers', C.campers, D.campers, lang, camperArt)}
</ul>${modelList(models, lang, u)}</div></section>
<section class="about" id="about"><div class="wrap"><div><h2>${esc(pick(C.about.title, lang, D.about.title))}</h2><div class="lede">${para(pick(C.about.text, lang, D.about.text))}</div></div>${store}</div>${aboutImgs ? `<div class="wrap">${aboutImgs}</div>` : ''}</section>
<section class="contact" id="contact"><div class="wrap"><div class="reach"><h2>${esc(pick(C.contact.title, lang, D.contact.title))}</h2>${para(pick(C.contact.text, lang, D.contact.text))}
<ul class="ways"><li><a href="tel:${esc(c.phone)}" style="--c:#FF4B2B" aria-label="${esc(u.call)} ${esc(pretty(c.phone))}">${icon('ph')}${esc(pretty(c.phone))}</a></li>${c.whatsapp ? `<li><a href="${esc(waLink(c))}" rel="noopener" style="--c:#25D366">${icon('wa')}WhatsApp</a></li>` : ''}${c.telegram ? `<li><a href="https://t.me/${esc(c.phone)}" rel="noopener" style="--c:#2AABEE">${icon('tg')}Telegram</a></li>` : ''}${c.viber ? `<li><a href="viber://chat?number=%2B${esc(c.phone.slice(1))}" style="--c:#7360F2">${icon('vb')}Viber</a></li>` : ''}${c.wechat ? `<li><details class="wechat" style="--c:#07C160"><summary>${icon('wc')}WeChat</summary><p lang="${lang}">${esc(u.wechat)} <b lang="en">${esc(c.wechat)}</b></p></details></li>` : ''}<li><a href="mailto:${esc(c.email)}" style="--c:#E6EDF1">${icon('ml')}${esc(c.email)}</a></li></ul>
${social.length ? `<ul class="social" aria-label="${esc(u.follow)}">${social.map(([k, i, n]) => `<li><a href="${esc(c[k])}" rel="noopener" aria-label="${n}">${icon(i)}</a></li>`).join('')}</ul>` : ''}</div>
<form class="write" method="post" action="/api/contact" aria-label="${esc(u.form)}">${note ? `<p class="note ${note}" role="status">${esc(u[note])}</p>` : ''}<input type="hidden" name="lang" value="${lang}"><label class="hp" aria-hidden="true">Website<input name="web" tabindex="-1" autocomplete="off"></label>
<label>${esc(u.name)}<input name="name" required maxlength="120" autocomplete="name"></label><label>${esc(u.email)}<input name="email" type="email" required maxlength="200" autocomplete="email"></label><label>${esc(u.phone)}<input name="phone" type="tel" maxlength="50" autocomplete="tel"></label><label>${esc(u.msg)}<textarea name="msg" required maxlength="5000" rows="5"></textarea></label><button type="submit">${esc(u.send)}</button></form></div></section>
</main>${footer(lang, u)}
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

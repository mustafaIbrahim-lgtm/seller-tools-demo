/* منصّة البائعين — نسخة أولى تجريبية
   كل البيانات محلية في المتصفح: localStorage للسجلات + IndexedDB للملفات.
   نقطة الترقية الوحيدة لقاعدة بيانات حقيقية: ملف store.js (تحت). */
'use strict';

/* ============ 1) التخزين ============ */
const NS = 'std1';
/* الاسم المؤقت للمنصة — بيتغير من السطر ده بس */
const BRAND = 'منصّة البائعين';
const memStore = {};
const memFiles = {};
let idbPromise = null;

function load(key, def) {
  try {
    const raw = localStorage.getItem(NS + ':' + key);
    if (raw) return JSON.parse(raw);
  } catch (e) {}
  return (key in memStore) ? memStore[key] : def;
}
function save(key, val) {
  memStore[key] = val;
  try { localStorage.setItem(NS + ':' + key, JSON.stringify(val)); } catch (e) {}
}
function storageOK() {
  try { localStorage.setItem(NS + ':t', '1'); localStorage.removeItem(NS + ':t'); return true; } catch (e) { return false; }
}
function openIDB() {
  if (idbPromise) return idbPromise;
  idbPromise = new Promise((res, rej) => {
    try {
      const rq = indexedDB.open('std_files', 1);
      rq.onupgradeneeded = () => { rq.result.createObjectStore('files'); };
      rq.onsuccess = () => res(rq.result);
      rq.onerror = () => rej(rq.error);
    } catch (e) { rej(e); }
  });
  return idbPromise;
}
async function filePut(key, blob) {
  memFiles[key] = blob;
  try {
    const db = await openIDB();
    await new Promise((res, rej) => {
      const t = db.transaction('files', 'readwrite');
      t.objectStore('files').put(blob, key);
      t.oncomplete = res; t.onerror = () => rej(t.error);
    });
  } catch (e) { /* fallback: الذاكرة فقط */ }
}
async function fileGet(key) {
  try {
    const db = await openIDB();
    const blob = await new Promise((res, rej) => {
      const t = db.transaction('files', 'readonly');
      const rq = t.objectStore('files').get(key);
      rq.onsuccess = () => res(rq.result); rq.onerror = () => rej();
    });
    if (blob) return blob;
  } catch (e) {}
  return memFiles[key] || null;
}

const db = {
  sellers: () => load('sellers', []),
  products: () => load('products', []),
  codes: () => load('codes', []),
  orders: () => load('orders', []),
  licenses: () => load('licenses', []),
  session: () => load('session', null),
  putSellers: v => save('sellers', v),
  putProducts: v => save('products', v),
  putCodes: v => save('codes', v),
  putOrders: v => save('orders', v),
  putLicenses: v => save('licenses', v),
  putSession: v => save('session', v),
};

/* ============ 2) أدوات ============ */
const $ = sel => document.querySelector(sel);
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
const fmtMoney = n => Number(n || 0).toLocaleString('ar-EG') + ' جنيه';
const fmtDate = ts => new Date(ts).toLocaleDateString('ar-EG', { day: 'numeric', month: 'short', year: 'numeric' });
const fmtSize = b => b > 1048576 ? (b / 1048576).toFixed(1) + ' م.ب' : Math.max(1, Math.round(b / 1024)) + ' ك.ب';
const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
function newCode() {
  let s = '';
  for (let i = 0; i < 8; i++) s += CODE_CHARS[Math.floor(Math.random() * CODE_CHARS.length)];
  return s.slice(0, 4) + '-' + s.slice(4);
}
function normCode(v) { return String(v || '').toUpperCase().replace(/[^A-Z0-9]/g, ''); }
async function sha256(text) {
  if (window.crypto && crypto.subtle) {
    const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
    return Array.from(new Uint8Array(buf)).map(b => b.toString(16).padStart(2, '0')).join('');
  }
  let h = 0;
  for (let i = 0; i < text.length; i++) { h = (h * 31 + text.charCodeAt(i)) | 0; }
  return 'w' + Math.abs(h).toString(16);
}
function toast(msg) {
  const t = $('#toast'); t.textContent = msg; t.classList.add('show');
  clearTimeout(toast._t); toast._t = setTimeout(() => t.classList.remove('show'), 2600);
}
async function copy(text) {
  try { await navigator.clipboard.writeText(text); toast('اتنسخ'); }
  catch (e) {
    const ta = document.createElement('textarea'); ta.value = text; document.body.appendChild(ta);
    ta.select(); try { document.execCommand('copy'); toast('اتنسخ'); } catch (_) { toast('انسخ الكود من فوق'); }
    ta.remove();
  }
}
function waLink(phone, text) {
  const p = String(phone || '').replace(/\D/g, '');
  const intl = p.startsWith('20') ? p : '20' + p.replace(/^0/, '');
  return 'https://wa.me/' + intl + (text ? '?text=' + encodeURIComponent(text) : '');
}
const currentSeller = () => {
  const s = db.session(); if (!s) return null;
  return db.sellers().find(x => x.id === s.sellerId) || null;
};
const sellerById = id => db.sellers().find(x => x.id === id) || null;
const productById = id => db.products().find(x => x.id === id) || null;

/* ============ 3) الراوتر ============ */
const routes = {
  landing: () => '#/', join: () => '#/join', login: () => '#/login',
  dashboard: () => '#/dashboard', library: () => '#/library', unlock: () => '#/unlock',
};
function go(hash) { if (location.hash === hash) render(); else location.hash = hash; }

function topbar(parts) {
  const s = currentSeller();
  const active = p => parts[0] === p ? ' class="active"' : '';
  const el = $('#topbar');
  el.innerHTML = `
    <a class="brand" href="#/"><span class="dot">${esc(BRAND.trim().slice(0, 1))}</span> ${esc(BRAND)}</a>
    <nav class="nav">
      ${s ? `
        <a href="#/dashboard"${active('dashboard')}>لوحتي</a>
        <a href="#/library"${active('library')}>مكتبتي</a>
        <button type="button" id="logout">خروج</button>
      ` : `
        <a href="#/library"${active('library')}>مكتبتي</a>
        <a href="#/unlock"${active('unlock')}>عندي كود</a>
        <a href="#/login"${active('login')}>دخول</a>
        <a href="#/join"${active('join')}>افتح متجرك</a>
      `}
    </nav>`;
  const lo = $('#logout');
  if (lo) lo.addEventListener('click', () => { db.putSession(null); toast('خرجت'); go('#/'); });
}

async function render() {
  const raw = location.hash.replace(/^#/, '') || '/';
  const [path, qs] = raw.split('?');
  const q = new URLSearchParams(qs || '');
  const parts = path.split('/').filter(Boolean);
  topbar(parts);
  const app = $('#app');
  try {
    if (parts[0] === 'p' && parts[1]) return await viewProduct(app, parts[1]);
    switch (parts[0] || '') {
      case '': return viewLanding(app);
      case 'join': return viewJoin(app);
      case 'login': return viewLogin(app);
      case 'dashboard': return await viewDashboard(app, parts[1] || '');
      case 'unlock': return viewUnlock(app, q.get('p') || '');
      case 'library': return await viewLibrary(app);
      case 'demo': return await startDemo();
      case 'try': await seedDemo(); db.putSession({ sellerId: 'demo-seller' }); go('#/dashboard'); return;
      default: app.innerHTML = `<div class="card center"><h2>الصفحة مش موجودة</h2><p class="muted">الرابط غلط أو المنتج اتشال.</p><a class="btn btn-primary" href="#/">الرئيسية</a></div>`;
    }
  } catch (e) {
    app.innerHTML = `<div class="err">حصل خطأ غير متوقع: ${esc(e && e.message ? e.message : e)}</div>`;
  }
}

/* ============ 4) الصفحة الرئيسية ============ */
function viewLanding(app) {
  app.innerHTML = `
  <section class="hero">
    <span class="badge">نسخة أولى تجريبية</span>
    <h1>بيع كورسك أو ملفاتك من غير ما تحتاج بوابة دفع</h1>
    <p class="lead">كل بائع بيحصّل على محفظته هو (فودافون كاش أو إنستاباي)، وإحنا بنديه الأدوات: صفحة منتج برابط، أكواد تفعيل، مكتبة محتوى، ومراجعة تحويلات. المنصة مش بتلمس فلوس حد.</p>
    <div class="cta">
      <a class="btn btn-primary" href="#/join">افتح متجرك مجانًا</a>
      <a class="btn" href="#/demo">شوف منتج تجريبي</a>
    </div>
    <p class="muted small" style="margin-top:12px">مفيش كارت بنكي ولا بيانات دفع على المنصة خالص.</p>
  </section>

  <section class="section">
    <div class="eyebrow">بيشتغل إزاي</div>
    <h2>من الملف للفلوس في ٤ خطوات</h2>
    <div class="steps" style="margin-top:14px">
      <div class="step"><div class="n">١</div><div><b>ارفع المنتج</b><p class="muted small">عنوان، سعر، وصف، والملف نفسه. المنصة بتطلعلك رابط صفحة منتج جاهز تبعته لناسك.</p></div></div>
      <div class="step"><div class="n">٢</div><div><b>المشتري يحوّل على محفظتك</b><p class="muted small">الصفحة بتوريه رقم محفظتك وتعليمات التحويل، ويرفع صورة التحويل ورقم العملية.</p></div></div>
      <div class="step"><div class="n">٣</div><div><b>توافق بكليك</b><p class="muted small">الطلب يوصلك في «طلبات»، تراجعه، توافق، فيطلعلك كود تفعيل جاهز تبعتهوله على واتساب.</p></div></div>
      <div class="step"><div class="n">٤</div><div><b>المشتري يفتح محتواه</b><p class="muted small">يحط الكود، المحتوى يتفتح في مكتبته باسمه، والكود مبيتستخدمش تاني.</p></div></div>
    </div>
  </section>

  <section class="section">
    <div class="eyebrow">الأدوات</div>
    <h2>إيه اللي بتاخده معاك</h2>
    <div class="grid g3" style="margin-top:14px">
      <div class="feat"><b>صفحة منتج برابط</b><span>رابط واحد لكل منتج، شغال على الموبايل، ومفيهوش اسمنا عليه.</span></div>
      <div class="feat"><b>أكواد تفعيل</b><span>توليد أكواد بكليك، كل كود بيستخدم مرة واحدة وبس.</span></div>
      <div class="feat"><b>مراجعة التحويلات</b><span>كل طلب ومعاه صورة التحويل ورقم العملية في مكان واحد.</span></div>
      <div class="feat"><b>مكتبة المشتري</b><span>المحتوى بيتفتح في صفحة «مكتبتي» ومعاه بيانات الترخيص.</span></div>
      <div class="feat"><b>علامة مائية باسم المشتري</b><span>المحتوى بيتعرض باسم صاحب الترخيص، فالتسريب بيبان.</span></div>
      <div class="feat"><b>مفيش فلوس عندنا</b><span>الفلوس بتروح على محفظتك مباشرة، فمفيش ترخيص مدفوعات ولا حساب بنكي.</span></div>
    </div>
  </section>

  <section class="section">
    <div class="grid g2">
      <div class="price">
        <div class="badge" style="background:rgba(255,255,255,.18);color:#fff">خطة واحدة</div>
        <div class="num">١٥٠ جنيه<span style="font-size:1rem;font-weight:600"> / شهر</span></div>
        <ul>
          <li>منتجات وملفات غير محدودة (في حدود المساحة المجانية)</li>
          <li>أكواد تفعيل غير محدودة</li>
          <li>صفحة منتج لكل حاجة تبيعها</li>
          <li>مجاني تمامًا في فترة التجربة</li>
        </ul>
        <div class="note">السعر مقترح ومش نهائي. الدفع على محفظتك إنت، والمنصة بتديك كود يفعّل حسابك.</div>
      </div>
      <div class="card">
        <h3>ليه من غير بوابة دفع؟</h3>
        <p class="muted">عشان المنصة متحصّلش فلوس حد، مش محتاجة ترخيص مدفوعات ولا سجل تجاري. الفلوس بتتحوّل من المشتري على محفظة البائع مباشرة، والمنصة بتدير المحتوى والأكواد بس.</p>
        <div class="divider"></div>
        <h3>اللي مش موجود في النسخة دي</h3>
        <p class="muted small">البيانات بتتحفظ في المتصفح اللي بتستخدمه بس. يعني لو فتحت من موبايل تاني، مش هتلاقي نفس الحساب. النسخة الحقيقية محتاجة قاعدة بيانات مجانية (Supabase) — التفاصيل في الخطة.</p>
      </div>
    </div>
  </section>`;
}

/* ============ 5) تسجيل البائع ============ */
function viewJoin(app) {
  app.innerHTML = `
  <div style="max-width:560px;margin:18px auto">
    <h1>افتح متجرك</h1>
    <p class="muted">دقيقتين وتكون جاهز تنشر أول منتج.</p>
    <div class="card" style="margin-top:14px">
      <div id="jerr"></div>
      <div class="row2">
        <label class="field"><span>اسم المتجر</span><input class="input" id="storeName" placeholder="مثال: متجر ديشا" autocomplete="organization"></label>
        <label class="field"><span>اسمك</span><input class="input" id="ownerName" placeholder="مصطفى إبراهيم" autocomplete="name"></label>
      </div>
      <div class="row2">
        <label class="field"><span>رقم واتساب</span><input class="input" id="phone" inputmode="tel" placeholder="01xxxxxxxxx" dir="ltr"></label>
        <label class="field"><span>نوع المحفظة</span>
          <select id="walletType"><option>فودافون كاش</option><option>إنستاباي</option><option>محفظة بنكية</option></select>
        </label>
      </div>
      <label class="field"><span>رقم المحفظة اللي بتستلم عليها</span><input class="input" id="walletNumber" inputmode="tel" placeholder="01xxxxxxxxx" dir="ltr">
        <span class="hint">ده الرقم اللي هيظهر للمشتري في صفحة المنتج. مش بنطلبش بيانات كارت.</span></label>
      <label class="field"><span>كلمة السر</span><input class="input" id="pass" type="password" placeholder="٨ حروف على الأقل" autocomplete="new-password"></label>
      <button class="btn btn-primary btn-block" id="doJoin" type="button">إنشاء الحساب</button>
      <p class="hint center" style="margin-top:10px">عندك حساب؟ <a href="#/login">دخول</a></p>
    </div>
  </div>`;
  $('#doJoin').addEventListener('click', async () => {
    const v = id => ($(id).value || '').trim();
    const err = m => { $('#jerr').innerHTML = `<div class="err">${esc(m)}</div>`; window.scrollTo(0, 0); };
    const storeName = v('#storeName'), ownerName = v('#ownerName'), phone = v('#phone').replace(/\s/g, '');
    const walletNumber = v('#walletNumber').replace(/\s/g, ''), pass = v('#pass'), walletType = $('#walletType').value;
    if (!storeName || !ownerName) return err('اكتب اسم المتجر واسمك.');
    if (!/^01\d{9}$/.test(phone)) return err('رقم الواتساب لازم يكون ١١ رقم ويبدأ بـ ٠١.');
    if (!/^01\d{9}$/.test(walletNumber)) return err('رقم المحفظة لازم يكون ١١ رقم ويبدأ بـ ٠١.');
    if (pass.length < 8) return err('كلمة السر ٨ حروف على الأقل.');
    const sellers = db.sellers();
    if (sellers.some(s => s.phone === phone)) return err('الرقم ده متسجل قبل كده. جرب تدخل من صفحة الدخول.');
    const salt = uid();
    const seller = { id: uid(), storeName, ownerName, phone, walletType, walletNumber, salt, hash: await sha256(salt + '|' + pass), createdAt: Date.now() };
    sellers.push(seller); db.putSellers(sellers);
    db.putSession({ sellerId: seller.id });
    toast('متجرك اتفتح');
    go('#/dashboard');
  });
}

function viewLogin(app) {
  app.innerHTML = `
  <div style="max-width:460px;margin:18px auto">
    <h1>دخول البائع</h1>
    <div class="card" style="margin-top:14px">
      <div id="lerr"></div>
      <label class="field"><span>رقم الواتساب</span><input class="input" id="phone" inputmode="tel" placeholder="01xxxxxxxxx" dir="ltr"></label>
      <label class="field"><span>كلمة السر</span><input class="input" id="pass" type="password" autocomplete="current-password"></label>
      <button class="btn btn-primary btn-block" id="doLogin" type="button">دخول</button>
      <div class="divider"></div>
      <button class="btn btn-block" id="demoLogin" type="button">دخول بالحساب التجريبي</button>
      <p class="hint center" style="margin-top:10px">مفيش حساب؟ <a href="#/join">افتح متجرك</a></p>
    </div>
  </div>`;
  $('#doLogin').addEventListener('click', async () => {
    const phone = ($('#phone').value || '').trim().replace(/\s/g, '');
    const pass = $('#pass').value || '';
    const s = db.sellers().find(x => x.phone === phone);
    if (!s) return $('#lerr').innerHTML = '<div class="err">مفيش حساب بالرقم ده.</div>';
    if (await sha256(s.salt + '|' + pass) !== s.hash) return $('#lerr').innerHTML = '<div class="err">كلمة السر غلط.</div>';
    db.putSession({ sellerId: s.id }); go('#/dashboard');
  });
  $('#demoLogin').addEventListener('click', async () => { await seedDemo(); db.putSession({ sellerId: 'demo-seller' }); go('#/dashboard'); });
}

/* ============ 6) بيانات تجريبية ============ */
async function seedDemo() {
  const sellers = db.sellers();
  if (!sellers.some(s => s.id === 'demo-seller')) {
    const salt = 'demosalt';
    sellers.push({ id: 'demo-seller', storeName: 'متجر التجربة', ownerName: 'حساب تجريبي', phone: '01000000000', walletType: 'فودافون كاش', walletNumber: '01000000000', salt, hash: await sha256(salt + '|demo1234'), createdAt: Date.now() });
    db.putSellers(sellers);
  }
  const products = db.products();
  if (!products.some(p => p.id === 'demo-product')) {
    products.push({
      id: 'demo-product', sellerId: 'demo-seller', title: 'نظام تكلفة الكافيه — ملف تجريبي',
      price: 399, desc: 'ملف إكسل بيحسب تكلفة كل صنف في المنيو، وهامش الربح، والكمية اللي المفروض تخلص قبل تاريخ معين. ده منتج تجريبي عشان تشوف الشكل.',
      fileName: 'نظام-تكلفة-الكافيه.txt', fileType: 'text/plain', fileSize: 0, createdAt: Date.now()
    });
    db.putProducts(products);
    const body = 'ده ملف تجريبي من منصة البائعين.\nلو شايف الملف ده، يعني الكود اشتغل والمحتوى اتفك صح.\n\nأي ملف ترفعه إنت هيظهر هنا بنفس الطريقة.';
    const blob = new Blob([body], { type: 'text/plain' });
    await filePut('file:demo-product', blob);
  }
  const codes = db.codes();
  if (!codes.some(c => c.productId === 'demo-product')) {
    for (let i = 0; i < 3; i++) {
      codes.push({ id: uid(), sellerId: 'demo-seller', productId: 'demo-product', code: newCode(), status: 'available', createdAt: Date.now() });
    }
    db.putCodes(codes);
  }
}
async function startDemo() { await seedDemo(); go('#/p/demo-product'); }

/* ============ 7) لوحة البائع ============ */
async function viewDashboard(app, sub) {
  const s = currentSeller();
  if (!s) { app.innerHTML = `<div class="card center"><h2>محتاج تدخل الأول</h2><a class="btn btn-primary" href="#/login">دخول</a></div>`; return; }
  const myProducts = db.products().filter(p => p.sellerId === s.id);
  const myCodes = db.codes().filter(c => c.sellerId === s.id);
  const myOrders = db.orders().filter(o => o.sellerId === s.id).sort((a, b) => b.createdAt - a.createdAt);
  const pending = myOrders.filter(o => o.status === 'pending');
  const tab = (href, label, active) => `<a href="${href}"${active ? ' class="active"' : ''}>${label}</a>`;

  const head = `
    <h1 style="margin-top:14px">${esc(s.storeName)}</h1>
    <p class="muted small">${esc(s.walletType)} · <span dir="ltr">${esc(s.walletNumber)}</span></p>
    <div class="tabs">
      ${tab('#/dashboard', 'نظرة عامة', !sub)}
      ${tab('#/dashboard/products', 'منتجاتي', sub === 'products' || sub === 'new')}
      ${tab('#/dashboard/orders', 'الطلبات' + (pending.length ? ` (${pending.length})` : ''), sub === 'orders')}
      ${tab('#/dashboard/codes', 'الأكواد', sub === 'codes')}
      ${tab('#/dashboard/settings', 'الإعدادات', sub === 'settings')}
    </div>`;

  if (!sub) {
    const approved = myOrders.filter(o => o.status === 'approved');
    const total = approved.reduce((a, o) => { const p = productById(o.productId); return a + (p ? Number(p.price) : 0); }, 0);
    app.innerHTML = head + `
      <div class="stats">
        <div class="stat"><b>${myProducts.length}</b><span>منتج</span></div>
        <div class="stat"><b>${myCodes.filter(c => c.status === 'available').length}</b><span>كود متاح</span></div>
        <div class="stat"><b>${pending.length}</b><span>طلب مستني مراجعة</span></div>
        <div class="stat"><b>${fmtMoney(total)}</b><span>اتحصّل على محفظتك</span></div>
      </div>
      <div class="card" style="margin-top:14px">
        <h3>ابدأ من هنا</h3>
        <p class="muted small">ضيف منتجك الأول، وخد الرابط وابعته لناسك.</p>
        <div class="actions">
          <a class="btn btn-primary btn-sm" href="#/dashboard/new">+ منتج جديد</a>
          ${myProducts[0] ? `<a class="btn btn-sm" href="#/p/${myProducts[0].id}">شوف صفحة منتج</a>` : ''}
        </div>
      </div>
      ${pending.length ? `<div class="card" style="margin-top:14px"><h3>طلبات مستنية</h3><p class="muted small">عندك ${pending.length} طلب محتاج موافقة.</p><a class="btn btn-sm btn-primary" href="#/dashboard/orders">راجعهم</a></div>` : ''}`;
    return;
  }

  if (sub === 'products') {
    app.innerHTML = head + `<div class="list" style="margin-top:6px">
      ${myProducts.length ? '' : '<div class="card center"><p class="muted">لسه مفيش منتجات.</p><a class="btn btn-primary btn-sm" href="#/dashboard/new">+ ضيف أول منتج</a></div>'}
      ${myProducts.map(p => {
        const available = myCodes.filter(c => c.productId === p.id && c.status === 'available').length;
        return `<div class="item">
          <div class="item-h"><div><h3>${esc(p.title)}</h3>
            <div class="meta">${fmtMoney(p.price)} · ${available} كود متاح · ${esc(fmtDate(p.createdAt))}</div></div>
            <span class="badge ok">منشور</span></div>
          <div class="actions">
            <a class="btn btn-sm" href="#/p/${p.id}">صفحة المنتج</a>
            <button class="btn btn-sm" type="button" data-copy="${esc(location.origin + location.pathname + '#/p/' + p.id)}">انسخ الرابط</button>
            <button class="btn btn-sm" type="button" data-gen="${p.id}">+ ١٠ أكواد</button>
          </div></div>`;
      }).join('')}
    </div>`;
    app.querySelectorAll('[data-copy]').forEach(b => b.addEventListener('click', () => copy(b.dataset.copy)));
    app.querySelectorAll('[data-gen]').forEach(b => b.addEventListener('click', () => { genCodes(b.dataset.gen, 10); toast('اتولدت ١٠ أكواد'); render(); }));
    return;
  }

  if (sub === 'new') {
    app.innerHTML = head + `
      <div class="card" style="margin-top:6px">
        <div id="perr"></div>
        <label class="field"><span>اسم المنتج</span><input class="input" id="title" placeholder="نظام تكلفة الكافيه"></label>
        <div class="row2">
          <label class="field"><span>السعر (جنيه)</span><input class="input" id="price" inputmode="numeric" placeholder="399"></label>
          <label class="field"><span>عدد الأكواد اللي تتولد</span><input class="input" id="ncodes" inputmode="numeric" value="10"></label>
        </div>
        <label class="field"><span>الوصف</span><textarea id="desc" placeholder="المشتري بياخد إيه بالظبط؟"></textarea></label>
        <label class="field"><span>الملف اللي المشتري بيستلمه</span><input class="input" id="file" type="file">
          <span class="hint">الحد في النسخة التجريبية ٥ م.ب. الملف بيتحفظ في المتصفح ده.</span></label>
        <label class="field"><span>صورة الغلاف (اختياري)</span><input class="input" id="cover" type="file" accept="image/*"></label>
        <button class="btn btn-primary btn-block" id="doCreate" type="button">انشر المنتج</button>
      </div>`;
    $('#doCreate').addEventListener('click', async () => {
      const err = m => { $('#perr').innerHTML = `<div class="err">${esc(m)}</div>`; };
      const title = ($('#title').value || '').trim();
      const price = Number(($('#price').value || '').trim());
      const desc = ($('#desc').value || '').trim();
      const file = $('#file').files[0];
      const cover = $('#cover').files[0];
      const n = Math.max(1, Math.min(50, Number($('#ncodes').value || 10)));
      if (!title) return err('اكتب اسم المنتج.');
      if (!price || price <= 0) return err('اكتب سعر صحيح.');
      if (!file) return err('اختار الملف اللي المشتري هيستلمه.');
      if (file.size > 5 * 1024 * 1024) return err('الملف أكبر من ٥ م.ب.');
      const id = uid();
      await filePut('file:' + id, file);
      if (cover) await filePut('cover:' + id, cover);
      const products = db.products();
      products.push({ id, sellerId: s.id, title, price, desc, fileName: file.name, fileType: file.type || 'application/octet-stream', fileSize: file.size, hasCover: !!cover, createdAt: Date.now() });
      db.putProducts(products);
      genCodes(id, n);
      toast('المنتج اتنشر');
      go('#/dashboard/products');
    });
    return;
  }

  if (sub === 'orders') {
    const rows = myOrders;
    app.innerHTML = head + `<div class="list" style="margin-top:6px">
      ${rows.length ? '' : '<div class="card center"><p class="muted">مفيش طلبات لسه. ابعت رابط منتجك لحد واول طلب هيوصل هنا.</p></div>'}
      ${rows.map(o => {
        const p = productById(o.productId);
        const badge = o.status === 'pending' ? '<span class="badge wait">مستني مراجعة</span>' : o.status === 'approved' ? '<span class="badge ok">تم</span>' : '<span class="badge no">مرفوض</span>';
        const code = o.codeId ? db.codes().find(c => c.id === o.codeId) : null;
        return `<div class="item">
          <div class="item-h"><div><h3>${esc(o.buyerName)} <span class="muted small">· <span dir="ltr">${esc(o.buyerPhone)}</span></span></h3>
            <div class="meta">${esc(p ? p.title : 'منتج محذوف')} · ${fmtMoney(p ? p.price : 0)} · ${esc(fmtDate(o.createdAt))}</div>
            <div class="meta">رقم العملية: <span dir="ltr">${esc(o.ref || '—')}</span>${o.shotKey ? ' · <a href="#" data-shot="' + esc(o.shotKey) + '">شوف صورة التحويل</a>' : ''}</div>
          </div>${badge}</div>
          ${code ? `<div class="actions"><span class="code">${esc(code.code)}</span>
             <button class="btn btn-sm" type="button" data-copy="${esc(code.code)}">انسخ</button>
             <a class="btn btn-sm btn-primary" href="${esc(waLink(o.buyerPhone, 'أهلاً ' + o.buyerName + '، تم تأكيد تحويلك. كود التفعيل بتاعك: ' + code.code + ' — افتح صفحة المنتج واضغط «عندي كود».'))}" target="_blank" rel="noopener">ابعته على واتساب</a></div>` : ''}
          ${o.status === 'pending' ? `<div class="actions">
             <button class="btn btn-sm btn-primary" type="button" data-approve="${o.id}">وافق وطلع كود</button>
             <button class="btn btn-sm btn-danger" type="button" data-reject="${o.id}">ارفض</button></div>` : ''}
        </div>`;
      }).join('')}
    </div>`;
    app.querySelectorAll('[data-copy]').forEach(b => b.addEventListener('click', () => copy(b.dataset.copy)));
    app.querySelectorAll('[data-approve]').forEach(b => b.addEventListener('click', () => { approveOrder(b.dataset.approve); render(); }));
    app.querySelectorAll('[data-reject]').forEach(b => b.addEventListener('click', () => { const os = db.orders().map(o => o.id === b.dataset.reject ? Object.assign({}, o, { status: 'rejected' }) : o); db.putOrders(os); toast('الطلب اترفض'); render(); }));
    app.querySelectorAll('[data-shot]').forEach(a => a.addEventListener('click', async e => {
      e.preventDefault();
      const blob = await fileGet(a.dataset.shot);
      if (!blob) return toast('الصورة مش موجودة على الجهاز ده');
      const url = URL.createObjectURL(blob); window.open(url, '_blank');
    }));
    return;
  }

  if (sub === 'settings') {
    app.innerHTML = head + `
      <div class="card" style="margin-top:6px">
        <h3>بيانات المتجر والمحفظة</h3>
        <div class="row2">
          <label class="field"><span>اسم المتجر</span><input class="input" id="sname" value="${esc(s.storeName)}"></label>
          <label class="field"><span>اسمك</span><input class="input" id="soname" value="${esc(s.ownerName)}"></label>
        </div>
        <div class="row2">
          <label class="field"><span>نوع المحفظة</span><select id="swtype">${['فودافون كاش', 'إنستاباي', 'محفظة بنكية'].map(t => `<option${t === s.walletType ? ' selected' : ''}>${esc(t)}</option>`).join('')}</select></label>
          <label class="field"><span>رقم المحفظة اللي بتستلم عليها</span><input class="input" id="swnum" value="${esc(s.walletNumber)}" dir="ltr"></label>
        </div>
        <button class="btn btn-primary btn-block" id="saveSettings" type="button">حفظ البيانات</button>
      </div>
      <div class="card" style="margin-top:12px">
        <h3>تغيير كلمة السر</h3>
        <div class="row2">
          <label class="field"><span>كلمة السر الحالية</span><input class="input" id="oldpass" type="password"></label>
          <label class="field"><span>الجديدة</span><input class="input" id="newpass" type="password"></label>
        </div>
        <button class="btn btn-block" id="savePass" type="button">تغيير كلمة السر</button>
        <p class="hint">مفيش استعادة بكلمة السر في النسخة دي، فخليها في مكان تعرفه.</p>
      </div>`;
    $('#saveSettings').addEventListener('click', () => {
      const name = ($('#sname').value || '').trim(), oname = ($('#soname').value || '').trim();
      const wnum = ($('#swnum').value || '').trim().replace(/\s/g, '');
      if (!name || !oname) return toast('اسم المتجر واسمك مطلوبين');
      if (!/^01\d{9}$/.test(wnum)) return toast('رقم المحفظة لازم ١١ رقم ويبدأ بـ ٠١');
      const list = db.sellers();
      const me = list.find(x => x.id === s.id);
      me.storeName = name; me.ownerName = oname; me.walletType = $('#swtype').value; me.walletNumber = wnum;
      db.putSellers(list); toast('اتحفظ'); render();
    });
    $('#savePass').addEventListener('click', async () => {
      const oldp = $('#oldpass').value || '', np = $('#newpass').value || '';
      if (await sha256(s.salt + '|' + oldp) !== s.hash) return toast('كلمة السر الحالية غلط');
      if (np.length < 8) return toast('الجديدة ٨ حروف على الأقل');
      const list = db.sellers();
      const me = list.find(x => x.id === s.id);
      me.hash = await sha256(me.salt + '|' + np);
      db.putSellers(list); toast('كلمة السر اتغيرت');
    });
    return;
  }

  if (sub === 'codes') {
    app.innerHTML = head + `
      <div class="card" style="margin-top:6px">
        <p class="muted small">كل كود بيتستخدم مرة واحدة. لو بعت كود لحد بالغلط، اعمله «ملغي».</p>
        <div class="actions">
          ${myProducts.map(p => `<button class="btn btn-sm" type="button" data-gen="${p.id}">+ ١٠ أكواد: ${esc(p.title)}</button>`).join('') || '<span class="muted small">ضيف منتج الأول.</span>'}
        </div>
      </div>
      <div class="list" style="margin-top:12px">
        ${myCodes.length ? '' : '<div class="card center"><p class="muted">مفيش أكواد.</p></div>'}
        ${myCodes.slice().reverse().map(c => {
          const p = productById(c.productId);
          const st = c.status === 'available' ? '<span class="badge ok">متاح</span>' : c.status === 'used' ? '<span class="badge">مستخدم</span>' : c.status === 'assigned' ? '<span class="badge wait">متبعت</span>' : '<span class="badge no">ملغي</span>';
          const canRevoke = c.status === 'available' || c.status === 'assigned';
          return `<div class="item"><div class="item-h"><div><span class="code">${esc(c.code)}</span>
            <div class="meta">${esc(p ? p.title : '—')}${c.buyerName ? ' · ' + esc(c.buyerName) : ''}</div></div>${st}</div>
            ${canRevoke ? `<div class="actions"><button class="btn btn-sm btn-danger" type="button" data-revoke="${c.id}">ألغيه</button></div>` : ''}</div>`;
        }).join('')}
      </div>`;
    app.querySelectorAll('[data-gen]').forEach(b => b.addEventListener('click', () => { genCodes(b.dataset.gen, 10); toast('اتولدت ١٠ أكواد'); render(); }));
    app.querySelectorAll('[data-revoke]').forEach(b => b.addEventListener('click', () => {
      const list = db.codes();
      const target = list.find(x => x.id === b.dataset.revoke);
      if (!target) return;
      target.status = 'revoked';
      db.putCodes(list); toast('الكود اتلغى'); render();
    }));
    return;
  }
  go('#/dashboard');
}

function genCodes(productId, n) {
  const p = productById(productId); if (!p) return;
  const codes = db.codes();
  for (let i = 0; i < n; i++) codes.push({ id: uid(), sellerId: p.sellerId, productId, code: newCode(), status: 'available', createdAt: Date.now() });
  db.putCodes(codes);
}
function approveOrder(orderId) {
  const orders = db.orders();
  const o = orders.find(x => x.id === orderId); if (!o || o.status !== 'pending') return;
  const codes = db.codes();
  let c = codes.find(x => x.productId === o.productId && x.status === 'available');
  if (!c) { genCodes(o.productId, 1); c = db.codes().find(x => x.productId === o.productId && x.status === 'available'); }
  const list = db.codes();
  const target = list.find(x => x.id === c.id);
  target.status = 'assigned'; target.orderId = o.id; target.buyerName = o.buyerName; target.buyerPhone = o.buyerPhone; target.assignedAt = Date.now();
  db.putCodes(list);
  o.status = 'approved'; o.codeId = target.id;
  db.putOrders(orders);
  toast('اتوافق — الكود جاهز');
}

/* ============ 8) صفحة المنتج ============ */
async function viewProduct(app, id) {
  const p = productById(id);
  if (!p) { app.innerHTML = `<div class="card center" style="margin-top:18px"><h2>المنتج مش موجود</h2><p class="muted">يمكن الرابط قديم أو المنتج اتشال.</p><a class="btn btn-primary" href="#/">الرئيسية</a></div>`; return; }
  const s = sellerById(p.sellerId);
  const cover = p.hasCover ? await fileGet('cover:' + p.id) : null;
  const coverUrl = cover ? URL.createObjectURL(cover) : null;
  const buyerHas = db.licenses().some(l => l.productId === p.id);
  app.innerHTML = `
  <div style="max-width:720px;margin:16px auto">
    ${coverUrl ? `<img class="cover" src="${coverUrl}" alt="غلاف ${esc(p.title)}">` : ''}
    <div style="margin-top:14px">
      <span class="badge">${esc(s ? s.storeName : 'متجر')}</span>
      <h1 style="margin-top:8px">${esc(p.title)}</h1>
      <p class="muted">${esc(p.desc || '')}</p>
      <div style="display:flex;align-items:center;gap:12px;flex-wrap:wrap;margin:14px 0">
        <div style="font-size:1.6rem;font-weight:900">${fmtMoney(p.price)}</div>
        <div class="fileline">📄 ${esc(p.fileName)}${p.fileSize ? ' · ' + esc(fmtSize(p.fileSize)) : ''}</div>
      </div>
      <div class="cta">
        <button class="btn btn-primary" id="showBuy" type="button">اشتري المنتج</button>
        <a class="btn" href="#/unlock?p=${p.id}">عندي كود تفعيل</a>
        ${buyerHas ? `<a class="btn btn-ghost" href="#/library">افتح من مكتبتي</a>` : ''}
      </div>
    </div>
    <div id="buyPanel"></div>
    <div class="card" style="margin-top:18px">
      <h3>بيحصل إيه بعد ما تحوّل؟</h3>
      <p class="muted small">البائع بيراجع التحويل، وبعدها بيبعتلك كود على واتساب. تحط الكود في «عندي كود» والمحتوى يفتح في مكتبتك باسمك. الفلوس بتروح على محفظة البائع مباشرة، والمنصة مش بتستلم أي مبلغ.</p>
    </div>
  </div>`;
  $('#showBuy').addEventListener('click', () => {
    const panel = $('#buyPanel');
    if (panel.innerHTML) { panel.innerHTML = ''; return; }
    panel.innerHTML = `
      <div class="panel">
        <h3>خطوات الشراء</h3>
        <p class="muted small">حوّل <b>${fmtMoney(p.price)}</b> على المحفظة دي، وبعدها ابعت بيانات التحويل تحت.</p>
        <div class="wallet">
          <div class="small muted">${esc(s ? s.walletType : 'محفظة')} · ${esc(s ? s.storeName : '')}</div>
          <div class="num">${esc(s ? s.walletNumber : '—')}</div>
          ${s ? `<div class="actions"><button class="btn btn-sm" type="button" id="copyWallet">انسخ الرقم</button>
          <a class="btn btn-sm" href="${esc(waLink(s.phone, 'بخصوص ' + p.title))}" target="_blank" rel="noopener">كلم البائع</a></div>` : ''}
        </div>
        <div id="oerr"></div>
        <div class="row2">
          <label class="field"><span>اسمك</span><input class="input" id="bname" placeholder="الاسم اللي هيطلع على الترخيص"></label>
          <label class="field"><span>رقم واتساب</span><input class="input" id="bphone" inputmode="tel" placeholder="01xxxxxxxxx" dir="ltr"></label>
        </div>
        <label class="field"><span>رقم عملية التحويل</span><input class="input" id="bref" placeholder="رقم العملية من رسالة المحفظة" dir="ltr"></label>
        <label class="field"><span>صورة التحويل (سكرين)</span><input class="input" id="bshot" type="file" accept="image/*"></label>
        <button class="btn btn-primary btn-block" id="doOrder" type="button">ابعت الطلب للبائع</button>
        <p class="hint">مفيش أي بيانات كارت هنا. بس اسم، رقم، ورقم عملية تحويل على محفظة البائع.</p>
      </div>`;
    const cw = $('#copyWallet');
    if (cw) cw.addEventListener('click', () => copy(s.walletNumber));
    $('#doOrder').addEventListener('click', async () => {
      const name = ($('#bname').value || '').trim();
      const phone = ($('#bphone').value || '').trim().replace(/\s/g, '');
      const ref = ($('#bref').value || '').trim();
      const shot = $('#bshot').files[0];
      const err = m => { $('#oerr').innerHTML = `<div class="err">${esc(m)}</div>`; };
      if (!name) return err('اكتب اسمك.');
      if (!/^01\d{9}$/.test(phone)) return err('رقم واتساب لازم ١١ رقم ويبدأ بـ ٠١.');
      if (!ref) return err('اكتب رقم عملية التحويل.');
      const oid = uid();
      if (shot) await filePut('shot:' + oid, shot);
      const orders = db.orders();
      orders.push({ id: oid, sellerId: p.sellerId, productId: p.id, buyerName: name, buyerPhone: phone, ref, shotKey: shot ? 'shot:' + oid : null, status: 'pending', createdAt: Date.now() });
      db.putOrders(orders);
      panel.innerHTML = `
        <div class="panel">
          <div class="okbox">تم استلام طلبك. رقم الطلب <b dir="ltr">#${esc(oid.slice(-5).toUpperCase())}</b></div>
          <p class="muted small">البائع هيراجع التحويل ويبعتلك كود التفعيل على واتساب. لو استعجلت، كلمه:</p>
          <a class="btn btn-primary" href="${esc(waLink(s.phone, 'طلبت ' + p.title + '، رقم الطلب #' + oid.slice(-5).toUpperCase()))}" target="_blank" rel="noopener">كلم البائع على واتساب</a>
          <div class="divider"></div>
          <p class="muted small">وصلّك الكود؟ <a href="#/unlock?p=${p.id}">افتح محتواك بالكود</a></p>
        </div>`;
    });
  });
}

/* ============ 9) فتح الكود + المكتبة ============ */
function viewUnlock(app, productId) {
  app.innerHTML = `
  <div style="max-width:460px;margin:18px auto">
    <h1>عندي كود</h1>
    <p class="muted">حط كود التفعيل اللي وصلك من البائع.</p>
    <div class="card" style="margin-top:14px">
      <div id="uerr"></div>
      <label class="field"><span>كود التفعيل</span><input class="input" id="code" placeholder="XXXX-XXXX" dir="ltr" style="letter-spacing:.16em;font-family:ui-monospace,monospace;text-align:center;font-size:1.15rem"></label>
      <label class="field"><span>اسمك (لو أول مرة)</span><input class="input" id="uname" placeholder="الاسم اللي هيطلع على الترخيص"></label>
      <button class="btn btn-primary btn-block" id="doUnlock" type="button">افتح المحتوى</button>
    </div>
    <p class="hint center" style="margin-top:12px">الكود بيشتغل مرة واحدة، وبيتربط بالمحتوى في مكتبتك على الجهاز ده.</p>
  </div>`;
  $('#doUnlock').addEventListener('click', async () => {
    const raw = $('#code').value || '';
    const name = ($('#uname').value || '').trim();
    const key = normCode(raw);
    const err = m => { $('#uerr').innerHTML = `<div class="err">${esc(m)}</div>`; };
    if (key.length < 6) return err('الكود ناقص.');
    const codes = db.codes();
    const c = codes.find(x => normCode(x.code) === key);
    if (!c) return err('الكود مش موجود. راجع الحروف، أو كلم البائع.');
    if (c.status === 'revoked') return err('الكود ده ملغي.');
    if (c.status === 'used') {
      const lic = db.licenses().find(l => l.codeId === c.id);
      if (lic) { go('#/library'); return; }
      return err('الكود ده اتستخدم قبل كده.');
    }
    if (!name && !c.buyerName) return err('اكتب اسمك عشان يطلع على الترخيص.');
    const p = productById(c.productId);
    if (!p) return err('المنتج مش موجود.');
    c.status = 'used'; c.usedAt = Date.now();
    db.putCodes(codes);
    const licenses = db.licenses();
    licenses.push({ id: uid(), codeId: c.id, productId: p.id, sellerId: p.sellerId, buyerName: name || c.buyerName || 'مشتري', buyerPhone: c.buyerPhone || '', createdAt: Date.now() });
    db.putLicenses(licenses);
    toast('اتفتح — أهلاً بيك في مكتبتك');
    go('#/library');
  });
}

async function viewLibrary(app) {
  const lics = db.licenses().slice().sort((a, b) => b.createdAt - a.createdAt);
  app.innerHTML = `
  <h1 style="margin-top:16px">مكتبتي</h1>
  <p class="muted small">المحتوى اللي فتحته بالأكواد على الجهاز ده.</p>
  ${lics.length ? '' : `<div class="card center" style="margin-top:14px"><p class="muted">لسه مفيش محتوى مفتوح.</p><a class="btn btn-primary btn-sm" href="#/unlock">عندي كود</a></div>`}
  <div class="list" style="margin-top:14px" id="liclist"></div>`;
  const list = $('#liclist');
  for (const l of lics) {
    const p = productById(l.productId);
    const s = sellerById(l.sellerId);
    const blob = await fileGet('file:' + l.productId);
    const card = document.createElement('div');
    card.className = 'lic';
    const isImg = blob && /^image\//.test(blob.type);
    let preview = '';
    if (blob && isImg) {
      const url = URL.createObjectURL(blob);
      preview = `<div class="wm" data-wm="${esc(l.buyerName + ' · #' + l.id.slice(-5).toUpperCase())}"><img src="${url}" alt="${esc(p ? p.title : '')}"></div>`;
    } else if (blob && /^text\//.test(blob.type)) {
      const txt = (await blob.text()).slice(0, 1200);
      preview = `<div class="wm" data-wm="${esc(l.buyerName + ' · #' + l.id.slice(-5).toUpperCase())}"><pre style="white-space:pre-wrap;font-size:.85rem;background:var(--sand);padding:12px;border-radius:12px;margin:0">${esc(txt)}</pre></div>`;
    }
    card.innerHTML = `<div class="lic-body">
      <div class="item-h"><div><h3>${esc(p ? p.title : 'منتج')}</h3>
        <div class="meta">${esc(s ? s.storeName : '')} · اتفتح ${esc(fmtDate(l.createdAt))}</div></div>
        <span class="badge ok">مرخّص</span></div>
      <div class="fileline" style="margin-top:10px">👤 الترخيص باسم <b>${esc(l.buyerName)}</b> · رقم الترخيص <span dir="ltr">#${esc(l.id.slice(-5).toUpperCase())}</span></div>
      ${preview}
      <div class="actions">
        <button class="btn btn-sm btn-primary" type="button" data-dl="${l.productId}">نزّل الملف</button>
        <a class="btn btn-sm" href="#/p/${l.productId}">صفحة المنتج</a>
      </div>
      <p class="hint">العلامة المائية بتظهر على المعاينة. ختم الملف نفسه باسم المشتري محتاج سيرفر — مرحلة تانية.</p>
    </div>`;
    list.appendChild(card);
    const dl = card.querySelector('[data-dl]');
    dl.addEventListener('click', async () => {
      const b = await fileGet('file:' + l.productId);
      if (!b) return toast('الملف مش موجود على الجهاز ده');
      const a = document.createElement('a');
      a.href = URL.createObjectURL(b);
      a.download = p ? p.fileName : 'file';
      document.body.appendChild(a); a.click(); a.remove();
      toast('بدأ التنزيل');
    });
  }
}

/* ============ 10) إقلاع ============ */
window.addEventListener('hashchange', render);
window.addEventListener('DOMContentLoaded', () => {
  document.title = BRAND + ' — نسخة تجريبية';
  const footBrand = document.querySelector('.foot strong');
  if (footBrand) footBrand.textContent = BRAND;
  if (!storageOK()) $('#demobar').textContent = 'تحذير: المتصفح مش بيسمح بالتخزين — البيانات هتضيع لما تقفل الصفحة';
  render();
});
render();

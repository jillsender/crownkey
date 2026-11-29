/* Crownkey — app core: state, money maths, layout, sign-in, page router */
(function () {
  const S = { user: null, me: null, set: {}, d: {}, lastLoad: 0 };
  const DATA = ['settings', 'profiles', 'customers', 'suppliers', 'items', 'jobs', 'job_items', 'stock_lots', 'payments', 'purchases', 'credit_notes', 'credit_note_items', 'activity', 'counters'];
  const $ = (sel, root) => (root || document).querySelector(sel);
  const $$ = (sel, root) => Array.from((root || document).querySelectorAll(sel));
  const esc = U.esc;

  // ---------------- data ----------------
  async function refresh() {
    const res = await Promise.all(DATA.map((t) => DB.list(t).catch((e) => { if (t === 'counters' || t === 'activity') return []; throw e; })));
    DATA.forEach((t, i) => (S.d[t] = res[i] || []));
    S.set = S.d.settings[0] || {};
    S.me = S.d.profiles.find((p) => p.id === (S.user && S.user.id)) || S.me;
    S.lastLoad = Date.now();
    applyTheme(S.set);
  }
  const isAdmin = () => !!(S.me && S.me.role === 'admin');
  const byId = (t, id) => (S.d[t] || []).find((x) => x.id === id);
  const custName = (id) => (byId('customers', id) || {}).name || '—';
  const supName = (id) => (byId('suppliers', id) || {}).name || '';

  // ---------------- money maths ----------------
  const C = {};
  C.items = (jobId) => S.d.job_items.filter((i) => i.job_id === jobId).sort((a, b) => (a.line_no || 0) - (b.line_no || 0));
  C.rate = (job) => U.num(job.gst_rate ?? S.set.gst_rate ?? 0);
  // invoice & delivery note use the qty actually delivered; the quotation uses the qty asked for
  C.dqty = (i) => (i.deliver_qty === null || i.deliver_qty === undefined || i.deliver_qty === '' ? U.num(i.qty) : U.num(i.deliver_qty));
  C.line = (i, inv) => U.r2((inv ? C.dqty(i) : U.num(i.qty)) * U.num(i.price));
  C.totals = (job, invoice) => {
    const its = C.items(job.id).filter((i) => !invoice || i.awarded !== false);
    const sub = U.r2(its.reduce((s, i) => s + C.line(i, invoice), 0));
    const cost = U.r2(its.reduce((s, i) => s + (invoice ? C.dqty(i) : U.num(i.qty)) * U.num(i.cost), 0));
    const gst = U.r2(sub * C.rate(job) / 100);
    return { sub, gst, total: U.r2(sub + gst), cost, profit: U.r2(sub - cost), margin: sub ? (sub - cost) / sub : NaN, count: its.length };
  };
  C.cns = (jobId) => S.d.credit_notes.filter((c) => c.job_id === jobId);
  C.cnItems = (cnId) => S.d.credit_note_items.filter((i) => i.cn_id === cnId);
  C.cnTotals = (cn) => {
    const job = byId('jobs', cn.job_id) || {};
    const its = C.cnItems(cn.id);
    const sub = U.r2(its.reduce((s, i) => s + U.r2(U.num(i.qty) * U.num(i.price)), 0));
    const gst = U.r2(sub * C.rate(job) / 100);
    const cost = U.r2(its.reduce((s, i) => s + U.num(i.qty) * U.num(i.cost), 0));
    return { sub, gst, total: U.r2(sub + gst), cost };
  };
  C.credits = (job) => U.r2(C.cns(job.id).reduce((s, cn) => s + C.cnTotals(cn).total, 0));
  C.paid = (job) => U.r2(S.d.payments.filter((p) => p.job_id === job.id).reduce((s, p) => s + U.num(p.amount), 0));
  C.invTotal = (job) => (job.invoice_no ? C.totals(job, true).total : 0);
  C.balance = (job) => (job.invoice_no ? U.r2(C.invTotal(job) - C.credits(job) - C.paid(job)) : 0);
  C.returnedQty = (jobItemId) => S.d.credit_note_items.filter((i) => i.job_item_id === jobItemId).reduce((s, i) => s + U.num(i.qty), 0);
  C.status = (job) => {
    const t = U.today();
    if (job.lost) return { key: 'closed', cls: 'lost', label: 'Lost / cancelled' };
    if (job.invoice_no) {
      const tot = C.invTotal(job); const cr = C.credits(job); const bal = C.balance(job); const pd = C.paid(job);
      if (cr > 0 && cr >= tot - 0.005) return { key: 'closed', cls: 'returned', label: 'Returned' };
      if (bal <= 0.005) return { key: 'closed', cls: 'paid', label: 'Paid' };
      if (job.due_date && t > job.due_date) { const n = U.daysBetween(job.due_date, t); return { key: 'unpaid', cls: 'overdue', label: n + (n === 1 ? ' day late' : ' days late'), overdue: true }; }
      const left = job.due_date ? U.daysBetween(t, job.due_date) : null;
      return { key: 'unpaid', cls: 'due', label: (pd > 0 ? 'Part paid · ' : '') + (left === null ? 'Waiting payment' : left === 0 ? 'Due today' : 'Due in ' + left + (left === 1 ? ' day' : ' days')) };
    }
    if (job.po_no) return { key: 'po', cls: 'po', label: 'PO received' };
    if (job.quote_sent) {
      const exp = U.addDays(job.quote_date, job.valid_days ?? S.set.quote_valid_days);
      if (exp && t > exp) return { key: 'closed', cls: 'lost', label: 'Quote expired' };
      return { key: 'quoted', cls: 'quoted', label: 'Quoted' };
    }
    if (job.quote_no) return { key: 'rfq', cls: '', label: 'Draft quote' };
    return { key: 'rfq', cls: '', label: 'New RFQ' };
  };
  C.chip = (job) => { const s = C.status(job); return `<span class="chip ${s.cls}">${esc(s.label)}</span>`; };
  C.title = (job) => job.quote_no || job.rfq_no || 'Untitled RFQ';
  C.lotMatch = (desc) => {
    const k = String(desc || '').trim().toLowerCase(); if (!k) return null;
    return S.d.stock_lots.filter((l) => U.num(l.qty) > 0 && String(l.description || '').trim().toLowerCase() === k)[0] || null;
  };
  C.lotFor = (it) => {
    if (it.item_id) { const l = S.d.stock_lots.find((x) => x.item_id === it.item_id && U.num(x.qty) > 0); if (l) return l; }
    return C.lotMatch(it.description);
  };
  C.stockOf = (itemId) => U.r2(S.d.stock_lots.filter((l) => l.item_id === itemId).reduce((s, l) => s + U.num(l.qty), 0));
  C.itemCode = (id) => (S.d.items.find((x) => x.id === id) || {}).code || '';

  // ---------------- theme (logo & colours) ----------------
  function applyTheme(st) {
    if (!st) return;
    const r = document.documentElement.style;
    const p = st.color_primary || '#1F3864', a = st.color_accent || '#C9A227', s = st.color_sidebar || '#16294A';
    r.setProperty('--primary', p); r.setProperty('--accent', a); r.setProperty('--sidebar', s);
    r.setProperty('--on-primary', U.textOn(p)); r.setProperty('--on-accent', U.textOn(a)); r.setProperty('--on-sidebar', U.textOn(s));
    const meta = $('meta[name=theme-color]'); if (meta) meta.setAttribute('content', s);
    if (st.company_name) document.title = st.company_name;
  }
  const logoHTML = (size) => (S.set.logo ? `<img src="${esc(S.set.logo)}" alt="${esc(S.set.company_name || 'Logo')}">` : U.crown(size || 34));

  // ---------------- toast ----------------
  function toast(msg, err) {
    const box = $('#toast'); const t = document.createElement('div');
    t.className = 'toast' + (err ? ' err' : ''); t.setAttribute('role', err ? 'alert' : 'status'); t.textContent = msg;
    box.appendChild(t); setTimeout(() => t.remove(), err ? 6000 : 3000);
  }
  async function log(text) {
    try { await DB.insert('activity', { id: U.uuid(), user_name: (S.me && S.me.full_name) || 'Someone', text }); } catch (e) { /* not important */ }
  }

  // ---------------- layout ----------------
  const NAV = [
    ['Overview', [['dashboard', 'Dashboard', '#/']]],
    ['Sales', [['rfqs', 'RFQs & quotations', '#/rfqs'], ['plus', 'New RFQ', '#/new'], ['returns', 'Returns & credit notes', '#/returns'], ['contacts', 'Customers & suppliers', '#/contacts']]],
    ['Buying & stock', [['purchases', 'Purchases', '#/purchases', true], ['list', 'Item list', '#/items'], ['stock', 'Stock', '#/stock']]],
    ['Money', [['payments', 'Payments due', '#/payments'], ['finance', 'Finance', '#/finance', true]]],
    ['Admin', [['users', 'Users', '#/users', true], ['settings', 'Settings', '#/settings', true]]],
  ];
  function shell() {
    const cur = '#' + (location.hash.replace(/^#/, '').split('?')[0] || '/');
    const on = (href) => (href === '#/' ? cur === '#/' : cur.startsWith(href) || (href === '#/rfqs' && (cur.startsWith('#/job') || cur.startsWith('#/print/quote'))));
    const groups = NAV.map(([label, items]) => {
      const vis = items.filter((i) => !i[3] || isAdmin()); if (!vis.length) return '';
      return `<div class="navgroup"><div class="navlabel">${esc(label)}</div>${vis.map(([ic, l, h]) => `<a class="navlink${on(h) ? ' on' : ''}" href="${h}"${on(h) ? ' aria-current="page"' : ''}>${U.icon(ic)}${esc(l)}</a>`).join('')}</div>`;
    }).join('');
    const name = (S.me && S.me.full_name) || (S.user && S.user.email) || '';
    const bn = (ic, l, h) => `<a href="${h}" class="${on(h) ? 'on' : ''}">${U.icon(ic, 22)}${l}</a>`;
    return `
    <div class="app">
      <nav class="sidebar" id="sidebar" aria-label="Main menu">
        <a class="brand" href="#/">${logoHTML(34)}<span><div class="name">${esc(S.set.company_name || 'Crownkey')}</div>${S.set.logo ? '' : '<div class="sub">TRADING</div>'}</span></a>
        ${groups}
        <div class="me"><span class="avatar">${esc(U.initials(name))}</span><a class="who" href="#/account" style="text-decoration:none"><b>${esc(name)}</b><span>${isAdmin() ? 'Admin' : 'Staff'} · My account</span></a>
        <a href="#" data-act="signout" aria-label="Sign out" class="iconbtn" style="color:var(--on-sidebar)">${U.icon('logout')}</a></div>
      </nav>
      <div class="scrim" id="scrim" data-act="closemenu"></div>
      <div class="app-col">
        <div class="topbar"><button class="iconbtn" style="color:var(--on-sidebar)" data-act="openmenu" aria-label="Open menu">${U.icon('menu', 22)}</button>
          <a class="brand" href="#/">${S.set.logo ? logoHTML(26) : U.crown(26)}<span class="name" style="font-size:17px">${esc(S.set.company_name || 'Crownkey')}</span></a></div>
        <main class="main" id="main" tabindex="-1"></main>
      </div>
      <nav class="bottomnav" aria-label="Quick menu">
        ${bn('home', 'Home', '#/')}${bn('rfqs', 'RFQs', '#/rfqs')}${bn('plus', 'New RFQ', '#/new')}${bn('payments', 'Payments', '#/payments')}
        <button data-act="openmenu">${U.icon('menu', 22)}More</button>
      </nav>
    </div>`;
  }

  // ---------------- router ----------------
  async function route() {
    if (!S.user) return;
    if (!S.me || !S.me.active) return renderPending();
    const h = location.hash || '#/';
    if (/access_token|error_description/.test(h)) { history.replaceState(null, '', location.pathname + '#/'); }
    const [path, qs] = (location.hash || '#/').split('?');
    const q = Object.fromEntries(new URLSearchParams(qs || ''));
    const P = window.PAGES;
    const table = [
      [/^#?\/?$/, P.dashboard], [/^#\/rfqs$/, P.rfqs], [/^#\/new$/, P.newRfq],
      [/^#\/job\/([\w-]+)\/po$/, P.po], [/^#\/job\/([\w-]+)$/, P.job],
      [/^#\/print\/(quote|invoice|dn|cn)\/([\w-]+)$/, P.print],
      [/^#\/returns\/new\/([\w-]+)$/, P.newReturn], [/^#\/returns$/, P.returns],
      [/^#\/stock$/, P.stock], [/^#\/items$/, P.items], [/^#\/purchases$/, P.purchases, true], [/^#\/payments$/, P.payments],
      [/^#\/finance$/, P.finance, true], [/^#\/contacts$/, P.contacts], [/^#\/users$/, P.users, true],
      [/^#\/settings$/, P.settings, true], [/^#\/account$/, P.account],
    ];
    let hit = null, m = null;
    for (const r of table) { m = path.match(r[0]); if (m) { hit = r; break; } }
    const paint = (html) => { document.body.innerHTML = shell() + '<div id="toast"></div>'; const mm = $('#main'); mm.innerHTML = html; return mm; };
    if (!hit) { paint(`<div class="card empty">Page not found. <a href="#/">Go to the dashboard</a></div>`); return; }
    if (Date.now() - S.lastLoad > 1500) {
      paint('<div class="loading">Loading…</div>');
      try { await refresh(); } catch (e) { console.error(e); paint(`<div class="card"><h2>Could not load data</h2><p class="muted">${esc(e.message || e)}</p><p><button class="btn" data-act="reload">Try again</button></p></div>`); return; }
    }
    if (!S.me || !S.me.active) return renderPending();
    if (hit[2] && !isAdmin()) { paint(`<div class="card empty">Only admins can open this page.</div>`); return; }
    try {
      const html = await hit[1](...m.slice(1), q);
      const main = paint((DB.demo ? `<div class="demo-banner">Demo mode — data is saved only in this browser. Follow the setup guide to connect your real database.</div>` : '') + html);
      if (window.PAGES._after) { const f = window.PAGES._after; window.PAGES._after = null; f(main); }
      if (!/^#\/print/.test(path)) document.title = S.set.company_name || 'Crownkey';
      window.scrollTo(0, 0);
    } catch (e) {
      console.error(e); window.PAGES._after = null;
      paint(`<div class="card"><h2>Something went wrong</h2><p class="muted">${esc(e.message || e)}</p><p><button class="btn" data-act="reload">Try again</button></p></div>`);
    }
  }
  const go = (hash) => { S.lastLoad = 0; if (location.hash === hash) route(); else location.hash = hash; };
  const rerender = () => { S.lastLoad = 0; route(); };

  // ---------------- actions (buttons with data-act) ----------------
  const ACT = {
    async signout(el, ev) { ev.preventDefault(); await DB.auth.signOut(); S.user = null; S.me = null; renderLogin(); },
    openmenu() { $('#sidebar').classList.add('open'); $('#scrim').classList.add('open'); },
    closemenu() { $('#sidebar').classList.remove('open'); $('#scrim').classList.remove('open'); },
    reload() { rerender(); },
    print() { window.print(); },
    back() { history.back(); },
  };
  document.addEventListener('click', async (ev) => {
    const el = ev.target.closest('[data-act]'); if (!el) return;
    const fn = ACT[el.dataset.act] || (window.PAGES && window.PAGES.act && window.PAGES.act[el.dataset.act]);
    if (!fn) return;
    if (el.tagName === 'A' && el.getAttribute('href') === '#') ev.preventDefault();
    if (el.dataset.busy) return;
    const isBtn = el.tagName === 'BUTTON';
    try { if (isBtn) { el.dataset.busy = '1'; el.disabled = true; } await fn(el, ev); }
    catch (e) { console.error(e); toast(e.message || String(e), true); }
    finally { if (isBtn && el.isConnected) { delete el.dataset.busy; el.disabled = false; } }
  });
  document.addEventListener('submit', async (ev) => {
    const f = ev.target.closest('form[data-form]'); if (!f) return; ev.preventDefault();
    const fn = (window.PAGES.forms || {})[f.dataset.form] || AUTHFORMS[f.dataset.form]; if (!fn) return;
    const btn = f.querySelector('[type=submit]'); if (btn) btn.disabled = true;
    try { await fn(f, Object.fromEntries(new FormData(f).entries())); }
    catch (e) { console.error(e); toast(e.message || String(e), true); }
    finally { if (btn && btn.isConnected) btn.disabled = false; }
  });
  window.addEventListener('hashchange', () => { if (S.user) route(); });

  // ---------------- sign-in screens ----------------
  let brand = null;
  async function loadBrand() { if (!brand) { brand = (await DB.branding()) || {}; applyTheme(brand); } return brand; }
  function authFrame(inner) {
    const b = brand || {};
    const logo = b.logo ? `<img src="${esc(b.logo)}" alt="" style="max-height:56px;max-width:220px;background:#fff;border-radius:8px;padding:4px">` : U.crown(44);
    document.body.innerHTML = `
    <div class="auth">
      <section class="hero">
        <div class="brand" style="padding:0">${logo}<span><div class="name" style="font-size:26px">${esc(b.company_name || 'Crownkey Pvt Ltd')}</div><div class="sub">${esc(b.tagline || '')}</div></span></div>
        <div style="display:flex;flex-direction:column;gap:14px"><h1>From RFQ to payment, in one place.</h1>
        <p>Paste the RFQ, send the quotation, turn the PO into an invoice and delivery note, and see who still owes you — on your phone or laptop.</p></div>
        <ol class="flow"><li>RFQ</li><li>Quotation</li><li>PO</li><li>Invoice + Delivery</li><li>Paid</li></ol>
      </section>
      <section class="formside">${inner}</section>
    </div><div id="toast"></div>`;
    const f = $('.auth input'); if (f) f.focus();
  }
  const demoNote = () => (DB.demo ? `<div class="note amber">Demo mode — no database connected yet. Type anything to try the app.</div>` : '');
  async function renderLogin(msg) {
    await loadBrand();
    authFrame(`<form data-form="login" novalidate>
      <div><h2 style="font-size:28px">Sign in</h2><p class="muted small" style="margin:6px 0 0">Use the email your account was made with.</p></div>
      ${demoNote()}${msg ? `<div class="note ${msg.cls || 'green'}">${esc(msg.text)}</div>` : ''}
      <label class="field">Email<input class="input" type="email" name="email" autocomplete="username" required></label>
      <label class="field">Password<span style="display:flex;gap:8px"><input class="input" type="password" name="password" autocomplete="current-password" required>
        <button type="button" class="btn sm" data-act="showpw" aria-label="Show password">Show</button></span></label>
      <div class="spread small"><a href="#" data-act="toforgot">Forgot password?</a><a href="#" data-act="tosignup">New here? Request access</a></div>
      <button class="btn primary block" type="submit">Sign in</button>
    </form>`);
  }
  function renderSignup() {
    authFrame(`<form data-form="signup">
      <div><h2 style="font-size:26px">Request access</h2><p class="muted small" style="margin:6px 0 0">An admin approves new accounts before they can be used. The very first account becomes the admin.</p></div>
      <label class="field">Your name<input class="input" name="full_name" required autocomplete="name"></label>
      <label class="field">Email<input class="input" type="email" name="email" required autocomplete="username"></label>
      <label class="field">Password (8 or more characters)<input class="input" type="password" name="password" minlength="8" required autocomplete="new-password"></label>
      <button class="btn primary block" type="submit">Create account</button>
      <a href="#" data-act="tologin" class="small">← Back to sign in</a>
    </form>`);
  }
  function renderForgot() {
    authFrame(`<form data-form="forgot">
      <div><h2 style="font-size:26px">Forgot your password?</h2><p class="muted small" style="margin:6px 0 0">Type your email. We'll send a link to choose a new password.</p></div>
      <label class="field">Email<input class="input" type="email" name="email" required></label>
      <button class="btn primary block" type="submit">Send reset link</button>
      <a href="#" data-act="tologin" class="small">← Back to sign in</a>
    </form>`);
  }
  function renderNewPassword() {
    authFrame(`<form data-form="newpw">
      <div><h2 style="font-size:26px">Set a new password</h2></div>
      <label class="field">New password (8 or more characters)<input class="input" type="password" name="p1" minlength="8" required autocomplete="new-password"></label>
      <label class="field">Type it again<input class="input" type="password" name="p2" minlength="8" required autocomplete="new-password"></label>
      <button class="btn gold block" type="submit">Save new password</button>
    </form>`);
  }
  async function renderPending() {
    await loadBrand();
    authFrame(`<div class="box">
      <h2 style="font-size:24px">Waiting for approval</h2>
      <p style="margin:0;line-height:1.5">Your account <b>${esc(S.user && S.user.email)}</b> is made. An admin needs to approve it in <b>Users</b> before you can start.</p>
      <button class="btn primary" data-act="checkagain">I've been approved — check again</button>
      <button class="btn" data-act="signout">Sign out</button>
    </div>`);
  }
  Object.assign(ACT, {
    tologin(el, ev) { ev.preventDefault(); renderLogin(); },
    tosignup(el, ev) { ev.preventDefault(); renderSignup(); },
    toforgot(el, ev) { ev.preventDefault(); renderForgot(); },
    showpw(el) { const i = el.parentElement.querySelector('input'); i.type = i.type === 'password' ? 'text' : 'password'; el.textContent = i.type === 'password' ? 'Show' : 'Hide'; },
    async checkagain() { await refresh(); if (S.me && S.me.active) route(); else toast('Not approved yet. Ask an admin to approve you in Users.'); },
  });
  const AUTHFORMS = {
    async login(f, v) {
      if (!DB.demo && (!v.email || !v.password)) throw new Error('Type your email and password.');
      await DB.auth.signIn(v.email.trim(), v.password); await afterSignIn();
    },
    async signup(f, v) {
      const r = await DB.auth.signUp(v.email.trim(), v.password, v.full_name.trim());
      if (r.needsConfirm) renderLogin({ text: 'Account made. Check your email and click the confirm link, then sign in here.' });
      else await afterSignIn();
    },
    async forgot(f, v) { await DB.auth.forgot(v.email.trim()); renderLogin({ text: 'If that email has an account, a reset link is on its way. Check inbox and spam.' }); },
    async newpw(f, v) {
      if (v.p1 !== v.p2) throw new Error('The two passwords are not the same.');
      await DB.auth.setPassword(v.p1); toast('Password changed.'); history.replaceState(null, '', location.pathname + '#/'); await afterSignIn();
    },
  };
  async function afterSignIn() {
    S.user = await DB.auth.session();
    if (!S.user) return renderLogin();
    await refresh();
    if (!S.me || !S.me.active) return renderPending();
    if (/access_token|type=|error/.test(location.hash)) history.replaceState(null, '', location.pathname + '#/');
    route();
  }

  // ---------------- start ----------------
  async function start() {
    DB.auth.onChange((event) => { if (event === 'PASSWORD_RECOVERY') renderNewPassword(); });
    if (DB.linkError) { history.replaceState(null, '', location.pathname); await loadBrand(); return renderLogin({ cls: 'red', text: 'That link has expired or was already used. Ask for a new one.' }); }
    S.user = await DB.auth.session();
    if (DB.recovery && S.user) { await loadBrand(); return renderNewPassword(); }
    if (!S.user) return renderLogin();
    try { await afterSignIn(); } catch (e) { console.error(e); renderLogin({ cls: 'red', text: 'Could not load data: ' + (e.message || e) }); }
  }

  window.CK = { S, C, $, $$, esc, refresh, isAdmin, byId, custName, supName, toast, log, go, rerender, applyTheme, logoHTML, ACT };
  document.addEventListener('DOMContentLoaded', start);
})();

/* Crownkey — data layer.
   Uses Supabase when config.js has the keys; otherwise a demo store in this browser. */
(function () {
  const cfg = window.CROWNKEY_CONFIG || {};
  const ORDER = { settings: 'id', counters: 'kind' };
  const TABLES = ['settings', 'profiles', 'customers', 'suppliers', 'items', 'jobs', 'job_items', 'stock_lots', 'payments', 'purchases', 'credit_notes', 'credit_note_items', 'activity', 'counters'];

  // =========================================================
  //  Supabase (real, shared between all users)
  // =========================================================
  function SupabaseDB() {
    const recovery = /type=recovery/.test(location.hash) || /type=recovery/.test(location.search);
    const linkError = (location.hash.match(/error_description=([^&]+)/) || [])[1];
    const sb = window.supabase.createClient(cfg.SUPABASE_URL.trim(), cfg.SUPABASE_KEY.trim(), {
      auth: { flowType: 'implicit', persistSession: true, autoRefreshToken: true, detectSessionInUrl: true },
    });
    const chk = ({ data, error }) => { if (error) throw new Error(error.message || String(error)); return data; };
    return {
      demo: false,
      recovery, linkError: linkError ? decodeURIComponent(linkError.replace(/\+/g, ' ')) : null,
      async list(table) {
        if (table === 'activity') {
          return chk(await sb.from('activity').select('*').order('created_at', { ascending: false }).limit(40));
        }
        let all = []; let from = 0;
        for (;;) {
          const res = await sb.from(table).select('*').order(ORDER[table] || 'created_at', { ascending: true }).range(from, from + 999);
          const rows = chk(res); all = all.concat(rows);
          if (rows.length < 1000) break; from += 1000;
        }
        return all;
      },
      async insert(table, rows) { chk(await sb.from(table).insert(Array.isArray(rows) ? rows : [rows])); },
      async update(table, id, patch) { chk(await sb.from(table).update(patch).eq('id', id)); },
      async remove(table, id) { chk(await sb.from(table).delete().eq('id', id)); },
      async rpc(name, args) { return chk(await sb.rpc(name, args || {})); },
      async branding() { try { const d = chk(await sb.rpc('get_branding')); return Array.isArray(d) ? d[0] : d; } catch (e) { return null; } },
      auth: {
        async session() { const { data } = await sb.auth.getSession(); return data.session ? data.session.user : null; },
        async signIn(email, password) { chk(await sb.auth.signInWithPassword({ email, password })); },
        async signUp(email, password, full_name) {
          const d = chk(await sb.auth.signUp({ email, password, options: { data: { full_name }, emailRedirectTo: location.origin + location.pathname } }));
          return { needsConfirm: !d.session };
        },
        async signOut() { await sb.auth.signOut(); },
        async forgot(email) { chk(await sb.auth.resetPasswordForEmail(email, { redirectTo: location.origin + location.pathname })); },
        async setPassword(password) { chk(await sb.auth.updateUser({ password })); },
        onChange(cb) { sb.auth.onAuthStateChange((event) => cb(event)); },
      },
    };
  }

  // =========================================================
  //  Demo store (localStorage) — same interface, one device only
  // =========================================================
  function LocalDB() {
    const KEY = 'crownkey-demo-v1';
    let mem = null;
    const blank = () => {
      const now = new Date().toISOString();
      const d = {}; TABLES.forEach((t) => (d[t] = []));
      d.settings = [{ id: 1, company_name: 'Crownkey Pvt Ltd', tagline: 'Your Trusted Supply Partner', address: '', phone: '', email: '', tin: '',
        bank_name: '', bank_account_name: 'Crownkey Pvt Ltd', bank_account_no: '', currency: 'MVR', currency_major: 'Rufiyaa', currency_minor: 'Laari',
        gst_rate: 8, quote_valid_days: 10, credit_days: 30, delivery_terms: '5–7 days from PO',
        quote_notes: 'Prices in MVR. Items may be ordered separately. Brands and specifications exactly as requested in the RFQ.',
        logo: null, color_primary: '#1F3864', color_accent: '#C9A227', color_sidebar: '#16294A' }];
      d.profiles = [{ id: 'demo-admin', email: 'demo@crownkey.local', full_name: 'Demo Admin', role: 'admin', active: true, created_at: now }];
      d.customers = [{ id: U.uuid(), name: 'HDC', contact: '', email: '', phone: '', address: '', tin: '', created_at: now }];
      d.suppliers = [
        { id: U.uuid(), name: 'Supplier A (hardware)', contact: '', phone: '', address: '', notes: '', created_at: now },
        { id: U.uuid(), name: 'Supplier B (tools)', contact: '', phone: '', address: '', notes: '', created_at: now },
      ];
      return d;
    };
    const load = () => { if (mem) return mem; try { mem = JSON.parse(localStorage.getItem(KEY)); } catch (e) { mem = null; } if (!mem) { mem = blank(); save(); } TABLES.forEach((t) => { if (!mem[t]) mem[t] = []; }); return mem; };
    const save = () => { try { localStorage.setItem(KEY, JSON.stringify(mem)); } catch (e) { /* storage full or blocked: keep in memory */ } };
    const tick = () => new Promise((r) => setTimeout(r, 0));
    let signedIn = (() => { try { return sessionStorage.getItem('ck-demo-in') === '1'; } catch (e) { return false; } })();
    return {
      demo: true, recovery: false, linkError: null,
      async list(table) {
        await tick(); const rows = JSON.parse(JSON.stringify(load()[table] || []));
        if (table === 'activity') return rows.sort((a, b) => (a.created_at < b.created_at ? 1 : -1)).slice(0, 40);
        return rows;
      },
      async insert(table, rows) {
        await tick(); const d = load(); const now = new Date().toISOString();
        (Array.isArray(rows) ? rows : [rows]).forEach((r) => d[table].push(Object.assign({ id: U.uuid(), created_at: now }, r)));
        save();
      },
      async update(table, id, patch) { await tick(); const d = load(); const r = d[table].find((x) => String(x.id) === String(id)); if (r) Object.assign(r, patch); save(); },
      async remove(table, id) {
        await tick(); const d = load();
        d[table] = d[table].filter((x) => String(x.id) !== String(id));
        if (table === 'jobs') { ['job_items', 'payments', 'credit_notes'].forEach((t) => (d[t] = d[t].filter((x) => x.job_id !== id))); }
        if (table === 'credit_notes') d.credit_note_items = d.credit_note_items.filter((x) => x.cn_id !== id);
        save();
      },
      async rpc(name, args) {
        await tick(); const d = load(); const y = new Date().getFullYear();
        const yy = args && args.p_kind === 'item' ? 0 : y;
        if (name === 'next_doc_no') {
          const prefix = { quote: 'QT', invoice: 'INV', cn: 'CN', item: 'CK' }[args.p_kind];
          let c = d.counters.find((x) => x.kind === args.p_kind && x.yr === yy);
          if (!c) { c = { kind: args.p_kind, yr: yy, last: 0 }; d.counters.push(c); }
          c.last += 1; save();
          if (args.p_kind === 'item') return prefix + '-' + String(c.last).padStart(5, '0');
          return prefix + '-' + y + '-' + String(c.last).padStart(4, '0');
        }
        if (name === 'set_doc_counter') {
          let c = d.counters.find((x) => x.kind === args.p_kind && x.yr === yy);
          if (!c) { c = { kind: args.p_kind, yr: yy, last: 0 }; d.counters.push(c); }
          c.last = Math.max(0, args.p_last); save(); return null;
        }
        throw new Error('Unknown function ' + name);
      },
      async branding() { return load().settings[0]; },
      resetDemo() { mem = blank(); save(); },
      auth: {
        async session() { return signedIn ? { id: 'demo-admin', email: 'demo@crownkey.local' } : null; },
        async signIn() { signedIn = true; try { sessionStorage.setItem('ck-demo-in', '1'); } catch (e) {} },
        async signUp() { return { needsConfirm: false }; },
        async signOut() { signedIn = false; try { sessionStorage.removeItem('ck-demo-in'); } catch (e) {} },
        async forgot() {},
        async setPassword() {},
        onChange() {},
      },
    };
  }

  const useCloud = cfg.SUPABASE_URL && cfg.SUPABASE_KEY && window.supabase && /^https:\/\/|^http:\/\/(localhost|127\.0\.0\.1)[:\/]/.test(cfg.SUPABASE_URL.trim());
  window.DB = useCloud ? SupabaseDB() : LocalDB();
})();

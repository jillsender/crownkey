/* Crownkey — small helpers shared by every page */
(function () {
  const U = {};

  U.esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  U.uuid = () => (window.crypto && crypto.randomUUID) ? crypto.randomUUID()
    : 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => { const r = Math.random() * 16 | 0; return (c === 'x' ? r : (r & 0x3 | 0x8)).toString(16); });
  U.num = (v) => { if (v === null || v === undefined || v === '') return 0; const n = Number(String(v).replace(/,/g, '').trim()); return isFinite(n) ? n : 0; };
  U.r2 = (n) => Math.round((U.num(n) + Number.EPSILON) * 100) / 100;
  U.money = (n) => U.num(n).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  U.price = (n) => { const v = U.num(n); const s = v.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 4 }); return s; };
  U.qty = (n) => U.num(n).toLocaleString('en-US', { maximumFractionDigits: 3 });
  U.pct = (n) => (isFinite(n) ? (n * 100).toFixed(1) + '%' : '—');

  // dates are stored as YYYY-MM-DD; shown as DD-MM-YYYY
  U.today = () => { const d = new Date(); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };
  U.addDays = (iso, days) => { if (!iso) return null; const d = new Date(iso + 'T00:00:00'); d.setDate(d.getDate() + U.num(days)); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };
  U.daysBetween = (a, b) => Math.round((new Date(b + 'T00:00:00') - new Date(a + 'T00:00:00')) / 86400000);
  U.date = (iso) => { if (!iso) return '—'; const p = String(iso).slice(0, 10).split('-'); return p.length === 3 ? p[2] + '-' + p[1] + '-' + p[0] : iso; };
  U.month = (iso) => String(iso || '').slice(0, 7);
  U.monthName = (ym) => { const [y, m] = ym.split('-'); return new Date(+y, +m - 1, 1).toLocaleString('en-US', { month: 'long', year: 'numeric' }); };
  U.ago = (ts) => {
    if (!ts) return ''; const d = new Date(ts); const s = (Date.now() - d) / 1000;
    if (s < 60) return 'just now'; if (s < 3600) return Math.floor(s / 60) + ' min ago';
    if (s < 86400 && new Date().getDate() === d.getDate()) return 'Today, ' + d.toTimeString().slice(0, 5);
    return U.date(d.toISOString().slice(0, 10)) + ' ' + d.toTimeString().slice(0, 5);
  };
  U.initials = (name) => String(name || '?').split(/[\s@.]+/).filter(Boolean).slice(0, 2).map((w) => w[0].toUpperCase()).join('') || '?';

  // ---------- amount in words ----------
  const ONES = ['', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen'];
  const TENS = ['', '', 'twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety'];
  function words(n) {
    n = Math.floor(n);
    if (n === 0) return 'zero';
    const parts = [];
    const scale = [[1e9, 'billion'], [1e6, 'million'], [1e3, 'thousand'], [100, 'hundred']];
    for (const [v, w] of scale) { if (n >= v) { parts.push(words(n / v) + ' ' + w); n %= v; } }
    if (n > 0) { if (n < 20) parts.push(ONES[n]); else parts.push(TENS[Math.floor(n / 10)] + (n % 10 ? '-' + ONES[n % 10] : '')); }
    return parts.join(' ');
  }
  U.amountWords = (amount, major, minor) => {
    const a = U.r2(amount); const whole = Math.floor(a); const cents = Math.round((a - whole) * 100);
    let s = words(whole) + ' ' + (major || '');
    if (cents) s += ' and ' + words(cents) + ' ' + (minor || '');
    s = s.replace(/\s+/g, ' ').trim() + ' only';
    return s.charAt(0).toUpperCase() + s.slice(1);
  };

  // ---------- colours ----------
  U.lum = (hex) => {
    const h = String(hex || '').replace('#', ''); if (h.length !== 6) return 0.5;
    const c = [0, 2, 4].map((i) => parseInt(h.substr(i, 2), 16) / 255).map((v) => v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4));
    return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
  };
  U.textOn = (bg) => { const L = U.lum(bg); return (1.05 / (L + 0.05)) >= ((L + 0.05) / (0.0313 + 0.05)) ? '#FFFFFF' : '#16294A'; };

  // ---------- RFQ paste reader ----------
  const UOM = /^(nos?|no\.|pcs?|pc|ea|each|set|sets|pair|pairs|prs|box|boxes|pkt|pkts|pack|packs|roll|rolls|m|mtr|mtrs|meter|meters|metre|metres|kg|kgs|g|gm|ltr|ltrs|l|litre|litres|liter|liters|ream|reams|bag|bags|bottle|bottles|btl|can|cans|drum|drums|length|lengths|lot|lots|unit|units|sqm|sqft|ft|feet|dozen|doz|carton|ctn|sheet|sheets|tube|tubes|tin|tins|job|ls)$/i;
  const isNum = (c) => /^-?\d{1,3}(,\d{3})+(\.\d+)?$|^-?\d+(\.\d+)?$/.test(String(c).trim());
  const isDate = (c) => /^\d{1,4}[\/\-.]\d{1,2}[\/\-.]\d{1,4}(\s+\d{1,2}:\d{2}(:\d{2})?)?$/.test(String(c).trim());
  const isPR = (c) => /^(PR|MR|PRQ|REQ|PO|RQ)[-\s]?\d/i.test(c) || /^[A-Z]{2,5}-\d{2,4}-\d+$/i.test(c);

  function byHeader(cells, hdr) {
    const get = (i) => (i >= 0 && i < cells.length ? String(cells[i]).trim() : '');
    let qty = '', uom = '', pr = '', desc = ''; const attrs = [];
    hdr.forEach((h, i) => {
      const v = get(i); if (!h) return;
      if (/^(qty|quantity|qnty|qty\.)$/.test(h)) qty = v;
      else if (/^(uom|unit|units|u\/m|unit of measure)$/.test(h)) uom = v;
      else if (/document|^pr\b|pr no|req/.test(h)) pr = v;
      else if (/^(description|item|item name|item description|particulars)$/.test(h) && !desc) desc = v;
      else if (/attribute|description ?2|spec|remark|detail|size|model|brand/.test(h)) { if (v) attrs.push(v); }
    });
    if (!desc || !isNum(qty)) return null;
    return { pr_no: pr, description: desc, attribute: attrs.join(', '), uom: uom || 'NOS', qty: U.num(qty) };
  }

  function byGuess(cells) {
    const c = cells.map((x) => String(x).trim()).filter((x) => x !== '');
    if (c.length < 2) return null;
    let uomIdx = -1; for (let i = c.length - 1; i >= 0; i--) { if (UOM.test(c[i])) { uomIdx = i; break; } }
    let qtyIdx = -1;
    if (uomIdx > 0 && isNum(c[uomIdx - 1])) qtyIdx = uomIdx - 1;
    else if (uomIdx >= 0 && uomIdx + 1 < c.length && isNum(c[uomIdx + 1])) qtyIdx = uomIdx + 1;
    else { for (let i = c.length - 1; i >= 0; i--) { if (isNum(c[i])) { qtyIdx = i; break; } } }
    if (qtyIdx < 0) return null;
    const used = new Set([qtyIdx]); if (uomIdx >= 0) used.add(uomIdx);
    if (qtyIdx !== 0 && (isNum(c[0]) || isDate(c[0]))) used.add(0);
    let pr = ''; for (let i = 0; i < c.length; i++) { if (!used.has(i) && isPR(c[i])) { pr = c[i]; used.add(i); break; } }
    const text = c.filter((_, i) => !used.has(i));
    if (!text.length) return null;
    // a long sentence with no item shape is an instruction line, not an item
    if (text.length === 1 && text[0].length > 90) return null;
    return { pr_no: pr, description: text[0], attribute: text.slice(1).join(', '), uom: uomIdx >= 0 ? c[uomIdx].toUpperCase() : 'NOS', qty: U.num(c[qtyIdx]) };
  }

  U.parseRFQ = (text) => {
    const out = { rfq_no: '', contact: '', deadline: '', items: [] };
    let hdr = null;
    const lines = String(text || '').replace(/\r/g, '').replace(/ /g, ' ').split('\n');
    for (const line of lines) {
      if (!line.trim()) continue;
      const cells = line.split('\t');
      const nonEmpty = cells.map((x) => x.trim()).filter(Boolean);
      const joined = nonEmpty.join(' ');
      let m;
      if (nonEmpty.length <= 2 && (m = joined.match(/\bRFQ[-\s]?\d{2,4}[-\/]\d+(\s*\|\s*R\d+)?/i))) { if (!out.rfq_no) out.rfq_no = m[0].replace(/\s+/g, ' ').trim(); continue; }
      if (nonEmpty.length <= 2 && (m = joined.match(/^([^<@\t]+?)\s*<[^>\s]+@[^>\s]+>/))) { if (!out.contact) out.contact = m[1].trim(); continue; }
      if ((m = joined.match(/deadline\s*:?\s*(.+)$/i))) { if (!out.deadline) out.deadline = m[1].replace(/\s+/g, ' ').replace(/\s*hrs?\.?\s*$/i, '').trim(); continue; }
      const low = cells.map((x) => x.trim().toLowerCase());
      if (low.some((x) => /^(description|item description|item|particulars)$/.test(x)) && low.some((x) => /^(qty|quantity|qnty)$/.test(x))) { hdr = low; continue; }
      const item = (hdr && byHeader(cells, hdr)) || byGuess(cells);
      if (item) out.items.push(item);
    }
    return out;
  };

  // ---------- icons (stroke SVG paths) ----------
  U.ICONS = {
    dashboard: 'M3 3h7v9H3zM14 3h7v5h-7zM14 12h7v9h-7zM3 16h7v5H3z',
    rfqs: 'M22 12h-6l-2 3h-4l-2-3H2M5.45 5.11L2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.45-6.89A2 2 0 0 0 16.76 4H7.24a2 2 0 0 0-1.79 1.11z',
    plus: 'M12 5v14M5 12h14',
    quotes: 'M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8zM14 2v6h6M16 13H8M16 17H8',
    returns: 'M1 4v6h6M3.51 15a9 9 0 1 0 2.13-9.36L1 10',
    stock: 'M21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16zM3.27 6.96L12 12.01l8.73-5.05M12 22.08V12',
    purchases: 'M9 21a1 1 0 1 0 0-2 1 1 0 0 0 0 2zM20 21a1 1 0 1 0 0-2 1 1 0 0 0 0 2zM1 1h4l2.68 13.39a2 2 0 0 0 2 1.61h9.72a2 2 0 0 0 2-1.61L23 6H6',
    payments: 'M2 5h20v14H2zM2 10h20M6 15h4',
    finance: 'M12 20V10M18 20V4M6 20v-4',
    contacts: 'M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM22 11h-6M19 8v6',
    users: 'M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM23 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75',
    settings: 'M4 21v-7M4 10V3M12 21v-9M12 8V3M20 21v-5M20 12V3M1 14h6M9 8h6M17 16h6',
    account: 'M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2M12 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8z',
    logout: 'M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4M16 17l5-5-5-5M21 12H9',
    menu: 'M4 6h16M4 12h16M4 18h16',
    home: 'M3 10l9-7 9 7v10a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z',
    print: 'M6 9V2h12v7M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2M6 14h12v8H6z',
    trash: 'M3 6h18M8 6V4h8v2M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6',
    check: 'M20 6L9 17l-5-5',
    back: 'M15 18l-6-6 6-6',
    search: 'M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14zM21 21l-4.3-4.3',
    list: 'M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01',
    info: 'M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20zM12 16v-4M12 8h.01',
  };
  U.icon = (name, size = 18) => `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${U.ICONS[name] || ''}"></path></svg>`;
  U.crown = (size = 36, color) => `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="${color || 'var(--accent)'}" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 16L3 7l5 4 4-7 4 7 5-4-1 9z"></path><path d="M4 20h16"></path></svg>`;

  // CSV download (opens in Excel)
  U.downloadCSV = (filename, rows) => {
    const csv = rows.map((r) => r.map((v) => { const s = String(v ?? ''); return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; }).join(',')).join('\r\n');
    const blob = new Blob(['﻿' + csv], { type: 'text/csv;charset=utf-8' });
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = filename;
    document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 500);
  };

  // shrink an uploaded logo so it stays small enough to store
  U.resizeImage = (file, maxW = 600, maxH = 240) => new Promise((resolve, reject) => {
    const fr = new FileReader();
    fr.onload = () => {
      const img = new Image();
      img.onload = () => {
        const k = Math.min(1, maxW / img.width, maxH / img.height);
        const cv = document.createElement('canvas'); cv.width = Math.round(img.width * k); cv.height = Math.round(img.height * k);
        cv.getContext('2d').drawImage(img, 0, 0, cv.width, cv.height);
        resolve(cv.toDataURL('image/png'));
      };
      img.onerror = () => reject(new Error('That file is not a picture we can read. Try a PNG or JPG.'));
      img.src = fr.result;
    };
    fr.onerror = () => reject(fr.error); fr.readAsDataURL(file);
  });

  window.U = U;
})();

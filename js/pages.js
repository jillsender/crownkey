/* Crownkey — every screen of the app */
(function () {
  const { S, C, $, $$, esc, isAdmin, byId, custName, supName, toast, log, go, rerender } = window.CK;
  const P = { act: {}, forms: {} };
  const A = P.act, F = P.forms;
  const cur = () => (S.set && S.set.currency) || 'MVR';
  const after = (fn) => { P._after = fn; };
  const jobsLive = () => ((S.d && S.d.jobs) || []).slice().sort((a, b) => (a.created_at < b.created_at ? 1 : -1));

  // ---------- small building blocks ----------
  function head(title, crumb, actions, chip) {
    return `<div class="pagehead"><div>${crumb ? `<div class="crumb">${crumb}</div>` : ''}
      <div class="row"><h1>${esc(title)}</h1>${chip || ''}</div></div>
      ${actions ? `<div class="row">${actions}</div>` : ''}</div>`;
  }
  const kpi = (label, value, sub, cls, href) => `<${href ? `a href="${href}"` : 'div'} class="kpi ${cls || ''}"><span class="label">${esc(label)}</span><span class="value">${value}</span>${sub ? `<span class="sub">${sub}</span>` : ''}</${href ? 'a' : 'div'}>`;
  const opt = (v, label, sel) => `<option value="${esc(v)}"${String(v) === String(sel ?? '') ? ' selected' : ''}>${esc(label)}</option>`;
  const custOptions = (sel) => ((S.d && S.d.customers) || []).slice().sort((a, b) => a.name.localeCompare(b.name)).map((c) => opt(c.id, c.name, sel)).join('');
  const supOptions = (sel, blank = '— choose —') => opt('', blank, sel) + ((S.d && S.d.suppliers) || []).slice().sort((a, b) => a.name.localeCompare(b.name)).map((c) => opt(c.id, c.name, sel)).join('');
  const field = (label, html, cls) => `<label class="field ${cls || ''}">${esc(label)}${html}</label>`;
  const inp = (name, val, extra) => `<input class="input" name="${name}" value="${esc(val ?? '')}" ${extra || ''}>`;
  const itemDatalist = () => `<datalist id="itemcodes">${((S.d && S.d.items) || []).map((i) => `<option value="${esc(i.code)}">${esc(i.description)}${i.attribute ? ' · ' + esc(i.attribute) : ''}</option>`).join('')}</datalist>`;
  const confirmBox = (msg) => window.confirm(msg);
  const thisMonth = () => U.today().slice(0, 7);

  // find or create our own item code for a line
  async function ensureItem(line) {
    const key = (s) => String(s || '').trim().toLowerCase().replace(/\s+/g, ' ');
    if (line.item_id && byId('items', line.item_id)) return line.item_id;
    if (line.code) { const byCode = S.d.items.find((i) => i.code.toLowerCase() === String(line.code).trim().toLowerCase()); if (byCode) return byCode.id; }
    const hit = S.d.items.find((i) => key(i.description) === key(line.description) && key(i.attribute) === key(line.attribute));
    if (hit) return hit.id;
    const code = await DB.rpc('next_doc_no', { p_kind: 'item' });
    const row = { id: U.uuid(), code, description: String(line.description || '').trim() || 'Item', attribute: line.attribute || '', uom: line.uom || 'NOS',
      buy_price: U.num(line.cost), sell_price: U.num(line.price), supplier_id: line.supplier_id || null };
    await DB.insert('items', row); S.d.items.push(row);
    return row.id;
  }
  // remember the latest buy/sell price and supplier on the item list
  async function rememberPrices(lines) {
    for (const l of lines) {
      const it = byId('items', l.item_id); if (!it) continue;
      const patch = {};
      if (l.cost !== undefined && U.num(l.cost) > 0 && U.num(l.cost) !== U.num(it.buy_price) && !l.stock_lot_id) patch.buy_price = U.num(l.cost);
      if (U.num(l.price) > 0 && U.num(l.price) !== U.num(it.sell_price)) patch.sell_price = U.num(l.price);
      if (l.supplier_id && l.supplier_id !== it.supplier_id) patch.supplier_id = l.supplier_id;
      if (Object.keys(patch).length) { await DB.update('items', it.id, patch); Object.assign(it, patch); }
    }
  }

  // =====================================================================
  //  DASHBOARD
  // =====================================================================
  P.dashboard = () => {
    const jobs = S.d.jobs.filter((j) => !j.lost);
    const st = jobs.map((j) => [j, C.status(j)]);
    const open = st.filter(([, s]) => s.key === 'rfq');
    const quoted = st.filter(([, s]) => s.key === 'quoted');
    const unpaid = st.filter(([, s]) => s.key === 'unpaid');
    const overdue = unpaid.filter(([, s]) => s.overdue);
    const sum = (arr, f) => U.r2(arr.reduce((t, [j]) => t + f(j), 0));
    const m = monthFigures(thisMonth());
    const name = (S.me && S.me.full_name || '').split(' ')[0];
    const hr = new Date().getHours();
    const hello = hr < 12 ? 'Good morning' : hr < 17 ? 'Good afternoon' : 'Good evening';
    const stages = [
      ['New RFQ', open.length, 'var(--gray-bg)', 'var(--gray)', '#/rfqs?tab=rfq'],
      ['Quoted', quoted.length, 'var(--blue-bg)', 'var(--blue)', '#/rfqs?tab=quoted'],
      ['PO received', st.filter(([, s]) => s.key === 'po').length, 'var(--navsoft)', 'var(--primary)', '#/rfqs?tab=po'],
      ['Waiting payment', unpaid.length, 'var(--amber-bg)', 'var(--amber)', '#/payments'],
      ['Paid', st.filter(([, s]) => s.cls === 'paid').length, 'var(--green-bg)', 'var(--green)', '#/rfqs?tab=closed'],
    ];
    const todo = [];
    open.forEach(([j]) => todo.push({ chip: 'New RFQ', cls: '', t: `${j.rfq_no || 'RFQ'} · ${custName(j.customer_id)} · ${C.items(j.id).length} items`, s: j.deadline ? 'Deadline ' + j.deadline : 'Needs a quotation', a: 'Make quotation', h: '#/job/' + j.id }));
    st.filter(([j, s]) => s.key === 'po' && !j.delivered).forEach(([j]) => todo.push({ chip: 'PO received', cls: 'po', t: `${j.po_no} · ${custName(j.customer_id)}`, s: 'Buy the goods and deliver', a: 'Open', h: '#/job/' + j.id }));
    overdue.forEach(([j, s]) => todo.push({ chip: 'Overdue', cls: 'overdue', t: `${j.invoice_no} · ${custName(j.customer_id)} · ${cur()} ${U.money(C.balance(j))}`, s: 'Was due ' + U.date(j.due_date) + ' · ' + s.label, a: 'Mark received', h: '#/payments?job=' + j.id }));
    unpaid.filter(([j, s]) => !s.overdue && j.due_date && U.daysBetween(U.today(), j.due_date) <= 7).forEach(([j, s]) => todo.push({ chip: 'Due soon', cls: 'due', t: `${j.invoice_no} · ${custName(j.customer_id)} · ${cur()} ${U.money(C.balance(j))}`, s: s.label, a: 'View', h: '#/payments?job=' + j.id }));
    if (isAdmin()) {
      const back = S.d.credit_note_items.filter((i) => i.action === 'supplier' && !i.returned);
      if (back.length) todo.push({ chip: 'Return', cls: 'returned', t: back.length + ' item(s) to send back to suppliers', s: 'From customer returns', a: 'Open', h: '#/purchases' });
    }
    return head(`${hello}${name ? ', ' + name : ''}`, new Date().toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }),
      `<a class="btn primary" href="#/new">${U.icon('plus')} New RFQ</a>`) + `
    <section class="kpis">
      ${kpi('Open RFQs', open.length, 'need a quotation', '', '#/rfqs?tab=rfq')}
      ${kpi('Waiting for PO', quoted.length + (quoted.length === 1 ? ' quote' : ' quotes'), cur() + ' ' + U.money(sum(quoted, (j) => C.totals(j).total)), '', '#/rfqs?tab=quoted')}
      ${kpi('To collect', cur() + ' ' + U.money(sum(unpaid, C.balance)), unpaid.length + ' invoice(s)', '', '#/payments')}
      ${kpi('Overdue', cur() + ' ' + U.money(sum(overdue, C.balance)), overdue.length + ' invoice(s) past 30 days', overdue.length ? 'red' : '', '#/payments')}
      ${isAdmin() ? kpi('Profit this month', cur() + ' ' + U.money(m.profit), m.sales ? U.pct(m.profit / m.sales) + ' margin' : 'no invoices yet', 'green', '#/finance') : ''}
    </section>
    <section class="card stack"><h2>Where every job is</h2>
      <div class="stages">${stages.map(([l, n, bg, fg, h]) => `<a class="stage" href="${h}" style="background:${bg};color:${fg}"><b>${n}</b><span>${l}</span></a>`).join('')}</div>
    </section>
    <div class="cols">
      <section class="card wide"><h2 style="margin-bottom:8px">Needs attention</h2>
        ${todo.length ? todo.slice(0, 10).map((t) => `<div class="spread" style="padding:12px 0;border-top:1px solid var(--line2)">
          <div class="row" style="flex:1 1 260px;min-width:0"><span class="chip ${t.cls}">${t.chip}</span><div style="min-width:0"><b style="font-size:14px">${esc(t.t)}</b><div class="small muted">${esc(t.s)}</div></div></div>
          <a class="btn sm" href="${t.h}">${t.a}</a></div>`).join('') : '<div class="empty">All clear — nothing waiting. Paste a new RFQ to start.</div>'}
      </section>
      <section class="card side stack"><h2>Team activity</h2>
        ${S.d.activity.slice(0, 8).map((a) => `<div class="row" style="align-items:flex-start;flex-wrap:nowrap"><span class="avatar" style="width:30px;height:30px;font-size:11px;background:var(--navsoft);color:var(--primary)">${esc(U.initials(a.user_name))}</span>
          <div><div style="font-size:14px">${esc(a.text)}</div><div class="small muted">${esc(a.user_name)} · ${esc(U.ago(a.created_at))}</div></div></div>`).join('') || '<div class="muted small">Nothing yet.</div>'}
      </section>
    </div>`;
  };

  // =====================================================================
  //  RFQ LIST
  // =====================================================================
  P.rfqs = (q) => {
    const tab = q.tab || 'all'; const search = (q.q || '').toLowerCase();
    const all = jobsLive().map((j) => [j, C.status(j)]);
    const count = (k) => all.filter(([, s]) => k === 'all' || s.key === k).length;
    const tabs = [['all', 'All'], ['rfq', 'New'], ['quoted', 'Quoted'], ['po', 'PO received'], ['unpaid', 'Waiting payment'], ['closed', 'Closed']];
    let rows = all.filter(([, s]) => tab === 'all' || s.key === tab);
    if (search) rows = rows.filter(([j]) => [j.rfq_no, j.quote_no, j.po_no, j.invoice_no, custName(j.customer_id), j.contact, ...C.items(j.id).map((i) => i.description + ' ' + C.itemCode(i.item_id))].join(' ').toLowerCase().includes(search));
    after((root) => {
      const s = $('#rfqsearch', root);
      s.addEventListener('keydown', (e) => { if (e.key === 'Enter') { location.hash = '#/rfqs?tab=' + tab + '&q=' + encodeURIComponent(s.value); } });
    });
    return head('RFQs & quotations', 'Sales', `<a class="btn primary" href="#/new">${U.icon('plus')} New RFQ (paste table)</a>`) + `
    <div class="spread"><div class="pill-tabs">${tabs.map(([k, l]) => `<a href="#/rfqs?tab=${k}" class="${tab === k ? 'on' : ''}">${l} (${count(k)})</a>`).join('')}</div>
      <label class="row" style="flex:0 1 220px;max-width:220px"><span class="hidden">Search</span><input id="rfqsearch" class="input" style="padding:7px 10px;font-size:13px" placeholder="Search RFQ, PO, invoice, item… (Enter)" value="${esc(q.q || '')}" aria-label="Search"></label></div>
    <div class="card flush"><div class="table-wrap"><table>
      <thead><tr><th>RFQ / quotation</th><th>Customer</th><th class="right">Items</th><th>Received</th><th>Deadline</th><th>Status</th><th class="right">Value (${cur()})</th></tr></thead>
      <tbody>${rows.map(([j]) => {
        const t = j.invoice_no ? C.invTotal(j) : C.totals(j).total;
        return `<tr class="clickable" onclick="location.hash='#/job/${j.id}'"><td><a href="#/job/${j.id}"><b>${esc(j.rfq_no || '(no RFQ no.)')}</b></a><div class="small muted">${esc([j.quote_no, j.po_no, j.invoice_no].filter(Boolean).join(' · '))}</div></td>
          <td>${esc(custName(j.customer_id))}<div class="small muted">${esc(j.contact || '')}</div></td><td class="num">${C.items(j.id).length}</td>
          <td class="nowrap">${U.date(j.rfq_date)}</td><td class="small">${esc(j.deadline || '—')}</td><td>${C.chip(j)}</td><td class="num">${t ? U.money(t) : '—'}</td></tr>`;
      }).join('') || `<tr><td colspan="7" class="empty">No RFQs here yet. <a href="#/new">Paste your first RFQ</a>.</td></tr>`}</tbody></table></div></div>`;
  };

  // =====================================================================
  //  NEW RFQ (paste text, screenshot, or quick catalog lookup)
  // =====================================================================
  function findMatchingCatalogItem(queryText) {
    const items = (S.d && S.d.items) || [];
    const q = String(queryText || '').trim().toLowerCase();
    if (!q) return null;

    // 1. Exact code match
    const exactCode = items.find((i) => String(i.code || '').trim().toLowerCase() === q);
    if (exactCode) return exactCode;

    // 2. Exact description match
    const exactDesc = items.find((i) => String(i.description || '').trim().toLowerCase() === q);
    if (exactDesc) return exactDesc;

    // 3. Starts-with code or description match
    const prefixHit = items.find((i) =>
      String(i.code || '').trim().toLowerCase().startsWith(q) ||
      String(i.description || '').trim().toLowerCase().startsWith(q)
    );
    if (prefixHit) return prefixHit;

    // 4. Contains match across code, description, or attribute
    const containsHit = items.find((i) =>
      String(i.code || '').trim().toLowerCase().includes(q) ||
      String(i.description || '').trim().toLowerCase().includes(q) ||
      String(i.attribute || '').trim().toLowerCase().includes(q)
    );
    return containsHit || null;
  }

  function findCatalogMatches(queryText) {
    const items = (S.d && S.d.items) || [];
    const terms = String(queryText || '').trim().toLowerCase().split(/\s+/).filter(Boolean);
    if (!terms.length) return [];
    return items.filter((i) => {
      const hay = [i.code, i.description, i.attribute, i.category, i.uom]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      return terms.every((t) => hay.includes(t));
    }).slice(0, 12);
  }

  function lineRowNew(it, n) {
    const items = (S.d && S.d.items) || [];
    const known = (it.item_id && byId('items', it.item_id)) ||
      (it.code && items.find((x) => String(x.code || '').toLowerCase() === String(it.code || '').toLowerCase())) ||
      items.find((x) => x.description.trim().toLowerCase() === String(it.description || '').trim().toLowerCase() && String(x.attribute || '').trim().toLowerCase() === String(it.attribute || '').trim().toLowerCase());
    const sellVal = it.price !== undefined && it.price !== '' && U.num(it.price) > 0 ? U.num(it.price) : (known && U.num(known.sell_price) > 0 ? U.num(known.sell_price) : '');
    const costVal = it.cost !== undefined && it.cost !== '' && U.num(it.cost) > 0 ? U.num(it.cost) : (known && U.num(known.buy_price) > 0 ? U.num(known.buy_price) : '');
    const supVal = it.supplier_id || (known && known.supplier_id) || '';

    return `<tr><td class="muted">${n}</td>
      <td><input class="cell" data-f="pr_no" value="${esc(it.pr_no || '')}" aria-label="PR number"></td>
      <td><input class="cell" data-f="description" value="${esc(it.description || '')}" aria-label="Description" style="min-width:180px;font-weight:600"></td>
      <td><input class="cell" data-f="attribute" value="${esc(it.attribute || '')}" aria-label="Attribute" style="min-width:200px"></td>
      <td><input class="cell" data-f="uom" value="${esc(it.uom || 'NOS')}" aria-label="Unit" style="width:70px"></td>
      <td><input class="cell num" data-f="qty" value="${esc(it.qty ?? 1)}" inputmode="decimal" aria-label="Quantity" style="width:90px"></td>
      <td class="small">
        ${known ? `<span class="chip paid">${esc(known.code)}</span>${U.num(sellVal) ? `<div class="small muted">${cur()} ${U.price(sellVal)}</div>` : ''}` : '<span class="chip">new code</span>'}
        <input type="hidden" data-f="item_id" value="${esc((known && known.id) || it.item_id || '')}">
        <input type="hidden" data-f="code" value="${esc((known && known.code) || it.code || '')}">
        <input type="hidden" data-f="price" value="${esc(sellVal)}">
        <input type="hidden" data-f="cost" value="${esc(costVal)}">
        <input type="hidden" data-f="supplier_id" value="${esc(supVal)}">
      </td>
      <td><button type="button" class="iconbtn" data-act="rowdel" aria-label="Remove line">${U.icon('trash')}</button></td></tr>`;
  }

  function appendCatalogItemToRfq(root, catalogItem, qtyOverride) {
    if (!catalogItem) return;
    const tb = $('#plines', root);
    if (!tb) return;
    const lineData = {
      item_id: catalogItem.id,
      code: catalogItem.code,
      description: catalogItem.description,
      attribute: catalogItem.attribute || '',
      uom: catalogItem.uom || 'NOS',
      qty: qtyOverride && U.num(qtyOverride) > 0 ? U.num(qtyOverride) : 1,
      price: U.num(catalogItem.sell_price),
      cost: U.num(catalogItem.buy_price),
      supplier_id: catalogItem.supplier_id || '',
    };
    tb.insertAdjacentHTML('beforeend', lineRowNew(lineData, tb.children.length + 1));
  }

  P.newRfq = () => {
    after((root) => {
      const ta = $('#paste', root);
      const pmsg = $('#pmsg', root);
      const pickerInput = $('#catalog-picker', root);
      const pickerQty = $('#catalog-qty', root);
      const pickerResults = $('#catalog-results', root);
      const pickerStatus = $('#catalog-status', root);

      const renderCatalogDropdown = (queryVal) => {
        if (!pickerResults) return;
        const matches = findCatalogMatches(queryVal);
        if (!queryVal.trim() || !matches.length) {
          pickerResults.classList.add('hidden');
          pickerResults.innerHTML = '';
          return;
        }
        pickerResults.classList.remove('hidden');
        pickerResults.innerHTML = matches.map((m) => `
          <button type="button" class="btn sm" data-pick-id="${esc(m.id)}" style="justify-content:space-between;width:100%;text-align:left;background:#fff">
            <span><b>${esc(m.code)}</b> · ${esc(m.description)}${m.attribute ? ` <span class="muted">(${esc(m.attribute)})</span>` : ''}</span>
            <span class="small muted">${esc(m.uom || 'NOS')}${U.num(m.sell_price) ? ` · ${cur()} ${U.price(m.sell_price)}` : ''}</span>
          </button>
        `).join('');

        $$('[data-pick-id]', pickerResults).forEach((btn) => {
          btn.addEventListener('click', () => {
            const hit = byId('items', btn.dataset.pickId);
            if (!hit) return;
            const qVal = pickerQty ? U.num(pickerQty.value) : 1;
            appendCatalogItemToRfq(root, hit, qVal > 0 ? qVal : 1);
            if (pickerInput) pickerInput.value = '';
            if (pickerQty) pickerQty.value = '1';
            pickerResults.classList.add('hidden');
            pickerResults.innerHTML = '';
            if (pickerStatus) {
              pickerStatus.innerHTML = `<div class="note green">${U.icon('check')} Added <b>${esc(hit.code)} · ${esc(hit.description)}</b>${U.num(hit.sell_price) ? ` with price <b>${cur()} ${U.price(hit.sell_price)}</b>` : ''} for quotation.</div>`;
            }
            if (pickerInput) pickerInput.focus();
          });
        });
      };

      const selectAndAddFromPicker = () => {
        if (!pickerInput) return;
        const hit = findMatchingCatalogItem(pickerInput.value);
        if (!hit) {
          if (pickerStatus) {
            pickerStatus.innerHTML = `<div class="note amber">No item in the item list matches "<b>${esc(pickerInput.value)}</b>". Pick a suggestion or type another name/code.</div>`;
          }
          return;
        }
        const qVal = pickerQty ? U.num(pickerQty.value) : 1;
        appendCatalogItemToRfq(root, hit, qVal > 0 ? qVal : 1);
        pickerInput.value = '';
        if (pickerQty) pickerQty.value = '1';
        if (pickerResults) {
          pickerResults.classList.add('hidden');
          pickerResults.innerHTML = '';
        }
        if (pickerStatus) {
          pickerStatus.innerHTML = `<div class="note green">${U.icon('check')} Added <b>${esc(hit.code)} · ${esc(hit.description)}</b>${U.num(hit.sell_price) ? ` with price <b>${cur()} ${U.price(hit.sell_price)}</b>` : ''} for quotation.</div>`;
        }
        pickerInput.focus();
      };

      if (pickerInput) {
        pickerInput.addEventListener('input', () => renderCatalogDropdown(pickerInput.value));
        pickerInput.addEventListener('keydown', (e) => {
          if (e.key === 'Enter') {
            e.preventDefault();
            selectAndAddFromPicker();
          } else if (e.key === 'Escape' && pickerResults) {
            pickerResults.classList.add('hidden');
          }
        });
      }

      if (pickerQty) {
        pickerQty.addEventListener('keydown', (e) => {
          if (e.key === 'Enter') {
            e.preventDefault();
            selectAndAddFromPicker();
          }
        });
      }

      const addPickBtn = $('#catalog-add-btn', root);
      if (addPickBtn) {
        addPickBtn.addEventListener('click', (e) => {
          e.preventDefault();
          selectAndAddFromPicker();
        });
      }

      const parseLines = (rawText) => {
        const r = U.parseRFQ(rawText);

        // Fallback when U.parseRFQ finds no horizontal/tab-separated rows
        if (!r.items.length && rawText.trim()) {
          const lines = rawText.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
          const uomRe = /^(NOS|PCS|PC|PKT|PKTS|BOX|SET|SETS|METER|METERS|MTR|M|KG|KGS|LTR|LTRS|L|ROLL|ROLLS|BAG|BAGS|PAIR|PAIRS|UNIT|UNITS|FT|SQM|LOT|CAN|DRUM|SHEET|SHEETS|PIPE|PIPES|LENGTH|BAR|BUNDLE)$/i;
          const prRe = /^PR[-\s]?\d+/i;

          // 1. Handle vertical cell-per-line pastes / OCR blocks
          let buf = [];
          for (let i = 0; i < lines.length; i++) {
            const line = lines[i];
            if (uomRe.test(line) && buf.length >= 2 && /^\d+(?:\.\d+)?$/.test(buf[buf.length - 1])) {
              const uom = line.toUpperCase();
              const qty = buf.pop();

              const prIdx = buf.findIndex((x) => prRe.test(x));
              if (prIdx > 0) {
                buf = buf.slice(prIdx);
              } else if (buf.length >= 3 && /^\d+$/.test(buf[0]) && prRe.test(buf[1])) {
                buf.shift();
              } else if (buf.length > 3) {
                buf = buf.slice(-2);
              }

              let pr_no = '', description = '', attribute = '';
              if (buf.length >= 3 && prRe.test(buf[0])) {
                pr_no = buf[0];
                description = buf[1];
                attribute = buf.slice(2).join(', ');
              } else if (buf.length === 2 && prRe.test(buf[0])) {
                pr_no = buf[0];
                description = buf[1];
              } else if (buf.length >= 2) {
                description = buf[0];
                attribute = buf.slice(1).join(', ');
              } else {
                description = buf[0] || '';
              }

              if (description) {
                r.items.push({ pr_no, description, attribute, qty, uom });
              }
              buf = [];
            } else {
              buf.push(line);
            }
          }

          // 2. Handle single-line entries (both plain text & OCR table rows)
          if (!r.items.length) {
            lines.forEach((rawLine) => {
              const line = rawLine.replace(/[|[\]{}«»_=]+/g, ' ').replace(/\s+/g, ' ').trim();
              const m = line.match(/^(?:\d+[.)]?\s+)?(PR[-\s]?\d+\s+)?(.+?)\s+(\d+(?:\.\d+)?)\s+(NOS|PCS|PC|PKT|PKTS|BOX|SET|SETS|METER|METERS|MTR|M|KG|KGS|LTR|LTRS|L|ROLL|ROLLS|BAG|BAGS|PAIR|PAIRS|UNIT|UNITS|FT|SQM|LOT|CAN|DRUM|SHEET|SHEETS|PIPE|PIPES|LENGTH|BAR|BUNDLE)\b/i);
              if (m) {
                let desc = m[2].trim();
                let attr = '';
                const parts = m[2].split(/\s{2,}/);
                if (parts.length >= 2) {
                  desc = parts[0].trim();
                  attr = parts.slice(1).join(', ').trim();
                }
                r.items.push({
                  pr_no: (m[1] || '').trim(),
                  description: desc,
                  attribute: attr,
                  qty: m[3],
                  uom: m[4].toUpperCase(),
                });
              }
            });
          }
        }
        return r;
      };

      const run = () => {
        const r = parseLines(ta.value);
        const set = (n, v) => { const el = $(`[name=${n}]`, root); if (el && !el.value && v) el.value = v; };
        set('rfq_no', r.rfq_no); set('contact', r.contact); set('deadline', r.deadline);
        $('#plines', root).innerHTML = r.items.map((it, i) => lineRowNew(it, i + 1)).join('');
        pmsg.innerHTML = ta.value.trim() ? (r.items.length ? `<div class="note green">${U.icon('check')} Read ${r.items.length} item line(s)${r.rfq_no ? ' · RFQ ' + esc(r.rfq_no) : ''}. Check them below.</div>`
          : `<div class="note amber">No item lines found. Copy the table rows (with quantity and unit), paste a screenshot, or add lines by hand below.</div>`) : '';
      };

      const upscaleImage = (file) => new Promise((resolve, reject) => {
        const img = new Image();
        const url = URL.createObjectURL(file);
        img.onload = () => {
          URL.revokeObjectURL(url);
          const scale = img.width < 1400 ? 2 : 1;
          const canvas = document.createElement('canvas');
          canvas.width = img.width * scale;
          canvas.height = img.height * scale;
          const ctx = canvas.getContext('2d');
          ctx.fillStyle = '#FFFFFF';
          ctx.fillRect(0, 0, canvas.width, canvas.height);
          ctx.filter = 'grayscale(100%) contrast(140%)';
          ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
          resolve(canvas);
        };
        img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('Could not load image')); };
        img.src = url;
      });

      const readImage = async (file) => {
        if (!file) return;
        if (!window.Tesseract) {
          pmsg.innerHTML = `<div class="note amber">OCR library is still loading — wait 2 seconds and try again.</div>`;
          return;
        }
        pmsg.innerHTML = `<div class="note blue">Reading text from screenshot… please wait a few seconds.</div>`;
        try {
          const canvas = await upscaleImage(file);
          const { data: { text } } = await window.Tesseract.recognize(canvas, 'eng');
          ta.value = text.trim();
          run();
        } catch (err) {
          pmsg.innerHTML = `<div class="note amber">Could not read image: ${esc(err.message)}</div>`;
        }
      };

      ta.addEventListener('input', run);

      // Paste screenshot directly with Ctrl+V
      ta.addEventListener('paste', (e) => {
        const items = (e.clipboardData || {}).items || [];
        for (const item of items) {
          if (item.type.startsWith('image/')) {
            e.preventDefault();
            readImage(item.getAsFile());
            return;
          }
        }
      });

      // Upload screenshot file
      $('#rfqimg', root).addEventListener('change', (e) => {
        if (e.target.files[0]) readImage(e.target.files[0]);
        e.target.value = '';
      });

      const cs = $('[name=customer_id]', root); const tog = () => $('#newcust', root).classList.toggle('hidden', cs.value !== '__new');
      cs.addEventListener('change', tog); tog();
    });

    const customers = (S.d && S.d.customers) || [];
    const firstCust = customers.length ? customers[0].id : '__new';
    const settings = S.set || {};
    return head('New RFQ', '<a href="#/rfqs">RFQs</a> / New') + `
    <section class="card stack"><h2><span class="stepnum">1</span>RFQ details</h2>
      <div class="grid">
        ${field('RFQ number', inp('rfq_no', '', 'placeholder="RFQ-2026-…"'))}
        ${field('Customer', `<select class="input" name="customer_id">${custOptions(firstCust)}${opt('__new', '+ New customer…')}</select>`)}
        <label class="field hidden" id="newcust">New customer name<input class="input" name="new_customer" placeholder="Company name"></label>
        ${field('Contact person', inp('contact'))}
        ${field('Received on', inp('rfq_date', U.today(), 'type="date"'))}
        ${field('Submission deadline', inp('deadline', '', 'placeholder="e.g. 15-11-2026 16:15"'))}
      </div></section>
    <section class="card stack">
      <div class="spread">
        <h2><span class="stepnum">2</span>Paste the item table, screenshot, or pick from item list</h2>
        <label class="btn sm">${U.icon('plus', 16)} Upload screenshot<input type="file" id="rfqimg" accept="image/*" class="hidden"></label>
      </div>
      <div class="stack" style="gap:8px;padding:12px;border:1px solid var(--line);border-radius:10px;background:var(--soft)">
        <div class="small"><b>Pick from Item list:</b> type a code or item name and press <b>Enter</b> (or click a matching item below) to add it directly for quotation pricing.</div>
        <div class="row" style="gap:8px;align-items:flex-end">
          <label class="field" style="flex:1;min-width:220px;margin:0">Code or item name
            <input type="text" id="catalog-picker" class="input" placeholder="Type code (e.g. CK-00001) or item description, then press Enter…" autocomplete="off">
          </label>
          <label class="field" style="width:100px;margin:0">Qty
            <input type="number" id="catalog-qty" class="input num" value="1" min="0.01" step="any" inputmode="decimal">
          </label>
          <button type="button" id="catalog-add-btn" class="btn sm primary">Add item</button>
        </div>
        <div id="catalog-results" class="stack hidden" style="gap:6px"></div>
        <div id="catalog-status"></div>
      </div>
      <label class="field" style="font-weight:500">Or copy the table text OR take a screenshot and press <b>Ctrl+V</b> inside the box (or click <b>Upload screenshot</b>).
        <textarea id="paste" class="input" rows="5" placeholder="Paste table text or Ctrl+V a screenshot here…" style="border:2px dashed #9FB0D0;background:var(--soft);font-family:ui-monospace,Menlo,monospace;font-size:13px"></textarea></label>
      <div id="pmsg"></div></section>
    <section class="card flush"><div class="card-head"><h2><span class="stepnum">3</span>Check the items</h2><span class="small muted">Click any cell to fix it</span></div>
      <div class="table-wrap"><table><thead><tr><th>#</th><th>Their PR no.</th><th>Description</th><th>Attribute</th><th>UoM</th><th class="right">Qty</th><th>Our item code</th><th></th></tr></thead>
      <tbody id="plines"></tbody></table></div>
      <div style="padding:12px 16px"><button type="button" class="btn sm" data-act="rowadd">${U.icon('plus', 16)} Add a line by hand</button></div></section>
    <div class="note amber">Added to the quotation automatically: valid ${esc(settings.quote_valid_days ?? 10)} days · ${esc(settings.credit_days ?? 30)} days credit · delivery ${esc(settings.delivery_terms || '')}. Items without a code get a new Crownkey item code.</div>
    <div class="row end"><a class="btn" href="#/rfqs">Cancel</a><button class="btn" data-act="saverfq" data-mode="save">Save RFQ only</button><button class="btn primary" data-act="saverfq" data-mode="quote">Save &amp; make quotation →</button></div>`;
  };
  A.rowadd = () => { const tb = $('#plines'); tb.insertAdjacentHTML('beforeend', lineRowNew({ uom: 'NOS', qty: 1 }, tb.children.length + 1)); };
  A.rowdel = (el) => el.closest('tr').remove();
  A.saverfq = async (el) => {
    const v = (n) => ($(`[name=${n}]`) || {}).value || '';
    const lines = $$('#plines tr').map((tr, i) => {
      const o = { line_no: i + 1 };
      $$('[data-f]', tr).forEach((x) => (o[x.dataset.f] = x.value.trim()));
      o.qty = U.num(o.qty);
      return o;
    }).filter((o) => o.description);
    if (!lines.length) throw new Error('Add at least one item line (paste the table, pick from item list, or "Add a line by hand").');
    let customer_id = v('customer_id');
    if (customer_id === '__new' || !customer_id) {
      const name = v('new_customer').trim(); if (!name) throw new Error('Type the new customer name.');
      customer_id = U.uuid(); await DB.insert('customers', { id: customer_id, name }); S.d.customers.push({ id: customer_id, name });
    }
    const job = { id: U.uuid(), rfq_no: v('rfq_no').trim(), customer_id, contact: v('contact').trim(), rfq_date: v('rfq_date') || U.today(), deadline: v('deadline').trim(),
      gst_rate: U.num(S.set.gst_rate), valid_days: U.num(S.set.quote_valid_days ?? 10), credit_days: U.num(S.set.credit_days ?? 30), delivery_terms: S.set.delivery_terms || '' };
    const shouldMakeQuote = el.dataset.mode === 'quote' || lines.some((l) => U.num(l.price) > 0);
    if (shouldMakeQuote) { job.quote_no = await DB.rpc('next_doc_no', { p_kind: 'quote' }); job.quote_date = U.today(); }
    const rows = [];
    for (const l of lines) {
      const item_id = await ensureItem(l); const it = byId('items', item_id) || {};
      const linePrice = l.price !== undefined && l.price !== '' && U.num(l.price) > 0 ? U.num(l.price) : U.num(it.sell_price);
      const lineCost = l.cost !== undefined && l.cost !== '' && U.num(l.cost) > 0 ? U.num(l.cost) : U.num(it.buy_price);
      const lineSup = l.supplier_id || it.supplier_id || null;
      rows.push({ id: U.uuid(), job_id: job.id, item_id, line_no: l.line_no, pr_no: l.pr_no, description: l.description, attribute: l.attribute, uom: l.uom || 'NOS', qty: l.qty,
        cost: lineCost, price: linePrice, supplier_id: lineSup });
    }
    await DB.insert('jobs', job); await DB.insert('job_items', rows);
    await log(`saved ${job.rfq_no || 'an RFQ'} (${rows.length} items)${job.quote_no ? ' → ' + job.quote_no : ''}`);
    toast(job.quote_no ? 'Saved — quotation ' + job.quote_no + ' ready for prices' : 'RFQ saved');
    go('#/job/' + job.id);
  };

  // =====================================================================
  //  JOB (quotation editor + everything after)
  // =====================================================================
  function itemRow(i, job, n) {
    const adm = isAdmin(); const lot = !job.po_no && !i.stock_lot_id ? C.lotFor(i) : null;
    const code = C.itemCode(i.item_id);
    const stockCell = i.stock_lot_id ? `<span class="chip returned">From stock ${U.qty(i.stock_qty)}</span>${job.po_no ? '' : ` <button type="button" class="btn sm" data-act="nostock">Don't use</button>`}`
      : lot ? `<button type="button" class="btn sm" data-act="usestock" data-lot="${lot.id}" data-lotqty="${U.num(lot.qty)}" data-lotcost="${U.num(lot.unit_cost)}">In stock: ${U.qty(lot.qty)} · use</button>` : '';
    return `<tr data-id="${i.id}"${i._new ? ' data-new="1"' : ''}>
      <td class="muted">${n}</td>
      <td><input class="cell" data-f="code" list="itemcodes" value="${esc(code)}" placeholder="new code" aria-label="Item code" style="width:110px;font-size:13px;font-weight:700;color:var(--primary)"><input type="hidden" data-f="item_id" value="${esc(i.item_id || '')}">
        <input class="cell small" data-f="pr_no" value="${esc(i.pr_no || '')}" placeholder="their PR no." aria-label="Their PR no." style="width:110px;font-size:12px;color:var(--muted)"></td>
      <td><input class="cell" data-f="description" value="${esc(i.description || '')}" aria-label="Description" style="min-width:190px;font-weight:600"><input class="cell small" data-f="attribute" value="${esc(i.attribute || '')}" aria-label="Attribute" style="min-width:190px;color:var(--muted)">
        ${stockCell ? `<div class="row" style="gap:6px;margin-top:4px">${stockCell}</div>` : ''}<input type="hidden" data-f="stock_lot_id" value="${esc(i.stock_lot_id || '')}"><input type="hidden" data-f="stock_qty" value="${esc(U.num(i.stock_qty))}"></td>
      <td><input class="cell" data-f="uom" value="${esc(i.uom || 'NOS')}" aria-label="Unit" style="width:56px"></td>
      <td><input class="cell num" data-f="qty" value="${esc(U.num(i.qty))}" inputmode="decimal" aria-label="Quantity" style="width:72px"></td>
      ${job.po_no ? `<td style="text-align:center"><input type="checkbox" data-f="awarded" ${i.awarded !== false ? 'checked' : ''} aria-label="Ordered" style="width:20px;height:20px;accent-color:var(--primary)"></td>
        <td><input class="cell num box" data-f="deliver_qty" value="${esc(C.dqty(i))}" inputmode="decimal" aria-label="Qty delivered" style="width:80px"></td>` : ''}
      ${adm ? `<td class="private"><input class="cell num" data-f="cost" value="${esc(U.num(i.cost) || '')}" inputmode="decimal" aria-label="Buy price" style="width:80px" ${i.stock_lot_id ? 'readonly' : ''}></td>
        <td class="private"><select class="cell" data-f="supplier_id" aria-label="Supplier" style="width:120px">${supOptions(i.supplier_id, i.stock_lot_id ? 'Our stock' : '—')}</select></td>` : ''}
      <td><input class="cell num box" data-f="price" value="${esc(U.num(i.price) || '')}" inputmode="decimal" aria-label="Unit price" style="width:92px"></td>
      <td class="num strong" data-out="amt">${U.money(C.line(i))}</td>
      ${adm ? `<td class="private num" data-out="margin"></td>` : ''}
      <td><button type="button" class="iconbtn" data-act="jobdelline" aria-label="Remove line">${U.icon('trash')}</button></td></tr>`;
  }
  function readJobForm() {
    const j = {}; $$('[data-j]').forEach((el) => (j[el.dataset.j] = el.type === 'checkbox' ? el.checked : el.value));
    const rows = $$('#jitems tr[data-id]').map((tr, idx) => {
      const o = { id: tr.dataset.id, _new: !!tr.dataset.new, line_no: idx + 1 };
      $$('[data-f]', tr).forEach((x) => { o[x.dataset.f] = x.type === 'checkbox' ? x.checked : x.value; });
      ['qty', 'price', 'stock_qty'].forEach((k) => (o[k] = U.num(o[k])));
      if (o.cost !== undefined) o.cost = U.num(o.cost);
      if (o.deliver_qty !== undefined) o.deliver_qty = o.deliver_qty === '' ? null : U.num(o.deliver_qty);
      return o;
    });
    return { j, rows };
  }
  function calcJob() {
    const tb = $('#jitems'); if (!tb) return;
    const adm = isAdmin(); const job = byId('jobs', tb.dataset.job);
    const rate = U.num(($('[data-j=gst_rate]') || {}).value ?? C.rate(job));
    let sub = 0, cost = 0, isub = 0;
    $$('tr[data-id]', tb).forEach((tr) => {
      const g = (f) => { const x = $(`[data-f=${f}]`, tr); return x ? (x.type === 'checkbox' ? x.checked : U.num(x.value)) : null; };
      const qty = g('qty'), price = g('price'), c = g('cost'); const amt = U.r2(qty * price);
      sub += amt; if (c !== null) cost += qty * c;
      $('[data-out=amt]', tr).textContent = U.money(amt);
      if (adm) { const mg = $('[data-out=margin]', tr); mg.textContent = price ? U.pct((price - (c || 0)) / price) : '—'; mg.style.color = price && c > price ? 'var(--red)' : 'var(--green)'; }
      if (job && job.po_no && g('awarded')) { const dq = $('[data-f=deliver_qty]', tr); isub += U.r2((dq && dq.value !== '' ? U.num(dq.value) : qty) * price); }
    });
    sub = U.r2(sub); const gst = U.r2(sub * rate / 100);
    const set = (id, v) => { const el = $('#' + id); if (el) el.textContent = v; };
    set('t-sub', U.money(sub)); set('t-gst', U.money(gst)); set('t-tot', U.money(sub + gst)); set('t-rate', rate);
    set('t-cost', U.money(cost)); set('t-profit', U.money(sub - cost) + (sub ? ' (' + U.pct((sub - cost) / sub) + ')' : ''));
    if (job && job.po_no) { isub = U.r2(isub); const ig = U.r2(isub * rate / 100); set('t-isub', U.money(isub)); set('t-igst', U.money(ig)); set('t-itot', U.money(isub + ig)); }
  }
  P.job = (id) => {
    const job = byId('jobs', id); if (!job) return `<div class="card empty">This job was not found. <a href="#/rfqs">Back to RFQs</a></div>`;
    const adm = isAdmin(); const items = C.items(id); const s = C.status(job);
    const T = C.totals(job); const pays = S.d.payments.filter((p) => p.job_id === id); const cns = C.cns(id);
    after((root) => {
      const tb = $('#jitems', root);
      root.addEventListener('input', (e) => { if (e.target.closest('#jitems') || e.target.dataset.j === 'gst_rate') calcJob(); });
      tb.addEventListener('change', (e) => {
        if (e.target.dataset.f !== 'code') return;
        const tr = e.target.closest('tr'); const it = S.d.items.find((x) => x.code.toLowerCase() === e.target.value.trim().toLowerCase());
        if (!it) { $('[data-f=item_id]', tr).value = ''; return; }
        const setf = (f, v) => { const x = $(`[data-f=${f}]`, tr); if (x && v !== undefined && v !== null && v !== '') x.value = v; };
        $('[data-f=item_id]', tr).value = it.id; setf('description', it.description); setf('attribute', it.attribute); setf('uom', it.uom);
        setf('cost', U.num(it.buy_price) || ''); setf('price', U.num(it.sell_price) || ''); setf('supplier_id', it.supplier_id || '');
        calcJob();
      });
      calcJob();
    });
    const actions = [
      !job.quote_no ? `<button class="btn" data-act="makequote">Make quotation (get QT no.)</button>` : '',
      `<button class="btn primary" data-act="savejob">Save</button>`,
      job.quote_no ? `<a class="btn" href="#/print/quote/${id}" data-act="saveandgo" data-to="#/print/quote/${id}">${U.icon('print', 16)} Quotation PDF</a>` : '',
      job.quote_no && !job.po_no && !job.lost ? `<button class="btn" data-act="togglesent">${job.quote_sent ? 'Mark as not sent' : 'Mark as sent'}</button>` : '',
      job.quote_no && !job.po_no && !job.lost ? `<a class="btn gold" href="#/job/${id}/po" data-act="saveandgo" data-to="#/job/${id}/po">PO received? Enter PO →</a>` : '',
    ].join('');
    const money = job.invoice_no ? (() => {
      const inv = C.invTotal(job), cr = C.credits(job), pd = C.paid(job), bal = C.balance(job);
      return `<section class="card stack"><div class="spread"><h2>Invoice, delivery &amp; payment</h2><div class="row">
        <a class="btn sm" href="#/print/invoice/${id}">${U.icon('print', 16)} Invoice ${esc(job.invoice_no)}</a>
        <a class="btn sm" href="#/print/dn/${id}">${U.icon('print', 16)} Delivery note ${esc(job.dn_no || '')}</a>
        <button class="btn sm" data-act="toggledelivered">${job.delivered ? '✓ Delivered — undo' : 'Mark as delivered'}</button>
        <a class="btn sm" href="#/returns/new/${id}">Return / not accepted</a>
        ${bal > 0.005 ? `<a class="btn sm gold" href="#/payments?job=${id}">Mark payment received</a>` : ''}</div></div>
        <div class="grid" style="grid-template-columns:repeat(auto-fit,minmax(150px,1fr))">
          ${kpi('Invoice total', U.money(inv), 'delivered goods')} ${kpi('Credit notes', U.money(cr), cns.length + ' note(s)')}
          ${kpi('Received', U.money(pd), pays.length + ' payment(s)')} ${kpi('Balance', U.money(bal), 'due ' + U.date(job.due_date), s.overdue ? 'red' : bal <= 0.005 ? 'green' : 'amber')}</div>
        ${pays.length || cns.length ? `<div class="table-wrap"><table><thead><tr><th>Date</th><th>What</th><th>Reference</th><th class="right">Amount</th><th></th></tr></thead><tbody>
          ${pays.map((p) => `<tr><td>${U.date(p.pay_date)}</td><td><span class="chip paid">Payment</span> ${esc(p.method || '')}</td><td>${esc(p.reference || '')}</td><td class="num">${U.money(p.amount)}</td><td>${adm ? `<button class="iconbtn" data-act="delpay" data-id="${p.id}" aria-label="Delete payment">${U.icon('trash')}</button>` : ''}</td></tr>`).join('')}
          ${cns.map((c) => `<tr><td>${U.date(c.cn_date)}</td><td><span class="chip returned">Credit note</span> ${esc(c.reason || '')}</td><td><a href="#/print/cn/${c.id}">${esc(c.cn_no)}</a></td><td class="num">${U.money(C.cnTotals(c).total)}</td><td></td></tr>`).join('')}
        </tbody></table></div>` : ''}
        <p class="small muted" style="margin:0">The invoice and delivery note show only the quantity in "Delivered". Change it below and press Save if the customer did not take everything. Anything returned after delivery → "Return / not accepted" makes a credit note.</p>
      </section>`;
    })() : '';
    return head(C.title(job), `<a href="#/rfqs">RFQs</a> / ${esc(job.rfq_no || '')}`, actions, C.chip(job)) + itemDatalist() + `
    ${money}
    <div class="grid" style="grid-template-columns:repeat(auto-fit,minmax(320px,1fr));align-items:start">
      <section class="card stack"><h2>Details</h2><div class="grid" style="grid-template-columns:repeat(auto-fit,minmax(170px,1fr))">
        ${field('Customer', `<select class="input" data-j="customer_id">${custOptions(job.customer_id)}</select>`)}
        ${field('Contact person', `<input class="input" data-j="contact" value="${esc(job.contact || '')}">`)}
        ${field('Their RFQ no.', `<input class="input" data-j="rfq_no" value="${esc(job.rfq_no || '')}">`)}
        ${field('Received on', `<input class="input" type="date" data-j="rfq_date" value="${esc(job.rfq_date || '')}">`)}
        ${field('Deadline', `<input class="input" data-j="deadline" value="${esc(job.deadline || '')}">`)}
        ${job.quote_no ? field('Quotation date', `<input class="input" type="date" data-j="quote_date" value="${esc(job.quote_date || '')}">`) : ''}
        ${job.po_no ? field('Their PO no.', `<input class="input" data-j="po_no" value="${esc(job.po_no)}">`) + field('PO date', `<input class="input" type="date" data-j="po_date" value="${esc(job.po_date || '')}">`)
          + field('Invoice / delivery date', `<input class="input" type="date" data-j="invoice_date" value="${esc(job.invoice_date || '')}">`) : ''}
      </div>${field('Notes (only for us)', `<input class="input" data-j="notes" value="${esc(job.notes || '')}">`)}</section>
      <section class="card stack"><h2>Terms</h2><div class="grid" style="grid-template-columns:repeat(2,minmax(0,1fr))">
        ${field('Quote valid (days)', `<input class="input" type="number" min="0" data-j="valid_days" value="${esc(job.valid_days ?? S.set.quote_valid_days)}">`)}
        ${field('Credit term (days)', `<input class="input" type="number" min="0" data-j="credit_days" value="${esc(job.credit_days ?? S.set.credit_days)}">`)}
        ${field('Delivery', `<input class="input" data-j="delivery_terms" value="${esc(job.delivery_terms ?? S.set.delivery_terms ?? '')}">`)}
        ${field('GST %', `<input class="input" type="number" step="0.01" min="0" data-j="gst_rate" value="${esc(C.rate(job))}">`)}
      </div>${job.quote_no ? `<p class="small muted" style="margin:0">Valid until <b>${U.date(U.addDays(job.quote_date, job.valid_days ?? S.set.quote_valid_days))}</b>${job.due_date ? ` · payment due <b>${U.date(job.due_date)}</b>` : ''}</p>` : ''}</section>
    </div>
    <section class="card flush"><div class="card-head"><h2>Items &amp; prices</h2>${adm ? `<span class="small muted">Shaded columns (buy price, supplier, margin) are only for admins and never printed.</span>` : ''}</div>
      <div class="table-wrap"><table class="tight"><thead><tr><th>#</th><th>Code / their PR</th><th>Description / attribute</th><th>UoM</th><th class="right">Qty</th>
        ${job.po_no ? '<th>Ordered</th><th class="right">Delivered</th>' : ''}${adm ? '<th class="private">Buy price</th><th class="private">Supplier</th>' : ''}
        <th>Unit price (${cur()})</th><th class="right">Amount</th>${adm ? '<th class="private right">Margin</th>' : ''}<th></th></tr></thead>
      <tbody id="jitems" data-job="${id}">${items.map((i, n) => itemRow(i, job, n + 1)).join('')}</tbody></table></div>
      <div class="spread" style="padding:16px 20px;align-items:flex-start">
        <div class="stack" style="flex:1 1 260px"><button type="button" class="btn sm" data-act="jobaddline" style="align-self:flex-start">${U.icon('plus', 16)} Add line</button>
          ${adm ? `<div class="note amber" style="flex-direction:column;gap:4px"><b>Only admins see this</b><span>Our buying cost: <b>${cur()} <span id="t-cost"></span></b></span><span>Profit on this quote: <b>${cur()} <span id="t-profit"></span></b></span></div>` : ''}</div>
        <dl class="totals"><dt>Quotation subtotal</dt><dd id="t-sub"></dd><dt>GST <span id="t-rate"></span>%</dt><dd id="t-gst"></dd><dt class="grand">Quotation total ${cur()}</dt><dd class="grand" id="t-tot"></dd>
          ${job.po_no ? `<dt style="padding-top:12px">Invoice (delivered) subtotal</dt><dd style="padding-top:12px" id="t-isub"></dd><dt>GST</dt><dd id="t-igst"></dd><dt class="strong">Invoice total ${cur()}</dt><dd class="strong" id="t-itot"></dd>` : ''}</dl>
      </div></section>
    <div class="row end">
      ${!job.invoice_no ? `<button class="btn" data-act="togglelost">${job.lost ? 'Re-open this RFQ' : 'Mark as lost / cancelled'}</button>` : ''}
      ${adm ? `<button class="btn danger" data-act="deletejob">Delete job</button>` : ''}
      <button class="btn primary" data-act="savejob">Save</button></div>`;
  };
  A.jobaddline = () => {
    const tb = $('#jitems'); const job = byId('jobs', tb.dataset.job);
    tb.insertAdjacentHTML('beforeend', itemRow({ id: U.uuid(), _new: true, uom: 'NOS', qty: 1, awarded: true }, job, tb.children.length + 1));
    calcJob();
  };
  A.jobdelline = (el) => { const tr = el.closest('tr'); const tb = $('#jitems'); if (!tr.dataset.new) tb.dataset.deleted = (tb.dataset.deleted || '') + tr.dataset.id + ','; tr.remove(); calcJob(); };
  A.usestock = (el) => {
    const tr = el.closest('tr'); const qty = U.num($('[data-f=qty]', tr).value);
    $('[data-f=stock_lot_id]', tr).value = el.dataset.lot; $('[data-f=stock_qty]', tr).value = Math.min(qty, U.num(el.dataset.lotqty));
    const c = $('[data-f=cost]', tr); if (c) c.value = el.dataset.lotcost;
    const s = $('[data-f=supplier_id]', tr); if (s) s.value = '';
    el.outerHTML = `<span class="chip returned">From stock ${U.qty(Math.min(qty, U.num(el.dataset.lotqty)))}</span> <span class="small muted">Save to keep</span>`; calcJob();
  };
  A.nostock = (el) => { const tr = el.closest('tr'); $('[data-f=stock_lot_id]', tr).value = ''; $('[data-f=stock_qty]', tr).value = 0; el.parentElement.querySelector('.chip').textContent = 'Not using stock — save'; el.remove(); };

  async function saveJob(silent) {
    const job = byId('jobs', $('#jitems').dataset.job);
    const { j, rows } = readJobForm();
    if (rows.some((r) => !String(r.description || '').trim())) throw new Error('Every line needs a description (or remove the empty line).');
    const patch = {
      customer_id: j.customer_id, contact: j.contact, rfq_no: j.rfq_no, rfq_date: j.rfq_date || null, deadline: j.deadline, notes: j.notes,
      valid_days: U.num(j.valid_days), credit_days: U.num(j.credit_days), delivery_terms: j.delivery_terms, gst_rate: U.num(j.gst_rate), updated_at: new Date().toISOString(),
    };
    if (j.quote_date !== undefined) patch.quote_date = j.quote_date || null;
    if (j.po_no !== undefined) { patch.po_no = j.po_no; patch.po_date = j.po_date || null; patch.invoice_date = j.invoice_date || null; patch.due_date = j.invoice_date ? U.addDays(j.invoice_date, patch.credit_days) : null; }
    for (const r of rows) r.item_id = await ensureItem({ item_id: r.item_id, code: r.code, description: r.description, attribute: r.attribute, uom: r.uom, cost: r.cost, price: r.price, supplier_id: r.supplier_id });
    await DB.update('jobs', job.id, patch);
    for (const r of rows) {
      const row = { item_id: r.item_id, line_no: r.line_no, pr_no: r.pr_no, description: r.description.trim(), attribute: r.attribute, uom: r.uom, qty: r.qty, price: r.price,
        stock_lot_id: r.stock_lot_id || null, stock_qty: r.stock_lot_id ? r.stock_qty : 0 };
      if (r.cost !== undefined) { row.cost = r.cost; row.supplier_id = r.supplier_id || null; }
      if (r.awarded !== undefined) row.awarded = !!r.awarded;
      if (r.deliver_qty !== undefined) row.deliver_qty = r.deliver_qty;
      if (r._new) await DB.insert('job_items', Object.assign({ id: r.id, job_id: job.id, awarded: true }, row));
      else await DB.update('job_items', r.id, row);
    }
    for (const delId of ($('#jitems').dataset.deleted || '').split(',').filter(Boolean)) await DB.remove('job_items', delId);
    await rememberPrices(rows.map((r) => ({ item_id: r.item_id, cost: r.cost, price: r.price, supplier_id: r.supplier_id, stock_lot_id: r.stock_lot_id })));
    if (!silent) { await log(`updated ${C.title(job)}`); toast('Saved'); }
    return job;
  }
  A.savejob = async () => { await saveJob(); rerender(); };
  A.saveandgo = async (el, ev) => { ev.preventDefault(); await saveJob(true); go(el.dataset.to); };
  A.makequote = async () => {
    const job = await saveJob(true);
    const no = await DB.rpc('next_doc_no', { p_kind: 'quote' });
    await DB.update('jobs', job.id, { quote_no: no, quote_date: U.today() }); await log(`made quotation ${no}`); toast('Quotation ' + no + ' created'); rerender();
  };
  A.togglesent = async () => { const job = await saveJob(true); await DB.update('jobs', job.id, { quote_sent: !job.quote_sent }); if (!job.quote_sent) await log(`sent ${job.quote_no} to ${custName(job.customer_id)}`); rerender(); };
  A.togglelost = async () => { const job = await saveJob(true); await DB.update('jobs', job.id, { lost: !job.lost }); rerender(); };
  A.toggledelivered = async () => { const job = await saveJob(true); await DB.update('jobs', job.id, { delivered: !job.delivered }); if (!job.delivered) await log(`delivered ${job.dn_no || job.po_no}`); rerender(); };
  A.deletejob = async () => {
    const job = byId('jobs', $('#jitems').dataset.job);
    if (!confirmBox(`Delete ${C.title(job)} and everything linked to it (items, payments, credit notes)? This cannot be undone.`)) return;
    for (const cn of C.cns(job.id)) await DB.remove('credit_notes', cn.id);
    await DB.remove('jobs', job.id); await log(`deleted ${C.title(job)}`); toast('Deleted'); go('#/rfqs');
  };
  A.delpay = async (el) => { if (!confirmBox('Delete this payment?')) return; await DB.remove('payments', el.dataset.id); toast('Payment deleted'); rerender(); };

  // =====================================================================
  //  PO → INVOICE + DELIVERY NOTE
  // =====================================================================
  P.po = (id) => {
    const job = byId('jobs', id); if (!job) return '<div class="card empty">Not found.</div>';
    if (job.po_no) return head('PO ' + job.po_no, `<a href="#/job/${id}">${esc(C.title(job))}</a> / PO`) + `<div class="card stack"><div class="note green">${U.icon('check')} This PO is already entered. Invoice ${esc(job.invoice_no)} and delivery note ${esc(job.dn_no)} were created.</div>
      <div class="row"><a class="btn" href="#/print/invoice/${id}">Invoice PDF</a><a class="btn" href="#/print/dn/${id}">Delivery note PDF</a><a class="btn primary" href="#/job/${id}">Open the job</a></div></div>`;
    const items = C.items(id);
    after((root) => {
      const calc = () => {
        let sub = 0;
        $$('#poitems tr', root).forEach((tr) => {
          const on = $('[name=aw]', tr).checked; const dq = U.num($('[name=dq]', tr).value); const p = U.num(tr.dataset.price);
          const amt = on ? U.r2(dq * p) : 0; sub += amt; tr.style.opacity = on ? 1 : 0.5; $('[data-out]', tr).textContent = on ? U.money(amt) : 'not ordered';
        });
        sub = U.r2(sub); const g = U.r2(sub * C.rate(job) / 100);
        $('#po-sub', root).textContent = U.money(sub); $('#po-gst', root).textContent = U.money(g); $('#po-tot', root).textContent = U.money(sub + g);
        $('#po-count', root).textContent = $$('#poitems [name=aw]:checked', root).length + ' of ' + items.length + ' items ordered';
      };
      root.addEventListener('input', calc); root.addEventListener('change', calc); calc();
    });
    return head('PO received for ' + C.title(job), `<a href="#/job/${id}">${esc(C.title(job))}</a> / Purchase order`) + `
    <div class="cols"><div class="wide stack">
      <section class="card stack"><h2>1 · Type their PO details</h2><div class="grid">
        ${field('Customer PO number *', `<input class="input" id="po_no" required style="border:2px solid var(--primary);font-weight:700" placeholder="e.g. PO-2026-04412">`)}
        ${field('PO date', `<input class="input" type="date" id="po_date" value="${U.today()}">`)}
        ${field('Invoice & delivery date', `<input class="input" type="date" id="inv_date" value="${U.today()}">`)}
      </div><p class="small muted" style="margin:0">Payment due ${esc(job.credit_days ?? S.set.credit_days)} days after the invoice date. Delivery: ${esc(job.delivery_terms || '')}.</p></section>
      <section class="card flush"><div class="card-head"><h2>2 · Tick what they ordered &amp; the qty you deliver</h2><span class="chip po" id="po-count"></span></div>
        <div class="table-wrap"><table><thead><tr><th>Ordered</th><th>Item</th><th class="right">Qty quoted</th><th class="right">Qty delivered</th><th class="right">Unit price</th><th class="right">Amount</th></tr></thead>
        <tbody id="poitems">${items.map((i) => `<tr data-id="${i.id}" data-price="${U.num(i.price)}">
          <td><input type="checkbox" name="aw" ${i.awarded !== false ? 'checked' : ''} aria-label="Ordered: ${esc(i.description)}" style="width:22px;height:22px;accent-color:var(--primary)"></td>
          <td><b>${esc(i.description)}</b><div class="small muted">${esc(C.itemCode(i.item_id))}${i.pr_no ? ' · ' + esc(i.pr_no) : ''}</div></td>
          <td class="num">${U.qty(i.qty)} ${esc(i.uom || '')}</td>
          <td><input class="cell num box" name="dq" value="${esc(C.dqty(i))}" inputmode="decimal" aria-label="Qty delivered" style="width:90px;margin-left:auto;display:block"></td>
          <td class="num">${U.price(i.price)}</td><td class="num strong" data-out="1"></td></tr>`).join('')}</tbody></table></div>
        <div class="row end" style="padding:16px 20px"><dl class="totals"><dt>Subtotal</dt><dd id="po-sub"></dd><dt>GST ${C.rate(job)}%</dt><dd id="po-gst"></dd><dt class="grand">Invoice total ${cur()}</dt><dd class="grand" id="po-tot"></dd></dl></div>
      </section></div>
      <aside class="side panel-dark"><h2>3 · Confirm — the app makes:</h2>
        <ul style="margin:0;padding-left:18px;display:flex;flex-direction:column;gap:8px;font-size:14px"><li>Invoice (only the delivered goods)</li><li>Delivery note with the same number</li><li>Shopping list per supplier</li><li>Payment due date and reminder on the dashboard</li></ul>
        <button class="btn gold block" data-act="confirmpo" data-id="${id}">Confirm PO &amp; create documents</button></aside></div>`;
  };
  A.confirmpo = async (el) => {
    const job = byId('jobs', el.dataset.id);
    const po_no = $('#po_no').value.trim(); if (!po_no) { $('#po_no').focus(); throw new Error("Type the customer's PO number."); }
    const lines = $$('#poitems tr').map((tr) => ({ id: tr.dataset.id, awarded: $('[name=aw]', tr).checked, deliver_qty: U.num($('[name=dq]', tr).value) }));
    if (!lines.some((l) => l.awarded)) throw new Error('Tick at least one ordered item.');
    const inv_date = $('#inv_date').value || U.today();
    const invoice_no = await DB.rpc('next_doc_no', { p_kind: 'invoice' });
    const dn_no = 'DN' + invoice_no.slice(invoice_no.indexOf('-'));
    for (const l of lines) await DB.update('job_items', l.id, { awarded: l.awarded, deliver_qty: l.awarded ? l.deliver_qty : 0 });
    await DB.update('jobs', job.id, { po_no, po_date: $('#po_date').value || U.today(), invoice_no, invoice_date: inv_date, dn_no, due_date: U.addDays(inv_date, job.credit_days ?? S.set.credit_days), quote_sent: true, updated_at: new Date().toISOString() });
    for (const i of C.items(job.id)) {
      const l = lines.find((x) => x.id === i.id);
      if (l && l.awarded && i.stock_lot_id && U.num(i.stock_qty) > 0) {
        const lot = byId('stock_lots', i.stock_lot_id);
        if (lot) await DB.update('stock_lots', lot.id, { qty: Math.max(0, U.r2(U.num(lot.qty) - Math.min(U.num(i.stock_qty), l.deliver_qty))) });
      }
    }
    await log(`entered PO ${po_no} → ${invoice_no} + ${dn_no}`);
    toast(`Invoice ${invoice_no} and delivery note ${dn_no} created`);
    go('#/job/' + job.id);
  };

  // =====================================================================
  //  PRINTABLE DOCUMENTS (Print → Save as PDF)
  // =====================================================================
  function docHead(title) {
    const st = S.set;
    const line = [st.address, st.phone, st.email, st.tin ? 'TIN ' + st.tin : ''].filter(Boolean).join(' · ');
    return `<div class="dhead"><div class="co">${st.logo ? `<img src="${esc(st.logo)}" alt="">` : U.crown(44)}<div><div class="cname">${esc(st.company_name || 'Crownkey Pvt Ltd')}</div><div class="cline">${esc(line || '[Add your address, phone and TIN in Settings]')}</div></div></div>
      <div class="dtitle">${esc(title)}</div></div>`;
  }
  function custBlock(label, job) {
    const c = byId('customers', job.customer_id) || {};
    return `<div><div class="lbl">${label}</div><div style="font-size:15px;font-weight:700;margin-top:3px">${esc(c.name || '')}</div>
      ${job.contact || c.contact ? `<div>Attn: ${esc(job.contact || c.contact)}</div>` : ''}${c.address ? `<div style="color:#5B6577">${esc(c.address)}</div>` : ''}${c.tin ? `<div style="color:#5B6577">TIN ${esc(c.tin)}</div>` : ''}</div>`;
  }
  const bankBox = (ref) => { const st = S.set; return `<div class="box" style="font-size:11.5px;color:#5B6577;display:flex;flex-direction:column;gap:2px"><b style="color:#1A2233">Bank details</b>
    <span>${esc(st.bank_name || '[Bank name]')} · ${esc(st.bank_account_name || st.company_name || '')}</span><span>Account no. ${esc(st.bank_account_no || '[Account number]')}</span>${ref ? `<span>Reference: ${esc(ref)}</span>` : ''}</div>`; };
  const sig = () => `<div class="sig">For ${esc(S.set.company_name || '')}</div>`;
  const desc = (i) => `<b>${esc(i.description)}</b>${i.attribute ? `<br><span style="color:#5B6577;font-size:11px">${esc(i.attribute)}</span>` : ''}`;

  P.print = (kind, id) => {
    let html = '', name = '', back = '';
    const st = S.set;
    if (kind === 'cn') {
      const cn = byId('credit_notes', id); if (!cn) return '<div class="card empty">Not found.</div>';
      const job = byId('jobs', cn.job_id) || {}; const its = C.cnItems(cn.id); const t = C.cnTotals(cn);
      const prevCredits = U.r2(C.cns(job.id).filter((x) => x.cn_date < cn.cn_date || (x.cn_date === cn.cn_date && x.created_at < cn.created_at)).reduce((s, x) => s + C.cnTotals(x).total, 0));
      name = cn.cn_no; back = '#/job/' + job.id;
      html = docHead('CREDIT NOTE') + `<div class="dbody"><div class="meta">${custBlock('CREDIT TO', job)}
        <dl><dt>Credit note no.</dt><dd><b>${esc(cn.cn_no)}</b></dd><dt>Date</dt><dd>${U.date(cn.cn_date)}</dd><dt>Against invoice</dt><dd><b>${esc(job.invoice_no || '')}</b></dd><dt>Your PO</dt><dd>${esc(job.po_no || '')}</dd><dt>Delivery note</dt><dd>${esc(job.dn_no || '')}</dd></dl></div>
        <table style="margin-top:18px"><thead><tr><th>#</th><th>Item code</th><th>Description</th><th>Reason</th><th style="text-align:right">Qty</th><th style="text-align:right">Unit price</th><th style="text-align:right">Credit (${cur()})</th></tr></thead>
        <tbody>${its.map((i, n) => `<tr><td>${n + 1}</td><td>${esc(C.itemCode(i.item_id))}</td><td>${desc(i)}</td><td>${esc(i.reason || cn.reason || '')}</td><td style="text-align:right">${U.qty(i.qty)} ${esc(i.uom || '')}</td><td style="text-align:right">${U.price(i.price)}</td><td style="text-align:right;font-weight:600">${U.money(U.r2(U.num(i.qty) * U.num(i.price)))}</td></tr>`).join('')}</tbody></table>
        <dl class="dtot"><dt>Subtotal</dt><dd>${U.money(t.sub)}</dd><dt>GST ${C.rate(job)}%</dt><dd>${U.money(t.gst)}</dd><dt class="g" style="background:var(--purple);color:#fff">TOTAL CREDIT ${cur()}</dt><dd class="g" style="background:var(--purple);color:#fff">${U.money(t.total)}</dd></dl>
        <div class="box" style="margin-top:20px;display:grid;grid-template-columns:1fr auto;gap:5px 16px;font-size:12.5px">
          <span style="color:#5B6577">Invoice ${esc(job.invoice_no || '')} total</span><span style="text-align:right">${U.money(C.invTotal(job))}</span>
          ${prevCredits ? `<span style="color:#5B6577">Earlier credit notes</span><span style="text-align:right">− ${U.money(prevCredits)}</span>` : ''}
          <span style="color:#5B6577">This credit note</span><span style="text-align:right">− ${U.money(t.total)}</span>
          <b>Invoice amount after credits</b><b style="text-align:right">${cur()} ${U.money(U.r2(C.invTotal(job) - prevCredits - t.total))}</b></div>
        <p style="font-size:11.5px;color:#5B6577;margin-top:12px">The goods above were returned / not accepted and collected back by ${esc(st.company_name || '')}. This credit is taken off the invoice above.</p></div>
        <div class="dfoot"><div class="sigs"><div><b>Goods handed back by — ${esc(custName(job.customer_id))}</b><span class="line"></span><span style="color:#5B6577">Name · Signature · Date</span></div>
        <div><b>For ${esc(st.company_name || '')}</b><span class="line"></span><span style="color:#5B6577">Authorised signature</span></div></div></div>`;
    } else {
      const job = byId('jobs', id); if (!job) return '<div class="card empty">Not found.</div>';
      back = '#/job/' + id;
      if (kind === 'quote') {
        const its = C.items(id); const t = C.totals(job); name = job.quote_no || 'Quotation';
        html = docHead('QUOTATION') + `<div class="dbody"><div class="meta">${custBlock('QUOTATION FOR', job)}
          <dl><dt>Quotation no.</dt><dd><b>${esc(job.quote_no || '')}</b></dd><dt>Date</dt><dd>${U.date(job.quote_date)}</dd>${job.rfq_no ? `<dt>Your ref.</dt><dd><b>${esc(job.rfq_no)}</b></dd>` : ''}<dt>Valid until</dt><dd><b>${U.date(U.addDays(job.quote_date, job.valid_days ?? st.quote_valid_days))}</b></dd></dl></div>
          <table style="margin-top:18px"><thead><tr><th>#</th><th>Item code</th><th>Description</th><th>UoM</th><th style="text-align:right">Qty</th><th style="text-align:right">Unit price</th><th style="text-align:right">Amount (${cur()})</th></tr></thead>
          <tbody>${its.map((i, n) => `<tr><td>${n + 1}</td><td>${esc(C.itemCode(i.item_id))}</td><td>${desc(i)}</td><td>${esc(i.uom || '')}</td><td style="text-align:right">${U.qty(i.qty)}</td><td style="text-align:right">${U.price(i.price)}</td><td style="text-align:right;font-weight:600">${U.money(C.line(i))}</td></tr>`).join('')}</tbody></table>
          <dl class="dtot"><dt>Subtotal</dt><dd>${U.money(t.sub)}</dd><dt>GST ${C.rate(job)}%</dt><dd>${U.money(t.gst)}</dd><dt class="g">TOTAL ${cur()}</dt><dd class="g">${U.money(t.total)}</dd></dl>
          <div class="terms"><div><span>VALIDITY</span><b>${esc(job.valid_days ?? st.quote_valid_days)} days</b></div><div><span>PAYMENT</span><b>${esc(job.credit_days ?? st.credit_days)} days credit</b></div><div><span>DELIVERY</span><b>${esc(job.delivery_terms || st.delivery_terms || '')}</b></div></div>
          ${st.quote_notes ? `<p style="font-size:11.5px;color:#5B6577;margin-top:12px">${esc(st.quote_notes)}</p>` : ''}</div>
          <div class="dfoot">${bankBox()}${sig()}</div>`;
      } else if (kind === 'invoice') {
        if (!job.invoice_no) return '<div class="card empty">No invoice yet — enter the PO first.</div>';
        const its = C.items(id).filter((i) => i.awarded !== false && C.dqty(i) > 0); const t = C.totals(job, true); name = job.invoice_no;
        html = docHead('TAX INVOICE') + `<div class="dbody"><div class="meta">${custBlock('BILL TO', job)}
          <dl><dt>Invoice no.</dt><dd><b>${esc(job.invoice_no)}</b></dd><dt>Invoice date</dt><dd>${U.date(job.invoice_date)}</dd><dt>Your PO</dt><dd><b>${esc(job.po_no || '')}</b></dd><dt>Our quotation</dt><dd>${esc(job.quote_no || '')}</dd><dt>Delivery note</dt><dd>${esc(job.dn_no || '')}</dd></dl></div>
          <div style="margin-top:14px;background:var(--amber-bg);color:var(--amber);border-radius:6px;padding:8px 12px;display:flex;justify-content:space-between;font-weight:600"><span>Payment terms: ${esc(job.credit_days ?? st.credit_days)} days credit</span><span>Please pay by ${U.date(job.due_date)}</span></div>
          <table style="margin-top:14px"><thead><tr><th>#</th><th>Item code</th><th>Description</th><th>UoM</th><th style="text-align:right">Qty</th><th style="text-align:right">Unit price</th><th style="text-align:right">Amount (${cur()})</th></tr></thead>
          <tbody>${its.map((i, n) => `<tr><td>${n + 1}</td><td>${esc(C.itemCode(i.item_id))}</td><td>${desc(i)}</td><td>${esc(i.uom || '')}</td><td style="text-align:right">${U.qty(C.dqty(i))}</td><td style="text-align:right">${U.price(i.price)}</td><td style="text-align:right;font-weight:600">${U.money(C.line(i, true))}</td></tr>`).join('')}</tbody></table>
          <div style="display:flex;justify-content:space-between;gap:20px;margin-top:10px"><p style="margin:0;flex:1;font-size:11.5px;color:#5B6577"><b style="color:#1A2233">Amount in words:</b><br>${esc(U.amountWords(t.total, st.currency_major || cur(), st.currency_minor || ''))}</p>
          <dl class="dtot" style="margin:0"><dt>Subtotal</dt><dd>${U.money(t.sub)}</dd><dt>GST ${C.rate(job)}%</dt><dd>${U.money(t.gst)}</dd><dt class="g">TOTAL DUE ${cur()}</dt><dd class="g">${U.money(t.total)}</dd></dl></div></div>
          <div class="dfoot">${bankBox(job.invoice_no)}${sig()}</div>`;
      } else if (kind === 'dn') {
        if (!job.dn_no) return '<div class="card empty">No delivery note yet — enter the PO first.</div>';
        const its = C.items(id).filter((i) => i.awarded !== false && C.dqty(i) > 0); name = job.dn_no;
        html = docHead('DELIVERY NOTE') + `<div class="dbody"><div class="meta">${custBlock('DELIVER TO', job)}
          <dl><dt>Delivery note no.</dt><dd><b>${esc(job.dn_no)}</b></dd><dt>Delivery date</dt><dd>${U.date(job.invoice_date)}</dd><dt>Your PO</dt><dd><b>${esc(job.po_no || '')}</b></dd><dt>Invoice</dt><dd>${esc(job.invoice_no || '')}</dd></dl></div>
          <table style="margin-top:18px"><thead><tr><th>#</th><th>Item code</th><th>Description</th><th>UoM</th><th style="text-align:right">Qty ordered</th><th style="text-align:right">Qty delivered</th><th>Received OK?</th></tr></thead>
          <tbody>${its.map((i, n) => `<tr><td>${n + 1}</td><td>${esc(C.itemCode(i.item_id))}</td><td>${desc(i)}</td><td>${esc(i.uom || '')}</td><td style="text-align:right">${U.qty(i.qty)}</td><td style="text-align:right;font-weight:700">${U.qty(C.dqty(i))}</td><td><span style="display:inline-block;width:15px;height:15px;border:1.5px solid #1A2233;border-radius:3px"></span></td></tr>`).join('')}</tbody></table>
          <p style="font-size:11.5px;color:#5B6577;margin-top:12px">Please check every item on delivery. Note any item not accepted below — it will be handled with a credit note.</p>
          <div class="box" style="height:70px;font-size:11px;color:#5B6577;border-style:dashed">Remarks / items not accepted:</div></div>
          <div class="dfoot"><div class="sigs"><div><b>Delivered by — ${esc(st.company_name || '')}</b><span class="line"></span><span style="color:#5B6577">Name · Signature · Date</span></div>
          <div><b>Received by — ${esc(custName(job.customer_id))}</b><span class="line"></span><span style="color:#5B6577">Name · Signature · Stamp · Date</span></div></div></div>`;
      }
    }
    after(() => { document.title = name; });
    return `<div class="printbar"><a class="btn" href="${back}">${U.icon('back', 16)} Back</a><span class="small muted hide-phone">Tip: in the print window choose "Save as PDF", paper A4.</span>
      <button class="btn primary" data-act="print">${U.icon('print', 16)} Print / Save as PDF</button></div><div class="docwrap"><div class="doc">${html}</div></div>`;
  };

  // =====================================================================
  //  RETURNS & CREDIT NOTES
  // =====================================================================
  P.returns = () => {
    const inv = jobsLive().filter((j) => j.invoice_no);
    const cns = S.d.credit_notes.slice().sort((a, b) => (a.cn_date < b.cn_date ? 1 : -1));
    after((root) => { $('#retjob', root).addEventListener('change', (e) => { if (e.target.value) go('#/returns/new/' + e.target.value); }); });
    return head('Returns & credit notes', 'Sales') + `
    <section class="card stack"><h2>Goods returned or not accepted?</h2>
      <p class="muted" style="margin:0">Pick the invoice. You choose for each item: send it back to the supplier, or keep it in our stock for the next RFQ. A credit note is made and the customer's balance goes down.</p>
      ${field('Which invoice?', `<select class="input" id="retjob" style="max-width:520px">${opt('', '— choose an invoice —')}${inv.map((j) => opt(j.id, `${j.invoice_no} · ${custName(j.customer_id)} · PO ${j.po_no || ''}`)).join('')}</select>`)}</section>
    <section class="card flush"><div class="card-head"><h2>Credit notes</h2></div><div class="table-wrap"><table>
      <thead><tr><th>Credit note</th><th>Invoice</th><th>Customer</th><th>Date</th><th>Goods went to</th><th class="right">Amount (${cur()})</th><th></th></tr></thead>
      <tbody>${cns.map((c) => { const j = byId('jobs', c.job_id) || {}; const its = C.cnItems(c.id);
        return `<tr><td><b>${esc(c.cn_no)}</b></td><td><a href="#/job/${j.id}">${esc(j.invoice_no || '')}</a></td><td>${esc(custName(j.customer_id))}</td><td>${U.date(c.cn_date)}</td>
        <td class="small">${its.map((i) => `${U.qty(i.qty)} × ${esc(i.description)} → ${i.action === 'stock' ? 'our stock' : esc(supName(i.supplier_id) || 'supplier')}`).join('<br>')}</td>
        <td class="num">${U.money(C.cnTotals(c).total)}</td><td><a class="btn sm" href="#/print/cn/${c.id}">PDF</a></td></tr>`; }).join('') || '<tr><td colspan="7" class="empty">No credit notes yet.</td></tr>'}</tbody></table></div></section>`;
  };
  P.newReturn = (jobId) => {
    const job = byId('jobs', jobId); if (!job || !job.invoice_no) return '<div class="card empty">Choose an invoiced job first. <a href="#/returns">Back</a></div>';
    const its = C.items(jobId).filter((i) => i.awarded !== false && C.dqty(i) > 0);
    after((root) => {
      const calc = () => {
        let sub = 0;
        $$('#retitems tr', root).forEach((tr) => {
          const q = U.num($('[name=rq]', tr).value); const amt = U.r2(q * U.num(tr.dataset.price)); sub += amt;
          $('[data-out]', tr).textContent = q ? U.money(amt) : '—';
          const sup = $('[name=act]', tr).value === 'supplier'; $('[name=sup]', tr).classList.toggle('hidden', !sup);
          tr.style.background = q ? 'var(--purple-bg)' : '';
        });
        sub = U.r2(sub); const g = U.r2(sub * C.rate(job) / 100);
        $('#r-sub', root).textContent = U.money(sub); $('#r-gst', root).textContent = U.money(g); $('#r-tot', root).textContent = U.money(sub + g);
        $('#r-bal', root).textContent = U.money(U.r2(C.balance(job) - sub - g));
      };
      root.addEventListener('input', calc); root.addEventListener('change', calc); calc();
    });
    return head('Return / not accepted', `<a href="#/returns">Returns</a> / ${esc(job.invoice_no)}`) + `
    <section class="card stack"><div class="grid">
      ${field('Invoice', `<input class="input" value="${esc(job.invoice_no + ' · ' + custName(job.customer_id) + ' · PO ' + (job.po_no || ''))}" readonly>`)}
      ${field('Return date', `<input class="input" type="date" id="cn_date" value="${U.today()}">`)}
      ${field('Main reason', `<input class="input" id="cn_reason" value="Not accepted by customer">`)}</div></section>
    <section class="card flush"><div class="card-head"><h2>Which goods came back?</h2><span class="small muted">Type the quantity for each item returned</span></div>
      <div class="table-wrap"><table><thead><tr><th>Item</th><th class="right">Delivered</th><th class="right">Already returned</th><th>Qty returned</th><th>Reason</th><th>What happens to the goods?</th><th class="right">Credit</th></tr></thead>
      <tbody id="retitems">${its.map((i) => { const done = C.returnedQty(i.id); return `<tr data-id="${i.id}" data-price="${U.num(i.price)}" data-max="${U.r2(C.dqty(i) - done)}">
        <td><b>${esc(i.description)}</b><div class="small muted">${esc(C.itemCode(i.item_id))} · ${U.price(i.price)} each</div></td><td class="num">${U.qty(C.dqty(i))}</td><td class="num">${done ? U.qty(done) : '—'}</td>
        <td><input class="cell num box" name="rq" inputmode="decimal" placeholder="0" aria-label="Qty returned: ${esc(i.description)}" style="width:80px"></td>
        <td><input class="cell" name="rr" placeholder="e.g. damaged" aria-label="Reason" style="min-width:140px"></td>
        <td><select class="cell box" name="act" aria-label="What happens to the goods"><option value="stock">Keep in our stock</option><option value="supplier">Back to supplier</option></select>
          <select class="cell hidden" name="sup" aria-label="Which supplier" style="margin-top:4px">${supOptions(i.supplier_id)}</select></td>
        <td class="num strong" data-out="1">—</td></tr>`; }).join('')}</tbody></table></div>
      <div class="spread" style="padding:16px 20px;align-items:flex-end"><p class="small muted" style="margin:0;max-width:440px">"Keep in our stock" adds the goods to Stock at our buying cost, ready for the next RFQ. "Back to supplier" puts them on the supplier return list in Purchases.</p>
        <dl class="totals"><dt>Credit before GST</dt><dd id="r-sub"></dd><dt>GST ${C.rate(job)}%</dt><dd id="r-gst"></dd><dt class="grand" style="color:var(--purple);border-color:var(--purple)">Credit note ${cur()}</dt><dd class="grand" id="r-tot" style="color:var(--purple);border-color:var(--purple)"></dd><dt>Balance after</dt><dd id="r-bal"></dd></dl></div></section>
    <div class="row end"><a class="btn" href="#/job/${jobId}">Cancel</a><button class="btn primary" data-act="createcn" data-id="${jobId}">Create credit note</button></div>`;
  };
  A.createcn = async (el) => {
    const job = byId('jobs', el.dataset.id);
    const lines = $$('#retitems tr').map((tr) => ({ ji: byId('job_items', tr.dataset.id), qty: U.num($('[name=rq]', tr).value), max: U.num(tr.dataset.max), reason: $('[name=rr]', tr).value.trim(), action: $('[name=act]', tr).value, supplier_id: $('[name=sup]', tr).value || null })).filter((l) => l.qty > 0);
    if (!lines.length) throw new Error('Type the quantity returned for at least one item.');
    const over = lines.find((l) => l.qty > l.max + 1e-9); if (over) throw new Error(`${over.ji.description}: only ${U.qty(over.max)} can be returned.`);
    const cn = { id: U.uuid(), cn_no: await DB.rpc('next_doc_no', { p_kind: 'cn' }), job_id: job.id, cn_date: $('#cn_date').value || U.today(), reason: $('#cn_reason').value.trim() };
    await DB.insert('credit_notes', cn);
    const rows = lines.map((l) => ({ id: U.uuid(), cn_id: cn.id, job_item_id: l.ji.id, item_id: l.ji.item_id || null, description: l.ji.description, attribute: l.ji.attribute, uom: l.ji.uom,
      qty: l.qty, price: U.num(l.ji.price), cost: U.num(l.ji.cost), reason: l.reason, action: l.action, supplier_id: l.action === 'supplier' ? (l.supplier_id || l.ji.supplier_id || null) : null }));
    await DB.insert('credit_note_items', rows);
    const lots = rows.filter((r) => r.action === 'stock').map((r) => ({ id: U.uuid(), item_id: r.item_id, description: r.description, attribute: r.attribute, uom: r.uom, qty: r.qty, qty_in: r.qty, unit_cost: r.cost, cn_item_id: r.id }));
    if (lots.length) await DB.insert('stock_lots', lots);
    await log(`made credit note ${cn.cn_no} for ${job.invoice_no}`);
    toast('Credit note ' + cn.cn_no + ' created'); go('#/print/cn/' + cn.id);
  };

  // =====================================================================
  //  ITEM LIST (our item codes + Excel import + 25–50 per page + search)
  // =====================================================================
  P._excelRows = [];
  P._excelSelected = [];
  P._excelFileName = '';
  P._itemSearch = '';
  P._itemPage = 1;
  P._itemPageSize = 50;

  function normMatchText(s) {
    return String(s || '').trim().toLowerCase().replace(/\s+/g, ' ');
  }

  function buildItemSearchBlob(item) {
    const sup = item.supplier_id ? supName(item.supplier_id) : '';
    return [item.code, item.description, item.attribute, item.category, item.uom, sup]
      .filter(Boolean)
      .join(' ')
      .toLowerCase();
  }

  // Uniform unbold, slightly smaller cell typography matching the UOM column across all item list columns
  const ITEM_CELL_STYLE = 'font-weight:400;font-size:13px';

  function renderItemRowsHtml(items, adm) {
    const used = (id) => S.d.job_items.filter((x) => x.item_id === id).length;
    if (!items.length) {
      return `<tr><td colspan="${adm ? 9 : 7}" class="empty" style="${ITEM_CELL_STYLE}">No matching items found.</td></tr>`;
    }
    return items.map((i) => {
      const stq = C.stockOf(i.id);
      const subParts = [i.attribute, i.category].filter(Boolean);
      return `<tr>
        <td style="${ITEM_CELL_STYLE}">${esc(i.code)}</td>
        <td style="${ITEM_CELL_STYLE}">${esc(i.description)}${subParts.length ? `<div style="${ITEM_CELL_STYLE};color:var(--muted)">${esc(subParts.join(' · '))}</div>` : ''}</td>
        <td style="${ITEM_CELL_STYLE}">${esc(i.uom || '')}</td>
        ${adm ? `<td class="num private" style="${ITEM_CELL_STYLE}">${U.num(i.buy_price) ? U.price(i.buy_price) : '—'}</td>` : ''}
        <td class="num" style="${ITEM_CELL_STYLE}">${U.num(i.sell_price) ? U.price(i.sell_price) : '—'}</td>
        ${adm ? `<td class="private" style="${ITEM_CELL_STYLE}">${esc(supName(i.supplier_id))}</td>` : ''}
        <td class="num" style="${ITEM_CELL_STYLE}">${stq ? `<span class="chip returned" style="${ITEM_CELL_STYLE}">${U.qty(stq)}</span>` : '—'}</td>
        <td class="num" style="${ITEM_CELL_STYLE}">${used(i.id)}×</td>
        <td style="${ITEM_CELL_STYLE}"><a class="btn sm" href="#/items?edit=${i.id}">Edit</a></td>
      </tr>`;
    }).join('');
  }

  function renderItemPaginationHtml(totalCount, page, pageSize) {
    const totalPages = Math.max(1, Math.ceil(totalCount / pageSize));
    const safePage = Math.min(Math.max(1, page), totalPages);
    const startIdx = totalCount ? (safePage - 1) * pageSize + 1 : 0;
    const endIdx = totalCount ? Math.min(totalCount, safePage * pageSize) : 0;

    return `
      <div class="spread" id="items-pager" style="padding:12px 16px;border-top:1px solid var(--line2);gap:12px">
        <div class="small muted" id="items-range">
          Showing ${startIdx}–${endIdx} of ${totalCount} (page ${safePage} of ${totalPages})
        </div>
        <div class="row" style="gap:8px">
          <label class="row small muted" style="gap:6px">
            Per page
            <select id="items-pagesize" class="input" style="width:auto;padding:6px 10px" aria-label="Items per page">
              ${[25, 50].map((n) => `<option value="${n}"${n === pageSize ? ' selected' : ''}>${n}</option>`).join('')}
            </select>
          </label>
          <button type="button" class="btn sm" data-act="itemspage" data-dir="prev" ${safePage <= 1 ? 'disabled' : ''}>← Prev</button>
          <button type="button" class="btn sm" data-act="itemspage" data-dir="next" ${safePage >= totalPages ? 'disabled' : ''}>Next →</button>
        </div>
      </div>`;
  }

  function evaluateExcelRows(rows) {
    const existingItems = (S.d && S.d.items) || [];
    const sheetDescCounts = {};
    const sheetCodeCounts = {};

    rows.forEach((r) => {
      const dKey = normMatchText(r.description);
      const cKey = normMatchText(r.code);
      if (dKey) sheetDescCounts[dKey] = (sheetDescCounts[dKey] || 0) + 1;
      if (cKey) sheetCodeCounts[cKey] = (sheetCodeCounts[cKey] || 0) + 1;
    });

    return rows.map((r) => {
      const reasons = [];
      const dKey = normMatchText(r.description);
      const aKey = normMatchText(r.attribute);
      const cKey = normMatchText(r.code);

      const matchedExisting = existingItems.filter((it) => {
        const sameCode = cKey && normMatchText(it.code) === cKey;
        const sameDesc = dKey && normMatchText(it.description) === dKey;
        return sameCode || sameDesc;
      });

      if (matchedExisting.length) {
        const codes = matchedExisting.map((x) => x.code).filter(Boolean).join(', ');
        reasons.push(`Matches existing item code/description${codes ? ' (' + codes + ')' : ''}`);
      }
      if (dKey && sheetDescCounts[dKey] > 1) {
        reasons.push(`Repeats description in sheet (${sheetDescCounts[dKey]}×)`);
      }
      if (cKey && sheetCodeCounts[cKey] > 1) {
        reasons.push(`Repeats item code in sheet (${sheetCodeCounts[cKey]}×)`);
      }

      const exactAttrMatch = existingItems.some(
        (it) => normMatchText(it.description) === dKey && normMatchText(it.attribute) === aKey
      );
      if (exactAttrMatch && !reasons.some((x) => x.startsWith('Matches existing'))) {
        reasons.push('Matches existing description + attribute');
      }

      return {
        ...r,
        warnings: reasons,
      };
    });
  }

  function parseExcelSheetToItems(workbook) {
    if (!workbook || !Array.isArray(workbook.SheetNames) || !workbook.SheetNames.length) return [];
    const firstSheetName = workbook.SheetNames[0];
    const sheet = workbook.Sheets[firstSheetName];
    if (!sheet) return [];

    // Read as 2D array first so any header layout or row shape works reliably
    const matrix = window.XLSX.utils.sheet_to_json(sheet, { header: 1, defval: '' });
    if (!matrix || !matrix.length) return [];

    const normHeader = (h) => String(h || '').trim().toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '');
    const headerAliases = {
      description: ['description', 'item', 'item_description', 'item_desc', 'desc', 'name', 'product', 'particulars'],
      code: ['code', 'item_code', 'our_code', 'sku', 'part_no', 'part_number', 'item_no'],
      attribute: ['attribute', 'attributes', 'spec', 'specification', 'specs', 'size', 'details', 'detail', 'model'],
      uom: ['uom', 'unit', 'unit_of_measure', 'units'],
      category: ['category', 'cat', 'group', 'type'],
      buy_price: ['buy_price', 'buy', 'last_buy', 'last_buy_price', 'cost', 'unit_cost', 'cost_price', 'purchase_price'],
      sell_price: ['sell_price', 'sell', 'last_sell', 'last_sell_price', 'price', 'unit_price', 'rate', 'selling_price'],
      supplier: ['supplier', 'supplier_name', 'usual_supplier', 'vendor'],
      notes: ['notes', 'note', 'remark', 'remarks'],
    };

    let headerRowIdx = -1;
    let colMap = {};

    for (let r = 0; r < Math.min(matrix.length, 15); r++) {
      const row = matrix[r] || [];
      const found = {};
      row.forEach((cell, cIdx) => {
        const nh = normHeader(cell);
        if (!nh) return;
        for (const [fieldKey, aliases] of Object.entries(headerAliases)) {
          if (aliases.includes(nh) && found[fieldKey] === undefined) {
            found[fieldKey] = cIdx;
          }
        }
      });
      if (found.description !== undefined || found.code !== undefined) {
        headerRowIdx = r;
        colMap = found;
        break;
      }
    }

    const supByName = (name) => {
      if (!name) return null;
      const target = String(name).trim().toLowerCase();
      const hit = ((S.d && S.d.suppliers) || []).find((s) => String(s.name || '').trim().toLowerCase() === target);
      return hit ? hit.id : null;
    };

    const startRow = headerRowIdx >= 0 ? headerRowIdx + 1 : 0;
    const mapped = [];

    for (let r = startRow; r < matrix.length; r++) {
      const row = matrix[r] || [];
      const getVal = (key, fallbackIdx) => {
        const idx = colMap[key] !== undefined ? colMap[key] : fallbackIdx;
        if (idx === undefined || idx < 0 || idx >= row.length) return '';
        const v = row[idx];
        return v === null || v === undefined ? '' : String(v).trim();
      };

      const description = headerRowIdx >= 0
        ? (getVal('description', -1) || getVal('code', -1))
        : (getVal('description', 1) || getVal('description', 0));
      if (!description) continue;

      const code = headerRowIdx >= 0 ? getVal('code', -1) : getVal('code', 0);
      const attribute = headerRowIdx >= 0 ? getVal('attribute', -1) : getVal('attribute', 2);
      const uom = (headerRowIdx >= 0 ? getVal('uom', -1) : getVal('uom', 3)) || 'NOS';
      const category = getVal('category', -1);
      const buyRaw = headerRowIdx >= 0 ? getVal('buy_price', -1) : getVal('buy_price', 4);
      const sellRaw = headerRowIdx >= 0 ? getVal('sell_price', -1) : getVal('sell_price', 5);
      const supRaw = headerRowIdx >= 0 ? getVal('supplier', -1) : getVal('supplier', 6);
      const notes = getVal('notes', -1);

      mapped.push({
        code: code === description ? '' : code,
        description,
        attribute,
        uom: uom.toUpperCase(),
        category,
        buy_price: U.num(buyRaw),
        sell_price: U.num(sellRaw),
        supplier_name: supRaw,
        supplier_id: supByName(supRaw),
        notes,
      });
    }

    return evaluateExcelRows(mapped);
  }

  function renderExcelPreviewHtml(rows) {
    if (!rows || !rows.length) return '';
    const adm = isAdmin();
    const selectedSet = new Set(P._excelSelected || []);
    const selectedCount = rows.filter((_, idx) => selectedSet.has(idx)).length;
    const warnCount = rows.filter((r) => r.warnings && r.warnings.length).length;

    return `
      <div class="card stack" id="excel-preview" style="border:2px solid var(--primary)">
        <div class="spread">
          <div>
            <h2 style="margin:0">Excel import preview (${rows.length} item${rows.length === 1 ? '' : 's'}${warnCount ? ` · ${warnCount} warning${warnCount === 1 ? '' : 's'}` : ''})</h2>
            <div class="small muted">Tick rows to select and delete unwanted or repeated items before importing.</div>
          </div>
          <div class="row">
            <button type="button" class="btn sm" data-act="selwarnexcel">Select warnings (${warnCount})</button>
            <button type="button" class="btn sm danger" data-act="delexcelselected" ${selectedCount ? '' : 'disabled'}>Delete selected (${selectedCount})</button>
            <button type="button" class="btn sm" data-act="cancelexcel">Cancel</button>
            <button type="button" class="btn sm primary" data-act="confirmexcel">${U.icon('check', 16)} Add ${rows.length} to item list</button>
          </div>
        </div>
        ${warnCount ? `<div class="note amber">${U.icon('info')} <b>Warning:</b> Some items match existing item codes/descriptions or repeat in the sheet. Tick them to select and delete, or keep them.</div>` : ''}
        <div class="table-wrap">
          <table>
            <thead>
              <tr>
                <th style="width:38px;text-align:center"><input type="checkbox" id="excel-select-all" aria-label="Select all preview rows" ${rows.length && selectedCount === rows.length ? 'checked' : ''} style="width:18px;height:18px;accent-color:var(--primary)"></th>
                <th>#</th>
                <th>Code</th>
                <th>Description</th>
                <th>Attribute</th>
                <th>UoM</th>
                <th>Status / warning</th>
                ${adm ? '<th class="right private">Buy price</th>' : ''}
                <th class="right">Sell price</th>
                ${adm ? '<th class="private">Supplier</th>' : ''}
                <th></th>
              </tr>
            </thead>
            <tbody>
              ${rows.map((r, idx) => {
                const hasWarn = r.warnings && r.warnings.length > 0;
                const isSel = selectedSet.has(idx);
                return `<tr style="${hasWarn ? 'background:var(--amber-bg)' : isSel ? 'background:var(--soft)' : ''}">
                  <td style="text-align:center"><input type="checkbox" class="excel-row-chk" data-idx="${idx}" ${isSel ? 'checked' : ''} aria-label="Select row ${idx + 1}" style="width:18px;height:18px;accent-color:var(--primary)"></td>
                  <td class="muted">${idx + 1}</td>
                  <td class="small"><b>${esc(r.code || 'Auto')}</b></td>
                  <td><b>${esc(r.description)}</b>${r.category ? `<div class="small muted">${esc(r.category)}</div>` : ''}</td>
                  <td class="small muted">${esc(r.attribute || '')}</td>
                  <td>${esc(r.uom || 'NOS')}</td>
                  <td class="small">${hasWarn ? `<span class="chip due">Warning</span><div style="margin-top:3px">${esc(r.warnings.join(' · '))}</div>` : '<span class="chip paid">New</span>'}</td>
                  ${adm ? `<td class="num private">${U.num(r.buy_price) ? U.price(r.buy_price) : '—'}</td>` : ''}
                  <td class="num">${U.num(r.sell_price) ? U.price(r.sell_price) : '—'}</td>
                  ${adm ? `<td class="private small">${esc(r.supplier_name || (r.supplier_id ? supName(r.supplier_id) : '—'))}</td>` : ''}
                  <td><button type="button" class="iconbtn" data-act="delexcelrow" data-idx="${idx}" aria-label="Delete preview row ${idx + 1}">${U.icon('trash')}</button></td>
                </tr>`;
              }).join('')}
            </tbody>
          </table>
        </div>
      </div>`;
  }

  P.items = (q) => {
    const adm = isAdmin();
    if (q && q.q !== undefined && !P._itemSearch) P._itemSearch = String(q.q || '');
    const searchVal = P._itemSearch || '';
    const pageSize = [25, 50].includes(Number(P._itemPageSize)) ? Number(P._itemPageSize) : 50;
    P._itemPageSize = pageSize;

    const terms = searchVal.trim().toLowerCase().split(/\s+/).filter(Boolean);

    const indexed = (S.d && S.d.items ? S.d.items : [])
      .slice()
      .sort((a, b) => String(a.code || '').localeCompare(String(b.code || '')))
      .map((item) => ({ item, blob: buildItemSearchBlob(item) }));

    const filtered = terms.length
      ? indexed.filter(({ blob }) => terms.every((t) => blob.includes(t))).map(({ item }) => item)
      : indexed.map(({ item }) => item);

    const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize));
    const currentPage = Math.min(Math.max(1, Number(P._itemPage) || 1), totalPages);
    P._itemPage = currentPage;
    const pagedItems = filtered.slice((currentPage - 1) * pageSize, currentPage * pageSize);

    const ed = q.edit === 'new' ? { uom: 'NOS' } : q.edit ? byId('items', q.edit) : null;
    const used = (id) => S.d.job_items.filter((x) => x.item_id === id).length;

    after((root) => {
      const s = $('#itemsearch', root);
      const clearBtn = $('#itemsearch-clear', root);
      const tbody = $('#items-tbody', root);
      const pagerWrap = $('#items-pager-wrap', root);
      const countEl = $('#items-count', root);
      let rafId = 0;

      const bindPagerEvents = () => {
        const psSel = $('#items-pagesize', root);
        if (psSel) {
          psSel.addEventListener('change', () => {
            P._itemPageSize = Number(psSel.value) === 25 ? 25 : 50;
            P._itemPage = 1;
            applyInstantFilter(s ? s.value : P._itemSearch);
          });
        }
      };

      const applyInstantFilter = (raw) => {
        P._itemSearch = raw;
        const qTerms = raw.trim().toLowerCase().split(/\s+/).filter(Boolean);
        const matches = qTerms.length
          ? indexed.filter(({ blob }) => qTerms.every((t) => blob.includes(t))).map(({ item }) => item)
          : indexed.map(({ item }) => item);

        const activeSize = [25, 50].includes(Number(P._itemPageSize)) ? Number(P._itemPageSize) : 50;
        const maxPage = Math.max(1, Math.ceil(matches.length / activeSize));
        const activePage = Math.min(Math.max(1, Number(P._itemPage) || 1), maxPage);
        P._itemPage = activePage;

        const slice = matches.slice((activePage - 1) * activeSize, activePage * activeSize);
        if (tbody) tbody.innerHTML = renderItemRowsHtml(slice, adm);
        if (pagerWrap) {
          pagerWrap.innerHTML = renderItemPaginationHtml(matches.length, activePage, activeSize);
          bindPagerEvents();
        }
        if (countEl) {
          countEl.textContent = qTerms.length
            ? `${matches.length} of ${indexed.length} total items`
            : `${indexed.length} total items`;
        }
        if (clearBtn) clearBtn.classList.toggle('hidden', !raw.trim());
      };

      bindPagerEvents();

      if (s) {
        s.addEventListener('input', () => {
          P._itemPage = 1;
          if (rafId) cancelAnimationFrame(rafId);
          rafId = requestAnimationFrame(() => applyInstantFilter(s.value));
        });
        s.addEventListener('keydown', (e) => {
          if (e.key === 'Escape') {
            s.value = '';
            P._itemPage = 1;
            applyInstantFilter('');
            s.focus();
          }
        });
      }

      if (clearBtn && s) {
        clearBtn.addEventListener('click', () => {
          s.value = '';
          P._itemPage = 1;
          applyInstantFilter('');
          s.focus();
        });
      }

      const syncSelectionButtons = () => {
        const checked = $$('.excel-row-chk:checked', root).map((el) => Number(el.dataset.idx));
        P._excelSelected = checked;
        const delBtn = $('[data-act=delexcelselected]', root);
        if (delBtn) {
          delBtn.textContent = `Delete selected (${checked.length})`;
          delBtn.disabled = checked.length === 0;
        }
        const allChk = $('#excel-select-all', root);
        if (allChk) {
          allChk.checked = P._excelRows.length > 0 && checked.length === P._excelRows.length;
        }
      };

      const selectAll = $('#excel-select-all', root);
      if (selectAll) {
        selectAll.addEventListener('change', () => {
          $$('.excel-row-chk', root).forEach((chk) => { chk.checked = selectAll.checked; });
          syncSelectionButtons();
        });
      }

      $$('.excel-row-chk', root).forEach((chk) => {
        chk.addEventListener('change', syncSelectionButtons);
      });

      const fileInput = $('#excelitems', root);
      const statusBox = $('#excelmsg', root);
      if (fileInput) {
        fileInput.addEventListener('change', async (e) => {
          const file = e.target.files && e.target.files[0];
          e.target.value = '';
          if (!file) return;

          if (!window.XLSX) {
            statusBox.innerHTML = `<div class="note amber">Excel parser is still loading — wait a moment and try again.</div>`;
            return;
          }

          try {
            const buf = await file.arrayBuffer();
            const wb = window.XLSX.read(buf, { type: 'array' });
            const parsed = parseExcelSheetToItems(wb);
            if (!parsed.length) {
              P._excelRows = [];
              P._excelSelected = [];
              P._excelFileName = '';
              statusBox.innerHTML = `<div class="note amber">No valid item rows found in <b>${esc(file.name)}</b>. Make sure there is a <b>Description</b> (or <b>Item</b> / <b>Name</b>) column with values.</div>`;
              rerender();
              return;
            }
            P._excelRows = parsed;
            P._excelSelected = [];
            P._excelFileName = file.name;
            statusBox.innerHTML = `<div class="note green">${U.icon('check')} Read <b>${parsed.length}</b> item(s) from <b>${esc(file.name)}</b>. Review below and click <b>Add to item list</b>.</div>`;
            rerender();
          } catch (err) {
            P._excelRows = [];
            P._excelSelected = [];
            P._excelFileName = '';
            statusBox.innerHTML = `<div class="note amber">Could not read Excel file: ${esc(err.message)}</div>`;
            rerender();
          }
        });
      }
    });

    const headerActions = `
      <div class="row" style="gap:6px">
        <input id="itemsearch" class="input" style="width:190px;padding:7px 10px;font-size:13px" placeholder="Filter code, item, spec…" value="${esc(searchVal)}" aria-label="Search items" autocomplete="off">
        <button type="button" id="itemsearch-clear" class="btn sm ${searchVal.trim() ? '' : 'hidden'}" aria-label="Clear search">Clear</button>
      </div>
      <label class="btn" style="cursor:pointer">${U.icon('plus')} Import Excel<input type="file" id="excelitems" accept=".xlsx,.xls,.csv" class="hidden"></label>
      <a class="btn primary" href="#/items?edit=new">${U.icon('plus')} Add item</a>`;

    return head('Item list', 'Buying & stock', headerActions) + `
    <div id="excelmsg"></div>
    ${renderExcelPreviewHtml(P._excelRows)}
    <div class="note blue hidden">${U.icon('info')} Every item gets our own code (${esc(((S.d && S.d.items && S.d.items[0]) || {}).code || 'CK-00001')} …). New items are added here automatically when you save an RFQ or import an Excel sheet. Codes are printed on invoices, delivery notes and credit notes. The last buy and sell price are remembered for the next quotation.</div>
    ${ed ? `<form class="card stack" data-form="item"><h2>${ed.id ? 'Edit ' + esc(ed.code) : 'New item'}</h2><input type="hidden" name="id" value="${esc(ed.id || '')}">
      <div class="grid">${field('Description *', inp('description', ed.description, 'required'))}${field('Attribute / size / spec', inp('attribute', ed.attribute))}
      ${field('UoM', inp('uom', ed.uom || 'NOS'))}${field('Category', inp('category', ed.category))}
      ${adm ? field('Last buy price', inp('buy_price', ed.buy_price ?? '', 'inputmode="decimal"')) + field('Usual supplier', `<select class="input" name="supplier_id">${supOptions(ed.supplier_id)}</select>`) : ''}
      ${field('Last sell price', inp('sell_price', ed.sell_price ?? '', 'inputmode="decimal"'))}${field('Notes', inp('notes', ed.notes))}</div>
      <div class="row end"><a class="btn" href="#/items">Cancel</a>${ed.id && adm && !used(ed.id) ? `<button type="button" class="btn danger" data-act="delitem" data-id="${ed.id}">Delete</button>` : ''}<button class="btn primary" type="submit">Save item</button></div></form>` : ''}
    <div class="spread">
      <span class="muted small" id="items-count">${terms.length ? `${filtered.length} of ${indexed.length} total items` : `${indexed.length} total items`}</span>
    </div>
    <div class="card flush"><div class="table-wrap"><table id="items-table"><thead><tr><th>Code</th><th>Description</th><th>UoM</th>${adm ? '<th class="right private">Last buy</th>' : ''}<th class="right">Last sell</th>${adm ? '<th class="private">Usual supplier</th>' : ''}<th class="right">In stock</th><th class="right">Quoted</th><th></th></tr></thead>
    <tbody id="items-tbody">${renderItemRowsHtml(pagedItems, adm)}</tbody></table></div>
    <div id="items-pager-wrap">${renderItemPaginationHtml(filtered.length, currentPage, pageSize)}</div></div>`;
  };
  A.itemspage = (el) => {
    const dir = el.dataset.dir;
    const nextPage = dir === 'prev' ? (Number(P._itemPage) || 1) - 1 : (Number(P._itemPage) || 1) + 1;
    P._itemPage = Math.max(1, nextPage);
    rerender();
  };
  A.selwarnexcel = () => {
    const warnIndices = [];
    (P._excelRows || []).forEach((r, idx) => {
      if (r.warnings && r.warnings.length) warnIndices.push(idx);
    });
    P._excelSelected = warnIndices;
    rerender();
  };
  A.delexcelrow = (el) => {
    const idx = Number(el.dataset.idx);
    const nextRows = (P._excelRows || []).filter((_, i) => i !== idx);
    P._excelRows = evaluateExcelRows(nextRows);
    P._excelSelected = [];
    rerender();
  };
  A.delexcelselected = () => {
    const sel = new Set(P._excelSelected || []);
    const nextRows = (P._excelRows || []).filter((_, idx) => !sel.has(idx));
    P._excelRows = evaluateExcelRows(nextRows);
    P._excelSelected = [];
    toast('Removed selected rows from preview');
    rerender();
  };
  A.cancelexcel = () => {
    P._excelRows = [];
    P._excelSelected = [];
    P._excelFileName = '';
    rerender();
  };
  A.confirmexcel = async () => {
    const rows = P._excelRows || [];
    if (!rows.length) throw new Error('No Excel items to import.');
    const adm = isAdmin();
    const inserted = [];

    for (const r of rows) {
      const code = await DB.rpc('next_doc_no', { p_kind: 'item' });
      const item = {
        id: U.uuid(),
        code,
        description: r.description,
        attribute: r.attribute || '',
        uom: r.uom || 'NOS',
        category: r.category || '',
        sell_price: U.num(r.sell_price),
        notes: r.notes || '',
      };
      if (adm) {
        item.buy_price = U.num(r.buy_price);
        item.supplier_id = r.supplier_id || null;
      }
      await DB.insert('items', item);
      S.d.items.push(item);
      inserted.push(item);
    }

    P._excelRows = [];
    P._excelSelected = [];
    P._excelFileName = '';
    await log(`imported ${inserted.length} item(s) from Excel`);
    toast(`Added ${inserted.length} item(s) to item list`);
    rerender();
  };
  F.item = async (f, v) => {
    const row = { description: v.description.trim(), attribute: v.attribute || '', uom: v.uom || 'NOS', category: v.category || '', sell_price: U.num(v.sell_price), notes: v.notes || '' };
    if (v.buy_price !== undefined) { row.buy_price = U.num(v.buy_price); row.supplier_id = v.supplier_id || null; }
    if (v.id) await DB.update('items', v.id, row);
    else { row.id = U.uuid(); row.code = await DB.rpc('next_doc_no', { p_kind: 'item' }); await DB.insert('items', row); }
    toast('Item saved'); go('#/items');
  };
  A.delitem = async (el) => { if (!confirmBox('Delete this item from the list?')) return; await DB.remove('items', el.dataset.id); toast('Deleted'); go('#/items'); };

  // =====================================================================
  //  STOCK (goods we kept)
  // =====================================================================
  P._stockSearch = '';
  P._stockTab = 'list';
  P.stock = (q) => {
    const adm = isAdmin();
    if (q && q.tab === 'add' && adm) P._stockTab = 'add';
    else if (q && q.tab === 'list') P._stockTab = 'list';
    const activeTab = adm && P._stockTab === 'add' ? 'add' : 'list';

    if (q && q.q !== undefined && !P._stockSearch) P._stockSearch = String(q.q || '');
    const searchVal = P._stockSearch || '';
    const terms = searchVal.trim().toLowerCase().split(/\s+/).filter(Boolean);

    const allLots = S.d.stock_lots.filter((l) => q.all || U.num(l.qty) > 0).sort((a, b) => (a.created_at < b.created_at ? -1 : 1));
    const srcText = (l) => {
      const ci = byId('credit_note_items', l.cn_item_id);
      const cn = ci && byId('credit_notes', ci.cn_id);
      return cn ? cn.cn_no : 'Added by hand';
    };
    const lots = terms.length
      ? allLots.filter((l) => {
          const itemObj = l.item_id ? byId('items', l.item_id) : null;
          const hay = [
            C.itemCode(l.item_id),
            l.description,
            l.attribute,
            l.uom,
            srcText(l),
            itemObj && itemObj.code,
            itemObj && itemObj.description,
            itemObj && itemObj.attribute,
          ].filter(Boolean).join(' ').toLowerCase();
          return terms.every((t) => hay.includes(t));
        })
      : allLots;

    const live = S.d.stock_lots.filter((l) => U.num(l.qty) > 0);
    const value = U.r2(live.reduce((s, l) => s + U.num(l.qty) * U.num(l.unit_cost), 0));
    const oldest = live.length ? U.daysBetween(live.map((l) => String(l.created_at).slice(0, 10)).sort()[0], U.today()) : 0;
    const src = (l) => {
      const ci = byId('credit_note_items', l.cn_item_id);
      const cn = ci && byId('credit_notes', ci.cn_id);
      return cn ? `<span class="chip returned">${esc(cn.cn_no)}</span>` : '<span class="chip">Added by hand</span>';
    };

    after((root) => {
      const inpBox = $('#stocksearch', root);
      const clearBtn = $('#stocksearch-clear', root);
      const tbody = $('#stock-tbody', root);
      const countEl = $('#stock-count', root);

      const renderStockRows = (filteredLots) => {
        if (!filteredLots.length) {
          return `<tr><td colspan="${adm ? 7 : 5}" class="empty">No matching stock items.</td></tr>`;
        }
        return filteredLots.map((l) => `<tr>
          <td><b>${esc(l.description)}</b><div class="small muted">${esc(C.itemCode(l.item_id))}${l.attribute ? ' · ' + esc(l.attribute) : ''}</div></td>
          <td class="num strong">${U.qty(l.qty)} ${esc(l.uom || '')}</td>
          ${adm ? `<td class="num">${U.price(l.unit_cost)}</td><td class="num">${U.money(U.num(l.qty) * U.num(l.unit_cost))}</td>` : ''}
          <td>${src(l)}</td>
          <td class="nowrap">${U.date(String(l.created_at).slice(0, 10))}</td>
          ${adm ? `<td class="nowrap"><input class="cell num box" id="adj-${l.id}" value="${U.num(l.qty)}" style="width:80px" aria-label="New quantity"> <button class="btn sm" data-act="adjlot" data-id="${l.id}">Set</button></td>` : ''}
        </tr>`).join('');
      };

      const applyStockFilter = (raw) => {
        P._stockSearch = raw;
        const qTerms = raw.trim().toLowerCase().split(/\s+/).filter(Boolean);
        const matches = qTerms.length
          ? allLots.filter((l) => {
              const itemObj = l.item_id ? byId('items', l.item_id) : null;
              const hay = [
                C.itemCode(l.item_id),
                l.description,
                l.attribute,
                l.uom,
                srcText(l),
                itemObj && itemObj.code,
                itemObj && itemObj.description,
                itemObj && itemObj.attribute,
              ].filter(Boolean).join(' ').toLowerCase();
              return qTerms.every((t) => hay.includes(t));
            })
          : allLots;
        if (tbody) tbody.innerHTML = renderStockRows(matches);
        if (countEl) {
          countEl.textContent = qTerms.length
            ? `${matches.length} of ${allLots.length} stock item(s)`
            : `${allLots.length} stock item(s)`;
        }
        if (clearBtn) clearBtn.classList.toggle('hidden', !raw.trim());
      };

      if (inpBox) {
        inpBox.addEventListener('input', () => applyStockFilter(inpBox.value));
        inpBox.addEventListener('keydown', (e) => {
          if (e.key === 'Escape') {
            inpBox.value = '';
            applyStockFilter('');
            inpBox.focus();
          }
        });
      }

      if (clearBtn && inpBox) {
        clearBtn.addEventListener('click', () => {
          inpBox.value = '';
          applyStockFilter('');
          inpBox.focus();
        });
      }

      // Searchable item selector inside "Add stock by hand" tab
      const itemPickSearch = $('#addstock-search', root);
      const itemPickSelect = $('#addstock-item-select', root);
      const itemPickCount = $('#addstock-match-count', root);
      const costInput = $('form[data-form=addstock] [name=unit_cost]', root);

      if (itemPickSearch && itemPickSelect) {
        const allCatalogItems = ((S.d && S.d.items) || []).slice().sort((a, b) => String(a.code || '').localeCompare(String(b.code || '')));

        const syncCostFromSelectedItem = () => {
          const selItem = byId('items', itemPickSelect.value);
          if (selItem && costInput && !costInput.value.trim() && U.num(selItem.buy_price) > 0) {
            costInput.value = U.num(selItem.buy_price);
          }
        };

        const filterCatalogSelect = () => {
          const qTerms = itemPickSearch.value.trim().toLowerCase().split(/\s+/).filter(Boolean);
          const prevVal = itemPickSelect.value;
          const matches = qTerms.length
            ? allCatalogItems.filter((it) => {
                const hay = [it.code, it.description, it.attribute, it.category, it.uom].filter(Boolean).join(' ').toLowerCase();
                return qTerms.every((t) => hay.includes(t));
              })
            : allCatalogItems;

          itemPickSelect.innerHTML = opt('', matches.length ? '— choose item —' : '— no matching item —') +
            matches.map((it) => opt(it.id, `${it.code} · ${it.description}${it.attribute ? ' (' + it.attribute + ')' : ''}`, prevVal)).join('');

          if (prevVal && !matches.some((m) => String(m.id) === String(prevVal))) {
            itemPickSelect.value = matches.length ? matches[0].id : '';
          }
          if (itemPickCount) {
            itemPickCount.textContent = qTerms.length
              ? `${matches.length} of ${allCatalogItems.length} items match`
              : `${allCatalogItems.length} items in item list`;
          }
          syncCostFromSelectedItem();
        };

        itemPickSearch.addEventListener('input', filterCatalogSelect);
        itemPickSelect.addEventListener('change', syncCostFromSelectedItem);
      }
    });

    const allSuffix = q.all ? '?all=1' : '';
    return head('Stock', 'Buying & stock', `<a class="btn" href="#/stock${q.all ? '' : '?all=1'}">${q.all ? 'Hide used-up' : 'Show used-up too'}</a>`) + `
    <div class="pill-tabs">
      <button type="button" class="${activeTab === 'list' ? 'on' : ''}" data-act="stocktab" data-tab="list">Stock list (${allLots.length})</button>
      ${adm ? `<button type="button" class="${activeTab === 'add' ? 'on' : ''}" data-act="stocktab" data-tab="add">Add stock by hand</button>` : ''}
    </div>
    <p class="muted" style="margin:0">We don't keep a store — this is only goods that came back and were kept (or added by hand). When a new RFQ has the same item, the quotation shows <b>"In stock · use"</b>.</p>
    <section class="kpis">${kpi('Items in stock', live.length)}${adm ? kpi('Money sitting in stock (at cost)', cur() + ' ' + U.money(value)) : ''}${kpi('Oldest item', oldest + ' days', '', oldest > 60 ? 'amber' : '')}</section>
    ${activeTab === 'add' && adm ? `
      <form class="card stack" data-form="addstock">
        <h2>Add stock by hand</h2>
        <div class="grid">
          <label class="field">Search item by code or name
            <input type="text" id="addstock-search" class="input" placeholder="Type code or item name to search…" autocomplete="off">
            <span class="small muted" id="addstock-match-count" style="margin-top:4px">${(S.d.items || []).length} items in item list</span>
          </label>
          ${field('Item (from the item list)', `<select class="input" id="addstock-item-select" name="item_id" required>${opt('', '— choose —')}${S.d.items.map((i) => opt(i.id, `${i.code} · ${i.description}${i.attribute ? ' (' + i.attribute + ')' : ''}`)).join('')}</select>`)}
          ${field('Quantity', inp('qty', '', 'inputmode="decimal" required'))}
          ${field('Cost each', inp('unit_cost', '', 'inputmode="decimal"'))}
        </div>
        <div class="row end">
          <button type="button" class="btn" data-act="stocktab" data-tab="list">Back to stock list</button>
          <button class="btn primary" type="submit">Add to stock</button>
        </div>
      </form>
    ` : `
      <div class="spread">
        <span class="muted small" id="stock-count">${terms.length ? `${lots.length} of ${allLots.length} stock item(s)` : `${allLots.length} stock item(s)`}</span>
        <div class="row" style="gap:6px;flex:0 1 280px;max-width:280px">
          <input id="stocksearch" class="input" style="flex:1;min-width:0;padding:7px 10px;font-size:13px" placeholder="Search code, item, spec, credit note…" value="${esc(searchVal)}" aria-label="Search stock" autocomplete="off">
          <button type="button" id="stocksearch-clear" class="btn sm ${searchVal.trim() ? '' : 'hidden'}" aria-label="Clear search">Clear</button>
        </div>
      </div>
      <div class="card flush"><div class="table-wrap"><table><thead><tr><th>Item</th><th class="right">Qty</th>${adm ? '<th class="right">Cost each</th><th class="right">Value</th>' : ''}<th>Came from</th><th>Since</th>${adm ? '<th>Adjust qty</th>' : ''}</tr></thead>
      <tbody id="stock-tbody">${lots.map((l) => `<tr><td><b>${esc(l.description)}</b><div class="small muted">${esc(C.itemCode(l.item_id))}${l.attribute ? ' · ' + esc(l.attribute) : ''}</div></td><td class="num strong">${U.qty(l.qty)} ${esc(l.uom || '')}</td>
        ${adm ? `<td class="num">${U.price(l.unit_cost)}</td><td class="num">${U.money(U.num(l.qty) * U.num(l.unit_cost))}</td>` : ''}<td>${src(l)}</td><td class="nowrap">${U.date(String(l.created_at).slice(0, 10))}</td>
        ${adm ? `<td class="nowrap"><input class="cell num box" id="adj-${l.id}" value="${U.num(l.qty)}" style="width:80px" aria-label="New quantity"> <button class="btn sm" data-act="adjlot" data-id="${l.id}">Set</button></td>` : ''}</tr>`).join('') || '<tr><td colspan="7" class="empty">No goods in stock.</td></tr>'}</tbody></table></div></div>
    `}`;
  };
  A.stocktab = (el) => {
    P._stockTab = el.dataset.tab === 'add' ? 'add' : 'list';
    rerender();
  };
  A.adjlot = async (el) => { const v = U.num($('#adj-' + el.dataset.id).value); if (v < 0) throw new Error('Quantity cannot be below 0.'); await DB.update('stock_lots', el.dataset.id, { qty: v }); toast('Stock updated'); rerender(); };
  F.addstock = async (f, v) => {
    const it = byId('items', v.item_id); if (!it) throw new Error('Choose an item.'); if (U.num(v.qty) <= 0) throw new Error('Type a quantity.');
    const newLot = {
      id: U.uuid(),
      item_id: it.id,
      description: it.description,
      attribute: it.attribute,
      uom: it.uom,
      qty: U.num(v.qty),
      qty_in: U.num(v.qty),
      unit_cost: U.num(v.unit_cost || it.buy_price),
      created_at: new Date().toISOString(),
    };
    await DB.insert('stock_lots', newLot);
    if (S.d && Array.isArray(S.d.stock_lots) && !S.d.stock_lots.some((x) => x.id === newLot.id)) {
      S.d.stock_lots.push(newLot);
    }
    P._stockTab = 'list';
    toast('Added to stock');
    rerender();
  };

  // =====================================================================
  //  PURCHASES (admin)
  // =====================================================================
  P.purchases = (q) => {
    const bills = S.d.purchases.slice().sort((a, b) => (a.bill_date < b.bill_date ? 1 : -1));
    const m = thisMonth();
    const owed = U.r2(bills.reduce((s, b) => s + Math.max(0, U.num(b.amount) - U.num(b.paid)), 0));
    const back = S.d.credit_note_items.filter((i) => i.action === 'supplier');
    const backOpen = back.filter((i) => !i.returned);
    const lists = jobsLive().filter((j) => j.po_no && !j.lost && !S.d.purchases.some((p) => p.job_id === j.id)).map((j) => {
      const groups = {};
      C.items(j.id).filter((i) => i.awarded !== false).forEach((i) => {
        const buy = Math.max(0, U.r2(C.dqty(i) - U.num(i.stock_qty))); if (!buy) return;
        const k = i.supplier_id || ''; (groups[k] = groups[k] || []).push({ i, buy });
      });
      return { j, groups };
    }).filter((x) => Object.keys(x.groups).length);
    const pre = q.job ? { job_id: q.job, supplier_id: q.sup || '', amount: q.amt || '' } : null;
    return head('Purchases from suppliers', 'Buying & stock', `<a class="btn primary" href="#/purchases?new=1">${U.icon('plus')} Record supplier bill</a>`) + `
    <section class="kpis">${kpi('Bought this month', cur() + ' ' + U.money(bills.filter((b) => U.month(b.bill_date) === m).reduce((s, b) => s + U.num(b.amount), 0)))}
      ${kpi('We still owe suppliers', cur() + ' ' + U.money(owed), '', owed ? 'amber' : '')}
      ${kpi('Goods to send back', backOpen.length + ' item(s)', backOpen.length ? cur() + ' ' + U.money(backOpen.reduce((s, i) => s + U.num(i.qty) * U.num(i.cost), 0)) + ' to claim' : '')}</section>
    ${lists.map(({ j, groups }) => `<section class="card flush"><div class="card-head"><h2>Shopping list · ${esc(j.po_no)} (${esc(custName(j.customer_id))})</h2><span class="small muted">Made from the PO · goods from our stock are left out</span></div>
      <div class="table-wrap"><table><thead><tr><th>Supplier</th><th>Buy</th><th class="right">Expected cost</th><th></th></tr></thead><tbody>
      ${Object.entries(groups).map(([sid, arr]) => { const tot = U.r2(arr.reduce((s, x) => s + x.buy * U.num(x.i.cost), 0));
        return `<tr><td><b>${esc(supName(sid) || 'Supplier not chosen')}</b></td><td class="small">${arr.map((x) => `${U.qty(x.buy)} × ${esc(x.i.description)}`).join('<br>')}</td><td class="num">${U.money(tot)}</td>
        <td><a class="btn sm" href="#/purchases?job=${j.id}&sup=${sid}&amt=${tot}">Record bill</a></td></tr>`; }).join('')}</tbody></table></div></section>`).join('')}
    <form class="card stack${pre || q.new ? '' : ' hidden'}" data-form="bill" id="bill"><h2>Record a supplier bill</h2><div class="grid">
      ${field('Supplier', `<select class="input" name="supplier_id" required>${supOptions(pre && pre.supplier_id)}</select>`)}
      ${field('For job (optional)', `<select class="input" name="job_id">${opt('', '— none —')}${jobsLive().filter((j) => j.po_no).map((j) => opt(j.id, `${j.po_no} · ${j.invoice_no || ''}`, pre && pre.job_id)).join('')}</select>`)}
      ${field('Their bill no.', inp('bill_no'))}${field('Bill date', inp('bill_date', U.today(), 'type="date"'))}
      ${field('Bill amount', inp('amount', pre && pre.amount, 'inputmode="decimal" required'))}${field('Paid now', inp('paid', pre && pre.amount, 'inputmode="decimal"'))}
      ${field('Pay by (if credit)', inp('due_date', '', 'type="date"'))}${field('Notes', inp('notes'))}</div>
      <div class="row end"><a class="btn" href="#/purchases">Cancel</a><button class="btn primary" type="submit">Save bill</button></div></form>
    <section class="card flush"><div class="card-head"><h2>Supplier bills</h2></div><div class="table-wrap"><table><thead><tr><th>Date</th><th>Supplier</th><th>For</th><th>Bill no.</th><th class="right">Amount</th><th class="right">Paid</th><th class="right">Owed</th><th>Status</th><th></th></tr></thead>
    <tbody>${bills.map((b) => { const j = byId('jobs', b.job_id); const ow = U.r2(U.num(b.amount) - U.num(b.paid));
      const st = ow <= 0.005 ? `<span class="chip paid">Paid${b.paid_date ? ' ' + U.date(b.paid_date) : ''}</span>` : b.due_date && U.today() > b.due_date ? `<span class="chip overdue">Pay now (was ${U.date(b.due_date)})</span>` : `<span class="chip due">${b.due_date ? 'Pay by ' + U.date(b.due_date) : 'Not paid'}</span>`;
      return `<tr><td class="nowrap">${U.date(b.bill_date)}</td><td><b>${esc(supName(b.supplier_id))}</b></td><td class="small">${j ? `<a href="#/job/${j.id}">${esc(j.po_no || '')}</a>` : '—'}</td><td>${esc(b.bill_no || '')}</td>
        <td class="num">${U.money(b.amount)}</td><td class="num">${U.money(b.paid)}</td><td class="num strong">${ow > 0.005 ? U.money(ow) : '—'}</td><td>${st}</td>
        <td class="nowrap">${ow > 0.005 ? `<button class="btn sm" data-act="billpaid" data-id="${b.id}">Mark paid</button>` : ''} <button class="iconbtn" data-act="delbill" data-id="${b.id}" aria-label="Delete bill">${U.icon('trash')}</button></td></tr>`; }).join('') || '<tr><td colspan="9" class="empty">No bills recorded yet.</td></tr>'}</tbody></table></div></section>
    <section class="card flush"><div class="card-head"><h2>Returns to suppliers</h2><span class="small muted">From credit notes where you chose "Back to supplier"</span></div><div class="table-wrap"><table>
      <thead><tr><th>Item</th><th>Supplier</th><th>From</th><th class="right">They owe us</th><th>Status</th><th></th></tr></thead>
      <tbody>${back.map((i) => { const cn = byId('credit_notes', i.cn_id) || {}; return `<tr><td><b>${esc(i.description)}</b> × ${U.qty(i.qty)}</td><td>${esc(supName(i.supplier_id) || '—')}</td><td>${esc(cn.cn_no || '')}</td><td class="num">${U.money(U.num(i.qty) * U.num(i.cost))}</td>
        <td>${i.returned ? `<span class="chip paid">Returned ${U.date(i.returned_date)}</span>` : '<span class="chip quoted">Not sent yet</span>'}</td>
        <td>${i.returned ? '' : `<button class="btn sm" data-act="markreturned" data-id="${i.id}">Mark returned</button>`}</td></tr>`; }).join('') || '<tr><td colspan="6" class="empty">Nothing to send back.</td></tr>'}</tbody></table></div>
      <p class="small muted" style="padding:0 20px 16px;margin:0">Take what the supplier owes you off their next bill (type the lower amount when you record it).</p></section>`;
  };
  F.bill = async (f, v) => {
    if (!v.supplier_id) throw new Error('Choose the supplier.');
    const paid = U.num(v.paid);
    await DB.insert('purchases', { id: U.uuid(), supplier_id: v.supplier_id, job_id: v.job_id || null, bill_no: v.bill_no, bill_date: v.bill_date || U.today(), amount: U.num(v.amount), paid, paid_date: paid > 0 ? (v.bill_date || U.today()) : null, due_date: v.due_date || null, notes: v.notes });
    await log(`recorded bill ${v.bill_no || ''} from ${supName(v.supplier_id)}`); toast('Bill saved'); go('#/purchases');
  };
  A.billpaid = async (el) => { const b = byId('purchases', el.dataset.id); await DB.update('purchases', b.id, { paid: U.num(b.amount), paid_date: U.today() }); await log(`paid ${supName(b.supplier_id)} ${U.money(b.amount)}`); toast('Marked paid'); rerender(); };
  A.delbill = async (el) => { if (!confirmBox('Delete this bill?')) return; await DB.remove('purchases', el.dataset.id); toast('Deleted'); rerender(); };
  A.markreturned = async (el) => { await DB.update('credit_note_items', el.dataset.id, { returned: true, returned_date: U.today() }); toast('Marked as returned to supplier'); rerender(); };

  // =====================================================================
  //  PAYMENTS DUE
  // =====================================================================
  P.payments = (q) => {
    const tab = q.tab || 'unpaid';
    const inv = jobsLive().filter((j) => j.invoice_no).map((j) => [j, C.status(j)]).sort((a, b) => String(a[0].due_date).localeCompare(String(b[0].due_date)));
    const unpaid = inv.filter(([, s]) => s.key === 'unpaid');
    const sum = (arr) => U.r2(arr.reduce((t, [j]) => t + C.balance(j), 0));
    const over = unpaid.filter(([, s]) => s.overdue);
    const soon = unpaid.filter(([j, s]) => !s.overdue && j.due_date && U.daysBetween(U.today(), j.due_date) <= 7);
    const recM = U.r2(S.d.payments.filter((p) => U.month(p.pay_date) === thisMonth()).reduce((s, p) => s + U.num(p.amount), 0));
    const rows = tab === 'unpaid' ? unpaid : tab === 'paid' ? inv.filter(([, s]) => s.key === 'closed') : inv;
    const pj = q.job ? byId('jobs', q.job) : null;
    return head('Payments due', 'Money') + `
    <section class="kpis">${kpi('Overdue (past due date)', cur() + ' ' + U.money(sum(over)), over.length + ' invoice(s)', over.length ? 'red' : '')}
      ${kpi('Due in the next 7 days', cur() + ' ' + U.money(sum(soon)), soon.length + ' invoice(s)', soon.length ? 'amber' : '')}
      ${kpi('Total still to collect', cur() + ' ' + U.money(sum(unpaid)), unpaid.length + ' invoice(s)')}
      ${kpi('Received this month', cur() + ' ' + U.money(recM), '', 'green')}</section>
    ${pj ? `<form class="card stack" data-form="pay" style="border:2px solid var(--primary)"><input type="hidden" name="job_id" value="${pj.id}">
      <div class="spread"><h2>Mark received · ${esc(pj.invoice_no)}</h2><a class="iconbtn" href="#/payments" aria-label="Close">✕</a></div>
      <p style="margin:0">${esc(custName(pj.customer_id))} · invoice ${cur()} ${U.money(C.invTotal(pj))} · balance <b>${cur()} ${U.money(C.balance(pj))}</b></p>
      <div class="grid">${field('Amount received', inp('amount', C.balance(pj).toFixed(2), 'inputmode="decimal" required style="font-weight:700"'))}${field('Date received', inp('pay_date', U.today(), 'type="date"'))}
      ${field('How', `<select class="input" name="method">${['Bank transfer', 'Cheque', 'Cash', 'Other'].map((x) => opt(x, x)).join('')}</select>`)}${field('Reference', inp('reference', '', 'placeholder="transfer ID / cheque no."'))}</div>
      <div class="row end"><span class="small muted" style="margin-right:auto">Part payments are fine — the balance stays open. Saving adds a "money in" line to Finance.</span><button class="btn gold" type="submit">Save payment</button></div></form>` : ''}
    <div class="pill-tabs">${[['unpaid', 'Not paid'], ['paid', 'Paid / closed'], ['all', 'All']].map(([k, l]) => `<a href="#/payments?tab=${k}" class="${tab === k ? 'on' : ''}">${l}</a>`).join('')}</div>
    <div class="card flush"><div class="table-wrap"><table><thead><tr><th>Invoice</th><th>Their PO</th><th>Invoice date</th><th>Due</th><th class="right">Invoice</th><th class="right">Credits</th><th class="right">Received</th><th class="right">Balance</th><th>Status</th><th></th></tr></thead>
    <tbody>${rows.map(([j, s]) => `<tr${s.overdue ? ' style="background:#FFFBFB"' : ''}><td><a href="#/job/${j.id}"><b>${esc(j.invoice_no)}</b></a><div class="small muted">${esc(custName(j.customer_id))}</div></td><td class="nowrap">${esc(j.po_no || '')}</td>
      <td class="nowrap">${U.date(j.invoice_date)}</td><td class="nowrap">${U.date(j.due_date)}</td><td class="num">${U.money(C.invTotal(j))}</td><td class="num">${C.credits(j) ? U.money(C.credits(j)) : '—'}</td><td class="num">${C.paid(j) ? U.money(C.paid(j)) : '—'}</td>
      <td class="num strong">${U.money(C.balance(j))}</td><td>${C.chip(j)}</td><td>${s.key === 'unpaid' ? `<a class="btn sm" href="#/payments?job=${j.id}">Mark received</a>` : ''}</td></tr>`).join('') || '<tr><td colspan="10" class="empty">Nothing here.</td></tr>'}</tbody></table></div></div>`;
  };
  F.pay = async (f, v) => {
    const job = byId('jobs', v.job_id); const amt = U.r2(v.amount); if (amt <= 0) throw new Error('Type the amount received.');
    await DB.insert('payments', { id: U.uuid(), job_id: job.id, amount: amt, pay_date: v.pay_date || U.today(), method: v.method, reference: v.reference });
    await log(`received ${cur()} ${U.money(amt)} for ${job.invoice_no}`); toast('Payment saved'); go('#/payments');
  };

  // =====================================================================
  //  FINANCE (admin)
  // =====================================================================
  function monthFigures(ym) {
    const inv = S.d.jobs.filter((j) => j.invoice_no && U.month(j.invoice_date) === ym);
    const T = inv.map((j) => C.totals(j, true));
    const cns = S.d.credit_notes.filter((c) => U.month(c.cn_date) === ym).map(C.cnTotals);
    const sales = U.r2(T.reduce((s, t) => s + t.sub, 0)), gst = U.r2(T.reduce((s, t) => s + t.gst, 0)), cost = U.r2(T.reduce((s, t) => s + t.cost, 0));
    const cnSub = U.r2(cns.reduce((s, t) => s + t.sub, 0)), cnGst = U.r2(cns.reduce((s, t) => s + t.gst, 0)), cnCost = U.r2(cns.reduce((s, t) => s + t.cost, 0));
    const moneyIn = U.r2(S.d.payments.filter((p) => U.month(p.pay_date) === ym).reduce((s, p) => s + U.num(p.amount), 0));
    const moneyOut = U.r2(S.d.purchases.filter((p) => U.month(p.paid_date) === ym).reduce((s, p) => s + U.num(p.paid), 0));
    return { sales, gst, cost, cnSub, cnGst, cnCost, profit: U.r2(sales - cost - cnSub + cnCost), gstNet: U.r2(gst - cnGst), moneyIn, moneyOut, count: inv.length };
  }
  P.finance = (q) => {
    const ym = q.m || thisMonth();
    const months = new Set([thisMonth()]);
    S.d.jobs.forEach((j) => j.invoice_date && months.add(U.month(j.invoice_date))); S.d.payments.forEach((p) => months.add(U.month(p.pay_date)));
    const mlist = Array.from(months).filter(Boolean).sort().reverse();
    const f = monthFigures(ym);
    const ledger = [];
    S.d.jobs.filter((j) => j.invoice_no && U.month(j.invoice_date) === ym).forEach((j) => { const t = C.totals(j, true); ledger.push([j.invoice_date, 'Invoice', j.invoice_no, custName(j.customer_id) + ' · PO ' + (j.po_no || ''), 'sale ' + U.money(t.total), '', '']); });
    S.d.credit_notes.filter((c) => U.month(c.cn_date) === ym).forEach((c) => { const j = byId('jobs', c.job_id) || {}; ledger.push([c.cn_date, 'Credit note', c.cn_no, custName(j.customer_id) + ' · ' + (c.reason || ''), '− ' + U.money(C.cnTotals(c).total), '', '']); });
    S.d.payments.filter((p) => U.month(p.pay_date) === ym).forEach((p) => { const j = byId('jobs', p.job_id) || {}; ledger.push([p.pay_date, 'Money in', j.invoice_no || '', custName(j.customer_id) + ' · ' + (p.method || '') + (p.reference ? ' ' + p.reference : ''), '', U.num(p.amount), '']); });
    S.d.purchases.filter((p) => U.month(p.paid_date) === ym && U.num(p.paid) > 0).forEach((p) => ledger.push([p.paid_date, 'Money out', p.bill_no || '', supName(p.supplier_id), '', '', U.num(p.paid)]));
    ledger.sort((a, b) => String(a[0]).localeCompare(String(b[0])));
    const last6 = []; { const d = new Date(ym + '-01T00:00:00'); for (let k = 5; k >= 0; k--) { const x = new Date(d.getFullYear(), d.getMonth() - k, 1); last6.push(x.getFullYear() + '-' + String(x.getMonth() + 1).padStart(2, '0')); } }
    const prof = last6.map((m) => [m, monthFigures(m).profit]); const maxP = Math.max(1, ...prof.map((x) => Math.abs(x[1])));
    const chip = { 'Invoice': 'po', 'Credit note': 'returned', 'Money in': 'paid', 'Money out': 'overdue' };
    P._csv = () => U.downloadCSV(`Crownkey-finance-${ym}.csv`, [['Month', U.monthName(ym)], ['Sales invoiced (before GST)', f.sales], ['Cost of goods', f.cost], ['Credit notes (before GST)', f.cnSub], ['Gross profit', f.profit], ['GST to pay', f.gstNet], ['Money in', f.moneyIn], ['Money out', f.moneyOut], [], ['Date', 'Type', 'Reference', 'Details', 'Sale / credit', 'In', 'Out'], ...ledger.map((r) => [U.date(r[0]), r[1], r[2], r[3], r[4], r[5], r[6]])]);
    after((root) => $('#fm', root).addEventListener('change', (e) => (location.hash = '#/finance?m=' + e.target.value)));
    return head('Finance', 'Money · admins only', `<label class="row small muted">Month <select class="input" id="fm" style="width:auto">${mlist.map((m) => opt(m, U.monthName(m), ym)).join('')}</select></label><button class="btn" data-act="csv">Download for Excel</button>`) + `
    <section class="kpis">${kpi('Sales invoiced', cur() + ' ' + U.money(f.sales), f.count + ' invoice(s), before GST')}${kpi('Cost of goods', cur() + ' ' + U.money(f.cost), 'what we pay suppliers')}
      ${kpi('Credit notes', cur() + ' ' + U.money(f.cnSub), 'before GST')}${kpi('Gross profit', cur() + ' ' + U.money(f.profit), f.sales ? U.pct(f.profit / f.sales) + ' margin' : '', 'green')}
      ${kpi('GST to pay', cur() + ' ' + U.money(f.gstNet), 'collected minus credit notes', 'amber')}${kpi('Money in / out', U.money(f.moneyIn) + ' / ' + U.money(f.moneyOut), 'customer payments / supplier payments')}</section>
    <div class="cols"><section class="card flush wide"><div class="card-head"><h2>Records — ${esc(U.monthName(ym))}</h2><span class="small muted">Written automatically</span></div><div class="table-wrap"><table>
      <thead><tr><th>Date</th><th>Type</th><th>Reference</th><th>Details</th><th class="right">Sale / credit</th><th class="right">In</th><th class="right">Out</th></tr></thead>
      <tbody>${ledger.map((r) => `<tr><td class="nowrap">${U.date(r[0])}</td><td><span class="chip ${chip[r[1]]}">${r[1]}</span></td><td class="nowrap"><b>${esc(r[2])}</b></td><td class="small">${esc(r[3])}</td><td class="num small">${esc(r[4])}</td><td class="num" style="color:var(--green);font-weight:600">${r[5] ? U.money(r[5]) : ''}</td><td class="num" style="color:var(--red);font-weight:600">${r[6] ? U.money(r[6]) : ''}</td></tr>`).join('') || '<tr><td colspan="7" class="empty">Nothing this month.</td></tr>'}
      ${ledger.length ? `<tr style="background:var(--soft)"><td colspan="5" class="strong">Totals</td><td class="num strong" style="color:var(--green)">${U.money(f.moneyIn)}</td><td class="num strong" style="color:var(--red)">${U.money(f.moneyOut)}</td></tr>` : ''}</tbody></table></div></section>
    <section class="card side stack"><h2>Profit by month</h2>${prof.map(([m, v]) => `<div class="stack" style="gap:6px"><div class="spread small"><span>${esc(U.monthName(m))}</span><b>${U.money(v)}</b></div><div class="bar"><div style="width:${Math.round(Math.abs(v) / maxP * 100)}%;${v < 0 ? 'background:var(--red)' : ''}"></div></div></div>`).join('')}
      <p class="small muted" style="margin:0">Profit = invoices (before GST) − buying cost − credit notes + cost of goods that came back.</p></section></div>`;
  };
  A.csv = () => P._csv && P._csv();

  // =====================================================================
  //  CUSTOMERS & SUPPLIERS
  // =====================================================================
  P.contacts = (q) => {
    const adm = isAdmin(); const [kind, eid] = (q.edit || '').split(':');
    const ed = kind ? (eid ? byId(kind === 'c' ? 'customers' : 'suppliers', eid) : {}) : null;
    const form = (k) => ed && kind === k ? `<form class="stack" data-form="contact" style="padding:16px 20px;border-bottom:1px solid var(--line);background:var(--soft)"><input type="hidden" name="kind" value="${k}"><input type="hidden" name="id" value="${esc(ed.id || '')}">
      <div class="grid">${field('Name *', inp('name', ed.name, 'required'))}${field('Contact person', inp('contact', ed.contact))}${field('Phone', inp('phone', ed.phone))}
      ${k === 'c' ? field('Email', inp('email', ed.email)) + field('TIN', inp('tin', ed.tin)) : field('Notes', inp('notes', ed.notes))}${field('Address', inp('address', ed.address))}</div>
      <div class="row end"><a class="btn" href="#/contacts">Cancel</a>${ed.id && adm ? `<button type="button" class="btn danger" data-act="delcontact" data-kind="${k}" data-id="${ed.id}">Delete</button>` : ''}<button class="btn primary" type="submit">Save</button></div></form>` : '';
    const table = (k, rows) => `<div class="table-wrap"><table><thead><tr><th>Name</th><th>Contact</th><th>Phone</th><th>${k === 'c' ? 'Email' : 'Notes'}</th><th></th></tr></thead><tbody>
      ${rows.map((r) => `<tr><td><b>${esc(r.name)}</b><div class="small muted">${esc(r.address || '')}</div></td><td>${esc(r.contact || '')}</td><td>${esc(r.phone || '')}</td><td class="small">${esc(k === 'c' ? r.email || '' : r.notes || '')}</td><td><a class="btn sm" href="#/contacts?edit=${k}:${r.id}">Edit</a></td></tr>`).join('') || '<tr><td colspan="5" class="empty">None yet.</td></tr>'}</tbody></table></div>`;
    return head('Customers & suppliers', 'Sales') + `
    <section class="card flush"><div class="card-head"><h2>Customers (RFQ partners)</h2><a class="btn sm primary" href="#/contacts?edit=c:">${U.icon('plus', 16)} Add customer</a></div>${form('c')}${table('c', S.d.customers.slice().sort((a, b) => a.name.localeCompare(b.name)))}</section>
    <section class="card flush"><div class="card-head"><h2>Suppliers (shops we buy from)</h2><a class="btn sm primary" href="#/contacts?edit=s:">${U.icon('plus', 16)} Add supplier</a></div>${form('s')}${table('s', S.d.suppliers.slice().sort((a, b) => a.name.localeCompare(b.name)))}</section>`;
  };
  F.contact = async (f, v) => {
    const t = v.kind === 'c' ? 'customers' : 'suppliers';
    const row = { name: v.name.trim(), contact: v.contact, phone: v.phone, address: v.address };
    if (v.kind === 'c') { row.email = v.email; row.tin = v.tin; } else row.notes = v.notes;
    if (v.id) await DB.update(t, v.id, row); else await DB.insert(t, Object.assign({ id: U.uuid() }, row));
    toast('Saved'); go('#/contacts');
  };
  A.delcontact = async (el) => {
    const t = el.dataset.kind === 'c' ? 'customers' : 'suppliers';
    if (t === 'customers' && S.d.jobs.some((j) => j.customer_id === el.dataset.id)) throw new Error('This customer has RFQs, so it cannot be deleted.');
    if (!confirmBox('Delete this ' + (t === 'customers' ? 'customer' : 'supplier') + '?')) return;
    await DB.remove(t, el.dataset.id); toast('Deleted'); go('#/contacts');
  };

  // =====================================================================
  //  USERS (admin)
  // =====================================================================
  P.users = () => {
    const ps = S.d.profiles.slice().sort((a, b) => (a.active === b.active ? String(a.created_at).localeCompare(String(b.created_at)) : a.active ? 1 : -1));
    const perms = [['Add RFQs, make & print quotations', 1], ['Enter PO → invoice & delivery note', 1], ['Mark payments received', 1], ['Record returns / credit notes', 1],
      ['See buy prices, suppliers & profit', 0], ['Purchases & Finance pages', 0], ['Delete anything', 0], ['Users & company settings (logo, colours)', 0]];
    return head('Users', 'Admin') + `
    <div class="note blue">${U.icon('info')}<div><b>To add a team member:</b> send them the app link. They tap <b>"Request access"</b> and make a password. They appear below as <b>Waiting</b> — choose Admin or Staff and press <b>Approve</b>.</div></div>
    <div class="card flush"><div class="table-wrap"><table><thead><tr><th>Name</th><th>Email</th><th>Role</th><th>Status</th><th></th></tr></thead><tbody>
    ${ps.map((p) => `<tr data-uid="${p.id}"${!p.active ? ' style="background:var(--amber-bg)"' : ''}><td><input class="cell box" data-u="full_name" value="${esc(p.full_name || '')}" aria-label="Name" style="min-width:150px"></td><td>${esc(p.email || '')}</td>
      <td><select class="cell box" data-u="role" aria-label="Role">${opt('admin', 'Admin', p.role)}${opt('staff', 'Staff', p.role)}</select></td>
      <td>${p.active ? '<span class="chip paid">Active</span>' : '<span class="chip due">Waiting / blocked</span>'}</td>
      <td class="nowrap"><button class="btn sm primary" data-act="saveuser" data-id="${p.id}" data-active="1">${p.active ? 'Save' : 'Approve'}</button>
        ${p.active && p.id !== S.me.id ? `<button class="btn sm" data-act="saveuser" data-id="${p.id}" data-active="0">Block</button>` : ''}
        ${!DB.demo ? `<button class="btn sm" data-act="resetuser" data-email="${esc(p.email)}">Send reset link</button>` : ''}</td></tr>`).join('')}</tbody></table></div></div>
    <section class="card flush"><div class="card-head"><h2>Who can do what</h2></div><div class="table-wrap"><table><thead><tr><th>Task</th><th style="text-align:center">Admin</th><th style="text-align:center">Staff</th></tr></thead>
      <tbody>${perms.map(([t, s]) => `<tr><td>${t}</td><td style="text-align:center;color:var(--green);font-weight:700">✓ Yes</td><td style="text-align:center;font-weight:600;color:${s ? 'var(--green)' : 'var(--red)'}">${s ? '✓ Yes' : '— No'}</td></tr>`).join('')}</tbody></table></div></section>`;
  };
  A.saveuser = async (el) => {
    const tr = el.closest('tr'); const patch = { full_name: $('[data-u=full_name]', tr).value.trim(), role: $('[data-u=role]', tr).value, active: el.dataset.active === '1' };
    await DB.update('profiles', el.dataset.id, patch); await log(`${patch.active ? 'updated' : 'blocked'} user ${patch.full_name}`); toast('User saved'); rerender();
  };
  A.resetuser = async (el) => { await DB.auth.forgot(el.dataset.email); toast('Reset link sent to ' + el.dataset.email); };

  // =====================================================================
  //  SETTINGS (admin) — company, terms, logo, colours, numbering
  // =====================================================================
  const PRESETS = [['Crown navy & gold', '#1F3864', '#C9A227', '#16294A'], ['Ocean blue & coral', '#0B5394', '#F28C28', '#073763'], ['Emerald & gold', '#0F6B4F', '#D4A72C', '#0A4D39'],
    ['Maroon & sand', '#7A1F2B', '#D9A441', '#55141D'], ['Charcoal & orange', '#2F3A45', '#F08A24', '#1F272F'], ['Royal purple & gold', '#4B2C83', '#D6A825', '#33205C']];
  P.settings = () => {
    const st = S.set; const y = new Date().getFullYear();
    const next = (k) => { const c = S.d.counters.find((x) => x.kind === k && Number(x.yr) === (k === 'item' ? 0 : y)); return c ? c.last : 0; };
    after((root) => {
      const live = () => { CK.applyTheme({ color_primary: $('[name=color_primary]', root).value, color_accent: $('[name=color_accent]', root).value, color_sidebar: $('[name=color_sidebar]', root).value });
        $$('input[type=color]', root).forEach((x) => (x.nextElementSibling.textContent = x.value)); };
      $$('input[type=color]', root).forEach((x) => x.addEventListener('input', live));
      $('#logofile', root).addEventListener('change', async (e) => {
        const file = e.target.files[0]; if (!file) return;
        try { const data = await U.resizeImage(file); $('[name=logo]', root).value = data; $('#logoprev', root).innerHTML = `<img src="${data}" alt="New logo" style="max-height:64px;max-width:240px">`; toast('Logo ready — press Save settings'); }
        catch (err) { toast(err.message, true); }
      });
    });
    const sw = (name, label, val) => `<label class="field">${label}<span class="row" style="flex-wrap:nowrap"><input type="color" name="${name}" value="${esc(val)}" style="width:56px;height:44px;border:1px solid var(--input);border-radius:10px;padding:2px;background:#fff"><code>${esc(val)}</code></span></label>`;
    return head('Settings', 'Admin') + `
    <form data-form="settings" class="stack">
    <div class="grid" style="grid-template-columns:repeat(auto-fit,minmax(340px,1fr));align-items:start">
      <section class="card stack"><h2>Company (printed on every PDF)</h2>
        ${field('Company name', inp('company_name', st.company_name))}${field('Tagline (under the name on sign-in page)', inp('tagline', st.tagline))}
        ${field('Address', inp('address', st.address, 'placeholder="Street, island, Maldives"'))}<div class="grid">${field('Phone', inp('phone', st.phone))}${field('Email', inp('email', st.email))}</div>
        ${field('TIN / GST number', inp('tin', st.tin))}<div class="grid">${field('Bank name', inp('bank_name', st.bank_name))}${field('Account name', inp('bank_account_name', st.bank_account_name))}</div>${field('Account number', inp('bank_account_no', st.bank_account_no))}</section>
      <div class="stack">
        <section class="card stack"><h2>Logo &amp; colours</h2>
          <div class="row"><span id="logoprev" style="display:inline-flex;align-items:center;justify-content:center;min-width:120px;min-height:64px;border:1px dashed var(--input);border-radius:10px;padding:6px;background:#fff">${st.logo ? `<img src="${esc(st.logo)}" alt="Current logo" style="max-height:64px;max-width:240px">` : U.crown(40)}</span>
            <label class="btn">Upload logo<input type="file" id="logofile" accept="image/*" class="hidden"></label>${st.logo ? `<button type="button" class="btn danger" data-act="removelogo">Remove logo</button>` : ''}</div>
          <input type="hidden" name="logo" value="${esc(st.logo || '')}">
          <p class="small muted" style="margin:0">PNG or JPG. It is shown in the menu, on the sign-in page and on every PDF. Without a logo, the gold crown is used.</p>
          <div class="grid" style="grid-template-columns:repeat(3,minmax(0,1fr))">${sw('color_primary', 'Main colour', st.color_primary || '#1F3864')}${sw('color_accent', 'Highlight', st.color_accent || '#C9A227')}${sw('color_sidebar', 'Menu & PDF header', st.color_sidebar || '#16294A')}</div>
          <div class="stack" style="gap:8px"><span class="small muted">Ready-made colour sets (click, then Save):</span><div class="row">${PRESETS.map(([n, a, b, c]) => `<button type="button" class="btn sm" data-act="preset" data-c="${a},${b},${c}" title="${esc(n)}"><span style="display:inline-flex;gap:2px"><i style="width:14px;height:14px;border-radius:3px;background:${c}"></i><i style="width:14px;height:14px;border-radius:3px;background:${a}"></i><i style="width:14px;height:14px;border-radius:3px;background:${b}"></i></span>${esc(n)}</button>`).join('')}</div></div></section>
        <section class="card stack"><h2>Default terms for new quotations</h2><div class="grid" style="grid-template-columns:repeat(3,minmax(0,1fr))">
          ${field('Quote valid (days)', inp('quote_valid_days', st.quote_valid_days, 'type="number" min="0"'))}${field('Credit (days)', inp('credit_days', st.credit_days, 'type="number" min="0"'))}${field('GST %', inp('gst_rate', st.gst_rate, 'type="number" step="0.01" min="0"'))}</div>
          ${field('Delivery', inp('delivery_terms', st.delivery_terms))}<div class="grid" style="grid-template-columns:repeat(3,minmax(0,1fr))">${field('Currency', inp('currency', st.currency))}${field('In words (big)', inp('currency_major', st.currency_major))}${field('In words (small)', inp('currency_minor', st.currency_minor))}</div>
          ${field('Note printed on quotations', `<textarea class="input" name="quote_notes" rows="2">${esc(st.quote_notes || '')}</textarea>`)}</section>
      </div></div>
    <div class="row end"><button class="btn primary" type="submit">Save settings</button></div></form>
    <section class="card stack"><h2>Document numbers</h2><p class="small muted" style="margin:0">Numbers go up by one automatically (and restart every January). If you already used some numbers before this app, type the last number you used.</p>
      <div class="table-wrap"><table><thead><tr><th>Document</th><th>Next number</th><th>Last number used</th><th></th></tr></thead><tbody>
      ${[['quote', 'Quotation', 'QT-' + y + '-'], ['invoice', 'Invoice & delivery note', 'INV-' + y + '-'], ['cn', 'Credit note', 'CN-' + y + '-'], ['item', 'Item code', 'CK-']].map(([k, l, p]) => `<tr><td>${l}</td><td><code>${p}${String(next(k) + 1).padStart(k === 'item' ? 5 : 4, '0')}</code></td>
        <td><input class="cell num box" id="ctr-${k}" value="${next(k)}" style="width:90px" aria-label="Last ${l} number"></td><td><button class="btn sm" data-act="setctr" data-k="${k}">Set</button></td></tr>`).join('')}</tbody></table></div></section>
    ${DB.demo ? `<section class="card stack"><h2>Demo data</h2><p class="small muted" style="margin:0">Wipe everything in this demo and start fresh.</p><div><button class="btn danger" data-act="resetdemo">Clear demo data</button></div></section>` : ''}`;
  };
  A.preset = (el) => { const [a, b, c] = el.dataset.c.split(','); const f = $('form[data-form=settings]'); f.color_primary.value = a; f.color_accent.value = b; f.color_sidebar.value = c; $$('input[type=color]', f).forEach((x) => (x.nextElementSibling.textContent = x.value)); CK.applyTheme({ color_primary: a, color_accent: b, color_sidebar: c }); toast('Preview — press Save settings to keep it'); };
  A.removelogo = (el) => { $('[name=logo]').value = ''; $('#logoprev').innerHTML = U.crown(40); el.remove(); toast('Logo removed — press Save settings'); };
  F.settings = async (f, v) => {
    const patch = {}; ['company_name', 'tagline', 'address', 'phone', 'email', 'tin', 'bank_name', 'bank_account_name', 'bank_account_no', 'delivery_terms', 'currency', 'currency_major', 'currency_minor', 'quote_notes', 'color_primary', 'color_accent', 'color_sidebar'].forEach((k) => (patch[k] = (v[k] || '').trim()));
    ['quote_valid_days', 'credit_days', 'gst_rate'].forEach((k) => (patch[k] = U.num(v[k])));
    patch.logo = v.logo || null; patch.updated_at = new Date().toISOString();
    if (patch.logo && patch.logo.length > 900000) throw new Error('The logo is too big. Use a smaller picture.');
    await DB.update('settings', 1, patch); await log('changed company settings'); toast('Settings saved'); rerender();
  };
  A.setctr = async (el) => { const v = Math.floor(U.num($('#ctr-' + el.dataset.k).value)); await DB.rpc('set_doc_counter', { p_kind: el.dataset.k, p_last: v }); toast('Numbering updated'); rerender(); };
  A.resetdemo = async () => { if (!confirmBox('Clear all demo data?')) return; DB.resetDemo(); toast('Demo cleared'); rerender(); };

  // =====================================================================
  //  MY ACCOUNT
  // =====================================================================
  P.account = () => head('My account', '') + `
    <section class="card stack" style="max-width:520px"><p style="margin:0"><b>${esc(S.me.full_name || '')}</b><br><span class="muted">${esc(S.me.email || '')} · ${isAdmin() ? 'Admin' : 'Staff'}</span></p></section>
    <form class="card stack" data-form="mypw" style="max-width:520px"><h2>Change my password</h2>
      ${field('New password (8 or more characters)', '<input class="input" type="password" name="p1" minlength="8" required autocomplete="new-password">')}
      ${field('Type it again', '<input class="input" type="password" name="p2" minlength="8" required autocomplete="new-password">')}
      <div class="row end"><button class="btn primary" type="submit">Change password</button></div></form>
    <section class="card stack" style="max-width:520px"><h2>Use it like an app on your phone</h2><p class="small" style="margin:0;line-height:1.5">iPhone (Safari): Share → <b>Add to Home Screen</b>. Android (Chrome): ⋮ menu → <b>Add to Home screen</b> / <b>Install app</b>.</p></section>`;
  F.mypw = async (f, v) => { if (v.p1 !== v.p2) throw new Error('The two passwords are not the same.'); await DB.auth.setPassword(v.p1); f.reset(); toast('Password changed'); };

  window.PAGES = P;
})();

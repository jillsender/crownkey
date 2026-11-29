// =============================================================
//  CROWNKEY APP — Safe Page Loader + Editable Item List + Excel R/W
// =============================================================

(function hideInitialLoader() {
  function dismissLoader() {
    const loader = document.getElementById("ckLoadingScreen") || document.querySelector(".loading");
    if (loader) loader.classList.add("hidden");
  }
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", dismissLoader, { once: true });
  } else {
    dismissLoader();
  }
  window.addEventListener("load", dismissLoader, { once: true });
})();

window.CrownkeyExcelList = (function () {
  function cleanText(val) {
    if (val === null || val === undefined) return "";
    return String(val).trim();
  }

  function cleanNumber(val, fallback = 0) {
    if (val === null || val === undefined || val === "") return fallback;
    const num = Number(String(val).replace(/,/g, "").trim());
    return Number.isFinite(num) ? num : fallback;
  }

  function normalizeUom(uom) {
    const raw = cleanText(uom);
    if (!raw) return "Numbers";
    const map = {
      nos: "Numbers",
      numbers: "Numbers",
      kg: "Kilograms",
      kilograms: "Kilograms"
    };
    return map[raw.toLowerCase()] || raw;
  }

  function buildMatchKey(description, attribute) {
    const d = cleanText(description).toLowerCase().replace(/\s+/g, " ");
    const a = cleanText(attribute).toLowerCase().replace(/\s+/g, " ");
    return `${d}::${a}`;
  }

  function generateCode(item, index, usedCodes) {
    if (typeof window.generateProductCode === "function") {
      try {
        const customCode = cleanText(window.generateProductCode(item, index, usedCodes));
        if (customCode && !usedCodes.has(customCode)) {
          usedCodes.add(customCode);
          return customCode;
        }
      } catch (_) {}
    }
    let seq = index + 1;
    let code = "";
    do {
      code = `CK-${String(seq).padStart(5, "0")}`;
      seq += 1;
    } while (usedCodes.has(code));
    usedCodes.add(code);
    return code;
  }

  async function readAndAddToItemList(file, existingItems = [], options = {}) {
    if (!file) {
      return {
        items: Array.isArray(existingItems) ? [...existingItems] : [],
        summary: { totalRows: 0, newCount: 0, updatedCount: 0, skipped: 0 }
      };
    }
    if (!window.XLSX) {
      throw new Error("XLSX library is not loaded.");
    }

    const overwritePrice = Boolean(options.overwritePrice);
    const replaceCodeFromExcel = Boolean(options.replaceCodeFromExcel);

    const buffer = await file.arrayBuffer();
    const wb = XLSX.read(buffer, { type: "array" });
    const sheetName = wb.SheetNames.includes("Price-list") ? "Price-list" : wb.SheetNames[0];
    const rows = XLSX.utils.sheet_to_json(wb.Sheets[sheetName], { defval: "" });

    const list = Array.isArray(existingItems) ? [...existingItems] : [];
    const indexByKey = new Map();
    const usedCodes = new Set();

    list.forEach((item, i) => {
      if (item.code) usedCodes.add(cleanText(item.code));
      const key = buildMatchKey(item.description ?? item.name, item.attribute);
      if (key !== "::") indexByKey.set(key, i);
    });

    let newCount = 0;
    let updatedCount = 0;
    let skipped = 0;

    rows.forEach((raw, idx) => {
      const description = cleanText(raw["Description"] ?? raw["description"] ?? raw["Name"]);
      if (!description) {
        skipped += 1;
        return;
      }

      const attribute = cleanText(raw["Attribute"] ?? raw["attribute"]);
      const uom = normalizeUom(raw["UoM"] ?? raw["uom"]);
      const poQty = cleanNumber(raw["PO QTY"] ?? raw["po_qty"], 0);
      const excelCost = cleanNumber(raw["Unit Cost"] ?? raw["unit_cost"], 0);
      const excelCode = cleanText(raw["Item Code"] ?? raw["item_code"]);

      const candidate = { description, attribute };
      const matchKey = buildMatchKey(description, attribute);

      if (indexByKey.has(matchKey)) {
        const existingIdx = indexByKey.get(matchKey);
        const existing = list[existingIdx];
        const finalCost = overwritePrice
          ? excelCost
          : cleanNumber(existing.unit_cost, excelCost);
        const finalCode = replaceCodeFromExcel && excelCode
          ? excelCode
          : (cleanText(existing.code) || generateCode(candidate, idx, usedCodes));

        usedCodes.add(finalCode);

        list[existingIdx] = {
          ...existing,
          code: finalCode,
          name: attribute ? `${description} (${attribute})` : description,
          description,
          attribute,
          uom,
          po_qty: poQty,
          unit_cost: finalCost
        };
        updatedCount += 1;
      } else {
        const code = replaceCodeFromExcel && excelCode
          ? excelCode
          : generateCode({ description, attribute, uom, poQty, unitCost: excelCost }, idx, usedCodes);

        usedCodes.add(code);

        list.push({
          code,
          name: attribute ? `${description} (${attribute})` : description,
          description,
          attribute,
          uom,
          po_qty: poQty,
          unit_cost: excelCost
        });
        indexByKey.set(matchKey, list.length - 1);
        newCount += 1;
      }
    });

    return {
      items: list,
      summary: { sheetName, totalRows: rows.length, newCount, updatedCount, skipped }
    };
  }

  function writeItemListToExcel(items = [], fileName = "crownkey-item-list.xlsx") {
    if (!window.XLSX) {
      throw new Error("XLSX library is not loaded.");
    }
    const exportRows = (items || []).map((p) => ({
      "Product Code": p.code ?? "",
      "Description": p.description ?? p.name ?? "",
      "Attribute": p.attribute ?? "",
      "UoM": p.uom ?? "Numbers",
      "PO QTY": p.po_qty ?? 0,
      "Unit Cost": p.unit_cost ?? 0
    }));
    const ws = XLSX.utils.json_to_sheet(exportRows);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "Item List");
    XLSX.writeFile(wb, fileName);
  }

  return {
    cleanText,
    cleanNumber,
    normalizeUom,
    buildMatchKey,
    generateCode,
    readAndAddToItemList,
    writeItemListToExcel
  };
})();

window.CrownkeyItemList = (function () {
  const BATCH_SIZE = 250;
  const PAGE_SIZE = 50;

  let state = {
    containerId: "crownkey-item-list-slot",
    tableName: "products",
    conflictCol: "code",
    items: [],
    search: "",
    page: 1,
    overwritePrice: false,
    replaceCodeFromExcel: false,
    statusMsg: "Ready.",
    savingRowKey: null
  };

  function getClient() {
    try {
      const c = window.supabaseClient || window.sb || window.supabase;
      return c && typeof c.from === "function" ? c : null;
    } catch (_) {
      return null;
    }
  }

  function escapeAttr(val) {
    return String(val ?? "")
      .replace(/&/g, "&amp;")
      .replace(/"/g, "&quot;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;");
  }

  function rowKey(item) {
    return item.id !== undefined && item.id !== null ? String(item.id) : String(item.code);
  }

  async function loadProducts() {
    const client = getClient();
    if (!client) {
      state.statusMsg = "Ready (local mode — upload Excel or add items).";
      render();
      return;
    }

    state.statusMsg = "Loading products...";
    render();

    try {
      const { data, error } = await client
        .from(state.tableName)
        .select("*")
        .order("code", { ascending: true })
        .range(0, 9999);

      if (error) {
        state.statusMsg = `Load notice: ${error.message}`;
      } else {
        state.items = Array.isArray(data) ? data : [];
        state.statusMsg = `${state.items.length} products in item list.`;
      }
    } catch (err) {
      state.statusMsg = `Load error: ${err.message}`;
    }
    render();
  }

  async function saveRow(key, updates) {
    const idx = state.items.findIndex((p) => rowKey(p) === String(key));
    if (idx === -1) return;

    const { cleanText, cleanNumber, normalizeUom } = window.CrownkeyExcelList;
    const current = state.items[idx];
    const oldCode = cleanText(current.code);
    const nextCode = updates.code !== undefined ? cleanText(updates.code) || oldCode : oldCode;
    const nextDesc = updates.description !== undefined ? cleanText(updates.description) : cleanText(current.description ?? current.name);
    const nextAttr = updates.attribute !== undefined ? cleanText(updates.attribute) : cleanText(current.attribute);
    const nextUom = updates.uom !== undefined ? normalizeUom(updates.uom) : normalizeUom(current.uom);
    const nextQty = updates.po_qty !== undefined ? cleanNumber(updates.po_qty, 0) : cleanNumber(current.po_qty, 0);
    const nextCost = updates.unit_cost !== undefined ? cleanNumber(updates.unit_cost, 0) : cleanNumber(current.unit_cost, 0);

    const updatedItem = {
      ...current,
      code: nextCode,
      name: nextAttr ? `${nextDesc} (${nextAttr})` : nextDesc,
      description: nextDesc,
      attribute: nextAttr,
      uom: nextUom,
      po_qty: nextQty,
      unit_cost: nextCost
    };

    state.items[idx] = updatedItem;
    state.savingRowKey = rowKey(updatedItem);
    render();

    const client = getClient();
    if (client) {
      try {
        const payload = {
          ...(updatedItem.id !== undefined && updatedItem.id !== null ? { id: updatedItem.id } : {}),
          code: updatedItem.code,
          name: updatedItem.name,
          description: updatedItem.description,
          attribute: updatedItem.attribute,
          uom: updatedItem.uom,
          po_qty: updatedItem.po_qty,
          unit_cost: updatedItem.unit_cost
        };

        let error = null;
        if (updatedItem.id !== undefined && updatedItem.id !== null) {
          const res = await client.from(state.tableName).update(payload).eq("id", updatedItem.id);
          error = res.error;
        } else {
          const upRes = await client.from(state.tableName).upsert(payload, { onConflict: state.conflictCol });
          error = upRes.error;
          if (!error && oldCode && oldCode !== nextCode) {
            await client.from(state.tableName).delete().eq(state.conflictCol, oldCode);
          }
        }

        state.statusMsg = error
          ? `Save error (${nextCode}): ${error.message}`
          : oldCode !== nextCode
            ? `Replaced code ${oldCode} → ${nextCode}.`
            : `Saved ${nextCode} (Unit Cost: ${nextCost}).`;
      } catch (err) {
        state.statusMsg = `Save error: ${err.message}`;
      }
    } else {
      state.statusMsg = `Updated ${nextCode}.`;
    }

    state.savingRowKey = null;
    render();
  }

  async function addRow() {
    const { cleanText, generateCode } = window.CrownkeyExcelList;
    const usedCodes = new Set(state.items.map((p) => cleanText(p.code)).filter(Boolean));
    const newCode = generateCode({ description: "New Item" }, state.items.length, usedCodes);
    const newItem = {
      code: newCode,
      name: "New Item",
      description: "New Item",
      attribute: "",
      uom: "Numbers",
      po_qty: 1,
      unit_cost: 0
    };
    state.items.unshift(newItem);
    state.page = 1;
    await saveRow(rowKey(newItem), newItem);
  }

  async function deleteRow(key) {
    const target = state.items.find((p) => rowKey(p) === String(key));
    if (!target) return;
    state.items = state.items.filter((p) => rowKey(p) !== String(key));

    const client = getClient();
    if (client) {
      try {
        const { error } = target.id !== undefined && target.id !== null
          ? await client.from(state.tableName).delete().eq("id", target.id)
          : await client.from(state.tableName).delete().eq(state.conflictCol, target.code);
        state.statusMsg = error ? `Delete error: ${error.message}` : `Deleted ${target.code}.`;
      } catch (err) {
        state.statusMsg = `Delete error: ${err.message}`;
      }
    }
    render();
  }

  async function importExcel(file) {
    if (!file) return;
    try {
      state.statusMsg = "Reading Excel file...";
      render();

      const result = await window.CrownkeyExcelList.readAndAddToItemList(file, state.items, {
        overwritePrice: state.overwritePrice,
        replaceCodeFromExcel: state.replaceCodeFromExcel
      });

      state.items = result.items;

      const client = getClient();
      if (client) {
        for (let i = 0; i < state.items.length; i += BATCH_SIZE) {
          const batch = state.items.slice(i, i + BATCH_SIZE);
          const { error } = await client.from(state.tableName).upsert(batch, { onConflict: state.conflictCol });
          if (error) throw new Error(`Batch at row ${i + 1}: ${error.message}`);
          state.statusMsg = `Saving ${Math.min(i + BATCH_SIZE, state.items.length)} / ${state.items.length} items...`;
          render();
        }
        await loadProducts();
      } else {
        render();
      }

      state.statusMsg = `Added/updated ${result.summary.newCount + result.summary.updatedCount} items (${result.summary.newCount} new, ${result.summary.updatedCount} matched, ${result.summary.skipped} skipped).`;
      render();
    } catch (err) {
      state.statusMsg = `Import failed: ${err.message}`;
      render();
    }
  }

  function exportExcel() {
    try {
      window.CrownkeyExcelList.writeItemListToExcel(state.items, "crownkey-item-list.xlsx");
      state.statusMsg = `Exported ${state.items.length} items to crownkey-item-list.xlsx.`;
      render();
    } catch (err) {
      state.statusMsg = `Export failed: ${err.message}`;
      render();
    }
  }

  function getFiltered() {
    const q = state.search.trim().toLowerCase();
    if (!q) return state.items;
    return state.items.filter((p) =>
      `${p.code || ""} ${p.description || ""} ${p.attribute || ""} ${p.uom || ""}`.toLowerCase().includes(q)
    );
  }

  function render() {
    const loader = document.getElementById("ckLoadingScreen") || document.querySelector(".loading");
    if (loader) loader.classList.add("hidden");

    const el = document.getElementById(state.containerId);
    if (!el) return;

    const filtered = getFiltered();
    const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
    state.page = Math.min(Math.max(1, state.page), totalPages);
    const start = (state.page - 1) * PAGE_SIZE;
    const pageItems = filtered.slice(start, start + PAGE_SIZE);

    el.innerHTML = `
      <div class="stack">
        <div class="card">
          <div class="card-head">
            <div>
              <h2>Item List</h2>
              <div class="muted small">${escapeAttr(state.statusMsg)}</div>
            </div>
            <div class="row">
              <button type="button" class="btn primary sm" id="ckAddBtn">+ Add Item</button>
              <label class="btn sm" for="ckUploadFile">Upload Excel</label>
              <input type="file" id="ckUploadFile" accept=".xlsx,.xls,.csv" class="hidden">
              <button type="button" class="btn sm" id="ckExportBtn">Download Excel</button>
            </div>
          </div>
          <div class="spread" style="padding:0 20px 16px">
            <input type="search" id="ckSearchInput" class="input" style="max-width:320px" placeholder="Search code, description, attribute..." value="${escapeAttr(state.search)}">
            <div class="row">
              <label class="check">
                <input type="checkbox" id="ckOverwritePriceChk" ${state.overwritePrice ? "checked" : ""}>
                <span>Overwrite prices from Excel</span>
              </label>
              <label class="check">
                <input type="checkbox" id="ckReplaceCodeChk" ${state.replaceCodeFromExcel ? "checked" : ""}>
                <span>Replace codes from Excel</span>
              </label>
            </div>
          </div>
        </div>

        <div class="card flush">
          <div class="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Product Code</th>
                  <th>Description</th>
                  <th>Attribute</th>
                  <th>UoM</th>
                  <th class="right">PO QTY</th>
                  <th class="right">Unit Cost</th>
                  <th class="right">Save</th>
                </tr>
              </thead>
              <tbody>
                ${
                  pageItems.length === 0
                    ? `<tr><td colspan="7" class="empty">No items in list.</td></tr>`
                    : pageItems
                        .map((p) => {
                          const rk = rowKey(p);
                          return `
                        <tr data-rk="${escapeAttr(rk)}">
                          <td><input type="text" class="cell box strong" data-f="code" value="${escapeAttr(p.code ?? "")}"></td>
                          <td><input type="text" class="cell box" data-f="description" value="${escapeAttr(p.description ?? p.name ?? "")}"></td>
                          <td><input type="text" class="cell box" data-f="attribute" value="${escapeAttr(p.attribute ?? "")}"></td>
                          <td><input type="text" class="cell box" data-f="uom" value="${escapeAttr(p.uom ?? "Numbers")}"></td>
                          <td><input type="number" step="any" class="cell box num" data-f="po_qty" value="${escapeAttr(p.po_qty ?? 0)}"></td>
                          <td><input type="number" step="0.01" class="cell box num" data-f="unit_cost" value="${escapeAttr(p.unit_cost ?? 0)}"></td>
                          <td class="right nowrap">
                            <button type="button" class="btn sm ck-row-save">${state.savingRowKey === rk ? "Saving..." : "Save"}</button>
                            <button type="button" class="iconbtn ck-row-del" title="Delete">✕</button>
                          </td>
                        </tr>`;
                        })
                        .join("")
                }
              </tbody>
            </table>
          </div>
          <div class="spread" style="padding:12px 20px">
            <span class="muted small">Showing ${filtered.length === 0 ? 0 : start + 1}–${Math.min(start + PAGE_SIZE, filtered.length)} of ${filtered.length}</span>
            <div class="row">
              <button type="button" class="btn sm" id="ckPrevBtn" ${state.page <= 1 ? "disabled" : ""}>Prev</button>
              <span class="small">Page ${state.page} / ${totalPages}</span>
              <button type="button" class="btn sm" id="ckNextBtn" ${state.page >= totalPages ? "disabled" : ""}>Next</button>
            </div>
          </div>
        </div>
      </div>
    `;

    bind(el);
  }

  function bind(el) {
    el.querySelector("#ckAddBtn")?.addEventListener("click", addRow);
    el.querySelector("#ckExportBtn")?.addEventListener("click", exportExcel);

    el.querySelector("#ckUploadFile")?.addEventListener("change", (e) => {
      const f = e.target.files && e.target.files[0];
      if (f) importExcel(f);
      e.target.value = "";
    });

    el.querySelector("#ckSearchInput")?.addEventListener("input", (e) => {
      state.search = e.target.value;
      state.page = 1;
      render();
    });

    el.querySelector("#ckOverwritePriceChk")?.addEventListener("change", (e) => {
      state.overwritePrice = e.target.checked;
    });

    el.querySelector("#ckReplaceCodeChk")?.addEventListener("change", (e) => {
      state.replaceCodeFromExcel = e.target.checked;
    });

    el.querySelector("#ckPrevBtn")?.addEventListener("click", () => {
      state.page = Math.max(1, state.page - 1);
      render();
    });

    el.querySelector("#ckNextBtn")?.addEventListener("click", () => {
      state.page += 1;
      render();
    });

    el.querySelectorAll("tbody tr[data-rk]").forEach((tr) => {
      const rk = tr.getAttribute("data-rk");
      const readRow = () => ({
        code: tr.querySelector('[data-f="code"]')?.value,
        description: tr.querySelector('[data-f="description"]')?.value,
        attribute: tr.querySelector('[data-f="attribute"]')?.value,
        uom: tr.querySelector('[data-f="uom"]')?.value,
        po_qty: tr.querySelector('[data-f="po_qty"]')?.value,
        unit_cost: tr.querySelector('[data-f="unit_cost"]')?.value
      });

      tr.querySelector(".ck-row-save")?.addEventListener("click", () => saveRow(rk, readRow()));
      tr.querySelectorAll("input.cell").forEach((inp) => {
        inp.addEventListener("change", () => saveRow(rk, readRow()));
      });
      tr.querySelector(".ck-row-del")?.addEventListener("click", () => deleteRow(rk));
    });
  }

  function init(opts = {}) {
    state.containerId = opts.containerId || "crownkey-item-list-slot";
    state.tableName = opts.tableName || "products";
    state.conflictCol = opts.conflictCol || "code";
    loadProducts();
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", () => {
      if (document.getElementById(state.containerId)) init();
    }, { once: true });
  } else if (document.getElementById(state.containerId)) {
    init();
  }

  return { init, reload: loadProducts };
})();

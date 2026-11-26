(() => {
  const pad = (n) => String(n).padStart(2, "0");
  const normalizeHeader = (value) => String(value || "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

  function detectDelimiter(text) {
    const first = String(text || "").replace(/^\uFEFF/, "").split(/\r?\n/)[0] || "";
    const score = (d) => (first.match(new RegExp(d === "\t" ? "\t" : `\\${d}`, "g")) || []).length;
    const commas = score(",");
    const semis = score(";");
    const tabs = score("\t");
    if (semis > commas && semis > tabs) return ";";
    if (tabs > commas && tabs > semis) return "\t";
    return ",";
  }

  function parse(text) {
    const delimiter = detectDelimiter(text);
    const source = String(text || "").replace(/^\uFEFF/, "");
    const rows = [];
    let row = [];
    let field = "";
    let quoted = false;

    for (let i = 0; i < source.length; i += 1) {
      const ch = source[i];
      if (quoted) {
        if (ch === '"') {
          if (source[i + 1] === '"') {
            field += '"';
            i += 1;
          } else {
            quoted = false;
          }
        } else {
          field += ch;
        }
      } else if (ch === '"') {
        quoted = true;
      } else if (ch === delimiter) {
        row.push(field.trim());
        field = "";
      } else if (ch === "\n" || ch === "\r") {
        if (ch === "\r" && source[i + 1] === "\n") i += 1;
        row.push(field.trim());
        if (row.some((cell) => cell !== "")) rows.push(row);
        row = [];
        field = "";
      } else {
        field += ch;
      }
    }
    row.push(field.trim());
    if (row.some((cell) => cell !== "")) rows.push(row);
    return rows;
  }

  function findColumn(headers, aliases) {
    return headers.findIndex((header) =>
      aliases.some((alias) => header === alias || header.includes(alias))
    );
  }

  function toNumber(value) {
    if (typeof value === "number") return Number.isFinite(value) ? value : null;
    let text = String(value == null ? "" : value).trim();
    if (!text) return null;
    const negative = /^\(.*\)$/.test(text) || /^-/.test(text) || /\bDR\b|\bDBT\b/i.test(text);
    text = text.replace(/[^\d.,]/g, "");
    if (!text) return null;
    if (text.includes(",") && !text.includes(".")) text = text.replace(",", ".");
    else text = text.replace(/,/g, "");
    const number = Number(text);
    if (!Number.isFinite(number)) return null;
    return negative ? -Math.abs(number) : number;
  }

  function normalizeDate(value) {
    if (value instanceof Date && !Number.isNaN(value.getTime())) return isoDate(value);
    if (typeof value === "number" && value > 20000 && value < 80000) {
      return isoDate(new Date(Math.round((value - 25569) * 86400000)));
    }
    const text = String(value == null ? "" : value).trim();
    let match = text.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})/);
    if (match) return `${match[1]}-${pad(match[2])}-${pad(match[3])}`;
    match = text.match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{2,4})/);
    if (match) {
      let day = Number(match[1]);
      let month = Number(match[2]);
      if (month > 12 && day <= 12) [day, month] = [month, day];
      let year = Number(match[3]);
      if (year < 100) year += 2000;
      return `${year}-${pad(month)}-${pad(day)}`;
    }
    const parsed = new Date(text);
    return Number.isNaN(parsed.getTime()) ? text : isoDate(parsed);
  }

  function isoDate(date) {
    return `${date.getUTCFullYear()}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())}`;
  }

  // Max is assumed to have Date, Description, Amount (and optional Type).
  // Cal is assumed to have Date, Merchant and Debit/Credit or Amount columns.
  function normalize(text, provider) {
    const rows = parse(text);
    if (rows.length < 2) return [];
    const headers = rows[0].map(normalizeHeader);
    const known = (window.AppCategories && window.AppCategories.list) || [];

    const dateIdx = findColumn(headers, ["date", "transaction date", "posted date"]);
    const descriptionIdx = findColumn(headers, ["description", "merchant", "narrative", "details", "payee", "name"]);
    const amountIdx = findColumn(headers, ["amount", "value", "spend", "transaction amount"]);
    const typeIdx = findColumn(headers, ["type", "transaction type", "dr cr", "debit credit"]);
    const categoryIdx = findColumn(headers, ["category"]);
    const debitIdx = findColumn(headers, ["debit", "withdrawal", "money out"]);
    const creditIdx = findColumn(headers, ["credit", "money in", "deposit"]);
    if (dateIdx < 0 || descriptionIdx < 0) return [];

    const records = [];
    rows.slice(1).forEach((row) => {
      const description = String(row[descriptionIdx] || "").trim();
      if (!description) return;

      let amount = null;
      if (provider === "cal" && (debitIdx >= 0 || creditIdx >= 0)) {
        const debit = debitIdx >= 0 ? toNumber(row[debitIdx]) || 0 : 0;
        const credit = creditIdx >= 0 ? toNumber(row[creditIdx]) || 0 : 0;
        amount = -Math.abs(debit) + Math.abs(credit);
      }
      if (amount == null && amountIdx >= 0) amount = toNumber(row[amountIdx]);
      if (amount == null) return;

      const type = typeIdx >= 0 ? String(row[typeIdx] || "") : "";
      const isCredit = /credit|refund|received|in\b/i.test(type);
      if (amount > 0 && !isCredit && (provider === "max" || typeIdx >= 0)) amount = -amount;
      if (amount < 0 && isCredit) amount = Math.abs(amount);

      const provided = categoryIdx >= 0 ? String(row[categoryIdx] || "").trim() : "";
      const category = known.includes(provided)
        ? provided
        : (window.AppCategories ? window.AppCategories.categorize(description) : "Other");

      records.push({
        date: normalizeDate(row[dateIdx]),
        description,
        amount: Math.round(amount * 100) / 100,
        category,
        source: provider
      });
    });
    return records;
  }

  window.AppCsv = { parse, normalize, normalizeDate, toNumber };
})();

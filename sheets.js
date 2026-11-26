(() => {
  const SHEET_KEY = "pwa-finances-sheet:";
  const SHEETS_API = "https://sheets.googleapis.com/v4/spreadsheets";
  const config = (window.APP_CONFIG && window.APP_CONFIG.sheets) || {};
  const summaryGroups = config.summaryGroups || [];
  const transactionTab = config.transactionTab || "Transactions";
  const transactionHeaders = config.transactionHeaders || ["Date", "Description", "Amount", "Category", "Source"];
  const apiKey = (window.APP_CONFIG && window.APP_CONFIG.googleDriveApiKey) || "";
  const appId = ((window.APP_CONFIG && window.APP_CONFIG.googleClientId) || "").split("-")[0] || "";

  function normalizeHeader(value) {
    return String(value || "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
  }

  function readConnection(sub) {
    try {
      const value = JSON.parse(localStorage.getItem(SHEET_KEY + sub));
      return value && typeof value.id === "string" ? value : null;
    } catch {
      return null;
    }
  }

  function saveConnection(sub, value) {
    try {
      localStorage.setItem(SHEET_KEY + sub, JSON.stringify(value));
    } catch {
      /* ignore */
    }
  }

  function clearConnection(sub) {
    try {
      localStorage.removeItem(SHEET_KEY + sub);
    } catch {
      /* ignore */
    }
  }

  async function request(url, options = {}) {
    const token = await window.AppAuth.getAccessToken({ silentOnly: true });
    const response = await fetch(url, {
      ...options,
      headers: { Authorization: `Bearer ${token}`, ...(options.headers || {}) }
    });
    if (!response.ok) {
      let detail = "";
      try {
        const body = await response.json();
        detail = (body && body.error && body.error.message) || "";
      } catch {
        /* ignore */
      }
      const error = new Error(detail || `Google Sheets request failed (${response.status})`);
      error.status = response.status;
      throw error;
    }
    return response;
  }

  function encodeRange(range) {
    return encodeURIComponent(range);
  }

  async function readValues(id, range) {
    const response = await request(`${SHEETS_API}/${encodeURIComponent(id)}/values/${encodeRange(range)}`);
    const body = await response.json();
    return Array.isArray(body.values) ? body.values : [];
  }

  async function writeValues(id, range, values) {
    const response = await request(
      `${SHEETS_API}/${encodeURIComponent(id)}/values/${encodeRange(range)}?valueInputOption=USER_ENTERED`,
      {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ values })
      }
    );
    return response.json();
  }

  async function appendValues(id, range, values) {
    const response = await request(
      `${SHEETS_API}/${encodeURIComponent(id)}/values/${encodeRange(range)}:append` +
        "?valueInputOption=USER_ENTERED&insertDataOption=INSERT_ROWS",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ values })
      }
    );
    return response.json();
  }

  async function getTabTitles(id) {
    const response = await request(
      `${SHEETS_API}/${encodeURIComponent(id)}?fields=sheets(properties(title))`
    );
    const body = await response.json();
    return ((body.sheets || []).map((s) => s.properties && s.properties.title).filter(Boolean));
  }

  function loadPicker() {
    if (window.google && window.google.picker) return Promise.resolve();
    return new Promise((resolve, reject) => {
      const script = document.createElement("script");
      script.src = "https://apis.google.com/js/api.js";
      script.onload = () => {
        if (!window.gapi) {
          reject(new Error("Google Picker library did not load"));
          return;
        }
        gapi.load("picker", resolve);
      };
      script.onerror = () => reject(new Error("Could not load Google Picker"));
      document.head.append(script);
    });
  }

  // Must be called from a click so Google's popup is not blocked.
  async function connect(sub) {
    if (!apiKey || apiKey.startsWith("YOUR_")) {
      throw new Error("Add a Google API key as googleDriveApiKey in config.js to choose a spreadsheet");
    }
    let token;
    try {
      token = await window.AppAuth.getAccessToken({ silentOnly: true });
    } catch {
      token = await window.AppAuth.getAccessToken({ prompt: "consent" });
    }
    await loadPicker();
    return new Promise((resolve, reject) => {
      const view = new google.picker.DocsView(google.picker.ViewId.SPREADSHEETS);
      const picker = new google.picker.PickerBuilder()
        .setAppId(appId)
        .setDeveloperKey(apiKey)
        .setOAuthToken(token)
        .addView(view)
        .setTitle("Choose your finances spreadsheet")
        .setCallback(async (data) => {
          if (data.action === google.picker.Action.CANCEL) {
            resolve(null);
            return;
          }
          if (data.action !== google.picker.Action.PICKED) return;
          const doc = data.docs && data.docs[0];
          if (!doc) return;
          const connection = { id: doc.id, name: doc.name || "Spreadsheet" };
          saveConnection(sub, connection);
          resolve(connection);
        })
        .build();
      picker.setVisible(true);
    });
  }

  function parseSummary(values) {
    const empty = { items: [], total: 0 };
    if (!values || values.length < 2) return empty;
    const header = values[0].map(normalizeHeader);
    const amountIdx = header.findIndex((h) => /balance|value|amount|total/.test(h));
    const nameIdx = header.findIndex((h) => /name|account|description|item/.test(h));
    const items = [];

    values.slice(1).forEach((row) => {
      let amount = null;
      if (amountIdx >= 0) amount = window.AppCsv.toNumber(row[amountIdx]);
      if (amount == null) {
        for (let i = row.length - 1; i >= 0; i -= 1) {
          const candidate = window.AppCsv.toNumber(row[i]);
          if (candidate != null) {
            amount = candidate;
            break;
          }
        }
      }
      if (amount == null) return;
      const name = nameIdx >= 0
        ? row[nameIdx]
        : row.find((cell) => typeof cell === "string" && window.AppCsv.toNumber(cell) == null);
      items.push({ name: String(name || "Balance").trim() || "Balance", value: amount });
    });

    if (!items.length) {
      let total = 0;
      values.slice(1).forEach((row) => {
        row.forEach((cell) => {
          const number = window.AppCsv.toNumber(cell);
          if (number != null) total += number;
        });
      });
      if (total !== 0) items.push({ name: "Total", value: total });
    }

    return {
      items,
      total: Math.round(items.reduce((sum, item) => sum + item.value, 0) * 100) / 100
    };
  }

  function parseTransactions(values) {
    if (!values || values.length < 2) return [];
    const header = values[0].map(normalizeHeader);
    const find = (aliases) => header.findIndex((h) => aliases.some((a) => h === a || h.includes(a)));
    const dateIdx = find(["date"]);
    const descriptionIdx = find(["description", "merchant", "narrative"]);
    const amountIdx = find(["amount", "value"]);
    const categoryIdx = find(["category"]);
    const sourceIdx = find(["source"]);
    const known = (window.AppCategories && window.AppCategories.list) || [];

    return values.slice(1).map((row) => {
      const description = String(row[descriptionIdx >= 0 ? descriptionIdx : 1] || "").trim();
      const amount = window.AppCsv.toNumber(row[amountIdx >= 0 ? amountIdx : 2]);
      if (!description || amount == null) return null;
      const provided = categoryIdx >= 0 ? String(row[categoryIdx] || "").trim() : "";
      return {
        date: window.AppCsv.normalizeDate(row[dateIdx >= 0 ? dateIdx : 0]),
        description,
        amount: Math.round(amount * 100) / 100,
        category: known.includes(provided)
          ? provided
          : (window.AppCategories ? window.AppCategories.categorize(description) : "Other"),
        source: String(row[sourceIdx >= 0 ? sourceIdx : 4] || "")
      };
    }).filter(Boolean);
  }

  async function load(sub) {
    const connection = readConnection(sub);
    if (!connection) throw new Error("Choose a spreadsheet first");
    const titles = await getTabTitles(connection.id);
    const lower = new Map(titles.map((title) => [title.toLowerCase(), title]));

    const groups = [];
    for (const group of summaryGroups) {
      const title = group.tabs.map((tab) => lower.get(tab.toLowerCase())).find(Boolean);
      if (!title) {
        groups.push({ ...group, tab: "", items: [], total: 0, missing: true });
        continue;
      }
      const values = await readValues(connection.id, `'${title.replace(/'/g, "''")}'!A:Z`);
      groups.push({ ...group, tab: title, ...parseSummary(values), missing: false });
    }

    let transactionRows = [];
    try {
      transactionRows = await readValues(connection.id, `'${transactionTab.replace(/'/g, "''")}'!A:Z`);
    } catch (err) {
      if (err.status !== 404 && err.status !== 400) throw err;
    }

    return {
      connection,
      tabs: titles,
      groups,
      transactions: parseTransactions(transactionRows),
      loadedAt: Date.now()
    };
  }

  async function append(sub, records) {
    const connection = readConnection(sub);
    if (!connection) throw new Error("Choose a spreadsheet first");
    if (!records.length) return;

    const range = `'${transactionTab.replace(/'/g, "''")}'!A:Z`;
    let header = [];
    try {
      const values = await readValues(connection.id, `'${transactionTab.replace(/'/g, "''")}'!A1:Z1`);
      header = values[0] || [];
    } catch {
      /* the tab may not exist yet */
    }
    if (!header.length) await writeValues(connection.id, `'${transactionTab.replace(/'/g, "''")}'!A1`, [transactionHeaders]);

    const rows = records.map((record) => transactionHeaders.map((key) => {
      const value = record[key.toLowerCase()];
      return value == null ? "" : value;
    }));
    await appendValues(connection.id, range, rows);
  }

  window.AppSheets = {
    getConnection: readConnection,
    connect,
    disconnect: clearConnection,
    load,
    append
  };
})();

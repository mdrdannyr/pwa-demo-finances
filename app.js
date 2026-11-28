(() => {
  const $ = (id) => document.getElementById(id);
  const appLayout = document.querySelector(".app-layout");
  const pageTitle = $("page-title");
  const loginPage = $("page-login");
  const summaryPage = $("page-summary");
  const transactionsPage = $("page-transactions");
  const settingsPage = $("page-settings");
  const detailPage = $("detail-view");
  const navItems = [...document.querySelectorAll(".nav-item")];

  let auth = null;
  let workbook = null;
  let pendingRecords = [];
  let loading = false;
  let currentPage = "summary";
  let authGeneration = 0;

  const money = new Intl.NumberFormat("en-GB", { style: "currency", currency: "GBP" });

  function formatAmount(value) {
    const formatted = money.format(Math.abs(value));
    return value < 0 ? `-${formatted}` : formatted;
  }

  function formatTimestamp(ms) {
    const d = new Date(ms);
    const pad = (n) => String(n).padStart(2, "0");
    return `${d.getFullYear()}/${pad(d.getMonth() + 1)}/${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
  }

  function readableError(err) {
    const status = err && err.status;
    const text = (err && err.message) || String(err || "Something went wrong");
    if (status === 401 || status === 403) return `Google denied access (${status}). Choose the spreadsheet again or sign in.`;
    if (status === 404) return "That spreadsheet could not be found. Choose it again.";
    return text;
  }

  function setStatus(state, message) {
    const label = `${state}: ${message}`;
    for (const el of [$("status"), $("mobile-status")]) {
      el.textContent = message;
      el.className = `status ${state === "synced" ? "synced" : state}`;
    }
    document.title = `${label} · PWA Demo - Finances`;
  }

  function showPage(name) {
    const pages = { summary: summaryPage, transactions: transactionsPage, settings: settingsPage };
    const known = Object.keys(pages).includes(name) ? name : "summary";
    currentPage = known;
    loginPage.hidden = true;
    detailPage.hidden = true;
    Object.entries(pages).forEach(([key, el]) => { el.hidden = key !== known; });
    navItems.forEach((item) => {
      const active = item.dataset.page === known;
      item.classList.toggle("active", active);
      if (active) item.setAttribute("aria-current", "page");
      else item.removeAttribute("aria-current");
    });
    const titles = { summary: "Summary", transactions: "Expenses", settings: "Settings" };
    pageTitle.textContent = titles[known];
    try {
      history.replaceState(null, "", `#${known}`);
    } catch {
      /* srcdoc / restricted origins */
    }
  }

  function showDetail(title, content) {
    loginPage.hidden = true;
    summaryPage.hidden = true;
    transactionsPage.hidden = true;
    settingsPage.hidden = true;
    detailPage.hidden = false;
    navItems.forEach((item) => item.classList.remove("active"));
    pageTitle.textContent = title;
    $("detail-content").replaceChildren(content);
  }

  function element(tag, className, text) {
    const el = document.createElement(tag);
    if (className) el.className = className;
    if (text != null) el.textContent = text;
    return el;
  }

  function updateUser() {
    const profile = auth && auth.profile;
    const connection = (workbook && workbook.connection) ||
      (profile ? window.AppSheets.getConnection(profile.sub) : null);
    const sheetName = connection ? connection.name : "No spreadsheet chosen";
    for (const prefix of ["sidebar", "mobile"]) {
      const userBox = $(`${prefix}-user`);
      const avatar = $(`${prefix}-avatar`);
      const name = $(`${prefix}-name`);
      const sheet = $(`${prefix}-sheet`);
      if (!userBox || !name || !sheet) continue;
      userBox.hidden = !profile;
      name.textContent = profile ? profile.name : "";
      sheet.textContent = sheetName;
      if (avatar && profile && profile.picture) {
        avatar.src = profile.picture;
        avatar.hidden = false;
      } else if (avatar) {
        avatar.hidden = true;
      }
    }
  }

  function renderSummary() {
    const grid = $("summary-grid");
    const netWorth = $("net-worth");
    grid.replaceChildren();
    netWorth.hidden = true;
    $("sheet-prompt").hidden = !!(workbook && workbook.connection);

    if (!workbook) return;
    const total = workbook.groups.reduce((sum, group) => sum + (group.total || 0), 0);
    netWorth.hidden = false;
    netWorth.replaceChildren(
      element("div", "label", "Estimated net worth"),
      element("div", "amount", formatAmount(total)),
      element("div", "sub", `${workbook.groups.filter((g) => !g.missing).length} of ${workbook.groups.length} balance tabs found`)
    );

    workbook.groups.forEach((group) => {
      const card = element("button", "group-card");
      card.type = "button";
      card.append(
        element("span", "group-label", group.label),
        element("span", "group-total", group.missing ? "—" : formatAmount(group.total)),
        element("span", "group-tab", group.tab || "Tab not found")
      );
      card.addEventListener("click", () => showGroupDetail(group));
      grid.append(card);
    });
  }

  function showGroupDetail(group) {
    const content = element("div", "detail-list");
    content.append(element("h2", null, group.label));
    content.append(element("p", "setup-intro", group.tab ? `From the ${group.tab} tab.` : "This tab was not found in the spreadsheet."));
    (group.items || []).forEach((item) => {
      const row = element("div", "detail-row");
      row.append(element("span", "name", item.name), element("span", "value", formatAmount(item.value)));
      content.append(row);
    });
    content.append(element("div", "detail-row"));
    const totalRow = content.lastChild;
    totalRow.append(element("strong", null, "Total"), element("span", "value", group.missing ? "—" : formatAmount(group.total)));
    showDetail(group.label, content);
  }

  function renderTransactions() {
    const list = $("month-list");
    list.replaceChildren();
    const months = new Map();
    (workbook ? workbook.transactions : []).forEach((tx) => {
      const month = String(tx.date || "").slice(0, 7) || "Unknown";
      if (!months.has(month)) months.set(month, []);
      months.get(month).push(tx);
    });

    if (!months.size) {
      list.append(element("p", "setup-note", "No transactions in the sheet yet. Upload a Max or Cal report above."));
      return;
    }

    [...months.entries()].sort((a, b) => b[0].localeCompare(a[0])).forEach(([month, rows]) => {
      const categories = new Map();
      rows.forEach((tx) => {
        if (tx.amount >= 0) return;
        categories.set(tx.category, (categories.get(tx.category) || 0) + Math.abs(tx.amount));
      });
      const spend = [...categories.values()].reduce((sum, value) => sum + value, 0);
      const card = element("div", "month-card");
      const head = element("div", "month-head");
      const label = month === "Unknown" ? "Unknown month" : new Date(`${month}-01T00:00:00`).toLocaleDateString("en-GB", { month: "long", year: "numeric" });
      head.append(element("span", null, label), element("span", "negative", formatAmount(-spend)));
      const body = element("div", "month-body");
      [...categories.entries()].sort((a, b) => b[1] - a[1]).forEach(([category, value]) => {
        const button = element("button", "category-row");
        button.type = "button";
        button.append(element("span", null, category), element("span", "value negative", formatAmount(-value)));
        button.addEventListener("click", () => showCategoryDetail(month, category));
        body.append(button);
      });
      card.append(head, body);
      list.append(card);
    });
  }

  function showCategoryDetail(month, category) {
    const rows = (workbook ? workbook.transactions : []).filter(
      (tx) => String(tx.date || "").slice(0, 7) === month && tx.category === category
    );
    const total = rows.reduce((sum, tx) => sum + Math.min(tx.amount, 0), 0);
    const content = element("div", "detail-list");
    content.append(element("h2", null, category));
    content.append(element("p", "setup-intro", `${rows.length} transaction${rows.length === 1 ? "" : "s"} · ${month}`));
    rows.sort((a, b) => String(b.date).localeCompare(String(a.date))).forEach((tx) => {
      const row = element("div", "transaction-row");
      const left = element("div");
      left.append(element("div", "name", tx.description), element("small", null, `${tx.date}${tx.source ? ` · ${tx.source}` : ""}`));
      row.append(left, element("span", `value ${tx.amount < 0 ? "negative" : "positive"}`, formatAmount(tx.amount)));
      content.append(row);
    });
    content.append(element("div", "detail-row"));
    content.lastChild.append(element("strong", null, "Total spend"), element("span", "value negative", formatAmount(total)));
    showDetail(category, content);
  }

  function renderSettings() {
    const connection = (workbook && workbook.connection) ||
      (auth && auth.profile ? window.AppSheets.getConnection(auth.profile.sub) : null);
    $("sheet-detail").textContent = connection
      ? `Reading from ${connection.name}. Summary tabs and Transactions are updated from this spreadsheet.`
      : "No spreadsheet chosen yet.";
    const lastSync = $("last-sync");
    lastSync.hidden = !(workbook && workbook.loadedAt);
    if (workbook && workbook.loadedAt) lastSync.textContent = `Last synced: ${formatTimestamp(workbook.loadedAt)}`;
    $("app-version").textContent = `Version: ${window.APP_VERSION || "unknown"} · v${window.APP_CACHE_VERSION || "?"}`;
  }

  function render() {
    updateUser();
    renderSummary();
    renderTransactions();
    renderSettings();
  }

  async function loadData() {
    if (!auth || !auth.signedIn || loading) return;
    const sub = auth.profile.sub;
    if (!window.AppSheets.getConnection(sub)) {
      workbook = null;
      render();
      setStatus("ready", "Choose a spreadsheet to begin.");
      return;
    }
    loading = true;
    setStatus("syncing", "Loading spreadsheet…");
    try {
      workbook = await window.AppSheets.load(sub);
      render();
      setStatus("synced", `Loaded ${workbook.connection.name}`);
    } catch (err) {
      render();
      setStatus("error", readableError(err));
    } finally {
      loading = false;
    }
  }

  async function chooseSheet() {
    if (!auth || !auth.signedIn) return;
    try {
      setStatus("syncing", "Opening Google Picker…");
      const connection = await window.AppSheets.connect(auth.profile.sub);
      if (!connection) {
        setStatus("ready", "Spreadsheet selection cancelled.");
        return;
      }
      await loadData();
    } catch (err) {
      setStatus("error", readableError(err));
    }
  }

  async function handleFile(file) {
    if (!file) return;
    $("upload-note").textContent = "";
    $("upload-preview").hidden = true;
    try {
      const text = await file.text();
      pendingRecords = window.AppCsv.normalize(text, $("report-provider").value);
      const body = $("preview-body");
      body.replaceChildren();
      pendingRecords.slice(0, 25).forEach((record) => {
        const row = document.createElement("tr");
        [record.date, record.description, formatAmount(record.amount), record.category].forEach((value) => {
          const cell = document.createElement("td");
          cell.textContent = value;
          row.append(cell);
        });
        body.append(row);
      });
      $("preview-count").textContent = `${pendingRecords.length} row${pendingRecords.length === 1 ? "" : "s"} ready${pendingRecords.length > 25 ? " (first 25 shown)" : ""}.`;
      $("upload-preview").hidden = pendingRecords.length === 0;
      if (!pendingRecords.length) $("upload-note").textContent = "No rows were found. Check the CSV columns and provider.";
    } catch (err) {
      $("upload-note").textContent = readableError(err);
    }
  }

  async function addTransactions() {
    if (!auth || !auth.signedIn || !pendingRecords.length) return;
    try {
      $("upload-note").textContent = "Adding rows…";
      await window.AppSheets.append(auth.profile.sub, pendingRecords);
      const count = pendingRecords.length;
      pendingRecords = [];
      $("upload-preview").hidden = true;
      $("report-file").value = "";
      await loadData();
      $("upload-note").textContent = `Added ${count} categorized row${count === 1 ? "" : "s"} to the Transactions tab.`;
    } catch (err) {
      $("upload-note").textContent = readableError(err);
      setStatus("error", readableError(err));
    }
  }

  function handleAuth(next) {
    const generation = ++authGeneration;
    auth = next;
    if (!next.signedIn) {
      workbook = null;
      pendingRecords = [];
      document.body.classList.add("logged-out");
      appLayout.hidden = false;
      loginPage.hidden = false;
      [summaryPage, transactionsPage, settingsPage, detailPage].forEach((el) => { el.hidden = true; });
      try {
        history.replaceState(null, "", "#login");
      } catch {
        /* ignore */
      }
      return;
    }

    document.body.classList.remove("logged-out");
    appLayout.hidden = false;
    updateUser();
    const hash = location.hash.slice(1);
    showPage(["summary", "transactions", "settings"].includes(hash) ? hash : "summary");
    const sub = next.profile.sub;
    if (!window.AppSheets.getConnection(sub)) {
      workbook = null;
      render();
      setStatus("ready", "Choose a spreadsheet to begin.");
      return;
    }
    window.AppAuth.getAccessToken({ silentOnly: true })
      .then(() => generation === authGeneration && loadData())
      .catch(() => {
        if (generation !== authGeneration) return;
        render();
        setStatus("ready", "Google needs you to choose the spreadsheet again.");
      });
  }

  navItems.forEach((item) => item.addEventListener("click", () => showPage(item.dataset.page)));
  $("mobile-settings").addEventListener("click", () => showPage("settings"));
  $("detail-back").addEventListener("click", () => showPage(currentPage === "settings" ? "settings" : currentPage === "transactions" ? "transactions" : "summary"));
  $("choose-sheet").addEventListener("click", chooseSheet);
  $("change-sheet").addEventListener("click", chooseSheet);
  $("settings-signout").addEventListener("click", () => window.AppAuth.signOut());
  $("report-provider").addEventListener("change", () => {
    if ($("report-file").value) $("report-file").dispatchEvent(new Event("change"));
  });
  $("report-file").addEventListener("change", (event) => handleFile(event.target.files[0]));
  $("add-transactions").addEventListener("click", addTransactions);
  window.addEventListener("hashchange", () => {
    if (auth && auth.signedIn) showPage(location.hash.slice(1));
  });
  window.addEventListener("online", () => auth && auth.signedIn && loadData());
  window.addEventListener("offline", () => setStatus("offline", "Offline — last loaded data is shown."));

  window.AppAuth.onAuthChange(handleAuth);
  $("app-version").textContent = `Version: ${window.APP_VERSION || "unknown"} · v${window.APP_CACHE_VERSION || "?"}`;

  if ("serviceWorker" in navigator) {
    window.addEventListener("load", () => {
      navigator.serviceWorker.register("sw.js").catch(() => {});
    });
  }
})();

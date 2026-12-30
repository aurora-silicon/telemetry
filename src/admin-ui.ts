export const ADMIN_HTML = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>Aurora Telemetry — Admin Analytics</title>
  <style>
    :root {
      --bg: #0b101b;
      --panel: #131a2a;
      --panel-2: #182235;
      --border: #24314a;
      --text: #e6edf7;
      --muted: #8fa3bf;
      --accent: #60a5fa;
      --green: #34d399;
      --amber: #fbbf24;
      --purple: #a78bfa;
      --rose: #fb7185;
      --mono: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
      --sans: system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
    }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      background: var(--bg);
      color: var(--text);
      font-family: var(--sans);
      font-size: 14px;
      line-height: 1.5;
    }
    .wrap {
      max-width: 1240px;
      margin: 0 auto;
      padding: 20px;
    }
    header {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      padding-bottom: 16px;
      border-bottom: 1px solid var(--border);
      margin-bottom: 20px;
    }
    .brand {
      display: flex;
      align-items: center;
      gap: 10px;
    }
    .brand h1 {
      margin: 0;
      font-size: 18px;
      font-weight: 600;
      letter-spacing: -0.01em;
    }
    .pill {
      font-size: 11px;
      padding: 2px 8px;
      border-radius: 999px;
      background: rgba(96, 165, 250, 0.14);
      color: var(--accent);
      border: 1px solid rgba(96, 165, 250, 0.35);
      font-family: var(--mono);
    }
    .controls {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 8px;
    }
    select, input[type="password"], input[type="search"], button {
      background: var(--panel-2);
      color: var(--text);
      border: 1px solid var(--border);
      border-radius: 6px;
      padding: 7px 10px;
      font-size: 13px;
      font-family: inherit;
    }
    button {
      cursor: pointer;
      font-weight: 500;
    }
    button:hover { border-color: var(--accent); }
    button.primary {
      background: #2563eb;
      border-color: #3b82f6;
      color: #fff;
    }
    button.primary:hover { background: #1d4ed8; }
    button.danger {
      border-color: rgba(251, 113, 133, 0.45);
      color: var(--rose);
    }
    .auth-card {
      max-width: 440px;
      margin: 72px auto;
      background: var(--panel);
      border: 1px solid var(--border);
      border-radius: 10px;
      padding: 24px;
    }
    .auth-card h2 { margin: 0 0 8px; font-size: 17px; }
    .auth-card p { margin: 0 0 16px; color: var(--muted); font-size: 13px; }
    .auth-row { display: flex; gap: 8px; }
    .auth-row input { flex: 1; font-family: var(--mono); }
    .error-msg {
      margin-top: 10px;
      color: var(--rose);
      font-size: 13px;
      min-height: 18px;
    }
    .hidden { display: none !important; }
    .kpis {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(170px, 1fr));
      gap: 12px;
      margin-bottom: 18px;
    }
    .card {
      background: var(--panel);
      border: 1px solid var(--border);
      border-radius: 10px;
      padding: 16px;
    }
    .kpi-label {
      color: var(--muted);
      font-size: 12px;
      text-transform: uppercase;
      letter-spacing: 0.04em;
    }
    .kpi-value {
      font-size: 24px;
      font-weight: 600;
      font-family: var(--mono);
      margin-top: 4px;
    }
    .kpi-sub {
      color: var(--muted);
      font-size: 12px;
      margin-top: 2px;
      font-family: var(--mono);
    }
    .grid-2 {
      display: grid;
      grid-template-columns: 2fr 1fr;
      gap: 14px;
      margin-bottom: 14px;
    }
    .grid-3 {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(280px, 1fr));
      gap: 14px;
      margin-bottom: 14px;
    }
    @media (max-width: 900px) {
      .grid-2 { grid-template-columns: 1fr; }
    }
    .card h3 {
      margin: 0 0 12px;
      font-size: 14px;
      font-weight: 600;
      display: flex;
      justify-content: space-between;
      align-items: center;
    }
    .card h3 span {
      font-size: 12px;
      font-weight: 400;
      color: var(--muted);
      font-family: var(--mono);
    }
    .chart-box { width: 100%; overflow-x: auto; }
    .legend {
      display: flex;
      flex-wrap: wrap;
      gap: 12px;
      margin-top: 8px;
      font-size: 12px;
      color: var(--muted);
    }
    .legend-item { display: inline-flex; align-items: center; gap: 6px; }
    .swatch { width: 10px; height: 10px; border-radius: 2px; display: inline-block; }
    .bar-list { display: flex; flex-direction: column; gap: 9px; }
    .bar-row-head {
      display: flex;
      justify-content: space-between;
      font-size: 12px;
      margin-bottom: 3px;
      font-family: var(--mono);
    }
    .bar-track {
      height: 7px;
      background: var(--panel-2);
      border-radius: 999px;
      overflow: hidden;
    }
    .bar-fill { height: 100%; border-radius: 999px; }
    .table-head {
      display: flex;
      flex-wrap: wrap;
      justify-content: space-between;
      align-items: center;
      gap: 10px;
      margin-bottom: 10px;
    }
    table {
      width: 100%;
      border-collapse: collapse;
      font-size: 13px;
    }
    th, td {
      text-align: left;
      padding: 8px 10px;
      border-bottom: 1px solid var(--border);
      vertical-align: top;
    }
    th {
      color: var(--muted);
      font-size: 11px;
      text-transform: uppercase;
      letter-spacing: 0.04em;
    }
    tbody tr { cursor: pointer; }
    tbody tr:hover { background: var(--panel-2); }
    tbody tr.selected { background: rgba(96, 165, 250, 0.14); }
    .mono { font-family: var(--mono); font-size: 12px; }
    .badge {
      display: inline-block;
      padding: 2px 7px;
      border-radius: 4px;
      font-family: var(--mono);
      font-size: 11px;
      border: 1px solid var(--border);
    }
    .inspector {
      margin-top: 14px;
    }
    .inspector-bar {
      display: flex;
      flex-wrap: wrap;
      justify-content: space-between;
      align-items: center;
      gap: 8px;
      margin-bottom: 8px;
    }
    pre {
      margin: 0;
      background: #080c14;
      border: 1px solid var(--border);
      border-radius: 8px;
      padding: 12px;
      overflow: auto;
      max-height: 420px;
      font-family: var(--mono);
      font-size: 12px;
      color: #dbeafe;
    }
    .muted { color: var(--muted); }
    .notice {
      font-size: 12px;
      color: var(--amber);
      margin-bottom: 12px;
    }
  </style>
</head>
<body>
  <div class="wrap">
    <header>
      <div class="brand">
        <h1>Aurora Telemetry</h1>
        <span class="pill">admin analytics</span>
      </div>
      <div id="top-controls" class="controls hidden">
        <select id="type-filter" aria-label="Filter by event type">
          <option value="">All event types</option>
        </select>
        <select id="days-filter" aria-label="Time range">
          <option value="7">Last 7 days</option>
          <option value="14">Last 14 days</option>
          <option value="30" selected>Last 30 days</option>
          <option value="90">Last 90 days</option>
        </select>
        <button id="refresh-btn" type="button">Refresh</button>
        <button id="download-ndjson-btn" type="button">Download NDJSON</button>
        <button id="logout-btn" class="danger" type="button">Lock</button>
      </div>
    </header>

    <section id="live-view" class="card" style="margin-bottom:20px">
      <div class="table-head">
        <h3 style="margin:0">Installs, live&nbsp; <span id="live-updated"></span></h3>
        <button id="live-refresh-btn" type="button">Refresh</button>
      </div>
      <p id="live-status" class="muted" role="status">Loading…</p>
      <div id="live-kpis" class="kpis"></div>
      <div id="live-panels" class="grid-3"></div>
    </section>

    <section id="auth-view" class="auth-card">
      <h2>Admin Sign-In</h2>
      <p>Enter the private Bearer export token for <code>telemetry.aurorasilicon.org</code>. The token stays in <code>sessionStorage</code> for this tab only and is never sent in URLs.</p>
      <form id="auth-form" class="auth-row">
        <input id="token-input" type="password" placeholder="EXPORT_TOKEN" autocomplete="off" required />
        <button class="primary" type="submit">Unlock</button>
      </form>
      <div id="auth-error" class="error-msg"></div>
    </section>

    <main id="app-view" class="hidden">
      <div id="status-notice" class="notice hidden"></div>

      <section class="kpis" id="kpi-grid"></section>

      <section class="grid-2">
        <div class="card">
          <h3>Daily Event Volume <span id="chart-subtitle"></span></h3>
          <div id="daily-chart" class="chart-box"></div>
          <div id="chart-legend" class="legend"></div>
        </div>
        <div class="card">
          <h3>Event Types <span id="types-subtitle"></span></h3>
          <div id="types-bars" class="bar-list"></div>
        </div>
      </section>

      <section class="grid-3">
        <div class="card">
          <h3>GPU Benchmarks <span>gpubench</span></h3>
          <div id="panel-gpubench" class="bar-list"></div>
        </div>
        <div class="card">
          <h3>Installer Opt-In <span>installer</span></h3>
          <div id="panel-installer" class="bar-list"></div>
        </div>
        <div class="card">
          <h3>Device Qualification <span>aurora-diag</span></h3>
          <div id="panel-qual" class="bar-list"></div>
        </div>
      </section>

      <section class="card">
        <div class="table-head">
          <h3 style="margin:0">Recent Events <span id="recent-subtitle"></span></h3>
          <input id="search-input" type="search" placeholder="Filter sampled events..." />
        </div>
        <div style="overflow-x:auto">
          <table>
            <thead>
              <tr>
                <th>Received (UTC)</th>
                <th>Type</th>
                <th>Source</th>
                <th>Summary</th>
                <th>Size</th>
              </tr>
            </thead>
            <tbody id="events-tbody"></tbody>
          </table>
        </div>
        <div id="inspector" class="inspector hidden">
          <div class="inspector-bar">
            <span id="inspector-title" class="mono muted"></span>
            <div class="controls">
              <button id="copy-json-btn" type="button">Copy JSON</button>
              <button id="save-json-btn" type="button">Download JSON</button>
            </div>
          </div>
          <pre id="inspector-body"></pre>
        </div>
      </section>
    </main>
  </div>

  <script>
    (() => {
      const STORAGE_KEY = "aurora_telemetry_admin_token";
      const PALETTE = {
        gpubench: "#60a5fa",
        installer: "#34d399",
        "device-qualification": "#a78bfa",
      };
      const FALLBACK_COLORS = ["#fbbf24", "#fb7185", "#38bdf8", "#f97316", "#2dd4bf"];

      let state = { data: null, selectedKey: null, selectedRaw: "" };

      const $ = (id) => document.getElementById(id);
      const colorForType = (t) => {
        if (PALETTE[t]) return PALETTE[t];
        let hash = 0;
        for (let i = 0; i < t.length; i += 1) hash = (hash * 31 + t.charCodeAt(i)) >>> 0;
        return FALLBACK_COLORS[hash % FALLBACK_COLORS.length];
      };
      const fmtBytes = (n) => {
        if (n < 1024) return n + " B";
        if (n < 1024 * 1024) return (n / 1024).toFixed(1) + " KiB";
        return (n / (1024 * 1024)).toFixed(2) + " MiB";
      };
      const fmtUtc = (iso) => (iso ? iso.replace("T", " ").replace(/\\.\\d+Z$/, "Z") : "—");
      const getToken = () => sessionStorage.getItem(STORAGE_KEY) || "";
      const setToken = (tok) => {
        if (tok) sessionStorage.setItem(STORAGE_KEY, tok);
        else sessionStorage.removeItem(STORAGE_KEY);
      };

      async function apiFetch(path) {
        const token = getToken();
        const res = await fetch(path, {
          headers: { Authorization: "Bearer " + token },
          cache: "no-store",
        });
        if (res.status === 401 || res.status === 503) {
          const body = await res.json().catch(() => ({}));
          const err = new Error(body.message || ("HTTP " + res.status));
          err.status = res.status;
          throw err;
        }
        if (!res.ok) {
          throw new Error("HTTP " + res.status);
        }
        return res;
      }

      function clearNode(node) {
        while (node.firstChild) node.removeChild(node.firstChild);
      }

      function el(tag, attrs, text) {
        const node = document.createElement(tag);
        if (attrs) {
          for (const [k, v] of Object.entries(attrs)) {
            if (k === "class") node.className = v;
            else node.setAttribute(k, v);
          }
        }
        if (text !== undefined && text !== null) node.textContent = String(text);
        return node;
      }

      function renderBars(container, entries, colorFn) {
        clearNode(container);
        if (!entries.length) {
          container.appendChild(el("div", { class: "muted" }, "No data in current sample."));
          return;
        }
        const max = Math.max(1, ...entries.map((e) => e.value));
        for (const item of entries) {
          const row = el("div");
          const head = el("div", { class: "bar-row-head" });
          head.appendChild(el("span", null, item.label));
          head.appendChild(el("span", { class: "muted" }, item.right));
          const track = el("div", { class: "bar-track" });
          const fill = el("div", { class: "bar-fill" });
          fill.style.width = Math.max(2, Math.round((item.value / max) * 100)) + "%";
          fill.style.background = colorFn(item.label);
          track.appendChild(fill);
          row.appendChild(head);
          row.appendChild(track);
          container.appendChild(row);
        }
      }

      function mapEntries(obj) {
        return Object.entries(obj || {})
          .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
          .slice(0, 8)
          .map(([label, count]) => ({ label, value: count, right: String(count) }));
      }

      function renderKpis(data) {
        const grid = $("kpi-grid");
        clearNode(grid);
        const cards = [
          { label: "Total Events", value: data.totals.events.toLocaleString(), sub: data.list_truncated ? "5,000+ (capped)" : "in private R2" },
          { label: "Last 24 Hours", value: data.totals.last_24h.toLocaleString(), sub: "rolling 24h" },
          { label: "Last 7 Days", value: data.totals.last_7d.toLocaleString(), sub: "rolling 7d" },
          { label: "Storage Used", value: fmtBytes(data.totals.bytes), sub: data.totals.types + " event type(s)" },
          { label: "Latest Event", value: data.totals.latest_at ? data.totals.latest_at.slice(0, 10) : "—", sub: data.totals.latest_at ? data.totals.latest_at.slice(11, 19) + " UTC" : "no events yet" },
        ];
        for (const c of cards) {
          const card = el("div", { class: "card" });
          card.appendChild(el("div", { class: "kpi-label" }, c.label));
          card.appendChild(el("div", { class: "kpi-value" }, c.value));
          card.appendChild(el("div", { class: "kpi-sub" }, c.sub));
          grid.appendChild(card);
        }
      }

      function renderDailyChart(data) {
        const box = $("daily-chart");
        const legend = $("chart-legend");
        clearNode(box);
        clearNode(legend);

        const days = data.daily || [];
        const types = (data.by_type || []).map((t) => t.type);
        $("chart-subtitle").textContent = days.length + "d UTC";

        const maxTotal = Math.max(1, ...days.map((d) => d.total));
        const W = 720, H = 190, padL = 36, padR = 10, padT = 10, padB = 26;
        const plotW = W - padL - padR;
        const plotH = H - padT - padB;
        const ns = "http://www.w3.org/2000/svg";
        const svg = document.createElementNS(ns, "svg");
        svg.setAttribute("viewBox", "0 0 " + W + " " + H);
        svg.setAttribute("width", "100%");
        svg.setAttribute("height", String(H));

        for (let i = 0; i <= 3; i += 1) {
          const y = padT + (plotH * i) / 3;
          const val = Math.round(maxTotal * (1 - i / 3));
          const line = document.createElementNS(ns, "line");
          line.setAttribute("x1", String(padL));
          line.setAttribute("x2", String(W - padR));
          line.setAttribute("y1", String(y));
          line.setAttribute("y2", String(y));
          line.setAttribute("stroke", "#24314a");
          line.setAttribute("stroke-dasharray", "3 3");
          svg.appendChild(line);

          const label = document.createElementNS(ns, "text");
          label.setAttribute("x", String(padL - 6));
          label.setAttribute("y", String(y + 4));
          label.setAttribute("text-anchor", "end");
          label.setAttribute("fill", "#8fa3bf");
          label.setAttribute("font-size", "10");
          label.textContent = String(val);
          svg.appendChild(label);
        }

        const step = plotW / Math.max(1, days.length);
        const barW = Math.max(3, Math.min(22, step * 0.72));
        const labelEvery = Math.max(1, Math.ceil(days.length / 7));

        days.forEach((day, idx) => {
          const x = padL + idx * step + (step - barW) / 2;
          let yCursor = padT + plotH;
          for (const t of types) {
            const count = day.by_type[t] || 0;
            if (!count) continue;
            const h = Math.max(1, (count / maxTotal) * plotH);
            yCursor -= h;
            const rect = document.createElementNS(ns, "rect");
            rect.setAttribute("x", String(x));
            rect.setAttribute("y", String(yCursor));
            rect.setAttribute("width", String(barW));
            rect.setAttribute("height", String(h));
            rect.setAttribute("rx", "2");
            rect.setAttribute("fill", colorForType(t));
            const title = document.createElementNS(ns, "title");
            title.textContent = day.date + " · " + t + ": " + count;
            rect.appendChild(title);
            svg.appendChild(rect);
          }

          if (idx % labelEvery === 0 || idx === days.length - 1) {
            const tx = document.createElementNS(ns, "text");
            tx.setAttribute("x", String(x + barW / 2));
            tx.setAttribute("y", String(H - 8));
            tx.setAttribute("text-anchor", "middle");
            tx.setAttribute("fill", "#8fa3bf");
            tx.setAttribute("font-size", "10");
            tx.textContent = day.date.slice(5);
            svg.appendChild(tx);
          }
        });

        box.appendChild(svg);

        for (const t of types) {
          const item = el("span", { class: "legend-item" });
          const sw = el("span", { class: "swatch" });
          sw.style.background = colorForType(t);
          item.appendChild(sw);
          item.appendChild(document.createTextNode(t));
          legend.appendChild(item);
        }
      }

      function renderDomainPanels(data) {
        const b = data.breakdowns;
        const gb = $("panel-gpubench");
        clearNode(gb);
        if (!b.gpubench.sampled) {
          gb.appendChild(el("div", { class: "muted" }, "No gpubench events in sample."));
        } else {
          gb.appendChild(
            el(
              "div",
              { class: "mono muted" },
              "sampled=" + b.gpubench.sampled + " · ok=" + b.gpubench.results.ok + " skip=" + b.gpubench.results.skip + " fail=" + b.gpubench.results.fail
            )
          );
          const list = el("div", { class: "bar-list" });
          renderBars(list, mapEntries(b.gpubench.by_device), () => "#60a5fa");
          gb.appendChild(list);
        }

        const inst = $("panel-installer");
        clearNode(inst);
        if (!b.installer.sampled) {
          inst.appendChild(el("div", { class: "muted" }, "No installer events in sample."));
        } else {
          inst.appendChild(el("div", { class: "mono muted" }, "sampled=" + b.installer.sampled + " (by profile)"));
          const list = el("div", { class: "bar-list" });
          renderBars(list, mapEntries(b.installer.by_profile), () => "#34d399");
          inst.appendChild(list);
        }

        const qual = $("panel-qual");
        clearNode(qual);
        if (!b.device_qualification.sampled) {
          qual.appendChild(el("div", { class: "muted" }, "No device-qualification events in sample."));
        } else {
          const states = Object.entries(b.device_qualification.feature_states)
            .map(([k, v]) => k + "=" + v)
            .join(" ");
          qual.appendChild(el("div", { class: "mono muted" }, "sampled=" + b.device_qualification.sampled + (states ? " · " + states : "")));
          const list = el("div", { class: "bar-list" });
          renderBars(list, mapEntries(b.device_qualification.by_board), () => "#a78bfa");
          qual.appendChild(list);
        }
      }

      function renderRecentTable(data) {
        const tbody = $("events-tbody");
        clearNode(tbody);
        const q = $("search-input").value.trim().toLowerCase();
        const rows = (data.recent || []).filter((r) => {
          if (!q) return true;
          return (
            r.type.toLowerCase().includes(q) ||
            (r.source || "").toLowerCase().includes(q) ||
            r.summary.toLowerCase().includes(q) ||
            r.id.toLowerCase().includes(q)
          );
        });
        $("recent-subtitle").textContent = rows.length + " / " + (data.recent || []).length + " sampled";
        if (!rows.length) {
          const tr = el("tr");
          const td = el("td", { colspan: "5", class: "muted" }, "No matching events.");
          tr.appendChild(td);
          tbody.appendChild(tr);
          return;
        }
        for (const r of rows) {
          const tr = el("tr");
          if (state.selectedKey === r.key) tr.className = "selected";
          tr.addEventListener("click", () => inspectEvent(r.key));
          tr.appendChild(el("td", { class: "mono" }, fmtUtc(r.received_at)));
          const typeTd = el("td");
          const badge = el("span", { class: "badge" }, r.type);
          badge.style.borderColor = colorForType(r.type);
          badge.style.color = colorForType(r.type);
          typeTd.appendChild(badge);
          tr.appendChild(typeTd);
          tr.appendChild(el("td", { class: "mono muted" }, r.source || "—"));
          tr.appendChild(el("td", { class: "mono" }, r.summary));
          tr.appendChild(el("td", { class: "mono muted" }, fmtBytes(r.size)));
          tbody.appendChild(tr);
        }
      }

      async function inspectEvent(key) {
        state.selectedKey = key;
        if (state.data) renderRecentTable(state.data);
        $("inspector").classList.remove("hidden");
        $("inspector-title").textContent = key;
        $("inspector-body").textContent = "Loading...";
        try {
          const res = await apiFetch("/v1/export/object?key=" + encodeURIComponent(key));
          const parsed = await res.json();
          const pretty = JSON.stringify(parsed, null, 2);
          state.selectedRaw = pretty;
          $("inspector-body").textContent = pretty;
        } catch (err) {
          $("inspector-body").textContent = "Failed to load object: " + err.message;
        }
      }

      function populateTypeSelect(types) {
        const sel = $("type-filter");
        const current = sel.value;
        const known = new Set(["", ...types.map((t) => t.type)]);
        clearNode(sel);
        sel.appendChild(el("option", { value: "" }, "All event types"));
        for (const t of [...known].filter(Boolean).sort()) {
          sel.appendChild(el("option", { value: t }, t));
        }
        sel.value = known.has(current) ? current : "";
      }

      async function loadAnalytics() {
        const params = new URLSearchParams();
        const typeVal = $("type-filter").value;
        const daysVal = $("days-filter").value;
        if (typeVal) params.set("type", typeVal);
        params.set("days", daysVal);
        try {
          const res = await apiFetch("/v1/admin/analytics?" + params.toString());
          const data = await res.json();
          state.data = data;

          $("auth-view").classList.add("hidden");
          $("app-view").classList.remove("hidden");
          $("top-controls").classList.remove("hidden");
          $("auth-error").textContent = "";

          if (!typeVal) populateTypeSelect(data.by_type || []);

          const notice = $("status-notice");
          if (data.list_truncated) {
            notice.textContent = "Listing capped at 5,000 objects; use scripts/export.py for full warehouse sync.";
            notice.classList.remove("hidden");
          } else {
            notice.classList.add("hidden");
          }

          renderKpis(data);
          renderDailyChart(data);

          const total = Math.max(1, data.totals.events);
          $("types-subtitle").textContent = data.totals.types + " type(s)";
          renderBars(
            $("types-bars"),
            (data.by_type || []).map((t) => ({
              label: t.type,
              value: t.count,
              right: t.count + " (" + Math.round((t.count / total) * 100) + "% · " + fmtBytes(t.bytes) + ")",
            })),
            colorForType
          );

          renderDomainPanels(data);
          renderRecentTable(data);
        } catch (err) {
          if (err.status === 401 || err.status === 503) {
            setToken("");
            $("app-view").classList.add("hidden");
            $("top-controls").classList.add("hidden");
            $("auth-view").classList.remove("hidden");
            $("auth-error").textContent = err.message;
          } else {
            $("status-notice").textContent = "Error loading analytics: " + err.message;
            $("status-notice").classList.remove("hidden");
          }
        }
      }

      $("auth-form").addEventListener("submit", (e) => {
        e.preventDefault();
        const tok = $("token-input").value.trim();
        if (!tok) return;
        $("token-input").value = "";
        setToken(tok);
        loadAnalytics();
      });

      $("refresh-btn").addEventListener("click", loadAnalytics);
      $("type-filter").addEventListener("change", loadAnalytics);
      $("days-filter").addEventListener("change", loadAnalytics);
      $("search-input").addEventListener("input", () => {
        if (state.data) renderRecentTable(state.data);
      });

      $("logout-btn").addEventListener("click", () => {
        setToken("");
        state = { data: null, selectedKey: null, selectedRaw: "" };
        $("inspector").classList.add("hidden");
        $("app-view").classList.add("hidden");
        $("top-controls").classList.add("hidden");
        $("auth-view").classList.remove("hidden");
      });

      $("copy-json-btn").addEventListener("click", () => {
        if (state.selectedRaw && navigator.clipboard) {
          navigator.clipboard.writeText(state.selectedRaw).catch(() => {});
        }
      });

      $("save-json-btn").addEventListener("click", () => {
        if (!state.selectedRaw || !state.selectedKey) return;
        const blob = new Blob([state.selectedRaw + "\\n"], { type: "application/json" });
        const a = document.createElement("a");
        a.href = URL.createObjectURL(blob);
        a.download = state.selectedKey.split("/").pop() || "event.json";
        a.click();
        setTimeout(() => URL.revokeObjectURL(a.href), 1000);
      });

      $("download-ndjson-btn").addEventListener("click", async () => {
        try {
          const params = new URLSearchParams({ limit: "500" });
          if ($("type-filter").value) params.set("type", $("type-filter").value);
          const res = await apiFetch("/v1/export/ndjson?" + params.toString());
          const blob = await res.blob();
          const a = document.createElement("a");
          a.href = URL.createObjectURL(blob);
          const suffix = $("type-filter").value || "all";
          a.download = "aurora-telemetry-" + suffix + ".ndjson";
          a.click();
          setTimeout(() => URL.revokeObjectURL(a.href), 1000);
        } catch (err) {
          $("status-notice").textContent = "NDJSON download failed: " + err.message;
          $("status-notice").classList.remove("hidden");
        }
      });

      // Live install totals. Cloudflare Access signs the person in, not the token.
      const LIVE_PANELS = [
        ["Mac model", (d) => d.by_model], ["Distribution", (d) => d.by_distro],
        ["Desktop", (d) => d.by_desktop], ["Mac family, distribution, desktop", (d) => d.by_system],
        ["Channel", (d) => d.by_channel], ["Kind of install", (d) => d.by_mode],
        ["Encrypted", (d) => d.by_encryption], ["macOS", (d) => d.by_macos],
        ["Installer version", (d) => d.details["completed.installer"]],
        ["Release", (d) => d.details["completed.release"]],
        ["Failed: step", (d) => d.failed_phases],
        ["Failed: reason", (d) => d.details["failed.reason"]], ["Failed: system", (d) => d.details["failed.system"]],
        ["Failed: model", (d) => d.details["failed.model"]],
        ["Failed: channel", (d) => d.details["failed.channel"]],
        ["Failed: release", (d) => d.details["failed.release"]],
        ["Stage 1", (d) => d.first_boot.by_stage1], ["Stage 2", (d) => d.first_boot.by_stage2],
        ["U-Boot", (d) => d.first_boot.by_uboot],
        ["Stage 1, Stage 2, U-Boot together", (d) => d.first_boot.by_boot_set],
        ["Stub firmware", (d) => d.first_boot.by_stub_firmware],
        ["System firmware", (d) => d.first_boot.by_system_firmware],
        ["Failed services at first start", (d) => d.details["boot.failed_units"]],
        ["Setup errors: step", (d) => d.first_boot.setup_errors],
        ["Setup errors: system", (d) => d.details["error.system"]],
        ["Setup errors: Stage 2", (d) => d.details["error.stage2"]],
        ["Upgrades: source", (d) => d.upgrades && d.upgrades.by_source],
        ["Upgrades: source and version", (d) => d.details["upgrade.finished.source_version"]],
        ["Upgrades: target", (d) => d.upgrades && d.upgrades.by_target],
        ["Upgrades: Mac model", (d) => d.upgrades && d.upgrades.by_model],
        ["Upgrades: boot firmware before", (d) => d.upgrades && d.upgrades.by_boot_firmware_before],
        ["Upgrades failed: reason", (d) => d.details["upgrade.failed.reason"]],
        ["Upgrades failed: source", (d) => d.details["upgrade.failed.source"]],
        ["Upgrades failed: source and version", (d) => d.details["upgrade.failed.source_version"]],
        ["Upgrades failed: target", (d) => d.details["upgrade.failed.target"]],
        ["Upgrades failed: Mac model", (d) => d.details["upgrade.failed.model"]],
        ["Upgrades failed: boot firmware before", (d) => d.details["upgrade.failed.boot_firmware_before"]],
        ["Stub upgrades: Mac model", (d) => d.stub_upgrades && d.stub_upgrades.by_model],
        ["Stub upgrades: boot firmware before", (d) => d.stub_upgrades && d.stub_upgrades.by_boot_firmware_before],
        ["Stub upgrades: target firmware", (d) => d.stub_upgrades && d.stub_upgrades.by_target],
        ["Stub upgrades: policy mode", (d) => d.stub_upgrades && d.stub_upgrades.by_policy_mode],
        ["Stub upgrades failed: reason", (d) => d.details["stub_upgrade.failed.reason"]],
        ["Stub upgrades failed: Mac model", (d) => d.details["stub_upgrade.failed.model"]],
        ["Stub upgrades failed: boot firmware before", (d) => d.details["stub_upgrade.failed.boot_firmware_before"]],
        ["Stub upgrades failed: target firmware", (d) => d.details["stub_upgrade.failed.target"]],
        ["Stub upgrades failed: policy mode", (d) => d.details["stub_upgrade.failed.policy_mode"]],
      ];
      const percent = (rate) => (rate === null ? "—" : (rate * 100).toFixed(1) + "%");

      function renderLive(d) {
        const up = d.upgrades || { finished: 0, failed: 0, success_rate: null };
        const stubUp = d.stub_upgrades || { finished: 0, failed: 0, success_rate: null };
        const kpis = [
          ["Installs", d.installs, d.since ? "since " + d.since : "none yet"],
          ["Failed", d.failed, percent(d.success_rate) + " finished"],
          ["Median install", d.median_minutes === null ? "—" : d.median_minutes + " min", "before the restart"],
          ["First starts", d.first_boot.reports, percent(d.first_boot.reached_rate) + " reached a sign-in"],
          ["Upgrades", up.finished, up.failed + " failed · " + percent(up.success_rate) + " finished"],
          ["Stub upgrades", stubUp.finished, stubUp.failed + " failed · " + percent(stubUp.success_rate) + " finished"],
        ];
        clearNode($("live-kpis"));
        for (const [label, value, sub] of kpis) {
          const card = el("div", { class: "card" });
          card.append(el("div", { class: "kpi-label" }, label), el("div", { class: "kpi-value" }, String(value)),
            el("div", { class: "kpi-sub" }, sub));
          $("live-kpis").append(card);
        }
        clearNode($("live-panels"));
        for (const [title, pick] of LIVE_PANELS) {
          const groups = pick(d) || [];
          if (!groups.length) continue;
          const card = el("div", { class: "card" });
          const table = el("table");
          for (const g of groups) {
            const row = el("tr");
            row.append(el("td", null, g.value.replaceAll("|", " · ")),
              el("td", { style: "text-align:right" }, String(g.count)));
            table.append(row);
          }
          const list = el("div", { style: "max-height:300px;overflow-y:auto", tabindex: "0", role: "region", "aria-label": title });
          list.append(table);
          card.append(el("h3", null, title), list);
          $("live-panels").append(card);
        }
      }

      async function loadLive() {
        try {
          // An expired sign-in answers with a redirect to the sign-in page.
          const res = await fetch("/v1/admin/stats", { cache: "no-store", redirect: "manual" });
          if (res.type === "opaqueredirect") throw new Error("Your sign-in has expired. Reload the page.");
          const body = await res.json();
          if (!res.ok) throw new Error(body.message || "HTTP " + res.status);
          renderLive(body);
          $("live-updated").textContent = fmtUtc(body.generated_at);
          $("live-status").textContent = "Totals only, including small groups. Please don't publish them.";
        } catch (err) {
          clearNode($("live-kpis"));
          clearNode($("live-panels"));
          $("live-updated").textContent = "";
          $("live-status").textContent = "Live totals aren't available: " + err.message;
        }
      }
      $("live-refresh-btn").addEventListener("click", loadLive);
      loadLive();

      if (getToken()) {
        loadAnalytics();
      }
    })();
  </script>
</body>
</html>
`;

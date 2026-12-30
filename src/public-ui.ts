export const PUBLIC_HTML = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>Aurora Silicon — Public Telemetry</title>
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
      line-height: 1.55;
    }
    a { color: var(--accent); text-decoration: none; }
    a:hover { text-decoration: underline; }
    .wrap {
      max-width: 1120px;
      margin: 0 auto;
      padding: 24px 20px 48px;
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
    .brand { display: flex; align-items: center; gap: 10px; }
    .brand h1 { margin: 0; font-size: 20px; font-weight: 600; }
    .pill {
      font-size: 11px;
      padding: 2px 8px;
      border-radius: 999px;
      background: rgba(52, 211, 153, 0.14);
      color: var(--green);
      border: 1px solid rgba(52, 211, 153, 0.35);
      font-family: var(--mono);
    }
    nav {
      display: flex;
      flex-wrap: wrap;
      gap: 14px;
      font-size: 13px;
    }
    .banner {
      background: var(--panel);
      border: 1px solid var(--border);
      border-left: 3px solid var(--green);
      border-radius: 8px;
      padding: 14px 16px;
      margin-bottom: 18px;
      color: var(--muted);
    }
    .banner strong { color: var(--text); }
    .kpis {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(165px, 1fr));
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
      font-size: 11px;
      text-transform: uppercase;
      letter-spacing: 0.05em;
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
      grid-template-columns: 1.6fr 1fr;
      gap: 14px;
      margin-bottom: 14px;
    }
    .grid-2-eq {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 14px;
      margin-bottom: 14px;
    }
    @media (max-width: 860px) {
      .grid-2, .grid-2-eq { grid-template-columns: 1fr; }
    }
    .card h2 {
      margin: 0 0 12px;
      font-size: 15px;
      font-weight: 600;
      display: flex;
      justify-content: space-between;
      align-items: center;
      gap: 8px;
    }
    .card h2 span {
      font-size: 12px;
      font-weight: 400;
      color: var(--muted);
      font-family: var(--mono);
    }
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
    table {
      width: 100%;
      border-collapse: collapse;
      font-size: 13px;
    }
    th, td {
      text-align: left;
      padding: 8px 10px;
      border-bottom: 1px solid var(--border);
    }
    th {
      color: var(--muted);
      font-size: 11px;
      text-transform: uppercase;
      letter-spacing: 0.04em;
    }
    .mono { font-family: var(--mono); font-size: 12px; }
    .ok { color: var(--green); }
    .warn { color: var(--amber); }
    .bad { color: var(--rose); }
    .muted { color: var(--muted); }
    pre {
      margin: 10px 0 0;
      padding: 10px 12px;
      border-radius: 6px;
      background: #080c14;
      border: 1px solid var(--border);
      overflow-x: auto;
      font-family: var(--mono);
      font-size: 12px;
      color: #dbeafe;
    }
    footer {
      margin-top: 24px;
      padding-top: 14px;
      border-top: 1px solid var(--border);
      display: flex;
      flex-wrap: wrap;
      justify-content: space-between;
      gap: 8px;
      color: var(--muted);
      font-size: 12px;
    }
  </style>
</head>
<body>
  <div class="wrap">
    <header>
      <div class="brand">
        <h1>Aurora Silicon Telemetry</h1>
        <span class="pill">public transparency</span>
      </div>
      <nav>
        <a href="https://aurorasilicon.org">aurorasilicon.org</a>
        <a href="https://gpu.aurorasilicon.org">gpu.aurorasilicon.org</a>
        <a href="https://github.com/aurora-silicon/telemetry">Source</a>
        <a href="/v1/public/stats">JSON API</a>
        <a href="/admin">Admin</a>
      </nav>
    </header>

    <div class="banner">
      <strong>100% opt-in, zero personal identifiers.</strong>
      Aurora Silicon tools never submit telemetry automatically. When you choose to share
      an <code>aurora-diag</code> device qualification snapshot or a <code>gpubench</code> run, this service
      stores only the validated JSON payload — never your IP address, User-Agent, cookies, or hostnames.
      An install report is only counted (<a href="https://github.com/aurora-silicon/telemetry/blob/main/PRIVACY.md">details</a>).
      Only aggregate statistics are shown publicly here.
    </div>

    <section class="kpis" id="kpis">
      <div class="card"><div class="kpi-label">Loading</div><div class="kpi-value">…</div></div>
    </section>

    <section class="grid-2">
      <div class="card">
        <h2>Daily Opt-In Submissions <span id="chart-sub">30d UTC</span></h2>
        <div id="daily-chart"></div>
        <div id="chart-legend" class="legend"></div>
      </div>
      <div class="card">
        <h2>Submissions by Category <span id="cat-sub"></span></h2>
        <div id="cat-bars" class="bar-list"></div>
      </div>
    </section>

    <section class="grid-2-eq">
      <div class="card">
        <h2>Installs by Distribution <span><a href="https://aurorasilicon.org/stats/">View on aurorasilicon.org →</a></span></h2>
        <div id="inst-bars" class="bar-list"></div>
      </div>
      <div class="card">
        <h2>Crowdsourced GPU Benchmarks <span><a href="https://gpu.aurorasilicon.org">View on gpu.aurorasilicon.org →</a></span></h2>
        <div id="gpu-bars" class="bar-list"></div>
        <pre># --device names your Mac.
# Without it, the GPU name is used.
tools/bench.sh --device m2-mini --upload</pre>
      </div>
    </section>

    <section class="card" style="margin-bottom: 14px;">
      <h2>Device Qualification (aurora-diag) <span id="diag-sub"></span></h2>
      <div style="overflow-x:auto">
        <table>
          <thead>
            <tr>
              <th>Board</th>
              <th>Reports</th>
              <th>Works</th>
              <th>Partial</th>
              <th>Broken</th>
              <th>Latest Kernel</th>
            </tr>
          </thead>
          <tbody id="diag-tbody"></tbody>
        </table>
      </div>
      <pre>aurora-diag status --upload-dry-run &amp;&amp; aurora-diag status --upload</pre>
    </section>

    <footer>
      <span id="updated-at">Updated: —</span>
      <span>Public feeds: <a href="/v1/public/stats">/v1/public/stats</a> · <a href="/v1/public/gpubench">/v1/public/gpubench</a></span>
    </footer>
  </div>

  <script>
    (() => {
      const COLORS = {
        gpubench: "#60a5fa",
        installer: "#34d399",
        "device-qualification": "#a78bfa",
      };
      const FALLBACK = ["#fbbf24", "#fb7185", "#38bdf8", "#2dd4bf"];
      const $ = (id) => document.getElementById(id);

      const colorFor = (t) => {
        if (COLORS[t]) return COLORS[t];
        let h = 0;
        for (let i = 0; i < t.length; i += 1) h = (h * 31 + t.charCodeAt(i)) >>> 0;
        return FALLBACK[h % FALLBACK.length];
      };

      const clear = (node) => { while (node.firstChild) node.removeChild(node.firstChild); };
      const el = (tag, attrs, text) => {
        const n = document.createElement(tag);
        if (attrs) {
          for (const [k, v] of Object.entries(attrs)) {
            if (k === "class") n.className = v;
            else n.setAttribute(k, v);
          }
        }
        if (text !== undefined && text !== null) n.textContent = String(text);
        return n;
      };

      function renderBars(container, entries, colorFn, emptyMsg) {
        clear(container);
        if (!entries.length) {
          container.appendChild(el("div", { class: "muted" }, emptyMsg || "No submissions yet."));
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
          fill.style.width = Math.max(3, Math.round((item.value / max) * 100)) + "%";
          fill.style.background = colorFn(item.label);
          track.appendChild(fill);
          row.appendChild(head);
          row.appendChild(track);
          container.appendChild(row);
        }
      }

      function renderDaily(data) {
        const box = $("daily-chart");
        const legend = $("chart-legend");
        clear(box);
        clear(legend);
        const days = data.daily || [];
        const types = (data.by_type || []).map((t) => t.type);
        const maxTotal = Math.max(1, ...days.map((d) => d.total));
        const W = 640, H = 175, padL = 32, padR = 10, padT = 10, padB = 24;
        const plotW = W - padL - padR, plotH = H - padT - padB;
        const ns = "http://www.w3.org/2000/svg";
        const svg = document.createElementNS(ns, "svg");
        svg.setAttribute("viewBox", "0 0 " + W + " " + H);
        svg.setAttribute("width", "100%");
        svg.setAttribute("height", String(H));

        for (let i = 0; i <= 3; i += 1) {
          const y = padT + (plotH * i) / 3;
          const line = document.createElementNS(ns, "line");
          line.setAttribute("x1", String(padL));
          line.setAttribute("x2", String(W - padR));
          line.setAttribute("y1", String(y));
          line.setAttribute("y2", String(y));
          line.setAttribute("stroke", "#24314a");
          line.setAttribute("stroke-dasharray", "3 3");
          svg.appendChild(line);

          const lbl = document.createElementNS(ns, "text");
          lbl.setAttribute("x", String(padL - 5));
          lbl.setAttribute("y", String(y + 4));
          lbl.setAttribute("text-anchor", "end");
          lbl.setAttribute("fill", "#8fa3bf");
          lbl.setAttribute("font-size", "10");
          lbl.textContent = String(Math.round(maxTotal * (1 - i / 3)));
          svg.appendChild(lbl);
        }

        const step = plotW / Math.max(1, days.length);
        const barW = Math.max(3, Math.min(20, step * 0.72));
        const every = Math.max(1, Math.ceil(days.length / 6));

        days.forEach((day, idx) => {
          const x = padL + idx * step + (step - barW) / 2;
          let yCur = padT + plotH;
          for (const t of types) {
            const c = day.by_type[t] || 0;
            if (!c) continue;
            const h = Math.max(1, (c / maxTotal) * plotH);
            yCur -= h;
            const rect = document.createElementNS(ns, "rect");
            rect.setAttribute("x", String(x));
            rect.setAttribute("y", String(yCur));
            rect.setAttribute("width", String(barW));
            rect.setAttribute("height", String(h));
            rect.setAttribute("rx", "2");
            rect.setAttribute("fill", colorFor(t));
            const title = document.createElementNS(ns, "title");
            title.textContent = day.date + " · " + t + ": " + c;
            rect.appendChild(title);
            svg.appendChild(rect);
          }
          if (idx % every === 0 || idx === days.length - 1) {
            const tx = document.createElementNS(ns, "text");
            tx.setAttribute("x", String(x + barW / 2));
            tx.setAttribute("y", String(H - 6));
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
          sw.style.background = colorFor(t);
          item.appendChild(sw);
          item.appendChild(document.createTextNode(t));
          legend.appendChild(item);
        }
      }

      async function load() {
        try {
          const res = await fetch("/v1/public/stats?days=30");
          const data = await res.json();
          if (!data.ok) throw new Error("Failed to load stats");

          const typeCounts = Object.fromEntries((data.by_type || []).map((t) => [t.type, t.count]));
          // Null when the service has no database for them.
          const installs = data.install_reports;
          const kpis = $("kpis");
          clear(kpis);
          const cards = [
            { label: "Total Opt-In Events", value: data.totals.events.toLocaleString(), sub: data.totals.last_7d + " in last 7d" },
            { label: "Reported Installs", value: installs ? installs.installs.toLocaleString() : "—", sub: "new totals once a day" },
            { label: "Device Reports", value: (typeCounts["device-qualification"] || 0).toLocaleString(), sub: (data.device_qualification.boards || []).length + " board(s) seen" },
            { label: "GPU Bench Runs", value: (typeCounts.gpubench || 0).toLocaleString(), sub: Object.keys(data.gpubench.by_device || {}).length + " device(s)" },
            { label: "Last 24 Hours", value: data.totals.last_24h.toLocaleString(), sub: data.totals.latest_at ? "latest " + data.totals.latest_at.slice(0, 10) : "waiting for reports" },
          ];
          for (const c of cards) {
            const card = el("div", { class: "card" });
            card.appendChild(el("div", { class: "kpi-label" }, c.label));
            card.appendChild(el("div", { class: "kpi-value" }, c.value));
            card.appendChild(el("div", { class: "kpi-sub" }, c.sub));
            kpis.appendChild(card);
          }

          renderDaily(data);

          const total = Math.max(1, data.totals.events);
          $("cat-sub").textContent = data.totals.types + " active";
          renderBars(
            $("cat-bars"),
            (data.by_type || []).map((t) => ({
              label: t.type,
              value: t.count,
              right: t.count + " (" + Math.round((t.count / total) * 100) + "%)",
            })),
            colorFor,
            "No events submitted yet."
          );

          renderBars(
            $("inst-bars"),
            (installs ? installs.by_distro : []).map((g) => ({ label: g.value, value: g.count, right: String(g.count) })),
            () => "#34d399",
            "No install totals published yet."
          );

          renderBars(
            $("gpu-bars"),
            Object.entries(data.gpubench.by_device || {})
              .sort((a, b) => b[1] - a[1])
              .map(([k, v]) => ({ label: k, value: v, right: v + " run(s)" })),
            () => "#60a5fa",
            "No crowdsourced gpubench runs yet."
          );

          const boards = data.device_qualification.boards || [];
          $("diag-sub").textContent = boards.length + " board(s)";
          const tbody = $("diag-tbody");
          clear(tbody);
          if (!boards.length) {
            const tr = el("tr");
            tr.appendChild(el("td", { colspan: "6", class: "muted" }, "No device qualification reports yet."));
            tbody.appendChild(tr);
          } else {
            for (const b of boards) {
              const tr = el("tr");
              tr.appendChild(el("td", { class: "mono" }, b.board));
              tr.appendChild(el("td", { class: "mono" }, b.reports));
              tr.appendChild(el("td", { class: "mono ok" }, b.works));
              tr.appendChild(el("td", { class: "mono warn" }, b.partial));
              tr.appendChild(el("td", { class: "mono bad" }, b.broken));
              tr.appendChild(el("td", { class: "mono muted" }, b.latest_kernel || "—"));
              tbody.appendChild(tr);
            }
          }

          $("updated-at").textContent = "Updated: " + data.generated_at.replace("T", " ").replace(/\\.\\d+Z$/, " UTC");
        } catch (err) {
          const kpis = $("kpis");
          clear(kpis);
          kpis.appendChild(el("div", { class: "card bad" }, "Failed to load public stats: " + err.message));
        }
      }

      load();
    })();
  </script>
</body>
</html>
`;

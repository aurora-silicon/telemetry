# aurora-telemetry

Minimal, privacy-preserving JSON telemetry collector for Aurora Silicon, deployed on Cloudflare Workers with private Cloudflare R2 storage at `https://telemetry.aurorasilicon.org`.

Clients only submit data on explicit user opt-in (for example, submitting a `gpubench` score record, an `aurora-diag` device qualification report, or opting in during `aurora-installer`). Events are stored privately in R2 so maintainers can export them to local disk for offline analysis.

## Privacy & Design Guarantees

- **Opt-in only**: This service is a passive ingest endpoint. Aurora Silicon tools must never submit telemetry automatically without explicit user opt-in.
- **No client metadata stored or logged**: The Worker persists only the validated event envelope (`id`, `received_at`, `type`, optional `schema_version` / `source`, and `data`). It never stores or logs IP addresses, `User-Agent`, `CF-Ray`, geo/ASN headers, or cookies. Worker invocation logs are disabled (`observability.enabled = false`).
- **Ephemeral rate-limit keys**: Per-client rate limiting hashes `CF-Connecting-IP` with a secret salt + UTC day (`HMAC-SHA256`) strictly in memory for the edge rate limiter; the raw IP is never logged or persisted.
- **Private storage**: Collected JSON files live in a private R2 bucket with public access disabled. Export endpoints are read-only, protected by a Bearer token secret (`EXPORT_TOKEN`), and fail closed (`503`) if no token is configured.
- **Bounded inputs**: Enforces payload size, decompressed gzip size, JSON nesting depth, total JSON value count, strict `Content-Type`, and per-Cloudflare-location rate limits.

## HTTP API

Base URL: `https://telemetry.aurorasilicon.org`

### `GET /health`

Health check returning `200 OK`:

```json
{"ok":true,"service":"aurora-telemetry"}
```

### `POST /v1/events`

Ingests a single JSON telemetry event with a loose `data` schema.

**Headers**

- `Content-Type: application/json` (charset parameter allowed; non-JSON returns `415`)
- `Content-Encoding: gzip` (optional; decompressed payload is still bounded to 1 MiB)

**Request Body**

```json
{
  "type": "gpubench",
  "schema_version": 1,
  "source": "gpubench/cli",
  "data": { ... }
}
```

| Field | Required | Rules |
| --- | --- | --- |
| `type` | yes | Lowercase event category matching `^[a-z0-9][a-z0-9._-]{0,63}$` (e.g. `gpubench`, `installer`, `device-qualification`) |
| `data` | yes | Non-null JSON object with flexible/loose schema |
| `schema_version` | no | Positive integer `1..1000` |
| `source` | no | Producer tag matching `^[A-Za-z0-9._:/@-]{1,64}$` |

Unknown top-level keys are rejected (`400`) so typos fail fast and custom fields live under `data`.

**Limits & Abuse Controls**

| Control | Default | Error Status |
| --- | --- | --- |
| Max payload size (raw & gzip-decompressed) | 1 MiB (`1,048,576` bytes) | `413 Payload Too Large` |
| Max JSON nesting depth | 32 | `400 Bad Request` |
| Max JSON values/elements | 50,000 | `400 Bad Request` |
| Per-client rate limit (per Cloudflare location) | 30 requests / 60s | `429 Too Many Requests` (`Retry-After: 60`) |
| Location burst rate limit (per Cloudflare location) | 600 requests / 60s | `429 Too Many Requests` (`Retry-After: 60`) |

> Note: Cloudflare Workers rate-limit bindings are enforced locally per Cloudflare edge location (eventually consistent within each location), not as a strict globally synchronized quota.

**Success Response (`201 Created`)**

```json
{
  "ok": true,
  "id": "20261213T064500123Z-a1b2c3d4e5f60708",
  "type": "gpubench",
  "received_at": "2026-12-13T06:45:00.123Z"
}
```

**Error Response (`4xx` / `5xx`)**

```json
{
  "ok": false,
  "error": "invalid_type",
  "message": "Field \"type\" must match ^[a-z0-9][a-z0-9._-]{0,63}$"
}
```

## Example `curl` Submissions

### Submit a `gpubench` event

```sh
curl -fsS -X POST https://telemetry.aurorasilicon.org/v1/events \
  -H 'Content-Type: application/json' \
  -d '{
    "type": "gpubench",
    "schema_version": 1,
    "source": "gpubench/cli",
    "data": {
      "device": "m5-pro",
      "os": "linux",
      "kernel": "7.3.0-aurora",
      "mesa": "aurora-wip",
      "api": "vulkan",
      "results": [
        {"test": "core-a.submit", "median_us": 18.4, "status": "ok"}
      ]
    }
  }'
```

For large `gpubench` records, you can compress on the fly:

```sh
jq -c '{type: "gpubench", schema_version: 1, source: "gpubench/cli", data: .}' record.json \
  | gzip -c \
  | curl -fsS -X POST https://telemetry.aurorasilicon.org/v1/events \
      -H 'Content-Type: application/json' \
      -H 'Content-Encoding: gzip' \
      --data-binary @-
```

### Submit an opt-in `installer` event

```sh
curl -fsS -X POST https://telemetry.aurorasilicon.org/v1/events \
  -H 'Content-Type: application/json' \
  -d '{
    "type": "installer",
    "schema_version": 1,
    "data": {
      "profile": "fedora-gnome",
      "stage": "recovery_handoff"
    }
  }'
```

### Submit a `device-qualification` report from `aurora-diag`

`aurora-diag device-report` emits a board qualification JSON report (without uploading automatically). Users who choose to share it can wrap and submit it explicitly:

```sh
aurora-diag device-report \
  | jq -c '{type: "device-qualification", schema_version: 1, source: "aurora-diag", data: .}' \
  | curl -fsS -X POST https://telemetry.aurorasilicon.org/v1/events \
      -H 'Content-Type: application/json' \
      --data-binary @-
```

### `POST /api/report`

Anonymous, opt-in reports about installing Aurora and starting it for the first time. `type` picks the report:

| `type` | Sent by | When |
| --- | --- | --- |
| `install` | `aurora-installer` | An installation finishes or fails in macOS |
| `firstboot` | `aurora-install-report` (`aurora-platform`) | Linux first reaches the desktop or console, or doesn't |
| `error` | `aurora-install-report` | A step of the first-boot setup fails |

[PRIVACY.md](PRIVACY.md) lists every field. Unlike `/v1/events`, every field is an allowlist or a tight pattern, an unknown field refuses the report, and the report itself is never stored: it increments counters in D1 and is discarded. Returns `201` when counted, `200` for a repeated `report_id`. Limits: 4 KiB, 10 requests / 60s per client.

```sh
curl -fsS -X POST https://telemetry.aurorasilicon.org/api/report \
  -H 'Content-Type: application/json' \
  -d '{"type":"install","schema":1,"report_id":"'"$(uuidgen | tr A-Z a-z)"'","outcome":"completed","mode":"alongside","encrypted":true,"installer":"0.2.0","channel":"rc","release":1797819938,"distro":"fedora","desktop":"gnome","model":"Mac16,7","chip":"M4 Pro","macos":"27.2","disk_gb":200,"seconds":540,"phase_seconds":{"copying":300}}'
```

This counts as a real install, so use `wrangler dev` for testing.

### Install totals

`GET /v1/public/stats` returns them as `install_reports` for the website, or `null` if the database isn't set up. The daily schedule (03:17 UTC) publishes them, installs and first boots separately, once each has 5 new reports, so comparing two copies doesn't expose one report. They hold: installs, failures, success rate and median time; counts by chip, model, distribution, desktop, all three together, channel, install mode, encryption and macOS version; 180 days of daily totals; and under `first_boot` the share that reached the desktop, start time and the Stage 1, Stage 2, U-Boot and firmware versions in use. Groups under 5 are merged into `other`; rates and medians are `null` below 20 reports. The counts come from unauthenticated opt-in reports, so treat them as indicative.

## Storage Layout (Private R2)

Every accepted event is stored as a single newline-terminated JSON object in the private `aurora-telemetry` R2 bucket:

```text
events/<type>/<YYYY-MM-DD>/<YYYYMMDDTHHMMSSmmmZ>-<16-hex-rand>.json
```

Stored object shape:

```json
{
  "id": "20261213T064500123Z-a1b2c3d4e5f60708",
  "received_at": "2026-12-13T06:45:00.123Z",
  "type": "gpubench",
  "schema_version": 1,
  "source": "gpubench/cli",
  "data": { ... }
}
```

## Public Transparency Stats & Feeds

Visiting `https://telemetry.aurorasilicon.org/` in a browser (`Accept: text/html`) serves a public transparency dashboard displaying strictly aggregated, opt-in statistics — never raw events, event IDs, or personal identifiers:

- `GET /v1/public/stats?days=30` — aggregated totals, daily submission counts, installer profile counts, per-board `aurora-diag` qualification counts, `gpubench` device counts, and `install_reports` (CORS-enabled, cached 60s).
- `GET /v1/public/gpubench?limit=35` — sanitized crowdsourced `gpubench` device/OS/API summaries and median primary benchmark highlights consumed by `https://gpu.aurorasilicon.org` (CORS-enabled, cached 60s). Each median combines only rows with the same test, primary metric, unit and preferred direction within a device/OS/API group. The feed selects the newest uploads across up to five R2 pages. When `list_truncated` is true, totals and recent runs cover only the scanned pages.

Clients requesting JSON (`Accept: application/json` or `curl`) at `GET /` continue to receive the JSON service metadata document.

## Admin Analytics Dashboard

A private, zero-dependency admin analytics dashboard is served at:

```text
https://telemetry.aurorasilicon.org/admin
```

- The HTML shell contains no telemetry data and enforces a strict CSP (`frame-ancestors 'none'`, `X-Frame-Options: DENY`).
- Sign in using the private Bearer export token (`EXPORT_TOKEN`); the token is held in `sessionStorage` for the current tab only and sent in the `Authorization` header (never in URLs).
- Powered by `GET /v1/admin/analytics?type=<type>&days=<1..365>&sample=<0..40>` (protected by the same constant-time Bearer check, failing closed with `503` if `EXPORT_TOKEN` is unset).
- Displays total/24h/7d event KPIs, daily stacked volume charts, event-type distribution, domain breakdowns (`gpubench`, `installer`, `device-qualification`), a filterable recent-event explorer with live JSON inspection, and one-click JSON/NDJSON download.

### Developer access

`/admin` shows live install totals above the token sign-in, from `GET /v1/admin/stats`. They are the same counters as the public ones, but up to the minute and with groups under 5, so don't publish them. No reports, IP addresses or report times exist to show; the finest date is the day, for the overall totals.

Core developers sign in with GitHub through Cloudflare Access; there is no shared password or token. The Worker also checks Access's signature itself, so without Access it answers `401`, and `503` while it isn't configured. The one-time setup, in Cloudflare Zero Trust (the free plan is enough):

1. **Integrations > Identity providers** (or Settings > Authentication): add GitHub. It needs a GitHub OAuth app of the `aurora-silicon` organization with the callback `https://<team>.cloudflareaccess.com/cdn-cgi/access/callback`. The organization must approve the app, so that it can see team membership.
2. **Access > Applications:** add one self-hosted application with two destinations: `telemetry.aurorasilicon.org/admin` and `telemetry.aurorasilicon.org/v1/admin/stats`. Leave out `/v1/admin/analytics` and `/v1/export`, which scripts use with the export token.
3. Give it one Allow policy: GitHub organization `aurora-silicon`, team `core`. An email list works too. Allow only GitHub as the sign-in method.
4. Set `ACCESS_TEAM_DOMAIN` (`<team>.cloudflareaccess.com`) and `ACCESS_AUD` (the application's audience tag) in `wrangler.jsonc`, and deploy. Neither is a secret.
5. Check: `curl -i https://telemetry.aurorasilicon.org/v1/admin/stats` must redirect to the sign-in page, never return totals.

## Private Export to Local Disk

All export endpoints are read-only and require `Authorization: Bearer <EXPORT_TOKEN>`:

- `GET /v1/export/events?type=<type>&date=<YYYY-MM-DD>&limit=<1..1000>&cursor=<cursor>` — list stored event keys (`date` requires `type`)
- `GET /v1/export/object?key=events/...` — download one stored event JSON object
- `GET /v1/export/ndjson?type=<type>&date=<YYYY-MM-DD>&limit=<1..500>&cursor=<cursor>` — stream events as NDJSON (page count in `X-Event-Count`, next page cursor in `X-Next-Cursor`)

### Incremental sync to a local directory

`scripts/export.py` uses only the Python 3 standard library, skips files already present on disk with matching byte size, and creates output directories (`0700`) and downloaded files (`0600`) private by default:

```sh
export AURORA_TELEMETRY_EXPORT_TOKEN="$(cat ~/.config/aurora-telemetry/export-token)"

# Sync all events into ./telemetry-dump/events/<type>/<YYYY-MM-DD>/<id>.json
python3 scripts/export.py --out ./telemetry-dump

# Sync only gpubench events for a specific UTC date
python3 scripts/export.py --type gpubench --date 2026-12-13 --out ./telemetry-dump

# Dump matching events into a single NDJSON file
python3 scripts/export.py --type installer --ndjson ./installer-events.ndjson
```

You can also pass `--token-file ~/.config/aurora-telemetry/export-token` instead of setting an environment variable. Keep export tokens outside the repository with `0600` permissions.

The exporter checks each object against its listed byte size before replacing the local copy. NDJSON exports require newline-terminated records matching each page’s `X-Event-Count`. A count mismatch or a repeated cursor aborts the export and leaves the previous NDJSON file intact.

### Direct `curl` export

```sh
umask 077
curl -fsS -H "Authorization: Bearer $AURORA_TELEMETRY_EXPORT_TOKEN" \
  "https://telemetry.aurorasilicon.org/v1/export/ndjson?type=gpubench&limit=100" \
  > gpubench.ndjson
```

### Direct R2 retrieval (Wrangler / rclone)

Maintainers with Cloudflare R2 credentials can also pull directly from the private `aurora-telemetry` bucket without going through the Worker:

```sh
wrangler r2 object get aurora-telemetry/events/gpubench/2026-12-13/<id>.json --remote --file event.json
```

## Development & Deployment

```sh
npm ci
npm run check
```

Provisioning a fresh Cloudflare deployment:

```sh
# 1. Create the private R2 bucket (public access stays disabled)
wrangler r2 bucket create aurora-telemetry

# 2. Configure Worker secrets (never commit these)
openssl rand -hex 32 | wrangler secret put EXPORT_TOKEN
openssl rand -hex 32 | wrangler secret put RATE_LIMIT_SALT

# 3. Create the report counters database, then add the printed database_id
#    next to database_name in wrangler.jsonc
wrangler d1 create aurora-stats
wrangler d1 migrations apply aurora-stats --remote

# 4. Deploy the Worker and bind telemetry.aurorasilicon.org
npm run deploy
```

### Automatic deployment

Merging changes to `main` (under `src/`, `migrations/`, `wrangler.jsonc`, `package*.json`, or `.github/workflows/deploy.yml`) or triggering `Deploy` via `workflow_dispatch` on `main` runs `.github/workflows/deploy.yml` in the `production` GitHub environment. It executes `npm run check`, applies remote D1 migrations, deploys the Worker, and verifies `/health` and `/v1/public/stats`.

Before enabling automatic deploys:
- Create a protected `production` GitHub environment restricted to `main` with Core required reviewers.
- Store `CLOUDFLARE_API_TOKEN` (Cloudflare **Edit Cloudflare Workers** template plus **D1:Edit**, scoped to this account and the `aurorasilicon.org` zone) and `CLOUDFLARE_ACCOUNT_ID` as **`production` environment secrets** rather than repository secrets.
- With required reviewers enabled, each matching push to `main` waits for environment approval before running migrations and deploying.

## License

MIT — see [LICENSE](LICENSE).

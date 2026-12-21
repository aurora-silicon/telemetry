# Install statistics and privacy

The Aurora Installer can send one short report after an installation finishes or fails. **It is off unless you turn it on**, and the installer shows you the exact report first. This page covers those install reports. Other opt-in uploads (`gpubench`, `aurora-diag`) are described in the [README](README.md).

## What is sent

| Field | Example | Why |
| --- | --- | --- |
| `schema` | `1` | Report format |
| `report_id` | random UUID | Stops a retry being counted twice. New for every attempt, not derived from your Mac |
| `outcome` | `completed` or `failed` | Success rate |
| `failed_phase` | `making_room` | Only on failure: which step stopped. Never an error message or log |
| `installer`, `channel`, `release` | `0.2.0`, `rc`, `1797819938` | Which installer and which published release. The release number is the same for everyone and tells us the Stage 1 and Stage 2 versions |
| `profile` | `fedora-gnome` | Distribution and desktop |
| `model`, `chip` | `Mac16,7`, `M4 Pro` | Which Macs to test. Shared by every Mac of that model |
| `macos` | `27.2` | Version only, no build number |
| `disk_gb` | `200` | Space you gave Linux, rounded to 10 GB |
| `seconds`, `phase_seconds` | `540` | How long it took, rounded to 10 seconds |

"Completed" means the installer finished its work in macOS. It does not know whether you finished the Recovery step or started Linux.

## What is never sent

Serial number, ECID, UDID, MAC addresses, host name, user name, disk or volume names, your disk's real size, IP address, location, error messages, or logs. The server refuses a whole report if it has a field or a value that is not on the list above.

## What we keep

- **Counters, not reports.** A report adds one to a set of counters ("M4 Pro, December: 41") and is then discarded. Totals are kept by day; everything else is kept by month.
- **The random report ID, for about 7 days**, so a retry is not counted twice. It is stored apart from the counters, with only the day it arrived, and then deleted.
- **No IP addresses.** Your connection passes through Cloudflare, which sees your IP address as it does for any website. Our code uses it only in memory, as a salted hash that changes daily, to limit abuse. We do not log or store it.

Because no report is kept, we cannot look up, export or delete one person's report.

## What is public

[Install statistics](https://aurorasilicon.org/stats/) shows totals. Any group with fewer than 5 installs is shown as "Other". Rates and medians appear only after 20 reports.

Questions: open an issue in [this repository](https://github.com/aurora-silicon/telemetry/issues).

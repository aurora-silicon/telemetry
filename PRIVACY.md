# Install statistics and privacy

Aurora can send short anonymous reports about installing it and starting it for the first time. **It is off unless you turn it on.** The installer shows you the report first. If you don't use its switch, it asks once when the installation finishes or fails; closing that question means no. If the installer didn't ask, Linux asks once after your first sign-in. This page covers those reports. Other opt-in uploads (`gpubench`, `aurora-diag`) are described in the [README](README.md).

There are three reports:

- **Install:** when the installer finishes or fails in macOS.
- **First boot:** once, when Linux first reaches the desktop, or doesn't.
- **Error:** when a step of the first-boot setup fails.

## What is sent

| Field | Example | Why |
| --- | --- | --- |
| **Every report** | | |
| `type`, `schema` | `install`, `1` | Report format |
| `report_id` | random UUID | Stops a retry being counted twice. New for every report, not derived from your Mac, and not shared between reports, so they can't be linked |
| `distro`, `desktop` | `fedora`, `gnome` | What people install |
| `model`, `chip` | `Mac16,7`, `M4 Pro` | Which Macs to test. Shared by every Mac of that model |
| `channel` | `rc` | Which release channel |
| **Install** | | |
| `outcome`, `failed_phase` | `failed`, `making_room` | Success rate, and which step stopped. Never an error message or log |
| `failed_reason` | `source_owner` | Only if it failed: why, as one word from a [fixed list](src/reports.ts), such as `network_unavailable`. Older installers don't send it |
| `mode` | `alongside` | Made room next to another system, used free space, reinstalled, or only updated the boot loader |
| `encrypted` | `true` | Whether you chose disk encryption. Also in the first-boot report |
| `installer`, `release` | `0.2.0`, `1797819938` | Which installer and which published release. The same for everyone who installs that release |
| `macos` | `27.2` | Version only, no build number |
| `disk_gb` | `200` | Space you gave Linux, rounded to 10 GB |
| `seconds`, `phase_seconds` | `540` | How long it took, rounded to 10 seconds. If you continued an installation after a restart or a failure, the total includes the pause and the time for each step is left out |
| **First boot and error** | | |
| `stage1`, `stage2`, `uboot` | `1.0.0b23`, `2026.07-20261220` | Finds Macs with out-of-date boot software. A private build only says `custom` |
| `stub_firmware`, `system_firmware` | `27.2` | Apple firmware versions Linux started with |
| `result`, `seconds` | `desktop`, `30` | Whether Linux reached the desktop, and how long it took to start, rounded to 10 seconds. First boot only |
| `failed_units` | `0` | How many system services failed, never which. First boot only |
| `setup_failures`, `step` | `disk` | Which setup step failed, from a fixed list |

A completed install report means the installer finished its work in macOS. It does not know whether you finished the Recovery step.

## What is never sent

Serial number, ECID, UDID, MAC addresses, host name, user name, disk or volume names, your disk's real size, IP address, location, error messages, or logs. The server refuses a whole report if it has a field or a value that is not on the list above.

## What we keep

- **Counters, not reports.** A report adds one to a set of counters ("M4 Pro, December: 41") and is then discarded. A few counters combine fields: chip with distribution and desktop, and the three boot software versions. Install totals are kept by day; everything else is kept by month.
- **The random report ID, for about 7 days**, so a retry is not counted twice. It is stored apart from the counters, with only the day it arrived, and then deleted.
- **Database history, for up to 30 days.** Cloudflare keeps the recent history of our database so that it can be restored after a mistake. Until it expires, the people who manage our Cloudflare account could restore an earlier state, including deleted report IDs, and see which counters changed at a given time.
- **No IP addresses.** Your connection passes through Cloudflare, which sees your IP address as it does for any website. Our code uses it only in memory, as a salted hash that changes daily, to limit abuse. We do not log or store it.

Because we keep no reports, we cannot look up, export or delete one person's report.

## What stays on your Mac

If you turned sharing on, or haven't decided yet, the installer saves the report's values in its own folder in your macOS account while the installation runs. An installation that continues after a restart can then still send one report, if you agree. The installer deletes the values when it sends the report, when it asks you at the end, or the next time you open it and no installation is waiting to continue. If you choose **Share** after a failure and the installation can still continue, it keeps them until the installation ends.

## What is public

[Install statistics](https://aurorasilicon.org/stats/) shows totals. In the breakdowns, any group with fewer than 5 reports is shown as "Other". The overall and daily totals are exact, even when they are small. New totals come out once a day, and only when at least 5 new reports have arrived since the last ones (counted separately for installs and first starts), so that comparing two copies doesn't show what one person installed. Rates and medians appear only after 20 reports.

Aurora Silicon's core developers can sign in to see the same counters live and without the group minimum. The page shows totals only, never a report, its ID, an IP address or a time finer than the day. While there are few reports, a small group or a change between two visits can still show what a single report said, though not who sent it.

## Changing your mind

The installer's switch covers that installation and its first boot. Choosing **Share** at the end instead covers only the installer's own report; Linux then sends nothing. After the first-boot report, nothing more is sent. To stop it before then, run `sudo /usr/lib/aurora/aurora-install-report decline`.

Questions: open an issue in [this repository](https://github.com/aurora-silicon/telemetry/issues).

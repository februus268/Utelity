<h1 align="center">
  <img src="docs/images/title.svg" alt="Utelity | HCM-UTE Events" width="660">
</h1>

<p align="center">
  <a href="https://github.com/februus268/Utelity-Releases/releases/latest"><img alt="Download Utelity" src="https://img.shields.io/github/v/release/februus268/Utelity-Releases?style=flat-square&amp;logo=github&amp;label=Download%20Utelity"></a>
  <a href="extension/manifest.json"><img alt="Extension Manifest V3" src="https://img.shields.io/badge/Extension-Manifest%20V3-0B57D0?style=flat-square"></a>
  <a href="https://github.com/februus268/Utelity/issues"><img alt="Feedback" src="https://img.shields.io/github/issues/februus268/Utelity?style=flat-square&amp;label=Feedback"></a>
</p>

![Utelity v1.0.0 showing the English popup, event filters, and a registration button](docs/images/social-preview.jpg)

**Utelity is a Chrome and Edge extension for finding upcoming HCM-UTE events and signing up before the deadline.** It fetches listings directly from Youth HCMUTE and puts dates, registration status, participation benefits, and official links in a popup on your browser toolbar.

## What you can do

- Filter for events that are still accepting registrations.
- Check event dates, deadlines, and available conduct or community service points.
- Open the registration form, rules, or official announcement when a link is available.
- Switch to **EN** to use the English interface and translate event text on supported browsers.

## Install

1. Open the [latest release](https://github.com/februus268/Utelity-Releases/releases/latest), download the ZIP from **Assets**, and extract it.
2. Open `chrome://extensions` in Chrome or `edge://extensions` in Edge.
3. Turn on **Developer mode**, select **Load unpacked**, and choose the folder containing `manifest.json`.
4. Open Utelity from the **Extensions** menu. Pin it to the toolbar for quick access.

## Data and privacy

Utelity retrieves approved, active, upcoming events directly from the Youth HCMUTE API. The background worker checks for updates every five minutes while the browser is running. Use **Refresh** to check immediately. If an update fails, the popup can show the last saved list and indicate that it is out of date.

Event snapshots and translations are stored on your device. English translation uses the browser's on-device Translator API when Vietnamese-to-English translation is available. The first translation may require a model download. Utelity keeps the original Vietnamese text available.

## Development

| Directory | Contents |
| --- | --- |
| [extension/](extension/) | Popup, API client, translation, and toolbar badge |
| [tests/](tests/) | Tests for event data, caching, and translation |
| [tools/](tools/) | Extension packaging and icon generation |

```powershell
node --test tests/test-event-feed.mjs
./tools/package-extension.ps1 -Ref main
```

# OneZion QR

A small relay so a printed QR can expire.

A printed or slide QR points to a relay page here. While that link's time window is open, the page shows my WeChat QR. After the window closes, the page says the code has expired and links to [onezion12344.github.io](https://onezion12344.github.io/). The WeChat QR is then no longer in the deployed site at all.

Site: https://onezion12344.github.io/onezion-qr/

## Links

Each printed code encodes `https://onezion12344.github.io/onezion-qr/w/<slug>/?src=<source>`. The `src` value says which printed code was scanned. Every relay page carries a cookieless Cloudflare Web Analytics beacon (see [Source tracking](#source-tracking)). Cloudflare does not log query strings, so scans are counted per scene path `/onezion-qr/w/<slug>/`; the table below maps each `slug` to the printed code it belongs to.

| slug | label | src | window (HKT) | printed QR |
| --- | --- | --- | --- | --- |
| `hku-talent-2026` | HKU Talent Showcase | `hku-talent-2026-12-19` | 19 Dec 2026 00:00 – 26 Dec 2026 23:59 | [`out/hku-talent-2026.png`](out/hku-talent-2026.png) |

Relay URL for the HKU code: https://onezion12344.github.io/onezion-qr/w/hku-talent-2026/?src=hku-talent-2026-12-19

## How it works

- `links.json` lists the links: `slug`, `label`, `source`, `start`, `end`. Times are ISO 8601 with an explicit offset (`+08:00` for HKT). It holds nothing secret.
- `build.mjs` (Node, no dependencies) writes the site to `_site/`. Each link gets `w/<slug>/index.html` in one of three states: not active yet, live, or expired. Only a live page contains the WeChat QR, inlined as a `data:` image. It also writes `build.json` with the build time and each link's state.
- The WeChat QR comes from the Actions secret `WECHAT_QR_PNG_B64` (a base64 PNG). It is never committed; it exists only in the Pages artifact of builds where a link is live.
- `.github/workflows/pages.yml` builds and deploys on every push to `main`, twice an hour at minutes 7 and 37 (UTC minutes equal HKT minutes), and on manual dispatch. A link normally leaves the site within about 30 minutes of its `end`, and within about an hour even if one scheduled run is skipped.
- A live page also carries a small script that swaps itself to the expired note if the viewer's clock is past `end`. That only covers the gap until the next rebuild; the rebuild is what removes the QR.
- The build fails closed. A broken `links.json` entry is left out of the site and a live link with no secret shows "unavailable". The run still deploys, then turns red, so a mistake cannot keep an expired QR online.

## Add a link

1. Add an entry to `links.json`, for example:

   ```json
   { "slug": "demo-day-2027", "label": "Demo Day", "source": "demo-day-2027-03-01",
     "start": "2027-03-01T00:00+08:00", "end": "2027-03-07T23:59+08:00" }
   ```

2. Make the printed QR and commit it (it only encodes the public relay URL):

   ```sh
   qrencode -t PNG -l Q -s 20 -m 4 -o out/demo-day-2027.png \
     'https://onezion12344.github.io/onezion-qr/w/demo-day-2027/?src=demo-day-2027-03-01'
   ```

3. Add a row to the table above and push to `main`.

Keep expired links in `links.json`. If an entry is removed, its printed code shows a "not recognised" page instead of the expired note.

Preview a build at another moment locally: `QR_NOW=2026-12-20T12:00+08:00 node build.mjs` (ignored on Actions). Without the secret, a live link renders as "unavailable".

## Replace the WeChat QR

```sh
base64 -w0 new-wechat-qr.png | gh secret set WECHAT_QR_PNG_B64 -R onezion12344/onezion-qr
gh workflow run pages.yml -R onezion12344/onezion-qr
```

Never commit the image or its base64; `.gitignore` blocks `*wechat*` and `*.b64` as a guard. GitHub limits a secret to 48 KB, so the base64 must stay under that (about 36 KB of PNG). A 700×700 QR saved as a 128-colour palette PNG fits.

## Limits

- GitHub can start scheduled runs late or skip them under load, and Pages caches pages for up to 10 minutes. Expect a link to drop out within about an hour of `end`, occasionally later. On a brand-new repo the schedule took more than two hours to start. To force a rebuild, run `gh workflow run pages.yml -R onezion12344/onezion-qr`.
- GitHub disables scheduled workflows in a public repo after 60 days without repository activity. Push a commit (or re-enable the workflow) before relying on a link that starts more than 60 days after the last commit.
- The Pages artifact of each build is kept for 1 day, so a build made while a link was live stays downloadable from the Actions run for a day.
- Anyone who saw the live page can keep a screenshot. Expiry stops new scans; it does not take back what was shown.

## Source tracking

Cloudflare Web Analytics, cookieless (owner decision, 2026-12-17). It is the same site token as onezion12344.github.io: manual JS snippet setup, because GitHub Pages is not proxied through Cloudflare. `build.mjs` writes the beacon into every page through `page()`; the token lives in the single constant `CF_WEB_ANALYTICS_TOKEN`.

Cloudflare Web Analytics does not log query strings, so `src` is not reported. A scan is still attributable to its scene by path: each link has its own page `/onezion-qr/w/<slug>/`, and `links.json` maps `slug` ↔ `source`. To read scans, open Cloudflare dashboard → Analytics & Logs → Web Analytics → `onezion12344.github.io` and filter by path `/onezion-qr/w/<slug>/` (for example `/onezion-qr/w/hku-talent-2026/`). No cookies and no other tracker are used; `src` stays in every relay URL and in the table above.

The token is a public site token (it appears in the page HTML), not a secret. If it is ever missing or wrong, the pages still build and work; only analytics stop.

## Files

- `links.json`: link definitions
- `build.mjs`: site builder
- `src/style.css`: styles, using the tokens of onezion12344.github.io
- `out/`: printed QR codes (public relay URLs only)
- `.github/workflows/pages.yml`: build and deploy

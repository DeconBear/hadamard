# Website preview

The export menu opens a website preview dialog that exports the current document, starts a read-only static-site service, shows its addresses, updates its content and stops the background process.

## Sub-features

- `local-start`: export the document and start a loopback-only website.
- `update`: re-export the current document and reuse the running website process.
- `lan-auth`: listen on the local network with an optional password and secure-cookie setting.
- `stop`: stop the managed website before changing its configuration or closing the workflow.

## How to get to it (user POV)

- Open a document, click the top-right **Export** button, then choose **Website preview…**.
- Select **This computer only** or **Local network**, enter a port, and click **Export & start website**.
- Open an address from the running panel, or use **Copy URL**.
- Use **Update content** after editing the document; use **Stop service** before changing host, port or authentication settings.

## Driving it with verify-hcanvas

Preconditions: run `npm run test:hcanvas:site-preview:e2e`. It builds Hcanvas, creates an isolated workspace and uses the real export menu, browser, managed site process and login page. Evidence goes to `plan/verify-hcanvas/site-preview-proof/`.

- Local startup: `#exportBtn` → `#sitePreviewBtn` → `#sitePreviewAccess` = `local` → `#sitePreviewPort` = `0` → `#sitePreviewStart`. `#sitePreviewRunning` becomes visible and `#sitePreviewUrls a` opens the read-only site. The port input must equal the assigned port returned by `/api/site-preview`.
- Content update: close the dialog, edit the document through the UI, then reopen it and click `#sitePreviewUpdate`. The `POST /api/site-preview` response must have `alreadyRunning: true`; the opened site must contain the new revision.
- Password flow: choose `lan`, check `#sitePreviewAuth`, fill `#sitePreviewPassword`, and start. The password field is cleared after startup. The site opens `/login`; fill `#password` and submit to reach `window.__HC_SITE__`. Updating afterward must not require another password.
- Stop: click `#sitePreviewStop`. `#sitePreviewStart` becomes available, `/api/site-preview` reports `status: "stopped"` and `alive: false`, and the former website URL is unreachable.
- Result contract: `result.json` has `passed: true`, no browser errors, before/after revisions and screenshots of both the dialog and the static site. Cleanup stops only services owned by the isolated run.

## Gotchas

- Port `0` means automatic assignment. The dialog must display the actual assigned port after startup so subsequent updates do not look like a configuration change.
- Renaming a document saves its title without incrementing `revision`; add or edit real page content when testing snapshot updates.
- A protected site shows its login form before `window.__HC_SITE__` exists. Log in first, then wait for the site payload.
- Stopping leaves the dialog open for another startup. Close it before clicking the export button again.
- Passwords belong in the startup request only. Do not put them in screenshots, response assertions, logs or evidence files.

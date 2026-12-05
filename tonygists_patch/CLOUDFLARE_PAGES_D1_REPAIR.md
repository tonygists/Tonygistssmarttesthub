# Cloudflare Pages D1 binding repair

## What changed

The API Worker no longer emulates D1 through Cloudflare's REST API when the native `DB` binding is absent. That fallback made each SQL operation an external `fetch()` subrequest and could exhaust the Worker subrequest budget. The API now returns an explicit HTTP 503 with binding diagnostics when `DB` is missing.

The existing D1 database ID, database name, R2 bucket names, Firebase project ID, routes, and application features are otherwise retained. No D1 tables or records are dropped or reset by this patch.

## Required Cloudflare Pages setting

In the Cloudflare dashboard:

1. Open **Workers & Pages** and select the existing TonyGists Smart Test Hub Pages project.
2. Open **Settings → Functions → D1 database bindings** (the exact navigation label may vary).
3. Add a binding with **Variable name** exactly `DB`.
4. Select the existing database `tonygists_smart_test_hub_tonygists2gmail` (ID `9de5ceb4-6d44-4c10-8f16-254e5c424284`). Do not create a replacement database.
5. Save and trigger a new deployment so the Pages Function receives the binding.
6. Open `/api/health`. Confirm `databaseConnected: true` and `dbBindingAttached: true`.
7. Test Google registration and Access PIN creation with a non-production test account/PIN before normal use.

## Build settings

Use the existing repository's normal Pages build command and output directory. This patch does not change your existing build configuration.

## Important data-handling note

The shareable ZIP omits the local `.session_secret`, exported user/database JSON backups, and SQL seed dump because they contain private credentials or student records. The runtime canonical seed module is replaced with an empty placeholder; this does not alter the live D1 database, but offline seed-based restoration from that omitted dataset will not be available from this ZIP. Keep your original private archive securely if you need authorized seed restoration.

## Validation status

The source patch was inspected, but a full dependency install/build could not be completed in this environment. Deploy only after a successful build in your GitHub/Cloudflare Pages pipeline.

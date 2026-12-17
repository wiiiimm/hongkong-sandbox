# Sandbox viewer asset cutover (HKS-238)

The production viewer and offline service worker both request
`https://assets.hongkong-sandbox.wiiiimm.codes/data/<file>`. Keep this URL stable
for installed clients. The new public route must map only that path to
`s3://city-models/hk/hong-kong/data/<file>`. Keep the shared bucket private.
Reject traversal and unrelated prefixes at the gateway. Allow GET and HEAD
with CORS for `https://hongkong-sandbox.wiiiimm.codes`. Forks and previews
continue using their own same-origin files.

## Publisher settings

The official repository uses these Actions **variables**. Empty means unset.

| Phase | R2_BUCKET | R2_CITY_ASSETS | Write targets |
| --- | --- | --- | --- |
| Existing | hk-sandbox-assets | | Legacy `data/` |
| Stage | hk-sandbox-assets | city-models | Legacy first, then `hk/hong-kong/data/` |
| Cut over | | city-models | Only `hk/hong-kong/data/` |

Never set `R2_BUCKET` to `city-models`. Older workflow revisions can dispatch
a sync with deletion under `s3://$R2_BUCKET/data/` from a feature branch.
Removing the variable disables those legacy jobs. The new publisher runs
only on main and fails if both variables are missing or either is unexpected.
Forks may still opt in with their own `R2_BUCKET`.

Keep the Actions secrets `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID` and
`R2_SECRET_ACCESS_KEY` scoped to the required storage. Staging requires a
credential that can write both destinations. If separate credentials are
required, freeze data changes, pre-stage the new files separately, and switch
credentials and variables together during cutover.

Each run copies the complete viewer data directory, about 32 MB at the time
of migration, including equal-length changes. It never deletes remote objects.
Handle removals explicitly, including any required by asset licences, and verify
removed URLs and caches before treating a removal as complete.

## Verification and rollback

1. Check the main checkout and establish the current HTTP baseline.

   ```sh
   python3 -m unittest discover -s .github/scripts -p 'test_sandbox_assets.py'
   python3 .github/scripts/sandbox_assets.py verify
   ```

2. After merging the guarded publisher, enable staging and run **Sync data
   assets to R2** on main. Ensure both copies succeeded. Changing variables
   alone does not trigger a run. Check the staged gateway with
   `python3 .github/scripts/sandbox_assets.py verify --origin https://STAGING_HOST`.
   This makes public GETs and checks every file against the checkout by
   SHA-256 and CORS. Verify the gateway's bucket binding separately. Matching
   bytes alone cannot distinguish an old origin or a cache hit.
3. Switch the gateway, run the default verification again, and check a fresh
   viewer load and offline reload. Remove `R2_BUCKET`, dispatch on main and
   verify only the city destination was written. Drain queued legacy runs,
   check external clients and retire old grants before retiring storage.
4. For rollback while the old bucket is available, restore legacy write access
   and the existing or staging settings, republish on main, verify the old
   route with the same checks, and point the gateway back. Keep the original
   bucket intact until all dependent clients and rollback requirements clear.

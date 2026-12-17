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
Removing the variable blocks new legacy jobs. A run that already read it can
still write or delete objects. The new publisher runs only on main and fails
if both variables are missing or either is unexpected.
Forks may still opt in with their own `R2_BUCKET`.

Keep the Actions secrets `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID` and
`R2_SECRET_ACCESS_KEY` scoped to the required storage. The publisher uses one
credential set per run. Use the Stage row only when that credential can write
both destinations. Separate credentials require the single-target path below.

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

2. After merging the guarded publisher, pause data changes and legacy
   dispatches. Wait for the merge-triggered run to finish. Check all refs of
   `sync-r2-assets.yml` for queued and running jobs, including manual runs.
   Stop legacy writers and confirm no jobs remain before taking a verified
   rollback copy and inventory of the legacy objects, including files absent
   from main. Reconcile any deletions against the prior inventory or backups.
3. Stage the same main revision using the applicable credential path.

   - **One credential for both targets** — Apply the Stage settings and
     dispatch **Sync data assets to R2** on main. Confirm both copies succeeded.
   - **Separate credentials** — Leave Actions on Existing settings. Use the
     city credential separately to pre-stage `3d-viewer/data/` under
     `s3://city-models/hk/hong-kong/data/` without deletion. Skip the dual
     publish.

   Point the staging gateway at the city destination, independently confirm
   its signed R2 destination and prefix, then run
   `python3 .github/scripts/sandbox_assets.py verify --direct-r2 --origin https://STAGING_HOST`.
   This checks SHA-256 and exactly one valid CORS origin field for every
   file. Matching bytes alone cannot distinguish an old origin or a cache hit.
4. Apply the Cut over settings, including removing `R2_BUCKET`. Keep dispatches
   paused while switching to the city credential if needed. Confirm again that
   no legacy run is queued or running on any ref and no external writer remains.
   Recheck the rollback inventory and restore any missing objects from the
   verified copy before proceeding. Dispatch on main and confirm only the city
   destination was written. Changing variables alone never starts a run.
5. Switch the public gateway, verify the destination, rerun the HTTP check with `--direct-r2`
   and test a fresh viewer load and offline reload. Resume data changes after
   success. Retire obsolete grants and keep the legacy bucket and rollback
   copy until all clients have migrated and the rollback window has closed.
6. For rollback, pause changes and dispatches, drain all writers again and
   compare the legacy bucket with the rollback inventory. Restore missing or
   changed objects from the verified copy, including files absent from main.
   Restore the legacy credential and Existing settings while keeping old
   branch dispatches paused. Republish the intended main revision as needed,
   verify the legacy route through staging, then point the gateway back and
   repeat the default HTTP and viewer checks.

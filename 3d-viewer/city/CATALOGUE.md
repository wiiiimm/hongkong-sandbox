# Building the viewer from a pinned catalogue

From `3d-viewer`, supply the release URL and its independently verified SHA-256 digest. The URL must end in `/v1/hk/hong-kong/<revision>/catalogue.json`. Use HTTPS for releases. A private preview must use loopback hosting. Credentials, signed URLs and query parameters are rejected.

```sh
export CITY_CATALOGUE_URL CITY_CATALOGUE_SHA256
node scripts/build-catalogue-viewer.mjs /tmp/viewer-preview "$CITY_CATALOGUE_URL" "$CITY_CATALOGUE_SHA256"
python3 -m http.server 4176 --bind 127.0.0.1 --directory /tmp/viewer-preview
```

Choose a new output directory. The builder copies both the original terrain viewer and the City runtime, including local aircraft, weather inputs and renderer dependencies. It skips the city dataset, model trials, tests and generation tools. It does not download the catalogue or need a bucket credential.

Vercel uses `node scripts/build-catalogue-viewer.mjs --site` with output directory `dist`. Configure the two environment variables together on the intended preview. During migration, leaving both unset retains the legacy local data build and its progress generator. A partial pin fails the build. The private loopback option is disabled on Vercel. The source page still supports local development with the historical dataset.

## Hosting and verification

Allow cross-origin GET requests from the viewer. Serve GLB gzip files as raw bytes without HTTP Content-Encoding. JSON may use HTTP compression. Avoid redirects, including host and trailing slash redirects. Each release must be immutable.

The browser checks the pinned entry, CRS, origin, vertical datum, revision, manifest and hash inventory before loading the scene. Every subsequent city request uses the inventory's SHA-256 and refuses redirects. The original and approved variant URLs resolve relative to their placement catalogue. The loader checks identity, placement and geometry before replacing a base form. Missing detail leaves the base visible. The release totals are independent of historical government review percentages.

Run these checks with the City Playwright development dependency and Chromium installed. The browser test needs a built viewer and a separate catalogue server. Set `CITY_URL` if the page is served elsewhere.

```sh
node --test city/tests/{city-catalogue,catalogue-build,model-variants,official-models}.test.js
node city/tests/catalogue-browser.mjs
```

The browser check alters the inventory, terrain and original model bytes. It retries the model download, checks the matched footprint and translated bounds, and reads back the rendered WebGL pixels. It then visits Peng Chau and Ngong Ping. Use `--integrity-only` to run the first part alone. Interception is local to the browser and leaves the release unchanged.

For the December 2026 release, run `CITY_SCREENSHOT=/tmp/ngong-ping.png node city/tests/catalogue-detail-browser.mjs` to verify the selected Monkey’s Tale Theatre building (`landsd/337237:0`). The test injects a damaged GLB response, checks that the selected base form remains in the scene, clicks Retry and confirms detailed geometry with ray casts and a compiled material.

## Direct downloads from private R2

The catalogue host can advertise `X-City-Downloads: r2-v1` on the verified entry response. Expose the header via CORS. Host the entry, inventory, model lookup shards and manifest on that origin. The viewer resolves an indexed asset via a credentialless GET to `/api/download?resolve=1&path=<encoded inventory pathname>`. The returned short-lived URL must use the HTTPS R2 endpoint and the same city, revision and asset path under the release prefix. The browser refuses redirects on both requests and verifies the actual download against the inventory hash. Never persist temporary links in the catalogue or test reports.

For the browser tests above, use the catalogue URL in the build, never the storage endpoint. Both tests match signed asset paths independently of the signature. Repeat the checks against live R2 before switching production. Verify the legacy sandbox independently, including offline reload.

### Cold-load measurement

The earlier viewer waited for all 500 terrain patches in `dbff9832a7d6-v1` before starting. That is 783,299,134 bytes of decoded JSON, excluding the common 7,562,298-byte terrain grid. Sum the byte counts for `manifest.terrainPatches` in the release inventory to reproduce the baseline. These sizes exclude HTTP compression, models, bridges and tile requests.

The viewer now starts with the territory-wide 70 m mesh. It fetches patches for the 500 m movement area first, then for planned building tiles with a 70 m edge margin. Two requests run concurrently on mobile and three on desktop. A tile waits for its refinements before baking roads and vegetation. A failed patch keeps coarse ground visible and blocks dependent movement until Retry succeeds. Leaving the area restores the underlying grid and clipped shore cells and releases the patch. Returning can require a new download.

The viewer ships a small lookup of file hashes and parent cell rectangles. To refresh it after a catalogue change, run `node city/create-terrain-index.mjs /path/to/extracted-release` from `3d-viewer` using a verified release containing `hashes.json`. The generator verifies the parent, manifest, patch bytes and grid alignment. Review the generated `city/terrain-coverage.js` diff. Assets still come from the existing catalogue. Unindexed patches remain required across all districts. A changed pinned parent disables the old spatial lookup.

In the local two-origin Chromium rehearsal the settled 1,200 CSS pixel Peng Chau view used 68 patches (72,053,642 decoded bytes across six tiles). Inspect `window.__city.state.stream.terrain` to compare current resident patch bytes (`loadedBytes`) with cumulative fetched patch bytes (`bytesRead`). Measure actual transfers, frame times and peak memory on target devices before drawing performance conclusions.

## Progressive demo

Open City and choose **Model progress → Nearby detail only**. The switch starts on. A visible building needs enough screen coverage and a camera distance within 300 m on mobile or 500 m on desktop. The planner measures from the closest point of its bounds. Clearing the switch keeps screen and memory limits while allowing farther detail. Base only stops detail downloads. Selection, collision safety and supporting assemblies take priority. Manual background preparation is an independent opt-in byte cache.

On the regular camera pass the viewer keeps a 500 m safety ring around the movement focus. It fills up to 12 mobile or 24 desktop tile slots using visible neighbours. It keeps six additional cache slots for reversals. Distant tall structures can appear as approximate boxes from already loaded catalogue bounds in one instanced draw (up to 256 mobile or 512 desktop). These silhouettes have no collision or picking and disappear under loaded base tiles. The skyline is partial where the release lacks bounds. It does not fetch distant tile geometry to fill gaps.

Compare the same camera path with the checkbox on and off. Inspect `window.__city.state.stream` and `window.__city.state.models` for loaded tiles, detail bytes, draw counts and skyline instances. Run `node --test city/tests/{view-policy,distant-skyline,official-models}.test.js` and the two-viewport browser check above. The renderer-independent policy is also distributed in the city-models `city-model-viewer` skill.

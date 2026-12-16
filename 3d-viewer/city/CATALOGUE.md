# Building a separate city viewer

Run the standalone builder from `3d-viewer` with an empty destination outside the source tree. Provide an immutable catalogue URL and its independently verified SHA-256 digest.

```sh
node scripts/build-catalogue-viewer.mjs /tmp/viewer-preview "$CITY_CATALOGUE_URL" "$CITY_CATALOGUE_SHA256"
python3 -m http.server 4176 --bind 127.0.0.1 --directory /tmp/viewer-preview
```

Serve the catalogue separately. Allow GET requests from the viewer origin, including requests for binary gzip files. Serve .glb.gz as raw gzip bytes without HTTP Content-Encoding so the viewer can check their recorded digest. For private snapshots use a loopback origin only. Never include bucket secrets, database credentials or signed links in the build.

The viewer validates a static city-catalogue-v1 entry and its pinned manifest. It checks the country, city, revision, reference system, origin, vertical datum and base count. Invalid pins stop the preview. The build excludes city/data. Terrain, tiles, activity, regional detail, bridges, placement catalogues, original models and progress use that same immutable revision. Aircraft, environmental inputs and renderer dependencies remain in the viewer. The regular city.html entry retains the existing local loading behaviour.

Test both desktop and mobile against the separate origin. Confirm that no requests for city/data go to the viewer server, and verify the visible base forms, detailed model and terrain alignment before switching any live URLs. A successful private preview confers no release approval.

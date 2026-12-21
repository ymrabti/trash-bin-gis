# Bin register: trash bin inventory on GeoServer

A minimal GIS app: bins with attributes, a location, and photo and video attachments.
Built to test **GeoServer in a modern architecture**: every create, read, update and delete of GIS data goes through GeoServer.

```
Browser (React + ArcGIS Maps SDK)
   │  JSON + httpOnly session cookie
   ▼
Next.js  ── auth, validation, builds WFS-T XML, issues presigned upload URLs
   │  WFS GetFeature / WFS-T Transaction (service account "bff", private network)
   ▼
GeoServer ──► PostGIS            Browser ──(presigned PUT/GET)──► MinIO (photos, videos)
```

## Run it

```bash
docker compose up --build
```

If your network intercepts TLS and npm reports `SELF_SIGNED_CERT_IN_CHAIN`, provide its trusted CA certificate to the image build as a BuildKit secret. In PowerShell:

```powershell
$env:NPM_CA_CERT_FILE = 'C:\path\to\trusted-ca.cer'
$env:POSTGIS_PORT = '5433' # optional; default is 5432
docker compose -f docker-compose.yml -f docker-compose.ca.yml up -d --build
```

The certificate must be PEM encoded. The CA is used only during `npm install`; TLS verification stays enabled, and the certificate is not copied into the image. Without the overlay, the default build remains unchanged.

Then open **http://localhost:3000** (first start takes a few minutes: image pulls and the Next.js build).

| Service | URL | Login |
|---|---|---|
| App | http://localhost:3000 | `viewer / viewer123`, `contributor / contrib123`, `editor / editor123` |
| GeoServer admin | http://localhost:8080/geoserver | `admin / geoserver-demo-pw` |
| MinIO console | http://localhost:9001 | `minioadmin / minio-demo-pw` |
| PostGIS | localhost:5432 by default (db `bins`) | `postgres / postgres-demo-pw` |

All passwords are demo defaults. Copy `.env.example` to `.env` to change them. If you do not run on localhost, set `APP_ORIGIN` and `MINIO_PUBLIC_URL`.

## What you can do

| Role | See bins | Add bins, photos, videos | Edit | Delete |
|---|---|---|---|---|
| viewer | yes | no | no | no |
| contributor | yes | yes | no | no |
| editor | yes | yes | yes | yes |

Click a bin to open its record. "Add a bin" lets you click the map (or use your GPS), fill attributes and attach files.
Six sample bins are loaded at start. The map opens on them; move the map or change `center` in `web/src/components/MapPanel.tsx` for your own area.

## How the three authorization tiers work

GeoServer's own security can only say "read" or "write", so it cannot separate *create* from *update/delete*. This demo enforces the tiers twice:

1. **Next.js** checks the role on every request (`web/src/lib/permissions.ts`, `authorize()` in `web/src/lib/http.ts`). Responses are 401 (signed out) or 403 (role not allowed). The role is re-read from the database on every request.
2. **PostgreSQL** enforces them again. `geoserver/init.sh` creates three GeoServer workspaces, and each has a data store using a different database role:

   | Workspace | DB role | Grants on `bin`, `attachment` |
   |---|---|---|
   | `bins_ro` | `gs_ro` | SELECT |
   | `bins_contrib` | `gs_contrib` | SELECT, INSERT |
   | `bins_editor` | `gs_editor` | SELECT, INSERT, UPDATE, DELETE |

   The web app picks the workspace from the user's role. Even a bug in the app cannot let a contributor delete: PostgreSQL refuses it and GeoServer reports "permission denied".

Try it yourself (as the GeoServer service account, bypassing the app) to see the database tier at work: send a WFS-T `Delete` to `http://localhost:8080/geoserver/bins_contrib/wfs`; it fails, while the same request to `bins_editor` succeeds.

## Where things live

```
docker-compose.yml          postgis, geoserver, geoserver-init, minio, minio-init, web
db/init/20-roles.sh         per-tier database roles
db/init/30-schema.sql       tables, bookkeeping trigger, grants, sample bins
geoserver/init.sh           REST calls: workspaces, stores, layers, service account, data security
web/src/lib/geoserver.ts    WFS-T XML builders (insert, update, delete), GetFeature, response parsing
web/src/app/api/...         JSON endpoints (bins, attachments, uploads, auth) + read-only /api/ows proxy
web/src/components/         MapPanel.tsx (ArcGIS GeoJSONLayer on GeoServer WFS), App.tsx (UI)
```

Design points worth knowing:

- **The browser never sends WFS-T XML.** It sends JSON; Next.js validates it, sets `created_by` / `updated_by`, and builds the XML itself. A pass-through proxy would let any signed-in user send a `Delete` that matches every bin.
- **The map reads through `/api/ows`**, an allowlisted proxy (GetFeature, GetCapabilities, DescribeFeatureType, GetMap and friends). It can never forward a `Transaction`.
- **Optimistic concurrency.** `bin.version` is bumped by a database trigger. Updates filter on `id` *and* the version the user saw; GeoServer reports 0 rows updated if someone else changed it first, and the API answers 409.
- **Bookkeeping fields** (`version`, `created_at`, `updated_at`) are set by a trigger and cannot be forged.
- **Attachments**: metadata is a second GeoServer layer without geometry (`attachment`); the files live in MinIO. The browser uploads straight to MinIO with a presigned URL. Before saving the record, the server checks the object exists and enforces the size limit (a presigned PUT cannot limit size by itself).
- **A bin and its attachments are inserted in one WFS-T transaction.** The client generates the bin id so attachments can reference it. The app sends each id as `gml:id` with `idgen="UseExisting"`; otherwise GeoServer ignores the exposed primary key and generates its own `fid-...`. GeoServer may process the two layers in hash order, so the `attachment.bin_id` foreign key is `DEFERRABLE INITIALLY DEFERRED` and checked at commit.
- **Axis order**: WFS 1.1.0 transactions use `srsName="EPSG:4326"` (GeoServer reads this as lon, lat); reads use WFS 1.0.0 (always lon, lat). If points land in the wrong place, this is the first thing to check.

## Things to try next (the experiment)

- Compare latency of the Node proxy against an Nginx `auth_request` in front of GeoServer.
- Style the layer in GeoServer by `status` and add a WMS layer (the `/api/ows` proxy already allows `GetMap`).
- Try vector tiles or WMS with GeoWebCache once there are tens of thousands of bins (`maxFeatures` is 5000 here).
- Replace hard delete with a `deleted_at` column and a filtered layer.
- Move users to Keycloak or another OIDC provider.

## Known limits and honest caveats

- **This project was assembled without the ability to run Docker, so it has not been run end to end.** The shell script, YAML and TypeScript syntax were checked, but the first `docker compose up` is the real test. The most likely places to need a tweak are listed below.
- Passwords are demo values; MinIO uses its root credentials inside the app (create a service account for anything real); cookies are not `Secure` (set `COOKIE_SECURE=true` behind HTTPS).
- The map uses OpenStreetMap raster tiles and `@arcgis/core`. Check the Esri licensing terms for your use, and the OpenStreetMap tile usage policy before going beyond a demo.
- Authenticated sessions use a signed cookie with `SameSite=Lax` and JSON-only mutations. There is no separate CSRF token.

## Troubleshooting

| Symptom | Likely cause |
|---|---|
| `geoserver-init` exits with an authentication error | The GeoServer image did not apply `GEOSERVER_ADMIN_USER` / `GEOSERVER_ADMIN_PASSWORD`. Check the image docs for your tag, or use the image defaults in `.env`. |
| `geoserver-init` prints a non-2xx code for the data store or layers | Read the printed response. Usually a wrong DB password or the database not ready; run `docker compose run --rm geoserver-init` again. |
| `bff account reads the layer: HTTP 401/403` | The security REST calls differ in your GeoServer version. Fix the rule in the admin UI under Security > Data, or set `GEOSERVER_USER`/`GEOSERVER_PASSWORD` for `web` to the admin account to unblock yourself. |
| Adding a bin fails with a GeoServer error | Inspect `docker compose logs web geoserver`. Compare the XML in `web/src/lib/geoserver.ts` with GeoServer's response. Inserts must send the primary key as `gml:id` with `idgen="UseExisting"`; GeoServer otherwise stores a generated fid instead of the `id` value, and attachment foreign keys fail. |
| Photos upload but do not show | `MINIO_PUBLIC_URL` must be the address your browser uses to reach MinIO; presigned URLs are bound to that host. |
| Image tag not found | Override `GEOSERVER_IMAGE`, `MINIO_IMAGE` or `MINIO_MC_IMAGE` in `.env`. |

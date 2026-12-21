#!/bin/sh
# Configures GeoServer through its REST API. Safe to run more than once.
#
#   workspace bins_ro      -> PostGIS store using role gs_ro      (SELECT)
#   workspace bins_contrib -> PostGIS store using role gs_contrib (SELECT, INSERT)
#   workspace bins_editor  -> PostGIS store using role gs_editor  (SELECT, INSERT, UPDATE, DELETE)
#
# Each workspace publishes the same two layers: "bin" (points) and "attachment" (no geometry).
# Finally a service account "bff" is created and anonymous access is closed.

GS="http://geoserver:8080/geoserver"
ADMIN="${GEOSERVER_ADMIN_USER}:${GEOSERVER_ADMIN_PASSWORD}"

echo "Waiting for GeoServer..."
i=0
until curl -fsS -u "$ADMIN" "$GS/rest/about/version.json" >/dev/null 2>&1; do
  i=$((i + 1))
  if [ "$i" -gt 90 ]; then
    echo "GeoServer did not become ready (check GEOSERVER_ADMIN_USER / GEOSERVER_ADMIN_PASSWORD)."
    exit 1
  fi
  sleep 4
done
echo "GeoServer is up."

# call METHOD PATH [JSON]  -> success for 2xx and 409 (already exists)
call() {
  method="$1"; path="$2"; body="${3:-}"
  if [ -n "$body" ]; then
    code=$(curl -s -o /tmp/resp -w '%{http_code}' -u "$ADMIN" -X "$method" \
           -H "Content-Type: application/json" -d "$body" "$GS$path")
  else
    code=$(curl -s -o /tmp/resp -w '%{http_code}' -u "$ADMIN" -X "$method" "$GS$path")
  fi
  echo "  $method $path -> $code"
  case "$code" in 2*|409) return 0 ;; esac
  echo "    $(head -c 400 /tmp/resp)"
  return 1
}

setup_tier() {
  ws="bins_$1"; dbuser="$2"; dbpw="$3"
  echo "== workspace $ws (database role $dbuser)"
  call POST "/rest/workspaces" "{\"workspace\":{\"name\":\"$ws\"}}"
  # the XML namespace of this workspace; the web app uses it when it builds WFS-T requests
  call PUT "/rest/namespaces/$ws" "{\"namespace\":{\"prefix\":\"$ws\",\"uri\":\"http://trashbins.local/$ws\"}}"

  store=$(cat <<EOF
{"dataStore":{"name":"pg","type":"PostGIS","enabled":true,"connectionParameters":{"entry":[
 {"@key":"dbtype","\$":"postgis"},
 {"@key":"host","\$":"postgis"},
 {"@key":"port","\$":"5432"},
 {"@key":"database","\$":"bins"},
 {"@key":"schema","\$":"public"},
 {"@key":"user","\$":"$dbuser"},
 {"@key":"passwd","\$":"$dbpw"},
 {"@key":"Expose primary keys","\$":"true"},
 {"@key":"validate connections","\$":"true"},
 {"@key":"min connections","\$":"1"},
 {"@key":"max connections","\$":"8"}
]}}}
EOF
)
  call POST "/rest/workspaces/$ws/datastores" "$store"
  call POST "/rest/workspaces/$ws/datastores/pg/featuretypes" \
       '{"featureType":{"name":"bin","nativeName":"bin","title":"Trash bins"}}'
  call POST "/rest/workspaces/$ws/datastores/pg/featuretypes" \
       '{"featureType":{"name":"attachment","nativeName":"attachment","title":"Attachments"}}'
}

setup_tier ro      gs_ro      "$GS_RO_PASSWORD"
setup_tier contrib gs_contrib "$GS_CONTRIB_PASSWORD"
setup_tier editor  gs_editor  "$GS_EDITOR_PASSWORD"

echo "== service account for the web app"
call POST "/rest/security/usergroup/users" \
     "{\"user\":{\"userName\":\"bff\",\"password\":\"$GEOSERVER_BFF_PASSWORD\",\"enabled\":true}}"
call POST "/rest/security/roles/role/ROLE_BFF"
call POST "/rest/security/roles/role/ROLE_BFF/user/bff"

echo "== data security: only ROLE_BFF (and administrators) may read or write"
RULES='{"*.*.r":"ROLE_BFF","*.*.w":"ROLE_BFF"}'
call PUT "/rest/security/acl/layers" "$RULES" || call POST "/rest/security/acl/layers" "$RULES"

echo "== verification"
bff=$(curl -s -o /dev/null -w '%{http_code}' -u "bff:$GEOSERVER_BFF_PASSWORD" \
  "$GS/bins_ro/wfs?service=WFS&version=1.0.0&request=GetFeature&typeName=bin&outputFormat=application/json&maxFeatures=1")
anon=$(curl -s -o /tmp/anon -w '%{http_code}' \
  "$GS/bins_ro/wfs?service=WFS&version=1.0.0&request=GetFeature&typeName=bin&outputFormat=application/json&maxFeatures=1")
echo "  bff account reads the layer:  HTTP $bff   (expected 200)"
echo "  anonymous reads the layer:    HTTP $anon  (expected 4xx or an empty/denied response)"
if [ "$bff" != "200" ]; then
  echo "WARNING: the bff account cannot read the layer. Check the lines above and see README > Troubleshooting."
  exit 1
fi
echo "GeoServer configuration finished."

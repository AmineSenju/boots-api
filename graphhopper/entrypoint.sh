#!/bin/sh
set -eu

mkdir -p /data/elevation
if [ ! -s /data/switzerland.osm.pbf ]; then
  echo "Downloading OpenStreetMap Switzerland (first start only)..."
  curl --fail --location --retry 5 --connect-timeout 30 \
    "${OSM_DOWNLOAD_URL:-https://download.geofabrik.de/europe/switzerland-latest.osm.pbf}" \
    --output /data/switzerland.osm.pbf.part
  mv /data/switzerland.osm.pbf.part /data/switzerland.osm.pbf
fi

echo "Starting GraphHopper; the first start imports roads and elevation data."
exec java -jar /opt/graphhopper/graphhopper.jar server /opt/graphhopper/config.yml

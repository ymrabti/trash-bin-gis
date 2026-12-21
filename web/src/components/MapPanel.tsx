"use client";
import { useEffect, useRef } from "react";
import "@arcgis/core/assets/esri/themes/light/main.css";
import EsriMap from "@arcgis/core/Map";
import MapView from "@arcgis/core/views/MapView";
import Basemap from "@arcgis/core/Basemap";
import WebTileLayer from "@arcgis/core/layers/WebTileLayer";
import GeoJSONLayer from "@arcgis/core/layers/GeoJSONLayer";
import GraphicsLayer from "@arcgis/core/layers/GraphicsLayer";
import Graphic from "@arcgis/core/Graphic";
import Point from "@arcgis/core/geometry/Point";
import { STATUS_COLOR } from "@/lib/permissions";

export type PointLL = { lon: number; lat: number };

type Props = {
  picking: boolean;
  pick: PointLL | null;
  selected: PointLL | null;
  refreshKey: number;
  onPick: (p: PointLL) => void;
  onSelect: (attrs: Record<string, any> | null) => void;
};

// The bins layer is read from GeoServer (WFS, GeoJSON) through the authenticated, read-only /api/ows proxy.
const BINS_URL =
  "/api/ows?service=WFS&version=1.0.0&request=GetFeature&typeName=bin&outputFormat=application%2Fjson&maxFeatures=5000";

const marker = (color: string) => ({
  type: "simple-marker",
  style: "circle",
  size: 13,
  color,
  outline: { color: "#ffffff", width: 1.5 },
});

export default function MapPanel(props: Props) {
  const container = useRef<HTMLDivElement>(null);
  const latest = useRef(props);
  latest.current = props;
  const handles = useRef<{ layer: GeoJSONLayer; overlay: GraphicsLayer } | null>(null);

  useEffect(() => {
    const layer = new GeoJSONLayer({
      url: BINS_URL,
      title: "Trash bins",
      popupEnabled: false,
      outFields: ["*"],
      renderer: {
        type: "unique-value",
        field: "status",
        defaultSymbol: marker("#5b6e6b"),
        uniqueValueInfos: Object.entries(STATUS_COLOR).map(([value, color]) => ({ value, symbol: marker(String(color)) })),
      },
    } as any);
    const overlay = new GraphicsLayer();
    handles.current = { layer, overlay };

    const view = new MapView({
      container: container.current!,
      map: new EsriMap({
        basemap: new Basemap({
          baseLayers: [
            new WebTileLayer({
              urlTemplate: "https://tile.openstreetmap.org/{level}/{col}/{row}.png",
              copyright: "© OpenStreetMap contributors",
            }),
          ],
        }),
        layers: [layer, overlay],
      }),
      center: [2.347, 48.858],
      zoom: 15,
    });

    view.on("click", async (event) => {
      const p = latest.current;
      if (p.picking) {
        p.onPick({
          lon: Math.round(event.mapPoint.longitude * 1e6) / 1e6,
          lat: Math.round(event.mapPoint.latitude * 1e6) / 1e6,
        });
        return;
      }
      const hit = await view.hitTest(event, { include: [layer] });
      const result: any = hit.results.find((r: any) => r.graphic?.layer === layer);
      p.onSelect(result ? result.graphic.attributes : null);
    });

    return () => {
      handles.current = null;
      view.destroy();
    };
  }, []);

  // draw the selection ring and the pending placement cross
  useEffect(() => {
    const overlay = handles.current?.overlay;
    if (!overlay) return;
    overlay.removeAll();
    const at = (p: PointLL) => new Point({ longitude: p.lon, latitude: p.lat });
    if (props.selected)
      overlay.add(new Graphic({
        geometry: at(props.selected),
        symbol: { type: "simple-marker", style: "circle", size: 26, color: [0, 0, 0, 0], outline: { color: "#16302f", width: 2.5 } } as any,
      }));
    if (props.pick)
      overlay.add(new Graphic({
        geometry: at(props.pick),
        symbol: { type: "simple-marker", style: "cross", size: 20, color: [0, 0, 0, 0], outline: { color: "#0e5257", width: 3 } } as any,
      }));
  }, [props.selected, props.pick]);

  // re-read the layer from GeoServer after a create / update / delete
  useEffect(() => {
    const layer = handles.current?.layer;
    if (!layer || props.refreshKey === 0) return;
    layer.customParameters = { t: String(Date.now()) };
    layer.refresh();
  }, [props.refreshKey]);

  useEffect(() => {
    if (container.current) container.current.style.cursor = props.picking ? "crosshair" : "";
  }, [props.picking]);

  return <div ref={container} aria-label="Map of trash bins" />;
}

import { HttpError } from "./http";
import type { Role } from "./permissions";

const GS = process.env.GEOSERVER_URL ?? "";
const authHeader = () =>
  "Basic " + Buffer.from(`${process.env.GEOSERVER_USER}:${process.env.GEOSERVER_PASSWORD}`).toString("base64");

/** One workspace per authorization tier; each is backed by a different PostgreSQL role (see db/init). */
export const WORKSPACE: Record<Role, string> = {
  viewer: "bins_ro",
  contributor: "bins_contrib",
  editor: "bins_editor",
};
export const nsUri = (ws: string) => `http://trashbins.local/${ws}`;

export type Point = { lon: number; lat: number };
const isPoint = (v: unknown): v is Point => !!v && typeof v === "object" && "lon" in (v as object);

const esc = (v: unknown) =>
  String(v).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&apos;");

// WFS 1.1.0 + srsName "EPSG:4326" => GeoServer reads coordinates as lon lat.
const gmlPoint = (p: Point) => `<gml:Point srsName="EPSG:4326"><gml:pos>${p.lon} ${p.lat}</gml:pos></gml:Point>`;

type Entry = [name: string, value: unknown];
type Where = [name: string, value: string | number];

// Property names always come from code, never from the client. Values are escaped.
export function insertOp(type: string, entries: Entry[]) {
  const body = entries
    .filter(([, v]) => v !== null && v !== undefined)
    .map(([k, v]) => `<app:${k}>${isPoint(v) ? gmlPoint(v) : esc(v)}</app:${k}>`)
    .join("");
  // Without idgen="UseExisting" and gml:id, GeoServer ignores the primary key value and
  // generates a fid, breaking foreign keys that point at the client-generated id.
  const id = entries.find(([k]) => k === "id")?.[1];
  const fid = id === null || id === undefined ? "" : ` idgen="UseExisting"`;
  const gmlId = id === null || id === undefined ? "" : ` gml:id="${esc(id)}"`;
  return `<wfs:Insert${fid}><app:${type}${gmlId}>${body}</app:${type}></wfs:Insert>`;
}

const filter = (where: Where[]) => {
  const eq = where
    .map(([k, v]) => `<ogc:PropertyIsEqualTo><ogc:PropertyName>${k}</ogc:PropertyName><ogc:Literal>${esc(v)}</ogc:Literal></ogc:PropertyIsEqualTo>`)
    .join("");
  return `<ogc:Filter>${where.length > 1 ? `<ogc:And>${eq}</ogc:And>` : eq}</ogc:Filter>`;
};

export function updateOp(type: string, entries: Entry[], where: Where[]) {
  const props = entries
    .map(([k, v]) =>
      v === null || v === undefined
        ? `<wfs:Property><wfs:Name>${k}</wfs:Name></wfs:Property>` // no Value = set to NULL
        : `<wfs:Property><wfs:Name>${k}</wfs:Name><wfs:Value>${isPoint(v) ? gmlPoint(v) : esc(v)}</wfs:Value></wfs:Property>`
    )
    .join("");
  return `<wfs:Update typeName="app:${type}">${props}${filter(where)}</wfs:Update>`;
}

export const deleteOp = (type: string, where: Where[]) =>
  `<wfs:Delete typeName="app:${type}">${filter(where)}</wfs:Delete>`;

const wrap = (ws: string, ops: string) =>
  `<?xml version="1.0" encoding="UTF-8"?>` +
  `<wfs:Transaction service="WFS" version="1.1.0" xmlns:wfs="http://www.opengis.net/wfs" ` +
  `xmlns:gml="http://www.opengis.net/gml" xmlns:ogc="http://www.opengis.net/ogc" xmlns:app="${nsUri(ws)}">${ops}</wfs:Transaction>`;

function exceptionText(xml: string): string | null {
  const m = /<(?:\w+:)?ExceptionText>([\s\S]*?)<\/(?:\w+:)?ExceptionText>/.exec(xml) ?? /<(?:\w+:)?ServiceException[^>]*>([\s\S]*?)<\/(?:\w+:)?ServiceException>/.exec(xml);
  return m ? m[1].replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&amp;/g, "&").trim() : null;
}

function toHttpError(detail: string | null, status: number) {
  const text = detail ?? `GeoServer returned HTTP ${status}`;
  console.error("[geoserver]", text);
  if (/permission denied/i.test(text)) return new HttpError(403, "The database role for your tier does not allow this operation");
  if (/violates (check|not-null|foreign key|unique)/i.test(text)) return new HttpError(400, "The data was rejected by a database constraint");
  return new HttpError(502, "GeoServer could not complete the request");
}

/** Sends one atomic WFS-T Transaction. Returns the counts GeoServer reports. */
export async function transact(ws: string, ops: string) {
  const res = await fetch(`${GS}/${ws}/wfs`, {
    method: "POST",
    headers: { "Content-Type": "text/xml", Authorization: authHeader() },
    body: wrap(ws, ops),
    cache: "no-store",
  });
  const text = await res.text();
  if (!res.ok || /ExceptionReport|ServiceException/.test(text)) throw toHttpError(exceptionText(text), res.status);
  const n = (tag: string) => Number(new RegExp(`<(?:\\w+:)?total${tag}>(\\d+)<`).exec(text)?.[1] ?? 0);
  return { inserted: n("Inserted"), updated: n("Updated"), deleted: n("Deleted") };
}

/** WFS 1.0.0 GetFeature as GeoJSON (always lon/lat). `cql` must only contain validated values. */
export async function getFeatures(ws: string, typeName: string, cql?: string, max = 1000) {
  const u = new URL(`${GS}/${ws}/wfs`);
  u.searchParams.set("service", "WFS");
  u.searchParams.set("version", "1.0.0");
  u.searchParams.set("request", "GetFeature");
  u.searchParams.set("typeName", typeName);
  u.searchParams.set("outputFormat", "application/json");
  u.searchParams.set("maxFeatures", String(max));
  if (cql) u.searchParams.set("CQL_FILTER", cql);
  const res = await fetch(u, { headers: { Authorization: authHeader() }, cache: "no-store" });
  const text = await res.text();
  try {
    return JSON.parse(text) as { features: { id: string; geometry: any; properties: Record<string, any> }[] };
  } catch {
    throw toHttpError(exceptionText(text), res.status);
  }
}

/** Authenticated, read-only pass-through used by the map (see /api/ows). */
export async function proxyGet(ws: string, service: string, query: string) {
  return fetch(`${GS}/${ws}/${service}?${query}`, { headers: { Authorization: authHeader() }, cache: "no-store" });
}

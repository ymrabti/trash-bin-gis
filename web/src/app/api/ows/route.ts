import { NextRequest } from "next/server";
import { getSession } from "@/lib/session";
import { WORKSPACE, proxyGet } from "@/lib/geoserver";
import { fail } from "@/lib/http";

export const dynamic = "force-dynamic";

// Read-only pass-through to GeoServer for the map. Allowlisted operations only:
// a Transaction (or anything else) can never be sent through this route.
const ALLOWED: Record<string, string[]> = {
  wfs: ["getcapabilities", "describefeaturetype", "getfeature"],
  wms: ["getcapabilities", "getmap", "getfeatureinfo", "getlegendgraphic"],
};
const BLOCKED_PARAMS = ["sld", "sld_body", "filter_override", "wfs_url"];

export async function GET(req: NextRequest) {
  const session = await getSession();
  if (!session) return fail(401, "Sign in required");

  const lower = new Map<string, string>();
  req.nextUrl.searchParams.forEach((v, k) => lower.set(k.toLowerCase(), v));
  const service = (lower.get("service") ?? "").toLowerCase();
  const request = (lower.get("request") ?? "").toLowerCase();
  if (!ALLOWED[service]?.includes(request)) return fail(400, "Operation not allowed on this endpoint");
  if (BLOCKED_PARAMS.some((p) => lower.has(p))) return fail(400, "Parameter not allowed");

  const upstream = await proxyGet(WORKSPACE[session.role], service, req.nextUrl.searchParams.toString());
  return new Response(upstream.body, {
    status: upstream.status,
    headers: {
      "Content-Type": upstream.headers.get("content-type") ?? "application/octet-stream",
      "Cache-Control": "no-store",
    },
  });
}

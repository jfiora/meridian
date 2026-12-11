// Vercel function: a narrow proxy to the preprod Blockfrost API so the hosted
// app never ships the provider key to the browser. The key lives only in the
// server-side env var DEMETER_BLOCKFROST_KEY (a Demeter Blockfrost port key)
// or BLOCKFROST_PROJECT_ID (a blockfrost.io preprod project id).
//
// /api/blockfrost/<path> is rewritten here (vercel.json) as ?path=<path>.
// Reads are GETs; the only writes allowed are submitting and evaluating txs.

const WRITES = new Set(["tx/submit", "utils/txs/evaluate", "utils/txs/evaluate/utxos"]);

function upstream(): { base: string; headers: Record<string, string> } | undefined {
  const demeter = process.env.DEMETER_BLOCKFROST_KEY?.trim();
  if (demeter) return { base: `https://${demeter}.cardano-preprod.blockfrost-m1.demeter.run/api/v0`, headers: {} };
  const project = process.env.BLOCKFROST_PROJECT_ID?.trim();
  if (project) return { base: "https://cardano-preprod.blockfrost.io/api/v0", headers: { project_id: project } };
  return undefined;
}

async function forward(request: Request): Promise<Response> {
  const up = upstream();
  if (!up) return new Response("Chain provider not configured", { status: 503 });
  const url = new URL(request.url);
  const path = (url.searchParams.get("path") ?? "").replace(/^\/+/, "");
  if (!path || path.includes("..")) return new Response("Bad path", { status: 400 });
  if (request.method === "POST" && !WRITES.has(path)) return new Response("Not allowed", { status: 403 });
  url.searchParams.delete("path");
  const query = url.searchParams.toString();
  const headers: Record<string, string> = { ...up.headers };
  let body: ArrayBuffer | undefined;
  if (request.method === "POST") {
    headers["content-type"] = request.headers.get("content-type") ?? "application/cbor";
    body = await request.arrayBuffer();
  }
  const res = await fetch(`${up.base}/${path}${query ? `?${query}` : ""}`, { method: request.method, headers, body });
  const out = new Headers({ "content-type": res.headers.get("content-type") ?? "application/json" });
  if (request.method === "GET" && res.ok) out.set("cache-control", "public, s-maxage=5");
  return new Response(res.body, { status: res.status, headers: out });
}

export const GET = forward;
export const POST = forward;

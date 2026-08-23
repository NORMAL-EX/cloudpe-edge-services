import { timingSafeEqual } from "node:crypto";
import { getStore } from "@edgeone/pages-blob";
import {
  APIError,
  API_SEED_SOURCES,
  applyCloudPeUpdate,
  applyLetRecoveryUpdate,
  buildBundles,
  validateUpdate,
} from "../src/api-edge.mjs";

const STORE_NAME = "cloudpe-catalog";
const INTERNAL_PREFIX = "/api-edge";
const SEED_BATCH_SIZE = 1;
const JSON_HEADERS = { "Content-Type": "application/json; charset=utf-8" };

export default async function onRequest({ request, env }) {
  try {
    const incoming = new URL(request.url);
    const pathname = incoming.searchParams.get("__cloudpe_path") || stripInternalPrefix(incoming.pathname);
    incoming.searchParams.delete("__cloudpe_path");
    if (pathname === "/health") {
      return json(200, { code: 200, message: "ok", storage: "EdgeOne Blob" }, publicHeaders(30));
    }
    const store = getStore(STORE_NAME);
    if (pathname === "/internal/seed") {
      return await seedAPI(request, env, store);
    }
    if (pathname === "/GetInfo/update.php") {
      if (request.method !== "POST") return json(405, { code: 405, message: "Method Not Allowed" }, { Allow: "POST" });
      return await updateAPI(request, env, store);
    }
    if (request.method !== "GET" && request.method !== "HEAD") {
      return json(405, { code: 405, message: "Method Not Allowed" }, { Allow: "GET, HEAD" });
    }
    const key = publicStorageKey(pathname, incoming.searchParams);
    if (!key) return json(404, { code: 404, message: "Not Found" });
    return await serveStored(request.method, store, key);
  } catch (error) {
    if (error instanceof APIError) return json(error.status, { code: error.status, message: error.message, ...error.extra });
    console.error(error);
    return json(500, { code: 500, message: "Internal Server Error" });
  }
}

function stripInternalPrefix(pathname) {
  if (pathname === INTERNAL_PREFIX) return "/";
  return pathname.startsWith(`${INTERNAL_PREFIX}/`) ? pathname.slice(INTERNAL_PREFIX.length) : pathname;
}

function publicStorageKey(pathname, searchParams = new URLSearchParams()) {
  if (pathname === "/") return "api/index.json";
  if (pathname === "/GetInfo/index.php") {
    return searchParams.get("m") === "1" ? "api/GetInfo/down.json" : "api/GetInfo/data.json";
  }
  if (/^\/v2\/[A-Za-z0-9._-]+$/.test(pathname)) return `api${pathname}`;
  if (/^\/GetInfo\/(?:data|down)\.json$/.test(pathname)) return `api${pathname}`;
  if (/^\/letrecovery\/(?:v[234]\/)?[A-Za-z0-9._-]+$/.test(pathname)) {
    return pathname.slice(1);
  }
  return null;
}

async function seedAPI(request, env, store) {
  if (request.method !== "POST") return json(405, { code: 405, message: "Method Not Allowed" }, { Allow: "POST" });
  assertInternalToken(
    env?.CATALOG_REFRESH_TOKEN || process.env.CATALOG_REFRESH_TOKEN,
    request.headers.get("X-Catalog-Refresh-Token"),
  );
  const batch = Number(new URL(request.url).searchParams.get("batch") ?? "0");
  const totalBatches = Math.ceil(API_SEED_SOURCES.length / SEED_BATCH_SIZE);
  if (!Number.isInteger(batch) || batch < 0 || batch >= totalBatches) {
    throw new APIError(400, `Seed batch must be an integer from 0 to ${totalBatches - 1}`);
  }
  const sources = API_SEED_SOURCES.slice(batch * SEED_BATCH_SIZE, (batch + 1) * SEED_BATCH_SIZE);
  const allowedKeys = new Set(sources.map(([key]) => key));
  let results;
  if ((request.headers.get("content-type") || "").includes("application/json")) {
    let payload;
    try {
      payload = await request.json();
    } catch {
      throw new APIError(400, "Invalid seed JSON body");
    }
    if (!Array.isArray(payload?.items) || payload.items.length !== sources.length) {
      throw new APIError(400, `Seed batch ${batch} requires exactly ${sources.length} items`);
    }
    results = payload.items.map((item) => validateSeedItem(item, allowedKeys));
    if (new Set(results.map((item) => item.key)).size !== results.length) {
      throw new APIError(400, "Seed batch contains duplicate keys");
    }
  } else {
    results = await mapWithConcurrency(sources, 2, async ([key, url]) => {
      let response;
      try {
        response = await fetch(url, {
          headers: { Accept: "application/json,text/plain;q=0.9,*/*;q=0.1", "User-Agent": "CloudPE-EdgeOne-Migration/1.0" },
          redirect: "follow",
        });
      } catch (error) {
        throw new APIError(502, `Seed source fetch failed: ${url} (${error?.message || "network error"})`);
      }
      if (!response.ok) throw new APIError(502, `Seed source failed: ${url} (HTTP ${response.status})`);
      return validateSeedItem({
        key,
        content: await response.text(),
        contentType: response.headers.get("content-type") || contentTypeForKey(key),
      }, allowedKeys);
    });
  }

  if (batch === 0) {
    results.push({
      key: "api/index.json",
      content: `${JSON.stringify({
        code: 200,
        message: "success",
        data: { api: "Cloud-PE", version: "v2", update: "/GetInfo/update.php", health: "/health" },
      }, null, 2)}\n`,
      contentType: "application/json; charset=utf-8",
    });
  }

  for (const [sourceKey, aliasKey] of [
    ["api/v2/data.json", "api/GetInfo/data.json"],
    ["api/v2/down.json", "api/GetInfo/down.json"],
  ]) {
    const source = results.find((item) => item.key === sourceKey);
    if (source) results.push({ ...source, key: aliasKey });
  }

  if (batch === 0) {
    const latestEdgeless = await readText(store, "catalog/edgeless-plugins.json", true);
    if (latestEdgeless) {
      results.push({ key: "api/v2/edgeless-plugins.json", content: latestEdgeless, contentType: "application/json; charset=utf-8" });
    }
  }
  const writes = await mapWithConcurrency(results, 4, async (item) => {
    try {
      return await setIfChanged(store, item.key, item.content, item.contentType);
    } catch (error) {
      throw new APIError(500, `Seed storage write failed: ${item.key} (${error?.message || "storage error"})`);
    }
  });
  const changed = writes.filter(Boolean).length;
  if (sources.some(([key]) => key === "api/v2/plugins.json")) await rebuildBundles(store);
  return json(200, { code: 200, message: "success", batch, total_batches: totalBatches, fetched: results.length, changed });
}

function validateSeedItem(item, allowedKeys) {
  const key = typeof item?.key === "string" ? item.key : "";
  const content = typeof item?.content === "string" ? item.content : "";
  if (!allowedKeys.has(key)) throw new APIError(400, `Seed key is not allowed in this batch: ${key || "(empty)"}`);
  if (!content || Buffer.byteLength(content) > 2_000_000) {
    throw new APIError(400, `Seed item has invalid size: ${key}`);
  }
  if (key.endsWith(".json")) {
    try {
      JSON.parse(content);
    } catch {
      throw new APIError(400, `Seed item contains invalid JSON: ${key}`);
    }
  }
  const contentType = typeof item?.contentType === "string" && item.contentType.length <= 200
    ? item.contentType
    : contentTypeForKey(key);
  return { key, content, contentType };
}

async function updateAPI(request, env, store) {
  const body = await parseBody(request);
  const update = validateUpdate(body, env?.CLOUDPE_UPDATE_SECRET || process.env.CLOUDPE_UPDATE_SECRET || "");
  await claimNonce(store, update.timestamp, update.rand);

  let cloudPeWritten = false;
  let letRecoveryWritten = false;
  if (!update.letrecovery) {
    const current = await readJSON(store, "api/v2/data.json", true);
    const next = applyCloudPeUpdate(current, update);
    await setJSON(store, "api/v2/data.json", next);
    await setJSON(store, "api/GetInfo/data.json", next);
    await rebuildBundles(store, next);
    cloudPeWritten = true;
  } else {
    const [v3, v4] = await Promise.all([
      readJSON(store, "letrecovery/v3/index.json", true),
      readJSON(store, "letrecovery/v4/index.json", true),
    ]);
    const next = applyLetRecoveryUpdate(v3, v4, update);
    await setJSON(store, "letrecovery/v4/index.json", next.v4);
    await setJSON(store, "letrecovery/v3/index.json", next.v3);
    letRecoveryWritten = true;
  }
  return json(200, {
    code: 200,
    message: "success",
    cloud_pe_written: cloudPeWritten,
    v2_written: cloudPeWritten,
    letrecovery_written: letRecoveryWritten,
    letrecovery_v3_catalog: update.letrecovery ? "blob://letrecovery/v3/index.json" : null,
    letrecovery_v4_catalog: update.letrecovery ? "blob://letrecovery/v4/index.json" : null,
    payload_hash: update.letrecovery ? update.payloadHash : null,
    cloud_pe_one_error: null,
    bundle: cloudPeWritten ? { code: 200, message: "success" } : null,
  });
}

async function rebuildBundles(store, knownData = null) {
  const [data, down, plugins, edgeless] = await Promise.all([
    knownData || readJSON(store, "api/v2/data.json", true),
    readJSON(store, "api/v2/down.json", true),
    readJSON(store, "api/v2/plugins.json", true),
    readJSON(store, "catalog/edgeless-plugins.json", true),
  ]);
  const bundles = buildBundles({ data, down, plugins, edgeless });
  await Promise.all([
    setJSON(store, "api/v2/cloud-pe-one.json", bundles.cloudPeOne),
    setJSON(store, "api/v2/cp-help.json", bundles.cpHelp),
    setJSON(store, "api/v2/all-plugins.json", bundles.allPlugins),
  ]);
}

async function serveStored(method, store, key) {
  const stored = await store.getWithHeaders(key, { consistency: "eventual" });
  if (!stored) return json(404, { code: 404, message: "Not Found" });
  const headers = {
    "Content-Type": stored.headers?.contentType || contentTypeForKey(key),
    ...publicHeaders(300),
    ...(stored.headers?.etag ? { ETag: stored.headers.etag } : {}),
  };
  return new Response(method === "HEAD" ? null : stored.body, { headers });
}

async function readText(store, key, strong = false) {
  const stored = await store.getWithHeaders(key, { consistency: strong ? "strong" : "eventual" });
  if (!stored) return null;
  return new Response(stored.body).text();
}

async function readJSON(store, key, strong = false) {
  const value = await readText(store, key, strong);
  if (value === null) return null;
  try {
    return JSON.parse(value);
  } catch {
    throw new APIError(500, `Stored JSON is invalid: ${key}`);
  }
}

async function setIfChanged(store, key, content, contentType) {
  const current = await readText(store, key, true);
  if (current === content) return false;
  await store.set(key, content, {
    contentType,
    cacheControl: "public, max-age=300, stale-while-revalidate=86400",
  });
  return true;
}

async function setJSON(store, key, value) {
  const content = `${JSON.stringify(value, null, 2)}\n`;
  return setIfChanged(store, key, content, "application/json; charset=utf-8");
}

async function claimNonce(store, timestamp, rand) {
  const key = `api/nonces/${timestamp}-${rand}`;
  if (await readText(store, key, true)) throw new APIError(401, "Nonce reused");
  try {
    await store.set(key, "1", { onlyIfNew: true, cacheControl: "no-store" });
  } catch (error) {
    if (await readText(store, key, true)) throw new APIError(401, "Nonce reused");
    throw error;
  }
}

async function parseBody(request) {
  const raw = await request.text();
  if (!raw) return {};
  const contentType = request.headers.get("content-type") || "";
  if (contentType.includes("application/json")) {
    try {
      const value = JSON.parse(raw);
      return value && typeof value === "object" ? value : {};
    } catch {
      throw new APIError(400, "Invalid JSON body");
    }
  }
  return Object.fromEntries(new URLSearchParams(raw));
}

function assertInternalToken(expected = "", supplied = "") {
  const left = Buffer.from(String(expected));
  const right = Buffer.from(String(supplied || ""));
  if (left.length < 32 || left.length !== right.length || !timingSafeEqual(left, right)) {
    throw new APIError(401, "Unauthorized");
  }
}

async function mapWithConcurrency(items, limit, mapper) {
  const output = new Array(items.length);
  let cursor = 0;
  async function worker() {
    while (cursor < items.length) {
      const index = cursor++;
      output[index] = await mapper(items[index], index);
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return output;
}

function contentTypeForKey(key) {
  if (key.endsWith(".json")) return "application/json; charset=utf-8";
  if (key.endsWith(".txt")) return "text/plain; charset=utf-8";
  return "application/octet-stream";
}

function publicHeaders(maxAge) {
  return {
    "Cache-Control": `public, max-age=${Math.min(maxAge, 60)}, s-maxage=${maxAge}, stale-while-revalidate=86400`,
    "Access-Control-Allow-Origin": "*",
    "X-Content-Type-Options": "nosniff",
  };
}

function json(status, payload, extraHeaders = {}) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: {
      ...JSON_HEADERS,
      "Cache-Control": "no-store",
      "Access-Control-Allow-Origin": "*",
      "X-Content-Type-Options": "nosniff",
      ...extraHeaders,
    },
  });
}

import { timingSafeEqual } from "node:crypto";
import { getStore } from "@edgeone/pages-blob";
import { buildEdgelessCatalog } from "../../src/edgeless-catalog.mjs";

const STORE_NAME = "cloudpe-catalog";

export default async function onRequest({ request, env }) {
  if (request.method !== "POST") {
    return json(405, { code: 405, message: "method not allowed" }, { Allow: "POST" });
  }
  const configured = env?.CATALOG_REFRESH_TOKEN || process.env.CATALOG_REFRESH_TOKEN || "";
  const supplied = request.headers.get("X-Catalog-Refresh-Token") || "";
  if (!secureEqual(configured, supplied)) {
    return json(401, { code: 401, message: "unauthorized" });
  }

  const result = await buildEdgelessCatalog();
  const catalog = `${JSON.stringify(result.catalog, null, 2)}\n`;
  const manifest = `${JSON.stringify(result.manifest, null, 2)}\n`;
  const snapshot = `snapshots/edgeless/${result.manifest.generated_at.replaceAll(":", "-")}.json`;
  const store = getStore(STORE_NAME);
  await store.set(snapshot, catalog, {
    onlyIfNew: true,
    cacheControl: "public, max-age=31536000, immutable",
  });
  await store.set("catalog/edgeless-plugins.json", catalog, {
    cacheControl: "max-age=0, stale-while-revalidate=60",
  });
  await store.set("catalog/edgeless-manifest.json", manifest, {
    cacheControl: "max-age=0, stale-while-revalidate=60",
  });
  return json(200, {
    code: 200,
    message: "success",
    snapshot,
    ...result.manifest,
  });
}

function secureEqual(expected, actual) {
  if (expected.length < 32 || actual.length !== expected.length) return false;
  return timingSafeEqual(Buffer.from(expected), Buffer.from(actual));
}

function json(status, payload, extraHeaders = {}) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
      ...extraHeaders,
    },
  });
}

import { getStore } from "@edgeone/pages-blob";

const STORE_NAME = "cloudpe-catalog";
const CATALOG_KEY = "catalog/edgeless-plugins.json";

export default async function onRequest({ request }) {
  if (request.method !== "GET" && request.method !== "HEAD") {
    return json({ code: 405, message: "method not allowed", data: null }, 405, {
      Allow: "GET, HEAD",
    });
  }

  const stored = await getStore(STORE_NAME).getWithHeaders(CATALOG_KEY, {
    consistency: "eventual",
  });
  if (!stored) {
    return json({ code: 503, message: "catalog is not initialized", data: null }, 503);
  }

  const headers = {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "public, max-age=300, s-maxage=1800, stale-while-revalidate=86400",
    "X-Content-Type-Options": "nosniff",
    ...(stored.headers?.etag ? { ETag: stored.headers.etag } : {}),
  };
  return new Response(request.method === "HEAD" ? null : stored.body, { headers });
}

function json(payload, status, extraHeaders = {}) {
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

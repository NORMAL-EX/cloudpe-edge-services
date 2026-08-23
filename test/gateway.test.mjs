import assert from "node:assert/strict";
import test from "node:test";
import { onRequest, upstreamURL } from "../edge-functions/[[default]].js";

test("maps gateway hosts to their internal signed paths", () => {
  const mapped = upstreamURL("https://p0-edgeone.cloud-pe.cn/Cloud-PE.iso?sign=x%3D%3A0", {
    origin: "https://files-edgeone.cloud-pe.cn",
    prefix: "/d/下载",
  });
  assert.equal(mapped.href,
    "https://files-edgeone.cloud-pe.cn/d/%E4%B8%8B%E8%BD%BD/Cloud-PE.iso?sign=x%3D%3A0");
});

test("rejects unknown hosts without fetching", async () => {
  const response = await onRequest({ request: new Request("https://example.com/file") });
  assert.equal(response.status, 404);
});

test("rewrites api-edgeone requests to the Node API function", async () => {
  const originalFetch = globalThis.fetch;
  let forwarded;
  globalThis.fetch = async (request) => {
    forwarded = request;
    return new Response("ok");
  };
  try {
    const response = await onRequest({ request: new Request("https://api-edgeone.cloud-pe.cn/v2/data.json") });
    assert.equal(response.status, 200);
    assert.equal(new URL(forwarded.url).pathname, "/api-edge");
    assert.equal(new URL(forwarded.url).searchParams.get("__cloudpe_path"), "/v2/data.json");
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("keeps do-edgeone POST compatible while removing client IP headers", async () => {
  const originalFetch = globalThis.fetch;
  let forwarded;
  globalThis.fetch = async (request) => {
    forwarded = request;
    return new Response("ok");
  };
  try {
    const request = new Request("https://do-edgeone.cloud-pe.cn/", {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-Forwarded-For": "203.0.113.8" },
      body: "{}",
    });
    const response = await onRequest({ request });
    assert.equal(response.status, 200);
    assert.equal(new URL(forwarded.url).pathname, "/api-edge");
    assert.equal(new URL(forwarded.url).searchParams.get("__cloudpe_path"), "/GetInfo/update.php");
    assert.equal(forwarded.headers.has("x-forwarded-for"), false);
    assert.equal(await forwarded.text(), "{}");
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("rejects GET on the do-edgeone update compatibility endpoint", async () => {
  const response = await onRequest({ request: new Request("https://do-edgeone.cloud-pe.cn/") });
  assert.equal(response.status, 405);
});

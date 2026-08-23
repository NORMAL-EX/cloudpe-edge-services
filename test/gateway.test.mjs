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

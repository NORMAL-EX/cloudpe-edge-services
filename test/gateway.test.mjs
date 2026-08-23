import assert from "node:assert/strict";
import test from "node:test";
import { onRequest, upstreamURL } from "../edge-functions/[[default]].js";

test("maps gateway hosts to their internal signed paths", () => {
  const mapped = upstreamURL("https://el-edgeone.cloud-pe.cn/分类/a.7z?sign=x%3D%3A0", {
    origin: "https://zfile.edgeless.top",
    prefix: "/d/插件包",
  });
  assert.equal(mapped.href,
    "https://zfile.edgeless.top/d/%E6%8F%92%E4%BB%B6%E5%8C%85/%E5%88%86%E7%B1%BB/a.7z?sign=x%3D%3A0");
});

test("rejects unknown hosts without fetching", async () => {
  const response = await onRequest({ request: new Request("https://example.com/file") });
  assert.equal(response.status, 404);
});

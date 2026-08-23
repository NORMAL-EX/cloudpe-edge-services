import assert from "node:assert/strict";
import test from "node:test";
import { buildEdgelessCatalog, humanSize, pluginName } from "../src/edgeless-catalog.mjs";

test("parses plugin names and sizes compatibly", () => {
  assert.deepEqual(pluginName("Tool_1.2_Author_name.7z"), {
    name: "Tool",
    version: "1.2",
    author: "Author_name",
  });
  assert.equal(humanSize(1536), "1.5KB");
});

test("builds signed gateway links from public OpenList listings", async () => {
  const fetchImpl = async (_url, init) => {
    const { path } = JSON.parse(init.body);
    const content = path === "/插件包"
      ? [{ name: "分类", is_dir: true }]
      : [{ name: "Tool_1.0_Author.7z", is_dir: false, size: 1024, sign: "abc=:0" }];
    return Response.json({ code: 200, data: { content } });
  };
  const result = await buildEdgelessCatalog({
    fetchImpl,
    minimumCategories: 1,
    minimumFiles: 1,
  });
  assert.equal(result.catalog.data[0].list[0].link,
    "https://el-edgeone.cloud-pe.cn/%E5%88%86%E7%B1%BB/Tool_1.0_Author.7z?sign=abc%3D%3A0");
});

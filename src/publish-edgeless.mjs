import fs from "node:fs/promises";
import { pathToFileURL } from "node:url";
import { getStore } from "@edgeone/pages-blob";

function required(name) {
  const value = process.env[name];
  if (!value) throw new Error(`${name} is required`);
  return value;
}

export async function publishEdgeless(directory = "dist/catalog") {
  const projectId = required("EDGEONE_BLOB_PROJECT_ID");
  const token = required("EDGEONE_BLOB_API_TOKEN");
  const store = getStore({
    name: process.env.EDGEONE_BLOB_STORE || "cloudpe-catalog",
    projectId,
    token,
    consistency: "strong",
  });
  const [catalog, manifest] = await Promise.all([
    fs.readFile(`${directory}/edgeless-plugins.json`, "utf8"),
    fs.readFile(`${directory}/edgeless-manifest.json`, "utf8"),
  ]);
  const metadata = JSON.parse(manifest);
  const snapshot = `snapshots/edgeless/${metadata.generated_at.replaceAll(":", "-")}.json`;
  await store.set(snapshot, catalog, { onlyIfNew: true });
  await store.set("catalog/edgeless-plugins.json", catalog);
  await store.set("catalog/edgeless-manifest.json", manifest);
  return { snapshot, ...metadata };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.stdout.write(`${JSON.stringify(await publishEdgeless(process.argv[2]))}\n`);
}

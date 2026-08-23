import fs from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";
import defaultRecommendations from "./recommended-plugins.mjs";

const DEFAULT_SOURCE = "https://zfile.edgeless.top";
const DEFAULT_ROOT = "/插件包";
const DEFAULT_PUBLIC_BASE = "https://zfile.edgeless.top/d/%E6%8F%92%E4%BB%B6%E5%8C%85";

function humanSize(bytes) {
  const units = ["B", "KB", "MB", "GB", "TB", "PB"];
  let size = Number(bytes) || 0;
  let unit = 0;
  while (size >= 1024 && unit < units.length - 1) {
    size /= 1024;
    unit += 1;
  }
  const rounded = unit === 0 ? size : Math.round(size * 100) / 100;
  return `${rounded}${units[unit]}`;
}

function pluginName(filename) {
  const stem = filename.replace(/\.[^.]+$/, "");
  const parts = stem.split("_");
  return {
    name: parts[0] || stem,
    version: parts[1] || null,
    author: parts.slice(2).join("_") || null,
  };
}

function encodedPath(parts) {
  return parts.map((part) => encodeURIComponent(part)).join("/");
}

async function listDirectory(fetchImpl, source, directory) {
  let lastError;
  for (let attempt = 0; attempt < 4; attempt += 1) {
    try {
      const response = await fetchImpl(`${source}/api/fs/list`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          path: directory,
          password: "",
          page: 1,
          per_page: 100000,
          refresh: false,
        }),
      });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const payload = await response.json();
      if (payload?.code !== 200 || !Array.isArray(payload?.data?.content)) {
        throw new Error(payload?.message || "invalid response");
      }
      return payload.data.content;
    } catch (error) {
      lastError = error;
      if (attempt < 3) await new Promise((resolve) => setTimeout(resolve, 500 * 2 ** attempt));
    }
  }
  throw new Error(`list ${directory}: ${lastError?.message || lastError}`);
}

async function mapWithConcurrency(items, limit, mapper) {
  const results = new Array(items.length);
  let cursor = 0;
  async function worker() {
    while (cursor < items.length) {
      const index = cursor;
      cursor += 1;
      results[index] = await mapper(items[index], index);
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return results;
}

export async function buildEdgelessCatalog({
  fetchImpl = fetch,
  source = DEFAULT_SOURCE,
  root = DEFAULT_ROOT,
  publicBase = DEFAULT_PUBLIC_BASE,
  recommendations = defaultRecommendations,
  minimumCategories = 10,
  minimumFiles = 20,
} = {}) {
  const roots = await listDirectory(fetchImpl, source, root);
  const categories = roots.filter((item) => item?.is_dir && item?.name !== "历史版本");
  const output = await mapWithConcurrency(categories, 4, async (category) => {
    const directory = `${root}/${category.name}`;
    const entries = await listDirectory(fetchImpl, source, directory);
    const files = entries.filter((item) => !item?.is_dir && item?.name);
    const list = files.map((item) => {
      const parsed = pluginName(item.name);
      const relativeParts = [category.name, item.name];
      const query = item.sign ? `?sign=${encodeURIComponent(item.sign)}` : "";
      return {
        name: parsed.name,
        size: humanSize(item.size),
        version: parsed.version,
        author: parsed.author,
        file: `/Edgeless插件/${relativeParts.join("/")}`,
        link: `${publicBase}/${encodedPath(relativeParts)}${query}`,
      };
    });
    return { category: category.name, list };
  });

  const nonEmpty = output.filter((category) => category.list.length > 0);
  const fileCount = nonEmpty.reduce((sum, category) => sum + category.list.length, 0);
  if (nonEmpty.length < minimumCategories || fileCount < minimumFiles) {
    throw new Error(`catalog safety threshold failed: ${nonEmpty.length} categories, ${fileCount} files`);
  }
  const byName = new Map();
  for (const category of nonEmpty) {
    for (const plugin of category.list) {
      if (!byName.has(plugin.name)) byName.set(plugin.name, plugin);
    }
  }
  const featured = recommendations.map((name) => byName.get(name)).filter(Boolean);
  const data = featured.length > 0
    ? [{ category: "精选插件", list: featured }, ...nonEmpty]
    : nonEmpty;
  return {
    catalog: { code: 200, message: "success", data },
    manifest: {
      generated_at: new Date().toISOString(),
      source: `${source}${root}`,
      categories: data.length,
      files: fileCount,
      featured: featured.length,
    },
  };
}

export async function writeEdgelessCatalog(outputDirectory = "dist/catalog") {
  const result = await buildEdgelessCatalog();
  await fs.mkdir(outputDirectory, { recursive: true });
  await Promise.all([
    fs.writeFile(path.join(outputDirectory, "edgeless-plugins.json"), `${JSON.stringify(result.catalog, null, 2)}\n`),
    fs.writeFile(path.join(outputDirectory, "edgeless-manifest.json"), `${JSON.stringify(result.manifest, null, 2)}\n`),
  ]);
  return result.manifest;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  writeEdgelessCatalog(process.argv[2] || "dist/catalog")
    .then((manifest) => process.stdout.write(`${JSON.stringify(manifest)}\n`))
    .catch((error) => {
      process.stderr.write(`${error?.stack || error}\n`);
      process.exitCode = 1;
    });
}

export { humanSize, pluginName };

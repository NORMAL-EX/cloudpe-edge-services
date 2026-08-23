import fs from "node:fs/promises";
import { pathToFileURL } from "node:url";

const DEFAULT_CURRENT_URL =
  "https://cloudpe-edge-download-gateway-acjkngge.edgeone.cool/v2/edgeless-plugins.json";

export function catalogsEqual(current, candidate) {
  return Boolean(current?.data && candidate?.data) &&
    JSON.stringify(current.data) === JSON.stringify(candidate.data);
}

export async function checkEdgelessChange({
  candidatePath = "dist/catalog/edgeless-plugins.json",
  currentURL = DEFAULT_CURRENT_URL,
  fetchImpl = fetch,
} = {}) {
  const candidate = JSON.parse(await fs.readFile(candidatePath, "utf8"));
  const response = await fetchImpl(currentURL, {
    headers: { "Cache-Control": "no-cache" },
  });
  if (!response.ok) return { changed: true, reason: `current_http_${response.status}` };
  const current = await response.json();
  return catalogsEqual(current, candidate)
    ? { changed: false, reason: "identical_catalog" }
    : { changed: true, reason: "catalog_changed" };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  checkEdgelessChange()
    .then(async (result) => {
      if (process.env.GITHUB_OUTPUT) {
        await fs.appendFile(process.env.GITHUB_OUTPUT, `changed=${result.changed}\nreason=${result.reason}\n`);
      }
      process.stdout.write(`${JSON.stringify(result)}\n`);
    })
    .catch((error) => {
      process.stderr.write(`${error?.stack || error}\n`);
      process.exitCode = 1;
    });
}

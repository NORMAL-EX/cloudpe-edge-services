import { API_SEED_SOURCES } from "../src/api-edge.mjs";

const endpoint = "https://cloudpe-edge-download-gateway-acjkngge.edgeone.cool/api-edge?__cloudpe_path=%2Finternal%2Fseed";
const token = process.env.CATALOG_REFRESH_TOKEN || "";
const batchSize = 1;

if (token.length < 32) throw new Error("CATALOG_REFRESH_TOKEN is missing or invalid");

for (let start = 0; start < API_SEED_SOURCES.length; start += batchSize) {
  const batch = Math.floor(start / batchSize);
  const sources = API_SEED_SOURCES.slice(start, start + batchSize);
  const items = [];
  for (const [key, url] of sources) {
    const response = await fetchWithRetry(url);
    const content = await response.text();
    if (!content || Buffer.byteLength(content) > 2_000_000) {
      throw new Error(`Source has invalid size: ${url}`);
    }
    if (key.endsWith(".json")) JSON.parse(content);
    items.push({
      key,
      content,
      contentType: response.headers.get("content-type") || (key.endsWith(".json")
        ? "application/json; charset=utf-8"
        : "text/plain; charset=utf-8"),
    });
  }

  process.stdout.write(`${await pushBatchWithRetry(batch, items)}\n`);
}

async function fetchWithRetry(url) {
  let lastError;
  for (let attempt = 1; attempt <= 3; attempt += 1) {
    try {
      const response = await fetch(url, {
        headers: {
          Accept: "application/json,text/plain;q=0.9,*/*;q=0.1",
          "User-Agent": "CloudPE-EdgeOne-Seed/1.0",
        },
        redirect: "follow",
      });
      if (response.ok) return response;
      lastError = new Error(`HTTP ${response.status}`);
    } catch (error) {
      lastError = error;
    }
    await new Promise((resolve) => setTimeout(resolve, attempt * 1000));
  }
  throw new Error(`Source fetch failed after 3 attempts: ${url} (${lastError?.message || "network error"})`);
}

async function pushBatchWithRetry(batch, items) {
  let lastError;
  for (let attempt = 1; attempt <= 3; attempt += 1) {
    try {
      const response = await fetch(`${endpoint}&batch=${batch}`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Catalog-Refresh-Token": token,
        },
        body: JSON.stringify({ items }),
      });
      const result = await response.text();
      if (response.ok) return result;
      lastError = new Error(`HTTP ${response.status}: ${result}`);
      if (response.status >= 400 && response.status < 500) break;
    } catch (error) {
      lastError = error;
    }
    await new Promise((resolve) => setTimeout(resolve, attempt * 1000));
  }
  throw new Error(`EdgeOne seed batch ${batch} failed after retries (${lastError?.message || "network error"})`);
}

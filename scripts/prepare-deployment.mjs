import fs from "node:fs/promises";

const routesPath = ".edgeone/routes.json";
const routes = JSON.parse(await fs.readFile(routesPath, "utf8"));
routes.routes = routes.routes.filter((route) =>
  route.handle !== "filesystem" && route["server-name"] !== "api-node");
let hasNodeFunctions = false;
try {
  const nodeConfig = JSON.parse(await fs.readFile(".edgeone/cloud-functions/api-node/config.json", "utf8"));
  hasNodeFunctions = nodeConfig.routes.length > 0;
  const existing = new Set(routes.routes.map((route) => `${route.src}:${route["server-name"] || ""}`));
  const nodeRoutes = nodeConfig.routes
    .map((route) => ({ src: route.src, "server-name": "api-node" }))
    .filter((route) => !existing.has(`${route.src}:api-node`));
  routes.routes.unshift(...nodeRoutes);
} catch (error) {
  if (error?.code !== "ENOENT") throw error;
}
if (hasNodeFunctions) {
  routes.routes.unshift({ handle: "filesystem" });
  await fs.mkdir(".edgeone/assets", { recursive: true });
  await fs.writeFile(
    ".edgeone/assets/.edgeone-assets-config.json",
    `${JSON.stringify({ framework: "other", needsFallback: true }, null, 2)}\n`,
  );
}
if (!routes.routes.some((route) => route["server-name"] === "edge")) {
  throw new Error("compiled Edge Function route was not found");
}
await fs.writeFile(routesPath, `${JSON.stringify(routes, null, 2)}\n`);
process.stdout.write("Prepared function-first gateway routes.\n");

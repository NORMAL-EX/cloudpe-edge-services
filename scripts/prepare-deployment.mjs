import fs from "node:fs/promises";

const routesPath = ".edgeone/routes.json";
const routes = JSON.parse(await fs.readFile(routesPath, "utf8"));
routes.routes = routes.routes.filter((route) => route.handle !== "filesystem");
if (!routes.routes.some((route) => route["server-name"] === "edge")) {
  throw new Error("compiled Edge Function route was not found");
}
await fs.writeFile(routesPath, `${JSON.stringify(routes, null, 2)}\n`);
process.stdout.write("Prepared function-first gateway routes.\n");

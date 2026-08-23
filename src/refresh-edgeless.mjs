import { writeEdgelessCatalog } from "./edgeless-catalog.mjs";
import { publishEdgeless } from "./publish-edgeless.mjs";

const manifest = await writeEdgelessCatalog();
const published = await publishEdgeless();
process.stdout.write(`${JSON.stringify({ manifest, published })}\n`);

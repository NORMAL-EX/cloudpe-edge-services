import assert from "node:assert/strict";
import { createHash, createHmac } from "node:crypto";
import test from "node:test";
import {
  APIError,
  applyCloudPeUpdate,
  applyLetRecoveryUpdate,
  buildBundles,
  validateUpdate,
} from "../src/api-edge.mjs";

const secret = "a".repeat(64);

function signedBody(overrides = {}, now = 1_800_000_000) {
  const body = {
    timestamp: String(now),
    rand: "Abcd1234",
    version: "v2.3.4",
    md5: "0123456789abcdef0123456789abcdef",
    log: "release notes",
    can_skip: "true",
    ...overrides,
  };
  const md5 = body.md5.toUpperCase();
  let payload = `${Number(body.timestamp)}${body.rand}${body.version}${md5}${body.log}${body.can_skip}`;
  if (body.letrecovery) payload += body.payload_hash;
  body.sign = createHmac("sha256", secret).update(payload).digest("hex");
  return body;
}

test("validates the legacy Cloud-PE HMAC payload", () => {
  const update = validateUpdate(signedBody({ download_link: "https://example.com/update" }), secret, 1_800_000_000);
  assert.equal(update.version, "v2.3.4");
  assert.equal(update.md5, "0123456789ABCDEF0123456789ABCDEF");
  assert.equal(update.updateLink, "https://example.com/update");
});

test("rejects a mismatched signature", () => {
  const body = signedBody();
  body.sign = "0".repeat(64);
  assert.throws(() => validateUpdate(body, secret, 1_800_000_000), (error) => {
    assert.ok(error instanceof APIError);
    assert.equal(error.status, 401);
    return true;
  });
});

test("updates Cloud-PE data and rebuilds compatibility bundles", () => {
  const update = validateUpdate(signedBody({ tip: "hello", app_name_exe: "CloudPE.exe" }), secret, 1_800_000_000);
  const data = applyCloudPeUpdate({ code: 200, message: "success", data: { stable: true } }, update);
  assert.equal(data.cloud_pe_one.version, "v2.3.4");
  assert.equal(data.cloud_pe_one.logs["v2.3.4"].can_skip, true);
  assert.equal(data.cloud_pe_one.app_exe, "CloudPE.exe");
  const bundles = buildBundles({
    data,
    down: { data: ["download"] },
    plugins: { data: ["plugin"] },
    edgeless: { data: ["edgeless"] },
  });
  assert.equal(bundles.cloudPeOne.data.info, data);
  assert.deepEqual(bundles.allPlugins.data.edgeless_plugins, ["edgeless"]);
  assert.deepEqual(bundles.cpHelp.data, { stable: true });
});

test("validates and applies a LetRecovery PE update", () => {
  const fields = {
    lr_pe_url: "https://example.com/pe.iso",
    lr_pe_name: "LetRecovery PE",
    lr_pe_filename: "LetRecovery.iso",
    lr_pe_md5: "1".repeat(32),
    lr_pe_sha256: "2".repeat(64),
    lr_pe_size_bytes: "1024",
  };
  const payload = [
    fields.lr_pe_url,
    fields.lr_pe_name,
    fields.lr_pe_filename,
    fields.lr_pe_md5.toUpperCase(),
    fields.lr_pe_sha256.toUpperCase(),
    fields.lr_pe_size_bytes,
  ].join("\n");
  const body = signedBody({
    ...fields,
    letrecovery: true,
    payload_hash: createHash("sha256").update(payload).digest("hex"),
  });
  const update = validateUpdate(body, secret, 1_800_000_000);
  const result = applyLetRecoveryUpdate(
    { schema_version: 3, data: {}, counts: {} },
    { data: {} },
    update,
    new Date("2026-08-23T00:00:00.000Z"),
  );
  assert.equal(result.v3.data.pe[0].id, "pe-001");
  assert.equal(result.v4.data.pe[0].size_bytes, 1024);
  assert.equal(result.v3.generated_at, "2026-08-23T00:00:00.000Z");
});

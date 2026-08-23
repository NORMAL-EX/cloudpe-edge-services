import { createHash, createHmac, timingSafeEqual } from "node:crypto";

export class APIError extends Error {
  constructor(status, message, extra = {}) {
    super(message);
    this.name = "APIError";
    this.status = status;
    this.extra = extra;
  }
}

export const API_SEED_SOURCES = Object.freeze([
  ["api/v2/data.json", "https://api.cloud-pe.cn/v2/data.json"],
  ["api/v2/down.json", "https://api.cloud-pe.cn/v2/down.json"],
  ["api/v2/plugins.json", "https://api.cloud-pe.cn/v2/plugins.json"],
  ["api/v2/cp-help.json", "https://api.cloud-pe.cn/v2/cp-help.json"],
  ["api/v2/cloud-pe-one.json", "https://api.cloud-pe.cn/v2/cloud-pe-one.json"],
  ["api/v2/all-plugins.json", "https://api.cloud-pe.cn/v2/all-plugins.json"],
  ["api/GetInfo/data.json", "https://api.cloud-pe.cn/GetInfo/data.json"],
  ["api/GetInfo/down.json", "https://api.cloud-pe.cn/GetInfo/down.json"],
  ["letrecovery/index.json", "https://letrecovery.cloud-pe.cn/"],
  ["letrecovery/pe.txt", "https://letrecovery.cloud-pe.cn/pe.txt"],
  ["letrecovery/dl.txt", "https://letrecovery.cloud-pe.cn/dl.txt"],
  ["letrecovery/easy.json", "https://letrecovery.cloud-pe.cn/easy.json"],
  ["letrecovery/soft.json", "https://letrecovery.cloud-pe.cn/soft.json"],
  ["letrecovery/v2/index.json", "https://letrecovery.cloud-pe.cn/v2/index.json"],
  ["letrecovery/v2/pe.txt", "https://letrecovery.cloud-pe.cn/v2/pe.txt"],
  ["letrecovery/v2/dl.txt", "https://letrecovery.cloud-pe.cn/v2/dl.txt"],
  ["letrecovery/v2/easy.json", "https://letrecovery.cloud-pe.cn/v2/easy.json"],
  ["letrecovery/v2/gpu.json", "https://letrecovery.cloud-pe.cn/v2/gpu.json"],
  ["letrecovery/v2/soft.json", "https://letrecovery.cloud-pe.cn/v2/soft.json"],
  ["letrecovery/v3/index.json", "https://letrecovery.cloud-pe.cn/v3/index.json"],
  ["letrecovery/v4/index.json", "https://letrecovery.cloud-pe.cn/v4/index.json"],
]);

export function boolFromBody(value) {
  if (typeof value === "boolean") return value;
  if (typeof value === "number") return value === 1;
  return typeof value === "string" && ["1", "true", "yes", "on"].includes(value.trim().toLowerCase());
}

export function constantTimeEqual(expected, actual) {
  const left = Buffer.from(String(expected));
  const right = Buffer.from(String(actual));
  return left.length === right.length && left.length > 0 && timingSafeEqual(left, right);
}

function text(body, key, fallback = "") {
  const value = body?.[key];
  return value === undefined || value === null ? fallback : String(value);
}

function pick(body, keys) {
  for (const key of keys) {
    if (typeof body?.[key] === "string" && body[key] !== "") return body[key];
  }
  return null;
}

export function validateUpdate(body, secret, nowSeconds = Math.floor(Date.now() / 1000)) {
  if (!secret) throw new APIError(503, "Update service is not configured");
  const timestampText = text(body, "timestamp");
  const rand = text(body, "rand");
  const sign = text(body, "sign").toLowerCase();
  const version = text(body, "version").trim();
  const log = text(body, "log");
  const md5 = text(body, "md5").trim().toUpperCase();
  const canSkip = text(body, "can_skip", "true");
  const letrecovery = boolFromBody(body?.letrecovery);
  const payloadHash = text(body, "payload_hash").trim().toLowerCase();

  if (!/^\d+$/.test(timestampText)) throw new APIError(401, "Invalid timestamp");
  const timestamp = Number(timestampText);
  if (!Number.isSafeInteger(timestamp) || Math.abs(nowSeconds - timestamp) > 300) {
    throw new APIError(401, "Timestamp out of window");
  }
  if (!/^[A-Za-z0-9]{8,64}$/.test(rand)) throw new APIError(401, "Invalid rand");
  if (!/^[a-f0-9]{64}$/.test(sign)) throw new APIError(401, "Invalid sign format");

  let signPayload = `${timestamp}${rand}${version}${md5}${log}${canSkip}`;
  if (letrecovery) {
    if (!/^[a-f0-9]{64}$/.test(payloadHash)) {
      throw new APIError(401, "payload_hash required for letrecovery update");
    }
    signPayload += payloadHash;
  }
  const expected = createHmac("sha256", secret).update(signPayload).digest("hex");
  if (!constantTimeEqual(expected, sign)) throw new APIError(401, "Sign mismatch");

  if (!/^v\d+\.\d+(?:\.\d+)?$/.test(version)) {
    throw new APIError(400, "version must look like v1.7 or v1.7.0");
  }
  if (!/^[A-F0-9]{32}$/.test(md5)) throw new APIError(400, "md5 must be 32 hex chars");
  if (!log) throw new APIError(400, "log is required");
  if (!["true", "false"].includes(canSkip)) throw new APIError(400, 'can_skip must be "true" or "false"');

  const result = {
    timestamp,
    rand,
    version,
    log,
    md5,
    canSkip,
    letrecovery,
    payloadHash,
    updateLink: pick(body, ["update_link", "download_link"]),
    tip: pick(body, ["tip"]),
    tipType: pick(body, ["tip_type"]),
    appExe: pick(body, ["app_exe", "app_name_exe"]),
  };

  if (letrecovery) {
    result.lrPeUrl = text(body, "lr_pe_url").trim();
    result.lrPeName = text(body, "lr_pe_name").trim();
    result.lrPeFilename = text(body, "lr_pe_filename").trim();
    result.lrPeMd5 = text(body, "lr_pe_md5").trim().toUpperCase();
    result.lrPeSha256 = text(body, "lr_pe_sha256").trim().toUpperCase();
    const sizeText = text(body, "lr_pe_size_bytes").trim();
    if (!/^https:\/\//i.test(result.lrPeUrl)) throw new APIError(400, "lr_pe_url must be a valid HTTPS URL");
    try {
      new URL(result.lrPeUrl);
    } catch {
      throw new APIError(400, "lr_pe_url must be a valid HTTPS URL");
    }
    if (!result.lrPeName || /[\r\n,]/.test(result.lrPeName)) {
      throw new APIError(400, "lr_pe_name is required and must not contain comma/newline");
    }
    if (!/^[A-Za-z0-9._-]+$/.test(result.lrPeFilename)) {
      throw new APIError(400, "lr_pe_filename must contain only letters, digits, dot, underscore or dash");
    }
    if (!/^[A-F0-9]{32}$/.test(result.lrPeMd5)) throw new APIError(400, "lr_pe_md5 must be 32 hex chars");
    if (!/^[A-F0-9]{64}$/.test(result.lrPeSha256)) throw new APIError(400, "lr_pe_sha256 must be 64 hex chars");
    if (!/^\d+$/.test(sizeText) || Number(sizeText) <= 0) {
      throw new APIError(400, "lr_pe_size_bytes must be a positive integer");
    }
    result.lrPeSizeBytes = Number(sizeText);
    const hashInput = [
      result.lrPeUrl,
      result.lrPeName,
      result.lrPeFilename,
      result.lrPeMd5,
      result.lrPeSha256,
      sizeText,
    ].join("\n");
    const expectedPayloadHash = createHash("sha256").update(hashInput).digest("hex");
    if (!constantTimeEqual(expectedPayloadHash, payloadHash)) {
      throw new APIError(401, "payload_hash mismatch");
    }
  }
  return result;
}

function clone(value) {
  return structuredClone(value);
}

export function applyCloudPeUpdate(current, update) {
  const data = current && typeof current === "object"
    ? clone(current)
    : { code: 200, message: "success", data: { cloud_pe_version: "", force_update_versions: [] } };
  if (!data.cloud_pe_one || typeof data.cloud_pe_one !== "object") data.cloud_pe_one = {};
  data.cloud_pe_one.version = update.version;
  data.cloud_pe_one.logs = {
    [update.version]: {
      can_skip: update.canSkip === "true",
      log: update.log,
      md5: update.md5,
    },
  };
  if (update.updateLink !== null) data.cloud_pe_one.update_link = update.updateLink;
  if (update.tip !== null) data.cloud_pe_one.tip = update.tip;
  if (update.tipType !== null) data.cloud_pe_one.tip_type = update.tipType;
  if (update.appExe !== null) data.cloud_pe_one.app_exe = update.appExe;
  return data;
}

export function applyLetRecoveryUpdate(v3Current, v4Current, update, now = new Date()) {
  const v3 = clone(v3Current);
  const v4 = clone(v4Current);
  if (v3?.schema_version !== 3 || !v3?.data || !v4?.data) {
    throw new APIError(503, "LetRecovery catalog is not initialized");
  }
  const updatedAt = now.toISOString();
  const common = {
    download_url: update.lrPeUrl,
    display_name: update.lrPeName,
    filename: update.lrPeFilename,
    enabled: true,
    size_bytes: update.lrPeSizeBytes,
    sha256: update.lrPeSha256,
    md5: update.lrPeMd5,
    updated_at: updatedAt,
  };
  v3.generated_at = updatedAt;
  v3.data.pe = [{ id: "pe-001", ...common }];
  v3.counts = { ...(v3.counts || {}), pe: 1 };
  v4.data.pe = [common];
  return { v3, v4 };
}

export function buildBundles({ data, down, plugins, edgeless }) {
  if (![data, down, plugins, edgeless].every((item) => item && typeof item === "object")) {
    throw new APIError(503, "API data is not initialized");
  }
  return {
    cloudPeOne: {
      code: 200,
      message: "success",
      server_ok: true,
      data: { info: data, download: down, plugins },
    },
    cpHelp: {
      code: data.code ?? 200,
      message: data.message ?? "success",
      data: data.data ?? [],
    },
    allPlugins: {
      code: 200,
      message: "success",
      data: {
        plugins: plugins.data ?? [],
        edgeless_plugins: edgeless.data ?? [],
      },
    },
  };
}

import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const apiURL = "https://pages-api.cloud.tencent.com/v1";

function readLoginToken() {
  const directory = process.env.EDGEONE_STATE_DIR || path.join(os.homedir(), ".edgeone");
  for (const name of fs.readdirSync(directory)) {
    try {
      const item = JSON.parse(fs.readFileSync(path.join(directory, name), "utf8"));
      if (item.key === "eo_token") {
        const token = typeof item.value === "string" ? item.value : item.value?.Token;
        if (token) return token;
      }
    } catch {}
  }
  throw new Error("EdgeOne CLI login token not found; run edgeone login first");
}

async function callAPI(action, data = {}) {
  const response = await fetch(apiURL, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${readLoginToken()}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ Action: action, ...data }),
  });
  const body = await response.json();
  const error = body?.Data?.Response?.Error;
  if (!response.ok || body.Code !== 0 || error) {
    throw new Error(`${action}: ${error?.Message || body.Message || response.statusText}`);
  }
  return body.Data.Response;
}

async function findProject(name) {
  const result = await callAPI("DescribePagesProjects", { Offset: 0, Limit: 100 });
  return result.Projects?.find((project) => project.Name === name) || null;
}

async function ensureProject(name) {
  const existing = await findProject(name);
  if (existing) return existing;
  await callAPI("CreatePagesProject", {
    Name: name,
    Provider: "Upload",
    Channel: "Custom",
    Area: "global",
    Source: "cli",
  });
  const created = await findProject(name);
  if (!created) throw new Error(`project ${name} was created but cannot be found`);
  return created;
}

async function createDomain(projectID, domain) {
  return callAPI("CreatePagesZoneCustomDomain", { ProjectId: projectID, Domain: domain });
}

async function deleteDomain(projectID, domain) {
  return callAPI("DeletePagesProjectCustomDomains", { ProjectId: projectID, CustomDomains: [domain] });
}

async function domainStatus(projectID, domain) {
  return callAPI("DescribePagesZoneCustomDomains", { ProjectId: projectID, Domain: domain });
}

async function latestDeployment(projectID) {
  const result = await callAPI("DescribePagesDeployments", {
    ProjectId: projectID,
    Offset: 0,
    Limit: 10,
    OrderBy: "CreatedOn",
    Order: "Desc",
  });
  return result.Deployments?.[0] || null;
}

async function listProjectEnvKeys(projectID) {
  const result = await callAPI("DescribePagesProjectEnvs", { ProjectId: projectID });
  return (result.EnvVars || []).map(({ Key }) => Key).sort();
}

async function setProjectEnv(projectID, key, value) {
  if (!key || !value) throw new Error("env-set requires a non-empty key and value");
  const current = await callAPI("DescribePagesProjectEnvs", { ProjectId: projectID });
  const existing = current.EnvVars?.find((item) => item.Key === key);
  await callAPI("ModifyPagesProjectEnvs", {
    ProjectId: projectID,
    EnvVars: [{ ...(existing?.Id ? { Id: existing.Id } : {}), Key: key, Value: value }],
  });
  return { Key: key, Updated: Boolean(existing) };
}

async function seedFromLocalMachine(projectID) {
  const current = await callAPI("DescribePagesProjectEnvs", { ProjectId: projectID });
  const token = current.EnvVars?.find((item) => item.Key === "CATALOG_REFRESH_TOKEN")?.Value;
  if (!token) throw new Error("CATALOG_REFRESH_TOKEN is not configured in EdgeOne");
  process.env.CATALOG_REFRESH_TOKEN = token;
  await import("./seed-edge-api.mjs");
  delete process.env.CATALOG_REFRESH_TOKEN;
  return { Seeded: true };
}

const [command, first, second, third] = process.argv.slice(2);
let result;
if (command === "ensure") result = await ensureProject(first);
else if (command === "domain-create") result = await createDomain(first, second);
else if (command === "domain-delete") result = await deleteDomain(first, second);
else if (command === "domain-status") result = await domainStatus(first, second);
else if (command === "deployment-latest") result = await latestDeployment(first);
else if (command === "env-list") result = await listProjectEnvKeys(first);
else if (command === "env-set") result = await setProjectEnv(first, second, third);
else if (command === "seed-local") result = await seedFromLocalMachine(first);
else throw new Error("usage: edgeone-project-api.mjs <ensure name|domain-create project domain|domain-delete project domain|domain-status project domain|env-list project|env-set project key value|seed-local project>");

process.stdout.write(`${JSON.stringify(result)}\n`);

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

const [command, first, second] = process.argv.slice(2);
let result;
if (command === "ensure") result = await ensureProject(first);
else if (command === "domain-create") result = await createDomain(first, second);
else if (command === "domain-status") result = await domainStatus(first, second);
else if (command === "deployment-latest") result = await latestDeployment(first);
else throw new Error("usage: edgeone-project-api.mjs <ensure name|domain-create project domain|domain-status project domain>");

process.stdout.write(`${JSON.stringify(result)}\n`);

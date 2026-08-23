const HOST_ROUTES = Object.freeze({
  "p0-edgeone.cloud-pe.cn": {
    origin: "https://files-edgeone.cloud-pe.cn",
    prefix: "/d/下载",
  },
  "p1-edgeone.cloud-pe.cn": {
    origin: "https://files-edgeone.cloud-pe.cn",
    prefix: "/d/pic",
  },
  "p2-edgeone.cloud-pe.cn": {
    origin: "https://files-edgeone.cloud-pe.cn",
    prefix: "/d/下载",
  },
});

const API_HOSTS = new Set(["api-edgeone.cloud-pe.cn"]);
const DO_HOSTS = new Set(["do-edgeone.cloud-pe.cn"]);

function upstreamURL(requestURL, route) {
  const incoming = new URL(requestURL);
  const upstream = new URL(route.origin);
  const suffix = incoming.pathname === "/" ? "/" : incoming.pathname;
  upstream.pathname = `${route.prefix}${suffix}`;
  upstream.search = incoming.search;
  return upstream;
}

export async function onRequest({ request }) {
  const incoming = new URL(request.url);
  const hostname = incoming.hostname.toLowerCase();
  if (incoming.pathname === "/v2/edgeless-plugins.json") {
    incoming.pathname = "/v2/edgeless-plugins";
    return fetch(new Request(incoming, request));
  }
  if (API_HOSTS.has(hostname)) {
    if (request.method === "OPTIONS") {
      return new Response(null, {
        status: 204,
        headers: {
          "Access-Control-Allow-Origin": "*",
          "Access-Control-Allow-Methods": "GET, HEAD, POST, OPTIONS",
          "Access-Control-Allow-Headers": "*",
        },
      });
    }
    incoming.searchParams.set("__cloudpe_path", incoming.pathname);
    incoming.pathname = "/api-edge";
    return fetch(new Request(incoming, request));
  }
  if (DO_HOSTS.has(hostname)) {
    if (incoming.pathname === "/favicon.ico" && (request.method === "GET" || request.method === "HEAD")) {
      return new Response(null, { status: 204, headers: { "Cache-Control": "public, max-age=86400" } });
    }
    if (incoming.pathname !== "/") return new Response("Not Found", { status: 404 });
    if (request.method !== "POST") {
      return new Response(JSON.stringify({ code: 405, message: "Method Not Allowed" }), {
        status: 405,
        headers: { "Content-Type": "application/json; charset=utf-8", Allow: "POST" },
      });
    }
    incoming.searchParams.set("__cloudpe_path", "/GetInfo/update.php");
    incoming.pathname = "/api-edge";
    const forwarded = new Request(incoming, request);
    for (const name of [
      "x-real-ip",
      "x-forwarded-for",
      "x-forwarded-proto",
      "cf-connecting-ip",
      "true-client-ip",
    ]) forwarded.headers.delete(name);
    return fetch(forwarded);
  }
  const route = HOST_ROUTES[hostname];
  if (!route) {
    return new Response(JSON.stringify({ code: "UNKNOWN_GATEWAY_HOST", host: incoming.hostname }), {
      status: 404,
      headers: { "Content-Type": "application/json; charset=utf-8" },
    });
  }

  if (request.method !== "GET" && request.method !== "HEAD") {
    return new Response("Method Not Allowed", {
      status: 405,
      headers: { Allow: "GET, HEAD" },
    });
  }

  const headers = new Headers(request.headers);
  headers.delete("host");
  headers.delete("cookie");

  const response = await fetch(upstreamURL(request.url, route), {
    method: request.method,
    headers,
    redirect: "manual",
  });
  const responseHeaders = new Headers(response.headers);
  responseHeaders.set("X-CloudPE-Edge-Gateway", incoming.hostname);
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers: responseHeaders,
  });
}

export { API_HOSTS, DO_HOSTS, HOST_ROUTES, upstreamURL };

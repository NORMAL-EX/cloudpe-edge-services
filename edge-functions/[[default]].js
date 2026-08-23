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
  if (incoming.pathname === "/v2/edgeless-plugins.json") {
    incoming.pathname = "/v2/edgeless-plugins";
    return fetch(new Request(incoming, request));
  }
  const route = HOST_ROUTES[incoming.hostname.toLowerCase()];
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

export { HOST_ROUTES, upstreamURL };

import apiHandler from "../../api/index.js";

export const config = {
  path: "/api/*",
};

export default async function handler(request) {
  const url = new URL(request.url);
  const rawBody = Buffer.from(await request.arrayBuffer());
  const routePath = url.pathname.replace(/^\/api\/?/, "");
  const query = Object.fromEntries(url.searchParams);
  query.path = routePath;

  const contentType = request.headers.get("content-type") || "";
  let body = rawBody.toString();
  if (body && contentType.includes("application/json")) {
    try {
      body = JSON.parse(body);
    } catch {
      body = rawBody.toString();
    }
  }

  const req = {
    method: request.method,
    headers: Object.fromEntries(request.headers),
    query,
    body,
    params: {},
    on(event, listener) {
      if (event === "data" && rawBody.length > 0) listener(rawBody);
      if (event === "end") listener();
      return this;
    },
  };

  let statusCode = 200;
  let responseBody = "";
  const responseHeaders = new Headers();
  let headersSent = false;
  const res = {
    get headersSent() {
      return headersSent;
    },
    status(code) {
      statusCode = code;
      return this;
    },
    setHeader(name, value) {
      responseHeaders.set(
        name,
        Array.isArray(value) ? value.join(", ") : value,
      );
      return this;
    },
    json(value) {
      responseHeaders.set("content-type", "application/json; charset=utf-8");
      responseBody = JSON.stringify(value);
      headersSent = true;
      return this;
    },
    send(value) {
      responseBody = value == null ? "" : String(value);
      headersSent = true;
      return this;
    },
  };

  await apiHandler(req, res);

  return new Response(responseBody, {
    status: statusCode,
    headers: responseHeaders,
  });
}

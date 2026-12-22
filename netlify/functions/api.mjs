import apiHandler from "../../api/index.js";

export async function handler(event) {
  const originalPath = event.queryStringParameters?.path || event.path || "";
  const routePath = originalPath.replace(/^\/api\/?/, "");
  const query = event.queryStringParameters || {};
  query.path = routePath;

  const headers = event.headers || {};
  const contentType = headers["content-type"] || headers["Content-Type"] || "";
  let body = event.body || "";
  if (body && contentType.includes("application/json")) {
    try {
      body = JSON.parse(
        event.isBase64Encoded ? Buffer.from(body, "base64").toString() : body,
      );
    } catch {
      body = event.body || "";
    }
  }

  const req = {
    method: event.httpMethod || "GET",
    headers,
    query,
    body,
    params: {},
    on(event, listener) {
      if (event === "data" && body)
        listener(
          Buffer.from(typeof body === "string" ? body : JSON.stringify(body)),
        );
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

  return {
    statusCode,
    headers: Object.fromEntries(responseHeaders),
    body: responseBody,
  };
}

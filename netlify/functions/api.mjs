import apiHandler from "../../api/index.js";

export async function handler(event) {
  const originalPath = event.queryStringParameters?.path || event.path || "";
  const routePath = originalPath.replace(/^\/api\/?/, "");
  const query = event.queryStringParameters || {};
  query.path = routePath;

  const headers = event.headers || {};
  const contentType = headers["content-type"] || headers["Content-Type"] || "";
  const encodedBody = event.body || "";
  const rawBody = event.isBase64Encoded
    ? Buffer.from(encodedBody, "base64")
    : Buffer.from(encodedBody, "utf8");
  let body = encodedBody;
  if (body && contentType.includes("application/json")) {
    try {
      body = JSON.parse(rawBody.toString("utf8"));
    } catch {
      body = encodedBody;
    }
  }

  let bodyEmitted = false;
  const req = {
    method: event.httpMethod || "GET",
    headers,
    query,
    body,
    rawBody,
    params: {},
    on(name, listener) {
      if (name === "data" && !bodyEmitted && rawBody.length > 0) {
        bodyEmitted = true;
        listener(rawBody);
      }
      if (name === "end") listener();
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

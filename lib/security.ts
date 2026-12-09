export function requireLocal(request: Request) {
  const url = new URL(request.url);
  const host = request.headers.get("host")?.split(":")[0];
  if (!["localhost", "127.0.0.1", "[::1]"].includes(host || url.hostname))
    throw new Error("StudyGraph is available only on localhost");
  const origin = request.headers.get("origin");
  if (origin && new URL(origin).host !== request.headers.get("host"))
    throw new Error("Cross-origin requests are not allowed");
  const site = request.headers.get("sec-fetch-site");
  if (site && !["same-origin", "none"].includes(site))
    throw new Error("Cross-site requests are not allowed");
}

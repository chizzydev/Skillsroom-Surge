import { createHash } from "node:crypto";
import type { Request, Response } from "express";
import { ok } from "./apiResponse.js";

type CachePreset = "public-short" | "public-medium" | "private-summary" | "sensitive";

const cacheControlByPreset: Record<CachePreset, string> = {
  "public-short": "public, max-age=30, stale-while-revalidate=120",
  "public-medium": "public, max-age=300, stale-while-revalidate=900",
  "private-summary": "private, max-age=60, stale-while-revalidate=180",
  sensitive: "no-store, private"
};

function weakEtag(value: unknown) {
  const body = JSON.stringify(value);
  const hash = createHash("sha256").update(body).digest("base64url").slice(0, 24);
  return `W/"${hash}"`;
}

function versionFrom(value: unknown) {
  return createHash("sha256").update(JSON.stringify(value)).digest("base64url").slice(0, 16);
}

export function sendCachedOk<T>(req: Request, res: Response, data: T, preset: CachePreset) {
  const dataWithVersion = {
    ...(typeof data === "object" && data !== null && !Array.isArray(data) ? data : { value: data }),
    version: versionFrom(data)
  };
  const payload = ok(dataWithVersion);
  const etag = weakEtag(payload);

  res.setHeader("Cache-Control", cacheControlByPreset[preset]);
  res.setHeader("ETag", etag);
  res.setHeader("Vary", preset.startsWith("private") || preset === "sensitive" ? "Authorization" : "Accept-Encoding");

  if (req.headers["if-none-match"] === etag && preset !== "sensitive") {
    res.status(304).end();
    return;
  }

  res.json(payload);
}

export function setCache(res: Response, preset: CachePreset) {
  res.setHeader("Cache-Control", cacheControlByPreset[preset]);
  res.setHeader("Vary", preset.startsWith("private") || preset === "sensitive" ? "Authorization" : "Accept-Encoding");
}

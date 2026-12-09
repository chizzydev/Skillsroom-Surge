import { env } from "../config/env.js";

type MediaDeliveryInput = {
  storageKey: string | null;
  mimeType: string | null;
  width?: number | null;
  height?: number | null;
};

function configuredCdnOrigin() {
  const value = process.env.MEDIA_CDN_ORIGIN || process.env.EVIDENCE_CDN_ORIGIN || "";
  return value.trim().replace(/\/+$/, "");
}

function activeObjectPath(storageKey: string) {
  const safeKey = storageKey.replace(/^\/+/, "");
  if (env.EVIDENCE_STORAGE_PROVIDER === "cloudflare_r2") {
    const prefix = (env.EVIDENCE_R2_PREFIX || "").trim().replace(/^\/+|\/+$/g, "");
    return [prefix, "active", safeKey].filter(Boolean).join("/");
  }
  if (env.EVIDENCE_STORAGE_PROVIDER === "s3_compatible") {
    const prefix = (env.EVIDENCE_S3_PREFIX || "").trim().replace(/^\/+|\/+$/g, "");
    return [prefix, "active", safeKey].filter(Boolean).join("/");
  }
  return ["local", "active", safeKey].join("/");
}

function thumbnailObjectPath(storageKey: string) {
  const safeKey = storageKey.replace(/^\/+/, "");
  const dotIndex = safeKey.lastIndexOf(".");
  const base = dotIndex >= 0 ? safeKey.slice(0, dotIndex) : safeKey;
  return activeObjectPath(`${base}.thumb.webp`);
}

function cdnUrlForObjectPath(objectPath: string) {
  const origin = configuredCdnOrigin();
  if (!origin) return null;
  return `${origin}/${objectPath.split("/").map((segment) => encodeURIComponent(segment)).join("/")}`;
}

export function mediaDeliveryMetadata(input: MediaDeliveryInput) {
  const isImage = Boolean(input.mimeType?.startsWith("image/"));
  const hasStorageKey = Boolean(input.storageKey);
  const objectPath = hasStorageKey ? activeObjectPath(input.storageKey!) : null;
  const thumbnailObjectKey = hasStorageKey && isImage ? thumbnailObjectPath(input.storageKey!) : null;

  return {
    width: input.width ?? null,
    height: input.height ?? null,
    thumbnail_url: thumbnailObjectKey ? cdnUrlForObjectPath(thumbnailObjectKey) : null,
    thumbnail_width: isImage && input.width ? Math.min(input.width, 480) : null,
    thumbnail_height: isImage && input.width && input.height ? Math.max(1, Math.round(input.height * (Math.min(input.width, 480) / input.width))) : null,
    cdn_url: objectPath ? cdnUrlForObjectPath(objectPath) : null,
    media_object_path: objectPath,
    original_url_available: hasStorageKey
  };
}

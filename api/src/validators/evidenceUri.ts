import { z } from "zod";

const appEvidenceFilePattern = /^\/api\/evidence-files\/evidence-v1_[A-Za-z0-9_-]{1,80}_[A-Za-z0-9_-]{1,80}_[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}\.(jpg|png|webp|mp4|webm|mov)$/i;

function isHttpUrl(value: string) {
  const parsed = z.string().url().safeParse(value);
  if (!parsed.success) return false;
  try {
    const url = new URL(value);
    return url.protocol === "https:" || url.protocol === "http:";
  } catch {
    return false;
  }
}

export function appEvidenceUriSchema(message: string) {
  return z
    .string()
    .trim()
    .max(500)
    .refine((value) => appEvidenceFilePattern.test(value) || isHttpUrl(value), { message });
}

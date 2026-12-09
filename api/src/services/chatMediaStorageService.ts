import crypto from "node:crypto";
import { env } from "../config/env.js";
import { AppError } from "../utils/AppError.js";
import { evidenceObjectStorageProvider } from "./evidenceObjectStorageService.js";

type ChatAttachmentType = "image" | "document";
type ChatImageMime = "image/jpeg" | "image/png" | "image/webp";
type ChatDocumentMime =
  | "application/pdf"
  | "application/msword"
  | "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
  | "application/vnd.oasis.opendocument.text"
  | "text/plain";
type ChatMediaMime = ChatImageMime | ChatDocumentMime;

type ChatMediaRule = {
  attachmentType: ChatAttachmentType;
  extension: "jpg" | "png" | "webp" | "pdf" | "doc" | "docx" | "odt" | "txt";
  mimeType: ChatMediaMime;
  maxBytes: number;
  matches: (bytes: Buffer) => boolean;
};

type ChatMediaToken = {
  attachmentId: string;
  channel: string;
  storageKey: string;
  mimeType: string;
  exp: number;
};

const imageMaxBytes = 8 * 1024 * 1024;
const documentMaxBytes = 12 * 1024 * 1024;

const rules = new Map<ChatMediaMime, ChatMediaRule>([
  ["image/jpeg", { attachmentType: "image", extension: "jpg", mimeType: "image/jpeg", maxBytes: imageMaxBytes, matches: (bytes) => bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff }],
  ["image/png", { attachmentType: "image", extension: "png", mimeType: "image/png", maxBytes: imageMaxBytes, matches: (bytes) => bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])) }],
  ["image/webp", { attachmentType: "image", extension: "webp", mimeType: "image/webp", maxBytes: imageMaxBytes, matches: (bytes) => bytes.subarray(0, 4).toString("ascii") === "RIFF" && bytes.subarray(8, 12).toString("ascii") === "WEBP" }],
  ["application/pdf", { attachmentType: "document", extension: "pdf", mimeType: "application/pdf", maxBytes: documentMaxBytes, matches: (bytes) => bytes.subarray(0, Math.min(bytes.byteLength, 1024)).indexOf(Buffer.from("%PDF-")) >= 0 }],
  ["application/msword", { attachmentType: "document", extension: "doc", mimeType: "application/msword", maxBytes: documentMaxBytes, matches: (bytes) => bytes.subarray(0, 8).equals(Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1])) }],
  ["application/vnd.openxmlformats-officedocument.wordprocessingml.document", { attachmentType: "document", extension: "docx", mimeType: "application/vnd.openxmlformats-officedocument.wordprocessingml.document", maxBytes: documentMaxBytes, matches: (bytes) => bytes.subarray(0, 4).equals(Buffer.from([0x50, 0x4b, 0x03, 0x04])) }],
  ["application/vnd.oasis.opendocument.text", { attachmentType: "document", extension: "odt", mimeType: "application/vnd.oasis.opendocument.text", maxBytes: documentMaxBytes, matches: (bytes) => bytes.subarray(0, 4).equals(Buffer.from([0x50, 0x4b, 0x03, 0x04])) }],
  ["text/plain", { attachmentType: "document", extension: "txt", mimeType: "text/plain", maxBytes: documentMaxBytes, matches: (bytes) => bytes.byteLength > 0 && bytes.subarray(0, Math.min(bytes.byteLength, 4096)).every((byte) => byte === 0x09 || byte === 0x0a || byte === 0x0d || (byte >= 0x20 && byte !== 0x7f)) }]
]);

function signingSecret() {
  return env.CHAT_MEDIA_SIGNING_SECRET ?? env.SKILL_ROOMS_ACCESS_TOKEN_SECRET;
}

function ruleFromName(name?: string | null) {
  const extension = name?.split(".").pop()?.toLowerCase();
  if (extension === "jpg" || extension === "jpeg") return rules.get("image/jpeg");
  if (extension === "png") return rules.get("image/png");
  if (extension === "webp") return rules.get("image/webp");
  if (extension === "pdf") return rules.get("application/pdf");
  if (extension === "doc") return rules.get("application/msword");
  if (extension === "docx") return rules.get("application/vnd.openxmlformats-officedocument.wordprocessingml.document");
  if (extension === "odt") return rules.get("application/vnd.oasis.opendocument.text");
  if (extension === "txt") return rules.get("text/plain");
  return undefined;
}

function classify(input: { mimeType?: string | null; originalName?: string | null; bytes: Buffer }) {
  const rule = (input.mimeType ? rules.get(input.mimeType as ChatMediaMime) : undefined) ?? ruleFromName(input.originalName);
  if (!rule) throw new AppError("Only JPG, PNG, WEBP, PDF, DOC, DOCX, ODT, and TXT attachments are supported.", 415, "CHAT_ATTACHMENT_TYPE_UNSUPPORTED");
  if (input.bytes.byteLength < 1) throw new AppError("Attachment is empty. Choose a different file.", 400, "CHAT_ATTACHMENT_EMPTY");
  if (input.bytes.byteLength > rule.maxBytes) throw new AppError(rule.attachmentType === "image" ? "Images must be 8MB or smaller." : "Documents must be 12MB or smaller.", 413, "CHAT_ATTACHMENT_TOO_LARGE");
  if (!rule.matches(input.bytes)) throw new AppError("The file content does not match its file type.", 422, "CHAT_ATTACHMENT_SIGNATURE_MISMATCH");
  return rule;
}

function validStorageKey(storageKey: string) {
  return /^chat-(?:image|media)-v1_[0-9a-f-]{36}\.(jpg|png|webp|pdf|doc|docx|odt|txt)$/i.test(storageKey);
}

export const chatMediaStorageService = {
  store: async (input: { attachmentId: string; originalName?: string | null; mimeType?: string | null; bytes: Buffer }) => {
    const rule = classify(input);
    const storageKey = `chat-media-v1_${input.attachmentId}.${rule.extension}`;
    await evidenceObjectStorageProvider().writeChatMedia(storageKey, input.bytes, { contentType: rule.mimeType, exclusive: true });
    return {
      attachmentType: rule.attachmentType,
      storageKey,
      mimeType: rule.mimeType,
      byteSize: input.bytes.byteLength,
      sha256: crypto.createHash("sha256").update(input.bytes).digest("hex")
    };
  },

  delete: async (storageKey: string) => {
    if (!validStorageKey(storageKey)) return;
    await evidenceObjectStorageProvider().deleteChatMedia(storageKey);
  },

  read: async (storageKey: string) => {
    if (!validStorageKey(storageKey)) throw new AppError("Media link is invalid.", 403, "CHAT_MEDIA_TOKEN_INVALID");
    return evidenceObjectStorageProvider().readChatMedia(storageKey);
  },

  sign: (input: Omit<ChatMediaToken, "exp">, ttlSeconds = 300) => {
    const payload = Buffer.from(JSON.stringify({ ...input, exp: Math.floor(Date.now() / 1000) + ttlSeconds } satisfies ChatMediaToken)).toString("base64url");
    const signature = crypto.createHmac("sha256", signingSecret()).update(payload).digest("base64url");
    return `${payload}.${signature}`;
  },

  verify: (token: string): ChatMediaToken | null => {
    const [payload, signature] = token.split(".");
    if (!payload || !signature) return null;
    const expected = crypto.createHmac("sha256", signingSecret()).update(payload).digest();
    const actual = Buffer.from(signature, "base64url");
    if (actual.length !== expected.length || !crypto.timingSafeEqual(actual, expected)) return null;
    try {
      const value = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as ChatMediaToken;
      if (value.exp < Math.floor(Date.now() / 1000)) return null;
      if (!/^[0-9a-f-]{36}$/i.test(value.attachmentId) || !/^[A-Za-z0-9_-]{2,80}$/.test(value.channel) || !validStorageKey(value.storageKey)) return null;
      return value;
    } catch {
      return null;
    }
  }
};

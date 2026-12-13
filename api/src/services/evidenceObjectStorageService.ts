import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import {
  DeleteObjectCommand,
  GetObjectCommand,
  PutObjectCommand,
  S3Client,
  S3ServiceException,
} from "@aws-sdk/client-s3";
import { env } from "../config/env.js";
import { AppError } from "../utils/AppError.js";

export type EvidenceObjectStorageProviderName =
  "local" | "s3_compatible" | "cloudflare_r2";

type ExternalProviderConfig = {
  providerName: "s3_compatible" | "cloudflare_r2";
  bucket: string;
  endpoint?: string;
  region: string;
  accessKeyId: string;
  secretAccessKey: string;
  prefix: string;
  forcePathStyle: boolean;
};

type PutObjectOptions = {
  contentType?: string;
  exclusive?: boolean;
};

function localEvidenceBaseRoot() {
  return env.EVIDENCE_STORAGE_ROOT ?? path.join(process.cwd(), ".data");
}

function localEvidenceRoot() {
  return path.join(localEvidenceBaseRoot(), "evidence");
}

function localUploadRoot() {
  return path.join(localEvidenceBaseRoot(), "evidence-uploads");
}

function safeObjectName(fileName: string) {
  return path.basename(fileName);
}

function localProviderAllowed() {
  return (
    env.NODE_ENV !== "production" || env.ALLOW_UNSAFE_LOCAL_EVIDENCE_STORAGE
  );
}

function normalizePrefix(value: string | undefined) {
  const trimmed = (value || "").trim().replace(/^\/+|\/+$/g, "");
  return trimmed ? `${trimmed}/` : "";
}

function isNotFoundError(error: unknown) {
  if (error instanceof S3ServiceException) {
    return (
      error.name === "NoSuchKey" ||
      error.name === "NotFound" ||
      error.$metadata.httpStatusCode === 404
    );
  }
  const code =
    error instanceof Error && "code" in error
      ? (error as NodeJS.ErrnoException).code
      : null;
  return code === "ENOENT";
}

function requireExternalEnv(name: string, value?: string) {
  const trimmed = value?.trim();
  if (!trimmed) {
    throw new AppError(
      "Evidence uploads are not configured on the server yet. Ask support to enable secure proof storage.",
      503,
      "EVIDENCE_STORAGE_NOT_CONFIGURED",
    );
  }
  return trimmed;
}

function readExternalProviderConfig(
  kind: "s3_compatible" | "cloudflare_r2",
): ExternalProviderConfig {
  if (kind === "cloudflare_r2") {
    const accountId = requireExternalEnv(
      "EVIDENCE_R2_ACCOUNT_ID",
      env.EVIDENCE_R2_ACCOUNT_ID,
    );
    return {
      providerName: "cloudflare_r2",
      bucket: requireExternalEnv("EVIDENCE_R2_BUCKET", env.EVIDENCE_R2_BUCKET),
      endpoint:
        env.EVIDENCE_R2_ENDPOINT ||
        `https://${accountId}.r2.cloudflarestorage.com`,
      region: env.EVIDENCE_R2_REGION || "auto",
      accessKeyId: requireExternalEnv(
        "EVIDENCE_R2_ACCESS_KEY_ID",
        env.EVIDENCE_R2_ACCESS_KEY_ID,
      ),
      secretAccessKey: requireExternalEnv(
        "EVIDENCE_R2_SECRET_ACCESS_KEY",
        env.EVIDENCE_R2_SECRET_ACCESS_KEY,
      ),
      prefix: normalizePrefix(env.EVIDENCE_R2_PREFIX),
      forcePathStyle: env.EVIDENCE_R2_FORCE_PATH_STYLE,
    };
  }

  return {
    providerName: "s3_compatible",
    bucket: requireExternalEnv("EVIDENCE_S3_BUCKET", env.EVIDENCE_S3_BUCKET),
    endpoint: env.EVIDENCE_S3_ENDPOINT,
    region: env.EVIDENCE_S3_REGION || "us-east-1",
    accessKeyId: requireExternalEnv(
      "EVIDENCE_S3_ACCESS_KEY_ID",
      env.EVIDENCE_S3_ACCESS_KEY_ID,
    ),
    secretAccessKey: requireExternalEnv(
      "EVIDENCE_S3_SECRET_ACCESS_KEY",
      env.EVIDENCE_S3_SECRET_ACCESS_KEY,
    ),
    prefix: normalizePrefix(env.EVIDENCE_S3_PREFIX),
    forcePathStyle: env.EVIDENCE_S3_FORCE_PATH_STYLE,
  };
}

async function streamToBuffer(stream: unknown): Promise<Buffer> {
  if (stream instanceof Uint8Array) return Buffer.from(stream);
  if (!stream || typeof stream !== "object")
    throw new Error("Unsupported evidence object stream.");

  if (
    "transformToByteArray" in stream &&
    typeof stream.transformToByteArray === "function"
  ) {
    return Buffer.from(await stream.transformToByteArray());
  }

  const asyncIterator = (stream as Record<PropertyKey, unknown>)[
    Symbol.asyncIterator
  ];
  if (typeof asyncIterator !== "function")
    throw new Error("Unsupported evidence object stream.");

  const chunks: Buffer[] = [];
  for await (const chunk of stream as AsyncIterable<
    Uint8Array | Buffer | string
  >) {
    chunks.push(Buffer.from(chunk));
  }
  return Buffer.concat(chunks);
}

function createLocalProvider() {
  const activePath = (fileName: string) =>
    path.join(localEvidenceRoot(), safeObjectName(fileName));
  const metadataPath = (fileName: string) => `${activePath(fileName)}.json`;
  const uploadPath = (uploadId: string, extension: "json" | "bin") =>
    path.join(localUploadRoot(), `${safeObjectName(uploadId)}.${extension}`);

  return {
    name: "local" as const,
    objectKey: activePath,
    metadataObjectKey: metadataPath,
    uploadSessionObjectKey: (uploadId: string) => uploadPath(uploadId, "json"),
    uploadBytesObjectKey: (uploadId: string) => uploadPath(uploadId, "bin"),
    async readActiveFile(fileName: string) {
      return readFile(activePath(fileName));
    },
    async writeActiveFile(
      fileName: string,
      bytes: Buffer,
      options?: PutObjectOptions,
    ) {
      await mkdir(localEvidenceRoot(), { recursive: true });
      await writeFile(
        activePath(fileName),
        bytes,
        options?.exclusive ? { flag: "wx" } : undefined,
      );
    },
    async writeMetadata(
      fileName: string,
      metadata: unknown,
      options?: PutObjectOptions,
    ) {
      await mkdir(localEvidenceRoot(), { recursive: true });
      await writeFile(
        metadataPath(fileName),
        `${JSON.stringify(metadata, null, 2)}\n`,
        options?.exclusive ? { flag: "wx" } : undefined,
      );
    },
    async readMetadata(fileName: string) {
      return readFile(metadataPath(fileName), "utf8");
    },
    async readUploadSession(uploadId: string) {
      return readFile(uploadPath(uploadId, "json"), "utf8");
    },
    async writeUploadSession(uploadId: string, session: unknown) {
      await mkdir(localUploadRoot(), { recursive: true });
      await writeFile(
        uploadPath(uploadId, "json"),
        `${JSON.stringify(session, null, 2)}\n`,
      );
    },
    async readUploadBytes(uploadId: string) {
      return readFile(uploadPath(uploadId, "bin"));
    },
    async writeUploadBytes(uploadId: string, bytes: Buffer) {
      await mkdir(localUploadRoot(), { recursive: true });
      await writeFile(uploadPath(uploadId, "bin"), bytes);
    },
    async deleteUpload(uploadId: string) {
      await Promise.all([
        rm(uploadPath(uploadId, "json"), { force: true }),
        rm(uploadPath(uploadId, "bin"), { force: true }),
      ]);
    },
    async readChatMedia(storageKey: string) {
      return readFile(activePath(storageKey));
    },
    async writeChatMedia(
      storageKey: string,
      bytes: Buffer,
      options?: PutObjectOptions,
    ) {
      await mkdir(localEvidenceRoot(), { recursive: true });
      await writeFile(
        activePath(storageKey),
        bytes,
        options?.exclusive ? { flag: "wx" } : undefined,
      );
    },
    async deleteChatMedia(storageKey: string) {
      await rm(activePath(storageKey), { force: true });
    },
  };
}

function createExternalProvider(config: ExternalProviderConfig) {
  const client = new S3Client({
    maxAttempts: 2,
    requestHandler: { connectionTimeout: 5000, requestTimeout: 15000 },
    region: config.region,
    endpoint: config.endpoint,
    forcePathStyle: config.forcePathStyle,
    credentials: {
      accessKeyId: config.accessKeyId,
      secretAccessKey: config.secretAccessKey,
    },
  });

  const activeKey = (fileName: string) =>
    `${config.prefix}active/${safeObjectName(fileName)}`;
  const metadataKey = (fileName: string) =>
    `${config.prefix}metadata/${safeObjectName(fileName)}.json`;
  const uploadSessionKey = (uploadId: string) =>
    `${config.prefix}uploads/${safeObjectName(uploadId)}.json`;
  const uploadBytesKey = (uploadId: string) =>
    `${config.prefix}uploads/${safeObjectName(uploadId)}.bin`;

  async function putObject(
    key: string,
    bytes: Buffer,
    options?: PutObjectOptions,
  ) {
    try {
      await client.send(
        new PutObjectCommand({
          Bucket: config.bucket,
          Key: key,
          Body: bytes,
          ContentType: options?.contentType ?? "application/octet-stream",
          ...(options?.exclusive ? { IfNoneMatch: "*" } : {}),
        }),
      );
    } catch (failure) {
      if (
        (failure as { $metadata?: { httpStatusCode?: number } }).$metadata
          ?.httpStatusCode !== 412
      )
        throw failure;
      const error = new Error(
        `Evidence object already exists at ${key}`,
      ) as NodeJS.ErrnoException;
      error.code = "EEXIST";
      throw error;
    }
  }

  async function getObject(key: string) {
    const response = await client.send(
      new GetObjectCommand({ Bucket: config.bucket, Key: key }),
    );
    return streamToBuffer(response.Body);
  }

  async function deleteObject(key: string) {
    await client.send(
      new DeleteObjectCommand({ Bucket: config.bucket, Key: key }),
    );
  }

  return {
    name: config.providerName,
    objectKey: activeKey,
    metadataObjectKey: metadataKey,
    uploadSessionObjectKey: uploadSessionKey,
    uploadBytesObjectKey: uploadBytesKey,
    readActiveFile: (fileName: string) => getObject(activeKey(fileName)),
    writeActiveFile: (
      fileName: string,
      bytes: Buffer,
      options?: PutObjectOptions,
    ) => putObject(activeKey(fileName), bytes, options),
    writeMetadata: (
      fileName: string,
      metadata: unknown,
      options?: PutObjectOptions,
    ) =>
      putObject(
        metadataKey(fileName),
        Buffer.from(`${JSON.stringify(metadata, null, 2)}\n`),
        { ...options, contentType: "application/json" },
      ),
    readMetadata: async (fileName: string) =>
      (await getObject(metadataKey(fileName))).toString("utf8"),
    readUploadSession: async (uploadId: string) =>
      (await getObject(uploadSessionKey(uploadId))).toString("utf8"),
    writeUploadSession: (uploadId: string, session: unknown) =>
      putObject(
        uploadSessionKey(uploadId),
        Buffer.from(`${JSON.stringify(session, null, 2)}\n`),
        { contentType: "application/json" },
      ),
    readUploadBytes: (uploadId: string) => getObject(uploadBytesKey(uploadId)),
    writeUploadBytes: (uploadId: string, bytes: Buffer) =>
      putObject(uploadBytesKey(uploadId), bytes),
    deleteUpload: async (uploadId: string) => {
      await Promise.all([
        deleteObject(uploadSessionKey(uploadId)),
        deleteObject(uploadBytesKey(uploadId)),
      ]);
    },
    readChatMedia: (storageKey: string) => getObject(activeKey(storageKey)),
    writeChatMedia: (
      storageKey: string,
      bytes: Buffer,
      options?: PutObjectOptions,
    ) => putObject(activeKey(storageKey), bytes, options),
    deleteChatMedia: (storageKey: string) =>
      deleteObject(activeKey(storageKey)).catch((error) => {
        if (!isNotFoundError(error)) throw error;
      }),
  };
}

type EvidenceObjectStorageProvider =
  | ReturnType<typeof createLocalProvider>
  | ReturnType<typeof createExternalProvider>;

let cachedProvider: EvidenceObjectStorageProvider | null = null;

export function evidenceObjectStorageProvider() {
  if (cachedProvider) return cachedProvider;

  if (env.EVIDENCE_STORAGE_PROVIDER === "local") {
    if (!localProviderAllowed()) {
      throw new AppError(
        "Evidence uploads are not configured on the server yet. Ask support to enable secure proof storage.",
        503,
        "EVIDENCE_STORAGE_NOT_CONFIGURED",
      );
    }
    cachedProvider = createLocalProvider();
    return cachedProvider;
  }
  if (env.EVIDENCE_STORAGE_PROVIDER === "s3_compatible") {
    cachedProvider = createExternalProvider(
      readExternalProviderConfig("s3_compatible"),
    );
    return cachedProvider;
  }
  if (env.EVIDENCE_STORAGE_PROVIDER === "cloudflare_r2") {
    cachedProvider = createExternalProvider(
      readExternalProviderConfig("cloudflare_r2"),
    );
    return cachedProvider;
  }

  cachedProvider = createLocalProvider();
  return cachedProvider;
}

export function evidenceObjectStorageStatus() {
  const provider = evidenceObjectStorageProvider();
  return {
    provider: provider.name,
    durable: provider.name !== "local",
  };
}

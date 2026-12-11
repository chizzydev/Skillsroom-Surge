import { createPublicKey, verify, createHash } from "node:crypto";
import { PublicKey } from "@solana/web3.js";
import { AppError } from "../../utils/AppError.js";

export type WalletPurpose = "link" | "login" | "payout";
export function walletMessage(input: {
  id: string;
  domain: string;
  address: string;
  chain: string;
  purpose: WalletPurpose;
  nonce: string;
  issuedAt: Date;
  expiresAt: Date;
  userId: string | null;
  sessionId: string | null;
}) {
  const url = new URL(input.domain);
  if (
    !["https:", "http:"].includes(url.protocol) ||
    url.username ||
    url.password ||
    url.search ||
    url.hash ||
    url.pathname !== "/"
  )
    throw new Error("A canonical server-owned wallet domain is required");
  const key = new PublicKey(input.address);
  if (!PublicKey.isOnCurve(key.toBytes()))
    throw new Error("A signing wallet address is required");
  if (
    !["solana:devnet", "solana:mainnet"].includes(input.chain) ||
    input.expiresAt.getTime() <= input.issuedAt.getTime()
  )
    throw new Error("Invalid wallet challenge context");
  return [
    "Skillsroom Surge wallet authorization",
    `Domain: ${url.origin}`,
    `Wallet: ${key.toBase58()}`,
    `Chain: ${input.chain}`,
    `Purpose: ${input.purpose}`,
    `Skillsroom account: ${input.userId ?? "existing linked account"}`,
    `Skillsroom session: ${input.sessionId ?? "new wallet login"}`,
    `Challenge: ${input.id}`,
    `Nonce: ${input.nonce}`,
    `Issued at: ${input.issuedAt.toISOString()}`,
    `Expires at: ${input.expiresAt.toISOString()}`,
    "This signature authorizes only the stated Skillsroom action. It does not authorize a transfer.",
  ].join("\n");
}
export function verifyWalletProof(
  address: string,
  message: string,
  signatureBase64: string,
) {
  if (
    signatureBase64.length > 16384 ||
    !signatureBase64 ||
    !/^[A-Za-z0-9+/]*={0,2}$/.test(signatureBase64) ||
    Buffer.from(signatureBase64, "base64").toString("base64") !==
      signatureBase64
  )
    throw new AppError(
      "Malformed wallet signature.",
      400,
      "WALLET_PROOF_INVALID",
    );
  const encoded = Buffer.from(signatureBase64, "base64"),
    bytes = Buffer.from(message, "utf8");
  const signature =
    encoded.length === 64
      ? encoded
      : encoded.length === bytes.length + 64 &&
          encoded.subarray(0, bytes.length).equals(bytes)
        ? encoded.subarray(bytes.length)
        : null;
  if (!signature)
    throw new AppError(
      "Signature framing does not match the challenge.",
      400,
      "WALLET_PROOF_INVALID",
    );
  const publicKey = createPublicKey({
    key: Buffer.concat([
      Buffer.from("302a300506032b6570032100", "hex"),
      Buffer.from(new PublicKey(address).toBytes()),
    ]),
    format: "der",
    type: "spki",
  });
  if (!verify(null, bytes, publicKey, signature))
    throw new AppError(
      "Wallet signature verification failed.",
      403,
      "WALLET_PROOF_INVALID",
    );
  return createHash("sha256").update(signature).digest("hex");
}

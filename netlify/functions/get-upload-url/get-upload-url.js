import crypto from "node:crypto";
import { S3Client, PutObjectCommand } from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";

// Public endpoint used by the support intake form. It hands out short-lived
// presigned PUT URLs, so it must restrict who may call it and what may be uploaded.
const ALLOWED_TYPES = /^(image\/(png|jpe?g|gif|webp)|application\/pdf|text\/plain|application\/msword|application\/vnd\.openxmlformats-officedocument\.[a-z.]+)$/i;

function allowedOrigins() {
  return String(process.env.ALLOWED_ORIGINS || "").split(",").map((x) => x.trim()).filter(Boolean);
}

function corsHeaders(origin) {
  const allowed = allowedOrigins();
  return {
    "Access-Control-Allow-Origin": allowed.includes(origin) ? origin : (allowed[0] || "*"),
    "Vary": "Origin",
    "Access-Control-Allow-Headers": "Content-Type",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Content-Type": "application/json",
  };
}

const reply = (statusCode, body, origin) => ({ statusCode, headers: corsHeaders(origin), body: JSON.stringify(body) });

export const handler = async (event) => {
  const origin = event.headers?.origin || event.headers?.Origin || "";
  if (event.httpMethod === "OPTIONS") return { statusCode: 204, headers: corsHeaders(origin), body: "" };
  if (event.httpMethod !== "POST") return reply(405, { error: "Method Not Allowed" }, origin);

  // Browsers always send Origin on cross-origin POSTs; reject foreign sites.
  const allowed = allowedOrigins();
  if (origin && allowed.length && !allowed.includes(origin)) return reply(403, { error: "Origin not allowed" }, origin);

  try {
    const { fileName, fileType } = JSON.parse(event.body || "{}");
    if (!fileName || !fileType) return reply(400, { error: "Missing fileName or fileType" }, origin);
    if (!ALLOWED_TYPES.test(String(fileType))) return reply(400, { error: "This file type is not allowed." }, origin);

    const s3Client = new S3Client({
      region: "auto",
      endpoint: `https://${process.env.R2_ACCOUNT_ID}.r2.cloudflarestorage.com`,
      credentials: {
        accessKeyId: process.env.R2_ACCESS_KEY_ID,
        secretAccessKey: process.env.R2_SECRET_ACCESS_KEY,
      },
    });

    // Unguessable, sanitised key so uploads cannot overwrite each other.
    const safeName = String(fileName).replace(/[^a-zA-Z0-9.-]/g, "_").replace(/^\.+/, "").slice(-100) || "file";
    const fileKey = `tickets/${Date.now()}-${crypto.randomBytes(4).toString("hex")}-${safeName}`;

    const command = new PutObjectCommand({
      Bucket: process.env.R2_BUCKET_NAME,
      Key: fileKey,
      ContentType: fileType,
    });
    const uploadUrl = await getSignedUrl(s3Client, command, { expiresIn: 600 });
    const publicUrl = `https://${process.env.R2_PUBLIC_DOMAIN}/${fileKey}`;
    return reply(200, { uploadUrl, publicUrl }, origin);
  } catch (error) {
    console.error("Error generating presigned URL:", error);
    return reply(500, { error: "Failed to generate upload URL" }, origin);
  }
};

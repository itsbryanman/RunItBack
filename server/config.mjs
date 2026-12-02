import { resolve } from "node:path";

export const config = Object.freeze({
  port: Number(process.env.PORT || 8788),
  basePath: normalizeBase(process.env.BASE_PATH || "/RunItBack/"),
  publicOrigin: (process.env.PUBLIC_ORIGIN || "http://localhost:8788").replace(/\/$/, ""),
  dataDir: resolve(process.env.DATA_DIR || "runtime/data"),
  mediaDir: resolve(process.env.MEDIA_DIR || "runtime/media"),
  maxBodyBytes: 16 * 1024,
  bodyTimeoutMs: Number(process.env.BODY_TIMEOUT_MS || 5000),
  trustProxy: ["1","true","yes"].includes(String(process.env.TRUST_PROXY || "").toLowerCase()),
  rateLimitPerMinute: Number(process.env.RATE_LIMIT_PER_MINUTE || 30),
  globalRateLimitPerMinute: Number(process.env.GLOBAL_RATE_LIMIT_PER_MINUTE || 600)
});

function normalizeBase(value) {
  return `/${value.split("/").filter(Boolean).join("/")}/`;
}

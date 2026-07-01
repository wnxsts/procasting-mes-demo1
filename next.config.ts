import type { NextConfig } from "next";

/**
 * Edge middleware cannot read process.env from .env at runtime.
 * Expose required vars via `env:{}` so jose verify works in the Edge runtime.
 * Only NON-secret-at-rest values needed by middleware go here; JWT_SECRET is
 * required for token verification and is intentionally exposed to the runtime.
 */
const nextConfig: NextConfig = {
  env: {
    JWT_SECRET: process.env.JWT_SECRET ?? "",
    ENABLE_HTTPS: process.env.ENABLE_HTTPS ?? "false",
  },
  // Keep Prisma/pg out of the server bundle (native deps).
  serverExternalPackages: ["@prisma/client", "@prisma/adapter-pg", "pg"],
};

export default nextConfig;

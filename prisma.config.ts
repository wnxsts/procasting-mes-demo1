import "dotenv/config";
import path from "node:path";
import { defineConfig, env } from "prisma/config";

/**
 * Prisma 7 config. Connection URLs live here (not in schema.prisma).
 * - datasource.url → DIRECT_URL: used by migrate/introspect (direct connection,
 *   no pooler). The runtime client connects via the PrismaPg adapter in lib/db.ts.
 * - seed → tsx prisma/seed.ts (adapter-based, Prisma 7 compliant).
 */
export default defineConfig({
  schema: path.join("prisma", "schema.prisma"),
  datasource: {
    url: env("DIRECT_URL"),
  },
  migrations: {
    seed: "tsx prisma/seed.ts",
  },
});

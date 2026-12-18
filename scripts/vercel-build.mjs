import { execSync } from "node:child_process";

function run(cmd, env = process.env) {
  console.log(`[vercel-build] $ ${cmd}`);
  execSync(cmd, { stdio: "inherit", env });
}

// Prefer direct (unpooled) connection for Prisma migrations & seed on Neon / Vercel Postgres
const migrateDbUrl =
  process.env.DATABASE_URL_UNPOOLED ||
  process.env.POSTGRES_URL_NON_POOLING ||
  process.env.DATABASE_URL ||
  process.env.POSTGRES_PRISMA_URL ||
  process.env.POSTGRES_URL;

const runtimeDbUrl =
  process.env.DATABASE_URL ||
  process.env.POSTGRES_PRISMA_URL ||
  process.env.POSTGRES_URL ||
  migrateDbUrl;

run("npx prisma generate");

if (migrateDbUrl) {
  console.log("[vercel-build] Postgres URL detected — applying Prisma migrations and idempotent seed...");
  const dbEnv = { ...process.env, DATABASE_URL: migrateDbUrl };
  run("npx prisma migrate deploy", dbEnv);
  run("npx tsx prisma/seed.ts", dbEnv);
} else {
  console.warn("[vercel-build] WARNING: DATABASE_URL is not set yet. Connect Neon/Postgres in Vercel Storage and redeploy.");
}

run("npx next build", runtimeDbUrl ? { ...process.env, DATABASE_URL: runtimeDbUrl } : process.env);

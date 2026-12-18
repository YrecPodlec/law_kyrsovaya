import { execSync } from "node:child_process";

function run(cmd) {
  console.log(`[vercel-build] $ ${cmd}`);
  execSync(cmd, { stdio: "inherit", env: process.env });
}

// Normalize Neon / Vercel Postgres env aliases so Prisma CLI & seed always see DATABASE_URL
const dbUrl =
  process.env.DATABASE_URL ||
  process.env.POSTGRES_URL_NON_POOLING ||
  process.env.POSTGRES_PRISMA_URL ||
  process.env.POSTGRES_URL;

if (dbUrl && !process.env.DATABASE_URL) {
  process.env.DATABASE_URL = dbUrl;
}

run("npx prisma generate");

if (process.env.DATABASE_URL) {
  console.log("[vercel-build] DATABASE_URL detected — applying Prisma migrations and idempotent seed...");
  run("npx prisma migrate deploy");
  run("npx tsx prisma/seed.ts");
} else {
  console.warn("[vercel-build] WARNING: DATABASE_URL is not set yet. Connect Neon/Postgres in Vercel Storage and redeploy.");
}

run("npx next build");

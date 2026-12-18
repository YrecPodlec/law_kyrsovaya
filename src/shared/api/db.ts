import "server-only";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "./generated/prisma/client";

const globalForPrisma = globalThis as unknown as { prisma?: PrismaClient };

export function getDb() {
  if (globalForPrisma.prisma) return globalForPrisma.prisma;
  const connectionString =
    process.env.DATABASE_URL || process.env.POSTGRES_PRISMA_URL || process.env.POSTGRES_URL;
  if (!connectionString) throw new Error("Задайте DATABASE_URL в .env (или подключите Neon/Postgres в Vercel Storage).");
  const adapter = new PrismaPg({ connectionString, max: 5, connectionTimeoutMillis: 20000 });
  const client = new PrismaClient({ adapter });
  globalForPrisma.prisma = client;
  return client;
}

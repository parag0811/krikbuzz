import { PrismaClient } from "@prisma/client";

if (!process.env.DATABASE_URL) {
  try {
    process.loadEnvFile?.();
  } catch {
    // .env is optional when variables come from the environment
  }
}

const g = globalThis as unknown as { __prisma?: PrismaClient };

export const prisma = g.__prisma ?? (g.__prisma = new PrismaClient());

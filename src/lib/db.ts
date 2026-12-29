// src/lib/db.ts
// Prisma client singleton with connection pooling
// Reuses a single PrismaClient instance across hot reloads in development.

import { PrismaClient } from "@prisma/client";

const globalForPrisma = globalThis as unknown as {
  prisma: PrismaClient | undefined;
  prismaConnectTime: number | undefined;
};

export const prisma =
  globalForPrisma.prisma ??
  new PrismaClient({
    log:
      process.env.NODE_ENV === "development"
        ? [
            {
              emit: "event",
              level: "query",
            },
            {
              emit: "event",
              level: "error",
            },
            {
              emit: "event",
              level: "warn",
            },
          ]
        : [],
  });

if (process.env.NODE_ENV !== "production") {
  globalForPrisma.prisma = prisma;
  globalForPrisma.prismaConnectTime = Date.now();
}

export default prisma;

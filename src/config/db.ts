import { PrismaClient } from '@prisma/client';
import { env } from './env';

type PrismaGlobal = typeof globalThis & {
  prisma?: PrismaClient;
};

const globalForPrisma = globalThis as PrismaGlobal;

let _prisma: PrismaClient | null = null;

export const createPrismaClient = () =>
  new PrismaClient({
    datasources: {
      db: {
        url: env.DATABASE_URL,
      },
    },
    log: env.NODE_ENV === 'development' ? ['warn', 'error'] : ['error'],
  });

export const getPrisma = (): PrismaClient => {
  if (!_prisma) {
    _prisma = globalForPrisma.prisma ?? createPrismaClient();

    if (env.NODE_ENV !== 'production') {
      globalForPrisma.prisma = _prisma;
    }
  }

  return _prisma;
};

export const prisma = new Proxy({} as PrismaClient, {
  get(_target, prop: string | symbol) {
    const client = getPrisma();
    const value = (client as any)[prop];
    return typeof value === 'function' ? value.bind(client) : value;
  },
});

export const checkDatabaseConnection = async (): Promise<boolean> => {
  try {
    await getPrisma().$queryRaw`SELECT 1`;
    return true;
  } catch {
    return false;
  }
};

export const disconnectDatabase = async (): Promise<void> => {
  if (_prisma) {
    await _prisma.$disconnect();
  }
};

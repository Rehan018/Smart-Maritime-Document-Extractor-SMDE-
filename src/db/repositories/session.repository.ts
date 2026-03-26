import { prisma } from '../prisma/client';

const documentsOrderBy = { createdAt: 'asc' } as const;
const latestValidationOrderBy = { createdAt: 'desc' } as const;

const createSession = () => {
  return prisma.session.create({
    data: {},
  });
};

const getSessionById = (sessionId: string) => {
  return prisma.session.findUniqueOrThrow({
    where: { id: sessionId },
  });
};

const getSessionByIdOrNull = (sessionId: string) => {
  return prisma.session.findUnique({
    where: { id: sessionId },
  });
};

const sessionExists = async (sessionId: string) => {
  const session = await prisma.session.findUnique({
    where: { id: sessionId },
    select: { id: true },
  });

  return session !== null;
};

const getSessionWithDocuments = (sessionId: string) => {
  return prisma.session.findUniqueOrThrow({
    where: { id: sessionId },
    include: {
      documents: {
        orderBy: documentsOrderBy,
      },
    },
  });
};

const getSessionWithDocumentsAndLatestValidation = (sessionId: string) => {
  return prisma.session.findUniqueOrThrow({
    where: { id: sessionId },
    include: {
      documents: {
        orderBy: documentsOrderBy,
      },
      validations: {
        orderBy: latestValidationOrderBy,
        take: 1,
      },
    },
  });
};

const listSessionDocuments = (sessionId: string) => {
  return prisma.document.findMany({
    where: { sessionId },
    orderBy: documentsOrderBy,
  });
};

export const sessionRepository = {
  createSession,
  getSessionById,
  getSessionByIdOrNull,
  sessionExists,
  getSessionWithDocuments,
  getSessionWithDocumentsAndLatestValidation,
  listSessionDocuments,
};

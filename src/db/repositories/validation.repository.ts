import { prisma } from '../prisma/client';

type ValidationStatus = 'SUCCESS' | 'FAILED';
type SeverityLevel = 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';
type ValidationDecision = 'APPROVED' | 'CONDITIONAL' | 'REJECTED';

type JsonValue =
  | string
  | number
  | boolean
  | null
  | { [key: string]: JsonValue }
  | JsonValue[];

interface CreateValidationInput {
  sessionId: string;
  status: ValidationStatus;
  overallDecision?: ValidationDecision | null;
  overallSeverity?: SeverityLevel | null;
  summary?: string | null;
  resultJson?: JsonValue;
  rawLlmResponse?: string | null;
  provider?: string | null;
  model?: string | null;
  errorCode?: string | null;
  errorMessage?: string | null;
}

type UpdateValidationResultInput = Omit<
  Partial<CreateValidationInput>,
  'sessionId' | 'status'
>;

const createValidation = (data: CreateValidationInput) => {
  return prisma.validation.create({ data });
};

const getValidationById = (validationId: string) => {
  return prisma.validation.findUniqueOrThrow({
    where: { id: validationId },
  });
};

const getValidationByIdOrNull = (validationId: string) => {
  return prisma.validation.findUnique({
    where: { id: validationId },
  });
};

const listValidationsBySession = (sessionId: string) => {
  return prisma.validation.findMany({
    where: { sessionId },
    orderBy: { createdAt: 'desc' },
  });
};

const getLatestValidationBySessionId = (sessionId: string) => {
  return prisma.validation.findFirst({
    where: { sessionId },
    orderBy: { createdAt: 'desc' },
  });
};

const getLatestSuccessfulValidationBySessionId = (sessionId: string) => {
  return prisma.validation.findFirst({
    where: {
      sessionId,
      status: 'SUCCESS',
    },
    orderBy: { createdAt: 'desc' },
  });
};

const markValidationFailed = (
  validationId: string,
  errorCode: string,
  errorMessage: string,
  rawLlmResponse?: string
) => {
  return prisma.validation.update({
    where: { id: validationId },
    data: {
      status: 'FAILED',
      errorCode,
      errorMessage,
      ...(rawLlmResponse !== undefined ? { rawLlmResponse } : {}),
    },
  });
};

const updateValidationResult = (
  validationId: string,
  fields: UpdateValidationResultInput
) => {
  return prisma.validation.update({
    where: { id: validationId },
    data: {
      status: 'SUCCESS',
      errorCode: null,
      errorMessage: null,
      ...fields,
    },
  });
};

export const validationRepository = {
  createValidation,
  getValidationById,
  getValidationByIdOrNull,
  listValidationsBySession,
  getLatestValidationBySessionId,
  getLatestSuccessfulValidationBySessionId,
  markValidationFailed,
  updateValidationResult,
};

import { Prisma } from '@prisma/client';
import { prisma } from '../prisma/client';

type JobStatus = 'QUEUED' | 'PROCESSING' | 'COMPLETE' | 'FAILED';

type JsonValue =
  | string
  | number
  | boolean
  | null
  | { [key: string]: JsonValue }
  | JsonValue[];

interface CreateJobInput {
  sessionId: string;
  documentId: string;
  status?: JobStatus;
  retryable?: boolean;
  attempts?: number;
  maxAttempts?: number;
  payloadJson?: JsonValue;
  errorCode?: string | null;
  errorMessage?: string | null;
  startedAt?: Date | null;
  lastHeartbeatAt?: Date | null;
  completedAt?: Date | null;
}

interface UpdateJobStatusInput {
  retryable?: boolean;
  attempts?: number;
  maxAttempts?: number;
  payloadJson?: JsonValue | null;
  errorCode?: string | null;
  errorMessage?: string | null;
  startedAt?: Date | null;
  lastHeartbeatAt?: Date | null;
  completedAt?: Date | null;
}

const createJob = (data: CreateJobInput) => {
  return prisma.job.create({ data });
};

const getJobById = (jobId: string) => {
  return prisma.job.findUniqueOrThrow({
    where: { id: jobId },
  });
};

const getJobByIdOrNull = (jobId: string) => {
  return prisma.job.findUnique({
    where: { id: jobId },
  });
};

const updateJobStatus = (
  jobId: string,
  status: JobStatus,
  extraFields: UpdateJobStatusInput = {}
) => {
  return prisma.job.update({
    where: { id: jobId },
    data: {
      status,
      ...extraFields,
    },
  });
};

const claimNextQueuedJob = async (claimedAt: Date = new Date()) => {
  return prisma.$transaction(async (transaction: Prisma.TransactionClient) => {
    const nextJob = await transaction.job.findFirst({
      where: { status: 'QUEUED' },
      include: { extraction: true },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    });

    if (!nextJob) {
      return null;
    }

    const claimed = await transaction.job.updateMany({
      where: {
        id: nextJob.id,
        status: 'QUEUED',
      },
      data: {
        status: 'PROCESSING',
        startedAt: claimedAt,
        lastHeartbeatAt: claimedAt,
        completedAt: null,
        retryable: false,
        errorCode: null,
        errorMessage: null,
        attempts: {
          increment: 1,
        },
      },
    });

    if (claimed.count === 0) {
      return null;
    }

    return transaction.job.findUnique({
      where: { id: nextJob.id },
      include: { extraction: true },
    });
  });
};

const touchJobHeartbeat = (jobId: string, heartbeatAt: Date = new Date()) => {
  return prisma.job.updateMany({
    where: {
      id: jobId,
      status: 'PROCESSING',
    },
    data: {
      lastHeartbeatAt: heartbeatAt,
    },
  });
};

const markJobComplete = (jobId: string, completedAt: Date = new Date()) => {
  return prisma.job.update({
    where: { id: jobId },
    data: {
      status: 'COMPLETE',
      completedAt,
      retryable: false,
      errorCode: null,
      errorMessage: null,
      lastHeartbeatAt: null,
      payloadJson: null,
    },
  });
};

const requeueJob = (
  jobId: string,
  errorCode: string,
  errorMessage: string,
  retryable: boolean = true
) => {
  return prisma.job.update({
    where: { id: jobId },
    data: {
      status: 'QUEUED',
      retryable,
      errorCode,
      errorMessage,
      startedAt: null,
      lastHeartbeatAt: null,
      completedAt: null,
    },
  });
};

const markJobFailed = (
  jobId: string,
  errorCode: string,
  errorMessage: string,
  retryable: boolean,
  completedAt: Date = new Date()
) => {
  return prisma.job.update({
    where: { id: jobId },
    data: {
      status: 'FAILED',
      errorCode,
      errorMessage,
      retryable,
      completedAt,
      lastHeartbeatAt: null,
      ...(retryable ? {} : { payloadJson: null }),
    },
  });
};

const listJobsBySession = (sessionId: string) => {
  return prisma.job.findMany({
    where: { sessionId },
    orderBy: { createdAt: 'desc' },
  });
};

const listStaleProcessingJobs = (staleBefore: Date) => {
  return prisma.job.findMany({
    where: {
      status: 'PROCESSING',
      OR: [
        { lastHeartbeatAt: { lt: staleBefore } },
        {
          lastHeartbeatAt: null,
          startedAt: { lt: staleBefore },
        },
      ],
    },
    include: { extraction: true },
    orderBy: { startedAt: 'asc' },
  });
};

const getJobWithDocumentAndExtraction = (jobId: string) => {
  return prisma.job.findUniqueOrThrow({
    where: { id: jobId },
    include: {
      document: true,
      extraction: true,
    },
  });
};

const getJobWithDocumentAndExtractionOrNull = (jobId: string) => {
  return prisma.job.findUnique({
    where: { id: jobId },
    include: {
      document: true,
      extraction: true,
    },
  });
};

export const jobRepository = {
  createJob,
  getJobById,
  getJobByIdOrNull,
  updateJobStatus,
  claimNextQueuedJob,
  touchJobHeartbeat,
  markJobComplete,
  requeueJob,
  markJobFailed,
  listJobsBySession,
  listStaleProcessingJobs,
  getJobWithDocumentAndExtraction,
  getJobWithDocumentAndExtractionOrNull,
};

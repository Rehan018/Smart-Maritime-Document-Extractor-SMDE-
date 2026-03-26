-- CreateEnum
CREATE TYPE "DocumentProcessingStatus" AS ENUM ('PENDING', 'PROCESSING', 'COMPLETE', 'FAILED');

-- CreateEnum
CREATE TYPE "JobStatus" AS ENUM ('QUEUED', 'PROCESSING', 'COMPLETE', 'FAILED');

-- CreateEnum
CREATE TYPE "ExtractionStatus" AS ENUM ('SUCCESS', 'FAILED');

-- CreateEnum
CREATE TYPE "ValidationStatus" AS ENUM ('SUCCESS', 'FAILED');

-- CreateEnum
CREATE TYPE "ConfidenceLevel" AS ENUM ('LOW', 'MEDIUM', 'HIGH');

-- CreateEnum
CREATE TYPE "OfficerCategory" AS ENUM ('DECK', 'ENGINE', 'BOTH', 'OTHER', 'UNKNOWN');

-- CreateEnum
CREATE TYPE "SeverityLevel" AS ENUM ('LOW', 'MEDIUM', 'HIGH', 'CRITICAL');

-- CreateEnum
CREATE TYPE "ValidationDecision" AS ENUM ('APPROVED', 'CONDITIONAL', 'REJECTED');

-- CreateTable
CREATE TABLE "documents" (
    "id" TEXT NOT NULL,
    "sessionId" TEXT NOT NULL,
    "originalFileName" TEXT NOT NULL,
    "mimeType" TEXT NOT NULL,
    "fileSizeBytes" INTEGER NOT NULL,
    "sha256Hash" TEXT NOT NULL,
    "storageKey" TEXT,
    "processingStatus" "DocumentProcessingStatus" NOT NULL DEFAULT 'PENDING',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "documents_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "jobs" (
    "id" TEXT NOT NULL,
    "sessionId" TEXT NOT NULL,
    "documentId" TEXT NOT NULL,
    "status" "JobStatus" NOT NULL DEFAULT 'QUEUED',
    "retryable" BOOLEAN NOT NULL DEFAULT false,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "errorCode" TEXT,
    "errorMessage" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "startedAt" TIMESTAMP(3),
    "completedAt" TIMESTAMP(3),

    CONSTRAINT "jobs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "extractions" (
    "id" TEXT NOT NULL,
    "sessionId" TEXT NOT NULL,
    "documentId" TEXT NOT NULL,
    "jobId" TEXT,
    "attemptNumber" INTEGER NOT NULL DEFAULT 1,
    "status" "ExtractionStatus" NOT NULL,
    "confidence" "ConfidenceLevel",
    "documentType" TEXT,
    "officerCategory" "OfficerCategory",
    "highestSeverity" "SeverityLevel",
    "holderName" TEXT,
    "nationality" TEXT,
    "documentNumber" TEXT,
    "issueDate" TIMESTAMP(3),
    "expiryDate" TIMESTAMP(3),
    "summary" TEXT,
    "extractedDataJson" JSONB,
    "rawLlmResponse" TEXT,
    "provider" TEXT,
    "model" TEXT,
    "promptVersion" TEXT,
    "errorCode" TEXT,
    "errorMessage" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "extractions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "validations" (
    "id" TEXT NOT NULL,
    "sessionId" TEXT NOT NULL,
    "status" "ValidationStatus" NOT NULL,
    "overallDecision" "ValidationDecision",
    "overallSeverity" "SeverityLevel",
    "summary" TEXT,
    "resultJson" JSONB,
    "rawLlmResponse" TEXT,
    "provider" TEXT,
    "model" TEXT,
    "errorCode" TEXT,
    "errorMessage" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "validations_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "documents_sessionId_createdAt_idx" ON "documents"("sessionId", "createdAt");

-- CreateIndex
CREATE INDEX "documents_sessionId_processingStatus_idx" ON "documents"("sessionId", "processingStatus");

-- CreateIndex
CREATE UNIQUE INDEX "documents_sessionId_sha256Hash_key" ON "documents"("sessionId", "sha256Hash");

-- CreateIndex
CREATE INDEX "jobs_status_createdAt_idx" ON "jobs"("status", "createdAt");

-- CreateIndex
CREATE INDEX "jobs_sessionId_createdAt_idx" ON "jobs"("sessionId", "createdAt");

-- CreateIndex
CREATE INDEX "jobs_documentId_createdAt_idx" ON "jobs"("documentId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "extractions_jobId_key" ON "extractions"("jobId");

-- CreateIndex
CREATE INDEX "extractions_sessionId_createdAt_idx" ON "extractions"("sessionId", "createdAt");

-- CreateIndex
CREATE INDEX "extractions_documentId_createdAt_idx" ON "extractions"("documentId", "createdAt");

-- CreateIndex
CREATE INDEX "extractions_expiryDate_idx" ON "extractions"("expiryDate");

-- CreateIndex
CREATE INDEX "extractions_documentType_idx" ON "extractions"("documentType");

-- CreateIndex
CREATE INDEX "extractions_highestSeverity_idx" ON "extractions"("highestSeverity");

-- CreateIndex
CREATE UNIQUE INDEX "extractions_documentId_attemptNumber_key" ON "extractions"("documentId", "attemptNumber");

-- CreateIndex
CREATE INDEX "validations_sessionId_createdAt_idx" ON "validations"("sessionId", "createdAt");

-- CreateIndex
CREATE INDEX "validations_overallDecision_idx" ON "validations"("overallDecision");

-- CreateIndex
CREATE INDEX "validations_overallSeverity_idx" ON "validations"("overallSeverity");

-- AddForeignKey
ALTER TABLE "documents" ADD CONSTRAINT "documents_sessionId_fkey" FOREIGN KEY ("sessionId") REFERENCES "sessions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "jobs" ADD CONSTRAINT "jobs_sessionId_fkey" FOREIGN KEY ("sessionId") REFERENCES "sessions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "jobs" ADD CONSTRAINT "jobs_documentId_fkey" FOREIGN KEY ("documentId") REFERENCES "documents"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "extractions" ADD CONSTRAINT "extractions_sessionId_fkey" FOREIGN KEY ("sessionId") REFERENCES "sessions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "extractions" ADD CONSTRAINT "extractions_documentId_fkey" FOREIGN KEY ("documentId") REFERENCES "documents"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "extractions" ADD CONSTRAINT "extractions_jobId_fkey" FOREIGN KEY ("jobId") REFERENCES "jobs"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "validations" ADD CONSTRAINT "validations_sessionId_fkey" FOREIGN KEY ("sessionId") REFERENCES "sessions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

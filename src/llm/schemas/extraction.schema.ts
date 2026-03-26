import { z } from 'zod';

const confidenceLevelSchema = z.enum(['LOW', 'MEDIUM', 'HIGH']).catch('LOW');
const officerCategorySchema = z.enum(['DECK', 'ENGINE', 'BOTH', 'OTHER', 'UNKNOWN']).catch('UNKNOWN');
const severityLevelSchema = z.enum(['LOW', 'MEDIUM', 'HIGH', 'CRITICAL']).nullable().catch(null);

const extractionSchema = z.object({
  documentType: z.string().min(1).catch('OTHER'),
  officerCategory: z
    .string()
    .transform((val) => val.toUpperCase())
    .pipe(officerCategorySchema)
    .catch('UNKNOWN'),
  confidence: z
    .string()
    .transform((val) => val.toUpperCase())
    .pipe(confidenceLevelSchema)
    .catch('LOW'),
  summary: z.string().nullable().catch(null),
  holderName: z.string().nullable().catch(null),
  nationality: z.string().nullable().catch(null),
  documentNumber: z.string().nullable().catch(null),
  issueDate: z.string().nullable().catch(null),
  expiryDate: z.string().nullable().catch(null),
  highestSeverity: z
    .string()
    .transform((val) => val.toUpperCase())
    .pipe(severityLevelSchema)
    .nullable()
    .catch(null),
  extractedData: z.record(z.unknown()).catch({}),
});

export type ParsedExtractionResult = z.infer<typeof extractionSchema>;

export const validateExtractionShape = (
  parsed: Record<string, unknown>
): ParsedExtractionResult | null => {
  const result = extractionSchema.safeParse(parsed);
  return result.success ? result.data : null;
};

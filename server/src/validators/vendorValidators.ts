import { z } from 'zod';
import { SERVICE_TYPES, SLOT_TIME } from '../lib/inventoryPolicy';

export const ALLOWED_VENDOR_CATEGORIES = [
  'HOTEL',
  'HOMESTAY',
  'CAB',
  'GUIDE',
  'ACTIVITY',
  'RESTAURANT',
] as const;

export type VendorCategoryValue = (typeof ALLOWED_VENDOR_CATEGORIES)[number];

// Numeric form fields may arrive as strings. Blank fields, booleans and
// arrays must never be coerced to a capacity or rate of zero.
const inventoryNumber = z.union([
  z.number(),
  z.string().trim().regex(/^-?\d+(?:\.\d+)?$/).transform(Number),
]);

export const supplyAllotmentSchema = z.object({
  entityType: z.string().trim().toUpperCase().pipe(z.enum(SERVICE_TYPES)),
  itemId: z.string().trim().min(1).max(120),
  roomCategory: z.string().trim().max(120).regex(/[a-z0-9]/i).nullish(),
  startDate: z.string().trim().min(1),
  endDate: z.string().trim().min(1).optional(),
  totalUnits: inventoryNumber,
  netRate: inventoryNumber.nullish(),
  retailRate: inventoryNumber.nullish(),
  buyerRates: z.record(z.string().regex(/^[a-zA-Z0-9_-]{1,120}$/),inventoryNumber)
    .refine(r=>Object.keys(r).length<=100).nullish(),
  slotStart: z.string().regex(SLOT_TIME).nullish(),
  slotEnd: z.string().regex(SLOT_TIME).nullish(),
  minOccupancy: z.number().int().positive().nullish(),
  maxOccupancy: z.number().int().positive().nullish(),
  isBlocked: z.boolean().optional(),
}).refine(p=>(p.slotStart===undefined && p.slotEnd===undefined) ||
  (p.slotStart===null && p.slotEnd===null) ||
  (typeof p.slotStart==='string' && typeof p.slotEnd==='string' && p.slotEnd>p.slotStart),
  {message:'Supply both slot times in ascending order, or clear both.'})
  .refine(p=>!p.minOccupancy || !p.maxOccupancy || p.minOccupancy<=p.maxOccupancy,
    {message:'Minimum occupancy exceeds maximum.'});

const nonEmptyTrimmed = (label: string, min = 2, max = 160) =>
  z
    .string({ message: `${label} is required.` })
    .trim()
    .min(min, `${label} must be at least ${min} characters.`)
    .max(max, `${label} cannot exceed ${max} characters.`);

const phoneSchema = z
  .string({ message: 'Phone number is required.' })
  .trim()
  .refine((val) => val.replace(/\D/g, '').length >= 7 && val.replace(/\D/g, '').length <= 15, {
    message: 'Enter a valid phone number with at least 7 digits.',
  });

const emailSchema = z
  .string({ message: 'Email address is required.' })
  .trim()
  .toLowerCase()
  .email('Enter a valid email address.');

const categorySchema = z.preprocess(
  (val) => (typeof val === 'string' ? val.trim().toUpperCase() : val),
  z.enum(ALLOWED_VENDOR_CATEGORIES, {
    message:
      'Business category must be one of HOTEL, HOMESTAY, CAB, GUIDE, ACTIVITY, or RESTAURANT.',
  })
);

const optionalBasePriceSchema = z.preprocess((val) => {
  if (val === '' || val === null || val === undefined) return undefined;
  const num = typeof val === 'number' ? val : Number(String(val).trim());
  return Number.isNaN(num) ? NaN : num;
}, z.number({ message: 'Starting rate must be a valid number.' }).min(0, 'Starting rate cannot be negative.').max(10_000_000).optional());

const optionalSeatingSchema = z.preprocess((val) => {
  if (val === '' || val === null || val === undefined) return undefined;
  const num = typeof val === 'number' ? val : Number(String(val).trim());
  return Number.isNaN(num) ? NaN : Math.trunc(num);
}, z.number().int().min(1, 'Seating capacity must be at least 1.').max(500).optional());

const optionalUnitCountSchema = z.preprocess((val) => {
  if (val === '' || val === null || val === undefined) return undefined;
  const num = typeof val === 'number' ? val : Number(String(val).trim());
  return Number.isNaN(num) ? NaN : Math.trunc(num);
}, z.number().int().min(1, 'Number of rooms or units must be at least 1.').max(2000).optional());

export interface NormalizedCategoryDetails {
  accommodationType?: string;
  unitCount?: number;
  vehicleType?: string;
  seatingCapacity?: number;
  serviceOffered?: string;
  languages?: string;
  sessionDuration?: string;
}

function validateCategoryDetails(
  category: VendorCategoryValue,
  rawDetails: unknown,
  ctx: z.RefinementCtx,
  requireDetails: boolean
): NormalizedCategoryDetails | undefined {
  if (rawDetails === undefined || rawDetails === null) {
    if (requireDetails) {
      ctx.addIssue({
        code: 'custom',
        path: ['categoryDetails'],
        message: 'Category-specific business details are required.',
      });
    }
    return undefined;
  }

  let parsedObj: Record<string, any> = {};
  if (typeof rawDetails === 'string') {
    try {
      const json = JSON.parse(rawDetails);
      if (json && typeof json === 'object' && !Array.isArray(json)) {
        parsedObj = json;
      } else {
        ctx.addIssue({
          code: 'custom',
          path: ['categoryDetails'],
          message: 'Invalid category details format.',
        });
        return undefined;
      }
    } catch {
      ctx.addIssue({
        code: 'custom',
        path: ['categoryDetails'],
        message: 'Invalid category details JSON.',
      });
      return undefined;
    }
  } else if (typeof rawDetails === 'object' && !Array.isArray(rawDetails)) {
    parsedObj = rawDetails as Record<string, any>;
  } else {
    ctx.addIssue({
      code: 'custom',
      path: ['categoryDetails'],
      message: 'Invalid category details format.',
    });
    return undefined;
  }

  const normalized: NormalizedCategoryDetails = {};

  if (category === 'HOTEL' || category === 'HOMESTAY') {
    const accType = String(parsedObj.accommodationType || '').trim();
    if (!accType || accType.length < 2) {
      ctx.addIssue({
        code: 'custom',
        path: ['categoryDetails', 'accommodationType'],
        message: 'Accommodation type is required for hotel and homestay partners.',
      });
    } else {
      normalized.accommodationType = accType.slice(0, 120);
    }
    const unitRes = optionalUnitCountSchema.safeParse(parsedObj.unitCount);
    if (!unitRes.success) {
      ctx.addIssue({
        code: 'custom',
        path: ['categoryDetails', 'unitCount'],
        message: unitRes.error.issues[0]?.message || 'Enter a valid unit count.',
      });
    } else if (unitRes.data !== undefined) {
      normalized.unitCount = unitRes.data;
    }
    return normalized;
  }

  if (category === 'CAB') {
    const vehicleType = String(parsedObj.vehicleType || '').trim();
    if (!vehicleType || vehicleType.length < 2) {
      ctx.addIssue({
        code: 'custom',
        path: ['categoryDetails', 'vehicleType'],
        message: 'Vehicle type is required for chauffeur and taxi partners.',
      });
    } else {
      normalized.vehicleType = vehicleType.slice(0, 120);
    }
    const seatRes = optionalSeatingSchema.safeParse(parsedObj.seatingCapacity);
    if (!seatRes.success || seatRes.data === undefined) {
      ctx.addIssue({
        code: 'custom',
        path: ['categoryDetails', 'seatingCapacity'],
        message:
          seatRes.success
            ? 'Seating capacity is required for chauffeur and taxi partners.'
            : seatRes.error.issues[0]?.message || 'Enter a valid seating capacity.',
      });
    } else {
      normalized.seatingCapacity = seatRes.data;
    }
    return normalized;
  }

  // GUIDE, ACTIVITY, RESTAURANT
  const serviceOffered = String(parsedObj.serviceOffered || '').trim();
  if (!serviceOffered || serviceOffered.length < 2) {
    ctx.addIssue({
      code: 'custom',
      path: ['categoryDetails', 'serviceOffered'],
      message: 'Please specify the primary service offered.',
    });
  } else {
    normalized.serviceOffered = serviceOffered.slice(0, 140);
  }

  if (category === 'GUIDE' && typeof parsedObj.languages === 'string' && parsedObj.languages.trim()) {
    normalized.languages = parsedObj.languages.trim().slice(0, 140);
  }
  if (category === 'ACTIVITY' && typeof parsedObj.sessionDuration === 'string' && parsedObj.sessionDuration.trim()) {
    normalized.sessionDuration = parsedObj.sessionDuration.trim().slice(0, 80);
  }
  if (category === 'RESTAURANT' && parsedObj.seatingCapacity !== undefined && parsedObj.seatingCapacity !== '') {
    const seatRes = optionalSeatingSchema.safeParse(parsedObj.seatingCapacity);
    if (!seatRes.success) {
      ctx.addIssue({
        code: 'custom',
        path: ['categoryDetails', 'seatingCapacity'],
        message: seatRes.error.issues[0]?.message || 'Enter a valid dining capacity.',
      });
    } else if (seatRes.data !== undefined) {
      normalized.seatingCapacity = seatRes.data;
    }
  }

  return normalized;
}

const optionalTrimmedString = (max = 200) =>
  z.preprocess(
    (val) => (typeof val === 'string' ? val.trim() || undefined : undefined),
    z.string().max(max).optional()
  );

export const onboardVendorSchema = z
  .object({
    companyName: nonEmptyTrimmed('Business name'),
    type: categorySchema,
    contactPerson: nonEmptyTrimmed('Contact person'),
    phone: phoneSchema,
    email: emailSchema,
    password: z
      .string({ message: 'Password is required.' })
      .min(6, 'Password must be at least 6 characters.')
      .max(128, 'Password is too long.'),
    location: nonEmptyTrimmed('Primary valley or location', 2, 100),
    basePrice: optionalBasePriceSchema,
    gstin: optionalTrimmedString(64),
    payoutUpi: optionalTrimmedString(160),
    payoutUpiOrBank: optionalTrimmedString(160),
    description: optionalTrimmedString(1200),
    categoryDetails: z.unknown(),
  })
  .superRefine((data, ctx) => {
    const parsedDetails = validateCategoryDetails(data.type, data.categoryDetails, ctx, true);
    if (parsedDetails) {
      (data as any).normalizedCategoryDetails = parsedDetails;
    }
  });

export const registerVendorSchema = z
  .object({
    companyName: nonEmptyTrimmed('Business name'),
    type: categorySchema,
    contactPerson: z.preprocess(
      (val) => (typeof val === 'string' ? val.trim() || undefined : undefined),
      z.string().min(2).max(160).optional()
    ),
    phone: phoneSchema,
    email: z.preprocess(
      (val) => (typeof val === 'string' ? val.trim().toLowerCase() || undefined : undefined),
      z.string().email('Enter a valid email address.').optional()
    ),
    location: z.preprocess(
      (val) => (typeof val === 'string' ? val.trim() || 'Srinagar' : 'Srinagar'),
      z.string().min(2).max(100)
    ),
    basePrice: optionalBasePriceSchema,
    gstin: optionalTrimmedString(64),
    payoutUpi: optionalTrimmedString(160),
    payoutUpiOrBank: optionalTrimmedString(160),
    description: optionalTrimmedString(1200),
    categoryDetails: z.unknown().optional(),
    resubmit: z.boolean().optional(),
  })
  .superRefine((data, ctx) => {
    if (data.categoryDetails !== undefined) {
      const parsedDetails = validateCategoryDetails(data.type, data.categoryDetails, ctx, true);
      if (parsedDetails) {
        (data as any).normalizedCategoryDetails = parsedDetails;
      }
    }
  });

export const updateVendorApplicationSchema = z
  .object({
    companyName: nonEmptyTrimmed('Business name'),
    type: categorySchema,
    contactPerson: nonEmptyTrimmed('Contact person'),
    phone: phoneSchema,
    location: nonEmptyTrimmed('Primary valley or location', 2, 100),
    basePrice: optionalBasePriceSchema,
    gstin: optionalTrimmedString(64),
    payoutUpi: optionalTrimmedString(160),
    payoutUpiOrBank: optionalTrimmedString(160),
    description: optionalTrimmedString(1200),
    categoryDetails: z.unknown(),
  })
  .superRefine((data, ctx) => {
    const parsedDetails = validateCategoryDetails(data.type, data.categoryDetails, ctx, true);
    if (parsedDetails) {
      (data as any).normalizedCategoryDetails = parsedDetails;
    }
  });

export function formatZodError(error: z.ZodError): { error: string; fieldErrors: Record<string, string> } {
  const fieldErrors: Record<string, string> = {};
  for (const issue of error.issues) {
    const key = issue.path.join('.') || 'form';
    if (!fieldErrors[key]) {
      fieldErrors[key] = issue.message;
    }
  }
  return {
    error: error.issues[0]?.message || 'Invalid submission fields.',
    fieldErrors,
  };
}

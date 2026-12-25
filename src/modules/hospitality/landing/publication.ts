import { z } from 'zod';

// Optional editorial fields in the existing site-content document. A public
// operator profile or a guest review alone does not grant marketing consent.
const terms = z.object({
  approvedForPublication: z.literal(true),
  percent: z.number().min(0).max(100),
  termsUrl: z.string().url().startsWith('https://'),
  validUntil: z.string().datetime({ offset: true }),
});
const testimonial = z.object({
  approvedForPublication: z.literal(true),
  verifiedHotelier: z.literal(true),
  name: z.string().trim().min(1).max(90),
  property: z.string().trim().min(1).max(140),
  quote: z.string().trim().min(1).max(500),
});
const publication = z.object({
  commission: terms.nullable().catch(null),
  approvedLogoOrganizationIds: z.array(z.string().min(1)).catch([]),
  testimonials: z.array(testimonial).catch([]),
});

export function readPublication(content: unknown) {
  const { commission, approvedLogoOrganizationIds, testimonials } = publication.parse(
    content && typeof content === 'object' && !Array.isArray(content) ? content : {}
  );
  return {
    commission: commission && Date.parse(commission.validUntil) > Date.now() ? commission : null,
    approvedLogoOrganizationIds,
    testimonials,
  };
}

export type PartnerPublication = ReturnType<typeof readPublication>;

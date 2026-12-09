import { describe, it, expect } from 'vitest';
import {
  PARTNER_CATEGORIES,
  getCategoryMeta,
  getApplicationStatusMeta,
  validateApplicationStep1,
  validateApplicationStep2,
  buildVendorSubmissionPayload,
  createInitialApplicationDraft,
} from '@/modules/vendor/constants/partnerCategories';

describe('Partner Hub categories, validation, and status guidance', () => {
  it('exposes exactly six plainly named categories mapped to existing backend values', () => {
    expect(PARTNER_CATEGORIES.map((c) => [c.label, c.id])).toEqual([
      ['Hotels & resorts', 'HOTEL'],
      ['Homestays & houseboats', 'HOMESTAY'],
      ['Chauffeurs & taxis', 'CAB'],
      ['Guides & tour operators', 'GUIDE'],
      ['Activities & shikara rides', 'ACTIVITY'],
      ['Wazwan & dining', 'RESTAURANT'],
    ]);
  });

  it('requires explicit category selection before leaving step 1', () => {
    const draft = createInitialApplicationDraft();
    expect(draft.category).toBe('');
    expect(validateApplicationStep1(draft)).toBeTruthy();

    for (const cat of PARTNER_CATEGORIES) {
      const updated = { ...draft, category: cat.id };
      expect(validateApplicationStep1(updated)).toBeNull();
      expect(getCategoryMeta(cat.id)?.label).toBe(cat.label);
    }
  });

  it('validates shared details once and checks conditional fields per category', () => {
    const base = {
      ...createInitialApplicationDraft(),
      category: 'CAB' as const,
      companyName: 'Chinar Mountain Cabs',
      contactPerson: 'Bilal Dar',
      phone: '+91 94190 12345',
      email: 'bilal@cabs.test',
      password: 'Password123!',
      location: 'Srinagar',
    };

    // Missing vehicleType & seatingCapacity for CAB
    const cabErrors = validateApplicationStep2(base, { isAuthenticated: false });
    expect(cabErrors.vehicleType).toBeTruthy();
    expect(cabErrors.seatingCapacity).toBeTruthy();

    // Valid CAB payload
    const validCab = { ...base, vehicleType: 'Toyota Innova Crysta', seatingCapacity: '6' };
    expect(validateApplicationStep2(validCab, { isAuthenticated: false })).toEqual({});
    const payload = buildVendorSubmissionPayload(validCab, { isAuthenticated: false });
    expect(payload.type).toBe('CAB');
    expect(payload.categoryDetails).toEqual({
      vehicleType: 'Toyota Innova Crysta',
      seatingCapacity: 6,
    });

    // Missing accommodationType for HOMESTAY
    const homestayErrs = validateApplicationStep2(
      { ...base, category: 'HOMESTAY' },
      { isAuthenticated: true }
    );
    expect(homestayErrs.accommodationType).toBeTruthy();
    expect(homestayErrs.password).toBeUndefined();

    // Missing serviceOffered for GUIDE / ACTIVITY / RESTAURANT
    for (const svcCat of ['GUIDE', 'ACTIVITY', 'RESTAURANT'] as const) {
      const errs = validateApplicationStep2(
        { ...base, category: svcCat },
        { isAuthenticated: true }
      );
      expect(errs.serviceOffered).toBeTruthy();
    }
  });

  it('maps real backend application statuses accurately for next-step guidance', () => {
    expect(getApplicationStatusMeta('PENDING').label).toMatch(/Pending/i);
    expect(getApplicationStatusMeta('PENDING').canResubmit).toBe(false);
    expect(getApplicationStatusMeta('UNDER_REVIEW').nextStep).toBeTruthy();
    expect(getApplicationStatusMeta('VERIFIED').canOpenPortal).toBe(true);
    expect(getApplicationStatusMeta('REJECTED', 'Upload clear permit').canResubmit).toBe(true);
    expect(getApplicationStatusMeta('REJECTED', 'Upload clear permit').nextStep).toContain('resubmit');
  });
});

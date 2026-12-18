import { useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  BedDouble,
  Car,
  Check,
  CheckCircle2,
  Compass,
  Home,
  Loader2,
  Sparkles,
  UtensilsCrossed,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  ACCOMMODATION_TYPE_OPTIONS,
  KASHMIR_LOCATIONS,
  PARTNER_CATEGORIES,
  PartnerApplicationDraft,
  SERVICE_OFFERED_OPTIONS,
  VEHICLE_TYPE_OPTIONS,
  VendorCategoryId,
  buildVendorSubmissionPayload,
  getCategoryMeta,
  validateApplicationStep1,
  validateApplicationStep2,
} from '../constants/partnerCategories';

const CATEGORY_ICONS: Record<VendorCategoryId, typeof BedDouble> = {
  HOTEL: BedDouble,
  HOMESTAY: Home,
  CAB: Car,
  GUIDE: Compass,
  ACTIVITY: Sparkles,
  RESTAURANT: UtensilsCrossed,
};

const LABEL_CLASS = 'block text-sm font-semibold text-[#111439] dark:text-slate-200';
const INPUT_CLASS =
  'min-h-[44px] rounded-xl border-slate-300 bg-white text-base text-[#111439] placeholder:text-slate-400 focus-visible:border-amber-500 focus-visible:ring-amber-500 dark:border-white/15 dark:bg-[#080c11] dark:text-white dark:placeholder:text-slate-500 sm:text-sm';
const SELECT_TRIGGER_CLASS =
  'min-h-[44px] rounded-xl border-slate-300 bg-white text-base text-[#111439] focus:ring-amber-500 dark:border-white/15 dark:bg-[#080c11] dark:text-white sm:text-sm';
const SELECT_CONTENT_CLASS =
  'border-slate-200 bg-white text-[#111439] dark:border-white/15 dark:bg-[#0c1218] dark:text-white';
const SELECT_ITEM_CLASS =
  'text-[#111439] focus:bg-[#C68B3C]/15 focus:text-[var(--dds-ink-primary)] dark:focus:text-amber-300';
const ERROR_TEXT_CLASS = 'text-xs font-medium text-rose-700 dark:text-rose-400';

interface PartnerApplicationWizardProps {
  draft: PartnerApplicationDraft;
  onChangeDraft: (updater: (prev: PartnerApplicationDraft) => PartnerApplicationDraft) => void;
  isAuthenticated: boolean;
  userEmail?: string | null;
  mode: 'onboard' | 'resubmit';
  onSubmitApplication: (
    payload: ReturnType<typeof buildVendorSubmissionPayload>
  ) => Promise<{
    success: boolean;
    conflictCode?: string;
    error?: string;
    fieldErrors?: Record<string, string>;
  }>;
  onBackToSignIn: () => void;
  onConflictSignIn: (email: string) => void;
}

export function PartnerApplicationWizard({
  draft,
  onChangeDraft,
  isAuthenticated,
  userEmail,
  mode,
  onSubmitApplication,
  onBackToSignIn,
  onConflictSignIn,
}: PartnerApplicationWizardProps) {
  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [stepError, setStepError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [submitConflictCode, setSubmitConflictCode] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const selectedMeta = getCategoryMeta(draft.category);
  const effectiveEmail = isAuthenticated && userEmail ? userEmail : draft.email;

  const updateField = <K extends keyof PartnerApplicationDraft>(
    key: K,
    value: PartnerApplicationDraft[K]
  ) => {
    onChangeDraft((prev) => ({ ...prev, [key]: value }));
    setFieldErrors((prev) => {
      if (!prev[key]) return prev;
      const next = { ...prev };
      delete next[key];
      return next;
    });
    if (stepError) setStepError(null);
    if (submitConflictCode) setSubmitConflictCode(null);
  };

  const handleSelectCategory = (categoryId: VendorCategoryId) => {
    onChangeDraft((prev) => ({
      ...prev,
      category: categoryId,
    }));
    setStepError(null);
  };

  const handleAdvanceFromStep1 = () => {
    const err = validateApplicationStep1(draft);
    if (err) {
      setStepError(err);
      return;
    }
    setStepError(null);
    setStep(2);
  };

  const handleAdvanceFromStep2 = () => {
    const candidateDraft = {
      ...draft,
      email: effectiveEmail,
    };
    const errs = validateApplicationStep2(candidateDraft, {
      isAuthenticated,
      isResubmit: mode === 'resubmit',
    });
    if (Object.keys(errs).length > 0) {
      setFieldErrors(errs);
      setStepError('Check the highlighted fields below before reviewing.');
      return;
    }
    setFieldErrors({});
    setStepError(null);
    setStep(3);
  };

  const handleSubmit = async () => {
    if (isSubmitting) return;
    const catErr = validateApplicationStep1(draft);
    if (catErr) {
      setStep(1);
      setStepError(catErr);
      return;
    }
    const errs = validateApplicationStep2(
      { ...draft, email: effectiveEmail },
      { isAuthenticated, isResubmit: mode === 'resubmit' }
    );
    if (Object.keys(errs).length > 0) {
      setStep(2);
      setFieldErrors(errs);
      setStepError('Check the highlighted fields before submitting.');
      return;
    }

    setStepError(null);
    setSubmitConflictCode(null);
    setIsSubmitting(true);
    try {
      const payload = buildVendorSubmissionPayload(
        { ...draft, email: effectiveEmail },
        { isAuthenticated, resubmit: mode === 'resubmit' }
      );
      const result = await onSubmitApplication(payload);
      if (!result.success) {
        if (result.fieldErrors) {
          setFieldErrors(result.fieldErrors);
        }
        setSubmitConflictCode(result.conflictCode || null);
        setStepError(result.error || 'Could not submit your application. Please try again.');
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  const steps = [
    { num: 1 as const, label: 'Category' },
    { num: 2 as const, label: 'Business details' },
    { num: 3 as const, label: 'Review' },
  ];

  return (
    <section
      aria-labelledby="partner-apply-heading"
      className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm dark:border-white/10 dark:bg-[#0c1218] sm:p-8"
    >
      <div className="mb-6 border-b border-slate-200 pb-5 dark:border-white/10">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-xs font-semibold uppercase tracking-wider text-[var(--dds-accent-saffron-ink)]">
            {mode === 'resubmit' ? 'Update application' : 'Partner application'}
          </p>
          <button
            type="button"
            onClick={onBackToSignIn}
            className="inline-flex min-h-[36px] items-center gap-1 rounded-lg px-2 text-sm font-semibold text-[#111439] underline underline-offset-4 hover:bg-slate-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-500 dark:text-amber-300 dark:hover:bg-white/10"
          >
            <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{isAuthenticated ? 'Cancel' : 'Back to sign in'}</span>
          </button>
        </div>

        <h1
          id="partner-apply-heading"
          className="mt-1 font-display text-2xl font-bold tracking-tight text-[var(--dds-ink-primary)] sm:text-3xl"
        >
          {mode === 'resubmit' ? 'Update your partner application' : 'Become a Kashmir Curators partner'}
        </h1>

        {/* 3-Step Indicator */}
        <ol className="mt-5 grid grid-cols-3 gap-2" aria-label="Application progress">
          {steps.map((item) => {
            const isCurrent = step === item.num;
            const isCompleted = step > item.num;
            return (
              <li
                key={item.num}
                aria-current={isCurrent ? 'step' : undefined}
                className={`rounded-xl border px-3 py-2.5 text-left transition-colors ${
                  isCurrent
                    ? 'border-amber-500 bg-amber-50/70 dark:border-amber-400/70 dark:bg-[var(--dds-accent-saffron-soft)]'
                    : isCompleted
                      ? 'border-emerald-500/40 bg-emerald-50/60 dark:border-emerald-400/30 dark:bg-emerald-500/10'
                      : 'border-slate-200 bg-slate-50 dark:border-white/10 dark:bg-white/[0.02]'
                }`}
              >
                <div className="flex items-center gap-2">
                  <span
                    className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-xs font-bold ${
                      isCurrent
                        ? 'bg-[#C68B3C] text-[#090F0D]'
                        : isCompleted
                          ? 'bg-emerald-500 text-white'
                          : 'bg-slate-200 text-slate-700 dark:bg-white/10 dark:text-slate-300'
                    }`}
                  >
                    {isCompleted ? <Check className="h-3 w-3" aria-hidden="true" /> : item.num}
                  </span>
                  <span
                    className={`truncate text-xs font-semibold sm:text-sm ${
                      isCurrent ? 'text-[#111439] dark:text-amber-300' : 'text-slate-600 dark:text-slate-300'
                    }`}
                  >
                    {item.label}
                  </span>
                </div>
              </li>
            );
          })}
        </ol>
      </div>

      {stepError && (
        <div
          role="alert"
          className={`mb-5 rounded-xl border px-4 py-3 text-sm ${
            submitConflictCode
              ? 'border-amber-500/50 bg-amber-50 text-amber-950 dark:bg-[var(--dds-accent-saffron-soft)] dark:text-amber-200'
              : 'border-rose-300 bg-rose-50 text-rose-900 dark:border-rose-500/40 dark:bg-rose-500/10 dark:text-rose-200'
          }`}
        >
          <div className="flex items-start gap-2.5">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <div className="flex-1 space-y-2">
              <p>{stepError}</p>
              {submitConflictCode === 'ACCOUNT_EXISTS' && (
                <Button
                  type="button"
                  size="sm"
                  onClick={() => onConflictSignIn(effectiveEmail)}
                  className="min-h-[38px] rounded-lg bg-amber-500 px-3 text-xs font-bold text-slate-950 hover:bg-amber-400"
                >
                  Sign in with {effectiveEmail}
                </Button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* STEP 1: BUSINESS CATEGORY */}
      {step === 1 && (
        <div className="space-y-6">
          <div>
            <h2 id="category-step-heading" className="font-display text-lg font-bold text-[var(--dds-ink-primary)]">
              Step 1: Choose your business category
            </h2>
            <p className="mt-1 text-sm text-slate-600 dark:text-slate-300">
              Pick the option that best matches what you operate in Kashmir.
            </p>
          </div>

          <div
            role="radiogroup"
            aria-labelledby="category-step-heading"
            className="grid grid-cols-1 gap-3 sm:grid-cols-2"
          >
            {PARTNER_CATEGORIES.map((cat) => {
              const Icon = CATEGORY_ICONS[cat.id];
              const isSelected = draft.category === cat.id;
              return (
                <button
                  key={cat.id}
                  type="button"
                  role="radio"
                  aria-checked={isSelected}
                  onClick={() => handleSelectCategory(cat.id)}
                  className={`flex min-h-[82px] w-full items-start gap-3.5 rounded-xl border p-4 text-left transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-500 ${
                    isSelected
                      ? 'border-2 border-amber-500 bg-amber-50/70 shadow-sm dark:border-amber-400 dark:bg-[var(--dds-accent-saffron-soft)]'
                      : 'border-slate-200 bg-white hover:border-slate-300 hover:bg-slate-50 dark:border-white/10 dark:bg-white/[0.02] dark:hover:border-white/25 dark:hover:bg-white/[0.05]'
                  }`}
                >
                  <div
                    className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border ${
                      isSelected
                        ? 'border-amber-500 bg-[#C68B3C] text-[#090F0D]'
                        : 'border-slate-200 bg-slate-50 text-[#111439] dark:border-white/10 dark:bg-white/[0.04] dark:text-[#E4B169]'
                    }`}
                  >
                    <Icon className="h-5 w-5" aria-hidden="true" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-[var(--dds-ink-primary)]">{cat.label}</span>
                      {isSelected && (
                        <span className="h-2.5 w-2.5 shrink-0 rounded-full bg-amber-500" aria-hidden="true" />
                      )}
                    </div>
                    <p className="mt-1 text-xs leading-relaxed text-slate-600 dark:text-slate-300">{cat.summary}</p>
                  </div>
                </button>
              );
            })}
          </div>

          <div className="flex justify-end pt-2">
            <Button
              type="button"
              onClick={handleAdvanceFromStep1}
              className="min-h-[48px] w-full rounded-xl bg-amber-500 px-6 text-sm font-bold text-slate-950 hover:bg-amber-400 sm:w-auto"
            >
              <span>Continue to details</span>
              <ArrowRight className="ml-2 h-4 w-4" aria-hidden="true" />
            </Button>
          </div>
        </div>
      )}

      {/* STEP 2: SHARED & CATEGORY-SPECIFIC DETAILS */}
      {step === 2 && selectedMeta && (
        <div className="space-y-6">
          <div>
            <h2 className="font-display text-lg font-bold text-[var(--dds-ink-primary)]">
              Step 2: Business &amp; contact details
            </h2>
            <p className="mt-1 text-sm text-slate-600 dark:text-slate-300">
              Category selected:{' '}
              <span className="font-semibold text-amber-700 dark:text-amber-300">{selectedMeta.label}</span>
            </p>
          </div>

          {/* Shared Business & Contact Fields */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <label htmlFor="partner-company-name" className={LABEL_CLASS}>
                Business name <span className="text-rose-600 dark:text-rose-400">*</span>
              </label>
              <Input
                id="partner-company-name"
                required
                placeholder="e.g. Chinar Cedar Cottages"
                value={draft.companyName}
                onChange={(e) => updateField('companyName', e.target.value)}
                aria-invalid={Boolean(fieldErrors.companyName)}
                className={INPUT_CLASS}
              />
              {fieldErrors.companyName && (
                <p className={ERROR_TEXT_CLASS}>{fieldErrors.companyName}</p>
              )}
            </div>

            <div className="space-y-1.5">
              <label htmlFor="partner-contact-person" className={LABEL_CLASS}>
                Contact person <span className="text-rose-600 dark:text-rose-400">*</span>
              </label>
              <Input
                id="partner-contact-person"
                required
                placeholder="e.g. Tariq Ahmad Mir"
                value={draft.contactPerson}
                onChange={(e) => updateField('contactPerson', e.target.value)}
                aria-invalid={Boolean(fieldErrors.contactPerson)}
                className={INPUT_CLASS}
              />
              {fieldErrors.contactPerson && (
                <p className={ERROR_TEXT_CLASS}>{fieldErrors.contactPerson}</p>
              )}
            </div>

            <div className="space-y-1.5">
              <label htmlFor="partner-phone" className={LABEL_CLASS}>
                Phone or WhatsApp <span className="text-rose-600 dark:text-rose-400">*</span>
              </label>
              <Input
                id="partner-phone"
                type="tel"
                required
                placeholder="+91 94190 12345"
                value={draft.phone}
                onChange={(e) => updateField('phone', e.target.value)}
                aria-invalid={Boolean(fieldErrors.phone)}
                className={INPUT_CLASS}
              />
              {fieldErrors.phone && (
                <p className={ERROR_TEXT_CLASS}>{fieldErrors.phone}</p>
              )}
            </div>

            <div className="space-y-1.5">
              <label htmlFor="partner-email" className={LABEL_CLASS}>
                Business email <span className="text-rose-600 dark:text-rose-400">*</span>
              </label>
              <Input
                id="partner-email"
                type="email"
                required
                disabled={Boolean(isAuthenticated && userEmail)}
                placeholder="desk@yourbusiness.com"
                value={effectiveEmail}
                onChange={(e) => updateField('email', e.target.value)}
                aria-invalid={Boolean(fieldErrors.email)}
                className={`${INPUT_CLASS} disabled:bg-slate-100 disabled:opacity-90 dark:disabled:bg-white/[0.04]`}
              />
              {fieldErrors.email && (
                <p className={ERROR_TEXT_CLASS}>{fieldErrors.email}</p>
              )}
            </div>

            <div className="space-y-1.5">
              <label htmlFor="partner-location" className={LABEL_CLASS}>
                Primary valley or town <span className="text-rose-600 dark:text-rose-400">*</span>
              </label>
              <Select
                value={draft.location}
                onValueChange={(val) => updateField('location', val)}
              >
                <SelectTrigger id="partner-location" className={SELECT_TRIGGER_CLASS}>
                  <SelectValue placeholder="Select location" />
                </SelectTrigger>
                <SelectContent className={SELECT_CONTENT_CLASS}>
                  {KASHMIR_LOCATIONS.map((loc) => (
                    <SelectItem key={loc} value={loc} className={SELECT_ITEM_CLASS}>
                      {loc}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {fieldErrors.location && (
                <p className={ERROR_TEXT_CLASS}>{fieldErrors.location}</p>
              )}
            </div>

            {!isAuthenticated && (
              <div className="space-y-1.5">
                <label htmlFor="partner-password" className={LABEL_CLASS}>
                  Account password <span className="text-rose-600 dark:text-rose-400">*</span>
                </label>
                <Input
                  id="partner-password"
                  type="password"
                  required
                  minLength={6}
                  autoComplete="new-password"
                  placeholder="At least 6 characters"
                  value={draft.password}
                  onChange={(e) => updateField('password', e.target.value)}
                  aria-invalid={Boolean(fieldErrors.password)}
                  className={INPUT_CLASS}
                />
                {fieldErrors.password && (
                  <p className={ERROR_TEXT_CLASS}>{fieldErrors.password}</p>
                )}
              </div>
            )}
          </div>

          {/* Conditional Category-Specific Fields */}
          <div className="rounded-xl border border-[#C68B3C]/30 bg-amber-50/50 p-4 dark:bg-amber-500/[0.05] sm:p-5">
            <h3 className="font-display text-base font-bold text-[#111439] dark:text-amber-300">
              {selectedMeta.label} details
            </h3>
            <p className="mt-0.5 text-xs text-slate-600 dark:text-slate-300">
              Tailored information for our partner verification team.
            </p>

            {(draft.category === 'HOTEL' || draft.category === 'HOMESTAY') && (
              <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <label htmlFor="partner-accommodation-type" className={LABEL_CLASS}>
                    Accommodation type <span className="text-rose-600 dark:text-rose-400">*</span>
                  </label>
                  <Select
                    value={draft.accommodationType}
                    onValueChange={(val) => updateField('accommodationType', val)}
                  >
                    <SelectTrigger id="partner-accommodation-type" className={SELECT_TRIGGER_CLASS}>
                      <SelectValue placeholder="Choose accommodation type" />
                    </SelectTrigger>
                    <SelectContent className={SELECT_CONTENT_CLASS}>
                      {ACCOMMODATION_TYPE_OPTIONS[draft.category].map((opt) => (
                        <SelectItem key={opt} value={opt} className={SELECT_ITEM_CLASS}>
                          {opt}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  {fieldErrors.accommodationType && (
                    <p className={ERROR_TEXT_CLASS}>{fieldErrors.accommodationType}</p>
                  )}
                </div>

                <div className="space-y-1.5">
                  <label htmlFor="partner-unit-count" className={LABEL_CLASS}>
                    Number of rooms or rooms/berths (optional)
                  </label>
                  <Input
                    id="partner-unit-count"
                    type="number"
                    min={1}
                    max={2000}
                    placeholder="e.g. 12"
                    value={draft.unitCount}
                    onChange={(e) => updateField('unitCount', e.target.value)}
                    aria-invalid={Boolean(fieldErrors.unitCount)}
                    className={INPUT_CLASS}
                  />
                  {fieldErrors.unitCount && (
                    <p className={ERROR_TEXT_CLASS}>{fieldErrors.unitCount}</p>
                  )}
                </div>
              </div>
            )}

            {draft.category === 'CAB' && (
              <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <label htmlFor="partner-vehicle-type" className={LABEL_CLASS}>
                    Vehicle type <span className="text-rose-600 dark:text-rose-400">*</span>
                  </label>
                  <Select
                    value={draft.vehicleType}
                    onValueChange={(val) => updateField('vehicleType', val)}
                  >
                    <SelectTrigger id="partner-vehicle-type" className={SELECT_TRIGGER_CLASS}>
                      <SelectValue placeholder="Choose vehicle type" />
                    </SelectTrigger>
                    <SelectContent className={SELECT_CONTENT_CLASS}>
                      {VEHICLE_TYPE_OPTIONS.map((opt) => (
                        <SelectItem key={opt} value={opt} className={SELECT_ITEM_CLASS}>
                          {opt}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  {fieldErrors.vehicleType && (
                    <p className={ERROR_TEXT_CLASS}>{fieldErrors.vehicleType}</p>
                  )}
                </div>

                <div className="space-y-1.5">
                  <label htmlFor="partner-seating-capacity" className={LABEL_CLASS}>
                    Passenger seating capacity <span className="text-rose-600 dark:text-rose-400">*</span>
                  </label>
                  <Input
                    id="partner-seating-capacity"
                    type="number"
                    min={1}
                    max={60}
                    required
                    placeholder="e.g. 6"
                    value={draft.seatingCapacity}
                    onChange={(e) => updateField('seatingCapacity', e.target.value)}
                    aria-invalid={Boolean(fieldErrors.seatingCapacity)}
                    className={INPUT_CLASS}
                  />
                  {fieldErrors.seatingCapacity && (
                    <p className={ERROR_TEXT_CLASS}>{fieldErrors.seatingCapacity}</p>
                  )}
                </div>
              </div>
            )}

            {(draft.category === 'GUIDE' ||
              draft.category === 'ACTIVITY' ||
              draft.category === 'RESTAURANT') && (
              <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <label htmlFor="partner-service-offered" className={LABEL_CLASS}>
                    Service offered <span className="text-rose-600 dark:text-rose-400">*</span>
                  </label>
                  <Select
                    value={draft.serviceOffered}
                    onValueChange={(val) => updateField('serviceOffered', val)}
                  >
                    <SelectTrigger id="partner-service-offered" className={SELECT_TRIGGER_CLASS}>
                      <SelectValue placeholder="Select primary service" />
                    </SelectTrigger>
                    <SelectContent className={SELECT_CONTENT_CLASS}>
                      {SERVICE_OFFERED_OPTIONS[draft.category].map((opt) => (
                        <SelectItem key={opt} value={opt} className={SELECT_ITEM_CLASS}>
                          {opt}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  {fieldErrors.serviceOffered && (
                    <p className={ERROR_TEXT_CLASS}>{fieldErrors.serviceOffered}</p>
                  )}
                </div>

                {draft.category === 'GUIDE' && (
                  <div className="space-y-1.5">
                    <label htmlFor="partner-languages" className={LABEL_CLASS}>
                      Languages spoken (optional)
                    </label>
                    <Input
                      id="partner-languages"
                      placeholder="e.g. English, Kashmiri, Hindi"
                      value={draft.languages}
                      onChange={(e) => updateField('languages', e.target.value)}
                      className={INPUT_CLASS}
                    />
                  </div>
                )}

                {draft.category === 'ACTIVITY' && (
                  <div className="space-y-1.5">
                    <label htmlFor="partner-session-duration" className={LABEL_CLASS}>
                      Typical session duration (optional)
                    </label>
                    <Input
                      id="partner-session-duration"
                      placeholder="e.g. 2 hours"
                      value={draft.sessionDuration}
                      onChange={(e) => updateField('sessionDuration', e.target.value)}
                      className={INPUT_CLASS}
                    />
                  </div>
                )}

                {draft.category === 'RESTAURANT' && (
                  <div className="space-y-1.5">
                    <label htmlFor="partner-dining-capacity" className={LABEL_CLASS}>
                      Dining capacity (optional)
                    </label>
                    <Input
                      id="partner-dining-capacity"
                      type="number"
                      min={1}
                      max={500}
                      placeholder="e.g. 40"
                      value={draft.seatingCapacity}
                      onChange={(e) => updateField('seatingCapacity', e.target.value)}
                      className={INPUT_CLASS}
                    />
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Optional Rate & Verification Details */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <div className="space-y-1.5">
              <label htmlFor="partner-base-price" className={LABEL_CLASS}>
                {selectedMeta.priceHint}
              </label>
              <Input
                id="partner-base-price"
                type="number"
                min={0}
                placeholder="Optional"
                value={draft.basePrice}
                onChange={(e) => updateField('basePrice', e.target.value)}
                aria-invalid={Boolean(fieldErrors.basePrice)}
                className={INPUT_CLASS}
              />
              {fieldErrors.basePrice && (
                <p className={ERROR_TEXT_CLASS}>{fieldErrors.basePrice}</p>
              )}
            </div>

            <div className="space-y-1.5">
              <label htmlFor="partner-gstin" className={LABEL_CLASS}>
                GSTIN or license (optional)
              </label>
              <Input
                id="partner-gstin"
                placeholder="e.g. 01ABCDE1234F1Z5"
                value={draft.gstin}
                onChange={(e) => updateField('gstin', e.target.value)}
                className={INPUT_CLASS}
              />
            </div>

            <div className="space-y-1.5">
              <label htmlFor="partner-payout-upi" className={LABEL_CLASS}>
                Payout UPI or bank (optional)
              </label>
              <Input
                id="partner-payout-upi"
                placeholder="e.g. name@icici"
                value={draft.payoutUpi}
                onChange={(e) => updateField('payoutUpi', e.target.value)}
                className={INPUT_CLASS}
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <label htmlFor="partner-description" className={LABEL_CLASS}>
              Notes about your business (optional)
            </label>
            <Textarea
              id="partner-description"
              placeholder="Share key rooms, winter heating, snow-chain vehicles, or specialty dishes..."
              value={draft.description}
              onChange={(e) => updateField('description', e.target.value)}
              className="min-h-[84px] rounded-xl border-slate-300 bg-white text-base text-[#111439] placeholder:text-slate-400 focus-visible:border-amber-500 focus-visible:ring-amber-500 dark:border-white/15 dark:bg-[#080c11] dark:text-white dark:placeholder:text-slate-500 sm:text-sm"
            />
          </div>

          <div className="flex flex-col-reverse gap-3 pt-2 sm:flex-row sm:justify-between">
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                setStepError(null);
                setStep(1);
              }}
              className="min-h-[48px] rounded-xl border-slate-300 bg-white px-5 text-sm font-semibold text-[#111439] hover:bg-slate-100 dark:border-white/15 dark:bg-white/[0.04] dark:text-white dark:hover:bg-white/[0.08]"
            >
              <ArrowLeft className="mr-2 h-4 w-4" aria-hidden="true" />
              <span>Back to category</span>
            </Button>

            <Button
              type="button"
              onClick={handleAdvanceFromStep2}
              className="min-h-[48px] rounded-xl bg-amber-500 px-6 text-sm font-bold text-slate-950 hover:bg-amber-400"
            >
              <span>Review application</span>
              <ArrowRight className="ml-2 h-4 w-4" aria-hidden="true" />
            </Button>
          </div>
        </div>
      )}

      {/* STEP 3: REVIEW & SUBMIT */}
      {step === 3 && selectedMeta && (
        <div className="space-y-6">
          <div>
            <h2 className="font-display text-lg font-bold text-[var(--dds-ink-primary)]">
              Step 3: Review and submit
            </h2>
            <p className="mt-1 text-sm text-slate-600 dark:text-slate-300">
              Confirm your details before sending your application to our Srinagar verification team.
            </p>
          </div>

          <div className="space-y-4">
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 dark:border-white/10 dark:bg-white/[0.03]">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-xs font-semibold uppercase tracking-wider text-[var(--dds-accent-saffron-ink)]">
                  Business category
                </h3>
                <button
                  type="button"
                  onClick={() => setStep(1)}
                  className="text-xs font-semibold text-[#111439] underline underline-offset-4 hover:text-amber-700 dark:text-amber-300 dark:hover:text-amber-200"
                >
                  Edit category
                </button>
              </div>
              <p className="mt-1.5 text-base font-semibold text-[var(--dds-ink-primary)]">
                {selectedMeta.label}
              </p>
            </div>

            <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 dark:border-white/10 dark:bg-white/[0.03]">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-xs font-semibold uppercase tracking-wider text-[var(--dds-accent-saffron-ink)]">
                  Business &amp; service details
                </h3>
                <button
                  type="button"
                  onClick={() => setStep(2)}
                  className="text-xs font-semibold text-[#111439] underline underline-offset-4 hover:text-amber-700 dark:text-amber-300 dark:hover:text-amber-200"
                >
                  Edit details
                </button>
              </div>

              <dl className="mt-3 grid grid-cols-1 gap-x-6 gap-y-2.5 text-sm sm:grid-cols-2">
                <div>
                  <dt className="text-xs text-slate-500 dark:text-slate-400">Business name</dt>
                  <dd className="font-semibold text-[var(--dds-ink-primary)]">{draft.companyName}</dd>
                </div>
                <div>
                  <dt className="text-xs text-slate-500 dark:text-slate-400">Contact person</dt>
                  <dd className="font-semibold text-[var(--dds-ink-primary)]">{draft.contactPerson}</dd>
                </div>
                <div>
                  <dt className="text-xs text-slate-500 dark:text-slate-400">Phone / WhatsApp</dt>
                  <dd className="font-semibold text-[var(--dds-ink-primary)]">{draft.phone}</dd>
                </div>
                <div>
                  <dt className="text-xs text-slate-500 dark:text-slate-400">Email</dt>
                  <dd className="font-semibold text-[var(--dds-ink-primary)]">{effectiveEmail}</dd>
                </div>
                <div>
                  <dt className="text-xs text-slate-500 dark:text-slate-400">Location</dt>
                  <dd className="font-semibold text-[var(--dds-ink-primary)]">{draft.location}</dd>
                </div>

                {(draft.category === 'HOTEL' || draft.category === 'HOMESTAY') && (
                  <>
                    <div>
                      <dt className="text-xs text-slate-500 dark:text-slate-400">Accommodation type</dt>
                      <dd className="font-semibold text-[var(--dds-ink-primary)]">{draft.accommodationType}</dd>
                    </div>
                    {draft.unitCount && (
                      <div>
                        <dt className="text-xs text-slate-500 dark:text-slate-400">Rooms / units</dt>
                        <dd className="font-semibold text-[var(--dds-ink-primary)]">{draft.unitCount}</dd>
                      </div>
                    )}
                  </>
                )}

                {draft.category === 'CAB' && (
                  <>
                    <div>
                      <dt className="text-xs text-slate-500 dark:text-slate-400">Vehicle type</dt>
                      <dd className="font-semibold text-[var(--dds-ink-primary)]">{draft.vehicleType}</dd>
                    </div>
                    <div>
                      <dt className="text-xs text-slate-500 dark:text-slate-400">Seating capacity</dt>
                      <dd className="font-semibold text-[var(--dds-ink-primary)]">{draft.seatingCapacity} seats</dd>
                    </div>
                  </>
                )}

                {(draft.category === 'GUIDE' ||
                  draft.category === 'ACTIVITY' ||
                  draft.category === 'RESTAURANT') && (
                  <>
                    <div>
                      <dt className="text-xs text-slate-500 dark:text-slate-400">Service offered</dt>
                      <dd className="font-semibold text-[var(--dds-ink-primary)]">{draft.serviceOffered}</dd>
                    </div>
                    {draft.languages && (
                      <div>
                        <dt className="text-xs text-slate-500 dark:text-slate-400">Languages</dt>
                        <dd className="font-semibold text-[var(--dds-ink-primary)]">{draft.languages}</dd>
                      </div>
                    )}
                    {draft.sessionDuration && (
                      <div>
                        <dt className="text-xs text-slate-500 dark:text-slate-400">Session duration</dt>
                        <dd className="font-semibold text-[var(--dds-ink-primary)]">{draft.sessionDuration}</dd>
                      </div>
                    )}
                    {draft.seatingCapacity && (
                      <div>
                        <dt className="text-xs text-slate-500 dark:text-slate-400">Dining capacity</dt>
                        <dd className="font-semibold text-[var(--dds-ink-primary)]">{draft.seatingCapacity} seats</dd>
                      </div>
                    )}
                  </>
                )}

                {draft.basePrice && (
                  <div>
                    <dt className="text-xs text-slate-500 dark:text-slate-400">Starting rate</dt>
                    <dd className="font-semibold text-[var(--dds-ink-primary)]">₹{Number(draft.basePrice).toLocaleString()}</dd>
                  </div>
                )}
                {draft.gstin && (
                  <div>
                    <dt className="text-xs text-slate-500 dark:text-slate-400">GSTIN / registration</dt>
                    <dd className="font-semibold text-[var(--dds-ink-primary)]">{draft.gstin}</dd>
                  </div>
                )}
                {draft.payoutUpi && (
                  <div>
                    <dt className="text-xs text-slate-500 dark:text-slate-400">Payout UPI / bank</dt>
                    <dd className="font-semibold text-[var(--dds-ink-primary)]">{draft.payoutUpi}</dd>
                  </div>
                )}
              </dl>
            </div>
          </div>

          <div className="flex items-start gap-2.5 rounded-xl border border-emerald-500/30 bg-emerald-50/70 px-4 py-3 text-sm text-emerald-950 dark:bg-emerald-500/10 dark:text-emerald-200">
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-700 dark:text-emerald-400" aria-hidden="true" />
            <span>
              After submission, your application stays in review until our team verifies your business details. You can track live status updates here at any time.
            </span>
          </div>

          <div className="flex flex-col-reverse gap-3 pt-2 sm:flex-row sm:justify-between">
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                setStepError(null);
                setStep(2);
              }}
              className="min-h-[48px] rounded-xl border-slate-300 bg-white px-5 text-sm font-semibold text-[#111439] hover:bg-slate-100 dark:border-white/15 dark:bg-white/[0.04] dark:text-white dark:hover:bg-white/[0.08]"
            >
              <ArrowLeft className="mr-2 h-4 w-4" aria-hidden="true" />
              <span>Back to details</span>
            </Button>

            <Button
              type="button"
              onClick={handleSubmit}
              disabled={isSubmitting}
              className="min-h-[48px] rounded-xl bg-amber-500 px-6 text-sm font-bold text-slate-950 hover:bg-amber-400 disabled:opacity-60"
            >
              {isSubmitting ? (
                <>
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden="true" />
                  <span>Submitting application...</span>
                </>
              ) : (
                <span>{mode === 'resubmit' ? 'Save and resubmit' : 'Submit application'}</span>
              )}
            </Button>
          </div>
        </div>
      )}
    </section>
  );
}

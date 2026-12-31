import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  Calendar,
  Check,
  CheckCircle2,
  Compass,
  ExternalLink,
  Eye,
  Loader2,
  Lock,
  MessageSquare,
  Percent,
  Plus,
  RefreshCw,
  Save,
  Send,
  ShieldCheck,
  Trash2,
  X,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { toast } from 'sonner';
import { useCabs, useHotels } from '@/hooks/useCMSData';
import { API_BASE_URL } from '@/lib/api';
import { getErrorMessage, getSalesAuthHeaders, type SalesInquiry } from '@/lib/salesApi';
import { calculateTripLogistics } from '@/lib/kashmirRouteIntelligence';
import { cn } from '@/lib/utils';
import '@/styles/workspace-os.css';
import { DayEditorCard } from '@/components/itinerary/DayEditorCard';
import { WhatsAppShareDialog } from '@/components/itinerary/WhatsAppShareDialog';
import { ItineraryPreviewModal } from '@/components/itinerary/ItineraryPreviewModal';
import {
  DEFAULT_CAPABILITIES_EDITABLE,
  applyMarkupPctToDays,
  computeFinancialSummary,
  computeIstDateOffset,
  createEmptyDay,
  formatInr,
  normalizeEnvelope,
  type ItineraryApiResponse,
  type ItineraryCapabilities,
  type ItineraryDay,
  type ItineraryEnvelope,
} from '@/components/itinerary/types';

export interface AgencyBranding {
  agencyName?: string;
  agencyTagline?: string;
  logoUrl?: string;
  primaryColor?: string;
  phone?: string;
  email?: string;
  website?: string;
}

export interface BuilderInquiry extends SalesInquiry {
  hotelCategory?: string;
  roomPreference?: string;
  specialNotes?: string;
  flightDetails?: string;
  travelStartDate?: string;
  travelEndDate?: string;
  startDate?: string;
  adults?: number;
  children?: number;
  country?: string;
  source?: string;
  originCountry?: string;
  estimatedBudget?: number;
  customPrice?: number;
}

export interface ItineraryBuilderProps {
  inquiry: BuilderInquiry | null | undefined;
  onBack: () => void;
  agencyBranding?: AgencyBranding;
  planTier?: 'STARTER' | 'PRO_DMC' | 'ENTERPRISE' | string;
  agentPlan?: string;
}

const draftKeyFor = (id: string) => `kc_itinerary_draft_v2_${id}`;

export default function ItineraryBuilder({
  inquiry,
  onBack,
  agencyBranding,
}: ItineraryBuilderProps) {
  const { data: hotels = [] } = useHotels();
  const { data: cabs = [] } = useCabs();

  const brandName = useMemo(() => {
    if (agencyBranding?.agencyName?.trim()) return agencyBranding.agencyName.trim();
    try {
      const saved = localStorage.getItem('agent_branding');
      if (saved) {
        const parsed = JSON.parse(saved) as AgencyBranding;
        if (parsed?.agencyName?.trim()) return parsed.agencyName.trim();
      }
    } catch {
      // Ignore storage parsing issues
    }
    return 'Kashmir Curators';
  }, [agencyBranding]);

  const brandTagline = agencyBranding?.agencyTagline || 'Destination Commerce OS';

  const [activeInquiryId, setActiveInquiryId] = useState<string>(inquiry?.id || '');
  const [capabilities, setCapabilities] = useState<ItineraryCapabilities>(DEFAULT_CAPABILITIES_EDITABLE);
  const [envelope, setEnvelope] = useState<ItineraryEnvelope>(() =>
    normalizeEnvelope(inquiry?.quoteData, {
      destination: inquiry?.destination,
      travelStartDate: inquiry?.travelStartDate || inquiry?.startDate,
      travelEndDate: inquiry?.travelEndDate,
      adults: inquiry?.adultsCount || inquiry?.adults || 2,
      children: inquiry?.childrenCount || inquiry?.children || 0,
    })
  );
  const [expandedDayNumbers, setExpandedDayNumbers] = useState<number[]>([1]);
  const [loadingServer, setLoadingServer] = useState(Boolean(inquiry?.id));
  const [serverError, setServerError] = useState<string | null>(null);
  const [isDirty, setIsDirty] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [lastSavedAt, setLastSavedAt] = useState<Date | null>(null);
  const [isSendingProposal, setIsSendingProposal] = useState(false);
  const [showPreview, setShowPreview] = useState(false);
  const [showWhatsApp, setShowWhatsApp] = useState(false);
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const [pendingDraft, setPendingDraft] = useState<ItineraryEnvelope | null>(null);
  const [markupInput, setMarkupInput] = useState<string>('15');
  const [tripInclusionDraft, setTripInclusionDraft] = useState('');
  const [tripExclusionDraft, setTripExclusionDraft] = useState('');

  const hydrationRef = useRef(0);

  // Sync inquiry ID change
  useEffect(() => {
    setActiveInquiryId(inquiry?.id || '');
  }, [inquiry?.id]);

  // Fetch authoritative v2 itinerary + RBAC capabilities from backend
  const fetchFromServer = useCallback(async () => {
    if (!inquiry?.id) {
      setLoadingServer(false);
      return;
    }

    const reqToken = ++hydrationRef.current;
    setLoadingServer(true);
    setServerError(null);
    setPendingDraft(null);

    try {
      const res = await fetch(`${API_BASE_URL}/inquiries/${encodeURIComponent(inquiry.id)}/itinerary`, {
        headers: getSalesAuthHeaders(),
        cache: 'no-store',
      });
      if (reqToken !== hydrationRef.current) return;

      if (res.ok) {
        const data = (await res.json()) as ItineraryApiResponse;
        const normalized = normalizeEnvelope(data.itinerary, {
          destination: data.destination || inquiry.destination,
          travelStartDate: data.travelStartDate || inquiry.travelStartDate || inquiry.startDate,
          travelEndDate: data.travelEndDate || inquiry.travelEndDate,
          adults: inquiry.adultsCount || inquiry.adults || 2,
          children: inquiry.childrenCount || inquiry.children || 0,
        });
        if (normalized.days.length === 0) {
          normalized.days = [createEmptyDay(1, normalized.travelStartDate)];
        }
        setEnvelope(normalized);
        setCapabilities(data.capabilities || DEFAULT_CAPABILITIES_EDITABLE);
        if (normalized.markupPct !== undefined && normalized.markupPct > 0) {
          setMarkupInput(String(normalized.markupPct));
        }
        setExpandedDayNumbers([normalized.days[0]?.day || 1]);
        setIsDirty(false);

        // Offer recovery of unsaved local draft without overwriting server truth
        try {
          const rawDraft = localStorage.getItem(draftKeyFor(inquiry.id));
          if (rawDraft) {
            const parsed = JSON.parse(rawDraft) as { envelope?: ItineraryEnvelope };
            if (parsed?.envelope?.days?.length) {
              setPendingDraft(parsed.envelope);
            }
          }
        } catch {
          // Ignore invalid draft
        }
      } else if (res.status === 403) {
        setServerError('You do not have permission to view this itinerary.');
      } else if (res.status === 404) {
        // Unsaved ad-hoc inquiry draft
        const fallback = normalizeEnvelope(inquiry.quoteData, {
          destination: inquiry.destination,
          travelStartDate: inquiry.travelStartDate || inquiry.startDate,
          adults: inquiry.adultsCount || inquiry.adults || 2,
          children: inquiry.childrenCount || inquiry.children || 0,
        });
        if (fallback.days.length === 0) {
          fallback.days = [createEmptyDay(1, fallback.travelStartDate)];
        }
        setEnvelope(fallback);
        setExpandedDayNumbers([1]);
      } else {
        throw new Error(`Server returned ${res.status}`);
      }
    } catch (err) {
      if (reqToken !== hydrationRef.current) return;
      setServerError(getErrorMessage(err, 'Unable to load latest itinerary from server.'));
      const localFallback = normalizeEnvelope(inquiry.quoteData, {
        destination: inquiry.destination,
        travelStartDate: inquiry.travelStartDate || inquiry.startDate,
      });
      if (localFallback.days.length === 0) {
        localFallback.days = [createEmptyDay(1, localFallback.travelStartDate)];
      }
      setEnvelope(localFallback);
    } finally {
      if (reqToken === hydrationRef.current) setLoadingServer(false);
    }
  }, [inquiry]);

  useEffect(() => {
    void fetchFromServer();
  }, [fetchFromServer]);

  // Persist unsaved edits locally for crash/refresh recovery (cleared after save)
  useEffect(() => {
    if (!isDirty || !activeInquiryId || !capabilities.canEditItinerary) return;
    try {
      localStorage.setItem(
        draftKeyFor(activeInquiryId),
        JSON.stringify({ savedAt: new Date().toISOString(), envelope })
      );
    } catch {
      // Ignore storage quota errors
    }
  }, [isDirty, activeInquiryId, capabilities.canEditItinerary, envelope]);

  const clearLocalDraft = (id?: string) => {
    if (!id) return;
    try {
      localStorage.removeItem(draftKeyFor(id));
    } catch {
      // Ignore
    }
  };

  const updateEnvelope = (patch: Partial<ItineraryEnvelope>) => {
    if (!capabilities.canEditItinerary) return;
    setEnvelope((prev) => ({ ...prev, ...patch }));
    setIsDirty(true);
  };

  const updateDay = (index: number, patch: Partial<ItineraryDay>) => {
    if (!capabilities.canEditItinerary) return;
    setEnvelope((prev) => {
      const nextDays = prev.days.map((d, i) => (i === index ? { ...d, ...patch } : d));
      return { ...prev, days: nextDays };
    });
    setIsDirty(true);
  };

  const renumberDays = (days: ItineraryDay[]) => days.map((d, i) => ({ ...d, day: i + 1 }));

  const addDay = () => {
    if (!capabilities.canEditItinerary) return;
    setEnvelope((prev) => {
      const nextDayNum = prev.days.length + 1;
      const newDay = createEmptyDay(nextDayNum, prev.travelStartDate);
      setExpandedDayNumbers((curr) => [...curr, nextDayNum]);
      return { ...prev, days: [...prev.days, newDay] };
    });
    setIsDirty(true);
  };

  const moveDay = (index: number, direction: -1 | 1) => {
    if (!capabilities.canEditItinerary) return;
    setEnvelope((prev) => {
      const target = index + direction;
      if (target < 0 || target >= prev.days.length) return prev;
      const copy = [...prev.days];
      const [moved] = copy.splice(index, 1);
      copy.splice(target, 0, moved);
      return { ...prev, days: renumberDays(copy) };
    });
    setIsDirty(true);
  };

  const duplicateDay = (index: number) => {
    if (!capabilities.canEditItinerary) return;
    setEnvelope((prev) => {
      const source = prev.days[index];
      if (!source) return prev;
      const clone: ItineraryDay = {
        ...source,
        title: `${source.title} (Copy)`,
        inclusions: [...(source.inclusions || [])],
        exclusions: [...(source.exclusions || [])],
        vendorStatus: 'pending',
        vendorReference: '',
      };
      const copy = [...prev.days];
      copy.splice(index + 1, 0, clone);
      const renumbered = renumberDays(copy);
      setExpandedDayNumbers((curr) => [...curr, index + 2]);
      return { ...prev, days: renumbered };
    });
    setIsDirty(true);
  };

  const removeDay = (index: number) => {
    if (!capabilities.canEditItinerary) return;
    setEnvelope((prev) => {
      if (prev.days.length <= 1) return prev;
      const filtered = prev.days.filter((_, i) => i !== index);
      return { ...prev, days: renumberDays(filtered) };
    });
    setIsDirty(true);
  };

  const syncDatesFromStart = () => {
    if (!envelope.travelStartDate || !capabilities.canEditItinerary) {
      toast.info('Pick a Travel Start Date first to auto-fill day dates.');
      return;
    }
    setEnvelope((prev) => {
      const start = prev.travelStartDate;
      const nextDays = prev.days.map((d, i) => ({
        ...d,
        date: computeIstDateOffset(start, i),
        showDateTime: true,
      }));
      const endDate = computeIstDateOffset(start, Math.max(0, nextDays.length - 1));
      return { ...prev, travelEndDate: endDate || prev.travelEndDate, days: nextDays };
    });
    setIsDirty(true);
    toast.success('Day dates synced in IST.');
  };

  const toggleDayExpand = (dayNum: number) => {
    setExpandedDayNumbers((prev) =>
      prev.includes(dayNum) ? prev.filter((n) => n !== dayNum) : [...prev, dayNum]
    );
  };

  const addTripChip = (field: 'inclusions' | 'exclusions', raw: string, reset: () => void) => {
    const clean = raw.trim();
    if (!clean || !capabilities.canEditItinerary) return;
    if (envelope[field].some((x) => x.toLowerCase() === clean.toLowerCase())) {
      reset();
      return;
    }
    updateEnvelope({ [field]: [...envelope[field], clean] });
    reset();
  };

  const financials = useMemo(
    () => computeFinancialSummary(envelope.days, envelope),
    [envelope]
  );

  const logistics = useMemo(
    () => calculateTripLogistics(envelope.days),
    [envelope.days]
  );

  const durationLabel = `${envelope.days.length} ${envelope.days.length === 1 ? 'Day' : 'Days'}${
    envelope.days.length > 1 ? ` / ${envelope.days.length - 1} Nights` : ''
  }`;
  const travelersLabel = `${envelope.adults || 2} Adult${(envelope.adults || 2) === 1 ? '' : 's'}${
    (envelope.children || 0) > 0 ? `, ${envelope.children} Child${envelope.children === 1 ? '' : 'ren'}` : ''
  }`;

  const siteOrigin =
    typeof window !== 'undefined' && window.location?.origin
      ? window.location.origin
      : import.meta.env.VITE_PUBLIC_APP_URL || 'https://kashmir-curators.vercel.app';
  const shareUrl = `${siteOrigin}/itinerary/${encodeURIComponent(activeInquiryId || inquiry?.id || '')}`;

  const applyMarkup = () => {
    if (!capabilities.canEditInternalCosts) return;
    const pct = Number(markupInput);
    if (!Number.isFinite(pct) || pct < 0 || pct > 300) {
      toast.error('Enter a markup percentage between 0 and 300.');
      return;
    }
    if (!financials.hasAnyNetCost) {
      toast.info('Enter at least one supplier net cost first before applying markup.');
      return;
    }
    setEnvelope((prev) => ({
      ...prev,
      markupPct: pct,
      days: applyMarkupPctToDays(prev.days, pct),
    }));
    setIsDirty(true);
    toast.success(`Applied ${pct}% markup onto entered supplier net costs.`);
  };

  const handleSave = async (): Promise<string | null> => {
    if (!inquiry) return null;
    if (!capabilities.canEditItinerary) {
      toast.error('Your role has read-only access to this itinerary.');
      return null;
    }

    setIsSaving(true);
    const toastId = toast.loading('Saving itinerary…');
    try {
      const targetId = activeInquiryId || inquiry.id;
      const payload: Record<string, unknown> = {
        quoteData: JSON.stringify(envelope),
        duration: `${envelope.days.length} Days`,
        travelers: travelersLabel,
        accommodation: envelope.days.find((d) => d.hotelName)?.hotelName || inquiry.accommodation || undefined,
        travelStartDate: envelope.travelStartDate || null,
        travelEndDate: envelope.travelEndDate || null,
      };
      if (capabilities.canEditInternalCosts && financials.grandTotalSelling > 0) {
        payload.netPrice = Math.round(financials.grandTotalSelling);
        payload.budget = `₹${Math.round(financials.grandTotalSelling).toLocaleString('en-IN')}`;
      }

      let res = await fetch(`${API_BASE_URL}/inquiries/${encodeURIComponent(targetId)}`, {
        method: 'PATCH',
        headers: getSalesAuthHeaders(),
        body: JSON.stringify(payload),
      });

      if (res.status === 404) {
        res = await fetch(`${API_BASE_URL}/inquiries`, {
          method: 'POST',
          headers: getSalesAuthHeaders(),
          body: JSON.stringify({
            customerName: inquiry.customerName || 'Traveler',
            email: inquiry.email || '',
            phone: inquiry.phone || '',
            destination: inquiry.destination || 'Kashmir',
            duration: `${envelope.days.length} Days`,
            travelers: travelersLabel,
            budget: String(Math.round(financials.grandTotalSelling || 0)),
            netPrice: Math.round(financials.grandTotalSelling || 0),
            accommodation: envelope.days.find((d) => d.hotelName)?.hotelName || '',
            quoteData: JSON.stringify(envelope),
          }),
        });
      }

      const data = (await res.json().catch(() => ({}))) as { id?: string; error?: string };
      if (!res.ok) {
        throw new Error(data.error || `Save failed (${res.status})`);
      }

      const savedId = data.id || targetId;
      setActiveInquiryId(savedId);
      setIsDirty(false);
      setLastSavedAt(new Date());
      setPendingDraft(null);
      clearLocalDraft(inquiry.id);
      clearLocalDraft(savedId);
      toast.success('Itinerary saved securely.', { id: toastId });
      return savedId;
    } catch (err) {
      toast.error(getErrorMessage(err, 'Failed to save itinerary.'), { id: toastId });
      return null;
    } finally {
      setIsSaving(false);
    }
  };

  const handleSendEmailProposal = async () => {
    if (!capabilities.canSendProposal) return;
    const savedId = await handleSave();
    if (!savedId) return;
    setIsSendingProposal(true);
    const toastId = toast.loading('Dispatching proposal email…');
    try {
      const res = await fetch(`${API_BASE_URL}/inquiries/${encodeURIComponent(savedId)}/send-proposal`, {
        method: 'POST',
        headers: getSalesAuthHeaders(),
      });
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        throw new Error(data.error || `Dispatch failed (${res.status})`);
      }
      toast.success('Proposal marked sent and notification triggered.', { id: toastId });
    } catch (err) {
      toast.error(getErrorMessage(err, 'Failed to send proposal.'), { id: toastId });
    } finally {
      setIsSendingProposal(false);
    }
  };

  const handleDeleteInquiry = async () => {
    if (!capabilities.canDelete || !activeInquiryId) return;
    setIsSaving(true);
    try {
      const res = await fetch(`${API_BASE_URL}/inquiries/${encodeURIComponent(activeInquiryId)}`, {
        method: 'DELETE',
        headers: getSalesAuthHeaders(),
      });
      if (!res.ok) {
        const errData = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(errData.error || 'Server rejected deletion.');
      }
      clearLocalDraft(activeInquiryId);
      toast.success('Inquiry deleted.');
      onBack();
    } catch (err) {
      toast.error(getErrorMessage(err, 'Failed to delete inquiry.'));
    } finally {
      setIsSaving(false);
      setShowDeleteConfirm(false);
    }
  };

  if (!inquiry) {
    return (
      <div className="ws-shell rounded-2xl border border-[var(--ws-border)] p-10 text-center space-y-3">
        <Compass className="h-10 w-10 mx-auto text-[var(--ws-gold-ink)]" aria-hidden="true" />
        <h2 className="text-lg font-semibold text-[var(--ws-ink)]">Select an inquiry first</h2>
        <p className="text-xs text-[var(--ws-ink-muted)] max-w-md mx-auto">
          Choose a traveller lead from your pipeline to compose and share a customized day-wise itinerary.
        </p>
        <Button onClick={onBack} variant="outline" className="rounded-xl text-xs font-semibold">
          Back to Pipeline
        </Button>
      </div>
    );
  }

  const checklist = [
    { label: 'At least 1 day created', ok: envelope.days.length > 0 },
    { label: 'Headlines completed', ok: envelope.days.every((d) => d.title.trim().length > 2) },
    { label: 'Overnight stays assigned', ok: envelope.days.some((d) => Boolean(d.hotelName?.trim())) },
    { label: 'Vehicle assigned', ok: envelope.days.some((d) => Boolean(d.transport?.trim())) },
    { label: 'Travel start date set', ok: Boolean(envelope.travelStartDate) },
    {
      label: 'Selling quote entered',
      ok: financials.grandTotalSelling > 0 || Number(inquiry.netPrice || 0) > 0,
    },
    { label: 'Saved to database', ok: !isDirty && Boolean(activeInquiryId) },
  ];

  const sellingForShare =
    financials.grandTotalSelling > 0 ? financials.grandTotalSelling : Number(inquiry.netPrice || 0);

  return (
    <div className="ws-shell space-y-5 pb-12" data-testid="itinerary-builder-v2">
      {/* Sticky Workspace Header */}
      <header className="sticky top-0 z-20 rounded-2xl border border-[var(--ws-border)] bg-[var(--ws-surface)]/95 backdrop-blur-md px-4 py-3 sm:px-5 shadow-[var(--ws-shadow-card)]">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex min-w-0 items-center gap-3">
            <Button
              type="button"
              variant="ghost"
              size="icon"
              onClick={onBack}
              aria-label="Back to pipeline"
              className="h-9 w-9 shrink-0 rounded-xl border border-[var(--ws-border)] text-[var(--ws-ink-soft)] hover:text-[var(--ws-ink)]"
            >
              <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            </Button>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="truncate text-base sm:text-lg font-semibold text-[var(--ws-ink)]" style={{ fontFamily: 'var(--ws-font-display)' }}>
                  {inquiry.customerName}
                </h2>
                <span
                  className={cn(
                    'inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-semibold',
                    isDirty
                      ? 'bg-[var(--ws-warn-bg)] text-[var(--ws-warn-ink)]'
                      : 'bg-[var(--ws-ok-bg)] text-[var(--ws-ok-ink)]'
                  )}
                >
                  {isDirty ? 'Unsaved changes' : lastSavedAt ? 'Saved' : 'Synced'}
                </span>
                {!capabilities.canViewInternalCosts && (
                  <span className="inline-flex items-center gap-1 rounded-full bg-[var(--ws-info-bg)] px-2 py-0.5 text-[10px] font-semibold text-[var(--ws-info-ink)]">
                    <Lock className="h-2.5 w-2.5" aria-hidden="true" />
                    Read-only copy view
                  </span>
                )}
              </div>
              <p className="truncate text-xs text-[var(--ws-ink-muted)] mt-0.5">
                {inquiry.destination || 'Kashmir'} · {durationLabel} · {travelersLabel}
                {inquiry.phone ? ` · ${inquiry.phone}` : ''}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setShowPreview(true)}
              className="h-9 rounded-xl border-[var(--ws-border-strong)] text-xs font-semibold gap-1.5"
            >
              <Eye className="h-3.5 w-3.5" aria-hidden="true" />
              <span className="hidden sm:inline">Preview &amp; PDF</span>
            </Button>

            {capabilities.canShareWhatsApp && (
              <Button
                type="button"
                size="sm"
                onClick={() => setShowWhatsApp(true)}
                className="h-9 rounded-xl bg-[var(--ws-ok-ink)] hover:opacity-90 text-white text-xs font-semibold gap-1.5"
              >
                <MessageSquare className="h-3.5 w-3.5" aria-hidden="true" />
                Share on WhatsApp
              </Button>
            )}

            {capabilities.canEditItinerary && (
              <Button
                type="button"
                size="sm"
                onClick={() => void handleSave()}
                disabled={isSaving}
                className="h-9 rounded-xl bg-[var(--ws-pine)] hover:bg-[var(--ws-pine-hover)] text-[var(--ws-on-pine)] text-xs font-semibold gap-1.5"
              >
                {isSaving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Save className="h-3.5 w-3.5" />}
                Save Draft
              </Button>
            )}
          </div>
        </div>
      </header>

      {/* Draft Recovery Banner */}
      {pendingDraft && capabilities.canEditItinerary && (
        <div
          role="status"
          className="rounded-2xl border border-[var(--ws-gold)]/50 bg-[var(--ws-gold-soft)] px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-xs text-[var(--ws-gold-ink)]"
        >
          <span>
            An unsaved local draft ({pendingDraft.days.length} day{pendingDraft.days.length === 1 ? '' : 's'}) was found on this device.
          </span>
          <div className="flex items-center gap-2">
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => {
                setPendingDraft(null);
                clearLocalDraft(inquiry.id);
              }}
              className="h-8 rounded-lg border-current/25 bg-transparent text-xs"
            >
              Discard
            </Button>
            <Button
              type="button"
              size="sm"
              onClick={() => {
                setEnvelope(pendingDraft);
                setPendingDraft(null);
                setIsDirty(true);
                toast.info('Restored local draft. Save to sync with server.');
              }}
              className="h-8 rounded-lg bg-[var(--ws-pine)] text-[var(--ws-on-pine)] text-xs"
            >
              Restore Draft
            </Button>
          </div>
        </div>
      )}

      {serverError && (
        <div
          role="alert"
          className="rounded-2xl border border-[var(--ws-err-ink)]/30 bg-[var(--ws-err-bg)] px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-xs text-[var(--ws-err-ink)]"
        >
          <span className="inline-flex items-center gap-2">
            <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
            {serverError}
          </span>
          <Button type="button" size="sm" variant="outline" onClick={() => void fetchFromServer()} className="h-8 rounded-lg border-current/25 bg-transparent text-xs gap-1">
            <RefreshCw className="h-3 w-3" aria-hidden="true" />
            Retry
          </Button>
        </div>
      )}

      {loadingServer ? (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-5" aria-busy="true">
          <div className="xl:col-span-8 space-y-4">
            <div className="h-44 rounded-2xl bg-[var(--ws-surface-soft)] animate-pulse" />
            <div className="h-72 rounded-2xl bg-[var(--ws-surface-soft)] animate-pulse" />
          </div>
          <div className="xl:col-span-4 h-96 rounded-2xl bg-[var(--ws-surface-soft)] animate-pulse" />
        </div>
      ) : (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
          {/* LEFT: Trip Details & Day-by-Day Editor */}
          <div className="xl:col-span-8 space-y-5 min-w-0">
            {/* Trip Overview & Customer-Visible Terms */}
            <section className="rounded-2xl border border-[var(--ws-border)] bg-[var(--ws-surface)] p-4 sm:p-5 shadow-[var(--ws-shadow-card)] space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-sm font-semibold text-[var(--ws-ink)]">Proposal Overview &amp; Terms</h3>
                  <p className="text-xs text-[var(--ws-ink-muted)]">
                    Shown at the top of the tourist web itinerary and WhatsApp summary.
                  </p>
                </div>
                <span className="inline-flex items-center gap-1 rounded-full bg-[var(--ws-surface-soft)] px-2.5 py-1 text-[11px] font-medium text-[var(--ws-ink-muted)]">
                  <Compass className="h-3.5 w-3.5 text-[var(--ws-gold-ink)]" aria-hidden="true" />
                  Est. {logistics.totalDistanceKm} km across {logistics.uniqueRoutesCount} route{logistics.uniqueRoutesCount === 1 ? '' : 's'}
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-3">
                <div className="sm:col-span-2 lg:col-span-6 space-y-1.5">
                  <label htmlFor="itin-title" className="text-[11px] font-semibold text-[var(--ws-ink-soft)]">
                    Proposal Title
                  </label>
                  <Input
                    id="itin-title"
                    value={envelope.title}
                    disabled={!capabilities.canEditItinerary}
                    onChange={(e) => updateEnvelope({ title: e.target.value })}
                    placeholder="e.g. Private Winter Retreat: Gulmarg & Nigeen Lake"
                    className="h-10 rounded-xl border-[var(--ws-border-strong)] bg-[var(--ws-surface)] text-sm"
                  />
                </div>

                <div className="lg:col-span-3 space-y-1.5">
                  <label htmlFor="itin-start" className="text-[11px] font-semibold text-[var(--ws-ink-soft)]">
                    Travel Start (IST)
                  </label>
                  <Input
                    id="itin-start"
                    type="date"
                    value={envelope.travelStartDate || ''}
                    disabled={!capabilities.canEditItinerary}
                    onChange={(e) => updateEnvelope({ travelStartDate: e.target.value || undefined })}
                    className="h-10 rounded-xl border-[var(--ws-border-strong)] bg-[var(--ws-surface)] text-xs"
                  />
                </div>

                <div className="lg:col-span-3 space-y-1.5">
                  <label htmlFor="itin-validity" className="text-[11px] font-semibold text-[var(--ws-ink-soft)]">
                    Quote Validity (Days)
                  </label>
                  <Input
                    id="itin-validity"
                    type="number"
                    min={1}
                    max={90}
                    value={envelope.validityDays ?? ''}
                    disabled={!capabilities.canEditItinerary}
                    onChange={(e) =>
                      updateEnvelope({ validityDays: e.target.value ? Math.max(1, Number(e.target.value)) : undefined })
                    }
                    placeholder="7"
                    className="h-10 rounded-xl border-[var(--ws-border-strong)] bg-[var(--ws-surface)] text-xs font-mono"
                  />
                </div>

                <div className="sm:col-span-2 lg:col-span-8 space-y-1.5">
                  <label htmlFor="itin-summary" className="text-[11px] font-semibold text-[var(--ws-ink-soft)]">
                    Welcome Summary
                  </label>
                  <Textarea
                    id="itin-summary"
                    rows={2}
                    value={envelope.summary}
                    disabled={!capabilities.canEditItinerary}
                    onChange={(e) => updateEnvelope({ summary: e.target.value })}
                    placeholder="Short overview tailored to this family, couple, or group…"
                    className="rounded-xl border-[var(--ws-border-strong)] bg-[var(--ws-surface)] text-xs leading-relaxed"
                  />
                </div>

                <div className="sm:col-span-2 lg:col-span-4 grid grid-cols-2 gap-2">
                  <div className="space-y-1.5">
                    <label htmlFor="itin-adults" className="text-[11px] font-semibold text-[var(--ws-ink-soft)]">
                      Adults
                    </label>
                    <Input
                      id="itin-adults"
                      type="number"
                      min={1}
                      max={200}
                      value={envelope.adults ?? 2}
                      disabled={!capabilities.canEditItinerary}
                      onChange={(e) => updateEnvelope({ adults: Math.max(1, Number(e.target.value) || 1) })}
                      className="h-10 rounded-xl border-[var(--ws-border-strong)] bg-[var(--ws-surface)] text-xs font-mono"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <label htmlFor="itin-children" className="text-[11px] font-semibold text-[var(--ws-ink-soft)]">
                      Children
                    </label>
                    <Input
                      id="itin-children"
                      type="number"
                      min={0}
                      max={200}
                      value={envelope.children ?? 0}
                      disabled={!capabilities.canEditItinerary}
                      onChange={(e) => updateEnvelope({ children: Math.max(0, Number(e.target.value) || 0) })}
                      className="h-10 rounded-xl border-[var(--ws-border-strong)] bg-[var(--ws-surface)] text-xs font-mono"
                    />
                  </div>
                  {capabilities.canEditItinerary && envelope.travelStartDate && (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={syncDatesFromStart}
                      className="col-span-2 h-8 rounded-lg text-[11px] gap-1"
                    >
                      <Calendar className="h-3 w-3" aria-hidden="true" />
                      Sync day dates from start
                    </Button>
                  )}
                </div>
              </div>

              {/* Trip-Level Inclusions & Exclusions */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2 border-t border-[var(--ws-border)]">
                <div className="space-y-1.5">
                  <label htmlFor="trip-inc" className="text-[11px] font-semibold text-[var(--ws-ink-soft)]">
                    Package Inclusions
                  </label>
                  {capabilities.canEditItinerary && (
                    <div className="flex gap-1.5">
                      <Input
                        id="trip-inc"
                        value={tripInclusionDraft}
                        onChange={(e) => setTripInclusionDraft(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            addTripChip('inclusions', tripInclusionDraft, () => setTripInclusionDraft(''));
                          }
                        }}
                        placeholder="Add inclusion…"
                        className="h-8 rounded-lg text-xs"
                      />
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={() => addTripChip('inclusions', tripInclusionDraft, () => setTripInclusionDraft(''))}
                        className="h-8 rounded-lg text-xs"
                      >
                        Add
                      </Button>
                    </div>
                  )}
                  <div className="flex flex-wrap gap-1.5 pt-1">
                    {envelope.inclusions.map((item, idx) => (
                      <span
                        key={`${item}-${idx}`}
                        className="inline-flex items-center gap-1 rounded-full bg-[var(--ws-ok-bg)] px-2.5 py-0.5 text-[11px] text-[var(--ws-ok-ink)]"
                      >
                        {item}
                        {capabilities.canEditItinerary && (
                          <button
                            type="button"
                            onClick={() =>
                              updateEnvelope({ inclusions: envelope.inclusions.filter((_, i) => i !== idx) })
                            }
                            aria-label={`Remove package inclusion ${item}`}
                          >
                            <X className="h-3 w-3" aria-hidden="true" />
                          </button>
                        )}
                      </span>
                    ))}
                  </div>
                </div>

                <div className="space-y-1.5">
                  <label htmlFor="trip-exc" className="text-[11px] font-semibold text-[var(--ws-ink-soft)]">
                    Package Exclusions
                  </label>
                  {capabilities.canEditItinerary && (
                    <div className="flex gap-1.5">
                      <Input
                        id="trip-exc"
                        value={tripExclusionDraft}
                        onChange={(e) => setTripExclusionDraft(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            addTripChip('exclusions', tripExclusionDraft, () => setTripExclusionDraft(''));
                          }
                        }}
                        placeholder="Add exclusion…"
                        className="h-8 rounded-lg text-xs"
                      />
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={() => addTripChip('exclusions', tripExclusionDraft, () => setTripExclusionDraft(''))}
                        className="h-8 rounded-lg text-xs"
                      >
                        Add
                      </Button>
                    </div>
                  )}
                  <div className="flex flex-wrap gap-1.5 pt-1">
                    {envelope.exclusions.map((item, idx) => (
                      <span
                        key={`${item}-${idx}`}
                        className="inline-flex items-center gap-1 rounded-full bg-[var(--ws-err-bg)] px-2.5 py-0.5 text-[11px] text-[var(--ws-err-ink)]"
                      >
                        {item}
                        {capabilities.canEditItinerary && (
                          <button
                            type="button"
                            onClick={() =>
                              updateEnvelope({ exclusions: envelope.exclusions.filter((_, i) => i !== idx) })
                            }
                            aria-label={`Remove package exclusion ${item}`}
                          >
                            <X className="h-3 w-3" aria-hidden="true" />
                          </button>
                        )}
                      </span>
                    ))}
                  </div>
                </div>
              </div>

              <div className="space-y-1.5">
                <label htmlFor="trip-cancel" className="text-[11px] font-semibold text-[var(--ws-ink-soft)]">
                  Cancellation Policy
                </label>
                <Textarea
                  id="trip-cancel"
                  rows={2}
                  value={envelope.cancellationPolicy}
                  disabled={!capabilities.canEditItinerary}
                  onChange={(e) => updateEnvelope({ cancellationPolicy: e.target.value })}
                  placeholder="e.g. Free date change up to 14 days prior to check-in; refundable deposit subject to hotel policies."
                  className="rounded-xl border-[var(--ws-border-strong)] bg-[var(--ws-surface)] text-xs"
                />
              </div>
            </section>

            {/* Day Editor List Header */}
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-semibold text-[var(--ws-ink)]">
                Day-by-Day Plan ({envelope.days.length})
              </h3>
              <div className="flex items-center gap-2">
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => setExpandedDayNumbers(envelope.days.map((d) => d.day))}
                  className="h-8 rounded-lg text-xs text-[var(--ws-ink-muted)]"
                >
                  Expand all
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => setExpandedDayNumbers([])}
                  className="h-8 rounded-lg text-xs text-[var(--ws-ink-muted)]"
                >
                  Collapse all
                </Button>
                {capabilities.canEditItinerary && (
                  <Button
                    type="button"
                    size="sm"
                    onClick={addDay}
                    className="h-8 rounded-xl bg-[var(--ws-pine)] hover:bg-[var(--ws-pine-hover)] text-[var(--ws-on-pine)] text-xs font-semibold gap-1"
                  >
                    <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                    Add Day
                  </Button>
                )}
              </div>
            </div>

            <div className="space-y-4">
              {envelope.days.map((day, index) => (
                <DayEditorCard
                  key={`day-slot-${index}`}
                  day={day}
                  index={index}
                  totalDays={envelope.days.length}
                  expanded={expandedDayNumbers.includes(day.day)}
                  onToggleExpand={() => toggleDayExpand(day.day)}
                  onChange={(patch) => updateDay(index, patch)}
                  onMove={(dir) => moveDay(index, dir)}
                  onDuplicate={() => duplicateDay(index)}
                  onRemove={() => removeDay(index)}
                  hotels={hotels}
                  cabs={cabs}
                  capabilities={capabilities}
                />
              ))}
            </div>
          </div>

          {/* RIGHT: Sticky RBAC Financial Summary & Readiness */}
          <aside className="xl:col-span-4 space-y-4 xl:sticky xl:top-24">
            {capabilities.canViewInternalCosts ? (
              <section
                aria-label="Internal commercial pricing summary"
                data-testid="internal-financial-summary"
                className="rounded-2xl border border-[var(--ws-border-strong)] bg-[var(--ws-surface)] p-5 shadow-[var(--ws-shadow-card)] space-y-4"
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <h3 className="text-sm font-semibold text-[var(--ws-ink)]">Commercial Summary</h3>
                    <p className="text-[11px] text-[var(--ws-ink-muted)] mt-0.5">
                      Internal desk calculations in INR
                    </p>
                  </div>
                  <span className="inline-flex items-center gap-1 rounded-full bg-[var(--ws-gold-soft)] px-2 py-0.5 text-[10px] font-semibold text-[var(--ws-gold-ink)]">
                    <Lock className="h-2.5 w-2.5" aria-hidden="true" />
                    RBAC
                  </span>
                </div>

                <div className="space-y-2 text-xs">
                  <div className="flex justify-between">
                    <span className="text-[var(--ws-ink-muted)]">Supplier Net Cost</span>
                    <span className="font-mono tabular-nums text-[var(--ws-ink)]">{formatInr(financials.totalNetCost)}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-[var(--ws-ink-muted)]">Selling Subtotal</span>
                    <span className="font-mono tabular-nums text-[var(--ws-ink)]">{formatInr(financials.baseSellSubtotal)}</span>
                  </div>
                  <div className="flex items-center justify-between gap-3">
                    <label htmlFor="itin-gst" className="text-[var(--ws-ink-muted)]">GST / Tax (%)</label>
                    <Input
                      id="itin-gst"
                      type="number"
                      min={0}
                      max={50}
                      value={envelope.taxPct ?? 0}
                      disabled={!capabilities.canEditInternalCosts}
                      onChange={(e) => updateEnvelope({ taxPct: Math.max(0, Math.min(50, Number(e.target.value) || 0)) })}
                      className="h-8 w-20 rounded-lg text-right font-mono text-xs tabular-nums"
                    />
                  </div>
                  {financials.taxAmount > 0 && (
                    <div className="flex justify-between">
                      <span className="text-[var(--ws-ink-muted)]">Tax Amount ({financials.taxPct}%)</span>
                      <span className="font-mono tabular-nums text-[var(--ws-ink)]">{formatInr(financials.taxAmount)}</span>
                    </div>
                  )}

                  <div className="border-t border-[var(--ws-border)] pt-3 flex items-baseline justify-between">
                    <span className="font-semibold text-[var(--ws-ink)]">Customer Quote Total</span>
                    <span className="text-xl font-mono font-bold text-[var(--ws-pine)] tabular-nums">
                      {formatInr(financials.grandTotalSelling)}
                    </span>
                  </div>

                  <div
                    className={cn(
                      'rounded-xl px-3 py-2 flex items-center justify-between text-xs font-semibold font-mono tabular-nums',
                      financials.grossProfit >= 0
                        ? 'bg-[var(--ws-ok-bg)] text-[var(--ws-ok-ink)]'
                        : 'bg-[var(--ws-err-bg)] text-[var(--ws-err-ink)]'
                    )}
                  >
                    <span>Gross Margin</span>
                    <span>
                      {financials.grossProfit >= 0 ? '+' : ''}
                      {formatInr(financials.grossProfit)} ({financials.marginPct}%)
                    </span>
                  </div>

                  <div className="flex items-center justify-between gap-3 pt-1">
                    <label htmlFor="itin-adv" className="text-[var(--ws-ink-muted)]">Suggested Advance (%)</label>
                    <Input
                      id="itin-adv"
                      type="number"
                      min={0}
                      max={100}
                      value={envelope.advancePct ?? 25}
                      disabled={!capabilities.canEditInternalCosts}
                      onChange={(e) => updateEnvelope({ advancePct: Math.max(0, Math.min(100, Number(e.target.value) || 0)) })}
                      className="h-8 w-20 rounded-lg text-right font-mono text-xs tabular-nums"
                    />
                  </div>
                  {financials.grandTotalSelling > 0 && (
                    <div className="flex justify-between text-[11px] text-[var(--ws-ink-muted)]">
                      <span>Deposit {financials.advancePct}% / Balance</span>
                      <span className="font-mono tabular-nums">
                        {formatInr(financials.suggestedAdvanceInr)} / {formatInr(financials.balanceOnArrivalInr)}
                      </span>
                    </div>
                  )}
                </div>

                {/* Explicit Markup Helper */}
                {capabilities.canEditInternalCosts && (
                  <div className="pt-3 border-t border-[var(--ws-border)] space-y-2">
                    <label htmlFor="itin-markup" className="text-[11px] font-semibold text-[var(--ws-ink-soft)] inline-flex items-center gap-1">
                      <Percent className="h-3 w-3" aria-hidden="true" />
                      Scale Selling Prices from Net Cost
                    </label>
                    <div className="flex gap-2">
                      <Input
                        id="itin-markup"
                        type="number"
                        min={0}
                        max={300}
                        value={markupInput}
                        onChange={(e) => setMarkupInput(e.target.value)}
                        className="h-9 rounded-xl font-mono text-xs"
                        placeholder="e.g. 15"
                      />
                      <Button
                        type="button"
                        variant="outline"
                        onClick={applyMarkup}
                        className="h-9 rounded-xl border-[var(--ws-border-strong)] text-xs font-semibold shrink-0"
                      >
                        Apply %
                      </Button>
                    </div>
                  </div>
                )}

                <div className="space-y-1.5 pt-2 border-t border-[var(--ws-border)]">
                  <label htmlFor="itin-internal-note" className="text-[11px] font-semibold text-[var(--ws-ink-soft)]">
                    Private Trip Margin Note
                  </label>
                  <Textarea
                    id="itin-internal-note"
                    rows={2}
                    value={envelope.internalSummaryNote || ''}
                    disabled={!capabilities.canEditInternalCosts}
                    onChange={(e) => updateEnvelope({ internalSummaryNote: e.target.value })}
                    placeholder="Hidden from public link & WhatsApp."
                    className="rounded-xl text-xs"
                  />
                </div>

                <p className="rounded-xl bg-[var(--ws-surface-soft)] px-3 py-2 text-[11px] text-[var(--ws-ink-muted)] flex items-start gap-2">
                  <ShieldCheck className="h-4 w-4 shrink-0 text-[var(--ws-ok-ink)] mt-0.5" aria-hidden="true" />
                  <span>Internal costs, vendor refs, and notes are stripped on the server before any tourist preview or WhatsApp share.</span>
                </p>
              </section>
            ) : (
              <section className="rounded-2xl border border-[var(--ws-info-ink)]/20 bg-[var(--ws-info-bg)]/60 p-5 space-y-2 text-xs text-[var(--ws-info-ink)]">
                <p className="font-semibold flex items-center gap-1.5">
                  <Lock className="h-4 w-4" aria-hidden="true" />
                  Restricted Commercial Access
                </p>
                <p className="leading-relaxed opacity-90">
                  Supplier net rates, markups, margin figures, and WhatsApp dispatch are hidden for your current role. You can preview the customer-facing itinerary copy.
                </p>
              </section>
            )}

            {/* Readiness Checklist */}
            <section className="rounded-2xl border border-[var(--ws-border)] bg-[var(--ws-surface)] p-5 shadow-[var(--ws-shadow-card)] space-y-3">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-[var(--ws-ink-muted)]">
                Share Readiness
              </h3>
              <ul className="space-y-2">
                {checklist.map((item) => (
                  <li key={item.label} className="flex items-center gap-2 text-xs">
                    <span
                      className={cn(
                        'inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-full',
                        item.ok
                          ? 'bg-[var(--ws-ok-bg)] text-[var(--ws-ok-ink)]'
                          : 'bg-[var(--ws-surface-tint)] text-[var(--ws-ink-muted)]'
                      )}
                    >
                      {item.ok ? <Check className="h-2.5 w-2.5" aria-hidden="true" /> : <span className="h-1.5 w-1.5 rounded-full bg-current" />}
                    </span>
                    <span className={item.ok ? 'text-[var(--ws-ink)]' : 'text-[var(--ws-ink-muted)]'}>
                      {item.label}
                    </span>
                  </li>
                ))}
              </ul>

              <div className="pt-2 border-t border-[var(--ws-border)] space-y-2">
                {activeInquiryId && (
                  <a
                    href={shareUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex h-9 w-full items-center justify-center gap-1.5 rounded-xl border border-[var(--ws-border-strong)] text-xs font-semibold text-[var(--ws-ink)] hover:bg-[var(--ws-surface-soft)] transition-colors"
                  >
                    <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                    Open Public Link
                  </a>
                )}

                {capabilities.canSendProposal && (
                  <Button
                    type="button"
                    variant="outline"
                    disabled={isSendingProposal || isSaving}
                    onClick={() => void handleSendEmailProposal()}
                    className="w-full h-9 rounded-xl border-[var(--ws-border-strong)] text-xs font-semibold gap-1.5"
                  >
                    {isSendingProposal ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Send className="h-3.5 w-3.5" />}
                    Mark &amp; Send Email Proposal
                  </Button>
                )}

                {capabilities.canDelete && activeInquiryId && (
                  <Button
                    type="button"
                    variant="ghost"
                    onClick={() => setShowDeleteConfirm(true)}
                    className="w-full h-8 rounded-xl text-xs text-[var(--ws-err-ink)] hover:bg-[var(--ws-err-bg)] gap-1.5"
                  >
                    <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                    Delete Inquiry
                  </Button>
                )}
              </div>

              {!isDirty && lastSavedAt && (
                <p className="text-[11px] text-[var(--ws-ok-ink)] flex items-center gap-1">
                  <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                  Synced{' '}
                  {new Intl.DateTimeFormat('en-IN', {
                    timeZone: 'Asia/Kolkata',
                    hour: '2-digit',
                    minute: '2-digit',
                  }).format(lastSavedAt)}{' '}
                  IST
                </p>
              )}
            </section>
          </aside>
        </div>
      )}

      {/* Customer-Facing Preview & A4 PDF Print Modal */}
      <ItineraryPreviewModal
        open={showPreview}
        onOpenChange={setShowPreview}
        agencyName={brandName}
        agencyTagline={brandTagline}
        customerName={inquiry.customerName}
        destination={inquiry.destination || 'Kashmir'}
        duration={durationLabel}
        travelers={travelersLabel}
        sellingTotalInr={sellingForShare}
        envelope={envelope}
      />

      {/* WhatsApp Share Dialog (Server-Sanitized + CRM Logged + wa.me fallback) */}
      <WhatsAppShareDialog
        open={showWhatsApp}
        onOpenChange={setShowWhatsApp}
        inquiryId={activeInquiryId || inquiry.id}
        customerName={inquiry.customerName}
        defaultPhone={inquiry.phone || ''}
        destination={inquiry.destination || 'Kashmir'}
        duration={durationLabel}
        travelers={travelersLabel}
        agencyName={brandName}
        sellingPriceInr={sellingForShare}
        depositInr={financials.suggestedAdvanceInr > 0 ? financials.suggestedAdvanceInr : null}
        envelope={envelope}
        shareUrl={shareUrl}
        onEnsureSaved={handleSave}
      />

      {/* Delete Confirmation */}
      <AlertDialog open={showDeleteConfirm} onOpenChange={setShowDeleteConfirm}>
        <AlertDialogContent className="ws-shell rounded-2xl">
          <AlertDialogHeader>
            <AlertDialogTitle>Delete this inquiry?</AlertDialogTitle>
            <AlertDialogDescription>
              This permanently removes {inquiry.customerName}&apos;s inquiry and itinerary proposal from the pipeline.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel className="rounded-xl text-xs">Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => void handleDeleteInquiry()}
              className="rounded-xl bg-[var(--ws-err-ink)] text-white text-xs hover:opacity-90"
            >
              Delete Permanently
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

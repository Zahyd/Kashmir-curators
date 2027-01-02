import React, { useEffect, useState } from 'react';
import {
  DndContext,
  closestCorners,
  KeyboardSensor,
  PointerSensor,
  useSensor,
  useSensors,
  type DragEndEvent,
  type DragStartEvent,
  DragOverlay,
} from '@dnd-kit/core';
import {
  sortableKeyboardCoordinates,
  rectSortingStrategy,
  SortableContext,
  useSortable,
} from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import {
  Search,
  Filter,
  MapPin,
  Calendar,
  MessageCircle,
  Clock,
  FileText,
  LayoutGrid,
  List,
  GripVertical,
  Bell,
  MessageSquare,
} from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { QuoteViewBadge } from '@/components/booking/QuoteViewBadge';
import { Input } from '@/components/ui/input';
import { Card, CardContent } from '@/components/ui/card';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import {
  ACTIVE_CRM_STAGES,
  CLOSED_CRM_STAGES,
  CRM_STAGES,
  type CrmStageConfig,
  formatInr,
  getStageConfig,
  isClosedOutcomeStage,
  normalizeLeadStage,
} from '../lib/crmStages';
import { cn } from '@/lib/utils';

export { CRM_STAGES };

export interface LeadItem {
  id: string;
  leadId?: string;
  customerName: string;
  email: string;
  phone: string;
  destination: string;
  duration: string;
  travelers: string;
  budget: string;
  accommodation?: string;
  assignedTo?: string | null;
  leadStage: string;
  sentiment?: string;
  leadCategory?: string;
  leadScore?: number;
  priority?: string;
  sourceCta?: string;
  quoteData?: string;
  proposalUrl?: string;
  quoteFirstViewedAt?: string | null;
  quoteLastViewedAt?: string | null;
  quoteViewCount?: number | null;
  netPrice?: number;
  createdAt: string;
  travelStartDate?: string | null;
  travelEndDate?: string | null;
  nextFollowUpDate?: string | null;
  nextReminderDueAt?: string | null;
  nextFollowUpDueAt?: string | null;
  overdueRemindersCount?: number;
  isFollowUpOverdue?: boolean;
  hasStructuredTravelDates?: boolean;
  _count?: {
    internalNotes?: number;
    reminders?: number;
    whatsappMessages?: number;
    activities?: number;
  };
}

interface LeadKanbanBoardProps {
  leads: LeadItem[];
  onUpdateStage: (leadId: string, newStage: string) => Promise<void>;
  onCreateQuote: (lead: LeadItem) => void;
  onSelectLead: (lead: LeadItem) => void;
  isLoading?: boolean;
  initialStageFilter?: string | null;
}

const VIEW_PREF_KEY = 'kc_agent_crm_view';

export function getLeadStage(lead: LeadItem): string {
  return normalizeLeadStage(lead.leadStage);
}

function DraggableLeadCard({
  lead,
  onClick,
  onQuickWhatsApp,
  onCreateQuote,
}: {
  lead: LeadItem;
  onClick: () => void;
  onQuickWhatsApp: (e: React.MouseEvent, lead: LeadItem) => void;
  onCreateQuote: (e: React.MouseEvent, lead: LeadItem) => void;
}) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: lead.id,
  });

  const style = {
    transform: CSS.Transform.toString(transform),
    transition,
    zIndex: isDragging ? 100 : 1,
    opacity: isDragging ? 0.45 : 1,
  };

  const stageCfg = getStageConfig(lead.leadStage);

  return (
    <div ref={setNodeRef} style={style} className="select-none">
      <Card
        onClick={onClick}
        className={cn(
          'border-y border-r border-l-[3px] rounded-xl overflow-hidden bg-[var(--ws-surface)] border-[var(--ws-border)] hover:border-[var(--ws-border-strong)] hover:shadow-[var(--ws-shadow-card)] transition-all duration-150 cursor-pointer group',
          stageCfg.color
        )}
      >
        <CardContent className="p-3 space-y-2.5">
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0 flex-1">
              <h4 className="font-semibold text-[13px] text-[var(--ws-ink)] truncate group-hover:text-[var(--ws-accent-ink)] transition-colors">
                {lead.customerName}
              </h4>
              <p className="text-[11px] font-mono text-[var(--ws-ink-muted)] mt-0.5 truncate">
                {lead.leadId || `KC-${lead.id.slice(0, 6).toUpperCase()}`}
              </p>
            </div>
            <button
              type="button"
              {...attributes}
              {...listeners}
              onClick={(e) => e.stopPropagation()}
              aria-label={`Move ${lead.customerName} to another stage`}
              className="w-7 h-7 rounded-md bg-[var(--ws-surface-soft)] hover:bg-[var(--ws-surface-tint)] flex items-center justify-center cursor-grab active:cursor-grabbing shrink-0 text-[var(--ws-ink-muted)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#C99A54]"
            >
              <GripVertical className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          </div>

          <div className="bg-[var(--ws-surface-soft)]/70 p-2 rounded-lg text-xs space-y-1">
            <div className="flex items-center justify-between gap-2">
              <span className="flex items-center gap-1 truncate text-[var(--ws-ink)] font-medium">
                <MapPin className="w-3 h-3 text-[var(--ws-gold-ink)] shrink-0" aria-hidden="true" />
                {lead.destination}
              </span>
              <span className="text-[11px] font-mono font-semibold text-[var(--ws-ink)] shrink-0 ws-num">
                {Number(lead.netPrice || 0) > 0 ? formatInr(lead.netPrice) : lead.budget || 'Unpriced'}
              </span>
            </div>
            <div className="flex items-center justify-between text-[11px] text-[var(--ws-ink-muted)]">
              <span className="flex items-center gap-1 truncate">
                <Calendar className="w-3 h-3 shrink-0" aria-hidden="true" />
                {lead.duration || 'Duration TBC'} · {lead.travelers || 'Guests TBC'}
              </span>
            </div>
          </div>

          <QuoteViewBadge
            quoteViewCount={lead.quoteViewCount}
            quoteFirstViewedAt={lead.quoteFirstViewedAt}
            quoteLastViewedAt={lead.quoteLastViewedAt}
            stage={lead.leadStage}
          />
          {(lead._count?.internalNotes || lead._count?.reminders || lead._count?.whatsappMessages) ? (
            <div className="flex items-center gap-2.5 text-[11px] text-[var(--ws-ink-muted)] ws-num">
              {lead._count?.internalNotes ? (
                <span className="inline-flex items-center gap-0.5" title="Notes">
                  <FileText className="w-3 h-3" aria-hidden="true" /> {lead._count.internalNotes}
                </span>
              ) : null}
              {lead._count?.reminders ? (
                <span className="inline-flex items-center gap-0.5 text-[var(--ws-gold-ink)]" title="Reminders">
                  <Bell className="w-3 h-3" aria-hidden="true" /> {lead._count.reminders}
                </span>
              ) : null}
              {lead._count?.whatsappMessages ? (
                <span className="inline-flex items-center gap-0.5 text-[var(--ws-ok-ink)]" title="WhatsApp messages">
                  <MessageSquare className="w-3 h-3" aria-hidden="true" /> {lead._count.whatsappMessages}
                </span>
              ) : null}
            </div>
          ) : null}

          <div className="flex items-center gap-1.5 pt-1.5 border-t" style={{ borderColor: 'var(--ws-border)' }}>
            <button
              type="button"
              onClick={(e) => onQuickWhatsApp(e, lead)}
              className="flex-1 min-h-[34px] inline-flex items-center justify-center gap-1 rounded-lg bg-[#E5F3EB] dark:bg-emerald-500/15 text-[#14532D] dark:text-[#96F2B5] hover:opacity-90 text-xs font-semibold transition-opacity"
            >
              <MessageCircle className="w-3.5 h-3.5" aria-hidden="true" />
              <span>WhatsApp</span>
            </button>
            <Button
              size="sm"
              onClick={(e) => onCreateQuote(e, lead)}
              className="flex-1 min-h-[34px] h-auto rounded-lg text-xs font-semibold gap-1 bg-[var(--ws-pine)] hover:bg-[var(--ws-pine-hover)] text-[var(--ws-on-pine)]"
            >
              <FileText className="w-3 h-3" aria-hidden="true" />
              <span>Quote</span>
            </Button>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}

function KanbanColumn({
  stage,
  leads,
  onSelectLead,
  onQuickWhatsApp,
  onCreateQuote,
}: {
  stage: CrmStageConfig;
  leads: LeadItem[];
  onSelectLead: (lead: LeadItem) => void;
  onQuickWhatsApp: (e: React.MouseEvent, lead: LeadItem) => void;
  onCreateQuote: (e: React.MouseEvent, lead: LeadItem) => void;
}) {
  return (
    <div className="flex flex-col bg-[var(--ws-surface-soft)]/55 rounded-2xl p-2.5 border border-[var(--ws-border)] min-w-[264px] w-[264px] shrink-0 max-h-[calc(100dvh-250px)]">
      <div className="flex items-center justify-between mb-2.5 px-1">
        <span className={cn('text-[11px] font-semibold px-2 py-0.5 rounded-full border', stage.badge)}>
          {stage.label}
        </span>
        <span className="text-[11px] font-semibold text-[var(--ws-ink-muted)] bg-[var(--ws-surface)] px-2 py-0.5 rounded-full border border-[var(--ws-border)] ws-num">
          {leads.length}
        </span>
      </div>

      <SortableContext id={stage.id} items={leads.map((l) => l.id)} strategy={rectSortingStrategy}>
        <div className="flex-1 overflow-y-auto pr-0.5 space-y-2.5">
          {leads.length === 0 ? (
            <div className="h-24 flex flex-col items-center justify-center text-center p-2 border border-dashed border-[var(--ws-border)] rounded-xl text-[var(--ws-ink-muted)]">
              <Clock className="w-3.5 h-3.5 opacity-50 mb-1" aria-hidden="true" />
              <p className="text-[11px]">No enquiries</p>
            </div>
          ) : (
            leads.map((lead) => (
              <DraggableLeadCard
                key={lead.id}
                lead={lead}
                onClick={() => onSelectLead(lead)}
                onQuickWhatsApp={onQuickWhatsApp}
                onCreateQuote={onCreateQuote}
              />
            ))
          )}
        </div>
      </SortableContext>
    </div>
  );
}

export const LeadKanbanBoard: React.FC<LeadKanbanBoardProps> = ({
  leads,
  onUpdateStage,
  onCreateQuote,
  onSelectLead,
  initialStageFilter = null,
}) => {
  const [searchTerm, setSearchTerm] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('ALL');
  const [priorityFilter, setPriorityFilter] = useState('ALL');
  const [stageScope, setStageScope] = useState<'active' | 'closed' | 'all'>('active');
  const [stageFilter, setStageFilter] = useState<string>(initialStageFilter || 'ALL');
  const [viewMode, setViewMode] = useState<'kanban' | 'list'>(() => {
    try {
      return localStorage.getItem(VIEW_PREF_KEY) === 'kanban' ? 'kanban' : 'list';
    } catch {
      return 'list';
    }
  });
  const [activeDragId, setActiveDragId] = useState<string | null>(null);

  useEffect(() => {
    if (initialStageFilter) {
      setStageFilter(initialStageFilter);
      setStageScope(isClosedOutcomeStage(initialStageFilter) ? 'closed' : 'all');
      setViewMode('list');
    }
  }, [initialStageFilter]);

  useEffect(() => {
    try {
      localStorage.setItem(VIEW_PREF_KEY, viewMode);
    } catch {
      // Ignore storage errors
    }
  }, [viewMode]);

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 5 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates })
  );

  const visibleColumns =
    stageFilter !== 'ALL'
      ? CRM_STAGES.filter((s) => s.id === stageFilter)
      : stageScope === 'active'
        ? ACTIVE_CRM_STAGES
        : stageScope === 'closed'
          ? CLOSED_CRM_STAGES
          : CRM_STAGES;

  const filteredLeads = leads.filter((lead) => {
    const q = searchTerm.toLowerCase();
    const matchesSearch =
      !q ||
      lead.customerName.toLowerCase().includes(q) ||
      lead.destination.toLowerCase().includes(q) ||
      lead.phone.includes(q) ||
      (lead.leadId && lead.leadId.toLowerCase().includes(q));
    const matchesCat = categoryFilter === 'ALL' || lead.leadCategory === categoryFilter;
    const matchesPriority = priorityFilter === 'ALL' || lead.priority === priorityFilter;
    const normalized = getLeadStage(lead);
    const matchesStage =
      stageFilter !== 'ALL'
        ? normalized === stageFilter
        : stageScope === 'active'
          ? !isClosedOutcomeStage(normalized)
          : stageScope === 'closed'
            ? isClosedOutcomeStage(normalized)
            : true;
    return matchesSearch && matchesCat && matchesPriority && matchesStage;
  });

  const handleDragStart = (event: DragStartEvent) => setActiveDragId(event.active.id as string);

  const handleDragEnd = async (event: DragEndEvent) => {
    setActiveDragId(null);
    const { active, over } = event;
    if (!over) return;

    const leadId = active.id as string;
    let targetStage = over.id as string;
    const overLead = leads.find((l) => l.id === targetStage);
    if (overLead) targetStage = getLeadStage(overLead);

    const draggedLead = leads.find((l) => l.id === leadId);
    if (draggedLead && CRM_STAGES.some((s) => s.id === targetStage) && getLeadStage(draggedLead) !== targetStage) {
      await onUpdateStage(leadId, targetStage);
    }
  };

  const handleQuickWhatsApp = (e: React.MouseEvent, lead: LeadItem) => {
    e.stopPropagation();
    const cleanPhone = lead.phone.replace(/[^0-9]/g, '');
    const text = encodeURIComponent(
      `Hello ${lead.customerName}! Greetings from Kashvoya. We are curating your trip for ${lead.destination} (${lead.travelers || '2 travelers'}).`
    );
    window.open(`https://wa.me/${cleanPhone.startsWith('91') ? cleanPhone : `91${cleanPhone}`}?text=${text}`, '_blank');
  };

  const activeCount = leads.filter((l) => !isClosedOutcomeStage(l.leadStage)).length;
  const closedCount = leads.length - activeCount;
  const activeDraggedLead = activeDragId ? leads.find((l) => l.id === activeDragId) : null;

  return (
    <div className="space-y-4">
      <div className="ws-card p-3.5 sm:p-4 space-y-3">
        <div className="flex flex-col lg:flex-row gap-2.5 items-stretch lg:items-center justify-between">
          <div className="relative flex-1 max-w-md">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-[var(--ws-ink-muted)]" aria-hidden="true" />
            <Input
              placeholder="Search name, phone, reference ID, destination…"
              aria-label="Search CRM leads"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className="pl-9 bg-[var(--ws-bg)] rounded-lg text-xs h-9"
            />
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            <Select value={stageFilter} onValueChange={setStageFilter}>
              <SelectTrigger aria-label="Filter by stage" className="w-[155px] rounded-lg bg-[var(--ws-bg)] text-xs h-9">
                <SelectValue placeholder="All stages" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="ALL" className="text-xs">All stages ({CRM_STAGES.length})</SelectItem>
                {CRM_STAGES.map((st) => (
                  <SelectItem key={st.id} value={st.id} className="text-xs">
                    {st.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>

            <Select value={categoryFilter} onValueChange={setCategoryFilter}>
              <SelectTrigger aria-label="Filter leads by travel theme" className="w-[145px] rounded-lg bg-[var(--ws-bg)] text-xs h-9">
                <Filter className="w-3.5 h-3.5 mr-1.5 text-[var(--ws-ink-muted)]" aria-hidden="true" />
                <SelectValue placeholder="Theme" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="ALL" className="text-xs">All themes</SelectItem>
                <SelectItem value="HONEYMOON_LUXURY" className="text-xs">Honeymoon</SelectItem>
                <SelectItem value="FAMILY_EXPEDITION" className="text-xs">Family</SelectItem>
                <SelectItem value="NORTH_KASHMIR_OFFBEAT" className="text-xs">North Kashmir</SelectItem>
                <SelectItem value="WINTER_SPORTS" className="text-xs">Ski &amp; Snow</SelectItem>
              </SelectContent>
            </Select>

            <Select value={priorityFilter} onValueChange={setPriorityFilter}>
              <SelectTrigger aria-label="Filter leads by priority" className="w-[115px] rounded-lg bg-[var(--ws-bg)] text-xs h-9">
                <SelectValue placeholder="Priority" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="ALL" className="text-xs">All priority</SelectItem>
                <SelectItem value="High" className="text-xs">High</SelectItem>
                <SelectItem value="Medium" className="text-xs">Medium</SelectItem>
                <SelectItem value="Low" className="text-xs">Low</SelectItem>
              </SelectContent>
            </Select>

            <div className="flex items-center rounded-lg bg-[var(--ws-surface-soft)] p-0.5 border border-[var(--ws-border)]" role="group" aria-label="CRM view mode">
              <button
                type="button"
                aria-pressed={viewMode === 'list'}
                aria-label="List view"
                onClick={() => setViewMode('list')}
                className={cn(
                  'h-8 px-2.5 rounded-md text-xs font-medium inline-flex items-center gap-1 transition-colors',
                  viewMode === 'list' ? 'bg-[var(--ws-pine)] text-[var(--ws-on-pine)]' : 'text-[var(--ws-ink-muted)] hover:text-[var(--ws-ink)]'
                )}
              >
                <List className="w-3.5 h-3.5" aria-hidden="true" />
                <span className="hidden sm:inline">List</span>
              </button>
              <button
                type="button"
                aria-pressed={viewMode === 'kanban'}
                aria-label="Board view"
                onClick={() => setViewMode('kanban')}
                className={cn(
                  'h-8 px-2.5 rounded-md text-xs font-medium inline-flex items-center gap-1 transition-colors',
                  viewMode === 'kanban' ? 'bg-[var(--ws-pine)] text-[var(--ws-on-pine)]' : 'text-[var(--ws-ink-muted)] hover:text-[var(--ws-ink)]'
                )}
              >
                <LayoutGrid className="w-3.5 h-3.5" aria-hidden="true" />
                <span className="hidden sm:inline">Board</span>
              </button>
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5 text-xs">
          {(
            [
              { id: 'active', label: `Active pipeline (${activeCount})` },
              { id: 'closed', label: `Lost / Cancelled (${closedCount})` },
              { id: 'all', label: `All stages (${leads.length})` },
            ] as const
          ).map((pill) => (
            <button
              key={pill.id}
              type="button"
              aria-pressed={stageScope === pill.id && stageFilter === 'ALL'}
              onClick={() => {
                setStageFilter('ALL');
                setStageScope(pill.id);
              }}
              className={cn(
                'h-7 px-3 rounded-full text-[11px] font-semibold border transition-colors ws-num',
                stageScope === pill.id && stageFilter === 'ALL'
                  ? 'bg-[var(--ws-pine)] text-[var(--ws-on-pine)] border-[var(--ws-pine)]'
                  : 'bg-[var(--ws-bg)] text-[var(--ws-ink-muted)] border-[var(--ws-border)] hover:text-[var(--ws-ink)]'
              )}
            >
              {pill.label}
            </button>
          ))}
        </div>
      </div>

      {viewMode === 'kanban' ? (
        <DndContext
          sensors={sensors}
          collisionDetection={closestCorners}
          onDragStart={handleDragStart}
          onDragEnd={handleDragEnd}
        >
          <div className="flex gap-3 overflow-x-auto pb-4 pt-1 items-start">
            {visibleColumns.map((stage) => (
              <KanbanColumn
                key={stage.id}
                stage={stage}
                leads={filteredLeads.filter((l) => getLeadStage(l) === stage.id)}
                onSelectLead={onSelectLead}
                onQuickWhatsApp={handleQuickWhatsApp}
                onCreateQuote={(e, lead) => {
                  e.stopPropagation();
                  onCreateQuote(lead);
                }}
              />
            ))}
          </div>

          <DragOverlay>
            {activeDraggedLead ? (
              <div className="w-[264px]">
                <Card className="border-l-4 border-l-[#C99A54] shadow-xl rounded-xl bg-[var(--ws-surface)]">
                  <CardContent className="p-3 text-xs space-y-1">
                    <p className="font-semibold text-[var(--ws-ink)]">{activeDraggedLead.customerName}</p>
                    <p className="text-[var(--ws-ink-muted)]">{activeDraggedLead.destination}</p>
                  </CardContent>
                </Card>
              </div>
            ) : null}
          </DragOverlay>
        </DndContext>
      ) : (
        <div className="ws-card overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left min-w-[680px]">
              <thead className="bg-[var(--ws-surface-soft)]/55 text-[var(--ws-ink-muted)] uppercase font-semibold text-[10px] tracking-[0.1em] border-b border-[var(--ws-border)]">
                <tr>
                  <th className="p-3">Lead / Reference</th>
                  <th className="p-3">Destination &amp; Trip</th>
                  <th className="p-3">Stage</th>
                  <th className="p-3">Estimate</th>
                  <th className="p-3">Contact</th>
                  <th className="p-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--ws-border)]">
                {filteredLeads.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="p-8 text-center text-xs text-[var(--ws-ink-muted)]">
                      No leads match your active filters.
                    </td>
                  </tr>
                ) : (
                  filteredLeads.map((lead) => {
                    const stageCfg = getStageConfig(lead.leadStage);
                    return (
                      <tr
                        key={lead.id}
                        tabIndex={0}
                        onClick={() => onSelectLead(lead)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            onSelectLead(lead);
                          }
                        }}
                        className="hover:bg-[var(--ws-surface-soft)]/60 transition-colors cursor-pointer group focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#C99A54]"
                      >
                        <td className="p-3">
                          <p className="font-semibold text-[var(--ws-ink)] group-hover:text-[var(--ws-accent-ink)]">
                            {lead.customerName}
                          </p>
                          <span className="font-mono text-[11px] text-[var(--ws-ink-muted)]">
                            {lead.leadId || lead.id.slice(0, 8)}
                          </span>
                        </td>
                        <td className="p-3">
                          <p className="font-medium text-[var(--ws-ink)]">{lead.destination}</p>
                          <span className="text-[var(--ws-ink-muted)] text-[11px]">
                            {lead.duration || 'Duration TBC'} · {lead.travelers || 'Guests TBC'}
                          </span>
                        </td>
                        <td className="p-3">
                          <Badge className={cn(stageCfg.badge, 'text-[10px] font-semibold border')}>
                            {stageCfg.label}
                          </Badge>
                        </td>
                        <td className="p-3 font-mono font-semibold text-[var(--ws-ink)] ws-num">
                          {Number(lead.netPrice || 0) > 0 ? formatInr(lead.netPrice) : 'Unpriced'}
                        </td>
                        <td className="p-3 font-mono text-[11px] text-[var(--ws-ink-muted)]">
                          {lead.phone}
                        </td>
                        <td className="p-3 text-right" onClick={(e) => e.stopPropagation()}>
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={(e) => handleQuickWhatsApp(e, lead)}
                              className="h-8 w-8 rounded-lg bg-[#E5F3EB] text-[#14532D] inline-flex items-center justify-center hover:opacity-90"
                              aria-label={`WhatsApp ${lead.customerName}`}
                            >
                              <MessageCircle className="w-3.5 h-3.5" aria-hidden="true" />
                            </button>
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={() => onCreateQuote(lead)}
                              className="text-xs h-8 px-2.5 rounded-lg font-semibold"
                            >
                              Quote
                            </Button>
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
};

export default LeadKanbanBoard;

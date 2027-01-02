import { lazy, Suspense, useEffect, useId, useState, type FormEvent, type ReactElement, type ReactNode } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { BedDouble, CalendarDays, CarFront, Check, ChevronDown, Compass, MapPin, Minus, MountainSnow, PackageOpen, Plus, Search, Ship, UsersRound, Utensils, X } from 'lucide-react';
import { hi } from 'date-fns/locale';
import { addDays } from 'date-fns';
import { m } from 'motion/react';
import { useIsMobile } from '@/hooks/use-mobile';
import { Dialog, DialogContent, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { useMarketplace } from '@/contexts/MarketplaceContext';
import { fetchMarketplaceSuggestions, type MarketplaceTab, type MarketplaceSuggestion } from '@/lib/marketplaceApi';
import { dateKey, localDay, market, modes, searchMode, searchModes, searchRoute, todayInMarket, useLocale, type SearchMode } from '@/lib/storefront';

const icons = { stays: BedDouble, houseboats: Ship, experiences: Compass, adventures: MountainSnow, transport: CarFront, dining: Utensils, packages: PackageOpen };
const historyKey = 'kc_recent_searches_v1';
const Calendar = lazy(() => import('@/components/ui/calendar').then(module => ({default:module.Calendar})));
function recentPlaces(): string[] {
  try {
    const data = JSON.parse(localStorage.getItem(historyKey) || '[]');
    return Array.isArray(data) ? data.filter(v => typeof v === 'string').slice(0, 4) : [];
  } catch { return []; }
}

export interface SearchDockProps {
  initialTab?: MarketplaceTab;
  initialDestination?: string;
  initialAdults?: number;
  initialChildren?: number;
  initialBudgetMax?: string;
  compact?: boolean;
  variant?: 'light' | 'os';
  className?: string;
  onSearchSubmit?: (queryString: string) => void;
}

function Counter({ label, value, set, min, max }: {
  label: string; value: number; set: (n: number) => void; min: number; max: number;
}) {
  return <div className="kc-counter">
    <span>{label}</span>
    <button type="button" aria-label={`− ${label}`} disabled={value <= min} onClick={() => set(value - 1)}><Minus size={16} /></button>
    <output aria-label={label}>{value}</output>
    <button type="button" aria-label={`+ ${label}`} disabled={value >= max} onClick={() => set(value + 1)}><Plus size={16} /></button>
  </div>;
}

function Field({ title, icon, children }: { title: string; icon: ReactNode; children: ReactNode }) {
  return <span className="kc-field">{icon}<span><strong>{title}</strong>{children}</span></span>;
}

function BookingPanel({open, onOpenChange, title, trigger, children, calendar = false, choice = false}:{
  open:boolean; onOpenChange:(next:boolean) => void; title:string; trigger:ReactElement; children:ReactNode; calendar?:boolean; choice?:boolean;
}) {
  const mobile = useIsMobile();
  const content = open ? children : null;
  if (mobile) return <Dialog open={open} onOpenChange={onOpenChange}>
    <DialogTrigger asChild>{trigger}</DialogTrigger>
    <DialogContent className="kc-sheet kc-pop" aria-describedby={undefined}>
      <DialogTitle>{title}</DialogTitle>
      <div className="mx-auto w-full max-w-sm space-y-4">{content}</div>
    </DialogContent>
  </Dialog>;
  return <Popover open={open} onOpenChange={onOpenChange}>
    <PopoverTrigger asChild>{trigger}</PopoverTrigger>
    <PopoverContent
      side={choice ? 'bottom' : undefined}
      align={choice ? 'start' : 'center'}
      sideOffset={choice ? 14 : 4}
      collisionPadding={10}
      aria-label={title}
      className={calendar ? 'kc-pop w-auto p-1' : choice ? 'kc-pop kc-choice-pop w-auto p-1.5' : 'kc-pop space-y-3'}
    >{content}</PopoverContent>
  </Popover>;
}

function DockChoice({ id, label, value, placeholder, options, open, onOpenChange, onSelect }: {
  id: string;
  label: string;
  value: string;
  placeholder: string;
  options: Array<{ value: string; label: string }>;
  open: boolean;
  onOpenChange: (next: boolean) => void;
  onSelect: (nextValue: string) => void;
}) {
  const activeOption = options.find((opt) => opt.value === value);
  const display = activeOption ? activeOption.label : placeholder;
  return (
    <div className="kc-extra">
      <span id={`${id}-label`} className="block mb-0.5">{label}</span>
      <BookingPanel
        choice
        open={open}
        onOpenChange={onOpenChange}
        title={label}
        trigger={
          <button
            type="button"
            aria-labelledby={`${id}-label`}
            aria-haspopup="listbox"
            aria-expanded={open}
            className={`kc-select-trigger${value ? '' : ' is-placeholder'}`}
          >
            <span className="truncate">{display}</span>
            <ChevronDown aria-hidden="true" />
          </button>
        }
      >
        <div
          role="listbox"
          aria-label={label}
          className="kc-choice-list"
          onKeyDown={(e) => {
            if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(e.key)) return;
            const items = Array.from(e.currentTarget.querySelectorAll<HTMLButtonElement>('[role="option"]'));
            if (!items.length) return;
            e.preventDefault();
            const current = items.indexOf(document.activeElement as HTMLButtonElement);
            const next =
              e.key === 'Home' ? 0
              : e.key === 'End' ? items.length - 1
              : e.key === 'ArrowDown' ? (current + 1) % items.length
              : (current - 1 + items.length) % items.length;
            items[next]?.focus();
          }}
        >
          {options.map((opt) => {
            const selected = opt.value === value;
            return (
              <button
                key={opt.value || 'any'}
                type="button"
                role="option"
                aria-selected={selected}
                onClick={() => {
                  onSelect(opt.value);
                  onOpenChange(false);
                }}
              >
                <span>{opt.label}</span>
                {selected && <Check size={16} aria-hidden="true" />}
              </button>
            );
          })}
        </div>
      </BookingPanel>
    </div>
  );
}

export function SearchDock(props: SearchDockProps) {
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const id = useId();
  const { trackEvent } = useMarketplace();
  const { t, locale } = useLocale();
  const [mode, setMode] = useState<SearchMode>(() => params.has('tab') || !props.initialTab || props.initialTab === 'all' ? searchMode(params) : props.initialTab);
  const stay = mode === 'stays' || mode === 'houseboats';
  const [place, setPlace] = useState(props.initialDestination ?? params.get('destination') ?? params.get('search') ?? '');
  const [keyword, setKeyword] = useState(!params.has('destination') && params.has('search'));
  const [pickup, setPickup] = useState(params.get('pickup') || '');
  const [arrival, setArrival] = useState(localDay(params.get('checkIn')));
  const [departure, setDeparture] = useState(localDay(params.get('checkOut')));
  const count = (key: string, fallback: number, min: number, max: number) => {
    const n = Number(params.get(key) ?? fallback);
    return Number.isInteger(n) && n >= min && n <= max ? n : fallback;
  };
  const [adults, setAdults] = useState(count('adults', props.initialAdults ?? 2, 1, 40));
  const [children, setChildren] = useState(count('children', props.initialChildren ?? 0, 0, 20));
  const [rooms, setRooms] = useState(count('rooms', 1, 1, 20));
  const [budget, setBudget] = useState(props.initialBudgetMax ?? params.get('maxPrice') ?? '');
  const [difficulty, setDifficulty] = useState(params.get('difficulty') || '');
  const [duration, setDuration] = useState(params.get('duration') || '');
  const [time, setTime] = useState(params.get('scheduleTime') || params.get('diningTime') || '');
  const [panel, setPanel] = useState('');
  const [matches, setMatches] = useState<MarketplaceSuggestion[]>([]);
  const [cursor, setCursor] = useState(-1);
  const [recent, setRecent] = useState(recentPlaces);
  const today = localDay(todayInMarket())!;
  const query = place.trim();
  useEffect(() => {
    const selected = document.getElementById(`${id}-${mode}`);
    const tabs = selected?.parentElement;
    if (!tabs || !selected || tabs.scrollWidth <= tabs.clientWidth) return;
    const offset = selected.getBoundingClientRect().left - tabs.getBoundingClientRect().left;
    if (offset < 12 || offset + selected.offsetWidth > tabs.clientWidth - 12) {
      tabs.scrollLeft += offset - (tabs.clientWidth - selected.offsetWidth)/2;
    }
  }, [mode,id]);
  useEffect(() => {
    if (panel === 'place' && cursor >= 0) document.getElementById(`${id}-choice-${cursor}`)?.scrollIntoView({block:'nearest'});
  }, [cursor,panel,id]);
  const options = query ? matches : [...new Set([...recent, ...market.destinations])].slice(0, 6).map(value => ({
    label: value, value, type: 'destination', sublabel: recent.includes(value) ? t('Recent','हाल ही में') : '',
  }));
  useEffect(() => {
    setCursor(-1);
    setMatches([]);
    if (panel !== 'place' || !query) return;
    const ctrl = new AbortController();
    const timer = window.setTimeout(async () => {
      try {
        const results = await fetchMarketplaceSuggestions(query, mode, ctrl.signal);
        if (!ctrl.signal.aborted) setMatches(results.slice(0, 6));
      } catch { /* Free text remains available offline. */ }
    }, 230);
    return () => { clearTimeout(timer); ctrl.abort(); };
  }, [query, mode, panel]);

  function select(index: number) {
    const item = options[index];
    if (!item) return;
    setKeyword(item.type !== 'destination');
    setPlace(item.type === 'destination' ? item.value : item.label);
    setPanel('');
  }
  function submit(event: FormEvent) {
    event.preventDefault();
    if (arrival && dateKey(arrival) < dateKey(today)) return setPanel('arrival');
    if (stay && arrival && (!departure || dateKey(departure) <= dateKey(arrival) || dateKey(departure) > dateKey(addDays(arrival,60)))) return setPanel('departure');
    const qs = new URLSearchParams(searchRoute(mode));
    if (query) {
      qs.set(keyword ? 'search' : 'destination', query);
      if (!keyword) {
        const entries = [query, ...recent.filter(v => v !== query)].slice(0, 4);
        setRecent(entries);
        try { localStorage.setItem(historyKey, JSON.stringify(entries)); } catch { /* optional */ }
      }
    }
    if (arrival) qs.set('checkIn', dateKey(arrival));
    if (stay) {
      if (arrival && departure) qs.set('checkOut', dateKey(departure));
      qs.set('rooms', String(rooms));
    }
    if (mode === 'transport') {
      if (pickup.trim()) qs.set('pickup', pickup.trim());
      if (query && !keyword) qs.set('drop', query);
      if (time) qs.set('scheduleTime', time);
    }
    if (mode === 'dining' && time) qs.set('diningTime', time);
    if (mode === 'packages' && duration) qs.set('duration', duration);
    if (mode === 'adventures' && difficulty) qs.set('difficulty', difficulty);
    if (budget && mode !== 'adventures' && mode !== 'transport' && mode !== 'dining') qs.set('maxPrice', budget);
    qs.set('adults', String(adults));
    if (children) qs.set('children', String(children));
    for (const key of ['utm_source','utm_medium','utm_campaign','operatorSlug','verifiedOnly','sort']) {
      const value = params.get(key);
      if (value) qs.set(key, value);
    }
    trackEvent('SEARCH', { metadata: { tab: mode, destination: query, adults, children, rooms: stay ? rooms : undefined } });
    setPanel('');
    if (props.onSearchSubmit) props.onSearchSubmit(qs.toString());
    else navigate(`/explore?${qs}`);
  }
  function dateField(end: boolean) {
    const key = end ? 'departure' : 'arrival';
    const value = end ? departure : arrival;
    const title = end ? t('Check-out','चेक-आउट') : stay ? t('Check-in','चेक-इन') : t('Date','तारीख');
    const min = end && arrival ? addDays(arrival, 1) : today;
    return <BookingPanel calendar open={panel === key} title={title}
      onOpenChange={v => setPanel(current => v ? (end && !arrival ? 'arrival' : key) : current === key ? '' : current)}
      trigger={
        <button type="button"><Field title={title} icon={<CalendarDays/>}>
          {value?.toLocaleDateString(locale, { month:'short',day:'numeric',year:'numeric' }) || t('Add date','तारीख चुनें')}
        </Field></button>
      }>
      <Suspense fallback={<div role="status" className="min-w-64 min-h-72 p-6">{t('Loading calendar…','कैलेंडर लोड हो रहा है…')}</div>}>
        {end && arrival && <p className="pt-2 text-center text-sm">{t('Check-in','चेक-इन')}: {arrival.toLocaleDateString(locale,{dateStyle:'medium'})}</p>}
        <Calendar mode="single" selected={value} defaultMonth={value || min} today={today} initialFocus
          fromMonth={min} toMonth={end && arrival ? addDays(arrival,60) : undefined}
          locale={locale === 'hi-IN' ? hi : undefined} disabled={end && arrival ? [{before:min}, {after:addDays(arrival,60)}] : {before:min}}
          onSelect={date => {
            if (end) setDeparture(date);
            else { setArrival(date); if (!date || !departure || date >= departure || departure > addDays(date,60)) setDeparture(undefined); }
            setPanel(!end && stay && date ? 'departure' : '');
          }} />
        <button type="button" className="h-11 w-full" onClick={() => { setArrival(undefined); setDeparture(undefined); setPanel(''); }}>{t('Clear dates','तारीख हटाएं')}</button>
      </Suspense>
    </BookingPanel>;
  }
  const budgetField = <label className="kc-extra">{t('Budget (₹)','बजट (₹)')}
    <input type="number" min={1} aria-label="Budget" placeholder={t('No limit','कोई सीमा नहीं')} value={budget} onChange={e => setBudget(e.target.value)} />
  </label>;
  const guests = adults + children;
  return <form role="search" aria-label={t('Plan your visit','यात्रा खोजें')} onSubmit={submit} className={`kc-dock ${props.className || ''}`} lang={locale}>
    <div className="kc-tabs" role="tablist" aria-label={t('Search categories','श्रेणियाँ')}>
      {searchModes.map((item,i) => {
        const Icon = icons[item];
        return <button key={item} type="button" role="tab" aria-selected={item === mode} id={`${id}-${item}`} aria-controls={`${id}-fields`}
          tabIndex={item === mode ? 0 : -1} onClick={() => { setMode(item); setPanel(''); }}
          onKeyDown={e => {
            const next = ({ArrowRight:i+1,ArrowLeft:i-1,Home:0,End:6} as Record<string,number>)[e.key];
            if (next === undefined) return;
            e.preventDefault();
            const target = searchModes[(next+searchModes.length)%searchModes.length];
            document.getElementById(`${id}-${target}`)?.focus();
            setMode(target);
          }}>
          <Icon size={19}/>{t(...modes[item])}
          {item === mode && <m.span layoutId={`${id}-underline`} transition={{ duration: .18 }} />}
        </button>;
      })}
    </div>
    <div className={`kc-fields kc-${mode}`} role="tabpanel" id={`${id}-fields`} aria-labelledby={`${id}-${mode}`}>
      {mode === 'transport' && <label><Field title={t('Pick-up','प्रस्थान')} icon={<MapPin/>}><input placeholder="Srinagar Airport" value={pickup} onChange={e => setPickup(e.target.value)} /></Field></label>}
      <div className="kc-place" onBlur={e => { if (!e.currentTarget.contains(e.relatedTarget) && panel === 'place') setPanel(''); }}>
        <label><Field title={mode === 'transport' ? t('Drop-off','गंतव्य') : t('Destination','गंतव्य')} icon={<MapPin />}>
          <input type="text" role="combobox" aria-label={t('Destination','गंतव्य')} autoComplete="off" maxLength={120}
            aria-expanded={panel === 'place' && options.length > 0} aria-controls={panel === 'place' && options.length ? `${id}-options` : undefined}
            aria-autocomplete="list" aria-activedescendant={panel === 'place' && cursor >= 0 ? `${id}-choice-${cursor}` : undefined}
            value={place} placeholder={t('Where to?','कहाँ जाना है?')} onFocus={() => setPanel('place')} onClick={() => setPanel('place')}
            onChange={e => { setPlace(e.target.value); setKeyword(false); setPanel('place'); }}
            onKeyDown={e => {
              if (e.key === 'Escape') setPanel('');
              if (e.key === 'Enter' && panel === 'place' && cursor >= 0) { e.preventDefault(); select(cursor); }
              if (['ArrowDown','ArrowUp'].includes(e.key) && options.length) {
                e.preventDefault(); setPanel('place');
                setCursor((cursor + (e.key === 'ArrowDown' ? 1 : cursor < 0 ? 0 : -1) + options.length) % options.length);
              }
            }} />
        </Field></label>
        {place && <button type="button" aria-label="Clear destination" onClick={() => {setPlace(''); setKeyword(false);}}><X size={16}/></button>}
        {panel === 'place' && options.length > 0 && <div className="kc-options" id={`${id}-options`} role="listbox" aria-label="Suggestions" data-lenis-prevent>
          {options.map((option,i) => <button key={i} role="option" aria-selected={i === cursor} type="button" tabIndex={-1} id={`${id}-choice-${i}`}
            onMouseDown={e => e.preventDefault()} onClick={() => select(i)}>
            {option.label}<small>{option.sublabel}</small>
          </button>)}
        </div>}
      </div>
      {dateField(false)}
      {stay && dateField(true)}
      {mode === 'experiences' && budgetField}
      {mode === 'packages' && (
        <DockChoice
          id={`${id}-duration`}
          label={t('Duration','अवधि')}
          value={duration}
          placeholder={t('Any length','कोई भी अवधि')}
          open={panel === 'duration'}
          onOpenChange={v => setPanel(current => v ? 'duration' : current === 'duration' ? '' : current)}
          onSelect={setDuration}
          options={[
            { value: '', label: t('Any length','कोई भी अवधि') },
            ...['2-3','4-5','6-7','8+'].map(d => ({ value: d, label: `${d} ${t('nights','रातें')}` })),
          ]}
        />
      )}
      {mode === 'adventures' && (
        <DockChoice
          id={`${id}-difficulty`}
          label={t('Difficulty','कठिनाई')}
          value={difficulty}
          placeholder={t('Any level','कोई भी स्तर')}
          open={panel === 'difficulty'}
          onOpenChange={v => setPanel(current => v ? 'difficulty' : current === 'difficulty' ? '' : current)}
          onSelect={setDifficulty}
          options={[
            { value: '', label: t('Any level','कोई भी स्तर') },
            ...[['Easy','आसान'],['Moderate','मध्यम'],['Strenuous','कठिन']].map(([d,h]) => ({ value: d.toLowerCase(), label: t(d,h) })),
          ]}
        />
      )}
      {(mode === 'dining' || mode === 'transport') && <label className="kc-extra">{t('Time (IST)','समय')}<input type="time" value={time} onChange={e => setTime(e.target.value)} /></label>}
      <BookingPanel title={t('Travellers','यात्री')} open={panel === 'guests'}
        onOpenChange={v => setPanel(current => v ? 'guests' : current === 'guests' ? '' : current)}
        trigger={<button type="button" className="kc-guests">
          <Field title={stay ? t('Guests & rooms','मेहमान और कमरे') : t('Guests','मेहमान')} icon={<UsersRound/>}>
            {guests} {t(guests === 1 ? 'guest' : 'guests','मेहमान')}{stay && `, ${rooms} ${t(rooms === 1 ? 'room' : 'rooms','कमरे')}`}
          </Field>
        </button>}>
          <Counter label={t('Adults','वयस्क')} value={adults} set={setAdults} min={1} max={40} />
          <Counter label={t('Children','बच्चे')} value={children} set={setChildren} min={0} max={20} />
          {stay && <Counter label={t('Rooms','कमरे')} value={rooms} set={setRooms} min={1} max={20} />}
          {(stay || mode === 'packages') && budgetField}
          <button type="button" className="kc-pill w-full" onClick={() => setPanel('')}>{t('Done','ठीक है')}</button>
      </BookingPanel>
      <button className="kc-pill kc-search" type="submit"><Search size={20}/>{t('Search','खोजें')}</button>
    </div>
  </form>;
}

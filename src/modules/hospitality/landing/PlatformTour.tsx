import { useEffect, useRef, useState, type ReactNode } from 'react';
import useEmblaCarousel from 'embla-carousel-react';
import { useReducedMotion } from 'motion/react';
import {
  ArrowLeft, ArrowRight, BedDouble, BellRing, Brush, CalendarDays, CalendarRange,
  Check, ChevronRight, ConciergeBell, Flame, Network, TicketCheck, UsersRound, WalletCards,
} from 'lucide-react';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Landscape } from '@/components/marketplace/ValleyScenes';
import { useIsMobile } from '@/hooks/use-mobile';
import type { HotelRoomRecord, ReservationRecord, SettlementRecord } from '../types/hospitality';

const features = [
  { id: 'reservations', icon: CalendarRange, title: 'Central reservations',
    text: 'See stay dates, room types and outstanding requests together before the next arrival.' },
  { id: 'rooms', icon: BedDouble, title: 'Room inventory',
    text: 'Check the room rack for available, occupied and temporarily blocked rooms.' },
  { id: 'reception', icon: BellRing, title: 'Reception confirmations',
    text: 'Respond to a request from the front desk. Checking availability and confirming a stay are separate steps.' },
  { id: 'rates', icon: CalendarDays, title: 'Seasonal rates',
    text: 'Set a fixed rate or a multiplier for a room category over specific dates.' },
  { id: 'turnover', icon: Brush, title: 'Housekeeping & turnover',
    text: 'Follow each room from checkout through cleaning and inspection before the next guest arrives.' },
  { id: 'winter', icon: Flame, title: 'Winter heating readiness',
    text: 'Record bukhari heating, hot water and backup power checks for winter arrivals.' },
  { id: 'agents', icon: Network, title: 'Agent distribution',
    text: 'See how a stay reaches a guest through an affiliated operator. Distribution depends on your partner arrangements.' },
  { id: 'guests', icon: UsersRound, title: 'Guest management',
    text: 'Review arrival details, room assignments and special requests at check-in.' },
  { id: 'vouchers', icon: TicketCheck, title: 'Digital vouchers',
    text: 'After confirmation, the desk can send a stay voucher to the guest’s email and review dispatch records.' },
  { id: 'settlements', icon: WalletCards, title: 'Settlement tracking',
    text: 'Finance and admin users can reconcile gross amounts, deductions and recorded transfers in the settlement ledger.' },
] as const;

type FeatureId = (typeof features)[number]['id'];

// Only the display fields needed by the tour. Never mount the operational
// workspaces here: they load protected records and can send real messages.
const request = {
  bookingReference: 'Demo 104', roomType: 'Cedar suite', adults: 2,
  guestName: 'Sample guest', specialRequests: 'A quiet room away from the stairs',
  checkIn: '2027-01-14', checkOut: '2027-01-16',
} satisfies Pick<ReservationRecord, 'bookingReference' | 'guestName' | 'roomType' | 'specialRequests' | 'adults' | 'checkIn' | 'checkOut'>;
const rooms = [
  { roomNumber: '101', status: 'OCCUPIED' }, { roomNumber: '102', status: 'AVAILABLE' },
  { roomNumber: '103', status: 'AVAILABLE' }, { roomNumber: '104', status: 'MAINTENANCE' },
  { roomNumber: '105', status: 'OCCUPIED' }, { roomNumber: '106', status: 'AVAILABLE' },
] satisfies Pick<HotelRoomRecord, 'roomNumber' | 'status'>[];
const ledger = { amount: 36000, commissionDues: 4320, netPaid: 31680 } satisfies Pick<SettlementRecord, 'amount' | 'commissionDues' | 'netPaid'>;
const samplePrice = (n: number) => `₹${n.toLocaleString('en-IN')}`;
const day = (date: string) => new Date(`${date}T12:00:00+05:30`).toLocaleDateString('en-IN', {
  timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short',
});
const dates = `${day(request.checkIn)} – ${day(request.checkOut)}`;

function Row({ label, children }: { label: string; children: ReactNode }) {
  return <div className="crs-row"><span>{label}</span><strong>{children}</strong></div>;
}

function RoomRack() {
  const [blocked, setBlocked] = useState(false);
  return <>
    <div className="crs-rack">
      {rooms.map(room => {
        const status = room.roomNumber === '103' && blocked ? 'MAINTENANCE' : room.status;
        return <div key={room.roomNumber} data-room={status}><b>{room.roomNumber}</b>
          {{AVAILABLE: 'Available', OCCUPIED: 'Occupied', MAINTENANCE: 'Maintenance'}[status]}
        </div>;
      })}
    </div>
    <button className="crs-try" onClick={() => setBlocked(!blocked)}>{blocked ? 'Reopen room 103' : 'Block room 103 for maintenance'}</button>
  </>;
}

function SeasonalRates() {
  const [peak, setPeak] = useState(true);
  const multiplier = peak ? 1.25 : 1;
  return <>
    <div className="crs-choice" role="group" aria-label="Example tariff period">
      <button aria-pressed={!peak} onClick={() => setPeak(false)}>Standard</button>
      <button aria-pressed={peak} onClick={() => setPeak(true)}>Winter peak</button>
    </div>
    <Row label="Cedar suite">{peak ? '1–31 January' : 'Base rate'}</Row>
    <Row label="Multiplier">{multiplier}×</Row>
    <Row label="Per night"><span aria-live="polite">{samplePrice(8000 * multiplier)}</span></Row>
  </>;
}

function Readiness({ winter }: { winter: boolean }) {
  const [checked, setChecked] = useState([true, false, false]);
  const tasks = winter ? ['Bukhari lit', 'Hot water available', 'Backup generator ready']
    : ['Linen replaced', 'Room cleaned', 'Inspection complete'];
  return <>
    <Row label="Room 102"><span aria-live="polite">{checked.filter(Boolean).length} of 3 checks</span></Row>
    {tasks.map((task, i) => <label className="crs-check" key={task}>
      <input type="checkbox" checked={checked[i]} onChange={() => setChecked(list => list.map((v, j) => i === j ? !v : v))}/>
      {task}
    </label>)}
  </>;
}

function Example({ id, confirmed, setConfirmed, select }: {
  id: FeatureId; confirmed: boolean; setConfirmed: (state: boolean) => void; select: (id: FeatureId) => void;
}) {
  const state = <span className="crs-state" data-confirmed={confirmed}>
    {confirmed && <Check size={14}/>} {confirmed ? 'Confirmed' : 'Pending'}
  </span>;
  switch (id) {
    case 'reservations':
      return <>
        <Row label="14 Jan · Cedar suite">{state}</Row>
        <Row label="15 Jan · Garden double"><span className="crs-state" data-confirmed="true">Confirmed</span></Row>
        <Row label="16 Jan · Lake view"><span className="crs-state">Alternative offered</span></Row>
        <button className="crs-try" onClick={() => select('reception')}>Review the suite request <ArrowRight size={16}/></button>
      </>;
    case 'rooms': return <RoomRack/>;
    case 'reception':
      return <>
        <Row label={request.bookingReference}>{state}</Row>
        <Row label={request.roomType}>{dates}</Row>
        <Row label="Guests">{request.adults} adults</Row>
        <button className="crs-try" onClick={() => setConfirmed(!confirmed)}>
          {confirmed ? 'Reset demo request' : 'Confirm sample stay'} <Check size={16}/>
        </button>
      </>;
    case 'rates': return <SeasonalRates/>;
    case 'turnover': return <Readiness winter={false}/>;
    case 'winter': return <Readiness winter/>;
    case 'agents':
      return <>
        <Row label="Listing">{request.roomType}</Row>
        <Row label="Request source">Travel agency</Row>
        <Row label="Property response">{state}</Row>
        <a className="crs-try" href="#distribution">See marketplace listings <ArrowDownIcon/></a>
      </>;
    case 'guests':
      return <>
        <Row label={request.guestName}>{request.adults} adults</Row>
        <Row label="Stay">{dates}</Row>
        <Row label="Room preference">{request.specialRequests}</Row>
      </>;
    case 'vouchers':
      return <>
        <div className="crs-ticket">
          <span><TicketCheck size={19}/> Sample stay voucher</span>
          <strong>{request.roomType}</strong>
          <p>{dates} · {request.adults} adults</p>
        </div>
        {confirmed ? <p className="crs-demo-note">Ready for dispatch. This preview never sends email.</p> :
          <button className="crs-try" onClick={() => select('reception')}>Confirm the stay first <ArrowRight size={16}/></button>}
      </>;
    case 'settlements':
      return <>
        <Row label="Gross bookings">{samplePrice(ledger.amount)}</Row>
        <Row label="Example commission">−{samplePrice(ledger.commissionDues)}</Row>
        <Row label="Net paid">{samplePrice(ledger.netPaid)}</Row>
        <p className="crs-demo-note">Illustrative entries. Your agreement sets your rate.</p>
      </>;
  }
}

function ArrowDownIcon() {
  return <ArrowRight size={16} className="rotate-90" aria-hidden="true"/>;
}

export default function PlatformTour() {
  const [active, setActive] = useState(0);
  const [confirmed, setConfirmed] = useState(false);
  const mobile = useIsMobile();
  const reduced = useReducedMotion();
  const list = useRef<HTMLDivElement>(null);
  const [viewport, carousel] = useEmblaCarousel({
    align: 'start', watchFocus: false, duration: reduced ? 0 : 18,
    watchDrag: (_, event) => event.type === 'touchstart',
  });

  useEffect(() => {
    if (!carousel) return;
    const onSelect = () => setActive(carousel.selectedScrollSnap());
    carousel.on('select', onSelect);
    return () => { carousel.off('select', onSelect); };
  }, [carousel]);

  useEffect(() => {
    const tabs = list.current;
    const item = tabs?.querySelector<HTMLElement>('[data-state="active"]');
    if (mobile && tabs && item) {
      tabs.scrollTo({ left: item.offsetLeft - (tabs.clientWidth - item.offsetWidth) / 2, behavior: reduced ? 'instant' : 'smooth' });
    }
  }, [active, mobile, reduced]);

  const go = (index: number) => {
    setActive(index);
    carousel?.scrollTo(index, true);
  };
  const selectFromPanel = (id: FeatureId) => {
    go(features.findIndex(feature => feature.id === id));
    list.current?.querySelector<HTMLButtonElement>(`[data-feature="${id}"]`)?.focus({ preventScroll: true });
  };

  return <section id="platform" className="kc-section kc-wrap crs-platform" aria-labelledby="platform-title">
    <div className="kc-heading">
      <h2 id="platform-title">One Platform. <em>Complete Property Control.</em></h2>
      <div className="crs-tour-arrows">
        <button className="kc-circle" aria-label="Previous feature" onClick={() => go((active + features.length-1) % features.length)}><ArrowLeft/></button>
        <button className="kc-circle" aria-label="Next feature" onClick={() => go((active + 1) % features.length)}><ArrowRight/></button>
      </div>
    </div>
    <Tabs value={features[active].id} className="crs-tour" orientation={mobile ? 'horizontal' : 'vertical'}
      onValueChange={id => go(features.findIndex(feature => feature.id === id))}>
      <TabsList ref={list} className="crs-feature-list" aria-label="CRS features">
        {features.map(({ id, icon: Icon, title }) => <TabsTrigger key={id} value={id} data-feature={id}>
          <Icon size={19} aria-hidden="true"/>{title}<ChevronRight size={16} aria-hidden="true"/>
        </TabsTrigger>)}
      </TabsList>
      <div className="crs-tour-backdrop">
        <Landscape name="hillside" sizes="(max-width: 767px) 95vw, 60vw"/>
        <div className="crs-window">
          <div className="crs-window-top"><ConciergeBell size={19}/> Hospitality CRS <span>Demo data</span></div>
          <div ref={viewport} className="crs-tour-viewport">
            <div className="crs-slides">
              {features.map((feature, i) => <TabsContent key={feature.id} value={feature.id}
                className="crs-slide" forceMount inert={i !== active} aria-hidden={i !== active}>
                <h3>{feature.title}</h3>
                <p>{feature.text}</p>
                <div className="crs-example">
                  <Example id={feature.id} confirmed={confirmed} setConfirmed={setConfirmed} select={selectFromPanel}/>
                </div>
              </TabsContent>)}
            </div>
          </div>
        </div>
      </div>
    </Tabs>
  </section>;
}

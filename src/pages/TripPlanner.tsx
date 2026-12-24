import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useFieldArray, useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { useQuery } from '@tanstack/react-query';
import { ArrowDown, ArrowUp, ArrowUpRight, Plus, Trash2 } from 'lucide-react';
import { PublicMarketplaceShell } from '@/components/dds';
import { TripRequestWizard, type TripDraft } from '@/components/marketplace/TripRequestWizard';
import { MarketplaceMobileBottomBar } from '@/components/marketplace/MarketplaceMobileBottomBar';
import { Landscape } from '@/components/marketplace/ValleyScenes';
import SeoMeta from '@/components/SeoMeta';
import { API_BASE_URL } from '@/lib/api';
import { localDay, market, todayInMarket, useLocale } from '@/lib/storefront';
import { useCurrency } from '@/contexts/CurrencyContext';
import { useMarketplace } from '@/contexts/MarketplaceContext';

const schema = z.object({
  start:z.string().refine(s => !!localDay(s) && s >= todayInMarket(),'Choose a travel date in Kashmir.'),
  adults:z.coerce.number().int().min(1).max(40),
  children:z.coerce.number().int().min(0).max(20),
  accommodation:z.string(), transport:z.string(),
  days:z.array(z.object({ place:z.string().trim().min(2).max(60), plan:z.string().max(90) })).min(1).max(14),
});
type Plan = z.infer<typeof schema>;
type Flight = {offerId:string;airlineName:string;originCode:string;departureTime:string;arrivalTime:string;totalAmount:string;totalCurrency:string};

function Flights({start,adults,origin,onSelect}: {start:string;adults:number;origin:string;onSelect:(offer:Flight)=>void}) {
  const [code,setCode] = useState(origin);
  const {data,isFetching,isError} = useQuery({
    queryKey:['inbound',code,start,adults],
    enabled:/^[A-Z]{3}$/.test(code) && code !== 'SXR' && !!localDay(start) && start >= todayInMarket() && adults > 0 && adults <= 40,
    staleTime:60000,retry:false,
    queryFn:async ({signal}) => {
      const qs = new URLSearchParams({origin:code,destination:'SXR',date:start,adults:String(adults)});
      const res = await fetch(`${API_BASE_URL}/flights/search?${qs}`,{signal});
      if (!res.ok) throw new Error('Flights unavailable');
      const result = await res.json();
      return (result.isSimulation || !Array.isArray(result.offers) ? [] : result.offers) as Flight[];
    },
  });
  return <div className="space-y-4 my-8">
    <h2 className="text-2xl">Srinagar (SXR) Inbound Flight Results</h2>
    <label>Departure airport code<input value={code} maxLength={3} onChange={e=>setCode(e.target.value.toUpperCase())}/></label>
    <p role="status">{isFetching ? 'Checking flights…' : isError ? 'Flights unavailable right now.' : !data ? 'Choose a date and a three-letter airport code.' : !data.length ? 'No live fares available for this search.' : 'Adult fares only. Ask your planner to check the full party.'}</p>
    {data?.slice(0,6).map(f => <button key={f.offerId} type="button" className="kc-outline w-full" onClick={()=>onSelect(f)}>
      {f.airlineName} · {f.originCode} {f.departureTime?.slice(11,16)} → SXR {f.arrivalTime?.slice(11,16)}
      {Number(f.totalAmount) > 0 && ` · ${f.totalCurrency} ${Number(f.totalAmount).toLocaleString('en-IN')}`} <Plus size={16}/>
    </button>)}
  </div>;
}

export default function TripPlanner() {
  const [params] = useSearchParams();
  const {t} = useLocale();
  const {wishlist} = useMarketplace();
  const {formatPrice} = useCurrency();
  const [draft,setDraft] = useState<TripDraft | null>(null);
  const [withFlights,setWithFlights] = useState(params.get('flights') === 'true');
  const [flight,setFlight] = useState<Flight | null>(null);
  const startDate = params.get('checkIn') || params.get('date') || todayInMarket(new Date(Date.now()+7*86400000));
  const destination = params.get('destination') || 'Srinagar';
  const {register,control,watch,handleSubmit,formState:{errors}} = useForm<Plan>({
    resolver:zodResolver(schema),
    defaultValues:{
      start:startDate,adults:Number(params.get('adults') || params.get('travelers') || 2),children:Number(params.get('children') || 0),
      accommodation:'Flexible',transport:'Flexible',days:[{place:destination,plan:''}],
    },
  });
  const {fields,append,remove,move} = useFieldArray({control,name:'days'});
  const [start,adults] = watch(['start','adults']);
  function request(plan: Plan) {
    const stops = [...new Set(plan.days.map(d => d.place))].join(', ');
    setDraft({
      destination:stops.length <= 120 ? stops : plan.days[0].place,
      duration:`${plan.days.length} days`,adults:plan.adults,children:plan.children,checkIn:plan.start,accommodation:plan.accommodation,
      notes:[...plan.days.map((day,i) => `Day ${i+1}: ${day.place}${day.plan ? ` — ${day.plan}` : ''}`),
        `Transport: ${plan.transport}. Stay: ${plan.accommodation}.`,
        flight && withFlights ? `Check ${flight.airlineName} ${flight.originCode} to SXR ${flight.departureTime}` : '',
      ].filter(Boolean).join('\n'),
    });
  }
  return <PublicMarketplaceShell bottomBar={<MarketplaceMobileBottomBar/>}>
    <SeoMeta title="Plan a Kashmir trip" description="Build a day-by-day itinerary and request a local quote."/>
    <div className="kc-wrap kc-planner">
      <aside>
        <Landscape name="chinar" priority sizes="(min-width:900px) 36vw,90vw" />
        <h1 className="kc-title">{t('Plan my trip','यात्रा बनाएं')}</h1>
        <p>{t('Choose where to spend each day. A local planner can check availability and send you a price for the whole trip.','हर दिन की मंज़िल चुनें। स्थानीय विशेषज्ञ उपलब्धता और कीमत की जानकारी भेजेंगे।')}</p>
        <Link className="kc-link" to="/explore">Browse listings <ArrowUpRight size={16}/></Link>
        {wishlist.length > 0 && <h2 className="mt-6 text-xl">Add from saved</h2>}
        {wishlist.filter(w => !!w.titleSnapshot).map(w => <button disabled={fields.length >= 14} className="block text-left py-3" key={`${w.itemType}:${w.itemId}`} type="button" onClick={()=>append({place:'Kashmir',plan:w.titleSnapshot!.slice(0,90)})}>
          + {w.titleSnapshot}{!!w.priceSnapshot && ` · saved at ${formatPrice(w.priceSnapshot)}`}
        </button>)}
      </aside>
      <form onSubmit={handleSubmit(request)}>
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-4" onChange={()=>setFlight(null)}>
          <label className="col-span-2 sm:col-span-1">Start date<input type="date" min={todayInMarket()} required {...register('start')}/></label>
          <label>Adults<input type="number" min={1} max={40} required {...register('adults',{valueAsNumber:true})}/></label>
          <label>Children<input type="number" min={0} max={20} required {...register('children',{valueAsNumber:true})}/></label>
          <label>Stay<select {...register('accommodation')}>{['Flexible','Hotel','Houseboat','Homestay','Mix of stays'].map(s=><option key={s}>{s}</option>)}</select></label>
          <label>Transport<select {...register('transport')}>{['Flexible','Sedan','SUV','Minibus','Own transport'].map(s=><option key={s}>{s}</option>)}</select></label>
        </div>
        <button type="button" className="kc-link mt-3" onClick={()=>setWithFlights(!withFlights)}>{withFlights ? 'Hide flights' : 'Check inbound flights'}</button>
        {withFlights && <Flights start={start} adults={adults} origin={(params.get('origin') || 'DEL').toUpperCase()} onSelect={setFlight}/>}
        {withFlights && flight && <button className="kc-link" type="button" onClick={()=>setFlight(null)}>Remove {flight.airlineName} · {flight.originCode} → SXR</button>}
        <datalist id="kc-places">{market.destinations.map(place=><option key={place}>{place}</option>)}</datalist>
        {fields.map((d,i) => <div className="kc-stop" key={d.id}>
          <div className="flex justify-between items-center">
            <h2 className="text-xl">Day {i+1}</h2>
            <div className="flex">
              <button type="button" disabled={!i} aria-label={`Move day ${i+1} up`} onClick={()=>move(i,i-1)}><ArrowUp/></button>
              <button type="button" disabled={i===fields.length-1} aria-label={`Move day ${i+1} down`} onClick={()=>move(i,i+1)}><ArrowDown/></button>
              <button type="button" disabled={fields.length===1} aria-label={`Remove day ${i+1}`} onClick={()=>remove(i)}><Trash2/></button>
            </div>
          </div>
          <label>Destination<input list="kc-places" minLength={2} maxLength={60} required {...register(`days.${i}.place`)} /></label>
          <label>Plans<input placeholder="A shikara ride, a guided walk…" maxLength={90} {...register(`days.${i}.plan`)} /></label>
        </div>)}
        {Object.keys(errors).length > 0 && <p role="alert">Check the date, guests and destinations.</p>}
        <div className="flex flex-wrap justify-between gap-4 mt-5">
          <button className="kc-outline" type="button" disabled={fields.length>=14} onClick={()=>append({place:'',plan:''})}><Plus size={16}/>Add a day</button>
          <button type="submit" className="kc-pill">Review quote request <ArrowUpRight size={18}/></button>
        </div>
      </form>
    </div>
    <TripRequestWizard open={!!draft} onOpenChange={open=>!open && setDraft(null)} draft={draft || undefined} />
  </PublicMarketplaceShell>;
}

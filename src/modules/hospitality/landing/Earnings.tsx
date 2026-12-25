import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { animate, m, useInView, useMotionValue, useReducedMotion, useTransform } from 'motion/react';
import { RotateCcw } from 'lucide-react';
import { Slider } from '@/components/ui/slider';
import { Skeleton } from '@/components/ui/skeleton';
import { useCurrency } from '@/contexts/CurrencyContext';
import type { PartnerPublication } from './publication';

const RevenueChart = lazy(() => import('./RevenueChart'));
const fields = [
  { key: 'rooms', title: 'Rooms listed', min: 2, max: 60, step: 1, unit: '' },
  { key: 'rate', title: 'Average nightly rate', min: 2500, max: 45000, step: 500, unit: '₹' },
  { key: 'occupancy', title: 'Occupancy', min: 20, max: 95, step: 1, unit: '%' },
] as const;
const defaults = { rooms: 12, rate: 8500, occupancy: 68 };

function Adjustment({ field, value, change }: {
  field: (typeof fields)[number]; value: number; change: (value: number) => void;
}) {
  const { key, title, min, max, step, unit } = field;
  const [draft, setDraft] = useState<string | null>(null);
  const valid = (n: number) => Number.isInteger(n) && n >= min && n <= max && (n-min) % step === 0;
  const invalid = draft !== null && !valid(Number(draft));
  const id = `crs-${key}`;
  return <div className="crs-adjust">
    <div className="crs-input-row">
      <label htmlFor={id} id={`${id}-label`}>{title}{unit && <span className="sr-only"> ({unit === '₹' ? 'INR' : 'percent'})</span>}</label>
      <div className="crs-number">
        {unit === '₹' && <span aria-hidden="true">₹</span>}
        <input id={id} type="number" inputMode="numeric" value={draft ?? value} min={min} max={max} step={step}
          aria-invalid={invalid} aria-describedby={invalid ? `${id}-hint` : undefined}
          onChange={event => {
            setDraft(event.currentTarget.value);
            if (valid(event.currentTarget.valueAsNumber)) change(event.currentTarget.valueAsNumber);
          }}
          onKeyDown={event => { if (event.key === 'Enter' || event.key === 'Escape') event.currentTarget.blur(); }}
          onBlur={() => setDraft(null)}/>
        {unit === '%' && <span aria-hidden="true">%</span>}
      </div>
    </div>
    {invalid && <p id={`${id}-hint`}>Use {min}–{max}{step > 1 ? ` in steps of ₹${step}` : ''}. Showing the last valid value.</p>}
    <Slider className="crs-slider" min={min} max={max} step={step} value={[value]}
      aria-labelledby={`${id}-label`} onValueChange={([n]) => { setDraft(null); change(n); }}/>
  </div>;
}

function Amount({ value }: { value: number }) {
  const { formatPrice } = useCurrency();
  const reduced = useReducedMotion();
  const amount = useMotionValue(value);
  const output = useTransform(amount, n => formatPrice(Math.round(n), { decimals: 0 }));
  useEffect(() => {
    if (reduced) { amount.set(value); return; }
    const animation = animate(amount, value, { duration: .24, ease: 'easeOut' });
    return () => animation.stop();
  }, [value, reduced, amount]);
  return <><m.span aria-hidden="true">{output}</m.span><span className="sr-only">{formatPrice(value, { decimals: 0 })}</span></>;
}

export default function Earnings({ commission }: Pick<PartnerPublication, 'commission'>) {
  const [inputs, setInputs] = useState(defaults);
  const [annual, setAnnual] = useState(false);
  const [enteredRate, setEnteredRate] = useState<string | null>(null);
  const chart = useRef<HTMLDivElement>(null);
  const nearChart = useInView(chart, { once: true, margin: '360px 0px' });
  const { formatPrice, currency } = useCurrency();
  const price = (n: number) => formatPrice(n, { decimals: 0 });
  const rate = enteredRate ?? (commission ? String(commission.percent) : '');
  const invalidRate = rate !== '' && (!/^\d{1,3}(\.\d{1,2})?$/.test(rate) || Number(rate) > 100);
  const percent = rate === '' || invalidRate ? null : Number(rate);
  const months = annual ? 12 : 1;
  // Keep the original 30-night model. Annual projections repeat a rounded
  // month so that the reported commission and net always add up to gross.
  const monthlyGross = (occupancy: number) => Math.round(inputs.rooms * 30 * (occupancy / 100) * inputs.rate);
  const monthly = monthlyGross(inputs.occupancy);
  const gross = monthly * months;
  const net = percent === null ? null : Math.round(monthly * ((100 - percent) / 100)) * months;
  const comparisons = [...new Set([20, 35, 50, 65, 80, 95, inputs.occupancy])].sort((a,b) => a-b)
    .map(occupancy => ({ occupancy, gross: monthlyGross(occupancy) * months }));

  return <section id="earnings" className="kc-section crs-earnings" aria-labelledby="earning-title">
    <div className="kc-wrap kc-grid">
      <div className="crs-assumptions">
        <h2 id="earning-title">Discover Your <em>Earning Potential.</em></h2>
        <p>Adjust the room count, nightly rate and occupancy to estimate booking revenue.</p>
        {fields.map(field => <Adjustment key={field.key} field={field} value={inputs[field.key]}
          change={n => setInputs(current => ({ ...current, [field.key]: n }))}/>)}
        <div className="crs-input-row crs-commission">
          <label htmlFor="crs-commission">Platform commission (%)</label>
          <div className="crs-number">
            <input type="number" inputMode="decimal" id="crs-commission" min="0" max="100" step="0.01"
              aria-invalid={invalidRate} aria-describedby="crs-rate-hint" value={rate} placeholder="Rate"
              onChange={event => setEnteredRate(event.currentTarget.value)}/><span aria-hidden="true">%</span>
          </div>
        </div>
        <p id="crs-rate-hint">
          {invalidRate ? 'Enter 0–100, with up to two decimal places.' :
            commission && enteredRate === null ? <>Using the <a href={commission.termsUrl} target="_blank" rel="noreferrer">published rate</a>. Your contract may differ.</> :
            'Optional. Enter the percentage in your agreement to estimate your net settlement.'}
        </p>
        <button className="crs-reset" onClick={() => { setInputs(defaults); setEnteredRate(null); setAnnual(false); }}>
          <RotateCcw size={15}/> Reset example
        </button>
      </div>
      <div className="crs-statement">
        <div className="crs-statement-head">
          <h3>Revenue estimate</h3>
          <div className="crs-choice" role="group" aria-label="Projection period">
            <button onClick={() => setAnnual(false)} aria-pressed={!annual}>Monthly</button>
            <button onClick={() => setAnnual(true)} aria-pressed={annual}>Annual</button>
          </div>
        </div>
        <div className="crs-gross">
          <p>Gross booking value · {annual ? '12 months' : '30 nights'}</p>
          <strong><Amount key={currency} value={gross}/></strong>
        </div>
        <div ref={chart} className="crs-chart">
          <p>Gross bookings by occupancy</p>
          <div className="crs-plot">
            {nearChart && <Suspense fallback={<Skeleton className="h-full"/>}>
              <RevenueChart comparisons={comparisons} selected={inputs.occupancy}/>
            </Suspense>}
          </div>
          <details>
            <summary>Compare occupancy levels</summary>
            <table>
              <caption className="sr-only">Gross {annual ? 'annual' : 'monthly'} bookings at different occupancy levels</caption>
              <thead><tr><th>Occupancy</th><th>Gross value</th></tr></thead>
              <tbody>{comparisons.map(c => <tr key={c.occupancy}>
                <th scope="row">{c.occupancy}%{c.occupancy === inputs.occupancy && ' · selected'}</th><td>{price(c.gross)}</td>
              </tr>)}</tbody>
            </table>
          </details>
        </div>
        <dl aria-live="polite" aria-atomic="true">
          <div><dt>Platform commission{percent !== null && ` (${percent}%)`}</dt>
            <dd>{net === null ? 'Rate required' : price(gross-net)}</dd></div>
          <div><dt>Net property settlement</dt><dd>{net === null ? '—' : price(net)}</dd></div>
        </dl>
        <p className="crs-terms">Estimates only. Each month uses 30 nights at a constant rate and occupancy. Excludes taxes, cancellations and other charges. {currency !== 'INR' && `Rates are entered in INR and displayed in ${currency} for comparison.`}</p>
      </div>
    </div>
  </section>;
}

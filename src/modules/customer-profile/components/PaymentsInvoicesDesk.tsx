import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import type { CustomerBooking } from '../types';

interface PaymentsInvoicesDeskProps {
  bookings: CustomerBooking[];
  onViewInvoice: (booking: CustomerBooking) => void;
}

export function PaymentsInvoicesDesk({ bookings, onViewInvoice }: PaymentsInvoicesDeskProps) {
  const [query,setQuery] = useState('');
  const [status,setStatus] = useState('');
  const filtered = bookings.filter(b => (!status || status === b.status) &&
    `${b.id} ${b.itemName}`.toLowerCase().includes(query.trim().toLowerCase()));
  return <section className="space-y-5 text-left text-white">
    <h2 className="text-2xl font-semibold">Payments and bookings</h2>
    <p>Open an accepted proposal to review the amount due and pay through the payment provider. For an invoice, contact your operator.</p>
    <Link to="/profile?tab=proposals" className="kc-link">Review proposals</Link>
    <div className="flex flex-wrap gap-3">
      <Input type="search" className="max-w-sm bg-slate-900 text-white" aria-label="Find a booking" placeholder="Search by trip or reference" value={query} onChange={e=>setQuery(e.target.value)}/>
      <select className="bg-slate-900 rounded-lg p-2" aria-label="Booking status" value={status} onChange={e=>setStatus(e.target.value)}>
        <option value="">All statuses</option>
        {[...new Set(bookings.map(b=>b.status))].map(s=><option key={s}>{s}</option>)}
      </select>
    </div>
    {!filtered.length && <p role="status">No matching bookings.</p>}
    {filtered.map(booking => <article key={booking.id} className="flex flex-wrap items-center justify-between gap-4 border-t border-white/20 py-5">
      <div>
        <h3 className="font-semibold">{booking.itemName}</h3>
        <p className="text-sm">{booking.paymentUnderReview ? 'Payment under review' : booking.status} · Booking amount ₹{booking.totalAmount.toLocaleString('en-IN')}</p>
        {booking.details?.amountReceived > 0 && <p className="text-sm">Received ₹{Number(booking.details.amountReceived).toLocaleString('en-IN')}</p>}
        {booking.details?.amountRefunded > 0 && <p className="text-sm">Refunded ₹{Number(booking.details.amountRefunded).toLocaleString('en-IN')}</p>}
        <p className="break-all text-sm text-white/75">{booking.id}</p>
      </div>
      <div className="flex flex-wrap items-center gap-3">
        {booking.details?.inquiryId && <Link reloadDocument className="kc-link" to={`/itinerary/${encodeURIComponent(booking.details.inquiryId)}`}>View status</Link>}
        <Button variant="gold" onClick={()=>onViewInvoice(booking)}>Booking summary</Button>
      </div>
    </article>)}
  </section>;
}

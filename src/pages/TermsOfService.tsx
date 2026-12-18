import React from 'react';
import Navbar from '@/components/layout/Navbar';
import Footer from '@/components/layout/Footer';
import FloatingActions from '@/components/layout/FloatingActions';
import { ShieldCheck, FileCheck, AlertCircle, RefreshCw } from 'lucide-react';
import SeoMeta from '@/components/SeoMeta';

export default function TermsOfService() {
  return (
    <div className="min-h-screen bg-[var(--dds-bg-canvas)] text-[var(--dds-ink-primary)] flex flex-col font-sans dds-transition">
      <SeoMeta 
        title="Terms of Service & Booking Protocols - The Kashmir Curators"
        description="Official reservation terms, cancellation policies, weather rerouting guidelines, and ground execution standards of The Kashmir Curators."
      />
      <Navbar />

      <main className="flex-1 pt-28 pb-20 md:pt-36 md:pb-24">
        <div className="container mx-auto px-4 sm:px-6 max-w-4xl">
          <p className="inline-flex items-center gap-2 text-[11px] font-mono uppercase tracking-[0.2em] text-[var(--dds-accent-saffron-ink)] font-semibold mb-3">
            <FileCheck className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Fair Booking & Valley Operations Protocols</span>
          </p>

          <h1 className="dds-editorial-title text-4xl sm:text-5xl text-[var(--dds-ink-primary)] mb-3">
            Terms of Service
          </h1>
          <p className="text-xs text-[var(--dds-ink-muted)] mb-8 font-mono">
            Effective Date: January 1, 2026 · Governed by J&K Tourism Regulations
          </p>

          <div className="space-y-8 bg-[var(--dds-bg-surface)] p-6 sm:p-10 rounded-2xl border dds-hairline shadow-[var(--dds-shadow-raised)] text-[var(--dds-ink-secondary)] text-sm leading-relaxed">
            <section className="space-y-3">
              <h2 className="text-lg font-bold text-[#111439] dark:text-white">1. Reservation & Deposit Policy</h2>
              <p>
                To reserve verified accommodation (luxury houseboats, alpine ski chalets) and guarantee dedicated 4x4 mountain vehicles, a 30% advance deposit is required upon itinerary approval. The remaining balance is payable upon airport arrival or check-in, as indicated on your formal itinerary invoice.
              </p>
            </section>

            <section className="space-y-3">
              <h2 className="text-lg font-bold text-[#111439] dark:text-white">2. Free Cancellation & Refund Window</h2>
              <ul className="list-disc pl-5 space-y-1.5 text-xs text-slate-600 dark:text-white/70">
                <li><strong>7+ Days Prior to Arrival:</strong> 100% full refund with zero cancellation penalties.</li>
                <li><strong>3 to 6 Days Prior to Arrival:</strong> 50% refund or 100% full credit voucher redeemable within 12 calendar months.</li>
                <li><strong>Under 72 Hours:</strong> Advance deposit applied to non-refundable hotel room holding charges; reschedule options available subject to property availability.</li>
              </ul>
            </section>

            <section className="space-y-3">
              <h2 className="text-lg font-bold text-[#111439] dark:text-white">3. Mountain Weather & Force Majeure Flex-Shield</h2>
              <p>
                High-altitude alpine weather in Kashmir is dynamic. In the event of unexpected snow closures (e.g. Zojila Pass, Sinthan Top, or NH-44 highway blockades), our 24/7 ground desk immediately provides alternative scenic routes (such as Doodhpathri, Yusmarg, or Old Srinagar artisan quarters) at zero extra vehicle surcharge.
              </p>
            </section>

            <section className="space-y-3">
              <h2 className="text-lg font-bold text-[#111439] dark:text-white">4. Chauffeur Standards & Guest Safety Guarantee</h2>
              <p>
                Every driver in our fleet is verified, licensed by the J&K Transport Department, and trained in high-altitude snow chains and defensive mountain driving. Vehicles are equipped with GPS, snow chains during winter months, and first-aid kits.
              </p>
            </section>

            <section className="space-y-3">
              <h2 className="text-lg font-bold text-[#111439] dark:text-white">5. Governing Law & Dispute Resolution</h2>
              <p>
                All agreements, bookings, and operations are governed by the laws of Jammu & Kashmir and India. Any disputes are subject to the jurisdiction of courts in Srinagar, J&K.
              </p>
            </section>
          </div>
        </div>
      </main>

      <Footer />
      <FloatingActions />
    </div>
  );
}

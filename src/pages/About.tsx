import React from 'react';
import { Link } from 'react-router-dom';
import { 
  Sparkles, ShieldCheck, Award, CheckCircle2, MapPin, 
  Phone, Mail, Compass, Star, Users, ArrowRight, Clock, Building2
} from 'lucide-react';
import Navbar from '@/components/layout/Navbar';
import Footer from '@/components/layout/Footer';
import FloatingActions from '@/components/layout/FloatingActions';
import { Button } from '@/components/ui/button';
import { useLeadCapture } from '@/contexts/LeadCaptureContext';
import SeoMeta from '@/components/SeoMeta';

export default function About() {
  const { openLeadModal, openCallbackModal } = useLeadCapture();

  return (
    <div className="min-h-screen bg-[var(--dds-bg-canvas)] text-[var(--dds-ink-primary)] flex flex-col font-sans dds-transition">
      <SeoMeta 
        title="About The Kashmir Curators - Native Luxury Travel Atelier & Direct DMC"
        description="Learn about Kashmir Curators. Hand-crafting bespoke high-altitude luxury expeditions, heritage houseboat retreats on Nigeen Lake, and contracted B2B ground operations since 2012."
      />
      <Navbar />

      <main className="flex-1">
        {/* Hero Section */}
        <section className="relative pt-28 pb-16 md:pt-32 md:pb-20 border-b border-white/10 bg-[#090F0D] text-[#FAF9F6] dds-os-grid-bg">
          <div className="max-w-[1440px] mx-auto px-4 sm:px-6 lg:px-8 grid grid-cols-1 lg:grid-cols-12 gap-8 items-end">
            <div className="lg:col-span-8 space-y-4">
              <p className="inline-flex items-center gap-2 text-[11px] font-mono uppercase tracking-[0.2em] text-[#E4B169] font-semibold">
                <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
                <span>01 / Heritage · Direct Ground Operating System</span>
              </p>

              <h1
                className="dds-os-display text-[#FAF9F6] uppercase leading-[0.94]"
                style={{ fontSize: 'clamp(2.5rem, 5vw + 0.6rem, 4.75rem)' }}
              >
                About Kashmir Curators<span className="text-[#E4B169]">.</span>
              </h1>

              <p className="text-white/75 text-base md:text-lg max-w-2xl leading-relaxed">
                A Srinagar-based travel atelier and direct ground operating system uniting boutique hospitality, verified 4x4 fleets, and curated valley expeditions since 2012.
              </p>
            </div>

            <div className="lg:col-span-4 flex flex-wrap lg:flex-col lg:items-end gap-2.5 text-xs font-mono uppercase tracking-[0.12em]">
              <span className="inline-flex items-center gap-2 px-3 py-1.5 rounded-lg border border-white/15 bg-white/5 text-emerald-300">
                <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" /> J&amp;K Tourism Approved
              </span>
              <span className="inline-flex items-center gap-2 px-3 py-1.5 rounded-lg border border-white/15 bg-white/5 text-[#E4B169]">
                <Award className="w-3.5 h-3.5" aria-hidden="true" /> IATO &amp; TAAI Certified
              </span>
            </div>
          </div>
        </section>

        {/* Narrative & Pillars */}
        <section className="max-w-[1440px] mx-auto px-4 sm:px-6 lg:px-8 py-14 md:py-20">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start mb-16">
            <div className="lg:col-span-6 space-y-5">
              <div className="inline-flex items-center gap-2 text-[var(--dds-accent-saffron-ink)] text-[11px] font-mono font-semibold uppercase tracking-[0.18em]">
                <Compass className="w-4 h-4" aria-hidden="true" />
                <span>02 / Native Custodians of the Valley</span>
              </div>
              <h2 className="dds-os-display text-3xl md:text-4xl text-[var(--dds-ink-primary)] leading-[1.02]">
                Not Middlemen.{' '}
                <span className="text-[var(--dds-brand-primary)] dark:text-[#E4B169]">
                  Direct Valley Ground Execution.
                </span>
              </h2>
              <p className="text-[var(--dds-ink-secondary)] text-sm md:text-base leading-relaxed">
                Most travel agencies outsource their guests to third-party sub-contractors once they arrive at Srinagar Airport. Kashmir Curators operates with dedicated ground assets: inspected heritage houseboats on Nigeen Lake, contracted alpine ski chalets in Gulmarg, and a private fleet of snow-chained 4x4 vehicles.
              </p>
              <p className="text-[var(--dds-ink-secondary)] text-sm md:text-base leading-relaxed">
                When weather shifts, mountain passes freeze, or flights are rescheduled, our senior operations desk is physically present on-ground to reroute and protect every minute of your journey.
              </p>

              <div className="pt-2 flex flex-wrap gap-3">
                <Button
                  onClick={() => openLeadModal({ sourceCta: 'ABOUT_CURATE_TRIP' })}
                  className="h-11 px-6 rounded-lg bg-[#090F0D] hover:bg-[#163D32] dark:bg-[#C68B3C] dark:hover:bg-[#D59A49] text-[#FAF9F6] dark:text-[#090F0D] font-bold text-xs uppercase tracking-[0.12em]"
                >
                  <Sparkles className="w-3.5 h-3.5 mr-2" aria-hidden="true" />
                  <span>Curate My Kashmir Trip</span>
                </Button>
                <Button
                  onClick={() => openCallbackModal({ sourceCta: 'ABOUT_EXPERT' })}
                  variant="outline"
                  className="h-11 px-5 rounded-lg border-[var(--dds-border-strong)] text-[var(--dds-ink-primary)] font-semibold text-xs uppercase tracking-[0.12em]"
                >
                  <span>Request Callback</span>
                </Button>
              </div>
            </div>

            <div className="lg:col-span-6 grid grid-cols-2 gap-3.5">
              {[
                { val: '12+', label: 'Years Operating', desc: 'Private Kashmir journeys executed since 2012.' },
                { val: '100%', label: 'Transparent Tariffs', desc: 'Zero hidden union surcharges, permits, or tolls.' },
                { val: '24/7', label: 'SOS Ground Desk', desc: 'Direct concierge liaison reachable throughout.' },
                { val: '400+', label: 'B2B Partners', desc: 'Contracted wholesale ground provider across India.' },
              ].map((stat, idx) => (
                <div
                  key={stat.label}
                  className="p-5 sm:p-6 rounded-xl bg-[var(--dds-bg-surface)] border border-[var(--dds-border-strong)] space-y-2.5"
                >
                  <span className="font-mono text-[10px] text-[var(--dds-accent-saffron-ink)] font-semibold">
                    {String(idx + 1).padStart(2, '0')}
                  </span>
                  <div className="dds-os-display text-3xl sm:text-4xl text-[var(--dds-ink-primary)] tabular-nums">
                    {stat.val}
                  </div>
                  <h3 className="font-semibold text-[var(--dds-ink-primary)] text-sm">{stat.label}</h3>
                  <p className="text-xs text-[var(--dds-ink-muted)] leading-relaxed">{stat.desc}</p>
                </div>
              ))}
            </div>
          </div>

          {/* HQ Liaison Section */}
          <div className="p-6 sm:p-10 rounded-2xl bg-[#090F0D] text-[#FAF9F6] border border-white/15 dds-os-grid-bg">
            <div className="max-w-2xl mb-8 pb-5 border-b border-white/10">
              <span className="text-[11px] font-mono tracking-[0.18em] text-[#E4B169] uppercase font-semibold">
                03 / Valley Headquarters
              </span>
              <h3 className="dds-os-display text-2xl md:text-3xl text-[#FAF9F6] mt-1">
                Official Ground Liaison
              </h3>
              <p className="text-xs md:text-sm text-white/70 mt-2">
                Administrative headquarters established in Jammu &amp; Kashmir, with operations units active at Srinagar Airport, Dal Lake, Gulmarg, and Pahalgam.
              </p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <div className="flex items-start gap-3.5 p-5 rounded-xl bg-[#101916] border border-white/15">
                <MapPin className="w-5 h-5 text-[#E4B169] shrink-0 mt-0.5" aria-hidden="true" />
                <div>
                  <h4 className="text-xs font-mono uppercase tracking-[0.12em] text-white/60">Registered Office</h4>
                  <p className="text-sm text-[#FAF9F6] mt-1.5 leading-relaxed">
                    Watergam, Rafiabad, Sopore,<br />Jammu &amp; Kashmir 193303
                  </p>
                </div>
              </div>

              <div className="flex items-start gap-3.5 p-5 rounded-xl bg-[#101916] border border-white/15">
                <Phone className="w-5 h-5 text-emerald-400 shrink-0 mt-0.5" aria-hidden="true" />
                <div>
                  <h4 className="text-xs font-mono uppercase tracking-[0.12em] text-white/60">Concierge Helpline</h4>
                  <a href="tel:+919103798448" className="text-sm font-mono text-[#FAF9F6] hover:text-[#E4B169] block mt-1.5 font-semibold">
                    +91 91037 98448
                  </a>
                  <span className="text-[11px] text-emerald-300 font-mono block mt-1">24 Hours / 7 Days</span>
                </div>
              </div>

              <div className="flex items-start gap-3.5 p-5 rounded-xl bg-[#101916] border border-white/15">
                <Mail className="w-5 h-5 text-[#E4B169] shrink-0 mt-0.5" aria-hidden="true" />
                <div>
                  <h4 className="text-xs font-mono uppercase tracking-[0.12em] text-white/60">Correspondence</h4>
                  <a href="mailto:Zahidreyaz44123@gmail.com" className="text-sm text-[#FAF9F6] hover:text-[#E4B169] block mt-1.5 font-semibold break-all">
                    Zahidreyaz44123@gmail.com
                  </a>
                  <span className="text-[11px] text-white/55 font-mono block mt-1">Avg response &lt; 30 mins</span>
                </div>
              </div>
            </div>
          </div>
        </section>
      </main>

      <Footer />
      <FloatingActions />
    </div>
  );
}

import React from 'react';
import Navbar from '@/components/layout/Navbar';
import Footer from '@/components/layout/Footer';
import FloatingActions from '@/components/layout/FloatingActions';
import { ShieldCheck, Lock, Eye, FileText, CheckCircle2 } from 'lucide-react';
import SeoMeta from '@/components/SeoMeta';

export default function PrivacyPolicy() {
  return (
    <div className="min-h-screen bg-[var(--dds-bg-canvas)] text-[var(--dds-ink-primary)] flex flex-col font-sans dds-transition">
      <SeoMeta 
        title="Privacy Policy - The Kashmir Curators"
        description="Official privacy policy and guest data protection framework of The Kashmir Curators."
      />
      <Navbar />

      <main className="flex-1 pt-28 pb-20 md:pt-36 md:pb-24">
        <div className="container mx-auto px-4 sm:px-6 max-w-4xl">
          <p className="inline-flex items-center gap-2 text-[11px] font-mono uppercase tracking-[0.2em] text-[var(--dds-accent-saffron-ink)] font-semibold mb-3">
            <Lock className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Data Governance & Guest Confidentiality</span>
          </p>

          <h1 className="dds-editorial-title text-4xl sm:text-5xl text-[var(--dds-ink-primary)] mb-3">
            Privacy Policy
          </h1>
          <p className="text-xs text-[var(--dds-ink-muted)] mb-8 font-mono">
            Effective Date: January 1, 2026 · Last Reviewed: December 2026
          </p>

          <div className="space-y-8 bg-[var(--dds-bg-surface)] p-6 sm:p-10 rounded-2xl border dds-hairline shadow-[var(--dds-shadow-raised)] text-[var(--dds-ink-secondary)] text-sm leading-relaxed">
            <section className="space-y-3">
              <h2 className="text-lg font-bold text-[#111439] dark:text-white">1. Commitment to Privacy</h2>
              <p>
                The Kashmir Curators ("we", "our", or "us") respects your confidentiality and personal privacy. This Privacy Policy details how we collect, utilize, and protect your information when booking custom holiday itineraries, heritage houseboats, and private chauffeur transfers across Jammu & Kashmir.
              </p>
            </section>

            <section className="space-y-3">
              <h2 className="text-lg font-bold text-[#111439] dark:text-white">2. Information We Collect</h2>
              <p>We only collect information strictly required to coordinate your on-ground travel services:</p>
              <ul className="list-disc pl-5 space-y-1.5 text-xs text-slate-600 dark:text-white/70">
                <li>Primary traveler contact details: Full Name, WhatsApp/Phone Number, Email Address.</li>
                <li>Travel parameters: Arrival date, duration, preferred accommodation standard, party size.</li>
                <li>Regulatory identity documentation: Government ID proof (Aadhaar, Passport) strictly required for inner-line border permits (Gurez, Bangus), Gulmarg Gondola security clearances, and mandatory hotel police registers.</li>
              </ul>
            </section>

            <section className="space-y-3">
              <h2 className="text-lg font-bold text-[#111439] dark:text-white">3. Zero Spam & WhatsApp Protocol</h2>
              <p>
                We do not sell, rent, or lease your personal data to marketing telemarketers or third-party aggregators. Your phone number is utilized solely by your assigned senior trip curator and designated mountain chauffeur for duty updates, airport arrival greetings, and urgent weather advisories.
              </p>
            </section>

            <section className="space-y-3">
              <h2 className="text-lg font-bold text-[#111439] dark:text-white">4. Payment Security & Banking Compliance</h2>
              <p>
                All digital transactions are processed through RBI-authorized payment gateways utilizing 256-bit bank-grade SSL encryption. Payment QR codes are generated exclusively on our own servers — payment URLs are never sent to third-party QR image hosts. The Kashmir Curators never stores or has access to your credit card CVV, net-banking passwords, or UPI PINs.
              </p>
            </section>

            <section className="space-y-3">
              <h2 className="text-lg font-bold text-[#111439] dark:text-white">5. Your DPDP Act 2023 &amp; GDPR Rights</h2>
              <p>
                Authenticated travelers may export a copy of their personal data (profile, bookings, wishlist, reviews, and customer-safe itinerary records) or request irreversible account anonymization directly through our authenticated self-serve endpoints or by contacting our privacy desk.
              </p>
              <ul className="list-disc pl-5 space-y-1.5 text-xs text-slate-600 dark:text-white/70">
                <li><strong>Right to Access / Export:</strong> Request a machine-readable JSON copy of your records.</li>
                <li><strong>Right to Erasure:</strong> Permanently anonymize your profile and sign out active sessions; statutory tax/accounting ledger records are retained strictly without personal identifiers.</li>
                <li><strong>Right to Rectification &amp; Grievance Redressal:</strong> Contact our Data Protection Officer below for response within 7 business days.</li>
              </ul>
            </section>

            <section className="space-y-3">
              <h2 className="text-lg font-bold text-[#111439] dark:text-white">6. Contact Our Data Protection Officer</h2>
              <p>
                For any data inquiries, rectification, or removal requests, please reach out directly:
              </p>
              <div className="p-4 rounded-xl bg-slate-50 dark:bg-white/5 border border-slate-200 dark:border-white/5 font-mono text-xs">
                Email: Zahidreyaz44123@gmail.com | Phone: +91 91037 98448<br />
                Address: Kashmir Curators HQ, Watergam, Rafiabad, Sopore, 193303
              </div>
            </section>
          </div>
        </div>
      </main>

      <Footer />
      <FloatingActions />
    </div>
  );
}

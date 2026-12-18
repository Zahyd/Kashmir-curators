import { Link } from 'react-router-dom';
import {
  Mail,
  Phone,
  MapPin,
  Facebook,
  Instagram,
  Twitter,
  Youtube,
  ShieldCheck,
  Globe,
  Headphones,
  Building2,
  Car,
  BedDouble,
} from 'lucide-react';
import { Logo } from '@/components/ui/Logo';
import { useLeadCapture } from '@/contexts/LeadCaptureContext';
import { useCurrency, SUPPORTED_CURRENCIES, CurrencyCode } from '@/contexts/CurrencyContext';
import { useLandingPageContent } from '@/hooks/useLandingPageContent';

const DEFAULT_COLLECTIONS = [
  { label: 'Explore Marketplace', href: '/explore' },
  { label: 'Holiday Packages', href: '/packages' },
  { label: 'Hotels & Houseboats', href: '/hotels' },
  { label: 'Experiences & Activities', href: '/experiences' },
  { label: '4x4 Mountain Transport', href: '/cabs' },
  { label: 'Road Radar & Passes', href: '/travel-status', isLive: true },
  { label: 'Saved Wishlist', href: '/wishlist' },
  { label: 'About Kashmir Curators', href: '/about' },
];

const DEFAULT_GEOGRAPHY = [
  { label: 'Srinagar & Dal Lake', href: '/explore?destination=Srinagar' },
  { label: 'Gulmarg Alpine Slopes', href: '/explore?destination=Gulmarg' },
  { label: 'Pahalgam Lidder Valley', href: '/explore?destination=Pahalgam' },
  { label: 'Sonamarg Glacier Meadow', href: '/explore?destination=Sonamarg' },
  { label: 'Yusmarg Alpine Meadows', href: '/explore?destination=Yusmarg' },
  { label: 'Doodhpathri Pine Valleys', href: '/explore?destination=Doodhpathri' },
];

const B2B_ECOSYSTEM = [
  { label: 'Travel Agency CRM', href: '/agent/landing', icon: Building2 },
  { label: 'Agency Net Pricing', href: '/agent/pricing', icon: Globe },
  { label: 'Hotelier CRS Portal', href: '/hospitality/landing', icon: BedDouble },
  { label: 'Cab Fleet & Driver OS', href: '/driver/landing', icon: Car },
  { label: 'Partner Onboarding', href: '/vendor', icon: ShieldCheck },
];

export default function Footer() {
  const { openCallbackModal } = useLeadCapture();
  const { currency, setCurrency } = useCurrency();
  const { footer: footerInfo, socialMedia: socialLinks } = useLandingPageContent();

  return (
    <footer className="bg-[#0C231B] text-white border-t border-[#1E4D3E] relative overflow-hidden transition-colors">
      <div
        aria-hidden="true"
        className="absolute bottom-0 left-1/2 -translate-x-1/2 w-full h-[460px] opacity-40 pointer-events-none"
        style={{ background: 'radial-gradient(closest-side, rgba(217, 130, 43, 0.14), transparent)' }}
      />

      <div className="container mx-auto px-4 sm:px-6 py-14 md:py-20 relative z-10">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-10 md:gap-8">
          {/* Col 1: Brand Identity */}
          <div className="sm:col-span-2 lg:col-span-4 space-y-6">
            <Link to="/" className="flex items-center group inline-block">
              <Logo className="h-12 sm:h-14 w-auto transition-transform duration-500 group-hover:scale-105" isDarkBg={true} />
              <span className="sr-only">Kashmir Curators Travel Agency Home</span>
            </Link>
            <p className="text-white/60 font-medium leading-relaxed max-w-sm text-xs sm:text-sm">
              {footerInfo.description}
            </p>

            <div className="flex items-center gap-3">
              {socialLinks.facebook && (
                <a
                  href={socialLinks.facebook}
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label="Facebook"
                  className="w-9 h-9 rounded-full bg-white/5 border border-white/10 flex items-center justify-center hover:bg-amber-400 hover:text-black hover:border-amber-400 transition-all duration-300"
                >
                  <Facebook className="h-4 w-4" />
                </a>
              )}
              {socialLinks.instagram && (
                <a
                  href={socialLinks.instagram}
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label="Instagram"
                  className="w-9 h-9 rounded-full bg-white/5 border border-white/10 flex items-center justify-center hover:bg-amber-400 hover:text-black hover:border-amber-400 transition-all duration-300"
                >
                  <Instagram className="h-4 w-4" />
                </a>
              )}
              {socialLinks.twitter && (
                <a
                  href={socialLinks.twitter}
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label="Twitter / X"
                  className="w-9 h-9 rounded-full bg-white/5 border border-white/10 flex items-center justify-center hover:bg-amber-400 hover:text-black hover:border-amber-400 transition-all duration-300"
                >
                  <Twitter className="h-4 w-4" />
                </a>
              )}
              {socialLinks.youtube && (
                <a
                  href={socialLinks.youtube}
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label="YouTube"
                  className="w-9 h-9 rounded-full bg-white/5 border border-white/10 flex items-center justify-center hover:bg-amber-400 hover:text-black hover:border-amber-400 transition-all duration-300"
                >
                  <Youtube className="h-4 w-4" />
                </a>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-3 pt-1">
              <button
                type="button"
                onClick={() => openCallbackModal({ sourceCta: 'FOOTER_CONCIERGE' })}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-amber-400/10 border border-amber-400/25 text-amber-400 hover:bg-amber-400 hover:text-black transition-all text-xs font-black uppercase tracking-wider"
              >
                <Headphones className="w-3.5 h-3.5" />
                <span>Call Ground Concierge</span>
              </button>
            </div>
          </div>

          {/* Col 2: Traveler Suite */}
          <div className="lg:col-span-2 space-y-4">
            <h3 className="text-[10px] font-black uppercase tracking-[0.25em] text-amber-400/90 mb-4">
              Traveler Suite
            </h3>
            <ul className="space-y-3">
              {DEFAULT_COLLECTIONS.map((item) => (
                <li key={item.label}>
                  <Link
                    to={item.href}
                    className="text-xs font-bold text-white/70 hover:text-amber-400 transition-all duration-200 flex items-center gap-2 group"
                  >
                    <span className="w-1.5 h-1.5 rounded-full bg-white/20 group-hover:bg-amber-400 group-hover:scale-125 transition-all" />
                    <span>{item.label}</span>
                    {item.isLive && (
                      <span className="ml-1 px-1.5 py-0.5 rounded text-[8px] font-black uppercase bg-emerald-950/90 text-emerald-300 border border-emerald-400/40">
                        LIVE
                      </span>
                    )}
                  </Link>
                </li>
              ))}
            </ul>
          </div>

          {/* Col 3: Signature Valleys */}
          <div className="lg:col-span-2 space-y-4">
            <h3 className="text-[10px] font-black uppercase tracking-[0.25em] text-amber-400/90 mb-4">
              Signature Valleys
            </h3>
            <ul className="space-y-3">
              {DEFAULT_GEOGRAPHY.map((geo) => (
                <li key={geo.label}>
                  <Link
                    to={geo.href}
                    className="text-xs font-bold text-white/70 hover:text-amber-400 transition-all duration-200 flex items-center gap-2 group"
                  >
                    <span className="w-1.5 h-1.5 rounded-full bg-white/20 group-hover:bg-amber-400 group-hover:scale-125 transition-all" />
                    <span>{geo.label}</span>
                  </Link>
                </li>
              ))}
            </ul>
          </div>

          {/* Col 4: B2B Partner OS */}
          <div className="lg:col-span-2 space-y-4">
            <h3 className="text-[10px] font-black uppercase tracking-[0.25em] text-emerald-400/90 mb-4">
              B2B Partner OS
            </h3>
            <ul className="space-y-3">
              {B2B_ECOSYSTEM.map((item) => {
                const Icon = item.icon;
                return (
                  <li key={item.label}>
                    <Link
                      to={item.href}
                      className="text-xs font-bold text-white/70 hover:text-emerald-400 transition-all duration-200 flex items-center gap-2 group"
                    >
                      <Icon className="w-3.5 h-3.5 text-white/30 group-hover:text-emerald-400 transition-colors shrink-0" />
                      <span>{item.label}</span>
                    </Link>
                  </li>
                );
              })}
            </ul>
          </div>

          {/* Col 5: Valley HQ */}
          <div className="lg:col-span-2 space-y-4">
            <h3 className="text-[10px] font-black uppercase tracking-[0.25em] text-amber-400/90 mb-4">
              Valley HQ
            </h3>
            <ul className="space-y-4">
              <li className="flex items-start gap-2.5 group">
                <div className="w-8 h-8 rounded-lg bg-white/5 border border-white/10 flex items-center justify-center shrink-0 group-hover:border-amber-400/30 transition-colors">
                  <MapPin className="h-3.5 w-3.5 text-amber-400" />
                </div>
                <div>
                  <span className="text-[9px] font-black uppercase tracking-wider text-white/70 block">Headquarters</span>
                  <span className="text-[11px] font-medium text-white/80 leading-relaxed block mt-0.5">
                    {footerInfo.address}
                  </span>
                </div>
              </li>

              <li className="flex items-center gap-2.5 group">
                <div className="w-8 h-8 rounded-lg bg-white/5 border border-white/10 flex items-center justify-center shrink-0 group-hover:border-amber-400/30 transition-colors">
                  <Phone className="h-3.5 w-3.5 text-emerald-400" />
                </div>
                <div>
                  <span className="text-[9px] font-black uppercase tracking-wider text-white/70 block">24/7 Helpline</span>
                  <a
                    href={`tel:${footerInfo.phone.replace(/\s+/g, '')}`}
                    className="text-[11px] font-bold text-white/90 hover:text-amber-400 transition-colors block mt-0.5"
                  >
                    {footerInfo.phone}
                  </a>
                </div>
              </li>

              <li className="flex items-center gap-2.5 group">
                <div className="w-8 h-8 rounded-lg bg-white/5 border border-white/10 flex items-center justify-center shrink-0 group-hover:border-amber-400/30 transition-colors">
                  <Mail className="h-3.5 w-3.5 text-blue-400" />
                </div>
                <div className="min-w-0">
                  <span className="text-[9px] font-black uppercase tracking-wider text-white/70 block">Official Desk</span>
                  <a
                    href={`mailto:${footerInfo.email}`}
                    className="text-[11px] font-bold text-white/90 hover:text-amber-400 transition-colors block mt-0.5 break-all"
                  >
                    {footerInfo.email}
                  </a>
                </div>
              </li>
            </ul>
          </div>
        </div>

        {/* Legal, Currency & Verification Bar */}
        <div className="border-t border-white/10 mt-14 pt-8 flex flex-col lg:flex-row justify-between items-center gap-6">
          <div className="flex flex-col sm:flex-row items-center gap-4 sm:gap-6 order-2 lg:order-1 text-center sm:text-left">
            <p className="text-white/70 text-[11px] font-semibold">
              {footerInfo.copyright} • All Rights Reserved.
            </p>
            <div className="flex items-center gap-5 text-[11px] font-bold text-white/60">
              <Link to="/about" className="hover:text-amber-400 transition-colors">About Us</Link>
              <span className="text-white/20">•</span>
              <Link to="/privacy" className="hover:text-amber-400 transition-colors">Privacy Policy</Link>
              <span className="text-white/20">•</span>
              <Link to="/terms" className="hover:text-amber-400 transition-colors">Terms of Service</Link>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-center gap-2.5 order-1 lg:order-2">
            <div className="flex items-center gap-1 p-1 rounded-full bg-white/5 border border-white/10">
              {(Object.keys(SUPPORTED_CURRENCIES) as CurrencyCode[]).map((code) => (
                <button
                  key={code}
                  type="button"
                  onClick={() => setCurrency(code)}
                  className={`px-2 py-0.5 rounded-full text-[9px] font-mono font-bold transition-all ${
                    currency === code ? 'bg-amber-400 text-black' : 'text-white/75 hover:text-white'
                  }`}
                >
                  {code}
                </button>
              ))}
            </div>

            <div className="flex items-center gap-2 px-3 py-1.5 rounded-full bg-white/5 border border-white/10 text-emerald-400 text-[10px] font-black uppercase tracking-wider">
              <ShieldCheck className="w-3.5 h-3.5" />
              <span>J&amp;K Tourism Approved</span>
            </div>
            <div className="flex items-center gap-2 px-3 py-1.5 rounded-full bg-white/5 border border-white/10 text-amber-400 text-[10px] font-black uppercase tracking-wider">
              <Globe className="w-3.5 h-3.5" />
              <span>Valley Ground Active</span>
            </div>
          </div>
        </div>
      </div>
    </footer>
  );
}

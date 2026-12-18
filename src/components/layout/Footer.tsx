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
import { BRAND_CONFIG } from '@/config/brand';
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
  { label: `About ${BRAND_CONFIG.name}`, href: '/about' },
];

const DEFAULT_GEOGRAPHY = [
  { label: 'Srinagar & Dal Lake', href: '/explore?destination=Srinagar' },
  { label: 'Gulmarg Alpine Slopes', href: '/explore?destination=Gulmarg' },
  { label: 'Pahalgam Lidder Valley', href: '/explore?destination=Pahalgam' },
  { label: 'Sonamarg Glacier Meadow', href: '/explore?destination=Sonamarg' },
  { label: 'Yusmarg Cedar Pastures', href: '/explore?destination=Yusmarg' },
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
    <footer className="bg-[#090F0D] text-[#FAF9F6] border-t border-white/10 dds-os-grid-bg">
      <div className="max-w-[1600px] mx-auto px-4 sm:px-6 lg:px-8 py-14 sm:py-16">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-10">
          {/* Col 1: Brand Atelier Identity */}
          <div className="sm:col-span-2 lg:col-span-4 space-y-5">
            <Link to="/" className="inline-block dds-focus-ring rounded">
              <Logo className="h-11 sm:h-12 w-auto" isDarkBg />
              <span className="sr-only">{BRAND_CONFIG.name} Home</span>
            </Link>
            <p className="text-white/70 leading-relaxed max-w-sm text-xs sm:text-sm">
              {footerInfo.description || BRAND_CONFIG.tagline}
            </p>

            <div className="flex items-center gap-2.5">
              {socialLinks.facebook && (
                <a
                  href={socialLinks.facebook}
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label="Facebook"
                  className="w-9 h-9 rounded-lg bg-white/5 border border-white/10 flex items-center justify-center hover:border-[#C68B3C] hover:text-[#E4B169] dds-transition"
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
                  className="w-9 h-9 rounded-lg bg-white/5 border border-white/10 flex items-center justify-center hover:border-[#C68B3C] hover:text-[#E4B169] dds-transition"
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
                  className="w-9 h-9 rounded-lg bg-white/5 border border-white/10 flex items-center justify-center hover:border-[#C68B3C] hover:text-[#E4B169] dds-transition"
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
                  className="w-9 h-9 rounded-lg bg-white/5 border border-white/10 flex items-center justify-center hover:border-[#C68B3C] hover:text-[#E4B169] dds-transition"
                >
                  <Youtube className="h-4 w-4" />
                </a>
              )}
            </div>

            <div className="pt-1">
              <button
                type="button"
                onClick={() => openCallbackModal({ sourceCta: 'FOOTER_CONCIERGE' })}
                className="inline-flex items-center gap-2 h-10 px-4 rounded-lg bg-[#163D32] hover:bg-[#2A6B57] border border-white/15 text-[#FAF9F6] dds-transition text-xs font-semibold"
              >
                <Headphones className="w-4 h-4 text-[#E4B169]" aria-hidden="true" />
                <span>Request Srinagar Concierge Call</span>
              </button>
            </div>
          </div>

          {/* Col 2: Traveler Suite */}
          <div className="lg:col-span-2 space-y-4">
            <h3 className="text-[11px] font-mono uppercase tracking-[0.18em] text-[#E4B169] font-semibold">
              Marketplace
            </h3>
            <ul className="space-y-2.5">
              {DEFAULT_COLLECTIONS.map((item) => (
                <li key={item.label}>
                  <Link
                    to={item.href}
                    className="text-xs text-white/75 hover:text-[#FAF9F6] dds-transition inline-flex items-center gap-2"
                  >
                    <span>{item.label}</span>
                    {item.isLive && (
                      <span className="px-1.5 py-0.5 rounded text-[9px] font-mono uppercase bg-[#163D32] text-[#6EE7B7] border border-[#6EE7B7]/30">
                        Live
                      </span>
                    )}
                  </Link>
                </li>
              ))}
            </ul>
          </div>

          {/* Col 3: Corridors */}
          <div className="lg:col-span-2 space-y-4">
            <h3 className="text-[11px] font-mono uppercase tracking-[0.18em] text-[#E4B169] font-semibold">
              Valley Corridors
            </h3>
            <ul className="space-y-2.5">
              {DEFAULT_GEOGRAPHY.map((geo) => (
                <li key={geo.label}>
                  <Link
                    to={geo.href}
                    className="text-xs text-white/75 hover:text-[#FAF9F6] dds-transition"
                  >
                    {geo.label}
                  </Link>
                </li>
              ))}
            </ul>
          </div>

          {/* Col 4: Partner OS */}
          <div className="lg:col-span-2 space-y-4">
            <h3 className="text-[11px] font-mono uppercase tracking-[0.18em] text-[#6EE7B7] font-semibold">
              Partner Ecosystem
            </h3>
            <ul className="space-y-2.5">
              {B2B_ECOSYSTEM.map((item) => {
                const Icon = item.icon;
                return (
                  <li key={item.label}>
                    <Link
                      to={item.href}
                      className="text-xs text-white/75 hover:text-[#FAF9F6] dds-transition inline-flex items-center gap-2"
                    >
                      <Icon className="w-3.5 h-3.5 text-white/40 shrink-0" aria-hidden="true" />
                      <span>{item.label}</span>
                    </Link>
                  </li>
                );
              })}
            </ul>
          </div>

          {/* Col 5: Valley HQ */}
          <div className="lg:col-span-2 space-y-4">
            <h3 className="text-[11px] font-mono uppercase tracking-[0.18em] text-[#E4B169] font-semibold">
              Srinagar Desk
            </h3>
            <ul className="space-y-3.5 text-xs">
              <li className="flex items-start gap-2.5">
                <MapPin className="h-4 w-4 text-[#C68B3C] shrink-0 mt-0.5" aria-hidden="true" />
                <span className="text-white/75 leading-relaxed">
                  {footerInfo.address || BRAND_CONFIG.headquartersAddress}
                </span>
              </li>
              <li className="flex items-center gap-2.5">
                <Phone className="h-4 w-4 text-[#6EE7B7] shrink-0" aria-hidden="true" />
                <a
                  href={`tel:${(footerInfo.phone || BRAND_CONFIG.supportPhoneE164).replace(/\s+/g, '')}`}
                  className="font-mono text-white/90 hover:text-[#E4B169] dds-transition"
                >
                  {footerInfo.phone || BRAND_CONFIG.supportPhoneDisplay}
                </a>
              </li>
              <li className="flex items-center gap-2.5">
                <Mail className="h-4 w-4 text-[#E4B169] shrink-0" aria-hidden="true" />
                <a
                  href={`mailto:${footerInfo.email || BRAND_CONFIG.supportEmail}`}
                  className="text-white/90 hover:text-[#E4B169] dds-transition break-all"
                >
                  {footerInfo.email || BRAND_CONFIG.supportEmail}
                </a>
              </li>
            </ul>
          </div>
        </div>

        {/* Bottom Governance & Currency Strip */}
        <div className="border-t border-white/10 mt-12 pt-7 flex flex-col lg:flex-row justify-between items-center gap-5">
          <div className="flex flex-col sm:flex-row items-center gap-4 text-xs text-white/65">
            <p>{footerInfo.copyright || `© ${BRAND_CONFIG.legalName}`}</p>
            <div className="flex items-center gap-4">
              <Link to="/about" className="hover:text-[#FAF9F6] dds-transition">
                About
              </Link>
              <Link to="/privacy" className="hover:text-[#FAF9F6] dds-transition">
                Privacy
              </Link>
              <Link to="/terms" className="hover:text-[#FAF9F6] dds-transition">
                Terms & Refunds
              </Link>
              <Link to="/contact" className="hover:text-[#FAF9F6] dds-transition">
                Dispute Support
              </Link>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-center gap-2.5">
            <div className="flex items-center gap-1 p-1 rounded-lg bg-white/5 border border-white/10">
              {(Object.keys(SUPPORTED_CURRENCIES) as CurrencyCode[]).map((code) => (
                <button
                  key={code}
                  type="button"
                  onClick={() => setCurrency(code)}
                  className={`px-2 py-1 rounded text-[10px] font-mono font-semibold dds-transition ${
                    currency === code ? 'bg-[#C68B3C] text-[#101714]' : 'text-white/75 hover:text-white'
                  }`}
                >
                  {code}
                </button>
              ))}
            </div>

            <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white/5 border border-white/10 text-[#6EE7B7] text-[11px] font-medium">
              <ShieldCheck className="w-3.5 h-3.5" aria-hidden="true" />
              <span>J&K Tourism Registered</span>
            </span>
          </div>
        </div>
      </div>
    </footer>
  );
}

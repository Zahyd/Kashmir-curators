import kashmirLakeImage from '@/assets/kashmir-hero-new.webp';
import {
  BedDouble,
  Car,
  CheckCircle2,
  Compass,
  Home,
  PhoneCall,
  ShieldCheck,
  Sparkles,
  UtensilsCrossed,
} from 'lucide-react';

const PARTNER_CATEGORIES = [
  { label: 'Hotels & resorts', icon: BedDouble },
  { label: 'Homestays & houseboats', icon: Home },
  { label: 'Chauffeurs & taxis', icon: Car },
  { label: 'Guides & tour operators', icon: Compass },
  { label: 'Activities & shikara rides', icon: Sparkles },
  { label: 'Wazwan & dining', icon: UtensilsCrossed },
] as const;

export function PartnerVisualPanel() {
  return (
    <aside
      aria-label="Kashmir Curators partner overview"
      className="order-2 flex flex-col overflow-hidden rounded-xl border border-white/15 bg-[#090F0D] dds-os-grid-bg text-white shadow-sm lg:col-span-5"
    >
      <div className="relative aspect-[16/10] w-full overflow-hidden lg:aspect-[4/3]">
        <img
          src={kashmirLakeImage}
          alt="Shikaras and wooden houseboats on Dal Lake beneath snow-covered Zabarwan mountains"
          width={1024}
          height={1024}
          loading="eager"
          className="h-full w-full object-cover object-center"
        />
        <div
          className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[#090F0D] via-[#090F0D]/40 to-transparent"
          aria-hidden="true"
        />
        <div className="absolute bottom-3 left-4 right-4 sm:bottom-4 sm:left-6 sm:right-6">
          <span className="inline-flex items-center gap-2 rounded-md border border-[#E4B169]/40 bg-[#090F0D]/90 px-3 py-1 font-mono text-[11px] font-bold uppercase tracking-[0.12em] text-[#E4B169]">
            <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" aria-hidden="true" />
            Srinagar Supply &amp; Operations Desk
          </span>
        </div>
      </div>

      <div className="flex flex-1 flex-col justify-between gap-5 p-5 sm:p-6">
        <div>
          <h2 className="dds-os-display text-xl tracking-tight text-white sm:text-2xl">
            Partner directly with Kashmir Curators
          </h2>
          <p className="mt-2 text-sm leading-relaxed text-white/75">
            Manage seasonal inventory, confirmed guest bookings, and payout requests from one verified partner workspace.
          </p>
        </div>

        <div className="space-y-2.5 border-t border-white/10 pt-4">
          <p className="font-mono text-[10px] font-bold uppercase tracking-[0.16em] text-[#E4B169]">
            6 Supported Business Categories
          </p>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            {PARTNER_CATEGORIES.map(({ label, icon: Icon }) => (
              <div
                key={label}
                className="flex items-center gap-2 rounded-lg border border-white/10 bg-white/5 px-3 py-2 text-xs font-medium text-white/90"
              >
                <Icon className="h-3.5 w-3.5 shrink-0 text-[#E4B169]" aria-hidden="true" />
                <span className="truncate">{label}</span>
              </div>
            ))}
          </div>
        </div>

        <ul className="space-y-3 border-t border-white/10 pt-4 text-sm text-white/80">
          <li className="flex items-start gap-2.5">
            <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" aria-hidden="true" />
            <span>Every application is reviewed by our local operations team before going live.</span>
          </li>
          <li className="flex items-start gap-2.5">
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-[#E4B169]" aria-hidden="true" />
            <span>Clear application status updates keep you informed from submission to approval.</span>
          </li>
          <li className="flex items-start gap-2.5">
            <PhoneCall className="mt-0.5 h-4 w-4 shrink-0 text-[#E4B169]" aria-hidden="true" />
            <span>
              Partner onboarding support:{' '}
              <a
                href="tel:+919103798448"
                className="font-mono font-semibold text-white underline decoration-[#E4B169]/70 underline-offset-4 hover:text-[#E4B169] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#E4B169]"
              >
                +91 91037 98448
              </a>
            </span>
          </li>
        </ul>
      </div>
    </aside>
  );
}

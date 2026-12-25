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
      className="pt-vendor-aside order-2 lg:col-span-5"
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
          className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[#0b221c] via-[#0b221c]/40 to-transparent"
          aria-hidden="true"
        />
        <div className="absolute bottom-4 left-5 right-5">
          <span className="inline-flex items-center gap-2 rounded-full border border-[#efd59f]/35 bg-[#0b221c]/85 px-3 py-1 text-[11px] font-semibold uppercase tracking-[0.1em] text-[#efd59f] backdrop-blur-sm">
            <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" aria-hidden="true" />
            Srinagar Supply &amp; Operations Desk
          </span>
        </div>
      </div>

      <div className="flex flex-1 flex-col justify-between gap-6 p-6 sm:p-7">
        <div>
          <h2 className="font-display text-2xl font-medium tracking-tight text-[#faf9f6] sm:text-[26px]">
            Partner directly with{' '}
            <em className="font-serif font-normal text-[#efd59f]" style={{ fontFamily: 'var(--kc-serif)' }}>
              Kashmir Curators
            </em>
          </h2>
          <p className="mt-2 text-sm leading-relaxed text-[#d7deda]">
            Manage seasonal inventory, confirmed guest bookings, and payout requests from one verified partner workspace.
          </p>
        </div>

        <div className="space-y-3 border-t border-white/12 pt-5">
          <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[#efd59f]">
            6 Supported Business Categories
          </p>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            {PARTNER_CATEGORIES.map(({ label, icon: Icon }) => (
              <div
                key={label}
                className="flex items-center gap-2.5 rounded-xl border border-white/12 bg-white/[0.06] px-3 py-2.5 text-xs font-medium text-[#faf9f6]"
              >
                <Icon className="h-3.5 w-3.5 shrink-0 text-[#efd59f]" aria-hidden="true" />
                <span className="truncate">{label}</span>
              </div>
            ))}
          </div>
        </div>

        <ul className="space-y-3 border-t border-white/12 pt-5 text-sm text-[#d7deda]">
          <li className="flex items-start gap-2.5">
            <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-emerald-300" aria-hidden="true" />
            <span>Every application is reviewed by our local operations team before going live.</span>
          </li>
          <li className="flex items-start gap-2.5">
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-[#efd59f]" aria-hidden="true" />
            <span>Clear application status updates keep you informed from submission to approval.</span>
          </li>
          <li className="flex items-start gap-2.5">
            <PhoneCall className="mt-0.5 h-4 w-4 shrink-0 text-[#efd59f]" aria-hidden="true" />
            <span>
              Partner onboarding support:{' '}
              <a
                href="tel:+919103798448"
                className="font-semibold text-[#faf9f6] underline decoration-[#efd59f]/70 underline-offset-4 hover:text-[#efd59f] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#efd59f]"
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

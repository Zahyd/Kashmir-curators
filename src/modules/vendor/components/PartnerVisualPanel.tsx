import kashmirLakeImage from '@/assets/kashmir-hero-new.webp';
import { CheckCircle2, PhoneCall, ShieldCheck } from 'lucide-react';

export function PartnerVisualPanel() {
  return (
    <aside
      aria-label="Kashmir Curators partner overview"
      className="order-2 flex flex-col overflow-hidden rounded-2xl border border-slate-200 bg-[#0B0F17] text-white shadow-sm dark:border-white/10 lg:col-span-5"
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
          className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[#0B0F17] via-[#0B0F17]/35 to-transparent"
          aria-hidden="true"
        />
        <div className="absolute bottom-3 left-4 right-4 sm:bottom-4 sm:left-6 sm:right-6">
          <span className="inline-flex items-center rounded-full border border-amber-400/50 bg-[#0B0F17]/90 px-3 py-1 text-xs font-semibold text-amber-300">
            Srinagar Supply &amp; Operations Desk
          </span>
        </div>
      </div>

      <div className="flex flex-1 flex-col justify-between gap-6 p-5 sm:p-6">
        <div>
          <h2 className="font-display text-xl font-bold tracking-tight text-white sm:text-2xl">
            Partner directly with Kashmir Curators
          </h2>
          <p className="mt-2 text-sm leading-relaxed text-slate-300">
            Manage seasonal inventory, confirmed guest bookings, and payout requests from one verified partner workspace.
          </p>
        </div>

        <ul className="space-y-3 border-t border-white/10 pt-4 text-sm text-slate-300">
          <li className="flex items-start gap-2.5">
            <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" aria-hidden="true" />
            <span>Every application is reviewed by our local operations team before going live.</span>
          </li>
          <li className="flex items-start gap-2.5">
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" aria-hidden="true" />
            <span>Clear application status updates keep you informed from submission to approval.</span>
          </li>
          <li className="flex items-start gap-2.5">
            <PhoneCall className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" aria-hidden="true" />
            <span>
              Partner onboarding support:{' '}
              <a
                href="tel:+919103798448"
                className="font-semibold text-white underline decoration-amber-400/70 underline-offset-4 hover:text-amber-300 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-400"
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

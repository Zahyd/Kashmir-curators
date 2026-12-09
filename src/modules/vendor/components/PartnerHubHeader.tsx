import { Link } from 'react-router-dom';
import { ArrowLeft } from 'lucide-react';
import { Logo } from '@/components/ui/Logo';

interface PartnerHubHeaderProps {
  subtitle?: string;
}

export function PartnerHubHeader({ subtitle = 'Partner Hub' }: PartnerHubHeaderProps) {
  return (
    <header className="w-full border-b border-[#E4DDD0] bg-[#FAF7F2]/95 backdrop-blur-sm">
      <div className="mx-auto flex max-w-6xl items-center justify-between gap-3 px-4 py-3 sm:px-6 sm:py-4">
        <div className="flex min-w-0 items-center gap-3">
          <Link
            to="/vendor"
            className="flex shrink-0 items-center rounded-lg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#14362B]"
            aria-label="Kashmir Curators Partner Hub"
          >
            <Logo
              isDarkBg={false}
              className="h-7 w-auto sm:h-9 [&_.logo-brand-title]:!fill-[#14362B]"
            />
          </Link>
          <span className="hidden h-5 w-px bg-[#D6CEBF] sm:inline-block" aria-hidden="true" />
          <span className="hidden rounded-full border border-[#D6CEBF] bg-[#F3EDE2] px-2.5 py-0.5 text-xs font-semibold text-[#14362B] sm:inline-flex">
            {subtitle}
          </span>
        </div>

        <Link
          to="/"
          className="inline-flex min-h-[44px] shrink-0 items-center gap-1.5 rounded-xl border border-[#C7BEB0] bg-white px-3.5 py-2 text-xs font-semibold text-[#14362B] shadow-sm transition-colors hover:bg-[#F3EDE2] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#14362B] sm:px-4 sm:text-sm"
        >
          <ArrowLeft className="h-4 w-4 shrink-0 text-[#14362B]" aria-hidden="true" />
          <span>Back to traveler site</span>
        </Link>
      </div>
    </header>
  );
}

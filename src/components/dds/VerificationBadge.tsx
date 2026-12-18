import React from 'react';
import { ShieldCheck, Award, Sparkles, Clock } from 'lucide-react';
import { cn } from '@/lib/utils';

export type VerificationBadgeVariant =
  | 'verified'
  | 'licensed'
  | 'new'
  | 'curated'
  | 'live';

interface VerificationBadgeProps {
  variant?: VerificationBadgeVariant;
  label?: string;
  licenseNumber?: string | null;
  className?: string;
  compact?: boolean;
}

const VARIANT_CONFIG: Record<
  VerificationBadgeVariant,
  {
    icon: typeof ShieldCheck;
    defaultLabel: string;
    classes: string;
  }
> = {
  verified: {
    icon: ShieldCheck,
    defaultLabel: 'Verified Operator',
    classes:
      'bg-[#163D32]/95 text-[#FAF9F6] border-[#2A6B57]/40 dark:bg-[#2A6B57]/90',
  },
  licensed: {
    icon: Award,
    defaultLabel: 'J&K Registered',
    classes:
      'bg-[#F3F0E9] text-[#163D32] border-[#163D32]/20 dark:bg-[#1B2823] dark:text-[#FAF9F6] dark:border-white/15',
  },
  curated: {
    icon: Sparkles,
    defaultLabel: 'Editorial Selection',
    classes:
      'bg-[#101714]/90 text-[#E4B169] border-[#C68B3C]/40',
  },
  new: {
    icon: Clock,
    defaultLabel: 'New Listing',
    classes:
      'bg-white/95 text-[#101714] border-black/10 dark:bg-[#151F1B] dark:text-[#FAF9F6] dark:border-white/15',
  },
  live: {
    icon: Clock,
    defaultLabel: 'Live Status',
    classes:
      'bg-[#ECFDF5] text-[#166534] border-[#166534]/20 dark:bg-[#166534]/25 dark:text-[#4ADE80]',
  },
};

export const VerificationBadge: React.FC<VerificationBadgeProps> = ({
  variant = 'verified',
  label,
  licenseNumber,
  className,
  compact = false,
}) => {
  const cfg = VARIANT_CONFIG[variant];
  const Icon = cfg.icon;
  const text = label || cfg.defaultLabel;

  return (
    <span
      className={cn(
        'inline-flex items-center gap-1.5 border font-medium tracking-tight rounded-md whitespace-nowrap',
        compact ? 'px-2 py-0.5 text-[11px]' : 'px-2.5 py-1 text-xs',
        cfg.classes,
        className
      )}
      title={licenseNumber ? `Registration: ${licenseNumber}` : text}
    >
      <Icon
        className={cn(
          'shrink-0',
          compact ? 'w-3 h-3' : 'w-3.5 h-3.5',
          variant === 'verified' && 'text-[#C68B3C]'
        )}
        aria-hidden="true"
      />
      <span>{text}</span>
      {licenseNumber && !compact && (
        <span className="font-mono text-[10px] opacity-80 border-l border-current/20 pl-1.5">
          {licenseNumber}
        </span>
      )}
    </span>
  );
};

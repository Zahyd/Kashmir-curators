import { useState, useMemo } from 'react';
import { Link } from 'react-router-dom';
import {
  Building2,
  ShieldAlert,
  Sparkles,
  FileText,
  CheckCircle2,
  ArrowRight,
  ShieldCheck,
  Car,
  Compass,
  Users2,
  Landmark,
  Check,
  SlidersHorizontal,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Slider } from '@/components/ui/slider';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { useLandingPageContent } from '@/hooks/useLandingPageContent';
import { usePackages } from '@/hooks/useCMSData';
import { useCurrency } from '@/contexts/CurrencyContext';

const ICON_MAP: Record<string, any> = {
  Landmark,
  Sparkles,
  ShieldAlert,
  ShieldCheck,
  FileText,
  Users2,
  Building2,
  Compass,
  Car,
};

export default function B2BPartnerSection() {
  const [previewMode, setPreviewMode] = useState<'agent' | 'client'>('agent');
  const [markupPct, setMarkupPct] = useState<number>(20);
  const [selectedPackageId, setSelectedPackageId] = useState<string>('');

  const { b2bSection, liveSummary } = useLandingPageContent();
  const { data: packages = [] } = usePackages();
  const { formatPrice } = useCurrency();

  const badgeText = b2bSection?.badgeText || 'Kashmir Curators B2B Travel OS';
  const title = b2bSection?.title || 'Direct Kashmir Supply & White-Label CRM';
  const subtitle =
    b2bSection?.subtitle ||
    'Replace fragmented local brokers with contracted wholesale rates, real-time room inventory, and instant agency-branded quotes.';
  const pillars = b2bSection?.pillars || [];

  const activePackage = useMemo(() => {
    if (!Array.isArray(packages) || packages.length === 0) return null;
    return packages.find((p) => p.id === selectedPackageId) || packages[0];
  }, [packages, selectedPackageId]);

  const retailBenchmarkInr = activePackage?.price ? Number(activePackage.price) : liveSummary?.minPackagePrice || 38500;
  // Illustrate typical contracted wholesale tier (~15% below public retail floor)
  const wholesaleNetInr = Math.round(retailBenchmarkInr * 0.85);
  const agencyMarginInr = Math.round((wholesaleNetInr * markupPct) / 100);
  const clientGrossInr = wholesaleNetInr + agencyMarginInr;

  const networkLabel =
    liveSummary?.approvedAgentsCount && liveSummary.approvedAgentsCount > 0
      ? `${liveSummary.approvedAgentsCount}+ Verified Partner Agencies`
      : 'Verified Partner Network';

  return (
    <section
      id="b2b-os"
      className="py-16 md:py-28 bg-[#030608] text-white relative overflow-hidden border-y border-white/10"
    >
      <div className="absolute top-0 right-1/4 w-[600px] h-[600px] bg-[var(--dds-accent-saffron-soft)] blur-[160px] pointer-events-none rounded-full" />
      <div className="absolute bottom-0 left-1/4 w-[600px] h-[600px] bg-emerald-500/10 blur-[180px] pointer-events-none rounded-full" />

      <div className="container mx-auto px-4 sm:px-6 relative z-10 max-w-7xl">
        {/* Section Header */}
        <div className="max-w-3xl mx-auto text-center mb-14">
          <div className="inline-flex items-center gap-2.5 px-4 py-1.5 rounded-full bg-[var(--dds-accent-saffron-soft)] border border-[#C68B3C]/25 text-[#E4B169] text-[10px] font-bold tracking-[0.22em] uppercase mb-5">
            <Building2 className="w-3.5 h-3.5" />
            <span>{badgeText}</span>
          </div>
          <h2 className="font-display text-3xl sm:text-5xl md:text-6xl font-bold tracking-tight leading-tight mb-5">
            {title} <br className="hidden md:block" />
            <span className="bg-clip-text text-transparent bg-gradient-to-r from-amber-400 via-amber-200 to-emerald-400">
              Built for Travel Agencies
            </span>
          </h2>
          <p className="text-white/60 text-sm sm:text-lg font-medium leading-relaxed">{subtitle}</p>
        </div>

        {/* 4 Pillars Grid */}
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-5 mb-14">
          {pillars.map((pillar: any, index: number) => {
            const IconComponent = ICON_MAP[pillar.icon] || Landmark;
            const colors = [
              { border: 'hover:border-amber-400/40', bg: 'bg-amber-400/15', text: 'text-[#E4B169]', badgeText: 'text-[#E4B169]/90' },
              { border: 'hover:border-emerald-400/40', bg: 'bg-emerald-400/15', text: 'text-emerald-400', badgeText: 'text-emerald-400/90' },
              { border: 'hover:border-cyan-400/40', bg: 'bg-cyan-400/15', text: 'text-cyan-400', badgeText: 'text-cyan-400/90' },
              { border: 'hover:border-purple-400/40', bg: 'bg-purple-400/15', text: 'text-purple-400', badgeText: 'text-purple-400/90' },
            ];
            const color = colors[index % colors.length];

            return (
              <div
                key={pillar.title}
                className={`p-6 sm:p-7 rounded-3xl bg-white/[0.03] border border-white/10 ${color.border} transition-all duration-300`}
              >
                <div
                  className={`w-12 h-12 rounded-2xl ${color.bg} border border-white/15 flex items-center justify-center ${color.text} mb-5`}
                >
                  <IconComponent className="w-6 h-6" />
                </div>
                <h3 className="text-lg font-bold text-white mb-2">{pillar.title}</h3>
                <p className="text-xs sm:text-sm text-white/55 leading-relaxed mb-4">{pillar.desc}</p>
                <span className={`text-[11px] font-semibold ${color.badgeText} flex items-center gap-1.5`}>
                  <Check className="w-3.5 h-3.5" /> {pillar.highlight}
                </span>
              </div>
            );
          })}
        </div>

        {/* Live Catalog-Backed B2B Proposal & Margin Simulator */}
        <div className="max-w-4xl mx-auto rounded-xl bg-gradient-to-b from-white/[0.08] to-white/[0.02] border border-white/15 p-6 md:p-8 shadow-2xl relative">
          <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 pb-6 border-b border-white/10">
            <div>
              <span className="text-[10px] font-mono tracking-widest text-[#E4B169] uppercase font-bold">
                Live Inventory Margin Estimator • {networkLabel}
              </span>
              <h3 className="text-xl font-bold text-white mt-1">Interactive B2B Quote Simulator</h3>
            </div>

            <div className="flex items-center gap-1 bg-black/60 p-1 rounded-xl border border-white/10 w-full sm:w-auto">
              <button
                type="button"
                onClick={() => setPreviewMode('agent')}
                className={`flex-1 sm:flex-initial px-4 py-2 rounded-lg text-xs font-bold transition-all ${
                  previewMode === 'agent'
                    ? 'bg-[#C68B3C] text-[#090F0D] shadow-lg shadow-amber-400/20'
                    : 'text-white/60 hover:text-white'
                }`}
              >
                1. Agent Net Cost
              </button>
              <button
                type="button"
                onClick={() => setPreviewMode('client')}
                className={`flex-1 sm:flex-initial px-4 py-2 rounded-lg text-xs font-bold transition-all ${
                  previewMode === 'client'
                    ? 'bg-emerald-400 text-black shadow-lg shadow-emerald-400/20'
                    : 'text-white/60 hover:text-white'
                }`}
              >
                2. White-Label Client View
              </button>
            </div>
          </div>

          <div className="py-6 space-y-5">
            {/* Live Package Selector + Margin Slider */}
            <div className="p-4 rounded-2xl bg-black/40 border border-white/10 grid grid-cols-1 md:grid-cols-2 gap-4 items-center">
              <div>
                <span className="block text-[10px] uppercase font-bold tracking-wider text-white/50 mb-1.5">
                  Select Live Catalog Package
                </span>
                {packages.length > 0 ? (
                  <Select value={activePackage?.id || ''} onValueChange={setSelectedPackageId}>
                    <SelectTrigger className="bg-white/5 border-white/15 text-white text-xs h-10 rounded-xl">
                      <SelectValue placeholder="Choose a Kashmir package" />
                    </SelectTrigger>
                    <SelectContent className="bg-[#0F141C] border-white/15 text-white rounded-xl">
                      {packages.map((p) => (
                        <SelectItem key={p.id} value={p.id} className="text-xs">
                          {p.name} ({p.duration})
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                ) : (
                  <div className="text-xs font-semibold text-white/80 py-2">
                    Standard 5N/6D Kashmir Alpine Circuit ({formatPrice(retailBenchmarkInr)})
                  </div>
                )}
              </div>

              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-white flex items-center gap-2">
                    <SlidersHorizontal className="w-3.5 h-3.5 text-[#E4B169]" />
                    Agency Margin:
                  </span>
                  <Badge className="bg-amber-400/20 text-amber-300 border-[#C68B3C]/35 font-mono">
                    +{markupPct}%
                  </Badge>
                </div>
                <Slider
                  value={[markupPct]}
                  min={10}
                  max={35}
                  step={1}
                  onValueChange={(vals) => setMarkupPct(vals[0] ?? 20)}
                />
              </div>
            </div>

            {previewMode === 'agent' ? (
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4 animate-fade-in">
                <div className="p-5 rounded-2xl bg-white/[0.04] border border-white/10">
                  <span className="text-white/45 text-[11px] uppercase font-bold block mb-1">
                    Estimated Wholesale Net
                  </span>
                  <span className="text-2xl sm:text-3xl font-bold text-white font-mono tabular-nums">
                    {formatPrice(wholesaleNetInr)}
                  </span>
                  <span className="text-[11px] text-emerald-400 block mt-1.5">
                    ✓ {activePackage?.duration || '5N/6D'} Stays, 4x4 &amp; Transfers
                  </span>
                </div>
                <div className="p-5 rounded-2xl bg-white/[0.04] border border-white/10">
                  <span className="text-white/45 text-[11px] uppercase font-bold block mb-1">
                    Your Agency Margin ({markupPct}%)
                  </span>
                  <span className="text-2xl sm:text-3xl font-bold text-[#E4B169] font-mono tabular-nums">
                    + {formatPrice(agencyMarginInr)}
                  </span>
                  <span className="text-[11px] text-white/50 block mt-1.5">
                    Auto-injected into white-label quote
                  </span>
                </div>
                <div className="p-5 rounded-2xl bg-white/[0.04] border border-emerald-400/25">
                  <span className="text-white/45 text-[11px] uppercase font-bold block mb-1">
                    Client Proposal Total
                  </span>
                  <span className="text-2xl sm:text-3xl font-bold text-emerald-400 font-mono tabular-nums">
                    {formatPrice(clientGrossInr)}
                  </span>
                  <span className="text-[11px] text-white/50 block mt-1.5">
                    Ready for PDF export &amp; payment link
                  </span>
                </div>
              </div>
            ) : (
              <div className="space-y-4 animate-fade-in">
                <div className="p-5 rounded-2xl bg-white/[0.04] border border-white/10 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <Badge className="bg-emerald-400 text-black font-bold text-[10px] mb-2">
                        YOUR AGENCY BRANDING ONLY
                      </Badge>
                      <h4 className="text-base font-bold text-white">
                        {activePackage?.name || 'Kashmir Signature Luxury Circuit'}
                      </h4>
                    </div>
                    <span className="text-xl font-bold text-[#E4B169] font-mono tabular-nums">
                      {formatPrice(clientGrossInr)}{' '}
                      <span className="text-xs text-white/50 font-normal">/ Couple</span>
                    </span>
                  </div>
                  <p className="text-xs text-white/65">
                    Destination: <strong>{activePackage?.destination || 'Srinagar • Gulmarg • Pahalgam'}</strong> •{' '}
                    Duration: <strong>{activePackage?.duration || '5 Nights / 6 Days'}</strong> • Includes your custom logo, helpline, and zero platform watermark.
                  </p>
                  <div className="flex flex-wrap gap-2 pt-1">
                    <span className="text-[11px] bg-white/5 text-white/80 px-2.5 py-1 rounded-lg border border-white/10">
                      White-Label PDF &amp; Web Link
                    </span>
                    <span className="text-[11px] bg-white/5 text-white/80 px-2.5 py-1 rounded-lg border border-white/10">
                      Direct Hotel &amp; 4x4 Allocation
                    </span>
                    <span className="text-[11px] bg-white/5 text-white/80 px-2.5 py-1 rounded-lg border border-white/10">
                      Kashmir Flex Disruption Shield
                    </span>
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* Focused CTA Row */}
          <div className="pt-6 border-t border-white/10 flex flex-col sm:flex-row items-center justify-between gap-4">
            <span className="text-xs text-white/55 text-center sm:text-left flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
              Start free with {liveSummary?.hotelsCount || 'verified'} hotels &amp; {liveSummary?.cabsCount || 'verified'} commercial fleet units.
            </span>
            <div className="flex flex-wrap items-center justify-center gap-2.5">
              <Button
                asChild
                className="bg-amber-400 hover:bg-amber-300 text-black font-bold text-xs uppercase px-6 h-11 rounded-xl shadow-lg shadow-amber-400/20"
              >
                <Link to="/agent/landing" className="flex items-center gap-2">
                  <span>Explore B2B CRM</span>
                  <ArrowRight className="w-4 h-4" />
                </Link>
              </Button>
              <Button
                asChild
                variant="outline"
                className="border-white/20 hover:bg-white/10 text-white font-bold text-xs h-11 px-5 rounded-xl"
              >
                <Link to="/agent">Agent Workspace</Link>
              </Button>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}

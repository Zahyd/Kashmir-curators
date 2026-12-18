import React from 'react';
import { Link } from 'react-router-dom';
import { Scale, X, ArrowRight, ShieldCheck, Check, Trash2 } from 'lucide-react';
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
  SheetDescription,
} from '@/components/ui/sheet';
import { useMarketplace } from '@/contexts/MarketplaceContext';
import { useCurrency } from '@/contexts/CurrencyContext';

export const ProductComparisonDrawer: React.FC = () => {
  const {
    compareItems,
    removeFromCompare,
    clearCompare,
    isCompareDrawerOpen,
    setCompareDrawerOpen,
  } = useMarketplace();
  const { formatPrice } = useCurrency();

  if (compareItems.length === 0) return null;

  return (
    <>
      {/* Floating Deep Pine Sticky Bar */}
      <div
        role="region"
        aria-label="Product comparison bar"
        className="fixed bottom-16 lg:bottom-4 left-1/2 -translate-x-1/2 z-40 w-[calc(100%-1.5rem)] max-w-2xl rounded-2xl bg-[#14362B] text-white px-4 py-3 shadow-2xl border border-[#245948] flex items-center justify-between gap-3"
      >
        <div className="flex items-center gap-3 min-w-0">
          <span className="w-9 h-9 rounded-xl bg-[#D9822B]/20 text-[#F6B668] flex items-center justify-center shrink-0">
            <Scale className="w-4 h-4" />
          </span>
          <div className="min-w-0">
            <p className="text-xs sm:text-sm font-bold truncate">
              Comparing {compareItems.length}{' '}
              {compareItems.length === 1 ? 'Journey' : 'Journeys'}
            </p>
            <div className="flex items-center gap-2 overflow-x-auto no-scrollbar text-[11px] text-white/80">
              {compareItems.map((item) => (
                <span
                  key={`${item.itemType}-${item.id}`}
                  className="inline-flex items-center gap-1 bg-white/10 px-2 py-0.5 rounded-full whitespace-nowrap"
                >
                  <span className="truncate max-w-[110px]">{item.title}</span>
                  <button
                    type="button"
                    onClick={() => removeFromCompare(item.itemType, item.id)}
                    aria-label={`Remove ${item.title} from compare`}
                    className="hover:text-[#D9822B]"
                  >
                    <X className="w-3 h-3" />
                  </button>
                </span>
              ))}
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={clearCompare}
            className="hidden sm:inline-flex items-center gap-1 px-2.5 py-2 rounded-lg text-xs text-white/80 hover:text-white"
            title="Clear comparison"
          >
            <Trash2 className="w-3.5 h-3.5" />
            Clear
          </button>
          <button
            type="button"
            onClick={() => setCompareDrawerOpen(true)}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#B45309] hover:bg-[#92400E] text-white text-xs sm:text-sm font-bold transition-colors whitespace-nowrap"
          >
            <span>Compare Side-by-Side</span>
            <ArrowRight className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Side-by-Side Drawer */}
      <Sheet open={isCompareDrawerOpen} onOpenChange={setCompareDrawerOpen}>
        <SheetContent
          side="bottom"
          className="max-h-[85vh] bg-[#FAF7F2] text-[#111827] border-t border-[#E7E2D8] overflow-y-auto p-6"
        >
          <SheetHeader className="max-w-6xl mx-auto mb-5">
            <div className="flex items-center justify-between gap-4">
              <div>
                <SheetTitle className="font-editorial text-2xl font-bold text-[#14362B]">
                  Side-by-Side Journey Comparison
                </SheetTitle>
                <SheetDescription className="text-sm text-[#4B5563]">
                  Compare operator verification, unit pricing, inclusions, and cancellation policies.
                </SheetDescription>
              </div>
              <button
                type="button"
                onClick={clearCompare}
                className="text-xs font-semibold text-[#6B7280] hover:text-[#111827] underline"
              >
                Clear All
              </button>
            </div>
          </SheetHeader>

          <div className="max-w-6xl mx-auto grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
            {compareItems.map((item) => (
              <div
                key={`${item.itemType}-${item.id}`}
                className="bg-white rounded-2xl border border-[#E7E2D8] p-4 flex flex-col justify-between gap-3 shadow-sm"
              >
                <div className="space-y-3">
                  <div className="flex items-start justify-between gap-2">
                    <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-[#FAF7F2] border border-[#E7E2D8] text-[#14362B]">
                      {item.category}
                    </span>
                    <button
                      type="button"
                      onClick={() => removeFromCompare(item.itemType, item.id)}
                      aria-label={`Remove ${item.title}`}
                      className="text-[#6B7280] hover:text-rose-600"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>

                  <h4 className="font-editorial text-lg font-bold text-[#111827] leading-snug">
                    {item.title}
                  </h4>

                  <div className="text-xs space-y-1.5 text-[#374151] border-t border-[#E7E2D8] pt-3">
                    <div className="flex justify-between gap-2">
                      <span className="text-[#6B7280]">Price:</span>
                      <span className="font-bold text-[#111827]">
                        {item.priceInr > 0 ? formatPrice(item.priceInr) : 'On Request'}{' '}
                        <span className="font-normal text-[#6B7280]">
                          /{item.priceUnitLabel.replace(/^per\s+/i, '')}
                        </span>
                      </span>
                    </div>
                    <div className="flex justify-between gap-2">
                      <span className="text-[#6B7280]">Taxes:</span>
                      <span className="font-semibold">+{item.taxRatePct}% GST</span>
                    </div>
                    <div className="flex justify-between gap-2">
                      <span className="text-[#6B7280]">Destination:</span>
                      <span className="font-semibold text-right">{item.destination}</span>
                    </div>
                    <div className="flex justify-between gap-2">
                      <span className="text-[#6B7280]">Duration:</span>
                      <span className="font-semibold text-right">{item.durationLabel}</span>
                    </div>
                    <div className="flex justify-between gap-2">
                      <span className="text-[#6B7280]">Operator:</span>
                      <span className="inline-flex items-center gap-1 font-semibold text-[#14362B] text-right">
                        {item.verifiedOperator && <ShieldCheck className="w-3.5 h-3.5 shrink-0" />}
                        {item.organization?.name || 'Verified Partner'}
                      </span>
                    </div>
                    <div className="flex justify-between gap-2">
                      <span className="text-[#6B7280]">Rating:</span>
                      <span className="font-semibold">
                        {item.rating && item.reviewCount > 0
                          ? `${item.rating.toFixed(1)} (${item.reviewCount} reviews)`
                          : 'New Listing'}
                      </span>
                    </div>
                  </div>

                  {item.inclusions.length > 0 && (
                    <div className="border-t border-[#E7E2D8] pt-3">
                      <p className="text-[11px] font-bold uppercase tracking-wider text-[#6B7280] mb-1.5">
                        Key Inclusions
                      </p>
                      <ul className="space-y-1 text-xs text-[#374151]">
                        {item.inclusions.slice(0, 4).map((inc) => (
                          <li key={inc} className="flex items-start gap-1.5">
                            <Check className="w-3.5 h-3.5 text-[#0F5132] shrink-0 mt-0.5" />
                            <span>{inc}</span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}

                  {item.cancellationPolicy && (
                    <p className="text-[11px] text-[#4B5563] bg-[#FAF7F2] p-2 rounded-lg border border-[#E7E2D8]">
                      <strong>Cancellation:</strong> {item.cancellationPolicy}
                    </p>
                  )}
                </div>

                <Link
                  to={item.detailHref}
                  onClick={() => setCompareDrawerOpen(false)}
                  className="w-full h-10 rounded-xl bg-[#14362B] hover:bg-[#0C231B] text-white text-xs font-bold flex items-center justify-center gap-1 transition-colors"
                >
                  <span>Inspect Journey</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </Link>
              </div>
            ))}
          </div>
        </SheetContent>
      </Sheet>
    </>
  );
};

import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { Dialog, DialogContent } from '@/components/ui/dialog';
import {
  Search,
  Home,
  Briefcase,
  FileSpreadsheet,
  Compass,
  Heart,
  ShoppingBag,
  CloudSun,
  CreditCard,
  FolderLock,
  Gift,
  LifeBuoy,
  UserCircle2,
  ShieldCheck,
  Car,
  Phone,
  ArrowRight,
} from 'lucide-react';
import { BRAND_CONFIG } from '@/config/brand';
import type { ProfileTabId } from '../types';

interface ProfileCommandPaletteProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSelectTab: (tab: ProfileTabId) => void;
  onOpenSafetyCard: () => void;
  onOpenDriverTracking: () => void;
  onOpenAi: () => void;
}

export const ProfileCommandPalette: React.FC<ProfileCommandPaletteProps> = ({
  open,
  onOpenChange,
  onSelectTab,
  onOpenSafetyCard,
  onOpenDriverTracking,
  onOpenAi,
}) => {
  const [query, setQuery] = useState('');
  const navigate = useNavigate();

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        onOpenChange(!open);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [open, onOpenChange]);

  const actions = [
    { id: 'home', title: 'Home overview', category: 'Navigate', icon: Home, run: () => onSelectTab('home') },
    { id: 'trips', title: 'My Trips & bookings', category: 'Navigate', icon: Briefcase, run: () => onSelectTab('trips') },
    { id: 'quotes', title: 'Quotes & proposals', category: 'Navigate', icon: FileSpreadsheet, run: () => onSelectTab('quotes') },
    { id: 'explore', title: 'Explore Kashmir', category: 'Navigate', icon: Compass, run: () => onSelectTab('explore') },
    { id: 'saved', title: 'Saved wishlist', category: 'Navigate', icon: Heart, run: () => onSelectTab('saved') },
    { id: 'cart', title: 'Open trip cart & GST checkout', category: 'Navigate', icon: ShoppingBag, run: () => navigate('/cart') },
    { id: 'updates', title: 'Travel updates & advisories', category: 'Navigate', icon: CloudSun, run: () => onSelectTab('updates') },
    { id: 'payments', title: 'Payments & ledger', category: 'Navigate', icon: CreditCard, run: () => onSelectTab('payments') },
    { id: 'documents', title: 'Document vault', category: 'Navigate', icon: FolderLock, run: () => onSelectTab('documents') },
    { id: 'rewards', title: 'Rewards & travel wallet', category: 'Navigate', icon: Gift, run: () => onSelectTab('rewards') },
    { id: 'support', title: 'Support inbox', category: 'Navigate', icon: LifeBuoy, run: () => onSelectTab('support') },
    { id: 'account', title: 'Account & security', category: 'Navigate', icon: UserCircle2, run: () => onSelectTab('account') },
    { id: 'ai', title: 'Ask concierge assistant', category: 'Action', icon: Compass, run: onOpenAi },
    { id: 'safety', title: 'Open trip safety card', category: 'Action', icon: ShieldCheck, run: onOpenSafetyCard },
    { id: 'driver', title: 'Check chauffeur status', category: 'Action', icon: Car, run: onOpenDriverTracking },
    {
      id: 'call',
      title: `Call support (${BRAND_CONFIG.supportPhoneDisplay})`,
      category: 'Action',
      icon: Phone,
      run: () => window.open(`tel:${BRAND_CONFIG.supportPhoneE164}`),
    },
  ];

  const filtered = actions.filter((item) => {
    if (!query.trim()) return true;
    const q = query.toLowerCase();
    return item.title.toLowerCase().includes(q) || item.category.toLowerCase().includes(q);
  });

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="tos-dialog max-w-xl p-0 overflow-hidden">
        <div className="flex items-center gap-3 px-5 py-4 border-b" style={{ borderColor: 'var(--tos-border)' }}>
          <Search className="w-4 h-4 shrink-0" style={{ color: 'var(--tos-accent-ink)' }} aria-hidden="true" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search sections or actions…"
            aria-label="Search sections or actions"
            className="w-full bg-transparent outline-none text-sm"
            style={{ color: 'var(--tos-ink)' }}
            autoFocus
          />
        </div>
        <div className="max-h-[360px] overflow-y-auto p-2.5 space-y-1 text-left">
          {filtered.length === 0 ? (
            <p className="p-6 text-center text-xs" style={{ color: 'var(--tos-ink-muted)' }}>
              No matching commands.
            </p>
          ) : (
            filtered.map((item) => {
              const Icon = item.icon;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    item.run();
                    onOpenChange(false);
                    setQuery('');
                  }}
                  className="w-full p-3 rounded-xl flex items-center justify-between gap-3 hover:bg-[var(--tos-surface-soft)] transition-colors"
                >
                  <span className="flex items-center gap-3 min-w-0">
                    <Icon className="w-4 h-4 shrink-0" style={{ color: 'var(--tos-accent-ink)' }} aria-hidden="true" />
                    <span className="text-sm font-medium truncate" style={{ color: 'var(--tos-ink)' }}>{item.title}</span>
                  </span>
                  <ArrowRight className="w-3.5 h-3.5 shrink-0" style={{ color: 'var(--tos-ink-muted)' }} aria-hidden="true" />
                </button>
              );
            })
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
};

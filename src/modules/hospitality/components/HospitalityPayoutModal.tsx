import React, { useState, useEffect } from 'react';
import { Building2, ShieldCheck, Save } from 'lucide-react';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { toast } from 'sonner';

import { hospitalityApi } from '@/lib/hospitalityApi';
import { ExplicitPropertyNotice } from './shared/OperationalPrimitives';
import type { HotelRecord } from '../types/hospitality';

interface HospitalityPayoutModalProps {
  isOpen: boolean;
  onClose: () => void;
  selectedHotelId?: string;
  hotels?: HotelRecord[];
  initialBank?: {
    hotelId?: string;
    hotelName?: string;
    bankName?: string | null;
    bankAccountName?: string | null;
    bankAccountNumber?: string | null;
    bankIfsc?: string | null;
    paymentTerms?: string | null;
    commissionStructure?: string | null;
  } | null;
  onSaved?: () => void;
}

export const HospitalityPayoutModal: React.FC<HospitalityPayoutModalProps> = ({
  isOpen,
  onClose,
  selectedHotelId = 'ALL',
  hotels = [],
  initialBank,
  onSaved,
}) => {
  const [targetHotelId, setTargetHotelId] = useState<string>('');
  const [bank, setBank] = useState({
    bankAccountName: '',
    bankName: '',
    bankAccountNumber: '',
    bankIfsc: '',
    paymentTerms: '',
    commissionStructure: '',
  });
  const [isSaving, setIsSaving] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    // Strictly avoid silently preselecting hotels[0] when "All Properties" is active!
    const resolvedHotel =
      selectedHotelId && selectedHotelId !== 'ALL' ? selectedHotelId : initialBank?.hotelId || '';
    setTargetHotelId(resolvedHotel);

    const matchedHotel = resolvedHotel ? hotels.find((h) => h.id === resolvedHotel) : undefined;
    setBank({
      bankAccountName: initialBank?.bankAccountName || matchedHotel?.bankAccountName || '',
      bankName: initialBank?.bankName || matchedHotel?.bankName || '',
      bankAccountNumber: initialBank?.bankAccountNumber || matchedHotel?.bankAccountNumber || '',
      bankIfsc: initialBank?.bankIfsc || matchedHotel?.bankIfsc || '',
      paymentTerms: initialBank?.paymentTerms || matchedHotel?.paymentTerms || '',
      commissionStructure: initialBank?.commissionStructure || matchedHotel?.commissionStructure || '',
    });
  }, [isOpen, selectedHotelId, initialBank, hotels]);

  const handleHotelChange = (nextHotelId: string) => {
    setTargetHotelId(nextHotelId);
    const matchedHotel = hotels.find((h) => h.id === nextHotelId);
    setBank({
      bankAccountName: matchedHotel?.bankAccountName || '',
      bankName: matchedHotel?.bankName || '',
      bankAccountNumber: matchedHotel?.bankAccountNumber || '',
      bankIfsc: matchedHotel?.bankIfsc || '',
      paymentTerms: matchedHotel?.paymentTerms || '',
      commissionStructure: matchedHotel?.commissionStructure || '',
    });
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!targetHotelId) {
      toast.error('Please select a hotel or houseboat property.');
      return;
    }
    if (!bank.bankName.trim() || !bank.bankAccountName.trim() || !bank.bankAccountNumber.trim() || !bank.bankIfsc.trim()) {
      toast.error('Beneficiary name, bank name, account number, and IFSC code are required.');
      return;
    }

    setIsSaving(true);
    try {
      await hospitalityApi.updateHotelBankDetails(targetHotelId, {
        bankAccountName: bank.bankAccountName.trim(),
        bankName: bank.bankName.trim(),
        bankAccountNumber: bank.bankAccountNumber.trim(),
        bankIfsc: bank.bankIfsc.trim().toUpperCase(),
        paymentTerms: bank.paymentTerms.trim() || undefined,
        commissionStructure: bank.commissionStructure.trim() || undefined,
      });
      toast.success('Partner bank details saved to database.');
      onSaved?.();
      onClose();
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : 'Failed to save partner bank coordinates.');
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <Dialog open={isOpen} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-w-md rounded-3xl p-6 bg-card">
        <DialogHeader>
          <div className="flex items-center gap-2">
            <div className="p-2 rounded-xl bg-primary/10 text-primary">
              <Building2 className="w-5 h-5" />
            </div>
            <div>
              <DialogTitle className="text-lg">Partner Bank Account &amp; Payout Settings</DialogTitle>
              <DialogDescription className="text-xs">
                Update verified NEFT/RTGS settlement coordinates in PostgreSQL for supplier payouts.
              </DialogDescription>
            </div>
          </div>
        </DialogHeader>

        <form onSubmit={handleSave} className="space-y-4 my-2">
          {!targetHotelId && <ExplicitPropertyNotice context="before updating bank coordinates" />}
          {hotels.length > 0 && (
            <div className="space-y-1.5">
              <Label className="text-xs font-semibold">Partner Property *</Label>
              <Select value={targetHotelId} onValueChange={handleHotelChange}>
                <SelectTrigger className="rounded-xl text-xs h-9">
                  <SelectValue placeholder="Select hotel..." />
                </SelectTrigger>
                <SelectContent>
                  {hotels.map((h) => (
                    <SelectItem key={h.id} value={h.id} className="text-xs">
                      {h.name} ({h.location})
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          )}

          <div className="space-y-1.5">
            <Label className="text-xs font-semibold">Beneficiary / Account Holder Name *</Label>
            <Input
              required
              value={bank.bankAccountName}
              onChange={(e) => setBank((b) => ({ ...b, bankAccountName: e.target.value }))}
              placeholder="Legal account holder name"
              className="rounded-xl text-xs"
            />
          </div>

          <div className="space-y-1.5">
            <Label className="text-xs font-semibold">Bank &amp; Branch Name *</Label>
            <Input
              required
              value={bank.bankName}
              onChange={(e) => setBank((b) => ({ ...b, bankName: e.target.value }))}
              placeholder="Bank name and branch"
              className="rounded-xl text-xs"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label className="text-xs font-semibold">Account Number *</Label>
              <Input
                required
                value={bank.bankAccountNumber}
                onChange={(e) => setBank((b) => ({ ...b, bankAccountNumber: e.target.value }))}
                placeholder="Account number"
                className="rounded-xl font-mono text-xs"
              />
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs font-semibold">IFSC Code *</Label>
              <Input
                required
                value={bank.bankIfsc}
                onChange={(e) => setBank((b) => ({ ...b, bankIfsc: e.target.value.toUpperCase() }))}
                placeholder="11-char IFSC"
                className="rounded-xl font-mono text-xs uppercase"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label className="text-xs font-semibold">Payment Terms</Label>
              <Input
                value={bank.paymentTerms}
                onChange={(e) => setBank((b) => ({ ...b, paymentTerms: e.target.value }))}
                placeholder="e.g. Weekly NEFT"
                className="rounded-xl text-xs"
              />
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs font-semibold">Commission Structure</Label>
              <Input
                value={bank.commissionStructure}
                onChange={(e) => setBank((b) => ({ ...b, commissionStructure: e.target.value }))}
                placeholder="e.g. 15% Net B2B"
                className="rounded-xl text-xs"
              />
            </div>
          </div>

          <div className="p-3 bg-emerald-500/10 rounded-2xl border border-emerald-500/20 text-xs text-emerald-700 dark:text-emerald-300 flex items-center gap-2">
            <ShieldCheck className="w-4 h-4 text-emerald-500 shrink-0" />
            <span>Directly synced to partner hotel master ledger for Finance reconciliation.</span>
          </div>

          <DialogFooter className="flex gap-2 pt-2">
            <Button type="button" variant="outline" onClick={onClose} className="rounded-xl text-xs">
              Cancel
            </Button>
            <Button type="submit" disabled={isSaving || !targetHotelId} className="rounded-xl text-xs font-bold gap-2">
              <Save className="w-3.5 h-3.5" />
              <span>{isSaving ? 'Saving...' : 'Save Bank Details'}</span>
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
};

export default HospitalityPayoutModal;

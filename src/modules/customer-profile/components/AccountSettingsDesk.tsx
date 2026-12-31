import React, { useState } from 'react';
import {
  Bell,
  Download,
  History,
  Laptop,
  Loader2,
  LogOut,
  ShieldCheck,
  User,
} from 'lucide-react';
import { toast } from 'sonner';
import { API_BASE_URL } from '@/lib/api';
import { getPrimaryAuthToken } from '@/lib/authSession';
import { formatIstTimestamp } from '../journeyEngine';
import type { TravelerActivityItem, TravelerSessionItem } from '../types';

interface AccountSettingsDeskProps {
  user: { id?: string; name?: string; email?: string; phone?: string } | null;
  editName: string;
  setEditName: (v: string) => void;
  editPhone: string;
  setEditPhone: (v: string) => void;
  isSaving: boolean;
  onSaveProfile: (e: React.FormEvent) => void;
  notifyWhatsApp: boolean;
  setNotifyWhatsApp: (v: boolean) => void;
  notifySMS: boolean;
  setNotifySMS: (v: boolean) => void;
  notifyBiometrics: boolean;
  setNotifyBiometrics: (v: boolean) => void;
  preferredPace: 'relaxed' | 'balanced' | 'active';
  setPreferredPace: (v: 'relaxed' | 'balanced' | 'active') => void;
  dietary: string;
  setDietary: (v: string) => void;
  onSavePreferences?: (overrides?: Partial<{ notifyWhatsApp: boolean; notifySMS: boolean; notifyBiometrics: boolean; preferredPace: 'relaxed' | 'balanced' | 'active'; dietary: string }>) => void;
  sessions: TravelerSessionItem[];
  activeBrowserAgent?: string;
  activity: TravelerActivityItem[];
  onRevokeAllSessions: () => Promise<void>;
  onLogout: () => void;
}

export const AccountSettingsDesk: React.FC<AccountSettingsDeskProps> = ({
  user,
  editName,
  setEditName,
  editPhone,
  setEditPhone,
  isSaving,
  onSaveProfile,
  notifyWhatsApp,
  setNotifyWhatsApp,
  notifySMS,
  setNotifySMS,
  notifyBiometrics,
  setNotifyBiometrics,
  preferredPace,
  setPreferredPace,
  dietary,
  setDietary,
  onSavePreferences,
  sessions,
  activeBrowserAgent,
  activity,
  onRevokeAllSessions,
  onLogout,
}) => {
  const [revoking, setRevoking] = useState(false);
  const [exporting, setExporting] = useState(false);

  const handleExportData = async () => {
    const token = getPrimaryAuthToken();
    setExporting(true);
    try {
      if (token) {
        const res = await fetch(`${API_BASE_URL}/users/me/export`, {
          headers: { Authorization: `Bearer ${token}` },
        });
        if (res.ok) {
          const data = await res.json();
          const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
          const url = URL.createObjectURL(blob);
          const a = document.createElement('a');
          a.href = url;
          a.download = `kashmir-curators-dpdp-export-${user?.id?.slice(-4) || 'me'}.json`;
          a.click();
          URL.revokeObjectURL(url);
          toast.success('Complete DPDP data archive downloaded.');
          return;
        }
      }
      toast.error('Unable to retrieve your full account archive right now.');
    } catch {
      toast.error('Network error exporting your account data.');
    } finally {
      setExporting(false);
    }
  };

  return (
    <div className="space-y-5 text-left">
      <section className="tos-card p-5 sm:p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="tos-display text-2xl font-semibold" style={{ color: 'var(--tos-ink)' }}>
            Account & Security
          </h2>
          <p className="text-sm mt-0.5" style={{ color: 'var(--tos-ink-muted)' }}>
            Identity, travel preferences, notifications, active devices, and activity history.
          </p>
        </div>
        <button type="button" onClick={onLogout} className="tos-btn-secondary text-xs self-start sm:self-auto" style={{ color: 'var(--tos-err-ink)' }}>
          <LogOut className="w-3.5 h-3.5" aria-hidden="true" />
          <span>Sign out</span>
        </button>
      </section>

      <section className="tos-card p-5 sm:p-6 space-y-5">
        <h3 className="tos-display text-lg font-semibold flex items-center gap-2" style={{ color: 'var(--tos-ink)' }}>
          <User className="w-4 h-4" style={{ color: 'var(--tos-accent-ink)' }} aria-hidden="true" />
          <span>Profile details</span>
        </h3>
        <form onSubmit={onSaveProfile} className="space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label htmlFor="acct-name" className="text-xs font-semibold block mb-1.5" style={{ color: 'var(--tos-ink-soft)' }}>
                Full name
              </label>
              <input id="acct-name" value={editName} onChange={(e) => setEditName(e.target.value)} className="tos-input" required />
            </div>
            <div>
              <label htmlFor="acct-email" className="text-xs font-semibold block mb-1.5" style={{ color: 'var(--tos-ink-soft)' }}>
                Email address
              </label>
              <input id="acct-email" value={user?.email || ''} readOnly className="tos-input opacity-70 cursor-not-allowed" />
            </div>
            <div>
              <label htmlFor="acct-phone" className="text-xs font-semibold block mb-1.5" style={{ color: 'var(--tos-ink-soft)' }}>
                Mobile / WhatsApp
              </label>
              <input id="acct-phone" value={editPhone} onChange={(e) => setEditPhone(e.target.value)} placeholder="+91 98XXX XXXXX" className="tos-input" />
            </div>
            <div>
              <label htmlFor="acct-diet" className="text-xs font-semibold block mb-1.5" style={{ color: 'var(--tos-ink-soft)' }}>
                Dietary preference
              </label>
              <select
                id="acct-diet"
                value={dietary}
                onChange={(e) => {
                  setDietary(e.target.value);
                  onSavePreferences?.({ dietary: e.target.value });
                }}
                className="tos-input"
              >
                <option value="Standard / Wazwan">Kashmiri (Halal / Wazwan)</option>
                <option value="Vegetarian">Vegetarian</option>
                <option value="Jain">Jain</option>
                <option value="Continental">Continental</option>
              </select>
            </div>
          </div>

          <div>
            <span className="text-xs font-semibold block mb-2" style={{ color: 'var(--tos-ink-soft)' }}>
              Travel pace
            </span>
            <div className="flex flex-wrap gap-2">
              {(['relaxed', 'balanced', 'active'] as const).map((pace) => (
                <button
                  key={pace}
                  type="button"
                  aria-pressed={preferredPace === pace}
                  onClick={() => {
                    setPreferredPace(pace);
                    onSavePreferences?.({ preferredPace: pace });
                  }}
                  className="tos-tab-chip capitalize"
                >
                  {pace}
                </button>
              ))}
            </div>
          </div>

          <div className="flex justify-end">
            <button type="submit" disabled={isSaving} className="tos-btn-primary text-xs px-6">
              {isSaving ? <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" /> : null}
              <span>Save changes</span>
            </button>
          </div>
        </form>
      </section>

      <section className="tos-card p-5 sm:p-6 space-y-4">
        <h3 className="tos-display text-lg font-semibold flex items-center gap-2" style={{ color: 'var(--tos-ink)' }}>
          <Bell className="w-4 h-4" style={{ color: 'var(--tos-accent-ink)' }} aria-hidden="true" />
          <span>Communication preferences</span>
        </h3>
        <div className="space-y-2.5">
          {[
            {
              id: 'pref-wa',
              label: 'WhatsApp trip updates',
              desc: 'Confirmations, driver numbers, and schedule alerts.',
              checked: notifyWhatsApp,
              onChange: (val: boolean) => {
                setNotifyWhatsApp(val);
                onSavePreferences?.({ notifyWhatsApp: val });
              },
            },
            {
              id: 'pref-sms',
              label: 'SMS offline fallback',
              desc: 'Critical updates when mobile data is unavailable.',
              checked: notifySMS,
              onChange: (val: boolean) => {
                setNotifySMS(val);
                onSavePreferences?.({ notifySMS: val });
              },
            },
            {
              id: 'pref-bio',
              label: 'Biometric quick unlock preference',
              desc: 'Saved preference for devices supporting WebAuthn.',
              checked: notifyBiometrics,
              onChange: (val: boolean) => {
                setNotifyBiometrics(val);
                onSavePreferences?.({ notifyBiometrics: val });
              },
            },
          ].map((item) => (
            <label
              key={item.id}
              htmlFor={item.id}
              className="tos-card-soft p-4 flex items-center justify-between gap-4 cursor-pointer"
            >
              <div>
                <span className="text-sm font-semibold block" style={{ color: 'var(--tos-ink)' }}>{item.label}</span>
                <span className="text-xs" style={{ color: 'var(--tos-ink-muted)' }}>{item.desc}</span>
              </div>
              <input
                id={item.id}
                type="checkbox"
                checked={item.checked}
                onChange={(e) => item.onChange(e.target.checked)}
                className="w-5 h-5 accent-[#103D32] cursor-pointer shrink-0"
              />
            </label>
          ))}
        </div>
      </section>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <section className="tos-card p-5 sm:p-6 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <h3 className="tos-display text-base font-semibold flex items-center gap-2" style={{ color: 'var(--tos-ink)' }}>
              <Laptop className="w-4 h-4" style={{ color: 'var(--tos-accent-ink)' }} aria-hidden="true" />
              <span>Active devices</span>
            </h3>
            <button
              type="button"
              disabled={revoking}
              onClick={async () => {
                setRevoking(true);
                try {
                  await onRevokeAllSessions();
                } finally {
                  setRevoking(false);
                }
              }}
              className="text-xs font-semibold underline-offset-4 hover:underline"
              style={{ color: 'var(--tos-err-ink)' }}
            >
              {revoking ? 'Signing out…' : 'Sign out all devices'}
            </button>
          </div>
          <div className="tos-card-soft p-3.5 text-xs space-y-1">
            <span className="tos-pill tos-pill-ok">Current browser</span>
            <p className="truncate mt-1" style={{ color: 'var(--tos-ink-soft)' }}>
              {activeBrowserAgent || 'Authenticated web session'}
            </p>
          </div>
          {sessions.length > 0 && (
            <ul className="space-y-2 text-xs">
              {sessions.map((s) => (
                <li key={s.id} className="tos-card-soft p-3 flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <p className="font-medium truncate" style={{ color: 'var(--tos-ink)' }}>{s.device}</p>
                    <p style={{ color: 'var(--tos-ink-muted)' }}>
                      {[s.ipMasked, formatIstTimestamp(s.lastSeenAt)].filter(Boolean).join(' · ')}
                    </p>
                  </div>
                  <span className={`tos-pill ${s.active ? 'tos-pill-ok' : 'tos-pill-neutral'}`}>
                    {s.active ? 'Active' : 'Expired'}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="tos-card p-5 sm:p-6 space-y-4">
          <h3 className="tos-display text-base font-semibold flex items-center gap-2" style={{ color: 'var(--tos-ink)' }}>
            <History className="w-4 h-4" style={{ color: 'var(--tos-accent-ink)' }} aria-hidden="true" />
            <span>Recent activity</span>
          </h3>
          {activity.length === 0 ? (
            <p className="text-xs" style={{ color: 'var(--tos-ink-muted)' }}>
              Security events, reward claims, and support submissions appear here.
            </p>
          ) : (
            <ul className="space-y-2 text-xs max-h-[260px] overflow-y-auto">
              {activity.map((entry) => (
                <li key={entry.id} className="tos-card-soft p-3 flex items-center justify-between gap-3">
                  <span className="font-medium" style={{ color: 'var(--tos-ink)' }}>
                    {entry.action.replace(/_/g, ' ')}
                  </span>
                  <span className="shrink-0" style={{ color: 'var(--tos-ink-muted)' }}>
                    {formatIstTimestamp(entry.createdAt)}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      <section className="tos-card p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <ShieldCheck className="w-5 h-5 shrink-0" style={{ color: 'var(--tos-accent-ink)' }} aria-hidden="true" />
          <div>
            <p className="text-sm font-semibold" style={{ color: 'var(--tos-ink)' }}>Export your profile data</p>
            <p className="text-xs" style={{ color: 'var(--tos-ink-muted)' }}>Download a JSON copy of your basic account info and preferences.</p>
          </div>
        </div>
        <button type="button" disabled={exporting} onClick={() => void handleExportData()} className="tos-btn-secondary text-xs">
          {exporting ? <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" /> : <Download className="w-4 h-4" aria-hidden="true" />}
          <span>{exporting ? 'Exporting…' : 'Export DPDP JSON'}</span>
        </button>
      </section>
    </div>
  );
};

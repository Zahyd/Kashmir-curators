import React, { useState } from 'react';
import {
  FileText,
  Upload,
  Trash2,
  ExternalLink,
  Lock,
  Loader2,
  FolderOpen,
} from 'lucide-react';
import type { UploadedDoc } from '../types';

interface DocumentVaultDeskProps {
  documents: UploadedDoc[];
  isUploading: boolean;
  onUploadFile: (e: React.ChangeEvent<HTMLInputElement>) => Promise<void>;
  onDeleteDocument: (docId: string, docName: string) => void;
  fileInputRef: React.RefObject<HTMLInputElement>;
  selectedDocType: string;
  onSelectDocType: (type: 'Aadhaar Card' | 'Passport' | 'Flight Ticket' | 'Other') => void;
}

export const DocumentVaultDesk: React.FC<DocumentVaultDeskProps> = ({
  documents,
  isUploading,
  onUploadFile,
  onDeleteDocument,
  fileInputRef,
  selectedDocType,
  onSelectDocType,
}) => {
  const [filterCategory, setFilterCategory] = useState<'ALL' | 'IDENTITY' | 'TICKETS'>('ALL');

  const filteredDocs = documents.filter((doc) => {
    if (filterCategory === 'IDENTITY' && !['Aadhaar Card', 'Passport'].includes(doc.type)) return false;
    if (filterCategory === 'TICKETS' && !['Flight Ticket', 'Other'].includes(doc.type)) return false;
    return true;
  });

  return (
    <div className="space-y-5 text-left">
      <section className="tos-card p-5 sm:p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="tos-display text-2xl font-semibold" style={{ color: 'var(--tos-ink)' }}>
            Travel Document Vault
          </h2>
          <p className="text-sm mt-0.5" style={{ color: 'var(--tos-ink-muted)' }}>
            Store IDs, flight tickets, and permits for faster property check-ins.
          </p>
        </div>
        <span className="tos-pill tos-pill-neutral self-start sm:self-auto">
          <Lock className="w-3.5 h-3.5" aria-hidden="true" />
          <span>Private to your account</span>
        </span>
      </section>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        <section className="tos-card p-5 sm:p-6 flex flex-col justify-between gap-5">
          <div className="space-y-4">
            <div>
              <h3 className="tos-display text-base font-semibold flex items-center gap-2" style={{ color: 'var(--tos-ink)' }}>
                <Upload className="w-4 h-4" style={{ color: 'var(--tos-accent-ink)' }} aria-hidden="true" />
                <span>Upload document</span>
              </h3>
              <p className="text-xs mt-1" style={{ color: 'var(--tos-ink-muted)' }}>
                JPG, PNG, or PDF up to 5 MB.
              </p>
            </div>
            <div>
              <label htmlFor="vault-doc-type" className="text-xs font-semibold block mb-1.5" style={{ color: 'var(--tos-ink-soft)' }}>
                Category
              </label>
              <select
                id="vault-doc-type"
                value={selectedDocType}
                onChange={(e) => onSelectDocType(e.target.value as 'Aadhaar Card' | 'Passport' | 'Flight Ticket' | 'Other')}
                className="tos-input"
              >
                <option value="Aadhaar Card">Aadhaar Card</option>
                <option value="Passport">Passport / Visa</option>
                <option value="Flight Ticket">Flight Ticket / Boarding Pass</option>
                <option value="Other">Other Travel Document</option>
              </select>
            </div>
          </div>

          <div>
            <input
              type="file"
              ref={fileInputRef}
              onChange={onUploadFile}
              accept=".pdf,.jpg,.jpeg,.png"
              className="hidden"
            />
            <button
              type="button"
              disabled={isUploading}
              onClick={() => fileInputRef.current?.click()}
              className="tos-btn-primary text-xs w-full"
            >
              {isUploading ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                  <span>Uploading…</span>
                </>
              ) : (
                <>
                  <Upload className="w-4 h-4" aria-hidden="true" />
                  <span>Select file & upload</span>
                </>
              )}
            </button>
          </div>
        </section>

        <section className="lg:col-span-2 tos-card p-5 sm:p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b" style={{ borderColor: 'var(--tos-border)' }}>
            <h3 className="tos-display text-base font-semibold flex items-center gap-2" style={{ color: 'var(--tos-ink)' }}>
              <FolderOpen className="w-4 h-4" style={{ color: 'var(--tos-accent-ink)' }} aria-hidden="true" />
              <span>Stored files ({documents.length})</span>
            </h3>
            <div className="flex items-center gap-1.5">
              {(['ALL', 'IDENTITY', 'TICKETS'] as const).map((cat) => (
                <button
                  key={cat}
                  type="button"
                  aria-pressed={filterCategory === cat}
                  onClick={() => setFilterCategory(cat)}
                  className="tos-tab-chip text-xs min-h-[34px] px-3"
                >
                  {cat}
                </button>
              ))}
            </div>
          </div>

          {filteredDocs.length === 0 ? (
            <div className="py-12 text-center space-y-2">
              <FileText className="w-9 h-9 mx-auto" style={{ color: 'var(--tos-ink-muted)' }} aria-hidden="true" />
              <p className="text-sm font-semibold" style={{ color: 'var(--tos-ink)' }}>No documents stored</p>
              <p className="text-xs" style={{ color: 'var(--tos-ink-muted)' }}>
                Upload identity proofs or flight tickets to keep them ready for arrival.
              </p>
            </div>
          ) : (
            <ul className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {filteredDocs.map((doc) => (
                <li key={doc.id} className="tos-card-soft p-4 flex items-center justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    <span
                      className="w-10 h-10 rounded-xl flex items-center justify-center shrink-0"
                      style={{ background: 'var(--tos-pine-soft)', color: 'var(--tos-accent-ink)' }}
                    >
                      <FileText className="w-4 h-4" aria-hidden="true" />
                    </span>
                    <div className="min-w-0">
                      <p className="text-xs font-semibold truncate" style={{ color: 'var(--tos-ink)' }}>
                        {doc.name}
                      </p>
                      <p className="text-[11px]" style={{ color: 'var(--tos-ink-muted)' }}>
                        {doc.type} · {doc.uploadedAt}
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    {doc.url && (doc.url.startsWith('/') || /^https?:\/\//i.test(doc.url)) && (
                      <a
                        href={doc.url}
                        target="_blank"
                        rel="noreferrer"
                        aria-label={`Open ${doc.name}`}
                        className="p-2 rounded-lg hover:bg-[var(--tos-surface)]"
                        style={{ color: 'var(--tos-ink-soft)' }}
                      >
                        <ExternalLink className="w-4 h-4" aria-hidden="true" />
                      </a>
                    )}
                    <button
                      type="button"
                      onClick={() => onDeleteDocument(doc.id, doc.name)}
                      aria-label={`Delete ${doc.name}`}
                      className="p-2 rounded-lg hover:bg-[var(--tos-err-bg)]"
                      style={{ color: 'var(--tos-err-ink)' }}
                    >
                      <Trash2 className="w-4 h-4" aria-hidden="true" />
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
};

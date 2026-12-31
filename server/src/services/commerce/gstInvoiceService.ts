export interface InvoiceLineItem {
  description: string;
  sacCode: string;
  quantity: number;
  unitPriceInr: number;
  amountInr: number;
}

export interface GstBreakdown {
  taxableInr: number;
  discountInr: number;
  cgstInr: number;
  sgstInr: number;
  igstInr: number;
  totalGstInr: number;
  grandTotalInr: number;
  taxRatePct: number;
  isIntraState: boolean;
}

export const DEFAULT_SUPPLIER_STATE = 'Jammu and Kashmir';

const GSTIN_REGEX = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;

export function isValidGstin(raw?: string | null): boolean {
  if (!raw) return false;
  return GSTIN_REGEX.test(raw.trim().toUpperCase());
}

export function normalizeIndianState(raw?: string | null): string {
  const s = String(raw || '')
    .trim()
    .toLowerCase()
    .replace(/&/g, 'and')
    .replace(/\s+/g, ' ');
  if (!s) return 'jammu and kashmir';
  if (s === 'j&k' || s === 'jk' || s === 'jammu & kashmir' || s === 'jammu and kashmir') {
    return 'jammu and kashmir';
  }
  return s;
}

export function resolveSacCode(itemType?: string | null): string {
  const t = String(itemType || '').toUpperCase();
  if (t === 'HOTEL' || t === 'HOUSEBOAT' || t === 'STAY') return '996311';
  if (t === 'CAB' || t === 'TRANSFER' || t === 'TRANSPORT') return '996412';
  return '998551'; // Tour operator & holiday package services
}

/**
 * Returns Indian Financial Year label in `YY-YY` format using IST calendar date.
 * Example: 2026-12-31 -> "26-27", 2027-04-01 -> "27-28".
 */
export function getIndianFinancialYear(date: Date = new Date()): string {
  const ist = new Date(date.getTime() + 5.5 * 60 * 60 * 1000);
  const year = ist.getUTCFullYear();
  const month = ist.getUTCMonth() + 1; // 1..12
  const startYear = month >= 4 ? year : year - 1;
  const endYear = startYear + 1;
  return `${String(startYear).slice(-2)}-${String(endYear).slice(-2)}`;
}

export function formatInvoiceNumber(
  kind: 'TAX_INVOICE' | 'CREDIT_NOTE',
  financialYear: string,
  sequenceNo: number
): string {
  const prefix = kind === 'CREDIT_NOTE' ? 'KCCN' : 'KC';
  return `${prefix}/${financialYear}/${String(sequenceNo).padStart(4, '0')}`;
}

/**
 * Integer-paise GST breakdown calculator.
 * Intra-state (e.g., Jammu and Kashmir -> Jammu and Kashmir) splits 50/50 into CGST + SGST.
 * Inter-state charges full IGST.
 */
export function computeGstBreakdown(input: {
  subtotalInr: number;
  discountInr?: number;
  taxRatePct?: number;
  customerState?: string | null;
  supplierState?: string | null;
}): GstBreakdown {
  const subtotalP = Math.max(0, Math.round(Number(input.subtotalInr || 0) * 100));
  const rawDiscountP = Math.max(0, Math.round(Number(input.discountInr || 0) * 100));
  const discountP = Math.min(rawDiscountP, subtotalP);
  const taxableP = subtotalP - discountP;
  const taxRatePct = Math.max(0, Math.min(28, Number(input.taxRatePct ?? 5)));

  const totalGstP = Math.round(taxableP * (taxRatePct / 100));
  const isIntraState =
    normalizeIndianState(input.customerState || input.supplierState || DEFAULT_SUPPLIER_STATE) ===
    normalizeIndianState(input.supplierState || DEFAULT_SUPPLIER_STATE);

  const cgstP = isIntraState ? Math.floor(totalGstP / 2) : 0;
  const sgstP = isIntraState ? totalGstP - cgstP : 0;
  const igstP = isIntraState ? 0 : totalGstP;
  const grandTotalP = taxableP + totalGstP;

  return {
    taxableInr: taxableP / 100,
    discountInr: discountP / 100,
    cgstInr: cgstP / 100,
    sgstInr: sgstP / 100,
    igstInr: igstP / 100,
    totalGstInr: totalGstP / 100,
    grandTotalInr: grandTotalP / 100,
    taxRatePct,
    isIntraState,
  };
}

function escapeHtml(raw: unknown): string {
  return String(raw ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function formatInr(amount: unknown): string {
  const n = Number(amount || 0);
  return `₹${n.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

export function renderInvoiceHtml(invoice: {
  invoiceNumber: string;
  kind: string;
  status: string;
  issuedAt: Date | string;
  supplierName: string;
  supplierGstin?: string | null;
  supplierState: string;
  customerName: string;
  customerEmail?: string | null;
  customerState?: string | null;
  customerGstin?: string | null;
  sacCode: string;
  taxableInr: unknown;
  discountInr: unknown;
  cgstInr: unknown;
  sgstInr: unknown;
  igstInr: unknown;
  totalGstInr: unknown;
  grandTotalInr: unknown;
  taxRatePct: unknown;
  lineItemsJson: unknown;
  notes?: string | null;
}): string {
  const isCredit = invoice.kind === 'CREDIT_NOTE';
  const docTitle = isCredit ? 'GST Credit Note' : 'Tax Invoice';
  const items = Array.isArray(invoice.lineItemsJson)
    ? (invoice.lineItemsJson as InvoiceLineItem[])
    : [];
  const rawIssued = invoice.issuedAt ? new Date(invoice.issuedAt) : new Date();
  const safeIssued = Number.isNaN(rawIssued.getTime()) ? new Date() : rawIssued;
  const issuedDate = new Intl.DateTimeFormat('en-IN', {
    timeZone: 'Asia/Kolkata',
    dateStyle: 'medium',
  }).format(safeIssued);

  const rowsHtml = items
    .map(
      (item, idx) => `
      <tr>
        <td>${idx + 1}</td>
        <td>${escapeHtml(item.description)}</td>
        <td>${escapeHtml(item.sacCode || invoice.sacCode)}</td>
        <td style="text-align:right">${escapeHtml(item.quantity)}</td>
        <td style="text-align:right">${formatInr(item.unitPriceInr)}</td>
        <td style="text-align:right">${formatInr(item.amountInr)}</td>
      </tr>`
    )
    .join('');

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <title>${escapeHtml(docTitle)} ${escapeHtml(invoice.invoiceNumber)}</title>
  <style>
    @page { size: A4; margin: 14mm; }
    body { font-family: system-ui, -apple-system, sans-serif; color: #151A17; background: #FAF9F6; margin: 0; padding: 24px; }
    .sheet { max-width: 780px; margin: 0 auto; background: #fff; border: 1px solid #E5E2D9; border-radius: 12px; padding: 32px; }
    .header { display: flex; justify-content: space-between; align-items: flex-start; border-bottom: 2px solid #0B332B; padding-bottom: 18px; margin-bottom: 22px; }
    .brand { font-size: 20px; font-weight: 700; color: #0B332B; }
    .badge { display: inline-block; padding: 4px 10px; border-radius: 999px; font-size: 11px; font-weight: 600; background: ${isCredit ? '#FAE8E8' : '#E5F3EB'}; color: ${isCredit ? '#8A1C1C' : '#14532D'}; }
    .meta { display: grid; grid-template-columns: 1fr 1fr; gap: 20px; margin-bottom: 24px; font-size: 13px; line-height: 1.5; }
    table { width: 100%; border-collapse: collapse; font-size: 13px; margin-bottom: 22px; }
    th { text-align: left; background: #F3F0E9; color: #0B332B; padding: 10px 8px; border-bottom: 1px solid #D9D5CB; }
    td { padding: 10px 8px; border-bottom: 1px solid #EFECE4; }
    .totals { width: 320px; margin-left: auto; font-size: 13px; }
    .totals div { display: flex; justify-content: space-between; padding: 5px 0; }
    .grand { border-top: 2px solid #0B332B; margin-top: 6px; padding-top: 8px; font-size: 16px; font-weight: 700; color: #0B332B; }
    .footer { margin-top: 28px; font-size: 11px; color: #526058; border-top: 1px solid #E5E2D9; padding-top: 14px; }
    @media print { body { background: #fff; padding: 0; } .sheet { border: none; padding: 0; } .no-print { display: none; } }
  </style>
</head>
<body>
  <div class="sheet">
    <div class="header">
      <div>
        <div class="brand">${escapeHtml(invoice.supplierName)}</div>
        <div style="font-size:12px;color:#526058;margin-top:4px;">State: ${escapeHtml(invoice.supplierState)}${invoice.supplierGstin ? ` · GSTIN: ${escapeHtml(invoice.supplierGstin)}` : ''}</div>
      </div>
      <div style="text-align:right">
        <span class="badge">${escapeHtml(docTitle)}</span>
        <div style="font-family:monospace;font-weight:700;font-size:14px;margin-top:6px;">${escapeHtml(invoice.invoiceNumber)}</div>
        <div style="font-size:12px;color:#526058;">Issued: ${escapeHtml(issuedDate)} (IST)</div>
      </div>
    </div>
    <div class="meta">
      <div>
        <strong>Billed To</strong><br/>
        ${escapeHtml(invoice.customerName)}<br/>
        ${invoice.customerEmail ? `${escapeHtml(invoice.customerEmail)}<br/>` : ''}
        State: ${escapeHtml(invoice.customerState || invoice.supplierState)}
        ${invoice.customerGstin ? `<br/>GSTIN: ${escapeHtml(invoice.customerGstin)}` : ''}
      </div>
      <div style="text-align:right">
        <strong>Document Status:</strong> ${escapeHtml(invoice.status)}<br/>
        <strong>Primary SAC:</strong> ${escapeHtml(invoice.sacCode)}<br/>
        <strong>GST Rate:</strong> ${escapeHtml(invoice.taxRatePct)}%
      </div>
    </div>
    <table>
      <thead>
        <tr>
          <th>#</th>
          <th>Service Description</th>
          <th>SAC</th>
          <th style="text-align:right">Qty</th>
          <th style="text-align:right">Rate</th>
          <th style="text-align:right">Amount</th>
        </tr>
      </thead>
      <tbody>${rowsHtml}</tbody>
    </table>
    <div class="totals">
      ${Number(invoice.discountInr) > 0 ? `<div><span>Discount Applied</span><span>-${formatInr(invoice.discountInr)}</span></div>` : ''}
      <div><span>Taxable Value</span><span>${formatInr(invoice.taxableInr)}</span></div>
      ${Number(invoice.cgstInr) > 0 ? `<div><span>CGST (${Number(invoice.taxRatePct) / 2}%)</span><span>${formatInr(invoice.cgstInr)}</span></div>` : ''}
      ${Number(invoice.sgstInr) > 0 ? `<div><span>SGST (${Number(invoice.taxRatePct) / 2}%)</span><span>${formatInr(invoice.sgstInr)}</span></div>` : ''}
      ${Number(invoice.igstInr) > 0 ? `<div><span>IGST (${Number(invoice.taxRatePct)}%)</span><span>${formatInr(invoice.igstInr)}</span></div>` : ''}
      <div class="grand"><span>${isCredit ? 'Total Credit' : 'Grand Total'}</span><span>${formatInr(invoice.grandTotalInr)}</span></div>
    </div>
    ${invoice.notes ? `<p style="font-size:12px;color:#34403A;margin-top:16px;"><strong>Notes:</strong> ${escapeHtml(invoice.notes)}</p>` : ''}
    <div class="footer">
      Computer-generated ${escapeHtml(docTitle)} by ${escapeHtml(invoice.supplierName)}. Amounts in INR (₹).
    </div>
  </div>
</body>
</html>`;
}

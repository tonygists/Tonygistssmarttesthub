import React, { useEffect, useState, useCallback, useRef } from 'react';
import { createPortal } from 'react-dom';
import {
  CheckCircle2,
  Download,
  Printer,
  X,
  AlertCircle,
  RotateCw,
  ShieldCheck,
  FileText,
  FileCheck2
} from 'lucide-react';
// @ts-ignore
import defaultLogoUrl from '../assets/images/tonygists_logo_1781254317413.jpg';
import {
  OfficialReceiptData,
  fetchOfficialReceipt,
  fetchOfficialReceiptPdfBytes,
  downloadOfficialReceiptPdf
} from '../services/school-fees-client';

interface OfficialFeeReceiptModalProps {
  reference: string | null;
  autoPrint?: boolean;
  onClose: () => void;
}

function formatMoney(amount: number, currency = 'NGN') {
  const symbol = currency === 'NGN' ? '₦' : `${currency} `;
  return `${symbol}${Number(amount || 0).toLocaleString('en-NG', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2
  })}`;
}

function formatDateTime(iso?: string) {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString('en-GB', {
    year: 'numeric',
    month: 'short',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit'
  });
}

function getSchoolInitials(schoolName: string): string {
  const words = String(schoolName || '')
    .replace(/[^a-zA-Z0-9\s]/g, ' ')
    .trim()
    .split(/\s+/)
    .filter((w) => w.length > 0 && !['of', 'and', 'the', 'for'].includes(w.toLowerCase()));
  if (words.length >= 2) {
    return (words[0][0] + words[1][0]).toUpperCase();
  }
  return String(schoolName || 'SC').slice(0, 2).toUpperCase();
}

function ReceiptDocumentContent({ receipt }: { receipt: OfficialReceiptData }) {
  const logoSrc = receipt.schoolLogo || (!receipt.isRegisteredSchool ? defaultLogoUrl : '');
  const contactItems = [receipt.schoolPhone, receipt.schoolEmail].filter(Boolean);
  const items =
    receipt.items && receipt.items.length > 0
      ? receipt.items
      : [{ category: receipt.paymentDescription || 'School Fees Payment', amount: receipt.amountPaid }];

  const assessed = receipt.assessedFeeBreakdown || [];
  const showAssessedSchedule =
    assessed.length > 0 &&
    (assessed.length !== items.length ||
      assessed.some((a, i) => a.category !== items[i]?.category || Math.abs(a.amount - (items[i]?.amount || 0)) > 0.01));

  return (
    <div
      id="printable-fee-receipt-document"
      className="bg-white text-slate-900 border border-slate-300 rounded-xl shadow-sm overflow-hidden max-w-3xl mx-auto font-sans"
    >
      {/* Top Official Accent Band */}
      <div className="h-2 bg-slate-900 w-full" />

      <div className="p-5 sm:p-8 space-y-5">
        {/* School Branding & Receipt Badge Header */}
        <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4 pb-5 border-b border-slate-200">
          <div className="flex items-start gap-4">
            {logoSrc ? (
              <div className="w-16 h-16 sm:w-20 sm:h-20 rounded-xl border border-slate-200 bg-white p-1.5 flex items-center justify-center shrink-0 overflow-hidden">
                <img
                  src={logoSrc}
                  alt={`${receipt.schoolName} Logo`}
                  className="w-full h-full object-contain"
                />
              </div>
            ) : (
              <div
                aria-label={`${receipt.schoolName} Crest`}
                className="w-16 h-16 sm:w-20 sm:h-20 rounded-xl border-2 border-emerald-500 bg-slate-900 text-white flex flex-col items-center justify-center shrink-0 shadow-xs"
              >
                <span className="text-xl sm:text-2xl font-black tracking-tight">
                  {getSchoolInitials(receipt.schoolName)}
                </span>
                <span className="text-[8px] font-bold uppercase tracking-widest text-emerald-300 mt-0.5">
                  BURSARY
                </span>
              </div>
            )}

            <div className="space-y-1">
              <h1 className="text-base sm:text-xl font-black tracking-tight text-slate-900 uppercase">
                {receipt.schoolName}
              </h1>
              {receipt.schoolAddress && (
                <p className="text-xs text-slate-600 leading-snug max-w-md">
                  {receipt.schoolAddress}
                </p>
              )}
              {contactItems.length > 0 && (
                <p className="text-xs text-slate-500 font-medium">
                  {contactItems.join('  •  ')}
                </p>
              )}
            </div>
          </div>

          <div className="sm:text-right flex sm:flex-col items-center sm:items-end justify-between gap-2 bg-emerald-50 border border-emerald-200 rounded-xl px-4 py-3 shrink-0">
            <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-emerald-600 text-white text-[11px] font-black tracking-wider uppercase">
              <CheckCircle2 className="w-3.5 h-3.5" />
              <span>STATUS: {receipt.paymentStatus}</span>
            </span>
            <div className="sm:mt-1 text-right">
              <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500 block">
                Receipt Number
              </span>
              <span className="text-sm font-mono font-black text-slate-900">
                {receipt.receiptNumber}
              </span>
            </div>
          </div>
        </div>

        {/* Official Bursary Receipt Heading */}
        <div className="bg-slate-100 border border-slate-200 rounded-lg py-2.5 px-4 text-center space-y-0.5">
          <h2 className="text-xs sm:text-sm font-black tracking-widest uppercase text-slate-900">
            {receipt.receiptTitle || 'OFFICIAL BURSARY RECEIPT'}
          </h2>
          <p className="text-[10px] font-bold tracking-wider uppercase text-slate-500">
            {receipt.receiptSubtitle || 'Official School Fees Payment Receipt'}
          </p>
        </div>

        {/* Prominent Amount Paid Highlight + Official PAID Stamp */}
        <div className="bg-emerald-50/70 border border-emerald-200 rounded-xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <span className="text-[11px] font-bold uppercase tracking-wider text-emerald-800 block">
              Total Amount Paid This Transaction
            </span>
            <span className="text-xs text-emerald-700">
              {receipt.paymentDescription} &bull; {receipt.academicSession} ({receipt.term})
            </span>
          </div>
          <div className="flex items-center justify-between sm:justify-end gap-3">
            <div className="text-2xl sm:text-3xl font-black font-mono text-emerald-700">
              {formatMoney(receipt.amountPaid, receipt.currency)}
            </div>
            <div className="border-2 border-emerald-600 bg-white/90 text-emerald-700 rounded-lg px-2.5 py-1 text-center shrink-0">
              <span className="block text-[11px] font-black tracking-widest leading-none">PAID</span>
              <span className="block text-[8px] font-bold uppercase tracking-wider text-emerald-600 mt-0.5">
                VERIFIED
              </span>
            </div>
          </div>
        </div>

        {/* Student Information & Payment Details Grid */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="border border-slate-200 rounded-xl p-4 bg-slate-50/60 space-y-2.5">
            <h3 className="text-[11px] font-black uppercase tracking-wider text-slate-700 border-b border-slate-200 pb-1.5">
              Student Information
            </h3>
            <dl className="space-y-1.5 text-xs">
              <div className="flex justify-between gap-3">
                <dt className="text-slate-500 font-medium">Student Name</dt>
                <dd className="font-bold text-slate-900 text-right">{receipt.studentName}</dd>
              </div>
              <div className="flex justify-between gap-3">
                <dt className="text-slate-500 font-medium">Registration No</dt>
                <dd className="font-mono font-bold text-slate-900 text-right">{receipt.regNumber}</dd>
              </div>
              <div className="flex justify-between gap-3">
                <dt className="text-slate-500 font-medium">Class / Level</dt>
                <dd className="font-semibold text-slate-900 text-right">{receipt.classLevel}</dd>
              </div>
              {receipt.department && (
                <div className="flex justify-between gap-3">
                  <dt className="text-slate-500 font-medium">Department / Course</dt>
                  <dd className="font-semibold text-slate-900 text-right">{receipt.department}</dd>
                </div>
              )}
              <div className="flex justify-between gap-3">
                <dt className="text-slate-500 font-medium">Email</dt>
                <dd className="font-mono text-[11px] text-slate-700 text-right break-all">{receipt.email}</dd>
              </div>
            </dl>
          </div>

          <div className="border border-slate-200 rounded-xl p-4 bg-slate-50/60 space-y-2.5">
            <h3 className="text-[11px] font-black uppercase tracking-wider text-slate-700 border-b border-slate-200 pb-1.5">
              Transaction Details
            </h3>
            <dl className="space-y-1.5 text-xs">
              <div className="flex justify-between gap-3">
                <dt className="text-slate-500 font-medium">Reference ID</dt>
                <dd className="font-mono font-bold text-slate-900 text-right break-all">
                  {receipt.transactionReference}
                </dd>
              </div>
              <div className="flex justify-between gap-3">
                <dt className="text-slate-500 font-medium">Academic Session</dt>
                <dd className="font-semibold text-slate-900 text-right">{receipt.academicSession}</dd>
              </div>
              <div className="flex justify-between gap-3">
                <dt className="text-slate-500 font-medium">Term / Semester</dt>
                <dd className="font-semibold text-slate-900 text-right">{receipt.term}</dd>
              </div>
              <div className="flex justify-between gap-3">
                <dt className="text-slate-500 font-medium">Payment Date</dt>
                <dd className="font-semibold text-slate-900 text-right">{formatDateTime(receipt.paymentDate)}</dd>
              </div>
              <div className="flex justify-between gap-3">
                <dt className="text-slate-500 font-medium">Payment Method</dt>
                <dd className="font-semibold text-slate-900 text-right">{receipt.paymentMethod}</dd>
              </div>
            </dl>
          </div>
        </div>

        {/* Structured Payment Breakdown Table */}
        <div className="border border-slate-200 rounded-xl overflow-hidden">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-900 text-white uppercase text-[10px] tracking-wider">
              <tr>
                <th className="py-2.5 px-4">Fee / Service Paid For</th>
                <th className="py-2.5 px-4 hidden sm:table-cell">Session / Term</th>
                <th className="py-2.5 px-4 text-center">Status</th>
                <th className="py-2.5 px-4 text-right">Amount Paid</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 bg-white">
              {items.map((item, idx) => (
                <tr key={idx}>
                  <td className="py-3 px-4 font-semibold text-slate-900">{item.category}</td>
                  <td className="py-3 px-4 text-slate-600 hidden sm:table-cell">
                    {receipt.academicSession} &bull; {receipt.term}
                  </td>
                  <td className="py-3 px-4 text-center">
                    <span className="inline-block px-2 py-0.5 rounded bg-emerald-100 text-emerald-800 font-black text-[10px] uppercase">
                      {receipt.paymentStatus}
                    </span>
                  </td>
                  <td className="py-3 px-4 text-right font-mono font-bold text-slate-900">
                    {formatMoney(item.amount, receipt.currency)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>

          {showAssessedSchedule && (
            <div className="border-t border-slate-200 bg-slate-50/80 px-4 py-3 space-y-2">
              <div className="text-[10px] font-black uppercase tracking-wider text-slate-600">
                Assessed Fee Schedule Breakdown
              </div>
              <div className="space-y-1 text-xs">
                {assessed.map((cat, idx) => (
                  <div key={idx} className="flex justify-between text-slate-700">
                    <span>
                      {cat.category}
                      {cat.mandatory === false ? ' (Optional)' : ''}
                    </span>
                    <span className="font-mono font-semibold">{formatMoney(cat.amount, receipt.currency)}</span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Totals Summary Footer */}
          <div className="bg-slate-50 border-t border-slate-200 p-4 space-y-1.5 text-xs">
            {receipt.totalFeeAmount !== null && (
              <div className="flex justify-between text-slate-600">
                <span>Total Amount Payable</span>
                <span className="font-mono font-semibold">{formatMoney(receipt.totalFeeAmount, receipt.currency)}</span>
              </div>
            )}
            <div className="flex justify-between text-emerald-700 font-black text-sm">
              <span>Amount Paid (This Receipt)</span>
              <span className="font-mono">{formatMoney(receipt.amountPaid, receipt.currency)}</span>
            </div>
            {receipt.totalPaidToDate !== null &&
              Math.abs(receipt.totalPaidToDate - receipt.amountPaid) > 0.01 && (
                <div className="flex justify-between text-slate-700 font-semibold">
                  <span>Total Paid To Date</span>
                  <span className="font-mono">{formatMoney(receipt.totalPaidToDate, receipt.currency)}</span>
                </div>
              )}
            {receipt.outstandingBalance !== null && (
              <div
                className={`flex justify-between font-bold ${
                  receipt.outstandingBalance > 0 ? 'text-rose-700' : 'text-emerald-700'
                }`}
              >
                <span>Outstanding Balance</span>
                <span className="font-mono">{formatMoney(receipt.outstandingBalance, receipt.currency)}</span>
              </div>
            )}
            <div className="flex justify-between pt-1 border-t border-slate-200/70">
              <span className="text-slate-500 font-semibold">Fee Account Status</span>
              <span
                className={`font-black uppercase text-[11px] ${
                  receipt.overallFeeStatus === 'PAID'
                    ? 'text-emerald-700'
                    : receipt.overallFeeStatus === 'PARTIALLY PAID'
                    ? 'text-amber-700'
                    : 'text-rose-700'
                }`}
              >
                {receipt.overallFeeStatus}
              </span>
            </div>
          </div>
        </div>

        {/* Verification & QR Section */}
        <div className="border border-slate-200 rounded-xl bg-slate-50 p-4 flex flex-col sm:flex-row items-center gap-4">
          {receipt.qrCodeDataUrl && (
            <div className="bg-white p-2 border-2 border-slate-200 rounded-xl shadow-sm shrink-0">
              <img
                src={receipt.qrCodeDataUrl}
                alt="Receipt Verification QR Code"
                className="w-32 h-32 sm:w-36 sm:h-36 object-contain [image-rendering:crisp-edges]"
              />
            </div>
          )}
          <div className="flex-1 space-y-1.5 text-center sm:text-left text-xs">
            <div className="inline-flex items-center gap-1.5 font-black text-slate-800 uppercase tracking-wider text-[11px]">
              <ShieldCheck className="w-4 h-4 text-emerald-600" />
              <span>Payment Verification &amp; Authenticity</span>
            </div>
            <p className="text-slate-600">
              Verification Status: <span className="font-bold text-slate-900">{receipt.verificationStatus}</span>
            </p>
            <p className="text-slate-600">
              Verification Code: <span className="font-mono font-bold text-slate-900">{receipt.verificationCode}</span>
              {receipt.paystackTransactionId ? (
                <span className="ml-2 text-slate-500 font-mono">
                  &bull; Gateway ID: {receipt.paystackTransactionId}
                </span>
              ) : null}
            </p>
            <p className="text-[11px] text-slate-500">
              Receipt Generated: {formatDateTime(receipt.generatedAt)}
            </p>
            <p className="text-[11px] font-bold text-emerald-700">
              Scan this QR code with any phone camera to verify receipt authenticity online.
            </p>
            {receipt.verificationUrl && (
              <div className="pt-0.5 print:hidden">
                <a
                  href={receipt.verificationUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 text-[11px] font-bold text-indigo-700 hover:text-indigo-900 underline"
                >
                  Open Verification Page
                </a>
              </div>
            )}
          </div>
        </div>

        {/* Authorized Bursary Signature & Institution Seal */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-6 pt-3">
          <div className="border border-dashed border-slate-300 rounded-xl p-3 text-center flex flex-col justify-end min-h-[76px]">
            <div className="text-[10px] font-black tracking-widest uppercase text-emerald-700">
              ELECTRONICALLY VERIFIED &bull; PAID
            </div>
            <div className="border-t border-slate-300 mt-3 pt-1.5 text-[11px] font-bold text-slate-800 uppercase">
              {receipt.schoolName}
            </div>
            <div className="text-[10px] text-slate-500">Official Institution Seal</div>
          </div>

          <div className="border border-dashed border-slate-300 rounded-xl p-3 text-center flex flex-col justify-end min-h-[76px]">
            <div className="text-[10px] font-mono font-bold tracking-wider uppercase text-slate-600">
              BURSAR / ACCOUNTS OFFICE
            </div>
            <div className="border-t border-slate-300 mt-3 pt-1.5 text-[11px] font-bold text-slate-800">
              Authorized Bursary Signature
            </div>
            <div className="text-[10px] text-slate-500">Bursary &amp; Revenue Department</div>
          </div>
        </div>

        {/* Official Document Footer */}
        <div className="pt-4 border-t border-slate-200 text-center space-y-1">
          <p className="text-xs font-bold text-slate-800">Thank you for your payment!</p>
          <p className="text-[11px] text-slate-500">
            This is an official computer-generated bursary payment receipt issued by{' '}
            <span className="font-semibold text-slate-700">{receipt.schoolName}</span>. Retain Receipt{' '}
            <span className="font-mono font-semibold text-slate-700">{receipt.receiptNumber}</span> for verification.
          </p>
        </div>
      </div>
    </div>
  );
}

function CertifiedPdfPreviewPane({
  pdfBytes,
  storageProvider,
  receiptNumber,
  loading,
  error,
  onDownload
}: {
  pdfBytes: Uint8Array | null;
  storageProvider: string;
  receiptNumber: string;
  loading: boolean;
  error: string | null;
  onDownload: () => void;
}) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [rendering, setRendering] = useState(false);
  const [renderError, setRenderError] = useState<string | null>(null);
  const [pageCount, setPageCount] = useState<number>(0);

  useEffect(() => {
    if (!pdfBytes || !containerRef.current) return;
    let cancelled = false;
    let pdfTask: any = null;

    const renderPages = async () => {
      try {
        setRendering(true);
        setRenderError(null);
        const container = containerRef.current;
        if (!container) return;
        container.innerHTML = '';

        const pdfjsLib = await import('pdfjs-dist');
        // @ts-ignore - Vite asset URL import for bundled PDF.js worker
        const workerMod = await import('pdfjs-dist/build/pdf.worker.min.mjs?url');
        pdfjsLib.GlobalWorkerOptions.workerSrc = workerMod.default;

        const dataCopy = new Uint8Array(pdfBytes.byteLength);
        dataCopy.set(pdfBytes);

        pdfTask = pdfjsLib.getDocument({ data: dataCopy });
        const pdfDoc = await pdfTask.promise;
        if (cancelled) {
          await pdfDoc.destroy();
          return;
        }

        setPageCount(pdfDoc.numPages);
        const dpr = Math.min(window.devicePixelRatio || 1, 2);

        for (let pageNum = 1; pageNum <= pdfDoc.numPages; pageNum++) {
          if (cancelled) break;
          const page = await pdfDoc.getPage(pageNum);
          const unscaledViewport = page.getViewport({ scale: 1 });
          const targetCssWidth = Math.min(container.clientWidth || 720, 760);
          const scale = Math.max(0.8, targetCssWidth / unscaledViewport.width);
          const viewport = page.getViewport({ scale: scale * dpr });

          const canvas = document.createElement('canvas');
          canvas.width = Math.floor(viewport.width);
          canvas.height = Math.floor(viewport.height);
          canvas.style.width = `${Math.floor(viewport.width / dpr)}px`;
          canvas.style.height = 'auto';
          canvas.className = 'w-full h-auto block bg-white shadow-md rounded-lg border border-slate-300 mx-auto';

          const ctx = canvas.getContext('2d');
          if (!ctx) continue;

          await page.render({ canvasContext: ctx, viewport, canvas } as any).promise;
          if (!cancelled && containerRef.current) {
            containerRef.current.appendChild(canvas);
          }
        }
      } catch (err: any) {
        if (!cancelled) {
          console.error('[PDF PREVIEW RENDER ERROR]', err);
          setRenderError(err?.message || 'Unable to render PDF preview on this device.');
        }
      } finally {
        if (!cancelled) setRendering(false);
      }
    };

    renderPages();

    return () => {
      cancelled = true;
      if (pdfTask && typeof pdfTask.destroy === 'function') {
        pdfTask.destroy().catch(() => {});
      }
    };
  }, [pdfBytes]);

  const storageLabel =
    storageProvider === 'cloudflare-r2'
      ? 'Cloudflare R2 Archival Copy'
      : 'On-Demand Verified PDF Copy';

  return (
    <div className="max-w-3xl mx-auto space-y-3">
      <div className="bg-white border border-slate-200 rounded-xl p-3.5 flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="flex items-center gap-2">
          <FileCheck2 className="w-4 h-4 text-emerald-600 shrink-0" />
          <div>
            <div className="font-black text-slate-900">
              Certified PDF Document Preview &ndash; {storageLabel}
            </div>
            <div className="text-[11px] font-mono text-slate-500">
              File: School-Fees-Receipt-{receiptNumber}.pdf
              {pageCount > 0 ? ` • ${pageCount} ${pageCount === 1 ? 'page' : 'pages'}` : ''}
            </div>
          </div>
        </div>
        <button
          type="button"
          onClick={onDownload}
          disabled={!pdfBytes}
          className="px-3 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg font-bold text-[11px] inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
        >
          <Download className="w-3.5 h-3.5" />
          <span>Download Exact PDF</span>
        </button>
      </div>

      {(loading || rendering) && (
        <div className="bg-white rounded-xl border border-slate-200 p-10 text-center space-y-2">
          <RotateCw className="w-7 h-7 animate-spin text-emerald-600 mx-auto" />
          <p className="text-xs font-bold text-slate-600 uppercase tracking-wider">
            {loading ? 'Retrieving Certified PDF from Archive...' : 'Rendering Official PDF Pages...'}
          </p>
        </div>
      )}

      {(error || renderError) && (
        <div className="bg-white rounded-xl border border-amber-200 p-6 text-center space-y-3">
          <AlertCircle className="w-8 h-8 text-amber-600 mx-auto" />
          <p className="text-xs text-slate-700 font-medium">{error || renderError}</p>
          <button
            type="button"
            onClick={onDownload}
            className="px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Download PDF Directly</span>
          </button>
        </div>
      )}

      <div ref={containerRef} className="space-y-4" />
    </div>
  );
}

export default function OfficialFeeReceiptModal({
  reference,
  autoPrint = false,
  onClose
}: OfficialFeeReceiptModalProps) {
  const [loading, setLoading] = useState(false);
  const [downloadingPdf, setDownloadingPdf] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [receipt, setReceipt] = useState<OfficialReceiptData | null>(null);
  const [activeTab, setActiveTab] = useState<'receipt' | 'pdf'>('receipt');
  const [pdfBytes, setPdfBytes] = useState<Uint8Array | null>(null);
  const [pdfStorageProvider, setPdfStorageProvider] = useState<string>('cloudflare-r2');
  const [pdfLoading, setPdfLoading] = useState(false);
  const [pdfError, setPdfError] = useState<string | null>(null);
  const [pdfDownloadError, setPdfDownloadError] = useState<string | null>(null);
  const autoPrintedRef = useRef<string | null>(null);

  useEffect(() => {
    if (!reference) {
      setReceipt(null);
      setError(null);
      setPdfBytes(null);
      setPdfError(null);
      setActiveTab('receipt');
      return;
    }

    let cancelled = false;
    setLoading(true);
    setError(null);
    setPdfBytes(null);
    setPdfError(null);
    setPdfDownloadError(null);
    setActiveTab('receipt');

    fetchOfficialReceipt(reference)
      .then((data) => {
        if (!cancelled) {
          setReceipt(data);
        }
      })
      .catch((err: any) => {
        if (!cancelled) {
          setError(err?.message || 'Unable to load payment receipt.');
          setReceipt(null);
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [reference]);

  // Fetch authoritative PDF bytes when opening Certified PDF Preview tab
  useEffect(() => {
    if (!reference || !receipt || activeTab !== 'pdf' || pdfBytes) return;
    let cancelled = false;
    setPdfLoading(true);
    setPdfError(null);

    fetchOfficialReceiptPdfBytes(reference, false)
      .then((res) => {
        if (!cancelled) {
          setPdfBytes(res.bytes);
          setPdfStorageProvider(res.storageProvider);
        }
      })
      .catch((err: any) => {
        if (!cancelled) {
          setPdfError(err?.message || 'Unable to retrieve certified PDF preview.');
        }
      })
      .finally(() => {
        if (!cancelled) setPdfLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [reference, receipt, activeTab, pdfBytes]);

  const handlePrintReceipt = useCallback(async () => {
    if (!receipt) return;

    const cleanup = () => {
      document.body.classList.remove('printing-fee-receipt');
      const styleEl = document.getElementById('fee-receipt-page-style');
      if (styleEl) styleEl.remove();
      window.removeEventListener('afterprint', cleanup);
    };

    const existingStyle = document.getElementById('fee-receipt-page-style');
    if (existingStyle) existingStyle.remove();

    const style = document.createElement('style');
    style.id = 'fee-receipt-page-style';
    style.textContent = `
      @page {
        size: A4 portrait;
        margin: 10mm;
      }
    `;
    document.head.appendChild(style);
    document.body.classList.add('printing-fee-receipt');
    window.addEventListener('afterprint', cleanup);

    // Wait briefly for logo and QR images inside print portal to finish decoding
    const portal = document.getElementById('fee-receipt-print-portal');
    if (portal) {
      const imgs = Array.from(portal.querySelectorAll('img'));
      await Promise.all(
        imgs.map((img) =>
          img.complete
            ? Promise.resolve()
            : new Promise<void>((resolve) => {
                const done = () => resolve();
                img.addEventListener('load', done, { once: true });
                img.addEventListener('error', done, { once: true });
                setTimeout(done, 1500);
              })
        )
      );
    }

    requestAnimationFrame(() => {
      window.print();
      setTimeout(cleanup, 4000);
    });
  }, [receipt]);

  useEffect(() => {
    if (autoPrint && receipt && autoPrintedRef.current !== receipt.transactionReference) {
      autoPrintedRef.current = receipt.transactionReference;
      const timer = setTimeout(() => {
        handlePrintReceipt();
      }, 250);
      return () => clearTimeout(timer);
    }
  }, [autoPrint, receipt, handlePrintReceipt]);

  const handleDownloadPdf = async () => {
    if (!reference) return;
    try {
      setDownloadingPdf(true);
      setPdfDownloadError(null);
      await downloadOfficialReceiptPdf(
        reference,
        receipt?.receiptNumber || reference,
        pdfBytes || undefined
      );
    } catch (err: any) {
      setPdfDownloadError(err?.message || 'Unable to download PDF receipt.');
    } finally {
      setDownloadingPdf(false);
    }
  };

  if (!reference) return null;

  return (
    <>
      {/* Screen Modal Overlay */}
      <div
        id="payment-receipt-modal"
        className="fixed inset-0 z-50 bg-slate-950/75 backdrop-blur-xs flex items-center justify-center p-2 sm:p-5 print:hidden"
        role="dialog"
        aria-modal="true"
        aria-label="Official Bursary Payment Receipt"
      >
        <div className="bg-slate-100 border border-slate-300 rounded-2xl shadow-2xl max-w-4xl w-full max-h-[94vh] flex flex-col overflow-hidden">
          {/* Modal Header Controls */}
          <div className="bg-white border-b border-slate-200 px-4 sm:px-6 py-3.5 flex flex-wrap items-center justify-between gap-3 shrink-0">
            <div>
              <h2 className="text-sm sm:text-base font-black text-slate-900">
                Official Bursary Receipt
              </h2>
              <p className="text-[11px] font-mono text-slate-500">
                Ref: {reference}
                {receipt?.receiptNumber ? ` • Receipt #${receipt.receiptNumber}` : ''}
                {receipt?.schoolName ? ` • ${receipt.schoolName}` : ''}
              </p>
            </div>

            <div className="flex items-center gap-2 flex-wrap">
              <div className="inline-flex rounded-xl border border-slate-200 bg-slate-100 p-0.5">
                <button
                  type="button"
                  onClick={() => setActiveTab('receipt')}
                  className={`px-2.5 py-1.5 rounded-lg text-[11px] font-bold flex items-center gap-1 transition cursor-pointer ${
                    activeTab === 'receipt'
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <FileText className="w-3.5 h-3.5" />
                  <span>Receipt View</span>
                </button>
                <button
                  type="button"
                  disabled={!receipt || loading}
                  onClick={() => setActiveTab('pdf')}
                  className={`px-2.5 py-1.5 rounded-lg text-[11px] font-bold flex items-center gap-1 transition cursor-pointer disabled:opacity-50 ${
                    activeTab === 'pdf'
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <FileCheck2 className="w-3.5 h-3.5" />
                  <span>PDF Preview (R2)</span>
                </button>
              </div>

              <button
                type="button"
                id="btn-print-receipt-modal"
                disabled={!receipt || loading}
                onClick={handlePrintReceipt}
                className="px-3.5 py-2 bg-slate-900 hover:bg-slate-800 text-white rounded-xl font-bold text-xs flex items-center gap-1.5 transition cursor-pointer disabled:opacity-50"
              >
                <Printer className="w-3.5 h-3.5" />
                <span>Print Receipt</span>
              </button>

              <button
                type="button"
                id="btn-download-receipt-modal"
                disabled={!receipt || loading || downloadingPdf}
                onClick={handleDownloadPdf}
                className="px-3.5 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl font-bold text-xs flex items-center gap-1.5 transition cursor-pointer disabled:opacity-50"
              >
                <Download className="w-3.5 h-3.5" />
                <span>{downloadingPdf ? 'Preparing PDF...' : 'Download PDF'}</span>
              </button>

              <button
                type="button"
                id="btn-close-receipt-modal"
                onClick={onClose}
                className="px-3 py-2 bg-white hover:bg-slate-100 text-slate-700 border border-slate-300 rounded-xl font-bold text-xs flex items-center gap-1 transition cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
                <span>Close</span>
              </button>
            </div>
          </div>

          {/* Isolated Receipt / PDF Preview Body */}
          <div className="flex-1 overflow-y-auto p-3 sm:p-6 space-y-3">
            {pdfDownloadError && (
              <div className="max-w-3xl mx-auto p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs flex items-center justify-between gap-2">
                <span className="flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0 text-rose-600" />
                  <span>{pdfDownloadError}</span>
                </span>
                <button
                  type="button"
                  onClick={() => setPdfDownloadError(null)}
                  className="text-rose-600 hover:text-rose-800 cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            )}
            {loading ? (
              <div className="bg-white rounded-xl border border-slate-200 p-12 text-center space-y-3 max-w-md mx-auto">
                <RotateCw className="w-8 h-8 animate-spin text-indigo-600 mx-auto" />
                <p className="text-xs font-bold uppercase tracking-wider text-slate-600">
                  Loading Official Bursary Receipt...
                </p>
              </div>
            ) : error ? (
              <div className="bg-white rounded-xl border border-rose-200 p-8 text-center space-y-3 max-w-md mx-auto">
                <AlertCircle className="w-10 h-10 text-rose-600 mx-auto" />
                <h3 className="text-sm font-black text-slate-900">Unable to Display Receipt</h3>
                <p className="text-xs text-slate-600">{error}</p>
                <button
                  type="button"
                  onClick={onClose}
                  className="px-4 py-2 bg-slate-900 text-white rounded-xl text-xs font-bold cursor-pointer"
                >
                  Close
                </button>
              </div>
            ) : receipt ? (
              activeTab === 'pdf' ? (
                <CertifiedPdfPreviewPane
                  pdfBytes={pdfBytes}
                  storageProvider={pdfStorageProvider}
                  receiptNumber={receipt.receiptNumber || receipt.transactionReference}
                  loading={pdfLoading}
                  error={pdfError}
                  onDownload={handleDownloadPdf}
                />
              ) : (
                <ReceiptDocumentContent receipt={receipt} />
              )
            ) : null}
          </div>
        </div>
      </div>

      {/* Isolated Print Portal mounted directly on document.body so ONLY the receipt prints */}
      {receipt &&
        typeof document !== 'undefined' &&
        createPortal(
          <div id="fee-receipt-print-portal" className="hidden">
            <ReceiptDocumentContent receipt={receipt} />
          </div>,
          document.body
        )}
    </>
  );
}

import React, { useEffect, useState } from 'react';
import { ShieldCheck, AlertCircle, Loader2, ArrowLeft, CheckCircle2, Receipt } from 'lucide-react';

interface VerifiedReceiptSummary {
  receiptNumber: string;
  transactionReference: string;
  verificationCode: string;
  schoolName: string;
  studentName: string;
  regNumber: string;
  emailMasked?: string;
  classLevel: string;
  academicSession: string;
  term: string;
  paymentDescription: string;
  amountPaid: number;
  currency: string;
  overallFeeStatus: string;
  paymentStatus: string;
  verificationStatus: string;
  paymentMethod: string;
  paymentDate: string;
  paystackTransactionId?: string | number | null;
  generatedAt: string;
}

interface ReceiptVerificationProps {
  reference: string;
  code: string;
  onClose: () => void;
}

function formatMoney(amount: number, currency = 'NGN') {
  const value = Number(amount || 0).toLocaleString('en-NG', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2
  });
  return `${currency} ${value}`;
}

function formatDate(val?: string) {
  if (!val) return '—';
  const d = new Date(val);
  if (Number.isNaN(d.getTime())) return val;
  return d.toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' });
}

export default function ReceiptVerification({ reference, code, onClose }: ReceiptVerificationProps) {
  const [loading, setLoading] = useState(true);
  const [receipt, setReceipt] = useState<VerifiedReceiptSummary | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    async function verify() {
      setLoading(true);
      setError(null);
      setReceipt(null);
      try {
        const qs = new URLSearchParams({ ref: reference, code });
        const res = await fetch(`/api/school-fees/verify-receipt?${qs.toString()}`);
        const data = await res.json().catch(() => ({}));
        if (!active) return;
        if (!res.ok || !data?.verified || !data?.receipt) {
          setError(data?.error || 'This payment receipt could not be verified. Check the reference and verification code.');
        } else {
          setReceipt(data.receipt);
        }
      } catch {
        if (!active) return;
        setError('Unable to reach the verification service right now. Please try again shortly.');
      } finally {
        if (active) setLoading(false);
      }
    }
    if (reference && code) {
      verify();
    } else {
      setError('Both receipt reference and verification code are required.');
      setLoading(false);
    }
    return () => {
      active = false;
    };
  }, [reference, code]);

  if (loading) {
    return (
      <div className="min-h-screen bg-slate-950 flex flex-col items-center justify-center px-4">
        <div className="bg-slate-900 border border-slate-800 p-8 rounded-3xl max-w-sm w-full text-center space-y-4 shadow-xl">
          <Loader2 className="h-10 w-10 text-emerald-400 animate-spin mx-auto" />
          <h2 className="text-lg font-bold text-white">Verifying Official Receipt...</h2>
          <p className="text-xs text-slate-400 leading-relaxed">
            Checking payment reference{' '}
            <strong className="text-emerald-400 font-mono break-all">{reference}</strong> against Tonygists Smart Test Hub records.
          </p>
        </div>
      </div>
    );
  }

  if (error || !receipt) {
    return (
      <div className="min-h-screen bg-slate-950 flex flex-col items-center justify-center px-4 py-10">
        <div className="bg-slate-900 border border-rose-500/30 p-8 rounded-3xl max-w-md w-full text-center space-y-5 shadow-2xl">
          <div className="h-14 w-14 bg-rose-500/10 border border-rose-500/30 rounded-full flex items-center justify-center mx-auto text-rose-400">
            <AlertCircle className="h-8 w-8" />
          </div>
          <div className="space-y-1.5">
            <h1 className="text-xl font-black text-white">Receipt Verification Failed</h1>
            <p className="text-xs font-mono text-amber-400 break-all">Ref: {reference || 'Missing'}</p>
            {code && <p className="text-xs font-mono text-slate-400 break-all">Code: {code}</p>}
          </div>
          <p className="text-sm text-slate-200 leading-relaxed bg-slate-950 p-4 rounded-xl border border-slate-800 text-left">
            {error || 'No matching verified payment receipt was found.'}
          </p>
          <button
            type="button"
            onClick={onClose}
            className="inline-flex items-center justify-center gap-2 w-full px-4 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-white text-sm font-bold transition"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Back to Tonygists Smart Test Hub</span>
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-slate-100 flex flex-col items-center justify-center px-4 py-10">
      <div className="w-full max-w-xl bg-white border border-slate-200 rounded-3xl shadow-xl overflow-hidden">
        <div className="bg-emerald-600 text-white px-6 py-6 text-center space-y-2">
          <div className="inline-flex items-center justify-center w-14 h-14 rounded-full bg-white/15 border border-white/30 mx-auto">
            <ShieldCheck className="w-8 h-8 text-white" />
          </div>
          <h1 className="text-xl sm:text-2xl font-black tracking-tight">Authentic Payment Receipt</h1>
          <p className="text-xs sm:text-sm text-emerald-50 font-medium">
            Confirmed &amp; verified in Tonygists Smart Test Hub bursary records
          </p>
        </div>

        <div className="p-6 space-y-5">
          <div className="flex items-center justify-between gap-3 bg-emerald-50 border border-emerald-200 rounded-2xl px-4 py-3">
            <div className="flex items-center gap-2.5">
              <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0" />
              <div>
                <div className="text-[11px] font-bold uppercase tracking-wider text-emerald-800">Amount Paid</div>
                <div className="text-lg sm:text-xl font-black text-emerald-950">
                  {formatMoney(receipt.amountPaid, receipt.currency)}
                </div>
              </div>
            </div>
            <span className="px-3 py-1 rounded-lg bg-emerald-600 text-white text-xs font-black uppercase whitespace-nowrap">
              {receipt.paymentStatus}
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
            <div className="bg-slate-50 border border-slate-200 rounded-xl p-3">
              <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500">School / Institution</div>
              <div className="font-bold text-slate-900 mt-0.5">{receipt.schoolName}</div>
            </div>
            <div className="bg-slate-50 border border-slate-200 rounded-xl p-3">
              <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500">Receipt Number</div>
              <div className="font-mono font-bold text-slate-900 mt-0.5">{receipt.receiptNumber}</div>
            </div>
            <div className="bg-slate-50 border border-slate-200 rounded-xl p-3">
              <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500">Student Name</div>
              <div className="font-bold text-slate-900 mt-0.5">{receipt.studentName}</div>
            </div>
            <div className="bg-slate-50 border border-slate-200 rounded-xl p-3">
              <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500">Reg No. / Class</div>
              <div className="font-bold text-slate-900 mt-0.5">
                {receipt.regNumber} &bull; {receipt.classLevel}
              </div>
            </div>
            <div className="bg-slate-50 border border-slate-200 rounded-xl p-3">
              <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500">Session &amp; Term</div>
              <div className="font-bold text-slate-900 mt-0.5">
                {receipt.academicSession} &bull; {receipt.term}
              </div>
            </div>
            <div className="bg-slate-50 border border-slate-200 rounded-xl p-3">
              <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500">Verification Code</div>
              <div className="font-mono font-bold text-slate-900 mt-0.5">{receipt.verificationCode}</div>
            </div>
            <div className="bg-slate-50 border border-slate-200 rounded-xl p-3 sm:col-span-2">
              <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500">Transaction Reference</div>
              <div className="font-mono font-bold text-slate-900 mt-0.5 break-all">{receipt.transactionReference}</div>
            </div>
            <div className="bg-slate-50 border border-slate-200 rounded-xl p-3">
              <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500">Payment Method</div>
              <div className="font-bold text-slate-900 mt-0.5">{receipt.paymentMethod}</div>
            </div>
            <div className="bg-slate-50 border border-slate-200 rounded-xl p-3">
              <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500">Payment Date</div>
              <div className="font-bold text-slate-900 mt-0.5">{formatDate(receipt.paymentDate)}</div>
            </div>
            <div className="bg-slate-50 border border-slate-200 rounded-xl p-3">
              <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500">Verification Status</div>
              <div className="font-bold text-emerald-700 mt-0.5">{receipt.verificationStatus}</div>
            </div>
            <div className="bg-slate-50 border border-slate-200 rounded-xl p-3">
              <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500">Account Status</div>
              <div className="font-bold text-slate-900 mt-0.5">{receipt.overallFeeStatus}</div>
            </div>
            {receipt.emailMasked && (
              <div className="bg-slate-50 border border-slate-200 rounded-xl p-3 sm:col-span-2">
                <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500">Payer Email (Masked)</div>
                <div className="font-mono font-bold text-slate-700 mt-0.5">{receipt.emailMasked}</div>
              </div>
            )}
          </div>

          <div className="flex items-center gap-2 text-[11px] text-slate-500 border-t border-slate-200 pt-4">
            <Receipt className="w-4 h-4 text-slate-400 shrink-0" />
            <span>
              Official verification record &bull; Generated {formatDate(receipt.generatedAt)}
              {receipt.paystackTransactionId ? ` • Gateway ID: ${receipt.paystackTransactionId}` : ''}
            </span>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="inline-flex items-center justify-center gap-2 w-full px-4 py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-sm font-bold transition"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Return to Tonygists Smart Test Hub</span>
          </button>
        </div>
      </div>
    </div>
  );
}

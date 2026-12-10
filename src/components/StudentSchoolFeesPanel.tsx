import React, { useState, useEffect } from 'react';
import { 
  CreditCard, 
  DollarSign, 
  Download, 
  ExternalLink, 
  CheckCircle, 
  Clock, 
  AlertCircle, 
  ShieldCheck, 
  FileText, 
  Building2, 
  Calendar, 
  ArrowRight,
  RotateCw,
  Printer,
  Eye
} from 'lucide-react';
import OfficialFeeReceiptModal from './OfficialFeeReceiptModal';
import { fetchWithFeesAuth, downloadOfficialReceiptPdf } from '../services/school-fees-client';

interface StudentSchoolFeesPanelProps {
  studentEmail: string;
  studentName: string;
}

export default function StudentSchoolFeesPanel({ studentEmail, studentName }: StudentSchoolFeesPanelProps) {
  const [loading, setLoading] = useState(true);
  const [feesData, setFeesData] = useState<any>(null);
  const [error, setError] = useState<string | null>(null);
  const [paying, setPaying] = useState(false);
  const [payAmount, setPayAmount] = useState<number>(0);
  const [paymentType, setPaymentType] = useState<'full' | 'installment'>('full');
  const [actionMsg, setActionMsg] = useState('');
  const [receiptModalRef, setReceiptModalRef] = useState<string | null>(null);
  const [autoPrintReceipt, setAutoPrintReceipt] = useState(false);

  const loadFees = async () => {
    try {
      setLoading(true);
      setError(null);
      const res = await fetchWithFeesAuth(`/api/school-fees/student/${encodeURIComponent(studentEmail)}`);
      const data = await res.json();
      if (data.success) {
        setFeesData(data);
        const safeBal = Number(data.outstandingBalance);
        setPayAmount(Number.isFinite(safeBal) ? Math.max(0, safeBal) : 0);
      } else {
        setError(data.error || 'Failed to load school fees records.');
      }
    } catch (err: any) {
      setError('Network error loading school fees: ' + err.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (studentEmail) {
      loadFees();
    }
  }, [studentEmail]);

  const handleInitializePaystack = async () => {
    if (payAmount <= 0) {
      alert('Please enter a valid payment amount.');
      return;
    }

    try {
      setPaying(true);
      setActionMsg('Initializing secure Paystack gateway session...');

      const categories = Array.isArray(feesData?.feeStructure?.categories)
        ? feesData.feeStructure.categories
        : [];
      const structTotal = categories.reduce((sum: number, c: any) => sum + Number(c.amount || 0), 0);
      const isFullAssessedMatch =
        categories.length > 0 && Math.abs(structTotal - Number(payAmount || 0)) < 0.01;

      const resolvedStudentSchoolId =
        feesData?.student?.schoolId ||
        (feesData?.feeStructure?.schoolId && feesData.feeStructure.schoolId !== 'default_school'
          ? feesData.feeStructure.schoolId
          : '');

      const res = await fetchWithFeesAuth('/api/school-fees/initialize-paystack', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: studentEmail,
          amount: payAmount,
          studentName: studentName || feesData?.student?.name,
          studentId: feesData?.student?.regNumber || studentEmail,
          schoolId: resolvedStudentSchoolId,
          classLevel: feesData?.student?.classLevel,
          academicSession: feesData?.feeStructure?.academicSession,
          term: feesData?.feeStructure?.term,
          paymentType,
          paymentPurpose: `School Fees Payment (${feesData?.feeStructure?.academicSession || '2025/2026'} - ${feesData?.feeStructure?.term || 'First Term'})`,
          items: isFullAssessedMatch
            ? categories.map((c: any) => ({ category: c.name, amount: Number(c.amount || 0) }))
            : undefined
        })
      });

      const data = await res.json();
      if (data.success && data.authorizationUrl) {
        // Redirect to Paystack or simulation gateway
        window.location.href = data.authorizationUrl;
      } else {
        alert('Payment initialization failed: ' + (data.error || 'Unknown error'));
        setPaying(false);
        setActionMsg('');
      }
    } catch (err: any) {
      alert('Payment error: ' + err.message);
      setPaying(false);
      setActionMsg('');
    }
  };

  if (loading) {
    return (
      <div className="p-8 text-center bg-slate-900 border border-slate-800 rounded-2xl text-slate-300">
        <RotateCw className="w-8 h-8 animate-spin mx-auto text-amber-500 mb-3" />
        <p className="text-xs font-bold uppercase tracking-wider">Loading School Fees & Bursary Account...</p>
      </div>
    );
  }

  if (error || !feesData) {
    return (
      <div className="p-8 bg-slate-900 border border-rose-500/20 rounded-2xl text-center space-y-4">
        <AlertCircle className="w-10 h-10 text-rose-500 mx-auto" />
        <h3 className="text-sm font-bold text-slate-100">Fee Records Unavailable</h3>
        <p className="text-xs text-slate-400 max-w-md mx-auto">{error || 'No fee assignments found for your student profile.'}</p>
        <button
          onClick={loadFees}
          className="px-4 py-2 bg-slate-800 hover:bg-slate-700 text-white rounded-xl text-xs font-bold transition cursor-pointer"
        >
          Retry Loading
        </button>
      </div>
    );
  }

  const feeStructure = feesData?.feeStructure || {};
  const totalFeeAmount = Number.isFinite(Number(feesData?.totalFeeAmount)) ? Number(feesData.totalFeeAmount) : 0;
  const amountPaid = Number.isFinite(Number(feesData?.amountPaid)) ? Number(feesData.amountPaid) : 0;
  const outstandingBalance = Number.isFinite(Number(feesData?.outstandingBalance)) ? Number(feesData.outstandingBalance) : 0;
  const paymentStatus = String(feesData?.paymentStatus || 'Pending');
  const transactions = Array.isArray(feesData?.transactions) ? feesData.transactions : [];

  const formatNaira = (val: any, fractionDigits = 2) => {
    const n = Number(val);
    const safe = Number.isFinite(n) ? n : 0;
    return safe.toLocaleString('en-NG', {
      minimumFractionDigits: fractionDigits,
      maximumFractionDigits: fractionDigits
    });
  };

  const formatDateSafe = (val: any) => {
    if (!val) return '—';
    const d = new Date(val);
    return Number.isNaN(d.getTime()) ? '—' : d.toLocaleDateString();
  };

  const getStatusBadge = (status: string) => {
    switch (status?.toLowerCase()) {
      case 'paid':
      case 'successful':
        return <span className="px-2.5 py-1 bg-emerald-500/10 text-emerald-400 border border-emerald-500/30 rounded-full text-[10px] font-bold uppercase">Paid / Successful</span>;
      case 'partially paid':
        return <span className="px-2.5 py-1 bg-amber-500/10 text-amber-400 border border-amber-500/30 rounded-full text-[10px] font-bold uppercase">Partially Paid</span>;
      case 'pending':
        return <span className="px-2.5 py-1 bg-sky-500/10 text-sky-400 border border-sky-500/30 rounded-full text-[10px] font-bold uppercase">Pending</span>;
      case 'refunded':
        return <span className="px-2.5 py-1 bg-purple-500/10 text-purple-400 border border-purple-500/30 rounded-full text-[10px] font-bold uppercase">Refunded</span>;
      default:
        return <span className="px-2.5 py-1 bg-rose-500/10 text-rose-400 border border-rose-500/30 rounded-full text-[10px] font-bold uppercase">{status || 'Pending'}</span>;
    }
  };

  return (
    <div className="space-y-6">
      {/* Header Banner */}
      <div className="bg-gradient-to-r from-slate-900 via-indigo-950 to-slate-900 p-6 rounded-2xl border border-indigo-500/20 shadow-md text-white flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="space-y-1.5">
          <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[10px] font-black uppercase tracking-wider bg-amber-500/20 text-amber-400 border border-amber-500/30">
            <CreditCard className="w-3.h-3" />
            <span>Secure Bursary & Revenue Portal</span>
          </div>
          <h2 className="text-xl font-black tracking-tight text-white">
            School Fees & Payment Gateway
          </h2>
          <p className="text-xs text-slate-300 max-w-2xl leading-relaxed">
            Manage your session tuition, view assigned levies, make instant Paystack payments, and download certified R2 PDF receipts.
          </p>
        </div>

        <div className="flex items-center gap-3 bg-white/5 border border-white/10 p-3.5 rounded-xl">
          <div className="text-right">
            <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block">Current Status</span>
            <div className="mt-0.5">{getStatusBadge(paymentStatus)}</div>
          </div>
        </div>
      </div>

      {/* Summary Cards */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        {/* Total Fee */}
        <div className="p-5 bg-white rounded-2xl border border-slate-200/80 shadow-xs flex flex-col justify-between">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-black text-slate-500 uppercase tracking-wider">Total Assessed Fees</span>
            <Building2 className="w-4 h-4 text-indigo-600" />
          </div>
          <div className="mt-3">
            <div className="text-2xl font-black text-slate-900">
              ₦{formatNaira(totalFeeAmount)}
            </div>
            <div className="text-[10px] text-slate-500 mt-0.5 font-mono">
              {feeStructure?.academicSession || '2025/2026'} &bull; {feeStructure?.term || 'First Term'}
            </div>
          </div>
        </div>

        {/* Amount Paid */}
        <div className="p-5 bg-white rounded-2xl border border-slate-200/80 shadow-xs flex flex-col justify-between">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-black text-slate-500 uppercase tracking-wider">Total Amount Paid</span>
            <CheckCircle className="w-4 h-4 text-emerald-600" />
          </div>
          <div className="mt-3">
            <div className="text-2xl font-black text-emerald-600">
              ₦{formatNaira(amountPaid)}
            </div>
            <div className="text-[10px] text-slate-500 mt-0.5">
              Verified successful payments
            </div>
          </div>
        </div>

        {/* Outstanding Balance */}
        <div className="p-5 bg-white rounded-2xl border border-slate-200/80 shadow-xs flex flex-col justify-between">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-black text-slate-500 uppercase tracking-wider">Outstanding Balance</span>
            <AlertCircle className="w-4 h-4 text-rose-600" />
          </div>
          <div className="mt-3">
            <div className="text-2xl font-black text-rose-600">
              ₦{formatNaira(outstandingBalance)}
            </div>
            <div className="text-[10px] text-slate-500 mt-0.5 font-mono">
              Due: {formatDateSafe(feeStructure?.dueDate || Date.now())}
            </div>
          </div>
        </div>
      </div>

      {/* Fee Breakdown & Payment Action Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Left: Fee Structure Breakdown */}
        <div className="lg:col-span-7 bg-white rounded-2xl border border-slate-200/80 shadow-xs p-6 space-y-5">
          <div className="flex items-center justify-between border-b border-slate-100 pb-3">
            <h3 className="text-xs font-black text-slate-900 uppercase tracking-wider flex items-center gap-2">
              <FileText className="w-4 h-4 text-indigo-600" />
              <span>Fee Category Schedule ({feeStructure?.classLevel || 'Assigned Class'})</span>
            </h3>
            <span className="text-[11px] font-mono text-slate-500">{feeStructure?.academicSession || '2025/2026'}</span>
          </div>

          <div className="space-y-3">
            {(Array.isArray(feeStructure?.categories) ? feeStructure.categories : []).length === 0 ? (
              <div className="p-4 bg-slate-50 border border-slate-200/60 rounded-xl text-xs text-slate-500 text-center">
                No fee categories have been configured for this term yet.
              </div>
            ) : (
              (Array.isArray(feeStructure?.categories) ? feeStructure.categories : []).map((cat: any, idx: number) => (
                <div key={idx} className="p-3.5 bg-slate-50/80 border border-slate-200/60 rounded-xl flex items-center justify-between">
                  <div>
                    <span className="text-xs font-bold text-slate-800 block">{cat?.name || cat?.category || 'Fee Item'}</span>
                    <span className="text-[10px] text-slate-500">{cat?.mandatory === false ? 'Optional Levy' : 'Mandatory Charge'}</span>
                  </div>
                  <div className="text-right font-mono font-black text-slate-900 text-sm">
                    ₦{formatNaira(cat?.amount)}
                  </div>
                </div>
              ))
            )}
          </div>

          {feeStructure?.allowInstallments && (
            <div className="p-3 bg-amber-50 border border-amber-200 rounded-xl text-xs text-amber-800 flex items-center gap-2">
              <ShieldCheck className="w-4 h-4 text-amber-600 shrink-0" />
              <span>Instalment payments are permitted by the bursary for this term. You may pay partially or in full.</span>
            </div>
          )}
        </div>

        {/* Right: Paystack Payment Gateway Form */}
        <div className="lg:col-span-5 bg-white rounded-2xl border border-slate-200/80 shadow-xs p-6 flex flex-col justify-between space-y-5">
          <div className="space-y-4">
            <div className="border-b border-slate-100 pb-3">
              <h3 className="text-xs font-black text-slate-900 uppercase tracking-wider flex items-center gap-2">
                <CreditCard className="w-4 h-4 text-amber-600" />
                <span>Make Secure Online Payment (Paystack)</span>
              </h3>
            </div>

            {outstandingBalance <= 0 ? (
              <div className="p-6 bg-emerald-50 border border-emerald-200 rounded-2xl text-center space-y-2">
                <CheckCircle className="w-10 h-10 text-emerald-600 mx-auto" />
                <h4 className="text-sm font-bold text-emerald-900">All Fees Fully Paid!</h4>
                <p className="text-xs text-emerald-700">You have no outstanding school fee balance for this session.</p>
              </div>
            ) : (
              <div className="space-y-4">
                <div>
                  <label className="block text-[10px] font-bold text-slate-500 uppercase tracking-wider mb-1">Select Payment Option</label>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setPaymentType('full');
                        setPayAmount(outstandingBalance);
                      }}
                      className={`p-2.5 rounded-xl text-xs font-bold border transition cursor-pointer ${
                        paymentType === 'full' ? 'bg-indigo-600 text-white border-indigo-600 shadow-sm' : 'bg-slate-50 text-slate-700 border-slate-200'
                      }`}
                    >
                      Full Balance (₦{formatNaira(outstandingBalance, 0)})
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setPaymentType('installment');
                        setPayAmount(Math.round(outstandingBalance / 2));
                      }}
                      className={`p-2.5 rounded-xl text-xs font-bold border transition cursor-pointer ${
                        paymentType === 'installment' ? 'bg-indigo-600 text-white border-indigo-600 shadow-sm' : 'bg-slate-50 text-slate-700 border-slate-200'
                      }`}
                    >
                      Custom / Instalment
                    </button>
                  </div>
                </div>

                <div>
                  <label className="block text-[10px] font-bold text-slate-500 uppercase tracking-wider mb-1">Payment Amount (NGN)</label>
                  <div className="relative">
                    <span className="absolute left-3 top-2.5 text-slate-400 font-bold text-sm">₦</span>
                    <input
                      type="number"
                      value={Number.isFinite(payAmount) ? payAmount : 0}
                      onChange={(e) => {
                        const v = Number(e.target.value);
                        setPayAmount(Number.isFinite(v) ? v : 0);
                      }}
                      max={outstandingBalance}
                      min={1000}
                      className="w-full pl-8 pr-4 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm font-black text-slate-900 font-mono focus:outline-none focus:ring-2 focus:ring-indigo-500"
                    />
                  </div>
                  <span className="text-[10px] text-slate-400 mt-1 block">Maximum payable: ₦{formatNaira(outstandingBalance, 0)}</span>
                </div>

                {actionMsg && (
                  <div className="p-3 bg-indigo-50 border border-indigo-200 rounded-xl text-xs text-indigo-800 flex items-center gap-2 animate-pulse">
                    <RotateCw className="w-4 h-4 animate-spin shrink-0 text-indigo-600" />
                    <span>{actionMsg}</span>
                  </div>
                )}

                <button
                  onClick={handleInitializePaystack}
                  disabled={paying || !Number.isFinite(payAmount) || payAmount <= 0}
                  className="w-full py-3.5 bg-gradient-to-r from-amber-500 to-orange-600 hover:from-amber-600 hover:to-orange-700 text-slate-950 font-black text-xs uppercase tracking-wider rounded-xl shadow-md transition flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
                >
                  <CreditCard className="w-4 h-4" />
                  <span>{paying ? 'Connecting to Paystack...' : `Pay ₦${formatNaira(payAmount, 0)} via Paystack`}</span>
                </button>
              </div>
            )}
          </div>

          <div className="text-[10px] text-slate-400 text-center pt-3 border-t border-slate-100">
            Secured by Paystack &bull; Powered by Cloudflare R2
          </div>
        </div>
      </div>

      {/* Transaction History & Receipts Table */}
      <div className="bg-white rounded-2xl border border-slate-200/80 shadow-xs overflow-hidden">
        <div className="p-4 bg-slate-50/80 border-b border-slate-200 flex items-center justify-between">
          <h3 className="text-xs font-black text-slate-900 uppercase tracking-wider flex items-center gap-2">
            <FileText className="w-4 h-4 text-slate-700" />
            <span>Transaction History & Receipts ({transactions.length})</span>
          </h3>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-100/80 text-[10px] font-black text-slate-500 uppercase tracking-wider border-b border-slate-200">
              <tr>
                <th className="py-3 px-4">Transaction Reference</th>
                <th className="py-3 px-4">Receipt Number</th>
                <th className="py-3 px-4">Amount Paid</th>
                <th className="py-3 px-4">Gateway / Method</th>
                <th className="py-3 px-4">Status</th>
                <th className="py-3 px-4">Date</th>
                <th className="py-3 px-4 text-right">Receipt Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {transactions.length === 0 ? (
                <tr>
                  <td colSpan={7} className="text-center py-8 text-slate-400 text-xs font-medium">
                    No school fee transactions logged yet. Use the payment gateway above to make your first payment.
                  </td>
                </tr>
              ) : (
                transactions.map((tx: any, idx: number) => (
                  <tr key={tx?.id || tx?.reference || idx} className="hover:bg-slate-50/80 transition">
                    <td className="py-3 px-4 font-mono font-bold text-slate-800">{tx?.reference || tx?.id || '—'}</td>
                    <td className="py-3 px-4 font-mono text-indigo-600 font-bold">{tx?.receiptNumber || '—'}</td>
                    <td className="py-3 px-4 font-mono font-black text-slate-900">₦{formatNaira(tx?.amountPaid ?? tx?.amount ?? 0, 0)}</td>
                    <td className="py-3 px-4 capitalize">{tx?.paymentMethod || 'Paystack'}</td>
                    <td className="py-3 px-4">{getStatusBadge(tx?.status)}</td>
                    <td className="py-3 px-4 text-slate-500">{formatDateSafe(tx?.createdAt || tx?.paidAt || Date.now())}</td>
                    <td className="py-3 px-4 text-right">
                      {tx.status === 'successful' || tx.status === 'paid' || tx.paystackVerified ? (
                        <div className="flex items-center justify-end gap-1.5">
                          <button
                            type="button"
                            onClick={() => {
                              setAutoPrintReceipt(false);
                              setReceiptModalRef(tx.reference);
                            }}
                            className="inline-flex items-center gap-1 px-2.5 py-1 bg-indigo-600 hover:bg-indigo-700 text-white font-bold rounded-lg transition text-[10px] cursor-pointer"
                            title="View Official Receipt"
                          >
                            <Eye className="w-3 h-3" />
                            <span>View Receipt</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setAutoPrintReceipt(true);
                              setReceiptModalRef(tx.reference);
                            }}
                            className="inline-flex items-center gap-1 px-2.5 py-1 bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold rounded-lg transition text-[10px] cursor-pointer"
                            title="Print Certified Receipt"
                          >
                            <Printer className="w-3 h-3" />
                            <span>Print</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => downloadOfficialReceiptPdf(tx.reference, tx.receiptNumber || tx.reference).catch((e) => setError(e.message))}
                            className="inline-flex items-center gap-1 px-2.5 py-1 bg-emerald-50 hover:bg-emerald-100 text-emerald-700 border border-emerald-200 font-bold rounded-lg transition text-[10px] cursor-pointer"
                            title="Download Certified PDF"
                          >
                            <Download className="w-3 h-3" />
                            <span>PDF</span>
                          </button>
                        </div>
                      ) : (
                        <span className="text-slate-400 text-[10px]">Awaiting Verification</span>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Dedicated Official School Fees Receipt Modal */}
      <OfficialFeeReceiptModal
        reference={receiptModalRef}
        autoPrint={autoPrintReceipt}
        onClose={() => {
          setReceiptModalRef(null);
          setAutoPrintReceipt(false);
        }}
      />
    </div>
  );
}

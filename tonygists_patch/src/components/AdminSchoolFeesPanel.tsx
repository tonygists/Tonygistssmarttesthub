import React, { useState, useEffect } from 'react';
import { 
  Building2, 
  DollarSign, 
  CreditCard, 
  Search, 
  Download, 
  CheckCircle, 
  Clock, 
  AlertCircle, 
  ShieldCheck, 
  FileText, 
  Users, 
  RotateCw,
  PlusCircle,
  FileSpreadsheet,
  Eye,
  Printer
} from 'lucide-react';
import OfficialFeeReceiptModal from './OfficialFeeReceiptModal';
import { fetchWithFeesAuth, downloadOfficialReceiptPdf } from '../services/school-fees-client';

interface AdminSchoolFeesPanelProps {
  adminEmail: string;
}

export default function AdminSchoolFeesPanel({ adminEmail }: AdminSchoolFeesPanelProps) {
  const [transactions, setTransactions] = useState<any[]>([]);
  const [totalCollected, setTotalCollected] = useState(0);
  const [loading, setLoading] = useState(true);
  const [searchTerm, setSearchTerm] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');

  const [structures, setStructures] = useState<any[]>([]);
  const [schoolsList, setSchoolsList] = useState<Array<{ id: string; name: string }>>([]);
  const [selectedSchoolId, setSelectedSchoolId] = useState<string>('default_school');
  const [showConfigModal, setShowConfigModal] = useState(false);
  const [feeCategories, setFeeCategories] = useState<Array<{ name: string; amount: number; mandatory: boolean }>>([
    { name: 'Tuition Fees', amount: 50000, mandatory: true }
  ]);
  const [classLevel, setClassLevel] = useState('JSS1');
  const [gatewayInfo, setGatewayInfo] = useState<any>(null);
  const [receiptModalRef, setReceiptModalRef] = useState<string | null>(null);
  const [autoPrintReceipt, setAutoPrintReceipt] = useState(false);

  const loadData = async () => {
    try {
      setLoading(true);
      const [txRes, structRes, gatewayRes, schoolsRes] = await Promise.all([
        fetchWithFeesAuth('/api/school-fees/admin/transactions').then(r => r.json()).catch(() => ({ success: false })),
        fetch('/api/school-fees/structures').then(r => r.json()).catch(() => ({ success: false })),
        fetch('/api/paystack/shared-webhook').then(r => r.json()).catch(() => null),
        fetchWithFeesAuth('/api/school-fees/schools').then(r => r.json()).catch(() => ({ success: false }))
      ]);

      if (txRes.success) {
        setTransactions(txRes.transactions || []);
        setTotalCollected(txRes.totalCollected || 0);
      }
      if (structRes.success) {
        setStructures(structRes.structures || []);
      }
      if (gatewayRes) {
        setGatewayInfo(gatewayRes);
      }
      if (schoolsRes.success && Array.isArray(schoolsRes.schools)) {
        setSchoolsList(schoolsRes.schools);
      }
    } catch (err: any) {
      console.error('Error loading admin school fees:', err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  const handleCreateStructure = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanCategories = feeCategories
      .map(c => ({
        name: String(c.name || '').trim(),
        amount: Number(c.amount || 0),
        mandatory: c.mandatory !== false
      }))
      .filter(c => c.name && c.amount > 0);

    if (cleanCategories.length === 0) {
      alert('Please enter at least one valid fee item with a positive amount.');
      return;
    }

    try {
      const res = await fetchWithFeesAuth('/api/school-fees/structures', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          schoolId: selectedSchoolId || 'default_school',
          classLevel,
          academicSession: '2025/2026',
          term: 'First Term',
          categories: cleanCategories
        })
      });
      const data = await res.json();
      if (data.success) {
        alert('Fee structure configured successfully!');
        setShowConfigModal(false);
        loadData();
      } else {
        alert('Failed to configure fee structure.');
      }
    } catch (err: any) {
      alert('Error: ' + err.message);
    }
  };

  const filteredTransactions = transactions.filter(t => {
    if (statusFilter !== 'all' && t.status !== statusFilter) return false;
    if (searchTerm) {
      const q = searchTerm.toLowerCase();
      return (
        (t.reference && t.reference.toLowerCase().includes(q)) ||
        (t.studentEmail && t.studentEmail.toLowerCase().includes(q)) ||
        (t.studentName && t.studentName.toLowerCase().includes(q)) ||
        (t.receiptNumber && t.receiptNumber.toLowerCase().includes(q))
      );
    }
    return true;
  });

  const exportCsv = () => {
    const headers = ['Reference,Student Name,Email,Class,Amount,Status,Date,Receipt\n'];
    const rows = filteredTransactions.map(t => 
      `"${t.reference}","${t.studentName || ''}","${t.studentEmail}","${t.classLevel || 'JSS1'}","${t.amountPaid}","${t.status}","${t.createdAt}","${t.receiptNumber || ''}"`
    );
    const blob = new Blob([...headers, ...rows], { type: 'text/csv' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `School_Fees_Report_${Date.now()}.csv`;
    a.click();
  };

  return (
    <div className="space-y-6">
      {/* Header Banner */}
      <div className="bg-gradient-to-r from-slate-900 via-indigo-950 to-slate-900 p-6 rounded-2xl border border-indigo-500/20 shadow-md text-white flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="space-y-1.5">
          <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[10px] font-black uppercase tracking-wider bg-orange-500/20 text-orange-400 border border-orange-500/30">
            <Building2 className="w-3.h-3" />
            <span>Administrator & Bursary Management</span>
          </div>
          <h2 className="text-xl font-black tracking-tight text-white">
            School Fees Collection & Revenue Dashboard
          </h2>
          <p className="text-xs text-slate-300 max-w-2xl leading-relaxed">
            Monitor real-time fee collections, configure termly fees by class, verify transactions, and export certified CSV/PDF reports.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            onClick={() => setShowConfigModal(true)}
            className="px-4 py-2.5 rounded-xl text-xs font-black bg-gradient-to-r from-amber-500 to-orange-600 hover:from-amber-600 hover:to-orange-700 text-slate-950 shadow-md transition flex items-center gap-2 cursor-pointer"
          >
            <PlusCircle className="w-4 h-4" />
            <span>Configure Class Fees</span>
          </button>
          <button
            onClick={exportCsv}
            className="px-4 py-2.5 rounded-xl text-xs font-bold bg-white/10 hover:bg-white/15 text-white transition flex items-center gap-2 cursor-pointer"
          >
            <FileSpreadsheet className="w-4 h-4" />
            <span>Export CSV</span>
          </button>
        </div>
      </div>

      {/* Analytics Cards */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <div className="p-5 bg-white rounded-2xl border border-slate-200/80 shadow-xs flex flex-col justify-between">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-black text-slate-500 uppercase tracking-wider">Total Collections</span>
            <DollarSign className="w-4 h-4 text-emerald-600" />
          </div>
          <div className="mt-3">
            <div className="text-2xl font-black text-emerald-600">
              ₦{Number(totalCollected).toLocaleString('en-NG', { minimumFractionDigits: 2 })}
            </div>
            <div className="text-[10px] text-slate-500 mt-0.5">
              Verified successful Paystack payments
            </div>
          </div>
        </div>

        <div className="p-5 bg-white rounded-2xl border border-slate-200/80 shadow-xs flex flex-col justify-between">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-black text-slate-500 uppercase tracking-wider">Total Transactions</span>
            <FileText className="w-4 h-4 text-indigo-600" />
          </div>
          <div className="mt-3">
            <div className="text-2xl font-black text-slate-900">
              {transactions.length}
            </div>
            <div className="text-[10px] text-slate-500 mt-0.5">
              Payment attempts & logs
            </div>
          </div>
        </div>

        <div className="p-5 bg-white rounded-2xl border border-slate-200/80 shadow-xs flex flex-col justify-between">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-black text-slate-500 uppercase tracking-wider">Active Fee Structures</span>
            <Building2 className="w-4 h-4 text-amber-500" />
          </div>
          <div className="mt-3">
            <div className="text-2xl font-black text-slate-900">
              {structures.length || 1} Configured
            </div>
            <div className="text-[10px] text-slate-500 mt-0.5">
              Session 2025/2026 First Term
            </div>
          </div>
        </div>
      </div>

      {/* Paystack Multi-App Gateway & Shared Webhook Terminal */}
      <div className="p-5 bg-gradient-to-r from-slate-900 to-indigo-950 rounded-2xl border border-indigo-900/40 text-slate-200 shadow-md">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <ShieldCheck className="w-4 h-4 text-emerald-400" />
              <h3 className="text-xs font-black text-white uppercase tracking-wider">
                Paystack Multi-Application Gateway & Shared Webhook
              </h3>
              <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-500/20 text-emerald-300 border border-emerald-500/30">
                Active & Synced
              </span>
            </div>
            <p className="text-[11px] text-slate-400 max-w-2xl">
              Configured for multi-app merchant sharing. Transactions dynamically bind this application's own URL as <code className="text-amber-400 font-mono">callback_url</code> to prevent dashboard override collision across your 3 applications.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3 text-xs">
            <div className="bg-slate-800/80 px-3 py-1.5 rounded-lg border border-slate-700">
              <span className="text-[10px] text-slate-400 block uppercase font-bold">App Identifier</span>
              <span className="font-mono text-indigo-300 font-bold">{gatewayInfo?.applicationIdentifier || 'tonygists-smart-test-hub'}</span>
            </div>
            <div className="bg-slate-800/80 px-3 py-1.5 rounded-lg border border-slate-700">
              <span className="text-[10px] text-slate-400 block uppercase font-bold">Paystack Keys</span>
              <span className={`font-bold ${gatewayInfo?.isPaystackConfigured ? 'text-emerald-400' : 'text-amber-400'}`}>
                {gatewayInfo?.isPaystackConfigured ? 'Live Mode' : 'Sandbox (Simulated)'}
              </span>
            </div>
            <div className="bg-slate-800/80 px-3 py-1.5 rounded-lg border border-slate-700">
              <span className="text-[10px] text-slate-400 block uppercase font-bold">Storage Receipts</span>
              <span className={`font-bold ${gatewayInfo?.isR2Configured ? 'text-emerald-400' : 'text-slate-400'}`}>
                {gatewayInfo?.isR2Configured ? 'Cloudflare R2' : 'Local Fallback'}
              </span>
            </div>
          </div>
        </div>

        <div className="mt-4 pt-4 border-t border-slate-800/80 grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
          <div className="p-3 bg-slate-950/60 rounded-xl border border-slate-800">
            <span className="text-[10px] font-bold uppercase text-slate-400 block mb-1">
              Application Return Callback URL (Passed on Initialize)
            </span>
            <code className="text-[11px] font-mono text-emerald-400 break-all select-all">
              {gatewayInfo?.routes?.callbackUrl || 'https://ais-pre-2cab5ij6ecjwlwzlnruhtm-904023858789.europe-west2.run.app/api/paystack/callback'}
            </code>
          </div>

          <div className="p-3 bg-slate-950/60 rounded-xl border border-slate-800">
            <span className="text-[10px] font-bold uppercase text-slate-400 block mb-1">
              Shared Paystack Webhook URL (For Paystack Dashboard)
            </span>
            <code className="text-[11px] font-mono text-amber-300 break-all select-all">
              {gatewayInfo?.routes?.primaryWebhookUrl || 'https://ais-pre-2cab5ij6ecjwlwzlnruhtm-904023858789.europe-west2.run.app/api/paystack/webhook'}
            </code>
          </div>
        </div>
      </div>

      {/* Transactions Ledger */}
      <div className="bg-white rounded-2xl border border-slate-200/80 shadow-xs overflow-hidden">
        <div className="p-4 bg-slate-50/80 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Users className="w-4 h-4 text-slate-700" />
            <h3 className="text-xs font-black text-slate-900 uppercase tracking-wider">
              Student Fee Transactions ({filteredTransactions.length})
            </h3>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="px-3 py-1.5 bg-white border border-slate-200 rounded-xl text-xs font-bold text-slate-700 focus:outline-none"
            >
              <option value="all">All Statuses</option>
              <option value="successful">Successful</option>
              <option value="pending">Pending</option>
              <option value="refunded">Refunded</option>
            </select>

            <input
              type="text"
              placeholder="Search student or ref..."
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className="px-3 py-1.5 bg-white border border-slate-200 rounded-xl text-xs text-slate-800 placeholder-slate-400 focus:outline-none focus:ring-1 focus:ring-indigo-500 w-48"
            />
          </div>
        </div>

        <div className="overflow-x-auto max-h-[500px] overflow-y-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-100/80 text-[10px] font-black text-slate-500 uppercase tracking-wider sticky top-0 z-10 border-b border-slate-200">
              <tr>
                <th className="py-3 px-4">Student Particulars</th>
                <th className="py-3 px-4">Reference & Receipt</th>
                <th className="py-3 px-4">Class</th>
                <th className="py-3 px-4">Amount</th>
                <th className="py-3 px-4">Status</th>
                <th className="py-3 px-4">Date</th>
                <th className="py-3 px-4 text-right">Receipt PDF</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 font-sans">
              {filteredTransactions.length === 0 ? (
                <tr>
                  <td colSpan={7} className="text-center py-8 text-slate-400 text-xs font-medium">
                    No transactions matching filter criteria.
                  </td>
                </tr>
              ) : (
                filteredTransactions.map((tx: any) => (
                  <tr key={tx.id} className="hover:bg-slate-50/80 transition">
                    <td className="py-3 px-4">
                      <span className="font-bold text-slate-900 block">{tx.studentName || 'Student'}</span>
                      <span className="text-[10px] font-mono text-slate-500">{tx.studentEmail}</span>
                    </td>
                    <td className="py-3 px-4">
                      <span className="font-mono font-bold text-slate-800 block">{tx.reference}</span>
                      <span className="font-mono text-[10px] text-indigo-600">{tx.receiptNumber || '—'}</span>
                    </td>
                    <td className="py-3 px-4 font-semibold text-slate-700">{tx.classLevel || 'JSS1'}</td>
                    <td className="py-3 px-4 font-mono font-black text-slate-900">₦{Number(tx.amountPaid || tx.amount || 0).toLocaleString()}</td>
                    <td className="py-3 px-4">
                      <span className={`px-2.5 py-0.5 rounded-full text-[10px] font-bold uppercase ${
                        tx.status === 'successful' || tx.status === 'paid' ? 'bg-emerald-50 text-emerald-700 border border-emerald-200' : 'bg-amber-50 text-amber-700 border border-amber-200'
                      }`}>
                        {tx.status}
                      </span>
                    </td>
                    <td className="py-3 px-4 text-slate-500">{new Date(tx.createdAt || Date.now()).toLocaleDateString()}</td>
                    <td className="py-3 px-4 text-right">
                      <div className="inline-flex items-center justify-end gap-2">
                        {(tx.status === 'successful' || tx.status === 'paid' || tx.paystackVerified) ? (
                          <>
                            <button
                              type="button"
                              onClick={() => {
                                setAutoPrintReceipt(false);
                                setReceiptModalRef(tx.reference);
                              }}
                              className="inline-flex items-center gap-1 text-indigo-600 hover:text-indigo-800 font-bold cursor-pointer"
                            >
                              <Eye className="w-3.5 h-3.5" />
                              <span>View</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setAutoPrintReceipt(true);
                                setReceiptModalRef(tx.reference);
                              }}
                              className="inline-flex items-center gap-1 text-slate-700 hover:text-slate-900 font-bold cursor-pointer"
                            >
                              <Printer className="w-3.5 h-3.5" />
                              <span>Print</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => downloadOfficialReceiptPdf(tx.reference, tx.receiptNumber || tx.reference).catch((e) => alert(e.message))}
                              className="inline-flex items-center gap-1 text-emerald-700 hover:text-emerald-900 font-bold cursor-pointer"
                            >
                              <Download className="w-3.5 h-3.5" />
                              <span>PDF</span>
                            </button>
                          </>
                        ) : (
                          <span className="text-slate-400">—</span>
                        )}
                        <button
                          type="button"
                          onClick={async () => {
                            if (confirm('Delete this transaction?')) {
                              await fetchWithFeesAuth(`/api/school-fees/admin/transaction/${encodeURIComponent(tx.reference)}`, { method: 'DELETE' });
                              loadData();
                            }
                          }}
                          className="ml-1 text-rose-600 hover:text-rose-800 font-bold cursor-pointer"
                        >
                          Delete
                        </button>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Configure Class Fees Modal */}
      {showConfigModal && (
        <div className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-slate-900 border border-slate-800 rounded-3xl max-w-lg w-full max-h-[90vh] overflow-y-auto p-6 text-slate-100 space-y-5 shadow-2xl animate-fadeIn">
            <div className="flex items-center justify-between border-b border-slate-800 pb-3">
              <h3 className="text-sm font-bold uppercase tracking-wider text-amber-400">Configure Class School Fees</h3>
              <button onClick={() => setShowConfigModal(false)} className="text-slate-400 hover:text-white text-base cursor-pointer">✕</button>
            </div>

            <form onSubmit={handleCreateStructure} className="space-y-4">
              {schoolsList.length > 0 && (
                <div>
                  <label className="block text-[10px] font-bold text-slate-400 uppercase tracking-wider mb-1">Registered School</label>
                  <select
                    value={selectedSchoolId}
                    onChange={(e) => setSelectedSchoolId(e.target.value)}
                    className="w-full px-3 py-2 bg-slate-950 border border-slate-800 rounded-xl text-xs font-bold text-slate-200 focus:outline-none"
                  >
                    <option value="default_school">General / All Schools (Tonygists Smart Test Hub)</option>
                    {schoolsList.map((sch) => (
                      <option key={sch.id} value={sch.id}>
                        {sch.name}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div>
                <label className="block text-[10px] font-bold text-slate-400 uppercase tracking-wider mb-1">Class Level</label>
                <select
                  value={classLevel}
                  onChange={(e) => setClassLevel(e.target.value)}
                  className="w-full px-3 py-2 bg-slate-950 border border-slate-800 rounded-xl text-xs font-bold text-slate-200 focus:outline-none"
                >
                  <option value="All Classes">All Classes</option>
                  <option value="100 Level">100 Level</option>
                  <option value="200 Level">200 Level</option>
                  <option value="300 Level">300 Level</option>
                  <option value="400 Level">400 Level</option>
                  <option value="500 Level">500 Level</option>
                  <option value="JSS1">Junior Secondary 1 (JSS1)</option>
                  <option value="JSS2">Junior Secondary 2 (JSS2)</option>
                  <option value="JSS3">Junior Secondary 3 (JSS3)</option>
                  <option value="SS1">Senior Secondary 1 (SS1)</option>
                  <option value="SS2">Senior Secondary 2 (SS2)</option>
                  <option value="SS3">Senior Secondary 3 (SS3)</option>
                </select>
              </div>

              <div className="space-y-2.5">
                <div className="flex items-center justify-between">
                  <label className="block text-[10px] font-bold text-slate-400 uppercase tracking-wider">Fee Breakdown Items (NGN)</label>
                  <button
                    type="button"
                    onClick={() => setFeeCategories([...feeCategories, { name: '', amount: 0, mandatory: true }])}
                    className="text-[11px] font-bold text-amber-400 hover:text-amber-300 cursor-pointer"
                  >
                    + Add Fee Item
                  </button>
                </div>

                <div className="space-y-2">
                  {feeCategories.map((cat, idx) => (
                    <div key={idx} className="flex items-center gap-2">
                      <input
                        type="text"
                        value={cat.name}
                        onChange={(e) => {
                          const next = [...feeCategories];
                          next[idx] = { ...next[idx], name: e.target.value };
                          setFeeCategories(next);
                        }}
                        placeholder="e.g. Tuition Fees"
                        className="flex-1 px-3 py-2 bg-slate-950 border border-slate-800 rounded-xl text-xs text-slate-200 focus:outline-none"
                      />
                      <input
                        type="number"
                        value={cat.amount}
                        onChange={(e) => {
                          const next = [...feeCategories];
                          next[idx] = { ...next[idx], amount: Number(e.target.value) };
                          setFeeCategories(next);
                        }}
                        placeholder="Amount"
                        className="w-28 px-3 py-2 bg-slate-950 border border-slate-800 rounded-xl text-xs text-slate-200 font-mono font-bold focus:outline-none"
                      />
                      {feeCategories.length > 1 && (
                        <button
                          type="button"
                          onClick={() => setFeeCategories(feeCategories.filter((_, i) => i !== idx))}
                          className="px-2 py-2 text-rose-400 hover:text-rose-300 text-xs font-bold cursor-pointer"
                          title="Remove item"
                        >
                          ✕
                        </button>
                      )}
                    </div>
                  ))}
                </div>

                <div className="flex justify-between items-center pt-2 border-t border-slate-800 text-xs">
                  <span className="text-slate-400 font-semibold">Total Assessed Payable</span>
                  <span className="font-mono font-black text-emerald-400">
                    ₦{feeCategories.reduce((sum, c) => sum + Number(c.amount || 0), 0).toLocaleString('en-NG')}
                  </span>
                </div>
              </div>

              <div className="pt-2 flex gap-3">
                <button
                  type="button"
                  onClick={() => setShowConfigModal(false)}
                  className="flex-1 py-2.5 bg-slate-800 hover:bg-slate-700 text-slate-300 rounded-xl text-xs font-bold transition cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="flex-1 py-2.5 bg-amber-500 hover:bg-amber-400 text-slate-950 rounded-xl text-xs font-black uppercase tracking-wider transition cursor-pointer"
                >
                  Save Fee Structure
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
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

import React, { useState, useEffect } from 'react';
import {
  Building2,
  DollarSign,
  Download,
  CheckCircle,
  AlertCircle,
  ShieldCheck,
  FileText,
  Users,
  RotateCw,
  PlusCircle,
  FileSpreadsheet,
  Eye,
  Printer,
  Edit3,
  Power,
  Trash2,
  X
} from 'lucide-react';
import OfficialFeeReceiptModal from './OfficialFeeReceiptModal';
import { fetchWithFeesAuth, downloadOfficialReceiptPdf } from '../services/school-fees-client';

interface AdminSchoolFeesPanelProps {
  adminEmail: string;
}

interface FeeItemDraft {
  name: string;
  amount: number;
  mandatory: boolean;
}

const SESSION_OPTIONS = ['2024/2025', '2025/2026', '2026/2027', '2027/2028'];
const TERM_OPTIONS = ['First Term', 'Second Term', 'Third Term', 'First Semester', 'Second Semester'];
const CLASS_OPTIONS = [
  { value: 'All Classes', label: 'All Classes' },
  { value: '100 Level', label: '100 Level' },
  { value: '200 Level', label: '200 Level' },
  { value: '300 Level', label: '300 Level' },
  { value: '400 Level', label: '400 Level' },
  { value: '500 Level', label: '500 Level' },
  { value: 'JSS1', label: 'Junior Secondary 1 (JSS1)' },
  { value: 'JSS2', label: 'Junior Secondary 2 (JSS2)' },
  { value: 'JSS3', label: 'Junior Secondary 3 (JSS3)' },
  { value: 'SS1', label: 'Senior Secondary 1 (SS1)' },
  { value: 'SS2', label: 'Senior Secondary 2 (SS2)' },
  { value: 'SS3', label: 'Senior Secondary 3 (SS3)' }
];

export default function AdminSchoolFeesPanel({ adminEmail: _adminEmail }: AdminSchoolFeesPanelProps) {
  const [transactions, setTransactions] = useState<any[]>([]);
  const [totalCollected, setTotalCollected] = useState(0);
  const [loading, setLoading] = useState(true);
  const [searchTerm, setSearchTerm] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(null);

  const [structures, setStructures] = useState<any[]>([]);
  const [schoolsList, setSchoolsList] = useState<Array<{ id: string; name: string }>>([]);
  const [selectedSchoolId, setSelectedSchoolId] = useState<string>('default_school');
  const [showConfigModal, setShowConfigModal] = useState(false);
  const [editingStructureId, setEditingStructureId] = useState<string | null>(null);
  const [feeCategories, setFeeCategories] = useState<FeeItemDraft[]>([
    { name: 'Tuition Fees', amount: 50000, mandatory: true }
  ]);
  const [classLevel, setClassLevel] = useState('JSS1');
  const [academicSession, setAcademicSession] = useState('2025/2026');
  const [term, setTerm] = useState('First Term');
  const [allowInstallments, setAllowInstallments] = useState(true);
  const [dueDate, setDueDate] = useState('');
  const [allowReplace, setAllowReplace] = useState(false);
  const [savingStructure, setSavingStructure] = useState(false);
  const [modalError, setModalError] = useState<string | null>(null);

  const [gatewayInfo, setGatewayInfo] = useState<any>(null);
  const [receiptModalRef, setReceiptModalRef] = useState<string | null>(null);
  const [autoPrintReceipt, setAutoPrintReceipt] = useState(false);

  const runtimeOrigin = typeof window !== 'undefined' ? window.location.origin : 'https://sth.tonygists.name.ng';

  const loadData = async () => {
    try {
      setLoading(true);
      const [txRes, structRes, gatewayRes, schoolsRes] = await Promise.all([
        fetchWithFeesAuth('/api/school-fees/admin/transactions')
          .then(async (r) => ({ ok: r.ok, data: await r.json().catch(() => ({})) }))
          .catch(() => ({ ok: false, data: {} })),
        fetch('/api/school-fees/structures', { cache: 'no-store' })
          .then((r) => r.json())
          .catch(() => ({ success: false })),
        fetch('/api/paystack/shared-webhook', { cache: 'no-store' })
          .then((r) => r.json())
          .catch(() => null),
        fetchWithFeesAuth('/api/school-fees/schools')
          .then((r) => r.json())
          .catch(() => ({ success: false }))
      ]);

      if (txRes.ok && txRes.data?.success) {
        setTransactions(txRes.data.transactions || []);
        setTotalCollected(Number(txRes.data.totalCollected || 0));
      }
      if (structRes?.success) {
        setStructures(Array.isArray(structRes.structures) ? structRes.structures : []);
      }
      if (gatewayRes) {
        setGatewayInfo(gatewayRes);
      }
      if (schoolsRes?.success && Array.isArray(schoolsRes.schools)) {
        setSchoolsList(schoolsRes.schools);
      }
    } catch (err: any) {
      console.error('Error loading admin school fees:', err);
      setFeedback({ type: 'error', message: err?.message || 'Unable to load school fees data.' });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  const openCreateModal = () => {
    setEditingStructureId(null);
    setSelectedSchoolId('default_school');
    setClassLevel('JSS1');
    setAcademicSession('2025/2026');
    setTerm('First Term');
    setAllowInstallments(true);
    setDueDate('');
    setAllowReplace(false);
    setFeeCategories([{ name: 'Tuition Fees', amount: 50000, mandatory: true }]);
    setModalError(null);
    setShowConfigModal(true);
  };

  const openEditModal = (struct: any) => {
    setEditingStructureId(String(struct.id));
    setSelectedSchoolId(struct.schoolId || 'default_school');
    setClassLevel(struct.classLevel || 'All Classes');
    setAcademicSession(struct.academicSession || '2025/2026');
    setTerm(struct.term || 'First Term');
    setAllowInstallments(struct.allowInstallments !== false);
    setDueDate(struct.dueDate ? String(struct.dueDate).slice(0, 10) : '');
    setAllowReplace(true);
    const items = Array.isArray(struct.categories) && struct.categories.length > 0
      ? struct.categories
      : Array.isArray(struct.items) && struct.items.length > 0
      ? struct.items
      : [{ name: 'Tuition Fees', amount: Number(struct.totalAmount || 0), mandatory: true }];
    setFeeCategories(
      items.map((c: any) => ({
        name: String(c.name || c.category || '').trim(),
        amount: Number(c.amount || 0),
        mandatory: c.mandatory !== false
      }))
    );
    setModalError(null);
    setShowConfigModal(true);
  };

  const handleSaveStructure = async (e: React.FormEvent) => {
    e.preventDefault();
    setModalError(null);

    const cleanCategories = feeCategories
      .map((c) => ({
        name: String(c.name || '').trim(),
        amount: Number(c.amount),
        mandatory: c.mandatory !== false
      }))
      .filter((c) => c.name && Number.isFinite(c.amount) && c.amount > 0);

    if (cleanCategories.length === 0) {
      setModalError('Please enter at least one valid fee item with a category name and positive amount.');
      return;
    }

    const endpoint = editingStructureId
      ? `/api/school-fees/structures/${encodeURIComponent(editingStructureId)}`
      : '/api/school-fees/structures';
    const method = editingStructureId ? 'PUT' : 'POST';

    try {
      setSavingStructure(true);
      const res = await fetchWithFeesAuth(endpoint, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          schoolId: selectedSchoolId || 'default_school',
          classLevel,
          academicSession,
          term,
          allowInstallments,
          dueDate: dueDate || undefined,
          allowReplace,
          categories: cleanCategories
        })
      });

      const contentType = res.headers.get('content-type') || '';
      if (!contentType.includes('application/json')) {
        setModalError(`Server returned an unexpected response (HTTP ${res.status}). Please confirm the latest API deployment is live.`);
        return;
      }

      const data = await res.json();
      if (res.ok && data.success) {
        setFeedback({
          type: 'success',
          message: data.message || (editingStructureId ? 'Fee structure updated successfully.' : 'Fee structure saved successfully.')
        });
        setShowConfigModal(false);
        await loadData();
      } else {
        setModalError(data.error || data.message || `Unable to save fee structure (HTTP ${res.status}).`);
      }
    } catch (err: any) {
      setModalError(err?.message || 'Network error while saving fee structure.');
    } finally {
      setSavingStructure(false);
    }
  };

  const handleToggleStructureActive = async (struct: any) => {
    try {
      const nextActive = struct.active === false;
      const res = await fetchWithFeesAuth(`/api/school-fees/structures/${encodeURIComponent(struct.id)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ active: nextActive })
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.success) {
        setFeedback({
          type: 'success',
          message: `${struct.classLevel} (${struct.academicSession} ${struct.term}) ${nextActive ? 'activated' : 'deactivated'}.`
        });
        await loadData();
      } else {
        setFeedback({ type: 'error', message: data.error || 'Unable to update fee structure status.' });
      }
    } catch (err: any) {
      setFeedback({ type: 'error', message: err?.message || 'Network error updating fee structure.' });
    }
  };

  const handleDeleteStructure = async (struct: any) => {
    if (!confirm(`Permanently delete fee structure for ${struct.schoolName || 'General'} — ${struct.classLevel} (${struct.academicSession}, ${struct.term})?`)) {
      return;
    }
    try {
      const res = await fetchWithFeesAuth(`/api/school-fees/structures/${encodeURIComponent(struct.id)}?hard=true`, {
        method: 'DELETE'
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.success) {
        setFeedback({ type: 'success', message: 'Fee structure deleted.' });
        await loadData();
      } else {
        setFeedback({ type: 'error', message: data.error || 'Unable to delete fee structure.' });
      }
    } catch (err: any) {
      setFeedback({ type: 'error', message: err?.message || 'Network error deleting fee structure.' });
    }
  };

  const handleDeleteTransaction = async (tx: any) => {
    if (!confirm(`Delete transaction ${tx.reference}?`)) return;
    try {
      const res = await fetchWithFeesAuth(`/api/school-fees/admin/transaction/${encodeURIComponent(tx.reference)}`, {
        method: 'DELETE'
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.success) {
        setFeedback({ type: 'success', message: `Transaction ${tx.reference} deleted.` });
        await loadData();
      } else {
        setFeedback({ type: 'error', message: data.error || 'Unable to delete transaction.' });
      }
    } catch (err: any) {
      setFeedback({ type: 'error', message: err?.message || 'Network error deleting transaction.' });
    }
  };

  const filteredTransactions = transactions.filter((t) => {
    if (statusFilter !== 'all' && String(t.status || '').toLowerCase() !== statusFilter) return false;
    if (searchTerm) {
      const q = searchTerm.toLowerCase();
      return (
        (t.reference && String(t.reference).toLowerCase().includes(q)) ||
        (t.studentEmail && String(t.studentEmail).toLowerCase().includes(q)) ||
        (t.studentName && String(t.studentName).toLowerCase().includes(q)) ||
        (t.receiptNumber && String(t.receiptNumber).toLowerCase().includes(q))
      );
    }
    return true;
  });

  const exportCsv = () => {
    const headers = ['Reference,Student Name,Email,Class,Amount,Status,Date,Receipt\n'];
    const rows = filteredTransactions.map((t) =>
      `"${t.reference}","${t.studentName || ''}","${t.studentEmail}","${t.classLevel || 'N/A'}","${t.amountPaid}","${t.status}","${t.createdAt}","${t.receiptNumber || ''}"\n`
    );
    const blob = new Blob([...headers, ...rows], { type: 'text/csv' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `School_Fees_Report_${Date.now()}.csv`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
  };

  const activeStructureCount = structures.filter((s) => s.active !== false).length;
  const modalTotalPayable = feeCategories.reduce((sum, c) => sum + (Number.isFinite(Number(c.amount)) ? Number(c.amount) : 0), 0);

  const isLiveVerified = Boolean(gatewayInfo?.isLiveVerified);
  const keyMode = gatewayInfo?.keyMode || 'unknown';
  const gatewayBadgeText = !gatewayInfo
    ? 'Diagnostics Unavailable'
    : isLiveVerified
    ? 'Live Mode Active'
    : keyMode === 'test' && gatewayInfo.active
    ? 'Test Mode Active'
    : 'Action Required';

  const gatewayBadgeClasses = isLiveVerified
    ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40'
    : keyMode === 'test' && gatewayInfo?.active
    ? 'bg-sky-500/20 text-sky-300 border-sky-500/40'
    : 'bg-amber-500/20 text-amber-300 border-amber-500/40';

  const paystackKeyStatusText = !gatewayInfo
    ? 'Status Unavailable'
    : gatewayInfo.paystackStatusLabel ||
      (isLiveVerified ? 'PAYSTACK LIVE MODE – ACTIVE & CONNECTED' : 'Paystack Keys Not Configured');

  const r2StatusText = !gatewayInfo
    ? 'Status Unavailable'
    : gatewayInfo.r2StatusLabel || (gatewayInfo.isR2Configured ? 'Cloudflare R2 Connected' : 'Not Configured');

  const resolvedCallbackUrl = gatewayInfo?.routes?.callbackUrl || `${runtimeOrigin}/api/paystack/callback`;
  const resolvedWebhookUrl = gatewayInfo?.routes?.primaryWebhookUrl || `${runtimeOrigin}/api/paystack/webhook`;

  return (
    <div className="space-y-6">
      {/* Header Banner */}
      <div className="bg-gradient-to-r from-slate-900 via-indigo-950 to-slate-900 p-5 sm:p-6 rounded-2xl border border-indigo-500/20 shadow-md text-white flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="space-y-1.5">
          <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[10px] font-black uppercase tracking-wider bg-orange-500/20 text-orange-400 border border-orange-500/30">
            <Building2 className="w-3 h-3" />
            <span>Administrator &amp; Bursary Management</span>
          </div>
          <h2 className="text-lg sm:text-xl font-black tracking-tight text-white">
            School Fees Collection &amp; Revenue Dashboard
          </h2>
          <p className="text-xs text-slate-300 max-w-2xl leading-relaxed">
            Monitor real-time fee collections, configure termly fees by school and class, verify Paystack transactions, and export certified CSV/PDF receipts.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={openCreateModal}
            className="px-4 py-2.5 rounded-xl text-xs font-black bg-gradient-to-r from-amber-500 to-orange-600 hover:from-amber-600 hover:to-orange-700 text-slate-950 shadow-md transition flex items-center gap-2 cursor-pointer"
          >
            <PlusCircle className="w-4 h-4" />
            <span>Configure Class Fees</span>
          </button>
          <button
            type="button"
            onClick={exportCsv}
            className="px-4 py-2.5 rounded-xl text-xs font-bold bg-white/10 hover:bg-white/15 text-white transition flex items-center gap-2 cursor-pointer"
          >
            <FileSpreadsheet className="w-4 h-4" />
            <span>Export CSV</span>
          </button>
        </div>
      </div>

      {/* Inline Feedback Banner */}
      {feedback && (
        <div
          className={`p-3.5 rounded-xl border flex items-center justify-between gap-3 text-xs font-semibold ${
            feedback.type === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
              : 'bg-rose-50 border-rose-200 text-rose-800'
          }`}
        >
          <div className="flex items-center gap-2">
            {feedback.type === 'success' ? (
              <CheckCircle className="w-4 h-4 shrink-0 text-emerald-600" />
            ) : (
              <AlertCircle className="w-4 h-4 shrink-0 text-rose-600" />
            )}
            <span>{feedback.message}</span>
          </div>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            className="p-1 hover:opacity-70 cursor-pointer"
            aria-label="Dismiss notification"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Analytics Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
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
              Payment attempts &amp; logs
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
              {activeStructureCount} Active
            </div>
            <div className="text-[10px] text-slate-500 mt-0.5">
              {structures.length} total configured across schools
            </div>
          </div>
        </div>
      </div>

      {/* Paystack Multi-App Gateway & Shared Webhook Terminal */}
      <div className="p-5 bg-gradient-to-r from-slate-900 to-indigo-950 rounded-2xl border border-indigo-900/40 text-slate-200 shadow-md">
        <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-4">
          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center gap-2">
              <ShieldCheck className={`w-4 h-4 shrink-0 ${isLiveVerified ? 'text-emerald-400' : 'text-amber-400'}`} />
              <h3 className="text-xs font-black text-white uppercase tracking-wider">
                Paystack Multi-Application Gateway &amp; Shared Webhook
              </h3>
              <span className={`px-2.5 py-0.5 rounded-full text-[10px] font-bold border ${gatewayBadgeClasses}`}>
                {gatewayBadgeText}
              </span>
            </div>
            <p className="text-[11px] text-slate-300 max-w-2xl leading-relaxed">
              Configured for multi-app merchant sharing. Every transaction dynamically binds this application&apos;s own URL as <code className="text-amber-400 font-mono">callback_url</code> to prevent dashboard override collision across applications.
            </p>
            {gatewayInfo?.diagnosticMessage && !isLiveVerified && (
              <p className="text-[11px] text-amber-300 bg-amber-500/10 border border-amber-500/30 rounded-lg px-3 py-1.5 max-w-2xl">
                {gatewayInfo.diagnosticMessage}
              </p>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-xs shrink-0">
            <div className="bg-slate-800/80 px-3 py-2 rounded-lg border border-slate-700">
              <span className="text-[10px] text-slate-400 block uppercase font-bold">App Identifier</span>
              <span className="font-mono text-indigo-300 font-bold break-all">
                {gatewayInfo?.applicationIdentifier || 'tonygists-smart-test-hub'}
              </span>
            </div>
            <div className="bg-slate-800/80 px-3 py-2 rounded-lg border border-slate-700">
              <span className="text-[10px] text-slate-400 block uppercase font-bold">Paystack Status</span>
              <span className={`font-bold block ${isLiveVerified ? 'text-emerald-400' : keyMode === 'test' && gatewayInfo?.active ? 'text-sky-300' : 'text-amber-400'}`}>
                {paystackKeyStatusText}
              </span>
              {gatewayInfo?.publicKeyHint && (
                <span className="text-[10px] font-mono text-slate-400 block mt-0.5">{gatewayInfo.publicKeyHint}</span>
              )}
            </div>
            <div className="bg-slate-800/80 px-3 py-2 rounded-lg border border-slate-700">
              <span className="text-[10px] text-slate-400 block uppercase font-bold">Storage Receipts</span>
              <span className={`font-bold block ${gatewayInfo?.isR2Configured ? 'text-emerald-400' : 'text-amber-300'}`}>
                {r2StatusText}
              </span>
              {gatewayInfo?.r2BucketName && (
                <span className="text-[10px] font-mono text-slate-400 block mt-0.5 break-all">{gatewayInfo.r2BucketName}</span>
              )}
            </div>
          </div>
        </div>

        <div className="mt-4 pt-4 border-t border-slate-800/80 grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
          <div className="p-3 bg-slate-950/60 rounded-xl border border-slate-800">
            <span className="text-[10px] font-bold uppercase text-slate-400 block mb-1">
              Application Return Callback URL (Passed on Initialize)
            </span>
            <code className="text-[11px] font-mono text-emerald-400 break-all select-all">
              {resolvedCallbackUrl}
            </code>
          </div>

          <div className="p-3 bg-slate-950/60 rounded-xl border border-slate-800">
            <span className="text-[10px] font-bold uppercase text-slate-400 block mb-1">
              Shared Paystack Webhook URL (For Paystack Dashboard)
            </span>
            <code className="text-[11px] font-mono text-amber-300 break-all select-all">
              {resolvedWebhookUrl}
            </code>
            {gatewayInfo?.sharedWebhookArchitecture?.forwardingConfigured && (
              <span className="text-[10px] text-emerald-300 block mt-1">
                Webhook forwarding active ({gatewayInfo.sharedWebhookArchitecture.forwardingTargetsCount} target
                {gatewayInfo.sharedWebhookArchitecture.forwardingTargetsCount === 1 ? '' : 's'})
              </span>
            )}
          </div>
        </div>
      </div>

      {/* Configured Fee Structures */}
      <div className="bg-white rounded-2xl border border-slate-200/80 shadow-xs overflow-hidden">
        <div className="p-4 bg-slate-50/80 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Building2 className="w-4 h-4 text-slate-700" />
            <h3 className="text-xs font-black text-slate-900 uppercase tracking-wider">
              Configured Fee Structures ({structures.length})
            </h3>
          </div>
          <button
            type="button"
            onClick={openCreateModal}
            className="text-xs font-bold text-amber-700 hover:text-amber-800 inline-flex items-center gap-1 cursor-pointer"
          >
            <PlusCircle className="w-3.5 h-3.5" />
            <span>Add New Structure</span>
          </button>
        </div>

        {structures.length === 0 ? (
          <div className="p-8 text-center text-xs text-slate-500">
            No fee structures configured yet. Click &ldquo;Configure Class Fees&rdquo; to create one.
          </div>
        ) : (
          <div className="divide-y divide-slate-100">
            {structures.map((st) => {
              const items = Array.isArray(st.categories) ? st.categories : Array.isArray(st.items) ? st.items : [];
              const total = Number(st.totalAmount || items.reduce((s: number, c: any) => s + Number(c?.amount || 0), 0));
              const isActive = st.active !== false;
              return (
                <div key={st.id} className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="space-y-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-bold text-slate-900 text-xs">{st.schoolName || 'General / All Schools'}</span>
                      <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-700 font-bold text-[10px]">{st.classLevel}</span>
                      <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase border ${
                        isActive ? 'bg-emerald-50 text-emerald-700 border-emerald-200' : 'bg-slate-100 text-slate-500 border-slate-200'
                      }`}>
                        {isActive ? 'Active' : 'Inactive'}
                      </span>
                    </div>
                    <p className="text-[11px] text-slate-500">
                      {st.academicSession || '2025/2026'} &bull; {st.term || 'First Term'} &bull; {items.length} fee item{items.length === 1 ? '' : 's'}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-3 shrink-0">
                    <span className="font-mono font-black text-emerald-700 text-sm">
                      ₦{total.toLocaleString('en-NG', { minimumFractionDigits: 2 })}
                    </span>
                    <button
                      type="button"
                      onClick={() => openEditModal(st)}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-800 text-[11px] font-bold cursor-pointer"
                    >
                      <Edit3 className="w-3 h-3" />
                      <span>Edit</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleToggleStructureActive(st)}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-amber-50 hover:bg-amber-100 text-amber-800 text-[11px] font-bold cursor-pointer"
                    >
                      <Power className="w-3 h-3" />
                      <span>{isActive ? 'Deactivate' : 'Activate'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDeleteStructure(st)}
                      className="inline-flex items-center gap-1 px-2 py-1.5 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-700 text-[11px] font-bold cursor-pointer"
                      title="Delete fee structure"
                    >
                      <Trash2 className="w-3 h-3" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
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
              className="px-3 py-1.5 bg-white border border-slate-200 rounded-xl text-xs text-slate-800 placeholder-slate-400 focus:outline-none focus:ring-1 focus:ring-indigo-500 w-full sm:w-48"
            />
          </div>
        </div>

        {/* Mobile Cards */}
        <div className="md:hidden divide-y divide-slate-100">
          {loading ? (
            <div className="p-8 text-center text-slate-400 text-xs">
              <RotateCw className="w-5 h-5 animate-spin mx-auto mb-2" />
              Loading transactions...
            </div>
          ) : filteredTransactions.length === 0 ? (
            <div className="p-8 text-center text-slate-400 text-xs font-medium">
              No transactions matching filter criteria.
            </div>
          ) : (
            filteredTransactions.map((tx: any) => {
              const isPaid = tx.status === 'successful' || tx.status === 'paid' || tx.paystackVerified;
              return (
                <div key={tx.id || tx.reference} className="p-4 space-y-2.5 text-xs">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <span className="font-bold text-slate-900 block">{tx.studentName || 'Student'}</span>
                      <span className="text-[11px] font-mono text-slate-500 break-all block">{tx.studentEmail}</span>
                    </div>
                    <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase shrink-0 border ${
                      isPaid ? 'bg-emerald-50 text-emerald-700 border-emerald-200' : 'bg-amber-50 text-amber-700 border-amber-200'
                    }`}>
                      {tx.status}
                    </span>
                  </div>
                  <div className="grid grid-cols-2 gap-2 text-[11px] bg-slate-50 rounded-lg p-2.5">
                    <div>
                      <span className="text-slate-400 block text-[10px] uppercase font-bold">Amount</span>
                      <span className="font-mono font-black text-slate-900">₦{Number(tx.amountPaid || tx.amount || 0).toLocaleString()}</span>
                    </div>
                    <div>
                      <span className="text-slate-400 block text-[10px] uppercase font-bold">Class</span>
                      <span className="font-semibold text-slate-800">{tx.classLevel || 'N/A'}</span>
                    </div>
                    <div className="col-span-2">
                      <span className="text-slate-400 block text-[10px] uppercase font-bold">Reference</span>
                      <span className="font-mono font-bold text-slate-700 break-all">{tx.reference}</span>
                    </div>
                    <div>
                      <span className="text-slate-400 block text-[10px] uppercase font-bold">Receipt #</span>
                      <span className="font-mono text-indigo-600 font-semibold">{tx.receiptNumber || '—'}</span>
                    </div>
                    <div>
                      <span className="text-slate-400 block text-[10px] uppercase font-bold">Date</span>
                      <span className="text-slate-600 whitespace-nowrap">{new Date(tx.createdAt || Date.now()).toLocaleDateString()}</span>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-3 pt-1">
                    {isPaid && (
                      <>
                        <button
                          type="button"
                          onClick={() => {
                            setAutoPrintReceipt(false);
                            setReceiptModalRef(tx.reference);
                          }}
                          className="inline-flex items-center gap-1 text-indigo-600 font-bold cursor-pointer"
                        >
                          <Eye className="w-3.5 h-3.5" />
                          <span>View Receipt</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setAutoPrintReceipt(true);
                            setReceiptModalRef(tx.reference);
                          }}
                          className="inline-flex items-center gap-1 text-slate-700 font-bold cursor-pointer"
                        >
                          <Printer className="w-3.5 h-3.5" />
                          <span>Print</span>
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            downloadOfficialReceiptPdf(tx.reference, tx.receiptNumber || tx.reference).catch((e) =>
                              setFeedback({ type: 'error', message: e?.message || 'Unable to download PDF.' })
                            )
                          }
                          className="inline-flex items-center gap-1 text-emerald-700 font-bold cursor-pointer"
                        >
                          <Download className="w-3.5 h-3.5" />
                          <span>PDF</span>
                        </button>
                      </>
                    )}
                    <button
                      type="button"
                      onClick={() => handleDeleteTransaction(tx)}
                      className="ml-auto text-rose-600 font-bold cursor-pointer"
                    >
                      Delete
                    </button>
                  </div>
                </div>
              );
            })
          )}
        </div>

        {/* Desktop Table */}
        <div className="hidden md:block overflow-x-auto max-h-[500px] overflow-y-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-100/80 text-[10px] font-black text-slate-500 uppercase tracking-wider sticky top-0 z-10 border-b border-slate-200">
              <tr>
                <th className="py-3 px-4">Student Particulars</th>
                <th className="py-3 px-4">Reference &amp; Receipt</th>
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
                  <tr key={tx.id || tx.reference} className="hover:bg-slate-50/80 transition">
                    <td className="py-3 px-4">
                      <span className="font-bold text-slate-900 block">{tx.studentName || 'Student'}</span>
                      <span className="text-[10px] font-mono text-slate-500">{tx.studentEmail}</span>
                    </td>
                    <td className="py-3 px-4">
                      <span className="font-mono font-bold text-slate-800 block">{tx.reference}</span>
                      <span className="font-mono text-[10px] text-indigo-600">{tx.receiptNumber || '—'}</span>
                    </td>
                    <td className="py-3 px-4 font-semibold text-slate-700">{tx.classLevel || 'N/A'}</td>
                    <td className="py-3 px-4 font-mono font-black text-slate-900">₦{Number(tx.amountPaid || tx.amount || 0).toLocaleString()}</td>
                    <td className="py-3 px-4">
                      <span className={`px-2.5 py-0.5 rounded-full text-[10px] font-bold uppercase ${
                        tx.status === 'successful' || tx.status === 'paid' ? 'bg-emerald-50 text-emerald-700 border border-emerald-200' : 'bg-amber-50 text-amber-700 border border-amber-200'
                      }`}>
                        {tx.status}
                      </span>
                    </td>
                    <td className="py-3 px-4 text-slate-500 whitespace-nowrap">{new Date(tx.createdAt || Date.now()).toLocaleDateString()}</td>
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
                              onClick={() =>
                                downloadOfficialReceiptPdf(tx.reference, tx.receiptNumber || tx.reference).catch((e) =>
                                  setFeedback({ type: 'error', message: e?.message || 'Unable to download PDF.' })
                                )
                              }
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
                          onClick={() => handleDeleteTransaction(tx)}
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

      {/* Configure / Edit Class Fees Modal */}
      {showConfigModal && (
        <div className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-slate-900 border border-slate-800 rounded-3xl max-w-lg w-full max-h-[90vh] overflow-y-auto p-5 sm:p-6 text-slate-100 space-y-4 shadow-2xl">
            <div className="flex items-center justify-between border-b border-slate-800 pb-3">
              <h3 className="text-sm font-bold uppercase tracking-wider text-amber-400">
                {editingStructureId ? 'Edit Class School Fees' : 'Configure Class School Fees'}
              </h3>
              <button
                type="button"
                onClick={() => setShowConfigModal(false)}
                className="text-slate-400 hover:text-white text-base cursor-pointer"
              >
                ✕
              </button>
            </div>

            {modalError && (
              <div className="p-3 rounded-xl bg-rose-500/15 border border-rose-500/40 text-rose-200 text-xs flex items-start gap-2">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-rose-400" />
                <span>{modalError}</span>
              </div>
            )}

            <form onSubmit={handleSaveStructure} className="space-y-4">
              <div>
                <label className="block text-[10px] font-bold text-slate-400 uppercase tracking-wider mb-1">
                  Registered School
                </label>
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

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[10px] font-bold text-slate-400 uppercase tracking-wider mb-1">
                    Academic Session
                  </label>
                  <select
                    value={academicSession}
                    onChange={(e) => setAcademicSession(e.target.value)}
                    className="w-full px-3 py-2 bg-slate-950 border border-slate-800 rounded-xl text-xs font-bold text-slate-200 focus:outline-none"
                  >
                    {SESSION_OPTIONS.map((s) => (
                      <option key={s} value={s}>{s}</option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-[10px] font-bold text-slate-400 uppercase tracking-wider mb-1">
                    Term / Semester
                  </label>
                  <select
                    value={term}
                    onChange={(e) => setTerm(e.target.value)}
                    className="w-full px-3 py-2 bg-slate-950 border border-slate-800 rounded-xl text-xs font-bold text-slate-200 focus:outline-none"
                  >
                    {TERM_OPTIONS.map((t) => (
                      <option key={t} value={t}>{t}</option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[10px] font-bold text-slate-400 uppercase tracking-wider mb-1">
                    Class Level
                  </label>
                  <select
                    value={classLevel}
                    onChange={(e) => setClassLevel(e.target.value)}
                    className="w-full px-3 py-2 bg-slate-950 border border-slate-800 rounded-xl text-xs font-bold text-slate-200 focus:outline-none"
                  >
                    {CLASS_OPTIONS.map((c) => (
                      <option key={c.value} value={c.value}>{c.label}</option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-[10px] font-bold text-slate-400 uppercase tracking-wider mb-1">
                    Due Date (Optional)
                  </label>
                  <input
                    type="date"
                    value={dueDate}
                    onChange={(e) => setDueDate(e.target.value)}
                    className="w-full px-3 py-2 bg-slate-950 border border-slate-800 rounded-xl text-xs font-bold text-slate-200 focus:outline-none"
                  />
                </div>
              </div>

              <div className="space-y-2.5">
                <div className="flex items-center justify-between">
                  <label className="block text-[10px] font-bold text-slate-400 uppercase tracking-wider">
                    Fee Breakdown Items (NGN)
                  </label>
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
                        className="flex-1 min-w-0 px-3 py-2 bg-slate-950 border border-slate-800 rounded-xl text-xs text-slate-200 focus:outline-none"
                      />
                      <input
                        type="number"
                        min="0"
                        step="any"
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

                <div className="flex flex-col gap-2 pt-2 border-t border-slate-800 text-xs">
                  <label className="inline-flex items-center gap-2 text-slate-300 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={allowInstallments}
                      onChange={(e) => setAllowInstallments(e.target.checked)}
                      className="rounded"
                    />
                    <span>Allow installment payments</span>
                  </label>

                  {!editingStructureId && (
                    <label className="inline-flex items-center gap-2 text-slate-400 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={allowReplace}
                        onChange={(e) => setAllowReplace(e.target.checked)}
                        className="rounded"
                      />
                      <span>Replace existing active structure for this school, class, session &amp; term</span>
                    </label>
                  )}

                  <div className="flex justify-between items-center pt-1">
                    <span className="text-slate-400 font-semibold">Total Assessed Payable</span>
                    <span className="font-mono font-black text-emerald-400 text-sm">
                      ₦{modalTotalPayable.toLocaleString('en-NG')}
                    </span>
                  </div>
                </div>
              </div>

              <div className="pt-2 flex gap-3">
                <button
                  type="button"
                  onClick={() => setShowConfigModal(false)}
                  disabled={savingStructure}
                  className="flex-1 py-2.5 bg-slate-800 hover:bg-slate-700 text-slate-300 rounded-xl text-xs font-bold transition cursor-pointer disabled:opacity-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingStructure}
                  className="flex-1 py-2.5 bg-amber-500 hover:bg-amber-400 text-slate-950 rounded-xl text-xs font-black uppercase tracking-wider transition cursor-pointer disabled:opacity-60 inline-flex items-center justify-center gap-1.5"
                >
                  {savingStructure && <RotateCw className="w-3.5 h-3.5 animate-spin" />}
                  <span>{savingStructure ? 'Saving...' : editingStructureId ? 'Update Structure' : 'Save Fee Structure'}</span>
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

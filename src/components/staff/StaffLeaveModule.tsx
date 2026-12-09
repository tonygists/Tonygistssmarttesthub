import React, { useState, useEffect, useMemo, useCallback } from 'react';
import { 
  CBTUser, 
  StaffMember, 
  StaffLeaveRequest, 
  StaffLeaveBalance, 
  SchoolLeaveConfig,
  LeaveType, 
  LeaveStatus 
} from '../../types';
import { 
  collection, 
  query, 
  where, 
  onSnapshot, 
  doc, 
  setDoc, 
  updateDoc, 
  deleteDoc,
  getDoc,
  db
} from '../../firebase';
import { 
  calculateDaysBetween, 
  DEFAULT_LEAVE_TYPES, 
  initializeStaffLeaveBalances,
  exportLeaveRegisterPDF
} from '../../utils/attendanceLeaveUtils';
import { 
  Calendar, 
  Plus, 
  FileText, 
  Clock, 
  CheckCircle, 
  XCircle, 
  AlertCircle, 
  Upload, 
  Download, 
  Filter, 
  Edit3, 
  Trash2, 
  Eye, 
  HelpCircle,
  Sparkles,
  Info,
  ChevronRight,
  RefreshCw,
  Building2,
  X
} from 'lucide-react';
import * as XLSX from 'xlsx';

interface StaffLeaveModuleProps {
  staffUser?: CBTUser;
  currentUser?: CBTUser;
  staffProfile: StaffMember | null;
}

export const StaffLeaveModule: React.FC<StaffLeaveModuleProps> = ({
  staffUser: propStaffUser,
  currentUser: propCurrentUser,
  staffProfile
}) => {
  const staffUser = propStaffUser || propCurrentUser;
  const [leaveRequests, setLeaveRequests] = useState<StaffLeaveRequest[]>([]);
  const [leaveBalance, setLeaveBalance] = useState<StaffLeaveBalance | null>(null);
  const [loading, setLoading] = useState<boolean>(true);

  // Modals
  const [showApplyModal, setShowApplyModal] = useState<boolean>(false);
  const [editingRequest, setEditingRequest] = useState<StaffLeaveRequest | null>(null);
  const [previewDocUrl, setPreviewDocUrl] = useState<{ url: string; name: string; type: string } | null>(null);

  // Form State
  const [selectedType, setSelectedType] = useState<LeaveType>('Annual Leave');
  const [startDate, setStartDate] = useState<string>('');
  const [endDate, setEndDate] = useState<string>('');
  const [reason, setReason] = useState<string>('');
  const [docBase64, setDocBase64] = useState<string>('');
  const [docName, setDocName] = useState<string>('');
  const [docType, setDocType] = useState<string>('');
  const [formError, setFormError] = useState<string>('');
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);
  const [schoolLeaveConfig, setSchoolLeaveConfig] = useState<SchoolLeaveConfig | null>(null);

  // Filter State
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [typeFilter, setTypeFilter] = useState<string>('all');

  const resolvedOrgId = staffProfile?.orgId || staffUser?.orgId || staffUser?.schoolId || 'default_org';
  const resolvedStaffId = staffProfile?.staffId || staffUser?.staffId || staffUser?.regNumber || 'Not Assigned';
  const resolvedDept = staffProfile?.departmentName || staffUser?.department || 'General Staff';
  const resolvedJob = staffProfile?.jobPosition || 'Staff Member';
  const resolvedName = staffProfile?.fullName || staffUser?.name || staffUser?.fullName || 'Staff Member';
  const staffSchoolId = staffProfile?.orgId || staffUser?.schoolId || staffUser?.orgId || '';
  const currentYear = new Date().getFullYear();

  // 1. Subscribe to School's Leave Days Configuration
  useEffect(() => {
    const targetId = staffSchoolId || 'default';
    const unsub = onSnapshot(doc(db, 'school_leave_configs', targetId), (snap) => {
      if (snap.exists()) {
        setSchoolLeaveConfig(snap.data() as SchoolLeaveConfig);
      } else if (targetId !== 'default') {
        // Fallback to global/default config if school hasn't customized yet
        const unsubDef = onSnapshot(doc(db, 'school_leave_configs', 'default'), (defSnap) => {
          if (defSnap.exists()) {
            setSchoolLeaveConfig(defSnap.data() as SchoolLeaveConfig);
          } else {
            setSchoolLeaveConfig(null);
          }
        }, (defErr) => {
          console.warn('Could not read default school leave config:', defErr);
        });
        return () => unsubDef();
      } else {
        setSchoolLeaveConfig(null);
      }
    }, (err) => {
      console.warn('Could not read school leave config:', err);
    });

    return () => unsub();
  }, [staffSchoolId]);

  // Helper to resolve allocated days for a leave type taking school config into account
  const getAllocatedDaysForType = useCallback((type: LeaveType): number => {
    if (leaveBalance?.balances[type]?.allocated !== undefined) {
      return leaveBalance.balances[type].allocated;
    }
    if (schoolLeaveConfig?.leaveDays?.[type] !== undefined) {
      return schoolLeaveConfig.leaveDays[type];
    }
    const def = DEFAULT_LEAVE_TYPES.find(t => t.type === type);
    return def ? def.defaultDays : 20;
  }, [leaveBalance, schoolLeaveConfig]);

  // 2. Subscribe to Staff's Leave Requests
  useEffect(() => {
    if (!staffUser?.uid) {
      setLoading(false);
      return;
    }
    setLoading(true);
    const q1 = query(
      collection(db, 'leave_requests'),
      where('uid', '==', staffUser.uid)
    );

    const unsubRequests = onSnapshot(q1, (snap) => {
      const list: StaffLeaveRequest[] = [];
      snap.forEach((d) => {
        list.push({ id: d.id, ...d.data() } as StaffLeaveRequest);
      });
      list.sort((a, b) => (b.submittedAt || '').localeCompare(a.submittedAt || ''));
      setLeaveRequests(list);
      setLoading(false);
    }, (err) => {
      console.error('Error listening to leave requests:', err);
      setLoading(false);
    });

    return () => unsubRequests();
  }, [staffUser?.uid]);

  // 3. Subscribe to or Initialize Staff Leave Balance
  useEffect(() => {
    if (!staffUser?.uid) return;
    const balDocId = `leave_bal_${staffUser.uid}_${currentYear}`;
    const unsubBal = onSnapshot(doc(db, 'leave_balances', balDocId), (snap) => {
      if (snap.exists()) {
        setLeaveBalance(snap.data() as StaffLeaveBalance);
      } else {
        // Auto initialize using school-configured days
        const initial = initializeStaffLeaveBalances(
          resolvedStaffId, 
          staffUser.uid, 
          currentYear, 
          schoolLeaveConfig?.leaveDays,
          staffSchoolId
        );
        setLeaveBalance(initial);
        setDoc(doc(db, 'leave_balances', balDocId), initial, { merge: true }).catch(e => console.warn('Could not init balance doc:', e));
      }
    }, (balErr) => {
      console.warn('Could not load leave balance:', balErr);
    });

    return () => unsubBal();
  }, [staffUser.uid, resolvedStaffId, currentYear, schoolLeaveConfig, staffSchoolId]);

  // Calculated days for active form input
  const computedDays = useMemo(() => {
    return calculateDaysBetween(startDate, endDate);
  }, [startDate, endDate]);

  // Dynamic calculation of used days strictly from Approved requests
  const usedDaysMap = useMemo(() => {
    const map: Record<string, number> = {};
    DEFAULT_LEAVE_TYPES.forEach(t => { map[t.type] = 0; });

    leaveRequests.forEach(req => {
      if (req.status === 'Approved') {
        const t = req.leaveType || 'Annual Leave';
        map[t] = (map[t] || 0) + (req.numberOfDays || 0);
      }
    });
    return map;
  }, [leaveRequests]);

  // Handle Document Upload (PDF or Image)
  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    if (file.size > 5 * 1024 * 1024) {
      setFormError('File size exceeds 5MB limit. Please upload a smaller document or photo.');
      return;
    }

    const reader = new FileReader();
    reader.onload = () => {
      setDocBase64(reader.result as string);
      setDocName(file.name);
      setDocType(file.type);
      setFormError('');
    };
    reader.onerror = () => {
      setFormError('Failed to read supporting document file.');
    };
    reader.readAsDataURL(file);
  };

  // Open Edit & Resubmit Modal (for Modification Requested)
  const handleOpenEdit = (req: StaffLeaveRequest) => {
    setEditingRequest(req);
    setSelectedType(req.leaveType);
    setStartDate(req.startDate);
    setEndDate(req.endDate);
    setReason(req.reason);
    setDocBase64(req.supportingDocumentUrl || '');
    setDocName(req.supportingDocumentName || '');
    setDocType(req.supportingDocumentType || '');
    setFormError('');
    setShowApplyModal(true);
  };

  // Submit Leave Request (New or Resubmitted)
  const handleSubmitRequest = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!startDate || !endDate) {
      setFormError('Please select both start date and end date.');
      return;
    }
    if (new Date(endDate) < new Date(startDate)) {
      setFormError('End date cannot be earlier than start date.');
      return;
    }
    if (!reason.trim()) {
      setFormError('Please provide a clear reason for your leave request.');
      return;
    }

    const days = calculateDaysBetween(startDate, endDate);
    if (days <= 0) {
      setFormError('Invalid date range. Duration must be at least 1 day.');
      return;
    }

    // Check remaining balance
    const currentAlloc = getAllocatedDaysForType(selectedType);
    const currentUsed = usedDaysMap[selectedType] || 0;
    const remaining = Math.max(0, currentAlloc - currentUsed);

    if (days > remaining) {
      const confirmExceed = window.confirm(
        `Your requested duration (${days} days) exceeds your remaining balance for ${selectedType} (${remaining} days remaining). Do you still wish to submit for Admin review?`
      );
      if (!confirmExceed) return;
    }

    setIsSubmitting(true);
    setFormError('');

    try {
      const nowIso = new Date().toISOString();
      const requestId = editingRequest?.id || `leave_${staffUser.uid}_${Date.now()}`;

      const payload: StaffLeaveRequest = {
        id: requestId,
        staffId: resolvedStaffId,
        staffMemberId: staffProfile?.id || '',
        uid: staffUser.uid,
        staffName: resolvedName,
        staffEmail: staffUser.email,
        departmentId: staffProfile?.departmentId || '',
        departmentName: resolvedDept,
        jobPosition: resolvedJob,
        leaveType: selectedType,
        startDate,
        endDate,
        numberOfDays: days,
        reason: reason.trim(),
        supportingDocumentUrl: docBase64 || undefined,
        supportingDocumentName: docName || undefined,
        supportingDocumentType: docType || undefined,
        status: 'Pending', // Resubmitted requests return to Pending
        submittedAt: nowIso,
        schoolId: staffSchoolId || staffUser.schoolId || '',
        schoolName: staffProfile?.orgName || staffUser.schoolName || schoolLeaveConfig?.schoolName || '',
        orgId: resolvedOrgId,
        modificationRequestNote: editingRequest ? `Resubmitted on ${nowIso.slice(0, 10)}. Previous feedback addressed.` : undefined
      };

      await setDoc(doc(db, 'leave_requests', requestId), payload);

      // Reset form
      setShowApplyModal(false);
      setEditingRequest(null);
      setStartDate('');
      setEndDate('');
      setReason('');
      setDocBase64('');
      setDocName('');
      setDocType('');
    } catch (err: any) {
      console.error('Error submitting leave request:', err);
      setFormError(err.message || 'Failed to submit leave request. Please try again.');
    } finally {
      setIsSubmitting(false);
    }
  };

  // Cancel Pending Request
  const handleCancelRequest = async (reqId: string) => {
    if (!window.confirm('Are you sure you want to cancel this pending leave request?')) return;
    try {
      await updateDoc(doc(db, 'leave_requests', reqId), {
        status: 'Cancelled',
        updatedAt: new Date().toISOString()
      });
    } catch (err: any) {
      console.error('Error cancelling leave request:', err);
      alert('Failed to cancel request: ' + err.message);
    }
  };

  // Filtered History
  const filteredRequests = useMemo(() => {
    return leaveRequests.filter(req => {
      if (statusFilter !== 'all' && req.status !== statusFilter) return false;
      if (typeFilter !== 'all' && req.leaveType !== typeFilter) return false;
      return true;
    });
  }, [leaveRequests, statusFilter, typeFilter]);

  // Export to Excel
  const handleExportCSV = () => {
    const data = filteredRequests.map(r => ({
      'Leave ID': r.id,
      'Leave Type': r.leaveType,
      'Start Date': r.startDate,
      'End Date': r.endDate,
      'Days Requested': r.numberOfDays,
      'Status': r.status,
      'Submitted At': r.submittedAt ? r.submittedAt.slice(0, 10) : '',
      'Reason': r.reason,
      'Admin Comments': r.adminComments || ''
    }));

    const ws = XLSX.utils.json_to_sheet(data);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'My_Leave_Requests');
    XLSX.writeFile(wb, `My_Leave_Applications_${new Date().toISOString().slice(0, 10)}.xlsx`);
  };

  return (
    <div className="space-y-6" id="staff-leave-module">
      {/* 1. Header and Quick Apply Bar */}
      <div className="bg-white rounded-2xl border border-slate-200/80 p-6 shadow-xs flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <span className="p-1.5 bg-indigo-50 text-indigo-700 rounded-lg">
              <Calendar className="w-5 h-5" />
            </span>
            <h2 className="text-xl font-black text-slate-900 tracking-tight">Staff Leave Management Portal</h2>
          </div>
          <p className="text-xs text-slate-500">
            Submit formal leave applications, track real-time approval status, review your remaining leave allocations, and resubmit modified requests.
          </p>
        </div>

        <button
          type="button"
          onClick={() => {
            setEditingRequest(null);
            setStartDate('');
            setEndDate('');
            setReason('');
            setDocBase64('');
            setDocName('');
            setFormError('');
            setShowApplyModal(true);
          }}
          className="px-5 py-2.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl font-bold text-xs flex items-center justify-center gap-2 shadow-sm transition cursor-pointer active:scale-98 shrink-0"
        >
          <Plus className="w-4 h-4" />
          <span>Apply For Leave</span>
        </button>
      </div>

      {/* 2. Leave Balance Cards Dashboard */}
      <div className="space-y-2">
        <div className="flex items-center justify-between">
          <h3 className="text-xs font-bold text-slate-700 uppercase tracking-wider flex items-center gap-1.5">
            <Clock className="w-3.5 h-3.5 text-indigo-600" />
            <span>Annual Leave Balance & Quotas ({currentYear})</span>
          </h3>
          <span className="text-[11px] text-slate-400 font-mono">
            *Balance is deducted only upon official Admin approval
          </span>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-4 gap-3">
          {DEFAULT_LEAVE_TYPES.map((lt) => {
            const alloc = getAllocatedDaysForType(lt.type);
            const used = usedDaysMap[lt.type] ?? 0;
            const remaining = Math.max(0, alloc - used);
            const isLow = remaining <= 2 && alloc > 0;

            return (
              <div 
                key={lt.type}
                className="bg-white border border-slate-200/80 rounded-xl p-4 shadow-2xs hover:border-indigo-300 transition space-y-2"
              >
                <div className="flex items-center justify-between">
                  <span className="text-xs font-black text-slate-800 truncate" title={lt.type}>{lt.type}</span>
                  <span className={`text-[10px] font-bold px-1.5 py-0.5 rounded-md ${
                    isLow ? 'bg-amber-100 text-amber-800' : 'bg-slate-100 text-slate-700'
                  }`}>
                    {remaining} left
                  </span>
                </div>

                <div className="flex items-baseline justify-between pt-1 border-t border-slate-100 text-xs">
                  <div>
                    <span className="text-[10px] text-slate-400 block">Allocated</span>
                    <strong className="font-mono text-slate-700">{alloc}d</strong>
                  </div>
                  <div>
                    <span className="text-[10px] text-slate-400 block text-right">Used</span>
                    <strong className="font-mono text-rose-600">{used}d</strong>
                  </div>
                  <div>
                    <span className="text-[10px] text-slate-400 block text-right">Remaining</span>
                    <strong className="font-mono text-emerald-700">{remaining}d</strong>
                  </div>
                </div>

                {/* Progress bar */}
                <div className="w-full bg-slate-100 h-1.5 rounded-full overflow-hidden">
                  <div 
                    className="bg-indigo-600 h-full rounded-full transition-all"
                    style={{ width: `${Math.min(100, Math.round((used / (alloc || 1)) * 100))}%` }}
                  ></div>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* 3. Leave Requests Table & Filters */}
      <div className="bg-white rounded-2xl border border-slate-200/80 shadow-xs overflow-hidden">
        <div className="p-5 border-b border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-1">
            <h3 className="text-sm font-extrabold text-slate-900 flex items-center gap-2">
              <FileText className="w-4 h-4 text-indigo-600" />
              <span>Leave Application History & Status</span>
            </h3>
            <p className="text-xs text-slate-500">Track current review stages, read admin modification notes, and view attached documentation.</p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleExportCSV}
              disabled={filteredRequests.length === 0}
              className="px-3 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-xs rounded-xl flex items-center gap-1.5 transition cursor-pointer"
            >
              <Download className="w-3.5 h-3.5 text-slate-600" />
              <span>Export CSV</span>
            </button>
            <button
              type="button"
              onClick={() => exportLeaveRegisterPDF(filteredRequests, `${resolvedName.toUpperCase()} - LEAVE APPLICATIONS`)}
              disabled={filteredRequests.length === 0}
              className="px-3 py-1.5 bg-rose-50 hover:bg-rose-100 border border-rose-200 text-rose-700 font-bold text-xs rounded-xl flex items-center gap-1.5 transition cursor-pointer"
            >
              <FileText className="w-3.5 h-3.5 text-rose-600" />
              <span>Download PDF</span>
            </button>
          </div>
        </div>

        {/* Filter Controls */}
        <div className="p-4 bg-slate-50 border-b border-slate-200/60 flex flex-wrap items-center gap-3 text-xs">
          <div className="flex items-center gap-2">
            <span className="text-slate-500 font-bold">Status:</span>
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="bg-white border border-slate-200 rounded-lg px-2.5 py-1 text-slate-700"
            >
              <option value="all">All Statuses ({leaveRequests.length})</option>
              <option value="Pending">Pending Review</option>
              <option value="Approved">Approved</option>
              <option value="Modification Requested">Modification Requested</option>
              <option value="Rejected">Rejected</option>
              <option value="Cancelled">Cancelled</option>
            </select>
          </div>

          <div className="flex items-center gap-2">
            <span className="text-slate-500 font-bold">Type:</span>
            <select
              value={typeFilter}
              onChange={(e) => setTypeFilter(e.target.value)}
              className="bg-white border border-slate-200 rounded-lg px-2.5 py-1 text-slate-700"
            >
              <option value="all">All Leave Types</option>
              {DEFAULT_LEAVE_TYPES.map(t => (
                <option key={t.type} value={t.type}>{t.type}</option>
              ))}
            </select>
          </div>
        </div>

        {/* Requests Table */}
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="bg-slate-100/80 text-slate-600 font-bold border-b border-slate-200 uppercase tracking-wider text-[10px]">
                <th className="py-3 px-4">Leave Type</th>
                <th className="py-3 px-4">Duration & Dates</th>
                <th className="py-3 px-4">Days</th>
                <th className="py-3 px-4">Reason & Details</th>
                <th className="py-3 px-4">Document</th>
                <th className="py-3 px-4">Status & Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 bg-white">
              {filteredRequests.map((req) => (
                <tr key={req.id} className="hover:bg-slate-50/70 transition">
                  <td className="py-3 px-4 font-bold text-slate-900">
                    <span className="block">{req.leaveType}</span>
                    <span className="text-[10px] text-slate-400 font-mono font-normal">
                      Applied: {req.submittedAt ? req.submittedAt.slice(0, 10) : 'N/A'}
                    </span>
                  </td>

                  <td className="py-3 px-4 font-mono">
                    <span className="text-slate-800 font-bold block">{req.startDate}</span>
                    <span className="text-slate-400 text-[10px] block">to {req.endDate}</span>
                  </td>

                  <td className="py-3 px-4 font-mono font-bold text-slate-800">
                    <span className="px-2 py-0.5 bg-slate-100 rounded text-slate-700">
                      {req.numberOfDays} {req.numberOfDays === 1 ? 'day' : 'days'}
                    </span>
                  </td>

                  <td className="py-3 px-4 max-w-xs">
                    <p className="text-slate-700 line-clamp-2 leading-relaxed text-xs">{req.reason}</p>
                    {req.status === 'Modification Requested' && req.adminComments && (
                      <div className="mt-1.5 p-2 bg-amber-50 border border-amber-200 rounded-lg text-amber-900 text-[11px] space-y-0.5">
                        <strong className="font-bold flex items-center gap-1 text-amber-800">
                          <AlertCircle className="w-3.5 h-3.5 text-amber-600" />
                          <span>Admin Feedback / Modification Request:</span>
                        </strong>
                        <p className="italic">{req.adminComments}</p>
                      </div>
                    )}
                    {req.status === 'Rejected' && req.adminComments && (
                      <div className="mt-1.5 p-2 bg-rose-50 border border-rose-200 rounded-lg text-rose-900 text-[11px]">
                        <strong className="font-bold block text-rose-800">Rejection Reason:</strong>
                        <p className="italic">{req.adminComments}</p>
                      </div>
                    )}
                  </td>

                  <td className="py-3 px-4">
                    {req.supportingDocumentUrl ? (
                      <button
                        type="button"
                        onClick={() => setPreviewDocUrl({
                          url: req.supportingDocumentUrl!,
                          name: req.supportingDocumentName || 'Supporting_Document',
                          type: req.supportingDocumentType || 'application/pdf'
                        })}
                        className="inline-flex items-center gap-1 px-2.5 py-1 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200 rounded-lg font-bold text-[11px] cursor-pointer transition"
                      >
                        <Eye className="w-3.5 h-3.5" />
                        <span>View Doc</span>
                      </button>
                    ) : (
                      <span className="text-slate-400 text-[10px]">None</span>
                    )}
                  </td>

                  <td className="py-3 px-4">
                    <div className="space-y-1.5">
                      <div>
                        {req.status === 'Approved' ? (
                          <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-emerald-100 text-emerald-800 font-black text-[10px]">
                            <CheckCircle className="w-3 h-3" />
                            <span>Approved</span>
                          </span>
                        ) : req.status === 'Rejected' ? (
                          <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-rose-100 text-rose-800 font-black text-[10px]">
                            <XCircle className="w-3 h-3" />
                            <span>Rejected</span>
                          </span>
                        ) : req.status === 'Modification Requested' ? (
                          <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-amber-100 text-amber-900 font-black text-[10px]">
                            <AlertCircle className="w-3 h-3" />
                            <span>Modification Requested</span>
                          </span>
                        ) : req.status === 'Cancelled' ? (
                          <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-slate-100 text-slate-600 font-black text-[10px]">
                            <span>Cancelled</span>
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-blue-100 text-blue-800 font-black text-[10px]">
                            <Clock className="w-3 h-3" />
                            <span>Pending Review</span>
                          </span>
                        )}
                      </div>

                      {/* Modification Resubmit Action */}
                      {req.status === 'Modification Requested' && (
                        <button
                          type="button"
                          onClick={() => handleOpenEdit(req)}
                          className="w-full px-2.5 py-1 bg-amber-600 hover:bg-amber-700 text-white rounded-lg font-bold text-[10px] flex items-center justify-center gap-1 transition cursor-pointer shadow-xs"
                        >
                          <Edit3 className="w-3 h-3" />
                          <span>Edit & Resubmit</span>
                        </button>
                      )}

                      {/* Cancel Pending Request */}
                      {req.status === 'Pending' && (
                        <button
                          type="button"
                          onClick={() => handleCancelRequest(req.id)}
                          className="text-slate-400 hover:text-rose-600 text-[10px] font-bold underline block"
                        >
                          Cancel Request
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}

              {filteredRequests.length === 0 && (
                <tr>
                  <td colSpan={6} className="text-center py-12 text-slate-400 font-mono text-xs">
                    {loading ? 'Loading leave applications...' : 'No leave records found.'}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* 4. Apply / Edit Leave Modal */}
      {showApplyModal && (
        <div className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl w-full max-w-lg shadow-2xl border border-slate-200 overflow-hidden text-slate-800 animate-fadeIn">
            <div className="p-5 bg-gradient-to-r from-slate-900 to-indigo-950 text-white flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Calendar className="w-5 h-5 text-indigo-400" />
                <h3 className="font-extrabold text-base">
                  {editingRequest ? 'Edit & Resubmit Leave Request' : 'Apply For Leave'}
                </h3>
              </div>
              <button 
                type="button"
                onClick={() => setShowApplyModal(false)}
                className="text-slate-400 hover:text-white p-1 rounded-lg cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSubmitRequest} className="p-6 space-y-4 text-xs">
              {formError && (
                <div className="p-3 bg-rose-50 border border-rose-200 rounded-xl text-rose-700 font-medium flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0 text-rose-600" />
                  <span>{formError}</span>
                </div>
              )}

              {/* Leave Type */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <label className="font-bold text-slate-700 block">Leave Type *</label>
                  {schoolLeaveConfig?.schoolName && (
                    <span className="text-[10px] text-indigo-600 font-semibold flex items-center gap-1">
                      <Building2 className="w-3 h-3" />
                      <span>{schoolLeaveConfig.schoolName} Policy</span>
                    </span>
                  )}
                </div>
                <select
                  value={selectedType}
                  onChange={(e) => setSelectedType(e.target.value as LeaveType)}
                  className="w-full bg-slate-50 border border-slate-300 rounded-xl px-3 py-2 text-slate-900 font-medium focus:ring-2 focus:ring-indigo-500 focus:outline-none"
                  required
                >
                  {DEFAULT_LEAVE_TYPES.map(t => {
                    const alloc = getAllocatedDaysForType(t.type);
                    return (
                      <option key={t.type} value={t.type}>
                        {t.type} (Allocation: {alloc} {alloc === 1 ? 'day' : 'days'})
                      </option>
                    );
                  })}
                </select>
              </div>

              {/* Date Range */}
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <label className="font-bold text-slate-700 block">Start Date *</label>
                  <input
                    type="date"
                    value={startDate}
                    onChange={(e) => setStartDate(e.target.value)}
                    min={new Date().toISOString().slice(0, 10)}
                    className="w-full bg-slate-50 border border-slate-300 rounded-xl px-3 py-2 text-slate-900 font-medium focus:ring-2 focus:ring-indigo-500 focus:outline-none"
                    required
                  />
                </div>
                <div className="space-y-1.5">
                  <label className="font-bold text-slate-700 block">End Date *</label>
                  <input
                    type="date"
                    value={endDate}
                    onChange={(e) => setEndDate(e.target.value)}
                    min={startDate || new Date().toISOString().slice(0, 10)}
                    className="w-full bg-slate-50 border border-slate-300 rounded-xl px-3 py-2 text-slate-900 font-medium focus:ring-2 focus:ring-indigo-500 focus:outline-none"
                    required
                  />
                </div>
              </div>

              {/* Computed Days Banner */}
              {computedDays > 0 && (
                <div className="p-3 bg-indigo-50 border border-indigo-200 rounded-xl flex items-center justify-between text-indigo-900">
                  <span className="font-bold">Total Duration:</span>
                  <span className="font-black font-mono text-sm">{computedDays} {computedDays === 1 ? 'Calendar Day' : 'Calendar Days'}</span>
                </div>
              )}

              {/* Reason */}
              <div className="space-y-1.5">
                <label className="font-bold text-slate-700 block">Reason for Leave *</label>
                <textarea
                  rows={3}
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  placeholder="Provide a detailed reason for the leave request..."
                  className="w-full bg-slate-50 border border-slate-300 rounded-xl p-3 text-slate-900 font-medium focus:ring-2 focus:ring-indigo-500 focus:outline-none"
                  required
                />
              </div>

              {/* Supporting Document Upload */}
              <div className="space-y-1.5">
                <label className="font-bold text-slate-700 block">
                  Supporting Document (Optional for general leave, recommended for medical/study)
                </label>
                <div className="border-2 border-dashed border-slate-300 hover:border-indigo-400 rounded-xl p-4 text-center bg-slate-50 transition cursor-pointer relative">
                  <input
                    type="file"
                    accept="image/*,application/pdf"
                    onChange={handleFileUpload}
                    className="absolute inset-0 opacity-0 cursor-pointer w-full h-full"
                  />
                  <div className="space-y-1">
                    <Upload className="w-6 h-6 text-slate-400 mx-auto" />
                    <p className="font-bold text-slate-700 text-xs">
                      {docName ? `Selected: ${docName}` : 'Click or drag file to upload (PDF, PNG, JPG up to 5MB)'}
                    </p>
                  </div>
                </div>
                {docBase64 && (
                  <div className="flex items-center justify-between text-[11px] text-emerald-700 bg-emerald-50 px-3 py-1.5 rounded-lg border border-emerald-200">
                    <span>Document attached ({docName})</span>
                    <button 
                      type="button" 
                      onClick={() => { setDocBase64(''); setDocName(''); setDocType(''); }}
                      className="text-rose-600 font-bold hover:underline"
                    >
                      Remove
                    </button>
                  </div>
                )}
              </div>

              <div className="pt-3 flex gap-3">
                <button
                  type="button"
                  onClick={() => setShowApplyModal(false)}
                  className="flex-1 py-2.5 bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold rounded-xl transition cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isSubmitting}
                  className="flex-1 py-2.5 bg-indigo-600 hover:bg-indigo-700 text-white font-bold rounded-xl transition cursor-pointer shadow-md flex items-center justify-center gap-2"
                >
                  {isSubmitting ? (
                    <>
                      <RefreshCw className="w-4 h-4 animate-spin" />
                      <span>Submitting...</span>
                    </>
                  ) : (
                    <span>{editingRequest ? 'Resubmit Request' : 'Submit Application'}</span>
                  )}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* 5. Document Preview Modal */}
      {previewDocUrl && (
        <div className="fixed inset-0 z-50 bg-slate-950/80 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl w-full max-w-2xl max-h-[90vh] flex flex-col shadow-2xl overflow-hidden">
            <div className="p-4 bg-slate-900 text-white flex items-center justify-between">
              <div className="flex items-center gap-2">
                <FileText className="w-5 h-5 text-indigo-400" />
                <span className="font-bold text-sm truncate">{previewDocUrl.name}</span>
              </div>
              <button 
                type="button"
                onClick={() => setPreviewDocUrl(null)}
                className="text-slate-400 hover:text-white p-1 rounded-lg cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="flex-1 overflow-auto p-4 flex items-center justify-center bg-slate-100">
              {previewDocUrl.type.includes('image') || previewDocUrl.url.startsWith('data:image') ? (
                <img 
                  src={previewDocUrl.url} 
                  alt={previewDocUrl.name} 
                  className="max-w-full max-h-[70vh] rounded-lg shadow-md object-contain" 
                  referrerPolicy="no-referrer"
                />
              ) : (
                <iframe 
                  src={previewDocUrl.url} 
                  title={previewDocUrl.name}
                  className="w-full h-[70vh] border-0 rounded-lg bg-white"
                />
              )}
            </div>

            <div className="p-3 bg-slate-50 border-t border-slate-200 flex justify-end gap-2">
              <a
                href={previewDocUrl.url}
                download={previewDocUrl.name}
                className="px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl font-bold text-xs flex items-center gap-1.5 transition"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Download Attachment</span>
              </a>
              <button
                type="button"
                onClick={() => setPreviewDocUrl(null)}
                className="px-4 py-2 bg-slate-200 hover:bg-slate-300 text-slate-800 rounded-xl font-bold text-xs"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

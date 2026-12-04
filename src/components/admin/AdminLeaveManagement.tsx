import React, { useState, useEffect, useMemo } from 'react';
import { 
  CBTUser, 
  StaffMember, 
  StaffLeaveRequest, 
  StaffLeaveBalance,
  SchoolLeaveConfig,
  LeaveType, 
  LeaveStatus,
  StaffNotificationItem
} from '../../types';
import { 
  collection, 
  query, 
  where, 
  onSnapshot, 
  doc, 
  setDoc, 
  updateDoc, 
  getDocs,
  addDoc,
  db
} from '../../firebase';
import { 
  DEFAULT_LEAVE_TYPES, 
  getDefaultLeaveDays,
  initializeStaffLeaveBalances,
  exportLeaveRegisterPDF,
  calculateDaysBetween
} from '../../utils/attendanceLeaveUtils';
import { 
  Calendar, 
  FileText, 
  CheckCircle, 
  XCircle, 
  AlertCircle, 
  Clock, 
  Search, 
  Filter, 
  Eye, 
  Download, 
  User, 
  Building2, 
  RefreshCw, 
  Check, 
  X, 
  Edit3, 
  ChevronRight,
  Shield,
  Layers,
  Save,
  RotateCcw,
  Users,
  Settings,
  Sparkles,
  CheckSquare
} from 'lucide-react';
import * as XLSX from 'xlsx';

interface AdminLeaveManagementProps {
  adminUser: CBTUser;
  staffList: StaffMember[];
  schools?: any[];
}

export const AdminLeaveManagement: React.FC<AdminLeaveManagementProps> = ({
  adminUser,
  staffList = [],
  schools: propSchools
}) => {
  const [leaveRequests, setLeaveRequests] = useState<StaffLeaveRequest[]>([]);
  const [allBalances, setAllBalances] = useState<StaffLeaveBalance[]>([]);
  const [loading, setLoading] = useState<boolean>(true);

  // Schools list state & School Leave Config state
  const [schools, setSchools] = useState<any[]>(propSchools || []);
  const [schoolConfigs, setSchoolConfigs] = useState<Record<string, SchoolLeaveConfig>>({});

  // Active View Tab
  const [activeTab, setActiveTab] = useState<'requests' | 'balances' | 'school_policies'>('requests');

  // School Leave Policy Configuration Editor State
  const [selectedConfigSchoolId, setSelectedConfigSchoolId] = useState<string>('default');
  const [configLeaveDays, setConfigLeaveDays] = useState<Record<string, number>>(() => getDefaultLeaveDays());
  const [configNotes, setConfigNotes] = useState<string>('');
  const [isSavingConfig, setIsSavingConfig] = useState<boolean>(false);
  const [isSyncingStaff, setIsSyncingStaff] = useState<boolean>(false);
  const [configSuccessMessage, setConfigSuccessMessage] = useState<string>('');
  const [configErrorMessage, setConfigErrorMessage] = useState<string>('');

  // Filters
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [deptFilter, setDeptFilter] = useState<string>('all');
  const [typeFilter, setTypeFilter] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState<string>('');

  // Review Modal State
  const [reviewingRequest, setReviewingRequest] = useState<StaffLeaveRequest | null>(null);
  const [reviewAction, setReviewAction] = useState<'approve' | 'reject' | 'modify' | null>(null);
  const [adminComments, setAdminComments] = useState<string>('');
  const [isProcessing, setIsProcessing] = useState<boolean>(false);

  // Document Preview Modal
  const [previewDocUrl, setPreviewDocUrl] = useState<{ url: string; name: string; type: string } | null>(null);

  // Balance Edit Modal
  const [editingBalanceStaff, setEditingBalanceStaff] = useState<StaffMember | null>(null);
  const [editingBalancesMap, setEditingBalancesMap] = useState<Record<string, number>>({});

  const currentYear = new Date().getFullYear();

  // 1. Subscribe to All Leave Requests
  useEffect(() => {
    setLoading(true);
    const unsub = onSnapshot(collection(db, 'leave_requests'), (snap) => {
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

    return () => unsub();
  }, []);

  // 2. Subscribe to All Leave Balances
  useEffect(() => {
    const unsub = onSnapshot(collection(db, 'leave_balances'), (snap) => {
      const list: StaffLeaveBalance[] = [];
      snap.forEach((d) => {
        list.push({ id: d.id, ...d.data() } as StaffLeaveBalance);
      });
      setAllBalances(list);
    });

    return () => unsub();
  }, []);

  // 3. Subscribe to Schools List
  useEffect(() => {
    if (propSchools && propSchools.length > 0) {
      setSchools(propSchools);
      return;
    }
    const unsub = onSnapshot(collection(db, 'schools'), (snap) => {
      const list: any[] = [];
      snap.forEach((d) => {
        list.push({ id: d.id, ...d.data() });
      });
      setSchools(list);
    }, (err) => {
      console.warn('Error loading schools in leave management:', err);
    });

    return () => unsub();
  }, [propSchools]);

  // 4. Subscribe to School Leave Configurations
  useEffect(() => {
    const unsub = onSnapshot(collection(db, 'school_leave_configs'), (snap) => {
      const map: Record<string, SchoolLeaveConfig> = {};
      snap.forEach((d) => {
        map[d.id] = { id: d.id, ...d.data() } as SchoolLeaveConfig;
      });
      setSchoolConfigs(map);
    }, (err) => {
      console.warn('Error loading school leave configs:', err);
    });

    return () => unsub();
  }, []);

  // 5. Sync form state whenever selected school or configs change
  useEffect(() => {
    const current = schoolConfigs[selectedConfigSchoolId];
    if (current && current.leaveDays) {
      setConfigLeaveDays({ ...getDefaultLeaveDays(), ...current.leaveDays });
      setConfigNotes(current.notes || '');
    } else {
      setConfigLeaveDays(getDefaultLeaveDays());
      setConfigNotes('');
    }
    setConfigSuccessMessage('');
    setConfigErrorMessage('');
  }, [selectedConfigSchoolId, schoolConfigs]);

  // Helper: Alter days for a category in the school config form
  const handleConfigDayChange = (type: string, deltaOrVal: number, isDirect = false) => {
    setConfigLeaveDays(prev => {
      const current = prev[type] !== undefined ? prev[type] : 20;
      const nextVal = isDirect ? deltaOrVal : Math.max(0, Math.min(365, current + deltaOrVal));
      return {
        ...prev,
        [type]: Math.max(0, Math.min(365, nextVal))
      };
    });
  };

  // Helper: Reset to system standard defaults
  const handleResetConfigDefaults = () => {
    if (window.confirm('Reset all leave day allocations for this selection to standard system defaults?')) {
      setConfigLeaveDays(getDefaultLeaveDays());
      setConfigSuccessMessage('Reset inputs to standard system defaults. Click "Save Leave Policy" to persist.');
    }
  };

  // Helper: Save configured days for school
  const handleSaveSchoolLeaveConfig = async () => {
    setIsSavingConfig(true);
    setConfigSuccessMessage('');
    setConfigErrorMessage('');

    try {
      const selectedSchool = schools.find(s => s.id === selectedConfigSchoolId);
      const schoolName = selectedConfigSchoolId === 'default' 
        ? 'Default Global Policy (All Schools)' 
        : (selectedSchool?.name || selectedConfigSchoolId);

      const payload: SchoolLeaveConfig = {
        id: selectedConfigSchoolId,
        schoolId: selectedConfigSchoolId,
        schoolName,
        leaveDays: configLeaveDays,
        notes: configNotes.trim(),
        updatedAt: new Date().toISOString(),
        updatedBy: adminUser.uid,
        updatedByName: adminUser.fullName || adminUser.name || adminUser.email || 'Admin'
      };

      await setDoc(doc(db, 'school_leave_configs', selectedConfigSchoolId), payload, { merge: true });
      setConfigSuccessMessage(`Successfully saved leave day allocations for "${schoolName}". New leave applications and balances will adhere to these quotas.`);
    } catch (err: any) {
      console.error('Error saving school leave config:', err);
      setConfigErrorMessage(err.message || 'Failed to save configuration. Please try again.');
    } finally {
      setIsSavingConfig(false);
    }
  };

  // Helper: Synchronize configured days to all current staff in this school
  const handleSyncToExistingStaff = async () => {
    const selectedSchool = schools.find(s => s.id === selectedConfigSchoolId);
    const targetStaff = staffList.filter(s => {
      if (selectedConfigSchoolId === 'default') return true;
      return (s.orgId === selectedConfigSchoolId || s.schoolId === selectedConfigSchoolId);
    });

    if (targetStaff.length === 0) {
      alert('No staff members are currently assigned to this school.');
      return;
    }

    const schoolLabel = selectedConfigSchoolId === 'default' ? 'all registered schools' : (selectedSchool?.name || 'this school');
    if (!window.confirm(`Synchronize these leave day allocations to all ${targetStaff.length} staff member(s) in ${schoolLabel} for year ${currentYear}? Existing approved leave used days will remain intact, and remaining days will be recalibrated.`)) {
      return;
    }

    setIsSyncingStaff(true);
    setConfigSuccessMessage('');
    setConfigErrorMessage('');

    try {
      let updatedCount = 0;
      for (const st of targetStaff) {
        const staffUid = st.uid || st.id;
        const balDocId = `leave_bal_${staffUid}_${currentYear}`;
        const existing = allBalances.find(b => b.id === balDocId);

        const newBalances: Record<string, { allocated: number; used: number; remaining: number }> = {};
        DEFAULT_LEAVE_TYPES.forEach(t => {
          const alloc = configLeaveDays[t.type] !== undefined ? configLeaveDays[t.type] : t.defaultDays;
          const used = existing?.balances[t.type]?.used ?? 0;
          newBalances[t.type] = {
            allocated: alloc,
            used,
            remaining: Math.max(0, alloc - used)
          };
        });

        const balPayload: StaffLeaveBalance = {
          id: balDocId,
          staffId: st.staffId,
          staffUid,
          staffName: st.fullName,
          year: currentYear,
          balances: newBalances,
          schoolId: selectedConfigSchoolId !== 'default' ? selectedConfigSchoolId : undefined,
          updatedAt: new Date().toISOString()
        };

        await setDoc(doc(db, 'leave_balances', balDocId), balPayload, { merge: true });
        updatedCount++;
      }

      setConfigSuccessMessage(`Successfully synchronized updated leave allocations to ${updatedCount} staff member(s) in ${schoolLabel}.`);
    } catch (err: any) {
      console.error('Error syncing staff balances:', err);
      setConfigErrorMessage('Failed to sync staff balances: ' + err.message);
    } finally {
      setIsSyncingStaff(false);
    }
  };

  // Unique Departments
  const departmentsList = useMemo(() => {
    const set = new Set<string>();
    staffList.forEach(s => {
      if (s.departmentName) set.add(s.departmentName);
    });
    return Array.from(set);
  }, [staffList]);

  // Filtered Requests
  const filteredRequests = useMemo(() => {
    return leaveRequests.filter(req => {
      if (statusFilter !== 'all' && req.status !== statusFilter) return false;
      if (deptFilter !== 'all' && req.departmentName !== deptFilter) return false;
      if (typeFilter !== 'all' && req.leaveType !== typeFilter) return false;
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        const matchName = (req.staffName || '').toLowerCase().includes(q);
        const matchId = (req.staffId || '').toLowerCase().includes(q);
        const matchEmail = (req.staffEmail || '').toLowerCase().includes(q);
        if (!matchName && !matchId && !matchEmail) return false;
      }
      return true;
    });
  }, [leaveRequests, statusFilter, deptFilter, typeFilter, searchQuery]);

  // Pending Count
  const pendingCount = useMemo(() => {
    return leaveRequests.filter(r => r.status === 'Pending').length;
  }, [leaveRequests]);

  // Open Review Dialog
  const handleOpenReview = (req: StaffLeaveRequest, action: 'approve' | 'reject' | 'modify') => {
    setReviewingRequest(req);
    setReviewAction(action);
    setAdminComments('');
  };

  // Submit Review Decision
  const handleExecuteReview = async () => {
    if (!reviewingRequest || !reviewAction) return;

    if (reviewAction === 'reject' && !adminComments.trim()) {
      alert('Please provide a mandatory reason for rejecting this leave request.');
      return;
    }
    if (reviewAction === 'modify' && !adminComments.trim()) {
      alert('Please provide detailed modification instructions for the staff member.');
      return;
    }

    setIsProcessing(true);
    try {
      const nowIso = new Date().toISOString();
      const newStatus: LeaveStatus = 
        reviewAction === 'approve' ? 'Approved' :
        reviewAction === 'reject' ? 'Rejected' : 'Modification Requested';

      const updatePayload: Partial<StaffLeaveRequest> = {
        status: newStatus,
        adminComments: adminComments.trim() || undefined,
        reviewedAt: nowIso,
        reviewedBy: adminUser.uid,
        reviewedByName: adminUser.name || adminUser.email || 'Admin'
      };

      await updateDoc(doc(db, 'leave_requests', reviewingRequest.id), updatePayload);

      // If approved, update staff's leave balance document
      if (newStatus === 'Approved') {
        const staffBalDocId = `leave_bal_${reviewingRequest.uid}_${currentYear}`;
        const existingBal = allBalances.find(b => b.id === staffBalDocId);
        const lt = reviewingRequest.leaveType;
        const days = reviewingRequest.numberOfDays || 1;

        if (existingBal && existingBal.balances[lt]) {
          const currentAlloc = existingBal.balances[lt].allocated;
          const currentUsed = (existingBal.balances[lt].used || 0) + days;
          const newRemaining = Math.max(0, currentAlloc - currentUsed);

          const updatedBalances = {
            ...existingBal.balances,
            [lt]: {
              allocated: currentAlloc,
              used: currentUsed,
              remaining: newRemaining
            }
          };

          await updateDoc(doc(db, 'leave_balances', staffBalDocId), {
            balances: updatedBalances,
            updatedAt: nowIso
          }).catch(e => console.warn('Could not update balance doc:', e));
        }
      }

      // Create a notification for the staff member
      const notifPayload: StaffNotificationItem = {
        id: `notif_leave_${reviewingRequest.id}_${Date.now()}`,
        recipientUid: reviewingRequest.uid,
        recipientRole: 'staff',
        recipientEmail: reviewingRequest.staffEmail,
        title: `Leave Application ${newStatus}`,
        message: newStatus === 'Approved'
          ? `Your ${reviewingRequest.leaveType} from ${reviewingRequest.startDate} to ${reviewingRequest.endDate} has been approved.`
          : newStatus === 'Modification Requested'
          ? `Admin requested modifications on your ${reviewingRequest.leaveType} application: "${adminComments.trim()}"`
          : `Your ${reviewingRequest.leaveType} application was rejected: "${adminComments.trim()}"`,
        type: 'leave',
        referenceId: reviewingRequest.id,
        read: false,
        createdAt: nowIso
      };

      await addDoc(collection(db, 'notifications'), notifPayload).catch(e => console.warn('Notification log error:', e));

      setReviewingRequest(null);
      setReviewAction(null);
      setAdminComments('');
    } catch (err: any) {
      console.error('Error executing leave review:', err);
      alert('Failed to update leave request: ' + err.message);
    } finally {
      setIsProcessing(false);
    }
  };

  // Open Balance Allocation Editor
  const handleOpenBalanceEdit = (staff: StaffMember) => {
    setEditingBalanceStaff(staff);
    const existing = allBalances.find(b => b.staffUid === (staff.uid || staff.id));
    const map: Record<string, number> = {};
    DEFAULT_LEAVE_TYPES.forEach(t => {
      map[t.type] = existing?.balances[t.type]?.allocated ?? t.defaultDays;
    });
    setEditingBalancesMap(map);
  };

  // Save Custom Balance Allocations
  const handleSaveBalanceAllocations = async () => {
    if (!editingBalanceStaff) return;
    setIsProcessing(true);

    try {
      const staffUid = editingBalanceStaff.uid || editingBalanceStaff.id;
      const balDocId = `leave_bal_${staffUid}_${currentYear}`;
      const existing = allBalances.find(b => b.id === balDocId);

      const newBalances: Record<string, { allocated: number; used: number; remaining: number }> = {};

      DEFAULT_LEAVE_TYPES.forEach(t => {
        const alloc = editingBalancesMap[t.type] ?? t.defaultDays;
        const used = existing?.balances[t.type]?.used ?? 0;
        newBalances[t.type] = {
          allocated: alloc,
          used,
          remaining: Math.max(0, alloc - used)
        };
      });

      const payload: StaffLeaveBalance = {
        id: balDocId,
        staffId: editingBalanceStaff.staffId,
        staffUid,
        staffName: editingBalanceStaff.fullName,
        year: currentYear,
        balances: newBalances,
        updatedAt: new Date().toISOString()
      };

      await setDoc(doc(db, 'leave_balances', balDocId), payload, { merge: true });
      setEditingBalanceStaff(null);
      alert('Leave balance quotas updated successfully for ' + editingBalanceStaff.fullName);
    } catch (err: any) {
      console.error('Error saving balance quotas:', err);
      alert('Failed to save quota allocations: ' + err.message);
    } finally {
      setIsProcessing(false);
    }
  };

  // Export to CSV
  const handleExportCSV = () => {
    const data = filteredRequests.map(r => ({
      'Leave ID': r.id,
      'Staff Name': r.staffName,
      'Staff ID': r.staffId,
      'Department': r.departmentName,
      'Leave Type': r.leaveType,
      'Start Date': r.startDate,
      'End Date': r.endDate,
      'Days': r.numberOfDays,
      'Status': r.status,
      'Submitted At': r.submittedAt ? r.submittedAt.slice(0, 10) : '',
      'Reviewed By': r.reviewedByName || '',
      'Admin Comments': r.adminComments || ''
    }));

    const ws = XLSX.utils.json_to_sheet(data);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Staff_Leave_Register');
    XLSX.writeFile(wb, `Master_Staff_Leave_Register_${new Date().toISOString().slice(0, 10)}.xlsx`);
  };

  return (
    <div className="space-y-6" id="admin-leave-management">
      {/* 1. Top Header */}
      <div className="bg-white rounded-2xl border border-slate-200/80 p-6 shadow-xs flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <span className="p-2 bg-indigo-50 text-indigo-700 rounded-xl">
              <Calendar className="w-5 h-5" />
            </span>
            <div>
              <h2 className="text-xl font-black text-slate-900 tracking-tight">Staff Leave Administration & Quotas</h2>
              <p className="text-xs text-slate-500">Review staff leave applications, approve or request modifications, and manage annual leave quotas.</p>
            </div>
          </div>
        </div>

        {/* Action buttons */}
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleExportCSV}
            disabled={filteredRequests.length === 0}
            className="px-3.5 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-xs rounded-xl flex items-center gap-1.5 transition cursor-pointer"
          >
            <Download className="w-3.5 h-3.5 text-slate-600" />
            <span>Excel (CSV)</span>
          </button>
          <button
            type="button"
            onClick={() => exportLeaveRegisterPDF(filteredRequests, 'MASTER STAFF LEAVE REGISTER')}
            disabled={filteredRequests.length === 0}
            className="px-3.5 py-2 bg-rose-50 hover:bg-rose-100 border border-rose-200 text-rose-700 font-bold text-xs rounded-xl flex items-center gap-1.5 transition cursor-pointer"
          >
            <FileText className="w-3.5 h-3.5 text-rose-600" />
            <span>Download PDF</span>
          </button>
        </div>
      </div>

      {/* 2. Top Navigation Tabs */}
      <div className="flex flex-wrap items-center gap-2 border-b border-slate-200 pb-2 text-xs">
        <button
          type="button"
          onClick={() => setActiveTab('requests')}
          className={`px-4 py-2 rounded-xl font-bold transition cursor-pointer flex items-center gap-2 ${
            activeTab === 'requests'
              ? 'bg-indigo-600 text-white shadow-xs'
              : 'bg-white text-slate-700 hover:bg-slate-100 border border-slate-200'
          }`}
        >
          <FileText className="w-4 h-4" />
          <span>Leave Applications Queue ({leaveRequests.length})</span>
          {pendingCount > 0 && (
            <span className="px-1.5 py-0.5 bg-amber-400 text-slate-900 rounded-full font-black text-[10px]">
              {pendingCount} Pending
            </span>
          )}
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('balances')}
          className={`px-4 py-2 rounded-xl font-bold transition cursor-pointer flex items-center gap-2 ${
            activeTab === 'balances'
              ? 'bg-indigo-600 text-white shadow-xs'
              : 'bg-white text-slate-700 hover:bg-slate-100 border border-slate-200'
          }`}
        >
          <Layers className="w-4 h-4" />
          <span>Staff Leave Quotas & Balances ({staffList.length} Staff)</span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('school_policies')}
          className={`px-4 py-2 rounded-xl font-bold transition cursor-pointer flex items-center gap-2 ${
            activeTab === 'school_policies'
              ? 'bg-indigo-600 text-white shadow-xs'
              : 'bg-white text-slate-700 hover:bg-slate-100 border border-slate-200'
          }`}
        >
          <Building2 className="w-4 h-4" />
          <span>Configure School Leave Days ({schools.length > 0 ? `${schools.length} Schools` : 'Per-School'})</span>
          {Object.keys(schoolConfigs).length > 0 && (
            <span className="px-1.5 py-0.5 bg-indigo-100 text-indigo-800 rounded-full font-black text-[10px]">
              {Object.keys(schoolConfigs).length} Configured
            </span>
          )}
        </button>
      </div>

      {/* ================= VIEW 1: LEAVE APPLICATIONS QUEUE ================= */}
      {activeTab === 'requests' && (
        <div className="bg-white rounded-2xl border border-slate-200/80 shadow-xs overflow-hidden">
          {/* Filters */}
          <div className="p-4 bg-slate-50 border-b border-slate-200/60 flex flex-wrap items-center justify-between gap-3 text-xs">
            <div className="flex flex-wrap items-center gap-2 flex-1 max-w-md">
              <div className="relative w-full">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-2.5" />
                <input
                  type="text"
                  placeholder="Search staff name, ID or email..."
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  className="w-full pl-9 pr-3 py-1.5 bg-white border border-slate-200 rounded-lg text-slate-800 focus:outline-none focus:ring-1 focus:ring-indigo-500"
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
                className="bg-white border border-slate-200 rounded-lg px-2.5 py-1.5 text-slate-700"
              >
                <option value="all">All Statuses</option>
                <option value="Pending">Pending Review ({pendingCount})</option>
                <option value="Approved">Approved</option>
                <option value="Modification Requested">Modification Requested</option>
                <option value="Rejected">Rejected</option>
                <option value="Cancelled">Cancelled</option>
              </select>

              <select
                value={deptFilter}
                onChange={(e) => setDeptFilter(e.target.value)}
                className="bg-white border border-slate-200 rounded-lg px-2.5 py-1.5 text-slate-700"
              >
                <option value="all">All Departments</option>
                {departmentsList.map(d => (
                  <option key={d} value={d}>{d}</option>
                ))}
              </select>

              <select
                value={typeFilter}
                onChange={(e) => setTypeFilter(e.target.value)}
                className="bg-white border border-slate-200 rounded-lg px-2.5 py-1.5 text-slate-700"
              >
                <option value="all">All Leave Types</option>
                {DEFAULT_LEAVE_TYPES.map(t => (
                  <option key={t.type} value={t.type}>{t.type}</option>
                ))}
              </select>
            </div>
          </div>

          {/* Table */}
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="bg-slate-100/80 text-slate-600 font-bold border-b border-slate-200 uppercase tracking-wider text-[10px]">
                  <th className="py-3 px-4">Staff Member</th>
                  <th className="py-3 px-4">Leave Type</th>
                  <th className="py-3 px-4">Dates & Duration</th>
                  <th className="py-3 px-4">Reason & Justification</th>
                  <th className="py-3 px-4">Document</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-4 text-right">Admin Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 bg-white">
                {filteredRequests.map((req) => (
                  <tr key={req.id} className="hover:bg-slate-50/70 transition">
                    <td className="py-3 px-4">
                      <strong className="text-slate-900 block font-bold">{req.staffName}</strong>
                      <span className="text-[10px] text-slate-400 font-mono">{req.staffId} • {req.departmentName}</span>
                    </td>

                    <td className="py-3 px-4 font-bold text-slate-800">
                      {req.leaveType}
                    </td>

                    <td className="py-3 px-4 font-mono">
                      <span className="text-slate-800 font-bold block">{req.startDate} to {req.endDate}</span>
                      <span className="text-indigo-600 text-[10px] font-bold">{req.numberOfDays} {req.numberOfDays === 1 ? 'day' : 'days'}</span>
                    </td>

                    <td className="py-3 px-4 max-w-xs">
                      <p className="text-slate-700 line-clamp-2 leading-relaxed text-xs">{req.reason}</p>
                      {req.adminComments && (
                        <p className="text-[10px] text-slate-500 italic mt-1">Admin note: "{req.adminComments}"</p>
                      )}
                    </td>

                    <td className="py-3 px-4">
                      {req.supportingDocumentUrl ? (
                        <button
                          type="button"
                          onClick={() => setPreviewDocUrl({
                            url: req.supportingDocumentUrl!,
                            name: req.supportingDocumentName || 'Supporting_Doc',
                            type: req.supportingDocumentType || 'application/pdf'
                          })}
                          className="inline-flex items-center gap-1 px-2.5 py-1 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200 rounded-lg font-bold text-[10px] cursor-pointer"
                        >
                          <Eye className="w-3.5 h-3.5" />
                          <span>View Doc</span>
                        </button>
                      ) : (
                        <span className="text-slate-400 text-[10px]">None</span>
                      )}
                    </td>

                    <td className="py-3 px-4">
                      {req.status === 'Approved' ? (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 font-black text-[10px]">
                          <CheckCircle className="w-3 h-3" />
                          <span>Approved</span>
                        </span>
                      ) : req.status === 'Rejected' ? (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-rose-100 text-rose-800 font-black text-[10px]">
                          <XCircle className="w-3 h-3" />
                          <span>Rejected</span>
                        </span>
                      ) : req.status === 'Modification Requested' ? (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-100 text-amber-900 font-black text-[10px]">
                          <AlertCircle className="w-3 h-3" />
                          <span>Modification Req.</span>
                        </span>
                      ) : req.status === 'Cancelled' ? (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-slate-100 text-slate-600 font-black text-[10px]">
                          <span>Cancelled</span>
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-blue-100 text-blue-800 font-black text-[10px]">
                          <Clock className="w-3 h-3" />
                          <span>Pending Review</span>
                        </span>
                      )}
                    </td>

                    <td className="py-3 px-4 text-right">
                      {req.status === 'Pending' ? (
                        <div className="flex items-center justify-end gap-1.5">
                          <button
                            type="button"
                            onClick={() => handleOpenReview(req, 'approve')}
                            className="px-2.5 py-1 bg-emerald-600 hover:bg-emerald-700 text-white font-bold rounded-lg text-[10px] flex items-center gap-1 cursor-pointer transition shadow-2xs"
                            title="Approve Leave"
                          >
                            <Check className="w-3 h-3" />
                            <span>Approve</span>
                          </button>

                          <button
                            type="button"
                            onClick={() => handleOpenReview(req, 'modify')}
                            className="px-2 py-1 bg-amber-500 hover:bg-amber-600 text-white font-bold rounded-lg text-[10px] flex items-center gap-1 cursor-pointer transition shadow-2xs"
                            title="Request Modification"
                          >
                            <Edit3 className="w-3 h-3" />
                            <span>Modify</span>
                          </button>

                          <button
                            type="button"
                            onClick={() => handleOpenReview(req, 'reject')}
                            className="px-2 py-1 bg-rose-600 hover:bg-rose-700 text-white font-bold rounded-lg text-[10px] flex items-center gap-1 cursor-pointer transition shadow-2xs"
                            title="Reject Leave"
                          >
                            <X className="w-3 h-3" />
                            <span>Reject</span>
                          </button>
                        </div>
                      ) : (
                        <span className="text-[10px] text-slate-400 font-mono">
                          {req.reviewedByName ? `Reviewed by ${req.reviewedByName}` : 'Decided'}
                        </span>
                      )}
                    </td>
                  </tr>
                ))}

                {filteredRequests.length === 0 && (
                  <tr>
                    <td colSpan={7} className="text-center py-12 text-slate-400 font-mono text-xs">
                      {loading ? 'Loading leave applications...' : 'No leave applications match the search/filter criteria.'}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* ================= VIEW 2: STAFF LEAVE QUOTAS & BALANCES ================= */}
      {activeTab === 'balances' && (
        <div className="bg-white rounded-2xl border border-slate-200/80 shadow-xs overflow-hidden space-y-4">
          <div className="p-4 bg-slate-50 border-b border-slate-200/60 flex flex-wrap items-center justify-between gap-3 text-xs">
            <div>
              <h4 className="font-bold text-slate-800">Staff Leave Balance Inspector & Quota Manager ({currentYear})</h4>
              <p className="text-[11px] text-slate-500">
                View each staff member's allocated, approved used, and remaining leave days per category. Admin can customize quotas individually.
              </p>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="bg-slate-100/80 text-slate-600 font-bold border-b border-slate-200 uppercase tracking-wider text-[10px]">
                  <th className="py-3 px-4">Staff Member</th>
                  <th className="py-3 px-4">Staff ID</th>
                  <th className="py-3 px-4">Department</th>
                  <th className="py-3 px-4">Annual Leave (Alloc / Rem)</th>
                  <th className="py-3 px-4">Sick Leave</th>
                  <th className="py-3 px-4">Casual Leave</th>
                  <th className="py-3 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 bg-white">
                {staffList.map((st) => {
                  const bal = allBalances.find(b => b.staffUid === (st.uid || st.id));
                  const annualAlloc = bal?.balances['Annual Leave']?.allocated ?? 20;
                  const annualRem = bal?.balances['Annual Leave']?.remaining ?? annualAlloc;

                  const sickAlloc = bal?.balances['Sick Leave']?.allocated ?? 12;
                  const sickRem = bal?.balances['Sick Leave']?.remaining ?? sickAlloc;

                  const casualAlloc = bal?.balances['Casual Leave']?.allocated ?? 7;
                  const casualRem = bal?.balances['Casual Leave']?.remaining ?? casualAlloc;

                  return (
                    <tr key={st.id} className="hover:bg-slate-50/70 transition">
                      <td className="py-3 px-4">
                        <strong className="text-slate-900 block font-bold">{st.fullName}</strong>
                        <span className="text-[10px] text-slate-400 font-mono">{st.email}</span>
                      </td>

                      <td className="py-3 px-4 font-mono font-bold text-slate-700">
                        {st.staffId}
                      </td>

                      <td className="py-3 px-4 text-slate-600">
                        {st.departmentName || 'General Staff'}
                      </td>

                      <td className="py-3 px-4 font-mono text-[11px]">
                        <span className="text-emerald-700 font-bold">{annualRem} remaining</span>
                        <span className="text-slate-400 text-[10px] block">of {annualAlloc}d allocated</span>
                      </td>

                      <td className="py-3 px-4 font-mono text-[11px]">
                        <span className="text-emerald-700 font-bold">{sickRem} remaining</span>
                        <span className="text-slate-400 text-[10px] block">of {sickAlloc}d allocated</span>
                      </td>

                      <td className="py-3 px-4 font-mono text-[11px]">
                        <span className="text-emerald-700 font-bold">{casualRem} remaining</span>
                        <span className="text-slate-400 text-[10px] block">of {casualAlloc}d allocated</span>
                      </td>

                      <td className="py-3 px-4 text-right">
                        <button
                          type="button"
                          onClick={() => handleOpenBalanceEdit(st)}
                          className="px-3 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-lg font-bold text-[11px] cursor-pointer inline-flex items-center gap-1"
                        >
                          <Edit3 className="w-3 h-3 text-slate-600" />
                          <span>Edit Quotas</span>
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* ================= VIEW 3: CONFIGURE SCHOOL LEAVE POLICIES ================= */}
      {activeTab === 'school_policies' && (
        <div className="space-y-6" id="school-leave-policies-view">
          {/* Top Panel: School Selector and Summary */}
          <div className="bg-white rounded-2xl border border-slate-200/80 p-5 shadow-xs space-y-4">
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
              <div>
                <div className="flex items-center gap-2">
                  <span className="p-1.5 bg-indigo-50 text-indigo-700 rounded-lg">
                    <Building2 className="w-5 h-5" />
                  </span>
                  <h3 className="font-extrabold text-base text-slate-900">Configure Leave Day Allocations per School</h3>
                </div>
                <p className="text-xs text-slate-500 mt-1">
                  Select a specific school below to configure the exact number of days granted for Annual Leave, Sick Leave, Maternity Leave, and other categories.
                </p>
              </div>

              {/* School Selector Dropdown */}
              <div className="flex items-center gap-2">
                <label className="text-xs font-bold text-slate-700 whitespace-nowrap">Target School:</label>
                <select
                  value={selectedConfigSchoolId}
                  onChange={(e) => setSelectedConfigSchoolId(e.target.value)}
                  className="bg-slate-50 border border-slate-300 rounded-xl px-3 py-2 text-xs font-bold text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500 min-w-[240px]"
                >
                  <option value="default">🌐 Default Global Policy (All Schools)</option>
                  {schools.map(s => (
                    <option key={s.id} value={s.id}>
                      🏫 {s.name || s.schoolName || s.id} {s.code ? `(${s.code})` : ''}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {/* School Profile Ribbon */}
            <div className="p-4 bg-slate-50 border border-slate-200/80 rounded-xl flex flex-wrap items-center justify-between gap-3 text-xs">
              <div className="flex items-center gap-3">
                <div className="w-9 h-9 rounded-xl bg-indigo-600 text-white flex items-center justify-center font-bold">
                  {selectedConfigSchoolId === 'default' ? '🌐' : '🏫'}
                </div>
                <div>
                  <strong className="text-slate-900 text-sm block font-extrabold">
                    {selectedConfigSchoolId === 'default' 
                      ? 'Default Global Policy (Fallback for All Schools)' 
                      : (schools.find(s => s.id === selectedConfigSchoolId)?.name || selectedConfigSchoolId)}
                  </strong>
                  <span className="text-slate-500 text-[11px]">
                    {selectedConfigSchoolId === 'default' 
                      ? 'Applies to any staff member whose school has not defined a custom policy.' 
                      : `School ID: ${selectedConfigSchoolId} • ${staffList.filter(s => s.orgId === selectedConfigSchoolId || s.schoolId === selectedConfigSchoolId).length} Staff Members registered in this school`}
                  </span>
                </div>
              </div>

              <div className="flex items-center gap-2">
                {schoolConfigs[selectedConfigSchoolId] ? (
                  <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-emerald-100 text-emerald-800 font-bold text-[11px]">
                    <CheckCircle className="w-3.5 h-3.5" />
                    <span>Custom School Policy Saved</span>
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-slate-200 text-slate-700 font-bold text-[11px]">
                    <Sparkles className="w-3.5 h-3.5 text-indigo-600" />
                    <span>Using Standard Defaults</span>
                  </span>
                )}
              </div>
            </div>

            {/* Notifications / Alerts */}
            {configSuccessMessage && (
              <div className="p-3.5 bg-emerald-50 border border-emerald-200 text-emerald-800 rounded-xl text-xs font-semibold flex items-center gap-2 animate-fadeIn">
                <CheckCircle className="w-4 h-4 text-emerald-600 shrink-0" />
                <span>{configSuccessMessage}</span>
              </div>
            )}

            {configErrorMessage && (
              <div className="p-3.5 bg-rose-50 border border-rose-200 text-rose-800 rounded-xl text-xs font-semibold flex items-center gap-2 animate-fadeIn">
                <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
                <span>{configErrorMessage}</span>
              </div>
            )}
          </div>

          {/* Grid of Leave Types and Stepper Controls */}
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
            {DEFAULT_LEAVE_TYPES.map((lt) => {
              const currentDays = configLeaveDays[lt.type] !== undefined ? configLeaveDays[lt.type] : lt.defaultDays;
              const diff = currentDays - lt.defaultDays;

              return (
                <div 
                  key={lt.type}
                  className="bg-white rounded-2xl border border-slate-200/80 p-5 shadow-2xs hover:border-indigo-300 transition space-y-3 flex flex-col justify-between"
                >
                  <div className="space-y-1">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-black text-slate-900 tracking-tight">{lt.type}</span>
                      <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
                        diff > 0 ? 'bg-emerald-100 text-emerald-800' :
                        diff < 0 ? 'bg-amber-100 text-amber-900' : 'bg-slate-100 text-slate-600'
                      }`}>
                        {diff > 0 ? `+${diff}d vs default` : diff < 0 ? `${diff}d vs default` : 'Matches default'}
                      </span>
                    </div>
                    <p className="text-[11px] text-slate-500 leading-relaxed">
                      {lt.description}
                    </p>
                    <div className="text-[10px] text-slate-400 font-mono pt-1">
                      Standard Default: {lt.defaultDays} days
                    </div>
                  </div>

                  {/* Day Adjustment Stepper */}
                  <div className="pt-2 border-t border-slate-100">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] font-bold text-slate-700">Days Granted:</span>
                      
                      <div className="flex items-center bg-slate-100 rounded-xl p-1 border border-slate-200">
                        <button
                          type="button"
                          onClick={() => handleConfigDayChange(lt.type, -1)}
                          disabled={currentDays <= 0}
                          className="w-7 h-7 rounded-lg bg-white hover:bg-slate-200 text-slate-700 font-bold flex items-center justify-center cursor-pointer transition shadow-2xs disabled:opacity-40"
                          title="Decrease by 1 day"
                        >
                          -
                        </button>

                        <input
                          type="number"
                          min={0}
                          max={365}
                          value={currentDays}
                          onChange={(e) => handleConfigDayChange(lt.type, parseInt(e.target.value) || 0, true)}
                          className="w-14 text-center font-mono font-black text-xs text-slate-900 bg-transparent focus:outline-none"
                        />

                        <button
                          type="button"
                          onClick={() => handleConfigDayChange(lt.type, 1)}
                          disabled={currentDays >= 365}
                          className="w-7 h-7 rounded-lg bg-white hover:bg-slate-200 text-slate-700 font-bold flex items-center justify-center cursor-pointer transition shadow-2xs disabled:opacity-40"
                          title="Increase by 1 day"
                        >
                          +
                        </button>
                      </div>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Policy Notes / Guidelines and Bottom Actions */}
          <div className="bg-white rounded-2xl border border-slate-200/80 p-5 shadow-xs space-y-4">
            <div className="space-y-1.5">
              <label className="text-xs font-bold text-slate-700 block">
                Administrative Directives / Policy Guidelines for this School (Optional)
              </label>
              <textarea
                rows={2}
                value={configNotes}
                onChange={(e) => setConfigNotes(e.target.value)}
                placeholder="e.g. Academic faculty members are granted 30 annual leave days, subject to principal approval during term breaks..."
                className="w-full bg-slate-50 border border-slate-200 rounded-xl p-3 text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />
            </div>

            {/* Bottom Actions Bar */}
            <div className="flex flex-col sm:flex-row items-center justify-between gap-3 pt-3 border-t border-slate-100">
              <div className="text-[11px] text-slate-400 font-mono">
                {schoolConfigs[selectedConfigSchoolId]?.updatedAt ? (
                  <span>
                    Last updated: {new Date(schoolConfigs[selectedConfigSchoolId].updatedAt).toLocaleString()} by {schoolConfigs[selectedConfigSchoolId].updatedByName || 'Admin'}
                  </span>
                ) : (
                  <span>No saved custom configuration for this school yet.</span>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={handleResetConfigDefaults}
                  className="px-3 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-xs rounded-xl flex items-center gap-1.5 transition cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5 text-slate-500" />
                  <span>Reset to Defaults</span>
                </button>

                <button
                  type="button"
                  onClick={handleSyncToExistingStaff}
                  disabled={isSyncingStaff || staffList.length === 0}
                  className="px-3.5 py-2 bg-amber-50 hover:bg-amber-100 border border-amber-200 text-amber-900 font-bold text-xs rounded-xl flex items-center gap-1.5 transition cursor-pointer disabled:opacity-50"
                  title="Synchronize these allocations to existing staff balances"
                >
                  <Users className="w-3.5 h-3.5 text-amber-700" />
                  <span>{isSyncingStaff ? 'Syncing...' : 'Sync to Staff Balances'}</span>
                </button>

                <button
                  type="button"
                  onClick={handleSaveSchoolLeaveConfig}
                  disabled={isSavingConfig}
                  className="px-5 py-2 bg-indigo-600 hover:bg-indigo-700 text-white font-black text-xs rounded-xl flex items-center gap-2 shadow-sm transition cursor-pointer disabled:opacity-50"
                >
                  <Save className="w-4 h-4" />
                  <span>{isSavingConfig ? 'Saving...' : 'Save School Leave Policy'}</span>
                </button>
              </div>
            </div>
          </div>

          {/* Quick Staff Table for Selected School */}
          <div className="bg-white rounded-2xl border border-slate-200/80 shadow-xs overflow-hidden">
            <div className="p-4 bg-slate-50 border-b border-slate-200/60 flex items-center justify-between text-xs">
              <div>
                <h4 className="font-bold text-slate-800">
                  Staff Members Linked to this School ({
                    staffList.filter(s => selectedConfigSchoolId === 'default' || s.orgId === selectedConfigSchoolId || s.schoolId === selectedConfigSchoolId).length
                  })
                </h4>
                <p className="text-[11px] text-slate-500">
                  Staff registered in this school will automatically receive these configured days when applying or checking balances.
                </p>
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="bg-slate-100/80 text-slate-600 font-bold border-b border-slate-200 uppercase tracking-wider text-[10px]">
                    <th className="py-2.5 px-4">Staff Member</th>
                    <th className="py-2.5 px-4">Staff ID</th>
                    <th className="py-2.5 px-4">Department</th>
                    <th className="py-2.5 px-4">School</th>
                    <th className="py-2.5 px-4">Annual Leave (Allocated)</th>
                    <th className="py-2.5 px-4">Sick Leave</th>
                    <th className="py-2.5 px-4">Casual Leave</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {staffList
                    .filter(s => selectedConfigSchoolId === 'default' || s.orgId === selectedConfigSchoolId || s.schoolId === selectedConfigSchoolId)
                    .map(st => {
                      const bal = allBalances.find(b => b.staffUid === (st.uid || st.id));
                      const annual = bal?.balances['Annual Leave']?.allocated ?? configLeaveDays['Annual Leave'] ?? 20;
                      const sick = bal?.balances['Sick Leave']?.allocated ?? configLeaveDays['Sick Leave'] ?? 12;
                      const casual = bal?.balances['Casual Leave']?.allocated ?? configLeaveDays['Casual Leave'] ?? 7;

                      return (
                        <tr key={st.id} className="hover:bg-slate-50/70 transition">
                          <td className="py-2.5 px-4">
                            <strong className="text-slate-900 block font-bold">{st.fullName}</strong>
                            <span className="text-[10px] text-slate-400 font-mono">{st.email}</span>
                          </td>
                          <td className="py-2.5 px-4 font-mono text-slate-700">{st.staffId}</td>
                          <td className="py-2.5 px-4 text-slate-600">{st.departmentName || 'General Staff'}</td>
                          <td className="py-2.5 px-4 text-slate-600">{st.orgName || (schools.find(s => s.id === (st.orgId || st.schoolId))?.name) || 'Default'}</td>
                          <td className="py-2.5 px-4 font-mono font-bold text-slate-800">{annual} days</td>
                          <td className="py-2.5 px-4 font-mono font-bold text-slate-800">{sick} days</td>
                          <td className="py-2.5 px-4 font-mono font-bold text-slate-800">{casual} days</td>
                        </tr>
                      );
                    })}

                  {staffList.filter(s => selectedConfigSchoolId === 'default' || s.orgId === selectedConfigSchoolId || s.schoolId === selectedConfigSchoolId).length === 0 && (
                    <tr>
                      <td colSpan={7} className="text-center py-8 text-slate-400 font-mono text-xs">
                        No staff members are currently registered under this school.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* 3. Review Decision Dialog Modal */}
      {reviewingRequest && reviewAction && (
        <div className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl w-full max-w-md shadow-2xl border border-slate-200 overflow-hidden text-slate-800 animate-fadeIn">
            <div className={`p-4 text-white flex items-center justify-between ${
              reviewAction === 'approve' ? 'bg-emerald-900' :
              reviewAction === 'reject' ? 'bg-rose-900' : 'bg-amber-900'
            }`}>
              <div className="flex items-center gap-2">
                <Shield className="w-5 h-5" />
                <h3 className="font-extrabold text-sm uppercase">
                  {reviewAction === 'approve' ? 'Approve Leave Request' :
                   reviewAction === 'reject' ? 'Reject Leave Request' : 'Request Leave Modification'}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => { setReviewingRequest(null); setReviewAction(null); }}
                className="text-white/70 hover:text-white p-1 rounded-lg cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-6 space-y-4 text-xs">
              <div className="bg-slate-50 border border-slate-200 rounded-xl p-3.5 space-y-1">
                <strong className="text-slate-900 text-sm block">{reviewingRequest.staffName}</strong>
                <p className="text-slate-500 font-mono text-[11px]">
                  {reviewingRequest.leaveType} • {reviewingRequest.startDate} to {reviewingRequest.endDate} ({reviewingRequest.numberOfDays} days)
                </p>
                <p className="text-slate-700 text-xs italic mt-1">"{reviewingRequest.reason}"</p>
              </div>

              <div className="space-y-1.5">
                <label className="font-bold text-slate-700 block">
                  {reviewAction === 'approve' ? 'Optional Approval Remarks / Instructions' :
                   reviewAction === 'reject' ? 'Mandatory Rejection Reason *' :
                   'Mandatory Modification Instructions for Staff *'}
                </label>
                <textarea
                  rows={3}
                  value={adminComments}
                  onChange={(e) => setAdminComments(e.target.value)}
                  placeholder={
                    reviewAction === 'approve'
                      ? 'e.g. Approved. Please hand over duties to Mrs. Smith.'
                      : reviewAction === 'modify'
                      ? 'e.g. Please adjust start date by 2 days or attach official medical certificate from university teaching hospital.'
                      : 'e.g. Critical examination period; unable to approve leave during this week.'
                  }
                  className="w-full bg-slate-50 border border-slate-300 rounded-xl p-3 text-slate-900 font-medium focus:ring-2 focus:ring-indigo-500 focus:outline-none"
                  required={reviewAction !== 'approve'}
                />
              </div>

              <div className="pt-2 flex gap-3">
                <button
                  type="button"
                  onClick={() => { setReviewingRequest(null); setReviewAction(null); }}
                  className="flex-1 py-2.5 bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold rounded-xl"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={handleExecuteReview}
                  disabled={isProcessing}
                  className={`flex-1 py-2.5 text-white font-bold rounded-xl flex items-center justify-center gap-2 shadow-md cursor-pointer ${
                    reviewAction === 'approve' ? 'bg-emerald-600 hover:bg-emerald-700' :
                    reviewAction === 'reject' ? 'bg-rose-600 hover:bg-rose-700' : 'bg-amber-600 hover:bg-amber-700'
                  }`}
                >
                  {isProcessing ? (
                    <>
                      <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                      <span>Processing...</span>
                    </>
                  ) : (
                    <span>Confirm Decision</span>
                  )}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* 4. Edit Quota Allocations Modal */}
      {editingBalanceStaff && (
        <div className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl w-full max-w-lg shadow-2xl border border-slate-200 overflow-hidden text-slate-800 animate-fadeIn">
            <div className="p-4 bg-slate-900 text-white flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Layers className="w-5 h-5 text-indigo-400" />
                <h3 className="font-extrabold text-sm">
                  Customize Leave Quotas: {editingBalanceStaff.fullName}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setEditingBalanceStaff(null)}
                className="text-slate-400 hover:text-white p-1 rounded-lg cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-6 space-y-4 text-xs max-h-[70vh] overflow-y-auto">
              <p className="text-slate-500 text-[11px]">
                Adjust the annual allocated days for this specific staff member. These allocations dictate remaining leave balances for the year {currentYear}.
              </p>

              <div className="space-y-3">
                {DEFAULT_LEAVE_TYPES.map(lt => (
                  <div key={lt.type} className="flex items-center justify-between p-2.5 bg-slate-50 border border-slate-200 rounded-xl">
                    <span className="font-bold text-slate-800">{lt.type}</span>
                    <div className="flex items-center gap-2">
                      <input
                        type="number"
                        min="0"
                        max="365"
                        value={editingBalancesMap[lt.type] ?? lt.defaultDays}
                        onChange={(e) => {
                          const val = parseInt(e.target.value, 10) || 0;
                          setEditingBalancesMap(prev => ({ ...prev, [lt.type]: val }));
                        }}
                        className="w-20 bg-white border border-slate-300 rounded-lg px-2.5 py-1 text-right font-mono font-bold text-slate-900"
                      />
                      <span className="text-slate-500 text-[10px]">days</span>
                    </div>
                  </div>
                ))}
              </div>

              <div className="pt-3 flex gap-3">
                <button
                  type="button"
                  onClick={() => setEditingBalanceStaff(null)}
                  className="flex-1 py-2.5 bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold rounded-xl"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={handleSaveBalanceAllocations}
                  disabled={isProcessing}
                  className="flex-1 py-2.5 bg-indigo-600 hover:bg-indigo-700 text-white font-bold rounded-xl flex items-center justify-center gap-2 shadow-md cursor-pointer"
                >
                  {isProcessing ? (
                    <>
                      <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                      <span>Saving...</span>
                    </>
                  ) : (
                    <span>Save Quotas</span>
                  )}
                </button>
              </div>
            </div>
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

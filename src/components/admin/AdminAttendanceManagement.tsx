import React, { useState, useEffect, useMemo } from 'react';
import { 
  CBTUser, 
  StaffMember, 
  AttendanceRecord, 
  AttendanceLocationConfig, 
  AttendanceLocationAlert,
  StaffLeaveRequest,
  AttendanceAuditLog,
  AttendanceVerificationStatus,
  AttendancePresenceStatus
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
  getDocs,
  addDoc,
  db
} from '../../firebase';
import { 
  calculateHaversineDistance, 
  formatDistance, 
  geocodeAddress, 
  DEFAULT_ATTENDANCE_CONFIG,
  formatTimeAMPM,
  exportAttendanceRegisterPDF,
  getApprovedLeaveForDate
} from '../../utils/attendanceLeaveUtils';
import { 
  MapPin, 
  Clock, 
  ShieldCheck, 
  AlertTriangle, 
  Users, 
  UserCheck, 
  UserX, 
  Search, 
  Filter, 
  Download, 
  FileText, 
  CheckCircle2, 
  XCircle, 
  Eye, 
  Edit3, 
  RefreshCw, 
  Building2, 
  Settings, 
  Bell, 
  AlertCircle,
  Calendar,
  X,
  Compass,
  Check,
  ChevronDown,
  Navigation
} from 'lucide-react';
import * as XLSX from 'xlsx';

interface AdminAttendanceManagementProps {
  adminUser: CBTUser;
  staffList: StaffMember[];
}

export const AdminAttendanceManagement: React.FC<AdminAttendanceManagementProps> = ({
  adminUser,
  staffList = []
}) => {
  const [config, setConfig] = useState<AttendanceLocationConfig>(DEFAULT_ATTENDANCE_CONFIG);
  const [isSavingConfig, setIsSavingConfig] = useState<boolean>(false);
  const [isGeocoding, setIsGeocoding] = useState<boolean>(false);
  const [isCalibratingGps, setIsCalibratingGps] = useState<boolean>(false);
  const [configSuccessMsg, setConfigSuccessMsg] = useState<string>('');
  const [configErrorMsg, setConfigErrorMsg] = useState<string>('');

  // Active Tab inside Admin Attendance Desk
  const [activeSubTab, setActiveSubTab] = useState<'daily_register' | 'absence_tracker' | 'location_alerts' | 'location_settings'>('daily_register');

  // Realtime Data
  const [allAttendance, setAllAttendance] = useState<AttendanceRecord[]>([]);
  const [alerts, setAlerts] = useState<AttendanceLocationAlert[]>([]);
  const [approvedLeaves, setApprovedLeaves] = useState<StaffLeaveRequest[]>([]);
  const [loading, setLoading] = useState<boolean>(true);

  // Filter States
  const [selectedDate, setSelectedDate] = useState<string>(new Date().toISOString().split('T')[0]);
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [deptFilter, setDeptFilter] = useState<string>('all');
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [locFilter, setLocFilter] = useState<string>('all');

  // Inspector & Correction Modals
  const [selectedRecord, setSelectedRecord] = useState<AttendanceRecord | null>(null);
  const [correctingRecord, setCorrectingRecord] = useState<AttendanceRecord | null>(null);
  const [correctionStatus, setCorrectionStatus] = useState<AttendancePresenceStatus>('present');
  const [correctionNotes, setCorrectionNotes] = useState<string>('');
  const [isSavingCorrection, setIsSavingCorrection] = useState<boolean>(false);

  // 1. Subscribe to Location & Time Configuration
  useEffect(() => {
    // Initial read from local cache if present
    try {
      const cached = localStorage.getItem('cbt_attendance_config');
      if (cached) {
        setConfig(JSON.parse(cached));
      }
    } catch {
      // ignore
    }

    const unsub = onSnapshot(doc(db, 'attendance_config', 'default'), (snap) => {
      if (snap.exists()) {
        const data = { id: snap.id, ...snap.data() } as AttendanceLocationConfig;
        setConfig(data);
        try {
          localStorage.setItem('cbt_attendance_config', JSON.stringify(data));
        } catch {
          // ignore
        }
      }
    }, (err) => {
      console.warn('attendance_config subscription error:', err);
    });
    return () => unsub();
  }, []);

  // 2. Subscribe to Attendance Records for Selected Date
  useEffect(() => {
    setLoading(true);
    const q1 = query(
      collection(db, 'attendance'),
      where('date', '==', selectedDate)
    );

    const unsub = onSnapshot(q1, (snap) => {
      const list: AttendanceRecord[] = [];
      snap.forEach((d) => {
        list.push({ id: d.id, ...d.data() } as AttendanceRecord);
      });
      setAllAttendance(list);
      setLoading(false);
    }, (err) => {
      console.error('Error listening to attendance:', err);
      setLoading(false);
    });

    return () => unsub();
  }, [selectedDate]);

  // 3. Subscribe to Location Violation Alerts
  useEffect(() => {
    const unsub = onSnapshot(collection(db, 'attendance_alerts'), (snap) => {
      const list: AttendanceLocationAlert[] = [];
      snap.forEach((d) => {
        list.push({ id: d.id, ...d.data() } as AttendanceLocationAlert);
      });
      list.sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
      setAlerts(list);
    });

    return () => unsub();
  }, []);

  // 4. Subscribe to Approved Leaves
  useEffect(() => {
    const qLeave = query(
      collection(db, 'leave_requests'),
      where('status', '==', 'Approved')
    );
    const unsub = onSnapshot(qLeave, (snap) => {
      const list: StaffLeaveRequest[] = [];
      snap.forEach((d) => {
        list.push({ id: d.id, ...d.data() } as StaffLeaveRequest);
      });
      setApprovedLeaves(list);
    });
    return () => unsub();
  }, []);

  // Geocode School Address or Coords
  const handleGeocode = async () => {
    if (!config.schoolAddress || !config.schoolAddress.trim()) {
      setConfigErrorMsg('Please enter a location name, address, or coordinates (e.g., 6.5244, 3.3711).');
      return;
    }
    setIsGeocoding(true);
    setConfigErrorMsg('');
    setConfigSuccessMsg('');

    try {
      const res = await geocodeAddress(config.schoolAddress);
      if (res) {
        setConfig(prev => ({
          ...prev,
          latitude: res.latitude,
          longitude: res.longitude,
          schoolAddress: res.displayName || prev.schoolAddress
        }));
        setConfigSuccessMsg(`Location identified successfully! Coordinates set to: Latitude ${res.latitude.toFixed(5)}, Longitude ${res.longitude.toFixed(5)}`);
      } else {
        setConfigErrorMsg('Could not auto-locate this address. You can paste coordinates directly (e.g., 6.5244, 3.3711) or click "Calibrate Using Current On-Site Device GPS".');
      }
    } catch (e: any) {
      setConfigErrorMsg('Geocoding service encountered an issue. Please enter coordinates manually or use device GPS.');
    } finally {
      setIsGeocoding(false);
    }
  };

  // Calibrate Current Device GPS for School
  const handleCalibrateCurrentGps = () => {
    if (!navigator.geolocation) {
      setConfigErrorMsg('Geolocation is not supported by your browser.');
      return;
    }
    setIsCalibratingGps(true);
    setConfigErrorMsg('');
    setConfigSuccessMsg('');

    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const lat = pos.coords.latitude;
        const lon = pos.coords.longitude;
        setConfig(prev => ({
          ...prev,
          latitude: lat,
          longitude: lon
        }));
        setConfigSuccessMsg(`On-site GPS calibrated! Accurate to ±${Math.round(pos.coords.accuracy)}m. (${lat.toFixed(5)}, ${lon.toFixed(5)})`);
        setIsCalibratingGps(false);
      },
      (err) => {
        setConfigErrorMsg(`Failed to get device GPS: ${err.message}. Please check browser location permissions.`);
        setIsCalibratingGps(false);
      },
      { enableHighAccuracy: true, timeout: 10000 }
    );
  };

  // Save Attendance Configuration
  const handleSaveConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsSavingConfig(true);
    setConfigErrorMsg('');
    setConfigSuccessMsg('');

    try {
      const latNum = Number(config.latitude);
      const lonNum = Number(config.longitude);
      const radiusNum = Number(config.allowedRadiusMeters);

      const safeLat = !isNaN(latNum) ? latNum : DEFAULT_ATTENDANCE_CONFIG.latitude;
      const safeLon = !isNaN(lonNum) ? lonNum : DEFAULT_ATTENDANCE_CONFIG.longitude;
      const safeRadius = !isNaN(radiusNum) && radiusNum > 0 ? radiusNum : 150;

      const payload: AttendanceLocationConfig = {
        ...config,
        latitude: safeLat,
        longitude: safeLon,
        allowedRadiusMeters: safeRadius,
        schoolAddress: config.schoolAddress?.trim() || DEFAULT_ATTENDANCE_CONFIG.schoolAddress,
        mode: config.mode || 'restricted',
        expectedStartTime: config.expectedStartTime || '08:00',
        expectedEndTime: config.expectedEndTime || '16:00',
        gracePeriodMinutes: Number(config.gracePeriodMinutes) || 0,
        updatedAt: new Date().toISOString(),
        updatedBy: adminUser.uid,
        updatedByName: adminUser.name || 'Admin'
      };

      // Save locally first for instant offline/online access
      try {
        localStorage.setItem('cbt_attendance_config', JSON.stringify(payload));
      } catch {
        // ignore
      }
      setConfig(payload);

      await setDoc(doc(db, 'attendance_config', 'default'), payload, { merge: true });
      setConfigSuccessMsg(`Attendance Location & Geofence saved successfully! Staff clocking in further than ${safeRadius}m will be flagged as location violations.`);
    } catch (err: any) {
      console.error('Error saving attendance config:', err);
      setConfigErrorMsg('Failed to save configuration: ' + (err.message || err));
    } finally {
      setIsSavingConfig(false);
    }
  };

  // Unique Departments for filter
  const departmentsList = useMemo(() => {
    const set = new Set<string>();
    staffList.forEach(s => {
      if (s.departmentName) set.add(s.departmentName);
    });
    return Array.from(set);
  }, [staffList]);

  // Combined staff attendance map for selected date
  const staffAttendanceMap = useMemo(() => {
    const map = new Map<string, AttendanceRecord>();
    allAttendance.forEach(rec => {
      if (rec.studentId) map.set(rec.studentId, rec);
      if (rec.staffId) map.set(rec.staffId, rec);
    });
    return map;
  }, [allAttendance]);

  // Real-Time Statistics
  const stats = useMemo(() => {
    const totalStaff = staffList.length;
    let presentCount = 0;
    let lateCount = 0;
    let earlyCount = 0;
    let currentlyClockedInCount = 0;
    let locationViolationCount = 0;
    let onLeaveCount = 0;

    // Check all staff against attendance and approved leaves
    staffList.forEach(st => {
      const rec = staffAttendanceMap.get(st.uid || '') || staffAttendanceMap.get(st.id) || staffAttendanceMap.get(st.staffId);
      const leave = getApprovedLeaveForDate(st.uid || st.id, selectedDate, approvedLeaves) ||
                    getApprovedLeaveForDate(st.staffId, selectedDate, approvedLeaves);

      if (leave) {
        onLeaveCount++;
      } else if (rec && (rec.clockInTime || rec.signInTime)) {
        presentCount++;
        if (rec.isLate) lateCount++;
        if (rec.isEarlyDeparture) earlyCount++;
        if (rec.clockInTime && !rec.clockOutTime) currentlyClockedInCount++;
        if (rec.clockInLocationStatus === 'outside_location' || rec.clockOutLocationStatus === 'outside_location' || rec.locationViolationAlert) {
          locationViolationCount++;
        }
      }
    });

    const absentCount = Math.max(0, totalStaff - presentCount - onLeaveCount);

    return {
      totalStaff,
      presentCount,
      absentCount,
      lateCount,
      earlyCount,
      currentlyClockedInCount,
      notClockedInCount: totalStaff - currentlyClockedInCount,
      locationViolationCount,
      onLeaveCount
    };
  }, [staffList, staffAttendanceMap, selectedDate, approvedLeaves]);

  // Filtered Daily Attendance Records
  const filteredRecords = useMemo(() => {
    return allAttendance.filter(rec => {
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        const matchName = (rec.studentName || '').toLowerCase().includes(q);
        const matchId = (rec.staffId || rec.regNumber || '').toLowerCase().includes(q);
        const matchEmail = (rec.studentEmail || '').toLowerCase().includes(q);
        if (!matchName && !matchId && !matchEmail) return false;
      }

      if (deptFilter !== 'all' && rec.department !== deptFilter) return false;

      if (statusFilter !== 'all') {
        if (statusFilter === 'late' && !rec.isLate) return false;
        if (statusFilter === 'early' && !rec.isEarlyDeparture) return false;
        if (statusFilter === 'clocked_in' && (!rec.clockInTime || rec.clockOutTime)) return false;
        if (statusFilter === 'present' && !rec.clockInTime && !rec.signInTime) return false;
      }

      if (locFilter !== 'all') {
        if (locFilter === 'verified' && rec.clockInLocationStatus !== 'verified') return false;
        if (locFilter === 'outside' && rec.clockInLocationStatus !== 'outside_location' && rec.clockOutLocationStatus !== 'outside_location') return false;
        if (locFilter === 'any' && rec.clockInLocationStatus !== 'any_location') return false;
      }

      return true;
    });
  }, [allAttendance, searchQuery, deptFilter, statusFilter, locFilter]);

  // Absence Tracking List for selected date
  const absenceList = useMemo(() => {
    return staffList.map(st => {
      const rec = staffAttendanceMap.get(st.uid || '') || staffAttendanceMap.get(st.id) || staffAttendanceMap.get(st.staffId);
      const leave = getApprovedLeaveForDate(st.uid || st.id, selectedDate, approvedLeaves) ||
                    getApprovedLeaveForDate(st.staffId, selectedDate, approvedLeaves);

      let status: 'present' | 'absent' | 'on_leave' = 'absent';
      if (leave) {
        status = 'on_leave';
      } else if (rec && (rec.clockInTime || rec.signInTime)) {
        status = 'present';
      }

      return {
        staff: st,
        status,
        record: rec || null,
        leave: leave || null
      };
    }).filter(item => {
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        const matchName = (item.staff.fullName || '').toLowerCase().includes(q);
        const matchId = (item.staff.staffId || '').toLowerCase().includes(q);
        if (!matchName && !matchId) return false;
      }
      if (deptFilter !== 'all' && item.staff.departmentName !== deptFilter) return false;
      return true;
    });
  }, [staffList, staffAttendanceMap, selectedDate, approvedLeaves, searchQuery, deptFilter]);

  // Submit Admin Attendance Correction
  const handleSaveCorrection = async () => {
    if (!correctingRecord) return;
    if (!correctionNotes.trim()) {
      alert('Please provide a mandatory reason or note for this attendance correction.');
      return;
    }

    setIsSavingCorrection(true);
    try {
      const attRef = doc(db, 'attendance', correctingRecord.id);
      const nowIso = new Date().toISOString();

      await updateDoc(attRef, {
        attendanceStatus: correctionStatus,
        isLate: correctionStatus === 'late',
        adminCorrectionNotes: correctionNotes.trim(),
        adminCorrectedBy: adminUser.email,
        adminCorrectedAt: nowIso
      });

      // Log to audit collection
      const auditPayload: AttendanceAuditLog = {
        id: `audit_att_${correctingRecord.id}_${Date.now()}`,
        attendanceId: correctingRecord.id,
        staffId: correctingRecord.staffId || '',
        staffName: correctingRecord.studentName || '',
        date: correctingRecord.date || selectedDate,
        action: 'correction',
        previousState: {
          attendanceStatus: correctingRecord.attendanceStatus,
          isLate: correctingRecord.isLate
        },
        newState: {
          attendanceStatus: correctionStatus,
          isLate: correctionStatus === 'late'
        },
        reason: correctionNotes.trim(),
        performedBy: adminUser.uid,
        performedByName: adminUser.name || adminUser.email || 'Admin',
        timestamp: nowIso
      };
      await addDoc(collection(db, 'attendance_audit_logs'), auditPayload);

      setCorrectingRecord(null);
      setCorrectionNotes('');
      alert('Attendance record updated and logged to audit trail.');
    } catch (err: any) {
      console.error('Error correcting attendance:', err);
      alert('Failed to save correction: ' + err.message);
    } finally {
      setIsSavingCorrection(false);
    }
  };

  // Export Daily Register to CSV
  const handleExportCSV = () => {
    const data = filteredRecords.map(r => ({
      'Date': r.date,
      'Staff Name': r.studentName,
      'Staff ID': r.staffId || r.regNumber || '',
      'Department': r.department || '',
      'Clock In Time': r.clockInTime ? formatTimeAMPM(r.clockInTime) : formatTimeAMPM(r.signInTime),
      'Clock In Location': r.clockInLocationStatus || 'N/A',
      'Distance (m)': r.clockInDistanceMeters !== undefined ? r.clockInDistanceMeters : '',
      'Clock Out Time': r.clockOutTime ? formatTimeAMPM(r.clockOutTime) : '--',
      'Clock Out Location': r.clockOutLocationStatus || '--',
      'Lateness': r.isLate ? `Late (+${r.lateMinutes}m)` : 'On Time',
      'Early Departure': r.isEarlyDeparture ? `Early (-${r.earlyDepartureMinutes}m)` : 'Normal',
      'Overall Status': r.attendanceStatus || (r.isLate ? 'Late' : 'Present'),
      'Admin Notes': r.adminCorrectionNotes || ''
    }));

    const ws = XLSX.utils.json_to_sheet(data);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, `Attendance_${selectedDate}`);
    XLSX.writeFile(wb, `Staff_Attendance_Master_${selectedDate}.xlsx`);
  };

  return (
    <div className="space-y-6" id="admin-attendance-management">
      {/* 1. Header & Date Selector */}
      <div className="bg-white rounded-2xl border border-slate-200/80 p-6 shadow-xs flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <span className="p-2 bg-indigo-50 text-indigo-700 rounded-xl">
              <ShieldCheck className="w-5 h-5" />
            </span>
            <div>
              <h2 className="text-xl font-black text-slate-900 tracking-tight">Staff Attendance & Location Control</h2>
              <p className="text-xs text-slate-500">Real-time GPS attendance monitoring, device geofence enforcement, and absence tracking.</p>
            </div>
          </div>
        </div>

        {/* Date Selector & PDF Export */}
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-2 bg-slate-50 border border-slate-200 rounded-xl px-3 py-1.5">
            <Calendar className="w-4 h-4 text-indigo-600" />
            <input
              type="date"
              value={selectedDate}
              onChange={(e) => setSelectedDate(e.target.value)}
              className="bg-transparent text-xs font-mono font-bold text-slate-800 focus:outline-none"
            />
          </div>

          <button
            type="button"
            onClick={handleExportCSV}
            disabled={filteredRecords.length === 0}
            className="px-3.5 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-xs rounded-xl flex items-center gap-1.5 transition cursor-pointer"
          >
            <Download className="w-3.5 h-3.5 text-slate-600" />
            <span>Excel</span>
          </button>

          <button
            type="button"
            onClick={() => exportAttendanceRegisterPDF(filteredRecords, `MASTER ATTENDANCE REGISTER - ${selectedDate}`)}
            disabled={filteredRecords.length === 0}
            className="px-3.5 py-2 bg-rose-50 hover:bg-rose-100 border border-rose-200 text-rose-700 font-bold text-xs rounded-xl flex items-center gap-1.5 transition cursor-pointer"
          >
            <FileText className="w-3.5 h-3.5 text-rose-600" />
            <span>PDF Register</span>
          </button>
        </div>
      </div>

      {/* 2. Real-Time Stats Overview */}
      <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-8 gap-2.5 text-xs">
        <div className="bg-white border border-slate-200/80 rounded-xl p-3.5 shadow-2xs">
          <span className="text-[10px] text-slate-400 uppercase font-bold block">Total Staff</span>
          <strong className="text-lg font-mono font-black text-slate-900">{stats.totalStaff}</strong>
        </div>

        <div className="bg-white border border-slate-200/80 rounded-xl p-3.5 shadow-2xs">
          <span className="text-[10px] text-emerald-600 uppercase font-bold block">Present</span>
          <strong className="text-lg font-mono font-black text-emerald-700">{stats.presentCount}</strong>
        </div>

        <div className="bg-white border border-slate-200/80 rounded-xl p-3.5 shadow-2xs">
          <span className="text-[10px] text-rose-600 uppercase font-bold block">Absent</span>
          <strong className="text-lg font-mono font-black text-rose-700">{stats.absentCount}</strong>
        </div>

        <div className="bg-white border border-slate-200/80 rounded-xl p-3.5 shadow-2xs">
          <span className="text-[10px] text-purple-600 uppercase font-bold block">On Leave</span>
          <strong className="text-lg font-mono font-black text-purple-700">{stats.onLeaveCount}</strong>
        </div>

        <div className="bg-white border border-slate-200/80 rounded-xl p-3.5 shadow-2xs">
          <span className="text-[10px] text-amber-600 uppercase font-bold block">Late Arrival</span>
          <strong className="text-lg font-mono font-black text-amber-700">{stats.lateCount}</strong>
        </div>

        <div className="bg-white border border-slate-200/80 rounded-xl p-3.5 shadow-2xs">
          <span className="text-[10px] text-indigo-600 uppercase font-bold block">Early Depart</span>
          <strong className="text-lg font-mono font-black text-indigo-700">{stats.earlyCount}</strong>
        </div>

        <div className="bg-white border border-slate-200/80 rounded-xl p-3.5 shadow-2xs">
          <span className="text-[10px] text-cyan-600 uppercase font-bold block">Clocked In Now</span>
          <strong className="text-lg font-mono font-black text-cyan-700">{stats.currentlyClockedInCount}</strong>
        </div>

        <div className={`border rounded-xl p-3.5 shadow-2xs ${
          stats.locationViolationCount > 0 ? 'bg-rose-50 border-rose-300 text-rose-900' : 'bg-white border-slate-200/80'
        }`}>
          <span className="text-[10px] text-rose-600 uppercase font-bold block flex items-center gap-1">
            <AlertTriangle className="w-3 h-3" />
            <span>Violations</span>
          </span>
          <strong className="text-lg font-mono font-black text-rose-700">{stats.locationViolationCount}</strong>
        </div>
      </div>

      {/* 3. Sub-Navigation Tabs */}
      <div className="flex flex-wrap items-center gap-2 border-b border-slate-200 pb-2 text-xs">
        <button
          type="button"
          onClick={() => setActiveSubTab('daily_register')}
          className={`px-4 py-2 rounded-xl font-bold transition cursor-pointer flex items-center gap-2 ${
            activeSubTab === 'daily_register'
              ? 'bg-indigo-600 text-white shadow-xs'
              : 'bg-white text-slate-700 hover:bg-slate-100 border border-slate-200'
          }`}
        >
          <UserCheck className="w-4 h-4" />
          <span>Daily Master Register ({allAttendance.length})</span>
        </button>

        <button
          type="button"
          onClick={() => setActiveSubTab('absence_tracker')}
          className={`px-4 py-2 rounded-xl font-bold transition cursor-pointer flex items-center gap-2 ${
            activeSubTab === 'absence_tracker'
              ? 'bg-indigo-600 text-white shadow-xs'
              : 'bg-white text-slate-700 hover:bg-slate-100 border border-slate-200'
          }`}
        >
          <UserX className="w-4 h-4" />
          <span>Absence & Leave Tracker ({stats.absentCount} Absent / {stats.onLeaveCount} On Leave)</span>
        </button>

        <button
          type="button"
          onClick={() => setActiveSubTab('location_alerts')}
          className={`px-4 py-2 rounded-xl font-bold transition cursor-pointer flex items-center gap-2 ${
            activeSubTab === 'location_alerts'
              ? 'bg-rose-600 text-white shadow-xs'
              : 'bg-white text-rose-700 hover:bg-rose-50 border border-rose-200'
          }`}
        >
          <AlertTriangle className="w-4 h-4 text-rose-500" />
          <span>Location Violation Alerts ({alerts.filter(a => a.status === 'active').length} Active)</span>
        </button>

        <button
          type="button"
          onClick={() => setActiveSubTab('location_settings')}
          className={`px-4 py-2 rounded-xl font-bold transition cursor-pointer flex items-center gap-2 ${
            activeSubTab === 'location_settings'
              ? 'bg-slate-900 text-white shadow-xs'
              : 'bg-white text-slate-700 hover:bg-slate-100 border border-slate-200'
          }`}
        >
          <Settings className="w-4 h-4" />
          <span>Location & Hours Configuration</span>
        </button>
      </div>

      {/* ================= TAB 1: DAILY MASTER REGISTER ================= */}
      {activeSubTab === 'daily_register' && (
        <div className="bg-white rounded-2xl border border-slate-200/80 shadow-xs overflow-hidden">
          {/* Filters Bar */}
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
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
                className="bg-white border border-slate-200 rounded-lg px-2.5 py-1.5 text-slate-700"
              >
                <option value="all">All Punctuality</option>
                <option value="late">Late Arrival</option>
                <option value="early">Early Departure</option>
                <option value="clocked_in">Currently Clocked In</option>
              </select>

              <select
                value={locFilter}
                onChange={(e) => setLocFilter(e.target.value)}
                className="bg-white border border-slate-200 rounded-lg px-2.5 py-1.5 text-slate-700"
              >
                <option value="all">All Locations</option>
                <option value="verified">Verified School GPS</option>
                <option value="outside">Outside Location / Violations</option>
                <option value="any">Any Location Mode</option>
              </select>
            </div>
          </div>

          {/* Master Table */}
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="bg-slate-100/80 text-slate-600 font-bold border-b border-slate-200 uppercase tracking-wider text-[10px]">
                  <th className="py-3 px-4">Staff Member</th>
                  <th className="py-3 px-4">Department</th>
                  <th className="py-3 px-4">Clock In</th>
                  <th className="py-3 px-4">In Location Status</th>
                  <th className="py-3 px-4">Clock Out</th>
                  <th className="py-3 px-4">Out Location Status</th>
                  <th className="py-3 px-4">Overall Status</th>
                  <th className="py-3 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 bg-white">
                {filteredRecords.map((rec) => (
                  <tr key={rec.id} className="hover:bg-slate-50/70 transition">
                    <td className="py-3 px-4">
                      <strong className="text-slate-900 block font-bold">{rec.studentName}</strong>
                      <span className="text-[10px] text-slate-400 font-mono">{rec.staffId || rec.regNumber || rec.studentEmail}</span>
                    </td>

                    <td className="py-3 px-4 text-slate-600 font-medium">
                      {rec.department || 'General Staff'}
                    </td>

                    <td className="py-3 px-4">
                      <span className="font-mono font-bold text-slate-800 block">
                        {rec.clockInTime ? formatTimeAMPM(rec.clockInTime) : formatTimeAMPM(rec.signInTime)}
                      </span>
                      {rec.isLate && (
                        <span className="text-[9px] text-rose-600 font-bold block">Late (+{rec.lateMinutes}m)</span>
                      )}
                    </td>

                    <td className="py-3 px-4">
                      {rec.clockInLocationStatus === 'verified' ? (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200 text-[10px] font-bold">
                          <ShieldCheck className="w-3 h-3 text-emerald-600" />
                          <span>Verified ({rec.clockInDistanceMeters !== undefined ? `${rec.clockInDistanceMeters}m` : 'GPS'})</span>
                        </span>
                      ) : rec.clockInLocationStatus === 'outside_location' ? (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-rose-50 text-rose-700 border border-rose-200 text-[10px] font-bold">
                          <AlertTriangle className="w-3 h-3 text-rose-600" />
                          <span>Outside ({formatDistance(rec.clockInDistanceMeters)})</span>
                        </span>
                      ) : (
                        <span className="text-slate-500 font-mono text-[10px]">
                          {rec.clockInLocationStatus || 'Recorded'}
                        </span>
                      )}
                    </td>

                    <td className="py-3 px-4">
                      <span className="font-mono font-bold text-slate-800 block">
                        {rec.clockOutTime ? formatTimeAMPM(rec.clockOutTime) : '--:--'}
                      </span>
                      {rec.isEarlyDeparture && (
                        <span className="text-[9px] text-amber-600 font-bold block">Early (-{rec.earlyDepartureMinutes}m)</span>
                      )}
                    </td>

                    <td className="py-3 px-4">
                      {!rec.clockOutTime ? (
                        <span className="text-slate-400 font-mono text-[10px]">Still On Duty</span>
                      ) : rec.clockOutLocationStatus === 'verified' ? (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200 text-[10px] font-bold">
                          <ShieldCheck className="w-3 h-3 text-emerald-600" />
                          <span>Verified ({rec.clockOutDistanceMeters !== undefined ? `${rec.clockOutDistanceMeters}m` : 'GPS'})</span>
                        </span>
                      ) : rec.clockOutLocationStatus === 'outside_location' ? (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-rose-50 text-rose-700 border border-rose-200 text-[10px] font-bold">
                          <AlertTriangle className="w-3 h-3 text-rose-600" />
                          <span>Outside ({formatDistance(rec.clockOutDistanceMeters)})</span>
                        </span>
                      ) : (
                        <span className="text-slate-500 font-mono text-[10px]">
                          {rec.clockOutLocationStatus || 'Recorded'}
                        </span>
                      )}
                    </td>

                    <td className="py-3 px-4">
                      {rec.attendanceStatus === 'on_leave' ? (
                        <span className="px-2 py-0.5 bg-purple-100 text-purple-800 rounded text-[10px] font-bold">
                          On Approved Leave
                        </span>
                      ) : rec.isLate ? (
                        <span className="px-2 py-0.5 bg-rose-100 text-rose-800 rounded text-[10px] font-bold">
                          Late Arrival
                        </span>
                      ) : rec.isEarlyDeparture ? (
                        <span className="px-2 py-0.5 bg-amber-100 text-amber-800 rounded text-[10px] font-bold">
                          Early Departure
                        </span>
                      ) : (
                        <span className="px-2 py-0.5 bg-emerald-100 text-emerald-800 rounded text-[10px] font-bold">
                          Present
                        </span>
                      )}

                      {Boolean(rec.locationViolationAlert || rec.clockInLocationStatus === 'outside_location' || rec.clockOutLocationStatus === 'outside_location') && (
                        <span className="inline-flex items-center gap-1 mt-1 px-1.5 py-0.5 bg-rose-50 text-rose-700 border border-rose-200 rounded text-[9px] font-black">
                          <AlertTriangle className="w-2.5 h-2.5 text-rose-600" />
                          <span>Flagged Outside</span>
                        </span>
                      )}
                    </td>

                    <td className="py-3 px-4 text-right space-x-1.5">
                      <button
                        type="button"
                        onClick={() => setSelectedRecord(rec)}
                        className="p-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-lg cursor-pointer"
                        title="View Full GPS & Timestamp Details"
                      >
                        <Eye className="w-3.5 h-3.5" />
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          setCorrectingRecord(rec);
                          setCorrectionStatus(rec.attendanceStatus || 'present');
                          setCorrectionNotes(rec.adminCorrectionNotes || '');
                        }}
                        className="p-1.5 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 rounded-lg cursor-pointer"
                        title="Admin Correction & Audit Trail"
                      >
                        <Edit3 className="w-3.5 h-3.5" />
                      </button>
                    </td>
                  </tr>
                ))}

                {filteredRecords.length === 0 && (
                  <tr>
                    <td colSpan={8} className="text-center py-12 text-slate-400 font-mono text-xs">
                      {loading ? 'Loading master attendance records...' : 'No staff attendance records logged for this date.'}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* ================= TAB 2: ABSENCE & LEAVE TRACKER ================= */}
      {activeSubTab === 'absence_tracker' && (
        <div className="bg-white rounded-2xl border border-slate-200/80 shadow-xs overflow-hidden space-y-4">
          <div className="p-4 bg-slate-50 border-b border-slate-200/60 flex flex-wrap items-center justify-between gap-3 text-xs">
            <div className="space-y-0.5">
              <h4 className="font-bold text-slate-800">Daily Absence & Approved Leave Verification ({selectedDate})</h4>
              <p className="text-[11px] text-slate-500">
                Staff on approved leave are automatically recognized and marked as <strong>On Approved Leave</strong>, preventing unexcused absence marks.
              </p>
            </div>

            <div className="flex items-center gap-2">
              <span className="px-2.5 py-1 bg-emerald-100 text-emerald-800 rounded-lg font-bold">
                {stats.presentCount} Present
              </span>
              <span className="px-2.5 py-1 bg-purple-100 text-purple-800 rounded-lg font-bold">
                {stats.onLeaveCount} On Leave
              </span>
              <span className="px-2.5 py-1 bg-rose-100 text-rose-800 rounded-lg font-bold">
                {stats.absentCount} Absent
              </span>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="bg-slate-100/80 text-slate-600 font-bold border-b border-slate-200 uppercase tracking-wider text-[10px]">
                  <th className="py-3 px-4">Staff Member</th>
                  <th className="py-3 px-4">Staff ID</th>
                  <th className="py-3 px-4">Department</th>
                  <th className="py-3 px-4">Role / Position</th>
                  <th className="py-3 px-4">Daily Status</th>
                  <th className="py-3 px-4">Leave / Attendance Details</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 bg-white">
                {absenceList.map(({ staff, status, record, leave }) => (
                  <tr key={staff.id} className="hover:bg-slate-50/70 transition">
                    <td className="py-3 px-4 font-bold text-slate-900">
                      {staff.fullName}
                      <span className="text-[10px] text-slate-400 font-normal block font-mono">{staff.email}</span>
                    </td>

                    <td className="py-3 px-4 font-mono font-bold text-slate-700">
                      {staff.staffId}
                    </td>

                    <td className="py-3 px-4 text-slate-600">
                      {staff.departmentName || 'General Staff'}
                    </td>

                    <td className="py-3 px-4 text-slate-600">
                      {staff.jobPosition || 'Staff Member'}
                    </td>

                    <td className="py-3 px-4">
                      {status === 'present' ? (
                        <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-emerald-100 text-emerald-800 font-black text-[10px]">
                          <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                          <span>Present & Clocked In</span>
                        </span>
                      ) : status === 'on_leave' ? (
                        <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-purple-100 text-purple-800 font-black text-[10px]">
                          <Calendar className="w-3.5 h-3.5 text-purple-600" />
                          <span>On Approved Leave</span>
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-rose-100 text-rose-800 font-black text-[10px]">
                          <XCircle className="w-3.5 h-3.5 text-rose-600" />
                          <span>Absent (No Clock-In)</span>
                        </span>
                      )}
                    </td>

                    <td className="py-3 px-4">
                      {status === 'on_leave' && leave ? (
                        <div className="space-y-0.5">
                          <span className="font-bold text-purple-900 block">{leave.leaveType}</span>
                          <span className="text-[10px] text-purple-700 font-mono block">
                            {leave.startDate} to {leave.endDate} ({leave.numberOfDays}d)
                          </span>
                        </div>
                      ) : status === 'present' && record ? (
                        <div className="space-y-0.5 font-mono text-[11px]">
                          <span className="text-slate-800 font-bold">
                            In: {formatTimeAMPM(record.clockInTime || record.signInTime)}
                          </span>
                          {record.clockOutTime && (
                            <span className="text-slate-500 block">Out: {formatTimeAMPM(record.clockOutTime)}</span>
                          )}
                        </div>
                      ) : (
                        <span className="text-rose-600 font-medium text-[11px]">Unexcused absence on this date</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* ================= TAB 3: LOCATION VIOLATION ALERTS ================= */}
      {activeSubTab === 'location_alerts' && (
        <div className="bg-white rounded-2xl border border-slate-200/80 shadow-xs overflow-hidden space-y-4">
          <div className="p-4 bg-rose-50/50 border-b border-rose-100 flex flex-wrap items-center justify-between gap-3 text-xs">
            <div className="space-y-0.5">
              <h4 className="font-bold text-rose-900 flex items-center gap-1.5">
                <AlertTriangle className="w-4 h-4 text-rose-600" />
                <span>Geofence Location Violation Alarms</span>
              </h4>
              <p className="text-[11px] text-rose-700">
                Triggered whenever a staff member clocks in or out beyond the maximum permitted school radius in <strong>Restricted Location Mode</strong>.
              </p>
            </div>
            <span className="font-bold text-rose-800 font-mono">{alerts.length} Total Alerts Logged</span>
          </div>

          <div className="divide-y divide-slate-100">
            {alerts.map((al) => (
              <div key={al.id} className="p-5 hover:bg-slate-50 transition flex flex-col md:flex-row md:items-center justify-between gap-4 text-xs">
                <div className="space-y-1.5 max-w-xl">
                  <div className="flex items-center gap-2">
                    <span className="px-2 py-0.5 bg-rose-100 text-rose-800 rounded font-black text-[10px] uppercase">
                      {al.action === 'clock_in' ? 'Clock In Violation' : 'Clock Out Violation'}
                    </span>
                    <strong className="text-slate-900 font-bold text-sm">{al.staffName}</strong>
                    <span className="text-slate-400 font-mono text-[11px]">({al.staffId})</span>
                  </div>

                  <p className="text-slate-700 text-xs leading-relaxed">
                    {al.notes || `Detected ${formatDistance(al.detectedDistanceMeters)} from school (${al.allowedRadiusMeters}m allowed).`}
                  </p>

                  <div className="flex flex-wrap items-center gap-3 text-[11px] text-slate-500 font-mono">
                    <span>Date: <strong>{al.date}</strong></span>
                    <span>Time: <strong>{al.time}</strong></span>
                    <span>Coordinates: <strong>{al.detectedLatitude.toFixed(4)}, {al.detectedLongitude.toFixed(4)}</strong></span>
                  </div>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  {al.status === 'active' ? (
                    <button
                      type="button"
                      onClick={async () => {
                        await updateDoc(doc(db, 'attendance_alerts', al.id), { status: 'reviewed' });
                      }}
                      className="px-3 py-1.5 bg-slate-900 hover:bg-slate-800 text-white rounded-xl font-bold text-xs flex items-center gap-1.5 transition cursor-pointer"
                    >
                      <Check className="w-3.5 h-3.5" />
                      <span>Mark Reviewed</span>
                    </button>
                  ) : (
                    <span className="px-3 py-1 bg-slate-100 text-slate-600 rounded-xl font-bold text-xs">
                      Reviewed ✓
                    </span>
                  )}
                </div>
              </div>
            ))}

            {alerts.length === 0 && (
              <div className="text-center py-16 text-slate-400 font-mono text-xs">
                No location violations recorded. All staff are adhering to the workplace geofence radius.
              </div>
            )}
          </div>
        </div>
      )}

      {/* ================= TAB 4: LOCATION & HOURS CONFIGURATION ================= */}
      {activeSubTab === 'location_settings' && (
        <div className="bg-white rounded-2xl border border-slate-200/80 shadow-xs p-6 space-y-6">
          <div className="border-b border-slate-100 pb-4">
            <h3 className="text-lg font-black text-slate-900 flex items-center gap-2">
              <Settings className="w-5 h-5 text-indigo-600" />
              <span>Attendance Geofence & Official Work Hours Configuration</span>
            </h3>
            <p className="text-xs text-slate-500 mt-1">
              Configure whether staff must be physically present inside the school premises to clock in/out, set the geofence radius, and define official work hours for lateness calculations.
            </p>
          </div>

          <form onSubmit={handleSaveConfig} className="space-y-6 text-xs max-w-3xl">
            {configSuccessMsg && (
              <div className="p-4 bg-emerald-50 border border-emerald-200 rounded-xl text-emerald-800 font-bold flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                <span>{configSuccessMsg}</span>
              </div>
            )}

            {configErrorMsg && (
              <div className="p-4 bg-rose-50 border border-rose-200 rounded-xl text-rose-800 font-bold flex items-center gap-2">
                <AlertCircle className="w-4 h-4 text-rose-600" />
                <span>{configErrorMsg}</span>
              </div>
            )}

            {/* Location Mode Choice */}
            <div className="space-y-2">
              <label className="text-sm font-black text-slate-800 block">Attendance Location Mode</label>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div 
                  onClick={() => setConfig(prev => ({ ...prev, mode: 'restricted' }))}
                  className={`p-4 rounded-xl border-2 cursor-pointer transition flex flex-col justify-between space-y-2 ${
                    config.mode === 'restricted'
                      ? 'border-indigo-600 bg-indigo-50/50'
                      : 'border-slate-200 hover:border-slate-300 bg-white'
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span className="font-bold text-slate-900 flex items-center gap-1.5 text-xs">
                      <MapPin className="w-4 h-4 text-rose-600" />
                      <span>Option 1: Restricted School Location</span>
                    </span>
                    <input
                      type="radio"
                      name="locationMode"
                      checked={config.mode === 'restricted'}
                      onChange={() => setConfig(prev => ({ ...prev, mode: 'restricted' }))}
                      className="text-indigo-600"
                    />
                  </div>
                  <p className="text-[11px] text-slate-500 leading-relaxed">
                    Enforces device GPS geofence. Staff outside the configured radius will be flagged with a location violation alert.
                  </p>
                </div>

                <div 
                  onClick={() => setConfig(prev => ({ ...prev, mode: 'any' }))}
                  className={`p-4 rounded-xl border-2 cursor-pointer transition flex flex-col justify-between space-y-2 ${
                    config.mode === 'any'
                      ? 'border-indigo-600 bg-indigo-50/50'
                      : 'border-slate-200 hover:border-slate-300 bg-white'
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span className="font-bold text-slate-900 flex items-center gap-1.5 text-xs">
                      <Compass className="w-4 h-4 text-emerald-600" />
                      <span>Option 2: Allow Any Location</span>
                    </span>
                    <input
                      type="radio"
                      name="locationMode"
                      checked={config.mode === 'any'}
                      onChange={() => setConfig(prev => ({ ...prev, mode: 'any' }))}
                      className="text-indigo-600"
                    />
                  </div>
                  <p className="text-[11px] text-slate-500 leading-relaxed">
                    Permits clock in/out from any physical location, while still capturing coordinates for audit records.
                  </p>
                </div>
              </div>
            </div>

            {/* School Physical Address & Geocoding */}
            <div className="space-y-2 bg-slate-50 border border-slate-200/80 rounded-2xl p-4">
              <label className="font-bold text-slate-800 block">School Attendance Physical Address</label>
              <div className="flex flex-col sm:flex-row gap-2">
                <input
                  type="text"
                  value={config.schoolAddress || ''}
                  onChange={(e) => setConfig(prev => ({ ...prev, schoolAddress: e.target.value }))}
                  placeholder="e.g. 12, Herbert Macaulay Way, Sabo, Yaba, Lagos, Nigeria"
                  className="flex-1 bg-white border border-slate-300 rounded-xl px-3 py-2 text-slate-900 font-medium focus:ring-2 focus:ring-indigo-500 focus:outline-none text-xs"
                />
                <button
                  type="button"
                  onClick={handleGeocode}
                  disabled={isGeocoding}
                  className="px-4 py-2 bg-slate-800 hover:bg-slate-700 text-white rounded-xl font-bold text-xs flex items-center justify-center gap-1.5 transition cursor-pointer shrink-0"
                >
                  {isGeocoding ? (
                    <>
                      <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                      <span>Geocoding...</span>
                    </>
                  ) : (
                    <>
                      <Compass className="w-3.5 h-3.5" />
                      <span>Geocode Address</span>
                    </>
                  )}
                </button>
              </div>

              {/* Coordinates and Radius Fields */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-2">
                <div className="space-y-1">
                  <label className="text-[11px] font-bold text-slate-600 block">School Latitude</label>
                  <input
                    type="text"
                    value={config.latitude !== undefined && config.latitude !== null ? config.latitude : ''}
                    onChange={(e) => {
                      const val = e.target.value;
                      setConfig(prev => ({ ...prev, latitude: val === '' ? ('' as any) : val }));
                    }}
                    placeholder="e.g. 6.5244"
                    className="w-full bg-white border border-slate-300 rounded-xl px-3 py-2 text-slate-900 font-mono text-xs"
                  />
                </div>

                <div className="space-y-1">
                  <label className="text-[11px] font-bold text-slate-600 block">School Longitude</label>
                  <input
                    type="text"
                    value={config.longitude !== undefined && config.longitude !== null ? config.longitude : ''}
                    onChange={(e) => {
                      const val = e.target.value;
                      setConfig(prev => ({ ...prev, longitude: val === '' ? ('' as any) : val }));
                    }}
                    placeholder="e.g. 3.3711"
                    className="w-full bg-white border border-slate-300 rounded-xl px-3 py-2 text-slate-900 font-mono text-xs"
                  />
                </div>

                <div className="space-y-1">
                  <label className="text-[11px] font-bold text-slate-600 block">Allowed Radius (Meters)</label>
                  <input
                    type="number"
                    min="10"
                    max="10000"
                    value={config.allowedRadiusMeters !== undefined && config.allowedRadiusMeters !== null ? config.allowedRadiusMeters : 150}
                    onChange={(e) => {
                      const val = parseInt(e.target.value, 10);
                      setConfig(prev => ({ ...prev, allowedRadiusMeters: isNaN(val) ? ('' as any) : val }));
                    }}
                    className="w-full bg-white border border-slate-300 rounded-xl px-3 py-2 text-slate-900 font-mono text-xs"
                  />
                </div>
              </div>

              {/* Action shortcuts & Google Maps Preview */}
              <div className="pt-2 flex flex-wrap items-center gap-2.5">
                <button
                  type="button"
                  onClick={handleCalibrateCurrentGps}
                  disabled={isCalibratingGps}
                  className="px-3.5 py-1.5 bg-indigo-50 hover:bg-indigo-100 border border-indigo-200 text-indigo-700 rounded-xl font-bold text-xs flex items-center gap-1.5 transition cursor-pointer"
                >
                  <Navigation className="w-3.5 h-3.5" />
                  <span>{isCalibratingGps ? 'Reading On-Site Device GPS...' : 'Calibrate Using Current On-Site Device GPS'}</span>
                </button>

                {Boolean(Number(config.latitude) && Number(config.longitude)) && (
                  <a
                    href={`https://www.google.com/maps?q=${config.latitude},${config.longitude}`}
                    target="_blank"
                    rel="noreferrer"
                    className="px-3 py-1.5 bg-slate-100 hover:bg-slate-200 border border-slate-300 text-slate-700 rounded-xl font-bold text-xs flex items-center gap-1.5 transition"
                    title="View pinned location on Google Maps"
                  >
                    <MapPin className="w-3.5 h-3.5 text-rose-500" />
                    <span>View Pin on Google Maps</span>
                  </a>
                )}
              </div>
            </div>

            {/* Official Work Times Configuration */}
            <div className="space-y-2 bg-slate-50 border border-slate-200/80 rounded-2xl p-4">
              <label className="font-bold text-slate-800 block">Official Work Hours & Punctuality Rules</label>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="space-y-1">
                  <label className="text-[11px] font-bold text-slate-600 block">Expected Start Time</label>
                  <input
                    type="time"
                    value={config.expectedStartTime || '08:00'}
                    onChange={(e) => setConfig(prev => ({ ...prev, expectedStartTime: e.target.value }))}
                    className="w-full bg-white border border-slate-300 rounded-xl px-3 py-2 text-slate-900 font-mono text-xs"
                    required
                  />
                </div>

                <div className="space-y-1">
                  <label className="text-[11px] font-bold text-slate-600 block">Official Closing Time</label>
                  <input
                    type="time"
                    value={config.expectedEndTime || '16:00'}
                    onChange={(e) => setConfig(prev => ({ ...prev, expectedEndTime: e.target.value }))}
                    className="w-full bg-white border border-slate-300 rounded-xl px-3 py-2 text-slate-900 font-mono text-xs"
                    required
                  />
                </div>

                <div className="space-y-1">
                  <label className="text-[11px] font-bold text-slate-600 block">Grace Period (Minutes)</label>
                  <input
                    type="number"
                    min="0"
                    max="60"
                    value={config.gracePeriodMinutes || 0}
                    onChange={(e) => setConfig(prev => ({ ...prev, gracePeriodMinutes: parseInt(e.target.value, 10) || 0 }))}
                    className="w-full bg-white border border-slate-300 rounded-xl px-3 py-2 text-slate-900 font-mono text-xs"
                  />
                </div>
              </div>
            </div>

            {/* Workplace Geofencing & Clock-Out Enforcement Rules */}
            <div className="space-y-3 bg-slate-50 border border-slate-200/80 rounded-2xl p-4">
              <label className="font-bold text-slate-800 block text-xs">Workplace Geofencing & Clock-Out Enforcement Policies</label>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                {/* Clock Out Policy */}
                <div className="space-y-2 bg-white border border-slate-200 p-3.5 rounded-xl">
                  <span className="text-[11px] font-bold text-slate-700 block">Outside-Location Clock-Out Policy</span>
                  <div className="space-y-2 text-xs">
                    <label className="flex items-start gap-2 cursor-pointer">
                      <input
                        type="radio"
                        name="blockOutsideClockOut"
                        checked={!config.blockOutsideClockOut}
                        onChange={() => setConfig(prev => ({ ...prev, blockOutsideClockOut: false }))}
                        className="mt-0.5 text-indigo-600"
                      />
                      <div>
                        <strong className="text-slate-800 block text-xs">Allow but Flag Violation (Recommended)</strong>
                        <span className="text-[10px] text-slate-500">
                          Staff can clock out from any distance, but any attendance outside the allowed perimeter is flagged and logged for admin audit.
                        </span>
                      </div>
                    </label>

                    <label className="flex items-start gap-2 cursor-pointer">
                      <input
                        type="radio"
                        name="blockOutsideClockOut"
                        checked={!!config.blockOutsideClockOut}
                        onChange={() => setConfig(prev => ({ ...prev, blockOutsideClockOut: true }))}
                        className="mt-0.5 text-rose-600"
                      />
                      <div>
                        <strong className="text-slate-800 block text-xs">Strictly Block Outside Clock-Out</strong>
                        <span className="text-[10px] text-slate-500">
                          Staff will be completely prevented from clocking out unless their device GPS is verified within the allowed workplace radius.
                        </span>
                      </div>
                    </label>
                  </div>
                </div>

                {/* GPS Accuracy Requirement */}
                <div className="space-y-2 bg-white border border-slate-200 p-3.5 rounded-xl">
                  <span className="text-[11px] font-bold text-slate-700 block">GPS Accuracy & Signal Enforcement</span>
                  <div className="space-y-2 text-xs">
                    <label className="flex items-center gap-2 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={config.enforceGpsAccuracy !== false}
                        onChange={(e) => setConfig(prev => ({ ...prev, enforceGpsAccuracy: e.target.checked }))}
                        className="rounded text-indigo-600"
                      />
                      <span className="text-slate-800 font-medium">Enforce GPS Accuracy Quality Check</span>
                    </label>

                    <div className="space-y-1 pl-5">
                      <label className="text-[10px] font-bold text-slate-500 block">Max Acceptable GPS Accuracy Margin (Meters)</label>
                      <input
                        type="number"
                        min="10"
                        max="500"
                        value={config.maxGpsAccuracyMeters || 100}
                        onChange={(e) => setConfig(prev => ({ ...prev, maxGpsAccuracyMeters: parseInt(e.target.value, 10) || 100 }))}
                        className="w-full bg-slate-50 border border-slate-300 rounded-lg px-2.5 py-1 text-slate-900 font-mono text-xs"
                      />
                    </div>

                    <label className="flex items-center gap-2 cursor-pointer pt-1">
                      <input
                        type="checkbox"
                        checked={!!config.blockOnGpsFailure}
                        onChange={(e) => setConfig(prev => ({ ...prev, blockOnGpsFailure: e.target.checked }))}
                        className="rounded text-rose-600"
                      />
                      <span className="text-slate-800 text-[11px]">Block attendance if GPS is disabled or signal accuracy is unacceptable</span>
                    </label>
                  </div>
                </div>
              </div>
            </div>

            <div className="pt-2">
              <button
                type="submit"
                disabled={isSavingConfig}
                className="px-6 py-2.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl font-bold text-xs flex items-center gap-2 shadow-md transition cursor-pointer"
              >
                {isSavingConfig ? (
                  <>
                    <RefreshCw className="w-4 h-4 animate-spin" />
                    <span>Saving Configuration...</span>
                  </>
                ) : (
                  <span>Save Location & Time Settings</span>
                )}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* 5. Record Inspector Modal */}
      {selectedRecord && (
        <div className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl w-full max-w-lg shadow-2xl border border-slate-200 overflow-hidden text-slate-800 animate-fadeIn">
            <div className="p-4 bg-slate-900 text-white flex items-center justify-between">
              <div className="flex items-center gap-2">
                <ShieldCheck className="w-5 h-5 text-indigo-400" />
                <h3 className="font-extrabold text-sm">Attendance Verification Inspector</h3>
              </div>
              <button
                type="button"
                onClick={() => setSelectedRecord(null)}
                className="text-slate-400 hover:text-white p-1 rounded-lg cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-6 space-y-4 text-xs">
              <div className="bg-slate-50 border border-slate-200 rounded-xl p-3.5 space-y-1">
                <strong className="text-slate-900 text-sm block">{selectedRecord.studentName}</strong>
                <p className="text-slate-500 font-mono text-[11px]">{selectedRecord.staffId || selectedRecord.studentEmail} • {selectedRecord.department || 'General Staff'}</p>
                <span className="text-slate-400 text-[10px] font-mono">Date: {selectedRecord.date}</span>
              </div>

              {/* Workplace Geofence Reference */}
              <div className="border border-indigo-100 bg-indigo-50/40 rounded-xl p-3 space-y-1.5 text-xs">
                <div className="flex items-center justify-between">
                  <span className="font-bold text-indigo-900 uppercase text-[10px] tracking-wider">Configured Workplace Reference</span>
                  {selectedRecord.serverValidated && (
                    <span className="px-1.5 py-0.5 bg-emerald-100 text-emerald-800 rounded font-mono text-[9px] font-bold">
                      Server Verified
                    </span>
                  )}
                </div>
                <p className="text-slate-800 font-medium text-[11px]">
                  {selectedRecord.configuredWorkplaceAddress || config.schoolAddress || DEFAULT_ATTENDANCE_CONFIG.schoolAddress}
                </p>
                <div className="flex justify-between items-center text-[10px] text-slate-500 font-mono pt-0.5">
                  <span>
                    Coords: {(selectedRecord.configuredWorkplaceLatitude ?? config.latitude)?.toFixed(5)}, {(selectedRecord.configuredWorkplaceLongitude ?? config.longitude)?.toFixed(5)}
                  </span>
                  <span>Geofence Radius: {selectedRecord.allowedRadiusMeters || config.allowedRadiusMeters || 200}m</span>
                </div>
              </div>

              {/* Clock In Block */}
              <div className="border border-slate-200 rounded-xl p-3.5 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="font-bold text-slate-800 uppercase text-[10px] tracking-wider block">Clock In Details</span>
                  {selectedRecord.clockInLocationStatus === 'outside_location' && (
                    <span className="px-1.5 py-0.5 bg-rose-100 text-rose-800 rounded font-bold text-[9px]">
                      Flagged Outside
                    </span>
                  )}
                </div>
                <div className="grid grid-cols-2 gap-2 font-mono text-[11px]">
                  <div>
                    <span className="text-slate-400 block text-[10px]">Timestamp</span>
                    <strong className="text-slate-800">{formatTimeAMPM(selectedRecord.clockInTime || selectedRecord.signInTime)}</strong>
                  </div>
                  <div>
                    <span className="text-slate-400 block text-[10px]">Verification Status</span>
                    <strong className={selectedRecord.clockInLocationStatus === 'verified' ? 'text-emerald-600' : selectedRecord.clockInLocationStatus === 'outside_location' ? 'text-rose-600' : 'text-slate-600'}>
                      {selectedRecord.clockInLocationStatus === 'verified' ? 'Allowed Location' : selectedRecord.clockInLocationStatus === 'outside_location' ? 'Outside Allowed Location' : (selectedRecord.clockInLocationStatus || 'N/A')}
                    </strong>
                  </div>
                  <div>
                    <span className="text-slate-400 block text-[10px]">GPS Coordinates</span>
                    <span className="text-slate-600">
                      {selectedRecord.clockInLatitude ? (
                        <>
                          {selectedRecord.clockInLatitude.toFixed(5)}, {selectedRecord.clockInLongitude?.toFixed(5)}
                          {selectedRecord.clockInAccuracyMeters && (
                            <span className="text-slate-400 text-[10px] block">±{selectedRecord.clockInAccuracyMeters}m acc</span>
                          )}
                        </>
                      ) : 'None'}
                    </span>
                  </div>
                  <div>
                    <span className="text-slate-400 block text-[10px]">Distance to Workplace</span>
                    <span className="text-slate-800 font-bold">{formatDistance(selectedRecord.clockInDistanceMeters)}</span>
                    {selectedRecord.clockInLatitude && selectedRecord.clockInLongitude && (
                      <a
                        href={`https://www.google.com/maps?q=${selectedRecord.clockInLatitude},${selectedRecord.clockInLongitude}`}
                        target="_blank"
                        rel="noreferrer"
                        className="text-indigo-600 hover:text-indigo-700 text-[10px] underline block pt-0.5 font-sans"
                      >
                        View Pin on Map →
                      </a>
                    )}
                  </div>
                </div>
                {selectedRecord.isLate && (
                  <span className="text-[10px] text-rose-600 font-bold block">
                    Late Arrival (Late by {selectedRecord.lateMinutes} mins)
                  </span>
                )}
              </div>

              {/* Clock Out Block */}
              <div className="border border-slate-200 rounded-xl p-3.5 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="font-bold text-slate-800 uppercase text-[10px] tracking-wider block">Clock Out Details</span>
                  {selectedRecord.clockOutLocationStatus === 'outside_location' && (
                    <span className="px-1.5 py-0.5 bg-rose-100 text-rose-800 rounded font-bold text-[9px]">
                      Flagged Outside
                    </span>
                  )}
                </div>
                <div className="grid grid-cols-2 gap-2 font-mono text-[11px]">
                  <div>
                    <span className="text-slate-400 block text-[10px]">Timestamp</span>
                    <strong className="text-slate-800">{selectedRecord.clockOutTime ? formatTimeAMPM(selectedRecord.clockOutTime) : 'Not Clocked Out'}</strong>
                  </div>
                  <div>
                    <span className="text-slate-400 block text-[10px]">Verification Status</span>
                    <strong className={selectedRecord.clockOutLocationStatus === 'verified' ? 'text-emerald-600' : selectedRecord.clockOutLocationStatus === 'outside_location' ? 'text-rose-600' : 'text-slate-600'}>
                      {selectedRecord.clockOutLocationStatus === 'verified' ? 'Allowed Location' : selectedRecord.clockOutLocationStatus === 'outside_location' ? 'Outside Allowed Location' : (selectedRecord.clockOutLocationStatus || '--')}
                    </strong>
                  </div>
                  <div>
                    <span className="text-slate-400 block text-[10px]">GPS Coordinates</span>
                    <span className="text-slate-600">
                      {selectedRecord.clockOutLatitude ? (
                        <>
                          {selectedRecord.clockOutLatitude.toFixed(5)}, {selectedRecord.clockOutLongitude?.toFixed(5)}
                          {selectedRecord.clockOutAccuracyMeters && (
                            <span className="text-slate-400 text-[10px] block">±{selectedRecord.clockOutAccuracyMeters}m acc</span>
                          )}
                        </>
                      ) : 'None'}
                    </span>
                  </div>
                  <div>
                    <span className="text-slate-400 block text-[10px]">Distance to Workplace</span>
                    <span className="text-slate-800 font-bold">{formatDistance(selectedRecord.clockOutDistanceMeters)}</span>
                    {selectedRecord.clockOutLatitude && selectedRecord.clockOutLongitude && (
                      <a
                        href={`https://www.google.com/maps?q=${selectedRecord.clockOutLatitude},${selectedRecord.clockOutLongitude}`}
                        target="_blank"
                        rel="noreferrer"
                        className="text-indigo-600 hover:text-indigo-700 text-[10px] underline block pt-0.5 font-sans"
                      >
                        View Pin on Map →
                      </a>
                    )}
                  </div>
                </div>
                {selectedRecord.isEarlyDeparture && (
                  <span className="text-[10px] text-amber-600 font-bold block">
                    Early Departure (Left early by {selectedRecord.earlyDepartureMinutes} mins)
                  </span>
                )}
              </div>

              {/* Violation Note */}
              {Boolean(selectedRecord.locationViolationAlert || selectedRecord.clockInLocationStatus === 'outside_location' || selectedRecord.clockOutLocationStatus === 'outside_location') && (
                <div className="p-3 bg-rose-50 border border-rose-200 rounded-xl text-xs space-y-1 text-rose-900">
                  <strong className="font-bold flex items-center gap-1 text-rose-800">
                    <AlertTriangle className="w-3.5 h-3.5 text-rose-600" />
                    <span>Location Violation Recorded:</span>
                  </strong>
                  <p className="text-[11px] text-rose-700">
                    {selectedRecord.locationViolationNotes || `Staff completed attendance event outside the permitted geofence of ${selectedRecord.allowedRadiusMeters || config.allowedRadiusMeters || 200} meters.`}
                  </p>
                </div>
              )}

              {selectedRecord.adminCorrectionNotes && (
                <div className="p-3 bg-amber-50 border border-amber-200 rounded-xl text-amber-900 text-xs space-y-1">
                  <strong className="font-bold block text-amber-800">Admin Correction Record:</strong>
                  <p className="italic">{selectedRecord.adminCorrectionNotes}</p>
                  <span className="text-[10px] text-amber-700 font-mono block">
                    By {selectedRecord.adminCorrectedBy} on {selectedRecord.adminCorrectedAt?.slice(0, 16)}
                  </span>
                </div>
              )}
            </div>

            <div className="p-4 bg-slate-50 border-t border-slate-200 flex justify-end">
              <button
                type="button"
                onClick={() => setSelectedRecord(null)}
                className="px-4 py-2 bg-slate-800 hover:bg-slate-700 text-white rounded-xl font-bold text-xs"
              >
                Close Inspector
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 6. Admin Correction Modal */}
      {correctingRecord && (
        <div className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl w-full max-w-md shadow-2xl border border-slate-200 overflow-hidden text-slate-800 animate-fadeIn">
            <div className="p-4 bg-indigo-950 text-white flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Edit3 className="w-5 h-5 text-indigo-400" />
                <h3 className="font-extrabold text-sm">Attendance Correction & Audit Log</h3>
              </div>
              <button
                type="button"
                onClick={() => setCorrectingRecord(null)}
                className="text-slate-400 hover:text-white p-1 rounded-lg cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-6 space-y-4 text-xs">
              <div>
                <strong className="text-slate-900 text-sm block">{correctingRecord.studentName}</strong>
                <span className="text-slate-400 font-mono text-[11px]">{correctingRecord.staffId || correctingRecord.studentEmail} • {correctingRecord.date}</span>
              </div>

              <div className="space-y-1.5">
                <label className="font-bold text-slate-700 block">Attendance Status</label>
                <select
                  value={correctionStatus}
                  onChange={(e) => setCorrectionStatus(e.target.value as AttendancePresenceStatus)}
                  className="w-full bg-slate-50 border border-slate-300 rounded-xl px-3 py-2 text-slate-900 font-medium"
                >
                  <option value="present">Present (On Time)</option>
                  <option value="late">Late Arrival</option>
                  <option value="early_departure">Early Departure</option>
                  <option value="on_leave">On Approved Leave</option>
                  <option value="absent">Absent</option>
                </select>
              </div>

              <div className="space-y-1.5">
                <label className="font-bold text-slate-700 block">Mandatory Correction Reason / Note *</label>
                <textarea
                  rows={3}
                  value={correctionNotes}
                  onChange={(e) => setCorrectionNotes(e.target.value)}
                  placeholder="State the official reason for correcting this attendance record (stored in audit log)..."
                  className="w-full bg-slate-50 border border-slate-300 rounded-xl p-3 text-slate-900 font-medium focus:ring-2 focus:ring-indigo-500 focus:outline-none"
                  required
                />
              </div>

              <div className="pt-2 flex gap-3">
                <button
                  type="button"
                  onClick={() => setCorrectingRecord(null)}
                  className="flex-1 py-2.5 bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold rounded-xl"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={handleSaveCorrection}
                  disabled={isSavingCorrection}
                  className="flex-1 py-2.5 bg-indigo-600 hover:bg-indigo-700 text-white font-bold rounded-xl flex items-center justify-center gap-2 shadow-md cursor-pointer"
                >
                  {isSavingCorrection ? (
                    <>
                      <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                      <span>Saving Audit...</span>
                    </>
                  ) : (
                    <span>Save Correction</span>
                  )}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

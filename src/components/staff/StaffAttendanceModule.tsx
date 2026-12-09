import React, { useState, useEffect, useMemo } from 'react';
import { 
  CBTUser, 
  StaffMember, 
  AttendanceRecord, 
  AttendanceLocationConfig, 
  AttendanceLocationAlert,
  StaffLeaveRequest,
  AttendanceVerificationStatus
} from '../../types';
import { 
  collection, 
  query, 
  where, 
  onSnapshot, 
  doc, 
  setDoc, 
  addDoc, 
  getDocs,
  getDoc,
  db
} from '../../firebase';
import { authFetch } from '../../services/firestore-adapter';
import { 
  calculateHaversineDistance, 
  formatDistance, 
  calculateLateness, 
  calculateEarlyDeparture,
  formatTimeAMPM,
  exportAttendanceRegisterPDF,
  DEFAULT_ATTENDANCE_CONFIG,
  getApprovedLeaveForDate
} from '../../utils/attendanceLeaveUtils';
import { 
  UserCheck, 
  Clock, 
  MapPin, 
  ShieldCheck, 
  AlertTriangle, 
  Download, 
  Filter, 
  Calendar, 
  CheckCircle2, 
  XCircle, 
  Navigation, 
  RefreshCw, 
  FileText, 
  AlertCircle,
  HelpCircle,
  Building2,
  Info,
  ChevronDown
} from 'lucide-react';
import * as XLSX from 'xlsx';

interface StaffAttendanceModuleProps {
  staffUser?: CBTUser;
  currentUser?: CBTUser;
  staffProfile: StaffMember | null;
  approvedLeaves?: StaffLeaveRequest[];
}

export const StaffAttendanceModule: React.FC<StaffAttendanceModuleProps> = ({
  staffUser: propStaffUser,
  currentUser: propCurrentUser,
  staffProfile,
  approvedLeaves = []
}) => {
  const staffUser = propStaffUser || propCurrentUser;
  const [config, setConfig] = useState<AttendanceLocationConfig>(() => {
    try {
      const cached = localStorage.getItem('cbt_attendance_config');
      if (cached) return JSON.parse(cached);
    } catch {
      // ignore
    }
    return DEFAULT_ATTENDANCE_CONFIG;
  });
  const [records, setRecords] = useState<AttendanceRecord[]>([]);
  const [loading, setLoading] = useState<boolean>(true);

  // Clock in / out loading states
  const [isCapturingLocation, setIsCapturingLocation] = useState<boolean>(false);
  const [actionType, setActionType] = useState<'clock_in' | 'clock_out' | null>(null);
  const [feedbackModal, setFeedbackModal] = useState<{
    isOpen: boolean;
    title: string;
    action: 'clock_in' | 'clock_out';
    timeStr: string;
    locationStatus: AttendanceVerificationStatus;
    locationDesc: string;
    statusLabel: string;
    adminWorkplace: string;
    staffLatitude?: number;
    staffLongitude?: number;
    staffAccuracy?: number;
    distanceMeters?: number;
    allowedRadiusMeters?: number;
    isViolation: boolean;
    isBlocked?: boolean;
    serverValidated?: boolean;
    isLate?: boolean;
    lateMinutes?: number;
    isEarly?: boolean;
    earlyMinutes?: number;
    error?: string;
  } | null>(null);

  // Filter States
  const [timeFilter, setTimeFilter] = useState<'all' | 'today' | 'week' | 'month' | 'custom'>('month');
  const [customStartDate, setCustomStartDate] = useState<string>('');
  const [customEndDate, setCustomEndDate] = useState<string>('');
  const [statusFilter, setStatusFilter] = useState<string>('all');

  const todayStr = useMemo(() => new Date().toISOString().split('T')[0], []);
  const resolvedOrgId = staffProfile?.orgId || staffUser?.orgId || staffUser?.schoolId || 'default_org';
  const resolvedStaffId = staffProfile?.staffId || staffUser?.staffId || staffUser?.regNumber || 'Not Assigned';
  const resolvedDept = staffProfile?.departmentName || staffUser?.department || 'General Staff';
  const resolvedJob = staffProfile?.jobPosition || staffUser?.jobPosition || 'Staff Member';
  const resolvedName = staffProfile?.fullName || staffUser?.name || staffUser?.fullName || 'Staff Member';

  // 1. Subscribe to Location & Time Configuration
  useEffect(() => {
    const unsubConfig = onSnapshot(doc(db, 'attendance_config', 'default'), (snap) => {
      if (snap.exists()) {
        const data = { id: snap.id, ...snap.data() } as AttendanceLocationConfig;
        setConfig(data);
        try {
          localStorage.setItem('cbt_attendance_config', JSON.stringify(data));
        } catch {
          // ignore
        }
      } else {
        setConfig(DEFAULT_ATTENDANCE_CONFIG);
      }
    }, (err) => {
      console.warn('Could not fetch attendance_config, using cached/default:', err);
    });

    return () => unsubConfig();
  }, [resolvedOrgId]);

  // 2. Subscribe to Attendance Records for this staff member
  useEffect(() => {
    if (!staffUser?.uid) {
      setLoading(false);
      return;
    }
    setLoading(true);
    // Query by studentId or staffId
    const q1 = query(
      collection(db, 'attendance'),
      where('studentId', '==', staffUser.uid)
    );

    const unsubRecords = onSnapshot(q1, (snap) => {
      const list: AttendanceRecord[] = [];
      snap.forEach((d) => {
        list.push({ id: d.id, ...d.data() } as AttendanceRecord);
      });
      // Sort newest first
      list.sort((a, b) => (b.date || '').localeCompare(a.date || '') || (b.signInTime || '').localeCompare(a.signInTime || ''));
      setRecords(list);
      setLoading(false);
    }, (err) => {
      console.error('Error listening to staff attendance:', err);
      setLoading(false);
    });

    return () => unsubRecords();
  }, [staffUser?.uid]);

  // Find today's record if any
  const todayRecord = useMemo(() => {
    return records.find(r => r.date === todayStr);
  }, [records, todayStr]);

  const isClockedInToday = !!(todayRecord?.clockInTime || todayRecord?.signInTime);
  const isClockedOutToday = !!todayRecord?.clockOutTime;

  // Check if staff has approved leave for today
  const todayApprovedLeave = useMemo(() => {
    return getApprovedLeaveForDate(staffUser?.uid || '', todayStr, approvedLeaves) || 
           getApprovedLeaveForDate(resolvedStaffId, todayStr, approvedLeaves);
  }, [staffUser?.uid, resolvedStaffId, todayStr, approvedLeaves]);

  // Perform GPS Location capture & attendance action
  const handleAttendanceAction = (action: 'clock_in' | 'clock_out') => {
    if (action === 'clock_in' && isClockedInToday) {
      setFeedbackModal({
        isOpen: true,
        title: 'ALREADY CLOCKED IN TODAY',
        action,
        timeStr: todayRecord?.clockInTime ? formatTimeAMPM(todayRecord.clockInTime) : 'Today',
        locationStatus: 'verified',
        locationDesc: 'Daily clock-in already recorded',
        statusLabel: 'Already Clocked In',
        adminWorkplace: config.schoolAddress || DEFAULT_ATTENDANCE_CONFIG.schoolAddress,
        isViolation: false,
        error: 'You have already clocked in today. Only one daily clock-in is permitted.'
      });
      return;
    }
    const workplaceAddr = config.schoolAddress || DEFAULT_ATTENDANCE_CONFIG.schoolAddress;
    const workplaceLat = config.latitude || DEFAULT_ATTENDANCE_CONFIG.latitude;
    const workplaceLon = config.longitude || DEFAULT_ATTENDANCE_CONFIG.longitude;
    const allowedRadius = config.allowedRadiusMeters || DEFAULT_ATTENDANCE_CONFIG.allowedRadiusMeters;

    if (!navigator.geolocation) {
      setFeedbackModal({
        isOpen: true,
        title: action === 'clock_in' ? 'CLOCK IN FAILED' : 'CLOCK OUT FAILED',
        action,
        timeStr: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: true }),
        locationStatus: 'gps_unavailable',
        locationDesc: 'Device does not support GPS Geolocation',
        statusLabel: 'GPS Unavailable',
        adminWorkplace: workplaceAddr,
        allowedRadiusMeters: allowedRadius,
        isViolation: true,
        isBlocked: !!config.blockOnGpsFailure,
        error: 'Unable to verify your location. Your browser or device does not support GPS Geolocation.'
      });
      return;
    }

    setIsCapturingLocation(true);
    setActionType(action);

    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        const staffLat = pos.coords.latitude;
        const staffLon = pos.coords.longitude;
        const accuracy = pos.coords.accuracy;
        const now = new Date();
        const nowIso = now.toISOString();
        const timeStr = now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: true });

        // Calculate client distance from configured workplace location
        let distance = calculateHaversineDistance(
          staffLat,
          staffLon,
          workplaceLat,
          workplaceLon
        );

        const isRestrictedMode = config.mode === 'restricted';
        let locStatus: AttendanceVerificationStatus = 'verified';
        let locDesc = 'Allowed Location';
        let statusLabel = 'Allowed Location';
        let isViolation = false;
        let serverValidated = false;

        if (isRestrictedMode) {
          if (distance <= allowedRadius) {
            locStatus = 'verified';
            locDesc = `Allowed Location (${formatDistance(distance)} from workplace)`;
            statusLabel = 'Allowed Location';
          } else {
            locStatus = 'outside_location';
            locDesc = `Outside Allowed Location (${formatDistance(distance)} from workplace)`;
            statusLabel = 'Outside Allowed Location';
            isViolation = true;
          }
        } else {
          locStatus = 'any_location';
          locDesc = `Any Location Mode (${formatDistance(distance)} from workplace)`;
          statusLabel = 'Any Location Mode';
        }

        // Run server-authoritative distance verification
        try {
          const serverRes = await authFetch(
            '/api/attendance/validate-location',
            {
              method: 'POST',
              body: JSON.stringify({
                staffId: resolvedStaffId,
                action,
                latitude: staffLat,
                longitude: staffLon,
                accuracy,
                workplaceAddress: workplaceAddr,
                workplaceLatitude: workplaceLat,
                workplaceLongitude: workplaceLon,
                allowedRadiusMeters: allowedRadius,
                mode: config.mode,
                enforceGpsAccuracy: config.enforceGpsAccuracy ?? true,
                maxGpsAccuracyMeters: config.maxGpsAccuracyMeters ?? 100
              })
            },
            true
          );

          if (serverRes.status === 401 || serverRes.status === 403) {
            const authErrJson = await serverRes.json().catch(() => ({}));
            setIsCapturingLocation(false);
            setActionType(null);
            setFeedbackModal({
              isOpen: true,
              title: 'ATTENDANCE ERROR',
              action,
              timeStr,
              locationStatus: 'gps_unavailable',
              locationDesc: 'Session authentication required',
              statusLabel: 'Authentication Required',
              adminWorkplace: workplaceAddr,
              staffLatitude: staffLat,
              staffLongitude: staffLon,
              staffAccuracy: accuracy,
              distanceMeters: distance,
              allowedRadiusMeters: allowedRadius,
              isViolation: true,
              isBlocked: true,
              error: authErrJson?.error || 'Authentication required. Please sign in again.'
            });
            return;
          }

          if (serverRes.ok) {
            const valData = await serverRes.json();
            if (valData.success) {
              serverValidated = true;
              distance = valData.distanceMeters;
              isViolation = valData.isViolation;
              locStatus = valData.locationStatus;
              statusLabel = valData.statusLabel;
            }
          }
        } catch (serverErr) {
          console.warn('Server geofence verification unreachable, relying on client calculation:', serverErr);
        }

        // Check if GPS accuracy is below enforced threshold
        const maxAccuracy = config.maxGpsAccuracyMeters || 100;
        if (config.enforceGpsAccuracy && accuracy && accuracy > maxAccuracy && config.blockOnGpsFailure) {
          setIsCapturingLocation(false);
          setActionType(null);
          setFeedbackModal({
            isOpen: true,
            title: 'GPS ACCURACY TOO LOW',
            action,
            timeStr,
            locationStatus: 'gps_unavailable',
            locationDesc: `GPS Accuracy is ±${Math.round(accuracy)}m (Required: ±${maxAccuracy}m)`,
            statusLabel: 'Low Accuracy',
            adminWorkplace: workplaceAddr,
            staffLatitude: staffLat,
            staffLongitude: staffLon,
            staffAccuracy: accuracy,
            distanceMeters: distance,
            allowedRadiusMeters: allowedRadius,
            isViolation: true,
            isBlocked: true,
            error: `Unable to verify your location accurately. Device reported GPS accuracy of ±${Math.round(accuracy)}m (acceptable limit is ±${maxAccuracy}m). Please step outdoors or turn on high-accuracy location and try again.`
          });
          return;
        }

        // Check if outside location clock-out is strictly blocked by administrator
        if (isViolation && config.blockOutsideClockOut && action === 'clock_out') {
          setIsCapturingLocation(false);
          setActionType(null);
          setFeedbackModal({
            isOpen: true,
            title: 'CLOCK OUT BLOCKED: OUTSIDE ALLOWED LOCATION',
            action,
            timeStr,
            locationStatus: locStatus,
            locationDesc: locDesc,
            statusLabel: 'Outside Allowed Location',
            adminWorkplace: workplaceAddr,
            staffLatitude: staffLat,
            staffLongitude: staffLon,
            staffAccuracy: accuracy,
            distanceMeters: distance,
            allowedRadiusMeters: allowedRadius,
            isViolation: true,
            isBlocked: true,
            error: `You are currently ${formatDistance(distance)} from the configured workplace. The administrator requires you to be within the allowed workplace perimeter (${allowedRadius} meters) to clock out.`
          });
          return;
        }

        const attId = `att_staff_${staffUser.uid}_${todayStr}`;
        const userAgent = navigator.userAgent || 'Unknown Device';

        try {
          if (action === 'clock_in') {
            const { isLate, lateMinutes } = calculateLateness(
              now,
              config.expectedStartTime || '08:00',
              config.gracePeriodMinutes || 0
            );

            const attendancePayload: AttendanceRecord = {
              id: attId,
              date: todayStr,
              studentId: staffUser.uid,
              studentName: resolvedName,
              studentEmail: staffUser.email,
              signInTime: nowIso,
              clockInTime: nowIso,
              clockInLatitude: staffLat,
              clockInLongitude: staffLon,
              clockInAccuracyMeters: accuracy ? Math.round(accuracy) : undefined,
              clockInLocationStatus: locStatus,
              clockInDistanceMeters: distance,
              clockInDeviceInfo: userAgent,
              configuredWorkplaceAddress: workplaceAddr,
              configuredWorkplaceLatitude: workplaceLat,
              configuredWorkplaceLongitude: workplaceLon,
              allowedRadiusMeters: allowedRadius,
              serverValidated,
              status: 'online',
              userType: 'staff',
              role: 'staff',
              staffId: resolvedStaffId,
              regNumber: resolvedStaffId,
              department: resolvedDept,
              jobPosition: resolvedJob,
              schoolId: staffUser.schoolId || '',
              schoolName: staffProfile?.orgName || staffUser.schoolName || '',
              orgId: resolvedOrgId,
              attendanceStatus: isLate ? 'late' : 'present',
              isLate,
              lateMinutes,
              locationMode: config.mode,
              locationViolationAlert: isViolation,
              locationViolationNotes: isViolation ? `Clocked in ${formatDistance(distance)} away from workplace (Allowed radius: ${allowedRadius}m)` : undefined
            };

            await setDoc(doc(db, 'attendance', attId), attendancePayload, { merge: true });

            // If location violation in restricted mode, raise an alarm/notification
            if (isViolation) {
              const alertId = `alert_${attId}_clockin`;
              const alertPayload: AttendanceLocationAlert = {
                id: alertId,
                attendanceId: attId,
                staffId: resolvedStaffId,
                staffName: resolvedName,
                staffEmail: staffUser.email,
                department: resolvedDept,
                action: 'clock_in',
                date: todayStr,
                time: timeStr,
                configuredAddress: workplaceAddr,
                configuredLatitude: workplaceLat,
                configuredLongitude: workplaceLon,
                detectedLatitude: staffLat,
                detectedLongitude: staffLon,
                detectedDistanceMeters: distance,
                allowedRadiusMeters: allowedRadius,
                status: 'active',
                notes: `Staff clocked in outside permitted radius: ${formatDistance(distance)} detected vs ${allowedRadius}m allowed`,
                createdAt: nowIso,
                schoolId: staffUser.schoolId,
                orgId: resolvedOrgId
              };
              await setDoc(doc(db, 'attendance_alerts', alertId), alertPayload).catch(e => console.warn('Alert create error:', e));
            }

            setFeedbackModal({
              isOpen: true,
              title: isViolation ? 'CLOCK IN OUTSIDE ALLOWED LOCATION' : 'CLOCK IN LOCATION VERIFICATION',
              action: 'clock_in',
              timeStr,
              locationStatus: locStatus,
              locationDesc: locDesc,
              statusLabel,
              adminWorkplace: workplaceAddr,
              staffLatitude: staffLat,
              staffLongitude: staffLon,
              staffAccuracy: accuracy,
              distanceMeters: distance,
              allowedRadiusMeters: allowedRadius,
              isViolation,
              serverValidated,
              isLate,
              lateMinutes
            });
          } else {
            // CLOCK OUT ACTION
            const { isEarly, earlyMinutes } = calculateEarlyDeparture(
              now,
              config.expectedEndTime || '16:00'
            );

            const clockOutPayload: Partial<AttendanceRecord> = {
              clockOutTime: nowIso,
              clockOutLatitude: staffLat,
              clockOutLongitude: staffLon,
              clockOutAccuracyMeters: accuracy ? Math.round(accuracy) : undefined,
              clockOutLocationStatus: locStatus,
              clockOutDistanceMeters: distance,
              clockOutDeviceInfo: userAgent,
              configuredWorkplaceAddress: workplaceAddr,
              configuredWorkplaceLatitude: workplaceLat,
              configuredWorkplaceLongitude: workplaceLon,
              allowedRadiusMeters: allowedRadius,
              serverValidated,
              isEarlyDeparture: isEarly,
              earlyDepartureMinutes: earlyMinutes
            };

            if (isEarly && !todayRecord?.isLate) {
              clockOutPayload.attendanceStatus = 'early_departure';
            }

            if (isViolation) {
              clockOutPayload.locationViolationAlert = true;
              clockOutPayload.locationViolationNotes = `Clocked out ${formatDistance(distance)} away from workplace (Allowed radius: ${allowedRadius}m)`;
            }

            await setDoc(doc(db, 'attendance', attId), clockOutPayload, { merge: true });

            if (isViolation) {
              const alertId = `alert_${attId}_clockout`;
              const alertPayload: AttendanceLocationAlert = {
                id: alertId,
                attendanceId: attId,
                staffId: resolvedStaffId,
                staffName: resolvedName,
                staffEmail: staffUser.email,
                department: resolvedDept,
                action: 'clock_out',
                date: todayStr,
                time: timeStr,
                configuredAddress: workplaceAddr,
                configuredLatitude: workplaceLat,
                configuredLongitude: workplaceLon,
                detectedLatitude: staffLat,
                detectedLongitude: staffLon,
                detectedDistanceMeters: distance,
                allowedRadiusMeters: allowedRadius,
                status: 'active',
                notes: `Staff clocked out outside permitted radius: ${formatDistance(distance)} detected vs ${allowedRadius}m allowed`,
                createdAt: nowIso,
                schoolId: staffUser.schoolId,
                orgId: resolvedOrgId
              };
              await setDoc(doc(db, 'attendance_alerts', alertId), alertPayload).catch(e => console.warn('Alert create error:', e));
            }

            setFeedbackModal({
              isOpen: true,
              title: isViolation ? 'CLOCK OUT OUTSIDE ALLOWED LOCATION' : 'CLOCK OUT LOCATION VERIFICATION',
              action: 'clock_out',
              timeStr,
              locationStatus: locStatus,
              locationDesc: locDesc,
              statusLabel,
              adminWorkplace: workplaceAddr,
              staffLatitude: staffLat,
              staffLongitude: staffLon,
              staffAccuracy: accuracy,
              distanceMeters: distance,
              allowedRadiusMeters: allowedRadius,
              isViolation,
              serverValidated,
              isEarly,
              earlyMinutes
            });
          }
        } catch (err: any) {
          console.error('Error saving attendance record:', err);
          setFeedbackModal({
            isOpen: true,
            title: 'ATTENDANCE ERROR',
            action,
            timeStr,
            locationStatus: 'gps_unavailable',
            locationDesc: 'Failed to record to database',
            statusLabel: 'System Error',
            adminWorkplace: workplaceAddr,
            allowedRadiusMeters: allowedRadius,
            isViolation: true,
            error: err.message || 'An unexpected error occurred while saving attendance.'
          });
        } finally {
          setIsCapturingLocation(false);
          setActionType(null);
        }
      },
      (geoErr) => {
        console.warn('GPS Geolocation error:', geoErr);
        setIsCapturingLocation(false);
        setActionType(null);

        let errorMsg = 'Unable to verify your location. Please enable location services and try again.';
        let locStatus: AttendanceVerificationStatus = 'gps_unavailable';

        if (geoErr.code === geoErr.PERMISSION_DENIED) {
          errorMsg = 'Unable to verify your location. Please enable location services in your browser/device settings and try again.';
          locStatus = 'permission_denied';
        } else if (geoErr.code === geoErr.POSITION_UNAVAILABLE) {
          errorMsg = 'Unable to verify your location. Location information is currently unavailable on your device.';
        } else if (geoErr.code === geoErr.TIMEOUT) {
          errorMsg = 'Unable to verify your location. GPS satellite request timed out. Please ensure you have a clear view of the sky.';
        }

        setFeedbackModal({
          isOpen: true,
          title: 'LOCATION VERIFICATION REQUIRED',
          action,
          timeStr: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: true }),
          locationStatus: locStatus,
          locationDesc: 'Location Unverified',
          statusLabel: 'Unverified Location',
          adminWorkplace: workplaceAddr,
          allowedRadiusMeters: allowedRadius,
          isViolation: true,
          isBlocked: !!config.blockOnGpsFailure,
          error: errorMsg
        });
      },
      {
        enableHighAccuracy: true,
        timeout: 15000,
        maximumAge: 0
      }
    );
  };

  // Filtered History
  const filteredRecords = useMemo(() => {
    return records.filter((rec) => {
      const rDate = rec.date || '';
      
      // Date range filter
      if (timeFilter === 'today') {
        if (rDate !== todayStr) return false;
      } else if (timeFilter === 'week') {
        const d = new Date(rDate);
        const now = new Date();
        const sevenDaysAgo = new Date();
        sevenDaysAgo.setDate(now.getDate() - 7);
        if (d < sevenDaysAgo) return false;
      } else if (timeFilter === 'month') {
        const d = new Date(rDate);
        const now = new Date();
        const thirtyDaysAgo = new Date();
        thirtyDaysAgo.setDate(now.getDate() - 30);
        if (d < thirtyDaysAgo) return false;
      } else if (timeFilter === 'custom') {
        if (customStartDate && rDate < customStartDate) return false;
        if (customEndDate && rDate > customEndDate) return false;
      }

      // Status filter
      if (statusFilter !== 'all') {
        if (statusFilter === 'late' && !rec.isLate) return false;
        if (statusFilter === 'early' && !rec.isEarlyDeparture) return false;
        if (statusFilter === 'verified' && rec.clockInLocationStatus !== 'verified') return false;
        if (statusFilter === 'violation' && rec.clockInLocationStatus !== 'outside_location' && rec.clockOutLocationStatus !== 'outside_location') return false;
      }

      return true;
    });
  }, [records, timeFilter, customStartDate, customEndDate, statusFilter, todayStr]);

  // Export to CSV
  const handleExportCSV = () => {
    const data = filteredRecords.map(r => ({
      'Date': r.date,
      'Staff Name': r.studentName,
      'Staff ID': r.staffId || r.regNumber || '',
      'Department': r.department || '',
      'Clock In Time': r.clockInTime ? formatTimeAMPM(r.clockInTime) : formatTimeAMPM(r.signInTime),
      'Clock In Location': r.clockInLocationStatus || 'N/A',
      'Clock In Distance': r.clockInDistanceMeters !== undefined ? `${r.clockInDistanceMeters}m` : '',
      'Late Status': r.isLate ? `Late by ${r.lateMinutes} mins` : 'On Time',
      'Clock Out Time': r.clockOutTime ? formatTimeAMPM(r.clockOutTime) : '--',
      'Clock Out Location': r.clockOutLocationStatus || '--',
      'Early Departure': r.isEarlyDeparture ? `Left early by ${r.earlyDepartureMinutes} mins` : 'Normal',
      'Overall Status': r.attendanceStatus || (r.isLate ? 'Late' : 'Present')
    }));

    const ws = XLSX.utils.json_to_sheet(data);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'My_Attendance');
    XLSX.writeFile(wb, `My_Staff_Attendance_${todayStr}.xlsx`);
  };

  return (
    <div className="space-y-6" id="staff-attendance-module">
      {/* 1. Top Hero / Clock-In Clock-Out Live Desk */}
      <div className="bg-gradient-to-br from-slate-900 via-slate-800 to-indigo-950 text-white rounded-3xl p-6 sm:p-8 shadow-xl border border-slate-700/60 relative overflow-hidden">
        <div className="absolute top-0 right-0 w-96 h-96 bg-indigo-500/10 rounded-full blur-3xl pointer-events-none -mr-20 -mt-20"></div>

        <div className="relative z-10 flex flex-col lg:flex-row lg:items-center justify-between gap-6">
          <div className="space-y-2.5 max-w-xl">
            <div className="flex flex-wrap items-center gap-2">
              <span className="px-3 py-1 bg-indigo-500/20 text-indigo-300 border border-indigo-500/30 rounded-full text-[11px] font-bold tracking-wide uppercase flex items-center gap-1.5">
                <Navigation className="w-3.5 h-3.5 text-indigo-400" />
                <span>GPS Location-Verified Attendance</span>
              </span>
              <span className={`px-2.5 py-0.5 rounded-full text-[11px] font-mono font-bold ${
                config.mode === 'restricted' 
                  ? 'bg-amber-500/20 text-amber-300 border border-amber-500/30' 
                  : 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/30'
              }`}>
                {config.mode === 'restricted' ? '📍 School Geofence Mode' : '🌐 Any Location Mode'}
              </span>
            </div>

            <h2 className="text-2xl sm:text-3xl font-black tracking-tight text-white">
              Daily Staff Attendance Desk
            </h2>
            <p className="text-xs sm:text-sm text-slate-300 leading-relaxed">
              Verify your physical workplace presence using your device GPS. The system records your clock-in/out timestamps, geographic verification status, and work-hour punctuality.
            </p>

            {/* School & Hours Info */}
            <div className="pt-2 flex flex-wrap items-center gap-4 text-xs font-mono text-slate-400">
              <div className="flex items-center gap-1.5 bg-slate-950/50 px-3 py-1.5 rounded-xl border border-slate-800">
                <Clock className="w-3.5 h-3.5 text-amber-400" />
                <span>Work Hours: <strong className="text-white font-bold">{config.expectedStartTime || '08:00 AM'} - {config.expectedEndTime || '04:00 PM'}</strong></span>
              </div>
              {config.mode === 'restricted' && (
                <div className="flex items-center gap-1.5 bg-slate-950/50 px-3 py-1.5 rounded-xl border border-slate-800">
                  <MapPin className="w-3.5 h-3.5 text-rose-400" />
                  <span>Radius: <strong className="text-white font-bold">{config.allowedRadiusMeters || 150}m</strong></span>
                </div>
              )}
            </div>
          </div>

          {/* Action Cards */}
          <div className="bg-slate-950/70 border border-slate-800/80 rounded-2xl p-5 sm:p-6 w-full lg:w-96 shrink-0 space-y-4 backdrop-blur-md">
            <div className="flex items-center justify-between border-b border-slate-800 pb-3">
              <div className="flex items-center gap-2">
                <div className="w-2.5 h-2.5 rounded-full bg-emerald-500 animate-pulse"></div>
                <span className="text-xs font-bold text-slate-200">Today's Presence</span>
              </div>
              <span className="text-xs font-mono font-bold text-slate-400">{todayStr}</span>
            </div>

            {todayApprovedLeave ? (
              <div className="p-4 bg-purple-950/40 border border-purple-800/50 rounded-xl space-y-1 text-center">
                <p className="text-xs font-bold text-purple-300">🌴 You Are On Approved Leave</p>
                <p className="text-[11px] text-purple-200 font-mono">{todayApprovedLeave.leaveType} ({todayApprovedLeave.startDate} to {todayApprovedLeave.endDate})</p>
                <p className="text-[10px] text-purple-300/80">Your attendance is formally excused and exempt from absence tracking.</p>
              </div>
            ) : (
              <div className="space-y-3">
                <div className="grid grid-cols-2 gap-2 text-center text-xs">
                  <div className={`p-2.5 rounded-xl border ${isClockedInToday ? 'bg-emerald-950/50 border-emerald-800 text-emerald-300' : 'bg-slate-900 border-slate-800 text-slate-400'}`}>
                    <span className="text-[10px] uppercase font-bold block text-slate-400">Clock In</span>
                    <span className="font-mono font-bold text-sm text-white">
                      {todayRecord?.clockInTime ? formatTimeAMPM(todayRecord.clockInTime) : todayRecord?.signInTime ? formatTimeAMPM(todayRecord.signInTime) : '--:--'}
                    </span>
                    {todayRecord?.isLate && (
                      <span className="text-[9px] text-rose-400 block font-bold mt-0.5">Late (+{todayRecord.lateMinutes}m)</span>
                    )}
                  </div>

                  <div className={`p-2.5 rounded-xl border ${isClockedOutToday ? 'bg-indigo-950/50 border-indigo-800 text-indigo-300' : 'bg-slate-900 border-slate-800 text-slate-400'}`}>
                    <span className="text-[10px] uppercase font-bold block text-slate-400">Clock Out</span>
                    <span className="font-mono font-bold text-sm text-white">
                      {todayRecord?.clockOutTime ? formatTimeAMPM(todayRecord.clockOutTime) : '--:--'}
                    </span>
                    {todayRecord?.isEarlyDeparture && (
                      <span className="text-[9px] text-amber-400 block font-bold mt-0.5">Early (-{todayRecord.earlyDepartureMinutes}m)</span>
                    )}
                  </div>
                </div>

                {/* Main Action Buttons */}
                <div className="flex flex-col sm:flex-row gap-2.5">
                  <button
                    type="button"
                    onClick={() => handleAttendanceAction('clock_in')}
                    disabled={isClockedInToday || isCapturingLocation}
                    className={`flex-1 py-3 px-4 rounded-xl font-bold text-xs flex items-center justify-center gap-2 transition cursor-pointer shadow-md ${
                      isClockedInToday
                        ? 'bg-emerald-950/60 border border-emerald-700/50 text-emerald-300 cursor-not-allowed opacity-80'
                        : 'bg-emerald-600 hover:bg-emerald-500 text-white active:scale-98'
                    }`}
                  >
                    {isCapturingLocation && actionType === 'clock_in' ? (
                      <>
                        <RefreshCw className="w-4 h-4 animate-spin text-white" />
                        <span>Verifying GPS...</span>
                      </>
                    ) : isClockedInToday ? (
                      <>
                        <CheckCircle2 className="w-4 h-4 text-emerald-400" />
                        <span>Clocked In ✓</span>
                      </>
                    ) : (
                      <>
                        <MapPin className="w-4 h-4 text-white" />
                        <span>Clock In (GPS)</span>
                      </>
                    )}
                  </button>

                  <button
                    type="button"
                    onClick={() => handleAttendanceAction('clock_out')}
                    disabled={!isClockedInToday || isClockedOutToday || isCapturingLocation}
                    className={`flex-1 py-3 px-4 rounded-xl font-bold text-xs flex items-center justify-center gap-2 transition cursor-pointer shadow-md ${
                      !isClockedInToday
                        ? 'bg-slate-800 border border-slate-700 text-slate-500 cursor-not-allowed'
                        : isClockedOutToday
                        ? 'bg-indigo-950/60 border border-indigo-700/50 text-indigo-300 cursor-not-allowed opacity-80'
                        : 'bg-indigo-600 hover:bg-indigo-500 text-white active:scale-98'
                    }`}
                  >
                    {isCapturingLocation && actionType === 'clock_out' ? (
                      <>
                        <RefreshCw className="w-4 h-4 animate-spin text-white" />
                        <span>Verifying GPS...</span>
                      </>
                    ) : isClockedOutToday ? (
                      <>
                        <CheckCircle2 className="w-4 h-4 text-indigo-400" />
                        <span>Clocked Out ✓</span>
                      </>
                    ) : (
                      <>
                        <Clock className="w-4 h-4 text-white" />
                        <span>Clock Out</span>
                      </>
                    )}
                  </button>
                </div>

                {todayRecord && (
                  <div className="text-[11px] text-center pt-1 space-y-1.5">
                    <div>
                      <span className="text-slate-400">Location Status: </span>
                      <strong className={`font-mono ${
                        todayRecord.clockInLocationStatus === 'verified' 
                          ? 'text-emerald-400' 
                          : todayRecord.clockInLocationStatus === 'outside_location' 
                          ? 'text-rose-400' 
                          : 'text-blue-400'
                      }`}>
                        {todayRecord.clockInLocationStatus === 'verified' ? 'Verified School Location' :
                         todayRecord.clockInLocationStatus === 'outside_location' ? 'Outside Allowed Location' :
                         todayRecord.clockInLocationStatus === 'any_location' ? 'Any Location Mode' : 'Recorded'}
                      </strong>
                    </div>

                    {Boolean(todayRecord.locationViolationAlert || todayRecord.clockInLocationStatus === 'outside_location') && (
                      <div className="p-2.5 bg-rose-950/70 border border-rose-800 rounded-xl text-rose-200 text-[11px] font-bold flex items-center justify-center gap-1.5 shadow-inner">
                        <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0" />
                        <span>Flagged Violation: Clocked in {formatDistance(todayRecord.clockInDistanceMeters)} away from school</span>
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* 2. Attendance History & Filter Bar */}
      <div className="bg-white rounded-2xl border border-slate-200/80 shadow-xs overflow-hidden">
        <div className="p-5 border-b border-slate-100 flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="space-y-1">
            <h3 className="text-base font-extrabold text-slate-900 flex items-center gap-2">
              <Calendar className="w-4 h-4 text-indigo-600" />
              <span>Personal Attendance History</span>
            </h3>
            <p className="text-xs text-slate-500">Review your past clock-in times, GPS location verification status, lateness metrics, and departure records.</p>
          </div>

          {/* Export Actions */}
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleExportCSV}
              disabled={filteredRecords.length === 0}
              className="px-3 py-2 bg-slate-100 hover:bg-slate-200 disabled:opacity-40 text-slate-700 font-bold text-xs rounded-xl flex items-center gap-1.5 transition cursor-pointer"
            >
              <Download className="w-3.5 h-3.5 text-slate-600" />
              <span>Export Excel (CSV)</span>
            </button>
            <button
              type="button"
              onClick={() => exportAttendanceRegisterPDF(filteredRecords, `${resolvedName.toUpperCase()} - ATTENDANCE REGISTER`)}
              disabled={filteredRecords.length === 0}
              className="px-3 py-2 bg-rose-50 hover:bg-rose-100 border border-rose-200 disabled:opacity-40 text-rose-700 font-bold text-xs rounded-xl flex items-center gap-1.5 transition cursor-pointer"
            >
              <FileText className="w-3.5 h-3.5 text-rose-600" />
              <span>Download PDF</span>
            </button>
          </div>
        </div>

        {/* Filter Controls */}
        <div className="p-4 bg-slate-50 border-b border-slate-200/60 flex flex-wrap items-center justify-between gap-3 text-xs">
          {/* Quick Date Filters */}
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => setTimeFilter('today')}
              className={`px-3 py-1.5 rounded-lg font-bold transition cursor-pointer ${
                timeFilter === 'today' ? 'bg-indigo-600 text-white shadow-xs' : 'bg-white text-slate-600 hover:bg-slate-200/70 border border-slate-200'
              }`}
            >
              Today
            </button>
            <button
              type="button"
              onClick={() => setTimeFilter('week')}
              className={`px-3 py-1.5 rounded-lg font-bold transition cursor-pointer ${
                timeFilter === 'week' ? 'bg-indigo-600 text-white shadow-xs' : 'bg-white text-slate-600 hover:bg-slate-200/70 border border-slate-200'
              }`}
            >
              This Week
            </button>
            <button
              type="button"
              onClick={() => setTimeFilter('month')}
              className={`px-3 py-1.5 rounded-lg font-bold transition cursor-pointer ${
                timeFilter === 'month' ? 'bg-indigo-600 text-white shadow-xs' : 'bg-white text-slate-600 hover:bg-slate-200/70 border border-slate-200'
              }`}
            >
              This Month
            </button>
            <button
              type="button"
              onClick={() => setTimeFilter('all')}
              className={`px-3 py-1.5 rounded-lg font-bold transition cursor-pointer ${
                timeFilter === 'all' ? 'bg-indigo-600 text-white shadow-xs' : 'bg-white text-slate-600 hover:bg-slate-200/70 border border-slate-200'
              }`}
            >
              All Records ({records.length})
            </button>
            <button
              type="button"
              onClick={() => setTimeFilter('custom')}
              className={`px-3 py-1.5 rounded-lg font-bold transition cursor-pointer ${
                timeFilter === 'custom' ? 'bg-indigo-600 text-white shadow-xs' : 'bg-white text-slate-600 hover:bg-slate-200/70 border border-slate-200'
              }`}
            >
              Custom Range
            </button>
          </div>

          {/* Status Dropdown */}
          <div className="flex items-center gap-2">
            <span className="text-slate-500 font-bold">Status:</span>
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="bg-white border border-slate-200 rounded-lg px-2.5 py-1.5 font-medium text-slate-700 focus:outline-none focus:ring-1 focus:ring-indigo-500"
            >
              <option value="all">All Statuses</option>
              <option value="verified">Verified School Location</option>
              <option value="late">Late Arrival</option>
              <option value="early">Early Departure</option>
              <option value="violation">Location Violations</option>
            </select>
          </div>
        </div>

        {/* Custom Range Picker */}
        {timeFilter === 'custom' && (
          <div className="p-3 bg-indigo-50/60 border-b border-indigo-100 flex flex-wrap items-center gap-3 text-xs">
            <span className="font-bold text-indigo-900">Date Range:</span>
            <input
              type="date"
              value={customStartDate}
              onChange={(e) => setCustomStartDate(e.target.value)}
              className="bg-white border border-indigo-200 rounded-lg px-2.5 py-1 text-slate-800"
            />
            <span className="text-slate-500">to</span>
            <input
              type="date"
              value={customEndDate}
              onChange={(e) => setCustomEndDate(e.target.value)}
              className="bg-white border border-indigo-200 rounded-lg px-2.5 py-1 text-slate-800"
            />
          </div>
        )}

        {/* Attendance Records Table */}
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="bg-slate-100/80 text-slate-600 font-bold border-b border-slate-200 uppercase tracking-wider text-[10px]">
                <th className="py-3 px-4">Date</th>
                <th className="py-3 px-4">Clock In</th>
                <th className="py-3 px-4">Clock In Location</th>
                <th className="py-3 px-4">Clock Out</th>
                <th className="py-3 px-4">Clock Out Location</th>
                <th className="py-3 px-4">Punctuality Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 bg-white">
              {filteredRecords.map((rec) => (
                <tr key={rec.id} className="hover:bg-slate-50/70 transition">
                  <td className="py-3 px-4 font-mono font-bold text-slate-900">
                    {rec.date}
                    {rec.date === todayStr && (
                      <span className="ml-1.5 px-1.5 py-0.5 bg-indigo-100 text-indigo-700 rounded text-[9px] font-bold">Today</span>
                    )}
                  </td>

                  {/* Clock In */}
                  <td className="py-3 px-4">
                    <span className="font-mono font-bold text-slate-800 block">
                      {rec.clockInTime ? formatTimeAMPM(rec.clockInTime) : rec.signInTime ? formatTimeAMPM(rec.signInTime) : '--:--'}
                    </span>
                    {rec.isLate ? (
                      <span className="text-[10px] text-rose-600 font-bold">Late (+{rec.lateMinutes} mins)</span>
                    ) : (
                      <span className="text-[10px] text-emerald-600 font-medium">On time</span>
                    )}
                  </td>

                  {/* Clock In Location */}
                  <td className="py-3 px-4">
                    {rec.clockInLocationStatus === 'verified' ? (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200 text-[10px] font-bold">
                        <ShieldCheck className="w-3 h-3 text-emerald-600" />
                        <span>Verified School Location</span>
                      </span>
                    ) : rec.clockInLocationStatus === 'outside_location' ? (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-rose-50 text-rose-700 border border-rose-200 text-[10px] font-bold">
                        <AlertTriangle className="w-3 h-3 text-rose-600" />
                        <span>Outside Allowed ({formatDistance(rec.clockInDistanceMeters)})</span>
                      </span>
                    ) : rec.clockInLocationStatus === 'any_location' ? (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-blue-50 text-blue-700 border border-blue-200 text-[10px] font-bold">
                        <MapPin className="w-3 h-3 text-blue-600" />
                        <span>Any Location Mode</span>
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-slate-100 text-slate-600 text-[10px] font-bold">
                        <span>Recorded Online</span>
                      </span>
                    )}
                  </td>

                  {/* Clock Out */}
                  <td className="py-3 px-4">
                    <span className="font-mono font-bold text-slate-800 block">
                      {rec.clockOutTime ? formatTimeAMPM(rec.clockOutTime) : '--:--'}
                    </span>
                    {rec.isEarlyDeparture ? (
                      <span className="text-[10px] text-amber-600 font-bold">Left early (-{rec.earlyDepartureMinutes} mins)</span>
                    ) : rec.clockOutTime ? (
                      <span className="text-[10px] text-emerald-600 font-medium">Completed</span>
                    ) : null}
                  </td>

                  {/* Clock Out Location */}
                  <td className="py-3 px-4">
                    {!rec.clockOutTime ? (
                      <span className="text-slate-400 font-mono text-[11px]">Not clocked out</span>
                    ) : rec.clockOutLocationStatus === 'verified' ? (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200 text-[10px] font-bold">
                        <ShieldCheck className="w-3 h-3 text-emerald-600" />
                        <span>Verified School Location</span>
                      </span>
                    ) : rec.clockOutLocationStatus === 'outside_location' ? (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-rose-50 text-rose-700 border border-rose-200 text-[10px] font-bold">
                        <AlertTriangle className="w-3 h-3 text-rose-600" />
                        <span>Outside Allowed ({formatDistance(rec.clockOutDistanceMeters)})</span>
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-blue-50 text-blue-700 border border-blue-200 text-[10px] font-bold">
                        <MapPin className="w-3 h-3 text-blue-600" />
                        <span>Any Location Mode</span>
                      </span>
                    )}
                  </td>

                  {/* Punctuality Status */}
                  <td className="py-3 px-4">
                    {rec.attendanceStatus === 'on_leave' ? (
                      <span className="px-2 py-1 bg-purple-100 text-purple-800 rounded-lg text-[10px] font-black">
                        On Approved Leave
                      </span>
                    ) : rec.isLate ? (
                      <span className="px-2 py-1 bg-rose-100 text-rose-800 rounded-lg text-[10px] font-black">
                        Late Arrival
                      </span>
                    ) : rec.isEarlyDeparture ? (
                      <span className="px-2 py-1 bg-amber-100 text-amber-800 rounded-lg text-[10px] font-black">
                        Early Departure
                      </span>
                    ) : (
                      <span className="px-2 py-1 bg-emerald-100 text-emerald-800 rounded-lg text-[10px] font-black">
                        Present & On Time
                      </span>
                    )}

                    {Boolean(rec.locationViolationAlert || rec.clockInLocationStatus === 'outside_location' || rec.clockOutLocationStatus === 'outside_location') && (
                      <span className="inline-flex items-center gap-1 mt-1 px-1.5 py-0.5 bg-rose-50 text-rose-700 border border-rose-200 rounded text-[9px] font-black block w-fit">
                        <AlertTriangle className="w-2.5 h-2.5 text-rose-600" />
                        <span>Flagged Outside</span>
                      </span>
                    )}
                  </td>
                </tr>
              ))}

              {filteredRecords.length === 0 && (
                <tr>
                  <td colSpan={6} className="text-center py-12 text-slate-400 font-mono text-xs">
                    {loading ? 'Loading attendance logs...' : 'No attendance records found matching the filter criteria.'}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* 3. Real-Time Feedback Modal */}
      {feedbackModal && feedbackModal.isOpen && (
        <div className="fixed inset-0 z-50 bg-slate-950/85 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-slate-900 border border-slate-700/80 w-full max-w-lg rounded-2xl p-6 space-y-4 shadow-2xl text-white animate-fadeIn">
            <div className="text-center space-y-2">
              <div className={`w-14 h-14 mx-auto rounded-full flex items-center justify-center ${
                feedbackModal.error && !feedbackModal.distanceMeters
                  ? 'bg-rose-950 text-rose-400 border border-rose-800'
                  : feedbackModal.locationStatus === 'outside_location'
                  ? 'bg-amber-950 text-amber-400 border border-amber-800'
                  : 'bg-emerald-950 text-emerald-400 border border-emerald-800'
              }`}>
                {feedbackModal.error && !feedbackModal.distanceMeters ? (
                  <AlertCircle className="w-8 h-8" />
                ) : feedbackModal.locationStatus === 'outside_location' ? (
                  <AlertTriangle className="w-8 h-8" />
                ) : (
                  <CheckCircle2 className="w-8 h-8" />
                )}
              </div>

              <h3 className="text-base sm:text-lg font-black tracking-tight uppercase">
                {feedbackModal.title}
              </h3>
            </div>

            {feedbackModal.error && !feedbackModal.distanceMeters ? (
              <div className="p-4 bg-rose-950/50 border border-rose-800/60 rounded-xl space-y-1.5 text-xs text-rose-200">
                <p className="font-bold flex items-center gap-1.5 text-rose-300">
                  <AlertCircle className="w-4 h-4 text-rose-400" />
                  <span>Verification Notice</span>
                </p>
                <p className="leading-relaxed">{feedbackModal.error}</p>
              </div>
            ) : (
              <div className="bg-slate-950/80 border border-slate-800 rounded-xl p-4 space-y-3 font-mono text-xs">
                {/* Time */}
                <div className="flex justify-between items-center border-b border-slate-800 pb-2">
                  <span className="text-slate-400">Time:</span>
                  <strong className="text-white text-sm">{feedbackModal.timeStr}</strong>
                </div>

                {/* Admin Workplace */}
                <div className="border-b border-slate-800 pb-2.5 space-y-1 font-sans">
                  <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block">Admin Workplace:</span>
                  <p className="text-slate-200 font-medium text-xs leading-relaxed">
                    {feedbackModal.adminWorkplace}
                  </p>
                </div>

                {/* Staff Current Location */}
                <div className="border-b border-slate-800 pb-2.5 space-y-1">
                  <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block font-sans">Staff Current Location:</span>
                  {feedbackModal.staffLatitude && feedbackModal.staffLongitude ? (
                    <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between text-slate-200 text-xs gap-1">
                      <span>
                        Lat: {feedbackModal.staffLatitude.toFixed(5)}, Lon: {feedbackModal.staffLongitude.toFixed(5)}
                        {feedbackModal.staffAccuracy !== undefined && (
                          <span className="text-slate-400 text-[11px] block sm:inline sm:ml-1.5">
                            (Accuracy: ±{Math.round(feedbackModal.staffAccuracy)}m)
                          </span>
                        )}
                      </span>
                      <a
                        href={`https://www.google.com/maps?q=${feedbackModal.staffLatitude},${feedbackModal.staffLongitude}`}
                        target="_blank"
                        rel="noreferrer"
                        className="text-indigo-400 hover:text-indigo-300 underline text-[11px] font-sans inline-flex items-center gap-1"
                      >
                        <MapPin className="w-3 h-3" />
                        <span>View Map</span>
                      </a>
                    </div>
                  ) : (
                    <span className="text-slate-400 italic">Coordinates unrecorded</span>
                  )}
                </div>

                {/* Distance to Workplace */}
                <div className="flex justify-between items-center border-b border-slate-800 pb-2">
                  <span className="text-slate-400 font-sans">Distance to Workplace:</span>
                  <strong className="text-slate-100 text-sm">
                    {feedbackModal.distanceMeters !== undefined ? formatDistance(feedbackModal.distanceMeters) : '--'}
                  </strong>
                </div>

                {/* Allowed Radius */}
                <div className="flex justify-between items-center border-b border-slate-800 pb-2">
                  <span className="text-slate-400 font-sans">Allowed Radius:</span>
                  <strong className="text-slate-200">
                    {feedbackModal.allowedRadiusMeters || config.allowedRadiusMeters || 200} meters
                  </strong>
                </div>

                {/* Location Status */}
                <div className="flex justify-between items-center border-b border-slate-800 pb-2">
                  <span className="text-slate-400 font-sans">Location Status:</span>
                  <strong className={`flex items-center gap-1.5 font-bold ${
                    feedbackModal.locationStatus === 'verified'
                      ? 'text-emerald-400'
                      : feedbackModal.locationStatus === 'outside_location'
                      ? 'text-rose-400'
                      : 'text-indigo-400'
                  }`}>
                    {feedbackModal.locationStatus === 'verified' && <CheckCircle2 className="w-4 h-4 text-emerald-400" />}
                    {feedbackModal.locationStatus === 'outside_location' && <AlertTriangle className="w-4 h-4 text-rose-400" />}
                    <span>
                      {feedbackModal.locationStatus === 'verified' ? 'Allowed Location' :
                       feedbackModal.locationStatus === 'outside_location' ? 'Outside Allowed Location' :
                       'Any Location Mode'}
                    </span>
                  </strong>
                </div>

                {/* Warning Callout Box for Outside Allowed Location (Requirement 10) */}
                {feedbackModal.locationStatus === 'outside_location' && (
                  <div className="p-3.5 bg-rose-950/70 border border-rose-800/80 rounded-xl space-y-1.5 text-xs text-rose-200 font-sans">
                    <p className="font-black flex items-center gap-1.5 text-rose-300 uppercase tracking-wide text-[11px]">
                      <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0" />
                      <span>FLAGGED LOCATION VIOLATION</span>
                    </p>
                    <p className="text-xs leading-relaxed text-rose-100">
                      You are currently {feedbackModal.distanceMeters !== undefined ? formatDistance(feedbackModal.distanceMeters) : 'outside'} from the configured workplace. Your current GPS location does not fall within the allowed workplace perimeter. This attendance event has been flagged for administrative review.
                    </p>
                  </div>
                )}

                {/* Early Departure / Late Status */}
                {feedbackModal.action === 'clock_out' && feedbackModal.isEarly && (
                  <div className="flex justify-between items-center text-amber-400 pt-1 font-sans">
                    <span>Departure Status:</span>
                    <strong className="font-bold">Early Departure (-{feedbackModal.earlyMinutes} mins)</strong>
                  </div>
                )}
                {feedbackModal.action === 'clock_in' && feedbackModal.isLate && (
                  <div className="flex justify-between items-center text-rose-400 pt-1 font-sans">
                    <span>Lateness Status:</span>
                    <strong className="font-bold">Late Arrival (+{feedbackModal.lateMinutes} mins)</strong>
                  </div>
                )}
              </div>
            )}

            <button
              type="button"
              onClick={() => setFeedbackModal(null)}
              className="w-full py-3 bg-indigo-600 hover:bg-indigo-500 text-white rounded-xl font-bold text-xs transition cursor-pointer shadow-md"
            >
              Close Confirmation
            </button>
          </div>
        </div>
      )}
    </div>
  );
};

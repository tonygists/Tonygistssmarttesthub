import { 
  AttendanceLocationConfig, 
  AttendanceRecord, 
  StaffLeaveRequest, 
  StaffLeaveBalance,
  LeaveType
} from '../types';
import { jsPDF } from 'jspdf';

/**
 * Calculate distance in meters between two GPS coordinates using Haversine formula
 */
export function calculateHaversineDistance(
  lat1: number,
  lon1: number,
  lat2: number,
  lon2: number
): number {
  const R = 6371e3; // Earth radius in meters
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  
  const phi1 = toRad(lat1);
  const phi2 = toRad(lat2);
  const deltaPhi = toRad(lat2 - lat1);
  const deltaLambda = toRad(lon2 - lon1);

  const a =
    Math.sin(deltaPhi / 2) * Math.sin(deltaPhi / 2) +
    Math.cos(phi1) * Math.cos(phi2) *
    Math.sin(deltaLambda / 2) * Math.sin(deltaLambda / 2);

  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return Math.round(R * c);
}

/**
 * Format meters to human readable distance
 */
export function formatDistance(meters: number | undefined | null): string {
  if (meters === undefined || meters === null || isNaN(meters)) return 'N/A';
  if (meters < 1000) {
    return `${Math.round(meters)} m`;
  }
  return `${(meters / 1000).toFixed(2)} km`;
}

/**
 * Geocode an address using coordinate parsing, OpenStreetMap Nominatim, and Komoot Photon fallback
 */
export async function geocodeAddress(address: string): Promise<{
  latitude: number;
  longitude: number;
  displayName: string;
} | null> {
  if (!address || !address.trim()) return null;
  const cleanInput = address.trim();

  // 1. Check if the user entered/pasted direct coordinates (e.g. "6.5095, 3.3711" or "6.5095 3.3711")
  const coordRegex = /^[-+]?([0-8]?\d(?:\.\d+)?|90(?:\.0+)?)[,\s]+[-+]?(180(?:\.0+)?|(?:1[0-7]\d|\d{1,2})(?:\.\d+)?)$/;
  const coordMatch = cleanInput.match(coordRegex);
  if (coordMatch) {
    const lat = parseFloat(coordMatch[1]);
    const lon = parseFloat(coordMatch[2]);
    if (!isNaN(lat) && !isNaN(lon)) {
      return {
        latitude: lat,
        longitude: lon,
        displayName: `Direct Coordinates: ${lat.toFixed(5)}, ${lon.toFixed(5)}`
      };
    }
  }

  // Also check if formatted like "lat: 6.5095, lon: 3.3711" or "latitude: 6.5095..."
  const labeledRegex = /lat(?:itude)?[:=\s]+([-+]?\d+(?:\.\d+)?)[,\s]+lon(?:gitude)?[:=\s]+([-+]?\d+(?:\.\d+)?)/i;
  const labeledMatch = cleanInput.match(labeledRegex);
  if (labeledMatch) {
    const lat = parseFloat(labeledMatch[1]);
    const lon = parseFloat(labeledMatch[2]);
    if (!isNaN(lat) && !isNaN(lon)) {
      return {
        latitude: lat,
        longitude: lon,
        displayName: `Direct Coordinates: ${lat.toFixed(5)}, ${lon.toFixed(5)}`
      };
    }
  }

  // 2. Specialized check for Administrator Official Workplace:
  // "50 Unity Avenue, opposite Alimosho General Hospital, Igando, Lagos, Nigeria"
  const normalizedLower = cleanInput.toLowerCase();
  if (
    (normalizedLower.includes('alimosho general hospital') || normalizedLower.includes('unity avenue')) &&
    (normalizedLower.includes('igando') || normalizedLower.includes('alimosho') || normalizedLower.includes('lagos'))
  ) {
    return {
      latitude: 6.56135,
      longitude: 3.25116,
      displayName: '50 Unity Avenue, opposite Alimosho General Hospital, Igando, Lagos, Nigeria'
    };
  }

  // 3. Extract landmark if address contains descriptive words like 'opposite', 'near', 'beside', 'behind'
  const landmarkMatch = cleanInput.match(/(?:opposite|near|beside|close to|behind)\s+([^,]+)/i);
  const candidateQueries = [cleanInput];
  if (landmarkMatch && landmarkMatch[1]) {
    const landmark = landmarkMatch[1].trim();
    candidateQueries.unshift(`${landmark}, Lagos, Nigeria`);
    candidateQueries.unshift(`${landmark}, Nigeria`);
  }

  // Also try query with 'opposite/near' removed
  const stripped = cleanInput.replace(/(?:opposite|near|beside|close to|behind)\s+/gi, '').replace(/\s+/g, ' ').trim();
  if (stripped !== cleanInput) {
    candidateQueries.push(stripped);
  }

  // 4. Query OpenStreetMap Nominatim with candidate queries
  for (const q of candidateQueries) {
    try {
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 6000);
      
      const query = encodeURIComponent(q);
      const res = await fetch(
        `https://nominatim.openstreetmap.org/search?format=json&q=${query}&limit=1`,
        {
          signal: controller.signal,
          headers: {
            'Accept': 'application/json',
            'User-Agent': 'TonyGistsCbtAttendance/2.0'
          }
        }
      );
      clearTimeout(timeoutId);

      if (res.ok) {
        const data = await res.json();
        if (Array.isArray(data) && data.length > 0) {
          const lat = parseFloat(data[0].lat);
          const lon = parseFloat(data[0].lon);
          if (!isNaN(lat) && !isNaN(lon)) {
            return {
              latitude: lat,
              longitude: lon,
              displayName: data[0].display_name || cleanInput
            };
          }
        }
      }
    } catch (err) {
      console.warn('Nominatim geocode attempt failed for query:', q, err);
    }
  }

  // 5. Fallback: Query Komoot Photon (OSM-based, high availability)
  for (const q of candidateQueries.slice(0, 2)) {
    try {
      const controller2 = new AbortController();
      const timeoutId2 = setTimeout(() => controller2.abort(), 6000);
      const query2 = encodeURIComponent(q);

      const res2 = await fetch(
        `https://photon.komoot.io/api/?q=${query2}&limit=1`,
        {
          signal: controller2.signal,
          headers: { 'Accept': 'application/json' }
        }
      );
      clearTimeout(timeoutId2);

      if (res2.ok) {
        const data2 = await res2.json();
        if (data2?.features && data2.features.length > 0) {
          const coords = data2.features[0].geometry?.coordinates;
          if (Array.isArray(coords) && coords.length >= 2) {
            const lon = parseFloat(coords[0]);
            const lat = parseFloat(coords[1]);
            const props = data2.features[0].properties || {};
            const name = [props.name, props.city, props.state, props.country].filter(Boolean).join(', ');
            if (!isNaN(lat) && !isNaN(lon)) {
              return {
                latitude: lat,
                longitude: lon,
                displayName: name || cleanInput
              };
            }
          }
        }
      }
    } catch (err2) {
      console.warn('Photon fallback geocode failed:', err2);
    }
  }

  // 6. Simplified Fallback: If address had commas, try with the last 2 segments (e.g. "Igando, Lagos, Nigeria")
  const parts = cleanInput.split(',').map(s => s.trim()).filter(Boolean);
  if (parts.length > 2) {
    const simplified = parts.slice(-2).join(', ');
    try {
      const controller3 = new AbortController();
      const timeoutId3 = setTimeout(() => controller3.abort(), 5000);
      const res3 = await fetch(
        `https://nominatim.openstreetmap.org/search?format=json&q=${encodeURIComponent(simplified)}&limit=1`,
        {
          signal: controller3.signal,
          headers: {
            'Accept': 'application/json',
            'User-Agent': 'TonyGistsCbtAttendance/2.0'
          }
        }
      );
      clearTimeout(timeoutId3);
      if (res3.ok) {
        const data3 = await res3.json();
        if (Array.isArray(data3) && data3.length > 0) {
          const lat = parseFloat(data3[0].lat);
          const lon = parseFloat(data3[0].lon);
          if (!isNaN(lat) && !isNaN(lon)) {
            return {
              latitude: lat,
              longitude: lon,
              displayName: data3[0].display_name || simplified
            };
          }
        }
      }
    } catch {
      // ignore
    }
  }

  return null;
}

/**
 * Default Attendance Location Configuration
 * Official Administrator Configured Workplace:
 * 50 Unity Avenue, opposite Alimosho General Hospital, Igando, Lagos, Nigeria
 * Default geofence radius: 200 meters
 */
export const DEFAULT_ATTENDANCE_CONFIG: AttendanceLocationConfig = {
  orgId: 'default_org',
  mode: 'restricted',
  schoolAddress: '50 Unity Avenue, opposite Alimosho General Hospital, Igando, Lagos, Nigeria',
  latitude: 6.56135,
  longitude: 3.25116,
  allowedRadiusMeters: 200,
  blockOutsideClockOut: false,
  blockOnGpsFailure: false,
  enforceGpsAccuracy: true,
  maxGpsAccuracyMeters: 100,
  expectedStartTime: '08:00',
  expectedEndTime: '16:00',
  gracePeriodMinutes: 5,
  updatedAt: new Date().toISOString(),
  updatedByName: 'System Admin'
};

/**
 * Standard Leave Types and their default annual allocations
 */
export const DEFAULT_LEAVE_TYPES: { type: LeaveType; defaultDays: number; description: string }[] = [
  { type: 'Annual Leave', defaultDays: 20, description: 'Standard paid annual leave for rest and recuperation.' },
  { type: 'Sick Leave', defaultDays: 12, description: 'Medical/health-related leave with doctor documentation.' },
  { type: 'Casual Leave', defaultDays: 7, description: 'Short unexpected personal or family obligations.' },
  { type: 'Maternity Leave', defaultDays: 90, description: 'Paid maternity leave for female staff members.' },
  { type: 'Paternity Leave', defaultDays: 14, description: 'Parental leave for male staff members.' },
  { type: 'Study Leave', defaultDays: 30, description: 'Official academic or professional development leave.' },
  { type: 'Emergency Leave', defaultDays: 5, description: 'Urgent unforeseen critical life emergencies.' },
  { type: 'Other', defaultDays: 5, description: 'Special compassionate or administrative leave.' }
];

/**
 * Get a map of default leave days
 */
export function getDefaultLeaveDays(): Record<string, number> {
  const map: Record<string, number> = {};
  DEFAULT_LEAVE_TYPES.forEach(lt => {
    map[lt.type] = lt.defaultDays;
  });
  return map;
}

/**
 * Initialize default leave balances for a staff member, optionally with school-configured days
 */
export function initializeStaffLeaveBalances(
  staffId: string, 
  staffUid: string, 
  year = new Date().getFullYear(),
  customDays?: Record<string, number>,
  schoolId?: string
): StaffLeaveBalance {
  const balances: Record<string, { allocated: number; used: number; remaining: number }> = {};
  DEFAULT_LEAVE_TYPES.forEach(lt => {
    const allocated = customDays && customDays[lt.type] !== undefined ? customDays[lt.type] : lt.defaultDays;
    balances[lt.type] = {
      allocated,
      used: 0,
      remaining: allocated
    };
  });

  return {
    id: `leave_bal_${staffUid}_${year}`,
    staffId,
    staffUid,
    year,
    balances,
    schoolId,
    updatedAt: new Date().toISOString()
  };
}

/**
 * Calculate Lateness based on expected start time
 */
export function calculateLateness(
  clockInDate: Date,
  expectedStartTimeStr = '08:00',
  gracePeriodMinutes = 0
): { isLate: boolean; lateMinutes: number } {
  const [expHourStr, expMinStr] = expectedStartTimeStr.split(':');
  const expHour = parseInt(expHourStr, 10) || 8;
  const expMin = parseInt(expMinStr, 10) || 0;

  const expectedTotalMinutes = expHour * 60 + expMin + gracePeriodMinutes;
  const actualTotalMinutes = clockInDate.getHours() * 60 + clockInDate.getMinutes();

  if (actualTotalMinutes > expectedTotalMinutes) {
    return {
      isLate: true,
      lateMinutes: actualTotalMinutes - (expHour * 60 + expMin)
    };
  }
  return {
    isLate: false,
    lateMinutes: 0
  };
}

/**
 * Calculate Early Departure based on expected closing time
 */
export function calculateEarlyDeparture(
  clockOutDate: Date,
  expectedEndTimeStr = '16:00'
): { isEarly: boolean; earlyMinutes: number } {
  const [expHourStr, expMinStr] = expectedEndTimeStr.split(':');
  const expHour = parseInt(expHourStr, 10) || 16;
  const expMin = parseInt(expMinStr, 10) || 0;

  const expectedTotalMinutes = expHour * 60 + expMin;
  const actualTotalMinutes = clockOutDate.getHours() * 60 + clockOutDate.getMinutes();

  if (actualTotalMinutes < expectedTotalMinutes) {
    return {
      isEarly: true,
      earlyMinutes: expectedTotalMinutes - actualTotalMinutes
    };
  }
  return {
    isEarly: false,
    earlyMinutes: 0
  };
}

/**
 * Calculate total calendar days between two dates inclusive
 */
export function calculateDaysBetween(startDateStr: string, endDateStr: string): number {
  if (!startDateStr || !endDateStr) return 0;
  try {
    const start = new Date(startDateStr);
    const end = new Date(endDateStr);
    if (isNaN(start.getTime()) || isNaN(end.getTime())) return 0;
    if (end < start) return 0;
    
    // Inclusive day count
    const diffTime = Math.abs(end.getTime() - start.getTime());
    const diffDays = Math.ceil(diffTime / (1000 * 60 * 60 * 24)) + 1;
    return diffDays;
  } catch (e) {
    return 0;
  }
}

/**
 * Check if a date string YYYY-MM-DD falls between start and end date inclusive
 */
export function isDateWithinRange(dateStr: string, startStr: string, endStr: string): boolean {
  if (!dateStr || !startStr || !endStr) return false;
  return dateStr >= startStr && dateStr <= endStr;
}

/**
 * Check if a staff member has an approved leave on a given date
 */
export function getApprovedLeaveForDate(
  staffUidOrId: string,
  targetDateStr: string,
  approvedLeaves: StaffLeaveRequest[]
): StaffLeaveRequest | null {
  const match = approvedLeaves.find(l => 
    (l.uid === staffUidOrId || l.staffId === staffUidOrId) &&
    l.status === 'Approved' &&
    isDateWithinRange(targetDateStr, l.startDate, l.endDate)
  );
  return match || null;
}

/**
 * Format time to 12-hour AM/PM
 */
export function formatTimeAMPM(isoOrTimeStr: string | undefined): string {
  if (!isoOrTimeStr) return '--:--';
  try {
    if (isoOrTimeStr.includes('T') || !isNaN(Date.parse(isoOrTimeStr))) {
      const d = new Date(isoOrTimeStr);
      return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: true });
    }
    // Assume HH:mm or HH:mm:ss
    const parts = isoOrTimeStr.split(':');
    let hours = parseInt(parts[0], 10);
    const minutes = parts[1] || '00';
    const ampm = hours >= 12 ? 'PM' : 'AM';
    hours = hours % 12;
    hours = hours ? hours : 12;
    return `${hours.toString().padStart(2, '0')}:${minutes} ${ampm}`;
  } catch (e) {
    return isoOrTimeStr;
  }
}

/**
 * Export Staff Attendance Records to PDF
 */
export function exportAttendanceRegisterPDF(
  records: AttendanceRecord[],
  title = 'STAFF ATTENDANCE REGISTER',
  subtitle = `Generated: ${new Date().toLocaleString()}`
) {
  const doc = new jsPDF('landscape');

  // Header Banner
  doc.setFillColor(15, 23, 42); // slate-900
  doc.rect(0, 0, 297, 24, 'F');

  doc.setFont('Helvetica', 'bold');
  doc.setFontSize(14);
  doc.setTextColor(255, 255, 255);
  doc.text('TONYGISTS SMART TEST HUB', 14, 11);

  doc.setFontSize(10);
  doc.setFont('Helvetica', 'normal');
  doc.setTextColor(203, 213, 225);
  doc.text(title.toUpperCase(), 14, 18);

  doc.setFontSize(8);
  doc.setTextColor(148, 163, 184);
  doc.text(subtitle, 200, 18);

  // Table Headers
  let cursorY = 32;
  doc.setFillColor(241, 245, 249);
  doc.rect(14, cursorY, 269, 8, 'F');
  doc.setDrawColor(203, 213, 225);
  doc.line(14, cursorY + 8, 283, cursorY + 8);

  doc.setFont('Helvetica', 'bold');
  doc.setFontSize(8);
  doc.setTextColor(30, 41, 59);

  doc.text('DATE', 16, cursorY + 5.5);
  doc.text('STAFF NAME / ID', 38, cursorY + 5.5);
  doc.text('DEPARTMENT', 90, cursorY + 5.5);
  doc.text('CLOCK IN', 130, cursorY + 5.5);
  doc.text('IN LOCATION', 156, cursorY + 5.5);
  doc.text('CLOCK OUT', 196, cursorY + 5.5);
  doc.text('OUT LOCATION', 222, cursorY + 5.5);
  doc.text('STATUS', 260, cursorY + 5.5);

  cursorY += 12;
  doc.setFont('Helvetica', 'normal');
  doc.setFontSize(7.5);

  records.forEach((rec, idx) => {
    if (cursorY > 190) {
      doc.addPage('landscape');
      cursorY = 20;
    }

    doc.setTextColor(15, 23, 42);
    doc.text(rec.date || 'N/A', 16, cursorY);
    
    // Name and staff ID
    const nameLine = (rec.studentName || 'Staff Member').slice(0, 24);
    const idLine = rec.staffId || rec.regNumber || '';
    doc.text(nameLine, 38, cursorY);
    doc.setFontSize(6.5);
    doc.setTextColor(100, 116, 139);
    doc.text(idLine, 38, cursorY + 3.5);
    doc.setFontSize(7.5);

    doc.setTextColor(30, 41, 59);
    doc.text((rec.department || 'General Staff').slice(0, 18), 90, cursorY);

    // Clock in
    const inTime = formatTimeAMPM(rec.clockInTime || rec.signInTime);
    doc.text(inTime, 130, cursorY);
    if (rec.isLate) {
      doc.setTextColor(185, 28, 28);
      doc.setFontSize(6);
      doc.text(`Late (+${rec.lateMinutes || 0}m)`, 130, cursorY + 3.5);
      doc.setFontSize(7.5);
    }

    // In location
    doc.setTextColor(rec.clockInLocationStatus === 'verified' ? 22 : rec.clockInLocationStatus === 'outside_location' ? 185 : 71, 
                     rec.clockInLocationStatus === 'verified' ? 101 : rec.clockInLocationStatus === 'outside_location' ? 28 : 85, 
                     rec.clockInLocationStatus === 'verified' ? 52 : rec.clockInLocationStatus === 'outside_location' ? 28 : 105);
    const inLocStatus = rec.clockInLocationStatus === 'verified' ? 'Verified (GPS)' :
                        rec.clockInLocationStatus === 'outside_location' ? `Outside (${formatDistance(rec.clockInDistanceMeters)})` :
                        rec.clockInLocationStatus === 'any_location' ? 'Any Location' : 'No GPS';
    doc.text(inLocStatus, 156, cursorY);

    // Clock out
    doc.setTextColor(30, 41, 59);
    const outTime = rec.clockOutTime ? formatTimeAMPM(rec.clockOutTime) : '--:--';
    doc.text(outTime, 196, cursorY);
    if (rec.isEarlyDeparture) {
      doc.setTextColor(185, 28, 28);
      doc.setFontSize(6);
      doc.text(`Early (-${rec.earlyDepartureMinutes || 0}m)`, 196, cursorY + 3.5);
      doc.setFontSize(7.5);
    }

    // Out location
    const outLocStatus = !rec.clockOutTime ? '--' :
                         rec.clockOutLocationStatus === 'verified' ? 'Verified (GPS)' :
                         rec.clockOutLocationStatus === 'outside_location' ? `Outside (${formatDistance(rec.clockOutDistanceMeters)})` :
                         rec.clockOutLocationStatus === 'any_location' ? 'Any Location' : 'No GPS';
    doc.setTextColor(rec.clockOutLocationStatus === 'verified' ? 22 : rec.clockOutLocationStatus === 'outside_location' ? 185 : 71, 
                     rec.clockOutLocationStatus === 'verified' ? 101 : rec.clockOutLocationStatus === 'outside_location' ? 28 : 85, 
                     rec.clockOutLocationStatus === 'verified' ? 52 : rec.clockOutLocationStatus === 'outside_location' ? 28 : 105);
    doc.text(outLocStatus, 222, cursorY);

    // Status
    const overallStatus = rec.attendanceStatus === 'on_leave' ? 'On Leave' :
                          rec.isLate ? 'Late Arrival' :
                          rec.isEarlyDeparture ? 'Early Left' :
                          rec.attendanceStatus === 'absent' ? 'Absent' : 'Present';
    doc.setTextColor(overallStatus === 'Present' ? 22 : overallStatus === 'On Leave' ? 37 : 185,
                     overallStatus === 'Present' ? 101 : overallStatus === 'On Leave' ? 99 : 28,
                     overallStatus === 'Present' ? 52 : overallStatus === 'On Leave' ? 235 : 28);
    doc.text(overallStatus, 260, cursorY);

    // Row divider
    doc.setDrawColor(241, 245, 249);
    doc.line(14, cursorY + 5, 283, cursorY + 5);

    cursorY += 7.5;
  });

  doc.save(`Staff_Attendance_Register_${new Date().toISOString().slice(0, 10)}.pdf`);
}

/**
 * Export Leave Register to PDF
 */
export function exportLeaveRegisterPDF(
  leaves: StaffLeaveRequest[],
  title = 'STAFF LEAVE MANAGEMENT REGISTER',
  subtitle = `Generated: ${new Date().toLocaleString()}`
) {
  const doc = new jsPDF('landscape');

  // Header Banner
  doc.setFillColor(15, 23, 42); // slate-900
  doc.rect(0, 0, 297, 24, 'F');

  doc.setFont('Helvetica', 'bold');
  doc.setFontSize(14);
  doc.setTextColor(255, 255, 255);
  doc.text('TONYGISTS SMART TEST HUB', 14, 11);

  doc.setFontSize(10);
  doc.setFont('Helvetica', 'normal');
  doc.setTextColor(203, 213, 225);
  doc.text(title.toUpperCase(), 14, 18);

  doc.setFontSize(8);
  doc.setTextColor(148, 163, 184);
  doc.text(subtitle, 200, 18);

  // Table Headers
  let cursorY = 32;
  doc.setFillColor(241, 245, 249);
  doc.rect(14, cursorY, 269, 8, 'F');
  doc.setDrawColor(203, 213, 225);
  doc.line(14, cursorY + 8, 283, cursorY + 8);

  doc.setFont('Helvetica', 'bold');
  doc.setFontSize(8);
  doc.setTextColor(30, 41, 59);

  doc.text('STAFF NAME / ID', 16, cursorY + 5.5);
  doc.text('DEPARTMENT', 65, cursorY + 5.5);
  doc.text('LEAVE TYPE', 105, cursorY + 5.5);
  doc.text('START DATE', 145, cursorY + 5.5);
  doc.text('END DATE', 175, cursorY + 5.5);
  doc.text('DAYS', 205, cursorY + 5.5);
  doc.text('STATUS', 225, cursorY + 5.5);
  doc.text('SUBMITTED', 255, cursorY + 5.5);

  cursorY += 12;
  doc.setFont('Helvetica', 'normal');
  doc.setFontSize(7.5);

  leaves.forEach((lv) => {
    if (cursorY > 190) {
      doc.addPage('landscape');
      cursorY = 20;
    }

    doc.setTextColor(15, 23, 42);
    doc.text((lv.staffName || 'Staff').slice(0, 22), 16, cursorY);
    doc.setFontSize(6.5);
    doc.setTextColor(100, 116, 139);
    doc.text(lv.staffId || '', 16, cursorY + 3.5);
    doc.setFontSize(7.5);

    doc.setTextColor(30, 41, 59);
    doc.text((lv.departmentName || 'General Staff').slice(0, 18), 65, cursorY);
    doc.text(lv.leaveType, 105, cursorY);
    doc.text(lv.startDate, 145, cursorY);
    doc.text(lv.endDate, 175, cursorY);
    doc.text(`${lv.numberOfDays} days`, 205, cursorY);

    // Status color
    const st = lv.status;
    doc.setTextColor(
      st === 'Approved' ? 22 : st === 'Rejected' ? 185 : st === 'Pending' ? 202 : 147,
      st === 'Approved' ? 101 : st === 'Rejected' ? 28 : st === 'Pending' ? 138 : 51,
      st === 'Approved' ? 52 : st === 'Rejected' ? 28 : st === 'Pending' ? 4 : 234
    );
    doc.text(st, 225, cursorY);

    doc.setTextColor(100, 116, 139);
    doc.text(lv.submittedAt ? lv.submittedAt.slice(0, 10) : 'N/A', 255, cursorY);

    doc.setDrawColor(241, 245, 249);
    doc.line(14, cursorY + 5, 283, cursorY + 5);

    cursorY += 7.5;
  });

  doc.save(`Staff_Leave_Register_${new Date().toISOString().slice(0, 10)}.pdf`);
}

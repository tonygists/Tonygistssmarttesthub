export type OrganizationCategory = 
  | 'School' 
  | 'Company / Business' 
  | 'Government Agency' 
  | 'Training Institution' 
  | 'Church / Religious Organization' 
  | 'NGO / Non-Profit Organization' 
  | 'Other Organization';

export type UserRole = 
  | 'student' 
  | 'admin' 
  | 'super_admin' 
  | 'owner' 
  | 'hr_manager' 
  | 'dept_manager' 
  | 'training_manager' 
  | 'exam_officer' 
  | 'assessor' 
  | 'staff';

export interface R2FileMetadata {
  storageProvider: 'cloudflare-r2';
  bucketName?: string;
  objectKey: string;
  fileName: string;
  contentType: string;
  size: number;
  uploadedAt: string;
  uploadedBy?: string;
  downloadUrl: string;
}

export interface CBTUser {
  uid: string;
  name: string;
  email: string;
  role: UserRole;
  regNumber?: string;
  staffId?: string;
  department?: string;
  departmentId?: string;
  jobPosition?: string;
  rank?: string;
  gradeLevel?: string;
  employmentDate?: string;
  employmentStatus?: 'Active' | 'Inactive' | 'On Leave' | 'Terminated';
  passportPhoto?: string;
  passportPhotoMetadata?: R2FileMetadata;
  phone?: string;
  emergencyContactName?: string;
  emergencyContactPhone?: string;
  address?: string;
  bloodGroup?: string;
  signature?: string;
  signatureMetadata?: R2FileMetadata;
  lastIdCardEditAt?: string;
  joinedAt: string;
  registeredByAdminId?: string;
  registeredByAdminEmail?: string;
  schoolId?: string; // id of the school or organization
  schoolName?: string; // name of the school or organization
  orgId?: string;
  orgName?: string;
  orgCategory?: OrganizationCategory;
  approvalStatus?: 'pending' | 'approved' | 'declined' | 'rejected' | 'terminated';
  level?: string;
  academicSession?: string;
  promotionStatus?: 'Pending' | 'Promoted' | 'Repeating' | 'Graduated' | 'Withdrawn' | 'Transferred';
  permissions?: string[];
}

export interface ExamTargetAudience {
  type: 'all' | 'schools' | 'students' | 'staff';
  schoolIds?: string[];
  studentIds?: string[];
  staffIds?: string[];
}

export interface School {
  id: string;
  name: string;
  email?: string;
  phone?: string;
  address?: string;
  website?: string;
  principalName?: string;
  motto?: string;
  primaryColor?: string;
  logo?: string;
  logoMetadata?: R2FileMetadata;
  status: 'active' | 'inactive';
  code: string;
  category?: OrganizationCategory;
  createdAt?: string;
  prefix?: string;
}

export interface Exam {
  id: string;
  title: string;
  description: string;
  durationMinutes: number;
  passingScore: number; // e.g. 50
  createdAt: string;
  creatorId: string;
  isActive: boolean;
  questionsCount?: number;
  targetAudience?: ExamTargetAudience;
  assignedStudentUids?: string[]; // student UIDs targeted for this exam (who can see/take it)
  assignedEmails?: string[]; // student emails targeted for this exam
  resultDisplayMode?: 'immediate' | 'hidden' | 'scheduled'; // immediate, hidden, scheduled
  resultReleaseTime?: string; // scheduled ISO timestamp of release
  startTime?: string; // schedule start time/date
  endTime?: string; // schedule end time/date
  
  // Security and Proctoring Settings
  isFullScreen?: boolean;
  isCameraEnabled?: boolean;
  isLocationEnabled?: boolean;
  isMicrophoneEnabled?: boolean;
  isProctored?: boolean;
  proctoringConfig?: {
    identityVerification?: boolean;
    webcamMonitoring?: boolean;
    microphoneMonitoring?: boolean;
    screenRecording?: boolean;
    browserLockdown?: boolean;
    aiInvigilators?: boolean;
    sessionRecordings?: boolean;
  };
  barcodeRequirement?: 'none' | 'optional' | 'mandatory';
}

export interface Question {
  id: string;
  text: string;
  type?: 'objective' | 'theory';
  options?: string[]; // exactly 4 choices (not required for theory)
  correctOption?: 'A' | 'B' | 'C' | 'D'; // correct choice (not required for theory)
  correctAnswerText?: string; // correct response criteria or solution for theory
  explanation?: string;
  points: number;
  assignedStudentUids?: string[]; // student UIDs targeted for this question
  assignedEmails?: string[]; // student emails targeted for this question
  publishImmediately?: boolean; // toggle to publish immediately or schedule
  publishAt?: string; // time and date at which to publish the question
  readingTime?: number; // reading/answering time in seconds for this question
  isPrivate?: boolean; // optional indicator if the question is private/draft
  status?: 'live' | 'scheduled' | 'private'; // status representation of the question
}

export interface ExamResult {
  id: string;
  studentId: string;
  studentName: string;
  studentEmail: string;
  examId: string;
  examTitle: string;
  score: number;
  maxScore: number;
  percentage: number;
  submittedAt: string;
  passed: boolean;
  responses?: Record<string, string>; // questionId -> answer (A/B/C/D or student response text for essay)
  isTranscriptShared?: boolean; // toggle from admin to share verified transcript with student
  feedbackShared?: string; // special review or response remarks from admin
  schoolId?: string;
  schoolName?: string;
  schoolLogo?: string;
  schoolAddress?: string;
  schoolPhone?: string;
  schoolEmail?: string;
  schoolWebsite?: string;
  principalName?: string;
  includeSchoolBranding?: boolean;
  studentRegNumber?: string;
  resultDisplayMode?: 'immediate' | 'hidden' | 'scheduled';
  resultReleaseTime?: string;
  status?: 'completed' | 'terminated';
  terminated?: boolean;
  terminationReason?: string;
  securityViolationsCount?: number;
  terminatedAt?: string;
}

export type AttendanceVerificationStatus = 
  | 'verified' 
  | 'outside_location' 
  | 'any_location' 
  | 'permission_denied' 
  | 'gps_unavailable';

export type AttendancePresenceStatus = 
  | 'present' 
  | 'absent' 
  | 'on_leave' 
  | 'late' 
  | 'early_departure';

export interface AttendanceRecord {
  id: string;
  date: string; // YYYY-MM-DD
  studentId: string;
  studentName: string;
  studentEmail: string;
  signInTime: string;
  status: 'online' | 'offline';
  userType?: 'student' | 'staff';
  role?: string;
  staffId?: string;
  regNumber?: string;
  department?: string;
  jobPosition?: string;
  schoolId?: string;
  schoolName?: string;
  orgId?: string;

  // Staff Device Location Verification & Timings
  clockInTime?: string; // ISO string or HH:mm:ss
  clockInLatitude?: number;
  clockInLongitude?: number;
  clockInAccuracyMeters?: number;
  clockInLocationStatus?: AttendanceVerificationStatus;
  clockInDistanceMeters?: number;
  clockInAddress?: string;
  clockInDeviceInfo?: string;
  
  clockOutTime?: string; // ISO string or HH:mm:ss
  clockOutLatitude?: number;
  clockOutLongitude?: number;
  clockOutAccuracyMeters?: number;
  clockOutLocationStatus?: AttendanceVerificationStatus;
  clockOutDistanceMeters?: number;
  clockOutAddress?: string;
  clockOutDeviceInfo?: string;

  // Configured Workplace Reference at Clock Event
  configuredWorkplaceAddress?: string;
  configuredWorkplaceLatitude?: number;
  configuredWorkplaceLongitude?: number;
  allowedRadiusMeters?: number;
  serverValidated?: boolean;

  // Attendance Status Flags
  attendanceStatus?: AttendancePresenceStatus;
  isLate?: boolean;
  lateMinutes?: number;
  isEarlyDeparture?: boolean;
  earlyDepartureMinutes?: number;

  // Location Policy Mode Used
  locationMode?: 'restricted' | 'any';
  locationViolationAlert?: boolean;
  locationViolationNotes?: string;

  // Leave Integration
  leaveRecordId?: string;
  leaveType?: string;

  // Admin Corrections & Audit
  adminCorrectionNotes?: string;
  adminCorrectedBy?: string;
  adminCorrectedAt?: string;
}

export interface AttendanceLocationConfig {
  id?: string;
  orgId: string;
  schoolId?: string;
  mode: 'restricted' | 'any'; // Option 1 vs Option 2
  schoolAddress: string;
  latitude: number;
  longitude: number;
  allowedRadiusMeters: number; // default 200 meters
  blockOutsideClockOut?: boolean; // block clock-out if outside allowed radius
  blockOnGpsFailure?: boolean; // block clock-out if GPS cannot be verified
  enforceGpsAccuracy?: boolean; // enforce maximum GPS accuracy threshold
  maxGpsAccuracyMeters?: number; // threshold e.g. 100 meters
  expectedStartTime: string; // HH:mm format e.g. "08:00"
  expectedEndTime: string; // HH:mm format e.g. "16:00"
  gracePeriodMinutes?: number; // e.g. 5
  updatedAt: string;
  updatedBy?: string;
  updatedByName?: string;
}

export interface AttendanceLocationAlert {
  id: string;
  attendanceId: string;
  staffId: string;
  staffName: string;
  staffEmail: string;
  department?: string;
  action: 'clock_in' | 'clock_out';
  date: string;
  time: string;
  configuredAddress: string;
  configuredLatitude: number;
  configuredLongitude: number;
  detectedLatitude: number;
  detectedLongitude: number;
  detectedDistanceMeters: number;
  allowedRadiusMeters: number;
  status: 'active' | 'reviewed' | 'dismissed';
  notes?: string;
  createdAt: string;
  schoolId?: string;
  orgId?: string;
}

export type LeaveType = 
  | 'Annual Leave'
  | 'Sick Leave'
  | 'Casual Leave'
  | 'Maternity Leave'
  | 'Paternity Leave'
  | 'Study Leave'
  | 'Emergency Leave'
  | 'Other';

export type LeaveStatus = 
  | 'Pending'
  | 'Approved'
  | 'Rejected'
  | 'Modification Requested'
  | 'Cancelled';

export interface StaffLeaveRequest {
  id: string;
  staffId: string; // Staff member code/ID
  staffMemberId?: string; // staff collection document ID
  uid: string; // linked user auth UID
  staffName: string;
  staffEmail: string;
  departmentId?: string;
  departmentName: string;
  jobPosition?: string;
  leaveType: LeaveType;
  startDate: string; // YYYY-MM-DD
  endDate: string; // YYYY-MM-DD
  numberOfDays: number;
  reason: string;
  supportingDocumentUrl?: string; // Base64 data URL or storage URL
  supportingDocumentName?: string;
  supportingDocumentType?: string;
  status: LeaveStatus;
  adminComments?: string;
  modificationRequestNote?: string;
  submittedAt: string;
  reviewedAt?: string;
  reviewedBy?: string;
  reviewedByName?: string;
  schoolId?: string;
  schoolName?: string;
  orgId?: string;
}

export interface StaffLeaveBalance {
  id: string;
  staffId: string;
  staffUid: string;
  staffName?: string;
  year: number;
  balances: Record<string, { allocated: number; used: number; remaining: number }>;
  updatedAt: string;
  schoolId?: string;
  orgId?: string;
}

export interface SchoolLeaveConfig {
  id: string; // schoolId or 'default'
  schoolId: string;
  schoolName: string;
  leaveDays: Record<string, number>; // maps LeaveType string to number of days
  notes?: string;
  updatedAt: string;
  updatedBy?: string;
  updatedByName?: string;
}

export interface StaffNotificationItem {
  id: string;
  recipientUid?: string;
  recipientRole?: 'staff' | 'admin' | 'all';
  recipientEmail?: string;
  title: string;
  message: string;
  type: 'leave' | 'attendance' | 'alert' | 'general';
  referenceId?: string;
  read: boolean;
  createdAt: string;
  schoolId?: string;
  orgId?: string;
}

export interface AttendanceAuditLog {
  id: string;
  attendanceId: string;
  staffId: string;
  staffName: string;
  date: string;
  action: 'create' | 'update' | 'correction' | 'delete';
  previousState?: any;
  newState?: any;
  reason: string;
  performedBy: string;
  performedByName: string;
  timestamp: string;
}

export interface PoolQuestion {
  id: string;
  subject: string;
  text: string;
  options: string[]; // exactly 4 items
  correctOption: 'A' | 'B' | 'C' | 'D';
  createdAt: string;
}

export interface EducationLevelGroup {
  category: string;
  levels: string[];
}

export const EDUCATION_LEVEL_GROUPS: EducationLevelGroup[] = [
  {
    category: 'Early Childhood Education',
    levels: [
      'Daycare / Creche',
      'Playgroup',
      'Pre-Nursery',
      'Nursery 1',
      'Nursery 2',
      'Kindergarten 1',
      'Kindergarten 2'
    ]
  },
  {
    category: 'Primary School',
    levels: [
      'Primary 1',
      'Primary 2',
      'Primary 3',
      'Primary 4',
      'Primary 5',
      'Primary 6'
    ]
  },
  {
    category: 'Junior Secondary School',
    levels: [
      'JSS 1',
      'JSS 2',
      'JSS 3'
    ]
  },
  {
    category: 'Senior Secondary School',
    levels: [
      'SS 1',
      'SS 2',
      'SS 3'
    ]
  },
  {
    category: 'Higher Education',
    levels: [
      'ND 1',
      'ND 2',
      'HND 1',
      'HND 2',
      '100 Level',
      '200 Level',
      '300 Level',
      '400 Level',
      '500 Level',
      '600 Level',
      'Postgraduate'
    ]
  }
];

export const ALL_EDUCATION_LEVELS: string[] = EDUCATION_LEVEL_GROUPS.flatMap((g) => g.levels);

export const generateStaffIdNumber = (seqIndex: number = 1): string => {
  const year = new Date().getFullYear();
  const padded = seqIndex.toString().padStart(6, '0');
  return `TG/STF/${year}/${padded}`;
};

export const generateStudentIdNumber = (seqIndex: number = 529636): string => {
  const year = new Date().getFullYear();
  const padded = seqIndex.toString().padStart(6, '0');
  return `TG/STU/${year}/${padded}`;
};

export function isStudentEligibleForExam(
  exam: Exam,
  studentUid: string,
  studentEmail: string,
  studentSchoolId?: string,
  studentSchoolName?: string,
  studentOrgId?: string,
  schoolsList?: any[]
): boolean {
  if (!exam.isActive) return false;

  const audience = exam.targetAudience;

  // Staff-only exams are not accessible to students
  if (audience?.type === 'staff') {
    return false;
  }

  // Available to All
  if (!audience || audience.type === 'all') {
    if (!audience && exam.assignedStudentUids && exam.assignedStudentUids.length > 0) {
      const isUidMatch = exam.assignedStudentUids.includes(studentUid);
      const isEmailMatch = exam.assignedEmails && exam.assignedEmails.map(e => e.toLowerCase()).includes((studentEmail || '').toLowerCase());
      return isUidMatch || !!isEmailMatch;
    }
    return true;
  }

  // Schools Only
  if (audience.type === 'schools') {
    const targetSchools = audience.schoolIds || [];
    if (targetSchools.length === 0) return false;

    const sId = (studentSchoolId || '').toLowerCase().trim();
    const sName = (studentSchoolName || '').toLowerCase().trim();
    const sOrg = (studentOrgId || '').toLowerCase().trim();

    // Direct match against targetSchools array
    const directMatch = targetSchools.some(tsId => {
      const targetLower = tsId.toLowerCase().trim();
      if (!targetLower) return false;
      if (sId && sId === targetLower) return true;
      if (sName && sName === targetLower) return true;
      if (sOrg && sOrg === targetLower) return true;
      if (sName && (sName.includes(targetLower) || targetLower.includes(sName))) return true;
      return false;
    });

    if (directMatch) return true;

    // Indirect match using schoolsList lookup
    if (schoolsList && schoolsList.length > 0) {
      const matchedSchoolDocs = schoolsList.filter(sch => {
        const schId = (sch.id || '').toLowerCase().trim();
        const schName = (sch.name || '').toLowerCase().trim();
        return targetSchools.some(tsId => {
          const targetLower = tsId.toLowerCase().trim();
          return (schId && schId === targetLower) || (schName && schName === targetLower);
        });
      });

      for (const sch of matchedSchoolDocs) {
        const schId = (sch.id || '').toLowerCase().trim();
        const schName = (sch.name || '').toLowerCase().trim();
        if (sId && (sId === schId || sId === schName)) return true;
        if (sName && (sName === schName || sName === schId || (schName && sName.includes(schName)) || (schName && schName.includes(sName)))) return true;
        if (sOrg && (sOrg === schId || sOrg === schName)) return true;
      }
    }

    return false;
  }

  // Selected Students Only
  if (audience.type === 'students') {
    const ids = audience.studentIds || exam.assignedStudentUids || [];
    const emails = (exam.assignedEmails || []).map(e => e.toLowerCase().trim());
    const studentEmailLower = (studentEmail || '').toLowerCase().trim();

    return ids.includes(studentUid) || emails.includes(studentEmailLower);
  }

  return true;
}

export function isStaffEligibleForExam(
  exam: Exam,
  staffUid: string,
  staffEmail: string,
  staffSchoolId?: string,
  staffSchoolName?: string,
  staffOrgId?: string,
  schoolsList?: any[]
): boolean {
  if (!exam.isActive) return false;

  const audience = exam.targetAudience;

  // Student-only exams are not for staff
  if (audience?.type === 'students') {
    return false;
  }

  // Available to All
  if (!audience || audience.type === 'all') {
    return true;
  }

  // Staff Only
  if (audience.type === 'staff') {
    const targetStaff = audience.staffIds || [];
    if (targetStaff.length === 0) return true; // If 'staff' type selected without restricting specific staff, all staff can view

    const sUid = (staffUid || '').toLowerCase().trim();
    const sEmail = (staffEmail || '').toLowerCase().trim();

    return targetStaff.some(st => {
      const stLower = (st || '').toLowerCase().trim();
      return stLower === sUid || stLower === sEmail;
    });
  }

  // Schools Only
  if (audience.type === 'schools') {
    const targetSchools = audience.schoolIds || [];
    if (targetSchools.length === 0) return false;

    const sId = (staffSchoolId || '').toLowerCase().trim();
    const sName = (staffSchoolName || '').toLowerCase().trim();
    const sOrg = (staffOrgId || '').toLowerCase().trim();

    const directMatch = targetSchools.some(tsId => {
      const targetLower = tsId.toLowerCase().trim();
      if (!targetLower) return false;
      if (sId && sId === targetLower) return true;
      if (sName && sName === targetLower) return true;
      if (sOrg && sOrg === targetLower) return true;
      if (sName && (sName.includes(targetLower) || targetLower.includes(sName))) return true;
      return false;
    });

    if (directMatch) return true;

    if (schoolsList && schoolsList.length > 0) {
      const matchedSchoolDocs = schoolsList.filter(sch => {
        const schId = (sch.id || '').toLowerCase().trim();
        const schName = (sch.name || '').toLowerCase().trim();
        return targetSchools.some(tsId => {
          const targetLower = tsId.toLowerCase().trim();
          return (schId && schId === targetLower) || (schName && schName === targetLower);
        });
      });

      for (const sch of matchedSchoolDocs) {
        const schId = (sch.id || '').toLowerCase().trim();
        const schName = (sch.name || '').toLowerCase().trim();
        if (sId && (sId === schId || sId === schName)) return true;
        if (sName && (sName === schName || sName === schId || (schName && sName.includes(schName)) || (schName && schName.includes(sName)))) return true;
        if (sOrg && (sOrg === schId || sOrg === schName)) return true;
      }
    }

    return false;
  }

  return true;
}

export interface Student {
  id: string; // document ID in "students" collection
  fullName: string;
  email: string;
  phone: string;
  gender: 'Male' | 'Female' | 'Other';
  dob: string; // YYYY-MM-DD
  studentId: string; // academic/school Student ID
  department: string;
  level: string; // Education Class/Level e.g. "Primary 1", "JSS 1", "SS 1", "100 Level", "Daycare / Creche", etc.
  address: string;
  emergencyName: string;
  emergencyPhone: string;
  createdAt?: string;
  updatedAt?: string;
  passportPhoto?: string; // Base64 data URL for student passport photograph
  passportPhotoMetadata?: R2FileMetadata;
  signature?: string; // Base64 data URL of student physical/handwritten signature
  signatureMetadata?: R2FileMetadata;
  lastIdCardEditAt?: string;
  idCardEditExpiresAt?: string; // ISO string when the 24-hour edit window expires
  idCardEditLocked?: boolean; // explicit lock flag
  registeredByAdminId?: string;
  registeredByAdminEmail?: string;
  schoolId?: string; // optional school ID
  schoolName?: string; // optional school Name
  academicSession?: string; // e.g. "2025/2026"
  promotionStatus?: 'Pending' | 'Promoted' | 'Repeating' | 'Graduated' | 'Withdrawn' | 'Transferred';
  previousLevel?: string;
  previousSession?: string;
  lastPromotedAt?: string;
  lastPromotedBy?: string;
  lastPromotedByEmail?: string;
  graduationYear?: string;
  withdrawalReason?: string;
}

export type StudentPromotionStatus = 'Pending' | 'Promoted' | 'Repeating' | 'Graduated' | 'Withdrawn' | 'Transferred';

export interface ClassProgressionRule {
  id: string;
  fromClass: string;
  toClass: string; // Next class or "Graduated"
  category?: string; // e.g. "Primary", "Junior Secondary", "Senior Secondary", "Higher Education"
  order: number;
  passingAverageRequired?: number; // e.g. 50 (%)
}

export interface StudentPromotionRecord {
  id: string;
  studentId: string; // ID in "students" collection
  studentUid?: string; // Auth UID in "users" collection
  studentName: string;
  studentRegNumber: string;
  studentEmail: string;
  schoolId?: string;
  schoolName?: string;
  fromSession: string; // e.g. "2025/2026"
  toSession: string; // e.g. "2026/2027"
  fromClass: string; // e.g. "JSS 1"
  toClass: string; // e.g. "JSS 2", "JSS 1" (if repeating), or "Graduated"
  status: StudentPromotionStatus;
  overallAverage?: number;
  attendanceCount?: number;
  promotedByAdminId: string;
  promotedByAdminEmail: string;
  promotedAt: string; // ISO date string
  remarks?: string;
  exerciseId?: string;
  isReversed?: boolean;
  reversedAt?: string;
  reversedByAdminEmail?: string;
}

export interface PromotionAuditLog {
  id: string;
  studentId: string;
  studentName: string;
  studentRegNumber?: string;
  schoolId?: string;
  schoolName?: string;
  previousClass: string;
  newClass: string;
  previousSession: string;
  newSession: string;
  status: StudentPromotionStatus;
  adminId: string;
  adminEmail: string;
  actionType: 'promote' | 'bulk_promote' | 'auto_promote' | 'repeat' | 'graduate' | 'withdraw' | 'transfer' | 'reverse' | 'edit_destination' | 'settings_update';
  timestamp: string;
  description: string;
}

export interface PromotionSettings {
  id: string;
  schoolId?: string;
  currentSession: string;
  nextSession: string;
  progressionRules: ClassProgressionRule[];
  minPassingAverage: number;
  autoCalculateAverage: boolean;
  updatedAt: string;
  updatedBy: string;
}

// Set of common English stop words to prevent accidental false matches on trivial single words
const THEORY_STOP_WORDS = new Set([
  'a', 'an', 'the', 'and', 'or', 'but', 'if', 'then', 'else', 'when',
  'at', 'by', 'for', 'with', 'about', 'against', 'between', 'into', 'through',
  'during', 'before', 'after', 'above', 'below', 'to', 'from', 'up', 'down',
  'in', 'out', 'on', 'off', 'over', 'under', 'again', 'further', 'once',
  'here', 'there', 'all', 'any', 'both', 'each', 'few', 'more', 'most', 'other',
  'some', 'such', 'no', 'nor', 'not', 'only', 'own', 'same', 'so', 'than', 'too',
  'very', 'can', 'will', 'just', 'should', 'now', 'is', 'am', 'are', 'was', 'were',
  'be', 'been', 'being', 'have', 'has', 'had', 'do', 'does', 'did', 'yes'
]);

/**
 * Normalizes text for comparison:
 * Decodes HTML entities, standardizes quotes/dashes, collapses multiple whitespaces/newlines, and trims.
 */
function normalizeTheoryText(text: string): string {
  if (!text) return '';
  return text
    .toLowerCase()
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;|&#39;/g, "'")
    .replace(/&amp;/g, '&')
    .replace(/&nbsp;/g, ' ')
    .replace(/[\u201C\u201D\u201E\u201F\u2033\u2036]/g, '"')
    .replace(/[\u2018\u2019\u201A\u201B\u2032\u2035]/g, "'")
    .replace(/[\u2013\u2014]/g, '-')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Strips all non-alphanumeric punctuation to allow punctuation-agnostic token matching.
 */
function cleanTheoryPunctuation(text: string): string {
  return text.toLowerCase().replace(/[^a-z0-9\s]/g, ' ').replace(/\s+/g, ' ').trim();
}

/**
 * Strips list and bullet prefixes e.g. (a), 1., -, •, etc.
 */
function cleanTheoryPrefix(str: string): string {
  return str.replace(/^(\([a-zA-Z0-9]+\)|[0-9]+[.)]|[a-zA-Z][.)]|[\-–—•*:]+)\s*/, '').trim();
}

/**
 * Ensures a phrase is non-trivial and not simply a standalone stop word.
 */
function isMeaningfulTheoryPhrase(phrase: string): boolean {
  const trimmed = phrase.trim();
  if (trimmed.length < 2) return false;
  const words = trimmed.split(/\s+/);
  if (words.length === 1) {
    if (words[0].length < 3) return false;
    if (THEORY_STOP_WORDS.has(words[0])) return false;
  }
  return true;
}

/**
 * Checks if a student's free-response/theory answer matches any of the specified keywords/criteria
 * or if the student provided the same answer or keywords established by the administrator.
 * 
 * Supports:
 * - Exact full text match (ignoring whitespace formatting, line breaks, HTML entities, and smart quotes)
 * - Containment matching (student answer containing criteria, or criteria containing student answer/keyword)
 * - Delimited criteria keywords (commas, semicolons, pipes, newlines, bullet points)
 * - Multi-line and paragraph sentence matching
 */
export const isTheoryAnswerCorrect = (studentAnswer: string | undefined, criteriaText: string | undefined): boolean => {
  if (!studentAnswer || !criteriaText) return false;
  
  const normStudent = normalizeTheoryText(studentAnswer);
  const normCriteria = normalizeTheoryText(criteriaText);
  
  if (!normStudent || !normCriteria) return false;

  // 1. Direct normalized full equality or full containment
  if (normStudent === normCriteria) return true;
  if (normStudent.includes(normCriteria)) return true;
  if (isMeaningfulTheoryPhrase(normStudent) && normCriteria.includes(normStudent)) return true;

  // 2. Clean alphanumeric matching (ignores subtle punctuation, HTML tags/formatting, and spacing)
  const cleanStudent = cleanTheoryPunctuation(normStudent);
  const cleanCriteria = cleanTheoryPunctuation(normCriteria);
  if (cleanStudent && cleanCriteria) {
    if (cleanStudent === cleanCriteria) return true;
    if (cleanStudent.includes(cleanCriteria)) return true;
    if (isMeaningfulTheoryPhrase(cleanStudent) && cleanCriteria.includes(cleanStudent)) return true;
  }

  // 3. Extract criteria keywords & phrases across all common delimiters
  // (newlines, semicolons, commas, pipes, list bullets)
  const criteriaParts = criteriaText
    .split(/[\r\n;,|•*]+/)
    .flatMap(part => {
      const norm = normalizeTheoryText(part).replace(/[.:;,]+$/, '').trim();
      const stripped = cleanTheoryPrefix(norm).replace(/[.:;,]+$/, '').trim();
      return [norm, stripped];
    })
    .filter(part => isMeaningfulTheoryPhrase(part));

  for (const part of criteriaParts) {
    if (normStudent.includes(part)) return true;
    const cleanPart = cleanTheoryPunctuation(part);
    if (cleanPart && isMeaningfulTheoryPhrase(cleanPart) && cleanStudent.includes(cleanPart)) return true;
  }

  // Also check sentence by sentence if criteria is structured in paragraphs
  const sentences = criteriaText
    .split(/[.!?]+[\s\r\n]+/)
    .map(s => normalizeTheoryText(s).replace(/[.:;,]+$/, '').trim())
    .filter(s => isMeaningfulTheoryPhrase(s));

  for (const sentence of sentences) {
    if (normStudent.includes(sentence)) return true;
    const cleanSent = cleanTheoryPunctuation(sentence);
    if (cleanSent && isMeaningfulTheoryPhrase(cleanSent) && cleanStudent.includes(cleanSent)) return true;
  }

  // 4. Check student-provided segments (if student supplied key answers, keywords or bullet points)
  const studentParts = studentAnswer
    .split(/[\r\n;,|•*]+/)
    .flatMap(part => {
      const norm = normalizeTheoryText(part).replace(/[.:;,]+$/, '').trim();
      const stripped = cleanTheoryPrefix(norm).replace(/[.:;,]+$/, '').trim();
      return [norm, stripped];
    })
    .filter(part => isMeaningfulTheoryPhrase(part));

  for (const part of studentParts) {
    if (normCriteria.includes(part)) return true;
    const cleanPart = cleanTheoryPunctuation(part);
    if (cleanPart && isMeaningfulTheoryPhrase(cleanPart) && cleanCriteria.includes(cleanPart)) return true;
  }

  return false;
};

export interface Certificate {
  id: string;
  studentId: string; // The user's uid
  studentName: string;
  studentEmail: string;
  courseTitle: string; // Name of the exam, subject, or course certified
  issueDate: string; // ISO date of issue
  certificateNumber: string; // e.g., TGH-2026-X82F
  scorePercent?: number; // Optional score percentage
  grade?: string; // Optional grade representation (Distinction, Excellent, etc.)
  remarks?: string; // Optional custom remark/notations from Super Admin
  issuedBy: string; // Email of issuer
  studentPassportPhoto?: string; // Optional student passport photo Base64
  studentSignature?: string; // Optional student signature Base64
  schoolId?: string;
  schoolName?: string;
  schoolLogo?: string;
  schoolAddress?: string;
  includeSchoolBranding?: boolean;
}

export interface ExamEnrollment {
  id: string;
  candidateId: string;
  fullName: string;
  email: string;
  phone: string;
  examinationId: string;
  examinationTitle: string;
  subjectCombination: string;
  examSession: string;
  examYear: string;
  examCenter: string;
  preferredDate: string;
  preferredTime: string;
  paymentStatus: string; // "Paid" | "Pending" | "Unpaid"
  paymentReference: string;
  receiptUrl?: string; // Base64 receipt data URL if uploaded
  disabilitySupportRequired: boolean;
  additionalNotes?: string;
  enrollmentNumber: string;
  createdAt: string;
}

export interface SubmittedQuestion {
  id: string;
  contributorName: string;
  contributorEmail: string;
  contributorPhone: string;
  subject: string;
  category: string;
  difficulty: string; // "Easy" | "Medium" | "Hard"
  examinationType: string;
  questionText: string;
  optionA: string;
  optionB: string;
  optionC: string;
  optionD: string;
  optionE?: string;
  correctAnswer: string; // "A" | "B" | "C" | "D" | "E"
  explanation: string;
  tags: string[];
  imageUrl?: string; // Image reference (Base64 data url or storage ref)
  imageUrlMetadata?: R2FileMetadata;
  pdfUrl?: string; // PDF reference (Base64 data url or storage ref)
  pdfUrlMetadata?: R2FileMetadata;
  status: 'Pending Review' | 'Approved' | 'Rejected' | 'Draft';
  questionId: string; // Generated unique Question ID (e.g. TGQ-xxxxx)
  createdAt: string;
}

export interface CbtRegistration {
  id: string;
  fullName: string;
  email: string;
  phone: string;
  gender: string;
  dob: string;
  stateOfOrigin: string;
  examCategory: string;
  preferredDate: string;
  preferredCenter: string;
  passportPhoto: string; // R2 download URL or object path
  passportPhotoMetadata?: R2FileMetadata;
  storageProvider?: string;
  paymentRef: string;
  notes?: string;
  status: 'Pending' | 'Approved' | 'Rejected';
  createdAt: string;
  adminNotes?: string;
}

export interface CertificateRequest {
  id: string;
  fullName: string;
  email: string;
  phone: string;
  courseTitle: string;
  scorePercent?: number;
  grade?: string;
  additionalNotes?: string;
  status: 'Pending' | 'Approved' | 'Rejected';
  createdAt: string;
  certificateNumber?: string;
  adminNotes?: string;
}

export interface Department {
  id: string;
  orgId: string;
  name: string;
  code: string;
  description?: string;
  headStaffId?: string;
  headStaffName?: string;
  createdAt: string;
}

export interface JobPositionRank {
  id: string;
  orgId: string;
  title: string;
  category: 'Position' | 'Rank' | 'Grade Level' | 'Promotion Level';
  levelOrder: number; // e.g., 1 for Junior, 2 for Senior, 3 for Supervisor, 4 for Manager, 5 for Director
  description?: string;
  createdAt: string;
}

export interface StaffMember {
  id: string; // document ID in "staff" collection
  uid?: string; // linked user auth UID
  orgId: string;
  orgName?: string;
  fullName: string;
  staffId: string; // Auto-generated unique Staff ID e.g. TG/STF/2026/000001
  email: string;
  phone: string;
  departmentId: string;
  departmentName: string;
  position?: string;
  jobPosition: string;
  rank: string;
  gradeLevel: string;
  employmentDate: string; // YYYY-MM-DD
  status?: string;
  employmentStatus: 'Active' | 'Inactive' | 'On Leave' | 'Terminated';
  passportPhoto?: string;
  passportPhotoMetadata?: R2FileMetadata;
  emergencyContactName?: string;
  emergencyContactPhone?: string;
  address?: string;
  bloodGroup?: string;
  signature?: string;
  signatureMetadata?: R2FileMetadata;
  lastIdCardEditAt?: string;
  idCardEditExpiresAt?: string; // ISO string when the 24-hour edit window expires
  idCardEditLocked?: boolean; // explicit lock flag
  assignedClasses?: string[];
  assignedSubjects?: string[];
  googleAccountLinked?: boolean;
  schoolId?: string;
  schoolName?: string;
  role: UserRole;
  approvalStatus?: string;
  createdAt: string;
  updatedAt?: string;
  createdBy?: 'self_signup' | 'admin';
}

export interface PromotionExam {
  id: string;
  orgId: string;
  title: string;
  description: string;
  departmentId?: string;
  departmentName?: string;
  eligiblePosition?: string;
  eligibleRank?: string;
  currentGradeLevel?: string;
  targetPromotionPosition: string;
  examId?: string; // Linked exam ID in "exams" collection if present
  questionsCount: number;
  durationMinutes: number;
  startDate?: string;
  endDate?: string;
  passMark: number; // e.g. 60
  maxAttempts: number;
  randomizeQuestions: boolean;
  randomizeAnswers: boolean;
  showResultImmediately: boolean;
  requireAdminApproval: boolean;
  isActive: boolean;
  createdAt: string;
}

export interface PromotionRecord {
  id: string;
  orgId: string;
  staffUid: string;
  staffName: string;
  staffIdNum: string;
  departmentName: string;
  currentPosition: string;
  targetPosition: string;
  promotionExamId: string;
  examTitle: string;
  score: number;
  maxScore: number;
  percentage: number;
  passed: boolean;
  attemptNumber: number;
  status: 'Pending Approval' | 'Approved' | 'Rejected';
  approvedBy?: string;
  approvedAt?: string;
  createdAt: string;
}

export interface CourseAttachment {
  id: string;
  fileName: string;
  fileType: 'pdf' | 'doc' | 'image' | 'video' | 'link' | 'other';
  fileUrl: string; // R2 download URL or web link
  fileSize?: string;
  uploadedAt: string;
  storageProvider?: string;
  objectKey?: string;
}

export interface TrainingModule {
  id: string;
  title: string;
  description?: string;
  contentType: 'video' | 'pdf' | 'doc' | 'text' | 'link';
  contentUrl?: string; // Video URL, PDF/Doc link or base64
  contentText?: string; // Rich text notes / markdown / syllabus details
  attachments?: CourseAttachment[]; // Array of uploaded files (PDF, Word, JPG, etc.)
  assessmentExamId?: string; // Optional quiz / test linked to core exam system
}

export interface TrainingProgram {
  id: string;
  orgId: string;
  title: string;
  description: string;
  category: string;
  departmentId?: string;
  departmentName?: string;
  targetPosition?: string;
  modules: TrainingModule[];
  completionRequirements: string;
  assignedStaffUids?: string[]; // Staff UIDs assigned to this training
  assignedDepartmentIds?: string[];
  isActive: boolean;
  createdAt: string;
}

export interface StaffTrainingProgress {
  id: string;
  orgId: string;
  staffUid: string;
  staffName: string;
  trainingId: string;
  trainingTitle: string;
  completedModuleIds: string[];
  progressPercent: number;
  status: 'Assigned' | 'In Progress' | 'Completed';
  startedAt: string;
  completedAt?: string;
  certificateId?: string;
}

export function generateSchoolPrefix(name: string): string {
  const cleanName = name.replace(/[^A-Za-z]/g, '').toUpperCase();
  const prefix = cleanName.substring(0, 3);
  return prefix.padEnd(3, 'S'); // Fallback padding with S if shorter than 3 letters
}

export function getSchoolPrefix(school: any): string {
  if (school?.id === 'school_pb4p4jj' || school?.code === 'school_pb4p4jj') {
    return 'TON';
  }
  if (school?.prefix) {
    return school.prefix.toUpperCase();
  }
  if (school?.name) {
    return generateSchoolPrefix(school.name);
  }
  return 'SCH';
}

export function getClassCode(className: string): string {
  const name = className.trim().toUpperCase();
  if (name.includes('PRIMARY 1')) return 'P1';
  if (name.includes('PRIMARY 2')) return 'P2';
  if (name.includes('PRIMARY 3')) return 'P3';
  if (name.includes('PRIMARY 4')) return 'P4';
  if (name.includes('PRIMARY 5')) return 'P5';
  if (name.includes('PRIMARY 6')) return 'P6';
  
  if (name.includes('JSS 1') || name === 'JSS1') return 'JSS1';
  if (name.includes('JSS 2') || name === 'JSS2') return 'JSS2';
  if (name.includes('JSS 3') || name === 'JSS3') return 'JSS3';

  if (name.includes('SSS 1') || name === 'SSS1' || name === 'SS1' || name.includes('SS 1')) return 'SS1';
  if (name.includes('SSS 2') || name === 'SSS2' || name === 'SS2' || name.includes('SS 2')) return 'SS2';
  if (name.includes('SSS 3') || name === 'SSS3' || name === 'SS3' || name.includes('SS 3')) return 'SS3';

  // Fallback: strip spaces and keep alphanumeric
  return className.replace(/[^A-Za-z0-9]/g, '').toUpperCase();
}

export function isSuperAdminEmail(email: string | undefined | null): boolean {
  if (!email) return false;
  const lower = email.toLowerCase().trim();
  return lower === 'tonygists@gmail.com';
}

export function getCanonicalRoleForKnownEmail(email: string | undefined | null): 'admin' | 'student' | 'staff' | null {
  if (!email) return null;
  const lower = email.toLowerCase().trim();
  if (lower === 'tonygists@gmail.com') return 'admin';
  if (lower === 'tonygists2@gmail.com') return 'student';
  if (lower === 'tonygiststv@gmail.com') return 'staff';
  return null;
}

export function enforceCanonicalUserRole<T extends Partial<CBTUser> & { email?: string; role?: any }>(user: T): T {
  if (!user || !user.email) return user;
  const lower = String(user.email).toLowerCase().trim();

  if (lower === 'tonygists@gmail.com') {
    const rawReg = String(user.regNumber || '').trim();
    const isAccidentalStudentReg = !rawReg || rawReg.toUpperCase().startsWith('TG/STU/');
    const rawDept = String(user.department || '').trim();
    const isAccidentalStudentDept = !rawDept || rawDept === 'Computer Science';
    const rawName = String(user.name || '').trim();
    return {
      ...user,
      email: lower,
      role: 'admin',
      approvalStatus: 'approved',
      regNumber: isAccidentalStudentReg ? 'TG/ADMIN/012' : rawReg,
      department: isAccidentalStudentDept ? 'STUDENT AFFAIRS' : rawDept,
      name: (!rawName || rawName === 'Tony Gists') ? 'Tony Gists (Super Admin)' : rawName
    };
  }

  if (lower === 'tonygists2@gmail.com') {
    return {
      ...user,
      email: lower,
      role: 'student',
      approvalStatus: user.approvalStatus || 'approved'
    };
  }

  if (lower === 'tonygiststv@gmail.com') {
    return {
      ...user,
      email: lower,
      role: 'staff',
      approvalStatus: user.approvalStatus || 'approved',
      staffId: user.staffId || user.regNumber || 'STF/2026/764322',
      regNumber: user.regNumber || user.staffId || 'STF/2026/764322'
    };
  }

  return user;
}

export function hasAdminPermission(user: any, permission: string): boolean {
  if (!user) return false;
  if (isSuperAdminEmail(user.email)) return true;
  if (user.role === 'admin') {
    if (user.permissions && user.permissions.includes(permission)) return true;
  }
  return false;
}

// ==========================================
// 🎓 LIVE CLASSROOM FEATURE INTERFACES
// ==========================================

export type ClassroomStatus = 
  | 'scheduled' 
  | 'starting_soon' 
  | 'live' 
  | 'active'
  | 'paused' 
  | 'ended' 
  | 'deleted'
  | 'cancelled';

export interface ClassroomTargetAudience {
  type: 'all' | 'schools' | 'classes' | 'students';
  schoolIds?: string[];
  classes?: string[];
  studentIds?: string[];
  studentEmails?: string[];
}

export interface LiveClassroom {
  id: string;
  classroomId?: string; // Canonical classroom ID e.g. cls_k0xlk2a
  code: string; // short unique code e.g. CLS-8924
  classroomCode?: string; // Canonical classroom code e.g. CLS-8924
  title: string;
  subject: string;
  level: string; // e.g. JSS 1, SSS 2, 100 Level, General
  description: string;
  topic?: string;
  bannerUrl?: string;
  
  // Timing
  date: string; // YYYY-MM-DD
  startTime: string; // HH:mm or ISO
  durationMinutes: number; // e.g. 45, 60, 90
  scheduledAt?: string; // ISO
  startedAt?: string; // ISO
  endedAt?: string; // ISO
  actualStartTime?: string; // ISO when clicked 'Start Class'
  actualEndTime?: string; // ISO when clicked 'End Class'
  
  // Host / Teacher info
  staffId: string;
  staffName: string;
  staffEmail: string;
  staffRole?: string;
  schoolId: string;
  schoolName: string;
  
  // Access & Security Rules
  allowLinkJoin: boolean; // can join using sharable link
  requireLogin: boolean; // must be authenticated user or allow guest entry
  requireRegNumber: boolean; // must provide registration/student ID
  targetAudience: ClassroomTargetAudience;
  
  // Real-time states
  status: ClassroomStatus;
  isLocked: boolean; // prevent new joins when locked
  isChatDisabled: boolean;
  allowStudentAnnotations?: boolean;
  isWhiteboardLocked?: boolean;
  isRecording?: boolean;
  activeRecordingId?: string | null;
  activeRecordingStartedAt?: string | null;
  isAudioMutedAll: boolean;
  activeParticipantsCount: number;
  totalAttendanceCount: number;
  isDeleted?: boolean;
  deletedAt?: string;
  
  // Whiteboard snapshot data & Live Shared Notes
  whiteboardData?: string; // JSON string of drawing strokes/elements
  activeStageMode?: 'speaker' | 'grid' | 'whiteboard' | 'notes';
  lectureNotes?: string; // Real-time typed lecture notes from host
  
  // Metadata
  createdAt: string;
  updatedAt?: string;
}

export interface ClassroomParticipant {
  id: string; // document id
  classroomId: string;
  userId: string;
  userName: string;
  userEmail: string;
  userRole: 'teacher' | 'student' | 'admin' | 'guest';
  regNumber?: string;
  schoolId?: string;
  schoolName?: string;
  
  // Session tracking
  joinedAt: string;
  lastSeenAt: string;
  durationSeconds: number;
  status: 'online' | 'left' | 'kicked';
  
  // Interactive controls
  isHandRaised: boolean;
  handRaisedAt?: string;
  isAudioMuted: boolean;
  isVideoOn: boolean;
  isScreenSharing: boolean;

  // Cloudflare Realtime SFU media descriptors
  sfuSessionId?: string;
  publishedTracks?: Array<{
    mid?: string;
    trackName: string;
    kind: 'audio' | 'video';
    source: 'camera' | 'microphone' | 'screen';
    enabled?: boolean;
    publishedAt?: string;
  }>;
}

export interface ClassroomMessage {
  id: string;
  classroomId: string;
  senderId: string;
  senderName: string;
  senderEmail: string;
  senderRole: 'teacher' | 'student' | 'admin' | 'guest';
  text: string;
  type: 'public' | 'teacher_direct' | 'announcement';
  recipientId?: string; // for teacher_direct
  recipientName?: string;
  createdAt: string;
}

export interface ClassroomQuestionReply {
  id: string;
  classroomId: string;
  questionId: string;
  authorId: string;
  authorName: string;
  authorEmail?: string;
  authorRole: 'teacher' | 'student' | 'admin' | 'guest';
  replyText: string;
  isInstructorAnswer?: boolean;
  upvotes: number;
  upvotedBy: string[];
  createdAt: string;
  updatedAt?: string;
}

export interface ClassroomQuestion {
  id: string;
  classroomId: string;
  studentId: string;
  studentName: string;
  studentEmail: string;
  questionText: string;
  upvotes: number;
  upvotedBy: string[]; // user IDs
  isAnswered: boolean;
  answeredAt?: string;
  status?: 'pending' | 'answered' | 'closed';
  instructorAnswer?: string;
  instructorAnswerBy?: string;
  instructorAnswerAt?: string;
  isPinned?: boolean;
  closedAt?: string;
  repliesCount?: number;
  replies?: ClassroomQuestionReply[];
  createdAt: string;
}

export interface ClassroomNotification {
  id: string;
  classroomId: string;
  type:
    | 'new_question'
    | 'new_reply'
    | 'instructor_answer'
    | 'participant_joined'
    | 'participant_left'
    | 'recording_started'
    | 'recording_stopped'
    | 'recording_ready'
    | 'class_ended';
  title: string;
  actorName?: string;
  actorId?: string;
  message: string;
  targetId?: string;
  metadata?: Record<string, any>;
  createdAt: string;
}

export interface ClassroomRecording {
  id: string;
  classroomId: string;
  classroomTitle?: string;
  classroomCode?: string;
  title: string;
  hostUserId?: string;
  hostEmail: string;
  hostName?: string;
  schoolId?: string;
  startedAt: string;
  endedAt?: string;
  durationSeconds: number;
  fileSizeBytes: number;
  sourceFormat: string;
  outputFormat: string;
  videoCodec?: string;
  audioCodec?: string;
  r2Bucket?: string;
  r2ObjectKey?: string;
  rawR2ObjectKey?: string;
  uploadStatus: 'recording' | 'uploading' | 'uploaded' | 'failed';
  processingStatus: 'pending' | 'processing' | 'pending_transcode' | 'ready' | 'failed';
  processingError?: string;
  downloadReady: boolean;
  isDeleted?: boolean;
  deletedAt?: string;
  deletedBy?: string;
  createdAt: string;
  updatedAt: string;
}

export interface StoredAssetRecord {
  id: string;
  ownerId?: string;
  ownerEmail?: string;
  assetType: 'recording' | 'recording_raw' | 'classroom_material' | 'whiteboard_snapshot' | 'profile_picture' | 'document' | 'other';
  classroomId?: string;
  userId?: string;
  r2Bucket?: string;
  r2ObjectKey: string;
  fileFormat?: string;
  contentType?: string;
  fileSizeBytes?: number;
  referenceCount: number;
  deletionStatus: 'active' | 'pending_deletion' | 'deleted' | 'failed';
  createdAt: string;
  updatedAt: string;
  deletedAt?: string;
}

export interface R2DeletionJob {
  id: string;
  assetId?: string;
  r2Bucket?: string;
  r2ObjectKey: string;
  resourceType: string;
  resourceId?: string;
  classroomId?: string;
  requestedBy?: string;
  status: 'pending' | 'processing' | 'completed' | 'skipped_shared' | 'failed';
  attempts: number;
  maxAttempts: number;
  lastError?: string;
  nextRetryAt?: string;
  verifiedDeleted: boolean;
  completedAt?: string;
  createdAt: string;
  updatedAt: string;
}

export interface ClassroomPollOption {
  text: string;
  votesCount: number;
}

export interface ClassroomPoll {
  id: string;
  classroomId: string;
  question: string;
  options: ClassroomPollOption[];
  votes: Record<string, number>; // userId -> selectedOptionIndex
  isActive: boolean;
  createdBy: string;
  createdAt: string;
  closedAt?: string;
}

export interface ClassroomMaterial {
  id: string;
  classroomId: string;
  title: string;
  description?: string;
  fileUrl: string;
  fileType: 'pdf' | 'image' | 'doc' | 'cbt_exam' | 'link' | 'note';
  content?: string; // For typed lecture notes body
  fileName?: string;
  fileSize?: string;
  r2ObjectKey?: string;
  linkedExamId?: string; // if linking a CBT exam directly from hub
  uploadedBy: string;
  uploadedByName: string;
  uploadedAt: string;
}

export interface ClassroomWhiteboardStroke {
  id: string;
  type: 'pen' | 'highlighter' | 'eraser' | 'line' | 'rect' | 'circle' | 'arrow' | 'text';
  points: number[]; // Normalized 0..1 when normalized=true, or pixel fallback
  normalized?: boolean;
  canvasWidth?: number;
  canvasHeight?: number;
  color: string;
  width: number;
  text?: string;
  x?: number;
  y?: number;
  userId?: string;
  userName?: string;
  createdAt?: string;
}

// ==========================================
// ⏳ TONYGISTS SMART COUNTDOWN MANAGER TYPES
// ==========================================

export type CountdownCategory =
  | 'christmas'
  | 'new_year'
  | 'easter'
  | 'birthday'
  | 'anniversary'
  | 'church'
  | 'conference'
  | 'product_launch'
  | 'examination'
  | 'special'
  | 'custom';

export type CountdownThemeMode = 'dark' | 'light';

export type CountdownColorPreset =
  | 'royal_aurora'
  | 'sunset_gold'
  | 'crimson_violet'
  | 'electric_ocean'
  | 'festive_ember'
  | 'custom';

export type CountdownLayoutStyle = 'hero_banner' | 'compact_bar' | 'floating_card';

export type CountdownStatus = 'draft' | 'published' | 'scheduled' | 'archived';

export type CountdownPermission =
  | 'view'
  | 'create'
  | 'edit'
  | 'delete'
  | 'publish'
  | 'configure';

export interface CountdownCustomColors {
  backgroundPrimary?: string;
  backgroundSecondary?: string;
  accentPrimary?: string;
  accentSecondary?: string;
  textColor?: string;
  cardBgColor?: string;
}

export interface CountdownEvent {
  id: string;
  title: string;
  description: string;
  category: CountdownCategory;
  targetDate: string; // ISO 8601 timestamp
  timezone?: string; // IANA timezone or 'local'
  completionMessage: string;
  backgroundImageUrl?: string;
  theme: CountdownThemeMode;
  colorPreset: CountdownColorPreset;
  customColors?: CountdownCustomColors;
  showBranding: boolean;
  brandingText?: string;
  brandingUrl?: string;
  status: CountdownStatus;
  isActive: boolean;
  isDefault: boolean;
  publishAt?: string; // Optional ISO 8601 scheduled publish timestamp
  targetDomains: string[]; // ['*'] or ['sth.tonygists.name.ng', '*.tonygists.name.ng']
  layoutStyle?: CountdownLayoutStyle;
  createdAt: string;
  updatedAt: string;
  createdBy?: string;
  updatedBy?: string;
}

export interface CountdownAdminPermissionsMap {
  [emailOrUid: string]: CountdownPermission[];
}

// ==========================================
// 📒 DIGITAL STUDENT ATTENDANCE REGISTER TYPES
// ==========================================

export type StudentAttendanceStatus = 'P' | 'A' | 'L' | 'E';

export type AttendancePermission =
  | 'view'
  | 'create'
  | 'edit'
  | 'delete'
  | 'approve'
  | 'export'
  | 'configure';

export interface StudentAttendanceRecord {
  id: string;
  sessionId: string;
  schoolId: string;
  schoolName?: string;
  classId: string;
  className: string;
  academicSession: string;
  term: string;
  attendanceDate: string; // YYYY-MM-DD
  studentId: string;
  studentRegNumber: string;
  studentName: string;
  studentEmail?: string;
  status: StudentAttendanceStatus;
  remarks?: string;
  markedBy: string;
  markedByName?: string;
  updatedBy?: string;
  updatedByName?: string;
  createdAt: string;
  updatedAt: string;
  clientMutationId?: string;
}

export interface StudentAttendanceSession {
  id: string;
  schoolId: string;
  schoolName?: string;
  classId: string;
  className: string;
  academicSession: string;
  term: string;
  attendanceDate: string; // YYYY-MM-DD
  teacherId?: string;
  markedByEmail: string;
  markedByName: string;
  status: 'submitted' | 'corrected';
  submittedAt: string;
  updatedAt: string;
  totalEnrolled: number;
  totalPresent: number;
  totalAbsent: number;
  totalLate: number;
  totalExcused: number;
  notes?: string;
}

export interface StudentAttendanceAuditEntry {
  id: string;
  recordId: string;
  sessionId: string;
  schoolId: string;
  classId: string;
  academicSession: string;
  term: string;
  attendanceDate: string;
  studentId: string;
  studentName: string;
  studentRegNumber?: string;
  previousStatus: StudentAttendanceStatus | null;
  newStatus: StudentAttendanceStatus | 'DELETED';
  correctedByEmail: string;
  correctedByName: string;
  correctedAt: string;
  reason: string;
  actionType: 'create' | 'correct' | 'delete';
}

export interface CalendarHolidayEntry {
  date: string; // YYYY-MM-DD
  name: string;
}

export interface SchoolAcademicCalendar {
  id: string;
  schoolId: string;
  schoolName?: string;
  academicSession: string;
  term: string;
  openingDate: string; // YYYY-MM-DD
  closingDate: string; // YYYY-MM-DD
  weekendDays: number[]; // 0=Sun..6=Sat, default [0, 6]
  publicHolidays: CalendarHolidayEntry[];
  schoolHolidays: CalendarHolidayEntry[];
  specialNonSchoolDays: CalendarHolidayEntry[];
  allowStudentView: boolean;
  lowAttendanceThreshold: number; // default 75 (%)
  updatedBy?: string;
  updatedAt?: string;
}

export interface AttendancePeriodBreakdown {
  periodKey: string;
  label: string;
  present: number;
  absent: number;
  late: number;
  excused: number;
  actualSchoolDays: number;
  countableSchoolDays: number;
  attendanceDays: number;
  attendancePercentage: number | null;
  absencePercentage: number | null;
}

export interface StudentAttendanceSummary {
  studentId: string;
  studentRegNumber: string;
  studentName: string;
  studentEmail?: string;
  schoolId: string;
  classId: string;
  className: string;
  enrolledDate: string;
  presentCount: number;
  absentCount: number;
  lateCount: number;
  excusedCount: number;
  actualSchoolDays: number;
  countableSchoolDays: number;
  attendanceDays: number;
  attendancePercentage: number | null;
  absencePercentage: number | null;
  monthlyBreakdown: AttendancePeriodBreakdown[];
  termBreakdown: AttendancePeriodBreakdown[];
  annualSummary: {
    present: number;
    absent: number;
    late: number;
    excused: number;
    actualSchoolDays: number;
    countableSchoolDays: number;
    attendanceDays: number;
    attendancePercentage: number | null;
    absencePercentage: number | null;
  };
}

export interface ClassAttendanceSummary {
  schoolId: string;
  schoolName?: string;
  classId: string;
  className: string;
  academicSession: string;
  term: string;
  totalEnrolled: number;
  submittedDaysCount: number;
  presentCount: number;
  absentCount: number;
  lateCount: number;
  excusedCount: number;
  actualSchoolDaysTotal: number;
  countableSchoolDaysTotal: number;
  attendanceDaysTotal: number;
  attendancePercentage: number | null;
  absencePercentage: number | null;
  highestAttendanceStudents: StudentAttendanceSummary[];
  lowAttendanceStudents: StudentAttendanceSummary[];
}

export interface SchoolAttendanceDashboardStats {
  todayDate: string;
  totalClasses: number;
  classesSubmittedToday: number;
  classesPendingToday: number;
  submittedClasses: Array<{ classId: string; className: string; schoolId: string; schoolName: string; markedByName: string; present: number; absent: number; late: number; excused: number; totalEnrolled: number }>;
  pendingClasses: Array<{ classId: string; className: string; schoolId: string; schoolName: string; totalEnrolled: number }>;
  todayTotals: {
    present: number;
    absent: number;
    late: number;
    excused: number;
    totalMarked: number;
    attendancePercentage: number | null;
    absencePercentage: number | null;
  };
  overallTotals: {
    present: number;
    absent: number;
    late: number;
    excused: number;
    actualSchoolDays: number;
    countableSchoolDays: number;
    attendanceDays: number;
    attendancePercentage: number | null;
    absencePercentage: number | null;
  };
  monthlyTrends: AttendancePeriodBreakdown[];
  termlyTrends: AttendancePeriodBreakdown[];
  annualTrends: AttendancePeriodBreakdown[];
}

export interface PaperRegisterRow {
  serialNumber: number;
  studentId: string;
  studentRegNumber: string;
  studentName: string;
  dailyMarks: Record<number, StudentAttendanceStatus | undefined>; // day 1..31 -> P/A/L/E
  dailyRemarks?: Record<number, string | undefined>;
  present: number;
  absent: number;
  late: number;
  excused: number;
  actualSchoolDays: number;
  countableSchoolDays: number;
  attendanceDays: number;
  attendancePercentage: number | null;
  absencePercentage: number | null;
}

export interface PaperRegisterMatrix {
  month: string; // YYYY-MM
  monthLabel: string;
  daysInMonth: number;
  dayMeta: Array<{
    day: number;
    date: string;
    weekdayShort: string;
    isValidSchoolDay: boolean;
    excludedReason?: string;
    hasSubmittedRegister: boolean;
  }>;
  rows: PaperRegisterRow[];
  summary: ClassAttendanceSummary;
}

// ==========================================
// 📢 DYNAMIC PROMOTIONAL POPUP MANAGEMENT TYPES
// ==========================================

export type PopupStatus = 'published' | 'draft' | 'disabled' | 'expired';

export type PopupActionType = 'WEBSITE' | 'EMAIL' | 'PHONE';

export type PopupDisplayFrequency = 'once_per_session' | 'once_per_visitor' | 'every_visit';

export type PopupFontFamily = 'Plus Jakarta Sans' | 'DM Sans' | 'Playfair Display' | 'System Sans';

export interface PromotionalPopup {
  id: string;
  title: string;
  businessName: string;
  headline: string;
  description: string;
  bannerImage: string;
  logo: string;
  buttonText: string;
  buttonActionType: PopupActionType;
  buttonDestination: string;
  popupStatus: PopupStatus;
  isEnabled: boolean;
  displayDelay: number; // milliseconds (0 = immediate)
  displayFrequency: PopupDisplayFrequency;
  startDate: string; // ISO 8601 or ''
  endDate: string; // ISO 8601 or ''
  backgroundColor: string;
  buttonColor: string;
  buttonTextColor: string;
  textColor: string;
  fontFamily: PopupFontFamily;
  maxWidth: number;
  minHeight: number;
  borderRadius: number;
  openInNewTab: boolean;
  priority: number;
  createdAt: string;
  updatedAt: string;
  createdBy?: string;
  updatedBy?: string;
}
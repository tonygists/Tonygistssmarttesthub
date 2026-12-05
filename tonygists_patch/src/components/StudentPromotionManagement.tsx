import React, { useState, useEffect, useMemo, useRef } from 'react';
import { 
  Student, 
  CBTUser, 
  School, 
  ExamResult, 
  AttendanceRecord, 
  StudentPromotionRecord, 
  StudentPromotionStatus, 
  PromotionAuditLog, 
  PromotionSettings, 
  ClassProgressionRule,
  ALL_EDUCATION_LEVELS,
  isSuperAdminEmail
} from '../types';
import { 
  collection, 
  query, 
  where, 
  onSnapshot, 
  doc, 
  setDoc, 
  addDoc, 
  updateDoc, 
  deleteDoc, 
  getDocs,
  db 
} from '../firebase';
import { 
  Users, 
  GraduationCap, 
  TrendingUp, 
  RotateCcw, 
  UserCheck, 
  UserX, 
  Search, 
  Filter, 
  Download, 
  Printer, 
  Plus, 
  Trash2, 
  Edit, 
  Check, 
  X, 
  CheckCircle, 
  AlertTriangle, 
  Clock, 
  Calendar, 
  Building2, 
  Layers, 
  ArrowRight, 
  ShieldCheck, 
  FileText, 
  ChevronRight, 
  RefreshCw, 
  Award, 
  Sparkles, 
  Sliders, 
  Info,
  ChevronDown
} from 'lucide-react';

interface StudentPromotionManagementProps {
  adminUser: CBTUser;
  schools: School[];
  onNavigateToStudent?: (studentId: string) => void;
}

// Default progression mapping if none configured in database
const DEFAULT_PROGRESSION_RULES: ClassProgressionRule[] = [
  { id: 'prog_daycare', fromClass: 'Daycare / Creche', toClass: 'Nursery 1', category: 'Early Childhood', order: 1, passingAverageRequired: 50 },
  { id: 'prog_nur1', fromClass: 'Nursery 1', toClass: 'Nursery 2', category: 'Early Childhood', order: 2, passingAverageRequired: 50 },
  { id: 'prog_nur2', fromClass: 'Nursery 2', toClass: 'Primary 1', category: 'Early Childhood', order: 3, passingAverageRequired: 50 },
  { id: 'prog_pri1', fromClass: 'Primary 1', toClass: 'Primary 2', category: 'Primary', order: 4, passingAverageRequired: 50 },
  { id: 'prog_pri2', fromClass: 'Primary 2', toClass: 'Primary 3', category: 'Primary', order: 5, passingAverageRequired: 50 },
  { id: 'prog_pri3', fromClass: 'Primary 3', toClass: 'Primary 4', category: 'Primary', order: 6, passingAverageRequired: 50 },
  { id: 'prog_pri4', fromClass: 'Primary 4', toClass: 'Primary 5', category: 'Primary', order: 7, passingAverageRequired: 50 },
  { id: 'prog_pri5', fromClass: 'Primary 5', toClass: 'Primary 6', category: 'Primary', order: 8, passingAverageRequired: 50 },
  { id: 'prog_pri6', fromClass: 'Primary 6', toClass: 'JSS 1', category: 'Primary', order: 9, passingAverageRequired: 50 },
  { id: 'prog_jss1', fromClass: 'JSS 1', toClass: 'JSS 2', category: 'Junior Secondary', order: 10, passingAverageRequired: 50 },
  { id: 'prog_jss2', fromClass: 'JSS 2', toClass: 'JSS 3', category: 'Junior Secondary', order: 11, passingAverageRequired: 50 },
  { id: 'prog_jss3', fromClass: 'JSS 3', toClass: 'SS 1', category: 'Junior Secondary', order: 12, passingAverageRequired: 50 },
  { id: 'prog_ss1', fromClass: 'SS 1', toClass: 'SS 2', category: 'Senior Secondary', order: 13, passingAverageRequired: 50 },
  { id: 'prog_ss2', fromClass: 'SS 2', toClass: 'SS 3', category: 'Senior Secondary', order: 14, passingAverageRequired: 50 },
  { id: 'prog_ss3', fromClass: 'SS 3', toClass: 'Graduated', category: 'Senior Secondary', order: 15, passingAverageRequired: 50 },
  { id: 'prog_100l', fromClass: '100 Level', toClass: '200 Level', category: 'Higher Education', order: 16, passingAverageRequired: 50 },
  { id: 'prog_200l', fromClass: '200 Level', toClass: '300 Level', category: 'Higher Education', order: 17, passingAverageRequired: 50 },
  { id: 'prog_300l', fromClass: '300 Level', toClass: '400 Level', category: 'Higher Education', order: 18, passingAverageRequired: 50 },
  { id: 'prog_400l', fromClass: '400 Level', toClass: 'Graduated', category: 'Higher Education', order: 19, passingAverageRequired: 50 },
  { id: 'prog_500l', fromClass: '500 Level', toClass: 'Graduated', category: 'Higher Education', order: 20, passingAverageRequired: 50 },
];

const STANDARD_ACADEMIC_SESSIONS = [
  '2023/2024',
  '2024/2025',
  '2025/2026',
  '2026/2027',
  '2027/2028',
  '2028/2029',
  '2029/2030'
];

export default function StudentPromotionManagement({ 
  adminUser, 
  schools, 
  onNavigateToStudent 
}: StudentPromotionManagementProps) {
  // State management
  const [activeTab, setActiveTab] = useState<'desk' | 'history' | 'audit' | 'settings'>('desk');
  const [students, setStudents] = useState<Student[]>([]);
  const [users, setUsers] = useState<CBTUser[]>([]);
  const [results, setResults] = useState<ExamResult[]>([]);
  const [attendance, setAttendance] = useState<AttendanceRecord[]>([]);
  const [promotionHistory, setPromotionHistory] = useState<StudentPromotionRecord[]>([]);
  const [auditLogs, setAuditLogs] = useState<PromotionAuditLog[]>([]);
  const [settings, setSettings] = useState<PromotionSettings | null>(null);
  const [loading, setLoading] = useState(true);

  // Filters
  const [selectedSchoolId, setSelectedSchoolId] = useState<string>('all');
  const [currentSession, setCurrentSession] = useState<string>('2025/2026');
  const [targetSession, setTargetSession] = useState<string>('2026/2027');
  const [selectedClassFilter, setSelectedClassFilter] = useState<string>('all');
  const [selectedStatusFilter, setSelectedStatusFilter] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState<string>('');

  // Destination class overrides per student (studentId -> destinationClass)
  const [destinationOverrides, setDestinationOverrides] = useState<Record<string, string>>({});

  // Selection for bulk operations
  const [selectedStudentIds, setSelectedStudentIds] = useState<string[]>([]);

  // Action Modals
  const [singleStudentActionModal, setSingleStudentActionModal] = useState<{
    student: Student;
    action: StudentPromotionStatus;
    destinationClass: string;
    remarks: string;
  } | null>(null);

  const [bulkActionModal, setBulkActionModal] = useState<{
    action: StudentPromotionStatus;
    students: Student[];
    defaultDestinationClass?: string;
    remarks: string;
  } | null>(null);

  const [autoPromoteModal, setAutoPromoteModal] = useState<{
    eligibleStudents: Array<{
      student: Student;
      currentClass: string;
      targetClass: string;
      averageScore: number;
      attendanceCount: number;
    }>;
    selectedStudentIds: string[];
    remarks: string;
  } | null>(null);

  const [viewHistoryStudent, setViewHistoryStudent] = useState<Student | null>(null);
  const [printSlipRecord, setPrintSlipRecord] = useState<{
    student: Student;
    record: StudentPromotionRecord;
  } | null>(null);

  const [isProcessing, setIsProcessing] = useState(false);
  const [feedbackMsg, setFeedbackMsg] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // Settings edit state
  const [editMinPassingAvg, setEditMinPassingAvg] = useState<number>(50);
  const [editProgressionRules, setEditProgressionRules] = useState<ClassProgressionRule[]>(DEFAULT_PROGRESSION_RULES);
  const [newFromClass, setNewFromClass] = useState('');
  const [newToClass, setNewToClass] = useState('');
  const [newCategory, setNewCategory] = useState('General');
  const [newPassingAvg, setNewPassingAvg] = useState(50);

  // Check admin role
  const isSuperAdmin = isSuperAdminEmail(adminUser.email) || adminUser.role === 'admin';
  const adminSchoolId = adminUser.schoolId;

  // Auto-set school if school admin
  useEffect(() => {
    if (!isSuperAdmin && adminSchoolId) {
      setSelectedSchoolId(adminSchoolId);
    }
  }, [isSuperAdmin, adminSchoolId]);

  // Load Firestore data
  useEffect(() => {
    setLoading(true);

    const unsubStudents = onSnapshot(collection(db, 'students'), (snap) => {
      const list: Student[] = [];
      snap.forEach(d => list.push({ ...d.data() as Student, id: d.id }));
      setStudents(list);
    }, (err) => console.error("Failed to load students:", err));

    const unsubUsers = onSnapshot(collection(db, 'users'), (snap) => {
      const list: CBTUser[] = [];
      snap.forEach(d => list.push({ ...d.data() as CBTUser, uid: d.id }));
      setUsers(list);
    }, (err) => console.error("Failed to load users:", err));

    const unsubResults = onSnapshot(collection(db, 'exam_results'), (snap) => {
      const list: ExamResult[] = [];
      snap.forEach(d => list.push({ ...d.data() as ExamResult, id: d.id }));
      setResults(list);
    }, (err) => console.error("Failed to load exam results:", err));

    const unsubAttendance = onSnapshot(collection(db, 'attendance'), (snap) => {
      const list: AttendanceRecord[] = [];
      snap.forEach(d => list.push({ ...d.data() as AttendanceRecord, id: d.id }));
      setAttendance(list);
    }, (err) => console.error("Failed to load attendance:", err));

    const unsubPromotions = onSnapshot(collection(db, 'student_promotions'), (snap) => {
      const list: StudentPromotionRecord[] = [];
      snap.forEach(d => list.push({ ...d.data() as StudentPromotionRecord, id: d.id }));
      list.sort((a, b) => new Date(b.promotedAt || 0).getTime() - new Date(a.promotedAt || 0).getTime());
      setPromotionHistory(list);
    }, (err) => console.error("Failed to load promotion history:", err));

    const unsubAudit = onSnapshot(collection(db, 'promotion_audit_logs'), (snap) => {
      const list: PromotionAuditLog[] = [];
      snap.forEach(d => list.push({ ...d.data() as PromotionAuditLog, id: d.id }));
      list.sort((a, b) => new Date(b.timestamp || 0).getTime() - new Date(a.timestamp || 0).getTime());
      setAuditLogs(list);
    }, (err) => console.error("Failed to load audit logs:", err));

    const unsubSettings = onSnapshot(doc(db, 'promotion_settings', 'default_settings'), (docSnap) => {
      if (docSnap.exists()) {
        const data = docSnap.data() as PromotionSettings;
        setSettings(data);
        if (data.currentSession) setCurrentSession(data.currentSession);
        if (data.nextSession) setTargetSession(data.nextSession);
        if (data.minPassingAverage !== undefined) setEditMinPassingAvg(data.minPassingAverage);
        if (data.progressionRules && data.progressionRules.length > 0) {
          setEditProgressionRules(data.progressionRules);
        }
      }
      setLoading(false);
    }, (err) => {
      console.error("Failed to load settings:", err);
      setLoading(false);
    });

    return () => {
      unsubStudents();
      unsubUsers();
      unsubResults();
      unsubAttendance();
      unsubPromotions();
      unsubAudit();
      unsubSettings();
    };
  }, []);

  // Map of progression rules: fromClass -> toClass
  const progressionMap = useMemo(() => {
    const rules = settings?.progressionRules || editProgressionRules || DEFAULT_PROGRESSION_RULES;
    const map = new Map<string, { toClass: string; passingAvg: number }>();
    rules.forEach(r => {
      map.set(r.fromClass.trim().toLowerCase(), { 
        toClass: r.toClass, 
        passingAvg: r.passingAverageRequired ?? 50 
      });
    });
    return map;
  }, [settings, editProgressionRules]);

  // Compute student stats: average score & attendance count
  const studentMetricsMap = useMemo(() => {
    const metrics = new Map<string, { average: number; count: number; attendanceCount: number }>();

    // Map user UIDs to student doc IDs
    const emailToStudentDoc = new Map<string, Student>();
    students.forEach(s => {
      if (s.email) emailToStudentDoc.set(s.email.toLowerCase().trim(), s);
    });

    // Calculate score averages
    results.forEach(res => {
      const studentDoc = emailToStudentDoc.get(res.studentEmail?.toLowerCase().trim() || '');
      const studentId = studentDoc ? studentDoc.id : res.studentId;
      
      const current = metrics.get(studentId) || { average: 0, count: 0, attendanceCount: 0 };
      const currentScoreSum = (current.average * current.count) + (res.percentage || 0);
      const newCount = current.count + 1;
      metrics.set(studentId, {
        ...current,
        average: Math.round((currentScoreSum / newCount) * 10) / 10,
        count: newCount
      });
    });

    // Calculate attendance count
    attendance.forEach(att => {
      const studentDoc = emailToStudentDoc.get(att.studentEmail?.toLowerCase().trim() || '');
      const studentId = studentDoc ? studentDoc.id : att.studentId;
      
      const current = metrics.get(studentId) || { average: 0, count: 0, attendanceCount: 0 };
      metrics.set(studentId, {
        ...current,
        attendanceCount: current.attendanceCount + 1
      });
    });

    return metrics;
  }, [students, results, attendance]);

  // Helper to determine destination class for a student
  const getSuggestedDestinationClass = (currentClass: string, status: StudentPromotionStatus = 'Promoted'): string => {
    if (status === 'Repeating') return currentClass;
    if (status === 'Graduated') return 'Graduated';
    if (status === 'Withdrawn') return 'Withdrawn';
    if (status === 'Transferred') return 'Transferred';

    const normalized = currentClass.trim().toLowerCase();
    const rule = progressionMap.get(normalized);
    if (rule) return rule.toClass;

    // Default heuristics if not explicitly mapped
    if (currentClass.includes('Primary 1')) return 'Primary 2';
    if (currentClass.includes('Primary 2')) return 'Primary 3';
    if (currentClass.includes('Primary 3')) return 'Primary 4';
    if (currentClass.includes('Primary 4')) return 'Primary 5';
    if (currentClass.includes('Primary 5')) return 'Primary 6';
    if (currentClass.includes('Primary 6')) return 'JSS 1';
    if (currentClass.includes('JSS 1')) return 'JSS 2';
    if (currentClass.includes('JSS 2')) return 'JSS 3';
    if (currentClass.includes('JSS 3')) return 'SS 1';
    if (currentClass.includes('SS 1')) return 'SS 2';
    if (currentClass.includes('SS 2')) return 'SS 3';
    if (currentClass.includes('SS 3')) return 'Graduated';
    if (currentClass.includes('100 Level')) return '200 Level';
    if (currentClass.includes('200 Level')) return '300 Level';
    if (currentClass.includes('300 Level')) return '400 Level';
    if (currentClass.includes('400 Level')) return 'Graduated';
    if (currentClass.includes('500 Level')) return 'Graduated';

    return currentClass;
  };

  // Filtered students for promotion desk
  const filteredStudents = useMemo(() => {
    return students.filter(student => {
      // School filter
      if (selectedSchoolId !== 'all') {
        if (student.schoolId !== selectedSchoolId) return false;
      }

      // Class filter
      if (selectedClassFilter !== 'all') {
        if ((student.level || '').trim().toLowerCase() !== selectedClassFilter.trim().toLowerCase()) {
          return false;
        }
      }

      // Status filter
      if (selectedStatusFilter !== 'all') {
        const studentStatus = student.promotionStatus || 'Pending';
        if (studentStatus !== selectedStatusFilter) return false;
      }

      // Search query
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase().trim();
        const matchName = (student.fullName || '').toLowerCase().includes(q);
        const matchReg = (student.studentId || '').toLowerCase().includes(q);
        const matchEmail = (student.email || '').toLowerCase().includes(q);
        const matchClass = (student.level || '').toLowerCase().includes(q);
        const matchSchool = (student.schoolName || '').toLowerCase().includes(q);
        if (!matchName && !matchReg && !matchEmail && !matchClass && !matchSchool) {
          return false;
        }
      }

      return true;
    });
  }, [students, selectedSchoolId, selectedClassFilter, selectedStatusFilter, searchQuery]);

  // Overall counts for summary cards
  const summaryMetrics = useMemo(() => {
    let pending = 0;
    let promoted = 0;
    let repeating = 0;
    let graduated = 0;
    let withdrawnOrTransferred = 0;

    const targetList = selectedSchoolId === 'all' 
      ? students 
      : students.filter(s => s.schoolId === selectedSchoolId);

    targetList.forEach(s => {
      const status = s.promotionStatus || 'Pending';
      if (status === 'Promoted') promoted++;
      else if (status === 'Repeating') repeating++;
      else if (status === 'Graduated') graduated++;
      else if (status === 'Withdrawn' || status === 'Transferred') withdrawnOrTransferred++;
      else pending++;
    });

    return {
      total: targetList.length,
      pending,
      promoted,
      repeating,
      graduated,
      withdrawnOrTransferred
    };
  }, [students, selectedSchoolId]);

  // Handle select/deselect all
  const handleToggleSelectAll = () => {
    if (selectedStudentIds.length === filteredStudents.length && filteredStudents.length > 0) {
      setSelectedStudentIds([]);
    } else {
      setSelectedStudentIds(filteredStudents.map(s => s.id));
    }
  };

  const handleToggleStudent = (id: string) => {
    setSelectedStudentIds(prev => 
      prev.includes(id) ? prev.filter(x => x !== id) : [...prev, id]
    );
  };

  // Notification helper
  const showFeedback = (type: 'success' | 'error', text: string) => {
    setFeedbackMsg({ type, text });
    setTimeout(() => setFeedbackMsg(null), 5000);
  };

  // 1. EXECUTE SINGLE PROMOTION ACTION
  const handleExecuteSingleAction = async () => {
    if (!singleStudentActionModal) return;
    const { student, action, destinationClass, remarks } = singleStudentActionModal;

    setIsProcessing(true);
    try {
      const studentMetrics = studentMetricsMap.get(student.id) || { average: 0, count: 0, attendanceCount: 0 };
      const fromClass = student.level || 'Unassigned';
      const fromSession = student.academicSession || currentSession;
      const toClass = destinationClass;
      const toSession = targetSession;

      // Update student record in "students" collection
      const studentUpdate: Partial<Student> = {
        level: action === 'Graduated' ? 'Graduated' : (action === 'Repeating' ? fromClass : toClass),
        academicSession: toSession,
        promotionStatus: action,
        previousLevel: fromClass,
        previousSession: fromSession,
        lastPromotedAt: new Date().toISOString(),
        lastPromotedBy: adminUser.name || 'Admin',
        lastPromotedByEmail: adminUser.email,
        updatedAt: new Date().toISOString()
      };

      if (action === 'Graduated') {
        studentUpdate.graduationYear = toSession;
      }
      if (action === 'Withdrawn' || action === 'Transferred') {
        studentUpdate.withdrawalReason = remarks || action;
      }

      await updateDoc(doc(db, 'students', student.id), studentUpdate);

      // Find corresponding user account in "users" collection (if registered) and update
      const matchedUser = users.find(u => u.email?.toLowerCase().trim() === student.email?.toLowerCase().trim());
      if (matchedUser) {
        await updateDoc(doc(db, 'users', matchedUser.uid), {
          level: studentUpdate.level,
          academicSession: toSession,
          promotionStatus: action
        });
      }

      // Add record to "student_promotions" collection
      const promotionRecord: Omit<StudentPromotionRecord, 'id'> = {
        studentId: student.id,
        studentUid: matchedUser?.uid || '',
        studentName: student.fullName,
        studentRegNumber: student.studentId || '',
        studentEmail: student.email,
        schoolId: student.schoolId || '',
        schoolName: student.schoolName || 'General',
        fromSession,
        toSession,
        fromClass,
        toClass: studentUpdate.level || toClass,
        status: action,
        overallAverage: studentMetrics.average,
        attendanceCount: studentMetrics.attendanceCount,
        promotedByAdminId: adminUser.uid,
        promotedByAdminEmail: adminUser.email,
        promotedAt: new Date().toISOString(),
        remarks: remarks.trim() || undefined
      };

      await addDoc(collection(db, 'student_promotions'), promotionRecord);

      // Add record to "promotion_audit_logs"
      const auditLog: Omit<PromotionAuditLog, 'id'> = {
        studentId: student.id,
        studentName: student.fullName,
        studentRegNumber: student.studentId,
        schoolId: student.schoolId,
        schoolName: student.schoolName,
        previousClass: fromClass,
        newClass: studentUpdate.level || toClass,
        previousSession: fromSession,
        newSession: toSession,
        status: action,
        adminId: adminUser.uid,
        adminEmail: adminUser.email,
        actionType: action === 'Promoted' ? 'promote' : (action.toLowerCase() as any),
        timestamp: new Date().toISOString(),
        description: `Admin ${adminUser.name} marked ${student.fullName} (${student.studentId}) as ${action}. (${fromClass} in ${fromSession} ➔ ${studentUpdate.level} in ${toSession}). ${remarks ? `Remarks: ${remarks}` : ''}`
      };

      await addDoc(collection(db, 'promotion_audit_logs'), auditLog);

      showFeedback('success', `Successfully processed ${student.fullName} as ${action}!`);
      setSingleStudentActionModal(null);
    } catch (err: any) {
      console.error("Error updating student promotion:", err);
      showFeedback('error', `Failed to update student: ${err.message}`);
    } finally {
      setIsProcessing(false);
    }
  };

  // 2. EXECUTE BULK PROMOTION ACTION
  const handleExecuteBulkAction = async () => {
    if (!bulkActionModal) return;
    const { action, students: targetList, defaultDestinationClass, remarks } = bulkActionModal;

    if (targetList.length === 0) return;

    setIsProcessing(true);
    const exerciseId = `EXERCISE_${Date.now()}`;
    let successCount = 0;
    let failCount = 0;

    try {
      for (const student of targetList) {
        try {
          const studentMetrics = studentMetricsMap.get(student.id) || { average: 0, count: 0, attendanceCount: 0 };
          const fromClass = student.level || 'Unassigned';
          const fromSession = student.academicSession || currentSession;
          
          // Determine toClass
          let toClass = destinationOverrides[student.id] || defaultDestinationClass || getSuggestedDestinationClass(fromClass, action);
          if (action === 'Repeating') toClass = fromClass;
          if (action === 'Graduated') toClass = 'Graduated';

          const toSession = targetSession;

          // Update student record
          const studentUpdate: Partial<Student> = {
            level: action === 'Repeating' ? fromClass : toClass,
            academicSession: toSession,
            promotionStatus: action,
            previousLevel: fromClass,
            previousSession: fromSession,
            lastPromotedAt: new Date().toISOString(),
            lastPromotedBy: adminUser.name || 'Admin',
            lastPromotedByEmail: adminUser.email,
            updatedAt: new Date().toISOString()
          };

          if (action === 'Graduated') {
            studentUpdate.graduationYear = toSession;
          }
          if (action === 'Withdrawn' || action === 'Transferred') {
            studentUpdate.withdrawalReason = remarks || action;
          }

          await updateDoc(doc(db, 'students', student.id), studentUpdate);

          // Update user record if exists
          const matchedUser = users.find(u => u.email?.toLowerCase().trim() === student.email?.toLowerCase().trim());
          if (matchedUser) {
            await updateDoc(doc(db, 'users', matchedUser.uid), {
              level: studentUpdate.level,
              academicSession: toSession,
              promotionStatus: action
            });
          }

          // Add to student_promotions
          await addDoc(collection(db, 'student_promotions'), {
            studentId: student.id,
            studentUid: matchedUser?.uid || '',
            studentName: student.fullName,
            studentRegNumber: student.studentId || '',
            studentEmail: student.email,
            schoolId: student.schoolId || '',
            schoolName: student.schoolName || 'General',
            fromSession,
            toSession,
            fromClass,
            toClass: studentUpdate.level || toClass,
            status: action,
            overallAverage: studentMetrics.average,
            attendanceCount: studentMetrics.attendanceCount,
            promotedByAdminId: adminUser.uid,
            promotedByAdminEmail: adminUser.email,
            promotedAt: new Date().toISOString(),
            remarks: remarks.trim() || undefined,
            exerciseId
          });

          // Add to promotion_audit_logs
          await addDoc(collection(db, 'promotion_audit_logs'), {
            studentId: student.id,
            studentName: student.fullName,
            studentRegNumber: student.studentId,
            schoolId: student.schoolId,
            schoolName: student.schoolName,
            previousClass: fromClass,
            newClass: studentUpdate.level || toClass,
            previousSession: fromSession,
            newSession: toSession,
            status: action,
            adminId: adminUser.uid,
            adminEmail: adminUser.email,
            actionType: 'bulk_promote',
            timestamp: new Date().toISOString(),
            description: `[Bulk Exercise ${exerciseId}] Admin ${adminUser.name} processed ${student.fullName} as ${action} (${fromClass} ➔ ${studentUpdate.level}) for session ${toSession}.`
          });

          successCount++;
        } catch (subErr) {
          console.error("Sub-error promoting student:", student.id, subErr);
          failCount++;
        }
      }

      showFeedback('success', `Bulk operation completed: ${successCount} students updated successfully.${failCount > 0 ? ` (${failCount} failed)` : ''}`);
      setSelectedStudentIds([]);
      setBulkActionModal(null);
    } catch (err: any) {
      showFeedback('error', `Bulk promotion encountered an error: ${err.message}`);
    } finally {
      setIsProcessing(false);
    }
  };

  // 3. AUTO-PROMOTE ELIGIBLE STUDENTS
  const handlePrepareAutoPromote = () => {
    const minScore = settings?.minPassingAverage ?? editMinPassingAvg ?? 50;

    // Scan eligible students
    const eligible = filteredStudents
      .filter(s => (s.promotionStatus || 'Pending') === 'Pending')
      .map(student => {
        const metrics = studentMetricsMap.get(student.id) || { average: 0, count: 0, attendanceCount: 0 };
        const currentClass = student.level || 'Unassigned';
        const targetClass = getSuggestedDestinationClass(currentClass, 'Promoted');
        return {
          student,
          currentClass,
          targetClass,
          averageScore: metrics.average,
          attendanceCount: metrics.attendanceCount
        };
      })
      .filter(item => {
        // Pass if average >= benchmark, or if no exams written yet (or benchmark is 0)
        return item.averageScore >= minScore || item.averageScore === 0;
      });

    if (eligible.length === 0) {
      showFeedback('error', 'No eligible pending students found matching the class progression and passing score benchmark.');
      return;
    }

    setAutoPromoteModal({
      eligibleStudents: eligible,
      selectedStudentIds: eligible.map(e => e.student.id),
      remarks: `Automated Class Progression (Benchmark: ${minScore}%)`
    });
  };

  const handleExecuteAutoPromote = async () => {
    if (!autoPromoteModal) return;
    const { eligibleStudents, selectedStudentIds: chosenIds, remarks } = autoPromoteModal;

    const targets = eligibleStudents.filter(e => chosenIds.includes(e.student.id));
    if (targets.length === 0) return;

    setIsProcessing(true);
    const exerciseId = `AUTO_EXERCISE_${Date.now()}`;
    let successCount = 0;

    try {
      for (const item of targets) {
        const { student, currentClass, targetClass, averageScore, attendanceCount } = item;
        const fromSession = student.academicSession || currentSession;
        const toSession = targetSession;

        const studentUpdate: Partial<Student> = {
          level: targetClass,
          academicSession: toSession,
          promotionStatus: targetClass === 'Graduated' ? 'Graduated' : 'Promoted',
          previousLevel: currentClass,
          previousSession: fromSession,
          lastPromotedAt: new Date().toISOString(),
          lastPromotedBy: `${adminUser.name} (Auto-Promote)`,
          lastPromotedByEmail: adminUser.email,
          updatedAt: new Date().toISOString()
        };

        if (targetClass === 'Graduated') {
          studentUpdate.graduationYear = toSession;
        }

        await updateDoc(doc(db, 'students', student.id), studentUpdate);

        const matchedUser = users.find(u => u.email?.toLowerCase().trim() === student.email?.toLowerCase().trim());
        if (matchedUser) {
          await updateDoc(doc(db, 'users', matchedUser.uid), {
            level: studentUpdate.level,
            academicSession: toSession,
            promotionStatus: studentUpdate.promotionStatus
          });
        }

        await addDoc(collection(db, 'student_promotions'), {
          studentId: student.id,
          studentUid: matchedUser?.uid || '',
          studentName: student.fullName,
          studentRegNumber: student.studentId || '',
          studentEmail: student.email,
          schoolId: student.schoolId || '',
          schoolName: student.schoolName || 'General',
          fromSession,
          toSession,
          fromClass: currentClass,
          toClass: targetClass,
          status: studentUpdate.promotionStatus as StudentPromotionStatus,
          overallAverage: averageScore,
          attendanceCount,
          promotedByAdminId: adminUser.uid,
          promotedByAdminEmail: adminUser.email,
          promotedAt: new Date().toISOString(),
          remarks: remarks.trim() || undefined,
          exerciseId
        });

        await addDoc(collection(db, 'promotion_audit_logs'), {
          studentId: student.id,
          studentName: student.fullName,
          studentRegNumber: student.studentId,
          schoolId: student.schoolId,
          schoolName: student.schoolName,
          previousClass: currentClass,
          newClass: targetClass,
          previousSession: fromSession,
          newSession: toSession,
          status: studentUpdate.promotionStatus as StudentPromotionStatus,
          adminId: adminUser.uid,
          adminEmail: adminUser.email,
          actionType: 'auto_promote',
          timestamp: new Date().toISOString(),
          description: `[Auto-Promotion Exercise] System auto-promoted ${student.fullName} (${student.studentId}) from ${currentClass} to ${targetClass} for ${toSession}. Average Score: ${averageScore}%.`
        });

        successCount++;
      }

      showFeedback('success', `Auto-promotion successfully processed for ${successCount} eligible students!`);
      setAutoPromoteModal(null);
    } catch (err: any) {
      showFeedback('error', `Auto-promotion error: ${err.message}`);
    } finally {
      setIsProcessing(false);
    }
  };

  // 4. REVERSE / UNDO PROMOTION
  const handleReversePromotion = async (record: StudentPromotionRecord) => {
    if (!isSuperAdmin) {
      showFeedback('error', 'Only Super Administrators possess privilege to reverse or undo student promotion records.');
      return;
    }

    const confirmReverse = window.confirm(
      `Are you sure you want to REVERSE the promotion for ${record.studentName}?\n\nThis will restore the student to ${record.fromClass} (${record.fromSession}) and flag this record as reversed.`
    );
    if (!confirmReverse) return;

    setIsProcessing(true);
    try {
      // Revert student record
      await updateDoc(doc(db, 'students', record.studentId), {
        level: record.fromClass,
        academicSession: record.fromSession,
        promotionStatus: 'Pending',
        updatedAt: new Date().toISOString()
      });

      // Revert user if exists
      const matchedUser = users.find(u => u.email?.toLowerCase().trim() === record.studentEmail?.toLowerCase().trim());
      if (matchedUser) {
        await updateDoc(doc(db, 'users', matchedUser.uid), {
          level: record.fromClass,
          academicSession: record.fromSession,
          promotionStatus: 'Pending'
        });
      }

      // Mark promotion record as reversed
      await updateDoc(doc(db, 'student_promotions', record.id), {
        isReversed: true,
        reversedAt: new Date().toISOString(),
        reversedByAdminEmail: adminUser.email
      });

      // Audit Log
      await addDoc(collection(db, 'promotion_audit_logs'), {
        studentId: record.studentId,
        studentName: record.studentName,
        studentRegNumber: record.studentRegNumber,
        schoolId: record.schoolId,
        schoolName: record.schoolName,
        previousClass: record.toClass,
        newClass: record.fromClass,
        previousSession: record.toSession,
        newSession: record.fromSession,
        status: 'Pending',
        adminId: adminUser.uid,
        adminEmail: adminUser.email,
        actionType: 'reverse',
        timestamp: new Date().toISOString(),
        description: `Admin ${adminUser.name} reversed promotion record (${record.id}) for ${record.studentName}, restoring class from ${record.toClass} back to ${record.fromClass}.`
      });

      showFeedback('success', `Promotion for ${record.studentName} has been successfully reversed.`);
    } catch (err: any) {
      showFeedback('error', `Failed to reverse promotion: ${err.message}`);
    } finally {
      setIsProcessing(false);
    }
  };

  // 5. SAVE SETTINGS
  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isSuperAdmin) {
      showFeedback('error', 'Only Super Administrators can update global promotion progression rules.');
      return;
    }

    setIsProcessing(true);
    try {
      const payload: PromotionSettings = {
        id: 'default_settings',
        currentSession,
        nextSession: targetSession,
        progressionRules: editProgressionRules,
        minPassingAverage: editMinPassingAvg,
        autoCalculateAverage: true,
        updatedAt: new Date().toISOString(),
        updatedBy: adminUser.email
      };

      await setDoc(doc(db, 'promotion_settings', 'default_settings'), payload);

      await addDoc(collection(db, 'promotion_audit_logs'), {
        studentId: 'SYSTEM',
        studentName: 'Global Settings',
        previousClass: '',
        newClass: '',
        previousSession: currentSession,
        newSession: targetSession,
        status: 'Pending',
        adminId: adminUser.uid,
        adminEmail: adminUser.email,
        actionType: 'settings_update',
        timestamp: new Date().toISOString(),
        description: `Admin ${adminUser.name} updated global class progression rules and academic session settings (Current: ${currentSession}, Target: ${targetSession}, Min Passing Avg: ${editMinPassingAvg}%).`
      });

      showFeedback('success', 'Promotion configuration and progression rules saved successfully!');
    } catch (err: any) {
      showFeedback('error', `Failed to save settings: ${err.message}`);
    } finally {
      setIsProcessing(false);
    }
  };

  // Add rule to edit list
  const handleAddProgressionRule = () => {
    if (!newFromClass.trim() || !newToClass.trim()) {
      alert('Please fill in both Origin Class and Destination Class.');
      return;
    }
    const newRule: ClassProgressionRule = {
      id: `rule_${Date.now()}`,
      fromClass: newFromClass.trim(),
      toClass: newToClass.trim(),
      category: newCategory.trim() || 'General',
      order: editProgressionRules.length + 1,
      passingAverageRequired: newPassingAvg
    };
    setEditProgressionRules([...editProgressionRules, newRule]);
    setNewFromClass('');
    setNewToClass('');
    setNewPassingAvg(50);
  };

  const handleDeleteProgressionRule = (ruleId: string) => {
    setEditProgressionRules(editProgressionRules.filter(r => r.id !== ruleId));
  };

  // 6. EXPORT TO CSV
  const handleExportCSV = () => {
    const headers = [
      'Student Full Name',
      'Registration Number',
      'Email Address',
      'School',
      'Current Class',
      'Current Session',
      'Overall Average (%)',
      'Attendance Count',
      'Promotion Status',
      'Suggested Next Class',
      'Last Promoted Date',
      'Promoted By'
    ];

    const rows = filteredStudents.map(student => {
      const metrics = studentMetricsMap.get(student.id) || { average: 0, count: 0, attendanceCount: 0 };
      const currentClass = student.level || 'Unassigned';
      const status = student.promotionStatus || 'Pending';
      const destination = destinationOverrides[student.id] || getSuggestedDestinationClass(currentClass, status);

      return [
        `"${student.fullName || ''}"`,
        `"${student.studentId || ''}"`,
        `"${student.email || ''}"`,
        `"${student.schoolName || 'General'}"`,
        `"${currentClass}"`,
        `"${student.academicSession || currentSession}"`,
        `"${metrics.average}%"`,
        `"${metrics.attendanceCount}"`,
        `"${status}"`,
        `"${destination}"`,
        `"${student.lastPromotedAt ? new Date(student.lastPromotedAt).toLocaleDateString() : 'N/A'}"`,
        `"${student.lastPromotedBy || 'N/A'}"`
      ];
    });

    const csvContent = 'data:text/csv;charset=utf-8,' + [headers.join(','), ...rows.map(e => e.join(','))].join('\n');
    const encodedUri = encodeURI(csvContent);
    const link = document.createElement('a');
    link.setAttribute('href', encodedUri);
    link.setAttribute('download', `Student_Promotion_Register_${currentSession.replace('/', '_')}_to_${targetSession.replace('/', '_')}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  // 7. PRINT PROMOTION REGISTER
  const handlePrintPromotionList = () => {
    window.print();
  };

  return (
    <div className="space-y-6" id="student-promotion-container">
      {/* Printable Sheet Header (hidden on screen, visible on print) */}
      <div className="hidden print:block p-4 border-b-2 border-slate-900 mb-6 font-sans">
        <div className="flex justify-between items-center">
          <div>
            <h1 className="text-2xl font-black uppercase tracking-wider text-slate-950">TonyGists Smart Test Hub</h1>
            <h2 className="text-base font-bold text-slate-800">Official Student Promotion & Academic Progression Register</h2>
            <p className="text-xs text-slate-600 mt-1">
              Academic Session: <span className="font-bold text-slate-900">{currentSession} ➔ {targetSession}</span> | 
              School: <span className="font-bold text-slate-900">{selectedSchoolId === 'all' ? 'All Registered Schools' : schools.find(s => s.id === selectedSchoolId)?.name || selectedSchoolId}</span> | 
              Generated on: <span className="font-bold text-slate-900">{new Date().toLocaleString()}</span>
            </p>
          </div>
          <div className="text-right">
            <span className="inline-block px-3 py-1 bg-slate-900 text-white text-xs font-mono font-bold rounded">
              CONFIDENTIAL REPORT
            </span>
          </div>
        </div>
      </div>

      {/* Main Top Header */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 bg-gradient-to-r from-slate-900 via-indigo-950 to-slate-900 text-white p-6 rounded-2xl shadow-md border border-slate-800">
        <div>
          <div className="flex items-center gap-2.5 mb-1.5">
            <div className="p-2 bg-indigo-500/20 border border-indigo-400/30 rounded-xl text-indigo-400">
              <GraduationCap className="h-6 w-6" />
            </div>
            <div>
              <h1 className="text-2xl font-bold tracking-tight text-white flex items-center gap-2">
                <span>Student Promotion Management</span>
                <span className="text-[11px] px-2.5 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300 border border-emerald-500/30 font-mono font-semibold uppercase tracking-wider">
                  Academic Progression Engine
                </span>
              </h1>
              <p className="text-xs text-slate-300 mt-0.5">
                Manage student class progressions, advance academic sessions, process bulk & individual promotions, and track academic records.
              </p>
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleExportCSV}
            className="flex items-center gap-1.5 px-3 py-2 bg-slate-800 hover:bg-slate-700 text-slate-200 hover:text-white rounded-xl text-xs font-semibold border border-slate-700 shadow-xs transition cursor-pointer"
            title="Export full list to CSV spreadsheet"
          >
            <Download className="h-4 w-4 text-emerald-400" />
            <span>Export CSV</span>
          </button>

          <button
            type="button"
            onClick={handlePrintPromotionList}
            className="flex items-center gap-1.5 px-3 py-2 bg-slate-800 hover:bg-slate-700 text-slate-200 hover:text-white rounded-xl text-xs font-semibold border border-slate-700 shadow-xs transition cursor-pointer"
            title="Print Official Promotion Register"
          >
            <Printer className="h-4 w-4 text-sky-400" />
            <span>Print Register</span>
          </button>

          <button
            type="button"
            onClick={handlePrepareAutoPromote}
            className="flex items-center gap-1.5 px-4 py-2 bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-500 hover:to-teal-500 text-white rounded-xl text-xs font-bold shadow-md transition cursor-pointer"
          >
            <Sparkles className="h-4 w-4 text-amber-300" />
            <span>Auto-Promote Eligible</span>
          </button>
        </div>
      </div>

      {/* Feedback Banner */}
      {feedbackMsg && (
        <div 
          className={`p-4 rounded-xl text-xs font-bold flex items-center justify-between shadow-xs transition animate-fade-in ${
            feedbackMsg.type === 'success' 
              ? 'bg-emerald-50 text-emerald-800 border-l-4 border-emerald-500' 
              : 'bg-rose-50 text-rose-800 border-l-4 border-rose-500'
          }`}
        >
          <div className="flex items-center gap-2">
            {feedbackMsg.type === 'success' ? (
              <CheckCircle className="h-4 w-4 text-emerald-600 flex-shrink-0" />
            ) : (
              <AlertTriangle className="h-4 w-4 text-rose-600 flex-shrink-0" />
            )}
            <span>{feedbackMsg.text}</span>
          </div>
          <button 
            type="button" 
            onClick={() => setFeedbackMsg(null)}
            className="text-slate-500 hover:text-slate-800 font-bold ml-2 cursor-pointer"
          >
            ×
          </button>
        </div>
      )}

      {/* KPI Summary Cards */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
        <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-xs flex flex-col justify-between">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-semibold text-slate-500 uppercase tracking-wider">Total Roster</span>
            <Users className="h-4 w-4 text-indigo-600" />
          </div>
          <div className="mt-2">
            <span className="text-2xl font-black text-slate-900">{summaryMetrics.total}</span>
            <span className="text-[10px] text-slate-400 block mt-0.5">Students in registry</span>
          </div>
        </div>

        <div className="bg-white p-4 rounded-2xl border border-amber-200/80 bg-amber-50/20 shadow-xs flex flex-col justify-between">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-semibold text-amber-700 uppercase tracking-wider">Awaiting (Pending)</span>
            <Clock className="h-4 w-4 text-amber-600" />
          </div>
          <div className="mt-2">
            <span className="text-2xl font-black text-amber-700">{summaryMetrics.pending}</span>
            <span className="text-[10px] text-amber-600/80 block mt-0.5">Ready for review</span>
          </div>
        </div>

        <div className="bg-white p-4 rounded-2xl border border-emerald-200/80 bg-emerald-50/20 shadow-xs flex flex-col justify-between">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-semibold text-emerald-700 uppercase tracking-wider">Promoted</span>
            <TrendingUp className="h-4 w-4 text-emerald-600" />
          </div>
          <div className="mt-2">
            <span className="text-2xl font-black text-emerald-700">{summaryMetrics.promoted}</span>
            <span className="text-[10px] text-emerald-600/80 block mt-0.5">Advanced to next class</span>
          </div>
        </div>

        <div className="bg-white p-4 rounded-2xl border border-blue-200/80 bg-blue-50/20 shadow-xs flex flex-col justify-between">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-semibold text-blue-700 uppercase tracking-wider">Repeating</span>
            <RotateCcw className="h-4 w-4 text-blue-600" />
          </div>
          <div className="mt-2">
            <span className="text-2xl font-black text-blue-700">{summaryMetrics.repeating}</span>
            <span className="text-[10px] text-blue-600/80 block mt-0.5">Retained in level</span>
          </div>
        </div>

        <div className="bg-white p-4 rounded-2xl border border-violet-200/80 bg-violet-50/20 shadow-xs flex flex-col justify-between">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-semibold text-violet-700 uppercase tracking-wider">Graduated</span>
            <Award className="h-4 w-4 text-violet-600" />
          </div>
          <div className="mt-2">
            <span className="text-2xl font-black text-violet-700">{summaryMetrics.graduated}</span>
            <span className="text-[10px] text-violet-600/80 block mt-0.5">Alumni / Final year</span>
          </div>
        </div>

        <div className="bg-white p-4 rounded-2xl border border-rose-200/80 bg-rose-50/20 shadow-xs flex flex-col justify-between">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-semibold text-rose-700 uppercase tracking-wider">Withdrawn/Transferred</span>
            <UserX className="h-4 w-4 text-rose-600" />
          </div>
          <div className="mt-2">
            <span className="text-2xl font-black text-rose-700">{summaryMetrics.withdrawnOrTransferred}</span>
            <span className="text-[10px] text-rose-600/80 block mt-0.5">Archived from active</span>
          </div>
        </div>
      </div>

      {/* Tab Navigation */}
      <div className="flex border-b border-slate-200 gap-2 overflow-x-auto pb-px">
        <button
          type="button"
          onClick={() => setActiveTab('desk')}
          className={`flex items-center gap-2 px-4 py-2.5 text-xs font-bold tracking-wide border-b-2 transition cursor-pointer whitespace-nowrap ${
            activeTab === 'desk'
              ? 'border-indigo-600 text-indigo-600 bg-indigo-50/40 rounded-t-lg'
              : 'border-transparent text-slate-500 hover:text-slate-800'
          }`}
        >
          <GraduationCap className="h-4 w-4" />
          <span>Active Promotion Desk ({filteredStudents.length})</span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('history')}
          className={`flex items-center gap-2 px-4 py-2.5 text-xs font-bold tracking-wide border-b-2 transition cursor-pointer whitespace-nowrap ${
            activeTab === 'history'
              ? 'border-indigo-600 text-indigo-600 bg-indigo-50/40 rounded-t-lg'
              : 'border-transparent text-slate-500 hover:text-slate-800'
          }`}
        >
          <FileText className="h-4 w-4" />
          <span>Promotion History Register ({promotionHistory.length})</span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('audit')}
          className={`flex items-center gap-2 px-4 py-2.5 text-xs font-bold tracking-wide border-b-2 transition cursor-pointer whitespace-nowrap ${
            activeTab === 'audit'
              ? 'border-indigo-600 text-indigo-600 bg-indigo-50/40 rounded-t-lg'
              : 'border-transparent text-slate-500 hover:text-slate-800'
          }`}
        >
          <ShieldCheck className="h-4 w-4" />
          <span>Audit Trail & Security Logs ({auditLogs.length})</span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('settings')}
          className={`flex items-center gap-2 px-4 py-2.5 text-xs font-bold tracking-wide border-b-2 transition cursor-pointer whitespace-nowrap ${
            activeTab === 'settings'
              ? 'border-indigo-600 text-indigo-600 bg-indigo-50/40 rounded-t-lg'
              : 'border-transparent text-slate-500 hover:text-slate-800'
          }`}
        >
          <Sliders className="h-4 w-4" />
          <span>Progression Rules & Settings</span>
        </button>
      </div>

      {/* 1. ACTIVE PROMOTION DESK TAB */}
      {activeTab === 'desk' && (
        <div className="space-y-4 animate-fade-in">
          {/* Controls & Filter Panel */}
          <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-xs space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
              {/* Current Session Selector */}
              <div>
                <label className="block text-[10px] uppercase font-bold text-slate-500 mb-1">
                  1. Current Academic Session
                </label>
                <div className="relative">
                  <select
                    value={currentSession}
                    onChange={(e) => setCurrentSession(e.target.value)}
                    className="w-full bg-slate-50 border border-slate-300 rounded-xl px-3 py-2 text-xs font-bold text-slate-800 focus:bg-white focus:border-indigo-500 focus:outline-hidden"
                  >
                    {STANDARD_ACADEMIC_SESSIONS.map(s => (
                      <option key={`curr_${s}`} value={s}>{s}</option>
                    ))}
                  </select>
                </div>
              </div>

              {/* Target / Destination Session Selector */}
              <div>
                <label className="block text-[10px] uppercase font-bold text-slate-500 mb-1">
                  2. Destination Academic Session
                </label>
                <div className="relative">
                  <select
                    value={targetSession}
                    onChange={(e) => setTargetSession(e.target.value)}
                    className="w-full bg-indigo-50/50 border border-indigo-200 rounded-xl px-3 py-2 text-xs font-bold text-indigo-900 focus:bg-white focus:border-indigo-500 focus:outline-hidden"
                  >
                    {STANDARD_ACADEMIC_SESSIONS.map(s => (
                      <option key={`target_${s}`} value={s}>{s}</option>
                    ))}
                  </select>
                </div>
              </div>

              {/* School Filter */}
              <div>
                <label className="block text-[10px] uppercase font-bold text-slate-500 mb-1">
                  3. School / Organization
                </label>
                <select
                  disabled={!isSuperAdmin && !!adminSchoolId}
                  value={selectedSchoolId}
                  onChange={(e) => setSelectedSchoolId(e.target.value)}
                  className="w-full bg-slate-50 border border-slate-300 rounded-xl px-3 py-2 text-xs font-semibold text-slate-800 focus:bg-white focus:border-indigo-500 focus:outline-hidden"
                >
                  {isSuperAdmin && <option value="all">All Registered Schools ({schools.length})</option>}
                  {schools.map(s => (
                    <option key={s.id} value={s.id}>{s.name}</option>
                  ))}
                </select>
              </div>

              {/* Class Filter */}
              <div>
                <label className="block text-[10px] uppercase font-bold text-slate-500 mb-1">
                  4. Class / Education Level
                </label>
                <select
                  value={selectedClassFilter}
                  onChange={(e) => setSelectedClassFilter(e.target.value)}
                  className="w-full bg-slate-50 border border-slate-300 rounded-xl px-3 py-2 text-xs font-semibold text-slate-800 focus:bg-white focus:border-indigo-500 focus:outline-hidden"
                >
                  <option value="all">All Classes & Levels</option>
                  {ALL_EDUCATION_LEVELS.map(lvl => (
                    <option key={lvl} value={lvl}>{lvl}</option>
                  ))}
                </select>
              </div>

              {/* Promotion Status Filter */}
              <div>
                <label className="block text-[10px] uppercase font-bold text-slate-500 mb-1">
                  5. Status Filter
                </label>
                <select
                  value={selectedStatusFilter}
                  onChange={(e) => setSelectedStatusFilter(e.target.value)}
                  className="w-full bg-slate-50 border border-slate-300 rounded-xl px-3 py-2 text-xs font-semibold text-slate-800 focus:bg-white focus:border-indigo-500 focus:outline-hidden"
                >
                  <option value="all">All Promotion Statuses</option>
                  <option value="Pending">⏳ Pending (Awaiting Promotion)</option>
                  <option value="Promoted">✅ Promoted</option>
                  <option value="Repeating">🔄 Repeating</option>
                  <option value="Graduated">🎓 Graduated</option>
                  <option value="Withdrawn">🚪 Withdrawn</option>
                  <option value="Transferred">🔄 Transferred</option>
                </select>
              </div>
            </div>

            {/* Search Input & Selection info */}
            <div className="flex flex-col sm:flex-row items-center justify-between gap-3 pt-2 border-t border-slate-100">
              <div className="relative w-full sm:w-80">
                <Search className="absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search by name, ID number, class..."
                  className="w-full pl-9 pr-3 py-1.5 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-800 focus:bg-white focus:border-indigo-500 focus:outline-hidden"
                />
              </div>

              <div className="flex items-center gap-3 text-xs text-slate-500 w-full sm:w-auto justify-between sm:justify-end">
                <span>
                  Showing <strong className="text-slate-900">{filteredStudents.length}</strong> of {students.length} students
                </span>
                {selectedStudentIds.length > 0 && (
                  <span className="px-2.5 py-0.5 rounded-full bg-indigo-100 text-indigo-800 font-bold text-[11px]">
                    {selectedStudentIds.length} Selected
                  </span>
                )}
              </div>
            </div>
          </div>

          {/* Floating / Sticky Bulk Action Bar */}
          {selectedStudentIds.length > 0 && (
            <div className="p-3 bg-indigo-950 text-white rounded-2xl shadow-lg flex flex-wrap items-center justify-between gap-3 border border-indigo-800 animate-fade-in">
              <div className="flex items-center gap-2">
                <span className="px-2.5 py-1 bg-indigo-800 text-indigo-200 rounded-lg text-xs font-mono font-bold">
                  {selectedStudentIds.length} Selected
                </span>
                <span className="text-xs text-slate-300">
                  Ready for bulk session advancement into <strong className="text-white">{targetSession}</strong>
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    const chosen = filteredStudents.filter(s => selectedStudentIds.includes(s.id));
                    setBulkActionModal({
                      action: 'Promoted',
                      students: chosen,
                      remarks: 'Bulk Class Promotion'
                    });
                  }}
                  className="flex items-center gap-1.5 px-3 py-1.5 bg-emerald-600 hover:bg-emerald-500 text-white rounded-xl text-xs font-bold shadow-xs cursor-pointer"
                >
                  <TrendingUp className="h-3.5 w-3.5" />
                  <span>Promote Selected</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    const chosen = filteredStudents.filter(s => selectedStudentIds.includes(s.id));
                    setBulkActionModal({
                      action: 'Repeating',
                      students: chosen,
                      remarks: 'Retained in class for repeat'
                    });
                  }}
                  className="flex items-center gap-1.5 px-3 py-1.5 bg-amber-600 hover:bg-amber-500 text-white rounded-xl text-xs font-bold shadow-xs cursor-pointer"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  <span>Mark Repeating</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    const chosen = filteredStudents.filter(s => selectedStudentIds.includes(s.id));
                    setBulkActionModal({
                      action: 'Graduated',
                      students: chosen,
                      remarks: 'Graduation Completion'
                    });
                  }}
                  className="flex items-center gap-1.5 px-3 py-1.5 bg-violet-600 hover:bg-violet-500 text-white rounded-xl text-xs font-bold shadow-xs cursor-pointer"
                >
                  <Award className="h-3.5 w-3.5" />
                  <span>Mark Graduated</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    const chosen = filteredStudents.filter(s => selectedStudentIds.includes(s.id));
                    setBulkActionModal({
                      action: 'Withdrawn',
                      students: chosen,
                      remarks: 'Withdrawn / Transferred'
                    });
                  }}
                  className="flex items-center gap-1.5 px-3 py-1.5 bg-rose-700 hover:bg-rose-600 text-white rounded-xl text-xs font-bold shadow-xs cursor-pointer"
                >
                  <UserX className="h-3.5 w-3.5" />
                  <span>Mark Withdrawn</span>
                </button>

                <button
                  type="button"
                  onClick={() => setSelectedStudentIds([])}
                  className="px-2.5 py-1.5 bg-slate-800 hover:bg-slate-700 text-slate-300 rounded-xl text-xs font-semibold cursor-pointer"
                >
                  Deselect All
                </button>
              </div>
            </div>
          )}

          {/* Student Promotion Table */}
          <div className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs border-collapse">
                <thead>
                  <tr className="bg-slate-50/80 border-b border-slate-200 text-slate-600 font-bold uppercase tracking-wider text-[10px]">
                    <th className="p-3 w-10 text-center">
                      <input
                        type="checkbox"
                        checked={selectedStudentIds.length === filteredStudents.length && filteredStudents.length > 0}
                        onChange={handleToggleSelectAll}
                        className="rounded border-slate-300 text-indigo-600 focus:ring-indigo-500 cursor-pointer"
                      />
                    </th>
                    <th className="p-3">Student Name & Reg No</th>
                    <th className="p-3">School / Org</th>
                    <th className="p-3">Current Class & Session</th>
                    <th className="p-3 text-center">CBT Average</th>
                    <th className="p-3 text-center">Attendance</th>
                    <th className="p-3 text-center">Status</th>
                    <th className="p-3">Destination Class</th>
                    <th className="p-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredStudents.map((student) => {
                    const metrics = studentMetricsMap.get(student.id) || { average: 0, count: 0, attendanceCount: 0 };
                    const currentClass = student.level || 'Unassigned';
                    const currentStudSession = student.academicSession || currentSession;
                    const status = student.promotionStatus || 'Pending';
                    const isSelected = selectedStudentIds.includes(student.id);
                    
                    const suggestedDest = destinationOverrides[student.id] || getSuggestedDestinationClass(currentClass, status);

                    return (
                      <tr 
                        key={student.id} 
                        className={`hover:bg-slate-50/80 transition ${isSelected ? 'bg-indigo-50/30' : ''}`}
                      >
                        {/* Checkbox */}
                        <td className="p-3 text-center">
                          <input
                            type="checkbox"
                            checked={isSelected}
                            onChange={() => handleToggleStudent(student.id)}
                            className="rounded border-slate-300 text-indigo-600 focus:ring-indigo-500 cursor-pointer"
                          />
                        </td>

                        {/* Student Name */}
                        <td className="p-3">
                          <div className="flex items-center gap-2.5">
                            {student.passportPhoto ? (
                              <img 
                                src={student.passportPhoto} 
                                alt={student.fullName} 
                                className="w-8 h-8 rounded-full object-cover border border-slate-200 flex-shrink-0"
                              />
                            ) : (
                              <div className="w-8 h-8 rounded-full bg-slate-100 border border-slate-200 flex items-center justify-center font-bold text-slate-600 flex-shrink-0">
                                {(student.fullName || 'S')[0]}
                              </div>
                            )}
                            <div>
                              <span className="font-bold text-slate-900 block">{student.fullName}</span>
                              <span className="text-[10px] font-mono text-slate-500">{student.studentId || 'No Reg No'}</span>
                            </div>
                          </div>
                        </td>

                        {/* School */}
                        <td className="p-3">
                          <span className="px-2 py-0.5 rounded-md bg-slate-100 text-slate-700 font-medium text-[11px]">
                            {student.schoolName || 'General'}
                          </span>
                        </td>

                        {/* Current Class & Session */}
                        <td className="p-3">
                          <div className="font-semibold text-slate-800">{currentClass}</div>
                          <div className="text-[10px] text-slate-400 font-mono">{currentStudSession}</div>
                        </td>

                        {/* Overall Average */}
                        <td className="p-3 text-center">
                          {metrics.count > 0 ? (
                            <span 
                              className={`inline-block px-2.5 py-0.5 rounded-full font-bold font-mono text-[11px] ${
                                metrics.average >= 50 
                                  ? 'bg-emerald-100 text-emerald-800 border border-emerald-200' 
                                  : 'bg-rose-100 text-rose-800 border border-rose-200'
                              }`}
                            >
                              {metrics.average}%
                            </span>
                          ) : (
                            <span className="text-slate-400 text-[10px] italic">No Exams</span>
                          )}
                        </td>

                        {/* Attendance */}
                        <td className="p-3 text-center">
                          <span className="px-2 py-0.5 rounded-md bg-slate-100 text-slate-700 font-mono text-[11px]">
                            {metrics.attendanceCount} days
                          </span>
                        </td>

                        {/* Status */}
                        <td className="p-3 text-center">
                          <span 
                            className={`inline-block px-2.5 py-0.5 rounded-full font-bold text-[10px] tracking-wide uppercase ${
                              status === 'Promoted' ? 'bg-emerald-100 text-emerald-800' :
                              status === 'Repeating' ? 'bg-amber-100 text-amber-800' :
                              status === 'Graduated' ? 'bg-violet-100 text-violet-800' :
                              status === 'Withdrawn' || status === 'Transferred' ? 'bg-rose-100 text-rose-800' :
                              'bg-slate-100 text-slate-600'
                            }`}
                          >
                            {status}
                          </span>
                        </td>

                        {/* Destination Class */}
                        <td className="p-3">
                          <select
                            value={suggestedDest}
                            onChange={(e) => {
                              setDestinationOverrides({
                                ...destinationOverrides,
                                [student.id]: e.target.value
                              });
                            }}
                            className="bg-slate-50 border border-slate-200 rounded-lg px-2 py-1 text-[11px] font-semibold text-indigo-950 focus:bg-white focus:border-indigo-500 focus:outline-hidden"
                          >
                            <option value="Graduated">🎓 Graduated</option>
                            <option value="Repeating">🔄 Repeating ({currentClass})</option>
                            <option value="Withdrawn">🚪 Withdrawn</option>
                            <option value="Transferred">🔄 Transferred</option>
                            <option disabled>──────────</option>
                            {ALL_EDUCATION_LEVELS.map(lvl => (
                              <option key={lvl} value={lvl}>{lvl}</option>
                            ))}
                          </select>
                        </td>

                        {/* Action Buttons */}
                        <td className="p-3 text-right">
                          <div className="flex items-center justify-end gap-1">
                            <button
                              type="button"
                              onClick={() => {
                                setSingleStudentActionModal({
                                  student,
                                  action: 'Promoted',
                                  destinationClass: suggestedDest,
                                  remarks: ''
                                });
                              }}
                              className="px-2 py-1 bg-emerald-600 hover:bg-emerald-700 text-white rounded-md text-[10px] font-bold shadow-xs transition cursor-pointer"
                              title="Promote Student"
                            >
                              Promote
                            </button>

                            <button
                              type="button"
                              onClick={() => {
                                setSingleStudentActionModal({
                                  student,
                                  action: 'Repeating',
                                  destinationClass: currentClass,
                                  remarks: 'Repeating academic session'
                                });
                              }}
                              className="px-2 py-1 bg-amber-500 hover:bg-amber-600 text-white rounded-md text-[10px] font-bold shadow-xs transition cursor-pointer"
                              title="Repeat in same class"
                            >
                              Repeat
                            </button>

                            <button
                              type="button"
                              onClick={() => setViewHistoryStudent(student)}
                              className="p-1 text-slate-400 hover:text-indigo-600 rounded hover:bg-slate-100 transition cursor-pointer"
                              title="View Promotion History"
                            >
                              <Clock className="h-4 w-4" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}

                  {filteredStudents.length === 0 && (
                    <tr>
                      <td colSpan={9} className="py-12 text-center text-slate-400">
                        <Users className="h-8 w-8 mx-auto mb-2 opacity-40" />
                        <p className="font-semibold text-xs">No students found matching the selected filters.</p>
                        <p className="text-[10px] text-slate-400 mt-0.5">Try adjusting your school, class, or status filter.</p>
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* 2. PROMOTION HISTORY REGISTER TAB */}
      {activeTab === 'history' && (
        <div className="space-y-4 animate-fade-in" id="printable-history-register">
          <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-xs flex flex-col sm:flex-row items-center justify-between gap-3">
            <div>
              <h2 className="text-sm font-bold text-slate-900">Student Academic & Promotion History Register</h2>
              <p className="text-xs text-slate-500">Chronological history of all individual and bulk promotion exercises across academic sessions.</p>
            </div>
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={() => window.print()}
                className="flex items-center gap-1.5 px-3.5 py-2 bg-slate-800 hover:bg-slate-700 text-slate-200 hover:text-white rounded-xl text-xs font-semibold border border-slate-700 shadow-xs transition cursor-pointer print:hidden"
                title="Print Promotion History Register"
              >
                <Printer className="h-4 w-4 text-sky-400" />
                <span>Print History</span>
              </button>
              <div className="text-xs font-mono text-slate-500 print:hidden">
                Total Records: <strong className="text-slate-900">{promotionHistory.length}</strong>
              </div>
            </div>
          </div>

          <div className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs border-collapse">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 font-bold uppercase tracking-wider text-[10px]">
                    <th className="p-3">Date & Time</th>
                    <th className="p-3">Student</th>
                    <th className="p-3">Progression Flow</th>
                    <th className="p-3">Academic Sessions</th>
                    <th className="p-3 text-center">Status</th>
                    <th className="p-3 text-center">Average</th>
                    <th className="p-3">Promoted By Admin</th>
                    <th className="p-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {promotionHistory.map((rec) => (
                    <tr key={rec.id} className={`hover:bg-slate-50/80 transition ${rec.isReversed ? 'bg-rose-50/40 opacity-70' : ''}`}>
                      <td className="p-3 font-mono text-slate-500 text-[11px]">
                        {new Date(rec.promotedAt).toLocaleDateString()} {new Date(rec.promotedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                      </td>
                      <td className="p-3">
                        <span className="font-bold text-slate-900 block">{rec.studentName}</span>
                        <span className="text-[10px] font-mono text-slate-500">{rec.studentRegNumber || rec.studentEmail}</span>
                      </td>
                      <td className="p-3">
                        <div className="flex items-center gap-1.5 font-semibold text-slate-800">
                          <span>{rec.fromClass}</span>
                          <ArrowRight className="h-3 w-3 text-slate-400" />
                          <span className="text-indigo-600 font-bold">{rec.toClass}</span>
                        </div>
                      </td>
                      <td className="p-3">
                        <span className="font-mono text-slate-600 text-[11px]">
                          {rec.fromSession} ➔ {rec.toSession}
                        </span>
                      </td>
                      <td className="p-3 text-center">
                        <span 
                          className={`inline-block px-2 py-0.5 rounded-full font-bold text-[10px] uppercase ${
                            rec.isReversed ? 'bg-rose-100 text-rose-800' :
                            rec.status === 'Promoted' ? 'bg-emerald-100 text-emerald-800' :
                            rec.status === 'Repeating' ? 'bg-amber-100 text-amber-800' :
                            rec.status === 'Graduated' ? 'bg-violet-100 text-violet-800' :
                            'bg-slate-100 text-slate-600'
                          }`}
                        >
                          {rec.isReversed ? 'REVERSED' : rec.status}
                        </span>
                      </td>
                      <td className="p-3 text-center font-mono font-bold text-slate-700">
                        {rec.overallAverage !== undefined ? `${rec.overallAverage}%` : 'N/A'}
                      </td>
                      <td className="p-3 text-slate-600 text-[11px]">
                        {rec.promotedByAdminEmail}
                      </td>
                      <td className="p-3 text-right">
                        <div className="flex items-center justify-end gap-1.5">
                          <button
                            type="button"
                            onClick={() => {
                              const match = students.find(s => s.id === rec.studentId);
                              if (match) {
                                setPrintSlipRecord({ student: match, record: rec });
                              } else {
                                setPrintSlipRecord({
                                  student: {
                                    id: rec.studentId,
                                    fullName: rec.studentName,
                                    email: rec.studentEmail,
                                    studentId: rec.studentRegNumber,
                                    schoolName: rec.schoolName,
                                    level: rec.toClass,
                                    department: 'General',
                                    gender: 'Male',
                                    phone: '',
                                    dob: '',
                                    address: '',
                                    emergencyName: '',
                                    emergencyPhone: ''
                                  },
                                  record: rec
                                });
                              }
                            }}
                            className="p-1 text-slate-400 hover:text-indigo-600 rounded hover:bg-slate-100 transition cursor-pointer"
                            title="Print Academic Progression Slip"
                          >
                            <Printer className="h-4 w-4" />
                          </button>

                          {!rec.isReversed && isSuperAdmin && (
                            <button
                              type="button"
                              onClick={() => handleReversePromotion(rec)}
                              className="p-1 text-slate-400 hover:text-rose-600 rounded hover:bg-slate-100 transition cursor-pointer"
                              title="Reverse this promotion"
                            >
                              <RotateCcw className="h-4 w-4" />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}

                  {promotionHistory.length === 0 && (
                    <tr>
                      <td colSpan={8} className="py-12 text-center text-slate-400">
                        <FileText className="h-8 w-8 mx-auto mb-2 opacity-40" />
                        <p className="font-semibold text-xs">No historical promotion records in database yet.</p>
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* 3. AUDIT LOG TAB */}
      {activeTab === 'audit' && (
        <div className="space-y-4 animate-fade-in">
          <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-xs flex items-center justify-between">
            <div>
              <h2 className="text-sm font-bold text-slate-900">Governance & Security Audit Trail</h2>
              <p className="text-xs text-slate-500">Tamper-evident logs of all administrative actions, promotions, bulk batches, reversals, and configuration updates.</p>
            </div>
            <div className="text-xs font-mono text-slate-500">
              {auditLogs.length} Total Log Entries
            </div>
          </div>

          <div className="bg-white rounded-2xl border border-slate-200 shadow-xs divide-y divide-slate-100 overflow-hidden">
            {auditLogs.map((log) => (
              <div key={log.id} className="p-4 hover:bg-slate-50/80 transition flex items-start gap-3">
                <div className="p-2 rounded-xl bg-slate-100 text-slate-600 flex-shrink-0 mt-0.5">
                  <ShieldCheck className="h-4 w-4 text-indigo-600" />
                </div>
                <div className="flex-1 min-w-0">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-bold text-xs text-slate-900">{log.description}</span>
                    <span className="text-[10px] font-mono text-slate-400">
                      {new Date(log.timestamp).toLocaleString()}
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-3 mt-1.5 text-[11px] text-slate-500">
                    <span>Admin: <strong className="text-slate-700">{log.adminEmail}</strong></span>
                    <span>Action: <span className="px-1.5 py-0.5 rounded bg-slate-100 font-mono text-[10px] font-bold text-slate-800">{log.actionType}</span></span>
                    {log.studentName && <span>Student: <strong className="text-slate-700">{log.studentName}</strong></span>}
                  </div>
                </div>
              </div>
            ))}

            {auditLogs.length === 0 && (
              <div className="py-12 text-center text-slate-400">
                <ShieldCheck className="h-8 w-8 mx-auto mb-2 opacity-40" />
                <p className="font-semibold text-xs">No audit logs recorded yet.</p>
              </div>
            )}
          </div>
        </div>
      )}

      {/* 4. SETTINGS & PROGRESSION RULES TAB */}
      {activeTab === 'settings' && (
        <div className="space-y-6 animate-fade-in">
          <form onSubmit={handleSaveSettings} className="bg-white p-6 rounded-2xl border border-slate-200 shadow-xs space-y-6">
            <div className="flex items-center justify-between pb-4 border-b border-slate-100">
              <div>
                <h2 className="text-base font-bold text-slate-900">Class Progression Pathways & Session Configuration</h2>
                <p className="text-xs text-slate-500">Configure default class promotion ladders, minimum benchmark averages, and active academic sessions.</p>
              </div>
              {isSuperAdmin && (
                <button
                  type="submit"
                  disabled={isProcessing}
                  className="px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-bold shadow-md transition cursor-pointer"
                >
                  {isProcessing ? 'Saving Rules...' : 'Save Configuration'}
                </button>
              )}
            </div>

            {/* Default Session and Benchmark settings */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">Active Default Session</label>
                <input
                  type="text"
                  value={currentSession}
                  onChange={(e) => setCurrentSession(e.target.value)}
                  placeholder="e.g. 2025/2026"
                  className="w-full bg-slate-50 border border-slate-300 rounded-xl px-3 py-2 text-xs font-bold text-slate-800"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">Target / Next Default Session</label>
                <input
                  type="text"
                  value={targetSession}
                  onChange={(e) => setTargetSession(e.target.value)}
                  placeholder="e.g. 2026/2027"
                  className="w-full bg-slate-50 border border-slate-300 rounded-xl px-3 py-2 text-xs font-bold text-slate-800"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">Auto-Promotion Minimum Average Benchmark (%)</label>
                <input
                  type="number"
                  min="0"
                  max="100"
                  value={editMinPassingAvg}
                  onChange={(e) => setEditMinPassingAvg(Number(e.target.value))}
                  className="w-full bg-slate-50 border border-slate-300 rounded-xl px-3 py-2 text-xs font-bold text-slate-800 font-mono"
                />
              </div>
            </div>

            {/* Progression Rules List */}
            <div className="space-y-3 pt-4 border-t border-slate-100">
              <div className="flex items-center justify-between">
                <h3 className="text-xs font-bold text-slate-800 uppercase tracking-wider">Class Progression Rules ({editProgressionRules.length})</h3>
                <span className="text-[11px] text-slate-400">Defines where students in each class advance to</span>
              </div>

              <div className="border border-slate-200 rounded-xl divide-y divide-slate-100 overflow-hidden">
                {editProgressionRules.map((rule, idx) => (
                  <div key={rule.id} className="p-3 flex items-center justify-between gap-3 text-xs hover:bg-slate-50/50">
                    <div className="flex items-center gap-2">
                      <span className="w-6 h-6 rounded-full bg-slate-100 text-slate-600 font-mono text-[10px] font-bold flex items-center justify-center">
                        {idx + 1}
                      </span>
                      <span className="font-bold text-slate-900">{rule.fromClass}</span>
                      <ArrowRight className="h-3.5 w-3.5 text-slate-400" />
                      <span className="font-bold text-indigo-600">{rule.toClass}</span>
                      <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-500 text-[10px]">
                        {rule.category}
                      </span>
                    </div>

                    <div className="flex items-center gap-3">
                      <span className="text-[11px] text-slate-500 font-mono">
                        Pass Avg: {rule.passingAverageRequired ?? 50}%
                      </span>
                      {isSuperAdmin && (
                        <button
                          type="button"
                          onClick={() => handleDeleteProgressionRule(rule.id)}
                          className="p-1 text-slate-400 hover:text-rose-600 rounded cursor-pointer"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>

              {/* Add new Rule Box */}
              {isSuperAdmin && (
                <div className="p-4 bg-slate-50 rounded-xl border border-slate-200 space-y-3">
                  <h4 className="text-xs font-bold text-slate-700">Add Custom Progression Rule</h4>
                  <div className="grid grid-cols-1 sm:grid-cols-5 gap-2">
                    <input
                      type="text"
                      placeholder="Origin Class (e.g. Basic 1)"
                      value={newFromClass}
                      onChange={(e) => setNewFromClass(e.target.value)}
                      className="bg-white border border-slate-300 rounded-lg px-2.5 py-1.5 text-xs text-slate-800"
                    />
                    <input
                      type="text"
                      placeholder="Next Class (e.g. Basic 2 / Graduated)"
                      value={newToClass}
                      onChange={(e) => setNewToClass(e.target.value)}
                      className="bg-white border border-slate-300 rounded-lg px-2.5 py-1.5 text-xs text-slate-800"
                    />
                    <input
                      type="text"
                      placeholder="Category (e.g. Primary)"
                      value={newCategory}
                      onChange={(e) => setNewCategory(e.target.value)}
                      className="bg-white border border-slate-300 rounded-lg px-2.5 py-1.5 text-xs text-slate-800"
                    />
                    <input
                      type="number"
                      placeholder="Min Avg %"
                      value={newPassingAvg}
                      onChange={(e) => setNewPassingAvg(Number(e.target.value))}
                      className="bg-white border border-slate-300 rounded-lg px-2.5 py-1.5 text-xs text-slate-800 font-mono"
                    />
                    <button
                      type="button"
                      onClick={handleAddProgressionRule}
                      className="px-3 py-1.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded-lg text-xs font-bold shadow-xs cursor-pointer"
                    >
                      + Add Rule
                    </button>
                  </div>
                </div>
              )}
            </div>
          </form>
        </div>
      )}

      {/* ─────────────────── MODALS ─────────────────── */}

      {/* 1. SINGLE STUDENT PROMOTION MODAL */}
      {singleStudentActionModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs animate-fade-in">
          <div className="bg-white rounded-2xl max-w-md w-full p-6 shadow-2xl border border-slate-100 space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100">
              <h3 className="text-base font-bold text-slate-900 flex items-center gap-2">
                <span>Confirm {singleStudentActionModal.action} Action</span>
              </h3>
              <button 
                type="button" 
                onClick={() => setSingleStudentActionModal(null)}
                className="text-slate-400 hover:text-slate-600 font-bold cursor-pointer"
              >
                ✕
              </button>
            </div>

            <div className="p-4 bg-slate-50 rounded-xl space-y-2 text-xs">
              <div className="flex justify-between">
                <span className="text-slate-500">Student Name:</span>
                <span className="font-bold text-slate-900">{singleStudentActionModal.student.fullName}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">Registration Number:</span>
                <span className="font-mono font-semibold text-slate-800">{singleStudentActionModal.student.studentId || 'N/A'}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">School:</span>
                <span className="font-semibold text-slate-800">{singleStudentActionModal.student.schoolName || 'General'}</span>
              </div>
              <div className="flex justify-between pt-2 border-t border-slate-200">
                <span className="text-slate-500">Current Level & Session:</span>
                <span className="font-bold text-slate-800">{singleStudentActionModal.student.level} ({singleStudentActionModal.student.academicSession || currentSession})</span>
              </div>
              <div className="flex justify-between">
                <span className="text-indigo-600 font-bold">New Level & Session:</span>
                <span className="font-bold text-indigo-900">{singleStudentActionModal.destinationClass} ({targetSession})</span>
              </div>
            </div>

            {/* Destination class override */}
            {singleStudentActionModal.action === 'Promoted' && (
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">Adjust Destination Class</label>
                <select
                  value={singleStudentActionModal.destinationClass}
                  onChange={(e) => setSingleStudentActionModal({
                    ...singleStudentActionModal,
                    destinationClass: e.target.value
                  })}
                  className="w-full bg-slate-50 border border-slate-300 rounded-xl px-3 py-2 text-xs font-bold text-slate-800"
                >
                  <option value="Graduated">🎓 Graduated</option>
                  {ALL_EDUCATION_LEVELS.map(lvl => (
                    <option key={lvl} value={lvl}>{lvl}</option>
                  ))}
                </select>
              </div>
            )}

            {/* Remarks */}
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">Admin Remarks / Notes (Optional)</label>
              <textarea
                rows={2}
                value={singleStudentActionModal.remarks}
                onChange={(e) => setSingleStudentActionModal({
                  ...singleStudentActionModal,
                  remarks: e.target.value
                })}
                placeholder="e.g. Passed all prerequisite CBT examinations."
                className="w-full bg-slate-50 border border-slate-300 rounded-xl p-2.5 text-xs text-slate-800"
              />
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setSingleStudentActionModal(null)}
                className="px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl text-xs font-semibold cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={isProcessing}
                onClick={handleExecuteSingleAction}
                className="px-5 py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-bold shadow-md cursor-pointer"
              >
                {isProcessing ? 'Processing...' : `Confirm ${singleStudentActionModal.action}`}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 2. BULK ACTION MODAL */}
      {bulkActionModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs animate-fade-in">
          <div className="bg-white rounded-2xl max-w-lg w-full p-6 shadow-2xl border border-slate-100 space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100">
              <h3 className="text-base font-bold text-slate-900">
                Bulk {bulkActionModal.action} Confirmation
              </h3>
              <button 
                type="button" 
                onClick={() => setBulkActionModal(null)}
                className="text-slate-400 hover:text-slate-600 font-bold cursor-pointer"
              >
                ✕
              </button>
            </div>

            <div className="p-4 bg-indigo-50/50 border border-indigo-100 rounded-xl space-y-2 text-xs">
              <p className="font-semibold text-indigo-950">
                You are about to process <strong className="text-indigo-600">{bulkActionModal.students.length} students</strong> as <strong className="uppercase">{bulkActionModal.action}</strong>.
              </p>
              <p className="text-slate-600">
                Destination Session: <strong className="text-slate-900">{targetSession}</strong>
              </p>
            </div>

            {/* List preview of affected students */}
            <div className="max-h-48 overflow-y-auto border border-slate-200 rounded-xl divide-y divide-slate-100 text-xs">
              {bulkActionModal.students.map(s => {
                const dest = destinationOverrides[s.id] || getSuggestedDestinationClass(s.level || '', bulkActionModal.action);
                return (
                  <div key={s.id} className="p-2.5 flex justify-between items-center">
                    <div>
                      <span className="font-bold text-slate-800 block">{s.fullName}</span>
                      <span className="text-[10px] text-slate-400">{s.studentId}</span>
                    </div>
                    <div className="text-right">
                      <span className="text-slate-500">{s.level}</span>
                      <ArrowRight className="inline h-3 w-3 mx-1 text-slate-400" />
                      <span className="font-bold text-indigo-600">{dest}</span>
                    </div>
                  </div>
                );
              })}
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">Batch Remarks / Reason</label>
              <input
                type="text"
                value={bulkActionModal.remarks}
                onChange={(e) => setBulkActionModal({
                  ...bulkActionModal,
                  remarks: e.target.value
                })}
                placeholder="e.g. End of 2025/2026 Academic Session Mass Promotion"
                className="w-full bg-slate-50 border border-slate-300 rounded-xl px-3 py-2 text-xs text-slate-800"
              />
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setBulkActionModal(null)}
                className="px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl text-xs font-semibold cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={isProcessing}
                onClick={handleExecuteBulkAction}
                className="px-5 py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-bold shadow-md cursor-pointer"
              >
                {isProcessing ? 'Executing Bulk Action...' : `Confirm Bulk ${bulkActionModal.action}`}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 3. AUTO-PROMOTE PREVIEW MODAL */}
      {autoPromoteModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs animate-fade-in">
          <div className="bg-white rounded-2xl max-w-2xl w-full p-6 shadow-2xl border border-slate-100 space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100">
              <div className="flex items-center gap-2">
                <Sparkles className="h-5 w-5 text-amber-500" />
                <h3 className="text-base font-bold text-slate-900">
                  Auto-Promote Eligible Students ({autoPromoteModal.selectedStudentIds.length} of {autoPromoteModal.eligibleStudents.length})
                </h3>
              </div>
              <button 
                type="button" 
                onClick={() => setAutoPromoteModal(null)}
                className="text-slate-400 hover:text-slate-600 font-bold cursor-pointer"
              >
                ✕
              </button>
            </div>

            <div className="p-3 bg-emerald-50 text-emerald-900 rounded-xl text-xs flex items-center gap-2">
              <Info className="h-4 w-4 text-emerald-600 flex-shrink-0" />
              <span>
                These students meet the passing score benchmark ({settings?.minPassingAverage ?? editMinPassingAvg ?? 50}%) or standard progression rule. Review and uncheck any student you wish to exclude.
              </span>
            </div>

            {/* List with checkboxes */}
            <div className="max-h-64 overflow-y-auto border border-slate-200 rounded-xl divide-y divide-slate-100 text-xs">
              {autoPromoteModal.eligibleStudents.map(item => {
                const isChecked = autoPromoteModal.selectedStudentIds.includes(item.student.id);
                return (
                  <div key={item.student.id} className="p-3 flex items-center justify-between gap-3 hover:bg-slate-50">
                    <div className="flex items-center gap-3">
                      <input
                        type="checkbox"
                        checked={isChecked}
                        onChange={() => {
                          const updated = isChecked
                            ? autoPromoteModal.selectedStudentIds.filter(x => x !== item.student.id)
                            : [...autoPromoteModal.selectedStudentIds, item.student.id];
                          setAutoPromoteModal({
                            ...autoPromoteModal,
                            selectedStudentIds: updated
                          });
                        }}
                        className="rounded border-slate-300 text-emerald-600 cursor-pointer"
                      />
                      <div>
                        <span className="font-bold text-slate-900 block">{item.student.fullName}</span>
                        <span className="text-[10px] text-slate-400">{item.student.studentId} • {item.student.schoolName || 'General'}</span>
                      </div>
                    </div>

                    <div className="text-right">
                      <div className="flex items-center gap-1.5 font-semibold text-slate-800">
                        <span>{item.currentClass}</span>
                        <ArrowRight className="h-3 w-3 text-slate-400" />
                        <span className="font-bold text-emerald-600">{item.targetClass}</span>
                      </div>
                      <span className="text-[10px] font-mono text-slate-500">
                        Avg: <strong className="text-slate-800">{item.averageScore}%</strong> ({item.attendanceCount} days attendance)
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">Promotion Remarks</label>
              <input
                type="text"
                value={autoPromoteModal.remarks}
                onChange={(e) => setAutoPromoteModal({
                  ...autoPromoteModal,
                  remarks: e.target.value
                })}
                className="w-full bg-slate-50 border border-slate-300 rounded-xl px-3 py-2 text-xs text-slate-800"
              />
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setAutoPromoteModal(null)}
                className="px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl text-xs font-semibold cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={isProcessing || autoPromoteModal.selectedStudentIds.length === 0}
                onClick={handleExecuteAutoPromote}
                className="px-5 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-bold shadow-md cursor-pointer"
              >
                {isProcessing ? 'Promoting...' : `Confirm Auto-Promote (${autoPromoteModal.selectedStudentIds.length} Students)`}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 4. INDIVIDUAL STUDENT PROMOTION HISTORY MODAL */}
      {viewHistoryStudent && (
        <div id="student-promotion-history-modal" className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs animate-fade-in print:bg-white print:p-0 print:static print:block">
          <div className="bg-white rounded-2xl max-w-lg w-full p-6 shadow-2xl border border-slate-100 space-y-4 print:shadow-none print:border-0 print:p-0 print:max-w-full">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100">
              <div className="flex items-center gap-2">
                <Clock className="h-5 w-5 text-indigo-600 print:hidden" />
                <div>
                  <h3 className="text-base font-bold text-slate-900">Student Academic & Promotion History</h3>
                  <p className="text-xs text-slate-600 font-bold">{viewHistoryStudent.fullName} • <span className="font-mono text-slate-500">{viewHistoryStudent.studentId || viewHistoryStudent.email}</span></p>
                </div>
              </div>
              <button 
                type="button" 
                onClick={() => setViewHistoryStudent(null)}
                className="text-slate-400 hover:text-slate-600 font-bold cursor-pointer print:hidden"
              >
                ✕
              </button>
            </div>

            <div id="printable-promotion-history" className="space-y-4">
              <div className="p-3 bg-slate-50 rounded-xl space-y-1 text-xs border border-slate-200">
                <div className="flex justify-between">
                  <span className="text-slate-500">Current Academic Class:</span>
                  <span className="font-bold text-slate-900">{viewHistoryStudent.level}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500">Current Session:</span>
                  <span className="font-bold text-slate-900">{viewHistoryStudent.academicSession || currentSession}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500">Status:</span>
                  <span className="font-bold text-indigo-600">{viewHistoryStudent.promotionStatus || 'Pending'}</span>
                </div>
              </div>

              <h4 className="text-xs font-bold text-slate-700 uppercase tracking-wider">Chronological Academic History</h4>
              <div className="max-h-60 overflow-y-auto space-y-2 print:max-h-none print:overflow-visible">
                {promotionHistory.filter(h => h.studentId === viewHistoryStudent.id).map(h => (
                  <div key={h.id} className="p-3 rounded-xl border border-slate-200 text-xs space-y-1 print:break-inside-avoid">
                    <div className="flex justify-between items-center">
                      <span className="font-bold text-indigo-900">
                        {h.fromClass} ({h.fromSession}) ➔ {h.toClass} ({h.toSession})
                      </span>
                      <span className="px-2 py-0.5 rounded-full bg-slate-100 text-[10px] font-bold text-slate-700">
                        {h.status}
                      </span>
                    </div>
                    <div className="flex justify-between text-[10px] text-slate-400 font-mono">
                      <span>Date: {new Date(h.promotedAt).toLocaleDateString()}</span>
                      <span>Admin: {h.promotedByAdminEmail}</span>
                    </div>
                    {h.remarks && (
                      <p className="text-[11px] text-slate-600 italic bg-slate-50 p-1.5 rounded border border-slate-100">
                        "{h.remarks}"
                      </p>
                    )}
                  </div>
                ))}

                {promotionHistory.filter(h => h.studentId === viewHistoryStudent.id).length === 0 && (
                  <p className="text-center py-6 text-slate-400 text-xs">No past promotion transitions recorded yet for this student.</p>
                )}
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2 print:hidden">
              <button
                type="button"
                onClick={() => setViewHistoryStudent(null)}
                className="px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl text-xs font-semibold cursor-pointer"
              >
                Close
              </button>
              <button
                type="button"
                onClick={() => window.print()}
                className="flex items-center gap-1.5 px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-bold shadow-md cursor-pointer"
              >
                <Printer className="h-4 w-4" />
                <span>Print History</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 5. PRINTABLE TRANSCRIPT / PROMOTION SLIP MODAL */}
      {printSlipRecord && (
        <div id="printable-slip-modal" className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs animate-fade-in print:bg-white print:p-0 print:static print:block">
          <div className="bg-white rounded-2xl max-w-lg w-full p-6 shadow-2xl border border-slate-100 space-y-4 font-sans print:shadow-none print:border-0 print:p-0 print:max-w-full">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100 print:hidden">
              <h3 className="text-base font-bold text-slate-900">Student Academic Progression Slip</h3>
              <button 
                type="button" 
                onClick={() => setPrintSlipRecord(null)}
                className="text-slate-400 hover:text-slate-600 font-bold cursor-pointer"
              >
                ✕
              </button>
            </div>

            {/* Printable Area */}
            <div className="p-6 border-2 border-slate-800 rounded-xl space-y-4 bg-white" id="printable-slip">
              <div className="text-center border-b pb-3 border-slate-300">
                <h2 className="text-lg font-black uppercase text-slate-900 tracking-wider">TonyGists Smart Test Hub</h2>
                <h3 className="text-xs font-bold text-slate-600">OFFICIAL STUDENT PROMOTION CERTIFICATE</h3>
                <p className="text-[10px] text-slate-500 mt-0.5 font-mono">Academic Verification Code: SLIP-{printSlipRecord.record.id.slice(0, 8).toUpperCase()}</p>
              </div>

              <div className="grid grid-cols-2 gap-2 text-xs">
                <div>
                  <span className="text-slate-500 block text-[10px] uppercase font-bold">Student Name:</span>
                  <strong className="text-slate-900">{printSlipRecord.record.studentName}</strong>
                </div>
                <div>
                  <span className="text-slate-500 block text-[10px] uppercase font-bold">Registration Number:</span>
                  <strong className="text-slate-900 font-mono">{printSlipRecord.record.studentRegNumber || 'N/A'}</strong>
                </div>
                <div>
                  <span className="text-slate-500 block text-[10px] uppercase font-bold">School / Institution:</span>
                  <strong className="text-slate-900">{printSlipRecord.record.schoolName || 'General'}</strong>
                </div>
                <div>
                  <span className="text-slate-500 block text-[10px] uppercase font-bold">Overall Average:</span>
                  <strong className="text-slate-900 font-mono">{printSlipRecord.record.overallAverage !== undefined ? `${printSlipRecord.record.overallAverage}%` : 'N/A'}</strong>
                </div>
              </div>

              <div className="p-3 bg-slate-50 rounded-lg border border-slate-200 text-xs space-y-1">
                <div className="flex justify-between">
                  <span className="text-slate-600">Previous Class & Session:</span>
                  <strong className="text-slate-900">{printSlipRecord.record.fromClass} ({printSlipRecord.record.fromSession})</strong>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-600">Promoted Class & Session:</span>
                  <strong className="text-indigo-900">{printSlipRecord.record.toClass} ({printSlipRecord.record.toSession})</strong>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-600">Official Decision:</span>
                  <strong className="text-emerald-700 uppercase">{printSlipRecord.record.status}</strong>
                </div>
              </div>

              <div className="pt-4 border-t border-slate-300 flex justify-between items-end text-[10px] text-slate-500">
                <div>
                  <p>Certified By:</p>
                  <p className="font-bold text-slate-800">{printSlipRecord.record.promotedByAdminEmail}</p>
                  <p>Date: {new Date(printSlipRecord.record.promotedAt).toLocaleDateString()}</p>
                </div>
                <div className="text-right">
                  <div className="w-24 border-b border-slate-400 mb-1"></div>
                  <p className="font-bold">Official Stamp / Signature</p>
                </div>
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2 print:hidden">
              <button
                type="button"
                onClick={() => setPrintSlipRecord(null)}
                className="px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl text-xs font-semibold cursor-pointer"
              >
                Close
              </button>
              <button
                type="button"
                onClick={() => window.print()}
                className="flex items-center gap-1.5 px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-bold shadow-md cursor-pointer"
              >
                <Printer className="h-4 w-4" />
                <span>Print Slip</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

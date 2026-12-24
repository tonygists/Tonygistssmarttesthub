import React, { useState, useEffect, useRef } from 'react';
import { parseRoute, navigateTo, OpenInNewTabLink } from '../utils/router';
import { fetchWithCache, clearApiCache } from '../utils/apiCache';
import { getAuthHeaders } from '../services/firestore-adapter';
import { generateCertificatePdfBase64 } from '../utils/certificatePdf';
import { jsPDF } from 'jspdf';
import JsBarcode from 'jsbarcode';
// @ts-ignore
import logoUrl from '../assets/images/tonygists_logo_1781254317413.jpg';
import { 
  collection, 
  getDocs, 
  doc, 
  setDoc, 
  addDoc, 
  deleteDoc, 
  onSnapshot, 
  query, 
  where,
  runTransaction,
  writeBatch,
  refreshAllSnapshotListeners,
  db,
  auth,
  handleFirestoreError, 
  OperationType 
} from '../firebase';
import { CBTUser, School, Exam, Question, ExamResult, AttendanceRecord, PoolQuestion, Student, StaffMember, isTheoryAnswerCorrect, Certificate, EDUCATION_LEVEL_GROUPS, OrganizationCategory, ExamTargetAudience, getSchoolPrefix, getClassCode, hasAdminPermission, isSuperAdminEmail } from '../types';
import { StudentBarcode } from './StudentBarcode';
import FormsManagement from './FormsManagement';
import OrgStaffManagement from './OrgStaffManagement';
import StudentPromotionManagement from './StudentPromotionManagement';
import { AdminClassroomMonitor } from './classroom/AdminClassroomMonitor';
import { R2StorageMigrationPanel } from './admin/R2StorageMigrationPanel';
import { CountdownManager } from './admin/CountdownManager';
import { PopupManager } from './admin/PopupManager';
import AdminSchoolFeesPanel from './AdminSchoolFeesPanel';
import { StudentAttendanceRegisterModule } from './attendance/StudentAttendanceRegisterModule';
import { DashboardGreetingCard } from './common/DashboardGreetingCard';
import { uploadToR2, deleteFromR2 } from '../services/r2-client';
import * as XLSX from 'xlsx';

function normalizePinExpiryInput(rawExpiry: string): string {
  const trimmed = String(rawExpiry || '').trim();
  if (!trimmed) return '';
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    return `${trimmed}T23:59:59.999Z`;
  }
  const parsed = new Date(trimmed);
  if (Number.isNaN(parsed.getTime())) {
    throw new Error('Please enter a valid expiry date.');
  }
  return parsed.toISOString();
}

async function loadImageAsDataUrl(src?: string): Promise<{ dataUrl: string; format: 'JPEG' | 'PNG' } | null> {
  if (!src) return null;
  const trimmed = src.trim();
  if (!trimmed) return null;
  if (trimmed.startsWith('data:image/')) {
    return {
      dataUrl: trimmed,
      format: trimmed.toLowerCase().startsWith('data:image/png') ? 'PNG' : 'JPEG'
    };
  }
  try {
    const res = await fetch(trimmed);
    if (!res.ok) return null;
    const blob = await res.blob();
    const dataUrl = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onloadend = () => resolve(String(reader.result || ''));
      reader.onerror = () => reject(new Error('Failed to load image'));
      reader.readAsDataURL(blob);
    });
    if (!dataUrl.startsWith('data:image/')) return null;
    return {
      dataUrl,
      format: dataUrl.toLowerCase().startsWith('data:image/png') || blob.type.includes('png') ? 'PNG' : 'JPEG'
    };
  } catch {
    return null;
  }
}
import { 
  Users, 
  GraduationCap,
  BookOpen, 
  BarChart2, 
  Clipboard, 
  ClipboardList,
  Building2,
  Plus, 
  Trash2, 
  Edit, 
  Download, 
  Printer, 
  Eye,
  EyeOff,
  CheckCircle, 
  XCircle, 
  Search, 
  Clock, 
  ShieldAlert,
  ShieldCheck,
  UserPlus,
  RefreshCw,
  LogOut,
  ChevronRight,
  BookMarked,
  Share2,
  Database,
  Upload,
  Cloud,
  FileSpreadsheet,
  FileText,
  FileUp,
  HelpCircle,
  Target,
  ArrowLeft,
  Bell,
  Mail,
  Menu,
  Bot,
  Sparkles,
  Cpu,
  Send,
  MessageSquare,
  Headphones,
  MessageCircle,
  Activity,
  Key,
  UserCheck,
  User,
  Briefcase,
  Video,
  Settings,
  CreditCard,
  Megaphone,
  X
} from 'lucide-react';
import { 
  ResponsiveContainer, 
  BarChart, 
  Bar, 
  XAxis, 
  YAxis, 
  CartesianGrid, 
  Tooltip, 
  Legend, 
  PieChart, 
  Pie, 
  Cell 
} from 'recharts';


export function renderQuestionTextWithLineBreaks(text: string) {
  if (!text) return null;
  const parts = text.split(/(?=\b\d+\.\s)/);
  if (parts.length <= 1) {
    return <span className="whitespace-pre-wrap">{text}</span>;
  }
  return (
    <div className="space-y-1 whitespace-pre-wrap inline-block text-left w-full">
      {parts.map((part, index) => {
        const trimmed = part.trim();
        if (!trimmed) return null;
        return (
          <div key={index} className="block leading-relaxed">
            {trimmed}
          </div>
        );
      })}
    </div>
  );
}

interface AdminPanelProps {
  adminUser: { uid: string; email: string; name: string };
  onLogout: () => void;
}

export default function AdminPanel({ adminUser, onLogout }: AdminPanelProps) {
  const [activeTab, setActiveTab] = useState<'overview' | 'exams' | 'questionsPool' | 'students' | 'attendance' | 'analytics' | 'reports' | 'superAdmin' | 'backupRestore' | 'notifications' | 'formsManagement' | 'accessPins' | 'candidatesAdmin' | 'orgStaff' | 'classroomMonitor' | 'r2Storage' | 'schoolFees' | 'countdowns' | 'popups'>('overview');
  const [isMobileSidebarOpen, setIsMobileSidebarOpen] = useState(false);
  const [studentSubTab, setStudentSubTab] = useState<'profiles' | 'accounts' | 'promotions' | 'classes'>('profiles');
  const [attendanceDeskMode, setAttendanceDeskMode] = useState<'register' | 'online'>('register');
  const [orgCategory, setOrgCategory] = useState<OrganizationCategory>('School');
  const [orgStaffSubTab, setOrgStaffSubTab] = useState<'analytics' | 'staff' | 'attendance' | 'leaves' | 'departments' | 'positions' | 'promotions' | 'training' | 'assessor'>('analytics');

  const openStaffGpsAttendance = () => {
    setActiveTab('orgStaff');
    setOrgStaffSubTab('attendance');
    setIsMobileSidebarOpen(false);
    navigateTo('/admin/staff-attendance');
  };

  const selectTab = (tab: 'overview' | 'exams' | 'questionsPool' | 'students' | 'attendance' | 'analytics' | 'reports' | 'superAdmin' | 'backupRestore' | 'notifications' | 'formsManagement' | 'accessPins' | 'candidatesAdmin' | 'orgStaff' | 'classroomMonitor' | 'r2Storage' | 'schoolFees' | 'countdowns' | 'popups') => {
    setActiveTab(tab);
    setIsMobileSidebarOpen(false);
    const routeMap: Record<string, string> = {
      overview: '/admin/dashboard',
      exams: '/admin/assessments',
      questionsPool: '/admin/questions',
      students: '/admin/students',
      orgStaff: '/admin/staff',
      attendance: '/admin/attendance',
      analytics: '/admin/analytics',
      reports: '/admin/results',
      superAdmin: '/admin/settings',
      formsManagement: '/admin/certificates',
      accessPins: '/admin/pins',
      backupRestore: '/admin/backup',
      notifications: '/admin/notifications',
      candidatesAdmin: '/admin/candidates',
      classroomMonitor: '/admin/classroom',
      r2Storage: '/admin/storage',
      countdowns: '/admin/countdowns',
      popups: '/admin/popups'
    };
    if (routeMap[tab]) {
      navigateTo(routeMap[tab]);
    }
  };

  // Listen to browser URL changes and map them to activeTab
  useEffect(() => {
    const handleSyncRoute = () => {
      const route = parseRoute(window.location.pathname);
      if (route.portal === 'admin') {
        const sec = route.section;
        if (sec === 'overview' || sec === 'dashboard') setActiveTab('overview');
        else if (sec === 'assessments' || sec === 'exams') setActiveTab('exams');
        else if (sec === 'questions') setActiveTab('questionsPool');
        else if (sec === 'students' || sec === 'classes') setActiveTab('students');
        else if (sec === 'candidates') setActiveTab('candidatesAdmin');
        else if (sec === 'staff-attendance' || sec === 'gps-attendance' || sec === 'attendance-gps') {
          setActiveTab('orgStaff');
          setOrgStaffSubTab('attendance');
        }
        else if (sec === 'staff') {
          setActiveTab('orgStaff');
          if (route.id === 'attendance') setOrgStaffSubTab('attendance');
          else if (route.id === 'leaves') setOrgStaffSubTab('leaves');
        }
        else if (sec === 'student-attendance' || sec === 'student-register') {
          setActiveTab('attendance');
          setAttendanceDeskMode('register');
        }
        else if (sec === 'attendance') setActiveTab('attendance');
        else if (sec === 'analytics') setActiveTab('analytics');
        else if (sec === 'results' || sec === 'reports') setActiveTab('reports');
        else if (sec === 'settings' || sec === 'superadmin') setActiveTab('superAdmin');
        else if (sec === 'certificates' || sec === 'forms') setActiveTab('formsManagement');
        else if (sec === 'pins') setActiveTab('accessPins');
        else if (sec === 'backup') setActiveTab('backupRestore');
        else if (sec === 'notifications') setActiveTab('notifications');
        else if (sec === 'classroom' || sec === 'classrooms' || sec === 'classroom-monitor') setActiveTab('classroomMonitor');
        else if (sec === 'storage' || sec === 'r2' || sec === 'r2-storage') setActiveTab('r2Storage');
        else if (sec === 'countdowns' || sec === 'countdown') setActiveTab('countdowns');
        else if (sec === 'popups' || sec === 'popup') setActiveTab('popups');

        if (route.id) {
          if (sec === 'students') setStudentSearchQuery(route.id);
        }
      }
    };

    handleSyncRoute();
    window.addEventListener('popstate', handleSyncRoute);
    return () => window.removeEventListener('popstate', handleSyncRoute);
  }, []);
  
  // Data State
  const [activeSessions, setActiveSessions] = useState<any[]>([]);
  const [exams, setExams] = useState<Exam[]>([]);
  const [students, setStudents] = useState<CBTUser[]>([]);
  const [allAdmins, setAllAdmins] = useState<CBTUser[]>([]);
  const [accessPins, setAccessPins] = useState<any[]>([]);

  // Super Admin CRUD States for Administrators
  const [showAddAdmin, setShowAddAdmin] = useState(false);
  const [newAdminName, setNewAdminName] = useState('');
  const [newAdminEmail, setNewAdminEmail] = useState('');
  const [newAdminPassword, setNewAdminPassword] = useState('');
  const [editingAdminId, setEditingAdminId] = useState<string | null>(null);
  const [editAdminName, setEditAdminName] = useState('');
  const [editAdminEmail, setEditAdminEmail] = useState('');
  const [superAdminMsg, setSuperAdminMsg] = useState('');
  const [superAdminError, setSuperAdminError] = useState('');
  const [attendance, setAttendance] = useState<AttendanceRecord[]>([]);
  const [results, setResults] = useState<ExamResult[]>([]);
  const [submissionsSearchQuery, setSubmissionsSearchQuery] = useState('');
  const [poolQuestions, setPoolQuestions] = useState<PoolQuestion[]>([]);
  const [loading, setLoading] = useState(true);
  const [dbSyncWarning, setDbSyncWarning] = useState('');
  const [backendHealthOk, setBackendHealthOk] = useState<boolean | null>(null);
  const syncErrorsRef = useRef<Set<string>>(new Set());
  const backendHealthOkRef = useRef<boolean | null>(null);

  // School database states
  const [schools, setSchools] = useState<School[]>([]);
  const [newSchoolName, setNewSchoolName] = useState('');
  const [newSchoolAddress, setNewSchoolAddress] = useState('');
  const [newSchoolEmail, setNewSchoolEmail] = useState('');
  const [newSchoolPhone, setNewSchoolPhone] = useState('');
  const [newSchoolLogo, setNewSchoolLogo] = useState('');
  const [newSchoolStatus, setNewSchoolStatus] = useState<'active' | 'inactive'>('active');

  // Custom class states
  const [classes, setClasses] = useState<{ id: string; name: string; code: string }[]>([]);
  const [newClassName, setNewClassName] = useState('');
  const [newClassCode, setNewClassCode] = useState('');
  const [editingClassId, setEditingClassId] = useState<string | null>(null);
  const [editClassName, setEditClassName] = useState('');
  const [editClassCode, setEditClassCode] = useState('');

  const [editingSchoolId, setEditingSchoolId] = useState<string | null>(null);
  const [editSchoolName, setEditSchoolName] = useState('');
  const [editSchoolAddress, setEditSchoolAddress] = useState('');
  const [editSchoolEmail, setEditSchoolEmail] = useState('');
  const [editSchoolPhone, setEditSchoolPhone] = useState('');
  const [editSchoolLogo, setEditSchoolLogo] = useState('');
  const [editSchoolStatus, setEditSchoolStatus] = useState<'active' | 'inactive'>('active');

  const [selectedSchoolForGrouping, setSelectedSchoolForGrouping] = useState<string | null>(null);
  const [newSchoolPrefix, setNewSchoolPrefix] = useState('');
  const [editSchoolPrefix, setEditSchoolPrefix] = useState('');
  const [dashboardSchoolFilter, setDashboardSchoolFilter] = useState('');
  const [studentGroupingSearch, setStudentGroupingSearch] = useState('');
  const [studentGroupingFilter, setStudentGroupingFilter] = useState<'all' | 'unassigned'>('unassigned');
  const [schoolSearchQuery, setSchoolSearchQuery] = useState('');
  const [schoolStatusFilter, setSchoolStatusFilter] = useState<'all' | 'active' | 'inactive'>('all');
  
  // Real-time inspecting session modal state
  const [inspectingSession, setInspectingSession] = useState<any | null>(null);
  const [liveSearchQuery, setLiveSearchQuery] = useState('');
  const [liveExamFilter, setLiveExamFilter] = useState('');

  // Admin school assignments
  const [newAdminSchoolId, setNewAdminSchoolId] = useState('');
  const [editAdminSchoolId, setEditAdminSchoolId] = useState('');

  // Live Chat and AI Training states
  const [adminChats, setAdminChats] = useState<any[]>([]);
  const [selectedChatId, setSelectedChatId] = useState<string | null>(null);
  const [adminMsgInput, setAdminMsgInput] = useState('');
  const [aiTrainingQA, setAiTrainingQA] = useState<any[]>([]);
  const [newTrainingQ, setNewTrainingQ] = useState('');
  const [newTrainingA, setNewTrainingA] = useState('');
  const [trainingMsg, setTrainingMsg] = useState('');
  const [trainingError, setTrainingError] = useState('');

  // Backup and Restore Automation States
  const [cloudBackups, setCloudBackups] = useState<any[]>([]);
  const [backupDescription, setBackupDescription] = useState('');
  const [isBackingUp, setIsBackingUp] = useState(false);
  const [isRestoring, setIsRestoring] = useState(false);
  const [restoreProgress, setRestoreProgress] = useState<string[]>([]);
  const [restoreMsg, setRestoreMsg] = useState('');
  const [restoreError, setRestoreError] = useState('');
  const [uploadedBackupFile, setUploadedBackupFile] = useState<any>(null);
  const [recoveryReport, setRecoveryReport] = useState<any>(null);
  const [loadingRecoveryReport, setLoadingRecoveryReport] = useState(false);
  const [r2MediaCount, setR2MediaCount] = useState<number | null>(null);

  // Notifications Admin Center states
  const [notifTargetType, setNotifTargetType] = useState<'all' | 'single'>('all');
  const [notifSearchQuery, setNotifSearchQuery] = useState('');
  const [notifSearchedStudents, setNotifSearchedStudents] = useState<CBTUser[]>([]);
  const [selectedRecipient, setSelectedRecipient] = useState<CBTUser | null>(null);
  const [notifTitle, setNotifTitle] = useState('');
  const [notifMessage, setNotifMessage] = useState('');
  const [isSendingNotif, setIsSendingNotif] = useState(false);
  const [adminNotifications, setAdminNotifications] = useState<any[]>([]);
  const [notifSuccessMsg, setNotifSuccessMsg] = useState('');
  const [notifErrorMsg, setNotifErrorMsg] = useState('');
  const [hasSearchedNotif, setHasSearchedNotif] = useState(false);

  // Notification multi-select / bulk delete states
  const [selectedNotifIds, setSelectedNotifIds] = useState<string[]>([]);
  const [isBulkDeleting, setIsBulkDeleting] = useState<boolean>(false);

  // Certificates Distribution States
  const [certificates, setCertificates] = useState<Certificate[]>([]);
  const [certStudentSearch, setCertStudentSearch] = useState('');
  const [certSelectedStudent, setCertSelectedStudent] = useState<CBTUser | null>(null);
  const [certSelectedExam, setCertSelectedExam] = useState<Exam | null>(null);
  const [certCourseTitle, setCertCourseTitle] = useState('');
  const [certNumber, setCertNumber] = useState('');
  const [certScorePercent, setCertScorePercent] = useState<string>('');
  const [certGrade, setCertGrade] = useState('');
  const [certRemarks, setCertRemarks] = useState('');
  const [isIssuingCert, setIsIssuingCert] = useState(false);
  const [certSearchQuery, setCertSearchQuery] = useState('');
  const [certSuccessMsg, setCertSuccessMsg] = useState('');
  const [certErrorMsg, setCertErrorMsg] = useState('');
  const [certIncludeSchoolBranding, setCertIncludeSchoolBranding] = useState<boolean>(true);
  const [certSchoolId, setCertSchoolId] = useState<string>('');
  const [certSchoolName, setCertSchoolName] = useState<string>('');

  // Synchronize selection state when adminNotifications changes to avoid orphaned selected IDs
  useEffect(() => {
    setSelectedNotifIds(prev => prev.filter(id => adminNotifications.some(n => n.id === id)));
  }, [adminNotifications]);

  const handleToggleSelectNotif = (id: string) => {
    setSelectedNotifIds(prev => 
      prev.includes(id) ? prev.filter(item => item !== id) : [...prev, id]
    );
  };

  const handleSelectAllNotifs = () => {
    if (selectedNotifIds.length === adminNotifications.length) {
      setSelectedNotifIds([]);
    } else {
      setSelectedNotifIds(adminNotifications.map(n => n.id));
    }
  };

  const handleDeleteSelectedNotifs = async () => {
    if (selectedNotifIds.length === 0) return;
    if (!confirm(`Are you sure you want to permanently delete the ${selectedNotifIds.length} selected notification(s)? They will be removed from all student dashboards.`)) {
      return;
    }
    setIsBulkDeleting(true);
    try {
      const { deleteDoc, doc } = await import('../firebase');
      await Promise.all(
        selectedNotifIds.map(id => deleteDoc(doc(db, 'notifications', id)))
      );
      setSelectedNotifIds([]);
    } catch (err: any) {
      console.error("Failed to delete selected notifications:", err);
      alert("Error deleting some notifications: " + err.message);
    } finally {
      setIsBulkDeleting(false);
    }
  };

  const handleClearAllNotifs = async () => {
    if (adminNotifications.length === 0) return;
    if (!confirm(`⚠️ DANGER ZONE!\n\nAre you sure you want to permanently delete ALL ${adminNotifications.length} notification(s) in the database? This cannot be undone.`)) {
      return;
    }
    if (!confirm("Please confirm once more. This will permanently clear the entire notifications log and empty all candidate dashboards.")) {
      return;
    }
    setIsBulkDeleting(true);
    try {
      const { deleteDoc, doc } = await import('../firebase');
      await Promise.all(
        adminNotifications.map(n => deleteDoc(doc(db, 'notifications', n.id)))
      );
      setSelectedNotifIds([]);
    } catch (err: any) {
      console.error("Failed to clear all notifications:", err);
      alert("Error clearing outbox: " + err.message);
    } finally {
      setIsBulkDeleting(false);
    }
  };

  // Student school assignments
  const [selectedSchoolId, setSelectedSchoolId] = useState('');

  // Access PIN and Candidate Management states
  const [pinCode, setPinCode] = useState('');
  const [assignedToType, setAssignedToType] = useState<'candidate' | 'school' | 'admin' | 'general'>('general');
  const [assignedToEmail, setAssignedToEmail] = useState('');
  const [pinSchoolId, setPinSchoolId] = useState('');
  const [pinExpiresAt, setPinExpiresAt] = useState('');
  const [pinUsageLimit, setPinUsageLimit] = useState(1);
  const [pinNotes, setPinNotes] = useState('');
  const [pinStatus, setPinStatus] = useState<'active' | 'disabled' | 'expired'>('active');
  const [editingPinId, setEditingPinId] = useState<string | null>(null);
  const [pinError, setPinError] = useState('');
  const [pinSuccess, setPinSuccess] = useState('');
  const [isSavingPin, setIsSavingPin] = useState(false);

  // Candidate Search & Filter states
  const [candidateSearchTerm, setCandidateSearchTerm] = useState('');
  const [candidateSchoolFilter, setCandidateSchoolFilter] = useState('all');
  const [candidatePinFilter, setCandidatePinFilter] = useState<'all' | 'has_pin' | 'no_pin'>('all');
  const [selectedCandidates, setSelectedCandidates] = useState<string[]>([]);
  const [editingCandidate, setEditingCandidate] = useState<any | null>(null);
  const [inspectingCandidate, setInspectingCandidate] = useState<any | null>(null);
  const [showBulkAssignModal, setShowBulkAssignModal] = useState(false);
  const [bulkPinExpiresAt, setBulkPinExpiresAt] = useState('');
  const [bulkPinUsageLimit, setBulkPinUsageLimit] = useState(1);

  // Quick PIN Assign to single candidate state
  const [quickAssignCandidate, setQuickAssignCandidate] = useState<any | null>(null);

  // SMTP Mail Server Diagnostics & Delivery Logs states
  const [smtpStatus, setSmtpStatus] = useState<any>(null);
  const [smtpLoading, setSmtpLoading] = useState<boolean>(false);
  const [testEmailInput, setTestEmailInput] = useState<string>('tonygists@gmail.com');
  const [sendingTestEmail, setSendingTestEmail] = useState<boolean>(false);
  const [testEmailResult, setTestEmailResult] = useState<any>(null);
  const [emailLogs, setEmailLogs] = useState<any[]>([]);
  const [emailLogsLoading, setEmailLogsLoading] = useState<boolean>(false);
  const [emailLogsStats, setEmailLogsStats] = useState<{ delivered: number; failed: number; pending: number; total: number }>({ delivered: 0, failed: 0, pending: 0, total: 0 });
  const [emailLogStatusFilter, setEmailLogStatusFilter] = useState<string>('');
  const [emailLogSearch, setEmailLogSearch] = useState<string>('');
  const [retryingLogId, setRetryingLogId] = useState<string | null>(null);
  const [retryFeedback, setRetryFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // Inline SMTP Configuration Drawer states
  const [showSmtpConfigEditor, setShowSmtpConfigEditor] = useState<boolean>(false);
  const [smtpCfgHost, setSmtpCfgHost] = useState<string>('smtp.gmail.com');
  const [smtpCfgPort, setSmtpCfgPort] = useState<string>('587');
  const [smtpCfgUser, setSmtpCfgUser] = useState<string>('');
  const [smtpCfgPass, setSmtpCfgPass] = useState<string>('');
  const [smtpCfgFrom, setSmtpCfgFrom] = useState<string>('');
  const [showSmtpCfgPass, setShowSmtpCfgPass] = useState<boolean>(false);
  const [savingSmtpCfg, setSavingSmtpCfg] = useState<boolean>(false);
  const [smtpCfgSaveMsg, setSmtpCfgSaveMsg] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const fetchSmtpStatus = async (forceRefresh = false) => {
    setSmtpLoading(true);
    try {
      const headers = await getAuthHeaders(false);
      let data: any = null;
      try {
        data = await fetchWithCache('/api/admin/smtp-status', { headers }, 30000, forceRefresh);
      } catch {
        const res = await fetch('/api/admin/smtp-status', { headers }).catch(() => null);
        if (res && res.ok) {
          data = await res.json().catch(() => null);
        }
      }
      if (data && !data.error) {
        setSmtpStatus(data);
        if (data.host) setSmtpCfgHost(String(data.host));
        if (data.port) setSmtpCfgPort(String(data.port));
        if (data.user) setSmtpCfgUser(String(data.user));
        if (data.from && !String(data.from).toLowerCase().includes('system-gatekeeper@tonygists.com')) {
          setSmtpCfgFrom(String(data.from));
        }
      } else if (data?.error) {
        setSmtpStatus({
          configured: false,
          statusCode: data.statusCode || 'CONNECTION_FAILED',
          statusMessage: data.error,
          connectionStatus: 'Configuration Error',
          authStatus: 'Not Verified',
          encryptionMethod: 'STARTTLS (Port 587)',
          host: 'smtp.gmail.com',
          port: '587',
          user: '',
          senderConfigured: false,
          hasPass: false,
          from: '',
          error: data.error
        });
      }
    } catch (err) {
      console.error("Error fetching SMTP status:", err);
    } finally {
      setSmtpLoading(false);
    }
  };

  const fetchEmailLogs = async (statusOverride?: string, searchOverride?: string) => {
    setEmailLogsLoading(true);
    try {
      const headers = await getAuthHeaders(false);
      const statusParam = statusOverride !== undefined ? statusOverride : emailLogStatusFilter;
      const searchParam = searchOverride !== undefined ? searchOverride : emailLogSearch;
      const params = new URLSearchParams({ limit: '40' });
      if (statusParam) params.set('status', statusParam);
      if (searchParam.trim()) params.set('search', searchParam.trim());
      const res = await fetch(`/api/admin/email-logs?${params.toString()}`, { headers });
      const data = await res.json().catch(() => null);
      if (res.ok && data?.success) {
        setEmailLogs(Array.isArray(data.logs) ? data.logs : []);
        if (data.stats) setEmailLogsStats(data.stats);
      }
    } catch (err) {
      console.warn('Error fetching email logs:', err);
    } finally {
      setEmailLogsLoading(false);
    }
  };

  const handleRetryEmailLog = async (logId: string) => {
    setRetryingLogId(logId);
    setRetryFeedback(null);
    try {
      const headers = await getAuthHeaders(true);
      const res = await fetch('/api/admin/email-logs/retry', {
        method: 'POST',
        headers,
        body: JSON.stringify({ logId })
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data?.success) {
        setRetryFeedback({ type: 'success', text: data.message || 'Email re-delivered successfully.' });
      } else {
        setRetryFeedback({ type: 'error', text: data?.error || 'Retry failed.' });
      }
      await Promise.all([fetchEmailLogs(), fetchSmtpStatus(true)]);
    } catch (err: any) {
      setRetryFeedback({ type: 'error', text: err?.message || 'Network error retrying email.' });
    } finally {
      setRetryingLogId(null);
    }
  };

  const handleSaveSmtpConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    setSmtpCfgSaveMsg(null);
    const cleanUser = smtpCfgUser.trim();
    if (!cleanUser || !cleanUser.includes('@')) {
      setSmtpCfgSaveMsg({ type: 'error', text: 'Enter a valid sender Gmail address (e.g. tonygists2@gmail.com).' });
      return;
    }
    setSavingSmtpCfg(true);
    try {
      const headers = await getAuthHeaders(true);
      const payload: Record<string, string> = {
        SMTP_HOST: smtpCfgHost.trim() || 'smtp.gmail.com',
        SMTP_PORT: smtpCfgPort.trim() || '587',
        SMTP_USER: cleanUser,
        SMTP_FROM: smtpCfgFrom.trim() || `Tony Gists SmartTest Hub <${cleanUser}>`
      };
      if (smtpCfgPass.trim() && !smtpCfgPass.includes('••••')) {
        payload.SMTP_PASS = smtpCfgPass.trim();
      }
      const res = await fetch('/api/cloudflare/credentials', {
        method: 'POST',
        headers,
        body: JSON.stringify(payload)
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data?.success) {
        clearApiCache('/api/admin/smtp-status');
        setSmtpCfgPass('');
        setSmtpCfgSaveMsg({ type: 'success', text: 'SMTP credentials saved & verified. Re-scanning connection...' });
        await fetchSmtpStatus(true);
      } else {
        setSmtpCfgSaveMsg({ type: 'error', text: data?.error || 'Failed to save SMTP credentials.' });
      }
    } catch (err: any) {
      setSmtpCfgSaveMsg({ type: 'error', text: err?.message || 'Network error saving SMTP credentials.' });
    } finally {
      setSavingSmtpCfg(false);
    }
  };

  const handleTriggerSMTPTest = async () => {
    if (!testEmailInput.trim()) return;
    setSendingTestEmail(true);
    setTestEmailResult(null);
    try {
      const headers = await getAuthHeaders(true);
      const res = await fetch('/api/admin/smtp-test', {
        method: 'POST',
        headers,
        body: JSON.stringify({ testEmail: testEmailInput.trim() })
      });
      const data = await res.json().catch(() => ({ status: 'error', statusCode: 'CONNECTION_FAILED', statusLabel: 'CONNECTION FAILED', error: 'Invalid response from server' }));
      setTestEmailResult(data);
      await Promise.all([fetchSmtpStatus(true), fetchEmailLogs()]);
    } catch (err: any) {
      setTestEmailResult({ status: 'error', statusCode: 'CONNECTION_FAILED', statusLabel: 'CONNECTION FAILED', error: err.message || String(err) });
    } finally {
      setSendingTestEmail(false);
    }
  };

  // Exam result visibility states
  const [resultDisplayMode, setResultDisplayMode] = useState<'immediate' | 'hidden' | 'scheduled'>('immediate');
  const [resultReleaseTime, setResultReleaseTime] = useState('');
  const [editResultDisplayMode, setEditResultDisplayMode] = useState<'immediate' | 'hidden' | 'scheduled'>('immediate');
  const [editResultReleaseTime, setEditResultReleaseTime] = useState('');

  // New Student Input Form
  const [showAddStudent, setShowAddStudent] = useState(false);
  const [newStudName, setNewStudName] = useState('');
  const [newStudEmail, setNewStudEmail] = useState('');
  const [newStudReg, setNewStudReg] = useState('');
  const [newStudDept, setNewStudDept] = useState('');
  const [formMsg, setFormMsg] = useState('');

  // Comprehensive Student Information CRUD States
  const [studentRecords, setStudentRecords] = useState<Student[]>([]);
  const [studentSearchQuery, setStudentSearchQuery] = useState('');
  const [selectedStudentForIdCard, setSelectedStudentForIdCard] = useState<Student | null>(null);
  const [editingStudentId, setEditingStudentId] = useState<string | null>(null);
  const [studentFormError, setStudentFormError] = useState('');
  const [studentSuccessMsg, setStudentSuccessMsg] = useState('');
  const [studentSubmitting, setStudentSubmitting] = useState(false);

  // 11 Form field states
  const [studFullName, setStudFullName] = useState('');
  const [studEmail, setStudEmail] = useState('');
  const [studPhone, setStudPhone] = useState('');
  const [studGender, setStudGender] = useState<'Male' | 'Female' | 'Other'>('Male');
  const [studDob, setStudDob] = useState('');
  const [studStudentId, setStudStudentId] = useState('');
  const [studDepartment, setStudDepartment] = useState('');
  const [studLevel, setStudLevel] = useState('100 Level');
  const [studAddress, setStudAddress] = useState('');
  const [studEmergencyName, setStudEmergencyName] = useState('');
  const [studEmergencyPhone, setStudEmergencyPhone] = useState('');
  const [studPassportPhoto, setStudPassportPhoto] = useState('');
  const [studSignature, setStudSignature] = useState('');

  // Exam Builder
  const [showAddExam, setShowAddExam] = useState(false);
  const [examTitle, setExamTitle] = useState('');
  const [examDesc, setExamDesc] = useState('');
  const [examDuration, setExamDuration] = useState(45);
  const [examPassScore, setExamPassScore] = useState(50);
  const [selectedExamId, setSelectedExamId] = useState<string | null>(null);
  const [editingExamId, setEditingExamId] = useState<string | null>(null);
  const [editExamTitle, setEditExamTitle] = useState('');
  const [editExamDesc, setEditExamDesc] = useState('');
  const [editExamDuration, setEditExamDuration] = useState(45);
  const [editExamPassScore, setEditExamPassScore] = useState(50);
  const [examTargetStudentUids, setExamTargetStudentUids] = useState<string[]>([]);
  const [examTargetSchoolIds, setExamTargetSchoolIds] = useState<string[]>([]);
  const [examTargetAudienceType, setExamTargetAudienceType] = useState<'all' | 'schools' | 'students' | 'staff'>('all');
  const [examTargetStaffIds, setExamTargetStaffIds] = useState<string[]>([]);
  const [examSchoolSearch, setExamSchoolSearch] = useState('');
  const [examStudentSearch, setExamStudentSearch] = useState('');
  const [examStaffSearch, setExamStaffSearch] = useState('');
  const [allStaff, setAllStaff] = useState<StaffMember[]>([]);

  useEffect(() => {
    const q = query(collection(db, 'staff'));
    const unsubscribe = onSnapshot(q, (snap) => {
      setAllStaff(snap.docs.map(doc => ({ id: doc.id, ...doc.data() } as StaffMember)));
    });
    return () => unsubscribe();
  }, []);

  const [editExamTargetStudentUids, setEditExamTargetStudentUids] = useState<string[]>([]);
  const [editExamTargetSchoolIds, setEditExamTargetSchoolIds] = useState<string[]>([]);
  const [editExamTargetAudienceType, setEditExamTargetAudienceType] = useState<'all' | 'schools' | 'students' | 'staff'>('all');
  const [editExamTargetStaffIds, setEditExamTargetStaffIds] = useState<string[]>([]);
  const [editExamSchoolSearch, setEditExamSchoolSearch] = useState('');
  const [editExamStudentSearch, setEditExamStudentSearch] = useState('');
  const [editExamStaffSearch, setEditExamStaffSearch] = useState('');
  const [examStartTime, setExamStartTime] = useState('');
  const [examEndTime, setExamEndTime] = useState('');
  const [editExamStartTime, setEditExamStartTime] = useState('');
  const [editExamEndTime, setEditExamEndTime] = useState('');

  // Securing / Proctoring States (Add Exam)
  const [examFullScreen, setExamFullScreen] = useState(false);
  const [examCamera, setExamCamera] = useState(false);
  const [examLocation, setExamLocation] = useState(false);
  const [examMicrophone, setExamMicrophone] = useState(false);
  const [examProctored, setExamProctored] = useState(false);
  const [examIdVerification, setExamIdVerification] = useState(false);
  const [examWebcamMon, setExamWebcamMon] = useState(false);
  const [examMicMon, setExamMicMon] = useState(false);
  const [examScreenRec, setExamScreenRec] = useState(false);
  const [examBrowserLock, setExamBrowserLock] = useState(false);
  const [examAiInvig, setExamAiInvig] = useState(false);
  const [examSessionRec, setExamSessionRec] = useState(false);
  const [examBarcodeReq, setExamBarcodeReq] = useState<'none' | 'optional' | 'mandatory'>('none');

  // Securing / Proctoring States (Edit Exam)
  const [editExamFullScreen, setEditExamFullScreen] = useState(false);
  const [editExamCamera, setEditExamCamera] = useState(false);
  const [editExamLocation, setEditExamLocation] = useState(false);
  const [editExamMicrophone, setEditExamMicrophone] = useState(false);
  const [editExamProctored, setEditExamProctored] = useState(false);
  const [editExamIdVerification, setEditExamIdVerification] = useState(false);
  const [editExamWebcamMon, setEditExamWebcamMon] = useState(false);
  const [editExamMicMon, setEditExamMicMon] = useState(false);
  const [editExamScreenRec, setEditExamScreenRec] = useState(false);
  const [editExamBrowserLock, setEditExamBrowserLock] = useState(false);
  const [editExamAiInvig, setEditExamAiInvig] = useState(false);
  const [editExamSessionRec, setEditExamSessionRec] = useState(false);
  const [editExamBarcodeReq, setEditExamBarcodeReq] = useState<'none' | 'optional' | 'mandatory'>('none');
  
  // Question Builder (within an exam)
  const [showAddQuestion, setShowAddQuestion] = useState(false);
  const [qType, setQType] = useState<'objective' | 'theory'>('objective'); // NEW
  const [qCorrectAnswerText, setQCorrectAnswerText] = useState(''); // NEW
  const [qText, setQText] = useState('');
  const [qOptA, setQOptA] = useState('');
  const [qOptB, setQOptB] = useState('');
  const [qOptC, setQOptC] = useState('');
  const [qOptD, setQOptD] = useState('');
  const [qCorrect, setQCorrect] = useState<'A' | 'B' | 'C' | 'D'>('A');
  const [qExplanation, setQExplanation] = useState('');
  const [qPoints, setQPoints] = useState(1);
  const [qReadingTime, setQReadingTime] = useState(60); // NEW: Question reading/answering time in seconds (0 = unlimited/no timer)
  const [qPublishImmediately, setQPublishImmediately] = useState(true);
  const [qPublishAt, setQPublishAt] = useState('');
  const [schedulingQuestionId, setSchedulingQuestionId] = useState<string | null>(null);
  const [schedImmediately, setSchedImmediately] = useState(true);
  const [schedAt, setSchedAt] = useState('');
  const [schedStatus, setSchedStatus] = useState<'live' | 'scheduled' | 'private'>('live'); // NEW: For live/scheduled/private toggle
  const [editingReadingTimeQuestionId, setEditingReadingTimeQuestionId] = useState<string | null>(null); // NEW: inline editing
  const [editReadingTimeSeconds, setEditReadingTimeSeconds] = useState(60); // NEW: inline edit state
  const [examQuestions, setExamQuestions] = useState<Question[]>([]);
  const [selectedQuestionIds, setSelectedQuestionIds] = useState<string[]>([]);

  // Inline Question Content Editing States
  const [editingQuestionId, setEditingQuestionId] = useState<string | null>(null);
  const [editQText, setEditQText] = useState('');
  const [editQType, setEditQType] = useState<'objective' | 'theory'>('objective');
  const [editQOptA, setEditQOptA] = useState('');
  const [editQOptB, setEditQOptB] = useState('');
  const [editQOptC, setEditQOptC] = useState('');
  const [editQOptD, setEditQOptD] = useState('');
  const [editQCorrect, setEditQCorrect] = useState<'A' | 'B' | 'C' | 'D'>('A');
  const [editQExplanation, setEditQExplanation] = useState('');
  const [editQPoints, setEditQPoints] = useState(1);
  const [editQCorrectAnswerText, setEditQCorrectAnswerText] = useState('');

  // Question Targeting / Personalization assignments
  const [assigningQuestionId, setAssigningQuestionId] = useState<string | null>(null);
  const [assigningUids, setAssigningUids] = useState<string[]>([]);

  // Exam Targeting / Viewer assignments
  const [assigningExamId, setAssigningExamId] = useState<string | null>(null);
  const [assigningExamTargetType, setAssigningExamTargetType] = useState<'all' | 'schools' | 'students' | 'staff'>('all');
  const [assigningExamSchoolIds, setAssigningExamSchoolIds] = useState<string[]>([]);
  const [assigningExamUids, setAssigningExamUids] = useState<string[]>([]);
  const [assigningExamStaffIds, setAssigningExamStaffIds] = useState<string[]>([]);
  const [assigningExamSchoolSearch, setAssigningExamSchoolSearch] = useState('');
  const [assigningExamStudentSearch, setAssigningExamStudentSearch] = useState('');
  const [assigningExamStaffSearch, setAssigningExamStaffSearch] = useState('');

  // Search Filter States for Exams & Questions
  const [examSearchQuery, setExamSearchQuery] = useState('');
  const [questionSearchQuery, setQuestionSearchQuery] = useState('');
  const [poolSearchQuery, setPoolSearchQuery] = useState('');

  // Bulk Upload / Import Question States
  const [importTab, setImportTab] = useState<'manual' | 'excel' | 'word'>('manual');
  const [previewQuestions, setPreviewQuestions] = useState<Question[]>([]);
  const [rawTextToParse, setRawTextToParse] = useState('');
  const [importProgress, setImportProgress] = useState('');
  const [excelFileName, setExcelFileName] = useState('');

  // Standalone Questions Pool Form & State
  const [showAddPoolQuestion, setShowAddPoolQuestion] = useState(false);
  const [editingPoolQuestion, setEditingPoolQuestion] = useState<PoolQuestion | null>(null);
  const [poolSubject, setPoolSubject] = useState('');
  const [poolText, setPoolText] = useState('');
  const [poolOptA, setPoolOptA] = useState('');
  const [poolOptB, setPoolOptB] = useState('');
  const [poolOptC, setPoolOptC] = useState('');
  const [poolOptD, setPoolOptD] = useState('');
  const [poolCorrect, setPoolCorrect] = useState<'A' | 'B' | 'C' | 'D'>('A');
  const [poolSearch, setPoolSearch] = useState('');
  const [poolFormMsg, setPoolFormMsg] = useState('');

  // Manual grading & transcript overrides
  const [editScore, setEditScore] = useState<number>(0);
  const [editFeedback, setEditFeedback] = useState<string>('');
  const [reportQuestions, setReportQuestions] = useState<Question[]>([]); // NEW
  const [reportDate, setReportDate] = useState<string>(new Date().toISOString().split('T')[0]); // NEW

  // Search/Filters
  const [searchTerm, setSearchTerm] = useState('');
  const [attendanceDate, setAttendanceDate] = useState(new Date().toISOString().split('T')[0]);
  const [showAllAttendanceDates, setShowAllAttendanceDates] = useState(false);
  const [attendanceRoleFilter, setAttendanceRoleFilter] = useState<'all' | 'students' | 'staff'>('all');
  const [attendanceSearchQuery, setAttendanceSearchQuery] = useState('');

  // Selected state for reports
  const [reportStudentId, setReportStudentId] = useState('');
  const [reportExamId, setReportExamId] = useState('');
  const [transcriptStudentSearch, setTranscriptStudentSearch] = useState('');
  const [transcriptExamSearch, setTranscriptExamSearch] = useState('');
  const [studentDropdownOpen, setStudentDropdownOpen] = useState(false);
  const [examDropdownOpen, setExamDropdownOpen] = useState(false);
  const [reportIncludeSchoolBranding, setReportIncludeSchoolBranding] = useState<boolean>(true);
  const [reportSchoolOverrideId, setReportSchoolOverrideId] = useState<string>('');

  // Fetch metrics dynamically on mount
  useEffect(() => {
    setLoading(true);
    
    // Set up snapshot listeners for live real-time feel
    console.log("Setting up snapshot listeners for Admin...");
    const reportListenerError = (colName: string, err: unknown) => {
      console.warn(`[ADMIN SYNC] Listener warning for ${colName}:`, err);
      syncErrorsRef.current.add(colName);
      setDbSyncWarning(`Database sync interrupted while loading ${colName}. Click Restore / Retry below to sync records.`);
      setLoading(false);
    };

    const markListenerHealthy = (colName: string) => {
      syncErrorsRef.current.delete(colName);
      if (syncErrorsRef.current.size === 0 && backendHealthOkRef.current === true) {
        setDbSyncWarning('');
      }
    };

    const checkBackendHealth = async () => {
      try {
        const res = await fetch('/api/health');
        const data = await res.json().catch(() => null);
        const healthy = Boolean(res.ok && data?.ok);
        backendHealthOkRef.current = healthy;
        setBackendHealthOk(healthy);
        if (!healthy) {
          const detail = data?.error || data?.dbError || `Database health check failed (HTTP ${res.status})`;
          setDbSyncWarning(detail);
        } else if (syncErrorsRef.current.size === 0) {
          setDbSyncWarning('');
        }
      } catch (err: any) {
        backendHealthOkRef.current = false;
        setBackendHealthOk(false);
        setDbSyncWarning(err?.message || 'Unable to verify backend database health.');
      }
    };
    checkBackendHealth();
    const healthTimer = setInterval(checkBackendHealth, 30000);

    const unsubscribeExams = onSnapshot(collection(db, 'exams'), (snap) => {
      const examsList: Exam[] = [];
      snap.forEach((docSnap) => {
        examsList.push({ ...docSnap.data() as Exam, id: docSnap.id });
      });
      setExams(examsList);
      markListenerHealthy('exams');
    }, (err) => reportListenerError('exams', err));

    const unsubscribeUsers = onSnapshot(collection(db, 'users'), (snap) => {
      const rawStudentsList: CBTUser[] = [];
      const rawAdminsList: CBTUser[] = [];
      snap.forEach((docSnap) => {
        const u = docSnap.data() as CBTUser;
        const userObj = { ...u, uid: docSnap.id };
        if (u.role === 'admin') {
          rawAdminsList.push(userObj);
        } else {
          rawStudentsList.push(userObj);
        }
      });

      // Deduplicate administrators by normalized email address
      const adminSeenMap = new Map<string, CBTUser>();
      rawAdminsList.forEach((adm) => {
        const emailKey = (adm.email || adm.uid).toLowerCase().trim();
        if (!adminSeenMap.has(emailKey)) {
          adminSeenMap.set(emailKey, adm);
        }
      });
      const adminsList = Array.from(adminSeenMap.values());

      // Deduplicate students by normalized email address
      const studentSeenMap = new Map<string, CBTUser>();
      rawStudentsList.forEach((std) => {
        const emailKey = (std.email || std.uid).toLowerCase().trim();
        if (!studentSeenMap.has(emailKey)) {
          studentSeenMap.set(emailKey, std);
        }
      });
      const studentsList = Array.from(studentSeenMap.values());

      setStudents(studentsList);
      setAllAdmins(adminsList);
      markListenerHealthy('users');
    }, (err) => reportListenerError('users', err));

    const unsubscribeAttendance = onSnapshot(collection(db, 'attendance'), (snap) => {
      const attList: AttendanceRecord[] = [];
      snap.forEach((docSnap) => {
        attList.push({ ...docSnap.data() as AttendanceRecord, id: docSnap.id });
      });
      setAttendance(attList);
      markListenerHealthy('attendance');
    }, (err) => reportListenerError('attendance', err));

    const unsubscribeResults = onSnapshot(collection(db, 'exam_results'), (snap) => {
      const resList: ExamResult[] = [];
      snap.forEach((docSnap) => {
        resList.push({ ...docSnap.data() as ExamResult, id: docSnap.id });
      });

      // De-duplicate results locally to keep only the latest attempt for each student-exam combination
      const sorted = [...resList].sort((a, b) => {
        const timeA = a.submittedAt ? new Date(a.submittedAt).getTime() : 0;
        const timeB = b.submittedAt ? new Date(b.submittedAt).getTime() : 0;
        return timeB - timeA;
      });
      const uniqueResults: ExamResult[] = [];
      const seen = new Set<string>();
      for (const res of sorted) {
        const key = `${res.studentId}_${res.examId}`;
        if (!seen.has(key)) {
          seen.add(key);
          uniqueResults.push(res);
        }
      }
      setResults(uniqueResults);
      markListenerHealthy('exam_results');
      setLoading(false);
    }, (err) => reportListenerError('exam_results', err));

    const unsubscribePoolQuestions = onSnapshot(collection(db, 'questions'), (snap) => {
      const qList: PoolQuestion[] = [];
      snap.forEach((docSnap) => {
        qList.push({ ...docSnap.data() as PoolQuestion, id: docSnap.id });
      });
      setPoolQuestions(qList);
      markListenerHealthy('questions');
    }, (err) => reportListenerError('questions', err));

    const unsubscribeStudentRecords = onSnapshot(collection(db, 'students'), (snap) => {
      const recordsList: Student[] = [];
      snap.forEach((docSnap) => {
        recordsList.push({ ...docSnap.data() as Student, id: docSnap.id });
      });
      setStudentRecords(recordsList);
      markListenerHealthy('students');
    }, (err) => reportListenerError('students', err));

    const unsubscribeSchools = onSnapshot(collection(db, 'schools'), (snap) => {
      const schoolsList: any[] = [];
      snap.forEach((docSnap) => {
        schoolsList.push({ ...docSnap.data(), id: docSnap.id });
      });
      setSchools(schoolsList);
      markListenerHealthy('schools');
    }, (err) => reportListenerError('schools', err));

    const unsubscribeClasses = onSnapshot(collection(db, 'classes'), (snap) => {
      const classList: any[] = [];
      snap.forEach((docSnap) => {
        classList.push({ id: docSnap.id, ...docSnap.data() });
      });
      setClasses(classList);
      markListenerHealthy('classes');
    }, (err) => reportListenerError('classes', err));

    const checkAndSeedClasses = async () => {
      try {
        const qSnap = await getDocs(collection(db, 'classes'));
        if (!qSnap._fromError && qSnap.empty) {
          const defaults = [
            { id: "JSS1", name: "Junior Secondary 1 (JSS1)", code: "JSS1" },
            { id: "JSS2", name: "Junior Secondary 2 (JSS2)", code: "JSS2" },
            { id: "JSS3", name: "Junior Secondary 3 (JSS3)", code: "JSS3" },
            { id: "SSS1", name: "Senior Secondary 1 (SSS1)", code: "SSS1" },
            { id: "SSS2", name: "Senior Secondary 2 (SSS2)", code: "SSS2" },
            { id: "SSS3", name: "Senior Secondary 3 (SSS3)", code: "SSS3" },
            { id: "Primary 1", name: "Primary School 1", code: "P1" },
            { id: "Primary 2", name: "Primary School 2", code: "P2" },
            { id: "Primary 3", name: "Primary School 3", code: "P3" },
            { id: "Primary 4", name: "Primary School 4", code: "P4" },
            { id: "Primary 5", name: "Primary School 5", code: "P5" },
            { id: "Primary 6", name: "Primary School 6", code: "P6" }
          ];
          const batch = writeBatch(db);
          for (const cls of defaults) {
            batch.set(doc(db, 'classes', cls.id), { name: cls.name, code: cls.code });
          }
          await batch.commit();
        }
      } catch (err) {
        console.error("Failed to check or seed default classes:", err);
      }
    };
    checkAndSeedClasses();

    const unsubscribeChats = onSnapshot(collection(db, 'chats'), (snap) => {
      const chatsList: any[] = [];
      snap.forEach((docSnap) => {
        chatsList.push({ ...docSnap.data(), id: docSnap.id });
      });
      // Sort chats with most recently active first
      chatsList.sort((a, b) => new Date(b.lastActiveTime || 0).getTime() - new Date(a.lastActiveTime || 0).getTime());
      setAdminChats(chatsList);
      markListenerHealthy('chats');
    }, (err) => reportListenerError('chats', err));

    const unsubscribeTrainingQA = onSnapshot(collection(db, 'ai_training_qa'), (snap) => {
      const qaList: any[] = [];
      snap.forEach((docSnap) => {
        qaList.push({ ...docSnap.data(), id: docSnap.id });
      });
      setAiTrainingQA(qaList);
      markListenerHealthy('ai_training_qa');
    }, (err) => reportListenerError('ai_training_qa', err));

    const unsubscribeBackups = onSnapshot(collection(db, 'backups'), (snap) => {
      const list: any[] = [];
      snap.forEach((docSnap) => {
        list.push({ ...docSnap.data(), id: docSnap.id });
      });
      list.sort((a, b) => new Date(b.timestamp || b.createdAt || 0).getTime() - new Date(a.timestamp || a.createdAt || 0).getTime());
      setCloudBackups(list);
      markListenerHealthy('backups');
    }, (err) => reportListenerError('backups', err));

    const unsubscribeNotifications = onSnapshot(collection(db, 'notifications'), (snap) => {
      const list: any[] = [];
      snap.forEach((docSnap) => {
        list.push({ ...docSnap.data(), id: docSnap.id });
      });
      list.sort((a, b) => new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime());
      setAdminNotifications(list);
      markListenerHealthy('notifications');
    }, (err) => reportListenerError('notifications', err));

    const unsubscribeActiveSessions = onSnapshot(collection(db, 'active_sessions'), (snap) => {
      const list: any[] = [];
      snap.forEach((docSnap) => {
        list.push({ ...docSnap.data(), id: docSnap.id });
      });
      // Sort with latest started first
      list.sort((a, b) => new Date(b.startedAt || 0).getTime() - new Date(a.startedAt || 0).getTime());
      setActiveSessions(list);
      markListenerHealthy('active_sessions');
    }, (err) => reportListenerError('active_sessions', err));

    const unsubscribeCertificates = onSnapshot(collection(db, 'certificates'), (snap) => {
      const list: Certificate[] = [];
      snap.forEach((docSnap) => {
        list.push({ ...docSnap.data() as Certificate, id: docSnap.id });
      });
      // Sort with latest issue date first
      list.sort((a, b) => new Date(b.issueDate || 0).getTime() - new Date(a.issueDate || 0).getTime());
      setCertificates(list);
      markListenerHealthy('certificates');
    }, (err) => reportListenerError('certificates', err));

    const unsubscribeAccessPins = onSnapshot(collection(db, 'accessPins'), (snap) => {
      const pinsList: any[] = [];
      snap.forEach((docSnap) => {
        pinsList.push({ ...docSnap.data(), id: docSnap.id });
      });
      setAccessPins(pinsList);
      markListenerHealthy('accessPins');
    }, (err) => reportListenerError('accessPins', err));

    return () => {
      clearInterval(healthTimer);
      unsubscribeExams();
      unsubscribeUsers();
      unsubscribeAttendance();
      unsubscribeResults();
      unsubscribePoolQuestions();
      unsubscribeStudentRecords();
      unsubscribeSchools();
      unsubscribeClasses();
      unsubscribeChats();
      unsubscribeTrainingQA();
      unsubscribeBackups();
      unsubscribeNotifications();
      unsubscribeActiveSessions();
      unsubscribeCertificates();
      unsubscribeAccessPins();
    };
  }, []);

  // Fetch Questions for selected exam under builder
  useEffect(() => {
    setSelectedQuestionIds([]);
    if (!selectedExamId) {
      setExamQuestions([]);
      return;
    }
    const qCol = collection(db, 'exams', selectedExamId, 'questions');
    const unsubscribeQuestions = onSnapshot(qCol, (snap) => {
      const questionsList: Question[] = [];
      snap.forEach((docSnap) => {
        questionsList.push({ ...docSnap.data() as Question, id: docSnap.id });
      });
      setExamQuestions(questionsList);
    }, (err) => console.warn(`[ADMIN SYNC] Exam questions listener warning for ${selectedExamId}:`, err));

    return () => unsubscribeQuestions();
  }, [selectedExamId]);

  // Fetch Questions for selected report exam
  useEffect(() => {
    if (!reportExamId) {
      setReportQuestions([]);
      return;
    }
    const qCol = collection(db, 'exams', reportExamId, 'questions');
    const unsubscribeReportQuestions = onSnapshot(qCol, (snap) => {
      const qList: Question[] = [];
      snap.forEach((docSnap) => {
        qList.push({ ...docSnap.data() as Question, id: docSnap.id });
      });
      setReportQuestions(qList);
    }, (err) => console.log('Error fetching report questions: ', err));

    return () => unsubscribeReportQuestions();
  }, [reportExamId]);

  const fetchRecoveryReport = async () => {
    try {
      setLoadingRecoveryReport(true);
      const headers = await getAuthHeaders(false);
      const res = await fetch('/api/admin/recovery-report', { headers });
      if (!res.ok) return;
      const data = await res.json().catch(() => null);
      if (data?.success && data?.report) {
        setRecoveryReport(data.report);
        if (typeof data.report?.storage?.r2ObjectCount === 'number') {
          setR2MediaCount(data.report.storage.r2ObjectCount);
        }
      }
    } catch {
      // Non-fatal if background audit report endpoint unavailable
    } finally {
      setLoadingRecoveryReport(false);
    }
  };

  useEffect(() => {
    if (activeTab === 'superAdmin') {
      fetchSmtpStatus(true);
      fetchEmailLogs();
      fetchRecoveryReport();
    } else if (activeTab === 'overview' || activeTab === 'backupRestore') {
      fetchRecoveryReport();
    }
  }, [activeTab]);

  // Super Admin CRUD Handlers
  const handleCreateAdmin = async (e: React.FormEvent) => {
    e.preventDefault();
    setSuperAdminError('');
    setSuperAdminMsg('');
    if (!newAdminName.trim() || !newAdminEmail.trim() || !newAdminPassword.trim()) {
      setSuperAdminError('Please fill in all administrator credentials.');
      return;
    }
    const emailLower = newAdminEmail.toLowerCase().trim();
    if (!emailLower.includes('@')) {
      setSuperAdminError('Invalid email address.');
      return;
    }

    try {
      const schoolName = schools.find(s => s.id === newAdminSchoolId)?.name || '';

      // Check if user record with this email already exists
      const existingAdmin = allAdmins.find(a => a.email && a.email.toLowerCase().trim() === emailLower);
      const existingUser = existingAdmin || students.find(s => s.email && s.email.toLowerCase().trim() === emailLower);

      const targetUid = existingUser?.uid || ('admin_' + Math.random().toString(36).substring(2, 9));
      const userRef = doc(db, 'users', targetUid);

      await setDoc(userRef, {
        uid: targetUid,
        name: newAdminName.trim(),
        email: emailLower,
        role: 'admin',
        password: newAdminPassword,
        joinedAt: existingUser?.joinedAt || new Date().toISOString(),
        schoolId: newAdminSchoolId,
        schoolName: schoolName,
        approvalStatus: 'approved'
      }, { merge: true });
      setNewAdminName('');
      setNewAdminEmail('');
      setNewAdminPassword('');
      setNewAdminSchoolId('');
      setShowAddAdmin(false);
      setSuperAdminMsg('New administrator record inserted successfully!');
      setTimeout(() => setSuperAdminMsg(''), 5000);
    } catch (err: any) {
      setSuperAdminError('Failed to create admin record: ' + err.message);
    }
  };

  const handleUpdateAdmin = async (e: React.FormEvent) => {
    e.preventDefault();
    setSuperAdminError('');
    setSuperAdminMsg('');
    if (!editingAdminId || !editAdminName.trim() || !editAdminEmail.trim()) {
      setSuperAdminError('Check matching fields.');
      return;
    }
    const emailLower = editAdminEmail.toLowerCase().trim();

    try {
      const userRef = doc(db, 'users', editingAdminId);
      const schoolName = schools.find(s => s.id === editAdminSchoolId)?.name || '';
      await setDoc(userRef, {
        name: editAdminName.trim(),
        email: emailLower,
        schoolId: editAdminSchoolId,
        schoolName: schoolName
      }, { merge: true });
      setEditingAdminId(null);
      setEditAdminSchoolId('');
      setSuperAdminMsg('Administrator details synced and updated successfully.');
      setTimeout(() => setSuperAdminMsg(''), 5550);
    } catch (err: any) {
      setSuperAdminError('Failed to update administrator details: ' + err.message);
    }
  };

  const handlePromoteStudent = async (studentUid: string) => {
    setSuperAdminError('');
    setSuperAdminMsg('');
    try {
      const userRef = doc(db, 'users', studentUid);
      await setDoc(userRef, { role: 'admin' }, { merge: true });
      setSuperAdminMsg('Student successfully promoted to Administrator!');
      setTimeout(() => setSuperAdminMsg(''), 5500);
    } catch (err: any) {
      setSuperAdminError('Failed to promote student: ' + err.message);
    }
  };

  const handleDemoteAdmin = async (adminUid: string, email: string) => {
    if (isSuperAdminEmail(email)) {
      alert("Demotion blocked: Super Admin cannot be demoted!");
      return;
    }
    if (!window.confirm('Are you sure you want to demote this administrator back to a student record?')) return;
    setSuperAdminError('');
    setSuperAdminMsg('');
    try {
      const userRef = doc(db, 'users', adminUid);
      await setDoc(userRef, { role: 'student' }, { merge: true });
      setSuperAdminMsg('Administrator demoted to Student.');
      setTimeout(() => setSuperAdminMsg(''), 5500);
    } catch (err: any) {
      setSuperAdminError('Failed to demote administrator: ' + err.message);
    }
  };

  const handleGenerateCertNumber = () => {
    const randomHex = Math.random().toString(36).substring(2, 8).toUpperCase();
    const currentYear = new Date().getFullYear();
    setCertNumber(`TGH-${currentYear}-${randomHex}`);
  };

  const handleIssueCertificate = async (e: React.FormEvent) => {
    e.preventDefault();
    setCertSuccessMsg('');
    setCertErrorMsg('');

    if (!certSelectedStudent) {
      setCertErrorMsg('Please select a student receiver.');
      return;
    }
    if (!certCourseTitle.trim()) {
      setCertErrorMsg('Please specify a Course/Exam certified title.');
      return;
    }
    if (!certNumber.trim()) {
      setCertErrorMsg('Please enter or generate a Certificate Reference number.');
      return;
    }

    setIsIssuingCert(true);
    try {
      const targetEmail = String(certSelectedStudent.email || '').toLowerCase().trim();
      const targetUid = String(certSelectedStudent.uid || '').trim();
      const matchingProfile = studentRecords.find(
        (r) =>
          (targetEmail && String(r.email || '').toLowerCase().trim() === targetEmail) ||
          (targetUid && (r.id === targetUid || (r as any).uid === targetUid || r.studentId === targetUid))
      );

      const certId = `cert_${Date.now()}`;
      const certDoc: any = {
        id: certId,
        studentId: certSelectedStudent.uid,
        studentUid: certSelectedStudent.uid,
        studentName: certSelectedStudent.name,
        studentEmail: certSelectedStudent.email.trim().toLowerCase(),
        academicStudentId: matchingProfile?.studentId || certSelectedStudent.regNumber || '',
        courseTitle: certCourseTitle.trim(),
        issueDate: new Date().toISOString(),
        certificateNumber: certNumber.trim(),
        issuedBy: 'tonygists@gmail.com'
      };

      if (certScorePercent) certDoc.scorePercent = parseFloat(certScorePercent);
      if (certGrade.trim()) certDoc.grade = certGrade.trim();
      if (certRemarks.trim()) certDoc.remarks = certRemarks.trim();
      if (matchingProfile?.passportPhoto) certDoc.studentPassportPhoto = matchingProfile.passportPhoto;
      if (matchingProfile?.signature) certDoc.studentSignature = matchingProfile.signature;

      // Grouped School branding resolution
      if (certIncludeSchoolBranding && (certSchoolName || certSchoolId)) {
        const chosenSchool = schools.find(s => s.id === certSchoolId || s.name === certSchoolName);
        certDoc.schoolId = certSchoolId || chosenSchool?.id || '';
        certDoc.schoolName = certSchoolName || chosenSchool?.name || '';
        if (chosenSchool?.logo) certDoc.schoolLogo = chosenSchool.logo;
        if (chosenSchool?.address) certDoc.schoolAddress = chosenSchool.address;
        certDoc.includeSchoolBranding = true;
      }

      await setDoc(doc(db, 'certificates', certId), certDoc);

      setCertSuccessMsg(`Certificate ${certDoc.certificateNumber} distributed successfully to ${certDoc.studentName}!${certDoc.schoolName ? ` [School: ${certDoc.schoolName}]` : ''}`);
      setTimeout(() => setCertSuccessMsg(''), 6000);

      // Dispatch automated email notification with Certificate PDF to student via server endpoint
      try {
        const [authHeaders, pdfBase64] = await Promise.all([
          getAuthHeaders(true),
          generateCertificatePdfBase64(certDoc).catch(() => '')
        ]);
        const safeCertFilename = `${certDoc.studentName.replace(/[^a-zA-Z0-9_-]/g, '_')}_Certificate_${certDoc.certificateNumber}.pdf`;
        const certMailRes = await fetch('/api/auth/notify-email', {
          method: 'POST',
          headers: authHeaders,
          body: JSON.stringify({
            email: certDoc.studentEmail,
            name: certDoc.studentName,
            type: 'certificate',
            certificateId: certId,
            studentId: certDoc.studentId,
            courseTitle: certDoc.courseTitle,
            certificateNumber: certDoc.certificateNumber,
            grade: certDoc.grade,
            scorePercent: certDoc.scorePercent,
            remarks: certDoc.remarks,
            schoolName: certDoc.schoolName,
            pdfBase64,
            pdfFilename: safeCertFilename,
            idempotencyKey: `cert_${certId}`
          })
        });
        const certMailData = await certMailRes.json().catch(() => null);
        if (certMailRes.ok && certMailData?.status === 'success') {
          setCertSuccessMsg(
            `Certificate ${certDoc.certificateNumber} issued to ${certDoc.studentName} and email notification sent to ${certDoc.studentEmail}!`
          );
        } else {
          setCertSuccessMsg(
            `Certificate ${certDoc.certificateNumber} issued to ${certDoc.studentName}. (Email failed: ${certMailData?.error || certMailData?.message || 'Check SMTP configuration'})`
          );
        }
        fetchEmailLogs();
      } catch (emailErr: any) {
        console.error("Automated email dispatch failed but certificate was generated:", emailErr);
        setCertSuccessMsg(
          `Certificate ${certDoc.certificateNumber} issued to ${certDoc.studentName}. (Email notice: ${emailErr?.message || 'Email delivery failed'})`
        );
      }

      // Reset form fields
      setCertSelectedStudent(null);
      setCertSelectedExam(null);
      setCertStudentSearch('');
      setCertCourseTitle('');
      setCertNumber('');
      setCertScorePercent('');
      setCertGrade('');
      setCertRemarks('');
      setCertIncludeSchoolBranding(true);
      setCertSchoolId('');
      setCertSchoolName('');
    } catch (err: any) {
      console.error("Error distributing certificate:", err);
      setCertErrorMsg(`Failed to issue certificate: ${err.message}`);
    } finally {
      setIsIssuingCert(false);
    }
  };

  const cleanupR2Keys = async (candidates: Array<string | undefined | null>) => {
    const keys = new Set<string>();
    for (const raw of candidates) {
      if (!raw || typeof raw !== 'string') continue;
      if (raw.startsWith('/api/r2/file/') || raw.startsWith('/file/')) {
        const clean = raw.replace(/^\/api\/r2\/file\//, '').replace(/^\/file\//, '').split('?')[0];
        if (clean) keys.add(clean);
      } else if (!raw.startsWith('data:') && !raw.startsWith('http://') && !raw.startsWith('https://') && raw.includes('/')) {
        keys.add(raw.replace(/^\/+/, ''));
      }
    }
    if (keys.size > 0) {
      await Promise.allSettled(Array.from(keys).map((k) => deleteFromR2(k).catch(() => false)));
    }
  };

  const handleDeleteCertificate = async (certId: string, certNum: string) => {
    if (!window.confirm(`Are you absolutely sure you want to revoke and delete Certificate ${certNum}?`)) {
      return;
    }
    setCertSuccessMsg('');
    setCertErrorMsg('');
    try {
      const targetCert = certificates.find(c => c.id === certId) as any;
      await deleteDoc(doc(db, 'certificates', certId));
      if (targetCert) {
        await cleanupR2Keys([
          targetCert.r2ObjectKey,
          targetCert.studentPassportPhotoMetadata?.objectKey,
          targetCert.studentSignatureMetadata?.objectKey,
          targetCert.studentPassportPhoto,
          targetCert.studentSignature
        ]);
      }
      setCertSuccessMsg(`Certificate ${certNum} successfully revoked and deleted.`);
      setTimeout(() => setCertSuccessMsg(''), 5000);
    } catch (err: any) {
      console.error("Failed to delete certificate:", err);
      setCertErrorMsg(`Failed to delete certificate: ${err.message}`);
    }
  };


  const handleApproveUser = async (uid: string) => {
    setSuperAdminError('');
    setSuperAdminMsg('');
    try {
      const userRef = doc(db, 'users', uid);
      await setDoc(userRef, { approvalStatus: 'approved' }, { merge: true });
      setSuperAdminMsg('User registration approved successfully!');
      setTimeout(() => setSuperAdminMsg(''), 5500);

      // Trigger approval notification email
      const targetUser = [...students, ...allAdmins].find(u => u.uid === uid);
      if (targetUser && targetUser.email) {
        getAuthHeaders(true).then((authHeaders) =>
          fetch('/api/auth/notify-email', {
            method: 'POST',
            headers: authHeaders,
            body: JSON.stringify({
              email: targetUser.email,
              name: targetUser.name,
              type: 'approved',
              regNumber: targetUser.regNumber || 'N/A',
              role: targetUser.role,
              department: targetUser.department || ''
            })
          })
        )
        .then(res => res.json())
        .then(data => {
          console.log("Approval notification status:", data);
        })
        .catch((e) => console.error("Error sending approval email:", e));
      }
    } catch (err: any) {
      setSuperAdminError('Failed to approve user: ' + err.message);
    }
  };

  const handleDeclineUser = async (uid: string) => {
    if (!window.confirm('Are you sure you want to decline this registration request? This will block the user from logging in.')) return;
    setSuperAdminError('');
    setSuperAdminMsg('');
    try {
      const userRef = doc(db, 'users', uid);
      await setDoc(userRef, { approvalStatus: 'declined' }, { merge: true });
      setSuperAdminMsg('User registration declined successfully.');
      setTimeout(() => setSuperAdminMsg(''), 5500);

      // Trigger decline notification email
      const targetUser = [...students, ...allAdmins].find(u => u.uid === uid);
      if (targetUser && targetUser.email) {
        getAuthHeaders(true).then((authHeaders) =>
          fetch('/api/auth/notify-email', {
            method: 'POST',
            headers: authHeaders,
            body: JSON.stringify({
              email: targetUser.email,
              name: targetUser.name,
              type: 'declined',
              regNumber: targetUser.regNumber || 'N/A',
              role: targetUser.role,
              department: targetUser.department || ''
            })
          })
        )
        .then(res => res.json())
        .then(data => {
          console.log("Decline notification status:", data);
        })
        .catch((e) => console.error("Error sending decline email:", e));
      }
    } catch (err: any) {
      setSuperAdminError('Failed to decline user: ' + err.message);
    }
  };

  // Super Admin Live Chat support response action
  const handleSendAdminChatMessage = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedChatId || !adminMsgInput.trim()) return;

    const chatInstance = adminChats.find(c => c.id === selectedChatId);
    if (!chatInstance) return;

    const cleanInputText = adminMsgInput.trim();
    setAdminMsgInput('');

    const timestamp = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    const adminMessage = {
      sender: 'admin',
      text: cleanInputText,
      time: timestamp,
      senderName: adminUser.name || 'Super Admin'
    };

    const finalMessagesList = [...(chatInstance.messages || []), adminMessage];

    try {
      await setDoc(doc(db, 'chats', selectedChatId), {
        lastMessage: cleanInputText,
        lastActiveTime: new Date().toISOString(),
        messages: finalMessagesList
      }, { merge: true });
    } catch (err: any) {
      alert("Failed to send admin message: " + err.message);
    }
  };

  // AI training set custom items CRUD handlers
  const handleCreateTrainingQA = async (e: React.FormEvent) => {
    e.preventDefault();
    setTrainingMsg('');
    setTrainingError('');

    if (!newTrainingQ.trim() || !newTrainingA.trim()) {
      setTrainingError('Both a query question pattern and the explicit target response are required.');
      return;
    }

    try {
      const qaId = 'qa_' + Math.random().toString(36).substring(2, 9);
      await setDoc(doc(db, 'ai_training_qa', qaId), {
        id: qaId,
        question: newTrainingQ.trim(),
        answer: newTrainingA.trim(),
        createdAt: new Date().toISOString()
      });

      setNewTrainingQ('');
      setNewTrainingA('');
      setTrainingMsg('Successfully registered custom AI cognitive memory pattern. The AI chatbot is now pre-wired to answer this question!');
      setTimeout(() => setTrainingMsg(''), 5000);
    } catch (err: any) {
      setTrainingError('Failed to record AI training pattern: ' + err.message);
    }
  };

  const handleDeleteTrainingQA = async (qaId: string) => {
    if (!window.confirm('Are you sure you want to delete this AI training Q&A pattern?')) return;
    setTrainingMsg('');
    setTrainingError('');
    try {
      await deleteDoc(doc(db, 'ai_training_qa', qaId));
      setTrainingMsg('Successfully wiped AI training knowledge item.');
      setTimeout(() => setTrainingMsg(''), 5000);
    } catch (err: any) {
      setTrainingError('Failed to remove AI training mapping: ' + err.message);
    }
  };

  // Student grouping/assignment handlers
  const handleGroupStudent = async (studentId: string, studentEmail: string, targetSchoolId: string, targetSchoolName: string) => {
    setSuperAdminError('');
    setSuperAdminMsg('');
    try {
      await setDoc(doc(db, 'students', studentId), {
        schoolId: targetSchoolId,
        schoolName: targetSchoolName,
        updatedAt: new Date().toISOString()
      }, { merge: true });

      const matchingUser = students.find(u => u.email.toLowerCase() === studentEmail.toLowerCase());
      if (matchingUser) {
        await setDoc(doc(db, 'users', matchingUser.uid), {
          schoolId: targetSchoolId,
          schoolName: targetSchoolName
        }, { merge: true });
      }

      setSuperAdminMsg(`Successfully routed student to "${targetSchoolName}" registry.`);
      setTimeout(() => setSuperAdminMsg(''), 5050);
    } catch (err: any) {
      setSuperAdminError('Failed to group student: ' + err.message);
    }
  };

  const handleDegroupStudent = async (studentId: string, studentEmail: string, schoolName: string) => {
    setSuperAdminError('');
    setSuperAdminMsg('');
    try {
      await setDoc(doc(db, 'students', studentId), {
        schoolId: '',
        schoolName: '',
        updatedAt: new Date().toISOString()
      }, { merge: true });

      const matchingUser = students.find(u => u.email.toLowerCase() === studentEmail.toLowerCase());
      if (matchingUser) {
        await setDoc(doc(db, 'users', matchingUser.uid), {
          schoolId: '',
          schoolName: ''
        }, { merge: true });
      }

      setSuperAdminMsg(`Successfully unlinked student from "${schoolName}" partition.`);
      setTimeout(() => setSuperAdminMsg(''), 5050);
    } catch (err: any) {
      setSuperAdminError('Failed to degroup student: ' + err.message);
    }
  };

  // Custom Classes CRUD Handlers
  const handleCreateClass = async (e: React.FormEvent) => {
    e.preventDefault();
    setSuperAdminError('');
    setSuperAdminMsg('');
    const classNameInput = newClassName.trim();
    const classCodeInput = newClassCode.trim().toUpperCase();
    if (!classNameInput || !classCodeInput) {
      alert('Class Name and Class Code are required.');
      return;
    }
    try {
      const classId = classCodeInput;
      await setDoc(doc(db, 'classes', classId), {
        id: classId,
        name: classNameInput,
        code: classCodeInput,
        createdAt: new Date().toISOString()
      });
      setNewClassName('');
      setNewClassCode('');
      setSuperAdminMsg(`Class "${classNameInput}" with code "${classCodeInput}" registered successfully!`);
      setTimeout(() => setSuperAdminMsg(''), 5000);
    } catch (err: any) {
      alert('Failed to create class: ' + err.message);
    }
  };

  const handleUpdateClass = async (e: React.FormEvent) => {
    e.preventDefault();
    setSuperAdminError('');
    setSuperAdminMsg('');
    if (!editingClassId || !editClassName.trim() || !editClassCode.trim()) {
      alert('Class ID, Name and Code are required.');
      return;
    }
    try {
      const codeUpper = editClassCode.trim().toUpperCase();
      await setDoc(doc(db, 'classes', editingClassId), {
        name: editClassName.trim(),
        code: codeUpper
      }, { merge: true });

      setEditingClassId(null);
      setEditClassName('');
      setEditClassCode('');
      setSuperAdminMsg('Class updated successfully!');
      setTimeout(() => setSuperAdminMsg(''), 5000);
    } catch (err: any) {
      alert('Failed to update class: ' + err.message);
    }
  };

  const handleDeleteClass = async (classId: string, name: string) => {
    if (!window.confirm(`Are you sure you want to permanently delete class "${name}"?`)) return;
    try {
      await deleteDoc(doc(db, 'classes', classId));
      setSuperAdminMsg(`Class "${name}" deleted successfully.`);
      setTimeout(() => setSuperAdminMsg(''), 5000);
    } catch (err: any) {
      alert('Failed to delete class: ' + err.message);
    }
  };

  // Schools CRUD Handlers
  const handleCreateSchool = async (e: React.FormEvent) => {
    e.preventDefault();
    setSuperAdminError('');
    setSuperAdminMsg('');
    const schoolNameInput = newSchoolName.trim();
    const schoolAddressInput = newSchoolAddress.trim();
    if (!schoolNameInput) {
      setSuperAdminError('School Name is required.');
      return;
    }
    try {
      let prefix = newSchoolPrefix.trim().toUpperCase();
      if (!prefix) {
        prefix = getSchoolPrefix({ name: schoolNameInput } as School);
      }

      const schoolId = 'school_' + Math.random().toString(36).substring(2, 9);
      const schoolCode = `SCH-${prefix}-${Math.floor(1000 + Math.random() * 9000)}`;

      let finalLogoUrl = newSchoolLogo || '';
      let logoMetadata: any = undefined;

      if (newSchoolLogo && newSchoolLogo.startsWith('data:')) {
        const r2Res = await uploadToR2({
          base64Data: newSchoolLogo,
          fileName: 'school_logo.png',
          category: 'schools',
          entityId: schoolId,
          subfolder: 'logo'
        });
        finalLogoUrl = r2Res.downloadUrl;
        logoMetadata = {
          storageProvider: r2Res.storageProvider,
          bucketName: r2Res.bucketName || 'tonygists-smart-test-hubtonygists2gmail',
          objectKey: r2Res.objectKey,
          fileName: r2Res.fileName,
          contentType: r2Res.contentType,
          size: r2Res.size,
          uploadedAt: r2Res.uploadedAt,
          downloadUrl: r2Res.downloadUrl
        };
      }

      await setDoc(doc(db, 'schools', schoolId), {
        id: schoolId,
        name: schoolNameInput,
        address: schoolAddressInput || '',
        email: newSchoolEmail.trim() || '',
        phone: newSchoolPhone.trim() || '',
        logo: finalLogoUrl,
        logoMetadata,
        status: newSchoolStatus,
        prefix: prefix,
        code: schoolCode,
        createdAt: new Date().toISOString(),
        createdByEmail: adminUser.email
      });
      setNewSchoolName('');
      setNewSchoolAddress('');
      setNewSchoolEmail('');
      setNewSchoolPhone('');
      setNewSchoolLogo('');
      setNewSchoolPrefix('');
      setNewSchoolStatus('active');
      setSuperAdminMsg(`School "${schoolNameInput}" with unique code "${schoolCode}" and prefix "${prefix}" registered successfully!`);
      setTimeout(() => setSuperAdminMsg(''), 5000);
    } catch (err: any) {
      setSuperAdminError('Failed to create school: ' + err.message);
    }
  };

  const handleUpdateSchool = async (e: React.FormEvent) => {
    e.preventDefault();
    setSuperAdminError('');
    setSuperAdminMsg('');
    if (!editingSchoolId || !editSchoolName.trim()) {
      setSuperAdminError('School ID and Name are required.');
      return;
    }
    try {
      let prefix = editSchoolPrefix.trim().toUpperCase();
      if (!prefix) {
        prefix = getSchoolPrefix({ name: editSchoolName.trim() } as School);
      }

      let finalEditLogoUrl = editSchoolLogo || '';
      let logoMetadata: any = undefined;

      const existingSchool = schools.find(s => s.id === editingSchoolId);
      if (editSchoolLogo && editSchoolLogo.startsWith('data:')) {
        const r2Res = await uploadToR2({
          base64Data: editSchoolLogo,
          fileName: 'school_logo.png',
          category: 'schools',
          entityId: editingSchoolId,
          subfolder: 'logo',
          replaceObjectKey: existingSchool?.logoMetadata?.objectKey || existingSchool?.logo
        });
        finalEditLogoUrl = r2Res.downloadUrl;
        logoMetadata = {
          storageProvider: r2Res.storageProvider,
          bucketName: r2Res.bucketName || 'tonygists-smart-test-hubtonygists2gmail',
          objectKey: r2Res.objectKey,
          fileName: r2Res.fileName,
          contentType: r2Res.contentType,
          size: r2Res.size,
          uploadedAt: r2Res.uploadedAt,
          downloadUrl: r2Res.downloadUrl
        };
      }

      const updateData: any = {
        name: editSchoolName.trim(),
        address: editSchoolAddress.trim() || '',
        email: editSchoolEmail.trim() || '',
        phone: editSchoolPhone.trim() || '',
        logo: finalEditLogoUrl,
        prefix: prefix,
        status: editSchoolStatus
      };
      if (logoMetadata) updateData.logoMetadata = logoMetadata;

      await setDoc(doc(db, 'schools', editingSchoolId), updateData, { merge: true });
      
      const studentsOfThisSchool = studentRecords.filter(s => s.schoolId === editingSchoolId);
      for (const stud of studentsOfThisSchool) {
        await setDoc(doc(db, 'students', stud.id), { schoolName: editSchoolName.trim() }, { merge: true });
      }
      const usersOfThisSchool = students.filter(u => u.schoolId === editingSchoolId);
      for (const u of usersOfThisSchool) {
        await setDoc(doc(db, 'users', u.uid), { schoolName: editSchoolName.trim() }, { merge: true });
      }

      setEditingSchoolId(null);
      setEditSchoolName('');
      setEditSchoolAddress('');
      setEditSchoolEmail('');
      setEditSchoolPhone('');
      setEditSchoolLogo('');
      setEditSchoolPrefix('');
      setEditSchoolStatus('active');
      setSuperAdminMsg('School updated successfully and all categorized students synchronized!');
      setTimeout(() => setSuperAdminMsg(''), 5000);
    } catch (err: any) {
      setSuperAdminError('Failed to update school: ' + err.message);
    }
  };

  const handleDeleteSchool = async (schoolId: string, name: string) => {
    if (!window.confirm(`Are you sure you want to permanently delete school "${name}"? This removes its classification from students.`)) return;
    setSuperAdminError('');
    setSuperAdminMsg('');
    try {
      const targetSchool = schools.find(s => s.id === schoolId);
      await deleteDoc(doc(db, 'schools', schoolId));
      if (targetSchool) {
        await cleanupR2Keys([
          targetSchool.logoMetadata?.objectKey,
          targetSchool.logo
        ]);
      }
      
      const studentsOfThisSchool = studentRecords.filter(s => s.schoolId === schoolId);
      for (const stud of studentsOfThisSchool) {
        await setDoc(doc(db, 'students', stud.id), { schoolId: '', schoolName: '' }, { merge: true });
      }
      const usersOfThisSchool = students.filter(u => u.schoolId === schoolId);
      for (const u of usersOfThisSchool) {
        await setDoc(doc(db, 'users', u.uid), { schoolId: '', schoolName: '' }, { merge: true });
      }

      setSuperAdminMsg(`School "${name}" deleted, and student classifications cleared.`);
      setTimeout(() => setSuperAdminMsg(''), 5000);
    } catch (err: any) {
      setSuperAdminError('Failed to delete school: ' + err.message);
    }
  };

  const handleDeleteSubmission = async (resultId: string, studentName: string) => {
    if (!window.confirm(`Are you absolutely sure you want to delete the test submission for "${studentName}"? This action is irreversible and permanently removes the grading records.`)) return;
    setSuperAdminError('');
    setSuperAdminMsg('');
    try {
      await deleteDoc(doc(db, 'exam_results', resultId));
      setSuperAdminMsg(`Test submission for "${studentName}" deleted successfully.`);
      setTimeout(() => setSuperAdminMsg(''), 5000);
    } catch (err: any) {
      setSuperAdminError('Failed to delete test submission: ' + err.message);
    }
  };

  const handleDeleteAdmin = async (adminUid: string, email: string) => {
    if (isSuperAdminEmail(email)) {
      alert("Delete blocked: Super Admin cannot be deleted!");
      return;
    }
    if (!window.confirm('Delete this administrator profile? This action is permanent.')) return;
    setSuperAdminError('');
    setSuperAdminMsg('');
    try {
      await deleteDoc(doc(db, 'users', adminUid));
      setSuperAdminMsg('Administrator account shredded and deleted.');
      setTimeout(() => setSuperAdminMsg(''), 5500);
    } catch (err: any) {
      setSuperAdminError('Failed to delete administrator: ' + err.message);
    }
  };

  // 💾 SYSTEM BACKUP & RESTORE INTEGRATIONS
  const generateBackupPayloadForExport = async () => {
    const usersPayload = [...students, ...allAdmins];
    const examQuestionsPayload: { examId: string; questions: any[] }[] = [];
    
    for (const e of exams) {
      try {
        const qCol = await getDocs(collection(db, 'exams', e.id, 'questions'));
        const qs: any[] = [];
        qCol.forEach((docSnap) => {
          qs.push({ ...docSnap.data(), id: docSnap.id });
        });
        examQuestionsPayload.push({ examId: e.id, questions: qs });
      } catch (err) {
        console.error(`Failed to fetch sub-questions for exam ${e.id}`, err);
      }
    }

    return {
      version: '1.0',
      timestamp: new Date().toISOString(),
      users: usersPayload,
      students: studentRecords,
      exams,
      exam_questions: examQuestionsPayload,
      questions: poolQuestions,
      exam_results: results,
      attendance,
      chats: adminChats,
      ai_training_qa: aiTrainingQA,
      schools
    };
  };

  const handleBackupLocally = async () => {
    setIsBackingUp(true);
    try {
      const payload = await generateBackupPayloadForExport();
      const filename = `cbt_backup_${new Date().toISOString().slice(0, 10)}_${Date.now()}.json`;
      const jsonStr = JSON.stringify(payload, null, 2);
      const blob = new Blob([jsonStr], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      setSuperAdminMsg('Database backup downloaded successfully to your local machine!');
      setTimeout(() => setSuperAdminMsg(''), 5500);
    } catch (err: any) {
      setSuperAdminError('Failed to generate local backup: ' + err.message);
    } finally {
      setIsBackingUp(false);
    }
  };

  const handleBackupOnline = async () => {
    setIsBackingUp(true);
    try {
      const payload = await generateBackupPayloadForExport();
      const backupId = `backup_${Date.now()}`;
      const backupDoc = {
        id: backupId,
        timestamp: new Date().toISOString(),
        description: backupDescription.trim() || 'Manual Cloud System Snapshot',
        totals: {
          users: payload.users.length,
          students: payload.students.length,
          exams: payload.exams.length,
          questions: payload.questions.length,
          results: payload.exam_results.length,
          attendance: payload.attendance.length,
          ai_qa: payload.ai_training_qa.length,
          schools: payload.schools.length
        },
        payload: JSON.stringify(payload)
      };

      await setDoc(doc(db, 'backups', backupId), backupDoc);
      setBackupDescription('');
      setSuperAdminMsg('Cloud database backup snapshot securely saved online!');
      setTimeout(() => setSuperAdminMsg(''), 5000);
    } catch (err: any) {
      setSuperAdminError('Failed to save online backup: ' + err.message);
    } finally {
      setIsBackingUp(false);
    }
  };

  const handleRestoreCanonicalDatabase = async () => {
    setIsRestoring(true);
    setRestoreProgress(['Connecting to non-destructive platform restoration service...']);
    setRestoreError('');
    setRestoreMsg('');
    try {
      let token = '';
      try {
        if (auth.currentUser) {
          token = await auth.currentUser.getIdToken();
        }
      } catch {
        // Fallback to PIN session token if Firebase token unavailable
      }
      if (!token && typeof window !== 'undefined') {
        token = localStorage.getItem('cbt_pin_session_token') || '';
      }

      const callRestore = async (payload: Record<string, any>) => {
        const res = await fetch('/api/admin/restore-database', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            ...(token ? { Authorization: `Bearer ${token}` } : {})
          },
          body: JSON.stringify(payload)
        });
        const rawText = await res.text().catch(() => '');
        let data: any = {};
        if (rawText.trim()) {
          try {
            data = JSON.parse(rawText);
          } catch {
            data = {};
          }
        }
        if (!res.ok || !data?.success) {
          if (res.status === 405) {
            throw new Error('Restoration failed (405): API backend unavailable on static host; ensure Cloudflare Pages Functions or Worker/Express server is active.');
          }
          throw new Error(data?.error || `Restoration failed (${res.status})`);
        }
        return data;
      };

      const listData = await callRestore({ listOnly: true });
      const backupCheckpointId = listData?.backupCheckpointId || null;
      if (backupCheckpointId) {
        setRestoreProgress((prev) => [
          ...prev.slice(-4),
          `Safety backup checkpoint created: ${backupCheckpointId} (${listData?.preRestoreTotalRecords ?? 0} existing records snapshotted)`
        ]);
      }

      let restoredTotal = Number(listData?.totalRestored || 0);
      let skippedDuplicates = Number(listData?.skippedDuplicates || 0);
      let failedCount = Number(listData?.failedCount || 0);
      const chunkErrors: string[] = [];
      let finalData = listData;

      if (Array.isArray(listData?.collections) && listData.collections.length > 0) {
        const cols: string[] = listData.collections;
        const chunkSize = 1;
        for (let i = 0; i < cols.length; i += chunkSize) {
          const slice = cols.slice(i, i + chunkSize);
          setRestoreProgress((prev) => [
            ...prev.slice(-4),
            `Restoring collections (${Math.min(i + slice.length, cols.length)}/${cols.length}): ${slice.join(', ')}...`
          ]);
          const chunkRes = await callRestore({ collections: slice });
          restoredTotal += Number(chunkRes?.totalRestored || 0);
          skippedDuplicates += Number(chunkRes?.skippedDuplicates || 0);
          failedCount += Number(chunkRes?.failedCount || 0);
          if (Array.isArray(chunkRes?.errors)) {
            for (const e of chunkRes.errors) {
              if (chunkErrors.length < 25) chunkErrors.push(String(e));
            }
          }
        }
        setRestoreProgress((prev) => [...prev.slice(-4), 'Reconciling canonical user, staff & student accounts...']);
        finalData = await callRestore({
          syncAccounts: true,
          clientMetrics: {
            backupCheckpointId,
            recoveredCount: restoredTotal,
            skippedDuplicates,
            failedCount,
            errors: chunkErrors
          }
        });
        restoredTotal += Number(finalData?.totalRestored || 0);
      }

      if (finalData?.recoveryReport) {
        setRecoveryReport((prev: any) => ({
          ...(prev || {}),
          ...finalData.recoveryReport
        }));
      }

      const counts = finalData.tableCounts || {};
      setRestoreProgress([
        `Restoration complete (${restoredTotal} missing records added; ${skippedDuplicates} existing duplicates preserved; checkpoint ${backupCheckpointId || 'recorded'}).`,
        `Exams: ${counts.exams ?? 0} | Questions: ${counts.questions ?? 0} | Students: ${counts.students ?? 0} | Certificates: ${counts.certificates ?? 0} | Schools: ${counts.schools ?? 0} | Staff: ${counts.staff ?? 0} | Results: ${counts.exam_results ?? 0}`
      ]);
      setRestoreMsg(
        `Database verified & restored (${restoredTotal} missing records added, ${skippedDuplicates} duplicates preserved). Active totals: ${counts.exams ?? 0} Exams, ${counts.questions ?? 0} Questions, ${counts.students ?? 0} Students, ${counts.certificates ?? 0} Certificates.`
      );
      backendHealthOkRef.current = true;
      setBackendHealthOk(true);
      syncErrorsRef.current.clear();
      setDbSyncWarning('');
      refreshAllSnapshotListeners();
      fetchRecoveryReport();
      setSuperAdminMsg(`Platform data restoration finished (${restoredTotal} missing records restored).`);
      setTimeout(() => setSuperAdminMsg(''), 6000);
    } catch (err: any) {
      const msg = err?.message || 'Failed to restore database records.';
      setRestoreError(msg);
      setRestoreProgress(prev => [...prev, `Error: ${msg}`]);
    } finally {
      setIsRestoring(false);
    }
  };

  const handleDeleteBackup = async (id: string) => {
    if (!window.confirm("Are you absolutely sure you want to delete this cloud backup permanently? This action cannot be undone.")) return;
    try {
      await deleteDoc(doc(db, 'backups', id));
      setSuperAdminMsg('Cloud backup deleted successfully.');
      setTimeout(() => setSuperAdminMsg(''), 5050);
    } catch (err: any) {
      setSuperAdminError('Failed to delete backup: ' + err.message);
    }
  };

  const restoreBackupPayload = async (payload: any) => {
    setIsRestoring(true);
    setRestoreProgress([]);
    setRestoreError('');
    setRestoreMsg('');

    const logInfo = (text: string) => {
      setRestoreProgress(prev => [...prev, text]);
    };

    try {
      logInfo('Initializing system restoration engine...');

      // 1. Schools
      if (Array.isArray(payload.schools) && payload.schools.length > 0) {
        logInfo(`Restoring Schools (${payload.schools.length} records)...`);
        for (const item of payload.schools) {
          if (!item.id) continue;
          const { id, ...data } = item;
          await setDoc(doc(db, 'schools', id), data);
        }
      }

      // 2. Users
      if (Array.isArray(payload.users) && payload.users.length > 0) {
        logInfo(`Restoring User Credentials Folder (${payload.users.length} records)...`);
        for (const item of payload.users) {
          const uid = item.uid || item.id;
          if (!uid) continue;
          const { uid: _u, id: _i, ...data } = item;
          await setDoc(doc(db, 'users', uid), data);
        }
      }

      // 3. Students Profiles
      if (Array.isArray(payload.students) && payload.students.length > 0) {
        logInfo(`Restoring Student Bio Profiles (${payload.students.length} records)...`);
        for (const item of payload.students) {
          const id = item.id;
          if (!id) continue;
          const { id: _, ...data } = item;
          await setDoc(doc(db, 'students', id), data);
        }
      }

      // 4. Exams
      if (Array.isArray(payload.exams) && payload.exams.length > 0) {
        logInfo(`Restoring Exams (${payload.exams.length} records)...`);
        for (const item of payload.exams) {
          const id = item.id;
          if (!id) continue;
          const { id: _, ...data } = item;
          await setDoc(doc(db, 'exams', id), data);
        }
      }

      // 5. Exam Questions (Subcollections)
      if (Array.isArray(payload.exam_questions) && payload.exam_questions.length > 0) {
        logInfo(`Restoring Exam-Specific questions...`);
        for (const group of payload.exam_questions) {
          const examId = group.examId;
          const qs = group.questions;
          if (!examId || !Array.isArray(qs)) continue;
          logInfo(` -> Restoring ${qs.length} questions for Exam ${examId}`);
          for (const q of qs) {
            if (!q.id) continue;
            const { id: _, ...qData } = q;
            await setDoc(doc(db, 'exams', examId, 'questions', q.id), qData);
          }
        }
      }

      // 6. Questions Pool
      if (Array.isArray(payload.questions) && payload.questions.length > 0) {
        logInfo(`Restoring Questions Pool (${payload.questions.length} records)...`);
        for (const item of payload.questions) {
          const id = item.id;
          if (!id) continue;
          const { id: _, ...data } = item;
          await setDoc(doc(db, 'questions', id), data);
        }
      }

      // 7. Exam Results
      if (Array.isArray(payload.exam_results) && payload.exam_results.length > 0) {
        logInfo(`Restoring Exam Results/Grades (${payload.exam_results.length} records)...`);
        for (const item of payload.exam_results) {
          const id = item.id;
          if (!id) continue;
          const { id: _, ...data } = item;
          await setDoc(doc(db, 'exam_results', id), data);
        }
      }

      // 8. Attendance
      if (Array.isArray(payload.attendance) && payload.attendance.length > 0) {
        logInfo(`Restoring Attendance Records (${payload.attendance.length} records)...`);
        for (const item of payload.attendance) {
          const id = item.id;
          if (!id) continue;
          const { id: _, ...data } = item;
          await setDoc(doc(db, 'attendance', id), data);
        }
      }

      // 9. Chats
      if (Array.isArray(payload.chats) && payload.chats.length > 0) {
        logInfo(`Restoring Chat Feeds (${payload.chats.length} records)...`);
        for (const item of payload.chats) {
          const id = item.id;
          if (!id) continue;
          const { id: _, ...data } = item;
          await setDoc(doc(db, 'chats', id), data);
        }
      }

      // 10. AI Training Q&A
      if (Array.isArray(payload.ai_training_qa) && payload.ai_training_qa.length > 0) {
        logInfo(`Restoring AI Training Knowledge Dataset (${payload.ai_training_qa.length} records)...`);
        for (const item of payload.ai_training_qa) {
          const id = item.id;
          if (!id) continue;
          const { id: _, ...data } = item;
          await setDoc(doc(db, 'ai_training_qa', id), data);
        }
      }

      logInfo('⚡ Completing restoration indexing...');
      logInfo('✅ DATABASE RESTORATION SUCCESSFULLY COMPLETED!');
      setRestoreMsg('System state successfully recovered.');
      setSuperAdminMsg('System restoration complete!');
      setTimeout(() => setSuperAdminMsg(''), 5000);
    } catch (err: any) {
      console.error(err);
      logInfo(`❌ Error encountered: ${err.message}`);
      setRestoreError('Restoration failed: ' + err.message);
    } finally {
      setIsRestoring(false);
    }
  };

  // Handle adding a student to database
  const handleAddStudent = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormMsg('');
    if (!newStudName || !newStudEmail || !newStudReg) {
      setFormMsg('Check required student fields');
      return;
    }

    try {
      // Use clean deterministic email hash or random uuid as id
      const cleanUid = 'student_' + Math.random().toString(36).substring(2, 9);
      await setDoc(doc(db, 'users', cleanUid), {
        uid: cleanUid,
        name: newStudName,
        email: newStudEmail,
        regNumber: newStudReg,
        department: newStudDept || 'General',
        role: 'student',
        joinedAt: new Date().toISOString()
      });

      setNewStudName('');
      setNewStudEmail('');
      setNewStudReg('');
      setNewStudDept('');
      setShowAddStudent(false);
      setFormMsg('Student successfully registered!');
    } catch (err: any) {
      setFormMsg('Insertion failed: ' + err.message);
    }
  };

  // Delete matching student
  const handleDeleteStudent = async (studentId: string) => {
    if (!window.confirm('Delete student record? This cannot be undone.')) return;
    try {
      const targetUser = students.find(u => u.uid === studentId) as any;
      const targetRec = studentRecords.find(s => s.id === studentId || (targetUser?.email && s.email?.toLowerCase().trim() === targetUser.email.toLowerCase().trim()));
      await deleteDoc(doc(db, 'users', studentId));
      await deleteDoc(doc(db, 'students', studentId)).catch(() => {});
      await cleanupR2Keys([
        targetUser?.passportPhotoMetadata?.objectKey,
        targetUser?.signatureMetadata?.objectKey,
        targetUser?.passportPhoto,
        targetUser?.signature,
        targetRec?.passportPhotoMetadata?.objectKey,
        targetRec?.signatureMetadata?.objectKey,
        targetRec?.passportPhoto,
        targetRec?.signature
      ]);
    } catch (err: any) {
      alert('Error: ' + err.message);
    }
  };

  const [revealedPins, setRevealedPins] = useState<Record<string, string>>({});

  const handleViewPin = async (studentUid: string, studentName: string, studentReg: string) => {
    if (!hasAdminPermission(adminUser, activeAdminDetail)) {
      alert("Unauthorized Access. Only authorized administrators can view PINs.");
      return;
    }

    if (revealedPins[studentUid]) {
      setRevealedPins(prev => {
        const next = { ...prev };
        delete next[studentUid];
        return next;
      });
      return;
    }

    try {
      const targetUser = students.find(s => s.uid === studentUid) || studentRecords.find(r => r.id === studentUid);
      if (!targetUser) {
        alert("Student record not found.");
        return;
      }

      const pin = targetUser.pin || (targetUser as any).pin || 'N/A';
      setRevealedPins(prev => ({ ...prev, [studentUid]: pin }));

      addDoc(collection(db, 'pin_audit_logs'), {
        action: 'view_pin',
        adminId: adminUser.uid,
        adminEmail: adminUser.email,
        studentId: studentUid,
        studentName: studentName,
        studentReg: studentReg,
        timestamp: new Date().toISOString()
      }).catch(err => console.warn("PIN view audit log failed:", err));
    } catch (err) {
      console.error("Error viewing PIN or writing audit log:", err);
    }
  };

  const handleResetPin = async (studentUid: string, studentName: string, studentReg: string) => {
    if (!hasAdminPermission(adminUser, activeAdminDetail)) {
      alert("Unauthorized Access. Only authorized administrators can reset PINs.");
      return;
    }

    const currentPin = revealedPins[studentUid] || '';
    const customInput = window.prompt(
      `Reset CBT Access PIN for ${studentName}.\n\nEnter your desired custom PIN (or leave blank to auto-generate a random 4-digit PIN):`,
      currentPin
    );

    if (customInput === null) return; // User cancelled prompt

    let newPin = customInput.trim();
    if (!newPin) {
      newPin = Math.floor(1000 + Math.random() * 9000).toString();
    } else if (newPin.length < 4) {
      alert("PIN must be at least 4 digits or characters.");
      return;
    }

    try {
      await setDoc(doc(db, 'users', studentUid), { pin: newPin }, { merge: true });
      await setDoc(doc(db, 'students', studentUid), { pin: newPin }, { merge: true }).catch(() => {});

      setRevealedPins(prev => ({ ...prev, [studentUid]: newPin }));

      addDoc(collection(db, 'pin_audit_logs'), {
        action: 'reset_pin',
        adminId: adminUser.uid,
        adminEmail: adminUser.email,
        studentId: studentUid,
        studentName: studentName,
        studentReg: studentReg,
        newPin: newPin,
        timestamp: new Date().toISOString()
      }).catch(err => console.warn("PIN audit log failed:", err));

      alert(`Successfully updated Access PIN for ${studentName}!\nNew PIN: ${newPin}`);
    } catch (err) {
      console.error("Error resetting PIN:", err);
      alert("An error occurred while resetting the PIN. Please try again.");
    }
  };

  // PIN management handlers
  const handleGenerateRandomPin = () => {
    const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';
    let code = 'PIN-';
    for (let i = 0; i < 6; i++) {
      code += chars.charAt(Math.floor(Math.random() * chars.length));
    }
    setPinCode(code);
  };

  const handleSavePin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSavingPin) return;

    setPinError('');
    setPinSuccess('');

    const finalPinCode = pinCode.trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '');
    if (!finalPinCode || finalPinCode.length < 4) {
      setPinError('Please enter or generate a valid PIN code (at least 4 alphanumeric characters).');
      return;
    }

    const normalizedEmail = assignedToEmail.toLowerCase().trim();
    const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (assignedToType === 'candidate' || assignedToType === 'admin') {
      if (!normalizedEmail || !emailPattern.test(normalizedEmail)) {
        setPinError(`Please provide a valid email address for ${assignedToType} assignment.`);
        return;
      }
    }

    if (assignedToType === 'school' && !pinSchoolId) {
      setPinError('Please select a school for assignment.');
      return;
    }

    const parsedLimit = Math.floor(Number(pinUsageLimit));
    if (!Number.isFinite(parsedLimit) || parsedLimit < 1) {
      setPinError('Usage limit must be at least 1.');
      return;
    }

    let normalizedExpiresAt = '';
    if (pinExpiresAt && pinExpiresAt.trim()) {
      try {
        normalizedExpiresAt = normalizePinExpiryInput(pinExpiresAt);
      } catch (dateErr: any) {
        setPinError(dateErr?.message || 'Please enter a valid expiry date.');
        return;
      }
    }

    setIsSavingPin(true);
    try {
      // Ensure admin authentication token is fresh before writing protected PIN record
      if (auth.currentUser) {
        await auth.currentUser.getIdToken().catch(() => null);
      }

      const pinRef = doc(db, 'accessPins', finalPinCode);
      const nowIso = new Date().toISOString();
      const existingDoc = editingPinId ? accessPins.find(p => p.id === editingPinId) : null;

      const pinPayload = {
        id: finalPinCode,
        pinCode: finalPinCode,
        assignedToType: assignedToType || 'general',
        assignedToId: assignedToType === 'school' ? String(pinSchoolId || '') : '',
        assignedToEmail: (assignedToType === 'candidate' || assignedToType === 'admin') ? normalizedEmail : '',
        schoolId: assignedToType === 'school' ? String(pinSchoolId || '') : '',
        usageLimit: parsedLimit,
        usedCount: existingDoc ? Math.max(0, Number(existingDoc.usedCount) || 0) : 0,
        usedBy: existingDoc && Array.isArray(existingDoc.usedBy) ? existingDoc.usedBy : [],
        expiresAt: normalizedExpiresAt,
        status: pinStatus || 'active',
        notes: String(pinNotes || '').trim(),
        createdBy: String(adminUser?.email || auth.currentUser?.email || 'tonygists@gmail.com').toLowerCase().trim(),
        createdAt: existingDoc?.createdAt || nowIso,
        updatedAt: nowIso
      };

      if (editingPinId && editingPinId !== finalPinCode) {
        await deleteDoc(doc(db, 'accessPins', editingPinId));
      }

      await setDoc(pinRef, pinPayload);

      // Immediately refresh the Access PIN Registry from the backend database
      try {
        const freshSnap = await getDocs(collection(db, 'accessPins'));
        if (!freshSnap._fromError) {
          const freshList: any[] = [];
          freshSnap.forEach((docSnap: any) => {
            freshList.push({ ...docSnap.data(), id: docSnap.id });
          });
          freshList.sort((a, b) => new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime());
          setAccessPins(freshList);
        }
      } catch (refreshErr) {
        console.warn('[ACCESS PIN] Registry immediate refetch warning:', refreshErr);
      }
      refreshAllSnapshotListeners();

      // Notify designated recipient of their newly assigned PIN (preserve saved PIN even if email fails)
      let pinEmailFeedback = '';
      const hasValidRecipientEmail = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail);
      const shouldEmailPin =
        !editingPinId &&
        hasValidRecipientEmail &&
        (assignedToType === 'candidate' || assignedToType === 'admin' || assignedToType === 'general');

      if (shouldEmailPin) {
        const matchedRecipient =
          [...students, ...allAdmins].find(u => u.email?.toLowerCase().trim() === normalizedEmail) ||
          studentRecords.find(r => r.email?.toLowerCase().trim() === normalizedEmail);
        const recipientName =
          (matchedRecipient as any)?.fullName ||
          (matchedRecipient as any)?.name ||
          normalizedEmail.split('@')[0] ||
          'Recipient';

        if ((matchedRecipient as any)?.uid) {
          await addDoc(collection(db, 'notifications'), {
            recipientId: (matchedRecipient as any).uid || '',
            recipientEmail: normalizedEmail,
            title: '🔑 New Examination Access PIN Assigned',
            message: `Dear ${recipientName}, a new secure CBT Access PIN has been generated and assigned to you: ${finalPinCode}. Use this PIN to authenticate on your dashboard.`,
            createdAt: nowIso,
            readBy: []
          }).catch(err => console.error('Database notification creation failed:', err));
        }

        try {
          const pinHeaders = await getAuthHeaders(true);
          const pinMailRes = await fetch('/api/auth/notify-email', {
            method: 'POST',
            headers: pinHeaders,
            body: JSON.stringify({
              email: normalizedEmail,
              name: recipientName,
              type: 'pin_assigned',
              pinCode: finalPinCode,
              usageLimit: pinPayload.usageLimit,
              expiresAt: pinPayload.expiresAt,
              assignedToType,
              idempotencyKey: `pin_${finalPinCode}`
            })
          });
          const pinMailData = await pinMailRes.json().catch(() => null);
          if (pinMailRes.ok && pinMailData?.status === 'success') {
            pinEmailFeedback = ` Email notification sent to ${normalizedEmail}.`;
          } else {
            pinEmailFeedback = ` (Email delivery failed: ${pinMailData?.error || pinMailData?.message || 'Check SMTP configuration'})`;
          }
          fetchEmailLogs();
        } catch (err: any) {
          console.error('SMTP email dispatch failed:', err);
          pinEmailFeedback = ` (Email delivery failed: ${err?.message || 'Network error'})`;
        }
      }

      setPinSuccess(`PIN ${finalPinCode} successfully ${editingPinId ? 'updated' : 'saved & authorized'}!${pinEmailFeedback}`);

      // Reset Form
      setPinCode('');
      setAssignedToType('general');
      setAssignedToEmail('');
      setPinSchoolId('');
      setPinExpiresAt('');
      setPinUsageLimit(1);
      setPinNotes('');
      setPinStatus('active');
      setEditingPinId(null);
    } catch (err: any) {
      const errCode = err?.code ? String(err.code) : '';
      const errMessage = err?.message ? String(err.message) : String(err || 'Unknown database error');
      console.error('[ACCESS PIN SAVE ERROR]', { code: errCode, message: errMessage, pinCode: finalPinCode, error: err });
      setPinError(errCode ? `${errCode}: ${errMessage}` : errMessage);
    } finally {
      setIsSavingPin(false);
    }
  };

  const handleEditPin = (pin: any) => {
    setEditingPinId(pin.id);
    setPinCode(pin.pinCode || pin.id);
    setAssignedToType(pin.assignedToType || 'general');
    setAssignedToEmail(pin.assignedToEmail || '');
    setPinSchoolId(pin.schoolId || '');
    setPinExpiresAt(pin.expiresAt ? pin.expiresAt.split('T')[0] : '');
    setPinUsageLimit(pin.usageLimit || 1);
    setPinNotes(pin.notes || '');
    setPinStatus(pin.status || 'active');
    setPinError('');
    setPinSuccess('');
  };

  const handleDeletePin = async (pinId: string) => {
    if (!window.confirm(`Are you sure you want to delete PIN: ${pinId}?`)) return;
    try {
      await deleteDoc(doc(db, 'accessPins', pinId));
      setPinSuccess('PIN deleted successfully.');
    } catch (err: any) {
      console.error('Delete PIN error:', err);
      setPinError('Failed to delete PIN.');
    }
  };

  const handleTogglePinStatus = async (pin: any) => {
    try {
      const pinRef = doc(db, 'accessPins', pin.id);
      const newStatus = pin.status === 'active' ? 'disabled' : 'active';
      await setDoc(pinRef, { status: newStatus }, { merge: true });
    } catch (err) {
      console.error('Toggle PIN status error:', err);
    }
  };

  // Bulk Operations Handlers
  const handleBulkAssignPins = async () => {
    if (selectedCandidates.length === 0) {
      alert('No candidates selected.');
      return;
    }
    
    try {
      const batchPromises = selectedCandidates.map(async (candidateEmail) => {
        const targetEmail = candidateEmail.toLowerCase().trim();
        // Generate a random unique PIN code
        const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';
        let code = 'PIN-';
        for (let i = 0; i < 6; i++) {
          code += chars.charAt(Math.floor(Math.random() * chars.length));
        }
        
        const pinRef = doc(db, 'accessPins', code);
        await setDoc(pinRef, {
          pinCode: code,
          assignedToType: 'candidate',
          assignedToId: '',
          assignedToEmail: targetEmail,
          schoolId: '',
          createdBy: adminUser.email,
          createdAt: new Date().toISOString(),
          expiresAt: bulkPinExpiresAt ? normalizePinExpiryInput(bulkPinExpiresAt) : '',
          status: 'active',
          usageLimit: Number(bulkPinUsageLimit) || 1,
          usedCount: 0,
          usedBy: [],
          notes: 'Bulk assigned to candidate'
        });

        const matchedRecipient =
          [...students, ...allAdmins].find(u => u.email?.toLowerCase().trim() === targetEmail) ||
          studentRecords.find(r => r.email?.toLowerCase().trim() === targetEmail);
        const recipientName =
          (matchedRecipient as any)?.fullName ||
          (matchedRecipient as any)?.name ||
          targetEmail.split('@')[0] ||
          'Candidate';

        if ((matchedRecipient as any)?.uid) {
          await addDoc(collection(db, 'notifications'), {
            recipientId: (matchedRecipient as any).uid,
            recipientEmail: targetEmail,
            title: '🔑 New Examination Access PIN Assigned',
            message: `Dear ${recipientName}, a new secure CBT Access PIN has been generated and assigned to you: ${code}. Use this PIN to authenticate on your dashboard.`,
            createdAt: new Date().toISOString(),
            readBy: []
          }).catch(err => console.error("Database notification creation failed:", err));
        }

        const pinHeaders = await getAuthHeaders(true);
        const pinExpiry = bulkPinExpiresAt ? normalizePinExpiryInput(bulkPinExpiresAt) : '';
        const bulkLimit = Number(bulkPinUsageLimit) || 1;
        await fetch('/api/auth/notify-email', {
          method: 'POST',
          headers: pinHeaders,
          body: JSON.stringify({
            email: targetEmail,
            name: recipientName,
            type: 'pin_assigned',
            pinCode: code,
            usageLimit: bulkLimit,
            expiresAt: pinExpiry,
            assignedToType: 'candidate',
            idempotencyKey: `pin_${code}`
          })
        }).catch(err => console.error("SMTP email dispatch failed:", err));
      });

      await Promise.all(batchPromises);
      fetchEmailLogs();
      alert(`Successfully generated and assigned individual PINs to ${selectedCandidates.length} candidate(s) and dispatched PIN emails.`);
      setSelectedCandidates([]);
      setShowBulkAssignModal(false);
    } catch (err: any) {
      console.error('Bulk Assign Error:', err);
      alert('Bulk Pin assignment failed: ' + err.message);
    }
  };

  // Quick Assign to Single Candidate
  const handleQuickAssignPin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!quickAssignCandidate) return;

    const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';
    let code = 'PIN-';
    for (let i = 0; i < 6; i++) {
      code += chars.charAt(Math.floor(Math.random() * chars.length));
    }

    try {
      const targetEmail = quickAssignCandidate.email.toLowerCase().trim();
      const normalizedQuickExpiry = pinExpiresAt ? normalizePinExpiryInput(pinExpiresAt) : '';
      const quickLimit = Number(pinUsageLimit) || 1;
      const pinRef = doc(db, 'accessPins', code);
      await setDoc(pinRef, {
        pinCode: code,
        assignedToType: 'candidate',
        assignedToId: '',
        assignedToEmail: targetEmail,
        schoolId: '',
        createdBy: adminUser.email,
        createdAt: new Date().toISOString(),
        expiresAt: normalizedQuickExpiry,
        status: 'active',
        usageLimit: quickLimit,
        usedCount: 0,
        usedBy: [],
        notes: `Quick assigned to ${quickAssignCandidate.name}`
      });

      const matchedRecipient =
        [...students, ...allAdmins].find(u => u.email?.toLowerCase().trim() === targetEmail) ||
        studentRecords.find(r => r.email?.toLowerCase().trim() === targetEmail);
      const recipientName =
        (matchedRecipient as any)?.fullName ||
        (matchedRecipient as any)?.name ||
        quickAssignCandidate.name ||
        targetEmail.split('@')[0];

      if ((matchedRecipient as any)?.uid) {
        await addDoc(collection(db, 'notifications'), {
          recipientId: (matchedRecipient as any).uid,
          recipientEmail: targetEmail,
          title: '🔑 New Examination Access PIN Assigned',
          message: `Dear ${recipientName}, a new secure CBT Access PIN has been generated and assigned to you: ${code}. Use this PIN to authenticate on your dashboard.`,
          createdAt: new Date().toISOString(),
          readBy: []
        }).catch(err => console.error("Database notification creation failed:", err));
      }

      let quickMailNote = '';
      try {
        const pinHeaders = await getAuthHeaders(true);
        const pinMailRes = await fetch('/api/auth/notify-email', {
          method: 'POST',
          headers: pinHeaders,
          body: JSON.stringify({
            email: targetEmail,
            name: recipientName,
            type: 'pin_assigned',
            pinCode: code,
            usageLimit: quickLimit,
            expiresAt: normalizedQuickExpiry,
            assignedToType: 'candidate',
            idempotencyKey: `pin_${code}`
          })
        });
        const pinMailData = await pinMailRes.json().catch(() => null);
        quickMailNote = pinMailRes.ok && pinMailData?.status === 'success'
          ? `\nEmail notification delivered to ${targetEmail}.`
          : `\nEmail delivery warning: ${pinMailData?.error || pinMailData?.message || 'Check SMTP configuration'}`;
        fetchEmailLogs();
      } catch (err: any) {
        console.error("SMTP email dispatch failed:", err);
        quickMailNote = `\nEmail delivery warning: ${err?.message || 'Network error'}`;
      }

      alert(`Access PIN ${code} successfully assigned to ${quickAssignCandidate.name}!${quickMailNote}`);
      setQuickAssignCandidate(null);
      setPinExpiresAt('');
      setPinUsageLimit(1);
    } catch (err: any) {
      console.error('Quick Assign Error:', err);
      alert('Failed to assign quick PIN: ' + err.message);
    }
  };

  // Save Candidate Profile Edit
  const handleSaveCandidateEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingCandidate) return;

    try {
      const userRef = doc(db, 'users', editingCandidate.uid);
      await setDoc(userRef, {
        name: editingCandidate.name,
        regNumber: editingCandidate.regNumber || '',
        department: editingCandidate.department || '',
        schoolId: editingCandidate.schoolId || '',
        schoolName: editingCandidate.schoolName || '',
        approvalStatus: editingCandidate.approvalStatus || 'approved'
      }, { merge: true });

      alert('Candidate profile updated successfully!');
      setEditingCandidate(null);
    } catch (err: any) {
      console.error('Candidate Edit Error:', err);
      alert('Failed to update candidate: ' + err.message);
    }
  };

  // Create new Exam
  const handleAddExam = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!examTitle.trim()) return;

    try {
      const examId = 'exam_' + Math.random().toString(36).substring(2, 9);
      const assignedEmails = students
        .filter(s => examTargetStudentUids.includes(s.uid))
        .map(s => s.email.toLowerCase().trim());

      const resolvedSchoolIds = examTargetSchoolIds.flatMap(id => {
        const sch = schools.find(s => s.id === id || s.name === id);
        return sch ? [sch.id, sch.name] : [id];
      });

      const targetAudience: ExamTargetAudience = {
        type: examTargetAudienceType,
        schoolIds: examTargetAudienceType === 'schools' ? Array.from(new Set(resolvedSchoolIds)) : [],
        studentIds: examTargetAudienceType === 'students' ? examTargetStudentUids : [],
        staffIds: examTargetAudienceType === 'staff' ? examTargetStaffIds : []
      };

      const newExam: Exam = {
        id: examId,
        title: examTitle,
        description: examDesc,
        durationMinutes: Number(examDuration),
        passingScore: Number(examPassScore),
        creatorId: adminUser.uid,
        createdAt: new Date().toISOString(),
        isActive: true,
        targetAudience: targetAudience,
        assignedStudentUids: examTargetAudienceType === 'students' ? examTargetStudentUids : [],
        assignedEmails: examTargetAudienceType === 'students' ? assignedEmails : [],
        resultDisplayMode: resultDisplayMode,
        resultReleaseTime: resultDisplayMode === 'scheduled' ? resultReleaseTime : '',
        startTime: examStartTime || '',
        endTime: examEndTime || '',
        isFullScreen: examFullScreen,
        isCameraEnabled: examCamera,
        isLocationEnabled: examLocation,
        isMicrophoneEnabled: examMicrophone,
        isProctored: examProctored,
        proctoringConfig: {
          identityVerification: examIdVerification,
          webcamMonitoring: examWebcamMon,
          microphoneMonitoring: examMicMon,
          screenRecording: examScreenRec,
          browserLockdown: examBrowserLock,
          aiInvigilators: examAiInvig,
          sessionRecordings: examSessionRec
        },
        barcodeRequirement: examBarcodeReq
      };

      await setDoc(doc(db, 'exams', examId), newExam);
      setExamTitle('');
      setExamDesc('');
      setExamStartTime('');
      setExamEndTime('');
      setExamTargetAudienceType('all');
      setExamTargetSchoolIds([]);
      setExamTargetStudentUids([]);
      setResultDisplayMode('immediate');
      setResultReleaseTime('');
      setExamBarcodeReq('none');
      // Reset security states
      setExamFullScreen(false);
      setExamCamera(false);
      setExamLocation(false);
      setExamMicrophone(false);
      setExamProctored(false);
      setExamIdVerification(false);
      setExamWebcamMon(false);
      setExamMicMon(false);
      setExamScreenRec(false);
      setExamBrowserLock(false);
      setExamAiInvig(false);
      setExamSessionRec(false);
      
      setShowAddExam(false);
      setSelectedExamId(examId); // Open builder for questions
    } catch (err: any) {
      alert('Error: ' + err.message);
    }
  };

  // Update existing exam
  const handleUpdateExam = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingExamId) return;

    try {
      const assignedEmails = students
        .filter(s => editExamTargetStudentUids.includes(s.uid))
        .map(s => s.email.toLowerCase().trim());

      const editResolvedSchoolIds = editExamTargetSchoolIds.flatMap(id => {
        const sch = schools.find(s => s.id === id || s.name === id);
        return sch ? [sch.id, sch.name] : [id];
      });

      const targetAudience: ExamTargetAudience = {
        type: editExamTargetAudienceType,
        schoolIds: editExamTargetAudienceType === 'schools' ? Array.from(new Set(editResolvedSchoolIds)) : [],
        studentIds: editExamTargetAudienceType === 'students' ? editExamTargetStudentUids : [],
        staffIds: editExamTargetAudienceType === 'staff' ? editExamTargetStaffIds : []
      };

      await setDoc(doc(db, 'exams', editingExamId), {
        title: editExamTitle,
        description: editExamDesc,
        durationMinutes: Number(editExamDuration),
        passingScore: Number(editExamPassScore),
        targetAudience: targetAudience,
        assignedStudentUids: editExamTargetAudienceType === 'students' ? editExamTargetStudentUids : [],
        assignedEmails: editExamTargetAudienceType === 'students' ? assignedEmails : [],
        resultDisplayMode: editResultDisplayMode,
        resultReleaseTime: editResultDisplayMode === 'scheduled' ? editResultReleaseTime : '',
        startTime: editExamStartTime || '',
        endTime: editExamEndTime || '',
        isFullScreen: editExamFullScreen,
        isCameraEnabled: editExamCamera,
        isLocationEnabled: editExamLocation,
        isMicrophoneEnabled: editExamMicrophone,
        isProctored: editExamProctored,
        proctoringConfig: {
          identityVerification: editExamIdVerification,
          webcamMonitoring: editExamWebcamMon,
          microphoneMonitoring: editExamMicMon,
          screenRecording: editExamScreenRec,
          browserLockdown: editExamBrowserLock,
          aiInvigilators: editExamAiInvig,
          sessionRecordings: editExamSessionRec
        },
        barcodeRequirement: editExamBarcodeReq
      }, { merge: true });

      setEditingExamId(null);
      setEditExamTitle('');
      setEditExamDesc('');
      setEditExamStartTime('');
      setEditExamEndTime('');
      setEditExamTargetStudentUids([]);
      setEditResultDisplayMode('immediate');
      setEditResultReleaseTime('');
      setEditExamBarcodeReq('none');
      // Reset security edit states
      setEditExamFullScreen(false);
      setEditExamCamera(false);
      setEditExamLocation(false);
      setEditExamMicrophone(false);
      setEditExamProctored(false);
      setEditExamIdVerification(false);
      setEditExamWebcamMon(false);
      setEditExamMicMon(false);
      setEditExamScreenRec(false);
      setEditExamBrowserLock(false);
      setEditExamAiInvig(false);
      setEditExamSessionRec(false);
    } catch (err: any) {
      alert('Error updating Exam: ' + err.message);
    }
  };

  // Set active/inactive toggles for test
  const toggleExamActive = async (exam: Exam) => {
    try {
      await setDoc(doc(db, 'exams', exam.id), {
        ...exam,
        isActive: !exam.isActive
      });
    } catch (err: any) {
      alert('Error updating Exam state');
    }
  };

  // Remove Exam completely
  const handleDeleteExam = async (examId: string) => {
    if (!window.confirm('Erase exam and associated questions?')) return;
    try {
      await deleteDoc(doc(db, 'exams', examId));
      if (selectedExamId === examId) {
        setSelectedExamId(null);
      }
    } catch (err: any) {
      alert('Deletion failed');
    }
  };

  // Add objective or theory question to active selected exam
  const handleAddQuestion = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedExamId) return;

    if (qType === 'objective') {
      if (!qText || !qOptA || !qOptB || !qOptC || !qOptD) {
        alert('All objective options are required');
        return;
      }
    } else {
      if (!qText || !qCorrectAnswerText) {
        alert('Theory question description and correct keywords model are required');
        return;
      }
    }

    try {
      const qColId = 'q_' + Math.random().toString(36).substring(2, 9);
      const questionData: Question = {
        id: qColId,
        text: qText,
        type: qType,
        points: Number(qPoints),
        readingTime: Number(qReadingTime),
        publishImmediately: qPublishImmediately,
        publishAt: qPublishImmediately ? '' : qPublishAt
      };

      if (qType === 'objective') {
        questionData.options = [qOptA, qOptB, qOptC, qOptD];
        questionData.correctOption = qCorrect;
      } else {
        questionData.correctAnswerText = qCorrectAnswerText;
      }

      if (qExplanation) {
        questionData.explanation = qExplanation;
      }

      await setDoc(doc(db, 'exams', selectedExamId, 'questions', qColId), questionData);
      
      // Reset forms
      setQText('');
      setQOptA('');
      setQOptB('');
      setQOptC('');
      setQOptD('');
      setQCorrect('A');
      setQExplanation('');
      setQPoints(1);
      setQReadingTime(60);
      setQCorrectAnswerText('');
      setQPublishImmediately(true);
      setQPublishAt('');
      setShowAddQuestion(false);
    } catch (err: any) {
      alert('Question addition failed: ' + err.message);
    }
  };

  // Save inline question reading time
  const handleSaveQuestionReadingTime = async (questionId: string) => {
    if (!selectedExamId) return;
    try {
      const qRef = doc(db, 'exams', selectedExamId, 'questions', questionId);
      await setDoc(qRef, {
        readingTime: Number(editReadingTimeSeconds)
      }, { merge: true });
      setEditingReadingTimeQuestionId(null);
    } catch (err: any) {
      alert('Error updating reading time: ' + err.message);
    }
  };

  // Delete target question
  const handleDeleteQuestion = async (questionId: string) => {
    if (!selectedExamId || !window.confirm('Delete this question?')) return;
    try {
      await deleteDoc(doc(db, 'exams', selectedExamId, 'questions', questionId));
    } catch (err: any) {
      alert('Deletion failed');
    }
  };

  // Bulk delete selected questions
  const handleBulkDeleteQuestions = async () => {
    if (!selectedExamId || selectedQuestionIds.length === 0) return;
    if (!window.confirm(`Are you absolutely sure you want to delete the ${selectedQuestionIds.length} selected question(s)?`)) return;

    try {
      const deletePromises = selectedQuestionIds.map(qId => 
        deleteDoc(doc(db, 'exams', selectedExamId, 'questions', qId))
      );
      await Promise.all(deletePromises);
      setSelectedQuestionIds([]);
      alert(`Successfully deleted ${deletePromises.length} question(s) from the exam.`);
    } catch (err: any) {
      alert('Error during bulk deletion: ' + err.message);
    }
  };

  // Excel Import Handler using XLSX
  const handleExcelUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    
    setExcelFileName(file.name);
    setImportProgress('Reading spreadsheet...');
    
    const reader = new FileReader();
    reader.onload = (evt) => {
      try {
        const bstr = evt.target?.result;
        if (!bstr) throw new Error('Could not read file data contents');
        const workbook = XLSX.read(bstr, { type: 'binary' });
        const firstSheetName = workbook.SheetNames[0];
        const worksheet = workbook.Sheets[firstSheetName];
        const jsonData = XLSX.utils.sheet_to_json(worksheet) as any[];
        
        const parsed: Question[] = jsonData.map((row: any, index) => {
          const keys = Object.keys(row);
          
          const textKey = keys.find(k => k.toLowerCase().includes('question') || k.toLowerCase() === 'text');
          const optAKey = keys.find(k => k.match(/^(opt.*a|a)$/i) || k.toLowerCase() === 'option a');
          const optBKey = keys.find(k => k.match(/^(opt.*b|b)$/i) || k.toLowerCase() === 'option b');
          const optCKey = keys.find(k => k.match(/^(opt.*c|c)$/i) || k.toLowerCase() === 'option c');
          const optDKey = keys.find(k => k.match(/^(opt.*d|d)$/i) || k.toLowerCase() === 'option d');
          const answerKey = keys.find(k => k.toLowerCase().includes('answer') || k.toLowerCase().includes('correct'));
          const pointsKey = keys.find(k => k.toLowerCase().includes('point') || k.toLowerCase().includes('weight'));

          const qText = textKey ? String(row[textKey]).trim() : '';
          const a = optAKey ? String(row[optAKey]).trim() : '';
          const b = optBKey ? String(row[optBKey]).trim() : '';
          const c = optCKey ? String(row[optCKey]).trim() : '';
          const d = optDKey ? String(row[optDKey]).trim() : '';
          
          let rawAns = answerKey ? String(row[answerKey]).trim() : 'A';
          let resolvedAns: 'A' | 'B' | 'C' | 'D' = 'A';
          if (rawAns.match(/^[a-dA-D]$/i)) {
            resolvedAns = rawAns.toUpperCase() as any;
          } else if (rawAns.toLowerCase() === a.toLowerCase()) {
            resolvedAns = 'A';
          } else if (rawAns.toLowerCase() === b.toLowerCase()) {
            resolvedAns = 'B';
          } else if (rawAns.toLowerCase() === c.toLowerCase()) {
            resolvedAns = 'C';
          } else if (rawAns.toLowerCase() === d.toLowerCase()) {
            resolvedAns = 'D';
          } else {
            const match = rawAns.trim().match(/^([A-D])/i);
            if (match) {
              resolvedAns = match[1].toUpperCase() as any;
            }
          }

          const pointsVal = pointsKey ? Number(row[pointsKey]) : 1;

          return {
            id: 'q_excel_' + Math.random().toString(36).substring(2, 9),
            text: qText,
            type: 'objective',
            options: [a || 'Option A', b || 'Option B', c || 'Option C', d || 'Option D'],
            correctOption: resolvedAns,
            points: isNaN(pointsVal) || pointsVal <= 0 ? 1 : pointsVal
          } as Question;
        }).filter(q => q.text && q.options && q.options[0]);

        if (parsed.length === 0) {
          setImportProgress('Could not identify any valid questions in this sheet. Please make sure columns are named e.g., "Question", "Option A", "Option B", "Option C", "Option D", "Correct Option"');
        } else {
          setPreviewQuestions(parsed);
          setImportProgress(`Successfully parsed ${parsed.length} objective questions. Check the preview below and click 'Save to Exam'!`);
        }
      } catch (err: any) {
        setImportProgress('Error parsing file: ' + err.message);
      }
    };
    reader.onerror = () => setImportProgress('Failed to read file.');
    reader.readAsBinaryString(file);
  };

  // Word Copy-Paste / Text File parser
  const handleWordTextParse = () => {
    if (!rawTextToParse.trim()) {
      alert('Please paste some text questions or drag in a text file first');
      return;
    }
    
    setImportProgress('Parsing text questions...');
    const lines = rawTextToParse.split('\n');
    const parsed: Question[] = [];
    
    let currentQText = '';
    let optionsMap: Record<string, string> = {};
    let currentAns: 'A' | 'B' | 'C' | 'D' = 'A';
    let points = 1;
    
    const flushQuestion = () => {
      if (currentQText.trim()) {
        const optA = optionsMap['A'] || '';
        const optB = optionsMap['B'] || '';
        const optC = optionsMap['C'] || '';
        const optD = optionsMap['D'] || '';
        
        parsed.push({
          id: 'q_word_' + Math.random().toString(36).substring(2, 9),
          text: currentQText.trim(),
          type: 'objective',
          options: [optA || 'Option A', optB || 'Option B', optC || 'Option C', optD || 'Option D'],
          correctOption: currentAns,
          points: points
        });
      }
      currentQText = '';
      optionsMap = {};
      currentAns = 'A';
    };

    for (let idx = 0; idx < lines.length; idx++) {
      const line = lines[idx].trim();
      if (!line) continue;
      
      const ansMatch = line.match(/^(?:ans(?:wer)?|correct(?:\s+choice)?|key)\s*[:=]\s*([a-d])/i) || line.match(/^(?:correct\s+option)\s*[:=]\s*([a-d])/i) || line.match(/^(?:ans|answer)\s+is\s+([a-d])/i);
      const isAnsLine = ansMatch || line.toUpperCase().startsWith('ANSWER:') || line.toUpperCase().startsWith('ANS:');

      if (ansMatch) {
         currentAns = ansMatch[1].toUpperCase() as any;
         continue;
      } else if (isAnsLine) {
         const segment = line.split(':');
         if (segment.length > 1) {
           const potentialLetter = segment[1].trim().substring(0, 1).toUpperCase();
           if (['A', 'B', 'C', 'D'].includes(potentialLetter)) {
             currentAns = potentialLetter as any;
             continue;
           }
         }
      }
      
      const optMatch = line.match(/^\s*\(?([A-D])[\.\)\:\-]\s+(.*)$/i) || line.match(/^\s*([A-D])\s*[:]\s*(.*)$/i);
      if (optMatch) {
         const letter = optMatch[1].toUpperCase();
         const text = optMatch[2].trim();
         optionsMap[letter] = text;
         continue;
      }
      
      const qMatch = line.match(/^(?:\d+[\.\)\s\-]+|question\s+\d+[\s\:\.\-]+)\s*(.*)$/i);
      if (qMatch) {
        flushQuestion();
        currentQText = qMatch[1].trim();
      } else {
        if (!currentQText) {
          currentQText = line;
        } else if (Object.keys(optionsMap).length === 0) {
          currentQText += ' ' + line;
        }
      }
    }
    flushQuestion();

    const filtered = parsed.filter(q => q.text && q.options && (q.options[0] || q.options[1]));
    if (filtered.length === 0) {
      setImportProgress('Could not identify suitable question formats. Example format:\n1. What is CBT?\nA. Computer Based Test\nB. Computer Basic Technology\nC. Carbon Based Therapy\nD. None\nAnswer: A');
    } else {
      setPreviewQuestions(filtered);
      setImportProgress(`Successfully processed ${filtered.length} questions from MS Word clipboard text. Review them below and click 'Save to Exam'!`);
    }
  };

  // Bulk commit previewQuestions to selectedExamId
  const handleSaveBulkQuestions = async () => {
    if (!selectedExamId) return;
    if (previewQuestions.length === 0) {
      alert('No parsed questions to import.');
      return;
    }

    setImportProgress('Saving to database...');
    try {
      for (const q of previewQuestions) {
        await setDoc(doc(db, 'exams', selectedExamId, 'questions', q.id), q);
      }
      setImportProgress(`Success! Loaded ${previewQuestions.length} objective questions successfully!`);
      setPreviewQuestions([]);
      setExcelFileName('');
      setRawTextToParse('');
      setTimeout(() => setImportProgress(''), 4000);
    } catch (err: any) {
      setImportProgress('Bulk save failed: ' + err.message);
    }
  };

  // Clear preview list
  const clearBulkImport = () => {
    setPreviewQuestions([]);
    setExcelFileName('');
    setRawTextToParse('');
    setImportProgress('');
  };

  const handleSaveAssignment = async (questionId: string) => {
    if (!selectedExamId) return;
    try {
      const qRef = doc(db, 'exams', selectedExamId, 'questions', questionId);
      
      // Filter out students corresponding to the assigned UIDs
      const assignedEmails = students
        .filter(s => assigningUids.includes(s.uid))
        .map(s => s.email.toLowerCase().trim());

      const updateData: any = {
        assignedStudentUids: assigningUids,
        assignedEmails: assignedEmails
      };

      await setDoc(qRef, updateData, { merge: true });
      setAssigningQuestionId(null);
    } catch (err: any) {
      alert('Failed to update question targeting: ' + err.message);
    }
  };

  const handleSaveExamAssignment = async (examId: string) => {
    try {
      const examRef = doc(db, 'exams', examId);
      
      const assignedEmails = students
        .filter(s => assigningExamUids.includes(s.uid))
        .map(s => s.email.toLowerCase().trim());

      const assignResolvedSchoolIds = assigningExamSchoolIds.flatMap(id => {
        const sch = schools.find(s => s.id === id || s.name === id);
        return sch ? [sch.id, sch.name] : [id];
      });

      const targetAudience: ExamTargetAudience = {
        type: assigningExamTargetType,
        schoolIds: assigningExamTargetType === 'schools' ? Array.from(new Set(assignResolvedSchoolIds)) : [],
        studentIds: assigningExamTargetType === 'students' ? assigningExamUids : [],
        staffIds: assigningExamTargetType === 'staff' ? assigningExamStaffIds : []
      };

      const updateData: any = {
        targetAudience: targetAudience,
        assignedStudentUids: assigningExamTargetType === 'students' ? assigningExamUids : [],
        assignedEmails: assigningExamTargetType === 'students' ? assignedEmails : []
      };

      await setDoc(examRef, updateData, { merge: true });
      setAssigningExamId(null);
    } catch (err: any) {
      alert('Failed to update exam targeting: ' + err.message);
    }
  };

  const handleSaveScheduling = async (questionId: string) => {
    if (!selectedExamId) return;
    try {
      const qRef = doc(db, 'exams', selectedExamId, 'questions', questionId);
      
      const updateData = {
        publishImmediately: schedStatus === 'live',
        publishAt: schedStatus === 'scheduled' ? schedAt : '',
        isPrivate: schedStatus === 'private',
        status: schedStatus
      };

      await setDoc(qRef, updateData, { merge: true });
      setSchedulingQuestionId(null);
    } catch (err: any) {
      alert('Failed to update question scheduling: ' + err.message);
    }
  };

  const handleResetStudentForm = () => {
    setStudFullName('');
    setStudEmail('');
    setStudPhone('');
    setStudGender('Male');
    setStudDob('');
    setStudStudentId('');
    setStudDepartment('');
    setStudLevel('100 Level');
    setStudAddress('');
    setStudEmergencyName('');
    setStudEmergencyPhone('');
    setStudPassportPhoto('');
    setStudSignature('');
    setSelectedSchoolId('');
    setStudentFormError('');
  };

  const handleStudentFormSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setStudentFormError('');
    setStudentSuccessMsg('');

    // Field-level validations:
    if (!studFullName.trim()) {
      setStudentFormError('Full Name is required.');
      return;
    }

    // Email format validation:
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!emailRegex.test(studEmail.trim())) {
      setStudentFormError('Please enter a valid email address.');
      return;
    }

    // Phone numbers (accept only numeric values)
    const numericRegex = /^[0-9]+$/;
    if (!numericRegex.test(studPhone.trim())) {
      setStudentFormError('Phone number must contain only numeric characters.');
      return;
    }

    if (!studDob) {
      setStudentFormError('Date of Birth is required.');
      return;
    }

    if (editingStudentId) {
      if (!studStudentId.trim()) {
        setStudentFormError('Student ID is required when editing.');
        return;
      }
    }

    if (!studDepartment.trim()) {
      setStudentFormError('Department is required.');
      return;
    }

    if (!studAddress.trim()) {
      setStudentFormError('Home Address is required.');
      return;
    }

    if (!studEmergencyName.trim()) {
      setStudentFormError('Emergency Contact Name is required.');
      return;
    }

    if (!numericRegex.test(studEmergencyPhone.trim())) {
      setStudentFormError('Emergency Contact Phone Number must contain only numeric characters.');
      return;
    }

    try {
      setStudentSubmitting(true);
      const studentSchoolId = isSuperAdminEmail(adminUser.email) 
        ? selectedSchoolId 
        : (activeAdminDetail.schoolId || '');
      const studentSchoolObj = schools.find(sch => sch.id === studentSchoolId);
      const studentSchoolName = studentSchoolObj?.name || '';

      let finalStudentId = studStudentId.trim();

      if (!editingStudentId) {
        if (!studentSchoolId) {
          setStudentFormError('Please select a school to register this student under.');
          setStudentSubmitting(false);
          return;
        }

        // Generate registration number atomically
        const schPrefix = getSchoolPrefix(studentSchoolObj);
        const clsCode = getClassCode(studLevel);
        const counterRef = doc(db, 'counters', `${studentSchoolId}_${clsCode}`);

        try {
          await runTransaction(db, async (transaction) => {
            const counterSnap = await transaction.get(counterRef);
            let currentSeq = 0;
            if (counterSnap.exists()) {
              currentSeq = counterSnap.data().value || 0;
            }
            const nextSeq = currentSeq + 1;
            
            finalStudentId = `${schPrefix}-${clsCode}-${String(nextSeq).padStart(6, '0')}`;
            
            transaction.set(counterRef, { value: nextSeq }, { merge: true });
          });
        } catch (txErr) {
          console.warn("Counter sequence transaction skipped/failed, generating direct sequence ID:", txErr);
          const fallbackSeq = Math.floor(100000 + Math.random() * 900000);
          finalStudentId = `${schPrefix}-${clsCode}-${fallbackSeq}`;
        }
      }

      const entityKey = finalStudentId.trim() || 'student_' + Date.now();
      let finalPassportPhoto = studPassportPhoto || '';
      let passportPhotoMeta: any = undefined;
      let finalSignature = studSignature || '';
      let signatureMeta: any = undefined;

      const editingStudentRec = editingStudentId ? studentRecords.find(s => s.id === editingStudentId) : undefined;
      if (studPassportPhoto && studPassportPhoto.startsWith('data:')) {
        const r2Res = await uploadToR2({
          base64Data: studPassportPhoto,
          fileName: 'passport_photo.jpg',
          category: 'students',
          entityId: entityKey,
          subfolder: 'profile',
          replaceObjectKey: editingStudentRec?.passportPhotoMetadata?.objectKey || editingStudentRec?.passportPhoto
        });
        finalPassportPhoto = r2Res.downloadUrl;
        passportPhotoMeta = {
          storageProvider: r2Res.storageProvider,
          bucketName: r2Res.bucketName || 'tonygists-smart-test-hubtonygists2gmail',
          objectKey: r2Res.objectKey,
          fileName: r2Res.fileName,
          contentType: r2Res.contentType,
          size: r2Res.size,
          uploadedAt: r2Res.uploadedAt,
          downloadUrl: r2Res.downloadUrl
        };
      }

      if (studSignature && studSignature.startsWith('data:')) {
        const r2Res = await uploadToR2({
          base64Data: studSignature,
          fileName: 'signature.png',
          category: 'students',
          entityId: entityKey,
          subfolder: 'signature',
          replaceObjectKey: editingStudentRec?.signatureMetadata?.objectKey || editingStudentRec?.signature
        });
        finalSignature = r2Res.downloadUrl;
        signatureMeta = {
          storageProvider: r2Res.storageProvider,
          bucketName: r2Res.bucketName || 'tonygists-smart-test-hubtonygists2gmail',
          objectKey: r2Res.objectKey,
          fileName: r2Res.fileName,
          contentType: r2Res.contentType,
          size: r2Res.size,
          uploadedAt: r2Res.uploadedAt,
          downloadUrl: r2Res.downloadUrl
        };
      }

      const currentSaveIso = new Date().toISOString();
      const payload: Omit<Student, 'id'> = {
        fullName: studFullName.trim(),
        email: studEmail.trim().toLowerCase(),
        phone: studPhone.trim(),
        gender: studGender,
        dob: studDob,
        studentId: finalStudentId,
        department: studDepartment.trim(),
        level: studLevel,
        address: studAddress.trim(),
        emergencyName: studEmergencyName.trim(),
        emergencyPhone: studEmergencyPhone.trim(),
        updatedAt: currentSaveIso,
        registeredByAdminId: adminUser.uid,
        registeredByAdminEmail: adminUser.email,
        schoolId: studentSchoolId,
        schoolName: studentSchoolName,
        passportPhoto: finalPassportPhoto,
        passportPhotoMetadata: passportPhotoMeta,
        signature: finalSignature,
        signatureMetadata: signatureMeta,
        lastIdCardEditAt: currentSaveIso,
        idCardEditExpiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString(),
        idCardEditLocked: false
      };

      if (!editingStudentId) {
        // Create Record
        const isDuplicateId = studentRecords.some(r => r.studentId && r.studentId.trim().toLowerCase() === finalStudentId.toLowerCase());
        if (isDuplicateId) {
          setStudentFormError(`Student ID "${finalStudentId}" is already registered.`);
          setStudentSubmitting(false);
          return;
        }
        const isDuplicateEmail = studentRecords.some(r => r.email.toLowerCase() === studEmail.trim().toLowerCase());
        if (isDuplicateEmail) {
          setStudentFormError(`Student Email "${studEmail}" is already registered.`);
          setStudentSubmitting(false);
          return;
        }

        const colRef = collection(db, 'students');
        const docRef = await addDoc(colRef, {
          ...payload,
          createdAt: new Date().toISOString()
        });

        // Auto-create matching virtual CBT Account
        const randomPin = Math.floor(1000 + Math.random() * 9000).toString(); // 4 digits PIN
        const virtualUid = docRef.id;

        await setDoc(doc(db, 'users', virtualUid), {
          uid: virtualUid,
          name: studFullName.trim(),
          email: studEmail.trim().toLowerCase(),
          regNumber: finalStudentId,
          pin: randomPin,
          department: studDepartment.trim(),
          role: 'student',
          joinedAt: new Date().toISOString(),
          schoolId: studentSchoolId,
          schoolName: studentSchoolName,
          approvalStatus: 'approved',
          registeredMethod: 'reg_pin'
        });

        setStudentSuccessMsg(`Student "${studFullName}" registered successfully!\nUnique Reg Number: ${finalStudentId}\nCBT PIN: ${randomPin}`);
      } else {
        // Update Record
        const isDuplicateId = studentRecords.some(r => r.id !== editingStudentId && r.studentId.toLowerCase() === finalStudentId.toLowerCase());
        if (isDuplicateId) {
          setStudentFormError(`Student ID "${finalStudentId}" is already taken by another record.`);
          setStudentSubmitting(false);
          return;
        }

        const isDuplicateEmail = studentRecords.some(r => r.id !== editingStudentId && r.email.toLowerCase() === studEmail.trim().toLowerCase());
        if (isDuplicateEmail) {
          setStudentFormError(`Student Email "${studEmail}" is already taken by another record.`);
          setStudentSubmitting(false);
          return;
        }

        const docRef = doc(db, 'students', editingStudentId);
        await setDoc(docRef, payload, { merge: true });
        
        // Also update matching user CBT credentials if it exists
        await setDoc(doc(db, 'users', editingStudentId), {
          name: studFullName.trim(),
          email: studEmail.trim().toLowerCase(),
          regNumber: finalStudentId,
          department: studDepartment.trim(),
          schoolId: studentSchoolId,
          schoolName: studentSchoolName
        }, { merge: true }).catch(() => {});

        setStudentSuccessMsg(`Student "${studFullName}" profile updated successfully!`);
        setEditingStudentId(null);
      }

      // Sync CBT user document if it already exists
      const matchingUser = students.find(s => s.email.toLowerCase() === studEmail.trim().toLowerCase());
      if (matchingUser) {
        await setDoc(doc(db, 'users', matchingUser.uid), {
          schoolId: studentSchoolId,
          schoolName: studentSchoolName
        }, { merge: true });
      }

      handleResetStudentForm();
    } catch (err: any) {
      setStudentFormError('Error saving student record: ' + err.message);
    } finally {
      setStudentSubmitting(false);
    }
  };

  const handleDeleteStudentRecord = async (id: string, name: string) => {
    if (!window.confirm(`Are you sure you want to permanently delete student "${name}"?`)) {
      return;
    }
    try {
      const targetRec = studentRecords.find(s => s.id === id);
      const targetUser = students.find(u => u.uid === id || (targetRec?.email && u.email?.toLowerCase().trim() === targetRec.email.toLowerCase().trim())) as any;
      await deleteDoc(doc(db, 'students', id));
      await deleteDoc(doc(db, 'users', id)).catch(() => {});
      await cleanupR2Keys([
        targetRec?.passportPhotoMetadata?.objectKey,
        targetRec?.signatureMetadata?.objectKey,
        targetRec?.passportPhoto,
        targetRec?.signature,
        targetUser?.passportPhotoMetadata?.objectKey,
        targetUser?.signatureMetadata?.objectKey,
        targetUser?.passportPhoto,
        targetUser?.signature
      ]);
      setStudentSuccessMsg(`Student record "${name}" deleted successfully.`);
    } catch (err: any) {
      alert('Failed to delete student: ' + err.message);
    }
  };

  const handleUnlockStudentIdCard = async (student: Student) => {
    try {
      const newExpiry = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();
      const currentSaveIso = new Date().toISOString();

      // Update students collection doc
      const studentDocRef = doc(db, 'students', student.id);
      await setDoc(studentDocRef, {
        idCardEditLocked: false,
        idCardEditExpiresAt: newExpiry,
        lastIdCardEditAt: currentSaveIso
      }, { merge: true });

      // Also sync to matching user account in users collection if exists
      const matchingUser = students.find(u => u.email.toLowerCase().trim() === student.email.toLowerCase().trim() || u.uid === student.id);
      if (matchingUser) {
        const userDocRef = doc(db, 'users', matchingUser.uid);
        await setDoc(userDocRef, {
          idCardEditLocked: false,
          idCardEditExpiresAt: newExpiry,
          lastIdCardEditAt: currentSaveIso
        }, { merge: true });
      }

      setStudentSuccessMsg(`Student ID Card editing unlocked for 24 hours for ${student.fullName}! The student can now update their profile photo, signature, and information.`);
      setTimeout(() => setStudentSuccessMsg(''), 7000);

      // If modal is currently open, update local state
      if (selectedStudentForIdCard && selectedStudentForIdCard.id === student.id) {
        setSelectedStudentForIdCard({
          ...selectedStudentForIdCard,
          idCardEditLocked: false,
          idCardEditExpiresAt: newExpiry,
          lastIdCardEditAt: currentSaveIso
        });
      }
    } catch (err: any) {
      alert('Failed to unlock student ID card edit window: ' + err.message);
    }
  };

  const handleLockStudentIdCard = async (student: Student) => {
    try {
      const pastDate = new Date(Date.now() - 1000).toISOString();

      const studentDocRef = doc(db, 'students', student.id);
      await setDoc(studentDocRef, {
        idCardEditLocked: true,
        idCardEditExpiresAt: pastDate
      }, { merge: true });

      const matchingUser = students.find(u => u.email.toLowerCase().trim() === student.email.toLowerCase().trim() || u.uid === student.id);
      if (matchingUser) {
        const userDocRef = doc(db, 'users', matchingUser.uid);
        await setDoc(userDocRef, {
          idCardEditLocked: true,
          idCardEditExpiresAt: pastDate
        }, { merge: true });
      }

      setStudentSuccessMsg(`Student ID Card editing locked immediately for ${student.fullName}.`);
      setTimeout(() => setStudentSuccessMsg(''), 6000);

      if (selectedStudentForIdCard && selectedStudentForIdCard.id === student.id) {
        setSelectedStudentForIdCard({
          ...selectedStudentForIdCard,
          idCardEditLocked: true,
          idCardEditExpiresAt: pastDate
        });
      }
    } catch (err: any) {
      alert('Failed to lock student ID card editing: ' + err.message);
    }
  };

  const handleEditStudentRecord = (record: Student) => {
    setEditingStudentId(record.id);
    setStudFullName(record.fullName);
    setStudEmail(record.email);
    setStudPhone(record.phone);
    setStudGender(record.gender);
    setStudDob(record.dob);
    setStudStudentId(record.studentId);
    setStudDepartment(record.department);
    setStudLevel(record.level);
    setStudAddress(record.address);
    setStudEmergencyName(record.emergencyName);
    setStudEmergencyPhone(record.emergencyPhone);
    setStudPassportPhoto(record.passportPhoto || '');
    setStudSignature(record.signature || '');
    setSelectedSchoolId(record.schoolId || '');
    setStudentFormError('');
    setStudentSuccessMsg('');
    setShowAddStudent(true);

    // Smooth scroll to the student editing form box
    setTimeout(() => {
      const container = document.getElementById('form-container-student');
      if (container) {
        container.scrollIntoView({ behavior: 'smooth', block: 'center' });
        
        // Highlight/flash container border to indicate active edit
        container.classList.add('ring-4', 'ring-neutral-950/25', 'border-neutral-900');
        setTimeout(() => {
          container.classList.remove('ring-4', 'ring-neutral-950/25', 'border-neutral-900');
        }, 2000);

        // Focus the first input field
        const fullNameInput = document.getElementById('student-input-fullName');
        if (fullNameInput) {
          fullNameInput.focus();
        }
      }
    }, 150);
  };

  const handleAdminDownloadPdfCard = async (stud: Student) => {
    if (!stud) return;

    try {
      const [loadedPassport, loadedSignature] = await Promise.all([
        loadImageAsDataUrl(stud.passportPhoto),
        loadImageAsDataUrl(stud.signature)
      ]);

      const doc = new jsPDF({
        orientation: 'p',
        unit: 'mm',
        format: 'a4'
      });

      // Background accent rect
      doc.setFillColor(15, 23, 42); // slate-900 (dark primary)
      doc.rect(10, 10, 190, 20, 'F');

      // Title header
      doc.setTextColor(255, 255, 255);
      doc.setFont('Helvetica', 'bold');
      doc.setFontSize(12);
      const topTitle = stud.schoolName 
        ? `${stud.schoolName.toUpperCase()} - STUDENT IDENTIFICATION`
        : 'TONYGISTS SMART TEST HUB - STUDENT IDENTIFICATION';
      doc.text(topTitle, 105, 22, { align: 'center' });

      // Light background field
      doc.setFillColor(248, 250, 252); // slate-50
      doc.rect(10, 30, 190, 100, 'F');
      
      // Secondary main border
      doc.setDrawColor(218, 224, 233);
      doc.setLineWidth(0.5);
      doc.rect(10, 10, 190, 120);

      // Passport photo rendering
      if (loadedPassport) {
        try {
          doc.addImage(loadedPassport.dataUrl, loadedPassport.format, 20, 42, 40, 40);
          doc.setDrawColor(15, 23, 42);
          doc.setLineWidth(0.5);
          doc.rect(20, 42, 40, 40);
        } catch (imgErr) {
          console.error("Could not insert passport photo into PDF:", imgErr);
        }
      } else {
        doc.setFillColor(230, 235, 240);
        doc.rect(20, 42, 40, 40, 'F');
        doc.setTextColor(100, 110, 120);
        doc.setFont('Helvetica', 'normal');
        doc.setFontSize(9);
        doc.text('NO PHOTO', 40, 62, { align: 'center' });
      }

      // Details Block
      doc.setTextColor(15, 23, 42);
      
      doc.setFont('Helvetica', 'bold');
      doc.setFontSize(16);
      doc.text(stud.fullName.toUpperCase(), 70, 50);

      // Verified Status Badge
      doc.setFillColor(16, 185, 129); // Emerald-500
      doc.rect(70, 54, 35, 6, 'F');
      doc.setTextColor(255, 255, 255);
      doc.setFontSize(8);
      doc.setFont('Helvetica', 'bold');
      doc.text('VERIFIED PROFILE', 87.5, 58.2, { align: 'center' });

      doc.setTextColor(100, 110, 120);
      doc.setFont('Helvetica', 'normal');
      doc.setFontSize(9);
      
      doc.text('OFFICIAL STUDENT ID:', 70, 70);
      doc.text('DATE OF BIRTH:', 135, 70);
      doc.text('DEPARTMENT ENROLLED:', 70, 82);
      doc.text('ACADEMIC LEVEL / CLASS:', 135, 82);
      doc.text('SCHOOL / INSTITUTION:', 70, 94);
      doc.text('CONTACT TELEPHONE:', 70, 106);
      doc.text('CONTACT ELECTRONIC EMAIL:', 70, 118);

      doc.setTextColor(15, 23, 42);
      doc.setFont('Helvetica', 'bold');
      doc.setFontSize(11);
      
      doc.text(stud.studentId, 70, 75);
      doc.text(stud.dob, 135, 75);
      doc.text(stud.department, 70, 86);
      doc.text(stud.level, 135, 86);
      doc.text(stud.schoolName || 'CBT PORTAL ACADEMY', 70, 98);
      doc.text(stud.phone, 70, 110);
      doc.text(stud.email, 70, 122);

      // Generate standard-compliant barcode via JsBarcode on offscreen canvas for extreme crispness
      try {
        const canvas = document.createElement('canvas');
        canvas.width = 300;
        canvas.height = 90;
        const val = stud.studentId || 'STUDENT';
        const canUseCode39 = /^[A-Z0-9\-\.\ \$\/\+\%]+$/.test(val);
        const format = canUseCode39 ? 'CODE39' : 'CODE128';
        
        JsBarcode(canvas, val, {
          format: format,
          width: 3,
          height: 50,
          displayValue: false,
          margin: 0,
          background: '#ffffff',
          lineColor: '#000000',
        });
        const barcodeDataUrl = canvas.toDataURL('image/png');
        doc.addImage(barcodeDataUrl, 'PNG', 20, 95, 40, 11);
      } catch (barcodeErr) {
        console.error("Error generating standard PDF barcode:", barcodeErr);
      }

      // Add text label below barcode
      doc.setFont('Courier', 'bold');
      doc.setFontSize(8);
      doc.setTextColor(100, 110, 120);
      doc.text(`*${(stud.studentId || 'STUDENT').toUpperCase().trim()}*`, 20 + 40 / 2, 95 + 11 + 3.5, { align: 'center' });

      // Emergency Card details
      doc.setFillColor(241, 245, 249);
      doc.rect(15, 138, 180, 20, 'F');
      doc.setDrawColor(226, 232, 240);
      doc.rect(15, 138, 180, 20);

      doc.setTextColor(100, 110, 120);
      doc.setFont('Helvetica', 'normal');
      doc.setFontSize(8);
      doc.text('EMERGENCY CONTACT KIN DETAILS', 20, 144);

      doc.setTextColor(15, 23, 42);
      doc.setFont('Helvetica', 'bold');
      doc.setFontSize(10);
      doc.text(`${stud.emergencyName} (${stud.emergencyPhone})`, 20, 151);

      // Student signature in the same box (right side)
      doc.setTextColor(100, 110, 120);
      doc.setFont('Helvetica', 'normal');
      doc.setFontSize(8);
      doc.text('AUTHORIZED STUDENT SIGNATURE', 130, 144);

      if (loadedSignature) {
        try {
          doc.addImage(loadedSignature.dataUrl, loadedSignature.format, 130, 145, 35, 11);
        } catch (sigErr) {
          console.error("Could not insert student signature into ID Card PDF:", sigErr);
        }
      } else {
        doc.setTextColor(150, 160, 170);
        doc.setFontSize(8);
        doc.setFont('Helvetica', 'italic');
        doc.text('No signature saved', 130, 151);
      }

      doc.setTextColor(150, 160, 170);
      doc.setFont('Helvetica', 'normal');
      doc.setFontSize(8);
      const year = new Date().getFullYear();
      doc.text(`Generated & Certified dynamically via CBT Portal Academy System | Year: ${year}`, 105, 175, { align: 'center' });

      doc.save(`${stud.studentId}_Certified_ID_Card.pdf`);
    } catch (e) {
      console.error('Error generating PDF:', e);
      alert('Failed to generate official PDF: ' + e);
    }
  };

  // Save or update question in root pool
  const handleSavePoolQuestion = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!poolSubject.trim() || !poolText.trim() || !poolOptA.trim() || !poolOptB.trim() || !poolOptC.trim() || !poolOptD.trim()) {
      setPoolFormMsg('All fields, including all four choices are required');
      return;
    }

    try {
      setPoolFormMsg('');
      const qId = editingPoolQuestion ? editingPoolQuestion.id : ('q_' + Math.random().toString(36).substring(2, 9));
      const questionData: PoolQuestion = {
        id: qId,
        subject: poolSubject,
        text: poolText,
        options: [poolOptA, poolOptB, poolOptC, poolOptD],
        correctOption: poolCorrect,
        createdAt: editingPoolQuestion ? editingPoolQuestion.createdAt : new Date().toISOString()
      };

      await setDoc(doc(db, 'questions', qId), questionData);

      // Reset
      setPoolSubject('');
      setPoolText('');
      setPoolOptA('');
      setPoolOptB('');
      setPoolOptC('');
      setPoolOptD('');
      setPoolCorrect('A');
      setEditingPoolQuestion(null);
      setShowAddPoolQuestion(false);
      setPoolFormMsg('Question saved successfully!');
      setTimeout(() => setPoolFormMsg(''), 4000);
    } catch (err: any) {
      handleFirestoreError(err, OperationType.WRITE, 'questions');
    }
  };

  // Trigger editing a pool question
  const handleTriggerEditPoolQuestion = (q: PoolQuestion) => {
    setEditingPoolQuestion(q);
    setPoolSubject(q.subject);
    setPoolText(q.text);
    setPoolOptA(q.options[0] || '');
    setPoolOptB(q.options[1] || '');
    setPoolOptC(q.options[2] || '');
    setPoolOptD(q.options[3] || '');
    setPoolCorrect(q.correctOption);
    setShowAddPoolQuestion(true);
  };

  // Delete a pool question
  const handleDeletePoolQuestion = async (qId: string) => {
    if (!window.confirm('Are you sure you want to delete this question from the pool?')) return;
    try {
      await deleteDoc(doc(db, 'questions', qId));
      setPoolFormMsg('Question deleted successfully!');
      setTimeout(() => setPoolFormMsg(''), 3000);
    } catch (err: any) {
      handleFirestoreError(err, OperationType.DELETE, 'questions/' + qId);
    }
  };

  // EXPORT CSV: Student metrics sheet downloader
  const downloadResultsCSV = () => {
    if (results.length === 0) return;
    const headers = ['Student Name', 'Email', 'Exam Title', 'Score', 'Max Score', 'Percentage %', 'Passed', 'Submitted At'];
    const rows = results.map(r => [
      r.studentName,
      r.studentEmail,
      r.examTitle,
      r.score,
      r.maxScore,
      r.percentage.toFixed(1),
      r.passed ? 'PASS' : 'FAIL',
      r.submittedAt
    ]);

    const csvContent = "data:text/csv;charset=utf-8," 
      + [headers.join(','), ...rows.map(e => e.map(val => `"${val}"`).join(","))].join("\n");
    const encodedUri = encodeURI(csvContent);
    const link = document.createElement("a");
    link.setAttribute("href", encodedUri);
    link.setAttribute("download", `CBT_Performance_Report_${new Date().toISOString().split('T')[0]}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  // EXPORT CSV: Log of Attendance
  const downloadAttendanceCSV = () => {
    if (attendance.length === 0) return;
    const headers = ['User Category', 'Full Name', 'Staff / Student ID', 'Email', 'Department / Role', 'Date Registered', 'Time Marked', 'Status'];
    const rows = filteredAttendance.map(a => [
      a.userType === 'staff' || a.role === 'staff' ? 'Staff Member' : 'Student',
      a.studentName,
      a.staffId || a.regNumber || (a.userType === 'staff' ? 'Staff Member' : a.studentId || ''),
      a.studentEmail,
      a.department || a.jobPosition || 'General',
      a.date,
      a.signInTime,
      a.status.toUpperCase()
    ]);

    const csvContent = "data:text/csv;charset=utf-8," 
      + [headers.join(','), ...rows.map(e => e.map(val => `"${val}"`).join(","))].join("\n");
    const encodedUri = encodeURI(csvContent);
    const link = document.createElement("a");
    link.setAttribute("href", encodedUri);
    link.setAttribute("download", `Attendance_Register_Report_${attendanceDate}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  // Update exam scores, percentage & comments (for theory grading & reviews)
  const handleUpdateGrading = async () => {
    if (!activeReportResult) return;
    try {
      const numericScore = Number(editScore);
      const denim = activeReportResult.maxScore || 1;
      const percentage = (numericScore / denim) * 100;
      const passed = percentage >= (activeReportExam?.passingScore || 50);

      await setDoc(doc(db, 'exam_results', activeReportResult.id), {
        ...activeReportResult,
        score: numericScore,
        percentage,
        passed,
        feedbackShared: editFeedback
      }, { merge: true });

      alert('Student exam grading and transcript was updated successfully!');
    } catch (err: any) {
      alert('Error updating grade scores: ' + err.message);
    }
  };

  // Build official PDF transcript document
  const generateTranscriptPdfDoc = async (
    result: typeof activeReportResult,
    student: typeof activeReportStudent,
    exam: typeof activeReportExam,
    questions: typeof reportQuestions
  ): Promise<jsPDF | null> => {
    if (!result) return null;

    const matchingStudentProfile = studentRecords.find(
      s => (s.email && s.email.toLowerCase().trim() === (result.studentEmail || student?.email || '').toLowerCase().trim()) || (s.uid && s.uid === (result.studentId || student?.uid))
    );

    const resolvedStudentReg = (
      (matchingStudentProfile?.studentId && matchingStudentProfile.studentId !== 'TG-CS-002') ? matchingStudentProfile.studentId :
      (student?.regNumber && student.regNumber !== 'TG-CS-002') ? student.regNumber :
      ((result as any)?.studentRegNumber && (result as any).studentRegNumber !== 'TG-CS-002') ? (result as any).studentRegNumber :
      matchingStudentProfile?.studentId || student?.regNumber || 'N/A'
    );

    const targetSchoolId = reportSchoolOverrideId || student?.schoolId || matchingStudentProfile?.schoolId || (result as any)?.schoolId || '';
    const groupedSchool = schools.find(s => s.id === targetSchoolId || s.name === student?.schoolName || s.name === matchingStudentProfile?.schoolName || s.name === (result as any)?.schoolName);
    const targetSchoolName = groupedSchool?.name || student?.schoolName || matchingStudentProfile?.schoolName || (result as any)?.schoolName || '';
    const isSchoolBrandingActive = reportIncludeSchoolBranding && (targetSchoolName || groupedSchool);

    const [loadedSig, loadedLogo] = await Promise.all([
      loadImageAsDataUrl(matchingStudentProfile?.signature),
      loadImageAsDataUrl(logoUrl)
    ]);

    try {
      const doc = new jsPDF({
        orientation: 'p',
        unit: 'mm',
        format: 'a4'
      });

      // 1. Logo Rendering
      if (loadedLogo) {
        try {
          doc.addImage(loadedLogo.dataUrl, loadedLogo.format, 15, 12, 24, 24);
        } catch (imgErr) {
          console.error("Could not insert logo in PDF:", imgErr);
        }
      } else {
        const logoImg = document.getElementById('admin-report-logo-img') as HTMLImageElement;
        if (logoImg) {
          try {
            const fmt = String(logoImg.src || '').toLowerCase().includes('png') ? 'PNG' : 'JPEG';
            doc.addImage(logoImg, fmt, 15, 12, 24, 24);
          } catch (imgErr) {
            console.error("Could not insert logo in PDF:", imgErr);
          }
        }
      }

      // Title & Header (beside logo)
      const headerTitle = isSchoolBrandingActive && targetSchoolName
        ? targetSchoolName.toUpperCase()
        : "TONYGISTS SMART TEST HUB";
      
      const contactInfoList: string[] = [];
      if (groupedSchool?.address) contactInfoList.push(groupedSchool.address);
      if (groupedSchool?.phone) contactInfoList.push(`Tel: ${groupedSchool.phone}`);
      if (groupedSchool?.email) contactInfoList.push(`Email: ${groupedSchool.email}`);
      if (groupedSchool?.website) contactInfoList.push(`Web: ${groupedSchool.website}`);

      const headerSubtitle = isSchoolBrandingActive && contactInfoList.length > 0
        ? contactInfoList.join("  •  ").toUpperCase()
        : (isSchoolBrandingActive && groupedSchool?.address ? groupedSchool.address.toUpperCase() : "COMPUTER-BASED TESTING & EXAMINATION PLATFORM");

      doc.setTextColor(15, 23, 42); // slate-900
      doc.setFont('Helvetica', 'bold');
      doc.setFontSize(15);
      doc.text(headerTitle, 43, 18);
      
      doc.setFont('Helvetica', 'normal');
      doc.setFontSize(7.5);
      doc.setTextColor(100, 110, 120);
      const subLines: string[] = doc.splitTextToSize(headerSubtitle, 150);
      subLines.slice(0, 2).forEach((sLine, sIdx) => {
        doc.text(sLine, 43, 23 + (sIdx * 3.5));
      });

      doc.setFont('Helvetica', 'bold');
      doc.setFontSize(10.5);
      doc.setTextColor(15, 23, 42);
      doc.text("OFFICIAL EXAMINATION GRADED SCRIPT", 43, 33);

      // Border line below header
      doc.setDrawColor(15, 23, 42);
      doc.setLineWidth(0.6);
      doc.line(15, 38, 195, 38);

      // Student and Exam Meta block
      doc.setFillColor(248, 250, 252); // slate-50
      doc.rect(15, 42, 180, 26, 'F');
      doc.setDrawColor(226, 232, 240);
      doc.setLineWidth(0.3);
      doc.rect(15, 42, 180, 26);

      const studentFullName = matchingStudentProfile?.fullName || student?.name || result.studentName;
      const deptOrClass = matchingStudentProfile?.department || student?.department || 'General Studies';
      const sessionYear = new Date(result.submittedAt).getFullYear();

      doc.setTextColor(15, 23, 42);
      doc.setFont('Helvetica', 'bold');
      doc.setFontSize(8);
      doc.text("STUDENT PROFILE PARTICULARS", 20, 47);
      doc.text("EXAMINATION SPECIFICATIONS & SCORES", 110, 47);

      doc.setFont('Helvetica', 'normal');
      doc.setFontSize(8.5);
      doc.text(`Student Name: ${studentFullName}`, 20, 53);
      doc.text(`Student ID / Reg: ${resolvedStudentReg}`, 20, 58);
      if (isSchoolBrandingActive && targetSchoolName) {
        doc.text(`Class/Dept: ${deptOrClass}  |  School: ${targetSchoolName.toUpperCase()}`, 20, 63);
      } else {
        doc.text(`Class / Department: ${deptOrClass}`, 20, 63);
      }

      doc.text(`Subject / Exam: ${exam?.title || result.examTitle}`, 110, 53);
      doc.text(`Session / Date: ${sessionYear} / ${new Date(result.submittedAt).toLocaleDateString()}`, 110, 58);
      doc.setFont('Helvetica', 'bold');
      doc.text(`Pass Status: ${result.passed ? 'PASSED (SATISFIED ✓)' : 'FAILED (NOT SATISFIED ✗)'}`, 110, 63);

      // Grade calculation
      const pct = result.percentage;
      const gradeLetter = pct >= 75 ? 'A' : pct >= 65 ? 'B' : pct >= 50 ? 'C' : pct >= 40 ? 'D' : 'F';
      const gradeRemark = pct >= 75 ? 'Distinction' : pct >= 65 ? 'Very Good' : pct >= 50 ? 'Credit / Good' : pct >= 40 ? 'Pass' : 'Needs Improvement';

      // Scores grid
      doc.setFillColor(241, 245, 249);
      doc.rect(15, 71, 180, 14, 'F');
      doc.rect(15, 71, 180, 14);

      doc.setFont('Helvetica', 'bold');
      doc.setFontSize(7.5);
      doc.setTextColor(100, 110, 120);
      doc.text("RAW WEIGHT GAINED", 35, 75.5, { align: 'center' });
      doc.text("PERCENTAGE MARK", 80, 75.5, { align: 'center' });
      doc.text("GRADE / REMARK", 125, 75.5, { align: 'center' });
      doc.text("REQUIRED PASS MARK", 168, 75.5, { align: 'center' });

      doc.setTextColor(15, 23, 42);
      doc.setFontSize(10.5);
      doc.text(`${result.score} / ${result.maxScore}`, 35, 81.5, { align: 'center' });
      doc.text(`${result.percentage.toFixed(1)}%`, 80, 81.5, { align: 'center' });
      doc.text(`${gradeLetter} (${gradeRemark})`, 125, 81.5, { align: 'center' });
      doc.text(`${exam?.passingScore || 50}%`, 168, 81.5, { align: 'center' });

      // Assessor comments
      doc.setDrawColor(226, 232, 240);
      doc.setFillColor(255, 255, 255);
      doc.rect(15, 88, 180, 14);
      doc.setFont('Helvetica', 'bold');
      doc.setFontSize(7.5);
      doc.setTextColor(71, 85, 105);
      doc.text("OFFICIAL ACADEMIC EVALUATION REMARK", 20, 93);
      doc.setFont('Helvetica', 'normal');
      doc.setFontSize(8.5);
      doc.setTextColor(15, 23, 42);
      doc.text(
        result.feedbackShared || `The examinee scored ${result.percentage.toFixed(1)}%, achieving Grade ${gradeLetter} (${gradeRemark}). Requirements: ${result.passed ? 'SATISFIED' : 'NOT SATISFIED'}.`,
        20,
        98
      );

      let currentY = 110;

      // Question breakdown list
      if (questions.length > 0) {
        doc.setFont('Helvetica', 'bold');
        doc.setFontSize(9.5);
        doc.text("CBT RESPONSE SHEET BREAKDOWN", 15, currentY);
        doc.setLineWidth(0.2);
        doc.line(15, currentY + 2, 195, currentY + 2);
        currentY += 7;

        questions.slice(0, 15).forEach((q, idx) => {
          const responseVal = result.responses?.[q.id] || '(No response)';
          const solution = q.type === 'theory' ? (q.correctAnswerText || 'Subjective matching') : `MCQ: Option ${q.correctOption || 'A'}`;
          
          // Format & wrap Question Text
          const qText = `Q${idx + 1}. ${q.text} (${q.points} pt)`;
          doc.setFont('Helvetica', 'bold');
          doc.setFontSize(8);
          const qLines: string[] = doc.splitTextToSize(qText, 175);
          qLines.forEach((line) => {
            if (currentY > 265) {
              doc.addPage();
              currentY = 20;
            }
            doc.text(line, 15, currentY);
            currentY += 4;
          });

          // Format & wrap Student Response
          const responseText = `Response: ${String(responseVal)}`;
          const rawResponseLines = responseText.split('\n');
          const responseLines: string[] = [];
          doc.setFont('Helvetica', 'normal');
          doc.setFontSize(7.5);
          rawResponseLines.forEach((rawLine) => {
            const wrapped: string[] = doc.splitTextToSize(rawLine, 170);
            responseLines.push(...wrapped);
          });

          responseLines.forEach((line) => {
            if (currentY > 265) {
              doc.addPage();
              currentY = 20;
            }
            doc.text(line, 20, currentY);
            currentY += 3.5;
          });

          // Format & wrap Solution
          const solutionText = `Solution: ${String(solution)}`;
          const rawSolutionLines = solutionText.split('\n');
          const solutionLines: string[] = [];
          rawSolutionLines.forEach((rawLine) => {
            const wrapped: string[] = doc.splitTextToSize(rawLine, 170);
            solutionLines.push(...wrapped);
          });

          doc.setTextColor(16, 120, 80);
          solutionLines.forEach((line) => {
            if (currentY > 265) {
              doc.addPage();
              currentY = 20;
            }
            doc.text(line, 20, currentY);
            currentY += 3.5;
          });
          
          doc.setTextColor(15, 23, 42); // Restore default slate-900 color
          currentY += 2; // small gap between questions
        });
      }

      // Safeguard signature space
      if (currentY > 250) {
        doc.addPage();
        currentY = 30;
      } else {
        currentY = Math.max(currentY + 8, 240);
      }

      // Draw Signatures
      if (loadedSig) {
        try {
          doc.addImage(loadedSig.dataUrl, loadedSig.format, 30, currentY - 11, 40, 10);
        } catch (sigErr) {
          console.error("Could not insert student signature in PDF:", sigErr);
        }
      }
      doc.setLineWidth(0.3);
      doc.line(20, currentY, 80, currentY);
      doc.line(130, currentY, 190, currentY);
      currentY += 4;
      
      doc.setFont('Helvetica', 'bold');
      doc.setFontSize(8);
      doc.text((student?.name || result.studentName).toUpperCase(), 50, currentY, { align: 'center' });
      const authorityName = isSchoolBrandingActive && targetSchoolName
        ? (groupedSchool?.principalName ? `${groupedSchool.principalName.toUpperCase()} (HEAD OF SCHOOL)` : `${targetSchoolName.toUpperCase()} ACADEMIC BOARD`)
        : "ACADEMIC EXAMINATION BOARD";
      doc.text(authorityName, 160, currentY, { align: 'center' });
      currentY += 4;
      doc.setFont('Helvetica', 'normal');
      doc.setTextColor(120, 130, 140);
      doc.text("Examinee Certified Sign-off", 50, currentY, { align: 'center' });
      doc.text(isSchoolBrandingActive ? "Authorized Institutional Approval & Stamp" : "Chief Examiner Certified Stamp", 160, currentY, { align: 'center' });

      // Add secondary platform footer across all pages
      const totalPages = doc.getNumberOfPages();
      for (let p = 1; p <= totalPages; p++) {
        doc.setPage(p);
        doc.setFont('Helvetica', 'normal');
        doc.setFontSize(7);
        doc.setTextColor(140, 150, 160);
        doc.setDrawColor(220, 226, 232);
        doc.setLineWidth(0.2);
        doc.line(15, 287, 195, 287);
        doc.text("Powered by Tonygists Smart Test Hub • Examination Management & Computer-Based Testing Platform", 105, 291, { align: 'center' });
        doc.text(`Page ${p} of ${totalPages}`, 190, 291, { align: 'right' });
      }

      return doc;
    } catch (err: any) {
      console.error("generateTranscriptPdfDoc error:", err);
      return null;
    }
  };

  // Toggle sharing academic transcript with student portal and dispatch email notification
  const [isSharingTranscript, setIsSharingTranscript] = useState<boolean>(false);

  const handleToggleTranscriptShare = async () => {
    if (!activeReportResult || isSharingTranscript) return;
    setIsSharingTranscript(true);
    try {
      const targetState = !activeReportResult.isTranscriptShared;

      const matchingStudentProfile = studentRecords.find(
        s => (s.email && s.email.toLowerCase().trim() === (activeReportResult.studentEmail || activeReportStudent?.email || '').toLowerCase().trim()) || (s.uid && s.uid === (activeReportResult.studentId || activeReportStudent?.uid))
      );
      const resSchoolId = reportSchoolOverrideId || activeReportStudent?.schoolId || matchingStudentProfile?.schoolId || (activeReportResult as any)?.schoolId || '';
      const chosenSchool = schools.find(s => s.id === resSchoolId || s.name === activeReportStudent?.schoolName || s.name === matchingStudentProfile?.schoolName);
      const resSchoolName = chosenSchool?.name || activeReportStudent?.schoolName || matchingStudentProfile?.schoolName || (activeReportResult as any)?.schoolName || '';

      const updatedPayload: any = {
        ...activeReportResult,
        isTranscriptShared: targetState
      };
      if (reportIncludeSchoolBranding && (resSchoolName || resSchoolId)) {
        updatedPayload.schoolId = resSchoolId || chosenSchool?.id || '';
        updatedPayload.schoolName = resSchoolName;
        if (chosenSchool?.logo) updatedPayload.schoolLogo = chosenSchool.logo;
        if (chosenSchool?.address) updatedPayload.schoolAddress = chosenSchool.address;
        updatedPayload.includeSchoolBranding = true;
      }

      await setDoc(doc(db, 'exam_results', activeReportResult.id), updatedPayload, { merge: true });

      if (targetState) {
        const targetEmail = (activeReportResult.studentEmail || activeReportStudent?.email || '').trim();
        const studentName = activeReportStudent?.name || activeReportResult.studentName || 'Student';
        const examTitle = activeReportExam?.title || activeReportResult.examTitle || 'Examination';
        const passingScore = activeReportExam?.passingScore || 50;

        // 1. Dispatch in-app portal notification to student
        if (targetEmail) {
          await addDoc(collection(db, 'notifications'), {
            recipientId: activeReportResult.studentId || '',
            recipientEmail: targetEmail,
            title: '📄 Official Examination Transcript Released',
            message: `Dear ${studentName}, your official examination transcript for "${examTitle}" has been graded, verified, and released. Score: ${activeReportResult.score}/${activeReportResult.maxScore} (${activeReportResult.percentage.toFixed(1)}% - ${activeReportResult.passed ? 'PASSED' : 'NOT SATISFIED'}). Log in to your student portal to view your complete breakdown.`,
            createdAt: new Date().toISOString(),
            readBy: []
          }).catch(err => console.error("Database notification creation failed:", err));
        }

        // 2. Ensure questions are available and generate PDF document for email attachment
        let questionsToUse = reportQuestions;
        if ((!questionsToUse || questionsToUse.length === 0) && activeReportResult.examId) {
          try {
            const qSnap = await getDocs(collection(db, 'exams', activeReportResult.examId, 'questions'));
            const fetchedList: Question[] = [];
            qSnap.forEach(d => fetchedList.push({ ...d.data() as Question, id: d.id }));
            if (fetchedList.length > 0) {
              questionsToUse = fetchedList;
            }
          } catch (qErr) {
            console.warn("Could not pre-fetch questions for PDF transcript:", qErr);
          }
        }

        let pdfBase64 = '';
        try {
          const doc = await generateTranscriptPdfDoc(activeReportResult, activeReportStudent, activeReportExam, questionsToUse);
          if (doc) {
            pdfBase64 = doc.output('datauristring');
          }
        } catch (pdfErr) {
          console.warn("Could not generate attached PDF, proceeding with email:", pdfErr);
        }

        // 3. Dispatch official email to student
        if (targetEmail) {
          const matchingStudentProfile = studentRecords.find(
            s => s.email?.toLowerCase().trim() === targetEmail.toLowerCase().trim()
          );
          const resolvedRegNumber = (
            (matchingStudentProfile?.studentId && matchingStudentProfile.studentId !== 'TG-CS-002') ? matchingStudentProfile.studentId :
            (activeReportStudent?.regNumber && activeReportStudent.regNumber !== 'TG-CS-002') ? activeReportStudent.regNumber :
            ((activeReportResult as any)?.studentRegNumber && (activeReportResult as any).studentRegNumber !== 'TG-CS-002') ? (activeReportResult as any).studentRegNumber :
            matchingStudentProfile?.studentId || activeReportStudent?.regNumber || ''
          );
          const resolvedDept = matchingStudentProfile?.department || activeReportStudent?.department || 'General Studies';

          let emailDelivered = false;
          let emailErrorText = '';
          try {
            const transcriptHeaders = await getAuthHeaders(true);
            const emailRes = await fetch('/api/auth/notify-email', {
              method: 'POST',
              headers: transcriptHeaders,
              body: JSON.stringify({
                email: targetEmail,
                name: studentName,
                type: 'transcript_shared',
                courseTitle: examTitle,
                examinationTitle: examTitle,
                score: activeReportResult.score,
                maxScore: activeReportResult.maxScore,
                scorePercent: activeReportResult.percentage.toFixed(1),
                passed: activeReportResult.passed,
                passingScore: passingScore,
                feedback: activeReportResult.feedbackShared || editFeedback || '',
                regNumber: resolvedRegNumber,
                department: resolvedDept,
                resultId: activeReportResult.id,
                studentId: activeReportResult.studentId,
                examId: activeReportResult.examId,
                responses: activeReportResult.responses || {},
                questions: questionsToUse || [],
                pdfBase64: pdfBase64,
                pdfFilename: `${studentName.replace(/[^a-zA-Z0-9_-]/g, '_')}_CBT_Official_Transcript.pdf`,
                idempotencyKey: `transcript_${activeReportResult.id}`
              })
            });
            const emailData = await emailRes.json().catch(() => null);
            fetchEmailLogs();
            if (emailRes.ok && emailData?.status === 'success') {
              emailDelivered = true;
            } else {
              emailErrorText = emailData?.error || emailData?.message || 'Email delivery failed';
            }
          } catch (netErr: any) {
            emailErrorText = netErr.message || 'Network error';
          }

          if (emailDelivered) {
            alert(`Transcript shared and successfully delivered to student email (${targetEmail})!`);
          } else {
            alert(`Transcript shared and released to student portal! (Email delivery failed: ${emailErrorText || 'Check SMTP configuration'})`);
          }
        } else {
          alert('Transcript shared and released to student portal! (Note: No student email found on record to dispatch email)');
        }
      } else {
        alert('Transcript access restricted.');
      }
    } catch (err: any) {
      alert('Error sharing transcript: ' + err.message);
    } finally {
      setIsSharingTranscript(false);
    }
  };

  const handleDownloadReportPdf = async () => {
    if (!activeReportResult) return;
    try {
      const doc = await generateTranscriptPdfDoc(activeReportResult, activeReportStudent, activeReportExam, reportQuestions);
      if (doc) {
        doc.save(`${activeReportResult.studentId || 'STUDENT'}_CBT_Official_Transcript.pdf`);
      } else {
        alert("Failed to build PDF transcript document.");
      }
    } catch (err: any) {
      alert("Failed to download PDF transcript: " + err.message);
    }
  };

  // EXPORT CSV: Get Daily Reports (combining attendance check-ins + cbt performance metrics)
  const downloadDailyOperationalCSV = () => {
    const dailySubmissions = results.filter(r => r.submittedAt && r.submittedAt.startsWith(reportDate));
    const dailyAttendance = attendance.filter(a => a.date === reportDate);

    const headers = ['Record Type', 'Student Name', 'Student Email', 'Exam / Checked In', 'Score Gained', 'Percentage Achievement', 'Status/Time', 'Transcript Shared'];
    
    const rows: string[][] = [];

    // Add attendance rows
    dailyAttendance.forEach(a => {
      rows.push([
        'ATTENDANCE CHECK-IN',
        a.studentName,
        a.studentEmail,
        `Signed Date: ${a.date}`,
        'N/A',
        'N/A',
        `In at ${a.signInTime} (${a.status.toUpperCase()})`,
        'N/A'
      ]);
    });

    // Add exam result rows
    dailySubmissions.forEach(r => {
      rows.push([
        'CBT EXAM SUBMISSION',
        r.studentName,
        r.studentEmail,
        r.examTitle,
        `${r.score} / ${r.maxScore}`,
        `${r.percentage.toFixed(1)}%`,
        r.passed ? 'PASSED' : 'FAILED',
        r.isTranscriptShared ? 'SHARED' : 'RESTRICTED'
      ]);
    });

    if (rows.length === 0) {
      alert('No database check-ins or submissions recorded for ' + reportDate);
      return;
    }

    const csvContent = "data:text/csv;charset=utf-8," 
      + [headers.join(','), ...rows.map(e => e.map(val => `"${val}"`).join(","))].join("\n");
    const encodedUri = encodeURI(csvContent);
    const link = document.createElement("a");
    link.setAttribute("href", encodedUri);
    link.setAttribute("download", `CBT_Daily_Operational_Report_${reportDate}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  // Real-time chart mapping calculations
  const getExamPerformanceChartData = () => {
    return exams.map(ex => {
      const examResults = results.filter(r => r.examId === ex.id);
      const totalSub = examResults.length;
      const averageScore = totalSub > 0 
        ? Number((examResults.reduce((acc, curr) => acc + curr.percentage, 0) / totalSub).toFixed(1))
        : 0;
      return {
        name: ex.title.substring(0, 15) + (ex.title.length > 15 ? '...' : ''),
        'Average Score %': averageScore,
        'Submissions': totalSub
      };
    });
  };

  const getPassFailDistribution = () => {
    const passed = results.filter(r => r.passed).length;
    const failed = results.filter(r => !r.passed).length;
    return [
      { name: 'Passed', value: passed, color: '#10b981' },
      { name: 'Failed', value: failed, color: '#ef4444' }
    ];
  };

  // Active Report Generation data
  const activeReportResult = results.find(
    r => r.studentId === reportStudentId && r.examId === reportExamId
  );
  const activeReportStudent = students.find(s => s.uid === reportStudentId);
  const activeReportExam = exams.find(e => e.id === reportExamId);

  // Synchronize score/feedback edits when report result changes
  useEffect(() => {
    if (activeReportResult) {
      setEditScore(activeReportResult.score);
      setEditFeedback(activeReportResult.feedbackShared || '');
    } else {
      setEditScore(0);
      setEditFeedback('');
    }
  }, [reportStudentId, reportExamId, activeReportResult]);

  // Real-time admin detail
  const activeAdminDetail = allAdmins.find(a => a.uid === adminUser.uid) || adminUser;

  // Sync dashboardSchoolFilter for non-super admins when activeAdminDetail changes
  useEffect(() => {
    const isSuper = isSuperAdminEmail(adminUser.email);
    if (!isSuper && activeAdminDetail?.schoolId) {
      setDashboardSchoolFilter(activeAdminDetail.schoolId);
    }
  }, [activeAdminDetail?.schoolId, adminUser.email]);

  // Filter registered students based on admin role and school categorization
  const visibleStudentRecords = (() => {
    if (isSuperAdminEmail(adminUser.email)) {
      return studentRecords;
    }
    if (activeAdminDetail.schoolId) {
      return studentRecords.filter(r => r.schoolId === activeAdminDetail.schoolId);
    }
    return studentRecords.filter(r => r.registeredByAdminId === adminUser.uid);
  })();

  const visibleStudents = (() => {
    if (isSuperAdminEmail(adminUser.email)) {
      return students;
    }
    if (activeAdminDetail.schoolId) {
      return students.filter(s => s.schoolId === activeAdminDetail.schoolId);
    }
    return students.filter(s => {
      // Direct association
      if (s.registeredByAdminId === adminUser.uid) return true;
      // Or linked by email to a student profile registered by this admin
      const hasMatchingProfile = studentRecords.some(
        r => r.email.toLowerCase() === s.email.toLowerCase() && r.registeredByAdminId === adminUser.uid
      );
      if (hasMatchingProfile) return true;
      
      // If it doesn't match a profile of ANY admin, should this subadmin see it?
      const belongsToAnotherAdmin = studentRecords.some(
        r => r.email.toLowerCase() === s.email.toLowerCase() && r.registeredByAdminId && r.registeredByAdminId !== adminUser.uid
      );
      return !belongsToAnotherAdmin;
    });
  })();

  // Filter students roster
  const filteredStudents = visibleStudents.filter(s => {
    const q = searchTerm.toLowerCase();
    return (
      (s.name || '').toLowerCase().includes(q) || 
      (s.email || '').toLowerCase().includes(q) ||
      (s.regNumber || '').toLowerCase().includes(q)
    );
  });

  // Filter Student Records (from "students" collection)
  const filteredStudentRecords = visibleStudentRecords.filter(r => {
    const q = studentSearchQuery.toLowerCase();
    return (
      (r.fullName || '').toLowerCase().includes(q) ||
      (r.email || '').toLowerCase().includes(q) ||
      (r.studentId || r.regNumber || '').toLowerCase().includes(q) ||
      (r.department || r.level || '').toLowerCase().includes(q) ||
      (r.phone || '').includes(studentSearchQuery)
    );
  });

  // Filter attendances by selected date (or all dates), role, and search
  const dateAttendance = attendance.filter(a => a.date === attendanceDate);
  const activeAttendanceBase = showAllAttendanceDates ? attendance : dateAttendance;
  const studentAttendanceCount = activeAttendanceBase.filter(a => a.userType !== 'staff' && a.role !== 'staff').length;
  const staffAttendanceCount = activeAttendanceBase.filter(a => a.userType === 'staff' || a.role === 'staff').length;

  const filteredAttendance = activeAttendanceBase.filter(a => {
    const isStaff = a.userType === 'staff' || a.role === 'staff';
    if (attendanceRoleFilter === 'students' && isStaff) return false;
    if (attendanceRoleFilter === 'staff' && !isStaff) return false;

    if (attendanceSearchQuery.trim()) {
      const q = attendanceSearchQuery.toLowerCase();
      const matchName = a.studentName?.toLowerCase().includes(q);
      const matchEmail = a.studentEmail?.toLowerCase().includes(q);
      const matchId = (a.staffId || a.regNumber || a.studentId || '')?.toLowerCase().includes(q);
      const matchDept = (a.department || a.jobPosition || '')?.toLowerCase().includes(q);
      return matchName || matchEmail || matchId || matchDept;
    }
    return true;
  });

  return (
    <div id="admin-root" className="flex h-screen w-screen overflow-hidden bg-slate-50 font-sans text-slate-900 relative">
      
      {/* Mobile Drawer Backdrop Overlay */}
      {isMobileSidebarOpen && (
        <div 
          onClick={() => setIsMobileSidebarOpen(false)} 
          className="fixed inset-0 bg-slate-950/60 backdrop-blur-xs z-35 md:hidden transition-opacity cursor-pointer"
          id="mobile-sidebar-backdrop"
        />
      )}

      {/* Sidebar navigation */}
      <aside className={`fixed md:static inset-y-0 left-0 z-40 w-60 flex-shrink-0 bg-slate-900 text-slate-300 flex flex-col h-full border-r border-slate-850 transition-transform duration-300 ease-in-out ${
        isMobileSidebarOpen ? 'translate-x-0' : '-translate-x-full md:translate-x-0'
      }`}>
        <div className="p-4 border-b border-slate-800 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <img 
              src={logoUrl} 
              alt="Logo" 
              className="h-10 w-10 object-contain"
              referrerPolicy="no-referrer"
            />
            <div>
              <h1 className="text-xs font-black text-white tracking-tight leading-none">
                TONYGISTS <span className="text-amber-400 font-extrabold">Smart Test Hub</span>
              </h1>
              <span className="text-[8px] text-slate-500 font-bold tracking-wider block uppercase mt-1 leading-none">Admin Workspace</span>
            </div>
          </div>
          {/* Close Sidebar Button on Phone */}
          <button
            onClick={() => setIsMobileSidebarOpen(false)}
            className="md:hidden text-slate-400 hover:text-white p-1 rounded-md hover:bg-slate-800 transition cursor-pointer"
            title="Close Drawer"
          >
            <XCircle className="h-4 w-4" />
          </button>
        </div>

        <nav className="flex-1 p-4 space-y-1 overflow-y-auto" id="admin-nav">
          <div className="text-[10px] font-semibold text-slate-500 uppercase tracking-wider mb-2 px-2">Management</div>
          
          <button
            onClick={() => selectTab('overview')}
            className={`w-full flex items-center space-x-3 px-3 py-2 rounded-md text-xs font-semibold tracking-wide transition-colors cursor-pointer ${
              activeTab === 'overview' ? 'bg-slate-800 text-white shadow-sm' : 'text-slate-400 hover:bg-slate-800/60 hover:text-white'
            }`}
          >
            <BookMarked className="w-4 h-4 opacity-70" />
            <span>Dashboard</span>
          </button>

          <button
            id="tab-exams"
            onClick={() => selectTab('exams')}
            className={`w-full flex items-center space-x-3 px-3 py-2 rounded-md text-xs font-semibold tracking-wide transition-colors cursor-pointer ${
              activeTab === 'exams' ? 'bg-slate-800 text-white shadow-sm' : 'text-slate-400 hover:bg-slate-800/60 hover:text-white'
            }`}
          >
            <BookOpen className="w-4 h-4 opacity-70" />
            <span>Question Bank</span>
          </button>

          <button
            id="tab-questions-pool"
            onClick={() => selectTab('questionsPool')}
            className={`w-full flex items-center space-x-3 px-3 py-2 rounded-md text-xs font-semibold tracking-wide transition-colors cursor-pointer ${
              activeTab === 'questionsPool' ? 'bg-slate-800 text-white shadow-sm' : 'text-slate-400 hover:bg-slate-800/60 hover:text-white'
            }`}
          >
            <Database className="w-4 h-4 opacity-70" />
            <span>Questions Pool</span>
          </button>

          <button
            id="tab-students"
            onClick={() => selectTab('students')}
            className={`w-full flex items-center space-x-3 px-3 py-2 rounded-md text-xs font-semibold tracking-wide transition-colors cursor-pointer ${
              activeTab === 'students' ? 'bg-slate-800 text-white shadow-sm' : 'text-slate-400 hover:bg-slate-800/60 hover:text-white'
            }`}
          >
            <Users className="w-4 h-4 opacity-70" />
            <span>Student Database</span>
          </button>

          <button
            id="tab-attendance"
            onClick={() => selectTab('attendance')}
            className={`w-full flex items-center space-x-3 px-3 py-2 rounded-md text-xs font-semibold tracking-wide transition-colors cursor-pointer ${
              activeTab === 'attendance' ? 'bg-slate-800 text-white shadow-sm' : 'text-slate-400 hover:bg-slate-800/60 hover:text-white'
            }`}
          >
            <Clipboard className="w-4 h-4 opacity-70" />
            <span>Attendance &amp; Register</span>
          </button>

          <button
            id="tab-org-staff"
            onClick={() => {
              setOrgStaffSubTab('analytics');
              selectTab('orgStaff');
            }}
            className={`w-full flex items-center space-x-3 px-3 py-2 rounded-md text-xs font-semibold tracking-wide transition-colors cursor-pointer ${
              activeTab === 'orgStaff' && orgStaffSubTab !== 'attendance' ? 'bg-slate-800 text-white shadow-sm' : 'text-slate-400 hover:bg-slate-800/60 hover:text-white'
            }`}
          >
            <Building2 className="w-4 h-4 text-amber-400 opacity-90" />
            <span>Org & Staff Portal</span>
          </button>

          <button
            id="tab-staff-gps-attendance"
            onClick={openStaffGpsAttendance}
            className={`w-full flex items-center space-x-3 px-3 py-2 rounded-md text-xs font-semibold tracking-wide transition-colors cursor-pointer ${
              activeTab === 'orgStaff' && orgStaffSubTab === 'attendance' ? 'bg-slate-800 text-white shadow-sm ring-1 ring-emerald-500/40' : 'text-slate-400 hover:bg-slate-800/60 hover:text-white'
            }`}
          >
            <ShieldCheck className="w-4 h-4 text-emerald-400 opacity-90" />
            <span className="flex-1 text-left">Staff Attendance (GPS)</span>
          </button>

          <div className="text-[10px] font-semibold text-slate-500 uppercase tracking-wider mt-6 mb-2 px-2">Analytics</div>

          <button
            id="tab-analytics"
            onClick={() => selectTab('analytics')}
            className={`w-full flex items-center space-x-3 px-3 py-2 rounded-md text-xs font-semibold tracking-wide transition-colors cursor-pointer ${
              activeTab === 'analytics' ? 'bg-slate-800 text-white shadow-sm' : 'text-slate-400 hover:bg-slate-800/60 hover:text-white'
            }`}
          >
            <BarChart2 className="w-4 h-4 opacity-70" />
            <span>Live Monitor</span>
          </button>

          <button
            id="tab-classroom-monitor"
            onClick={() => selectTab('classroomMonitor')}
            className={`w-full flex items-center space-x-3 px-3 py-2 rounded-md text-xs font-semibold tracking-wide transition-colors cursor-pointer ${
              activeTab === 'classroomMonitor' ? 'bg-slate-800 text-white shadow-sm' : 'text-slate-400 hover:bg-slate-800/60 hover:text-white'
            }`}
          >
            <Video className="w-4 h-4 text-emerald-400 opacity-90" />
            <span>Classroom Monitor</span>
            <span className="ml-auto bg-emerald-500/20 text-emerald-400 text-[8px] font-black px-1.5 py-0.5 rounded uppercase">Live</span>
          </button>

          <button
            id="tab-reports"
            onClick={() => selectTab('reports')}
            className={`w-full flex items-center space-x-3 px-3 py-2 rounded-md text-xs font-semibold tracking-wide transition-colors cursor-pointer ${
              activeTab === 'reports' ? 'bg-slate-800 text-white shadow-sm' : 'text-slate-400 hover:bg-slate-800/60 hover:text-white'
            }`}
          >
            <Printer className="w-4 h-4 opacity-70" />
            <span>Reports</span>
          </button>

          <button
            id="tab-backup-restore"
            onClick={() => selectTab('backupRestore')}
            className={`w-full flex items-center space-x-3 px-3 py-2 rounded-md text-xs font-semibold tracking-wide transition-colors cursor-pointer ${
              activeTab === 'backupRestore' ? 'bg-slate-800 text-white shadow-sm' : 'text-slate-400 hover:bg-slate-800/60 hover:text-white'
            }`}
          >
            <Upload className="w-4 h-4 text-emerald-400 opacity-80" />
            <span>Import Backup</span>
          </button>

          <button
            id="tab-notifications"
            onClick={() => selectTab('notifications')}
            className={`w-full flex items-center space-x-3 px-3 py-2 rounded-md text-xs font-semibold tracking-wide transition-colors cursor-pointer ${
              activeTab === 'notifications' ? 'bg-slate-800 text-white shadow-sm' : 'text-slate-400 hover:bg-slate-800/60 hover:text-white'
            }`}
          >
            <Bell className="w-4 h-4 text-amber-400 opacity-80" />
            <span>Send Notifications</span>
          </button>

          <button
            id="tab-countdowns"
            onClick={() => selectTab('countdowns')}
            className={`w-full flex items-center space-x-3 px-3 py-2 rounded-md text-xs font-semibold tracking-wide transition-colors cursor-pointer ${
              activeTab === 'countdowns' ? 'bg-slate-800 text-white shadow-sm' : 'text-slate-400 hover:bg-slate-800/60 hover:text-white'
            }`}
          >
            <Clock className="w-4 h-4 text-pink-400 opacity-90" />
            <span>Countdown Manager</span>
          </button>

          <button
            id="tab-popups"
            onClick={() => selectTab('popups')}
            className={`w-full flex items-center space-x-3 px-3 py-2 rounded-md text-xs font-semibold tracking-wide transition-colors cursor-pointer ${
              activeTab === 'popups' ? 'bg-slate-800 text-white shadow-sm' : 'text-slate-400 hover:bg-slate-800/60 hover:text-white'
            }`}
          >
            <Megaphone className="w-4 h-4 text-amber-400 opacity-90" />
            <span>Popup Management</span>
          </button>

          {isSuperAdminEmail(adminUser.email) && (
            <>
              <button
                id="tab-forms-management"
                onClick={() => selectTab('formsManagement')}
                className={`w-full flex items-center space-x-3 px-3 py-2 rounded-md text-xs font-semibold tracking-wide transition-colors cursor-pointer ${
                  activeTab === 'formsManagement' ? 'bg-slate-800 text-white shadow-sm' : 'text-slate-400 hover:bg-slate-800/60 hover:text-white'
                }`}
              >
                <ClipboardList className="w-4 h-4 text-sky-400" />
                <span>Forms Management</span>
              </button>

              <button
                id="tab-access-pins"
                onClick={() => selectTab('accessPins')}
                className={`w-full flex items-center space-x-3 px-3 py-2 rounded-md text-xs font-semibold tracking-wide transition-colors cursor-pointer ${
                  activeTab === 'accessPins' ? 'bg-slate-800 text-white shadow-sm' : 'text-slate-400 hover:bg-slate-800/60 hover:text-white'
                }`}
              >
                <Key className="w-4 h-4 text-amber-400" />
                <span>Access PIN Management</span>
              </button>

              <button
                id="tab-candidates-admin"
                onClick={() => selectTab('candidatesAdmin')}
                className={`w-full flex items-center space-x-3 px-3 py-2 rounded-md text-xs font-semibold tracking-wide transition-colors cursor-pointer ${
                  activeTab === 'candidatesAdmin' ? 'bg-slate-800 text-white shadow-sm' : 'text-slate-400 hover:bg-slate-800/60 hover:text-white'
                }`}
              >
                <UserCheck className="w-4 h-4 text-violet-400" />
                <span>Candidate Management</span>
              </button>

              <button
                id="tab-super-admin"
                onClick={() => selectTab('superAdmin')}
                className={`w-full flex items-center space-x-3 px-3 py-2 rounded-md text-xs font-semibold tracking-wide transition-colors cursor-pointer ${
                  activeTab === 'superAdmin' ? 'bg-slate-800 text-white shadow-sm' : 'text-slate-400 hover:bg-slate-800/60 hover:text-white'
                }`}
              >
                <ShieldCheck className="w-4 h-4 text-emerald-400 animate-pulse" />
                <span>Super Admin Area</span>
              </button>

              <button
                id="tab-r2-storage"
                onClick={() => selectTab('r2Storage')}
                className={`w-full flex items-center space-x-3 px-3 py-2 rounded-md text-xs font-semibold tracking-wide transition-colors cursor-pointer ${
                  activeTab === 'r2Storage' ? 'bg-slate-800 text-white shadow-sm ring-1 ring-orange-500/40' : 'text-slate-400 hover:bg-slate-800/60 hover:text-white'
                }`}
              >
                <Cloud className="w-4 h-4 text-orange-400" />
                <span>Cloudflare D1 & R2</span>
              </button>

              <button
                id="tab-school-fees"
                onClick={() => selectTab('schoolFees')}
                className={`w-full flex items-center space-x-3 px-3 py-2 rounded-md text-xs font-semibold tracking-wide transition-colors cursor-pointer ${
                  activeTab === 'schoolFees' ? 'bg-slate-800 text-white shadow-sm ring-1 ring-amber-500/40' : 'text-slate-400 hover:bg-slate-800/60 hover:text-white'
                }`}
              >
                <CreditCard className="w-4 h-4 text-amber-400" />
                <span>School Fees & Bursary</span>
              </button>
            </>
          )}
        </nav>

        {/* Server status indicator box */}
        <div className="p-4 border-t border-slate-800 text-[10px]">
          <div className="bg-slate-800 rounded p-3 space-y-2">
            <div className="flex items-center justify-between">
              <span className="opacity-70">Server Load</span>
              <span className="text-blue-400 font-semibold font-mono">Stable</span>
            </div>
            <div className="w-full bg-slate-700 h-1 rounded-full overflow-hidden">
              <div className="bg-blue-500 h-full w-1/3"></div>
            </div>
            <div className="text-[9px] text-slate-500 truncate pt-1 border-t border-slate-700/50">
              User: {adminUser.email}
            </div>
          </div>
          
          <button
            id="btn-admin-logout"
            onClick={onLogout}
            className="w-full mt-3 flex items-center justify-center gap-2 py-1.5 border border-slate-700 rounded text-slate-400 hover:text-white hover:bg-slate-800 transition text-[10px] font-bold cursor-pointer"
          >
            <LogOut className="h-3 w-3" />
            <span>Exit Dashboard</span>
          </button>
        </div>
      </aside>

      {/* Main content wrapper matching layout parameters */}
      <main className="flex-1 flex flex-col min-w-0 h-full">
        {/* Top Header */}
        <header className="h-14 bg-white border-b border-slate-200 flex items-center justify-between px-6 flex-shrink-0">
          <div className="flex items-center space-x-2 md:space-x-4">
            {/* Mobile Go Back / Exit Button */}
            <button
              onClick={onLogout}
              className="md:hidden flex items-center gap-1 px-2.5 py-1.5 bg-slate-900 hover:bg-slate-800 text-white rounded-lg text-xs font-bold transition-all shadow-sm cursor-pointer"
              title="Go Back / Exit Dashboard"
              id="mobile-admin-back-btn"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              <span>Go Back</span>
            </button>

            {/* Mobile Sidebar Trigger (Menu icon) */}
            <button
              onClick={() => setIsMobileSidebarOpen(true)}
              className="md:hidden flex items-center justify-center p-1.5 border border-slate-200 text-slate-500 hover:text-slate-800 hover:bg-slate-50 rounded-lg transition-colors cursor-pointer"
              title="Toggle Workspace Sidebar"
              id="mobile-admin-drawer-toggle"
            >
              <Menu className="h-4 w-4" />
            </button>

            <span className="text-xs text-slate-500 font-medium hidden xs:inline sm:inline">Admin Panel / {activeTab.charAt(0).toUpperCase() + activeTab.slice(1)}</span>
            <span className="px-2 py-0.5 rounded bg-green-100 text-green-700 text-[10px] font-semibold uppercase tracking-wider hidden md:inline">Active Session</span>
          </div>
          <div className="flex items-center space-x-3 md:space-x-6">
            <div className="relative hidden sm:block">
              <span className="absolute -top-1 -right-1 w-2.5 h-2.5 bg-red-500 rounded-full border-2 border-white"></span>
              <span className="text-slate-400 text-xs font-semibold">🔔 System Sync</span>
            </div>
            <div className="flex items-center space-x-2 md:space-x-3 pl-3 md:pl-6 border-l border-slate-200">
              <div className="text-right hidden sm:block">
                <div className="text-xs font-bold text-slate-800 line-clamp-1">{adminUser.name}</div>
                <div className="text-[10px] text-slate-400 line-clamp-1">{adminUser.email}</div>
              </div>
              <div className="w-8 h-8 rounded-full bg-slate-200 flex items-center justify-center font-extrabold text-slate-700 text-xs border border-slate-300 flex-shrink-0" title={`${adminUser.name} (${adminUser.email})`}>
                {adminUser.name.charAt(0).toUpperCase()}
              </div>
              
              <button
                id="header-admin-logout"
                onClick={onLogout}
                className="flex items-center gap-1.5 px-3 py-1.5 bg-rose-600 hover:bg-rose-700 text-white rounded-lg text-xs font-bold transition-all shadow-sm cursor-pointer"
                title="Log Out"
              >
                <LogOut className="h-3.5 w-3.5" />
                <span className="hidden xs:inline">Log Out</span>
              </button>
            </div>
          </div>
        </header>

        {loading ? (
          <div className="flex-1 flex items-center justify-center bg-slate-50">
            <div className="text-center">
              <RefreshCw className="h-8 w-8 text-neutral-600 animate-spin mx-auto mb-2" />
              <p className="text-neutral-500 font-mono text-xs">Synchronizing state databases...</p>
            </div>
          </div>
        ) : (
          <div className="flex-1 overflow-y-auto p-6 space-y-6 bg-slate-50" id="tab-viewport">
            
            {/* ORG & STAFF MANAGEMENT PORTAL TAB */}
            {activeTab === 'orgStaff' && (
              <OrgStaffManagement
                adminUser={adminUser as CBTUser}
                currentOrgCategory={orgCategory}
                onUpdateCategory={(cat) => setOrgCategory(cat)}
                initialTab={orgStaffSubTab}
                onTabChange={(cat) => setOrgStaffSubTab(cat)}
              />
            )}

            {/* 1. OVERVIEW DASHBOARD TAB */}
            {activeTab === 'overview' && (
              <div className="space-y-6" id="overview-viewport">
                <DashboardGreetingCard
                  id="admin-dashboard-greeting-card"
                  userName={adminUser?.name}
                  fallbackName="Admin"
                  subtitle="Here is a quick snapshot of the computer-based testing metrics today."
                />

                {!loading && (exams.length === 0 || visibleStudents.length === 0 || dbSyncWarning || restoreMsg || restoreError) && (
                  <div className={`p-4 rounded-2xl border shadow-sm flex flex-col sm:flex-row sm:items-center justify-between gap-4 ${
                    restoreMsg && !dbSyncWarning && exams.length > 0
                      ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                      : 'bg-amber-50 border-amber-300 text-amber-950'
                  }`}>
                    <div className="flex items-start gap-3">
                      <Database className="w-5 h-5 mt-0.5 shrink-0 text-amber-700" />
                      <div>
                        <p className="font-semibold text-sm">
                          {dbSyncWarning
                            ? dbSyncWarning
                            : restoreMsg
                            ? restoreMsg
                            : 'Platform database records are not yet reflected in this dashboard view.'}
                        </p>
                        {restoreError && (
                          <p className="text-xs text-rose-700 mt-1 font-medium">{restoreError}</p>
                        )}
                      </div>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => refreshAllSnapshotListeners()}
                        className="px-3 py-2 rounded-lg text-xs font-semibold border border-amber-300 bg-white text-amber-900 hover:bg-amber-100 transition inline-flex items-center gap-1.5"
                      >
                        <RefreshCw className="w-3.5 h-3.5" />
                        Retry Sync
                      </button>
                      <button
                        type="button"
                        disabled={isRestoring}
                        onClick={handleRestoreCanonicalDatabase}
                        className="px-3.5 py-2 rounded-lg text-xs font-semibold bg-neutral-900 text-white hover:bg-neutral-800 disabled:opacity-60 transition inline-flex items-center gap-1.5"
                      >
                        <Database className="w-3.5 h-3.5" />
                        {isRestoring ? 'Restoring Records...' : 'Restore All Platform Records Now'}
                      </button>
                    </div>
                  </div>
                )}

                {/* Scorecards */}
                <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
                  <div className="bg-white p-4 rounded-xl border border-neutral-200 shadow-sm relative group">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-semibold text-neutral-500 uppercase tracking-wider block">Total Registered Students</span>
                      <OpenInNewTabLink to="/admin/students" iconOnly size="xs" />
                    </div>
                    <div className="flex items-center justify-between mt-1">
                      <span id="stat-students-count" className="text-2xl font-bold text-neutral-900 block">{visibleStudents.length}</span>
                      <OpenInNewTabLink to="/admin/students" label="Open" size="xs" />
                    </div>
                  </div>
                  <div className="bg-white p-4 rounded-xl border border-neutral-200 shadow-sm relative group">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-semibold text-neutral-500 uppercase tracking-wider block">Available Exams</span>
                      <OpenInNewTabLink to="/admin/assessments" iconOnly size="xs" />
                    </div>
                    <div className="flex items-center justify-between mt-1">
                      <span id="stat-exams-count" className="text-2xl font-bold text-neutral-900 block">{exams.length}</span>
                      <OpenInNewTabLink to="/admin/assessments" label="Open" size="xs" />
                    </div>
                  </div>
                  <div className="bg-white p-4 rounded-xl border border-neutral-200 shadow-sm relative group">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-semibold text-neutral-500 uppercase tracking-wider block">Active Sign-ins Today</span>
                      <OpenInNewTabLink to="/admin/attendance" iconOnly size="xs" />
                    </div>
                    <div className="flex items-center justify-between mt-1">
                      <span id="stat-active-attendance" className="text-2xl font-bold text-emerald-600 block">{dateAttendance.length}</span>
                      <OpenInNewTabLink to="/admin/attendance" label="Open" size="xs" />
                    </div>
                    <div className="text-[10px] text-slate-400 font-mono mt-0.5">
                      {dateAttendance.filter(a => a.userType !== 'staff' && a.role !== 'staff').length} students &bull; {dateAttendance.filter(a => a.userType === 'staff' || a.role === 'staff').length} staff ({attendance.length} total logs)
                    </div>
                  </div>
                  <div className="bg-white p-4 rounded-xl border border-neutral-200 shadow-sm relative group">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-semibold text-neutral-500 uppercase tracking-wider block">Completed Submissions</span>
                      <OpenInNewTabLink to="/admin/results" iconOnly size="xs" />
                    </div>
                    <div className="flex items-center justify-between mt-1">
                      <span id="stat-results-count" className="text-2xl font-bold text-neutral-950 block">{results.length}</span>
                      <OpenInNewTabLink to="/admin/results" label="Open" size="xs" />
                    </div>
                  </div>
                </div>

                {/* Extended Real Inventory Scorecards */}
                <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
                  <div className="bg-white p-4 rounded-xl border border-neutral-200 shadow-sm relative group">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-semibold text-neutral-500 uppercase tracking-wider block">Active Staff</span>
                      <OpenInNewTabLink to="/admin/staff" iconOnly size="xs" />
                    </div>
                    <div className="flex items-center justify-between mt-1">
                      <span id="stat-staff-count" className="text-2xl font-bold text-indigo-700 block">
                        {allStaff.filter((s) => s.status !== 'inactive').length}
                      </span>
                      <OpenInNewTabLink to="/admin/staff" label="Open" size="xs" />
                    </div>
                    <div className="text-[10px] text-slate-400 font-mono mt-0.5">
                      {allStaff.length} total staff records
                    </div>
                  </div>

                  <div className="bg-white p-4 rounded-xl border border-neutral-200 shadow-sm relative group">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-semibold text-neutral-500 uppercase tracking-wider block">Access PIN Inventory</span>
                      <OpenInNewTabLink to="/admin/pins" iconOnly size="xs" />
                    </div>
                    <div className="flex items-center justify-between mt-1">
                      <span id="stat-pins-count" className="text-2xl font-bold text-amber-600 block">{accessPins.length}</span>
                      <OpenInNewTabLink to="/admin/pins" label="Open" size="xs" />
                    </div>
                    <div className="text-[10px] text-slate-400 font-mono mt-0.5">
                      {accessPins.filter((p) => p.status === 'active').length} active PINs
                    </div>
                  </div>

                  <div className="bg-white p-4 rounded-xl border border-neutral-200 shadow-sm relative group">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-semibold text-neutral-500 uppercase tracking-wider block">Certificates &amp; Transcripts</span>
                      <OpenInNewTabLink to="/admin/certificates" iconOnly size="xs" />
                    </div>
                    <div className="flex items-center justify-between mt-1">
                      <span id="stat-certificates-count" className="text-2xl font-bold text-emerald-700 block">{certificates.length}</span>
                      <OpenInNewTabLink to="/admin/certificates" label="Open" size="xs" />
                    </div>
                    <div className="text-[10px] text-slate-400 font-mono mt-0.5">
                      Verified registry records
                    </div>
                  </div>

                  <div className="bg-white p-4 rounded-xl border border-neutral-200 shadow-sm relative group">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-semibold text-neutral-500 uppercase tracking-wider block">Uploaded R2 Media</span>
                      <OpenInNewTabLink to="/admin/storage" iconOnly size="xs" />
                    </div>
                    <div className="flex items-center justify-between mt-1">
                      <span id="stat-r2-media-count" className="text-2xl font-bold text-slate-900 block">
                        {r2MediaCount !== null ? r2MediaCount : '—'}
                      </span>
                      <OpenInNewTabLink to="/admin/storage" label="Open" size="xs" />
                    </div>
                    <div className="text-[10px] text-slate-400 font-mono mt-0.5 truncate">
                      Bucket: tonygists-smart-test-hubtonygists2gmail
                    </div>
                  </div>
                </div>

                <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                  {/* Recent exam score listings */}
                  <div className="bg-white p-6 rounded-2xl border border-neutral-200 shadow-sm">
                    <div className="flex justify-between items-center mb-4">
                      <h3 className="font-bold text-neutral-900">Recent Test Submissions</h3>
                      <button onClick={() => setActiveTab('analytics')} className="text-xs font-semibold text-neutral-600 hover:underline">View Analytics</button>
                    </div>
                    {results.length === 0 ? (
                      <p className="text-sm text-neutral-500 text-center py-6 font-mono">No submissions recorded yet.</p>
                    ) : (
                      <div className="overflow-x-auto">
                        <table className="w-full text-left text-sm">
                          <thead>
                            <tr className="border-b border-neutral-100 text-neutral-500">
                              <th className="pb-2 font-semibold">Student</th>
                              <th className="pb-2 font-semibold">Exam</th>
                              <th className="pb-2 font-semibold text-right flex-1">Score</th>
                              {isSuperAdminEmail(adminUser?.email) && (
                                <th className="pb-2 font-semibold text-right w-12">Action</th>
                              )}
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-neutral-50 bg-white">
                            {results.slice(0, 5).map((res) => (
                              <tr key={res.id || res.id}>
                                <td className="py-2.5 font-medium">{res.studentName}</td>
                                <td className="py-2.5 text-neutral-600">{res.examTitle}</td>
                                <td className="py-2.5 text-right font-semibold text-neutral-900">
                                  {res.score}/{res.maxScore} ({res.percentage.toFixed(0)}%)
                                </td>
                                {isSuperAdminEmail(adminUser?.email) && (
                                  <td className="py-2.5 text-right">
                                    <button
                                      onClick={() => handleDeleteSubmission(res.id || '', res.studentName)}
                                      className="text-rose-500 hover:text-rose-700 p-1 hover:bg-rose-50 rounded cursor-pointer transition-colors"
                                      title="Delete Submission permanent record"
                                    >
                                      <Trash2 className="h-3.5 w-3.5 inline-block" />
                                    </button>
                                  </td>
                                )}
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </div>

                  {/* Quick actions panel */}
                  <div className="bg-white p-6 rounded-2xl border border-neutral-200 shadow-sm space-y-4">
                    <h3 className="font-bold text-neutral-900">Administrator Actions</h3>
                    <div className="grid grid-cols-2 gap-3">
                      <button
                        onClick={() => { setActiveTab('exams'); setShowAddExam(true); }}
                        className="py-3 px-4 bg-neutral-950 hover:bg-neutral-900 text-white rounded-xl text-xs font-semibold flex flex-col justify-between items-start h-24 hover:shadow transition"
                      >
                        <Plus className="h-5 w-5 mb-2" />
                        <span>Create Objective Exam</span>
                      </button>

                      <button
                        onClick={() => { setActiveTab('students'); setShowAddStudent(true); }}
                        className="py-3 px-4 border border-neutral-200 hover:bg-neutral-50 text-neutral-800 rounded-xl text-xs font-semibold flex flex-col justify-between items-start h-24 hover:shadow transition"
                      >
                        <UserPlus className="h-5 w-5 mb-2 text-neutral-500" />
                        <span>Add Student Manually</span>
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            )}

            {/* Stands alone Questions Pool Manager */}
            {activeTab === 'questionsPool' && (
              <div className="space-y-6" id="questions-pool-viewport">
                <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3">
                  <div>
                    <h1 className="text-2xl font-bold text-neutral-900">Questions Pool (Root Database)</h1>
                    <p className="text-neutral-500 text-sm">Standalone repository for managing general multiple choice exam questions.</p>
                  </div>
                  <button
                    onClick={() => {
                      setEditingPoolQuestion(null);
                      setPoolSubject('');
                      setPoolText('');
                      setPoolOptA('');
                      setPoolOptB('');
                      setPoolOptC('');
                      setPoolOptD('');
                      setPoolCorrect('A');
                      setPoolFormMsg('');
                      setShowAddPoolQuestion(!showAddPoolQuestion);
                    }}
                    className="flex items-center space-x-2 px-4 py-2 bg-slate-900 text-white rounded-lg text-xs font-semibold hover:bg-slate-800 transition"
                  >
                    <Plus className="h-4 w-4" />
                    <span>{showAddPoolQuestion ? 'Close Form' : 'Add Standalone Question'}</span>
                  </button>
                </div>

                {poolFormMsg && (
                  <div className={`p-4 rounded-xl text-xs font-medium border ${
                    poolFormMsg.includes('failed') || poolFormMsg.includes('required')
                      ? 'bg-red-50 text-red-800 border-red-100'
                      : 'bg-emerald-50 text-emerald-800 border-emerald-100'
                  }`}>
                    {poolFormMsg}
                  </div>
                )}

                {/* Add / Edit Question Form */}
                {showAddPoolQuestion && (
                  <div className="bg-white p-6 rounded-xl border border-neutral-200 shadow-sm animate-fadeIn">
                    <h2 className="text-sm font-bold text-neutral-900 mb-4 flex items-center gap-2">
                      <Database className="h-4 w-4 text-slate-500" />
                      {editingPoolQuestion ? 'Edit Standalone Question' : 'Add Standalone Question'}
                    </h2>
                    <form onSubmit={handleSavePoolQuestion} className="space-y-4">
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                        <div>
                          <label className="block text-[11px] font-bold text-neutral-500 uppercase tracking-wider mb-1">
                            Subject / Topic <span className="text-red-500">*</span>
                          </label>
                          <input
                            type="text"
                            value={poolSubject}
                            onChange={(e) => setPoolSubject(e.target.value)}
                            placeholder="e.g., Chemistry, Mathematics, English"
                            className="w-full px-3 py-2 border border-neutral-200 rounded-lg text-xs focus:ring-1 focus:ring-slate-900 focus:outline-none"
                            required
                          />
                        </div>

                        <div>
                          <label className="block text-[11px] font-bold text-neutral-500 uppercase tracking-wider mb-1">
                            Correct Option / Answer Key <span className="text-red-500">*</span>
                          </label>
                          <select
                            value={poolCorrect}
                            onChange={(e) => setPoolCorrect(e.target.value as 'A' | 'B' | 'C' | 'D')}
                            className="w-full px-3 py-2 border border-neutral-200 rounded-lg text-xs focus:ring-1 focus:ring-slate-900 focus:outline-none"
                            required
                          >
                            <option value="A">Option A</option>
                            <option value="B">Option B</option>
                            <option value="C">Option C</option>
                            <option value="D">Option D</option>
                          </select>
                        </div>
                      </div>

                      <div>
                        <label className="block text-[11px] font-bold text-neutral-500 uppercase tracking-wider mb-1">
                          Question Description / Prompt <span className="text-red-500">*</span>
                        </label>
                        <textarea
                          rows={3}
                          value={poolText}
                          onChange={(e) => setPoolText(e.target.value)}
                          placeholder="Type your CBT multiple-choice question here..."
                          className="w-full px-3 py-2 border border-neutral-200 rounded-lg text-xs focus:ring-1 focus:ring-slate-900 focus:outline-none"
                          required
                        />
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                        <div>
                          <label className="block text-[11px] font-bold text-neutral-500 uppercase tracking-wider mb-1">
                            Option A <span className="text-red-500">*</span>
                          </label>
                          <input
                            type="text"
                            value={poolOptA}
                            onChange={(e) => setPoolOptA(e.target.value)}
                            placeholder="Option A description"
                            className="w-full px-3 py-2 border border-neutral-200 rounded-lg text-xs focus:ring-1 focus:ring-slate-900 focus:outline-none"
                            required
                          />
                        </div>

                        <div>
                          <label className="block text-[11px] font-bold text-neutral-500 uppercase tracking-wider mb-1">
                            Option B <span className="text-red-500">*</span>
                          </label>
                          <input
                            type="text"
                            value={poolOptB}
                            onChange={(e) => setPoolOptB(e.target.value)}
                            placeholder="Option B description"
                            className="w-full px-3 py-2 border border-neutral-200 rounded-lg text-xs focus:ring-1 focus:ring-slate-900 focus:outline-none"
                            required
                          />
                        </div>

                        <div>
                          <label className="block text-[11px] font-bold text-neutral-500 uppercase tracking-wider mb-1">
                            Option C <span className="text-red-500">*</span>
                          </label>
                          <input
                            type="text"
                            value={poolOptC}
                            onChange={(e) => setPoolOptC(e.target.value)}
                            placeholder="Option C description"
                            className="w-full px-3 py-2 border border-neutral-200 rounded-lg text-xs focus:ring-1 focus:ring-slate-900 focus:outline-none"
                            required
                          />
                        </div>

                        <div>
                          <label className="block text-[11px] font-bold text-neutral-500 uppercase tracking-wider mb-1">
                            Option D <span className="text-red-500">*</span>
                          </label>
                          <input
                            type="text"
                            value={poolOptD}
                            onChange={(e) => setPoolOptD(e.target.value)}
                            placeholder="Option D description"
                            className="w-full px-3 py-2 border border-neutral-200 rounded-lg text-xs focus:ring-1 focus:ring-slate-900 focus:outline-none"
                            required
                          />
                        </div>
                      </div>

                      <div className="flex justify-end space-x-2 pt-2">
                        <button
                          type="button"
                          onClick={() => {
                            setShowAddPoolQuestion(false);
                            setEditingPoolQuestion(null);
                          }}
                          className="px-4 py-2 border border-neutral-200 text-neutral-700 rounded-lg text-xs font-semibold hover:bg-neutral-50"
                        >
                          Cancel
                        </button>
                        <button
                          type="submit"
                          className="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-lg text-xs font-semibold shadow-sm transition"
                        >
                          {editingPoolQuestion ? 'Update Question' : 'Save Question to Pool'}
                        </button>
                      </div>
                    </form>
                  </div>
                )}

                {/* Filter and Table view */}
                <div className="bg-white rounded-xl border border-neutral-200 shadow-sm overflow-hidden">
                  <div className="p-4 border-b border-neutral-200 flex flex-col sm:flex-row justify-between items-start sm:items-center gap-2">
                    <div className="flex items-center gap-2 w-full sm:max-w-md">
                      <div className="relative flex-1">
                        <Search className="absolute left-3 top-2.5 h-3.5 w-3.5 text-neutral-400" />
                        <input
                          type="text"
                          placeholder="Search pool by subject or question..."
                          value={poolSearch}
                          onChange={(e) => setPoolSearch(e.target.value)}
                          className="w-full pl-9 pr-3 py-2 border border-neutral-200 rounded-lg text-xs focus:ring-1 focus:ring-slate-900 focus:outline-none"
                        />
                      </div>
                      <button
                        type="button"
                        onClick={() => {}}
                        className="flex items-center gap-1.5 px-3.5 py-2 bg-neutral-900 hover:bg-neutral-800 text-white font-bold text-xs rounded-lg transition-all shadow-xs cursor-pointer"
                      >
                        <Search className="h-3.5 w-3.5" />
                        <span>Search</span>
                      </button>
                    </div>
                    <div className="text-[10px] font-mono text-neutral-500">
                      Total pool questions: <strong className="text-slate-800">{poolQuestions.length}</strong>
                    </div>
                  </div>

                  {poolQuestions.length === 0 ? (
                    <div className="text-center py-12">
                      <Database className="h-8 w-8 text-neutral-300 mx-auto mb-2" />
                      <p className="text-neutral-500 text-xs">No questions inside the root database pool yet.</p>
                      <button
                        onClick={() => setShowAddPoolQuestion(true)}
                        className="mt-2 text-xs text-blue-600 font-semibold hover:underline"
                      >
                        Add your first question now
                      </button>
                    </div>
                  ) : (
                    <div className="overflow-x-auto">
                      <table className="w-full text-left text-xs border-collapse">
                        <thead>
                          <tr className="bg-neutral-50 border-b border-neutral-200 text-[10px] font-bold text-neutral-500 uppercase tracking-wider">
                            <th className="px-5 py-3">Subject</th>
                            <th className="px-5 py-3">Question Prompt / Text</th>
                            <th className="px-5 py-3">Multiple Choice Options</th>
                            <th className="px-5 py-3 text-center">Correct Key</th>
                            <th className="px-5 py-3 text-right">Actions</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-neutral-200">
                          {poolQuestions
                            .filter(q => 
                              q.subject?.toLowerCase().includes(poolSearch.toLowerCase()) || 
                              q.text?.toLowerCase().includes(poolSearch.toLowerCase())
                            )
                            .map((q) => (
                              <tr key={q.id} className="hover:bg-neutral-50/50 transition">
                                <td className="px-5 py-4 font-semibold text-slate-800 whitespace-nowrap">
                                  <span className="px-2.5 py-1 rounded-full bg-slate-100 text-slate-700 text-[10px] border border-slate-200 font-medium font-sans">
                                    {q.subject}
                                  </span>
                                </td>
                                <td className="px-5 py-4 text-neutral-700 max-w-sm">
                                  <p className="font-sans line-clamp-3 leading-relaxed">{q.text}</p>
                                </td>
                                <td className="px-5 py-4 text-neutral-600">
                                  <div className="grid grid-cols-2 gap-x-4 gap-y-1 text-[11px] leading-tight font-sans">
                                    <span><strong className="text-slate-500">A:</strong> {q.options?.[0] || '—'}</span>
                                    <span><strong className="text-slate-500">B:</strong> {q.options?.[1] || '—'}</span>
                                    <span><strong className="text-slate-500">C:</strong> {q.options?.[2] || '—'}</span>
                                    <span><strong className="text-slate-500">D:</strong> {q.options?.[3] || '—'}</span>
                                  </div>
                                </td>
                                <td className="px-5 py-4 text-center">
                                  <span className="inline-block px-2.5 py-1 rounded-md bg-blue-50 text-blue-700 font-bold text-[11px] border border-blue-100 font-mono">
                                    {q.correctOption}
                                  </span>
                                </td>
                                <td className="px-5 py-4 text-right whitespace-nowrap">
                                  <div className="inline-flex space-x-1.5 font-sans">
                                    <button
                                      onClick={() => handleTriggerEditPoolQuestion(q)}
                                      className="p-1 px-2.5 text-neutral-600 hover:text-blue-600 border border-neutral-200 hover:border-blue-100 bg-white hover:bg-blue-50/50 rounded-md transition flex items-center space-x-1"
                                      title="Edit Question"
                                    >
                                      <Edit className="h-3.5 w-3.5" />
                                      <span className="text-[10px] font-medium">Edit</span>
                                    </button>
                                    <button
                                      onClick={() => handleDeletePoolQuestion(q.id)}
                                      className="p-1 px-2.5 text-neutral-500 hover:text-red-600 border border-neutral-200 hover:border-red-100 bg-white hover:bg-red-50/50 rounded-md transition flex items-center space-x-1"
                                      title="Delete Question"
                                    >
                                      <Trash2 className="h-3.5 w-3.5" />
                                      <span className="text-[10px] font-medium">Delete</span>
                                    </button>
                                  </div>
                                </td>
                              </tr>
                            ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* 2. EXAMS & DESIGN QUESTIONS TAB */}
            {activeTab === 'exams' && (
              <div className="space-y-6" id="exams-viewport">
                <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3">
                  <div>
                    <h1 className="text-2xl font-bold text-neutral-900">Exams & Objective Questions</h1>
                    <p className="text-neutral-500 text-sm">Create computer-based objective exams and define questions.</p>
                  </div>
                  <button
                    id="btn-trigger-add-exam"
                    onClick={() => setShowAddExam(!showAddExam)}
                    className="flex items-center gap-2 px-4 py-2 bg-neutral-950 hover:bg-neutral-900 text-white rounded-lg text-sm font-semibold shadow transition"
                  >
                    <Plus className="h-4 w-4" />
                    <span>Create New Exam</span>
                  </button>
                </div>

                {showAddExam && (
                  <form onSubmit={handleAddExam} className="bg-white p-6 rounded-xl border border-neutral-200 shadow-sm grid grid-cols-1 md:grid-cols-4 gap-4" id="form-add-exam">
                    <div className="md:col-span-2">
                      <label className="block text-xs font-semibold text-neutral-700 uppercase mb-1">Exam Title</label>
                      <input
                        id="exam-input-title"
                        type="text"
                        required
                        value={examTitle}
                        onChange={(e) => setExamTitle(e.target.value)}
                        placeholder="e.g. MTH 101 Midsemester Test"
                        className="w-full text-sm border border-neutral-200 rounded-lg p-2 focus:ring-1 focus:ring-neutral-900"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-neutral-700 uppercase mb-1">Duration (minutes)</label>
                      <input
                        id="exam-input-duration"
                        type="number"
                        min="1"
                        required
                        value={examDuration}
                        onChange={(e) => setExamDuration(Number(e.target.value))}
                        className="w-full text-sm border border-neutral-200 rounded-lg p-2 focus:ring-1 focus:ring-neutral-900"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-neutral-700 uppercase mb-1">Pass Score (%)</label>
                      <input
                        id="exam-input-pass-score"
                        type="number"
                        min="0"
                        max="100"
                        required
                        value={examPassScore}
                        onChange={(e) => setExamPassScore(Number(e.target.value))}
                        className="w-full text-sm border border-neutral-200 rounded-lg p-2 focus:ring-1 focus:ring-neutral-900"
                      />
                    </div>
                    <div className="md:col-span-4">
                      <label className="block text-xs font-semibold text-neutral-700 uppercase mb-1">Description / Syllabus Instructions</label>
                      <textarea
                        value={examDesc}
                        onChange={(e) => setExamDesc(e.target.value)}
                        placeholder="Topics covered, guidelines on negative markings..."
                        className="w-full text-sm border border-neutral-200 rounded-lg p-2 focus:ring-1 focus:ring-neutral-900"
                        rows={2}
                      />
                    </div>

                    {/* ⏱️ SCHEDULED RUNTIME WINDOW */}
                    <div className="md:col-span-4 grid grid-cols-1 md:grid-cols-2 gap-4 border-t border-neutral-100 pt-3">
                      <div>
                        <div className="flex justify-between items-center mb-1">
                          <label className="block text-xs font-semibold text-neutral-700 uppercase">⏱️ Start Time (Optional)</label>
                          {examStartTime && (
                            <button
                              type="button"
                              onClick={() => setExamStartTime('')}
                              className="text-[10px] text-red-500 hover:underline hover:text-red-600 font-bold"
                            >
                              Clear / Delete
                            </button>
                          )}
                        </div>
                        <input
                          type="datetime-local"
                          value={examStartTime}
                          onChange={(e) => setExamStartTime(e.target.value)}
                          className="w-full text-sm border border-neutral-200 rounded-lg p-2 focus:ring-1 focus:ring-neutral-950 font-medium text-neutral-800 bg-white"
                        />
                        <p className="text-[10px] text-neutral-400 mt-1">Leave blank to make the exam instantly joinable once active.</p>
                      </div>
                      <div>
                        <div className="flex justify-between items-center mb-1">
                          <label className="block text-xs font-semibold text-neutral-700 uppercase">🚫 End Time (Optional)</label>
                          {examEndTime && (
                            <button
                              type="button"
                              onClick={() => setExamEndTime('')}
                              className="text-[10px] text-red-500 hover:underline hover:text-red-600 font-bold"
                            >
                              Clear / Delete
                            </button>
                          )}
                        </div>
                        <input
                          type="datetime-local"
                          value={examEndTime}
                          onChange={(e) => setExamEndTime(e.target.value)}
                          className="w-full text-sm border border-neutral-200 rounded-lg p-2 focus:ring-1 focus:ring-neutral-950 font-medium text-neutral-800 bg-white"
                        />
                        <p className="text-[10px] text-neutral-400 mt-1">Leave blank if the exam has no expiration date and time window.</p>
                      </div>
                    </div>

                    {/* 🕵️ RESULT RELEASE / ACCESSIBILITY OPTIONS */}
                    <div className="md:col-span-4 border-t border-neutral-100 pt-3 mt-1 space-y-2">
                      <label className="block text-xs font-bold text-neutral-700 uppercase flex items-center gap-1.5">
                        <Eye className="h-4 w-4 text-neutral-600" />
                        <span>Examination Result Release Protocol</span>
                      </label>
                      <div className="grid grid-cols-1 md:grid-cols-3 gap-4 bg-slate-50 p-4 rounded-xl border border-slate-150 font-sans">
                        <label className="flex items-start gap-2.5 p-2 bg-white rounded-lg border border-neutral-200 cursor-pointer">
                          <input
                            type="radio"
                            name="exam-result-display"
                            checked={resultDisplayMode === 'immediate'}
                            onChange={() => setResultDisplayMode('immediate')}
                            className="mt-1 rounded-full border-neutral-300 text-neutral-900 focus:ring-neutral-950 h-4 w-4"
                          />
                          <div>
                            <span className="font-bold text-neutral-800 text-xs">⚡ Immediate Release</span>
                            <p className="text-[10px] text-neutral-500 leading-normal mt-0.5">Students can view their detailed scorecard, correct answers, and corrections immediately after submitting their exam.</p>
                          </div>
                        </label>

                        <label className="flex items-start gap-2.5 p-2 bg-white rounded-lg border border-neutral-200 cursor-pointer">
                          <input
                            type="radio"
                            name="exam-result-display"
                            checked={resultDisplayMode === 'hidden'}
                            onChange={() => setResultDisplayMode('hidden')}
                            className="mt-1 rounded-full border-neutral-300 text-neutral-900 focus:ring-neutral-950 h-4 w-4"
                          />
                          <div>
                            <span className="font-bold text-neutral-800 text-xs">🔒 Hide Results (Secret)</span>
                            <p className="text-[10px] text-neutral-500 leading-normal mt-0.5">Results are entirely secret. Students will only see "Exam Completed" and cannot access their scores or correct answers until manual release.</p>
                          </div>
                        </label>

                        <div className="flex flex-col gap-2 p-2 bg-white rounded-lg border border-neutral-200">
                          <label className="flex items-start gap-2.5 cursor-pointer">
                            <input
                              type="radio"
                              name="exam-result-display"
                              checked={resultDisplayMode === 'scheduled'}
                              onChange={() => setResultDisplayMode('scheduled')}
                              className="mt-1 rounded-full border-neutral-300 text-neutral-900 focus:ring-neutral-950 h-4 w-4"
                            />
                            <div>
                              <span className="font-bold text-neutral-800 text-xs">📅 Schedule Release</span>
                              <p className="text-[10px] text-neutral-500 leading-normal mt-0.5">Set a designated future date and time when the results will automatically lock open to participants.</p>
                            </div>
                          </label>
                          {resultDisplayMode === 'scheduled' && (
                            <div className="mt-1.5 animate-fadeIn">
                              <label className="block text-[9px] font-bold text-neutral-500 uppercase tracking-wide mb-1">Release Date & Time</label>
                              <input
                                type="datetime-local"
                                required
                                value={resultReleaseTime}
                                onChange={(e) => setResultReleaseTime(e.target.value)}
                                className="w-full text-xs border border-neutral-200 rounded p-1.5 focus:ring-1 focus:ring-neutral-900 font-medium text-neutral-800 bg-white"
                              />
                            </div>
                          )}
                        </div>
                      </div>
                    </div>
                    
                    {/* 🛡️ PROCTORING & SECURITY INTEGRATION */}
                    <div className="md:col-span-4 border-t border-neutral-100 pt-3 mt-1 space-y-4">
                      <div>
                        <label className="block text-xs font-bold text-neutral-700 uppercase flex items-center gap-1.5">
                          <ShieldCheck className="h-4 w-4 text-emerald-600" />
                          <span>Proctoring, Lockdown, Camera & Anti-Cheating Options</span>
                        </label>
                        <p className="text-[10px] text-neutral-400 mt-0.5">Control full-screen security rules, device hardware permissions, and AI/Webcam identity verification options to monitor and prevent cheating.</p>
                      </div>

                      <div className="grid grid-cols-1 md:grid-cols-2 gap-4 bg-slate-50 p-4 rounded-xl border border-slate-150">
                        {/* Hardware & Browser Security */}
                        <div className="space-y-3 bg-white p-3.5 rounded-lg border border-neutral-200">
                          <span className="block font-extrabold text-[10px] uppercase tracking-wider text-slate-700 mb-1">🔐 Basic Device & Browser Security</span>
                          
                          <div className="space-y-2 text-xs">
                            <label className="flex items-center gap-2.5 cursor-pointer hover:bg-neutral-50 p-1 rounded">
                              <input
                                id="add-exam-check-fullscreen"
                                type="checkbox"
                                checked={examFullScreen}
                                onChange={(e) => setExamFullScreen(e.target.checked)}
                                className="rounded text-neutral-900 border-neutral-300 focus:ring-neutral-950 h-4 w-4 cursor-pointer"
                              />
                              <div>
                                <span className="font-bold text-neutral-800">Make or Disable Full Screen Mode</span>
                                <p className="text-[9px] text-neutral-400 leading-none mt-0.5">Force the candidate's browser window to lock in full screen, preventing tab switching.</p>
                              </div>
                            </label>

                            <label className="flex items-center gap-2.5 cursor-pointer hover:bg-neutral-50 p-1 rounded">
                              <input
                                id="add-exam-check-camera"
                                type="checkbox"
                                checked={examCamera}
                                onChange={(e) => setExamCamera(e.target.checked)}
                                className="rounded text-neutral-900 border-neutral-300 focus:ring-neutral-950 h-4 w-4 cursor-pointer"
                              />
                              <div>
                                <span className="font-bold text-neutral-800">Enable Camera / Webcam Access</span>
                                <p className="text-[9px] text-neutral-400 leading-none mt-0.5">Require camera clearance prior to accessing exam questions.</p>
                              </div>
                            </label>

                            <label className="flex items-center gap-2.5 cursor-pointer hover:bg-neutral-50 p-1 rounded">
                              <input
                                id="add-exam-check-microphone"
                                type="checkbox"
                                checked={examMicrophone}
                                onChange={(e) => setExamMicrophone(e.target.checked)}
                                className="rounded text-neutral-900 border-neutral-300 focus:ring-neutral-950 h-4 w-4 cursor-pointer"
                              />
                              <div>
                                <span className="font-bold text-neutral-800">Enable Microphone Access</span>
                                <p className="text-[9px] text-neutral-400 leading-none mt-0.5">Permits live recording of background speech and ambient audio signals during test.</p>
                              </div>
                            </label>

                            <label className="flex items-center gap-2.5 cursor-pointer hover:bg-neutral-50 p-1 rounded">
                              <input
                                id="add-exam-check-location"
                                type="checkbox"
                                checked={examLocation}
                                onChange={(e) => setExamLocation(e.target.checked)}
                                className="rounded text-neutral-900 border-neutral-300 focus:ring-neutral-950 h-4 w-4 cursor-pointer"
                              />
                              <div>
                                <span className="font-bold text-neutral-800">Enable Location Geolocation Check</span>
                                <p className="text-[9px] text-neutral-400 leading-none mt-0.5">Inspect physical sitting coordinates of candidates to halt remote proxy sitting.</p>
                              </div>
                            </label>
                          </div>
                        </div>

                        {/* Proctoring Settings Checklist */}
                        <div className="space-y-3 bg-white p-3.5 rounded-lg border border-neutral-200">
                          <label className="flex items-center gap-2 cursor-pointer font-extrabold text-[10px] uppercase tracking-wider text-slate-700 mb-1 border-b pb-1">
                            <input
                              id="add-exam-check-proctored"
                              type="checkbox"
                              checked={examProctored}
                              onChange={(e) => {
                                setExamProctored(e.target.checked);
                                if (e.target.checked) {
                                  // Auto-enable standard flags
                                  setExamIdVerification(true);
                                  setExamWebcamMon(true);
                                  setExamMicMon(true);
                                } else {
                                  setExamIdVerification(false);
                                  setExamWebcamMon(false);
                                  setExamMicMon(false);
                                  setExamScreenRec(false);
                                  setExamBrowserLock(false);
                                  setExamAiInvig(false);
                                  setExamSessionRec(false);
                                }
                              }}
                              className="rounded text-emerald-600 border-neutral-300 focus:ring-emerald-500 h-4 w-4 cursor-pointer"
                            />
                            <span>🛡️ Monitor Students & Make Exam Proctored</span>
                          </label>

                          <div className={`space-y-2 text-xs transition duration-200 ${examProctored ? 'opacity-100' : 'opacity-40'}`}>
                            <label className="flex items-center gap-2 cursor-pointer pl-1">
                              <input
                                type="checkbox"
                                disabled={!examProctored}
                                checked={examIdVerification}
                                onChange={(e) => setExamIdVerification(e.target.checked)}
                                className="rounded text-neutral-900 border-neutral-300 focus:ring-neutral-950 h-3.5 w-3.5"
                              />
                              <span className="text-[11px] text-neutral-700 font-semibold text-emerald-800">Identity verification before the exam</span>
                            </label>

                            <label className="flex items-center gap-2 cursor-pointer pl-1">
                              <input
                                type="checkbox"
                                disabled={!examProctored}
                                checked={examWebcamMon}
                                onChange={(e) => setExamWebcamMon(e.target.checked)}
                                className="rounded text-neutral-900 border-neutral-300 focus:ring-neutral-950 h-3.5 w-3.5"
                              />
                              <span className="text-[11px] text-neutral-700">Webcam continuous monitoring</span>
                            </label>

                            <label className="flex items-center gap-2 cursor-pointer pl-1">
                              <input
                                type="checkbox"
                                disabled={!examProctored}
                                checked={examMicMon}
                                onChange={(e) => setExamMicMon(e.target.checked)}
                                className="rounded text-neutral-900 border-neutral-300 focus:ring-neutral-950 h-3.5 w-3.5"
                              />
                              <span className="text-[11px] text-neutral-700">Microphone continuous monitoring</span>
                            </label>

                            <label className="flex items-center gap-2 cursor-pointer pl-1">
                              <input
                                type="checkbox"
                                disabled={!examProctored}
                                checked={examScreenRec}
                                onChange={(e) => setExamScreenRec(e.target.checked)}
                                className="rounded text-neutral-900 border-neutral-300 focus:ring-neutral-950 h-3.5 w-3.5"
                              />
                              <span className="text-[11px] text-neutral-700">Screen recording or screen sharing</span>
                            </label>

                            <label className="flex items-center gap-2 cursor-pointer pl-1">
                              <input
                                type="checkbox"
                                disabled={!examProctored}
                                checked={examBrowserLock}
                                onChange={(e) => setExamBrowserLock(e.target.checked)}
                                className="rounded text-neutral-900 border-neutral-300 focus:ring-neutral-950 h-3.5 w-3.5"
                              />
                              <span className="text-[11px] text-neutral-700">Browser lockdown to prevent opening other applications</span>
                            </label>

                            <label className="flex items-center gap-2 cursor-pointer pl-1">
                              <input
                                type="checkbox"
                                disabled={!examProctored}
                                checked={examAiInvig}
                                onChange={(e) => setExamAiInvig(e.target.checked)}
                                className="rounded text-neutral-900 border-neutral-300 focus:ring-neutral-950 h-3.5 w-3.5"
                              />
                              <span className="text-[11px] text-neutral-700">AI continuous cheat monitoring & flagging</span>
                            </label>

                            <label className="flex items-center gap-2 cursor-pointer pl-1">
                              <input
                                type="checkbox"
                                disabled={!examProctored}
                                checked={examSessionRec}
                                onChange={(e) => setExamSessionRec(e.target.checked)}
                                className="rounded text-neutral-900 border-neutral-300 focus:ring-neutral-950 h-3.5 w-3.5"
                              />
                              <span className="text-[11px] text-neutral-700 font-medium">Capture video recordings of exam sessions for review</span>
                            </label>
                          </div>
                        </div>

                        {/* Barcode Option Section */}
                        <div className="md:col-span-2 bg-white p-3.5 rounded-lg border border-neutral-200 mt-1">
                          <label className="block text-[11px] font-bold text-neutral-700 uppercase tracking-wide mb-1 font-mono flex items-center gap-1">
                            <span>🎫 Barcode Identification Verification Setting</span>
                          </label>
                          <p className="text-[10px] text-neutral-400 mb-2">Configure whether students must parse and verify their personal Student Registration Barcode before accessing the exam questions.</p>
                          <div className="grid grid-cols-3 gap-2 text-xs">
                            <label className="flex items-center gap-1.5 p-2 bg-neutral-50 rounded border border-neutral-200 cursor-pointer">
                              <input
                                type="radio"
                                name="add-exam-barcode"
                                checked={examBarcodeReq === 'none'}
                                onChange={() => setExamBarcodeReq('none')}
                                className="text-neutral-950 h-3.5 w-3.5 cursor-pointer"
                              />
                              <span className="font-bold text-neutral-700">Disabled</span>
                            </label>
                            
                            <label className="flex items-center gap-1.5 p-2 bg-neutral-50 rounded border border-neutral-200 cursor-pointer">
                              <input
                                type="radio"
                                name="add-exam-barcode"
                                checked={examBarcodeReq === 'optional'}
                                onChange={() => setExamBarcodeReq('optional')}
                                className="text-amber-600 h-3.5 w-3.5 cursor-pointer"
                              />
                              <span className="font-bold text-amber-700 font-sans">Optional</span>
                            </label>

                            <label className="flex items-center gap-1.5 p-2 bg-neutral-50 rounded border border-neutral-200 cursor-pointer">
                              <input
                                type="radio"
                                name="add-exam-barcode"
                                checked={examBarcodeReq === 'mandatory'}
                                onChange={() => setExamBarcodeReq('mandatory')}
                                className="text-red-600 h-3.5 w-3.5 cursor-pointer"
                              />
                              <span className="font-bold text-red-700 font-sans">Mandatory</span>
                            </label>
                          </div>
                        </div>
                      </div>
                    </div>

                    <div className="md:col-span-4 border-t border-neutral-100 pt-3 mt-1">
                      <label className="block text-xs font-bold text-neutral-700 uppercase mb-2 flex items-center gap-1.5">
                        <Users className="h-4 w-4 text-neutral-600" />
                        <span>Target Audience Eligibility</span>
                      </label>
                      <div className="grid grid-cols-2 gap-2.5 bg-slate-50 p-3 rounded-xl border border-slate-200">
                        {/* Option 1: Available to All */}
                        <label className={`flex items-start gap-2 p-2.5 rounded-lg border cursor-pointer transition ${examTargetAudienceType === 'all' ? 'bg-white border-neutral-900 shadow-xs ring-1 ring-neutral-900' : 'bg-white/60 border-neutral-200'}`}>
                          <input
                            type="radio"
                            name="create-exam-audience-type"
                            checked={examTargetAudienceType === 'all'}
                            onChange={() => setExamTargetAudienceType('all')}
                            className="mt-0.5 rounded-full text-neutral-950 focus:ring-neutral-950 h-3.5 w-3.5 cursor-pointer"
                          />
                          <div>
                            <span className="font-bold text-neutral-900 text-xs block">👥 Available to All</span>
                            <p className="text-[10px] text-neutral-500 leading-tight mt-0.5">All students</p>
                          </div>
                        </label>

                        {/* Option 2: Schools Only */}
                        <label className={`flex items-start gap-2 p-2.5 rounded-lg border cursor-pointer transition ${examTargetAudienceType === 'schools' ? 'bg-white border-neutral-900 shadow-xs ring-1 ring-neutral-900' : 'bg-white/60 border-neutral-200'}`}>
                          <input
                            type="radio"
                            name="create-exam-audience-type"
                            checked={examTargetAudienceType === 'schools'}
                            onChange={() => setExamTargetAudienceType('schools')}
                            className="mt-0.5 rounded-full text-neutral-950 focus:ring-neutral-950 h-3.5 w-3.5 cursor-pointer"
                          />
                          <div>
                            <span className="font-bold text-neutral-900 text-xs block">🏫 Schools Only</span>
                            <p className="text-[10px] text-neutral-500 leading-tight mt-0.5">By school</p>
                          </div>
                        </label>

                        {/* Option 3: Selected Students */}
                        <label className={`flex items-start gap-2 p-2.5 rounded-lg border cursor-pointer transition ${examTargetAudienceType === 'students' ? 'bg-white border-neutral-900 shadow-xs ring-1 ring-neutral-900' : 'bg-white/60 border-neutral-200'}`}>
                          <input
                            type="radio"
                            name="create-exam-audience-type"
                            checked={examTargetAudienceType === 'students'}
                            onChange={() => setExamTargetAudienceType('students')}
                            className="mt-0.5 rounded-full text-neutral-950 focus:ring-neutral-950 h-3.5 w-3.5 cursor-pointer"
                          />
                          <div>
                            <span className="font-bold text-neutral-900 text-xs block">🔒 Selected Students</span>
                            <p className="text-[10px] text-neutral-500 leading-tight mt-0.5">By student</p>
                          </div>
                        </label>

                        {/* Option 4: Staff Only */}
                        <label className={`flex items-start gap-2 p-2.5 rounded-lg border cursor-pointer transition ${examTargetAudienceType === 'staff' ? 'bg-white border-neutral-900 shadow-xs ring-1 ring-neutral-900' : 'bg-white/60 border-neutral-200'}`}>
                          <input
                            type="radio"
                            name="create-exam-audience-type"
                            checked={examTargetAudienceType === 'staff'}
                            onChange={() => setExamTargetAudienceType('staff')}
                            className="mt-0.5 rounded-full text-neutral-950 focus:ring-neutral-950 h-3.5 w-3.5 cursor-pointer"
                          />
                          <div>
                            <span className="font-bold text-neutral-900 text-xs block">👨‍🏫 Staff Only</span>
                            <p className="text-[10px] text-neutral-500 leading-tight mt-0.5">By staff</p>
                          </div>
                        </label>
                      </div>

                      {/* Expandable list for Schools */}
                      {examTargetAudienceType === 'schools' && (
                        <div className="mt-3 bg-white p-3.5 rounded-xl border border-neutral-200 space-y-2.5">
                          <div className="flex flex-col sm:flex-row justify-between sm:items-center gap-2">
                            <input
                              type="text"
                              placeholder="🔍 Search schools..."
                              value={examSchoolSearch}
                              onChange={(e) => setExamSchoolSearch(e.target.value)}
                              className="text-xs border border-neutral-200 rounded-lg p-2 focus:ring-1 focus:ring-neutral-950 outline-none w-full sm:max-w-xs"
                            />
                            <label className="flex items-center gap-1.5 text-xs font-bold text-neutral-700 cursor-pointer">
                              <input
                                type="checkbox"
                                checked={schools.length > 0 && schools.every(s => examTargetSchoolIds.includes(s.id))}
                                onChange={(e) => {
                                  if (e.target.checked) {
                                    setExamTargetSchoolIds(schools.map(s => s.id));
                                  } else {
                                    setExamTargetSchoolIds([]);
                                  }
                                }}
                                className="rounded border-neutral-300 text-neutral-950 focus:ring-neutral-950 h-3.5 w-3.5"
                              />
                              <span>Select All Schools ({examTargetSchoolIds.length} / {schools.length})</span>
                            </label>
                          </div>

                          <div className="max-h-40 overflow-y-auto divide-y divide-neutral-100 pr-1">
                            {schools.filter(s => !examSchoolSearch || s.name.toLowerCase().includes(examSchoolSearch.toLowerCase()) || (s.email && s.email.toLowerCase().includes(examSchoolSearch.toLowerCase()))).map((school) => {
                              const isChecked = examTargetSchoolIds.includes(school.id);
                              return (
                                <label key={school.id} className="flex items-center gap-2.5 py-2 hover:bg-neutral-50 rounded px-1.5 cursor-pointer text-xs">
                                  <input
                                    type="checkbox"
                                    checked={isChecked}
                                    onChange={(e) => {
                                      if (e.target.checked) {
                                        setExamTargetSchoolIds(prev => [...prev, school.id]);
                                      } else {
                                        setExamTargetSchoolIds(prev => prev.filter(id => id !== school.id));
                                      }
                                    }}
                                    className="rounded border-neutral-300 text-neutral-950 focus:ring-neutral-950 h-3.5 w-3.5 cursor-pointer"
                                  />
                                  <div className="flex-1 min-w-0">
                                    <div className="font-bold text-neutral-800 truncate">{school.name}</div>
                                    {school.email && <div className="text-[10px] text-neutral-400 font-mono">{school.email}</div>}
                                  </div>
                                </label>
                              );
                            })}
                          </div>
                        </div>
                      )}

                      {/* Expandable list for Students */}
                      {examTargetAudienceType === 'students' && (
                        <div className="mt-3 bg-white p-3.5 rounded-xl border border-neutral-200 space-y-2.5">
                          <div className="flex flex-col sm:flex-row justify-between sm:items-center gap-2">
                            <input
                              type="text"
                              placeholder="🔍 Search students..."
                              value={examStudentSearch}
                              onChange={(e) => setExamStudentSearch(e.target.value)}
                              className="text-xs border border-neutral-200 rounded-lg p-2 focus:ring-1 focus:ring-neutral-950 outline-none w-full sm:max-w-xs"
                            />
                            <label className="flex items-center gap-1.5 text-xs font-bold text-neutral-700 cursor-pointer">
                              <input
                                type="checkbox"
                                checked={visibleStudents.length > 0 && visibleStudents.every(s => examTargetStudentUids.includes(s.uid))}
                                onChange={(e) => {
                                  if (e.target.checked) {
                                    setExamTargetStudentUids(visibleStudents.map(s => s.uid));
                                  } else {
                                    setExamTargetStudentUids([]);
                                  }
                                }}
                                className="rounded border-neutral-300 text-neutral-950 focus:ring-neutral-950 h-3.5 w-3.5"
                              />
                              <span>Select All Students ({examTargetStudentUids.length} / {visibleStudents.length})</span>
                            </label>
                          </div>

                          <div className="max-h-40 overflow-y-auto divide-y divide-neutral-100 pr-1">
                            {visibleStudents.filter(s => !examStudentSearch || s.name.toLowerCase().includes(examStudentSearch.toLowerCase()) || s.email.toLowerCase().includes(examStudentSearch.toLowerCase())).map((student) => {
                              const isChecked = examTargetStudentUids.includes(student.uid);
                              return (
                                <label key={student.uid} className="flex items-center gap-2.5 py-2 hover:bg-neutral-50 rounded px-1.5 cursor-pointer text-xs">
                                  <input
                                    type="checkbox"
                                    checked={isChecked}
                                    onChange={(e) => {
                                      if (e.target.checked) {
                                        setExamTargetStudentUids(prev => [...prev, student.uid]);
                                      } else {
                                        setExamTargetStudentUids(prev => prev.filter(uid => uid !== student.uid));
                                      }
                                    }}
                                    className="rounded border-neutral-300 text-neutral-950 focus:ring-neutral-950 h-3.5 w-3.5 cursor-pointer"
                                  />
                                  <div className="flex-1 min-w-0">
                                    <div className="font-bold text-neutral-800 truncate">{student.name}</div>
                                    <div className="text-[10px] text-neutral-400 font-mono">{student.email}</div>
                                  </div>
                                </label>
                              );
                            })}
                          </div>
                        </div>
                      )}

                      {/* Expandable list for Staff */}
                      {examTargetAudienceType === 'staff' && (
                        <div className="mt-3 bg-white p-3.5 rounded-xl border border-neutral-200 space-y-2.5">
                          <div className="flex flex-col sm:flex-row justify-between sm:items-center gap-2">
                            <input
                              type="text"
                              placeholder="🔍 Search staff..."
                              value={examStaffSearch}
                              onChange={(e) => setExamStaffSearch(e.target.value)}
                              className="text-xs border border-neutral-200 rounded-lg p-2 focus:ring-1 focus:ring-neutral-950 outline-none w-full sm:max-w-xs"
                            />
                            <label className="flex items-center gap-1.5 text-xs font-bold text-neutral-700 cursor-pointer">
                              <input
                                type="checkbox"
                                checked={allStaff.length > 0 && allStaff.every(s => examTargetStaffIds.includes(s.id))}
                                onChange={(e) => {
                                  if (e.target.checked) {
                                    setExamTargetStaffIds(allStaff.map(s => s.id));
                                  } else {
                                    setExamTargetStaffIds([]);
                                  }
                                }}
                                className="rounded border-neutral-300 text-neutral-950 focus:ring-neutral-950 h-3.5 w-3.5"
                              />
                              <span>Select All Staff ({examTargetStaffIds.length} / {allStaff.length})</span>
                            </label>
                          </div>
                          <div className="max-h-40 overflow-y-auto divide-y divide-neutral-100 pr-1">
                            {allStaff.filter(s => !examStaffSearch || s.fullName.toLowerCase().includes(examStaffSearch.toLowerCase()) || s.email.toLowerCase().includes(examStaffSearch.toLowerCase())).map((staff) => {
                              const isChecked = examTargetStaffIds.includes(staff.id);
                              return (
                                <label key={staff.id} className="flex items-center gap-2.5 py-2 hover:bg-neutral-50 rounded px-1.5 cursor-pointer text-xs">
                                  <input
                                    type="checkbox"
                                    checked={isChecked}
                                    onChange={(e) => {
                                      if (e.target.checked) {
                                        setExamTargetStaffIds(prev => [...prev, staff.id]);
                                      } else {
                                        setExamTargetStaffIds(prev => prev.filter(id => id !== staff.id));
                                      }
                                    }}
                                    className="rounded border-neutral-300 text-neutral-950 focus:ring-neutral-950 h-3.5 w-3.5 cursor-pointer"
                                  />
                                  <div className="flex-1 min-w-0">
                                    <div className="font-bold text-neutral-800 truncate">{staff.fullName}</div>
                                    <div className="text-[10px] text-neutral-400 font-mono">{staff.email}</div>
                                  </div>
                                </label>
                              );
                            })}
                          </div>
                        </div>
                      )}
                    </div>
                    <div className="md:col-span-4 flex justify-end gap-2 text-xs">
                      <button type="button" onClick={() => setShowAddExam(false)} className="px-3 py-1.5 border border-neutral-200 rounded text-neutral-600 hover:bg-neutral-50">Cancel</button>
                      <button type="submit" id="btn-submit-exam" className="px-3 py-1.5 bg-neutral-950 text-white rounded hover:bg-neutral-900 font-semibold">Save Exam</button>
                    </div>
                  </form>
                )}

                {/* Search Bar for Exams & Questions */}
                <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 bg-white p-3.5 rounded-xl border border-neutral-200 shadow-2xs">
                  <div className="flex items-center gap-2 w-full sm:max-w-md">
                    <div className="relative flex-1">
                      <Search className="absolute left-3 top-2.5 h-3.5 w-3.5 text-neutral-400" />
                      <input
                        type="text"
                        placeholder="Search exams by title, ID, or description..."
                        value={examSearchQuery}
                        onChange={(e) => setExamSearchQuery(e.target.value)}
                        className="w-full pl-9 pr-3 py-2 border border-neutral-200 rounded-lg text-xs focus:ring-1 focus:ring-neutral-900 focus:outline-none"
                      />
                    </div>
                    <button
                      type="button"
                      onClick={() => {}}
                      className="flex items-center gap-1.5 px-3.5 py-2 bg-neutral-900 hover:bg-neutral-800 text-white font-bold text-xs rounded-lg transition-all shadow-xs cursor-pointer"
                    >
                      <Search className="h-3.5 w-3.5" />
                      <span>Search</span>
                    </button>
                  </div>
                  <div className="text-[11px] font-mono text-neutral-500">
                    Showing: <strong className="text-slate-800">{exams.filter(ex => !examSearchQuery || ex.title?.toLowerCase().includes(examSearchQuery.toLowerCase()) || ex.description?.toLowerCase().includes(examSearchQuery.toLowerCase()) || ex.id?.toLowerCase().includes(examSearchQuery.toLowerCase())).length}</strong> / {exams.length} Exams
                  </div>
                </div>

                {/* Exam List Grid */}
                <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
                  {exams
                    .filter(ex => !examSearchQuery || ex.title?.toLowerCase().includes(examSearchQuery.toLowerCase()) || ex.description?.toLowerCase().includes(examSearchQuery.toLowerCase()) || ex.id?.toLowerCase().includes(examSearchQuery.toLowerCase()))
                    .map((exam) => (
                    editingExamId === exam.id ? (
                      <form
                        key={exam.id}
                        onSubmit={handleUpdateExam}
                        onClick={(e) => e.stopPropagation()}
                        className="bg-white rounded-xl border border-neutral-900 shadow-md p-5 space-y-3 font-sans text-xs"
                      >
                        <div className="font-bold text-neutral-800 border-b border-neutral-100 pb-1 flex justify-between">
                          <span>✏️ Edit Exam Details</span>
                          <span className="text-[10px] font-mono text-neutral-400">ID: {exam.id}</span>
                        </div>
                        <div>
                          <label className="block text-[10px] font-bold text-neutral-600 uppercase mb-1">Exam Title</label>
                          <input
                            type="text"
                            required
                            value={editExamTitle}
                            onChange={(e) => setEditExamTitle(e.target.value)}
                            className="w-full text-xs border border-neutral-200 rounded p-1.5 focus:ring-1 focus:ring-neutral-900 font-semibold text-neutral-800 bg-white"
                          />
                        </div>
                        <div className="grid grid-cols-2 gap-2">
                          <div>
                            <label className="block text-[10px] font-bold text-neutral-600 uppercase mb-1 font-mono">Mins</label>
                            <input
                              type="number"
                              min="1"
                              required
                              value={editExamDuration}
                              onChange={(e) => setEditExamDuration(Number(e.target.value))}
                              className="w-full text-xs border border-neutral-200 rounded p-1.5 focus:ring-1 focus:ring-neutral-900 font-semibold text-neutral-800 bg-white"
                            />
                          </div>
                          <div>
                            <label className="block text-[10px] font-bold text-neutral-600 uppercase mb-1 font-mono">Pass (%)</label>
                            <input
                              type="number"
                              min="0"
                              max="100"
                              required
                              value={editExamPassScore}
                              onChange={(e) => setEditExamPassScore(Number(e.target.value))}
                              className="w-full text-xs border border-neutral-200 rounded p-1.5 focus:ring-1 focus:ring-neutral-900 font-semibold text-neutral-800 bg-white"
                            />
                          </div>
                        </div>
                        <div>
                          <label className="block text-[10px] font-bold text-neutral-600 uppercase mb-1 font-mono">Instructions</label>
                          <textarea
                            value={editExamDesc}
                            onChange={(e) => setEditExamDesc(e.target.value)}
                            rows={2}
                            className="w-full text-xs border border-neutral-200 rounded p-1.5 focus:ring-1 focus:ring-neutral-900 text-neutral-700 bg-white"
                          />
                        </div>
                        <div className="grid grid-cols-2 gap-2 border-t border-neutral-100 pt-2">
                          <div>
                            <div className="flex justify-between items-center mb-1">
                              <label className="block text-[9px] font-bold text-neutral-600 uppercase font-mono">⏱️ Start Time</label>
                              {editExamStartTime && (
                                <button
                                  type="button"
                                  onClick={() => setEditExamStartTime('')}
                                  className="text-[8px] text-red-500 hover:underline font-bold"
                                >
                                  Clear
                                </button>
                              )}
                            </div>
                            <input
                              type="datetime-local"
                              value={editExamStartTime}
                              onChange={(e) => setEditExamStartTime(e.target.value)}
                              className="w-full text-[10px] border border-neutral-200 rounded p-1 focus:ring-1 focus:ring-neutral-900 bg-white"
                            />
                          </div>
                          <div>
                            <div className="flex justify-between items-center mb-1">
                              <label className="block text-[9px] font-bold text-neutral-600 uppercase font-mono">🚫 End Time</label>
                              {editExamEndTime && (
                                <button
                                  type="button"
                                  onClick={() => setEditExamEndTime('')}
                                  className="text-[8px] text-red-500 hover:underline font-bold"
                                >
                                  Clear
                                </button>
                              )}
                            </div>
                            <input
                              type="datetime-local"
                              value={editExamEndTime}
                              onChange={(e) => setEditExamEndTime(e.target.value)}
                              className="w-full text-[10px] border border-neutral-200 rounded p-1 focus:ring-1 focus:ring-neutral-900 bg-white"
                            />
                          </div>
                        </div>

                        {/* Edit Exam Result display setting */}
                        <div className="border-t border-neutral-150 pt-2 mt-1 space-y-1.5">
                          <label className="block text-[10px] font-bold text-neutral-600 uppercase flex items-center gap-1 font-mono">Result Release protocol</label>
                          <div className="space-y-1 bg-neutral-50 p-2 rounded-lg border border-neutral-200 font-sans text-[11px]">
                            <label className="flex items-center gap-1.5 cursor-pointer">
                              <input
                                type="radio"
                                name="edit-result-display"
                                checked={editResultDisplayMode === 'immediate'}
                                onChange={() => setEditResultDisplayMode('immediate')}
                                className="h-3.5 w-3.5 text-neutral-950 cursor-pointer"
                              />
                              <span className="font-semibold text-neutral-800">⚡ Immediate Release</span>
                            </label>
                            <label className="flex items-center gap-1.5 cursor-pointer">
                              <input
                                type="radio"
                                name="edit-result-display"
                                checked={editResultDisplayMode === 'hidden'}
                                onChange={() => setEditResultDisplayMode('hidden')}
                                className="h-3.5 w-3.5 text-neutral-950 cursor-pointer"
                              />
                              <span className="font-semibold text-neutral-800">🔒 Hide Results (Secret)</span>
                            </label>
                            <label className="flex items-center gap-1.5 cursor-pointer">
                              <input
                                type="radio"
                                name="edit-result-display"
                                checked={editResultDisplayMode === 'scheduled'}
                                onChange={() => setEditResultDisplayMode('scheduled')}
                                className="h-3.5 w-3.5 text-neutral-950 cursor-pointer"
                              />
                              <span className="font-semibold text-neutral-800">📅 Schedule Release</span>
                            </label>
                            {editResultDisplayMode === 'scheduled' && (
                              <div className="mt-1 pl-5">
                                <label className="block text-[9px] font-bold text-neutral-500 uppercase tracking-wide mb-0.5">Date & Time</label>
                                <input
                                  type="datetime-local"
                                  required
                                  value={editResultReleaseTime}
                                  onChange={(e) => setEditResultReleaseTime(e.target.value)}
                                  className="w-full text-[11px] border border-neutral-200 rounded p-1 focus:ring-1 focus:ring-neutral-900 bg-white"
                                />
                              </div>
                            )}
                          </div>
                        </div>

                        {/* 🛡️ EDIT SECTOR: PROCTORING & SECURITY INTEGRATION */}
                        <div className="border-t border-neutral-150 pt-2 mt-1 space-y-2">
                          <label className="block text-[10px] font-bold text-neutral-600 uppercase flex items-center gap-1 font-mono">🛡️ Proctoring, Lockdown, Camera & Anti-Cheating Options</label>
                          <div className="space-y-3 bg-neutral-50 p-3 rounded-lg border border-neutral-200 text-[11px] font-sans">
                            {/* Device Controls */}
                            <div className="space-y-1.5 bg-white p-2 rounded border border-neutral-155">
                              <span className="block font-extrabold text-[9px] uppercase text-neutral-550">🔐 Browser & Device Restrictions</span>
                              <div className="grid grid-cols-2 gap-1.5">
                                <label className="flex items-center gap-1.5 cursor-pointer">
                                  <input
                                    type="checkbox"
                                    checked={editExamFullScreen}
                                    onChange={(e) => setEditExamFullScreen(e.target.checked)}
                                    className="rounded border-neutral-300 text-neutral-900 focus:ring-neutral-900 h-3.5 w-3.5"
                                  />
                                  <span className="text-[10px] text-neutral-600 font-bold">Make/Disable Full Screen</span>
                                </label>

                                <label className="flex items-center gap-1.5 cursor-pointer">
                                  <input
                                    type="checkbox"
                                    checked={editExamCamera}
                                    onChange={(e) => setEditExamCamera(e.target.checked)}
                                    className="rounded border-neutral-300 text-neutral-900 focus:ring-neutral-900 h-3.5 w-3.5"
                                  />
                                  <span className="text-[10px] text-neutral-600 font-bold">Enable Camera</span>
                                </label>

                                <label className="flex items-center gap-1.5 cursor-pointer">
                                  <input
                                    type="checkbox"
                                    checked={editExamMicrophone}
                                    onChange={(e) => setEditExamMicrophone(e.target.checked)}
                                    className="rounded border-neutral-300 text-neutral-900 focus:ring-neutral-900 h-3.5 w-3.5"
                                  />
                                  <span className="text-[10px] text-neutral-600 font-bold">Enable Microphone</span>
                                </label>

                                <label className="flex items-center gap-1.5 cursor-pointer">
                                  <input
                                    type="checkbox"
                                    checked={editExamLocation}
                                    onChange={(e) => setEditExamLocation(e.target.checked)}
                                    className="rounded border-neutral-300 text-neutral-900 focus:ring-neutral-900 h-3.5 w-3.5"
                                  />
                                  <span className="text-[10px] text-neutral-600 font-bold">Enable Location</span>
                                </label>
                              </div>
                            </div>

                            {/* Proctoring config */}
                            <div className="space-y-2 bg-white p-2 rounded border border-neutral-155">
                              <label className="flex items-center gap-1.5 cursor-pointer font-extrabold text-[9px] uppercase font-mono text-neutral-700">
                                <input
                                  type="checkbox"
                                  checked={editExamProctored}
                                  onChange={(e) => {
                                    setEditExamProctored(e.target.checked);
                                    if (e.target.checked) {
                                      setEditExamIdVerification(true);
                                      setEditExamWebcamMon(true);
                                      setEditExamMicMon(true);
                                    } else {
                                      setEditExamIdVerification(false);
                                      setEditExamWebcamMon(false);
                                      setEditExamMicMon(false);
                                      setEditExamScreenRec(false);
                                      setEditExamBrowserLock(false);
                                      setEditExamAiInvig(false);
                                      setEditExamSessionRec(false);
                                    }
                                  }}
                                  className="rounded border-neutral-300 text-emerald-600 focus:ring-emerald-500 h-3.5 w-3.5 animate-pulse"
                                />
                                <span>Monitor Students & Make Proctored</span>
                              </label>

                              <div className={`space-y-1 pl-1 text-[10px] ${editExamProctored ? 'opacity-100' : 'opacity-40'}`}>
                                <label className="flex items-center gap-1.5 cursor-pointer">
                                  <input
                                    type="checkbox"
                                    disabled={!editExamProctored}
                                    checked={editExamIdVerification}
                                    onChange={(e) => setEditExamIdVerification(e.target.checked)}
                                    className="rounded border-neutral-300 text-neutral-900 focus:ring-neutral-900 h-3 w-3"
                                  />
                                  <span className="font-semibold text-emerald-800">Identity verification before the exam</span>
                                </label>

                                <label className="flex items-center gap-1.5 cursor-pointer">
                                  <input
                                    type="checkbox"
                                    disabled={!editExamProctored}
                                    checked={editExamWebcamMon}
                                    onChange={(e) => setEditExamWebcamMon(e.target.checked)}
                                    className="rounded border-neutral-300 text-neutral-900 focus:ring-neutral-900 h-3 w-3"
                                  />
                                  <span>Webcam continuous monitoring</span>
                                </label>

                                <label className="flex items-center gap-1.5 cursor-pointer">
                                  <input
                                    type="checkbox"
                                    disabled={!editExamProctored}
                                    checked={editExamMicMon}
                                    onChange={(e) => setEditExamMicMon(e.target.checked)}
                                    className="rounded border-neutral-300 text-neutral-900 focus:ring-neutral-900 h-3 w-3"
                                  />
                                  <span>Microphone continuous monitoring</span>
                                </label>

                                <label className="flex items-center gap-1.5 cursor-pointer">
                                  <input
                                    type="checkbox"
                                    disabled={!editExamProctored}
                                    checked={editExamScreenRec}
                                    onChange={(e) => setEditExamScreenRec(e.target.checked)}
                                    className="rounded border-neutral-300 text-neutral-900 focus:ring-neutral-900 h-3 w-3"
                                  />
                                  <span>Screen recording or screen sharing</span>
                                </label>

                                <label className="flex items-center gap-1.5 cursor-pointer">
                                  <input
                                    type="checkbox"
                                    disabled={!editExamProctored}
                                    checked={editExamBrowserLock}
                                    onChange={(e) => setEditExamBrowserLock(e.target.checked)}
                                    className="rounded border-neutral-300 text-neutral-900 focus:ring-neutral-900 h-3 w-3"
                                  />
                                  <span>Browser lockdown to prevent opening other applications</span>
                                </label>

                                <label className="flex items-center gap-1.5 cursor-pointer">
                                  <input
                                    type="checkbox"
                                    disabled={!editExamProctored}
                                    checked={editExamAiInvig}
                                    onChange={(e) => setEditExamAiInvig(e.target.checked)}
                                    className="rounded border-neutral-300 text-neutral-900 focus:ring-neutral-900 h-3 w-3"
                                  />
                                  <span>AI continuous cheat monitoring & flagging</span>
                                </label>

                                <label className="flex items-center gap-1.5 cursor-pointer">
                                  <input
                                    type="checkbox"
                                    disabled={!editExamProctored}
                                    checked={editExamSessionRec}
                                    onChange={(e) => setEditExamSessionRec(e.target.checked)}
                                    className="rounded border-neutral-300 text-neutral-900 focus:ring-neutral-900 h-3 w-3"
                                  />
                                  <span className="font-medium">Capture video recordings of exam sessions for review</span>
                                </label>
                              </div>
                            </div>

                            {/* Barcode strategy */}
                            <div className="bg-white p-2 rounded border border-neutral-155 space-y-1">
                              <span className="block font-extrabold text-[9px] uppercase text-neutral-550">🎫 Barcode Verification Requirements</span>
                              <div className="grid grid-cols-3 gap-1">
                                <label className="flex items-center gap-1 cursor-pointer">
                                  <input
                                    type="radio"
                                    name="edit-exam-barcode"
                                    checked={editExamBarcodeReq === 'none'}
                                    onChange={() => setEditExamBarcodeReq('none')}
                                    className="text-neutral-900 h-3 w-3 cursor-pointer"
                                  />
                                  <span className="text-[10px] text-neutral-600 font-semibold">None</span>
                                </label>
                                <label className="flex items-center gap-1 cursor-pointer">
                                  <input
                                    type="radio"
                                    name="edit-exam-barcode"
                                    checked={editExamBarcodeReq === 'optional'}
                                    onChange={() => setEditExamBarcodeReq('optional')}
                                    className="text-amber-600 h-3 w-3 cursor-pointer"
                                  />
                                  <span className="text-[10px] text-amber-700 font-bold">Optional</span>
                                </label>
                                <label className="flex items-center gap-1 cursor-pointer">
                                  <input
                                    type="radio"
                                    name="edit-exam-barcode"
                                    checked={editExamBarcodeReq === 'mandatory'}
                                    onChange={() => setEditExamBarcodeReq('mandatory')}
                                    className="text-red-600 h-3 w-3 cursor-pointer"
                                  />
                                  <span className="text-[10px] text-red-700 font-bold">Mandatory</span>
                                </label>
                              </div>
                            </div>
                          </div>
                        </div>

                        <div className="border-t border-neutral-150 pt-3 mt-2">
                          <label className="block text-[10px] font-bold text-neutral-600 uppercase mb-2 flex items-center gap-1">
                            <Users className="h-3.5 w-3.5 text-neutral-500" />
                            <span>Target Audience Eligibility</span>
                          </label>
                          <div className="grid grid-cols-2 gap-2 bg-neutral-50 p-2.5 rounded-xl border border-neutral-200">
                            <label className={`flex items-start gap-2 p-2 rounded-lg border cursor-pointer transition ${editExamTargetAudienceType === 'all' ? 'bg-white border-neutral-900 shadow-2xs ring-1 ring-neutral-900' : 'bg-white/60 border-neutral-200'}`}>
                              <input
                                type="radio"
                                name="edit-exam-audience-type"
                                checked={editExamTargetAudienceType === 'all'}
                                onChange={() => setEditExamTargetAudienceType('all')}
                                className="mt-0.5 text-neutral-950 focus:ring-neutral-950 h-3.5 w-3.5 cursor-pointer"
                              />
                              <div>
                                <span className="font-bold text-neutral-800 text-xs block">👥 Available to All</span>
                                <p className="text-[10px] text-neutral-400 leading-tight mt-0.5">All students</p>
                              </div>
                            </label>

                            <label className={`flex items-start gap-2 p-2 rounded-lg border cursor-pointer transition ${editExamTargetAudienceType === 'schools' ? 'bg-white border-neutral-900 shadow-2xs ring-1 ring-neutral-900' : 'bg-white/60 border-neutral-200'}`}>
                              <input
                                type="radio"
                                name="edit-exam-audience-type"
                                checked={editExamTargetAudienceType === 'schools'}
                                onChange={() => setEditExamTargetAudienceType('schools')}
                                className="mt-0.5 text-neutral-950 focus:ring-neutral-950 h-3.5 w-3.5 cursor-pointer"
                              />
                              <div>
                                <span className="font-bold text-neutral-800 text-xs block">🏫 Schools Only</span>
                                <p className="text-[10px] text-neutral-400 leading-tight mt-0.5">By school</p>
                              </div>
                            </label>

                            <label className={`flex items-start gap-2 p-2 rounded-lg border cursor-pointer transition ${editExamTargetAudienceType === 'students' ? 'bg-white border-neutral-900 shadow-2xs ring-1 ring-neutral-900' : 'bg-white/60 border-neutral-200'}`}>
                              <input
                                type="radio"
                                name="edit-exam-audience-type"
                                checked={editExamTargetAudienceType === 'students'}
                                onChange={() => setEditExamTargetAudienceType('students')}
                                className="mt-0.5 text-neutral-950 focus:ring-neutral-950 h-3.5 w-3.5 cursor-pointer"
                              />
                              <div>
                                <span className="font-bold text-neutral-800 text-xs block">🔒 Selected Students</span>
                                <p className="text-[10px] text-neutral-400 leading-tight mt-0.5">By student</p>
                              </div>
                            </label>

                            <label className={`flex items-start gap-2 p-2 rounded-lg border cursor-pointer transition ${editExamTargetAudienceType === 'staff' ? 'bg-white border-neutral-900 shadow-2xs ring-1 ring-neutral-900' : 'bg-white/60 border-neutral-200'}`}>
                              <input
                                type="radio"
                                name="edit-exam-audience-type"
                                checked={editExamTargetAudienceType === 'staff'}
                                onChange={() => setEditExamTargetAudienceType('staff')}
                                className="mt-0.5 text-neutral-950 focus:ring-neutral-950 h-3.5 w-3.5 cursor-pointer"
                              />
                              <div>
                                <span className="font-bold text-neutral-800 text-xs block">👨‍🏫 Staff Only</span>
                                <p className="text-[10px] text-neutral-400 leading-tight mt-0.5">By staff</p>
                              </div>
                            </label>
                          </div>

                          {editExamTargetAudienceType === 'schools' && (
                            <div className="mt-2 bg-white p-2.5 rounded-lg border border-neutral-200 space-y-2">
                              <div className="flex justify-between items-center gap-2">
                                <input
                                  type="text"
                                  placeholder="🔍 Search schools..."
                                  value={editExamSchoolSearch}
                                  onChange={(e) => setEditExamSchoolSearch(e.target.value)}
                                  className="text-[10px] border border-neutral-200 rounded p-1.5 focus:ring-1 focus:ring-neutral-950 outline-none w-full max-w-xs"
                                />
                                <label className="flex items-center gap-1 text-[10px] font-bold text-neutral-700 cursor-pointer">
                                  <input
                                    type="checkbox"
                                    checked={schools.length > 0 && schools.every(s => editExamTargetSchoolIds.includes(s.id))}
                                    onChange={(e) => {
                                      if (e.target.checked) {
                                        setEditExamTargetSchoolIds(schools.map(s => s.id));
                                      } else {
                                        setEditExamTargetSchoolIds([]);
                                      }
                                    }}
                                    className="rounded border-neutral-300 text-neutral-950 focus:ring-neutral-950 h-3 w-3"
                                  />
                                  <span>Select All ({editExamTargetSchoolIds.length})</span>
                                </label>
                              </div>
                              <div className="max-h-28 overflow-y-auto divide-y divide-neutral-100 pr-1">
                                {schools.filter(s => !editExamSchoolSearch || s.name.toLowerCase().includes(editExamSchoolSearch.toLowerCase()) || (s.email && s.email.toLowerCase().includes(editExamSchoolSearch.toLowerCase()))).map((school) => {
                                  const isChecked = editExamTargetSchoolIds.includes(school.id);
                                  return (
                                    <label key={school.id} className="flex items-center gap-2 py-1 hover:bg-neutral-50 rounded pl-1 cursor-pointer">
                                      <input
                                        type="checkbox"
                                        checked={isChecked}
                                        onChange={(e) => {
                                          if (e.target.checked) {
                                            setEditExamTargetSchoolIds(prev => [...prev, school.id]);
                                          } else {
                                            setEditExamTargetSchoolIds(prev => prev.filter(id => id !== school.id));
                                          }
                                        }}
                                        className="rounded border-neutral-300 text-neutral-900 focus:ring-neutral-900 h-3.5 w-3.5 cursor-pointer"
                                      />
                                      <div className="flex-1 min-w-0 text-[10px]">
                                        <div className="font-bold text-neutral-800 truncate">{school.name}</div>
                                        {school.email && <div className="text-[9px] text-neutral-400 font-mono">{school.email}</div>}
                                      </div>
                                    </label>
                                  );
                                })}
                              </div>
                            </div>
                          )}

                          {editExamTargetAudienceType === 'students' && (
                            <div className="mt-2 bg-white p-2.5 rounded-lg border border-neutral-200 space-y-2">
                              <div className="flex justify-between items-center gap-2">
                                <input
                                  type="text"
                                  placeholder="🔍 Search students..."
                                  value={editExamStudentSearch}
                                  onChange={(e) => setEditExamStudentSearch(e.target.value)}
                                  className="text-[10px] border border-neutral-200 rounded p-1.5 focus:ring-1 focus:ring-neutral-950 outline-none w-full max-w-xs"
                                />
                                <label className="flex items-center gap-1 text-[10px] font-bold text-neutral-700 cursor-pointer">
                                  <input
                                    type="checkbox"
                                    checked={visibleStudents.length > 0 && visibleStudents.every(s => editExamTargetStudentUids.includes(s.uid))}
                                    onChange={(e) => {
                                      if (e.target.checked) {
                                        setEditExamTargetStudentUids(visibleStudents.map(s => s.uid));
                                      } else {
                                        setEditExamTargetStudentUids([]);
                                      }
                                    }}
                                    className="rounded border-neutral-300 text-neutral-950 focus:ring-neutral-950 h-3 w-3"
                                  />
                                  <span>Select All ({editExamTargetStudentUids.length})</span>
                                </label>
                              </div>
                              <div className="max-h-28 overflow-y-auto divide-y divide-neutral-100 pr-1">
                                {visibleStudents.filter(s => !editExamStudentSearch || s.name.toLowerCase().includes(editExamStudentSearch.toLowerCase()) || s.email.toLowerCase().includes(editExamStudentSearch.toLowerCase())).map((student) => {
                                  const isChecked = editExamTargetStudentUids.includes(student.uid);
                                  return (
                                    <label key={student.uid} className="flex items-center gap-2 py-1 hover:bg-neutral-50 rounded pl-1 cursor-pointer">
                                      <input
                                        type="checkbox"
                                        checked={isChecked}
                                        onChange={(e) => {
                                          if (e.target.checked) {
                                            setEditExamTargetStudentUids(prev => [...prev, student.uid]);
                                          } else {
                                            setEditExamTargetStudentUids(prev => prev.filter(uid => uid !== student.uid));
                                          }
                                        }}
                                        className="rounded border-neutral-300 text-neutral-900 focus:ring-neutral-900 h-3.5 w-3.5 cursor-pointer"
                                      />
                                      <div className="flex-1 min-w-0 text-[10px]">
                                        <div className="font-bold text-neutral-800 truncate">{student.name}</div>
                                        <div className="text-[9px] text-neutral-400 font-mono">{student.email}</div>
                                      </div>
                                    </label>
                                  );
                                })}
                              </div>
                            </div>
                          )}

                          {editExamTargetAudienceType === 'staff' && (
                            <div className="mt-2 bg-white p-2.5 rounded-lg border border-neutral-200 space-y-2">
                              <div className="flex justify-between items-center gap-2">
                                <input
                                  type="text"
                                  placeholder="🔍 Search staff..."
                                  value={editExamStaffSearch}
                                  onChange={(e) => setEditExamStaffSearch(e.target.value)}
                                  className="text-[10px] border border-neutral-200 rounded p-1.5 focus:ring-1 focus:ring-neutral-950 outline-none w-full max-w-xs"
                                />
                                <label className="flex items-center gap-1 text-[10px] font-bold text-neutral-700 cursor-pointer">
                                  <input
                                    type="checkbox"
                                    checked={allStaff.length > 0 && allStaff.every(s => editExamTargetStaffIds.includes(s.id))}
                                    onChange={(e) => {
                                      if (e.target.checked) {
                                        setEditExamTargetStaffIds(allStaff.map(s => s.id));
                                      } else {
                                        setEditExamTargetStaffIds([]);
                                      }
                                    }}
                                    className="rounded border-neutral-300 text-neutral-950 focus:ring-neutral-950 h-3 w-3"
                                  />
                                  <span>Select All ({editExamTargetStaffIds.length})</span>
                                </label>
                              </div>
                              <div className="max-h-28 overflow-y-auto divide-y divide-neutral-100 pr-1">
                                {allStaff.filter(s => !editExamStaffSearch || s.fullName.toLowerCase().includes(editExamStaffSearch.toLowerCase()) || s.email.toLowerCase().includes(editExamStaffSearch.toLowerCase())).map((staff) => {
                                  const isChecked = editExamTargetStaffIds.includes(staff.id);
                                  return (
                                    <label key={staff.id} className="flex items-center gap-2 py-1 hover:bg-neutral-50 rounded pl-1 cursor-pointer">
                                      <input
                                        type="checkbox"
                                        checked={isChecked}
                                        onChange={(e) => {
                                          if (e.target.checked) {
                                            setEditExamTargetStaffIds(prev => [...prev, staff.id]);
                                          } else {
                                            setEditExamTargetStaffIds(prev => prev.filter(id => id !== staff.id));
                                          }
                                        }}
                                        className="rounded border-neutral-300 text-neutral-900 focus:ring-neutral-900 h-3.5 w-3.5 cursor-pointer"
                                      />
                                      <div className="flex-1 min-w-0 text-[10px]">
                                        <div className="font-bold text-neutral-800 truncate">{staff.fullName}</div>
                                        <div className="text-[9px] text-neutral-400 font-mono">{staff.email}</div>
                                      </div>
                                    </label>
                                  );
                                })}
                              </div>
                            </div>
                          )}
                        </div>
                        <div className="flex justify-end gap-1.5 text-[10px] pt-1">
                          <button
                            type="button"
                            onClick={() => setEditingExamId(null)}
                            className="px-2.5 py-1.5 border border-neutral-200 rounded hover:bg-neutral-50 text-neutral-600 cursor-pointer"
                          >
                             Cancel
                          </button>
                          <button
                            type="submit"
                            className="px-3 py-1.5 bg-neutral-900 hover:bg-neutral-800 text-white rounded font-bold shadow-xs cursor-pointer"
                          >
                             Save Details
                          </button>
                        </div>
                      </form>
                    ) : assigningExamId === exam.id ? (
                      <div
                        key={exam.id}
                        onClick={(e) => e.stopPropagation()} 
                        className="bg-white rounded-xl border border-neutral-900 shadow-md p-5 space-y-3 font-sans text-xs"
                      >
                        <div className="flex justify-between items-center pb-2 border-b border-neutral-200">
                          <span className="font-bold text-neutral-800 flex items-center gap-1.5">
                            <Users className="h-4 w-4 text-neutral-600" />
                            <span>Target Audience Eligibility</span>
                          </span>
                          <button
                            type="button"
                            onClick={() => setAssigningExamId(null)}
                            className="text-[10px] text-neutral-400 hover:text-neutral-600 uppercase font-bold cursor-pointer"
                          >
                            Close ×
                          </button>
                        </div>
                        
                        <div className="grid grid-cols-2 gap-2.5 bg-neutral-50 p-2.5 rounded-xl border border-neutral-200">
                          <label className={`flex items-start gap-2 p-2.5 rounded-lg border cursor-pointer transition ${assigningExamTargetType === 'all' ? 'bg-white border-neutral-900 shadow-2xs ring-1 ring-neutral-900' : 'bg-white/60 border-neutral-200'}`}>
                            <input
                              type="radio"
                              name="quick-assign-type"
                              checked={assigningExamTargetType === 'all'}
                              onChange={() => setAssigningExamTargetType('all')}
                              className="mt-0.5 text-neutral-950 focus:ring-neutral-950 h-3.5 w-3.5 cursor-pointer"
                            />
                            <div>
                              <span className="font-bold text-neutral-800 text-xs block">👥 Available to All</span>
                              <p className="text-[10px] text-neutral-400 leading-tight mt-0.5">All students</p>
                            </div>
                          </label>

                          <label className={`flex items-start gap-2 p-2.5 rounded-lg border cursor-pointer transition ${assigningExamTargetType === 'schools' ? 'bg-white border-neutral-900 shadow-2xs ring-1 ring-neutral-900' : 'bg-white/60 border-neutral-200'}`}>
                            <input
                              type="radio"
                              name="quick-assign-type"
                              checked={assigningExamTargetType === 'schools'}
                              onChange={() => setAssigningExamTargetType('schools')}
                              className="mt-0.5 text-neutral-950 focus:ring-neutral-950 h-3.5 w-3.5 cursor-pointer"
                            />
                            <div>
                              <span className="font-bold text-neutral-800 text-xs block">🏫 Schools Only</span>
                              <p className="text-[10px] text-neutral-400 leading-tight mt-0.5">By school</p>
                            </div>
                          </label>

                          <label className={`flex items-start gap-2 p-2.5 rounded-lg border cursor-pointer transition ${assigningExamTargetType === 'students' ? 'bg-white border-neutral-900 shadow-2xs ring-1 ring-neutral-900' : 'bg-white/60 border-neutral-200'}`}>
                            <input
                              type="radio"
                              name="quick-assign-type"
                              checked={assigningExamTargetType === 'students'}
                              onChange={() => setAssigningExamTargetType('students')}
                              className="mt-0.5 text-neutral-950 focus:ring-neutral-950 h-3.5 w-3.5 cursor-pointer"
                            />
                            <div>
                              <span className="font-bold text-neutral-800 text-xs block">🔒 Selected Students</span>
                              <p className="text-[10px] text-neutral-400 leading-tight mt-0.5">By student</p>
                            </div>
                          </label>

                          <label className={`flex items-start gap-2 p-2.5 rounded-lg border cursor-pointer transition ${assigningExamTargetType === 'staff' ? 'bg-white border-neutral-900 shadow-2xs ring-1 ring-neutral-900' : 'bg-white/60 border-neutral-200'}`}>
                            <input
                              type="radio"
                              name="quick-assign-type"
                              checked={assigningExamTargetType === 'staff'}
                              onChange={() => setAssigningExamTargetType('staff')}
                              className="mt-0.5 text-neutral-950 focus:ring-neutral-950 h-3.5 w-3.5 cursor-pointer"
                            />
                            <div>
                              <span className="font-bold text-neutral-800 text-xs block">👨‍🏫 Staff Only</span>
                              <p className="text-[10px] text-neutral-400 leading-tight mt-0.5">By staff</p>
                            </div>
                          </label>
                        </div>

                        {assigningExamTargetType === 'schools' && (
                          <div className="bg-neutral-50 p-3 rounded-lg border border-neutral-200 space-y-2">
                            <div className="flex justify-between items-center gap-2">
                              <input
                                type="text"
                                placeholder="🔍 Search schools..."
                                value={assigningExamSchoolSearch}
                                onChange={(e) => setAssigningExamSchoolSearch(e.target.value)}
                                className="text-[10px] border border-neutral-200 rounded p-1 focus:ring-1 focus:ring-neutral-950 outline-none w-full max-w-xs bg-white"
                              />
                              <label className="flex items-center gap-1 text-[10px] font-bold text-neutral-700 cursor-pointer">
                                <input
                                  type="checkbox"
                                  checked={schools.length > 0 && schools.every(s => assigningExamSchoolIds.includes(s.id))}
                                  onChange={(e) => {
                                    if (e.target.checked) {
                                      setAssigningExamSchoolIds(schools.map(s => s.id));
                                    } else {
                                      setAssigningExamSchoolIds([]);
                                    }
                                  }}
                                  className="rounded border-neutral-300 text-neutral-950 focus:ring-neutral-950 h-3 w-3"
                                />
                                <span>All ({assigningExamSchoolIds.length})</span>
                              </label>
                            </div>
                            <div className="max-h-36 overflow-y-auto divide-y divide-neutral-100 pr-1 bg-white rounded border border-neutral-200">
                              {schools.filter(s => !assigningExamSchoolSearch || s.name.toLowerCase().includes(assigningExamSchoolSearch.toLowerCase()) || (s.email && s.email.toLowerCase().includes(assigningExamSchoolSearch.toLowerCase()))).map((school) => {
                                const isChecked = assigningExamSchoolIds.includes(school.id);
                                return (
                                  <label key={school.id} className="flex items-center gap-2 py-1.5 hover:bg-neutral-50 rounded px-2 cursor-pointer text-[11px]">
                                    <input
                                      type="checkbox"
                                      checked={isChecked}
                                      onChange={(e) => {
                                        if (e.target.checked) {
                                          setAssigningExamSchoolIds(prev => [...prev, school.id]);
                                        } else {
                                          setAssigningExamSchoolIds(prev => prev.filter(id => id !== school.id));
                                        }
                                      }}
                                      className="rounded border-neutral-300 text-neutral-950 focus:ring-neutral-950 h-3.5 w-3.5 cursor-pointer"
                                    />
                                    <div className="flex-1 min-w-0">
                                      <div className="font-bold text-neutral-800 truncate">{school.name}</div>
                                      {school.email && <div className="text-[9px] text-neutral-400 font-mono">{school.email}</div>}
                                    </div>
                                  </label>
                                );
                              })}
                            </div>
                          </div>
                        )}

                        {assigningExamTargetType === 'students' && (
                          <div className="bg-neutral-50 p-3 rounded-lg border border-neutral-200 space-y-2">
                            <div className="flex justify-between items-center gap-2">
                              <input
                                type="text"
                                placeholder="🔍 Search students..."
                                value={assigningExamStudentSearch}
                                onChange={(e) => setAssigningExamStudentSearch(e.target.value)}
                                className="text-[10px] border border-neutral-200 rounded p-1 focus:ring-1 focus:ring-neutral-950 outline-none w-full max-w-xs bg-white"
                              />
                              <label className="flex items-center gap-1 text-[10px] font-bold text-neutral-700 cursor-pointer">
                                <input
                                  type="checkbox"
                                  checked={visibleStudents.length > 0 && visibleStudents.every(s => assigningExamUids.includes(s.uid))}
                                  onChange={(e) => {
                                    if (e.target.checked) {
                                      setAssigningExamUids(visibleStudents.map(s => s.uid));
                                    } else {
                                      setAssigningExamUids([]);
                                    }
                                  }}
                                  className="rounded border-neutral-300 text-neutral-950 focus:ring-neutral-950 h-3 w-3"
                                />
                                <span>All ({assigningExamUids.length})</span>
                              </label>
                            </div>
                            <div className="max-h-36 overflow-y-auto divide-y divide-neutral-100 pr-1 bg-white rounded border border-neutral-200">
                              {visibleStudents.filter(s => !assigningExamStudentSearch || s.name.toLowerCase().includes(assigningExamStudentSearch.toLowerCase()) || s.email.toLowerCase().includes(assigningExamStudentSearch.toLowerCase())).map((student) => {
                                const isChecked = assigningExamUids.includes(student.uid);
                                return (
                                  <label key={student.uid} className="flex items-center gap-2 py-1.5 hover:bg-neutral-50 rounded px-2 cursor-pointer text-[11px]">
                                    <input
                                      type="checkbox"
                                      checked={isChecked}
                                      onChange={(e) => {
                                        if (e.target.checked) {
                                          setAssigningExamUids(prev => [...prev, student.uid]);
                                        } else {
                                          setAssigningExamUids(prev => prev.filter(uid => uid !== student.uid));
                                        }
                                      }}
                                      className="rounded border-neutral-300 text-neutral-950 focus:ring-neutral-950 h-3.5 w-3.5 cursor-pointer"
                                    />
                                    <div className="flex-1 min-w-0">
                                      <div className="font-bold text-neutral-800 truncate">{student.name}</div>
                                      <div className="text-[9px] text-neutral-400 font-mono">{student.email}</div>
                                    </div>
                                  </label>
                                );
                              })}
                            </div>
                          </div>
                        )}
                        {assigningExamTargetType === 'staff' && (
                          <div className="bg-neutral-50 p-3 rounded-lg border border-neutral-200 space-y-2">
                            <div className="flex justify-between items-center gap-2">
                              <input
                                type="text"
                                placeholder="🔍 Search staff..."
                                value={assigningExamStaffSearch || ''}
                                onChange={(e) => setAssigningExamStaffSearch(e.target.value)}
                                className="text-[10px] border border-neutral-200 rounded p-1 focus:ring-1 focus:ring-neutral-950 outline-none w-full max-w-xs bg-white"
                              />
                              <label className="flex items-center gap-1 text-[10px] font-bold text-neutral-700 cursor-pointer">
                                <input
                                  type="checkbox"
                                  checked={allStaff.length > 0 && allStaff.every(s => assigningExamStaffIds.includes(s.id))}
                                  onChange={(e) => {
                                    if (e.target.checked) {
                                      setAssigningExamStaffIds(allStaff.map(s => s.id));
                                    } else {
                                      setAssigningExamStaffIds([]);
                                    }
                                  }}
                                  className="rounded border-neutral-300 text-neutral-950 focus:ring-neutral-950 h-3 w-3"
                                />
                                <span>All ({assigningExamStaffIds.length})</span>
                              </label>
                            </div>
                            <div className="max-h-36 overflow-y-auto divide-y divide-neutral-100 pr-1 bg-white rounded border border-neutral-200">
                              {allStaff.filter(s => !assigningExamStaffSearch || s.fullName.toLowerCase().includes(assigningExamStaffSearch.toLowerCase()) || s.email.toLowerCase().includes(assigningExamStaffSearch.toLowerCase())).map((staff) => {
                                const isChecked = assigningExamStaffIds.includes(staff.id);
                                return (
                                  <label key={staff.id} className="flex items-center gap-2 py-1.5 hover:bg-neutral-50 rounded px-2 cursor-pointer text-[11px]">
                                    <input
                                      type="checkbox"
                                      checked={isChecked}
                                      onChange={(e) => {
                                        if (e.target.checked) {
                                          setAssigningExamStaffIds(prev => [...prev, staff.id]);
                                        } else {
                                          setAssigningExamStaffIds(prev => prev.filter(id => id !== staff.id));
                                        }
                                      }}
                                      className="rounded border-neutral-300 text-neutral-950 focus:ring-neutral-950 h-3.5 w-3.5 cursor-pointer"
                                    />
                                    <div className="flex-1 min-w-0">
                                      <div className="font-bold text-neutral-800 truncate">{staff.fullName}</div>
                                      <div className="text-[9px] text-neutral-400 font-mono">{staff.email}</div>
                                    </div>
                                  </label>
                                );
                              })}
                            </div>
                          </div>
                        )}

                        <div className="flex justify-end gap-1.5 text-[10px] pt-1">
                          <button
                            type="button"
                            onClick={() => setAssigningExamId(null)}
                            className="px-2.5 py-1.5 border border-neutral-200 rounded hover:bg-neutral-50 text-neutral-600 cursor-pointer"
                          >
                            Discard
                          </button>
                          <button
                            type="button"
                            onClick={() => handleSaveExamAssignment(exam.id)}
                            className="px-3 py-1.5 bg-neutral-900 hover:bg-neutral-800 text-white rounded font-bold shadow-xs cursor-pointer"
                          >
                            Save Exam Access
                          </button>
                        </div>
                      </div>
                    ) : (
                      <div
                        key={exam.id}
                        className={`cursor-pointer bg-white rounded-xl border shadow-sm p-5 space-y-4 transition-all ${
                          selectedExamId === exam.id ? 'border-neutral-950 ring-2 ring-neutral-950/10' : 'border-neutral-200'
                        }`}
                        onClick={() => setSelectedExamId(exam.id)}
                      >
                        <div className="flex justify-between items-start">
                          <div>
                            <h3 className="font-bold text-neutral-900 text-base">{exam.title}</h3>
                            <p className="text-xs text-neutral-400 font-mono mt-0.5">EXAM ID: {exam.id}</p>
                          </div>
                          <button
                            onClick={(e) => { e.stopPropagation(); toggleExamActive(exam); }}
                            className={`text-xs px-2 py-0.5 font-semibold rounded-full ${
                              exam.isActive ? 'bg-emerald-50 text-emerald-700' : 'bg-red-50 text-red-700'
                            }`}
                          >
                            {exam.isActive ? 'Active' : 'Inactive'}
                          </button>
                        </div>

                        <p className="text-xs text-neutral-500 line-clamp-2 h-8">{exam.description || 'No description listed.'}</p>

                        <div className="grid grid-cols-2 gap-2 border-t border-neutral-100 pt-3 text-xs font-mono text-neutral-600">
                          <div className="flex items-center gap-1">
                            <Clock className="h-3.5 w-3.5" />
                            <span>{exam.durationMinutes} mins</span>
                          </div>
                          <div className="text-right font-medium">To Pass: {exam.passingScore}%</div>
                        </div>

                        {(exam.startTime || exam.endTime) && (
                          <div className="bg-slate-50 border border-slate-150 p-2 rounded-lg text-[10px] font-mono text-slate-600 space-y-1">
                            {exam.startTime && (
                              <div className="flex justify-between items-center">
                                <span className="text-slate-400 font-semibold">⏱️ START:</span>
                                <span className="font-bold text-slate-700">{new Date(exam.startTime).toLocaleString()}</span>
                              </div>
                            )}
                            {exam.endTime && (
                              <div className="flex justify-between items-center">
                                <span className="text-slate-400 font-semibold">🚫 END:</span>
                                <span className="font-bold text-slate-700">{new Date(exam.endTime).toLocaleString()}</span>
                              </div>
                            )}
                          </div>
                        )}

                        {/* Audience visibility badge */}
                        <div className="text-[10px] font-mono border-b border-slate-100 pb-3 text-neutral-500 flex items-center gap-1.5">
                          <Users className="h-3 w-3 text-neutral-400" />
                          <span className="text-slate-500 font-medium">Who sees this:</span>
                          {exam.targetAudience?.type === 'schools' ? (
                            <span className="px-1.5 py-0.5 rounded bg-blue-50 text-blue-700 font-bold uppercase text-[8px] border border-blue-100">
                              🏫 Schools ({exam.targetAudience.schoolIds?.length || 0})
                            </span>
                          ) : exam.targetAudience?.type === 'students' || (exam.assignedStudentUids && exam.assignedStudentUids.length > 0) ? (
                            <span className="px-1.5 py-0.5 rounded bg-amber-50 text-amber-700 font-bold uppercase text-[8px] border border-amber-100">
                              🔒 Students ({exam.targetAudience?.studentIds?.length || exam.assignedStudentUids?.length || 0})
                            </span>
                          ) : (
                            <span className="px-1.5 py-0.5 rounded bg-emerald-50 text-emerald-700 font-bold uppercase text-[8px] border border-emerald-100">
                              👥 Available to All
                            </span>
                          )}
                        </div>

                        <div className="flex justify-between items-center text-xs">
                          <button 
                            onClick={(e) => { e.stopPropagation(); setSelectedExamId(exam.id); }}
                            className="font-bold text-neutral-700 hover:text-neutral-950 flex items-center gap-1"
                          >
                            <span>Manage Questions</span>
                            <ChevronRight className="h-3.5 w-3.5" />
                          </button>
                          <div className="inline-flex gap-1.5">
                            <button
                              onClick={(e) => {
                                e.stopPropagation();
                                setAssigningExamId(exam.id);
                                setAssigningExamTargetType(exam.targetAudience?.type || (exam.assignedStudentUids && exam.assignedStudentUids.length > 0 ? 'students' : 'all'));
                                setAssigningExamSchoolIds(exam.targetAudience?.schoolIds || []);
                                setAssigningExamUids(exam.targetAudience?.studentIds || exam.assignedStudentUids || []);
                                setAssigningExamStaffIds(exam.targetAudience?.staffIds || []);
                              }}
                              className="text-neutral-500 hover:text-neutral-800 p-1.5 hover:bg-neutral-100 rounded flex items-center gap-1"
                              title="Modify who sees the Exam Title"
                            >
                              <Users className="h-4 w-4" />
                            </button>
                            <button
                              onClick={(e) => {
                                e.stopPropagation();
                                setEditingExamId(exam.id);
                                setEditExamTitle(exam.title);
                                setEditExamDesc(exam.description || '');
                                setEditExamDuration(exam.durationMinutes);
                                setEditExamPassScore(exam.passingScore);
                                setEditExamTargetAudienceType(exam.targetAudience?.type || (exam.assignedStudentUids && exam.assignedStudentUids.length > 0 ? 'students' : 'all'));
                                setEditExamTargetSchoolIds(exam.targetAudience?.schoolIds || []);
                                setEditExamTargetStudentUids(exam.targetAudience?.studentIds || exam.assignedStudentUids || []);
                                setEditExamTargetStaffIds(exam.targetAudience?.staffIds || []);
                                setEditResultDisplayMode(exam.resultDisplayMode || 'immediate');
                                setEditResultReleaseTime(exam.resultReleaseTime || '');
                                setEditExamStartTime(exam.startTime || '');
                                setEditExamEndTime(exam.endTime || '');
                                // Populating safety attributes
                                setEditExamFullScreen(exam.isFullScreen || false);
                                setEditExamCamera(exam.isCameraEnabled || false);
                                setEditExamLocation(exam.isLocationEnabled || false);
                                setEditExamMicrophone(exam.isMicrophoneEnabled || false);
                                setEditExamProctored(exam.isProctored || false);
                                setEditExamIdVerification(exam.proctoringConfig?.identityVerification || false);
                                setEditExamWebcamMon(exam.proctoringConfig?.webcamMonitoring || false);
                                setEditExamMicMon(exam.proctoringConfig?.microphoneMonitoring || false);
                                setEditExamScreenRec(exam.proctoringConfig?.screenRecording || false);
                                setEditExamBrowserLock(exam.proctoringConfig?.browserLockdown || false);
                                setEditExamAiInvig(exam.proctoringConfig?.aiInvigilators || false);
                                setEditExamSessionRec(exam.proctoringConfig?.sessionRecordings || false);
                                setEditExamBarcodeReq(exam.barcodeRequirement || 'none');
                              }}
                              className="text-neutral-500 hover:text-neutral-800 p-1.5 hover:bg-neutral-100 rounded flex items-center gap-1"
                              title="Edit Exam details / Pass Score"
                            >
                              <Edit className="h-4 w-4" />
                            </button>
                            <button
                              onClick={(e) => { e.stopPropagation(); handleDeleteExam(exam.id); }}
                              className="text-red-500 hover:bg-red-50 p-1.5 rounded animate-fade-in"
                            >
                              <Trash2 className="h-4 w-4" />
                            </button>
                          </div>
                        </div>
                      </div>
                    )
                  ))}
                  {exams.length === 0 && (
                    <div className="md:col-span-3 text-center py-12 bg-white rounded-xl border border-neutral-200">
                      <BookOpen className="h-10 w-10 text-neutral-300 mx-auto mb-2" />
                      <p className="text-sm font-semibold text-neutral-700">No examinations set yet</p>
                      <p className="text-xs text-neutral-400 mt-1">Get started by clicking the "Create New Exam" button above.</p>
                    </div>
                  )}
                </div>

                {/* Subcollection Question Designer (visible when exam chosen) */}
                {selectedExamId && (
                  <div className="bg-white p-6 rounded-2xl border border-neutral-200 shadow-sm space-y-6" id="question-designer">
                    <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center border-b border-neutral-100 pb-4 gap-3">
                      <div>
                        <span className="text-xs font-semibold text-neutral-400 uppercase tracking-wider font-mono">Exam Builder</span>
                        <h2 className="text-xl font-bold text-neutral-900 mt-0.5">
                          Questions for "{exams.find(e => e.id === selectedExamId)?.title}"
                        </h2>
                      </div>
                      <button
                        id="btn-trigger-add-question"
                        onClick={() => setShowAddQuestion(!showAddQuestion)}
                        className="flex items-center gap-2 px-3 py-1.5 bg-neutral-900 hover:bg-neutral-800 text-white rounded-lg text-xs font-semibold shadow"
                      >
                        <Plus className="h-3 w-3" />
                        <span>Add Question</span>
                      </button>
                    </div>

                    {showAddQuestion && (
                      <div className="bg-neutral-50 p-6 rounded-2xl border border-neutral-200 text-xs space-y-6" id="bulk-and-manual-question-creator">
                        {/* Tab Headers */}
                        <div className="flex border-b border-neutral-200 gap-1 -mx-6 px-6 pb-2">
                          <button
                            type="button"
                            onClick={() => { setImportTab('manual'); clearBulkImport(); }}
                            className={`flex items-center gap-2 px-4 py-2 text-xs font-bold rounded-lg transition-colors cursor-pointer ${
                              importTab === 'manual'
                                ? 'bg-neutral-900 text-white shadow-sm'
                                : 'text-neutral-500 hover:bg-neutral-100 hover:text-neutral-900'
                            }`}
                          >
                            <Edit className="h-3.5 w-3.5" />
                            <span>Type-In MCQ (Options A-D) / Essay</span>
                          </button>

                          <button
                            type="button"
                            onClick={() => { setImportTab('excel'); clearBulkImport(); }}
                            className={`flex items-center gap-2 px-4 py-2 text-xs font-bold rounded-lg transition-colors cursor-pointer ${
                              importTab === 'excel'
                                ? 'bg-emerald-600 text-white shadow-sm'
                                : 'text-neutral-500 hover:bg-neutral-100 hover:text-neutral-900'
                            }`}
                          >
                            <FileSpreadsheet className="h-3.5 w-3.5" />
                            <span>Excel Spreadsheet Bulk Upload</span>
                          </button>

                          <button
                            type="button"
                            onClick={() => { setImportTab('word'); clearBulkImport(); }}
                            className={`flex items-center gap-2 px-4 py-2 text-xs font-bold rounded-lg transition-colors cursor-pointer ${
                              importTab === 'word'
                                ? 'bg-blue-600 text-white shadow-sm'
                                : 'text-neutral-500 hover:bg-neutral-100 hover:text-neutral-900'
                            }`}
                          >
                            <FileText className="h-3.5 w-3.5" />
                            <span>MS Word / Clipboard Text Parser</span>
                          </button>
                        </div>

                        {/* TAB CONTENTS */}
                        {importTab === 'manual' && (
                          <form onSubmit={handleAddQuestion} id="form-add-question" className="space-y-4">
                            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                              <div>
                                <label className="block font-semibold text-neutral-700 mb-1 uppercase tracking-wider text-[10px]">Question Format</label>
                                <select
                                  value={qType}
                                  onChange={(e) => setQType(e.target.value as 'objective' | 'theory')}
                                  className="w-full border border-neutral-200 rounded p-2 bg-white font-bold text-neutral-800"
                                >
                                  <option value="objective">Objective (MCQ)</option>
                                  <option value="theory">Theory (Essay Answer)</option>
                                </select>
                              </div>
                              <div>
                                <label className="block font-semibold text-neutral-700 mb-1 uppercase tracking-wider text-[10px]">Points / Weight</label>
                                <input
                                  id="q-input-points"
                                  type="number"
                                  min="1"
                                  required
                                  value={qPoints}
                                  onChange={(e) => setQPoints(Number(e.target.value))}
                                  className="w-full border border-neutral-200 rounded p-2 bg-white font-bold"
                                />
                              </div>
                              <div>
                                <label className="block font-semibold text-neutral-700 mb-1 uppercase tracking-wider text-[10px]/[13px]">⏱️ Time Reading (Seconds)</label>
                                <input
                                  id="q-input-reading-time"
                                  type="number"
                                  min="0"
                                  required
                                  value={qReadingTime}
                                  onChange={(e) => setQReadingTime(Number(e.target.value))}
                                  placeholder="e.g. 60 (0 = unlimited)"
                                  className="w-full border border-neutral-200 rounded p-2 bg-white font-bold font-mono text-neutral-800"
                                />
                              </div>
                            </div>

                            <div>
                              <label className="block font-bold text-neutral-700 mb-1">Question Description Text</label>
                              <textarea
                                id="q-input-text"
                                required
                                rows={3}
                                value={qText}
                                onChange={(e) => setQText(e.target.value)}
                                placeholder={qType === 'objective' ? 'Type the objective A-D MCQ question description here...' : 'Type the theory essay question description here...'}
                                className="w-full border border-neutral-200 rounded p-2 text-sm focus:ring-1 focus:ring-neutral-900 bg-white"
                              />
                            </div>

                            {qType === 'objective' ? (
                              <>
                                <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
                                  <div>
                                    <label className="block font-bold text-neutral-600 mb-1">A. Option A Alternate</label>
                                    <input
                                      id="q-input-opt-a"
                                      type="text"
                                      required={qType === 'objective'}
                                      value={qOptA}
                                      onChange={(e) => setQOptA(e.target.value)}
                                      placeholder="Value for alternate A"
                                      className="w-full border border-neutral-200 rounded p-2 bg-white text-neutral-800"
                                    />
                                  </div>
                                  <div>
                                    <label className="block font-bold text-neutral-600 mb-1">B. Option B Alternate</label>
                                    <input
                                      id="q-input-opt-b"
                                      type="text"
                                      required={qType === 'objective'}
                                      value={qOptB}
                                      onChange={(e) => setQOptB(e.target.value)}
                                      placeholder="Value for alternate B"
                                      className="w-full border border-neutral-200 rounded p-2 bg-white text-neutral-800"
                                    />
                                  </div>
                                  <div>
                                    <label className="block font-bold text-neutral-600 mb-1">C. Option C Alternate</label>
                                    <input
                                      id="q-input-opt-c"
                                      type="text"
                                      required={qType === 'objective'}
                                      value={qOptC}
                                      onChange={(e) => setQOptC(e.target.value)}
                                      placeholder="Value for alternate C"
                                      className="w-full border border-neutral-200 rounded p-2 bg-white text-neutral-800"
                                    />
                                  </div>
                                  <div>
                                    <label className="block font-bold text-neutral-600 mb-1">D. Option D Alternate</label>
                                    <input
                                      id="q-input-opt-d"
                                      type="text"
                                      required={qType === 'objective'}
                                      value={qOptD}
                                      onChange={(e) => setQOptD(e.target.value)}
                                      placeholder="Value for alternate D"
                                      className="w-full border border-neutral-200 rounded p-2 bg-white text-neutral-800"
                                    />
                                  </div>
                                </div>

                                <div className="w-1/3">
                                  <label className="block font-bold text-neutral-700 mb-1">Correct Answer Letter Choice</label>
                                  <select
                                    id="q-input-correct"
                                    value={qCorrect}
                                    onChange={(e) => setQCorrect(e.target.value as 'A' | 'B' | 'C' | 'D')}
                                    className="w-full border border-neutral-200 rounded p-2 bg-white font-semibold text-neutral-800"
                                  >
                                    <option value="A">Choice A</option>
                                    <option value="B">Choice B</option>
                                    <option value="C">Choice C</option>
                                    <option value="D">Choice D</option>
                                  </select>
                                </div>
                              </>
                            ) : (
                              <div>
                                <label className="block font-semibold text-neutral-700 mb-1">Grading Criteria & Model Key Answers (Keywords expected)</label>
                                <textarea
                                  value={qCorrectAnswerText}
                                  onChange={(e) => setQCorrectAnswerText(e.target.value)}
                                  placeholder="e.g. Expected keywords: speed, density, transport, traffic. System assists assessors with these key items."
                                  rows={3}
                                  className="w-full border border-neutral-200 rounded p-2 text-sm focus:ring-1 focus:ring-neutral-900 bg-white"
                                />
                              </div>
                            )}

                            <div>
                              <label className="block font-bold text-neutral-600 mb-1">Explanation of Correct Answer</label>
                              <input
                                type="text"
                                value={qExplanation}
                                onChange={(e) => setQExplanation(e.target.value)}
                                placeholder="Why matches the core curriculum?"
                                className="w-full border border-neutral-200 rounded p-2 bg-white"
                              />
                            </div>

                            <div className="bg-white p-4 rounded-xl border border-neutral-200 space-y-3 shadow-xs">
                              <span className="block font-bold text-neutral-800 uppercase tracking-wider text-[10px]">Publishing Schedule Settings</span>
                              <div className="flex flex-wrap items-center gap-6">
                                <label className="flex items-center gap-2 cursor-pointer text-xs font-semibold text-neutral-700">
                                  <input
                                    type="radio"
                                    name="publishTypeManual"
                                    checked={qPublishImmediately}
                                    onChange={() => setQPublishImmediately(true)}
                                    className="text-neutral-900 focus:ring-neutral-900"
                                  />
                                  <span>Publish Immediately</span>
                                </label>
                                <label className="flex items-center gap-2 cursor-pointer text-xs font-semibold text-neutral-700">
                                  <input
                                    type="radio"
                                    name="publishTypeManual"
                                    checked={!qPublishImmediately}
                                    onChange={() => {
                                      setQPublishImmediately(false);
                                      if (!qPublishAt) {
                                        const localNow = new Date();
                                        localNow.setMinutes(localNow.getMinutes() + 10);
                                        const offset = localNow.getTimezoneOffset();
                                        const localISO = new Date(localNow.getTime() - (offset*60*1000)).toISOString().slice(0, 16);
                                        setQPublishAt(localISO);
                                      }
                                    }}
                                    className="text-neutral-900 focus:ring-neutral-900"
                                  />
                                  <span>Schedule Release Time</span>
                                </label>
                              </div>
                              {!qPublishImmediately && (
                                <div className="pt-2 animate-fade-in max-w-sm">
                                  <label className="block text-[10px] uppercase font-bold text-neutral-500 mb-1">Selected Publication Date & Time</label>
                                  <input
                                    type="datetime-local"
                                    required={!qPublishImmediately}
                                    value={qPublishAt}
                                    onChange={(e) => setQPublishAt(e.target.value)}
                                    className="w-full border border-neutral-200 rounded p-2 bg-white font-semibold text-neutral-800"
                                  />
                                  <p className="text-[10px] text-neutral-405 text-neutral-550 mt-1">This question will be hidden from students until this configured date and time.</p>
                                </div>
                              )}
                            </div>

                            <div className="flex justify-end gap-2 text-xs pt-2">
                              <button type="button" onClick={() => setShowAddQuestion(false)} className="px-3 py-1.5 border border-neutral-200 rounded text-neutral-600">Cancel</button>
                              <button type="submit" id="btn-submit-question" className="px-4 py-1.5 bg-neutral-900 text-white rounded font-bold shadow-sm">Add to Quiz</button>
                            </div>
                          </form>
                        )}

                        {importTab === 'excel' && (
                          <div className="space-y-4">
                            <div className="p-4 bg-emerald-50 border border-emerald-100 rounded-xl text-emerald-800 space-y-2">
                              <h4 className="font-bold flex items-center gap-1.5 text-xs">
                                <FileSpreadsheet className="h-4 w-4" />
                                <span>Excel Spreadsheet Bulk Import Instructions</span>
                              </h4>
                              <p className="text-[11px] leading-relaxed">
                                Upload an Excel spreadsheet (<code>.xlsx</code>, <code>.xls</code>, or <code>.csv</code>) matching these headers in the very first row. Order is irrelevant:
                              </p>
                              <div className="bg-white/80 p-2.5 rounded text-[10px] font-mono grid grid-cols-2 sm:grid-cols-3 gap-1 shadow-sm border border-emerald-150">
                                <div>• <strong>Question</strong> / <strong>Text</strong></div>
                                <div>• <strong>A</strong> / <strong>Option A</strong></div>
                                <div>• <strong>B</strong> / <strong>Option B</strong></div>
                                <div>• <strong>C</strong> / <strong>Option C</strong></div>
                                <div>• <strong>D</strong> / <strong>Option D</strong></div>
                                <div>• <strong>Correct Option</strong> (A-D)</div>
                              </div>
                            </div>

                            <div className="flex items-center justify-center w-full">
                              <label className="flex flex-col items-center justify-center w-full h-32 border-2 border-emerald-200 border-dashed rounded-xl cursor-pointer bg-white hover:bg-emerald-50/20 transition-all text-center p-4">
                                <div className="flex flex-col items-center justify-center pt-2">
                                  <Upload className="w-8 h-8 text-emerald-500 mb-2" />
                                  <p className="mb-1 text-xs font-bold text-neutral-700">Click to upload spreadsheet or drag & drop</p>
                                  <p className="text-[10px] text-neutral-400 font-mono">Accepts .xlsx, .xls, .csv files</p>
                                </div>
                                <input
                                  type="file"
                                  accept=".xlsx, .xls, .csv"
                                  className="hidden"
                                  onChange={handleExcelUpload}
                                />
                              </label>
                            </div>

                            {excelFileName && (
                              <div className="text-xs text-neutral-650 flex justify-between items-center bg-white p-2 border border-neutral-100 rounded">
                                <span>📁 Spreadsheet Selected: <strong>{excelFileName}</strong></span>
                                <button type="button" onClick={clearBulkImport} className="text-neutral-400 hover:text-red-500 font-bold uppercase text-[9px] cursor-pointer">Clear</button>
                              </div>
                            )}
                          </div>
                        )}

                        {importTab === 'word' && (
                          <div className="space-y-4">
                            <div className="p-4 bg-blue-50 border border-blue-100 rounded-xl text-blue-800 space-y-2">
                              <h4 className="font-bold flex items-center gap-1.5 text-xs">
                                <FileText className="h-4 w-4" />
                                <span>MS Word / Plain Text Questionnaire Block Instructions</span>
                              </h4>
                              <p className="text-[11px] leading-relaxed">
                                Copy questions directly from your MS Word document and paste them in the rich textual input container below. The extractor automatically processes multiple questions! Ensure matches look like this:
                              </p>
                              <pre className="bg-white/80 p-2.5 rounded text-[10px] font-mono shadow-sm border border-blue-150 leading-tight">
{`1. What is the fundamental core of physics?
A. Newtonian motion
B. Thermal dynamic equations
C. Quantum computing rules
D. Mechanics and gravity fields
Answer: A`}
                              </pre>
                            </div>

                            <div className="space-y-2">
                              <label className="block font-bold text-neutral-700">Paste questions from Word / Document:</label>
                              <textarea
                                rows={8}
                                value={rawTextToParse}
                                onChange={(e) => setRawTextToParse(e.target.value)}
                                placeholder="Paste your formatted quiz here...&#10;1. What is capital of Spain?&#10;A. Barcelona&#10;B. Madrid&#10;C. Seville&#10;D. Valencia&#10;Answer: B"
                                className="w-full border border-neutral-200 rounded-lg p-3 text-xs bg-white font-mono focus:ring-1 focus:ring-blue-500"
                              />
                            </div>

                            <div className="flex gap-2">
                              <button
                                type="button"
                                onClick={handleWordTextParse}
                                className="px-4 py-1.5 bg-blue-600 hover:bg-blue-700 text-white rounded font-bold shadow-sm cursor-pointer"
                              >
                                Extract Questions
                              </button>
                              <button
                                type="button"
                                onClick={clearBulkImport}
                                className="px-3 py-1.5 border border-neutral-200 text-neutral-600 rounded cursor-pointer"
                              >
                                Reset Text
                              </button>
                            </div>
                          </div>
                        )}

                        {/* Progress Status Message */}
                        {importProgress && (
                          <div className="p-3 bg-neutral-100 border border-neutral-200 rounded font-semibold text-neutral-800 text-xs">
                            📢 {importProgress}
                          </div>
                        )}

                        {/* Parsed Preview Sheet */}
                        {previewQuestions.length > 0 && (
                          <div className="space-y-4 border-t border-neutral-200 pt-4 animate-fade-in">
                            <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-2">
                              <h4 className="font-bold text-neutral-900 flex items-center gap-1.5">
                                <CheckCircle className="h-4 w-4 text-emerald-600" />
                                <span>Parsed {previewQuestions.length} Questions (Preview Key sheet)</span>
                              </h4>
                              <div className="flex gap-2 font-bold text-[11px]">
                                <button
                                  type="button"
                                  onClick={handleSaveBulkQuestions}
                                  className="px-4 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded shadow-sm cursor-pointer"
                                >
                                  Save & Import All to Exam
                                </button>
                                <button
                                  type="button"
                                  onClick={clearBulkImport}
                                  className="px-3 py-1.5 bg-neutral-200 text-neutral-700 rounded hover:bg-neutral-300 cursor-pointer"
                                >
                                  Cancel Import
                                </button>
                              </div>
                            </div>

                            <div className="max-h-72 overflow-y-auto space-y-3 bg-white p-3 border border-neutral-200 rounded-xl shadow-inner">
                              {previewQuestions.map((pq, pIdx) => (
                                <div key={pq.id} className="p-3 bg-neutral-50 border border-neutral-100 rounded-lg text-[11px] space-y-1">
                                  <div className="flex justify-between">
                                    <span className="font-bold text-neutral-700">Question {pIdx + 1}: <div className="font-medium text-neutral-800 inline">{renderQuestionTextWithLineBreaks(pq.text)}</div></span>
                                    <span className="font-mono text-neutral-500 font-bold">({pq.points} pt)</span>
                                  </div>
                                  <div className="grid grid-cols-2 gap-2 pl-3 py-1 text-neutral-600">
                                    <div className={pq.correctOption === 'A' ? 'font-bold text-emerald-700' : ''}>A. {pq.options?.[0]}</div>
                                    <div className={pq.correctOption === 'B' ? 'font-bold text-emerald-700' : ''}>B. {pq.options?.[1]}</div>
                                    <div className={pq.correctOption === 'C' ? 'font-bold text-emerald-700' : ''}>C. {pq.options?.[2]}</div>
                                    <div className={pq.correctOption === 'D' ? 'font-bold text-emerald-700' : ''}>D. {pq.options?.[3]}</div>
                                  </div>
                                  <div className="text-[10px] text-emerald-750 font-bold uppercase tracking-wider bg-emerald-100/40 px-2 py-0.5 rounded inline-block">
                                    Correct: Option {pq.correctOption}
                                  </div>
                                </div>
                              ))}
                            </div>
                          </div>
                        )}
                      </div>
                    )}

                    {/* Questions Table */}
                    <div className="space-y-4">
                      {/* Admin List of Questions Search Bar */}
                      <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 bg-white p-3.5 rounded-xl border border-neutral-200 shadow-2xs">
                        <div className="flex items-center gap-2 w-full sm:max-w-md">
                          <div className="relative flex-1">
                            <Search className="absolute left-3 top-2.5 h-3.5 w-3.5 text-neutral-400" />
                            <input
                              type="text"
                              placeholder="Search exam questions by prompt, text, or option..."
                              value={questionSearchQuery}
                              onChange={(e) => setQuestionSearchQuery(e.target.value)}
                              className="w-full pl-9 pr-3 py-2 border border-neutral-200 rounded-lg text-xs focus:ring-1 focus:ring-neutral-900 focus:outline-none"
                            />
                          </div>
                          <button
                            type="button"
                            onClick={() => {}}
                            className="flex items-center gap-1.5 px-3.5 py-2 bg-neutral-900 hover:bg-neutral-800 text-white font-bold text-xs rounded-lg transition-all shadow-xs cursor-pointer"
                          >
                            <Search className="h-3.5 w-3.5" />
                            <span>Search</span>
                          </button>
                        </div>
                        <div className="text-[11px] font-mono text-neutral-500">
                          Showing: <strong className="text-slate-800">{examQuestions.filter(q => !questionSearchQuery || q.text?.toLowerCase().includes(questionSearchQuery.toLowerCase()) || q.options?.some(opt => opt?.toLowerCase().includes(questionSearchQuery.toLowerCase()))).length}</strong> / {examQuestions.length} Questions
                        </div>
                      </div>

                      {examQuestions.length > 0 && (
                        <div className="flex flex-wrap items-center justify-between p-3 bg-neutral-50 rounded-xl border border-neutral-200 gap-3 text-xs mb-2">
                          <div className="flex items-center gap-3">
                            <label className="flex items-center gap-2 font-semibold text-neutral-700 cursor-pointer">
                              <input
                                type="checkbox"
                                checked={selectedQuestionIds.length === examQuestions.length && examQuestions.length > 0}
                                onChange={(e) => {
                                  if (e.target.checked) {
                                    setSelectedQuestionIds(examQuestions.map(q => q.id));
                                  } else {
                                    setSelectedQuestionIds([]);
                                  }
                                }}
                                className="rounded border-neutral-300 text-neutral-900 focus:ring-neutral-900 h-4 w-4 cursor-pointer"
                              />
                              <span>Select/Mark All Questions ({examQuestions.length})</span>
                            </label>
                            
                            {selectedQuestionIds.length > 0 && (
                              <span className="font-mono text-[10px] font-bold uppercase text-amber-800 bg-amber-100/60 border border-amber-200 px-2 py-0.5 rounded-full">
                                {selectedQuestionIds.length} Marked
                              </span>
                            )}
                          </div>

                          {selectedQuestionIds.length > 0 && (
                            <button
                              type="button"
                              onClick={handleBulkDeleteQuestions}
                              className="inline-flex items-center gap-2 px-4 py-2 bg-red-600 hover:bg-red-700 active:bg-red-800 text-white text-xs font-bold rounded-xl transition duration-150 cursor-pointer shadow-md select-none border border-red-700 ml-auto pointer-events-auto hover:scale-[1.02]"
                              title="Permanently delete all marked questions from this exam"
                            >
                              <Trash2 className="h-4 w-4 text-white shrink-0" />
                              <span>Delete Selected ({selectedQuestionIds.length})</span>
                            </button>
                          )}
                        </div>
                      )}

                      {examQuestions
                        .filter(q => !questionSearchQuery || q.text?.toLowerCase().includes(questionSearchQuery.toLowerCase()) || q.options?.some(opt => opt?.toLowerCase().includes(questionSearchQuery.toLowerCase())))
                        .map((q, idx) => {
                        const isQuestionSelected = selectedQuestionIds.includes(q.id);
                        return (
                          <div 
                            key={q.id} 
                            className={`p-4 border rounded-xl space-y-3 relative hover:bg-neutral-50/55 transition-colors ${
                              isQuestionSelected ? 'border-amber-400 bg-amber-50/10' : 'border-neutral-100'
                            }`}
                          >
                            {editingQuestionId === q.id ? (
                              <form 
                                onSubmit={async (e) => {
                                  e.preventDefault();
                                  if (!selectedExamId) return;
                                  try {
                                    const qRef = doc(db, 'exams', selectedExamId, 'questions', q.id);
                                    const updatedData: any = {
                                      text: editQText,
                                      type: editQType,
                                      points: Number(editQPoints),
                                      explanation: editQExplanation
                                    };
                                    if (editQType === 'objective') {
                                      updatedData.options = [editQOptA, editQOptB, editQOptC, editQOptD];
                                      updatedData.correctOption = editQCorrect;
                                      updatedData.correctAnswerText = '';
                                    } else {
                                      updatedData.options = [];
                                      updatedData.correctOption = '';
                                      updatedData.correctAnswerText = editQCorrectAnswerText;
                                    }
                                    await setDoc(qRef, updatedData, { merge: true });
                                    
                                    // Refresh local list
                                    setExamQuestions(prev => prev.map(item => item.id === q.id ? { ...item, ...updatedData } : item));
                                    setEditingQuestionId(null);
                                  } catch (error: any) {
                                    alert('Failed to save edited question: ' + error.message);
                                  }
                                }}
                                className="space-y-4 text-xs font-sans"
                              >
                                <div className="flex justify-between items-center pb-2 border-b border-neutral-200">
                                  <span className="font-bold text-neutral-800 flex items-center gap-1.5">
                                    <Clock className="h-4 w-4 text-blue-600" />
                                    <span>Edit Question Details (Q{idx + 1})</span>
                                  </span>
                                  <button
                                    type="button"
                                    onClick={() => setEditingQuestionId(null)}
                                    className="text-[10px] text-neutral-400 hover:text-neutral-600 uppercase font-black cursor-pointer border-0 bg-transparent"
                                  >
                                    Cancel ×
                                  </button>
                                </div>

                                <div className="space-y-3">
                                  <div>
                                    <label className="block text-[9px] uppercase font-bold text-neutral-500 mb-1">Question Description Text</label>
                                    <textarea
                                      required
                                      value={editQText}
                                      onChange={(e) => setEditQText(e.target.value)}
                                      rows={2}
                                      className="w-full border border-neutral-200 rounded p-1.5 bg-white font-medium text-neutral-800 focus:ring-1 focus:ring-neutral-900 focus:outline-none"
                                    />
                                  </div>

                                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                                    <div>
                                      <label className="block text-[9px] uppercase font-bold text-neutral-500 mb-1">Question Format</label>
                                      <select
                                        value={editQType}
                                        onChange={(e) => setEditQType(e.target.value as 'objective' | 'theory')}
                                        className="w-full border border-neutral-200 rounded p-1.5 bg-white font-medium text-neutral-800 focus:ring-1 focus:ring-neutral-900 focus:outline-none"
                                      >
                                        <option value="objective">Objective (MCQ)</option>
                                        <option value="theory">Theory / Essay</option>
                                      </select>
                                    </div>
                                    <div>
                                      <label className="block text-[9px] uppercase font-bold text-neutral-500 mb-1">Weight (Points)</label>
                                      <input
                                        type="number"
                                        min="1"
                                        required
                                        value={editQPoints}
                                        onChange={(e) => setEditQPoints(Number(e.target.value))}
                                        className="w-full border border-neutral-200 rounded p-1.5 bg-white font-semibold text-neutral-800 focus:ring-1 focus:ring-neutral-900 focus:outline-none"
                                      />
                                    </div>
                                  </div>

                                  {editQType === 'objective' ? (
                                    <div className="space-y-2 pt-1">
                                      <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                                        <div>
                                          <label className="block text-[9px] uppercase font-bold text-neutral-455 mb-0.5">Option A</label>
                                          <input
                                            required={editQType === 'objective'}
                                            type="text"
                                            placeholder="A choice"
                                            value={editQOptA}
                                            onChange={(e) => setEditQOptA(e.target.value)}
                                            className="w-full border border-neutral-200 rounded p-1 bg-white text-neutral-800 focus:outline-none focus:ring-1 focus:ring-neutral-900"
                                          />
                                        </div>
                                        <div>
                                          <label className="block text-[9px] uppercase font-bold text-neutral-455 mb-0.5">Option B</label>
                                          <input
                                            required={editQType === 'objective'}
                                            type="text"
                                            placeholder="B choice"
                                            value={editQOptB}
                                            onChange={(e) => setEditQOptB(e.target.value)}
                                            className="w-full border border-neutral-200 rounded p-1 bg-white text-neutral-800 focus:outline-none focus:ring-1 focus:ring-neutral-900"
                                          />
                                        </div>
                                        <div>
                                          <label className="block text-[9px] uppercase font-bold text-neutral-455 mb-0.5">Option C</label>
                                          <input
                                            required={editQType === 'objective'}
                                            type="text"
                                            placeholder="C choice"
                                            value={editQOptC}
                                            onChange={(e) => setEditQOptC(e.target.value)}
                                            className="w-full border border-neutral-200 rounded p-1 bg-white text-neutral-800 focus:outline-none focus:ring-1 focus:ring-neutral-900"
                                          />
                                        </div>
                                        <div>
                                          <label className="block text-[9px] uppercase font-bold text-neutral-455 mb-0.5">Option D</label>
                                          <input
                                            required={editQType === 'objective'}
                                            type="text"
                                            placeholder="D choice"
                                            value={editQOptD}
                                            onChange={(e) => setEditQOptD(e.target.value)}
                                            className="w-full border border-neutral-200 rounded p-1 bg-white text-neutral-800 focus:outline-none focus:ring-1 focus:ring-neutral-900"
                                          />
                                        </div>
                                      </div>
                                      <div className="max-w-xs">
                                        <label className="block text-[9px] uppercase font-bold text-neutral-500 mb-1">Correct Option Selection</label>
                                        <select
                                          value={editQCorrect}
                                          onChange={(e) => setEditQCorrect(e.target.value as 'A' | 'B' | 'C' | 'D')}
                                          className="w-full border border-neutral-200 rounded p-1.5 bg-white font-bold text-neutral-800 focus:outline-none focus:ring-1 focus:ring-neutral-900"
                                        >
                                          <option value="A">Choice A</option>
                                          <option value="B">Choice B</option>
                                          <option value="C">Choice C</option>
                                          <option value="D">Choice D</option>
                                        </select>
                                      </div>
                                    </div>
                                  ) : (
                                    <div>
                                      <label className="block text-[9px] uppercase font-bold text-neutral-500 mb-1">Model Answer / Key Keywords Criteria (for automatic theory rubrics evaluation)</label>
                                      <textarea
                                        required={editQType === 'theory'}
                                        placeholder="Write critical keywords or grading criteria guidelines..."
                                        value={editQCorrectAnswerText}
                                        onChange={(e) => setEditQCorrectAnswerText(e.target.value)}
                                        rows={2}
                                        className="w-full border border-neutral-200 rounded p-1.5 bg-white text-neutral-800 focus:outline-none focus:ring-1 focus:ring-neutral-900"
                                      />
                                    </div>
                                  )}

                                  <div>
                                    <label className="block text-[9px] uppercase font-semibold text-neutral-400 mb-1">Teaching Explanation / Rationale (Optional)</label>
                                    <input
                                      type="text"
                                      value={editQExplanation || ''}
                                      onChange={(e) => setEditQExplanation(e.target.value)}
                                      placeholder="Explain why the answer is correct..."
                                      className="w-full border border-neutral-200 rounded p-1.5 text-neutral-750 bg-white focus:outline-none focus:ring-1 focus:ring-neutral-950"
                                    />
                                  </div>
                                </div>

                                <div className="flex justify-end gap-2 pt-1">
                                  <button
                                    type="button"
                                    onClick={() => setEditingQuestionId(null)}
                                    className="px-3 py-1 border border-neutral-250 rounded text-neutral-600 bg-white hover:bg-neutral-50 cursor-pointer text-xs"
                                  >
                                    Cancel
                                  </button>
                                  <button
                                    type="submit"
                                    className="px-4 py-1.5 bg-blue-650 hover:bg-blue-700 text-white font-bold rounded shadow-xs cursor-pointer border-0 text-xs"
                                  >
                                    Save Question Changes
                                  </button>
                                </div>
                              </form>
                            ) : (
                              <>
                                <div className="flex justify-between items-start pr-10">
                              <div className="flex items-start gap-2.5">
                                <input
                                  type="checkbox"
                                  checked={isQuestionSelected}
                                  onChange={(e) => {
                                    if (e.target.checked) {
                                      setSelectedQuestionIds(prev => [...prev, q.id]);
                                    } else {
                                      setSelectedQuestionIds(prev => prev.filter(id => id !== q.id));
                                    }
                                  }}
                                  className="mt-1 rounded border-neutral-300 text-neutral-900 focus:ring-neutral-900 h-4 w-4 cursor-pointer"
                                />
                                <div>
                                  <span className="inline-flex items-center justify-center p-1 font-mono text-xs font-bold text-neutral-500 bg-neutral-100 rounded mr-2">Q{idx + 1}</span>
                                  <span className={`px-1.5 py-0.5 rounded text-[8px] font-bold uppercase font-mono mr-2 ${
                                    q.type === 'theory' ? 'bg-amber-100 text-amber-700' : 'bg-blue-100 text-blue-700'
                                  }`}>
                                    {q.type || 'objective'}
                                  </span>
                                  <span className="font-bold text-neutral-800">
                                    {renderQuestionTextWithLineBreaks(q.text)}
                                  </span>
                                </div>
                              </div>
                              <span className="text-xs font-semibold bg-neutral-100 px-2 py-0.5 rounded text-neutral-600 font-mono">({q.points} pt)</span>
                            </div>

                          {(!q.type || q.type === 'objective') ? (
                            <div className="grid grid-cols-1 md:grid-cols-2 gap-2 text-xs pl-8">
                              <div className={`p-2 rounded border ${q.correctOption === 'A' ? 'bg-emerald-50 border-emerald-200 text-emerald-800 font-semibold' : 'bg-white border-neutral-100'}`}>
                                A. {q.options?.[0] || 'A'}
                              </div>
                              <div className={`p-2 rounded border ${q.correctOption === 'B' ? 'bg-emerald-50 border-emerald-200 text-emerald-800 font-semibold' : 'bg-white border-neutral-100'}`}>
                                B. {q.options?.[1] || 'B'}
                              </div>
                              <div className={`p-2 rounded border ${q.correctOption === 'C' ? 'bg-emerald-55 border-emerald-200 text-emerald-800 font-semibold' : 'bg-white border-neutral-100'}`}>
                                C. {q.options?.[2] || 'C'}
                              </div>
                              <div className={`p-2 rounded border ${q.correctOption === 'D' ? 'bg-emerald-50 border-emerald-200 text-emerald-800 font-semibold' : 'bg-white border-neutral-100'}`}>
                                D. {q.options?.[3] || 'D'}
                              </div>
                            </div>
                          ) : (
                            <div className="pl-8 text-xs">
                              <div className="text-slate-600 border-l-2 border-amber-500 pl-3 bg-amber-50/40 py-1.5 rounded-r">
                                <span className="font-bold text-[9px] uppercase font-mono text-amber-700 block mb-0.50">Key Answer Rubrics & Criteria</span>
                                <p className="font-medium text-slate-800">{q.correctAnswerText || 'No grading criteria/keywords established.'}</p>
                              </div>
                            </div>
                          )}

                          {q.explanation && (
                            <div className="text-xs text-neutral-500 italic pl-8 mt-1">
                              <strong>Explanation:</strong> {q.explanation}
                            </div>
                          )}

                          {/* Assignment Target Control Panel */}
                          {assigningQuestionId === q.id ? (
                            <div className="mt-4 p-4 bg-slate-50 border border-slate-200 rounded-xl space-y-3 animate-fade-in text-xs max-w-xl ml-8">
                              <div className="flex justify-between items-center pb-2 border-b border-slate-200">
                                <span className="font-bold text-slate-800 flex items-center gap-1.5">
                                  <Users className="h-3.5 w-3.5 text-slate-600" />
                                  <span>Designate Eligible Students for this Question</span>
                                </span>
                                <button
                                  type="button"
                                  onClick={() => setAssigningQuestionId(null)}
                                  className="text-[10px] text-slate-400 hover:text-slate-600 uppercase font-black cursor-pointer"
                                >
                                  Close Box ×
                                </button>
                              </div>
                              
                              <div className="space-y-2">
                                <label className="flex items-center gap-2.5 p-2 bg-white rounded-lg border border-slate-150 cursor-pointer">
                                  <input
                                    type="checkbox"
                                    checked={assigningUids.length === 0}
                                    onChange={(e) => {
                                      if (e.target.checked) {
                                        setAssigningUids([]);
                                      }
                                    }}
                                    className="rounded border-slate-350 text-neutral-900 focus:ring-neutral-900"
                                  />
                                  <div>
                                    <span className="font-bold text-slate-800 text-[11px]">Available to ALL Students</span>
                                    <p className="text-[10px] text-slate-400">If unchecked, you can restrict this question to specific students below.</p>
                                  </div>
                                </label>
                              </div>

                              {assigningUids.length > 0 && (
                                <div className="space-y-2 bg-white p-3 rounded-lg border border-slate-200">
                                  <span className="block font-black text-slate-505 uppercase tracking-wider text-[9px] mb-1">
                                    Select Students ({assigningUids.length} currently assigned):
                                  </span>
                                  <div className="max-h-40 overflow-y-auto divide-y divide-neutral-100 pr-1">
                                    {visibleStudents.map((student) => {
                                      const isChecked = assigningUids.includes(student.uid);
                                      return (
                                        <label key={student.uid} className="flex items-center gap-2.5 py-1.5 hover:bg-neutral-50 rounded pl-1 cursor-pointer">
                                          <input
                                            type="checkbox"
                                            checked={isChecked}
                                            onChange={(e) => {
                                              if (e.target.checked) {
                                                setAssigningUids(prev => [...prev, student.uid]);
                                              } else {
                                                setAssigningUids(prev => prev.filter(uid => uid !== student.uid));
                                              }
                                            }}
                                            className="rounded border-slate-300 text-neutral-900 focus:ring-neutral-900"
                                          />
                                          <div className="flex-1 min-w-0 text-[11px]">
                                            <div className="font-bold text-slate-800 truncate">{student.name}</div>
                                            <div className="text-[10px] text-slate-500 font-mono flex flex-wrap gap-x-2">
                                              <span>{student.email}</span>
                                              {student.regNumber && <span>• Reg: {student.regNumber}</span>}
                                            </div>
                                          </div>
                                        </label>
                                      );
                                    })}
                                    {visibleStudents.length === 0 && (
                                      <p className="text-center py-2 text-neutral-400 text-[10px] font-mono">No students registered in database yet.</p>
                                    )}
                                  </div>
                                </div>
                              )}

                              <div className="flex justify-end gap-2 pt-1">
                                <button
                                  type="button"
                                  onClick={() => setAssigningQuestionId(null)}
                                  className="px-2.5 py-1 border border-slate-200 rounded text-slate-650 bg-white hover:bg-slate-50"
                                >
                                  Discard
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleSaveAssignment(q.id)}
                                  className="px-3.5 py-1 bg-neutral-900 hover:bg-neutral-800 text-white font-bold rounded shadow-sm"
                                >
                                  Save Question Access Rules
                                </button>
                              </div>
                            </div>
                          ) : (
                            <>
                              {/* Option A: Access targeting */}
                              <div className="flex flex-wrap items-center justify-between text-[11px] bg-slate-50/70 p-2.5 rounded-xl border border-slate-100 mt-2 gap-2 ml-8">
                                <div className="flex items-center gap-2">
                                  <Users className="h-3.5 w-3.5 text-slate-500" />
                                  <span className="text-slate-500 font-medium">Class Eligibility:</span>
                                  {(!q.assignedStudentUids || q.assignedStudentUids.length === 0) ? (
                                    <span className="px-2 py-0.5 rounded-md bg-slate-100 text-slate-700 font-bold border border-slate-200 uppercase tracking-widest text-[8px]">
                                      👥 Unlocked (All Students)
                                    </span>
                                  ) : (
                                    <span className="px-2 py-0.5 rounded-md bg-neutral-900 text-neutral-50 font-bold uppercase tracking-widest text-[8px] flex items-center gap-1.5">
                                      🔒 Restricted to {q.assignedStudentUids.length} {q.assignedStudentUids.length === 1 ? 'student' : 'students'}
                                    </span>
                                  )}
                                </div>
                                
                                <button
                                  type="button"
                                  onClick={() => {
                                    setAssigningQuestionId(q.id);
                                    setAssigningUids(q.assignedStudentUids || []);
                                  }}
                                  className="flex items-center gap-1 text-[10px] text-slate-750 hover:text-neutral-950 font-bold border border-slate-250 hover:border-neutral-900 px-2 py-1 rounded-md bg-white shadow-xs transition-all cursor-pointer"
                                >
                                  <Target className="h-3.5 w-3.5 text-neutral-600" />
                                  <span>Modify Viewers</span>
                                </button>
                              </div>

                              {/* Option B: Publish schedule */}
                              {schedulingQuestionId === q.id ? (
                                <div className="mt-2 p-4 bg-amber-50/70 border border-amber-200 rounded-xl space-y-3 animate-fade-in text-xs max-w-xl ml-8">
                                  <div className="flex justify-between items-center pb-2 border-b border-amber-200">
                                    <span className="font-bold text-amber-900 flex items-center gap-1.5">
                                      <Clock className="h-3.5 w-3.5 text-amber-700" />
                                      <span>Configure Publishing Schedule</span>
                                    </span>
                                    <button
                                      type="button"
                                      onClick={() => setSchedulingQuestionId(null)}
                                      className="text-[10px] text-amber-600 hover:text-amber-800 uppercase font-black cursor-pointer"
                                    >
                                      Close ×
                                    </button>
                                  </div>
                                  
                                  <div className="space-y-3 bg-white p-3 rounded-lg border border-amber-150">
                                    <div className="flex flex-wrap items-center gap-6">
                                      <label className="flex items-center gap-2 cursor-pointer text-xs font-semibold text-neutral-700">
                                        <input
                                          type="radio"
                                          name={`schedType-${q.id}`}
                                          checked={schedStatus === 'live'}
                                          onChange={() => setSchedStatus('live')}
                                          className="text-neutral-900 focus:ring-neutral-900"
                                        />
                                        <span>⚡ Publish Immediately (Live)</span>
                                      </label>
                                      <label className="flex items-center gap-2 cursor-pointer text-xs font-semibold text-neutral-700">
                                        <input
                                          type="radio"
                                          name={`schedType-${q.id}`}
                                          checked={schedStatus === 'scheduled'}
                                          onChange={() => {
                                            setSchedStatus('scheduled');
                                            if (!schedAt) {
                                              const localNow = new Date();
                                              localNow.setMinutes(localNow.getMinutes() + 10);
                                              const offset = localNow.getTimezoneOffset();
                                              const localISO = new Date(localNow.getTime() - (offset*60*1000)).toISOString().slice(0, 16);
                                              setSchedAt(localISO);
                                            }
                                          }}
                                          className="text-neutral-900 focus:ring-neutral-900"
                                        />
                                        <span>🕒 Schedule Future Release</span>
                                      </label>
                                      <label className="flex items-center gap-2 cursor-pointer text-xs font-semibold text-neutral-700">
                                        <input
                                          type="radio"
                                          name={`schedType-${q.id}`}
                                          checked={schedStatus === 'private'}
                                          onChange={() => setSchedStatus('private')}
                                          className="text-neutral-900 focus:ring-neutral-900"
                                        />
                                        <span>Draft / Private (Hidden)</span>
                                      </label>
                                    </div>
                                    
                                    {schedStatus === 'scheduled' && (
                                      <div className="pt-1 animate-fade-in max-w-sm">
                                        <label className="block text-[9px] uppercase font-bold text-neutral-500 mb-1">Release Date & Time</label>
                                        <input
                                          type="datetime-local"
                                          required={schedStatus === 'scheduled'}
                                          value={schedAt}
                                          onChange={(e) => setSchedAt(e.target.value)}
                                          className="w-full border border-neutral-200 rounded p-1.5 bg-white font-medium text-neutral-800"
                                        />
                                      </div>
                                    )}
                                  </div>

                                  <div className="flex justify-end gap-2 pt-1">
                                    <button
                                      type="button"
                                      onClick={() => setSchedulingQuestionId(null)}
                                      className="px-2.5 py-1 border border-amber-250 rounded text-neutral-600 bg-white hover:bg-neutral-50"
                                    >
                                      Discard
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => handleSaveScheduling(q.id)}
                                      className="px-3.5 py-1 bg-amber-600 hover:bg-amber-700 text-white font-bold rounded shadow-sm"
                                    >
                                      Save Schedule Settings
                                    </button>
                                  </div>
                                </div>
                              ) : (
                                <div className="flex flex-wrap items-center justify-between text-[11px] bg-amber-50/20 p-2.5 rounded-xl border border-amber-100/50 mt-2 gap-2 ml-8">
                                  <div className="flex items-center gap-2">
                                    <Clock className="h-3.5 w-3.5 text-amber-600" />
                                    <span className="text-slate-500 font-medium">Publishing Status:</span>
                                    {q.isPrivate === true || q.status === 'private' ? (
                                      <span className="px-2 py-0.5 rounded-md bg-rose-100 text-rose-800 font-bold border border-rose-200 uppercase tracking-widest text-[8px]">
                                        🔒 Private (Draft)
                                      </span>
                                    ) : q.publishImmediately !== false ? (
                                      <span className="px-2 py-0.5 rounded-md bg-emerald-100 text-emerald-800 font-bold border border-emerald-200 uppercase tracking-widest text-[8px]">
                                        ⚡ Immediate (Live)
                                      </span>
                                    ) : (
                                      <span className={`px-2 py-0.5 rounded-md font-bold uppercase tracking-widest text-[8px] border ${
                                        new Date() >= new Date(q.publishAt || '')
                                          ? 'bg-emerald-100 text-emerald-800 border-emerald-200'
                                          : 'bg-amber-100 text-amber-800 border-amber-200'
                                      }`}>
                                        🕒 Scheduled: {q.publishAt ? new Date(q.publishAt).toLocaleString() : '—'} 
                                        {new Date() >= new Date(q.publishAt || '') ? ' (Now Live)' : ' (Pending)'}
                                      </span>
                                    )}
                                  </div>
                                  
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setSchedulingQuestionId(q.id);
                                      if (q.isPrivate === true || q.status === 'private') {
                                        setSchedStatus('private');
                                      } else if (q.publishImmediately !== false) {
                                        setSchedStatus('live');
                                      } else {
                                        setSchedStatus('scheduled');
                                      }
                                      setSchedAt(q.publishAt || '');
                                    }}
                                    className="flex items-center gap-1 text-[10px] text-amber-800 hover:text-amber-950 font-bold border border-amber-200 hover:border-amber-400 px-2 py-1 rounded-md bg-white shadow-xs transition-all cursor-pointer"
                                  >
                                    <Clock className="h-3.5 w-3.5 text-amber-605" />
                                    <span>Setup Schedule</span>
                                  </button>
                                </div>
                              )}

                              {/* Option C: Reading / Answering Time */}
                              {editingReadingTimeQuestionId === q.id ? (
                                <div className="mt-2 p-4 bg-blue-50/70 border border-blue-200 rounded-xl space-y-3 animate-fade-in text-xs max-w-xl ml-8">
                                  <div className="flex justify-between items-center pb-2 border-b border-blue-200">
                                    <span className="font-bold text-blue-900 flex items-center gap-1.5">
                                      <Clock className="h-3.5 w-3.5 text-blue-700" />
                                      <span>Configure Answering & Reading Time</span>
                                    </span>
                                    <button
                                      type="button"
                                      onClick={() => setEditingReadingTimeQuestionId(null)}
                                      className="text-[10px] text-blue-600 hover:text-blue-800 uppercase font-black cursor-pointer"
                                    >
                                      Close ×
                                    </button>
                                  </div>
                                  
                                  <div className="space-y-3 bg-white p-3 rounded-lg border border-blue-150 font-sans">
                                    <div>
                                      <label className="block text-[10px] uppercase font-bold text-neutral-500 mb-1">Answering/Reading Time Duration (seconds)</label>
                                      <input
                                        type="number"
                                        min="0"
                                        required
                                        value={editReadingTimeSeconds}
                                        onChange={(e) => setEditReadingTimeSeconds(Number(e.target.value))}
                                        placeholder="e.g. 60 (0 = unlimited)"
                                        className="w-full border border-neutral-200 rounded p-1.5 bg-white font-mono font-semibold text-neutral-800"
                                      />
                                      <p className="text-[10px] text-neutral-500 mt-1">Students will be constrained by this per-question countdown if set to a number above 0.</p>
                                    </div>
                                  </div>

                                  <div className="flex justify-end gap-2 pt-1 font-sans">
                                    <button
                                      type="button"
                                      onClick={() => setEditingReadingTimeQuestionId(null)}
                                      className="px-2.5 py-1 border border-blue-250 rounded text-neutral-600 bg-white hover:bg-neutral-50 cursor-pointer"
                                    >
                                      Discard
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => handleSaveQuestionReadingTime(q.id)}
                                      className="px-3.5 py-1 bg-blue-600 hover:bg-blue-700 text-white font-bold rounded shadow-sm cursor-pointer"
                                    >
                                      Save Reading Time
                                    </button>
                                  </div>
                                </div>
                              ) : (
                                <div className="flex flex-wrap items-center justify-between text-[11px] bg-blue-50/20 p-2.5 rounded-xl border border-blue-100/50 mt-2 gap-2 ml-8">
                                  <div className="flex items-center gap-2">
                                    <Clock className="h-3.5 w-3.5 text-blue-600" />
                                    <span className="text-slate-500 font-medium">Question Answering / Reading Time:</span>
                                    {(q.readingTime && q.readingTime > 0) ? (
                                      <span className="px-2 py-0.5 rounded-md bg-blue-100 text-blue-800 font-bold border border-blue-200 uppercase tracking-widest text-[8px] font-mono">
                                        ⏱️ {q.readingTime} SECONDS
                                      </span>
                                    ) : (
                                      <span className="px-2 py-0.5 rounded-md bg-neutral-100 text-neutral-600 font-bold border border-neutral-200 uppercase tracking-widest text-[8px]">
                                        ♾️ UNLIMITED (EXAM DURATION ONLY)
                                      </span>
                                    )}
                                  </div>
                                  
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setEditingReadingTimeQuestionId(q.id);
                                      setEditReadingTimeSeconds(q.readingTime || 0);
                                    }}
                                    className="flex items-center gap-1 text-[10px] text-blue-800 hover:text-blue-950 font-bold border border-blue-200 hover:border-blue-400 px-2 py-1 rounded-md bg-white shadow-xs transition-all cursor-pointer"
                                  >
                                    <Clock className="h-3.5 w-3.5 text-blue-600" />
                                    <span>Modify Reading Time</span>
                                  </button>
                                </div>
                              )}
                            </>
                          )}
                        </>
                      )}

                          {editingQuestionId !== q.id && (
                            <div className="absolute top-4 right-4 flex items-center gap-1.5 z-10 font-sans">
                              <button
                                type="button"
                                onClick={() => {
                                  setEditingQuestionId(q.id);
                                  setEditQText(q.text);
                                  setEditQType(q.type || 'objective');
                                  setEditQPoints(q.points || 1);
                                  setEditQExplanation(q.explanation || '');
                                  setEditQCorrectAnswerText(q.correctAnswerText || '');
                                  if (q.options && q.options.length >= 4) {
                                    setEditQOptA(q.options[0]);
                                    setEditQOptB(q.options[1]);
                                    setEditQOptC(q.options[2]);
                                    setEditQOptD(q.options[3]);
                                  } else {
                                    setEditQOptA('');
                                    setEditQOptB('');
                                    setEditQOptC('');
                                    setEditQOptD('');
                                  }
                                  setEditQCorrect(q.correctOption || 'A');
                                }}
                                className="text-neutral-400 hover:text-blue-500 transition cursor-pointer p-1 rounded hover:bg-neutral-100 border-0 bg-transparent"
                                title="Edit Question"
                              >
                                <Edit className="h-3.5 w-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => handleDeleteQuestion(q.id)}
                                className="text-neutral-400 hover:text-red-500 transition cursor-pointer p-1 rounded hover:bg-neutral-100 border-0 bg-transparent"
                                title="Delete Question"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          )}
                        </div>
                      )})}

                      {examQuestions.length === 0 && (
                        <p className="text-center py-8 text-neutral-400 text-xs font-mono">No objective questions added yet for this exam.</p>
                      )}
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* 3. STUDENT DATABASE TAB */}
            {activeTab === 'students' && (
              <div className="space-y-6" id="students-viewport">
                
                {/* Dashboard Banner */}
                <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3">
                  <div>
                    <h1 className="text-2xl font-bold text-neutral-900 tracking-tight">Student Information Database Roster</h1>
                    <p className="text-neutral-500 text-sm">Create, query, update, and manage official student profile cards and registry records.</p>
                  </div>
                  <button
                    id="btn-trigger-add-student"
                    onClick={() => {
                      setShowAddStudent(!showAddStudent);
                      if (showAddStudent) {
                        handleResetStudentForm();
                        setEditingStudentId(null);
                      }
                    }}
                    className="flex items-center gap-2 px-4 py-2 bg-neutral-950 hover:bg-neutral-800 text-white rounded-xl text-sm font-semibold shadow transition-all duration-155 cursor-pointer animate-fade-in"
                  >
                    <UserPlus className="h-4 w-4" />
                    <span>{showAddStudent ? 'Close Form Box' : 'Input Student Profile'}</span>
                  </button>
                </div>

                {/* Sub Tab Switcher inside Students */}
                <div className="flex border-b border-slate-200 gap-1 mt-2">
                  <button
                    id="sub-tab-profiles"
                    type="button"
                    onClick={() => setStudentSubTab('profiles')}
                    className={`px-4 py-2 text-xs font-bold tracking-wide border-b-2 transition-all cursor-pointer ${
                      studentSubTab === 'profiles'
                        ? 'border-neutral-900 text-neutral-900'
                        : 'border-transparent text-slate-400 hover:text-slate-600'
                    }`}
                  >
                    📋 Student Profile Cards ({visibleStudentRecords.length})
                  </button>
                  <button
                    id="sub-tab-accounts"
                    type="button"
                    onClick={() => setStudentSubTab('accounts')}
                    className={`px-4 py-2 text-xs font-bold tracking-wide border-b-2 transition-all cursor-pointer ${
                      studentSubTab === 'accounts'
                        ? 'border-neutral-900 text-neutral-900'
                        : 'border-transparent text-slate-400 hover:text-slate-600'
                    }`}
                  >
                    🔑 Login & CBT Portal Accounts ({visibleStudents.length})
                  </button>
                  <button
                    id="sub-tab-promotions"
                    type="button"
                    onClick={() => setStudentSubTab('promotions')}
                    className={`px-4 py-2 text-xs font-bold tracking-wide border-b-2 transition-all cursor-pointer flex items-center gap-1.5 ${
                      studentSubTab === 'promotions'
                        ? 'border-indigo-600 text-indigo-700 bg-indigo-50/50'
                        : 'border-transparent text-slate-400 hover:text-slate-600'
                    }`}
                  >
                    <GraduationCap className="h-3.5 w-3.5 text-indigo-600" />
                    <span>🎓 Session Promotions & Progression</span>
                  </button>
                  <button
                    id="sub-tab-classes"
                    type="button"
                    onClick={() => setStudentSubTab('classes')}
                    className={`px-4 py-2 text-xs font-bold tracking-wide border-b-2 transition-all cursor-pointer flex items-center gap-1.5 ${
                      studentSubTab === 'classes'
                        ? 'border-emerald-600 text-emerald-700 bg-emerald-50/50'
                        : 'border-transparent text-slate-400 hover:text-slate-600'
                    }`}
                  >
                    <BookOpen className="h-3.5 w-3.5 text-emerald-600" />
                    <span>🏫 Custom Classes Manager ({classes.length})</span>
                  </button>
                </div>

                {/* Success Message Banner */}
                {studentSuccessMsg && (
                  <div className="bg-emerald-50 border-l-4 border-emerald-500 p-4 text-xs text-emerald-800 rounded-xl font-semibold flex items-center justify-between mb-2 shadow-xs transition animate-fade-in" id="student-success-banner">
                    <span className="flex items-center gap-2">
                      <CheckCircle className="h-4 w-4 text-emerald-600 flex-shrink-0" />
                      <span>{studentSuccessMsg}</span>
                    </span>
                    <button type="button" onClick={() => setStudentSuccessMsg('')} className="text-emerald-500 hover:text-emerald-800 font-bold ml-2 cursor-pointer">×</button>
                  </div>
                )}

                {/* 11 Fields Form Box */}
                {showAddStudent && (
                  <div className="bg-white p-6 rounded-2xl border border-neutral-200 shadow-sm space-y-4 animate-fade-in" id="form-container-student">
                    <div className="flex justify-between items-center pb-3 border-b border-neutral-100">
                      <span className="font-bold text-neutral-800 text-sm flex items-center gap-2">
                        <span>{editingStudentId ? '✏️ Edit Student Profile Details' : '➕ Register New Student Profile Card'}</span>
                        {editingStudentId && (
                          <span className="px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 text-[10px] font-mono">
                            Doc ID: {editingStudentId}
                          </span>
                        )}
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          setShowAddStudent(false);
                          handleResetStudentForm();
                          setEditingStudentId(null);
                        }}
                        className="text-xs text-slate-400 hover:text-slate-600 font-bold cursor-pointer"
                      >
                        Cancel ×
                      </button>
                    </div>

                    <form onSubmit={handleStudentFormSubmit} className="grid grid-cols-1 md:grid-cols-3 gap-5" id="form-add-student">
                      
                      {/* 1. Full Name */}
                      <div>
                        <label className="block text-[11px] font-bold text-neutral-700 uppercase tracking-wide mb-1">1. Full Name <span className="text-red-500">*</span></label>
                        <input
                          id="student-input-fullName"
                          type="text"
                          required
                          value={studFullName}
                          onChange={(e) => setStudFullName(e.target.value)}
                          placeholder="e.g. Kelvin Obi"
                          className="w-full text-xs border border-neutral-200 rounded-lg p-2.5 bg-white focus:outline-none focus:ring-1 focus:ring-neutral-950"
                        />
                      </div>

                      {/* 2. Email Address */}
                      <div>
                        <label className="block text-[11px] font-bold text-neutral-700 uppercase tracking-wide mb-1">2. Email Address <span className="text-red-500">*</span></label>
                        <input
                          id="student-input-email"
                          type="email"
                          required
                          value={studEmail}
                          onChange={(e) => setStudEmail(e.target.value)}
                          placeholder="student@school.edu"
                          className="w-full text-xs border border-neutral-200 rounded-lg p-2.5 bg-white focus:outline-none focus:ring-1 focus:ring-neutral-950"
                        />
                      </div>

                      {/* 3. Phone Number */}
                      <div>
                        <label className="block text-[11px] font-bold text-neutral-700 uppercase tracking-wide mb-1">3. Phone Number <span className="text-red-500">*</span></label>
                        <input
                          id="student-input-phone"
                          type="text"
                          required
                          value={studPhone}
                          onChange={(e) => setStudPhone(e.target.value)}
                          placeholder="e.g. 09012345678 (digits only)"
                          className="w-full text-xs border border-neutral-200 rounded-lg p-2.5 bg-white focus:outline-none focus:ring-1 focus:ring-neutral-950"
                        />
                      </div>

                      {/* 4. Sex/Gender */}
                      <div>
                        <label className="block text-[11px] font-bold text-neutral-700 uppercase tracking-wide mb-1">4. Sex/Gender <span className="text-red-500">*</span></label>
                        <select
                          id="student-input-gender"
                          required
                          value={studGender}
                          onChange={(e) => setStudGender(e.target.value as any)}
                          className="w-full text-xs border border-neutral-200 rounded-lg p-2.5 bg-white focus:outline-none focus:ring-1 focus:ring-neutral-950"
                        >
                          <option value="Male">Male</option>
                          <option value="Female">Female</option>
                          <option value="Other">Other</option>
                        </select>
                      </div>

                      {/* 5. Date of Birth */}
                      <div>
                        <label className="block text-[11px] font-bold text-neutral-700 uppercase tracking-wide mb-1">5. Date of Birth <span className="text-red-500">*</span></label>
                        <input
                          id="student-input-dob"
                          type="date"
                          required
                          value={studDob}
                          onChange={(e) => setStudDob(e.target.value)}
                          className="w-full text-xs border border-neutral-200 rounded-lg p-2 bg-white focus:outline-none focus:ring-1 focus:ring-neutral-950"
                        />
                      </div>

                      {/* 6. Student ID */}
                      <div>
                        <label className="block text-[11px] font-bold text-neutral-700 uppercase tracking-wide mb-1">
                          6. Student ID {editingStudentId && <span className="text-red-500">*</span>}
                        </label>
                        <input
                          id="student-input-studentId"
                          type="text"
                          required={!!editingStudentId}
                          disabled={!editingStudentId}
                          value={editingStudentId ? studStudentId : ''}
                          onChange={(e) => setStudStudentId(e.target.value)}
                          placeholder={editingStudentId ? "e.g. CHR-SSS1-000001" : "Auto-generated on creation"}
                          className="w-full text-xs border border-neutral-200 rounded-lg p-2.5 bg-neutral-50 disabled:opacity-75 disabled:cursor-not-allowed focus:outline-none focus:ring-1 focus:ring-neutral-950"
                        />
                      </div>

                      {/* 7. Department */}
                      <div>
                        <label className="block text-[11px] font-bold text-neutral-700 uppercase tracking-wide mb-1">7. Department <span className="text-red-500">*</span></label>
                        <input
                          id="student-input-department"
                          type="text"
                          required
                          value={studDepartment}
                          onChange={(e) => setStudDepartment(e.target.value)}
                          placeholder="e.g. Computer Science"
                          className="w-full text-xs border border-neutral-200 rounded-lg p-2.5 bg-white focus:outline-none focus:ring-1 focus:ring-neutral-950"
                        />
                      </div>

                      {/* 8. Level/Class */}
                      <div>
                        <label className="block text-[11px] font-bold text-neutral-700 uppercase tracking-wide mb-1">8. Level / Class <span className="text-red-500">*</span></label>
                        <select
                          id="student-input-level"
                          required
                          value={studLevel}
                          onChange={(e) => setStudLevel(e.target.value)}
                          className="w-full text-xs border border-neutral-200 rounded-lg p-2.5 bg-white focus:outline-none focus:ring-1 focus:ring-neutral-950 max-h-60 overflow-y-auto cursor-pointer"
                        >
                          {EDUCATION_LEVEL_GROUPS.map((group) => (
                            <optgroup key={group.category} label={`── ${group.category} ──`} className="font-bold text-neutral-900 bg-neutral-100/90 py-1">
                              {group.levels.map((lvl) => (
                                <option key={lvl} value={lvl} className="font-normal text-neutral-800 bg-white py-1">
                                  {lvl}
                                </option>
                              ))}
                            </optgroup>
                          ))}
                        </select>
                      </div>

                      {/* 10. Emergency Contact Name */}
                      <div>
                        <label className="block text-[11px] font-bold text-neutral-700 uppercase tracking-wide mb-1">10. Emergency Kin Name <span className="text-red-500">*</span></label>
                        <input
                          id="student-input-emergencyName"
                          type="text"
                          required
                          value={studEmergencyName}
                          onChange={(e) => setStudEmergencyName(e.target.value)}
                          placeholder="Kin Full Name"
                          className="w-full text-xs border border-neutral-200 rounded-lg p-2.5 bg-white focus:outline-none focus:ring-1 focus:ring-neutral-950"
                        />
                      </div>

                      {/* 11. Emergency Contact Phone */}
                      <div>
                        <label className="block text-[11px] font-bold text-neutral-700 uppercase tracking-wide mb-1">11. Emergency Kin Phone <span className="text-red-500">*</span></label>
                        <input
                          id="student-input-emergencyPhone"
                          type="text"
                          required
                          value={studEmergencyPhone}
                          onChange={(e) => setStudEmergencyPhone(e.target.value)}
                          placeholder="Kin Contact (digits only)"
                          className="w-full text-xs border border-neutral-200 rounded-lg p-2.5 bg-white focus:outline-none focus:ring-1 focus:ring-neutral-950"
                        />
                      </div>

                      {/* 9. Home Address */}
                      <div className="md:col-span-2">
                        <label className="block text-[11px] font-bold text-neutral-700 uppercase tracking-wide mb-1">9. Home Address <span className="text-red-500">*</span></label>
                        <textarea
                          id="student-input-address"
                          required
                          rows={2}
                          value={studAddress}
                          onChange={(e) => setStudAddress(e.target.value)}
                          placeholder="Write residential address state, city..."
                          className="w-full text-xs border border-neutral-200 rounded-lg p-2 bg-white focus:outline-none focus:ring-1 focus:ring-neutral-950"
                        />
                      </div>

                      {/* 12. Passport Photograph */}
                      <div className="md:col-span-1">
                        <label className="block text-[11px] font-bold text-neutral-700 uppercase tracking-wide mb-1">12. Passport Photograph (Optional)</label>
                        <div className="flex items-center gap-3 bg-slate-50 border border-neutral-200 p-2 rounded-lg h-[52px]">
                          <div className="flex-shrink-0">
                            {studPassportPhoto ? (
                              <div className="relative">
                                <img
                                  src={studPassportPhoto}
                                  alt="Passport Preview"
                                  className="h-10 w-10 object-cover rounded-lg border border-neutral-300 shadow-xs"
                                  referrerPolicy="no-referrer"
                                />
                                <button
                                  type="button"
                                  onClick={() => setStudPassportPhoto('')}
                                  className="absolute -top-1.5 -right-1.5 bg-rose-600 hover:bg-rose-700 text-white rounded-full p-0 flex items-center justify-center h-4 w-4 text-[10px] font-bold cursor-pointer"
                                  title="Remove photograph"
                                >
                                  ×
                                </button>
                              </div>
                            ) : (
                              <div className="h-10 w-10 rounded-lg bg-neutral-200 border border-dashed border-neutral-300 flex items-center justify-center text-[14px]">
                                📷
                              </div>
                            )}
                          </div>
                          <div className="flex-1 min-w-0">
                            <input
                              type="file"
                              accept="image/*"
                              onChange={(e) => {
                                const file = e.target.files?.[0];
                                if (!file) return;
                                if (!file.type.startsWith('image/')) {
                                  setStudentFormError('Please select a valid image file for passport.');
                                  return;
                               }
                                const reader = new FileReader();
                                reader.onload = (event) => {
                                  const img = new Image();
                                  img.onload = () => {
                                    const canvas = document.createElement('canvas');
                                    const ctx = canvas.getContext('2d');
                                    const size = 150;
                                    canvas.width = size;
                                    canvas.height = size;
                                    if (ctx) {
                                      const minDim = Math.min(img.width, img.height);
                                      const sx = (img.width - minDim) / 2;
                                      const sy = (img.height - minDim) / 2;
                                      ctx.drawImage(img, sx, sy, minDim, minDim, 0, 0, size, size);
                                      const resizedBase64 = canvas.toDataURL('image/jpeg', 0.85);
                                      setStudPassportPhoto(resizedBase64);
                                      setStudentFormError('');
                                    }
                                  };
                                  img.src = event.target?.result as string;
                                };
                                reader.readAsDataURL(file);
                              }}
                              className="block w-full text-[9px] text-slate-500 file:mr-2 file:py-1 file:px-2 file:rounded file:border-0 file:text-[9px] file:font-bold file:bg-neutral-900 file:text-white file:cursor-pointer hover:file:bg-neutral-800 transition"
                            />
                          </div>
                        </div>
                      </div>

                      {/* 13. Student Signature */}
                      <div className="md:col-span-1">
                        <label className="block text-[11px] font-bold text-neutral-700 uppercase tracking-wide mb-1">13. Student Signature (Optional)</label>
                        <div className="flex items-center gap-3 bg-slate-50 border border-neutral-200 p-2 rounded-lg h-[52px]">
                          <div className="flex-shrink-0">
                            {studSignature ? (
                              <div className="relative">
                                <img
                                  src={studSignature}
                                  alt="Signature Preview"
                                  className="h-10 w-10 object-contain rounded-lg border border-neutral-300 shadow-xs bg-white"
                                  referrerPolicy="no-referrer"
                                />
                                <button
                                  type="button"
                                  onClick={() => setStudSignature('')}
                                  className="absolute -top-1.5 -right-1.5 bg-rose-600 hover:bg-rose-700 text-white rounded-full p-0 flex items-center justify-center h-4 w-4 text-[10px] font-bold cursor-pointer"
                                  title="Remove signature"
                                >
                                  ×
                                </button>
                              </div>
                            ) : (
                              <div className="h-10 w-10 rounded-lg bg-neutral-200 border border-dashed border-neutral-300 flex items-center justify-center text-[14px]">
                                ✍️
                              </div>
                            )}
                          </div>
                          <div className="flex-1 min-w-0">
                            <input
                              type="file"
                              accept="image/*"
                              onChange={(e) => {
                                const file = e.target.files?.[0];
                                if (!file) return;
                                if (!file.type.startsWith('image/')) {
                                  setStudentFormError('Please select a valid image file for signature.');
                                  return;
                                }
                                const reader = new FileReader();
                                reader.onload = (event) => {
                                  const img = new Image();
                                  img.onload = () => {
                                    const canvas = document.createElement('canvas');
                                    const ctx = canvas.getContext('2d');
                                    canvas.width = 200;
                                    canvas.height = 80;
                                    if (ctx) {
                                      ctx.fillStyle = '#FFFFFF';
                                      ctx.fillRect(0, 0, 200, 80);
                                      ctx.drawImage(img, 0, 0, 200, 80);
                                      const resizedBase64 = canvas.toDataURL('image/png');
                                      setStudSignature(resizedBase64);
                                      setStudentFormError('');
                                    }
                                  };
                                  img.src = event.target?.result as string;
                                };
                                reader.readAsDataURL(file);
                              }}
                              className="block w-full text-[9px] text-slate-500 file:mr-2 file:py-1 file:px-2 file:rounded file:border-0 file:text-[9px] file:font-bold file:bg-neutral-900 file:text-white file:cursor-pointer hover:file:bg-neutral-800 transition"
                            />
                          </div>
                        </div>
                      </div>

                      {/* Optional: School Selection conditional */}
                      <div className="md:col-span-3 bg-indigo-50/50 p-4 rounded-xl border border-indigo-100 flex flex-col md:flex-row justify-between items-start md:items-center gap-3">
                        <div className="space-y-1">
                          <label className="block text-[11px] font-black text-indigo-900 uppercase tracking-wide">🏫 Classify Under School</label>
                          <p className="text-[10px] text-indigo-700 font-medium leading-relaxed max-w-xl">
                            Associate this student record with a specific school client database. Sub-administrators from that school can only see their grouped students.
                          </p>
                        </div>
                        {isSuperAdminEmail(adminUser.email) ? (
                          <select
                            value={selectedSchoolId}
                            onChange={(e) => setSelectedSchoolId(e.target.value)}
                            className="text-xs p-2.5 rounded-lg border border-neutral-200 bg-white font-sans outline-none focus:border-slate-400 transition w-full md:w-64"
                          >
                            <option value="">No school (General global access)</option>
                            {schools.map(sch => (
                              <option key={sch.id} value={sch.id}>{sch.name}</option>
                            ))}
                          </select>
                        ) : (
                          <div className="text-xs font-bold text-indigo-900 px-3 py-1.5 bg-indigo-100 border border-indigo-200 rounded-lg">
                            {activeAdminDetail.schoolName ? `Auto-assigned to: ${activeAdminDetail.schoolName}` : 'Auto-assigned to: Global / General pool'}
                          </div>
                        )}
                      </div>

                      {/* Error Msg Banner inside the form */}
                      {studentFormError && (
                        <div className="md:col-span-3 bg-rose-50 border-l-4 border-rose-500 p-3 text-xs text-rose-700 rounded-lg font-semibold flex items-center gap-2 animate-pulse" id="student-form-error">
                          <XCircle className="h-4 w-4 text-rose-600 flex-shrink-0" />
                          <span>{studentFormError}</span>
                        </div>
                      )}

                      {/* Actions row: Reset and Submit */}
                      <div className="md:col-span-3 flex justify-end gap-3 text-xs pt-2 border-t border-neutral-100">
                        <button
                          type="button"
                          id="btn-reset-student-form"
                          onClick={handleResetStudentForm}
                          disabled={studentSubmitting}
                          className="px-4 py-2 border border-slate-200 hover:bg-slate-50 text-slate-650 font-semibold rounded-lg shadow-sm transition-all duration-150 cursor-pointer disabled:opacity-50"
                        >
                          Reset Form
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setShowAddStudent(false);
                            handleResetStudentForm();
                            setEditingStudentId(null);
                          }}
                          disabled={studentSubmitting}
                          className="px-4 py-2 border border-neutral-300 hover:bg-neutral-50 text-neutral-800 font-semibold rounded-lg shadow-sm transition-all duration-155 cursor-pointer disabled:opacity-50"
                        >
                          Cancel
                        </button>
                        <button
                          type="submit"
                          id="btn-submit-student"
                          disabled={studentSubmitting}
                          className="px-5 py-2 bg-neutral-950 hover:bg-neutral-800 text-white font-bold rounded-lg shadow-sm transition-all duration-150 flex items-center gap-2 disabled:bg-neutral-300 disabled:cursor-not-allowed"
                        >
                          {studentSubmitting && <RefreshCw className="h-3.5 w-3.5 animate-spin" />}
                          <span>{editingStudentId ? '⚠️ Update Information Card' : '✅ Save Student Record'}</span>
                        </button>
                      </div>

                    </form>
                  </div>
                )}

                {/* Sub-Tab Content Switcher */}
                {studentSubTab === 'promotions' ? (
                  <StudentPromotionManagement
                    adminUser={adminUser as CBTUser}
                    schools={schools}
                  />
                ) : studentSubTab === 'profiles' ? (
                  <div className="bg-white p-6 rounded-2xl border border-neutral-200 shadow-sm space-y-4 shadow-xs">
                    <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3">
                      <div>
                        <h2 className="text-sm font-bold text-neutral-800 flex items-center gap-2">
                          <span>Official Profile Registry Database</span>
                          <span className="bg-neutral-100 px-2 py-0.5 rounded-full text-neutral-600 font-mono text-[10px]">{visibleStudentRecords.length} profiles</span>
                        </h2>
                        <p className="text-xs text-neutral-400">Database collection "students"</p>
                      </div>
                      <div className="relative w-full sm:w-72">
                        <span className="absolute inset-y-0 left-0 flex items-center pl-3 text-neutral-400 pointer-events-none">
                          <Search className="h-4 w-4" />
                        </span>
                        <input
                          id="search-student-records"
                          type="text"
                          placeholder="Search profiles by ID, name, email..."
                          value={studentSearchQuery}
                          onChange={(e) => setStudentSearchQuery(e.target.value)}
                          className="w-full pl-9 pr-4 py-2 border border-neutral-200 rounded-lg text-xs focus:outline-none focus:ring-1 focus:ring-neutral-950 bg-slate-50/50"
                        />
                      </div>
                    </div>

                    <div className="overflow-x-auto rounded-xl border border-slate-100">
                      <table className="w-full text-left text-xs" id="table-student-records">
                        <thead>
                          <tr className="border-b border-neutral-200 text-neutral-500 font-bold uppercase tracking-wider bg-slate-50/80">
                            <th className="py-3 px-4">Student ID</th>
                            <th className="py-3 px-4">Verification Barcode</th>
                            <th className="py-3 px-4">Full Student Name</th>
                            <th className="py-3 px-4">Contact Info</th>
                            <th className="py-3 px-4">Academic Details</th>
                            <th className="py-3 px-4">School</th>
                            <th className="py-3 px-4">Home Address</th>
                            <th className="py-3 px-4">Emergency kin</th>
                            <th className="py-3 px-4 text-center">Settings</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-neutral-100">
                          {filteredStudentRecords.map((record) => (
                            <tr key={record.id} className="hover:bg-neutral-50/40 transition duration-100">
                              <td className="py-3 px-4 font-mono font-bold text-slate-800">{record.studentId}</td>
                              <td className="py-3 px-4">
                                <div className="w-[125px]">
                                  <StudentBarcode value={record.studentId || 'N/A'} className="!p-1 !rounded-lg bg-white border border-neutral-100 shadow-3xs hover:scale-105 transition-all text-neutral-800" />
                                </div>
                              </td>
                              <td className="py-3 px-4">
                                <div className="font-bold text-neutral-900">{record.fullName}</div>
                                <span className="px-1.5 py-0.5 rounded-sm bg-neutral-100 text-neutral-600 tracking-wider text-[8px] uppercase font-bold mt-0.5 inline-block">
                                  {record.gender}
                                </span>
                              </td>
                              <td className="py-3 px-4 space-y-0.5">
                                <div className="text-neutral-700 font-semibold">{record.email}</div>
                                <div className="text-neutral-400 font-mono text-[10px]">{record.phone}</div>
                              </td>
                              <td className="py-3 px-4 space-y-0.5">
                                <div className="text-neutral-800 font-bold">{record.department}</div>
                                <div className="text-[10px] text-neutral-500 font-semibold">{record.level}</div>
                                <div className="text-[9px] text-slate-400 font-mono">DOB: {record.dob}</div>
                              </td>
                              <td className="py-3 px-4">
                                {record.schoolName ? (
                                  <span className="font-bold text-indigo-900 bg-indigo-100 border border-indigo-200 rounded px-2.5 py-1 text-[10px] block w-fit shadow-2xs">
                                    {record.schoolName}
                                  </span>
                                ) : (
                                  <span className="text-neutral-400 italic text-[10px]">Unassigned / Global</span>
                                )}
                              </td>
                              <td className="py-3 px-4" title={record.address}>
                                <div className="max-w-[150px] truncate text-neutral-500 font-medium leading-normal">{record.address}</div>
                              </td>
                              <td className="py-3 px-4 space-y-0.5">
                                <div className="text-neutral-800 font-bold">{record.emergencyName}</div>
                                <div className="text-neutral-500 font-mono text-[10px]">{record.emergencyPhone}</div>
                              </td>
                              <td className="py-3 px-4">
                                <div className="flex items-center justify-center gap-1.5 flex-wrap">
                                  <button
                                    onClick={() => setSelectedStudentForIdCard(record)}
                                    className="p-1 px-2 border border-neutral-200 text-emerald-600 hover:bg-emerald-50 hover:border-emerald-400 rounded-md transition font-semibold flex items-center gap-1.5 cursor-pointer shadow-xs text-xs"
                                    title="View ID Card Badge"
                                  >
                                    <span>🪪 ID Card</span>
                                  </button>

                                  {(() => {
                                    const isEditable = (() => {
                                      if (record.idCardEditLocked) return false;
                                      if (record.idCardEditExpiresAt) {
                                        const exp = new Date(record.idCardEditExpiresAt).getTime();
                                        if (!isNaN(exp)) return exp > Date.now();
                                      }
                                      if (record.createdAt) {
                                        const created = new Date(record.createdAt).getTime();
                                        if (!isNaN(created)) return (created + 24 * 60 * 60 * 1000) > Date.now();
                                      }
                                      return false;
                                    })();

                                    return isEditable ? (
                                      <button
                                        onClick={() => handleLockStudentIdCard(record)}
                                        className="p-1 px-2 border border-amber-300 bg-amber-50 hover:bg-amber-100 text-amber-900 rounded-md transition font-bold text-[11px] flex items-center gap-1 cursor-pointer shadow-xs"
                                        title="Lock ID Card Editing Immediately"
                                      >
                                        <span>🔒 Lock</span>
                                      </button>
                                    ) : (
                                      <button
                                        onClick={() => handleUnlockStudentIdCard(record)}
                                        className="p-1 px-2 border border-emerald-300 bg-emerald-50 hover:bg-emerald-100 text-emerald-900 rounded-md transition font-bold text-[11px] flex items-center gap-1 cursor-pointer shadow-xs"
                                        title="Unlock 24h Student ID Card Edit Window"
                                      >
                                        <span>🔓 Unlock 24h</span>
                                      </button>
                                    );
                                  })()}

                                  <button
                                    onClick={() => handleEditStudentRecord(record)}
                                    className="p-1 px-2 border border-neutral-200 text-blue-600 hover:bg-blue-50 hover:border-blue-400 rounded-md transition font-semibold flex items-center gap-1.5 cursor-pointer shadow-xs text-xs"
                                    title="Edit Profile"
                                  >
                                    <Edit className="h-3 w-3" />
                                    <span>Edit</span>
                                  </button>
                                  <button
                                    onClick={() => handleDeleteStudentRecord(record.id, record.fullName)}
                                    className="p-1 px-2 border border-neutral-200 text-rose-600 hover:bg-rose-50 hover:border-rose-400 rounded-md transition font-semibold flex items-center gap-1.5 cursor-pointer shadow-xs text-xs"
                                    title="Delete Profile"
                                  >
                                    <Trash2 className="h-3 w-3" />
                                    <span>Delete</span>
                                  </button>
                                </div>
                              </td>
                            </tr>
                          ))}
                          {filteredStudentRecords.length === 0 && (
                            <tr>
                              <td colSpan={7} className="text-center py-10 text-neutral-400 text-xs font-mono">
                                <Database className="h-8 w-8 mx-auto text-slate-300 mb-2" />
                                <div>No matching profiles found in "students" collection.</div>
                                <p className="text-[10px] text-slate-400 mt-1">Submit the above form or register a student profile card.</p>
                              </td>
                            </tr>
                          )}
                        </tbody>
                      </table>
                    </div>
                  </div>
                ) : studentSubTab === 'accounts' ? (
                  /* Sub-Tab Accounts list (original users collection) */
                  <div className="bg-white p-6 rounded-2xl border border-neutral-200 shadow-sm space-y-4">
                    <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3">
                      <div>
                        <h2 className="text-sm font-bold text-neutral-800 flex items-center gap-2">
                          <span>Secure CBT Login Accounts</span>
                          <span className="bg-neutral-100 px-2 py-0.5 rounded-full text-neutral-600 font-mono text-[10px]">{visibleStudents.length} accounts</span>
                        </h2>
                        <p className="text-xs text-neutral-400">Sync board representing the "users" collection with student privileges</p>
                      </div>
                      <div className="relative w-full sm:w-72">
                        <span className="absolute inset-y-0 left-0 flex items-center pl-3 text-neutral-400 pointer-events-none">
                          <Search className="h-4 w-4" />
                        </span>
                        <input
                          id="search-students"
                          type="text"
                          placeholder="Search accounts by name, email or registration..."
                          value={searchTerm}
                          onChange={(e) => setSearchTerm(e.target.value)}
                          className="w-full pl-9 pr-4 py-2 border border-neutral-200 rounded-lg text-xs focus:outline-none focus:ring-1 focus:ring-neutral-950"
                        />
                      </div>
                    </div>

                    <div className="overflow-x-auto rounded-xl border border-slate-100">
                      <table className="w-full text-left text-xs" id="table-students">
                        <thead>
                          <tr className="border-b border-neutral-100 text-neutral-500 font-bold uppercase tracking-wider bg-slate-50/55">
                            <th className="py-3 px-4">Registration Id</th>
                            <th className="py-3 px-4">Verification Barcode</th>
                            <th className="py-3 px-4">Student Name</th>
                            <th className="py-3 px-4">Email Address</th>
                            <th className="py-3 px-4">Department / Class</th>
                            <th className="py-3 px-4">Joined Date</th>
                            <th className="py-3 px-4 font-semibold text-amber-600">Access PIN</th>
                            <th className="py-3 px-4 text-center text-rose-500">Settings</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-neutral-50">
                          {filteredStudents.map((stud) => (
                            <tr key={stud.uid} className="hover:bg-neutral-50/50 transition">
                              <td className="py-3 px-4 font-mono text-xs text-neutral-600">{stud.regNumber || 'TG-MOCK_REG'}</td>
                              <td className="py-3 px-4">
                                <div className="w-[125px]">
                                  <StudentBarcode value={stud.regNumber || 'N/A'} className="!p-1 !rounded-lg bg-white border border-neutral-100 shadow-3xs hover:scale-105 transition-all text-neutral-800" />
                                </div>
                              </td>
                              <td className="py-3 px-4 font-bold text-neutral-900">{stud.name}</td>
                              <td className="py-3 px-4 font-medium text-neutral-600">{stud.email}</td>
                              <td className="py-3 px-4 text-neutral-500 font-semibold">{stud.department || 'General'}</td>
                              <td className="py-3 px-4 text-xs font-mono text-neutral-400">
                                {stud.joinedAt ? studsFormattedDate(stud.joinedAt) : 'NA'}
                              </td>
                              <td className="py-3 px-4 font-mono text-xs">
                                {revealedPins[stud.uid] ? (
                                  <span className="bg-amber-100 text-amber-900 font-bold px-2.5 py-1 rounded-lg text-xs font-mono">
                                    {revealedPins[stud.uid]}
                                  </span>
                                ) : (
                                  <span className="text-slate-400 select-none tracking-widest font-bold">••••</span>
                                )}
                              </td>
                              <td className="py-3 px-4 text-center">
                                <div className="flex justify-center items-center gap-1">
                                  <button
                                    type="button"
                                    onClick={() => handleViewPin(stud.uid, stud.name, stud.regNumber || '')}
                                    className="p-1.5 hover:bg-slate-100 text-slate-500 rounded-md transition cursor-pointer"
                                    title={revealedPins[stud.uid] ? "Hide Access PIN" : "View Access PIN"}
                                  >
                                    {revealedPins[stud.uid] ? (
                                      <EyeOff className="h-3.5 w-3.5 text-amber-600" />
                                    ) : (
                                      <Eye className="h-3.5 w-3.5" />
                                    )}
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => handleResetPin(stud.uid, stud.name, stud.regNumber || '')}
                                    className="p-1.5 hover:bg-slate-100 text-slate-500 rounded-md transition cursor-pointer"
                                    title="Reset PIN"
                                  >
                                    <svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="lucide lucide-rotate-ccw"><path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"/><path d="M3 3v5h5"/></svg>
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => handleDeleteStudent(stud.uid)}
                                    className="text-red-500 hover:bg-rose-50 p-1.5 border border-transparent hover:border-rose-100 rounded-md transition cursor-pointer"
                                    title="Delete Login Account"
                                  >
                                    <Trash2 className="h-3.5 w-3.5" />
                                  </button>
                                </div>
                              </td>
                            </tr>
                          ))}
                          {filteredStudents.length === 0 && (
                            <tr>
                              <td colSpan={8} className="text-center py-8 text-neutral-400 text-xs font-mono">No matching login accounts found.</td>
                            </tr>
                          )}
                        </tbody>
                      </table>
                    </div>
                  </div>
                ) : (
                  /* Custom Classes management tab! */
                  <div className="bg-white p-6 rounded-2xl border border-neutral-200 shadow-sm space-y-6">
                    <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3 border-b border-neutral-100 pb-4">
                      <div>
                        <h2 className="text-sm font-bold text-neutral-800 flex items-center gap-2">
                          <span>Class Management Registry Console</span>
                          <span className="bg-neutral-100 px-2.5 py-0.5 rounded-full text-neutral-600 font-mono text-[10px]">{classes.length} classes available</span>
                        </h2>
                        <p className="text-xs text-neutral-400">Add, edit, or remove classes to align with registration sequences and student designations</p>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
                      {/* Left: Add / Edit Class Form */}
                      <div className="bg-neutral-50/60 p-5 rounded-xl border border-neutral-200 space-y-4 h-fit">
                        <h3 className="text-xs font-bold text-slate-800 uppercase tracking-widest flex items-center gap-1.5 border-b pb-2">
                          {editingClassId ? <Edit className="h-4 w-4 text-amber-700" /> : <Plus className="h-4 w-4 text-emerald-600" />}
                          <span>{editingClassId ? 'Edit Class Details' : 'Register New Class'}</span>
                        </h3>

                        <form onSubmit={editingClassId ? handleUpdateClass : handleCreateClass} className="space-y-4">
                          <div className="space-y-1">
                            <label className="text-[10px] text-neutral-500 uppercase tracking-wider font-extrabold flex">Class Name *</label>
                            <input
                              type="text"
                              required
                              value={editingClassId ? editClassName : newClassName}
                              onChange={(e) => editingClassId ? setEditClassName(e.target.value) : setNewClassName(e.target.value)}
                              placeholder="e.g. Primary 1 or JSS 1"
                              className="w-full text-xs p-2.5 rounded-lg border border-neutral-200 bg-white outline-none focus:border-slate-400 transition"
                            />
                          </div>

                          <div className="space-y-1">
                            <label className="text-[10px] text-neutral-500 uppercase tracking-wider font-extrabold flex">Class Code (Unique / UPPERCASE) *</label>
                            <input
                              type="text"
                              required
                              value={editingClassId ? editClassCode : newClassCode}
                              onChange={(e) => editingClassId ? setEditClassCode(e.target.value) : setNewClassCode(e.target.value)}
                              placeholder="e.g. P1 or JSS1"
                              className="w-full text-xs p-2.5 rounded-lg border border-neutral-200 bg-white outline-none focus:border-slate-400 transition font-mono uppercase"
                            />
                            <p className="text-[9px] text-slate-400 leading-normal">
                              The unique code used as a middle identifier in the Student Registration Number (e.g. OAK-P1-0001).
                            </p>
                          </div>

                          <div className="flex gap-2 justify-end text-xs pt-1">
                            {editingClassId && (
                              <button
                                type="button"
                                onClick={() => {
                                  setEditingClassId(null);
                                  setEditClassName('');
                                  setEditClassCode('');
                                }}
                                className="px-3 py-1.5 bg-white border border-neutral-200 hover:bg-neutral-50 rounded-lg text-neutral-600 font-bold cursor-pointer"
                              >
                                Cancel
                              </button>
                            )}
                            <button
                              type="submit"
                              className={`px-4 py-1.5 text-white rounded-lg font-bold shadow-xs cursor-pointer ${
                                editingClassId 
                                  ? 'bg-amber-600 hover:bg-amber-700' 
                                  : 'bg-neutral-900 hover:bg-neutral-800'
                              }`}
                            >
                              {editingClassId ? 'Update Class' : 'Create Class'}
                            </button>
                          </div>
                        </form>
                      </div>

                      {/* Right: Classes list Table */}
                      <div className="md:col-span-2 overflow-hidden rounded-xl border border-neutral-200 bg-white">
                        <table className="w-full text-left border-collapse text-xs">
                          <thead>
                            <tr className="bg-neutral-50 border-b border-neutral-200 text-neutral-500 font-bold font-sans">
                              <th className="p-3">Class Name</th>
                              <th className="p-3">Class Code</th>
                              <th className="p-3 text-right">Actions</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-neutral-100 font-sans">
                            {classes.length === 0 ? (
                              <tr>
                                <td colSpan={3} className="p-6 text-center text-neutral-400">
                                  No classes found. Add your first class using the form.
                                </td>
                              </tr>
                            ) : (
                              classes.map((cls) => (
                                <tr key={cls.id} className="hover:bg-neutral-50/50">
                                  <td className="p-3 font-semibold text-neutral-900">{cls.name}</td>
                                  <td className="p-3">
                                    <code className="px-2 py-0.5 bg-slate-100 border border-slate-250 text-slate-800 font-mono text-[10px] rounded uppercase">
                                      {cls.code}
                                    </code>
                                  </td>
                                  <td className="p-3 text-right space-x-1">
                                    <button
                                      onClick={() => {
                                        setEditingClassId(cls.id);
                                        setEditClassName(cls.name);
                                        setEditClassCode(cls.code);
                                      }}
                                      className="text-neutral-500 hover:text-neutral-800 transition-colors p-1.5 rounded hover:bg-neutral-100 cursor-pointer inline-block"
                                      title="Edit Class details"
                                    >
                                      <Edit className="h-3.5 w-3.5" />
                                    </button>
                                    <button
                                      onClick={() => handleDeleteClass(cls.id, cls.name)}
                                      className="text-rose-500 hover:text-rose-700 transition-colors p-1.5 rounded hover:bg-rose-50 cursor-pointer inline-block"
                                      title="Delete Class"
                                    >
                                      <Trash2 className="h-3.5 w-3.5" />
                                    </button>
                                  </td>
                                </tr>
                              ))
                            )}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  </div>
                )}

              </div>
            )}

            {/* 4. STUDENT ATTENDANCE REGISTER & ONLINE CHECK-IN DESK */}
            {activeTab === 'attendance' && (
              <div className="space-y-6" id="attendance-viewport">
                <div className="bg-white border border-slate-200 rounded-2xl p-2 flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      id="btn-mode-student-register"
                      onClick={() => setAttendanceDeskMode('register')}
                      className={`px-4 py-2 rounded-xl text-xs font-bold transition cursor-pointer ${
                        attendanceDeskMode === 'register'
                          ? 'bg-slate-900 text-white shadow-xs'
                          : 'text-slate-600 hover:bg-slate-100'
                      }`}
                    >
                      Student Class Attendance Register (Digital Book)
                    </button>
                    <button
                      type="button"
                      id="btn-mode-online-checkin"
                      onClick={() => setAttendanceDeskMode('online')}
                      className={`px-4 py-2 rounded-xl text-xs font-bold transition cursor-pointer ${
                        attendanceDeskMode === 'online'
                          ? 'bg-slate-900 text-white shadow-xs'
                          : 'text-slate-600 hover:bg-slate-100'
                      }`}
                    >
                      Online Daily Check-in Desk ({attendance.length})
                    </button>
                  </div>
                  <button
                    type="button"
                    onClick={openStaffGpsAttendance}
                    className="px-3 py-1.5 rounded-xl border border-emerald-200 bg-emerald-50 text-emerald-800 text-xs font-bold hover:bg-emerald-100 cursor-pointer"
                  >
                    Staff GPS Attendance →
                  </button>
                </div>

                {attendanceDeskMode === 'register' ? (
                  <StudentAttendanceRegisterModule
                    mode="admin"
                    currentUser={{
                      name: adminUser.name,
                      email: adminUser.email,
                      role: 'admin'
                    }}
                  />
                ) : (
                  <>
                <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
                  <div>
                    <h1 className="text-2xl font-bold text-neutral-900">Online Daily Attendance Desk</h1>
                    <p className="text-neutral-500 text-sm">Monitor student and staff daily logins, department registrations, timestamps, and real-time active status.</p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      id="btn-toggle-all-attendance"
                      onClick={() => setShowAllAttendanceDates((prev) => !prev)}
                      className={`px-3.5 py-2.5 rounded-xl text-xs font-bold border transition cursor-pointer ${
                        showAllAttendanceDates
                          ? 'bg-slate-900 text-white border-slate-900'
                          : 'bg-white text-slate-700 border-neutral-200 hover:bg-neutral-50'
                      }`}
                    >
                      {showAllAttendanceDates ? `Showing All Dates (${attendance.length})` : `All Dates (${attendance.length})`}
                    </button>
                    <input
                      id="input-attendance-date"
                      type="date"
                      value={attendanceDate}
                      onChange={(e) => {
                        setAttendanceDate(e.target.value);
                        setShowAllAttendanceDates(false);
                      }}
                      className="text-sm border border-neutral-200 rounded-xl p-2.5 bg-white font-mono shadow-xs outline-none focus:border-slate-400"
                    />
                    <button
                      id="btn-export-attendance-csv"
                      onClick={downloadAttendanceCSV}
                      className="flex items-center gap-2 px-4 py-2.5 border border-neutral-200 bg-white hover:bg-neutral-50 text-neutral-800 rounded-xl text-sm font-semibold transition shadow-xs cursor-pointer"
                    >
                      <Download className="h-4 w-4 text-neutral-600" />
                      <span>Export CSV</span>
                    </button>
                  </div>
                </div>

                {/* Staff Attendance & GPS Location Direct Link Banner */}
                <div className="bg-gradient-to-r from-slate-900 via-slate-800 to-indigo-950 text-white p-4 sm:p-5 rounded-2xl border border-slate-700/70 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 shadow-sm">
                  <div className="flex items-start sm:items-center gap-3.5">
                    <div className="p-3 bg-emerald-500/20 border border-emerald-500/30 text-emerald-400 rounded-xl shrink-0">
                      <ShieldCheck className="w-6 h-6" />
                    </div>
                    <div>
                      <h3 className="text-sm sm:text-base font-bold text-white flex items-center gap-2">
                        <span>Staff Attendance, GPS Geofencing & Work-Hours Control</span>
                        <span className="text-[10px] px-2 py-0.5 rounded-full bg-emerald-500/25 text-emerald-300 font-mono font-bold">Location & Master Records</span>
                      </h3>
                      <p className="text-xs text-slate-300 mt-1 max-w-2xl leading-relaxed">
                        Looking to configure the school's GPS physical coordinates, geofence radius in meters, shift work hours, or inspect all staff clock-in / clock-out records with distance calculations?
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={openStaffGpsAttendance}
                    className="px-4 py-2.5 bg-emerald-500 hover:bg-emerald-400 text-slate-950 rounded-xl font-bold text-xs transition cursor-pointer shrink-0 flex items-center gap-2 shadow-xs"
                    id="btn-open-staff-gps-attendance"
                  >
                    <Settings className="w-4 h-4" />
                    <span>Open Staff GPS & Records Desk →</span>
                  </button>
                </div>

                {/* Filter and Summary Bar */}
                <div className="bg-white p-4 sm:p-5 rounded-2xl border border-neutral-200 shadow-xs space-y-4">
                  <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-3">
                    {/* Role Filter Tabs */}
                    <div className="flex flex-wrap items-center gap-1.5 p-1 bg-slate-100 rounded-xl">
                      <button
                        id="btn-filter-att-all"
                        onClick={() => setAttendanceRoleFilter('all')}
                        className={`px-3 py-1.5 rounded-lg text-xs font-bold transition cursor-pointer ${
                          attendanceRoleFilter === 'all'
                            ? 'bg-white text-slate-950 shadow-xs'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        All Records ({activeAttendanceBase.length})
                      </button>
                      <button
                        id="btn-filter-att-students"
                        onClick={() => setAttendanceRoleFilter('students')}
                        className={`px-3 py-1.5 rounded-lg text-xs font-bold transition cursor-pointer flex items-center gap-1.5 ${
                          attendanceRoleFilter === 'students'
                            ? 'bg-blue-600 text-white shadow-xs'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        <User className="w-3.5 h-3.5" />
                        <span>Students ({studentAttendanceCount})</span>
                      </button>
                      <button
                        id="btn-filter-att-staff"
                        onClick={() => setAttendanceRoleFilter('staff')}
                        className={`px-3 py-1.5 rounded-lg text-xs font-bold transition cursor-pointer flex items-center gap-1.5 ${
                          attendanceRoleFilter === 'staff'
                            ? 'bg-emerald-600 text-white shadow-xs'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        <Briefcase className="w-3.5 h-3.5" />
                        <span>Staff Members ({staffAttendanceCount})</span>
                      </button>
                    </div>

                    {/* Search Field */}
                    <div className="relative w-full md:w-72">
                      <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                      <input
                        id="input-search-attendance"
                        type="text"
                        placeholder="Search by name, ID, email..."
                        value={attendanceSearchQuery}
                        onChange={(e) => setAttendanceSearchQuery(e.target.value)}
                        className="w-full pl-9 pr-3 py-2 text-xs border border-slate-200 rounded-xl bg-slate-50 focus:bg-white outline-none focus:border-slate-400 transition"
                      />
                    </div>
                  </div>

                  {/* Summary Metric Strip */}
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-2 border-t border-slate-100">
                    <div className="p-3 bg-slate-50 rounded-xl space-y-0.5 border border-slate-100">
                      <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block">Date In Focus</span>
                      <strong className="text-xs font-mono text-slate-900">{showAllAttendanceDates ? 'All Historical Dates' : attendanceDate}</strong>
                    </div>
                    <div className="p-3 bg-slate-50 rounded-xl space-y-0.5 border border-slate-100">
                      <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block">Total Checked In</span>
                      <strong className="text-xs font-mono text-slate-900">{activeAttendanceBase.length} Records</strong>
                    </div>
                    <div className="p-3 bg-blue-50/60 rounded-xl space-y-0.5 border border-blue-100/80">
                      <span className="text-[10px] font-bold uppercase tracking-wider text-blue-600 block">Students Checked In</span>
                      <strong className="text-xs font-mono text-blue-900">{studentAttendanceCount} Students</strong>
                    </div>
                    <div className="p-3 bg-emerald-50/60 rounded-xl space-y-0.5 border border-emerald-100/80">
                      <span className="text-[10px] font-bold uppercase tracking-wider text-emerald-600 block">Staff Checked In</span>
                      <strong className="text-xs font-mono text-emerald-900">{staffAttendanceCount} Staff</strong>
                    </div>
                  </div>
                </div>

                {/* Attendance Register Table (Mobile Cards + Desktop Table) */}
                <div className="bg-white rounded-2xl border border-neutral-200 shadow-sm overflow-hidden">
                  {/* Mobile Card Layout (Zero horizontal scrolling) */}
                  <div className="md:hidden divide-y divide-neutral-100" id="list-attendance-mobile">
                    {filteredAttendance.map((att) => {
                      const isStaff = att.userType === 'staff' || att.role === 'staff';
                      const idValue = att.staffId || att.regNumber || (isStaff ? 'Staff' : (att.studentId || 'N/A'));
                      const statusLabel = (att.status || att.action || 'PRESENT').toUpperCase();
                      const clockInLabel = att.signInTime
                        ? new Date(att.signInTime).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })
                        : 'N/A';
                      const clockOutLabel = att.signOutTime
                        ? new Date(att.signOutTime).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })
                        : null;

                      return (
                        <div key={att.id} className="p-4 space-y-3">
                          <div className="flex items-start justify-between gap-2">
                            <div className="flex items-start gap-2.5 min-w-0">
                              <div className={`w-9 h-9 rounded-xl flex items-center justify-center font-bold text-xs shrink-0 ${
                                isStaff ? 'bg-emerald-100 text-emerald-800' : 'bg-blue-100 text-blue-800'
                              }`}>
                                {isStaff ? <Briefcase className="w-4 h-4" /> : <User className="w-4 h-4" />}
                              </div>
                              <div className="min-w-0">
                                <span className="font-bold text-neutral-900 text-sm block break-words">{att.studentName || 'Unnamed User'}</span>
                                <span className={`inline-block text-[10px] font-black uppercase px-1.5 py-0.5 rounded mt-0.5 ${
                                  isStaff ? 'bg-emerald-50 text-emerald-700 border border-emerald-200' : 'bg-blue-50 text-blue-700 border border-blue-200'
                                }`}>
                                  {isStaff ? 'Staff Member' : 'Student'}
                                </span>
                              </div>
                            </div>

                            <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-emerald-50 text-emerald-800 border border-emerald-200 shrink-0 whitespace-nowrap">
                              <span className="h-1.5 w-1.5 rounded-full bg-emerald-600 animate-pulse"></span>
                              {statusLabel}
                            </span>
                          </div>

                          <div className="grid grid-cols-2 gap-x-3 gap-y-2 text-xs bg-slate-50/80 rounded-xl p-3 border border-slate-100">
                            <div className="col-span-2">
                              <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block">Email</span>
                              <span className="font-mono text-[11px] text-neutral-700 break-all">{att.studentEmail || 'N/A'}</span>
                            </div>
                            <div>
                              <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block">ID / Reg No</span>
                              <span className="font-mono font-bold text-slate-800 break-all">{idValue}</span>
                            </div>
                            <div>
                              <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block">Department / Position</span>
                              <span className="font-semibold text-neutral-800 block">{att.department || (isStaff ? 'General Staff' : 'Student')}</span>
                              {att.jobPosition && (
                                <span className="text-[10px] text-neutral-500 block">{att.jobPosition}</span>
                              )}
                            </div>
                            <div>
                              <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block">Marked Date</span>
                              <span className="font-mono text-neutral-700 whitespace-nowrap">{att.date || 'N/A'}</span>
                            </div>
                            <div>
                              <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block">Clock-in Time</span>
                              <span className="font-mono font-semibold text-neutral-800 whitespace-nowrap">{clockInLabel}</span>
                            </div>
                            {clockOutLabel && (
                              <div className="col-span-2">
                                <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block">Clock-out Time</span>
                                <span className="font-mono font-semibold text-neutral-800 whitespace-nowrap">{clockOutLabel}</span>
                              </div>
                            )}
                          </div>
                        </div>
                      );
                    })}
                    {filteredAttendance.length === 0 && (
                      <div className="text-center py-10 px-4 text-neutral-400 text-xs font-mono space-y-3">
                        <div>
                          No attendance check-ins found for {showAllAttendanceDates ? 'the selected filters' : attendanceDate}.
                        </div>
                        {!showAllAttendanceDates && attendance.length > 0 && (
                          <button
                            type="button"
                            onClick={() => setShowAllAttendanceDates(true)}
                            className="px-4 py-2 rounded-lg bg-slate-900 text-white font-sans font-semibold text-xs hover:bg-slate-800 transition cursor-pointer"
                          >
                            Show All {attendance.length} Restored Attendance Records
                          </button>
                        )}
                      </div>
                    )}
                  </div>

                  {/* Desktop Table Layout */}
                  <div className="hidden md:block overflow-x-auto">
                    <table className="w-full text-left text-sm" id="table-attendance">
                      <thead>
                        <tr className="border-b border-neutral-100 text-neutral-500 font-semibold bg-slate-50/80 text-xs">
                          <th className="py-3.5 px-4">User & Role</th>
                          <th className="py-3.5 px-4">Staff / Student ID</th>
                          <th className="py-3.5 px-4">Email</th>
                          <th className="py-3.5 px-4">Department / Position</th>
                          <th className="py-3.5 px-4">Status</th>
                          <th className="py-3.5 px-4">Marked Date</th>
                          <th className="py-3.5 px-4">Exact Punch-in Time</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-neutral-100 text-xs">
                        {filteredAttendance.map((att) => {
                          const isStaff = att.userType === 'staff' || att.role === 'staff';
                          return (
                            <tr key={att.id} className="hover:bg-neutral-50/70 transition">
                              <td className="py-3.5 px-4">
                                <div className="flex items-center gap-2.5">
                                  <div className={`w-8 h-8 rounded-xl flex items-center justify-center font-bold text-xs shrink-0 ${
                                    isStaff ? 'bg-emerald-100 text-emerald-800' : 'bg-blue-100 text-blue-800'
                                  }`}>
                                    {isStaff ? <Briefcase className="w-4 h-4" /> : <User className="w-4 h-4" />}
                                  </div>
                                  <div>
                                    <span className="font-bold text-neutral-900 block">{att.studentName}</span>
                                    <span className={`inline-block text-[10px] font-black uppercase px-1.5 py-0.2 rounded mt-0.5 ${
                                      isStaff ? 'bg-emerald-50 text-emerald-700 border border-emerald-200' : 'bg-blue-50 text-blue-700 border border-blue-200'
                                    }`}>
                                      {isStaff ? 'Staff Member' : 'Student'}
                                    </span>
                                  </div>
                                </div>
                              </td>
                              <td className="py-3.5 px-4 font-mono font-bold text-slate-700">
                                {att.staffId || att.regNumber || (isStaff ? 'Staff' : (att.studentId ? `${att.studentId.substring(0, 10)}...` : 'N/A'))}
                              </td>
                              <td className="py-3.5 px-4 text-neutral-600 font-mono text-[11px]">{att.studentEmail}</td>
                              <td className="py-3.5 px-4 text-neutral-700">
                                <span className="font-semibold block">{att.department || (isStaff ? 'General Staff' : 'Student')}</span>
                                {att.jobPosition && (
                                  <span className="text-[10px] text-neutral-400 block">{att.jobPosition}</span>
                                )}
                              </td>
                              <td className="py-3.5 px-4">
                                <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-emerald-50 text-emerald-800 border border-emerald-200 whitespace-nowrap">
                                  <span className="h-1.5 w-1.5 rounded-full bg-emerald-600 animate-pulse"></span>
                                  {(att.status || att.action || 'PRESENT').toUpperCase()}
                                </span>
                              </td>
                              <td className="py-3.5 px-4 text-neutral-500 font-mono text-xs whitespace-nowrap">{att.date}</td>
                              <td className="py-3.5 px-4 text-neutral-700 font-mono text-xs font-semibold whitespace-nowrap">
                                {att.signInTime ? new Date(att.signInTime).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' }) : 'N/A'}
                              </td>
                            </tr>
                          );
                        })}
                        {filteredAttendance.length === 0 && (
                          <tr>
                            <td colSpan={7} className="text-center py-12 text-neutral-400 text-xs font-mono space-y-3">
                              <div>
                                No attendance check-ins found for {showAllAttendanceDates ? 'the selected filters' : attendanceDate}.
                              </div>
                              {!showAllAttendanceDates && attendance.length > 0 && (
                                <button
                                  type="button"
                                  onClick={() => setShowAllAttendanceDates(true)}
                                  className="px-4 py-2 rounded-lg bg-slate-900 text-white font-sans font-semibold text-xs hover:bg-slate-800 transition cursor-pointer"
                                >
                                  Show All {attendance.length} Restored Attendance Records
                                </button>
                              )}
                            </td>
                          </tr>
                        )}
                      </tbody>
                    </table>
                  </div>
                </div>
                  </>
                )}
              </div>
            )}

            {/* 5. REAL-TIME ANALYTICS DASHBOARD */}
            {activeTab === 'analytics' && (
              <div className="space-y-6" id="analytics-viewport">
                <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3">
                  <div>
                    <h1 className="text-2xl font-bold text-neutral-900">Real-time CBT Performance Analytics</h1>
                    <p className="text-neutral-500 text-sm">Analyze test statistics, average class scores, distributions and export datasets.</p>
                  </div>
                  <button
                    id="btn-export-results-csv"
                    onClick={downloadResultsCSV}
                    className="flex items-center gap-2 px-4 py-2 bg-neutral-950 hover:bg-neutral-900 text-white rounded-lg text-sm font-semibold shadow transition"
                  >
                    <Download className="h-4 w-4" />
                    <span>Download Scoring CSV</span>
                  </button>
                </div>

                {/* Analytical charts */}
                <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
                  {/* Score Averages per Exam */}
                  <div className="bg-white p-6 rounded-2xl border border-neutral-200 shadow-sm lg:col-span-2 space-y-4">
                    <h3 className="font-bold text-neutral-900 text-sm">Class Performance (Average Scores %)</h3>
                    <div className="h-64">
                      {exams.length > 0 && results.length > 0 ? (
                        <ResponsiveContainer width="100%" height="100%">
                          <BarChart data={getExamPerformanceChartData()} margin={{ top: 20, right: 30, left: 0, bottom: 5 }}>
                            <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#f0f0f0" />
                            <XAxis dataKey="name" stroke="#888888" fontSize={11} tickLine={false} />
                            <YAxis stroke="#888888" fontSize={11} tickLine={false} unit="%" />
                            <Tooltip cursor={{ fill: '#fafafa' }} />
                            <Bar dataKey="Average Score %" fill="#171717" radius={[4, 4, 0, 0]} />
                          </BarChart>
                        </ResponsiveContainer>
                      ) : (
                        <div className="h-full flex items-center justify-center font-mono text-xs text-neutral-400">
                          Not enough scores or exam results yet to render distribution bar graph.
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Pass Fail Ratios */}
                  <div className="bg-white p-6 rounded-2xl border border-neutral-200 shadow-sm space-y-4">
                    <h3 className="font-bold text-neutral-900 text-sm">Overall Target Pass/Fail Ratios</h3>
                    <div className="h-56 relative flex items-center justify-center">
                      {results.length > 0 ? (
                        <ResponsiveContainer width="100%" height="100%">
                          <PieChart>
                            <Pie
                              data={getPassFailDistribution()}
                              cx="50%"
                              cy="50%"
                              innerRadius={60}
                              outerRadius={80}
                              paddingAngle={5}
                              dataKey="value"
                            >
                              {getPassFailDistribution().map((entry, index) => (
                                <Cell key={`cell-${index}`} fill={entry.color} />
                              ))}
                            </Pie>
                            <Tooltip />
                            <Legend verticalAlign="bottom" height={36} iconSize={10} iconType="circle" />
                          </PieChart>
                        </ResponsiveContainer>
                      ) : (
                        <div className="font-mono text-xs text-neutral-400 text-center">
                          No results compiled yet to evaluate pass rates.
                        </div>
                      )}
                    </div>
                  </div>
                </div>

                {/* Score Log table */}
                <div className="bg-white p-6 rounded-2xl border border-neutral-200 shadow-sm space-y-4">
                  <h3 className="font-bold text-neutral-900 text-sm">Completed Examinees Logs</h3>
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-sm" id="table-analytics-sub">
                      <thead>
                        <tr className="border-b border-neutral-100 text-neutral-500 font-semibold">
                          <th className="py-2.5 px-4">Student</th>
                          <th className="py-2.5 px-4">Subject Exam</th>
                          <th className="py-2.5 px-4">Score Metric</th>
                          <th className="py-2.5 px-4">Grade Ratio</th>
                          <th className="py-2.5 px-4">Outcome</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-neutral-50">
                        {results.map((r) => {
                          const isTerminated = Boolean(r.terminated || r.status === 'terminated');
                          const safePct = Number.isFinite(Number(r.percentage)) ? Number(r.percentage) : 0;
                          return (
                            <tr key={r.id}>
                              <td className="py-2.5 px-4 font-semibold text-neutral-950">{r.studentName}</td>
                              <td className="py-2.5 px-4 text-neutral-600">{r.examTitle}</td>
                              <td className="py-2.5 px-4 text-neutral-500">{r.score}/{r.maxScore} questions</td>
                              <td className="py-2.5 px-4 font-mono font-medium text-neutral-800">{safePct.toFixed(1)}%</td>
                              <td className="py-2.5 px-4">
                                <div className="flex flex-wrap items-center gap-1.5">
                                  <span className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-semibold ${
                                    r.passed ? 'bg-emerald-50 text-emerald-800' : 'bg-red-50 text-red-800'
                                  }`}>
                                    {r.passed ? <CheckCircle className="h-3.5 w-3.5" /> : <XCircle className="h-3.5 w-3.5" />}
                                    {r.passed ? 'PASSED' : 'FAILED'}
                                  </span>
                                  {isTerminated && (
                                    <span
                                      title={r.terminationReason || 'Terminated due to lockdown violations'}
                                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-rose-100 text-rose-800 border border-rose-200 uppercase"
                                    >
                                      TERMINATED{r.securityViolationsCount ? ` (${r.securityViolationsCount} breaches)` : ''}
                                    </span>
                                  )}
                                </div>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>
            )}

            {/* 6. AUTOMATED REPORTS & PRINT GENERATOR */}
            {activeTab === 'reports' && (
              <div className="space-y-6 animate-fadeIn" id="reports-viewport">
                <div>
                  <h1 className="text-2xl font-bold text-neutral-900 font-sans">Automated & Daily Operations Reports</h1>
                  <p className="text-neutral-500 text-sm">Select Student & Exam to compile formal performance evaluations, and extract daily check-ins rosters.</p>
                </div>

                {/* Daily Academic Operations Logs */}
                <div className="bg-white p-6 rounded-2xl border border-neutral-200 shadow-sm space-y-4 text-xs">
                  <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3">
                    <div>
                      <h3 className="font-bold text-neutral-900 text-sm">📅 Daily CBT Operational & Attendance Logs</h3>
                      <p className="text-neutral-500 text-xs">Generate and filter combined metrics reports of students for daily check-ins & exams completed on date.</p>
                    </div>
                    <div className="flex items-center gap-2">
                      <input
                        type="date"
                        value={reportDate}
                        onChange={(e) => setReportDate(e.target.value)}
                        className="border border-neutral-205 rounded p-1.5 font-bold font-mono bg-white"
                      />
                      <button
                        onClick={downloadDailyOperationalCSV}
                        className="px-3.5 py-1.5 bg-neutral-950 hover:bg-neutral-900 text-white rounded font-bold flex items-center gap-1.5 transition text-[11px] cursor-pointer"
                      >
                        <Download className="h-3.5 w-3.5" />
                        <span>Download Daily Report.csv</span>
                      </button>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-2">
                    <div className="bg-slate-50 border border-slate-100 rounded p-3 text-center">
                      <span className="text-[10px] font-mono text-neutral-400 block uppercase font-bold">PRESENT CHECK-INS</span>
                      <span className="text-xl font-black text-neutral-800 block mt-1">
                        {attendance.filter(a => a.date === reportDate).length} Student(s)
                      </span>
                    </div>
                    <div className="bg-slate-50 border border-slate-100 rounded p-3 text-center">
                      <span className="text-[10px] font-mono text-neutral-400 block uppercase font-bold">CBT COMPLETED PAPERS</span>
                      <span className="text-xl font-black text-neutral-800 block mt-1">
                        {results.filter(r => r.submittedAt && r.submittedAt.startsWith(reportDate)).length} Response Sheet(s)
                      </span>
                    </div>
                    <div className="bg-slate-50 border border-slate-100 rounded p-3 text-center">
                      <span className="text-[10px] font-mono text-neutral-400 block uppercase font-bold">DAILY SCORING PERFORMANCE</span>
                      <span className="text-xl font-black text-neutral-800 block mt-1">
                        {(() => {
                          const subList = results.filter(r => r.submittedAt && r.submittedAt.startsWith(reportDate));
                          if (subList.length === 0) return '0.0%';
                          const avg = subList.reduce((acc, curr) => acc + curr.percentage, 0) / subList.length;
                          return `${avg.toFixed(1)}%`;
                        })()}
                      </span>
                    </div>
                  </div>
                </div>

                <div className="bg-white p-6 rounded-2xl border border-neutral-200 shadow-sm space-y-4 text-xs">
                  <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-2 border-b border-neutral-100 pb-3">
                    <div>
                      <h3 className="font-bold text-neutral-900 text-sm">🖨️ Compile & Issue Official Examination Graded Script</h3>
                      <p className="text-neutral-500 text-[11px]">Generate accredited academic transcripts and graded CBT examination scripts with primary institutional branding.</p>
                    </div>
                  </div>

                  {/* Step 1: Select Issuing Registered School */}
                  <div className="bg-neutral-50 border border-neutral-200 rounded-xl p-3.5 space-y-3">
                    <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-2">
                      <div>
                        <span className="text-[10px] font-mono font-bold uppercase text-neutral-500 block">STEP 1: ISSUING INSTITUTION</span>
                        <label className="block text-xs font-bold text-neutral-800">Select Registered School</label>
                      </div>
                      <div className="flex items-center gap-2">
                        <label className="flex items-center gap-1.5 text-xs font-semibold text-neutral-700 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={reportIncludeSchoolBranding}
                            onChange={(e) => setReportIncludeSchoolBranding(e.target.checked)}
                            className="h-3.5 w-3.5 rounded border-neutral-300 text-neutral-950 focus:ring-neutral-500"
                          />
                          <span>Apply School Branding</span>
                        </label>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-center">
                      <div className="sm:col-span-8">
                        {activeAdminDetail.schoolId && !isSuperAdminEmail(adminUser.email) ? (
                          <div className="border border-neutral-200 rounded-lg p-2.5 bg-white font-medium text-xs text-neutral-800 flex items-center justify-between">
                            <span className="font-bold">
                              🏫 {schools.find(s => s.id === activeAdminDetail.schoolId)?.name || 'Assigned School'}
                            </span>
                            <span className="text-[10px] bg-neutral-100 text-neutral-600 px-2 py-0.5 rounded font-mono">
                              Institutional Admin Locked
                            </span>
                          </div>
                        ) : (
                          <select
                            value={reportSchoolOverrideId}
                            onChange={(e) => {
                              const newSchoolId = e.target.value;
                              setReportSchoolOverrideId(newSchoolId);
                              if (newSchoolId) {
                                setReportIncludeSchoolBranding(true);
                              }
                              // Clear student if they don't belong to newly selected school
                              if (newSchoolId && reportStudentId) {
                                const currentSt = visibleStudents.find(s => s.uid === reportStudentId);
                                const matchRec = studentRecords.find(r => r.email?.toLowerCase() === currentSt?.email?.toLowerCase() || r.uid === currentSt?.uid);
                                if (currentSt?.schoolId !== newSchoolId && matchRec?.schoolId !== newSchoolId) {
                                  setReportStudentId('');
                                }
                              }
                            }}
                            className="w-full border border-neutral-200 rounded-lg p-2.5 bg-white font-medium text-xs text-neutral-800 focus:outline-none focus:ring-1 focus:ring-neutral-400"
                          >
                            <option value="">-- All Registered Schools / Platform Default --</option>
                            {schools.map(s => (
                              <option key={s.id} value={s.id}>
                                🏫 {s.name} ({s.code || s.id.slice(0, 6)})
                              </option>
                            ))}
                          </select>
                        )}
                      </div>

                      {/* Selected School Profile Quick Card */}
                      <div className="sm:col-span-4">
                        {(() => {
                          const activeSchool = schools.find(s => s.id === (reportSchoolOverrideId || activeAdminDetail.schoolId));
                          if (!activeSchool) {
                            return (
                              <div className="text-[11px] text-neutral-500 italic p-1">
                                Platform default branding active
                              </div>
                            );
                          }
                          return (
                            <div className="flex items-center gap-2.5 bg-white border border-neutral-200 rounded-lg p-2 shadow-2xs">
                              <img
                                src={activeSchool.logo || logoUrl}
                                alt="School Logo"
                                className="h-8 w-8 object-contain rounded-full border border-neutral-100 bg-neutral-50 shrink-0"
                                referrerPolicy="no-referrer"
                              />
                              <div className="min-w-0">
                                <p className="font-bold text-neutral-900 truncate text-[11px] uppercase">{activeSchool.name}</p>
                                <p className="text-[9px] text-neutral-500 truncate">{activeSchool.address || activeSchool.email || 'Registered Institution'}</p>
                              </div>
                            </div>
                          );
                        })()}
                      </div>
                    </div>
                  </div>

                  {/* Step 2 & Step 3: Select Student & Exam */}
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-1">
                    {/* Select Student Column */}
                    <div className="relative">
                      <label className="block text-xs font-semibold text-neutral-700 uppercase mb-1">
                        Select Student {reportSchoolOverrideId && <span className="text-[10px] text-neutral-500 font-normal lowercase">(filtered by school)</span>}
                      </label>
                      
                      {/* Custom Combobox Trigger button */}
                      <button
                        type="button"
                        onClick={() => {
                          setStudentDropdownOpen(!studentDropdownOpen);
                          setExamDropdownOpen(false); // close exam dropdown
                        }}
                        className="w-full flex items-center justify-between border border-neutral-200 rounded-lg p-2.5 bg-white text-left font-medium text-xs text-neutral-800 hover:bg-neutral-50 transition shadow-sm focus:outline-none focus:ring-1 focus:ring-neutral-400"
                      >
                        <span className="truncate">
                          {(() => {
                            const sel = visibleStudents.find(s => s.uid === reportStudentId);
                            return sel ? `${sel.name} (${sel.regNumber || sel.email})` : 'Select Student...';
                          })()}
                        </span>
                        <div className="flex items-center gap-1.5 ml-2 shrink-0">
                          {reportStudentId && (
                            <span
                              onClick={(e) => {
                                e.stopPropagation();
                                setReportStudentId('');
                              }}
                              className="text-neutral-400 hover:text-red-500 font-bold p-0.5 text-sm transition"
                              title="Clear student selection"
                            >
                              ✕
                            </span>
                          )}
                          <span className="text-neutral-400 text-[10px]">▼</span>
                        </div>
                      </button>

                      {/* Dropdown Popover */}
                      {studentDropdownOpen && (
                        <>
                          {/* Backdrop to close click */}
                          <div 
                            className="fixed inset-0 z-30" 
                            onClick={() => setStudentDropdownOpen(false)}
                          />
                          <div className="absolute left-0 right-0 bottom-full mb-1 z-40 bg-white border border-neutral-200 rounded-lg shadow-xl overflow-hidden animate-in fade-in slide-in-from-bottom-1 duration-150">
                            {/* Search bar inside dropdown */}
                            <div className="p-2 border-b border-neutral-100 bg-neutral-50">
                              <input
                                type="text"
                                autoFocus
                                placeholder="🔍 Type a letter or name to search student..."
                                value={transcriptStudentSearch}
                                onChange={(e) => setTranscriptStudentSearch(e.target.value)}
                                className="w-full border border-neutral-200 rounded-md p-2 text-xs bg-white focus:outline-none focus:border-neutral-400 placeholder-neutral-400 font-medium"
                              />
                            </div>
                            
                            {/* List options */}
                            <div className="max-h-60 overflow-y-auto py-1">
                              {(() => {
                                const selectedSchool = schools.find(s => s.id === reportSchoolOverrideId);
                                const schoolFilteredStudents = visibleStudents.filter(s => {
                                  if (!reportSchoolOverrideId) return true;
                                  if (s.schoolId === reportSchoolOverrideId) return true;
                                  const matchRec = studentRecords.find(r => (r.email && r.email.toLowerCase() === s.email?.toLowerCase()) || (r.uid && r.uid === s.uid));
                                  if (matchRec && (matchRec.schoolId === reportSchoolOverrideId || matchRec.schoolName === selectedSchool?.name)) return true;
                                  if (selectedSchool && s.schoolName === selectedSchool.name) return true;
                                  return false;
                                });

                                const filtered = schoolFilteredStudents.filter(s => {
                                  if (!transcriptStudentSearch) return true;
                                  const term = transcriptStudentSearch.toLowerCase();
                                  return (
                                    (s.name && s.name.toLowerCase().includes(term)) ||
                                    (s.regNumber && s.regNumber.toLowerCase().includes(term)) ||
                                    (s.email && s.email.toLowerCase().includes(term))
                                  );
                                });

                                if (filtered.length === 0) {
                                  return (
                                    <div className="p-3 text-neutral-500 text-center font-medium italic">
                                      {schoolFilteredStudents.length === 0 
                                        ? "No students registered under this school yet" 
                                        : `No students match "${transcriptStudentSearch}"`}
                                    </div>
                                  );
                                }

                                return filtered.map(s => {
                                  const isSelected = s.uid === reportStudentId;
                                  return (
                                    <button
                                      key={s.uid}
                                      type="button"
                                      onClick={() => {
                                        setReportStudentId(s.uid);
                                        setStudentDropdownOpen(false);
                                      }}
                                      className={`w-full text-left px-3 py-2 text-xs hover:bg-neutral-50 flex flex-col gap-0.5 transition ${
                                        isSelected ? 'bg-neutral-50 font-semibold text-neutral-900 border-l-2 border-neutral-950' : 'text-neutral-700'
                                      }`}
                                    >
                                      <span className="font-bold">{s.name}</span>
                                      <span className="text-[10px] text-neutral-500 font-mono">
                                        {s.regNumber ? `Reg: ${s.regNumber}` : s.email}
                                        {s.schoolName ? ` • ${s.schoolName}` : ''}
                                      </span>
                                    </button>
                                  );
                                });
                              })()}
                            </div>
                          </div>
                        </>
                      )}
                    </div>

                    {/* Select Exam Column */}
                    <div className="relative">
                      <label className="block text-xs font-semibold text-neutral-700 uppercase mb-1">Select Exam</label>
                      
                      {/* Custom Combobox Trigger button */}
                      <button
                        type="button"
                        onClick={() => {
                          setExamDropdownOpen(!examDropdownOpen);
                          setStudentDropdownOpen(false); // close student dropdown
                        }}
                        className="w-full flex items-center justify-between border border-neutral-200 rounded-lg p-2.5 bg-white text-left font-medium text-xs text-neutral-800 hover:bg-neutral-50 transition shadow-sm focus:outline-none focus:ring-1 focus:ring-neutral-400"
                      >
                        <span className="truncate">
                          {(() => {
                            const sel = exams.find(e => e.id === reportExamId);
                            return sel ? sel.title : 'Select Exam / Course...';
                          })()}
                        </span>
                        <div className="flex items-center gap-1.5 ml-2 shrink-0">
                          {reportExamId && (
                            <span
                              onClick={(e) => {
                                e.stopPropagation();
                                setReportExamId('');
                              }}
                              className="text-neutral-400 hover:text-red-500 font-bold p-0.5 text-sm transition"
                              title="Clear exam selection"
                            >
                              ✕
                            </span>
                          )}
                          <span className="text-neutral-400 text-[10px]">▼</span>
                        </div>
                      </button>

                      {/* Dropdown Popover */}
                      {examDropdownOpen && (
                        <>
                          {/* Backdrop to close click */}
                          <div 
                            className="fixed inset-0 z-30" 
                            onClick={() => setExamDropdownOpen(false)}
                          />
                          <div className="absolute left-0 right-0 bottom-full mb-1 z-40 bg-white border border-neutral-200 rounded-lg shadow-xl overflow-hidden animate-in fade-in slide-in-from-bottom-1 duration-150">
                            {/* Search bar inside dropdown */}
                            <div className="p-2 border-b border-neutral-100 bg-neutral-50">
                              <input
                                type="text"
                                autoFocus
                                placeholder="🔍 Type a letter or course title to search..."
                                value={transcriptExamSearch}
                                onChange={(e) => setTranscriptExamSearch(e.target.value)}
                                className="w-full border border-neutral-200 rounded-md p-2 text-xs bg-white focus:outline-none focus:border-neutral-400 placeholder-neutral-400 font-medium"
                              />
                            </div>
                            
                            {/* List options */}
                            <div className="max-h-60 overflow-y-auto py-1">
                              {(() => {
                                const filtered = exams.filter(e => {
                                  if (!transcriptExamSearch) return true;
                                  const term = transcriptExamSearch.toLowerCase();
                                  return e.title && e.title.toLowerCase().includes(term);
                                });

                                if (filtered.length === 0) {
                                  return (
                                    <div className="p-3 text-neutral-500 text-center font-medium italic">
                                      No exams match "{transcriptExamSearch}"
                                    </div>
                                  );
                                }

                                return filtered.map(e => {
                                  const isSelected = e.id === reportExamId;
                                  return (
                                    <button
                                      key={e.id}
                                      type="button"
                                      onClick={() => {
                                        setReportExamId(e.id);
                                        setExamDropdownOpen(false);
                                      }}
                                      className={`w-full text-left px-3 py-2 text-xs hover:bg-neutral-50 flex flex-col gap-0.5 transition ${
                                        isSelected ? 'bg-neutral-50 font-semibold text-neutral-900 border-l-2 border-neutral-950' : 'text-neutral-700'
                                      }`}
                                    >
                                      <span className="font-bold">{e.title}</span>
                                      <span className="text-[10px] text-neutral-500 font-mono">
                                        Passing Score: {e.passingScore || 50}% | Duration: {e.duration} mins
                                      </span>
                                    </button>
                                  );
                                });
                              })()}
                            </div>
                          </div>
                        </>
                      )}
                    </div>
                  </div>
                </div>

                {/* Printable compiled Report Card */}
                {reportStudentId && reportExamId && (
                  <div className="space-y-6">
                    {activeReportResult && (
                      <div className="bg-amber-50/50 border border-amber-200 rounded-2xl p-6 space-y-4 shadow-sm text-xs print:hidden">
                        <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3 border-b border-amber-200 pb-3">
                          <div>
                            <span className="text-amber-800 font-bold uppercase tracking-wider text-[10px] font-mono block">📝 EXAMINER GRADING & EVALUATION CONTROLS</span>
                            <h4 className="text-sm font-bold text-neutral-800">Review Student Script, Log Marks, and Feedbacks</h4>
                          </div>
                          <button
                            type="button"
                            disabled={isSharingTranscript}
                            onClick={handleToggleTranscriptShare}
                            className={`px-3 py-1.5 rounded-lg text-xs font-bold transition flex items-center gap-1.5 cursor-pointer disabled:opacity-50 ${
                              activeReportResult.isTranscriptShared 
                                ? 'bg-emerald-600 hover:bg-emerald-700 text-white shadow-sm' 
                                : 'bg-slate-200 hover:bg-slate-300 text-slate-800'
                            }`}
                          >
                            {isSharingTranscript ? (
                              <>
                                <span className="inline-block animate-spin text-xs">⌛</span>
                                <span>Delivering to Email...</span>
                              </>
                            ) : activeReportResult.isTranscriptShared ? (
                              <>
                                <CheckCircle className="h-3.5 w-3.5" />
                                <span>Official Transcript Shared✓</span>
                              </>
                            ) : (
                              <>
                                <Share2 className="h-3.5 w-3.5" />
                                <span>Share Transcript with Student</span>
                              </>
                            )}
                          </button>
                        </div>

                        {/* School branding control toggle for Admin */}
                        <div className="bg-amber-50/70 border border-amber-200 rounded-xl p-3 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
                          {(() => {
                            const matchingStudentProfile = studentRecords.find(
                              s => (s.email && s.email.toLowerCase().trim() === (activeReportResult.studentEmail || activeReportStudent?.email || '').toLowerCase().trim()) || (s.uid && s.uid === (activeReportResult.studentId || activeReportStudent?.uid))
                            );
                            const candidateSchoolId = reportSchoolOverrideId || activeReportStudent?.schoolId || matchingStudentProfile?.schoolId || (activeReportResult as any)?.schoolId || '';
                            const candidateSchool = schools.find(s => s.id === candidateSchoolId || s.name === activeReportStudent?.schoolName || s.name === matchingStudentProfile?.schoolName);
                            const candidateSchoolName = candidateSchool?.name || activeReportStudent?.schoolName || matchingStudentProfile?.schoolName || (activeReportResult as any)?.schoolName || '';

                            return (
                              <>
                                <label className="flex items-center gap-2 text-xs font-bold text-slate-800 cursor-pointer">
                                  <input
                                    type="checkbox"
                                    checked={reportIncludeSchoolBranding}
                                    onChange={(e) => setReportIncludeSchoolBranding(e.target.checked)}
                                    className="h-4 w-4 rounded border-slate-300 text-amber-600 focus:ring-amber-500"
                                  />
                                  <span>Carry Grouped School Branding on Official Transcript & Script</span>
                                  {candidateSchoolName && (
                                    <span className="bg-amber-200 text-amber-900 px-2 py-0.5 rounded text-[10px] font-mono font-bold">
                                      🏫 {candidateSchoolName}
                                    </span>
                                  )}
                                </label>
                                {reportIncludeSchoolBranding && (
                                  <div className="flex items-center gap-2 w-full sm:w-auto">
                                    <span className="text-[10px] text-slate-500 font-bold uppercase">School:</span>
                                    <select
                                      value={reportSchoolOverrideId || candidateSchoolId}
                                      onChange={(e) => setReportSchoolOverrideId(e.target.value)}
                                      className="px-2 py-1 text-xs border border-slate-300 rounded bg-white text-slate-800 focus:outline-none"
                                    >
                                      <option value="">Default ({candidateSchoolName || 'General Platform'})</option>
                                      {schools.map(s => (
                                        <option key={s.id} value={s.id}>{s.name}</option>
                                      ))}
                                    </select>
                                  </div>
                                )}
                              </>
                            );
                          })()}
                        </div>

                        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                          <div>
                            <label className="block text-slate-700 font-semibold mb-1">CBT Score Allocation (Max Possible: {activeReportResult.maxScore} pt)</label>
                            <input
                              type="number"
                              min="0"
                              max={activeReportResult.maxScore}
                              value={editScore}
                              onChange={(e) => setEditScore(Number(e.target.value))}
                              className="w-full border border-slate-200 rounded p-2 bg-white font-mono text-sm"
                            />
                            <span className="text-[10px] text-slate-400 mt-1 block">Adjust for subjective theory answers or grading override. Student percentage recalculates dynamically.</span>
                          </div>
                          <div>
                            <label className="block text-slate-700 font-semibold mb-1">Assessor Feedback Comments & Analysis</label>
                            <textarea
                              rows={2}
                              value={editFeedback}
                              onChange={(e) => setEditFeedback(e.target.value)}
                              placeholder="Write academic performance feedback or instructions..."
                              className="w-full border border-slate-200 rounded p-2 bg-white"
                            />
                          </div>
                        </div>

                        <div className="flex justify-end pt-1">
                          <button
                            type="button"
                            onClick={handleUpdateGrading}
                            className="bg-neutral-950 hover:bg-neutral-900 text-white rounded-lg px-4 py-2 font-semibold text-xs shadow transition cursor-pointer"
                          >
                            Save CBT Grade & Remarks
                          </button>
                        </div>
                      </div>
                    )}

                    <div className="flex justify-end gap-2 print:hidden">
                      <button
                        id="btn-print-report"
                        onClick={() => window.print()}
                        className="flex items-center gap-2 px-4 py-2 bg-neutral-950 hover:bg-neutral-900 text-white rounded-lg text-sm font-semibold shadow cursor-pointer"
                      >
                        <Printer className="h-4 w-4" />
                        <span>Print Official Script</span>
                      </button>
                      <button
                        id="btn-download-report-pdf"
                        onClick={handleDownloadReportPdf}
                        className="flex items-center gap-2 px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-lg text-sm font-semibold shadow cursor-pointer transition-colors"
                      >
                        <Download className="h-4 w-4" />
                        <span>Download Official Script PDF</span>
                      </button>
                    </div>

                    {activeReportResult ? (
                      <div 
                        id="official-report-sheet" 
                        className="bg-white border-2 border-neutral-950 p-8 md:p-12 mx-auto max-w-3xl space-y-8 shadow rounded-lg print:shadow-none print:border-none print:p-0"
                      >
                        {/* Header */}
                        {(() => {
                          const matchingStudentProfile = studentRecords.find(
                            s => (s.email && s.email.toLowerCase().trim() === (activeReportResult.studentEmail || activeReportStudent?.email || '').toLowerCase().trim()) || (s.uid && s.uid === (activeReportResult.studentId || activeReportStudent?.uid))
                          );
                          const targetSchoolId = reportSchoolOverrideId || activeReportStudent?.schoolId || matchingStudentProfile?.schoolId || (activeReportResult as any)?.schoolId || '';
                          const groupedSchool = schools.find(s => s.id === targetSchoolId || s.name === activeReportStudent?.schoolName || s.name === matchingStudentProfile?.schoolName || s.name === (activeReportResult as any)?.schoolName);
                          const targetSchoolName = groupedSchool?.name || activeReportStudent?.schoolName || matchingStudentProfile?.schoolName || (activeReportResult as any)?.schoolName || '';
                          const isSchoolActive = reportIncludeSchoolBranding && (targetSchoolName || groupedSchool);

                          const contactList: string[] = [];
                          if (groupedSchool?.address) contactList.push(groupedSchool.address);
                          if (groupedSchool?.phone) contactList.push(`Tel: ${groupedSchool.phone}`);
                          if (groupedSchool?.email) contactList.push(`Email: ${groupedSchool.email}`);
                          if (groupedSchool?.website) contactList.push(`Web: ${groupedSchool.website}`);

                          return (
                            <div className="flex flex-col items-center justify-center text-center space-y-2 border-b-2 border-neutral-950 pb-6">
                              <img 
                                id="admin-report-logo-img"
                                src={(isSchoolActive && groupedSchool?.logo) ? groupedSchool.logo : logoUrl} 
                                alt="Institution Logo" 
                                className="h-20 w-20 object-contain rounded-full border border-neutral-100 bg-white"
                                referrerPolicy="no-referrer"
                              />
                              <div className="space-y-1">
                                <h1 className="text-2xl font-black uppercase font-mono tracking-wider text-neutral-950">
                                  {isSchoolActive && targetSchoolName ? targetSchoolName : 'TONYGISTS SMART TEST HUB'}
                                </h1>
                                <p className="text-xs tracking-widest text-neutral-600 uppercase font-mono font-bold">
                                  {isSchoolActive && contactList.length > 0
                                    ? contactList.join(' • ')
                                    : (isSchoolActive && groupedSchool?.address ? groupedSchool.address : 'COMPUTER-BASED TESTING & EXAMINATION PLATFORM')}
                                </p>
                                <p className="text-sm font-bold uppercase tracking-wider text-neutral-900 pt-1">
                                  OFFICIAL EXAMINATION GRADED SCRIPT
                                </p>
                              </div>
                            </div>
                          );
                        })()}

                        {/* Bio table */}
                        {(() => {
                          const matchingStudentProfile = studentRecords.find(
                            s => (s.email && s.email.toLowerCase().trim() === (activeReportResult.studentEmail || activeReportStudent?.email || '').toLowerCase().trim()) || (s.uid && s.uid === (activeReportResult.studentId || activeReportStudent?.uid))
                          );
                          const resolvedReg = (
                            (matchingStudentProfile?.studentId && matchingStudentProfile.studentId !== 'TG-CS-002') ? matchingStudentProfile.studentId :
                            (activeReportStudent?.regNumber && activeReportStudent.regNumber !== 'TG-CS-002') ? activeReportStudent.regNumber :
                            ((activeReportResult as any)?.studentRegNumber && (activeReportResult as any).studentRegNumber !== 'TG-CS-002') ? (activeReportResult as any).studentRegNumber :
                            matchingStudentProfile?.studentId || activeReportStudent?.regNumber || 'NA'
                          );
                          const resolvedDept = matchingStudentProfile?.department || activeReportStudent?.department || 'General Studies';
                          const resolvedName = matchingStudentProfile?.fullName || activeReportStudent?.name || activeReportResult.studentName;
                          const targetSchoolId = reportSchoolOverrideId || activeReportStudent?.schoolId || matchingStudentProfile?.schoolId || (activeReportResult as any)?.schoolId || '';
                          const groupedSchool = schools.find(s => s.id === targetSchoolId || s.name === activeReportStudent?.schoolName || s.name === matchingStudentProfile?.schoolName || s.name === (activeReportResult as any)?.schoolName);
                          const targetSchoolName = groupedSchool?.name || activeReportStudent?.schoolName || matchingStudentProfile?.schoolName || (activeReportResult as any)?.schoolName || '';
                          const isSchoolActive = reportIncludeSchoolBranding && (targetSchoolName || groupedSchool);
                          const sessionYear = new Date(activeReportResult.submittedAt).getFullYear();

                          return (
                            <div className="grid grid-cols-2 gap-4 text-xs font-mono border-b border-dashed border-neutral-300 pb-6">
                              <div className="space-y-1">
                                <div>STUDENT NAME: <strong className="text-neutral-900 uppercase font-sans font-bold">{resolvedName}</strong></div>
                                <div>STUDENT ID / REG: <span className="text-neutral-800">{resolvedReg}</span></div>
                                <div>CLASS / DEPT: <span className="text-neutral-800">{resolvedDept}</span></div>
                                {isSchoolActive && targetSchoolName && (
                                  <div>ISSUING SCHOOL: <span className="text-amber-800 font-bold uppercase">{targetSchoolName}</span></div>
                                )}
                              </div>
                              <div className="space-y-1 text-right">
                                <div>SUBJECT / EXAM: <strong className="text-neutral-900 font-sans font-bold">{activeReportExam?.title || activeReportResult.examTitle}</strong></div>
                                <div>SESSION / DATE: <span className="text-neutral-700">{sessionYear} / {new Date(activeReportResult.submittedAt).toLocaleDateString()}</span></div>
                                <div>PASS STATUS: <span className={`uppercase font-bold ${activeReportResult.passed ? 'text-emerald-700' : 'text-rose-700'}`}>{activeReportResult.passed ? 'PASSED ✓' : 'FAILED ✗'}</span></div>
                              </div>
                            </div>
                          );
                        })()}

                        {/* Metric Results */}
                        {(() => {
                          const pct = activeReportResult.percentage;
                          const gradeLetter = pct >= 75 ? 'A' : pct >= 65 ? 'B' : pct >= 50 ? 'C' : pct >= 40 ? 'D' : 'F';
                          const gradeRemark = pct >= 75 ? 'Distinction' : pct >= 65 ? 'Very Good' : pct >= 50 ? 'Credit / Good' : pct >= 40 ? 'Pass' : 'Needs Improvement';

                          return (
                            <div className="grid grid-cols-4 gap-3 text-center">
                              <div className="p-3 border border-neutral-950 rounded bg-neutral-50">
                                <span className="text-[10px] font-mono text-neutral-500 block uppercase">RAW SCORE</span>
                                <span className="text-2xl font-bold text-neutral-950 block mt-1">
                                  {activeReportResult.score} / {activeReportResult.maxScore}
                                </span>
                              </div>
                              <div className="p-3 border border-neutral-950 rounded bg-neutral-50">
                                <span className="text-[10px] font-mono text-neutral-500 block uppercase">PERCENTAGE</span>
                                <span className="text-2xl font-bold text-neutral-950 block mt-1">
                                  {activeReportResult.percentage.toFixed(1)}%
                                </span>
                              </div>
                              <div className="p-3 border border-neutral-950 rounded bg-neutral-50">
                                <span className="text-[10px] font-mono text-neutral-500 block uppercase">GRADE / REMARK</span>
                                <span className="text-lg font-bold text-neutral-950 block mt-1">
                                  {gradeLetter} <span className="text-xs font-normal">({gradeRemark})</span>
                                </span>
                              </div>
                              <div className="p-3 border border-neutral-950 rounded bg-neutral-50">
                                <span className="text-[10px] font-mono text-neutral-500 block uppercase">PASS MARK</span>
                                <span className="text-2xl font-bold text-neutral-950 block mt-1">
                                  {activeReportExam?.passingScore || 50}%
                                </span>
                              </div>
                            </div>
                          );
                        })()}

                        {/* Summary & Sign-offs */}
                        <div className="space-y-6 pt-6 text-sm">
                          <div className="border border-neutral-200 rounded p-4 text-neutral-600 bg-neutral-50/50">
                            <strong>Academic Assessor Evaluation:</strong>
                            <p className="mt-1">
                              The examinee has completed the CBT assessment for the specified curriculum. 
                              The student has scored {activeReportResult.percentage.toFixed(1)}%, which is 
                              {activeReportResult.passed ? ' above or equal to' : ' below'} the designated passing threshold of {activeReportExam?.passingScore || 50}%. 
                              Therefore, the student has officially <strong className="text-neutral-950">{activeReportResult.passed ? 'SATISFIED' : 'NOT SATISFIED'}</strong> the academic criteria.
                            </p>
                          </div>

                          {activeReportResult.feedbackShared && (
                            <div className="border border-amber-200 rounded p-4 text-amber-900 bg-amber-50/30">
                              <strong>Academic Assessor Direct Remarks & Feedbacks:</strong>
                              <p className="mt-1 font-mono text-xs">{activeReportResult.feedbackShared}</p>
                            </div>
                          )}

                          {/* Student CBT Answer Transcript */}
                          {reportQuestions.length > 0 && (
                            <div className="space-y-4 pt-6 text-xs font-mono border-t border-dashed border-neutral-300">
                              <h4 className="font-extrabold text-neutral-900 border-b pb-2 uppercase tracking-wide font-sans text-sm">CBT Response Sheet Breakdown</h4>
                              <div className="space-y-3">
                                {reportQuestions.map((q, idx) => {
                                  const responseVal = activeReportResult.responses?.[q.id] || '';
                                  return (
                                    <div key={q.id} className="space-y-1.5 border-b border-slate-100 pb-2">
                                      <div className="flex justify-between font-bold text-neutral-800">
                                        <div className="flex-1">
                                          <span>Q{idx + 1}. </span>
                                          {renderQuestionTextWithLineBreaks(q.text)}
                                          <span className="text-[8px] bg-slate-100 px-1 py-0.5 rounded text-slate-500 font-sans font-normal ml-2">[{q.type || 'objective'}]</span>
                                        </div>
                                        <span>({q.points} pt)</span>
                                      </div>
                                      <div className="pl-3 border-l-2 border-slate-200 text-neutral-600 space-y-1">
                                        <div>
                                          <span className="text-[8px] uppercase font-bold tracking-tight block text-slate-400">Student response:</span>
                                          <span className="font-medium text-slate-800">
                                            {responseVal ? `${responseVal}${q.options?.[responseVal === 'A' ? 0 : responseVal === 'B' ? 1 : responseVal === 'C' ? 2 : 3] ? `. ${q.options[responseVal === 'A' ? 0 : responseVal === 'B' ? 1 : responseVal === 'C' ? 2 : 3]}` : ''}` : '(No response answered)'}
                                          </span>
                                        </div>
                                        <div>
                                          <span className="text-[8px] uppercase font-bold tracking-tight block text-slate-400">Model Solution / Key Criteria:</span>
                                          <span className="font-medium text-emerald-800">
                                            {q.type === 'theory' ? (q.correctAnswerText || 'Subjective matching') : `Correct MCQ choice: ${q.correctOption || 'A'}`}
                                          </span>
                                        </div>
                                        <div className="flex gap-2 items-center text-[10px] mt-1 font-sans">
                                          <span className="text-[8px] uppercase font-bold tracking-tight text-slate-400 font-mono">Evaluation:</span>
                                          {(!q.type || q.type === 'objective') ? (
                                            responseVal === q.correctOption ? (
                                              <span className="text-emerald-700 font-bold bg-emerald-50 px-1 border border-emerald-100 rounded">Auto-graded: CORRECT ✓</span>
                                            ) : (
                                              <span className="text-rose-700 font-bold bg-rose-50 px-1 border border-rose-100 rounded">Auto-graded: INCORRECT ✗</span>
                                            )
                                          ) : (
                                            isTheoryAnswerCorrect(String(responseVal), q.correctAnswerText) ? (
                                              <span className="text-emerald-700 font-extrabold bg-emerald-50 px-1 border border-emerald-100 rounded">Keyword Matched: CORRECT ✓</span>
                                            ) : (
                                              <span className="text-amber-700 font-extrabold bg-amber-50 px-1 border border-amber-100 rounded">No Keyword Match ✗</span>
                                            )
                                          )}
                                        </div>
                                      </div>
                                    </div>
                                  );
                                })}
                              </div>
                            </div>
                          )}

                          {(() => {
                            const matchingStudentProfile = studentRecords.find(
                              s => s.email?.toLowerCase() === activeReportResult.studentEmail?.toLowerCase()
                            );
                            const targetSchoolId = reportSchoolOverrideId || activeReportStudent?.schoolId || matchingStudentProfile?.schoolId || (activeReportResult as any)?.schoolId || '';
                            const groupedSchool = schools.find(s => s.id === targetSchoolId || s.name === activeReportStudent?.schoolName || s.name === matchingStudentProfile?.schoolName || s.name === (activeReportResult as any)?.schoolName);
                            const targetSchoolName = groupedSchool?.name || activeReportStudent?.schoolName || matchingStudentProfile?.schoolName || (activeReportResult as any)?.schoolName || '';
                            const isSchoolActive = reportIncludeSchoolBranding && (targetSchoolName || groupedSchool);

                            return (
                              <div className="grid grid-cols-2 gap-8 pt-8 font-mono text-xs">
                                <div className="border-t border-neutral-500 pt-2 text-center relative">
                                  {matchingStudentProfile?.signature && (
                                    <img 
                                      src={matchingStudentProfile.signature} 
                                      alt="Student Signature" 
                                      className="h-8 max-w-[120px] object-contain mx-auto mb-1 animate-fade-in"
                                      referrerPolicy="no-referrer"
                                    />
                                  )}
                                  <p className="font-bold uppercase tracking-wider">{activeReportStudent?.name || activeReportResult.studentName}</p>
                                  <p className="text-neutral-400">Assigned Student Signature</p>
                                </div>
                                <div className="border-t border-neutral-500 pt-2 text-center">
                                  <p className="font-bold text-neutral-950 uppercase">
                                    {isSchoolActive && targetSchoolName 
                                      ? (groupedSchool?.principalName ? `${groupedSchool.principalName} (HEAD OF SCHOOL)` : `${targetSchoolName} ACADEMIC BOARD`) 
                                      : 'CHIEF CBT REGISTRAR'}
                                  </p>
                                  <p className="text-neutral-400">
                                    {isSchoolActive ? 'Authorized Institutional Approval & Stamp' : 'Academic Board Certification'}
                                  </p>
                                </div>
                              </div>
                            );
                          })()}

                          {/* Secondary Platform Footer */}
                          <div className="pt-6 border-t border-neutral-200 text-center font-mono text-[10px] text-neutral-400 space-y-0.5">
                            <p className="font-bold text-neutral-600">Powered by Tonygists Smart Test Hub</p>
                            <p>Examination Management & Computer-Based Testing Platform</p>
                          </div>
                        </div>
                      </div>
                    ) : (
                      <div className="bg-yellow-50 border border-yellow-250 text-yellow-800 p-6 rounded-xl text-center space-y-2">
                        <ShieldAlert className="h-8 w-8 text-yellow-600 mx-auto" />
                        <h4 className="font-bold">Result Record Non-existent</h4>
                        <p className="text-xs max-w-md mx-auto">
                          This student has not yet submitted or authored a CBT response sheet for this specific examination.
                        </p>
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}

            {/* 💾 SYSTEM IMPORT & DISASTER RESTORE TERMINAL */}
            {activeTab === 'backupRestore' && (
              <div className="space-y-6 animate-fadeIn" id="system-restore-viewport">
                <div>
                  <h1 className="text-xl font-extrabold text-slate-800 font-sans flex items-center gap-2">
                    <Database className="h-6 w-6 text-emerald-600" />
                    <span>System Import & Disaster Restore Terminal</span>
                  </h1>
                  <p className="text-slate-500 text-xs mt-1 leading-normal font-sans">
                    Administrators executive console to ingest platform data backups, restore schemas, and recover CBT instances from archived files.
                  </p>
                </div>

                {isSuperAdminEmail(adminUser.email) && (
                  <div className="bg-gradient-to-r from-orange-50 to-amber-50 border border-orange-200 p-4 rounded-xl flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-2xs">
                    <div className="space-y-0.5">
                      <div className="text-xs font-bold text-orange-950 flex items-center gap-1.5">
                        <Cloud className="w-4 h-4 text-orange-600" />
                        <span>Cloudflare R2 Object Storage Migration Console</span>
                      </div>
                      <p className="text-[11px] text-orange-800">
                        Migrate all file storage, passport photos, digital signatures, school logos, and exam attachments to Cloudflare R2 with zero data loss.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => selectTab('r2Storage')}
                      className="px-3.5 py-1.5 bg-orange-600 hover:bg-orange-700 text-white rounded-lg text-xs font-bold transition shadow-xs cursor-pointer whitespace-nowrap"
                    >
                      Open R2 Migration Console &rarr;
                    </button>
                  </div>
                )}

                <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                  {/* File Upload / Recovery Ingestion card */}
                  <div className="bg-white p-6 rounded-2xl border border-slate-200 shadow-xs space-y-4">
                    <div>
                      <h2 className="text-xs font-extrabold text-slate-700 uppercase tracking-widest font-mono">1. Ingest Local Backup File (.json)</h2>
                      <p className="text-neutral-500 text-[11px] mt-1 leading-relaxed">
                        Drag and drop or upload a previously exported computer-based testing snapshot file to synchronize configuration state.
                      </p>
                    </div>

                    <div className="border border-dashed border-slate-300 hover:border-emerald-500 rounded-xl p-6 bg-slate-50/50 hover:bg-slate-50/80 transition flex flex-col items-center justify-center text-center cursor-pointer min-h-[160px] relative">
                      <input
                        type="file"
                        accept=".json"
                        onChange={(e) => {
                          const file = e.target.files?.[0];
                          if (!file) return;
                          const reader = new FileReader();
                          reader.onload = (event) => {
                            try {
                              const parsed = JSON.parse(event.target?.result as string);
                              if (!parsed.exams || !parsed.users) {
                                alert("Invalid backup structure: Backup must contain users and exams directories.");
                                return;
                              }
                              setUploadedBackupFile({
                                name: file.name,
                                size: (file.size / 1024).toFixed(1) + ' KB',
                                payload: parsed
                              });
                            } catch (err: any) {
                              alert("Failed to parse backup JSON: " + err.message);
                            }
                          };
                          reader.readAsText(file);
                        }}
                        className="absolute inset-0 opacity-0 cursor-pointer w-full h-full"
                      />
                      <FileText className="h-8 w-8 text-slate-400 mb-2" />
                      <span className="text-xs font-bold text-slate-700">
                        {uploadedBackupFile ? uploadedBackupFile.name : 'Choose file or drag and drop here'}
                      </span>
                      <span className="text-[10px] text-slate-400 font-mono mt-1">
                        {uploadedBackupFile ? `Size: ${uploadedBackupFile.size}` : 'Accepts only exported system JSON format'}
                      </span>

                      {uploadedBackupFile && (
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            e.preventDefault();
                            setUploadedBackupFile(null);
                          }}
                          className="mt-2 text-[10px] text-rose-500 hover:text-rose-700 font-bold border border-rose-200 hover:border-rose-400 bg-white/55 px-1.5 py-0.5 rounded transition"
                        >
                          Clear Selection ×
                        </button>
                      )}
                    </div>

                    {uploadedBackupFile && (
                      <div className="bg-slate-50 p-3 rounded-lg border border-slate-200 text-xs space-y-2">
                        <div className="text-[10px] uppercase font-bold text-slate-500 tracking-wider">Backup Contents Detected:</div>
                        <div className="grid grid-cols-2 gap-y-1 gap-x-2 text-[11px] font-mono font-bold text-slate-600">
                          <div>Exams: {uploadedBackupFile.payload.exams?.length || 0}</div>
                          <div>Users/Students: {uploadedBackupFile.payload.users?.length || 0}</div>
                          <div>Question Pool: {uploadedBackupFile.payload.questions?.length || 0}</div>
                          <div>Results: {uploadedBackupFile.payload.exam_results?.length || 0}</div>
                        </div>
                      </div>
                    )}

                    <div className="p-3 bg-rose-50 border border-rose-200 rounded-xl flex gap-3 text-rose-800">
                      <ShieldAlert className="h-5 w-5 text-rose-600 shrink-0 mt-0.5" />
                      <div className="text-[11px] leading-relaxed">
                        <span className="font-extrabold">🚨 DISPOSAL & COVERAGE NOTIFICATION:</span> Restoring a backup matches records by unique document ID. Existing database matching records will be overwritten or appended. Proceed with absolute certainty.
                      </div>
                    </div>

                    <button
                      disabled={!uploadedBackupFile || isRestoring}
                      onClick={() => {
                        if (confirm("⚠️ SYSTEM RESTORE CONFIRMATION: Are you completely sure you want to trigger this recovery procedure? It will merge and write all records into the live server.")) {
                          restoreBackupPayload(uploadedBackupFile.payload);
                        }
                      }}
                      className="w-full bg-emerald-600 text-white hover:bg-emerald-500 disabled:opacity-50 font-extrabold text-xs py-2.5 px-4 rounded-xl border border-transparent shadow-sm flex items-center justify-center gap-2 cursor-pointer transition"
                    >
                      <Upload className="h-4 w-4" />
                      <span>{isRestoring ? 'Ingesting Backup File...' : '⚡ Execute Local Backup Ingestion & Overwrite'}</span>
                    </button>
                  </div>

                  {/* Restores from Cloud Checkpoints */}
                  <div className="bg-white p-6 rounded-2xl border border-slate-200 shadow-sm space-y-4">
                    <div>
                      <h2 className="text-xs font-extrabold text-slate-700 uppercase tracking-widest font-mono">2. Rapid Cloud Checkpoint Recovery</h2>
                      <p className="text-neutral-500 text-[11px] mt-1 leading-relaxed">
                        Directly initialize recovery from cloud snapshots stored in secure servers without requiring local storage file handling.
                      </p>
                    </div>

                    {cloudBackups.length === 0 ? (
                      <div className="text-center py-8 text-neutral-400 text-xs font-mono bg-neutral-50 rounded-xl border border-neutral-200">
                        No online backup snapshots found in cloud registry.
                      </div>
                    ) : (
                      <div className="space-y-2 overflow-y-auto max-h-[340px] pr-1">
                        {cloudBackups.map((bk) => (
                          <div key={bk.id} className="p-3 bg-neutral-50 border border-neutral-200 rounded-xl text-xs flex justify-between items-start gap-3 shadow-2xs hover:shadow-xs transition">
                            <div className="space-y-1 min-w-0">
                              <div className="font-bold text-neutral-800 truncate" title={bk.description}>{bk.description}</div>
                              <div className="text-[10px] text-neutral-400 font-mono">
                                {bk.timestamp ? new Date(bk.timestamp).toLocaleString() : 'N/A'}
                              </div>
                              <div className="flex flex-wrap gap-1 mt-1 text-[9px] font-mono font-bold text-neutral-500">
                                <span className="bg-white px-1.5 py-0.5 rounded border border-neutral-200">Exams: {bk.totals?.exams || 0}</span>
                                <span className="bg-white px-1.5 py-0.5 rounded border border-neutral-200">Users: {bk.totals?.users || 0}</span>
                                <span className="bg-white px-1.5 py-0.5 rounded border border-neutral-200">QA: {bk.totals?.ai_qa || 0}</span>
                              </div>
                            </div>

                            <button
                              disabled={isRestoring}
                              onClick={() => {
                                if (!bk.payload) {
                                  alert("Backup data payload is empty!");
                                  return;
                                }
                                if (confirm(`⚠️ CLOUD SNAPSHOT RECOVERY: Restoring this backup will instantly pull records recorded on ${new Date(bk.timestamp).toLocaleString()} and write them on top of live website schema data. Proceed?`)) {
                                  try {
                                    restoreBackupPayload(JSON.parse(bk.payload));
                                  } catch (err: any) {
                                    alert("Payload error: " + err.message);
                                  }
                                }
                              }}
                              className="bg-emerald-50 text-emerald-800 font-bold border border-emerald-200 rounded px-2 py-1 text-[10px] hover:bg-emerald-100 transition cursor-pointer disabled:opacity-50 shrink-0"
                            >
                              ⚡ Restore Checkpoint
                            </button>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>

                {/* Protected Admin D1/R2 Recovery & Integrity Report */}
                <div className="bg-white p-6 rounded-2xl border border-slate-200 shadow-sm space-y-4" id="admin-recovery-report-card">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-100 pb-3">
                    <div>
                      <h2 className="text-xs font-extrabold text-slate-800 uppercase tracking-widest font-mono flex items-center gap-2">
                        <ShieldCheck className="h-4 w-4 text-emerald-600" />
                        <span>Cloudflare D1 &amp; R2 Recovery &amp; Integrity Report</span>
                      </h2>
                      <p className="text-[11px] text-slate-500 mt-0.5">
                        Live inspection of production bindings, tables, record totals, R2 media health, and pre-restore checkpoints.
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={fetchRecoveryReport}
                        disabled={loadingRecoveryReport}
                        className="px-3 py-1.5 rounded-lg text-xs font-bold border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-700 inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                      >
                        <RefreshCw className={`h-3.5 w-3.5 ${loadingRecoveryReport ? 'animate-spin' : ''}`} />
                        <span>Refresh Report</span>
                      </button>
                      <button
                        type="button"
                        onClick={handleRestoreCanonicalDatabase}
                        disabled={isRestoring}
                        className="px-3 py-1.5 rounded-lg text-xs font-bold bg-indigo-600 hover:bg-indigo-700 text-white inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                      >
                        <Database className="h-3.5 w-3.5" />
                        <span>{isRestoring ? 'Restoring...' : 'Checkpoint & Verify Restore'}</span>
                      </button>
                    </div>
                  </div>

                  {!recoveryReport ? (
                    <div className="py-6 text-center text-xs text-slate-500 font-mono">
                      {loadingRecoveryReport ? 'Inspecting production D1 tables and R2 objects...' : 'Click Refresh Report to inspect live D1 & R2 status.'}
                    </div>
                  ) : (
                    <div className="space-y-4">
                      <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
                        <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-1">
                          <div className="text-[10px] font-bold uppercase text-slate-500">D1 Production Database</div>
                          <div className="font-bold text-slate-900">
                            {recoveryReport.database?.connected ? 'Connected' : 'Disconnected'} &bull; Binding <code>{recoveryReport.database?.binding || 'DB'}</code>
                          </div>
                          <div className="text-[10px] font-mono text-slate-600 break-all">
                            {recoveryReport.database?.databaseName} ({recoveryReport.database?.databaseId})
                          </div>
                        </div>

                        <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-1">
                          <div className="text-[10px] font-bold uppercase text-slate-500">R2 Object Storage</div>
                          <div className="font-bold text-slate-900">
                            {recoveryReport.storage?.connected ? 'Connected' : 'Unconfigured'} &bull; Binding <code>{recoveryReport.storage?.binding || 'R2'}</code>
                          </div>
                          <div className="text-[10px] font-mono text-slate-600 break-all">
                            {recoveryReport.storage?.bucketName} &bull; {recoveryReport.storage?.r2ObjectCount ?? 0} objects &bull; {recoveryReport.storage?.publicMediaDomain}
                          </div>
                        </div>

                        <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-1">
                          <div className="text-[10px] font-bold uppercase text-slate-500">Recovery Checkpoint &amp; Audit</div>
                          <div className="font-bold text-slate-900">
                            Tables: {recoveryReport.existingTableCount ?? 0} &bull; Recovered: {recoveryReport.recoveredRecordsCount ?? 0} &bull; Duplicates Skipped: {recoveryReport.skippedDuplicatesCount ?? 0}
                          </div>
                          <div className="text-[10px] font-mono text-slate-600">
                            Checkpoint: {recoveryReport.backupCheckpointId || 'None yet'} &bull; Failed Ops: {recoveryReport.failedOperationsCount ?? 0} &bull; Missing R2 Refs: {recoveryReport.inaccessibleObjectsCount ?? 0}
                          </div>
                        </div>
                      </div>

                      {recoveryReport.recordsByTable && Object.keys(recoveryReport.recordsByTable).length > 0 && (
                        <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-6 gap-2">
                          {Object.entries(recoveryReport.recordsByTable).map(([tbl, cnt]) => (
                            <div key={tbl} className="p-2.5 rounded-lg bg-slate-50 border border-slate-200/80 flex items-center justify-between text-xs">
                              <span className="font-mono text-[11px] text-slate-600 truncate">{tbl}</span>
                              <span className="font-black text-slate-900 ml-2">{Number(cnt || 0).toLocaleString()}</span>
                            </div>
                          ))}
                        </div>
                      )}

                      {Array.isArray(recoveryReport.errors) && recoveryReport.errors.length > 0 && (
                        <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-800 space-y-1">
                          <div className="font-bold">Reported Non-Fatal Recovery Notices ({recoveryReport.errors.length}):</div>
                          <ul className="list-disc pl-4 font-mono text-[11px] space-y-0.5">
                            {recoveryReport.errors.map((errMsg: string, idx: number) => (
                              <li key={idx}>{errMsg}</li>
                            ))}
                          </ul>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* 📢 NOTIFICATION & MASS MESSAGE DESK */}
            {activeTab === 'notifications' && (
              <div className="space-y-6 animate-fadeIn" id="notifications-desk-viewport">
                <div>
                  <h1 className="text-xl font-extrabold text-slate-800 font-sans flex items-center gap-2">
                    <Bell className="h-6 w-6 text-indigo-650" />
                    <span>Notification & Messaging Center</span>
                  </h1>
                  <p className="text-slate-500 text-xs mt-1 leading-normal font-sans">
                    Compose, coordinate, and dispatch instant notifications or direct messages to all students or target specific candidates.
                  </p>
                </div>

                <div className="grid grid-cols-1 lg:grid-cols-12 gap-8">
                  {/* Left Column: Composer Form (8/12 wide) */}
                  <div className="lg:col-span-7 bg-white p-6 rounded-2xl border border-slate-200 shadow-xs space-y-6">
                    <div className="border-b border-slate-100 pb-3">
                      <h2 className="text-xs font-black text-slate-705 uppercase tracking-wider font-mono">1. Draft Message / Notification</h2>
                    </div>

                    {notifSuccessMsg && (
                      <div className="bg-emerald-50 border border-emerald-250 p-4 rounded-xl text-xs text-emerald-800 font-bold flex items-center gap-2 animate-fade-in">
                        <CheckCircle className="h-5 w-5 text-emerald-600 flex-shrink-0" />
                        <span>{notifSuccessMsg}</span>
                      </div>
                    )}

                    {notifErrorMsg && (
                      <div className="bg-rose-50 border border-rose-250 p-4 rounded-xl text-xs text-rose-800 font-bold flex items-center gap-2 animate-fade-in">
                        <XCircle className="h-5 w-5 text-rose-600 flex-shrink-0" />
                        <span>{notifErrorMsg}</span>
                      </div>
                    )}

                    <form onSubmit={async (e) => {
                      e.preventDefault();
                      if (!notifTitle.trim() || !notifMessage.trim()) {
                        setNotifErrorMsg("Message title and content body are required.");
                        return;
                      }
                      if (notifTargetType === 'single' && !selectedRecipient) {
                        setNotifErrorMsg("Please search and select a student recipient first.");
                        return;
                      }
                      
                      setIsSendingNotif(true);
                      setNotifSuccessMsg('');
                      setNotifErrorMsg('');
                      
                      try {
                        const notifData = {
                          title: notifTitle.trim(),
                          message: notifMessage.trim(),
                          recipientId: notifTargetType === 'all' ? 'all' : selectedRecipient!.uid,
                          recipientName: notifTargetType === 'all' ? 'All Students' : selectedRecipient!.name,
                          recipientEmail: notifTargetType === 'all' ? 'all@smartest.com' : selectedRecipient!.email,
                          senderId: adminUser.uid,
                          senderEmail: adminUser.email,
                          createdAt: new Date().toISOString(),
                          readBy: []
                        };
                        const { addDoc, collection } = await import('../firebase');
                        await addDoc(collection(db, 'notifications'), notifData);
                        setNotifSuccessMsg(`Notification successfully dispatched to ${notifTargetType === 'all' ? 'all students' : selectedRecipient!.name}!`);
                        setNotifTitle('');
                        setNotifMessage('');
                        setSelectedRecipient(null);
                        setNotifSearchQuery('');
                        setNotifSearchedStudents([]);
                        setHasSearchedNotif(false);
                      } catch (err: any) {
                        setNotifErrorMsg("Failed to dispatch notification: " + err.message);
                      } finally {
                        setIsSendingNotif(false);
                      }
                    }} className="space-y-4">
                      {/* Target Audience selection */}
                      <div>
                        <label className="block text-[10px] font-black uppercase tracking-wider text-slate-400 font-mono mb-2">Target Audience</label>
                        <div className="grid grid-cols-2 gap-4">
                          <label className={`flex flex-col p-3 rounded-xl border cursor-pointer select-none transition-all ${
                            notifTargetType === 'all' 
                              ? 'bg-slate-50 border-slate-900 shadow-3xs' 
                              : 'bg-white border-slate-200 hover:bg-slate-50/50'
                          }`}>
                            <div className="flex items-center space-x-2">
                              <input 
                                type="radio" 
                                name="notifTarget" 
                                checked={notifTargetType === 'all'} 
                                onChange={() => {
                                  setNotifTargetType('all');
                                  setSelectedRecipient(null);
                                }}
                                className="accent-slate-900 cursor-pointer"
                              />
                              <span className="text-xs font-bold text-slate-800">Broadcast to All</span>
                            </div>
                            <span className="text-[10px] text-slate-400 mt-1 pl-5">Dispatch immediately to every registered student dashboard.</span>
                          </label>

                          <label className={`flex flex-col p-3 rounded-xl border cursor-pointer select-none transition-all ${
                            notifTargetType === 'single' 
                              ? 'bg-slate-50 border-slate-900 shadow-3xs' 
                              : 'bg-white border-slate-200 hover:bg-slate-50/50'
                          }`}>
                            <div className="flex items-center space-x-2">
                              <input 
                                type="radio" 
                                name="notifTarget" 
                                checked={notifTargetType === 'single'} 
                                onChange={() => setNotifTargetType('single')}
                                className="accent-slate-900 cursor-pointer"
                              />
                              <span className="text-xs font-bold text-slate-800">Target Specific Student</span>
                            </div>
                            <span className="text-[10px] text-slate-400 mt-1 pl-5">Search and select a single specific student recipient.</span>
                          </label>
                        </div>
                      </div>

                      {/* Recipient Search & selection (when Single is chosen) */}
                      {notifTargetType === 'single' && (
                        <div className="space-y-3.5 bg-slate-50/50 p-4 rounded-xl border border-slate-150 animate-fade-in">
                          <div className="flex justify-between items-center">
                            <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 font-mono">Search & select recipient student</label>
                            {selectedRecipient && (
                              <span className="text-[9px] font-mono font-black tracking-wide text-indigo-750 bg-indigo-50 border border-indigo-150 px-2 py-0.5 rounded flex items-center gap-1.5 animate-pulse">
                                Selected: {selectedRecipient.name}
                                <button 
                                  type="button" 
                                  onClick={() => setSelectedRecipient(null)}
                                  className="text-rose-500 hover:text-rose-700 font-black text-xs shrink-0 cursor-pointer"
                                  title="Clear Selection"
                                >
                                  ×
                                </button>
                              </span>
                            )}
                          </div>

                          {!selectedRecipient ? (
                            <div className="space-y-3">
                              <div className="flex gap-2">
                                <div className="relative flex-1">
                                  <Search className="absolute left-3 top-2.5 h-4 w-4 text-slate-400 pointer-events-none" />
                                  <input 
                                    type="text"
                                    value={notifSearchQuery}
                                    onChange={(e) => setNotifSearchQuery(e.target.value)}
                                    onKeyDown={(e) => {
                                      if (e.key === 'Enter') {
                                        e.preventDefault();
                                        const queryLower = notifSearchQuery.toLowerCase().trim();
                                        setHasSearchedNotif(true);
                                        const filtered = students.filter(student => 
                                          student.name?.toLowerCase().includes(queryLower) ||
                                          student.email?.toLowerCase().includes(queryLower) ||
                                          student.regNumber?.toLowerCase().includes(queryLower)
                                        );
                                        setNotifSearchedStudents(filtered);
                                      }
                                    }}
                                    placeholder="Type student name, email, or Reg number..."
                                    className="w-full text-xs border border-slate-200 rounded-xl pl-9 pr-4 py-2 bg-white focus:outline-none focus:ring-1 focus:ring-slate-900 shadow-3xs"
                                  />
                                </div>
                                <button
                                  type="button"
                                  onClick={() => {
                                    const queryLower = notifSearchQuery.toLowerCase().trim();
                                    setHasSearchedNotif(true);
                                    const filtered = students.filter(student => 
                                      student.name?.toLowerCase().includes(queryLower) ||
                                      student.email?.toLowerCase().includes(queryLower) ||
                                      student.regNumber?.toLowerCase().includes(queryLower)
                                    );
                                    setNotifSearchedStudents(filtered);
                                  }}
                                  className="px-4 py-2 bg-slate-900 hover:bg-slate-800 text-white rounded-xl text-xs font-bold transition flex items-center gap-1 cursor-pointer shadow-3xs"
                                >
                                  <Search className="h-3.5 w-3.5" />
                                  <span>Search</span>
                                </button>
                              </div>

                              {/* Search Results */}
                              {hasSearchedNotif && (
                                <div className="max-h-[160px] overflow-y-auto bg-white border border-slate-200 rounded-xl divide-y divide-slate-100 shadow-2xs">
                                  {notifSearchedStudents.length === 0 ? (
                                    <div className="text-center p-4 text-[11px] text-slate-400 font-mono">
                                      No students match the search criteria.
                                    </div>
                                  ) : (
                                    notifSearchedStudents.map((s) => (
                                      <div key={s.uid} className="p-2.5 flex justify-between items-center text-xs hover:bg-slate-50 transition">
                                        <div className="min-w-0 pr-2">
                                          <div className="font-extrabold text-slate-800 truncate">{s.name}</div>
                                          <div className="text-[10px] text-slate-400 font-mono flex items-center gap-1.5 mt-0.5">
                                            <span>{s.email}</span>
                                            <span className="text-slate-500 border-l border-slate-200 pl-1.5 font-bold">Reg: {s.regNumber || 'N/A'}</span>
                                          </div>
                                        </div>
                                        <button
                                          type="button"
                                          onClick={() => {
                                            setSelectedRecipient(s);
                                            setNotifSearchQuery('');
                                            setNotifSearchedStudents([]);
                                            setHasSearchedNotif(false);
                                          }}
                                          className="px-2.5 py-1 bg-indigo-50 hover:bg-indigo-600 text-indigo-700 hover:text-white rounded-lg text-[10px] font-black border border-indigo-100 transition-all cursor-pointer"
                                        >
                                          Select
                                        </button>
                                      </div>
                                    ))
                                  )}
                                </div>
                              )}
                            </div>
                          ) : (
                            <div className="bg-white p-3 rounded-xl border border-slate-150 flex items-center justify-between text-xs font-medium text-slate-700 animate-fadeIn">
                              <div className="pr-3">
                                <div className="font-black text-slate-900">{selectedRecipient.name}</div>
                                <div className="text-[10px] text-slate-400 font-mono mt-0.5">{selectedRecipient.email} | Reg: {selectedRecipient.regNumber || 'TG-01'}</div>
                              </div>
                              <button
                                type="button"
                                onClick={() => setSelectedRecipient(null)}
                                className="px-2.5 py-1 bg-slate-105 hover:bg-rose-50 hover:text-rose-600 text-slate-500 rounded-lg text-[10px] font-black transition-all cursor-pointer border border-slate-205"
                              >
                                Change
                              </button>
                            </div>
                          )}
                        </div>
                      )}

                      {/* Notif Title */}
                      <div className="space-y-1">
                        <label className="block text-[10px] font-extrabold uppercase tracking-wide text-slate-500 font-mono">Notification / Message Title</label>
                        <input
                          type="text"
                          required
                          value={notifTitle}
                          onChange={(e) => setNotifTitle(e.target.value)}
                          placeholder="e.g. Server Maintenance Notice, Exam Postponement..."
                          className="w-full text-xs font-bold border border-slate-200 rounded-xl p-2.5 bg-white focus:outline-none focus:ring-1 focus:ring-slate-900 transition shadow-3xs"
                        />
                      </div>

                      {/* Notif Message */}
                      <div className="space-y-1">
                        <label className="block text-[10px] font-extrabold uppercase tracking-wide text-slate-500 font-mono">Message Text Content</label>
                        <textarea
                          required
                          rows={6}
                          value={notifMessage}
                          onChange={(e) => setNotifMessage(e.target.value)}
                          placeholder="Type details, guidelines, or instructions for the student(s) here..."
                          className="w-full text-xs border border-slate-200 rounded-xl p-2.5 bg-white focus:outline-none focus:ring-1 focus:ring-slate-900 transition shadow-3xs leading-relaxed"
                        />
                      </div>

                      {/* Submit dispatch button */}
                      <div className="pt-3 border-t border-slate-100 flex justify-end">
                        <button
                          type="submit"
                          disabled={isSendingNotif}
                          className="px-5 py-2.5 bg-slate-900 hover:bg-slate-800 text-white font-extrabold rounded-xl text-xs transition-all flex items-center gap-2 cursor-pointer disabled:bg-slate-300"
                        >
                          {isSendingNotif ? (
                            <RefreshCw className="h-4 w-4 animate-spin" />
                          ) : (
                            <Send className="h-4 w-4" />
                          )}
                          <span>{isSendingNotif ? 'Dispatching Message...' : 'Send Notification'}</span>
                        </button>
                      </div>
                    </form>
                  </div>

                  {/* Right Column: Outbox Log history (5/12 wide) */}
                  <div className="lg:col-span-5 bg-white p-6 rounded-2xl border border-slate-200 shadow-xs flex flex-col h-[650px]">
                    <div className="border-b border-slate-100 pb-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 shrink-0">
                      <h2 className="text-xs font-black text-slate-705 uppercase tracking-wider font-mono">2. Message Logs &amp; Recall ({adminNotifications.length})</h2>
                      {adminNotifications.length > 0 && (
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={handleSelectAllNotifs}
                            className="bg-slate-50 hover:bg-slate-100 text-slate-600 font-extrabold text-[10px] px-2 py-1 rounded-lg border border-slate-200 transition shadow-4xs select-none cursor-pointer"
                          >
                            {selectedNotifIds.length === adminNotifications.length ? 'Deselect All' : 'Select All'}
                          </button>
                          <button
                            type="button"
                            onClick={handleClearAllNotifs}
                            disabled={isBulkDeleting}
                            className="bg-rose-50 hover:bg-rose-100 text-rose-600 border border-rose-200 hover:border-rose-300 font-bold text-[10px] px-2 py-1 rounded-lg transition flex items-center gap-1 cursor-pointer disabled:opacity-40"
                            title="Delete all notifications permanently from the database"
                          >
                            <Trash2 className="h-3 w-3" />
                            <span>Clear All</span>
                          </button>
                        </div>
                      )}
                    </div>

                    {/* Bulk Actions Panel when some items are selected */}
                    {selectedNotifIds.length > 0 && (
                      <div className="mt-3 bg-amber-50 border border-amber-200 rounded-xl p-2.5 flex items-center justify-between text-xs shrink-0 animate-fadeIn">
                        <span className="font-extrabold text-amber-900 text-[11px] font-sans">
                          Selected {selectedNotifIds.length} of {adminNotifications.length} items
                        </span>
                        <div className="flex gap-1.5">
                          <button
                            type="button"
                            onClick={() => setSelectedNotifIds([])}
                            className="text-neutral-500 hover:text-neutral-700 font-extrabold text-[10px] px-2 py-1 select-none cursor-pointer"
                          >
                            Cancel
                          </button>
                          <button
                            type="button"
                            onClick={handleDeleteSelectedNotifs}
                            disabled={isBulkDeleting}
                            className="bg-amber-600 hover:bg-amber-700 text-white font-extrabold text-[10px] px-2.5 py-1 rounded-lg transition flex items-center gap-1 cursor-pointer shadow-3xs"
                          >
                            <Trash2 className="h-3 w-3" />
                            <span>Delete Selected ({selectedNotifIds.length})</span>
                          </button>
                        </div>
                      </div>
                    )}

                    <div className="flex-1 overflow-y-auto space-y-3.5 pr-1 mt-4">
                      {adminNotifications.length === 0 ? (
                        <div className="text-center py-16 text-slate-400 text-xs font-mono">
                          No notifications or mass messages found in outbox.
                        </div>
                      ) : (
                        adminNotifications.map((notif) => {
                          const isBroadcast = notif.recipientId === 'all';
                          const isChecked = selectedNotifIds.includes(notif.id);
                          return (
                            <div key={notif.id} className={`p-3 border rounded-xl text-xs space-y-2 transition shadow-3xs relative group animate-fadeIn flex gap-3 items-start ${
                              isChecked 
                                ? 'bg-indigo-50/40 border-indigo-250 ring-1 ring-indigo-200' 
                                : 'bg-slate-50/60 hover:bg-slate-50 border-slate-150'
                            }`}>
                              {/* Selection Checkbox */}
                              <input
                                type="checkbox"
                                checked={isChecked}
                                onChange={() => handleToggleSelectNotif(notif.id)}
                                className="mt-1 shrink-0 accent-indigo-650 h-3.5 w-3.5 border-slate-300 rounded cursor-pointer pointer-events-auto"
                                title="Click to select this notification for bulk actions"
                              />

                              <div className="flex-1 min-w-0 pr-6 relative">
                                <div className="flex justify-between items-start gap-2">
                                  <span className="font-extrabold text-slate-800 text-[13px] leading-tight break-words select-none">{notif.title}</span>
                                  <button
                                    type="button"
                                    onClick={async () => {
                                      if (confirm("Are you sure you want to permanently delete this notification? It will be removed from all student dashboards.")) {
                                        const { deleteDoc, doc } = await import('../firebase');
                                        await deleteDoc(doc(db, 'notifications', notif.id));
                                      }
                                    }}
                                    className="absolute -top-1.5 -right-6 text-rose-500 hover:text-rose-700 p-1 rounded-md opacity-35 group-hover:opacity-100 transition cursor-pointer"
                                    title="Recall / Delete Message"
                                  >
                                    <Trash2 className="h-3.5 w-3.5" />
                                  </button>
                                </div>
                                <p className="text-slate-600 font-sans leading-normal whitespace-pre-wrap select-none mt-1">{notif.message}</p>
                                <div className="text-[9px] text-slate-400 font-mono flex flex-col gap-0.5 border-t border-slate-100 mt-2.5 pt-2 select-none">
                                  <div className="flex items-center gap-1">
                                    <span className="font-bold font-sans text-slate-400">To:</span> 
                                    <span className={`px-1 rounded-sm uppercase tracking-tight text-[8px] font-black ${
                                      isBroadcast ? 'bg-amber-100 text-amber-800 border border-amber-200' : 'bg-indigo-50 text-indigo-700 border border-indigo-150'
                                    }`}>
                                      {isBroadcast ? 'Broadcast (All)' : notif.recipientName}
                                    </span>
                                  </div>
                                  {!isBroadcast && (
                                    <div><span className="font-bold">Email:</span> {notif.recipientEmail}</div>
                                  )}
                                  <div className="flex justify-between items-center mt-1 text-[8px] text-slate-400">
                                    <span>By: {notif.senderEmail}</span>
                                    <span>{notif.createdAt ? new Date(notif.createdAt).toLocaleDateString() : ''}</span>
                                  </div>
                                </div>
                              </div>
                            </div>
                          );
                        })
                      )}
                    </div>
                  </div>
                </div>
              </div>
            )}

            {activeTab === 'formsManagement' && isSuperAdminEmail(adminUser.email) && (
              <div className="space-y-6 animate-fadeIn" id="forms-management-viewport">
                <FormsManagement adminUser={adminUser} />
              </div>
            )}

            {activeTab === 'accessPins' && isSuperAdminEmail(adminUser.email) && (
              <div className="space-y-6 animate-fadeIn text-slate-900" id="access-pins-viewport">
                <div>
                  <h1 className="text-2xl font-bold font-sans flex items-center gap-2 text-slate-800">
                    <Key className="h-7 w-7 text-amber-500 animate-bounce" />
                    <span>Access PIN Control Center</span>
                  </h1>
                  <p className="text-neutral-500 text-sm font-sans mt-1">
                    Generate secure alphanumeric keys, bind them to candidates, schools, or administrators, and monitor real-time check-ins and usage.
                  </p>
                </div>

                <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
                  {/* Form Left Column */}
                  <div className="bg-white border border-slate-200 rounded-2xl p-5 shadow-sm space-y-4 h-fit">
                    <h2 className="text-sm font-black text-slate-800 uppercase tracking-wider border-b border-slate-100 pb-2">
                      {editingPinId ? '✏️ Modify Access PIN' : '🔑 Create Access PIN'}
                    </h2>

                    <form onSubmit={handleSavePin} className="space-y-4 text-left text-xs">
                      {pinError && (
                        <div className="bg-rose-50 border border-rose-200 text-rose-600 rounded-xl p-3 font-semibold">
                          {pinError}
                        </div>
                      )}
                      {pinSuccess && (
                        <div className="bg-emerald-50 border border-emerald-200 text-emerald-600 rounded-xl p-3 font-semibold">
                          {pinSuccess}
                        </div>
                      )}

                      <div>
                        <label className="block text-[10px] font-bold text-slate-500 uppercase tracking-wider mb-1">
                          PIN Code
                        </label>
                        <div className="flex gap-2">
                          <input
                            type="text"
                            value={pinCode}
                            onChange={(e) => setPinCode(e.target.value.toUpperCase())}
                            placeholder="e.g. PIN-8H4A92"
                            disabled={!!editingPinId}
                            className="block w-full px-3 py-2 border border-slate-300 rounded-lg text-xs text-slate-800 focus:outline-none focus:ring-2 focus:ring-amber-500/20 focus:border-amber-500 font-mono tracking-wider disabled:bg-slate-100"
                          />
                          {!editingPinId && (
                            <button
                              type="button"
                              onClick={handleGenerateRandomPin}
                              className="px-3 py-2 bg-slate-900 hover:bg-slate-800 text-white rounded-lg text-xs font-bold transition whitespace-nowrap cursor-pointer"
                            >
                              Generate
                            </button>
                          )}
                        </div>
                      </div>

                      <div>
                        <label className="block text-[10px] font-bold text-slate-500 uppercase tracking-wider mb-1">
                          Assignment Scope
                        </label>
                        <select
                          value={assignedToType}
                          onChange={(e: any) => setAssignedToType(e.target.value)}
                          className="block w-full px-3 py-2 border border-slate-300 rounded-lg text-xs text-slate-800 focus:outline-none focus:ring-2 focus:ring-amber-500/20 focus:border-amber-500"
                        >
                          <option value="general">General (Anyone)</option>
                          <option value="candidate">Specific Candidate Email</option>
                          <option value="school">Whole School Group</option>
                          <option value="admin">Administrator Email</option>
                        </select>
                      </div>

                      {assignedToType === 'candidate' && (
                        <div>
                          <label className="block text-[10px] font-bold text-slate-500 uppercase tracking-wider mb-1">
                            Candidate Email Address
                          </label>
                          <input
                            type="email"
                            value={assignedToEmail}
                            onChange={(e) => setAssignedToEmail(e.target.value)}
                            placeholder="candidate@example.com"
                            className="block w-full px-3 py-2 border border-slate-300 rounded-lg text-xs text-slate-800 focus:outline-none focus:ring-2 focus:ring-amber-500/20 focus:border-amber-500"
                          />
                        </div>
                      )}

                      {assignedToType === 'admin' && (
                        <div>
                          <label className="block text-[10px] font-bold text-slate-500 uppercase tracking-wider mb-1">
                            Administrator Email Address
                          </label>
                          <input
                            type="email"
                            value={assignedToEmail}
                            onChange={(e) => setAssignedToEmail(e.target.value)}
                            placeholder="admin@example.com"
                            className="block w-full px-3 py-2 border border-slate-300 rounded-lg text-xs text-slate-800 focus:outline-none focus:ring-2 focus:ring-amber-500/20 focus:border-amber-500"
                          />
                        </div>
                      )}

                      {assignedToType === 'school' && (
                        <div>
                          <label className="block text-[10px] font-bold text-slate-500 uppercase tracking-wider mb-1">
                            Assign to School
                          </label>
                          <select
                            value={pinSchoolId}
                            onChange={(e) => setPinSchoolId(e.target.value)}
                            className="block w-full px-3 py-2 border border-slate-300 rounded-lg text-xs text-slate-800 focus:outline-none focus:ring-2 focus:ring-amber-500/20 focus:border-amber-500"
                          >
                            <option value="">-- Select School --</option>
                            {schools.map((sch) => (
                              <option key={sch.id} value={sch.id}>{sch.name}</option>
                            ))}
                          </select>
                        </div>
                      )}

                      <div className="grid grid-cols-2 gap-3">
                        <div>
                          <label className="block text-[10px] font-bold text-slate-500 uppercase tracking-wider mb-1">
                            Usage Limit
                          </label>
                          <input
                            type="number"
                            min="1"
                            value={pinUsageLimit}
                            onChange={(e) => setPinUsageLimit(Number(e.target.value) || 1)}
                            className="block w-full px-3 py-2 border border-slate-300 rounded-lg text-xs text-slate-800 focus:outline-none focus:ring-2 focus:ring-amber-500/20 focus:border-amber-500 font-semibold"
                          />
                        </div>

                        <div>
                          <label className="block text-[10px] font-bold text-slate-500 uppercase tracking-wider mb-1">
                            Expiry Date <span className="text-slate-400 font-normal">(Optional)</span>
                          </label>
                          <input
                            type="date"
                            value={pinExpiresAt}
                            onChange={(e) => setPinExpiresAt(e.target.value)}
                            className="block w-full px-3 py-2 border border-slate-300 rounded-lg text-xs text-slate-800 focus:outline-none focus:ring-2 focus:ring-amber-500/20 focus:border-amber-500 font-mono"
                          />
                        </div>
                      </div>

                      <div>
                        <label className="block text-[10px] font-bold text-slate-500 uppercase tracking-wider mb-1">
                          Status
                        </label>
                        <select
                          value={pinStatus}
                          onChange={(e: any) => setPinStatus(e.target.value)}
                          className="block w-full px-3 py-2 border border-slate-300 rounded-lg text-xs text-slate-800 focus:outline-none focus:ring-2 focus:ring-amber-500/20 focus:border-amber-500"
                        >
                          <option value="active">Active / Verified</option>
                          <option value="disabled">Disabled</option>
                          <option value="expired">Force Expired</option>
                        </select>
                      </div>

                      <div>
                        <label className="block text-[10px] font-bold text-slate-500 uppercase tracking-wider mb-1">
                          Internal Notes
                        </label>
                        <textarea
                          rows={2}
                          value={pinNotes}
                          onChange={(e) => setPinNotes(e.target.value)}
                          placeholder="e.g. Special candidate batch access pin"
                          className="block w-full px-3 py-2 border border-slate-300 rounded-lg text-xs text-slate-800 focus:outline-none focus:ring-2 focus:ring-amber-500/20 focus:border-amber-500"
                        />
                      </div>

                      <div className="pt-2 flex gap-2">
                        <button
                          type="submit"
                          disabled={isSavingPin}
                          className="flex-1 py-2.5 px-4 bg-amber-500 hover:bg-amber-600 disabled:opacity-60 disabled:cursor-not-allowed text-slate-950 font-black rounded-lg text-xs transition duration-150 text-center shadow cursor-pointer"
                        >
                          {isSavingPin ? 'Saving PIN...' : (editingPinId ? 'Update Config' : 'Authorize & Set PIN')}
                        </button>
                        {editingPinId && (
                          <button
                            type="button"
                            onClick={() => {
                              setEditingPinId(null);
                              setPinCode('');
                              setAssignedToType('general');
                              setAssignedToEmail('');
                              setPinSchoolId('');
                              setPinExpiresAt('');
                              setPinUsageLimit(1);
                              setPinNotes('');
                              setPinStatus('active');
                            }}
                            className="py-2.5 px-3 border border-slate-300 hover:bg-slate-50 rounded-lg text-xs font-bold text-slate-700 transition cursor-pointer bg-white"
                          >
                            Cancel
                          </button>
                        )}
                      </div>
                    </form>
                  </div>

                  {/* Table Right Column */}
                  <div className="bg-white border border-slate-200 rounded-2xl p-5 shadow-sm lg:col-span-2 flex flex-col min-h-[500px]">
                    <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 border-b border-slate-100 pb-3 mb-4">
                      <h3 className="text-sm font-black text-slate-800 uppercase tracking-wider">
                        📋 Database Access PIN Registry ({accessPins.length})
                      </h3>
                    </div>

                    <div className="overflow-x-auto flex-1">
                      <table className="w-full text-left text-xs text-slate-600">
                        <thead>
                          <tr className="bg-slate-50 text-[10px] font-black uppercase text-slate-500 tracking-wider border-b border-slate-200">
                            <th className="py-2.5 px-3">PIN Code</th>
                            <th className="py-2.5 px-3">Scope / Assigned To</th>
                            <th className="py-2.5 px-3">Uses / Limit</th>
                            <th className="py-2.5 px-3">Expiry Date</th>
                            <th className="py-2.5 px-3">Status</th>
                            <th className="py-2.5 px-3 text-right">Actions</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100 font-sans">
                          {accessPins.length === 0 ? (
                            <tr>
                              <td colSpan={6} className="py-8 text-center text-slate-400 font-medium font-sans">
                                No access PINs currently registered in database. Use the generation tool on the left to authorize.
                              </td>
                            </tr>
                          ) : (
                            accessPins.map((pin) => {
                              const isExpiredByTime = pin.expiresAt && new Date(pin.expiresAt).getTime() < Date.now();
                              const isOutOfUses = pin.usedCount >= pin.usageLimit;
                              const actualStatus = pin.status === 'active' 
                                ? (isExpiredByTime ? 'expired' : (isOutOfUses ? 'exhausted' : 'active'))
                                : pin.status;

                              return (
                                <tr key={pin.id} className="hover:bg-slate-50/50 transition">
                                  <td className="py-3 px-3 font-mono font-bold text-slate-900 flex items-center gap-2">
                                    <span className="bg-slate-100 px-2 py-1 rounded border border-slate-200 tracking-wider">
                                      {pin.pinCode || pin.id}
                                    </span>
                                    <button
                                      onClick={() => {
                                        navigator.clipboard.writeText(pin.pinCode || pin.id);
                                        alert('PIN copied to clipboard!');
                                      }}
                                      title="Copy PIN"
                                      className="text-amber-500 hover:text-amber-600 font-bold p-1 rounded hover:bg-slate-100 cursor-pointer text-[10px]"
                                    >
                                      📋
                                    </button>
                                  </td>
                                  <td className="py-3 px-3">
                                    <div className="font-bold text-slate-800 capitalize">{pin.assignedToType}</div>
                                    <div className="text-[10px] text-slate-400 font-mono mt-0.5 max-w-[150px] truncate" title={pin.assignedToEmail || pin.schoolId}>
                                      {pin.assignedToType === 'school' ? (schools.find(s => s.id === pin.schoolId)?.name || pin.schoolId) : (pin.assignedToEmail || 'All Candidates')}
                                    </div>
                                  </td>
                                  <td className="py-3 px-3 font-mono text-[11px] font-semibold text-slate-700">
                                    {pin.usedCount || 0} / {pin.usageLimit || 1}
                                  </td>
                                  <td className="py-3 px-3 font-mono text-[10px] text-slate-500">
                                    {pin.expiresAt ? new Date(pin.expiresAt).toLocaleDateString() : 'No Expiry'}
                                  </td>
                                  <td className="py-3 px-3">
                                    <span className={`inline-flex items-center px-2 py-0.5 rounded-full text-[9px] font-black tracking-wider uppercase border ${
                                      actualStatus === 'active' 
                                        ? 'bg-emerald-50 border-emerald-200 text-emerald-600'
                                        : actualStatus === 'disabled'
                                        ? 'bg-slate-100 border-slate-200 text-slate-500'
                                        : 'bg-rose-50 border-rose-200 text-rose-600'
                                    }`}>
                                      {actualStatus}
                                    </span>
                                  </td>
                                  <td className="py-3 px-3 text-right">
                                    <div className="flex items-center justify-end gap-1.5">
                                      <button
                                        onClick={() => handleTogglePinStatus(pin)}
                                        className={`px-1.5 py-1 text-[9px] font-black rounded border transition cursor-pointer ${
                                          pin.status === 'active' 
                                            ? 'bg-slate-100 hover:bg-slate-200 text-slate-700 border-slate-300'
                                            : 'bg-emerald-50 hover:bg-emerald-100 text-emerald-700 border-emerald-300'
                                        }`}
                                      >
                                        {pin.status === 'active' ? 'Disable' : 'Enable'}
                                      </button>
                                      <button
                                        onClick={() => handleEditPin(pin)}
                                        className="p-1 text-slate-500 hover:text-slate-800 hover:bg-slate-100 rounded border border-slate-200 bg-white transition cursor-pointer"
                                        title="Edit PIN Settings"
                                      >
                                        <Edit className="h-3 w-3" />
                                      </button>
                                      <button
                                        onClick={() => handleDeletePin(pin.id)}
                                        className="p-1 text-rose-500 hover:text-rose-700 hover:bg-rose-50 rounded border border-rose-200 bg-white transition cursor-pointer"
                                        title="Delete PIN"
                                      >
                                        <Trash2 className="h-3 w-3" />
                                      </button>
                                    </div>
                                  </td>
                                </tr>
                              );
                            })
                          )}
                        </tbody>
                      </table>
                    </div>
                  </div>
                </div>
              </div>
            )}

            {activeTab === 'candidatesAdmin' && isSuperAdminEmail(adminUser.email) && (
              <div className="space-y-6 animate-fadeIn text-slate-900" id="candidates-admin-viewport">
                <div>
                  <h1 className="text-2xl font-bold font-sans flex items-center gap-2 text-slate-800">
                    <UserCheck className="h-7 w-7 text-violet-500 animate-pulse" />
                    <span>Candidate Authorization Manager</span>
                  </h1>
                  <p className="text-neutral-500 text-sm font-sans mt-1">
                    Complete registry of all student profiles. Track registration details, verify statuses, and manage individual or bulk Access PIN configurations.
                  </p>
                </div>

                {/* Filters & Actions Header */}
                <div className="bg-white border border-slate-200 rounded-2xl p-4 shadow-sm space-y-3">
                  <div className="flex flex-col md:flex-row items-center justify-between gap-4">
                    {/* Search Input */}
                    <div className="relative w-full md:w-80">
                      <Search className="absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
                      <input
                        type="text"
                        placeholder="Search name, email, exam ID, reg number..."
                        value={candidateSearchTerm}
                        onChange={(e) => setCandidateSearchTerm(e.target.value)}
                        className="pl-9 pr-4 py-2 w-full border border-slate-300 rounded-lg text-xs text-slate-800 placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-amber-500/20 focus:border-amber-500"
                      />
                    </div>

                    {/* Filters dropdowns */}
                    <div className="flex flex-wrap items-center gap-2 w-full md:w-auto">
                      <div className="flex items-center gap-1.5 text-xs text-slate-500 font-bold">
                        <span>School:</span>
                        <select
                          value={candidateSchoolFilter}
                          onChange={(e) => setCandidateSchoolFilter(e.target.value)}
                          className="px-2 py-1.5 border border-slate-300 rounded-lg text-xs text-slate-800 focus:outline-none bg-white"
                        >
                          <option value="all">All Schools</option>
                          {schools.map(s => (
                            <option key={s.id} value={s.id}>{s.name}</option>
                          ))}
                        </select>
                      </div>

                      <div className="flex items-center gap-1.5 text-xs text-slate-500 font-bold">
                        <span>PIN Status:</span>
                        <select
                          value={candidatePinFilter}
                          onChange={(e: any) => setCandidatePinFilter(e.target.value)}
                          className="px-2 py-1.5 border border-slate-300 rounded-lg text-xs text-slate-800 focus:outline-none bg-white"
                        >
                          <option value="all">All States</option>
                          <option value="has_pin">Has Assigned PIN</option>
                          <option value="no_pin">No Assigned PIN</option>
                        </select>
                      </div>
                    </div>
                  </div>

                  {/* Bulk Actions Bar */}
                  {selectedCandidates.length > 0 && (
                    <div className="bg-slate-900 text-white rounded-xl p-3 flex flex-col sm:flex-row items-center justify-between gap-3 animate-slideDown">
                      <div className="flex items-center gap-2 text-xs font-bold text-slate-300">
                        <span className="bg-amber-500 text-slate-950 px-2 py-0.5 rounded text-[10px] font-black">
                          {selectedCandidates.length}
                        </span>
                        <span>Candidate(s) Selected</span>
                      </div>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            setBulkPinExpiresAt('');
                            setBulkPinUsageLimit(1);
                            setShowBulkAssignModal(true);
                          }}
                          className="px-3.5 py-1.5 bg-amber-500 hover:bg-amber-600 text-slate-950 text-xs font-black rounded-lg shadow transition cursor-pointer"
                        >
                          🔑 Bulk Assign Individual PINs
                        </button>
                        <button
                          type="button"
                          onClick={() => setSelectedCandidates([])}
                          className="px-3 py-1.5 border border-slate-700 hover:bg-slate-800 text-slate-400 text-xs font-bold rounded-lg transition cursor-pointer"
                        >
                          Clear Selection
                        </button>
                      </div>
                    </div>
                  )}
                </div>

                {/* Candidate Registry Table */}
                <div className="bg-white border border-slate-200 rounded-2xl p-5 shadow-sm min-h-[400px]">
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs text-slate-600">
                      <thead>
                        <tr className="bg-slate-50 text-[10px] font-black uppercase text-slate-500 tracking-wider border-b border-slate-200">
                          <th className="py-2.5 px-3 w-10">
                            <input
                              type="checkbox"
                              checked={students.length > 0 && selectedCandidates.length === students.length}
                              onChange={(e) => {
                                if (e.target.checked) {
                                  setSelectedCandidates(students.map(s => s.email));
                                } else {
                                  setSelectedCandidates([]);
                                }
                              }}
                              className="rounded border-slate-300 focus:ring-amber-500"
                            />
                          </th>
                          <th className="py-2.5 px-3">Candidate Details</th>
                          <th className="py-2.5 px-3">School & Department</th>
                          <th className="py-2.5 px-3">Exam / Reg No.</th>
                          <th className="py-2.5 px-3">Assigned PIN(s)</th>
                          <th className="py-2.5 px-3">Approval</th>
                          <th className="py-2.5 px-3 text-right">Actions</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 font-sans">
                        {(() => {
                          const filtered = students.filter(student => {
                            // Text search
                            const matchesSearch = 
                              student.name?.toLowerCase().includes(candidateSearchTerm.toLowerCase()) ||
                              student.email?.toLowerCase().includes(candidateSearchTerm.toLowerCase()) ||
                              student.regNumber?.toLowerCase().includes(candidateSearchTerm.toLowerCase());
                            
                            // School filter
                            const matchesSchool = candidateSchoolFilter === 'all' || student.schoolId === candidateSchoolFilter;

                            // PIN filter
                            const assignedPins = accessPins.filter(p => p.assignedToEmail?.toLowerCase() === student.email?.toLowerCase());
                            const matchesPin = candidatePinFilter === 'all' || 
                              (candidatePinFilter === 'has_pin' && assignedPins.length > 0) ||
                              (candidatePinFilter === 'no_pin' && assignedPins.length === 0);

                            return matchesSearch && matchesSchool && matchesPin;
                          });

                          if (filtered.length === 0) {
                            return (
                              <tr>
                                <td colSpan={7} className="py-8 text-center text-slate-400 font-medium font-sans">
                                  No candidates matching the selected search criteria or filters.
                                </td>
                              </tr>
                            );
                          }

                          return filtered.map((student) => {
                            const candidatePins = accessPins.filter(p => p.assignedToEmail?.toLowerCase() === student.email?.toLowerCase() && p.status === 'active');

                            return (
                              <tr key={student.uid} className="hover:bg-slate-50/50 transition">
                                <td className="py-3 px-3">
                                  <input
                                    type="checkbox"
                                    checked={selectedCandidates.includes(student.email)}
                                    onChange={(e) => {
                                      if (e.target.checked) {
                                        setSelectedCandidates([...selectedCandidates, student.email]);
                                      } else {
                                        setSelectedCandidates(selectedCandidates.filter(em => em !== student.email));
                                      }
                                    }}
                                    className="rounded border-slate-300 focus:ring-amber-500"
                                  />
                                </td>
                                <td className="py-3 px-3">
                                  <div className="flex items-center gap-3 text-left">
                                    <div className="h-8 w-8 rounded-full bg-indigo-50 border border-indigo-100 text-indigo-600 flex items-center justify-center font-bold font-sans text-xs">
                                      {student.name ? student.name.substring(0, 2).toUpperCase() : 'CD'}
                                    </div>
                                    <div>
                                      <div className="font-bold text-slate-800">{student.name || 'Candidate Profile'}</div>
                                      <div className="text-[10px] text-slate-400 font-mono mt-0.5">{student.email}</div>
                                    </div>
                                  </div>
                                </td>
                                <td className="py-3 px-3">
                                  <div className="font-semibold text-slate-700">{student.schoolName || student.schoolId || 'N/A'}</div>
                                  <div className="text-[10px] text-slate-400 font-mono mt-0.5">{student.department || 'All Departments'}</div>
                                </td>
                                <td className="py-3 px-3 font-mono font-bold text-slate-600 text-[11px]">
                                  {student.regNumber || 'No Register ID'}
                                </td>
                                <td className="py-3 px-3 font-mono">
                                  {candidatePins.length === 0 ? (
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setPinExpiresAt('');
                                        setPinUsageLimit(1);
                                        setQuickAssignCandidate(student);
                                      }}
                                      className="px-2 py-1 text-[9px] font-extrabold bg-slate-100 hover:bg-slate-200 text-slate-700 border border-slate-300 rounded-md transition cursor-pointer"
                                    >
                                      + Quick Assign PIN
                                    </button>
                                  ) : (
                                    <div className="flex flex-col gap-1 items-start">
                                      {candidatePins.map(pin => (
                                        <div key={pin.id} className="flex items-center gap-1.5 bg-amber-50 border border-amber-200 text-amber-700 px-1.5 py-0.5 rounded text-[10px] font-bold">
                                          <span>{pin.pinCode}</span>
                                          <button
                                            type="button"
                                            onClick={() => {
                                              navigator.clipboard.writeText(pin.pinCode);
                                              alert('PIN copied!');
                                            }}
                                            className="hover:text-amber-900 cursor-pointer"
                                            title="Copy PIN"
                                          >
                                            📋
                                          </button>
                                        </div>
                                      ))}
                                    </div>
                                  )}
                                </td>
                                <td className="py-3 px-3">
                                  <span className={`inline-flex items-center px-2 py-0.5 rounded-full text-[9px] font-black tracking-wider uppercase border ${
                                    student.approvalStatus === 'approved' 
                                      ? 'bg-emerald-50 border-emerald-200 text-emerald-600'
                                      : student.approvalStatus === 'declined'
                                      ? 'bg-rose-50 border-rose-200 text-rose-600'
                                      : 'bg-amber-50 border-amber-200 text-amber-600 animate-pulse'
                                  }`}>
                                    {student.approvalStatus || 'pending'}
                                  </span>
                                </td>
                                <td className="py-3 px-3 text-right">
                                  <div className="flex items-center justify-end gap-1.5">
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setInspectingCandidate(student);
                                      }}
                                      className="p-1 text-slate-500 hover:text-slate-800 hover:bg-slate-100 rounded border border-slate-200 bg-white cursor-pointer"
                                      title="Inspect Details"
                                    >
                                      <Eye className="h-3.5 w-3.5" />
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setEditingCandidate(student);
                                      }}
                                      className="p-1 text-slate-500 hover:text-slate-800 hover:bg-slate-100 rounded border border-slate-200 bg-white cursor-pointer"
                                      title="Edit Candidate"
                                    >
                                      <Edit className="h-3.5 w-3.5" />
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => handleDeleteStudent(student.uid)}
                                      className="p-1 text-rose-500 hover:text-rose-700 hover:bg-rose-50 rounded border border-rose-200 bg-white cursor-pointer"
                                      title="Delete Candidate"
                                    >
                                      <Trash2 className="h-3.5 w-3.5" />
                                    </button>
                                  </div>
                                </td>
                              </tr>
                            );
                          });
                        })()}
                      </tbody>
                    </table>
                  </div>
                </div>

                {/* Bulk Assign Modal */}
                {showBulkAssignModal && (
                  <div className="fixed inset-0 bg-slate-900/40 backdrop-blur-xs flex items-center justify-center p-4 z-50 animate-fadeIn text-left">
                    <div className="bg-white rounded-2xl max-w-md w-full overflow-hidden shadow-2xl border border-slate-150 animate-scaleIn">
                      <div className="p-4 border-b border-slate-100 bg-slate-50 flex justify-between items-center">
                        <span className="text-xs font-black text-indigo-950 uppercase tracking-wider">🔑 Bulk PIN Assignment</span>
                        <button
                          type="button"
                          onClick={() => setShowBulkAssignModal(false)}
                          className="p-1 rounded-md text-slate-400 hover:text-slate-600 hover:bg-slate-100 cursor-pointer text-sm font-bold w-6 h-6 flex items-center justify-center border border-slate-200 bg-white"
                        >
                          ✕
                        </button>
                      </div>

                      <div className="p-5 space-y-4 text-xs">
                        <p className="text-slate-500 leading-relaxed font-semibold">
                          This will generate a distinct, random, secure **Access PIN** for each of the <strong className="text-slate-900">{selectedCandidates.length}</strong> selected candidate(s) and bind it specifically to their email addresses.
                        </p>

                        <div className="grid grid-cols-2 gap-3">
                          <div>
                            <label className="block text-[10px] font-bold text-slate-500 uppercase tracking-wider mb-1">
                              Usage Limit
                            </label>
                            <input
                              type="number"
                              min="1"
                              value={bulkPinUsageLimit}
                              onChange={(e) => setBulkPinUsageLimit(Number(e.target.value) || 1)}
                              className="block w-full px-3 py-2 border border-slate-300 rounded-lg text-xs text-slate-800"
                            />
                          </div>

                          <div>
                            <label className="block text-[10px] font-bold text-slate-500 uppercase tracking-wider mb-1">
                              Expiry Date <span className="text-slate-400 font-normal">(Optional)</span>
                            </label>
                            <input
                              type="date"
                              value={bulkPinExpiresAt}
                              onChange={(e) => setBulkPinExpiresAt(e.target.value)}
                              className="block w-full px-3 py-2 border border-slate-300 rounded-lg text-xs text-slate-800 font-mono"
                            />
                          </div>
                        </div>
                      </div>

                      <div className="p-4 bg-slate-50 border-t border-slate-100 flex items-center justify-end gap-2">
                        <button
                          type="button"
                          onClick={() => setShowBulkAssignModal(false)}
                          className="px-4 py-2 border border-slate-200 hover:bg-slate-100 rounded-lg text-xs font-bold transition text-slate-700 bg-white cursor-pointer"
                        >
                          Cancel
                        </button>
                        <button
                          type="button"
                          onClick={handleBulkAssignPins}
                          className="px-4 py-2 bg-amber-500 hover:bg-amber-600 text-slate-950 rounded-lg text-xs font-black transition shadow-sm cursor-pointer"
                        >
                          Confirm & Authorize
                        </button>
                      </div>
                    </div>
                  </div>
                )}

                {/* Quick Assign Modal */}
                {quickAssignCandidate && (
                  <div className="fixed inset-0 bg-slate-900/40 backdrop-blur-xs flex items-center justify-center p-4 z-50 animate-fadeIn text-left">
                    <form onSubmit={handleQuickAssignPin} className="bg-white rounded-2xl max-w-md w-full overflow-hidden shadow-2xl border border-slate-150 animate-scaleIn">
                      <div className="p-4 border-b border-slate-100 bg-slate-50 flex justify-between items-center">
                        <span className="text-xs font-black text-indigo-950 uppercase tracking-wider">🔑 Quick PIN Assignment</span>
                        <button
                          type="button"
                          onClick={() => setQuickAssignCandidate(null)}
                          className="p-1 rounded-md text-slate-400 hover:text-slate-600 hover:bg-slate-100 cursor-pointer text-sm font-bold w-6 h-6 flex items-center justify-center border border-slate-200 bg-white"
                        >
                          ✕
                        </button>
                      </div>

                      <div className="p-5 space-y-4 text-xs">
                        <div>
                          <label className="block text-[10px] font-bold text-slate-400 uppercase tracking-wider mb-0.5">
                            Candidate Name
                          </label>
                          <p className="text-slate-800 font-bold text-xs">{quickAssignCandidate.name}</p>
                        </div>

                        <div>
                          <label className="block text-[10px] font-bold text-slate-400 uppercase tracking-wider mb-0.5">
                            Candidate Email
                          </label>
                          <p className="text-slate-800 font-bold font-mono text-[11px]">{quickAssignCandidate.email}</p>
                        </div>

                        <div className="grid grid-cols-2 gap-3">
                          <div>
                            <label className="block text-[10px] font-bold text-slate-500 uppercase tracking-wider mb-1">
                              Usage Limit
                            </label>
                            <input
                              type="number"
                              min="1"
                              value={pinUsageLimit}
                              onChange={(e) => setPinUsageLimit(Number(e.target.value) || 1)}
                              className="block w-full px-3 py-2 border border-slate-300 rounded-lg text-xs text-slate-800 focus:outline-none"
                            />
                          </div>

                          <div>
                            <label className="block text-[10px] font-bold text-slate-500 uppercase tracking-wider mb-1">
                              Expiry Date <span className="text-slate-400 font-normal">(Optional)</span>
                            </label>
                            <input
                              type="date"
                              value={pinExpiresAt}
                              onChange={(e) => setPinExpiresAt(e.target.value)}
                              className="block w-full px-3 py-2 border border-slate-300 rounded-lg text-xs text-slate-800 font-mono focus:outline-none"
                            />
                          </div>
                        </div>
                      </div>

                      <div className="p-4 bg-slate-50 border-t border-slate-100 flex items-center justify-end gap-2">
                        <button
                          type="button"
                          onClick={() => setQuickAssignCandidate(null)}
                          className="px-4 py-2 border border-slate-200 hover:bg-slate-100 rounded-lg text-xs font-bold transition text-slate-700 bg-white cursor-pointer"
                        >
                          Cancel
                        </button>
                        <button
                          type="submit"
                          className="px-4 py-2 bg-amber-500 hover:bg-amber-600 text-slate-950 rounded-lg text-xs font-black transition shadow-sm cursor-pointer"
                        >
                          Generate & Assign
                        </button>
                      </div>
                    </form>
                  </div>
                )}

                {/* Edit Candidate Profile Modal */}
                {editingCandidate && (
                  <div className="fixed inset-0 bg-slate-900/40 backdrop-blur-xs flex items-center justify-center p-4 z-50 animate-fadeIn text-left">
                    <form onSubmit={handleSaveCandidateEdit} className="bg-white rounded-2xl max-w-md w-full overflow-hidden shadow-2xl border border-slate-150 animate-scaleIn">
                      <div className="p-4 border-b border-slate-100 bg-slate-50 flex justify-between items-center">
                        <span className="text-xs font-black text-indigo-950 uppercase tracking-wider">✏️ Edit Candidate Profile</span>
                        <button
                          type="button"
                          onClick={() => setEditingCandidate(null)}
                          className="p-1 rounded-md text-slate-400 hover:text-slate-600 hover:bg-slate-100 cursor-pointer text-sm font-bold w-6 h-6 flex items-center justify-center border border-slate-200 bg-white"
                        >
                          ✕
                        </button>
                      </div>

                      <div className="p-5 space-y-4 text-xs">
                        <div>
                          <label className="block text-[10px] font-bold text-slate-500 uppercase tracking-wider mb-1">
                            Candidate Full Name
                          </label>
                          <input
                            type="text"
                            required
                            value={editingCandidate.name || ''}
                            onChange={(e) => setEditingCandidate({ ...editingCandidate, name: e.target.value })}
                            className="block w-full px-3 py-2 border border-slate-300 rounded-lg text-xs text-slate-800 focus:outline-none"
                          />
                        </div>

                        <div className="grid grid-cols-2 gap-3">
                          <div>
                            <label className="block text-[10px] font-bold text-slate-500 uppercase tracking-wider mb-1">
                              Registration Number
                            </label>
                            <input
                              type="text"
                              value={editingCandidate.regNumber || ''}
                              onChange={(e) => setEditingCandidate({ ...editingCandidate, regNumber: e.target.value })}
                              className="block w-full px-3 py-2 border border-slate-300 rounded-lg text-xs text-slate-800 focus:outline-none font-mono"
                            />
                          </div>

                          <div>
                            <label className="block text-[10px] font-bold text-slate-500 uppercase tracking-wider mb-1">
                              Department / Program
                            </label>
                            <input
                              type="text"
                              value={editingCandidate.department || ''}
                              onChange={(e) => setEditingCandidate({ ...editingCandidate, department: e.target.value })}
                              className="block w-full px-3 py-2 border border-slate-300 rounded-lg text-xs text-slate-800 focus:outline-none"
                            />
                          </div>
                        </div>

                        <div>
                          <label className="block text-[10px] font-bold text-slate-500 uppercase tracking-wider mb-1">
                            School Group
                          </label>
                          <select
                            value={editingCandidate.schoolId || ''}
                            onChange={(e) => {
                              const schId = e.target.value;
                              const schName = schools.find(s => s.id === schId)?.name || '';
                              setEditingCandidate({ ...editingCandidate, schoolId: schId, schoolName: schName });
                            }}
                            className="block w-full px-3 py-2 border border-slate-300 rounded-lg text-xs text-slate-800 focus:outline-none"
                          >
                            <option value="">No Assigned School</option>
                            {schools.map(s => (
                              <option key={s.id} value={s.id}>{s.name}</option>
                            ))}
                          </select>
                        </div>

                        <div>
                          <label className="block text-[10px] font-bold text-slate-500 uppercase tracking-wider mb-1">
                            Exam Eligibility Approval Status
                          </label>
                          <select
                            value={editingCandidate.approvalStatus || 'approved'}
                            onChange={(e) => setEditingCandidate({ ...editingCandidate, approvalStatus: e.target.value })}
                            className="block w-full px-3 py-2 border border-slate-300 rounded-lg text-xs text-slate-800 focus:outline-none"
                          >
                            <option value="approved">Approved / Authorized</option>
                            <option value="pending">Pending Review</option>
                            <option value="declined">Rejected / Suspended</option>
                          </select>
                        </div>
                      </div>

                      <div className="p-4 bg-slate-50 border-t border-slate-100 flex items-center justify-end gap-2">
                        <button
                          type="button"
                          onClick={() => setEditingCandidate(null)}
                          className="px-4 py-2 border border-slate-200 hover:bg-slate-100 rounded-lg text-xs font-bold transition text-slate-700 bg-white cursor-pointer"
                        >
                          Cancel
                        </button>
                        <button
                          type="submit"
                          className="px-4 py-2 bg-amber-500 hover:bg-amber-600 text-slate-950 rounded-lg text-xs font-black transition shadow-sm cursor-pointer"
                        >
                          Save Changes
                        </button>
                      </div>
                    </form>
                  </div>
                )}

                {/* Inspect Details Modal */}
                {inspectingCandidate && (
                  <div className="fixed inset-0 bg-slate-900/40 backdrop-blur-xs flex items-center justify-center p-4 z-50 animate-fadeIn text-left">
                    <div className="bg-white rounded-2xl max-w-lg w-full overflow-hidden shadow-2xl border border-slate-150 relative animate-scaleIn flex flex-col max-h-[90vh]">
                      <div className="p-4 border-b border-slate-100 bg-slate-50 flex justify-between items-center">
                        <span className="text-xs font-black text-indigo-950 uppercase tracking-wider">👤 Candidate File Dossier</span>
                        <button
                          type="button"
                          onClick={() => setInspectingCandidate(null)}
                          className="p-1 rounded-md text-slate-400 hover:text-slate-600 hover:bg-slate-100 cursor-pointer text-sm font-bold w-6 h-6 flex items-center justify-center border border-slate-200 bg-white"
                        >
                          ✕
                        </button>
                      </div>

                      <div className="p-6 overflow-y-auto space-y-6 flex-1 text-slate-700 text-xs text-left">
                        <div className="flex items-center gap-4 border-b border-slate-100 pb-5">
                          <div className="h-16 w-16 rounded-xl border border-slate-200 bg-slate-100 flex items-center justify-center font-bold text-lg text-slate-400 flex-shrink-0">
                            {inspectingCandidate.name ? inspectingCandidate.name.substring(0, 2).toUpperCase() : 'CD'}
                          </div>
                          <div className="space-y-1">
                            <h3 className="font-black text-slate-900 text-sm leading-tight">{inspectingCandidate.name || 'Candidate Profile'}</h3>
                            <p className="text-[10px] font-medium text-slate-400 font-mono">{inspectingCandidate.email}</p>
                            <p className="text-[10px] font-bold text-slate-500 tracking-wider bg-slate-100 px-2 py-0.5 rounded border border-slate-200 inline-block">
                              REGISTRATION NO: {inspectingCandidate.regNumber || 'N/A'}
                            </p>
                          </div>
                        </div>

                        <div className="grid grid-cols-2 gap-4">
                          <div className="space-y-0.5">
                            <span className="font-bold text-slate-400 text-[10px] uppercase tracking-wider block">School Location</span>
                            <p className="text-slate-800 font-bold text-xs">{inspectingCandidate.schoolName || inspectingCandidate.schoolId || 'N/A'}</p>
                          </div>

                          <div className="space-y-0.5">
                            <span className="font-bold text-slate-400 text-[10px] uppercase tracking-wider block">Department / Major</span>
                            <p className="text-slate-800 font-bold text-xs">{inspectingCandidate.department || 'N/A'}</p>
                          </div>

                          <div className="space-y-0.5">
                            <span className="font-bold text-slate-400 text-[10px] uppercase tracking-wider block">Approval Status</span>
                            <p className="text-slate-800 font-bold text-xs uppercase tracking-wider">{inspectingCandidate.approvalStatus || 'approved'}</p>
                          </div>

                          <div className="space-y-0.5">
                            <span className="font-bold text-slate-400 text-[10px] uppercase tracking-wider block">Candidate Role</span>
                            <p className="text-slate-800 font-bold text-xs capitalize">{inspectingCandidate.role || 'student'}</p>
                          </div>

                          <div className="space-y-0.5 col-span-2 border-t border-slate-100 pt-3">
                            <span className="font-bold text-slate-400 text-[10px] uppercase tracking-wider block mb-1">Active Assigned PINs</span>
                            {(() => {
                              const candPins = accessPins.filter(p => p.assignedToEmail?.toLowerCase() === inspectingCandidate.email?.toLowerCase());
                              if (candPins.length === 0) {
                                return <p className="text-slate-400 font-medium italic">No custom Access PINs assigned to this email address.</p>;
                              }
                              return (
                                <div className="space-y-1">
                                  {candPins.map(pin => (
                                    <div key={pin.id} className="flex justify-between items-center bg-slate-50 border border-slate-200 p-2 rounded">
                                      <span className="font-mono font-bold text-slate-800">{pin.pinCode}</span>
                                      <span className="text-slate-500 font-mono text-[10px]">Uses: {pin.usedCount}/{pin.usageLimit} ({pin.status})</span>
                                    </div>
                                  ))}
                                </div>
                              );
                            })()}
                          </div>
                        </div>
                      </div>

                      <div className="p-4 bg-slate-50 border-t border-slate-100 flex items-center justify-end">
                        <button
                          type="button"
                          onClick={() => setInspectingCandidate(null)}
                          className="px-4 py-2 bg-slate-900 hover:bg-slate-800 text-white rounded-lg text-xs font-bold transition shadow-sm cursor-pointer"
                        >
                          Done
                        </button>
                      </div>
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* 7. SUPER ADMINISTRATOR PRIVILEGED PORTAL */}
            {activeTab === 'superAdmin' && isSuperAdminEmail(adminUser.email) && (
              <div className="space-y-6 animate-fadeIn" id="super-admin-viewport">
                <div>
                  <h1 className="text-2xl font-bold text-neutral-900 font-sans flex items-center gap-2">
                    <ShieldCheck className="h-7 w-7 text-emerald-600 animate-pulse" />
                    <span>Super Administrator Hub</span>
                  </h1>
                  <p className="text-neutral-500 text-sm font-sans mt-1">
                    Exclusive control panel for <strong className="text-neutral-800">tonygists@gmail.com</strong>. View, edit, demote, or delete other administrators and assign workspace privileges.
                  </p>
                </div>

                {/* Status and Action Alert Feedback */}
                {superAdminMsg && (
                  <div className="bg-emerald-50 border border-emerald-200 text-emerald-800 p-4 rounded-xl text-xs font-bold font-sans animate-fade-in flex items-center gap-2 shadow-xs">
                    <CheckCircle className="h-4 w-4 text-emerald-600" />
                    <span>{superAdminMsg}</span>
                  </div>
                )}
                {superAdminError && (
                  <div className="bg-rose-50 border border-rose-200 text-rose-800 p-4 rounded-xl text-xs font-bold font-sans animate-fade-in flex items-center gap-2 shadow-xs">
                    <XCircle className="h-4 w-4 text-rose-600" />
                    <span>{superAdminError}</span>
                  </div>
                )}

                {/* Stat Cards */}
                <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
                  <div className="bg-white p-5 rounded-2xl border border-neutral-200 shadow-xs flex items-center justify-between">
                    <div>
                      <p className="text-neutral-400 text-xs font-medium uppercase font-sans tracking-wide">Total Subadmins</p>
                      <h3 className="text-2xl font-black text-neutral-900 mt-1 font-mono">{allAdmins.length}</h3>
                    </div>
                    <div className="p-3 bg-neutral-100 rounded-xl">
                      <Users className="h-6 w-6 text-slate-700" />
                    </div>
                  </div>

                  <div className="bg-white p-5 rounded-2xl border border-neutral-200 shadow-xs flex items-center justify-between">
                    <div>
                      <p className="text-neutral-400 text-xs font-medium uppercase font-sans tracking-wide">Super Admin Identity</p>
                      <h3 className="text-sm font-semibold text-neutral-950 mt-1 truncate">tonygists@gmail.com</h3>
                    </div>
                    <div className="p-3 bg-emerald-50 rounded-xl">
                      <ShieldCheck className="h-6 w-6 text-emerald-600" />
                    </div>
                  </div>

                  <div className="bg-white p-5 rounded-2xl border border-neutral-200 shadow-xs flex items-center justify-between">
                    <div>
                      <p className="text-neutral-400 text-xs font-medium uppercase font-sans tracking-wide">Workspace Security</p>
                      <h3 className="text-xs font-bold text-emerald-700 mt-1 flex items-center gap-1.5 bg-emerald-50 px-2.5 py-1 rounded-full border border-emerald-200">
                        <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-ping"></span>
                        <span>Multi-Tenant Encrypted</span>
                      </h3>
                    </div>
                    <div className="p-3 bg-neutral-100 rounded-xl">
                      <Database className="h-6 w-6 text-neutral-600" />
                    </div>
                  </div>
                </div>

                {/* New Registration Sign Up Approvals Desk Section */}
                {(() => {
                  const pendingReqs = [...students, ...allAdmins].filter(u => u.approvalStatus === 'pending');
                  const declinedReqs = [...students, ...allAdmins].filter(u => u.approvalStatus === 'declined');

                  return (
                    <div className="bg-white p-6 rounded-2xl border border-neutral-200 shadow-xs space-y-6" id="registration-approval-workspace">
                      <div>
                        <h2 className="text-sm font-extrabold text-neutral-900 font-sans flex items-center justify-between gap-2 border-b pb-2">
                          <span className="flex items-center gap-2">
                            <span className="p-1 px-2 bg-amber-100 text-amber-800 text-[10px] font-black rounded-md">NEW</span>
                            <span>📋 New Registration Sign Up Approvals Desk</span>
                          </span>
                          <span className="text-xs text-neutral-500 font-normal">
                            {pendingReqs.length} pending requests
                          </span>
                        </h2>
                        <p className="text-neutral-500 text-xs font-sans mt-1">
                          Approve or decline new accounts before candidates or secondary administrators can access the CBT system.
                        </p>
                      </div>

                      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                        {/* Pending Sign Ups */}
                        <div className="space-y-3">
                          <h3 className="text-xs font-bold text-neutral-800 uppercase tracking-wider flex items-center justify-between gap-1.5 bg-neutral-50 p-2 rounded-lg border">
                            <span className="flex items-center gap-1">
                              <span className="w-1.5 h-1.5 rounded-full bg-amber-500 animate-pulse"></span>
                              <span>Pending Signups ({pendingReqs.length})</span>
                            </span>
                          </h3>

                          <div className="space-y-2 max-h-72 overflow-y-auto divide-y divide-neutral-100 pr-1">
                            {pendingReqs.map((usr) => (
                              <div key={usr.uid} className="pt-2 flex items-start justify-between text-xs font-sans">
                                <div className="space-y-0.5">
                                  <div className="flex items-center gap-1.5">
                                    <span className="font-bold text-neutral-900">{usr.name}</span>
                                    <span className={`text-[9px] font-mono uppercase px-1.5 py-0.2 rounded-full font-bold ${usr.role === 'admin' ? 'bg-indigo-100 text-indigo-800 border' : 'bg-slate-100 text-slate-800 border'}`}>
                                      {usr.role}
                                    </span>
                                  </div>
                                  <p className="text-neutral-500 text-[11px] font-mono break-all">{usr.email}</p>
                                  {usr.department && (
                                    <p className="text-[10px] text-neutral-400">Dept: {usr.department}</p>
                                  )}
                                  <p className="text-[10px] text-neutral-400 font-mono italic">
                                    Joined: {usr.joinedAt ? new Date(usr.joinedAt).toLocaleString() : 'N/A'}
                                  </p>
                                </div>
                                <div className="flex items-center gap-1.5 shrink-0 ml-2">
                                  <button
                                    onClick={() => handleApproveUser(usr.uid)}
                                    className="text-[10px] font-black bg-emerald-600 hover:bg-emerald-700 text-white px-2.5 py-1.5 rounded-lg shadow-sm transition-all cursor-pointer"
                                  >
                                    Approve
                                  </button>
                                  <button
                                    onClick={() => handleDeclineUser(usr.uid)}
                                    className="text-[10px] font-black bg-neutral-100 hover:bg-rose-50 text-neutral-600 hover:text-rose-700 px-2.5 py-1.5 rounded-lg border border-neutral-200 hover:border-rose-200 transition-all cursor-pointer"
                                  >
                                    Decline
                                  </button>
                                </div>
                              </div>
                            ))}
                            {pendingReqs.length === 0 && (
                              <p className="text-neutral-400 text-xs text-center py-6 font-mono bg-neutral-50/50 rounded-xl border border-dashed">
                                No pending registration requests to process.
                              </p>
                            )}
                          </div>
                        </div>

                        {/* Declined Sign Ups */}
                        <div className="space-y-3">
                          <h3 className="text-xs font-bold text-neutral-800 uppercase tracking-wider flex items-center justify-between gap-1.5 bg-neutral-50 p-2 rounded-lg border">
                            <span className="flex items-center gap-1 text-rose-800">
                              <span className="w-1.5 h-1.5 rounded-full bg-rose-500"></span>
                              <span>Declined Applications ({declinedReqs.length})</span>
                            </span>
                          </h3>

                          <div className="space-y-2 max-h-72 overflow-y-auto divide-y divide-neutral-100 pr-1">
                            {declinedReqs.map((usr) => (
                              <div key={usr.uid} className="pt-2 flex items-start justify-between text-xs font-sans">
                                <div className="space-y-0.5">
                                  <div className="flex items-center gap-1.5">
                                    <span className="font-bold text-neutral-600 line-through">{usr.name}</span>
                                    <span className="bg-rose-50 text-rose-700 border border-rose-200 text-[9px] px-1 rounded">Declined</span>
                                  </div>
                                  <p className="text-neutral-400 text-[11px] font-mono break-all">{usr.email}</p>
                                </div>
                                <button
                                  onClick={() => handleApproveUser(usr.uid)}
                                  className="text-[9px] font-bold border border-emerald-200 hover:border-emerald-300 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 px-2 py-1 rounded transition cursor-pointer"
                                  title="Approve / Restore access"
                                >
                                  Activate
                                </button>
                              </div>
                            ))}
                            {declinedReqs.length === 0 && (
                              <p className="text-neutral-400 text-xs text-center py-6 font-mono bg-neutral-50/50 rounded-xl border border-dashed">
                                No recently declined registration requests.
                              </p>
                            )}
                          </div>
                        </div>
                      </div>
                    </div>
                  );
                })()}

                <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
                  {/* Left Column: List administrators */}
                  <div className="bg-white p-6 rounded-2xl border border-neutral-200 shadow-xs space-y-4 lg:col-span-2">
                    <div className="flex items-center justify-between">
                      <h2 className="text-sm font-bold text-neutral-900 font-sans flex items-center gap-2">
                        <span>🛡️ Current Administrators List</span>
                      </h2>
                      <button
                        onClick={() => {
                          setEditingAdminId(null);
                          setShowAddAdmin(!showAddAdmin);
                        }}
                        className="bg-neutral-900 border border-neutral-950 hover:bg-neutral-800 text-white font-bold text-xs py-1.5 px-3 rounded-lg shadow-sm font-sans flex items-center gap-1 cursor-pointer transition"
                      >
                        <Plus className="h-3 w-3" />
                        <span>Create Admin</span>
                      </button>
                    </div>

                    <div className="overflow-x-auto rounded-xl border border-neutral-200">
                      <table className="w-full text-left border-collapse text-xs">
                        <thead>
                          <tr className="bg-neutral-50 text-neutral-500 font-bold border-b border-neutral-200">
                            <th className="p-3">Name</th>
                            <th className="p-3">Email Address</th>
                            <th className="p-3">Joined Date</th>
                            <th className="p-3 text-right">Actions</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-neutral-100 font-sans">
                          {allAdmins.map((ad) => {
                            const isSelf = isSuperAdminEmail(ad.email);
                            return (
                              <tr key={ad.uid} className="hover:bg-neutral-50/50">
                                <td className="p-3 font-semibold text-neutral-900 flex flex-col">
                                  <div className="flex items-center gap-1.5">
                                    <span>{ad.name}</span>
                                    {isSelf && (
                                      <span className="bg-amber-100 text-amber-800 text-[9px] font-black tracking-wide uppercase px-2 py-0.5 rounded-full border border-amber-200">
                                        Owner
                                      </span>
                                    )}
                                  </div>
                                  {ad.schoolName && (
                                    <span className="text-[10px] font-semibold text-indigo-700 bg-indigo-50 border border-indigo-200 rounded px-1.5 py-0.5 mt-1 self-start font-sans">
                                      School: {ad.schoolName}
                                    </span>
                                  )}
                                </td>
                                <td className="p-3 text-neutral-500 font-mono italic">{ad.email}</td>
                                <td className="p-3 text-neutral-400 font-mono">{ad.joinedAt ? studsFormattedDate(ad.joinedAt) : 'N/A'}</td>
                                <td className="p-3 text-right space-x-1.5">
                                  {isSelf ? (
                                    <span className="text-[10px] text-slate-400 italic font-medium font-sans">Permanent</span>
                                  ) : (
                                    <span className="space-x-1.5">
                                      <button
                                        onClick={() => {
                                          setEditingAdminId(ad.uid);
                                          setEditAdminName(ad.name);
                                          setEditAdminEmail(ad.email || '');
                                          setEditAdminSchoolId(ad.schoolId || '');
                                          setShowAddAdmin(false);
                                        }}
                                        className="text-neutral-600 hover:text-neutral-900 inline-block align-middle transition-colors cursor-pointer"
                                        title="Edit Admin Details"
                                      >
                                        <Edit className="h-4 w-4" />
                                      </button>
                                      <button
                                        onClick={() => handleDemoteAdmin(ad.uid, ad.email)}
                                        className="text-amber-700 hover:text-amber-800 text-[10px] font-bold border border-amber-200 bg-amber-50 hover:bg-amber-100 px-2 py-0.5 rounded transition-colors inline-block align-middle cursor-pointer"
                                        title="Demote back to standard student user"
                                      >
                                        Demote
                                      </button>
                                      <button
                                        onClick={() => handleDeleteAdmin(ad.uid, ad.email)}
                                        className="text-rose-500 hover:text-rose-700 inline-block align-middle transition-colors cursor-pointer"
                                        title="Delete Admin Record"
                                      >
                                        <Trash2 className="h-4.5 w-4.5" />
                                      </button>
                                    </span>
                                  )}
                                </td>
                              </tr>
                            );
                          })}
                          {allAdmins.length === 0 && (
                            <tr>
                              <td colSpan={4} className="p-6 text-center text-neutral-400">
                                No administrators registered in database.
                              </td>
                            </tr>
                          )}
                        </tbody>
                      </table>
                    </div>
                  </div>

                  {/* Right Column: Promotion Engine & Insertion Forms */}
                  <div className="space-y-6">
                    {/* Add Admin Form */}
                    {showAddAdmin && (
                      <div className="bg-white p-6 rounded-2xl border border-neutral-200 shadow-xs space-y-4 animate-fade-in">
                        <h3 className="text-xs font-black text-slate-800 uppercase tracking-widest flex items-center gap-1.5 border-b pb-2">
                          <UserPlus className="h-4 w-4 text-neutral-700" />
                          <span>Insert Admin Record</span>
                        </h3>
                        <form onSubmit={handleCreateAdmin} className="space-y-3">
                          <div className="space-y-1">
                            <label className="text-[10px] text-neutral-500 uppercase tracking-wider font-extrabold flex">Name</label>
                            <input
                              type="text"
                              value={newAdminName}
                              onChange={(e) => setNewAdminName(e.target.value)}
                              placeholder="Full Name"
                              className="w-full text-xs p-2.5 rounded-lg border border-neutral-200 outline-none focus:border-slate-400 transition"
                            />
                          </div>

                          <div className="space-y-1">
                            <label className="text-[10px] text-neutral-500 uppercase tracking-wider font-extrabold flex">Email</label>
                            <input
                              type="email"
                              value={newAdminEmail}
                              onChange={(e) => setNewAdminEmail(e.target.value)}
                              placeholder="admin@tonygists.com"
                              className="w-full text-xs p-2.5 rounded-lg border border-neutral-200 outline-none focus:border-slate-400 transition"
                            />
                          </div>

                          <div className="space-y-1">
                            <label className="text-[10px] text-neutral-500 uppercase tracking-wider font-extrabold flex">Password</label>
                            <input
                              type="password"
                              value={newAdminPassword}
                              onChange={(e) => setNewAdminPassword(e.target.value)}
                              placeholder="Secure Password"
                              className="w-full text-xs p-2.5 rounded-lg border border-neutral-200 outline-none focus:border-slate-400 transition"
                            />
                          </div>

                          <div className="space-y-1 font-sans">
                            <label className="text-[10px] text-neutral-500 uppercase tracking-wider font-extrabold flex">Assigned School Classification</label>
                            <select
                              value={newAdminSchoolId}
                              onChange={(e) => setNewAdminSchoolId(e.target.value)}
                              className="w-full text-xs p-2.5 rounded-lg border border-neutral-200 bg-white outline-none focus:border-slate-400 transition"
                            >
                              <option value="">No Specific School (Super admin level views all)</option>
                              {schools.map(sch => (
                                <option key={sch.id} value={sch.id}>{sch.name}</option>
                              ))}
                            </select>
                          </div>

                          <div className="pt-2 flex justify-end gap-2 text-xs">
                            <button
                              type="button"
                              onClick={() => setShowAddAdmin(false)}
                              className="px-3 py-1.5 bg-neutral-100 hover:bg-neutral-200 rounded-lg text-neutral-600 font-bold cursor-pointer"
                            >
                              Cancel
                            </button>
                            <button
                              type="submit"
                              className="px-3 py-1.5 bg-neutral-900 border border-neutral-950 text-white rounded-lg font-bold shadow hover:bg-neutral-800 cursor-pointer"
                            >
                              Save Record
                            </button>
                          </div>
                        </form>
                      </div>
                    )}

                    {/* Edit Admin Form */}
                    {editingAdminId && (
                      <div className="bg-white p-6 rounded-2xl border border-neutral-200 shadow-xs space-y-4 animate-fade-in">
                        <h3 className="text-xs font-black text-amber-700 uppercase tracking-widest flex items-center gap-1.5 border-b pb-2">
                          <Edit className="h-3.5 w-3.5" />
                          <span>Edit Admin Details</span>
                        </h3>
                        <form onSubmit={handleUpdateAdmin} className="space-y-3">
                          <p className="text-[10px] text-neutral-400 font-mono">Editing Record ID: {editingAdminId}</p>
                          <div className="space-y-1">
                            <label className="text-[10px] text-neutral-500 uppercase tracking-wider font-extrabold flex">Name</label>
                            <input
                              type="text"
                              value={editAdminName}
                              onChange={(e) => setEditAdminName(e.target.value)}
                              placeholder="Full Name"
                              className="w-full text-xs p-2.5 rounded-lg border border-neutral-200 outline-none focus:border-slate-400 transition"
                            />
                          </div>

                          <div className="space-y-1">
                            <label className="text-[10px] text-neutral-500 uppercase tracking-wider font-extrabold flex">Email Address</label>
                            <input
                              type="email"
                              value={editAdminEmail}
                              onChange={(e) => setEditAdminEmail(e.target.value)}
                              placeholder="email@address.com"
                              className="w-full text-xs p-2.5 rounded-lg border border-neutral-200 outline-none focus:border-slate-400 transition"
                            />
                          </div>

                          <div className="space-y-1 font-sans">
                            <label className="text-[10px] text-neutral-500 uppercase tracking-wider font-extrabold flex">Assigned School Classification</label>
                            <select
                              value={editAdminSchoolId}
                              onChange={(e) => setEditAdminSchoolId(e.target.value)}
                              className="w-full text-xs p-2.5 rounded-lg border border-neutral-200 bg-white outline-none focus:border-slate-400 transition"
                            >
                              <option value="">No Specific School (Super admin level views all)</option>
                              {schools.map(sch => (
                                <option key={sch.id} value={sch.id}>{sch.name}</option>
                              ))}
                            </select>
                          </div>

                          <div className="pt-2 flex justify-end gap-2 text-xs">
                            <button
                              type="button"
                              onClick={() => setEditingAdminId(null)}
                              className="px-3 py-1.5 bg-neutral-100 hover:bg-neutral-200 rounded-lg text-neutral-600 font-bold cursor-pointer"
                            >
                              Cancel
                            </button>
                            <button
                              type="submit"
                              className="px-3 py-1.5 bg-amber-600 border border-amber-700 text-white rounded-lg font-bold shadow hover:bg-amber-700 cursor-pointer"
                            >
                              Update Details
                            </button>
                          </div>
                        </form>
                      </div>
                    )}

                    {/* Promote Student Container */}
                    <div className="bg-white p-6 rounded-2xl border border-neutral-200 shadow-xs space-y-4">
                      <h3 className="text-xs font-black text-slate-800 uppercase tracking-wider flex items-center gap-1.5 border-b pb-2">
                        <CheckCircle className="h-4 w-4 text-emerald-500 animate-pulse" />
                        <span>Elevate Existing Student to Admin</span>
                      </h3>
                      <p className="text-neutral-400 text-[11px] leading-normal font-sans">
                        Select any registered student in our roster list below to instantly promote them to an Administrator.
                      </p>
                      
                      <div className="space-y-2 max-h-60 overflow-y-auto border border-neutral-150 rounded-lg p-2 divide-y divide-neutral-100">
                        {visibleStudents.map((st) => (
                          <div key={st.uid} className="flex items-center justify-between py-2 text-xs font-sans">
                            <div>
                              <p className="font-bold text-neutral-900">{st.name}</p>
                              <p className="text-[10px] text-neutral-400 font-mono select-all">{st.email}</p>
                            </div>
                            <button
                              onClick={() => handlePromoteStudent(st.uid)}
                              className="text-[10px] font-bold border border-emerald-200 hover:border-emerald-300 bg-emerald-50 hover:bg-emerald-100 px-2.5 py-1 text-emerald-800 rounded-lg transition cursor-pointer"
                            >
                              Promote
                            </button>
                          </div>
                        ))}
                        {visibleStudents.length === 0 && (
                          <p className="text-neutral-400 text-xs text-center py-4 font-sans">No students registered currently.</p>
                        )}
                      </div>
                    </div>

                    {/* 🔒 Live Gmail SMTP Gatekeeper Diagnostics & Delivery Pipeline */}
                    <div className="bg-white p-6 rounded-2xl border border-neutral-200 shadow-xs space-y-4">
                      <div className="flex flex-wrap items-center justify-between gap-2 border-b pb-2.5">
                        <h3 className="text-xs font-black text-slate-800 uppercase tracking-wider flex items-center gap-1.5">
                          <Mail className="h-4 w-4 text-indigo-600" />
                          <span>🔒 SMTP Gatekeeper Diagnostics</span>
                        </h3>
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => setShowSmtpConfigEditor(v => !v)}
                            className="text-[10px] font-bold px-2.5 py-1 rounded-lg border border-indigo-200 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 cursor-pointer flex items-center gap-1"
                          >
                            <Settings className="h-3 w-3" />
                            <span>{showSmtpConfigEditor ? 'Hide Settings' : 'Configure SMTP'}</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => { fetchSmtpStatus(true); fetchEmailLogs(); }}
                            disabled={smtpLoading}
                            className="text-[10px] font-bold px-2.5 py-1 rounded-lg border border-neutral-200 hover:bg-neutral-50 text-neutral-700 cursor-pointer disabled:opacity-50"
                          >
                            {smtpLoading ? 'Scanning...' : 'Refresh'}
                          </button>
                        </div>
                      </div>
                      <p className="text-neutral-500 text-[11px] leading-relaxed font-sans">
                        Live STARTTLS handshake verification, Gmail sender diagnostics, test dispatch, and persistent delivery logs.
                      </p>

                      {showSmtpConfigEditor && (
                        <form onSubmit={handleSaveSmtpConfig} className="p-3.5 bg-slate-50 border border-slate-200 rounded-xl space-y-2.5 text-xs">
                          <div className="flex items-center justify-between">
                            <span className="text-[11px] font-extrabold text-slate-800 uppercase tracking-wide flex items-center gap-1.5">
                              <Key className="h-3.5 w-3.5 text-emerald-600" />
                              Configure Gmail SMTP Credentials
                            </span>
                            <button type="button" onClick={() => setShowSmtpConfigEditor(false)} className="text-slate-400 hover:text-slate-600 cursor-pointer">
                              <X className="h-3.5 w-3.5" />
                            </button>
                          </div>
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                            <div>
                              <label className="block text-[10px] font-bold text-slate-600 mb-0.5">SMTP Host</label>
                              <input
                                type="text"
                                value={smtpCfgHost}
                                onChange={(e) => setSmtpCfgHost(e.target.value)}
                                placeholder="smtp.gmail.com"
                                className="w-full px-2.5 py-1.5 text-[11px] font-mono bg-white border border-slate-200 rounded-lg"
                              />
                            </div>
                            <div>
                              <label className="block text-[10px] font-bold text-slate-600 mb-0.5">SMTP Port</label>
                              <input
                                type="text"
                                value={smtpCfgPort}
                                onChange={(e) => setSmtpCfgPort(e.target.value)}
                                placeholder="587"
                                className="w-full px-2.5 py-1.5 text-[11px] font-mono bg-white border border-slate-200 rounded-lg"
                              />
                            </div>
                            <div>
                              <label className="block text-[10px] font-bold text-slate-600 mb-0.5">Sender Gmail Address (SMTP_USER)</label>
                              <input
                                type="email"
                                required
                                value={smtpCfgUser}
                                onChange={(e) => setSmtpCfgUser(e.target.value)}
                                placeholder="tonygists2@gmail.com"
                                className="w-full px-2.5 py-1.5 text-[11px] font-mono bg-white border border-slate-200 rounded-lg"
                              />
                            </div>
                            <div>
                              <label className="block text-[10px] font-bold text-slate-600 mb-0.5">Google App Password (leave blank to keep)</label>
                              <div className="relative">
                                <input
                                  type={showSmtpCfgPass ? 'text' : 'password'}
                                  value={smtpCfgPass}
                                  onChange={(e) => setSmtpCfgPass(e.target.value)}
                                  placeholder={smtpStatus?.hasPass ? '•••••••••••• (Installed)' : '16-char Google App Password'}
                                  className="w-full pr-8 px-2.5 py-1.5 text-[11px] font-mono bg-white border border-slate-200 rounded-lg"
                                />
                                <button
                                  type="button"
                                  onClick={() => setShowSmtpCfgPass(v => !v)}
                                  className="absolute right-2 top-1.5 text-slate-400 hover:text-slate-600 cursor-pointer"
                                >
                                  {showSmtpCfgPass ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                                </button>
                              </div>
                            </div>
                            <div className="sm:col-span-2">
                              <label className="block text-[10px] font-bold text-slate-600 mb-0.5">Sender Display Name & Address (SMTP_FROM)</label>
                              <input
                                type="text"
                                value={smtpCfgFrom}
                                onChange={(e) => setSmtpCfgFrom(e.target.value)}
                                placeholder="Tony Gists SmartTest Hub <tonygists2@gmail.com>"
                                className="w-full px-2.5 py-1.5 text-[11px] font-mono bg-white border border-slate-200 rounded-lg"
                              />
                            </div>
                          </div>
                          {smtpCfgSaveMsg && (
                            <p className={`text-[11px] font-semibold ${smtpCfgSaveMsg.type === 'success' ? 'text-emerald-700' : 'text-rose-600'}`}>
                              {smtpCfgSaveMsg.text}
                            </p>
                          )}
                          <button
                            type="submit"
                            disabled={savingSmtpCfg}
                            className="w-full py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-[11px] cursor-pointer disabled:opacity-50"
                          >
                            {savingSmtpCfg ? 'Saving & Verifying...' : 'Save & Verify Live SMTP Connection'}
                          </button>
                        </form>
                      )}

                      <div className="space-y-2.5 bg-neutral-50 border border-neutral-200 rounded-xl p-3.5 text-xs font-sans">
                        {smtpLoading ? (
                          <div className="py-2.5 text-center text-neutral-400 text-[11px] font-mono animate-pulse">Running live SMTP STARTTLS verification...</div>
                        ) : smtpStatus ? (
                          <div className="space-y-2.5">
                            <div className="flex items-center justify-between border-b border-neutral-200 pb-2 text-[11px]">
                              <span className="text-neutral-500 font-semibold">Connection Status:</span>
                              <span className={`font-black px-2.5 py-0.5 rounded text-[10px] tracking-wide ${
                                smtpStatus.statusCode === 'CONNECTED' || smtpStatus.configured
                                  ? 'bg-emerald-100 text-emerald-800 border border-emerald-200'
                                  : smtpStatus.statusCode === 'SENDER_NOT_CONFIGURED'
                                  ? 'bg-amber-100 text-amber-900 border border-amber-200'
                                  : 'bg-rose-100 text-rose-800 border border-rose-200'
                              }`}>
                                {smtpStatus.statusCode
                                  ? String(smtpStatus.statusCode).replace(/_/g, ' ')
                                  : (smtpStatus.configured ? 'CONNECTED' : 'CONNECTION FAILED')}
                              </span>
                            </div>
                            <div className="space-y-1.5">
                              <div className="grid grid-cols-5 gap-1.5 text-[11px]">
                                <span className="col-span-2 text-neutral-500">SMTP Host:</span>
                                <span className="col-span-3 font-mono text-neutral-800 font-semibold truncate select-all">{smtpStatus.host || 'smtp.gmail.com'}</span>
                              </div>
                              <div className="grid grid-cols-5 gap-1.5 text-[11px]">
                                <span className="col-span-2 text-neutral-500">SMTP Port:</span>
                                <span className="col-span-3 font-mono text-neutral-800 font-semibold">{smtpStatus.port || '587'}</span>
                              </div>
                              <div className="grid grid-cols-5 gap-1.5 text-[11px]">
                                <span className="col-span-2 text-neutral-500">Encryption Method:</span>
                                <span className="col-span-3 font-mono text-neutral-800 font-semibold">{smtpStatus.encryptionMethod || 'STARTTLS (Port 587)'}</span>
                              </div>
                              <div className="grid grid-cols-5 gap-1.5 text-[11px]">
                                <span className="col-span-2 text-neutral-500">Sender Email:</span>
                                <span className={`col-span-3 font-mono font-semibold truncate select-all ${smtpStatus.user ? 'text-neutral-800' : 'text-rose-600'}`} title={smtpStatus.user || 'Missing'}>
                                  {smtpStatus.user ? smtpStatus.user : 'Missing — Click "Configure SMTP"'}
                                </span>
                              </div>
                              <div className="grid grid-cols-5 gap-1.5 text-[11px]">
                                <span className="col-span-2 text-neutral-500">Auth Status:</span>
                                <span className={`col-span-3 font-semibold ${smtpStatus.configured ? 'text-emerald-700' : 'text-rose-700'}`}>
                                  {smtpStatus.authStatus || (smtpStatus.configured ? 'Authenticated' : 'Not Authenticated')}
                                </span>
                              </div>
                              <div className="grid grid-cols-5 gap-1.5 text-[11px]">
                                <span className="col-span-2 text-neutral-500">Auth Secret:</span>
                                <span className="col-span-3 font-mono font-bold text-neutral-600">{smtpStatus.hasPass ? '•••••••••••• (Installed)' : 'Missing (Password required)'}</span>
                              </div>
                              <div className="grid grid-cols-5 gap-1.5 text-[11px]">
                                <span className="col-span-2 text-neutral-500">Last Successful Test:</span>
                                <span className="col-span-3 text-neutral-700 text-[10px]">
                                  {smtpStatus.lastSuccessfulTest?.timestamp
                                    ? `${new Date(smtpStatus.lastSuccessfulTest.timestamp).toLocaleString()} (${smtpStatus.lastSuccessfulTest.recipient || 'Verified'})`
                                    : 'None recorded yet'}
                                </span>
                              </div>
                              <div className="grid grid-cols-5 gap-1.5 text-[11px]">
                                <span className="col-span-2 text-neutral-500">Last Failed Attempt:</span>
                                <span className="col-span-3 text-rose-700 text-[10px] truncate" title={smtpStatus.lastFailedAttempt?.error || ''}>
                                  {smtpStatus.lastFailedAttempt?.timestamp
                                    ? `${new Date(smtpStatus.lastFailedAttempt.timestamp).toLocaleString()} — ${smtpStatus.lastFailedAttempt.error}`
                                    : 'None'}
                                </span>
                              </div>
                            </div>

                            {smtpStatus.error && (
                              <div className="p-2.5 bg-rose-50 border border-rose-200 rounded-lg text-[10px] text-rose-800 font-medium space-y-1.5">
                                <p>{smtpStatus.error}</p>
                                {!smtpStatus.configured && (
                                  <button
                                    type="button"
                                    onClick={() => setShowSmtpConfigEditor(true)}
                                    className="inline-flex items-center gap-1 px-2 py-1 rounded bg-rose-700 hover:bg-rose-800 text-white font-bold text-[10px] cursor-pointer"
                                  >
                                    <Settings className="h-3 w-3" />
                                    <span>{smtpStatus.hasPass && !smtpStatus.user ? 'Add Sender Gmail (SMTP_USER)' : 'Configure SMTP'}</span>
                                  </button>
                                )}
                              </div>
                            )}

                            {/* Delivery Queue Counters */}
                            <div className="grid grid-cols-3 gap-2 pt-2 border-t border-neutral-200 text-center">
                              <div className="bg-white border border-neutral-200 rounded-lg py-1.5 px-2">
                                <div className="text-[9px] font-bold uppercase text-neutral-400">Delivered</div>
                                <div className="text-sm font-black text-emerald-600">{emailLogsStats.delivered ?? smtpStatus.stats?.delivered ?? 0}</div>
                              </div>
                              <div className="bg-white border border-neutral-200 rounded-lg py-1.5 px-2">
                                <div className="text-[9px] font-bold uppercase text-neutral-400">Queue</div>
                                <div className="text-sm font-black text-amber-600">{emailLogsStats.pending ?? smtpStatus.stats?.pending ?? 0}</div>
                              </div>
                              <div className="bg-white border border-neutral-200 rounded-lg py-1.5 px-2">
                                <div className="text-[9px] font-bold uppercase text-neutral-400">Failed</div>
                                <div className="text-sm font-black text-rose-600">{emailLogsStats.failed ?? smtpStatus.stats?.failed ?? 0}</div>
                              </div>
                            </div>
                          </div>
                        ) : (
                          <div className="py-2 text-center text-rose-500 text-[11px] font-bold">Failed to retrieve SMTP configuration diagnostics.</div>
                        )}
                      </div>

                      <div className="space-y-2">
                        <label className="text-[10px] text-neutral-500 uppercase tracking-widest font-extrabold flex">Test Email Delivery Pipeline</label>
                        <div className="flex gap-2">
                          <input
                            type="email"
                            value={testEmailInput}
                            onChange={(e) => setTestEmailInput(e.target.value)}
                            placeholder="recipient@example.com"
                            className="flex-1 text-xs px-2.5 py-1.5 bg-white border border-neutral-200 rounded-lg outline-none focus:ring-1 focus:ring-slate-300 transition animate-none pointer-events-auto"
                          />
                          <button
                            type="button"
                            disabled={sendingTestEmail || !testEmailInput}
                            onClick={handleTriggerSMTPTest}
                            className="bg-neutral-900 border border-neutral-950 hover:bg-neutral-800 text-white font-extrabold text-[11px] px-3 py-1.5 rounded-lg shadow-sm font-sans flex items-center gap-1 cursor-pointer transition-all disabled:opacity-40"
                          >
                            {sendingTestEmail ? 'Testing...' : 'Dispatch'}
                          </button>
                        </div>
                        {testEmailResult && (
                          <div className={`p-3 rounded-lg text-[11px] leading-relaxed border ${
                            testEmailResult.status === 'success'
                              ? 'bg-emerald-50 text-emerald-900 border-emerald-200'
                              : testEmailResult.statusCode === 'SENDER_NOT_CONFIGURED'
                              ? 'bg-amber-50 text-amber-950 border-amber-200 font-sans'
                              : 'bg-rose-50 text-rose-900 border-rose-200 font-mono'
                          }`}>
                            <p className="font-extrabold flex items-center gap-1">
                              {testEmailResult.status === 'success'
                                ? '✅ DELIVERY SUCCESSFUL'
                                : `❌ ${testEmailResult.statusLabel || 'DELIVERY FAILED'}`}
                            </p>
                            <p className="mt-1 whitespace-pre-wrap leading-relaxed text-[10px]">
                              {testEmailResult.status === 'success'
                                ? testEmailResult.message
                                : (testEmailResult.error || testEmailResult.message || 'SMTP delivery failed.')}
                            </p>
                            {testEmailResult.status !== 'success' && (
                              <div className="mt-2 p-2.5 bg-white/80 rounded border border-current/20 text-[10px] leading-normal font-sans space-y-1.5">
                                <strong className="block">💡 Gmail SMTP Checklist:</strong>
                                {smtpStatus?.hasPass && !smtpStatus?.user ? (
                                  <p>
                                    Your <strong>SMTP_PASS</strong> is already installed in Cloudflare, but <strong>SMTP_USER</strong> (your Gmail sender address) is not set yet. Add <code className="px-1 bg-slate-100 rounded font-mono">SMTP_USER</code> in Cloudflare Pages/Worker Variables, or set it immediately below:
                                  </p>
                                ) : (
                                  <p>
                                    Enter your verified Gmail address (<strong>SMTP_USER</strong>) and 16-character <strong>Google App Password</strong> (with 2-Step Verification active) in Cloudflare Variables or via Configure SMTP.
                                  </p>
                                )}
                                <button
                                  type="button"
                                  onClick={() => setShowSmtpConfigEditor(true)}
                                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-[10px] cursor-pointer"
                                >
                                  <Settings className="h-3 w-3" />
                                  <span>{smtpStatus?.hasPass && !smtpStatus?.user ? 'Enter Sender Gmail (SMTP_USER) Now' : 'Open Configure SMTP'}</span>
                                </button>
                              </div>
                            )}
                          </div>
                        )}
                      </div>

                      {/* Persistent Email Delivery Logs & Retry Desk */}
                      <div className="pt-3 border-t border-neutral-200 space-y-2.5">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="text-[10px] font-black uppercase tracking-wider text-slate-700">Email Delivery Logs ({emailLogsStats.total || emailLogs.length})</span>
                          <div className="flex items-center gap-1.5">
                            <select
                              value={emailLogStatusFilter}
                              onChange={(e) => {
                                const val = e.target.value;
                                setEmailLogStatusFilter(val);
                                fetchEmailLogs(val, emailLogSearch);
                              }}
                              className="text-[10px] px-2 py-1 border border-neutral-200 rounded bg-white text-neutral-700"
                            >
                              <option value="">All Status</option>
                              <option value="Sent to SMTP">Delivered</option>
                              <option value="Failed">Failed</option>
                              <option value="Pending">Pending</option>
                            </select>
                            <button
                              type="button"
                              onClick={() => fetchEmailLogs()}
                              disabled={emailLogsLoading}
                              className="text-[10px] font-bold px-2 py-1 border border-neutral-200 rounded bg-white hover:bg-neutral-50 cursor-pointer"
                            >
                              {emailLogsLoading ? '...' : 'Reload'}
                            </button>
                          </div>
                        </div>

                        <div className="flex gap-1.5">
                          <input
                            type="text"
                            value={emailLogSearch}
                            onChange={(e) => setEmailLogSearch(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') {
                                e.preventDefault();
                                fetchEmailLogs(emailLogStatusFilter, emailLogSearch);
                              }
                            }}
                            placeholder="Filter by recipient or subject..."
                            className="flex-1 text-[11px] px-2.5 py-1 border border-neutral-200 rounded-lg bg-white"
                          />
                          <button
                            type="button"
                            onClick={() => fetchEmailLogs(emailLogStatusFilter, emailLogSearch)}
                            className="text-[10px] font-bold px-2.5 py-1 rounded-lg bg-slate-800 text-white cursor-pointer"
                          >
                            Search
                          </button>
                        </div>

                        {retryFeedback && (
                          <div className={`p-2 rounded text-[10px] font-semibold border ${retryFeedback.type === 'success' ? 'bg-emerald-50 text-emerald-800 border-emerald-200' : 'bg-rose-50 text-rose-800 border-rose-200'}`}>
                            {retryFeedback.text}
                          </div>
                        )}

                        <div className="max-h-56 overflow-y-auto space-y-1.5 pr-1">
                          {emailLogs.length === 0 ? (
                            <p className="text-[11px] text-neutral-400 text-center py-3">No email delivery logs recorded yet.</p>
                          ) : (
                            emailLogs.map((log) => (
                              <div key={log.id} className="p-2.5 rounded-lg border border-neutral-200 bg-neutral-50 text-[11px] space-y-1">
                                <div className="flex items-center justify-between gap-2">
                                  <span className="font-mono font-bold text-slate-800 truncate">{log.recipient}</span>
                                  <span className={`px-1.5 py-0.5 rounded text-[9px] font-extrabold shrink-0 ${
                                    log.status === 'Sent to SMTP'
                                      ? 'bg-emerald-100 text-emerald-800'
                                      : log.status === 'Failed'
                                      ? 'bg-rose-100 text-rose-800'
                                      : 'bg-amber-100 text-amber-800'
                                  }`}>
                                    {log.status}
                                  </span>
                                </div>
                                <div className="flex items-center justify-between gap-2 text-[10px] text-neutral-600">
                                  <span className="truncate">{log.subject}</span>
                                  <span className="uppercase font-bold text-[9px] text-indigo-600 shrink-0">{log.category}</span>
                                </div>
                                <div className="flex items-center justify-between gap-2 text-[9px] text-neutral-400">
                                  <span>{log.createdAt ? new Date(log.createdAt).toLocaleString() : ''} (Attempts: {log.attempts || 1})</span>
                                  {log.status !== 'Sent to SMTP' && (
                                    <button
                                      type="button"
                                      disabled={retryingLogId === log.id}
                                      onClick={() => handleRetryEmailLog(log.id)}
                                      className="px-2 py-0.5 rounded bg-indigo-600 hover:bg-indigo-700 text-white font-bold cursor-pointer disabled:opacity-50"
                                    >
                                      {retryingLogId === log.id ? 'Retrying...' : 'Retry'}
                                    </button>
                                  )}
                                </div>
                                {log.error && (
                                  <div className="text-[9px] text-rose-700 bg-rose-50/70 px-1.5 py-1 rounded border border-rose-100 break-words">
                                    {log.error}
                                  </div>
                                )}
                              </div>
                            ))
                          )}
                        </div>
                      </div>
                    </div>
                  </div>
                </div>

                {/* 🏆 STUDENT CERTIFICATE DISTRIBUTION & MANAGEMENT DESK */}
                <div className="bg-white p-6 rounded-2xl border border-neutral-200 shadow-xs space-y-6" id="superadmin-certificates-section">
                  <div>
                    <h2 className="text-sm font-extrabold text-neutral-950 border-b pb-2 uppercase tracking-wide flex items-center gap-2">
                      <ShieldCheck className="h-5 w-5 text-amber-500 animate-pulse" />
                      <span>🏆 Academic Certificate Distribution Desk</span>
                    </h2>
                    <p className="text-neutral-500 text-xs mt-1 leading-normal font-sans">
                      Exclusively for Super Administrator <strong className="text-neutral-700">tonygists@gmail.com</strong>. Issue, distribute, verify, or revoke official academic certificates to individual candidate students. Students will immediately be notified by email and can access high-fidelity landscape printouts in their dashboards.
                    </p>
                  </div>

                  {certSuccessMsg && (
                    <div className="bg-emerald-50 border border-emerald-200 text-emerald-800 p-4 rounded-xl text-xs font-bold font-sans animate-fade-in flex items-center gap-2">
                      <CheckCircle className="h-4 w-4 text-emerald-600" />
                      <span>{certSuccessMsg}</span>
                    </div>
                  )}
                  {certErrorMsg && (
                    <div className="bg-rose-50 border border-rose-200 text-rose-800 p-4 rounded-xl text-xs font-bold font-sans animate-fade-in flex items-center gap-2">
                      <XCircle className="h-4 w-4 text-rose-600" />
                      <span>{certErrorMsg}</span>
                    </div>
                  )}

                  <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 font-sans">
                    {/* LEFT SIDE: Certificate Issuance Engine */}
                    <div className="lg:col-span-5 bg-neutral-50 p-5 rounded-2xl border border-neutral-200/70 space-y-4">
                      <h3 className="text-xs font-black text-slate-800 uppercase tracking-wider border-b pb-1.5 flex items-center gap-1.5">
                        <Plus className="h-4 w-4 text-emerald-600" />
                        <span>Issue New Academic Certificate</span>
                      </h3>

                      <form onSubmit={handleIssueCertificate} className="space-y-3.5 text-xs">
                        {/* 1. Student Search & Selector */}
                        <div className="space-y-1">
                          <label className="text-[10px] text-neutral-500 uppercase tracking-wider font-extrabold flex">
                            1. Select Recipient Student
                          </label>
                          {certSelectedStudent ? (
                            <div className="flex items-center justify-between p-2.5 bg-emerald-50 border border-emerald-200 rounded-lg">
                              <div>
                                <p className="font-extrabold text-neutral-900">{certSelectedStudent.name}</p>
                                <p className="text-[10px] font-mono text-neutral-500">{certSelectedStudent.email}</p>
                              </div>
                              <button
                                type="button"
                                onClick={() => {
                                  setCertSelectedStudent(null);
                                  setCertSelectedExam(null);
                                }}
                                className="text-[10px] font-bold text-rose-600 hover:text-rose-800 underline cursor-pointer"
                              >
                                Change
                              </button>
                            </div>
                          ) : (
                            <div className="space-y-1.5">
                              <input
                                type="text"
                                placeholder="Search student name or email..."
                                value={certStudentSearch}
                                onChange={(e) => setCertStudentSearch(e.target.value)}
                                className="w-full p-2.5 bg-white border border-neutral-200 rounded-lg outline-none focus:border-slate-400 text-xs transition"
                              />
                              {certStudentSearch.trim() && (
                                <div className="max-h-36 overflow-y-auto border border-neutral-250 bg-white rounded-lg divide-y divide-neutral-150 shadow-xs">
                                  {students
                                    .filter(s => 
                                      s.name.toLowerCase().includes(certStudentSearch.toLowerCase()) || 
                                      s.email.toLowerCase().includes(certStudentSearch.toLowerCase())
                                    )
                                    .slice(0, 5)
                                    .map(s => {
                                      const matchingProfile = studentRecords.find(
                                        r => (r.email && r.email.toLowerCase().trim() === s.email.toLowerCase().trim()) || (r.uid && r.uid === s.uid)
                                      );
                                      return (
                                        <div
                                          key={s.uid}
                                          onClick={() => {
                                            setCertSelectedStudent(s);
                                            setCertStudentSearch('');
                                            const resolvedSid = s.schoolId || matchingProfile?.schoolId || '';
                                            const resolvedSName = s.schoolName || matchingProfile?.schoolName || '';
                                            const matchedSchool = schools.find(sch => sch.id === resolvedSid || sch.name === resolvedSName);
                                            setCertSchoolId(resolvedSid || matchedSchool?.id || '');
                                            setCertSchoolName(resolvedSName || matchedSchool?.name || '');
                                            setCertIncludeSchoolBranding(true);
                                          }}
                                          className="p-2 hover:bg-neutral-50 cursor-pointer flex justify-between items-center"
                                        >
                                          <div>
                                            <p className="font-bold text-neutral-800">{s.name}</p>
                                            <p className="text-[10px] font-mono text-neutral-400">{s.email}</p>
                                            {(s.schoolName || matchingProfile?.schoolName) && (
                                              <span className="inline-block mt-0.5 text-[9px] bg-amber-100 text-amber-800 px-1.5 py-0.2 rounded font-semibold">
                                                🏫 {s.schoolName || matchingProfile?.schoolName}
                                              </span>
                                            )}
                                          </div>
                                          <span className="text-[10px] bg-neutral-100 text-neutral-600 px-1.5 py-0.5 rounded font-mono">Select</span>
                                        </div>
                                      );
                                    })}
                                  {students.filter(s => 
                                    s.name.toLowerCase().includes(certStudentSearch.toLowerCase()) || 
                                    s.email.toLowerCase().includes(certStudentSearch.toLowerCase())
                                  ).length === 0 && (
                                    <p className="p-3 text-center text-neutral-400 text-[11px]">No student matching search</p>
                                  )}
                                </div>
                              )}
                            </div>
                          )}
                        </div>

                        {/* School Branding Section for Admin */}
                        {certSelectedStudent && (
                          <div className="bg-amber-50/80 border border-amber-200/80 rounded-xl p-3 space-y-2.5">
                            <div className="flex items-center justify-between">
                              <label className="flex items-center gap-2 text-xs font-bold text-slate-800 cursor-pointer">
                                <input
                                  type="checkbox"
                                  checked={certIncludeSchoolBranding}
                                  onChange={(e) => setCertIncludeSchoolBranding(e.target.checked)}
                                  className="h-4 w-4 rounded border-slate-300 text-amber-600 focus:ring-amber-500"
                                />
                                <span>Include School Branding on Certificate</span>
                              </label>
                              {certSchoolName && (
                                <span className="text-[10px] bg-amber-200 text-amber-900 font-bold px-2 py-0.5 rounded-full font-mono">
                                  🏫 Grouped
                                </span>
                              )}
                            </div>

                            {certIncludeSchoolBranding && (
                              <div className="space-y-1.5 pt-1.5 border-t border-amber-200/60">
                                <label className="text-[10px] text-slate-600 uppercase font-bold flex justify-between">
                                  <span>Assigned School / Institution Name</span>
                                  <span className="text-[9px] text-amber-800 font-normal">Appears in certificate header</span>
                                </label>
                                <select
                                  value={certSchoolId}
                                  onChange={(e) => {
                                    const sid = e.target.value;
                                    setCertSchoolId(sid);
                                    const found = schools.find(s => s.id === sid);
                                    if (found) setCertSchoolName(found.name);
                                    else if (!sid) setCertSchoolName('');
                                  }}
                                  className="w-full p-2 bg-white border border-amber-200 rounded-lg text-xs font-semibold text-slate-800 focus:outline-none focus:ring-1 focus:ring-amber-400"
                                >
                                  <option value="">-- No specific school (Tonygists Default) --</option>
                                  {schools.map(s => (
                                    <option key={s.id} value={s.id}>{s.name} ({s.id})</option>
                                  ))}
                                </select>
                                {certSchoolName && (
                                  <p className="text-[10px] text-amber-900 font-medium">
                                    Certificate will be issued with header: <strong>{certSchoolName}</strong>
                                  </p>
                                )}
                              </div>
                            )}
                          </div>
                        )}

                        {/* 2. Select Exam Connection */}
                        <div className="space-y-1">
                          <label className="text-[10px] text-neutral-500 uppercase tracking-wider font-extrabold flex">
                            2. Exam/Course Reference (Optional)
                          </label>
                          <select
                            disabled={!certSelectedStudent}
                            value={certSelectedExam ? certSelectedExam.id : ''}
                            onChange={(e) => {
                              const examId = e.target.value;
                              if (!examId) {
                                setCertSelectedExam(null);
                                return;
                              }
                              const exam = exams.find(ex => ex.id === examId);
                              if (exam) {
                                setCertSelectedExam(exam);
                                setCertCourseTitle(exam.title);
                                
                                // Automatically search for this student's result for this exam (UID or email)!
                                const selEmail = (certSelectedStudent?.email || '').toLowerCase().trim();
                                const matchingResult = results.find(r =>
                                  r.examId === exam.id &&
                                  (r.studentId === certSelectedStudent?.uid ||
                                    (selEmail && (r.studentEmail || '').toLowerCase().trim() === selEmail))
                                );
                                if (matchingResult) {
                                  const pct = Number(matchingResult.percentage ?? (matchingResult as any).scorePercent ?? 0);
                                  setCertScorePercent(pct.toFixed(0));
                                  // Suggest grade
                                  if (pct >= 85) setCertGrade('Distinction');
                                  else if (pct >= 70) setCertGrade('Excellent');
                                  else if (pct >= 55) setCertGrade('Good');
                                  else if (pct >= 40) setCertGrade('Satisfactory');
                                  else setCertGrade('Pass');
                                  
                                  setCertRemarks(`Successfully passed the CBT Examination with a verified score of ${pct.toFixed(0)}%.`);
                                } else {
                                  setCertScorePercent('');
                                  setCertGrade('');
                                  setCertRemarks('');
                                }
                              }
                            }}
                            className="w-full p-2.5 bg-white border border-neutral-200 rounded-lg outline-none focus:border-slate-400 text-xs transition disabled:opacity-55 disabled:cursor-not-allowed"
                          >
                            <option value="">-- Choose Completed CBT Exam (Auto-links Score) --</option>
                            {exams.map(exam => (
                              <option key={exam.id} value={exam.id}>{exam.title}</option>
                            ))}
                          </select>
                        </div>

                        {/* 3. Course/Exam Title Field */}
                        <div className="space-y-1">
                          <label className="text-[10px] text-neutral-500 uppercase tracking-wider font-extrabold flex">
                            3. Official Certified Title
                          </label>
                          <input
                            type="text"
                            required
                            placeholder="e.g. Advanced Cybersecurity Fundamentals"
                            value={certCourseTitle}
                            onChange={(e) => setCertCourseTitle(e.target.value)}
                            className="w-full p-2.5 bg-white border border-neutral-200 rounded-lg outline-none focus:border-slate-400 text-xs transition font-semibold"
                          />
                        </div>

                        {/* 4. Certificate Number & Generator */}
                        <div className="space-y-1">
                          <label className="text-[10px] text-neutral-500 uppercase tracking-wider font-extrabold flex">
                            4. Certificate Reference Number
                          </label>
                          <div className="flex gap-2">
                            <input
                              type="text"
                              required
                              placeholder="e.g. TGH-2026-X8FA3"
                              value={certNumber}
                              onChange={(e) => setCertNumber(e.target.value)}
                              className="flex-1 p-2.5 bg-white border border-neutral-200 rounded-lg outline-none focus:border-slate-400 text-xs transition font-mono uppercase"
                            />
                            <button
                              type="button"
                              onClick={handleGenerateCertNumber}
                              className="bg-neutral-800 text-white font-bold px-3 py-1.5 rounded-lg border border-neutral-900 hover:bg-neutral-700 transition cursor-pointer"
                            >
                              Generate
                            </button>
                          </div>
                        </div>

                        {/* 5. Score and Grade */}
                        <div className="grid grid-cols-2 gap-3">
                          <div className="space-y-1">
                            <label className="text-[10px] text-neutral-500 uppercase tracking-wider font-extrabold flex">
                              Score Percentage (%)
                            </label>
                            <input
                              type="number"
                              min="0"
                              max="100"
                              placeholder="e.g. 92"
                              value={certScorePercent}
                              onChange={(e) => setCertScorePercent(e.target.value)}
                              className="w-full p-2.5 bg-white border border-neutral-200 rounded-lg outline-none focus:border-slate-400 text-xs transition font-mono"
                            />
                          </div>
                          <div className="space-y-1">
                            <label className="text-[10px] text-neutral-500 uppercase tracking-wider font-extrabold flex">
                              Grade Awarded
                            </label>
                            <input
                              type="text"
                              placeholder="e.g. Distinction"
                              value={certGrade}
                              onChange={(e) => setCertGrade(e.target.value)}
                              className="w-full p-2.5 bg-white border border-neutral-200 rounded-lg outline-none focus:border-slate-400 text-xs transition font-semibold"
                            />
                          </div>
                        </div>

                        {/* 6. Dean's Remarks */}
                        <div className="space-y-1">
                          <label className="text-[10px] text-neutral-500 uppercase tracking-wider font-extrabold flex">
                            Dean's Custom Remarks
                          </label>
                          <textarea
                            placeholder="Add a personalized note for the candidate's certificate..."
                            value={certRemarks}
                            onChange={(e) => setCertRemarks(e.target.value)}
                            rows={2}
                            className="w-full p-2.5 bg-white border border-neutral-200 rounded-lg outline-none focus:border-slate-400 text-xs transition"
                          />
                        </div>

                        <button
                          type="submit"
                          disabled={isIssuingCert || !certSelectedStudent}
                          className="w-full mt-2 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs uppercase tracking-wider rounded-xl transition cursor-pointer flex justify-center items-center gap-1.5 disabled:opacity-50 disabled:cursor-not-allowed shadow"
                        >
                          {isIssuingCert ? (
                            <>
                              <RefreshCw className="h-3.5 w-3.5 animate-spin" />
                              <span>Issuing Credential...</span>
                            </>
                          ) : (
                            <>
                              <ShieldCheck className="h-4 w-4" />
                              <span>Distribute Certificate & Send Email</span>
                            </>
                          )}
                        </button>
                      </form>
                    </div>

                    {/* RIGHT SIDE: Distributed Certificates Ledger */}
                    <div className="lg:col-span-7 bg-white p-5 rounded-2xl border border-neutral-250 space-y-4 flex flex-col justify-between">
                      <div className="space-y-4">
                        <div className="flex items-center justify-between border-b pb-1.5">
                          <h3 className="text-xs font-black text-slate-800 uppercase tracking-wider flex items-center gap-1.5">
                            <BookMarked className="h-4 w-4 text-slate-600" />
                            <span>Distributed Certificates Ledger</span>
                          </h3>
                          <span className="text-[10px] bg-slate-100 font-bold px-2.5 py-0.5 rounded-full text-slate-600 font-mono">
                            {certificates.length} Issued
                          </span>
                        </div>

                        {/* Ledger Search */}
                        <div className="relative">
                          <Search className="absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
                          <input
                            type="text"
                            placeholder="Search certificates by Student Name or Serial Reference..."
                            value={certSearchQuery}
                            onChange={(e) => setCertSearchQuery(e.target.value)}
                            className="w-full pl-9 pr-4 py-2 bg-slate-50 border border-slate-200 rounded-xl outline-none focus:border-slate-450 focus:bg-white text-xs transition"
                          />
                        </div>

                        {/* Certificates Table/List */}
                        <div className="overflow-x-auto border border-neutral-150 rounded-xl max-h-[380px] overflow-y-auto">
                          <table className="w-full text-left border-collapse text-xs font-sans">
                            <thead>
                              <tr className="bg-slate-50 border-b border-neutral-150 text-[10px] uppercase font-bold text-slate-500">
                                <th className="p-3 pl-4">Student & Contact</th>
                                <th className="p-3">Course/Subject Title</th>
                                <th className="p-3">Reference Serial</th>
                                <th className="p-3">Score & Grade</th>
                                <th className="p-3 text-right pr-4">Actions</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-neutral-100">
                              {certificates
                                .filter(c => 
                                  c.studentName.toLowerCase().includes(certSearchQuery.toLowerCase()) || 
                                  c.certificateNumber.toLowerCase().includes(certSearchQuery.toLowerCase()) || 
                                  c.courseTitle.toLowerCase().includes(certSearchQuery.toLowerCase())
                                )
                                .map((cert) => (
                                  <tr key={cert.id} className="hover:bg-slate-50/50 transition">
                                    <td className="p-3 pl-4">
                                      <p className="font-extrabold text-neutral-850">{cert.studentName}</p>
                                      <p className="text-[10px] text-neutral-400 font-mono truncate max-w-[150px]" title={cert.studentEmail}>{cert.studentEmail}</p>
                                    </td>
                                    <td className="p-3">
                                      <p className="font-bold text-slate-750 line-clamp-1">{cert.courseTitle}</p>
                                      <p className="text-[9px] text-slate-400 font-mono">{new Date(cert.issueDate).toLocaleDateString()}</p>
                                      {cert.schoolName && (
                                        <span className="inline-block mt-0.5 px-1.5 py-0.2 rounded text-[9px] font-bold bg-amber-50 text-amber-900 border border-amber-200">
                                          🏫 {cert.schoolName}
                                        </span>
                                      )}
                                    </td>
                                    <td className="p-3 font-mono text-[10px] font-bold text-neutral-600 select-all">
                                      {cert.certificateNumber}
                                    </td>
                                    <td className="p-3">
                                      {cert.scorePercent ? (
                                        <span className="font-mono font-bold text-emerald-600">{cert.scorePercent}%</span>
                                      ) : (
                                        <span className="text-neutral-300 font-mono">--</span>
                                      )}
                                      {cert.grade && (
                                        <span className="ml-1.5 px-1.5 py-0.2 bg-blue-50 text-blue-800 text-[9px] font-black rounded border border-blue-100 uppercase">
                                          {cert.grade}
                                        </span>
                                      )}
                                    </td>
                                    <td className="p-3 text-right pr-4">
                                      <button
                                        type="button"
                                        onClick={() => handleDeleteCertificate(cert.id, cert.certificateNumber)}
                                        className="text-rose-500 hover:text-rose-700 hover:bg-rose-50 p-1.5 rounded-lg transition cursor-pointer"
                                        title="Revoke / Delete Certificate"
                                      >
                                        <Trash2 className="h-4 w-4" />
                                      </button>
                                    </td>
                                  </tr>
                                ))}
                              {certificates.filter(c => 
                                c.studentName.toLowerCase().includes(certSearchQuery.toLowerCase()) || 
                                c.certificateNumber.toLowerCase().includes(certSearchQuery.toLowerCase()) || 
                                c.courseTitle.toLowerCase().includes(certSearchQuery.toLowerCase())
                              ).length === 0 && (
                                <tr>
                                  <td colSpan={5} className="p-8 text-center text-slate-400 text-xs font-mono">
                                    No distributed certificates logged in this scope.
                                  </td>
                                </tr>
                              )}
                            </tbody>
                          </table>
                        </div>
                      </div>

                      <div className="pt-3 border-t text-[10px] text-neutral-400 flex justify-between items-center bg-slate-50/50 p-3 rounded-xl border mt-4">
                        <span>🛡️ Signed as Dean of Students</span>
                        <span>Official SmartTest Verification Enabled</span>
                      </div>
                    </div>
                  </div>
                </div>

                {/* 💬 LIVE SUPPORT CHAT DESK & COGNITIVE AI TRAINING */}
                <div className="bg-white p-6 rounded-2xl border border-neutral-200 shadow-xs space-y-6" id="superadmin-chat-training-section">
                  <div>
                    <h2 className="text-sm font-extrabold text-neutral-950 border-b pb-2 uppercase tracking-wide flex items-center gap-2">
                      <MessageSquare className="h-5 w-5 text-indigo-600 animate-pulse" />
                      <span>💭 Student Support Desk & Cognitive AI Training Console</span>
                    </h2>
                    <p className="text-neutral-500 text-xs mt-1 leading-normal font-sans">
                      Super Administrator exclusive terminal to oversee live interactive chats, view offline inquiries sent to <strong className="text-neutral-700">tonygists@gmail.com</strong>, and train the automated TonyGists Smart Test Hub AI with customized Questions and Answers.
                    </p>
                  </div>

                  <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 font-sans">
                    {/* LEFT PANEL: Live Interactive Chat Streams (Cols: 7) */}
                    <div className="lg:col-span-7 bg-neutral-50/70 p-5 rounded-2xl border border-neutral-200/80 space-y-4">
                      <div className="flex items-center justify-between border-b pb-2">
                        <h3 className="text-xs font-black text-slate-800 uppercase tracking-wider flex items-center gap-1.5">
                          <Headphones className="h-4 w-4 text-slate-600" />
                          <span>Live Session Streams ({adminChats.length})</span>
                        </h3>
                        <span className="bg-indigo-100 text-indigo-800 text-[9px] font-bold px-2 py-0.5 rounded-full border border-indigo-200 tracking-wider">
                          Real-time
                        </span>
                      </div>

                      <div className="grid grid-cols-1 md:grid-cols-12 gap-4 h-[350px]">
                        {/* Chat Threads List (col-span-5) */}
                        <div className="md:col-span-5 overflow-y-auto border border-neutral-200 rounded-xl bg-white divide-y divide-neutral-100 p-1.5 space-y-1">
                          {adminChats.map((ch) => {
                            const isSelected = selectedChatId === ch.id;
                            const isGuest = ch.id.startsWith('guest-');
                            return (
                              <button
                                key={ch.id}
                                onClick={() => setSelectedChatId(ch.id)}
                                className={`w-full text-left p-2 rounded-lg transition-all text-xs flex flex-col font-sans cursor-pointer ${
                                  isSelected 
                                    ? 'bg-neutral-900 border border-neutral-900 text-white shadow-sm' 
                                    : 'hover:bg-neutral-100 text-neutral-800 border border-transparent'
                                }`}
                              >
                                <div className="font-bold flex items-center justify-between">
                                  <span className="truncate max-w-[100px]">{ch.userName}</span>
                                  <span className={`text-[8px] font-bold px-1.5 py-0.2 rounded-full ${isGuest ? 'bg-amber-100 text-amber-800 border border-amber-200' : 'bg-emerald-100 text-emerald-800 border border-emerald-200'} shrink-0 scale-90`}>
                                    {isGuest ? 'Guest' : 'Student'}
                                  </span>
                                </div>
                                <span className={`text-[9px] truncate mt-0.5 ${isSelected ? 'text-neutral-300' : 'text-neutral-400 font-mono'}`}>{ch.userEmail}</span>
                                <p className={`text-[10px] truncate mt-1 ${isSelected ? 'text-neutral-200' : 'text-neutral-500'}`}>
                                  {ch.lastMessage}
                                </p>
                              </button>
                            );
                          })}

                          {adminChats.length === 0 && (
                            <div className="text-center py-12 text-neutral-400 text-[11px] font-mono leading-relaxed">
                              No active support chat sessions found.
                            </div>
                          )}
                        </div>

                        {/* Selected Core Chat Window (col-span-7) */}
                        <div className="md:col-span-7 flex flex-col border border-neutral-200 rounded-xl bg-white overflow-hidden">
                          {selectedChatId ? (
                            (() => {
                              const activeCh = adminChats.find(c => c.id === selectedChatId);
                              if (!activeCh) return <div className="flex-1 flex items-center justify-center text-xs text-neutral-400">Loading details...</div>;
                              return (
                                <>
                                  {/* Chat Header */}
                                  <div className="bg-neutral-50 border-b border-neutral-200 px-3 py-2 flex items-center justify-between text-xs font-sans shrink-0">
                                    <div className="truncate max-w-[140px]">
                                      <p className="font-bold text-neutral-900">{activeCh.userName}</p>
                                      <p className="text-[9px] text-neutral-400 font-mono truncate">{activeCh.userEmail}</p>
                                    </div>
                                    <span className="text-[9px] text-emerald-600 bg-emerald-50 border border-emerald-200 px-1.5 py-0.3 rounded-md font-bold tracking-wide">
                                      Active
                                    </span>
                                  </div>

                                  {/* Messages List */}
                                  <div className="flex-1 overflow-y-auto p-3 space-y-2.5 bg-neutral-50/30">
                                    {activeCh.messages?.map((msg: any, mIdx: number) => {
                                      const isAdminSender = msg.sender === 'admin';
                                      const isAISender = msg.sender === 'ai';
                                      return (
                                        <div key={mIdx} className={`flex ${isAdminSender ? 'justify-end' : 'justify-start'}`}>
                                          <div className={`max-w-[85%] rounded-xl px-2.5 py-1.5 leading-relaxed text-xs shadow-3xs ${
                                            isAdminSender 
                                              ? 'bg-neutral-800 text-white rounded-tr-none' 
                                              : isAISender 
                                                ? 'bg-teal-50 border border-teal-200 text-teal-950 rounded-tl-none font-sans italic'
                                                : 'bg-white border border-neutral-200 text-neutral-800 rounded-tl-none'
                                          }`}>
                                            <div className="text-[8px] font-bold text-neutral-400 mb-0.5 leading-none">
                                              {msg.senderName || (isAdminSender ? 'You' : 'Visitor')} • {msg.time || 'now'}
                                            </div>
                                            <p className="whitespace-pre-wrap">{msg.text}</p>
                                          </div>
                                        </div>
                                      );
                                    })}
                                  </div>

                                  {/* Quick Reply Form */}
                                  <form onSubmit={handleSendAdminChatMessage} className="p-2 border-t border-neutral-150 bg-white flex items-center gap-1.5 shrink-0">
                                    <input
                                      type="text"
                                      value={adminMsgInput}
                                      onChange={(e) => setAdminMsgInput(e.target.value)}
                                      placeholder="Reply as Custom Support..."
                                      className="flex-grow bg-neutral-100 px-2.5 py-1.5 text-xs rounded-lg border border-neutral-200 outline-hidden focus:bg-white focus:border-neutral-900 transition"
                                    />
                                    <button
                                      type="submit"
                                      disabled={!adminMsgInput.trim()}
                                      className="bg-neutral-950 text-white font-bold hover:bg-neutral-800 disabled:opacity-40 p-1.5 rounded-lg transition shrink-0 cursor-pointer"
                                      title="Send response"
                                    >
                                      <Send className="h-3.5 w-3.5" />
                                    </button>
                                  </form>
                                </>
                              );
                            })()
                          ) : (
                            <div className="flex-1 flex flex-col items-center justify-center text-center p-6 text-neutral-400">
                              <MessageCircle className="h-10 w-10 text-neutral-300 stroke-[1.2] mb-2" />
                              <p className="text-xs font-sans font-bold">No Chat Selected</p>
                              <p className="text-[10px] text-neutral-400 max-w-[180px] mx-auto mt-1 leading-normal font-sans">
                                Choose an active session user from the roster stream list to respond in real-time.
                              </p>
                            </div>
                          )}
                        </div>
                      </div>
                    </div>

                    {/* RIGHT PANEL: AI Cognitive Training Matrix (Cols: 5) */}
                    <div className="lg:col-span-5 bg-neutral-50/70 p-5 rounded-2xl border border-neutral-200/80 space-y-4">
                      <div className="border-b pb-2">
                        <h3 className="text-xs font-black text-slate-800 uppercase tracking-wider flex items-center gap-1.5">
                          <Cpu className="h-4 w-4 text-emerald-600 animate-pulse" />
                          <span>AI Cognitive Training Matrix</span>
                        </h3>
                      </div>

                      {/* Training Feeback alerts */}
                      {trainingMsg && (
                        <div className="bg-emerald-50 border border-emerald-100 text-emerald-800 p-2 text-[10px] font-bold rounded-xl font-sans animate-fadeIn">
                          ✓ {trainingMsg}
                        </div>
                      )}
                      {trainingError && (
                        <div className="bg-rose-50 border border-rose-100 text-rose-805 p-2 text-[10px] font-bold rounded-xl font-sans animate-fadeIn">
                          ⚠️ {trainingError}
                        </div>
                      )}

                      {/* Training Q&A submission form */}
                      <form onSubmit={handleCreateTrainingQA} className="space-y-3 bg-white p-4 rounded-xl border border-neutral-200">
                        <span className="text-[10px] font-black tracking-wide text-neutral-400 uppercase font-sans flex items-center gap-1">
                          <Sparkles className="h-3 w-3 text-emerald-500 animate-spin" />
                          <span>Pre-wire Custom Answer (Train AI)</span>
                        </span>
                        
                        <div className="space-y-1">
                          <label className="text-[8px] font-bold text-neutral-400 uppercase tracking-wider font-sans block">Client Question Pattern / Keywords</label>
                          <input
                            type="text"
                            value={newTrainingQ}
                            onChange={(e) => setNewTrainingQ(e.target.value)}
                            placeholder="e.g. how do I get my barcode?"
                            className="w-full text-xs p-2 rounded-lg border border-neutral-200 bg-neutral-50 outline-none focus:bg-white focus:border-slate-400 transition"
                          />
                        </div>

                        <div className="space-y-1 block">
                          <label className="text-[8px] font-bold text-neutral-400 uppercase tracking-wider font-sans block">AI Explicit Answer / Guided Response</label>
                          <textarea
                            rows={3}
                            value={newTrainingA}
                            onChange={(e) => setNewTrainingA(e.target.value)}
                            placeholder="Type accurate answers..."
                            className="w-full text-xs p-2 rounded-lg border border-neutral-200 bg-neutral-50 outline-none resize-none focus:bg-white focus:border-slate-400 transition"
                          />
                        </div>

                        <button
                          type="submit"
                          className="w-full bg-neutral-900 border border-neutral-950 font-bold hover:bg-neutral-800 text-white rounded-lg py-1.5 text-[11px] transition cursor-pointer flex items-center justify-center gap-1.5 font-sans"
                        >
                          <Plus className="h-3.5 w-3.5" />
                          <span>Commit to AI Brain</span>
                        </button>
                      </form>

                      {/* Currently Trained knowledge list view */}
                      <div className="space-y-2 bg-white rounded-xl border border-neutral-200 p-3 h-[120px] overflow-y-auto">
                        <span className="text-[10px] font-black tracking-wider text-neutral-400 uppercase font-sans">
                          Trained Knowledgebase ({aiTrainingQA.length} items)
                        </span>

                        <div className="divide-y divide-neutral-100 divide-neutral-100/60 font-sans">
                          {aiTrainingQA.map((qa) => (
                            <div key={qa.id} className="py-2.5 flex items-start justify-between text-xs font-sans gap-2">
                              <div className="min-w-0">
                                <p className="font-bold text-slate-800 truncate">Q: "{qa.question}"</p>
                                <p className="text-[10px] text-neutral-500 leading-normal truncate">{qa.answer}</p>
                              </div>
                              <button
                                onClick={() => handleDeleteTrainingQA(qa.id)}
                                className="text-rose-500 hover:text-rose-700 shrink-0 hover:bg-rose-50 p-1.5 rounded-md cursor-pointer transition-colors"
                                title="Wipe Training Pattern"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          ))}

                          {aiTrainingQA.length === 0 && (
                            <p className="text-neutral-400 text-[10px] text-center font-sans py-4">No custom training sequences recorded. AI uses standard CBT model.</p>
                          )}
                        </div>
                      </div>
                    </div>
                  </div>
                </div>

                {/* 🏫 SCHOOLS & MULTI-TENANCY MANAGER */}
                <div className="bg-white p-6 rounded-2xl border border-neutral-200 shadow-xs space-y-6">
                  <div>
                    <h2 className="text-sm font-extrabold text-neutral-900 border-b pb-2 uppercase tracking-wide flex items-center gap-2">
                      <span>🏫 Registered Schools Database ({schools.length})</span>
                    </h2>
                    <p className="text-neutral-500 text-xs mt-1 leading-normal font-sans">
                      Establish distinct schools to partition both student lists and exam visibility barriers. Administrators linked to an active school classification are strictly isolated: they can only administer, search, and evaluate student records aligned with their designated school.
                    </p>
                  </div>

                  {/* Inline School Status Feeback Alerts */}
                  {superAdminMsg && (
                    <div className="bg-emerald-50 border border-emerald-100 text-emerald-800 p-2.5 text-xs font-bold rounded-xl font-sans animate-fadeIn">
                      ✓ {superAdminMsg}
                    </div>
                  )}
                  {superAdminError && (
                    <div className="bg-rose-50 border border-rose-100 text-rose-800 p-2.5 text-xs font-bold rounded-xl font-sans animate-fadeIn">
                      ⚠️ {superAdminError}
                    </div>
                  )}

                  <div className="grid grid-cols-1 md:grid-cols-3 gap-6 font-sans">
                    {/* Add/Edit School Form */}
                    <div className="bg-neutral-50/70 p-5 rounded-xl border border-neutral-200 shadow-2xs space-y-3 h-fit">
                      <h3 className="text-xs font-black text-slate-800 uppercase tracking-widest flex items-center gap-1.5 border-b pb-1.5">
                        {editingSchoolId ? <Edit className="h-4 w-4 text-amber-700" /> : <Plus className="h-4 w-4 text-emerald-600" />}
                        <span>{editingSchoolId ? 'Edit School Details' : 'Register New School'}</span>
                      </h3>
                      
                      <form onSubmit={editingSchoolId ? handleUpdateSchool : handleCreateSchool} className="space-y-3">
                        <div className="space-y-1">
                          <label className="text-[10px] text-neutral-500 uppercase tracking-wider font-extrabold flex">School Name *</label>
                          <input
                            type="text"
                            required
                            value={editingSchoolId ? editSchoolName : newSchoolName}
                            onChange={(e) => editingSchoolId ? setEditSchoolName(e.target.value) : setNewSchoolName(e.target.value)}
                            placeholder="e.g. Oakwood High School"
                            className="w-full text-xs p-2.5 rounded-lg border border-neutral-200 bg-white outline-none focus:border-slate-400 transition"
                          />
                        </div>

                        <div className="space-y-1">
                          <label className="text-[10px] text-neutral-500 uppercase tracking-wider font-extrabold flex">School Prefix (Optional)</label>
                          <input
                            type="text"
                            maxLength={3}
                            value={editingSchoolId ? editSchoolPrefix : newSchoolPrefix}
                            onChange={(e) => editingSchoolId ? setEditSchoolPrefix(e.target.value) : setNewSchoolPrefix(e.target.value)}
                            placeholder="e.g. OAK (normalizes to 3-letter code)"
                            className="w-full text-xs p-2.5 rounded-lg border border-neutral-200 bg-white outline-none focus:border-slate-400 transition font-mono uppercase"
                          />
                        </div>

                        <div className="space-y-1">
                          <label className="text-[10px] text-neutral-500 uppercase tracking-wider font-extrabold flex">School Address *</label>
                          <input
                            type="text"
                            required
                            value={editingSchoolId ? editSchoolAddress : newSchoolAddress}
                            onChange={(e) => editingSchoolId ? setEditSchoolAddress(e.target.value) : setNewSchoolAddress(e.target.value)}
                            placeholder="e.g. 123 Education Lane, Lagos"
                            className="w-full text-xs p-2.5 rounded-lg border border-neutral-200 bg-white outline-none focus:border-slate-400 transition"
                          />
                        </div>

                        <div className="space-y-1">
                          <label className="text-[10px] text-neutral-500 uppercase tracking-wider font-extrabold flex">School Email (Optional)</label>
                          <input
                            type="email"
                            value={editingSchoolId ? editSchoolEmail : newSchoolEmail}
                            onChange={(e) => editingSchoolId ? setEditSchoolEmail(e.target.value) : setNewSchoolEmail(e.target.value)}
                            placeholder="e.g. contact@oakwood.edu"
                            className="w-full text-xs p-2.5 rounded-lg border border-neutral-200 bg-white outline-none focus:border-slate-400 transition"
                          />
                        </div>

                        <div className="space-y-1">
                          <label className="text-[10px] text-neutral-500 uppercase tracking-wider font-extrabold flex">School Phone Number (Optional)</label>
                          <input
                            type="tel"
                            value={editingSchoolId ? editSchoolPhone : newSchoolPhone}
                            onChange={(e) => editingSchoolId ? setEditSchoolPhone(e.target.value) : setNewSchoolPhone(e.target.value)}
                            placeholder="e.g. +234 803 123 4567"
                            className="w-full text-xs p-2.5 rounded-lg border border-neutral-200 bg-white outline-none focus:border-slate-400 transition"
                          />
                        </div>

                        <div className="space-y-1">
                          <label className="text-[10px] text-neutral-500 uppercase tracking-wider font-extrabold flex">School Logo (Optional)</label>
                          <div className="flex items-center gap-2">
                            {(editingSchoolId ? editSchoolLogo : newSchoolLogo) ? (
                              <div className="relative">
                                <img
                                  src={editingSchoolId ? editSchoolLogo : newSchoolLogo}
                                  alt="School Logo Preview"
                                  className="h-10 w-10 object-cover rounded border border-neutral-200"
                                  referrerPolicy="no-referrer"
                                />
                                <button
                                  type="button"
                                  onClick={() => editingSchoolId ? setEditSchoolLogo('') : setNewSchoolLogo('')}
                                  className="absolute -top-1.5 -right-1.5 bg-rose-600 hover:bg-rose-700 text-white rounded-full p-0 flex items-center justify-center h-4 w-4 text-[10px] font-bold cursor-pointer"
                                >
                                  ×
                                </button>
                              </div>
                            ) : (
                              <div className="h-10 w-10 bg-neutral-200 text-neutral-500 rounded border border-dashed border-neutral-300 flex items-center justify-center text-xs">
                                🏫
                              </div>
                            )}
                            <input
                              type="file"
                              accept="image/*"
                              onChange={(e) => {
                                const file = e.target.files?.[0];
                                if (!file) return;
                                if (!file.type.startsWith('image/')) {
                                  setSuperAdminError('Please select a valid image file for school logo.');
                                  return;
                                }
                                const reader = new FileReader();
                                reader.onload = (event) => {
                                  if (editingSchoolId) {
                                    setEditSchoolLogo(event.target?.result as string);
                                  } else {
                                    setNewSchoolLogo(event.target?.result as string);
                                  }
                                };
                                reader.readAsDataURL(file);
                              }}
                              className="text-[10px] flex-1 text-slate-500 file:mr-2 file:py-1 file:px-2 file:rounded file:border-0 file:text-[10px] file:font-semibold file:bg-neutral-900 file:text-white hover:file:bg-neutral-800 transition cursor-pointer"
                            />
                          </div>
                        </div>

                        <div className="space-y-1">
                          <label className="text-[10px] text-neutral-500 uppercase tracking-wider font-extrabold flex">School Status</label>
                          <select
                            value={editingSchoolId ? editSchoolStatus : newSchoolStatus}
                            onChange={(e) => {
                              const val = e.target.value as 'active' | 'inactive';
                              if (editingSchoolId) {
                                setEditSchoolStatus(val);
                              } else {
                                setNewSchoolStatus(val);
                              }
                            }}
                            className="w-full text-xs p-2 rounded-lg border border-neutral-200 bg-white outline-none"
                          >
                            <option value="active">Active</option>
                            <option value="inactive">Inactive</option>
                          </select>
                        </div>

                        <div className="flex gap-2 justify-end text-xs pt-1">
                          {editingSchoolId && (
                            <button
                              type="button"
                              onClick={() => {
                                setEditingSchoolId(null);
                                setEditSchoolName('');
                                setEditSchoolAddress('');
                                setEditSchoolEmail('');
                                setEditSchoolPhone('');
                                setEditSchoolLogo('');
                                setEditSchoolStatus('active');
                              }}
                              className="px-3 py-1.5 bg-white border border-neutral-200 hover:bg-neutral-50 rounded-lg text-neutral-600 font-bold cursor-pointer font-sans"
                            >
                              Cancel
                            </button>
                          )}
                          <button
                            type="submit"
                            className={`px-4 py-1.5 text-white rounded-lg font-bold shadow-xs cursor-pointer font-sans ${
                              editingSchoolId 
                                ? 'bg-amber-600 border border-amber-700 hover:bg-amber-700' 
                                : 'bg-neutral-900 border border-neutral-950 hover:bg-neutral-800'
                            }`}
                          >
                            {editingSchoolId ? 'Update School' : 'Create School'}
                          </button>
                        </div>
                      </form>
                    </div>

                    {/* School List Table with Search & Status filter */}
                    <div className="md:col-span-2 space-y-4">
                      <div className="flex flex-col sm:flex-row gap-2 justify-between items-center bg-neutral-50 p-3 rounded-xl border border-neutral-200">
                        <div className="relative w-full sm:w-72">
                          <span className="absolute inset-y-0 left-0 flex items-center pl-3 text-neutral-400 pointer-events-none">
                            <Search className="h-4 w-4" />
                          </span>
                          <input
                            type="text"
                            placeholder="Search schools by name, code, contact..."
                            value={schoolSearchQuery}
                            onChange={(e) => setSchoolSearchQuery(e.target.value)}
                            className="w-full pl-9 pr-4 py-1.5 border border-neutral-200 rounded-lg text-xs bg-white focus:outline-none focus:ring-1 focus:ring-neutral-950"
                          />
                        </div>
                        
                        <div className="flex items-center gap-1 bg-neutral-100 p-0.5 rounded-lg border border-neutral-200 text-xs w-full sm:w-auto justify-center">
                          <button
                            type="button"
                            onClick={() => setSchoolStatusFilter('all')}
                            className={`px-3 py-1 rounded-md font-semibold transition-all cursor-pointer ${
                              schoolStatusFilter === 'all' ? 'bg-white text-slate-950 shadow-2xs' : 'text-neutral-500 hover:text-neutral-800'
                            }`}
                          >
                            All ({schools.length})
                          </button>
                          <button
                            type="button"
                            onClick={() => setSchoolStatusFilter('active')}
                            className={`px-3 py-1 rounded-md font-semibold transition-all cursor-pointer ${
                              schoolStatusFilter === 'active' ? 'bg-white text-slate-950 shadow-2xs' : 'text-neutral-500 hover:text-neutral-800'
                            }`}
                          >
                            Active ({schools.filter(s => (s.status || 'active') === 'active').length})
                          </button>
                          <button
                            type="button"
                            onClick={() => setSchoolStatusFilter('inactive')}
                            className={`px-3 py-1 rounded-md font-semibold transition-all cursor-pointer ${
                              schoolStatusFilter === 'inactive' ? 'bg-white text-slate-950 shadow-2xs' : 'text-neutral-500 hover:text-neutral-800'
                            }`}
                          >
                            Inactive ({schools.filter(s => (s.status || 'active') === 'inactive').length})
                          </button>
                        </div>
                      </div>

                      <div className="overflow-x-auto rounded-xl border border-neutral-200 bg-white">
                        <table className="w-full text-left border-collapse text-xs font-sans">
                          <thead>
                            <tr className="bg-neutral-50 text-neutral-500 font-bold border-b border-neutral-200 font-sans">
                              <th className="p-3">School Name</th>
                              <th className="p-3">School Code</th>
                              <th className="p-3">Contact details</th>
                              <th className="p-3">Status</th>
                              <th className="p-3 text-center">Students / Classes</th>
                              <th className="p-3 text-right">Actions</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-neutral-100 font-sans">
                            {(() => {
                              const filtered = schools.filter(sch => {
                                const q = schoolSearchQuery.toLowerCase().trim();
                                const nameMatch = sch.name.toLowerCase().includes(q);
                                const codeMatch = (sch.id || '').toLowerCase().includes(q) || (sch.code || '').toLowerCase().includes(q);
                                const emailMatch = (sch.email || '').toLowerCase().includes(q);
                                const phoneMatch = (sch.phone || '').toLowerCase().includes(q);
                                const addressMatch = (sch.address || '').toLowerCase().includes(q);
                                
                                if (q && !(nameMatch || codeMatch || emailMatch || phoneMatch || addressMatch)) {
                                  return false;
                                }

                                if (schoolStatusFilter !== 'all') {
                                  const status = sch.status || 'active';
                                  if (status !== schoolStatusFilter) return false;
                                }

                                return true;
                              });

                              if (filtered.length === 0) {
                                return (
                                  <tr>
                                    <td colSpan={6} className="p-6 text-center text-neutral-400">
                                      No schools match the current search or filters.
                                    </td>
                                  </tr>
                                );
                              }

                              return filtered.map((sch) => {
                                const count = studentRecords.filter(s => s.schoolId === sch.id).length;
                                const schoolStudents = studentRecords.filter(s => s.schoolId === sch.id);
                                const uniqueClasses = Array.from(new Set(schoolStudents.map(s => s.level || s.department).filter(Boolean)));

                                return (
                                  <tr key={sch.id} className="hover:bg-neutral-50/50">
                                    <td className="p-3">
                                      <div className="flex items-center gap-2">
                                        {sch.logo ? (
                                          <img
                                            src={sch.logo}
                                            alt="School Logo"
                                            className="h-8 w-8 object-cover rounded border border-neutral-200"
                                            referrerPolicy="no-referrer"
                                          />
                                        ) : (
                                          <div className="h-8 w-8 bg-neutral-100 text-neutral-500 rounded border border-neutral-200 flex items-center justify-center font-bold">
                                            🏫
                                          </div>
                                        )}
                                        <div>
                                          <div className="font-semibold text-neutral-900 flex items-center gap-1.5">
                                            <span>{sch.name}</span>
                                            {sch.prefix && (
                                              <span className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-700 text-[9px] font-mono font-bold uppercase border border-slate-200">
                                                {sch.prefix}
                                              </span>
                                            )}
                                          </div>
                                          {sch.address && (
                                            <div className="text-[10px] text-neutral-400 max-w-[150px] truncate" title={sch.address}>
                                              📍 {sch.address}
                                            </div>
                                          )}
                                        </div>
                                      </div>
                                    </td>
                                    <td className="p-3">
                                      <div className="flex items-center gap-1">
                                        <code className="px-1.5 py-0.5 bg-neutral-100 border border-neutral-200 rounded text-neutral-800 font-mono text-[10px] select-all cursor-pointer" title="Copy School Code">
                                          {sch.code || sch.id}
                                        </code>
                                      </div>
                                    </td>
                                    <td className="p-3">
                                      {sch.email && <div className="text-neutral-700">{sch.email}</div>}
                                      {sch.phone && <div className="text-neutral-400 font-mono text-[10px]">{sch.phone}</div>}
                                      {!sch.email && !sch.phone && <span className="text-neutral-400 italic">—</span>}
                                    </td>
                                    <td className="p-3">
                                      {(sch.status || 'active') === 'active' ? (
                                        <span className="px-2 py-0.5 bg-emerald-100 border border-emerald-250 text-emerald-800 text-[9px] font-bold rounded-full uppercase">
                                          Active
                                        </span>
                                      ) : (
                                        <span className="px-2 py-0.5 bg-rose-100 border border-rose-250 text-rose-800 text-[9px] font-bold rounded-full uppercase">
                                          Inactive
                                        </span>
                                      )}
                                    </td>
                                    <td className="p-3 text-center">
                                      <div className="font-bold text-slate-700">{count} students</div>
                                      {uniqueClasses.length > 0 ? (
                                        <div className="text-[9px] text-neutral-400 mt-0.5 flex flex-wrap justify-center gap-0.5 max-w-[160px] mx-auto">
                                          {uniqueClasses.map((cls, idx) => (
                                            <span key={idx} className="bg-slate-50 border border-slate-200 text-slate-600 px-1 rounded">
                                              {cls}
                                            </span>
                                          ))}
                                        </div>
                                      ) : (
                                        <div className="text-[9px] text-neutral-400 italic">No classes yet</div>
                                      )}
                                    </td>
                                    <td className="p-3 text-right space-x-1">
                                      <button
                                        onClick={() => setSelectedSchoolForGrouping(sch.id === selectedSchoolForGrouping ? null : sch.id)}
                                        className={`p-1.5 rounded-md transition-colors cursor-pointer inline-block ${
                                          selectedSchoolForGrouping === sch.id 
                                            ? 'bg-neutral-900 text-white border border-neutral-950 shadow-sm' 
                                            : 'text-neutral-500 hover:text-neutral-950 hover:bg-neutral-100 border border-transparent'
                                        }`}
                                        title="Manage Student Grouping & Registry Alignment"
                                      >
                                        <Users className="h-4 w-4" />
                                      </button>
                                      <button
                                        onClick={() => {
                                          setEditingSchoolId(sch.id);
                                          setEditSchoolName(sch.name);
                                          setEditSchoolAddress(sch.address || '');
                                          setEditSchoolEmail(sch.email || '');
                                          setEditSchoolPhone(sch.phone || '');
                                          setEditSchoolLogo(sch.logo || '');
                                          setEditSchoolPrefix(sch.prefix || '');
                                          setEditSchoolStatus(sch.status || 'active');
                                        }}
                                        className="text-neutral-500 hover:text-neutral-800 transition-colors cursor-pointer inline-block p-1.5 rounded-md hover:bg-neutral-100 border border-transparent"
                                        title="Edit School Details"
                                      >
                                        <Edit className="h-4 w-4" />
                                      </button>
                                      <button
                                        onClick={() => handleDeleteSchool(sch.id, sch.name)}
                                        className="text-rose-500 hover:text-rose-700 transition-colors cursor-pointer inline-block p-1.5 rounded-md hover:bg-neutral-100 border border-transparent"
                                        title="Delete School Classification"
                                      >
                                        <Trash2 className="h-4 w-4" />
                                      </button>
                                    </td>
                                  </tr>
                                );
                              });
                            })()}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  </div>

                  {/* 🎯 STUDENT GROUPING & DEGROUPING MANAGEMENT CONSOLE */}
                  {selectedSchoolForGrouping && (() => {
                    const targetSchool = schools.find(s => s.id === selectedSchoolForGrouping);
                    if (!targetSchool) return null;
                    
                    const assignedStudents = studentRecords.filter(s => s.schoolId === targetSchool.id);
                    const unassignedOrOtherStudents = studentRecords.filter(s => {
                      if (studentGroupingFilter === 'unassigned' && s.schoolId) return false;
                      if (s.schoolId === targetSchool.id && studentGroupingFilter !== 'all') return false;
                      if (studentGroupingSearch.trim()) {
                        const q = studentGroupingSearch.toLowerCase();
                        return (
                          s.fullName.toLowerCase().includes(q) ||
                          s.email.toLowerCase().includes(q) ||
                          (s.studentId && s.studentId.toLowerCase().includes(q))
                        );
                      }
                      return true;
                    });

                    return (
                      <div className="bg-neutral-50 p-5 rounded-2xl border border-neutral-200 space-y-4 animate-fadeIn" id="student-groups-interactive-panel">
                        <div className="flex flex-col sm:flex-row sm:items-center justify-between border-b border-neutral-200 pb-3 gap-2">
                          <div>
                            <span className="text-[10px] font-black tracking-wider text-indigo-600 bg-indigo-50 border border-indigo-200 px-2 py-0.5 rounded-full uppercase">
                              Group Manager Console
                            </span>
                            <h3 className="text-sm font-extrabold text-neutral-950 mt-1 flex items-center gap-1.5">
                              <Users className="h-4 w-4 text-neutral-800" />
                              <span>Partition Alignment: {targetSchool.name}</span>
                            </h3>
                          </div>
                          <button
                            onClick={() => setSelectedSchoolForGrouping(null)}
                            className="text-xs px-2.5 py-1 bg-white border border-neutral-200 hover:bg-neutral-100 font-bold rounded-lg cursor-pointer text-neutral-600 transition"
                          >
                            Close Console
                          </button>
                        </div>

                        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 font-sans">
                          {/* COL 1: Grouped Members (Currently Assigned) */}
                          <div className="lg:col-span-6 bg-white p-4.5 rounded-xl border border-neutral-200 space-y-3">
                            <div className="flex items-center justify-between border-b pb-1.5">
                              <h4 className="text-[11px] font-black text-neutral-700 uppercase tracking-wider">
                                Assigned Students ({assignedStudents.length})
                              </h4>
                            </div>

                            <div className="overflow-y-auto max-h-[300px] divide-y divide-neutral-100 space-y-2 pr-1">
                              {assignedStudents.map(student => (
                                <div key={student.id} className="py-2.5 flex items-center justify-between transition hover:bg-neutral-50/50 rounded-lg px-2">
                                  <div className="space-y-0.5 min-w-0 pr-2">
                                    <div className="font-bold text-xs text-neutral-900 truncate">{student.fullName}</div>
                                    <div className="text-[10px] text-neutral-400 font-mono truncate">{student.email}</div>
                                    <div className="text-[9px] text-neutral-500 font-sans truncate">ID: {student.studentId} • {student.level} • {student.department}</div>
                                  </div>
                                  <button
                                    onClick={() => handleDegroupStudent(student.id, student.email, targetSchool.name)}
                                    className="text-rose-600 hover:text-white hover:bg-rose-600 border border-rose-100 hover:border-rose-600 px-2 py-1 text-[10px] font-bold rounded-md cursor-pointer transition shrink-0 font-sans"
                                  >
                                    Degroup
                                  </button>
                                </div>
                              ))}

                              {assignedStudents.length === 0 && (
                                <div className="text-center py-12 text-neutral-400 text-xs font-sans leading-relaxed">
                                  No students grouped under this school yet. Use the grouping candidate pool panel to align your academic registry.
                                </div>
                              )}
                            </div>
                          </div>

                          {/* COL 2: Grouping / Assignment candidate pool */}
                          <div className="lg:col-span-6 bg-white p-4.5 rounded-xl border border-neutral-200 space-y-3">
                            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b pb-1.5">
                              <h4 className="text-[11px] font-black text-neutral-700 uppercase tracking-wider">
                                Candidate Selection Pool ({unassignedOrOtherStudents.length})
                              </h4>
                              <div className="flex items-center bg-neutral-100 p-0.5 rounded-lg border border-neutral-200 gap-1 text-[10px]">
                                <button
                                  type="button"
                                  onClick={() => setStudentGroupingFilter('unassigned')}
                                  className={`px-2 py-0.5 rounded-md font-bold transition-all cursor-pointer ${
                                    studentGroupingFilter === 'unassigned' 
                                      ? 'bg-neutral-900 text-white shadow-xs' 
                                      : 'text-neutral-500 hover:text-neutral-800'
                                  }`}
                                >
                                  Unassigned
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setStudentGroupingFilter('all')}
                                  className={`px-2 py-0.5 rounded-md font-bold transition-all cursor-pointer ${
                                    studentGroupingFilter === 'all' 
                                      ? 'bg-neutral-900 text-white shadow-xs' 
                                      : 'text-neutral-500 hover:text-neutral-800'
                                  }`}
                                >
                                  All Students
                                </button>
                              </div>
                            </div>

                            {/* Candidate Pool Search */}
                            <div className="relative">
                              <input
                                type="text"
                                value={studentGroupingSearch}
                                onChange={(e) => setStudentGroupingSearch(e.target.value)}
                                placeholder="Search candidate by name, ID or email..."
                                className="w-full text-xs pl-3 pr-8 py-2 border border-neutral-200 rounded-lg outline-hidden focus:border-neutral-500 bg-neutral-50/50 focus:bg-white transition"
                              />
                              {studentGroupingSearch && (
                                <button 
                                  onClick={() => setStudentGroupingSearch('')}
                                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-neutral-400 hover:text-neutral-600 text-xs font-bold"
                                >
                                  ✕
                                </button>
                              )}
                            </div>

                            <div className="overflow-y-auto max-h-[250px] divide-y divide-neutral-100 space-y-2 pr-1">
                              {unassignedOrOtherStudents.map(student => (
                                <div key={student.id} className="py-2.5 flex items-center justify-between transition hover:bg-neutral-50/50 rounded-lg px-2">
                                  <div className="space-y-0.5 min-w-0 pr-2">
                                    <div className="font-bold text-xs text-neutral-900 flex items-center gap-1.5 truncate">
                                      <span>{student.fullName}</span>
                                      {student.schoolId === targetSchool.id ? (
                                        <span className="text-[8px] bg-emerald-100 text-emerald-800 border border-emerald-250 px-1 py-0.2 rounded font-bold">
                                          Grouped (Current)
                                        </span>
                                      ) : student.schoolName ? (
                                        <span className="text-[8px] bg-indigo-50 text-indigo-700 border border-indigo-200 px-1 py-0.2 rounded font-normal truncate">
                                          Grouped ({student.schoolName})
                                        </span>
                                      ) : (
                                        <span className="text-[8px] bg-amber-50 text-amber-700 border border-amber-200 px-1 py-0.2 rounded font-normal">
                                          Unassigned
                                        </span>
                                      )}
                                    </div>
                                    <div className="text-[10px] text-neutral-400 font-mono truncate">{student.email}</div>
                                    <div className="text-[9px] text-neutral-500 font-sans truncate">ID: {student.studentId} • {student.level} • {student.department}</div>
                                  </div>
                                  {student.schoolId === targetSchool.id ? (
                                    <span className="text-[10px] text-emerald-700 font-extrabold shrink-0 bg-emerald-50 border border-emerald-200 px-2.5 py-1 rounded-md">
                                      Assigned ✓
                                    </span>
                                  ) : (
                                    <button
                                      onClick={() => handleGroupStudent(student.id, student.email, targetSchool.id, targetSchool.name)}
                                      className="text-neutral-900 bg-neutral-50 border border-neutral-200 hover:bg-neutral-950 hover:text-white hover:border-neutral-950 px-2.5 py-1 text-[10px] font-bold rounded-md cursor-pointer transition shrink-0 font-sans"
                                    >
                                      {student.schoolId ? 'Move here' : 'Group (+)'}
                                    </button>
                                  )}
                                </div>
                              ))}

                              {unassignedOrOtherStudents.length === 0 && (
                                <div className="text-center py-12 text-neutral-400 text-xs font-sans">
                                  No candidate students match current criteria.
                                </div>
                              )}
                            </div>
                          </div>
                        </div>
                      </div>
                    );
                  })()}
                </div>

                {/* 📁 SYSTEM EXAM SUBMISSIONS ARCHIVE (PURGE DESK) */}
                <div className="bg-white p-6 rounded-2xl border border-neutral-200 shadow-sm space-y-4">
                  <div>
                    <h2 className="text-sm font-extrabold text-neutral-950 border-b pb-2 uppercase tracking-wide flex items-center gap-2">
                      <Trash2 className="h-4 w-4 text-rose-600 inline" />
                      <span>📁 Complete System Submissions Archive (Purge Desk)</span>
                    </h2>
                    <p className="text-neutral-500 text-xs mt-1 leading-normal font-sans">
                      Super Administrator exclusive tool to wipe student results, reset examination attempts, or delete invalid compliance submissions.
                    </p>
                  </div>

                  {(() => {
                    const filteredSubmissions = results.filter((res) => {
                      if (!submissionsSearchQuery) return true;
                      const q = submissionsSearchQuery.toLowerCase();
                      return (
                        (res.studentName || '').toLowerCase().includes(q) ||
                        (res.studentId || '').toLowerCase().includes(q) ||
                        (res.examTitle || '').toLowerCase().includes(q) ||
                        (res.examId || '').toLowerCase().includes(q)
                      );
                    });

                    if (results.length === 0) {
                      return (
                        <div className="text-center py-8 text-neutral-400 text-xs font-mono">
                          No student results or active submittals exist in the central database schema.
                        </div>
                      );
                    }

                    return (
                      <div className="space-y-4">
                        <div className="relative">
                          <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-neutral-400" />
                          <input
                            type="text"
                            value={submissionsSearchQuery}
                            onChange={(e) => setSubmissionsSearchQuery(e.target.value)}
                            placeholder="Search submissions by student name, ID/email, exam title or exam ID..."
                            className="w-full text-xs pl-9 pr-9 py-2 border border-neutral-200 rounded-lg outline-hidden focus:border-neutral-500 bg-neutral-50/50 focus:bg-white transition"
                          />
                          {submissionsSearchQuery && (
                            <button 
                              onClick={() => setSubmissionsSearchQuery('')}
                              className="absolute right-3 top-1/2 -translate-y-1/2 text-neutral-400 hover:text-neutral-600 cursor-pointer"
                            >
                              <X className="h-4 w-4" />
                            </button>
                          )}
                        </div>

                        {filteredSubmissions.length === 0 ? (
                          <div className="text-center py-12 text-neutral-400 text-xs font-sans border border-dashed border-neutral-200 rounded-xl">
                            No submissions match "{submissionsSearchQuery}"
                          </div>
                        ) : (
                          <div className="overflow-x-auto rounded-xl border border-neutral-200">
                            <table className="w-full text-left border-collapse text-xs font-sans">
                              <thead>
                                <tr className="bg-neutral-50 text-neutral-500 font-bold border-b border-neutral-200">
                                  <th className="p-3">Student Particulars</th>
                                  <th className="p-3">Examination Detail</th>
                                  <th className="p-3">Score Achieved</th>
                                  <th className="p-3">Submission Timestamp</th>
                                  <th className="p-3 text-right">Delete Action</th>
                                </tr>
                              </thead>
                              <tbody className="divide-y divide-neutral-100 bg-white">
                                {filteredSubmissions.map((res) => (
                                  <tr key={res.id || res.id} className="hover:bg-neutral-50/50">
                                    <td className="p-3">
                                      <div className="font-bold text-neutral-900">{res.studentName}</div>
                                      <div className="text-[10px] text-neutral-400 font-mono mt-0.5">{res.studentId}</div>
                                    </td>
                                    <td className="p-3">
                                      <div className="font-semibold text-neutral-800">{res.examTitle}</div>
                                      <div className="text-[10px] text-neutral-400 font-mono mt-0.5">Exam ID: {res.examId}</div>
                                    </td>
                                    <td className="p-3">
                                      <span className={`font-extrabold px-1.5 py-0.5 rounded text-[10px] ${res.passed ? 'bg-emerald-50 text-emerald-700 border border-emerald-150' : 'bg-rose-50 text-rose-700 border border-rose-150'}`}>
                                        {res.score} / {res.maxScore} ({res.percentage.toFixed(1)}%)
                                      </span>
                                    </td>
                                    <td className="p-3 text-neutral-500 font-mono">
                                      {res.submittedAt ? new Date(res.submittedAt).toLocaleString() : 'N/A'}
                                    </td>
                                    <td className="p-3 text-right">
                                      <button
                                        onClick={() => handleDeleteSubmission(res.id || '', res.studentName)}
                                        className="text-rose-500 hover:text-rose-700 hover:bg-rose-50 p-1.5 rounded-lg border border-neutral-100 cursor-pointer inline-block transition"
                                        title="Permanently Expunge Submission"
                                      >
                                        <Trash2 className="h-4 w-4" />
                                      </button>
                                    </td>
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          </div>
                        )}
                      </div>
                    );
                  })()}
                </div>

                {/* 💾 CBT PLATFORM DATA ARCHIVAL CENTER (SYSTEM SNAPSHOTS) */}
                <div className="bg-white p-6 rounded-2xl border border-neutral-200 shadow-sm space-y-6 animate-fadeIn" id="super-admin-backup-area">
                  <div>
                    <h2 className="text-sm font-extrabold text-neutral-950 border-b pb-2 uppercase tracking-wide flex items-center gap-2">
                      <Database className="h-4 w-4 text-emerald-600 inline pb-0.5" />
                      <span>💾 CBT Platform Data Archival Center (System Snapshots)</span>
                    </h2>
                    <p className="text-neutral-500 text-xs mt-1 leading-normal font-sans">
                      Super Administrator exclusive terminal to compile-down database collections into raw exchangeable files, or checkpoint snapshots on secure servers.
                    </p>
                  </div>

                  <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                    {/* Left Panel: Create Backup */}
                    <div className="bg-slate-50 p-4 rounded-xl border border-slate-200/60 space-y-4">
                      <h3 className="text-xs font-bold text-slate-800 uppercase tracking-widest font-mono">Create Backup Restore Point</h3>
                      <p className="text-[11px] text-slate-500 font-sans leading-relaxed">
                        Backups bundle schools, credentials, profiles, examination structures with questions, and attendance registers. This is completely safe and non-blocking.
                      </p>
                      
                      <div className="space-y-2">
                        <label className="text-[10px] font-bold text-slate-600 uppercase tracking-wide block">Snapshot Memo / Description</label>
                        <input
                          type="text"
                          value={backupDescription}
                          onChange={(e) => setBackupDescription(e.target.value)}
                          placeholder="e.g. Pre-Exam Session Archive, Post Academic Promotion"
                          className="w-full text-xs font-sans p-2 bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-1 focus:ring-emerald-500"
                        />
                      </div>

                      <div className="flex flex-col sm:flex-row gap-2 pt-1">
                        <button
                          onClick={handleBackupLocally}
                          disabled={isBackingUp || isRestoring}
                          className="sm:flex-1 bg-slate-900 text-white font-extrabold text-xs py-2 px-3 rounded-lg border border-transparent hover:bg-slate-800 transition flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
                        >
                          <Download className="h-3.5 w-3.5" />
                          <span>Backup Locally (JSON)</span>
                        </button>
                        <button
                          onClick={handleBackupOnline}
                          disabled={isBackingUp || isRestoring}
                          className="sm:flex-1 bg-emerald-600 text-white font-extrabold text-xs py-2 px-3 rounded-lg border border-transparent hover:bg-emerald-500 transition flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
                        >
                          <RefreshCw className={`h-3.5 w-3.5 ${isBackingUp ? 'animate-spin' : ''}`} />
                          <span>{isBackingUp ? 'Saving Snapshot...' : 'Backup Online (Cloud)'}</span>
                        </button>
                      </div>

                      <div className="pt-2 border-t border-slate-200/80 space-y-2">
                        <button
                          type="button"
                          onClick={handleRestoreCanonicalDatabase}
                          disabled={isBackingUp || isRestoring}
                          className="w-full bg-indigo-600 text-white font-extrabold text-xs py-2.5 px-3 rounded-lg hover:bg-indigo-500 transition flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
                        >
                          <Database className="h-3.5 w-3.5" />
                          <span>{isRestoring ? 'Restoring Missing Records...' : 'Restore Missing Platform Records (Exams, Students, Questions, Certificates)'}</span>
                        </button>
                        <p className="text-[10px] text-slate-500 leading-relaxed">
                          Safely inserts any missing exams, questions, students, certificates, schools, and results without overwriting existing data.
                        </p>
                        {restoreMsg && (
                          <div className="p-2.5 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-800 text-[11px] font-semibold">
                            {restoreMsg}
                          </div>
                        )}
                        {restoreError && (
                          <div className="p-2.5 rounded-lg bg-rose-50 border border-rose-200 text-rose-700 text-[11px] font-semibold">
                            {restoreError}
                          </div>
                        )}
                      </div>
                    </div>

                    {/* Right Panel: Available Online Checkpoints */}
                    <div className="bg-slate-50 p-4 rounded-xl border border-slate-200/60 space-y-4 flex flex-col justify-between">
                      <div className="space-y-3">
                        <h3 className="text-xs font-bold text-slate-800 uppercase tracking-widest font-mono">Cloud-stashed Restore Points</h3>
                        
                        {cloudBackups.length === 0 ? (
                          <div className="text-center py-8 text-slate-400 text-xs font-mono bg-white rounded-lg border border-slate-200">
                            No cloud restore checkpoints archived yet.
                          </div>
                        ) : (
                          <div className="max-h-[220px] overflow-y-auto space-y-2 pr-1">
                            {cloudBackups.map((bk) => (
                              <div key={bk.id} className="bg-white p-2.5 rounded-lg border border-slate-200 text-xs flex justify-between items-start gap-2 shadow-2xs hover:shadow-xs transition">
                                <div className="space-y-0.5 min-w-0">
                                  <div className="font-bold text-slate-800 truncate" title={bk.description}>{bk.description}</div>
                                  <div className="text-[10px] text-slate-400 font-mono">
                                    {bk.timestamp ? new Date(bk.timestamp).toLocaleString() : 'N/A'}
                                  </div>
                                  <div className="flex flex-wrap gap-1 mt-1 text-[9px] font-mono font-bold text-neutral-500">
                                    <span className="bg-slate-100 px-1 py-0.5 rounded">Exams: {bk.totals?.exams || 0}</span>
                                    <span className="bg-slate-100 px-1 py-0.5 rounded">Users: {bk.totals?.users || 0}</span>
                                    <span className="bg-slate-100 px-1 py-0.5 rounded">QA: {bk.totals?.ai_qa || 0}</span>
                                  </div>
                                </div>

                                <div className="flex gap-1 shrink-0">
                                  <button
                                    onClick={async () => {
                                      if (!bk.payload) {
                                        alert("Backup payload is missing or invalid.");
                                        return;
                                      }
                                      if (confirm(`⚠️ CRITICAL CONFORMANCE ADVISORY: Restoring this backup will overwrite current schedules and users database with snapshots from ${new Date(bk.timestamp).toLocaleString()}. Do you wish to proceed?`)) {
                                        try {
                                          const parsed = JSON.parse(bk.payload);
                                          await restoreBackupPayload(parsed);
                                        } catch (e: any) {
                                          alert("Failed to parse backup payload: " + e.message);
                                        }
                                      }
                                    }}
                                    disabled={isRestoring || isBackingUp}
                                    className="bg-sky-50 text-sky-700 font-bold border border-sky-200 rounded px-2 py-1 text-[10px] hover:bg-sky-100 transition cursor-pointer disabled:opacity-50"
                                    title="Restore Snapshot to Website"
                                  >
                                    Restore
                                  </button>
                                  <button
                                    onClick={() => handleDeleteBackup(bk.id)}
                                    disabled={isRestoring || isBackingUp}
                                    className="text-rose-600 hover:text-white hover:bg-rose-500 border border-slate-200 hover:border-transparent rounded p-1 transition cursor-pointer disabled:opacity-50"
                                    title="Prune Backup"
                                  >
                                    <Trash2 className="h-3 w-3" />
                                  </button>
                                </div>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    </div>
                  </div>

                  {restoreProgress.length > 0 && (
                    <div className="p-3 bg-slate-900 text-slate-300 font-mono text-[10px] rounded-lg border border-slate-950 space-y-1.5 shadow-inner">
                      <div className="flex justify-between items-center text-slate-400 uppercase font-black tracking-widest text-[9px]">
                        <span>System Recovery Log</span>
                        {isRestoring ? (
                          <span className="animate-pulse text-sky-400">Restoration in progress...</span>
                        ) : (
                          <span className="text-emerald-500">Operation Terminated</span>
                        )}
                      </div>
                      <div className="max-h-[160px] overflow-y-auto space-y-0.5 pr-1 divide-y divide-slate-800/40">
                        {restoreProgress.map((p, idx) => (
                          <div key={idx} className="py-0.5 font-mono">{p}</div>
                        ))}
                      </div>
                    </div>
                  )}

                  {recoveryReport && (
                    <div className="p-4 bg-slate-50 rounded-xl border border-slate-200 space-y-3" id="super-admin-recovery-report">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-black text-slate-800 uppercase tracking-wider">
                          Latest Production Recovery Report ({recoveryReport.existingTableCount ?? 0} Tables)
                        </span>
                        <button
                          type="button"
                          onClick={fetchRecoveryReport}
                          className="text-[11px] font-bold text-indigo-600 hover:underline cursor-pointer"
                        >
                          Refresh Audit
                        </button>
                      </div>
                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-[11px] font-mono">
                        <div className="p-2 bg-white rounded-lg border border-slate-200">
                          <div className="text-slate-400 text-[10px]">D1 Binding / DB</div>
                          <div className="font-bold text-slate-900 truncate">{recoveryReport.database?.binding} &bull; {recoveryReport.database?.connected ? 'OK' : 'ERR'}</div>
                        </div>
                        <div className="p-2 bg-white rounded-lg border border-slate-200">
                          <div className="text-slate-400 text-[10px]">R2 Binding / Objects</div>
                          <div className="font-bold text-slate-900 truncate">{recoveryReport.storage?.binding} &bull; {recoveryReport.storage?.r2ObjectCount ?? 0} files</div>
                        </div>
                        <div className="p-2 bg-white rounded-lg border border-slate-200">
                          <div className="text-slate-400 text-[10px]">Recovered / Skipped</div>
                          <div className="font-bold text-slate-900">{recoveryReport.recoveredRecordsCount ?? 0} / {recoveryReport.skippedDuplicatesCount ?? 0}</div>
                        </div>
                        <div className="p-2 bg-white rounded-lg border border-slate-200">
                          <div className="text-slate-400 text-[10px]">Checkpoint ID</div>
                          <div className="font-bold text-slate-900 truncate">{recoveryReport.backupCheckpointId || 'N/A'}</div>
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* 🪪 Student ID Card Viewer Modal with scan-ready Barcode */}
            {selectedStudentForIdCard && (
              <div className="fixed inset-0 z-55 overflow-y-auto bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4 shadow-2xl animate-fadeIn" id="admin-id-card-modal">
                <div className="bg-white rounded-3xl border border-slate-200 shadow-2xl max-w-4xl w-full overflow-hidden flex flex-col p-6 md:p-8 space-y-6 relative max-h-[92vh]">
                  {/* Modal Header */}
                  <div className="flex justify-between items-center pb-4 border-b border-neutral-100">
                    <div>
                      <span className="text-[10px] font-mono font-bold tracking-widest text-slate-400 uppercase">OFFICIAL REGISTRY OFFICE</span>
                      <h3 className="font-extrabold text-slate-800 text-sm flex items-center gap-2">
                        <span>🪪 Dynamic Student ID Card Badge Replica</span>
                      </h3>
                    </div>
                    <button 
                      onClick={() => setSelectedStudentForIdCard(null)}
                      className="p-1 px-3 border border-slate-200 hover:bg-slate-50 text-xs rounded-lg text-slate-500 font-bold transition cursor-pointer"
                    >
                      Close ×
                    </button>
                  </div>

                  {/* ID Card Dual mockups */}
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-8 py-2 overflow-y-auto pr-1">
                    {/* Front side of plastic badge */}
                    <div className="space-y-2">
                      <span className="text-[10px] font-mono font-bold text-neutral-400 block tracking-wider text-center uppercase">Badge Front View</span>
                      <div className="bg-slate-50 border border-slate-200 rounded-2xl overflow-hidden shadow-md flex flex-col h-[320px] relative select-none">
                        {/* Header banner */}
                        <div className="bg-slate-900 p-3 flex items-center justify-between border-b border-slate-800">
                          <div className="flex items-center gap-2">
                            <img 
                              src={logoUrl} 
                              alt="Logo" 
                              className="h-8 w-8 object-contain bg-white rounded-full p-0.5"
                              referrerPolicy="no-referrer"
                            />
                            <div>
                              <div className="text-[8px] font-black text-white tracking-widest leading-none uppercase">TONYGISTS SMART TEST HUB</div>
                              <span className="text-[6px] font-bold text-emerald-400 leading-none block font-mono">
                                {selectedStudentForIdCard.schoolName ? `🏫 ${selectedStudentForIdCard.schoolName.toUpperCase()}` : 'CBT PORTAL ACADEMY'}
                              </span>
                            </div>
                          </div>
                          <span className="bg-emerald-500 text-white text-[7px] font-black px-1.5 py-0.5 rounded uppercase tracking-wider">
                            ACTIVE
                          </span>
                        </div>

                        {/* ID Body */}
                        <div className="p-4 flex-1 flex gap-4">
                          {/* Passport Photo */}
                          <div className="w-24 space-y-1.5 flex-shrink-0 flex flex-col justify-start">
                            {selectedStudentForIdCard.passportPhoto ? (
                              <img 
                                src={selectedStudentForIdCard.passportPhoto} 
                                alt="Student Photo" 
                                className="w-24 h-24 object-cover rounded-lg border border-slate-200 bg-white"
                                referrerPolicy="no-referrer"
                              />
                            ) : (
                              <div className="w-24 h-24 bg-slate-200 rounded-lg flex flex-col items-center justify-center text-slate-400 text-[10px] border border-dashed border-slate-300">
                                <span>📷 No Photo</span>
                              </div>
                            )}
                            <div className="border border-emerald-500/10 bg-emerald-50 rounded-md py-0.5 text-[7px] text-center font-bold text-emerald-800 tracking-wide">
                              ✓ VERIFIED
                            </div>
                            {selectedStudentForIdCard.signature ? (
                              <div className="border border-slate-200/60 bg-white rounded-md p-1 flex flex-col items-center justify-center h-10 select-none">
                                <img 
                                  src={selectedStudentForIdCard.signature} 
                                  alt="Signature" 
                                  className="h-6 max-w-full object-contain"
                                  referrerPolicy="no-referrer"
                                />
                                <span className="text-[5px] text-slate-400 font-bold uppercase font-mono tracking-wider leading-none mt-0.5">STUDENT SIG</span>
                              </div>
                            ) : (
                              <div className="border border-dashed border-slate-200 bg-slate-50 rounded-md p-1 flex items-center justify-center h-10 select-none">
                                <span className="text-[5px] text-slate-400 font-bold uppercase font-mono italic">NO SIG</span>
                              </div>
                            )}
                          </div>

                          {/* Details */}
                          <div className="flex-1 space-y-2 text-slate-800">
                            <div>
                              <span className="text-[6px] font-extrabold text-neutral-400 block uppercase font-mono font-sans">Student full name</span>
                              <div className="font-extrabold text-slate-900 text-[13px] leading-tight limit-lines">
                                {selectedStudentForIdCard.fullName.toUpperCase()}
                              </div>
                            </div>

                            <div className="grid grid-cols-2 gap-1.5 text-[8px] font-medium leading-tight">
                              <div>
                                <span className="text-[6px] font-extrabold text-neutral-400 block uppercase font-mono">Student ID</span>
                                <span className="font-bold text-slate-900 font-mono text-[9px]">{selectedStudentForIdCard.studentId}</span>
                              </div>
                              <div>
                                <span className="text-[6px] font-extrabold text-neutral-400 block uppercase font-mono">DOB</span>
                                <span className="font-semibold text-slate-700 font-mono">{selectedStudentForIdCard.dob}</span>
                              </div>
                              <div>
                                <span className="text-[6px] font-extrabold text-neutral-400 block uppercase font-mono">Department</span>
                                <span className="font-bold text-slate-700 truncate block max-w-[100px]">{selectedStudentForIdCard.department}</span>
                              </div>
                              <div>
                                <span className="text-[6px] font-extrabold text-neutral-400 block uppercase font-mono">Academic Class</span>
                                <span className="font-bold text-slate-700 truncate block max-w-[110px] leading-tight" title={selectedStudentForIdCard.level}>{selectedStudentForIdCard.level}</span>
                              </div>
                            </div>

                            {selectedStudentForIdCard.schoolName && (
                              <div className="bg-slate-100/70 p-1.5 rounded-lg border border-slate-200/50">
                                <span className="text-[5.5px] font-extrabold text-indigo-600 block uppercase font-mono">Affiliated Registry Division</span>
                                <span className="font-extrabold text-slate-900 text-[8px] truncate block max-w-[185px]">
                                  🏫 {selectedStudentForIdCard.schoolName}
                                </span>
                              </div>
                            )}

                            <div>
                              <span className="text-[6px] font-extrabold text-neutral-400 block uppercase font-mono">Official Email</span>
                              <span className="font-semibold text-slate-800 text-[8px] break-all font-mono leading-none">{selectedStudentForIdCard.email}</span>
                            </div>
                          </div>
                        </div>

                        {/* Visual accent */}
                        <div className="h-1 bg-gradient-to-r from-teal-500 via-emerald-500 to-indigo-500"></div>
                      </div>
                    </div>

                    {/* Back side of plastic badge */}
                    <div className="space-y-2">
                      <span className="text-[10px] font-mono font-bold text-neutral-400 block tracking-wider text-center uppercase">Badge Back View</span>
                      <div className="bg-slate-50 border border-slate-200 rounded-2xl overflow-hidden shadow-md flex flex-col h-[320px] relative select-none justify-between">
                        {/* Upper Section */}
                        <div className="p-4 space-y-3">
                          <div className="text-[7px] text-slate-400 font-bold uppercase tracking-widest font-mono text-center">
                            Verification & Compliance Card
                          </div>

                          {/* Emergency and Signature layout */}
                          <div className="grid grid-cols-2 gap-2">
                            <div className="p-2 bg-slate-150 rounded-lg border border-slate-200 text-[8px] space-y-1">
                              <span className="text-[6px] text-neutral-400 uppercase font-bold tracking-wider font-mono block">Kin Emergency Contact</span>
                              <div className="font-bold text-slate-800 truncate">{selectedStudentForIdCard.emergencyName}</div>
                              <div className="text-slate-500 font-mono text-[7px] truncate">{selectedStudentForIdCard.emergencyPhone}</div>
                            </div>

                            <div className="p-2 bg-slate-150 rounded-lg border border-slate-200 text-[8px] flex flex-col justify-between">
                              <span className="text-[6px] text-neutral-400 uppercase font-bold tracking-wider font-mono block">Student Signature</span>
                              {selectedStudentForIdCard.signature ? (
                                <img 
                                  src={selectedStudentForIdCard.signature} 
                                  alt="Student Signature" 
                                  className="h-6 object-contain mx-auto"
                                  referrerPolicy="no-referrer"
                                />
                              ) : (
                                <span className="text-[6px] text-slate-400 font-bold uppercase font-mono italic text-center block my-auto">No Signature</span>
                              )}
                            </div>
                          </div>

                          <div className="p-2 bg-slate-150 rounded-lg border border-slate-200 text-[8px] space-y-1 font-mono">
                            <span className="text-[6px] text-neutral-400 uppercase font-bold tracking-wider font-mono">Permanence Residence</span>
                            <p className="text-[7.5px] text-slate-505 leading-tight block truncate" title={selectedStudentForIdCard.address}>
                              {selectedStudentForIdCard.address}
                            </p>
                          </div>

                          <div className="text-[6.5px] text-slate-400 font-sans leading-normal text-center pt-1 border-t border-slate-200/60 font-medium">
                            This card is the property of the issuing CBT Portal Academy. It is strictly non-transferable and must be presented on demand during academic sessions or evaluations.
                          </div>
                        </div>

                        {/* Bottom barcode segment */}
                        <div className="bg-slate-100/60 p-4 border-t border-slate-200 w-full flex flex-col items-center justify-center">
                          <StudentBarcode value={selectedStudentForIdCard.studentId || 'N/A'} className="!p-1.5 !rounded-xl !bg-white border border-slate-200 w-full max-w-[180px]" />
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* Actions Area */}
                  <div className="flex flex-col sm:flex-row justify-between items-center gap-3 pt-4 border-t border-neutral-150">
                    <div className="flex items-center gap-2">
                      {(() => {
                        const isCardEditable = (() => {
                          if (selectedStudentForIdCard.idCardEditLocked) return false;
                          if (selectedStudentForIdCard.idCardEditExpiresAt) {
                            const exp = new Date(selectedStudentForIdCard.idCardEditExpiresAt).getTime();
                            if (!isNaN(exp)) return exp > Date.now();
                          }
                          if (selectedStudentForIdCard.createdAt) {
                            const created = new Date(selectedStudentForIdCard.createdAt).getTime();
                            if (!isNaN(created)) return (created + 24 * 60 * 60 * 1000) > Date.now();
                          }
                          return false;
                        })();

                        return isCardEditable ? (
                          <button
                            onClick={() => handleLockStudentIdCard(selectedStudentForIdCard)}
                            className="px-4 py-2 border border-amber-300 bg-amber-50 hover:bg-amber-100 text-amber-900 font-bold rounded-xl text-xs flex items-center gap-1.5 transition cursor-pointer shadow-xs"
                          >
                            <span>🔒 Lock ID Card Editing</span>
                          </button>
                        ) : (
                          <button
                            onClick={() => handleUnlockStudentIdCard(selectedStudentForIdCard)}
                            className="px-4 py-2 border border-emerald-300 bg-emerald-50 hover:bg-emerald-100 text-emerald-900 font-bold rounded-xl text-xs flex items-center gap-1.5 transition cursor-pointer shadow-xs"
                          >
                            <span>🔓 Unlock 24h Edit Window</span>
                          </button>
                        );
                      })()}
                    </div>

                    <div className="flex items-center gap-3 w-full sm:w-auto">
                      <button
                        onClick={() => handleAdminDownloadPdfCard(selectedStudentForIdCard)}
                        className="w-full sm:w-auto px-5 py-2.5 bg-neutral-950 hover:bg-neutral-850 text-white font-extrabold rounded-xl text-xs flex items-center justify-center gap-2 transition-all cursor-pointer shadow-sm hover:scale-[1.01]"
                      >
                        <span>🖨️ Download Certified PDF ID Card</span>
                      </button>
                      <button
                        onClick={() => window.print()}
                        className="w-full sm:w-auto px-5 py-2.5 border border-slate-200 hover:bg-slate-50 text-slate-700 font-bold rounded-xl text-xs flex items-center justify-center gap-2 transition cursor-pointer"
                      >
                        <span>📠 Document Sheet Print</span>
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            )}

            {/* 13. Real-Time Classroom Monitor Section */}
            {activeTab === 'classroomMonitor' && (
              <AdminClassroomMonitor adminUser={adminUser} schools={schools} />
            )}

            {/* 14. Cloudflare R2 Object Storage & Migration Terminal */}
            {activeTab === 'r2Storage' && isSuperAdminEmail(adminUser.email) && (
              <div className="space-y-6 animate-fadeIn" id="r2-storage-viewport">
                <R2StorageMigrationPanel adminEmail={adminUser.email} />
              </div>
            )}

            {/* 15. School Fees & Bursary Management Panel */}
            {activeTab === 'schoolFees' && isSuperAdminEmail(adminUser.email) && (
              <div className="space-y-6 animate-fadeIn" id="school-fees-viewport">
                <AdminSchoolFeesPanel adminEmail={adminUser.email} />
              </div>
            )}

            {/* 16. Tonygists Smart Countdown Manager */}
            {activeTab === 'countdowns' && (
              <div className="space-y-6 animate-fadeIn" id="countdown-manager-viewport">
                <CountdownManager adminUser={adminUser} />
              </div>
            )}

            {/* 17. Dynamic Promotional Popup Management */}
            {activeTab === 'popups' && (
              <div className="space-y-6 animate-fadeIn" id="popup-manager-viewport">
                <PopupManager adminUser={adminUser} />
              </div>
            )}
          </div>
        )}

        {/* Footer Status Bar with active DB metrics */}
        <footer className="min-h-8 py-1.5 bg-slate-100 border-t border-slate-200 flex flex-col sm:flex-row items-center justify-between gap-1 sm:gap-4 px-3 sm:px-6 text-[10px] text-slate-500 flex-shrink-0 text-center sm:text-left">
          <div className="flex flex-wrap items-center justify-center sm:justify-start gap-x-3 gap-y-0.5">
            <span className="flex items-center whitespace-nowrap">
              <span className={`w-1.5 h-1.5 rounded-full mr-1.5 shrink-0 ${dbSyncWarning || restoreError || backendHealthOk === false ? 'bg-amber-500' : 'bg-green-500 animate-pulse'}`}></span>
              <span>{dbSyncWarning || restoreError || backendHealthOk === false ? 'Database Sync Interrupted' : 'DB Connection: Optimal'}</span>
            </span>
            <span className="whitespace-nowrap">{dbSyncWarning || backendHealthOk === false ? 'Awaiting API Recovery' : 'Sync: Live'}</span>
          </div>
          <div className="leading-snug pr-0 sm:pr-14">
            Tonygists Smart Test Hub (STH) • © Tonygists Media and Tech Hub
          </div>
        </footer>

        {/* 13. INDIVIDUAL CANDIDATE PROFILE INSPECTOR MODAL */}
        {inspectingSession && (
          <div className="fixed inset-0 bg-slate-900/40 backdrop-blur-xs flex items-center justify-center p-4 z-50 animate-fadeIn font-sans">
            <div className="bg-white rounded-2xl max-w-lg w-full overflow-hidden shadow-2xl border border-slate-150 relative animate-scaleIn flex flex-col max-h-[90vh]">
              {/* Header */}
              <div className="p-4 border-b border-slate-100 bg-slate-50 flex justify-between items-center">
                <div className="flex items-center gap-2">
                  <span className="relative flex h-2 w-2">
                    <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75"></span>
                    <span className="relative inline-flex rounded-full h-2 w-2 bg-emerald-500"></span>
                  </span>
                  <span className="text-xs font-black text-indigo-950 uppercase tracking-wider">Candidate Verification Card</span>
                </div>
                <button
                  type="button"
                  onClick={() => setInspectingSession(null)}
                  className="p-1 rounded-md text-slate-400 hover:text-slate-600 hover:bg-slate-100 cursor-pointer text-sm font-bold w-6 h-6 flex items-center justify-center border border-slate-200 bg-white"
                >
                  ✕
                </button>
              </div>

              {/* Profile Info Card */}
              <div className="p-6 overflow-y-auto space-y-6 flex-1 text-slate-700 text-xs text-left">
                <div className="flex flex-col sm:flex-row items-center gap-4 border-b border-slate-100 pb-5">
                  {inspectingSession.bioRecord?.passportPhoto ? (
                    <img
                      src={inspectingSession.bioRecord.passportPhoto}
                      alt="Passport Photo"
                      className="h-20 w-20 object-cover rounded-xl border border-slate-200 bg-slate-50 shadow-sm flex-shrink-0"
                      referrerPolicy="no-referrer"
                    />
                  ) : (
                    <div className="h-20 w-20 rounded-xl border border-slate-250 bg-slate-100 flex items-center justify-center font-bold text-lg text-slate-400 flex-shrink-0">
                      {inspectingSession.sess.name.substring(0, 2).toUpperCase()}
                    </div>
                  )}

                  <div className="text-center sm:text-left space-y-1">
                    <h3 className="font-black text-slate-900 text-sm leading-tight">{inspectingSession.sess.name}</h3>
                    <p className="text-[10px] font-medium text-slate-400 font-mono">{inspectingSession.sess.email}</p>
                    <p className="text-[10px] font-bold text-slate-500 tracking-wider bg-slate-100 px-2 py-0.5 rounded border border-slate-200 inline-block">
                      STUDENT ID: {inspectingSession.bioRecord?.studentId || inspectingSession.userAccount?.regNumber || 'N/A'}
                    </p>
                  </div>
                </div>

                {/* Bio details Grid */}
                <div className="grid grid-cols-2 gap-3.5">
                  <div className="space-y-0.5">
                    <span className="font-bold text-slate-400 text-[10px] uppercase tracking-wider block">Department / Program</span>
                    <p className="text-slate-800 font-bold text-xs">{inspectingSession.bioRecord?.department || inspectingSession.userAccount?.department || 'N/A'}</p>
                  </div>

                  <div className="space-y-0.5">
                    <span className="font-bold text-slate-400 text-[10px] uppercase tracking-wider block">Academic Grade Level</span>
                    <p className="text-slate-800 font-bold text-xs">{inspectingSession.bioRecord?.level || 'N/A'}</p>
                  </div>

                  <div className="space-y-0.5">
                    <span className="font-bold text-slate-400 text-[10px] uppercase tracking-wider block">Contact Phone Number</span>
                    <p className="text-slate-800 font-bold text-xs font-mono">{inspectingSession.bioRecord?.phone || 'N/A'}</p>
                  </div>

                  <div className="space-y-0.5">
                    <span className="font-bold text-slate-400 text-[10px] uppercase tracking-wider block">Gender Orientation</span>
                    <p className="text-slate-800 font-bold text-xs">{inspectingSession.bioRecord?.gender || 'N/A'}</p>
                  </div>

                  <div className="space-y-0.5 col-span-2">
                    <span className="font-bold text-slate-400 text-[10px] uppercase tracking-wider block">Date of Birth (DOB)</span>
                    <p className="text-slate-800 font-bold text-xs font-mono">{inspectingSession.bioRecord?.dob || 'N/A'}</p>
                  </div>

                  <div className="space-y-0.5 col-span-2">
                    <span className="font-bold text-slate-400 text-[10px] uppercase tracking-wider block">Mailing / Resident Address</span>
                    <p className="text-slate-800 leading-relaxed font-semibold">{inspectingSession.bioRecord?.address || 'N/A'}</p>
                  </div>

                  <div className="bg-rose-50 border border-rose-100 rounded-xl p-3 col-span-2 mt-2 space-y-1 text-left">
                    <span className="font-bold text-rose-500 text-[9px] uppercase tracking-widest block font-sans">Emergency Contact (Next of Kin)</span>
                    <div className="flex justify-between items-center text-xs font-bold text-slate-800 font-mono">
                      <span>{inspectingSession.bioRecord?.emergencyName || 'N/A'}</span>
                      <span className="text-rose-600 font-bold">{inspectingSession.bioRecord?.emergencyPhone || 'N/A'}</span>
                    </div>
                  </div>
                </div>
              </div>

              {/* Modal Controls */}
              <div className="p-4 bg-slate-50 border-t border-slate-100 flex items-center justify-end">
                <button
                  type="button"
                  onClick={() => setInspectingSession(null)}
                  className="px-4 py-2 bg-slate-900 hover:bg-slate-800 text-white rounded-lg text-xs font-bold transition shadow-sm cursor-pointer"
                >
                  Done
                </button>
              </div>
            </div>
          </div>
        )}
      </main>
    </div>
  );
}

// Helpers
function studsFormattedDate(isoString: string) {
  try {
    const d = new Date(isoString);
    return d.toISOString().split('T')[0];
  } catch(e) {
    return 'NA';
  }
}

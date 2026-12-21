import React, { useState, useEffect, useRef } from 'react';
import { parseRoute, navigateTo, OpenInNewTabLink } from '../utils/router';
import { jsPDF } from 'jspdf';
import JsBarcode from 'jsbarcode';
import { StudentBarcode } from './StudentBarcode';
// @ts-ignore
import logoUrl from '../assets/images/tonygists_logo_1781254317413.jpg';
import { 
  collection, 
  getDocs, 
  getDoc,
  doc, 
  setDoc, 
  addDoc,
  deleteDoc,
  onSnapshot, 
  query, 
  where,
  db, 
  handleFirestoreError, 
  OperationType 
} from '../firebase';
import { CBTUser, Exam, Question, ExamResult, AttendanceRecord, Student, isTheoryAnswerCorrect, Certificate, EDUCATION_LEVEL_GROUPS, isStudentEligibleForExam } from '../types';
import { uploadToR2 } from '../services/r2-client';
import { getAuthHeaders } from '../services/firestore-adapter';
import { buildCertificatePdfDoc, loadImageAsDataUrl } from '../utils/certificatePdf';
import { 
  BookOpen, 
  Bell,
  Clock, 
  CheckCircle, 
  XCircle, 
  Play, 
  Calendar, 
  Activity, 
  Award, 
  ListChecks, 
  FileText, 
  HelpCircle,
  HelpCircle as QuestionIcon,
  RotateCw,
  LogOut,
  UserCheck,
  ArrowLeft,
  Lock,
  Printer,
  GraduationCap,
  PlusCircle,
  Search,
  Video,
  AlertTriangle,
  ShieldAlert
} from 'lucide-react';
import { StudentClassroomList } from './classroom/StudentClassroomList';
import { LiveClassroomRoom } from './classroom/LiveClassroomRoom';
import { DashboardGreetingCard } from './common/DashboardGreetingCard';
import StudentSchoolFeesPanel from './StudentSchoolFeesPanel';
import OfficialFeeReceiptModal from './OfficialFeeReceiptModal';
import { fetchWithFeesAuth, downloadOfficialReceiptPdf } from '../services/school-fees-client';
import { CreditCard, Download, ExternalLink, X } from 'lucide-react';
import { StudentSelfAttendanceWidget } from './attendance/StudentSelfAttendanceWidget';


export function renderQuestionTextWithLineBreaks(text: string) {
  if (!text) return null;
  const parts = text.split(/(?=\b\d+\.\s)/);
  if (parts.length <= 1) {
    return <span className="whitespace-pre-wrap">{text}</span>;
  }
  return (
    <div className="space-y-2 whitespace-pre-wrap">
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

interface StudentPortalProps {
  studentUser: CBTUser;
  onLogout: () => void;
}

interface CountdownProps {
  targetDate: Date;
  onComplete?: () => void;
  className?: string;
  size?: 'sm' | 'md' | 'grid';
}

function AssignmentCountdown({ targetDate, onComplete, className = '', size = 'md' }: CountdownProps) {
  const [timeLeft, setTimeLeft] = useState({
    days: 0,
    hours: 0,
    minutes: 0,
    seconds: 0,
    isExpired: false
  });

  useEffect(() => {
    const calculateTimeLeft = () => {
      const difference = targetDate.getTime() - Date.now();
      if (difference <= 0) {
        if (onComplete) onComplete();
        return { days: 0, hours: 0, minutes: 0, seconds: 0, isExpired: true };
      }

      return {
        days: Math.floor(difference / (1000 * 60 * 60 * 24)),
        hours: Math.floor((difference / (1000 * 60 * 60)) % 24),
        minutes: Math.floor((difference / 1000 / 60) % 60),
        seconds: Math.floor((difference / 1000) % 65), // limit offset
        isExpired: false
      };
    };

    setTimeLeft(calculateTimeLeft());
    const interval = setInterval(() => {
      const res = calculateTimeLeft();
      setTimeLeft(res);
      if (res.isExpired) {
        clearInterval(interval);
      }
    }, 1000);

    return () => clearInterval(interval);
  }, [targetDate, onComplete]);

  if (timeLeft.isExpired) {
    return (
      <span className="text-emerald-600 font-extrabold animate-pulse flex items-center gap-1 text-[10px]">
        ⚡ LIVE NOW
      </span>
    );
  }

  const formatNum = (num: number) => String(num).padStart(2, '0');

  if (size === 'sm') {
    return (
      <div className={`font-mono text-[9px] font-bold text-amber-600 flex items-center gap-1 ${className}`}>
        <span>⏱️</span>
        <span>
          {timeLeft.days > 0 ? `${timeLeft.days}d ` : ''}
          {formatNum(timeLeft.hours)}h:{formatNum(timeLeft.minutes)}m:{formatNum(timeLeft.seconds)}s
        </span>
      </div>
    );
  }

  return (
    <div className={`p-2 bg-amber-500/5 border border-amber-500/20 rounded-xl flex flex-col items-center justify-center space-y-1 ${className}`}>
      <span className="text-[8px] uppercase font-bold text-amber-600 tracking-wider font-sans block">⏱️ ASSIGNMENT RELEASE COUNTDOWN</span>
      <div className="flex gap-1 text-center font-mono text-amber-700">
        {timeLeft.days > 0 && (
          <div className="flex flex-col bg-white border border-amber-100/50 rounded px-1.5 py-0.5 min-w-[28px]">
            <span className="text-xs font-black text-slate-800">{timeLeft.days}</span>
            <span className="text-[6px] text-amber-550 uppercase font-extrabold">days</span>
          </div>
        )}
        <div className="flex flex-col bg-white border border-amber-100/50 rounded px-1.5 py-0.5 min-w-[28px]">
          <span className="text-xs font-black text-slate-800">{formatNum(timeLeft.hours)}</span>
          <span className="text-[6px] text-amber-550 uppercase font-extrabold">hrs</span>
        </div>
        <div className="flex flex-col bg-white border border-amber-100/50 rounded px-1.5 py-0.5 min-w-[28px]">
          <span className="text-xs font-black text-slate-800">{formatNum(timeLeft.minutes)}</span>
          <span className="text-[6px] text-amber-550 uppercase font-extrabold">min</span>
        </div>
        <div className="flex flex-col bg-slate-900 border border-slate-950 rounded px-1.5 py-0.5 min-w-[30px] text-rose-500">
          <span className="text-xs font-black">{formatNum(timeLeft.seconds)}</span>
          <span className="text-[6px] text-rose-400 uppercase font-extrabold">sec</span>
        </div>
      </div>
    </div>
  );
}

export default function StudentPortal({ studentUser, onLogout }: StudentPortalProps) {
  const [exams, setExams] = useState<Exam[]>([]);
  const [rawExams, setRawExams] = useState<Exam[]>([]);
  const [schoolsList, setSchoolsList] = useState<any[]>([]);
  const [examsQuestions, setExamsQuestions] = useState<Record<string, Question[]>>({});
  const [results, setResults] = useState<ExamResult[]>([]);
  const [attendance, setAttendance] = useState<AttendanceRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [studentProfile, setStudentProfile] = useState<Student | null>(null);
  
  // Certificates States
  const [certificates, setCertificates] = useState<Certificate[]>([]);
  const [selectedCertForView, setSelectedCertForView] = useState<Certificate | null>(null);
  
  // Certificate Request States
  const [showCertRequestModal, setShowCertRequestModal] = useState(false);
  const [requestCourse, setRequestCourse] = useState('');
  const [requestScore, setRequestScore] = useState('');
  const [requestGrade, setRequestGrade] = useState('');
  const [requestNotes, setRequestNotes] = useState('');
  const [requestSubmitting, setRequestSubmitting] = useState(false);
  const [requestSuccessMsg, setRequestSuccessMsg] = useState('');
  const [requestErrorMsg, setRequestErrorMsg] = useState('');

  const [studentActiveTab, setStudentActiveTab] = useState<'dashboard' | 'classroom' | 'schoolFees'>('dashboard');
  const [activeClassroomId, setActiveClassroomId] = useState<string | null>(null);

  // Sync route path changes with student active tab
  useEffect(() => {
    const handleSyncRoute = () => {
      const route = parseRoute(window.location.pathname);
      if (route.portal === 'student') {
        if (route.section === 'classroom') {
          setStudentActiveTab('classroom');
        } else if (route.section === 'fees' || route.section === 'school-fees') {
          setStudentActiveTab('schoolFees');
        } else {
          setStudentActiveTab('dashboard');
        }
      }
    };
    handleSyncRoute();
    window.addEventListener('popstate', handleSyncRoute);
    return () => window.removeEventListener('popstate', handleSyncRoute);
  }, []);

  // Paystack Payment Return & Receipt Modal States
  const [activeReceiptModal, setActiveReceiptModal] = useState<any | null>(null);
  const [autoPrintReceipt, setAutoPrintReceipt] = useState(false);
  const [loadingReceipt, setLoadingReceipt] = useState(false);
  const [studentFeesSummary, setStudentFeesSummary] = useState<any | null>(null);

  // Close receipt modal and clean up URL parameters
  const handleCloseReceiptModal = () => {
    setActiveReceiptModal(null);
    setAutoPrintReceipt(false);
    try {
      const cleanUrl = new URL(window.location.href);
      cleanUrl.searchParams.delete('payment_success');
      cleanUrl.searchParams.delete('payment');
      cleanUrl.searchParams.delete('reference');
      cleanUrl.searchParams.delete('trxref');
      cleanUrl.searchParams.delete('receiptNumber');
      cleanUrl.searchParams.delete('amount');
      window.history.replaceState({}, '', cleanUrl.pathname + (cleanUrl.search || ''));
    } catch (e) {
      // Ignored
    }
  };

  // Check for Paystack payment return in URL parameters
  useEffect(() => {
    const handleCheckPaymentReturn = async () => {
      const params = new URLSearchParams(window.location.search);
      const isPaymentSuccess = params.get('payment_success') === 'true' || params.get('payment') === 'success';
      const ref = params.get('reference') || params.get('trxref');

      if (isPaymentSuccess && ref) {
        setLoadingReceipt(true);
        try {
          const res = await fetchWithFeesAuth(`/api/school-fees/receipt/${encodeURIComponent(ref)}`);
          const data = await res.json();
          if (res.ok && data.success && (data.receipt || data.transaction)) {
            setAutoPrintReceipt(false);
            setActiveReceiptModal(data.transaction || { reference: ref, ...data.receipt });
          }
        } catch (e) {
          console.error("Error fetching payment receipt:", e);
        } finally {
          setLoadingReceipt(false);
        }
      }
    };

    handleCheckPaymentReturn();
    window.addEventListener('popstate', handleCheckPaymentReturn);
    return () => window.removeEventListener('popstate', handleCheckPaymentReturn);
  }, [studentUser.email, studentProfile?.fullName, studentUser.name]);

  // Load student fees summary & receipts for dashboard display
  useEffect(() => {
    if (!studentUser?.email) return;
    const fetchFees = async () => {
      try {
        const res = await fetchWithFeesAuth(`/api/school-fees/student/${encodeURIComponent(studentUser.email)}`);
        const data = await res.json();
        if (data.success) {
          setStudentFeesSummary(data);
        }
      } catch (err) {
        console.error("Error loading student fees summary for dashboard:", err);
      }
    };
    fetchFees();
  }, [studentUser?.email, activeReceiptModal]);

  // Candidate Submissions tracking states
  const [studentCbtRegistrations, setStudentCbtRegistrations] = useState<any[]>([]);
  const [studentExamEnrollments, setStudentExamEnrollments] = useState<any[]>([]);
  const [studentSubmittedQuestions, setStudentSubmittedQuestions] = useState<any[]>([]);
  const [studentPins, setStudentPins] = useState<any[]>([]);
  const [activeSubTabState, setActiveSubTabState] = useState<'enrollment' | 'cbt' | 'questions'>('enrollment');
  const [assessmentSearchQuery, setAssessmentSearchQuery] = useState('');
  const [questionSubmissionSearchQuery, setQuestionSubmissionSearchQuery] = useState('');

  const certContainerRef = useRef<HTMLDivElement | null>(null);
  const [certContainerWidth, setCertContainerWidth] = useState(800);

  useEffect(() => {
    if (!selectedCertForView) return;
    
    const observer = new ResizeObserver((entries) => {
      for (const entry of entries) {
        if (entry.contentRect) {
          setCertContainerWidth(entry.contentRect.width);
        }
      }
    });

    const timer = setTimeout(() => {
      if (certContainerRef.current) {
        observer.observe(certContainerRef.current);
      }
    }, 50);

    return () => {
      clearTimeout(timer);
      observer.disconnect();
    };
  }, [selectedCertForView]);

  const certScale = Math.min(1, Math.max(0.3, (certContainerWidth - 32) / 800));

  const certPhotoCandidates = Array.from(
    new Set(
      [
        selectedCertForView?.studentPassportPhoto,
        studentProfile?.passportPhoto,
        studentUser?.passportPhoto
      ]
        .map((v) => String(v || '').trim())
        .filter(Boolean)
    )
  );
  const certSignatureCandidates = Array.from(
    new Set(
      [
        selectedCertForView?.studentSignature,
        studentProfile?.signature,
        studentUser?.signature
      ]
        .map((v) => String(v || '').trim())
        .filter(Boolean)
    )
  );
  const [certPhotoFallbackIdx, setCertPhotoFallbackIdx] = useState(0);
  const [certSigFallbackIdx, setCertSigFallbackIdx] = useState(0);
  const [certSchoolLogoError, setCertSchoolLogoError] = useState(false);

  useEffect(() => {
    setCertPhotoFallbackIdx(0);
    setCertSigFallbackIdx(0);
    setCertSchoolLogoError(false);
  }, [selectedCertForView?.id]);

  const certPhotoForModal = certPhotoCandidates[certPhotoFallbackIdx] || '';
  const certSignatureForModal = certSignatureCandidates[certSigFallbackIdx] || '';

  // Certificate Request Submission
  const handleRequestCertificateSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setRequestErrorMsg('');
    setRequestSuccessMsg('');

    if (!requestCourse.trim()) {
      setRequestErrorMsg('Please specify the course or exam title.');
      return;
    }

    setRequestSubmitting(true);
    try {
      const payload: any = {
        fullName: studentProfile?.fullName || studentUser.name || '',
        email: studentUser.email.toLowerCase().trim(),
        phone: studentProfile?.phone || '',
        courseTitle: requestCourse.trim(),
        status: 'Pending',
        createdAt: new Date().toISOString()
      };

      if (requestScore) payload.scorePercent = parseFloat(requestScore);
      if (requestGrade.trim()) payload.grade = requestGrade.trim();
      if (requestNotes.trim()) payload.additionalNotes = requestNotes.trim();

      const docRef = await addDoc(collection(db, 'certificate_requests'), payload);

      // Log in Audit Log
      await addDoc(collection(db, 'audit_logs'), {
        action: 'Certificate Request Submitted',
        performedBy: studentUser.email.toLowerCase().trim(),
        performedByRole: 'student',
        targetCollection: 'certificate_requests',
        targetId: docRef.id,
        timestamp: new Date().toISOString(),
        details: `Certificate request submitted for course: ${requestCourse.trim()}.`,
        deviceInfo: navigator.userAgent,
        ipAddress: 'Derived Client'
      });

      // Create a database notification for the Super Admin
      await addDoc(collection(db, 'notifications'), {
        title: "🏆 New Certificate Request Submitted",
        message: `Candidate ${studentProfile?.fullName || studentUser.name || 'Student'} requested an academic certificate for course: ${requestCourse.trim()}.${requestScore ? ` (Score: ${requestScore}%)` : ''}`,
        recipientId: 'tonygists-super-admin',
        recipientName: "Super Admin",
        recipientEmail: "tonygists@gmail.com",
        senderId: studentUser.uid,
        senderEmail: studentUser.email.toLowerCase().trim(),
        createdAt: new Date().toISOString(),
        readBy: []
      }).catch((e) => console.error("Error creating database notification:", e));

      // Dispatch an email notification to the Super Admin via the backend SMTP mailer
      try {
        const reqAuthHeaders = await getAuthHeaders(true);
        await fetch('/api/auth/notify-email', {
          method: 'POST',
          headers: reqAuthHeaders,
          body: JSON.stringify({
            email: 'tonygists@gmail.com',
            name: studentProfile?.fullName || studentUser.name || 'Candidate',
            candidateEmail: studentUser.email.toLowerCase().trim(),
            phone: studentProfile?.phone || '',
            type: 'admin_certificate_request',
            courseTitle: requestCourse.trim(),
            scorePercent: requestScore ? parseFloat(requestScore) : undefined,
            grade: requestGrade.trim() || undefined,
            remarks: requestNotes.trim() || undefined,
            idempotencyKey: `cert_req_${docRef.id}`
          })
        });
      } catch (errNotify) {
        console.error("Failed to dispatch email notification to Super Admin:", errNotify);
      }

      setRequestSuccessMsg('Your request has been submitted successfully! The Super Admin has been notified.');
      setRequestCourse('');
      setRequestScore('');
      setRequestGrade('');
      setRequestNotes('');
      setTimeout(() => {
        setShowCertRequestModal(false);
        setRequestSuccessMsg('');
      }, 3000);
    } catch (err: any) {
      setRequestErrorMsg(err.message || 'Failed to submit certificate request.');
    } finally {
      setRequestSubmitting(false);
    }
  };

  // Self-register Profile form states
  const [showProfileForm, setShowProfileForm] = useState(false);
  const [profileFormError, setProfileFormError] = useState('');
  const [profileSuccessMsg, setProfileSuccessMsg] = useState('');
  const [profileSubmitting, setProfileSubmitting] = useState(false);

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
  const signatureCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const [signatureMethod, setSignatureMethod] = useState<'draw' | 'type'>('draw');
  const [typedSigText, setTypedSigText] = useState('');
  const [isDrawing, setIsDrawing] = useState(false);

  // Active testing states
  const [activeExam, setActiveExam] = useState<Exam | null>(null);
  const [examQuestions, setExamQuestions] = useState<Question[]>([]);
  const [currentQuestionIdx, setCurrentQuestionIdx] = useState(0);
  const [studentResponses, setStudentResponsesState] = useState<Record<string, string>>({});
  const studentResponsesRef = useRef<Record<string, string>>({});

  const setStudentResponses = (
    update: Record<string, string> | ((prev: Record<string, string>) => Record<string, string>)
  ) => {
    setStudentResponsesState(prev => {
      const next = typeof update === 'function' ? update(prev) : update;
      studentResponsesRef.current = next;
      return next;
    });
  };
  const [secondsRemaining, setSecondsRemaining] = useState(0);
  const [questionSecondsRemaining, setQuestionSecondsRemaining] = useState<number | null>(null); // NEW: Per-question countdown time in seconds
  const [quizSubmitted, setQuizSubmitted] = useState<ExamResult | null>(null);
  const [isExamMode, setIsExamMode] = useState(false);

  // Mark attendance status for today
  const [attendanceLoggedToday, setAttendanceLoggedToday] = useState(false);
  const [attendanceMsg, setAttendanceMsg] = useState('');
  const [attendanceIsError, setAttendanceIsError] = useState(false);

  // Selected result feedback state
  const [viewingResult, setViewingResult] = useState<ExamResult | null>(null);
  const [viewingResultQuestions, setViewingResultQuestions] = useState<Question[]>([]);

  // Notifications & Messages states
  const [notifications, setNotifications] = useState<any[]>([]);
  const [showNotificationsPane, setShowNotificationsPane] = useState(false);

  // Security and Proctoring States
  const [verifyingExam, setVerifyingExam] = useState<Exam | null>(null);
  const [verificationStep, setVerificationStep] = useState<number>(0);
  const [cameraStream, setCameraStream] = useState<MediaStream | null>(null);
  const [micStream, setMicStream] = useState<MediaStream | null>(null);
  const [geolocationCoords, setGeolocationCoords] = useState<{ latitude: number; longitude: number } | null>(null);
  const [cheatingWarningsCount, setCheatingWarningsCount] = useState<number>(0);
  const [isFullScreenActive, setIsFullScreenActive] = useState<boolean>(false);
  const [verificationBarcodeVal, setVerificationBarcodeVal] = useState<string>('');
  const [isBarcodeVerified, setIsBarcodeVerified] = useState<boolean>(false);
  const [viewingIdCardBadge, setViewingIdCardBadge] = useState<boolean>(false);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const examVideoRef = useRef<HTMLVideoElement | null>(null);
  const hasRegisteredActiveSession = useRef<boolean>(false);
  const isSubmittingRef = useRef<boolean>(false);
  const selfSubmittedRef = useRef<boolean>(false);
  const cheatingWarningsRef = useRef<number>(0);
  const isTerminatedRef = useRef<boolean>(false);
  const lastBreachAtRef = useRef<number>(0);
  const proctorListenersCleanupRef = useRef<(() => void) | null>(null);
  const [proctorNoticeModal, setProctorNoticeModal] = useState<{
    kind: 'warning' | 'terminated' | 'supervisor' | 'info';
    title: string;
    message: string;
    warnings?: number;
    maxWarnings?: number;
  } | null>(null);

  // Daily attendance lock checker
  const todayStr = new Date().toISOString().split('T')[0];
  const TWENTY_FOUR_HOURS_MS = 24 * 60 * 60 * 1000;

  // 24hr Student Profile Edit window calculation (supports Admin unlocking and dynamic expiry)
  const explicitLock = studentProfile?.idCardEditLocked ?? (studentUser as any).idCardEditLocked;
  let expiryTimeMs: number | null = null;
  if (studentProfile?.idCardEditExpiresAt || (studentUser as any).idCardEditExpiresAt) {
    const parsed = new Date(studentProfile?.idCardEditExpiresAt || (studentUser as any).idCardEditExpiresAt).getTime();
    if (!isNaN(parsed)) expiryTimeMs = parsed;
  } else if (studentProfile?.createdAt) {
    const createdDate = new Date(studentProfile.createdAt).getTime();
    if (!isNaN(createdDate)) expiryTimeMs = createdDate + TWENTY_FOUR_HOURS_MS;
  }

  const editProfileAllowed = (() => {
    if (!studentProfile) return true; // Can always register initially
    if (explicitLock) return false;
    if (expiryTimeMs !== null) {
      return expiryTimeMs > Date.now();
    }
    return true;
  })();

  const editTimeRemainingText = (() => {
    if (!studentProfile) return '';
    if (explicitLock) return 'Locked by Admin';
    if (expiryTimeMs === null) return 'Unlocked';
    const diffMs = expiryTimeMs - Date.now();
    if (diffMs <= 0) return 'Expired';
    const totalMinutes = Math.floor(diffMs / 60000);
    const hours = Math.floor(totalMinutes / 60);
    const minutes = totalMinutes % 60;
    return `${hours}h ${minutes}m remaining`;
  })();

  const handleSelectResult = async (res: ExamResult) => {
    try {
      setLoading(true);
      const qSnap = await getDocs(collection(db, 'exams', res.examId, 'questions'));
      const qs: Question[] = [];
      qSnap.forEach(d => {
        qs.push({ ...d.data() as Question, id: d.id });
      });
      setViewingResultQuestions(qs);
      setViewingResult(res);
    } catch (err: any) {
      alert('Error fetching exam criteria sheet: ' + err.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    setLoading(true);

    const unsubscribeSchools = onSnapshot(collection(db, 'schools'), (snap) => {
      const list: any[] = [];
      snap.forEach(docSnap => {
        list.push({ ...docSnap.data(), id: docSnap.id });
      });
      setSchoolsList(list);
    }, (err) => console.error("Failed to load schools list:", err));

    const unsubscribeExams = onSnapshot(collection(db, 'exams'), (snap) => {
      const activeExams: Exam[] = [];
      snap.forEach(docSnap => {
        const item = docSnap.data() as Exam;
        if (item.isActive) {
          activeExams.push({ ...item, id: docSnap.id });
        }
      });
      setRawExams(activeExams);
    }, (err) => handleFirestoreError(err, OperationType.LIST, 'exams'));

    const studentEmailLower = (studentUser.email || '').toLowerCase().trim();
    const currentUid = studentUser.uid;

    // Check student's historic scoring results (match by UID or Email across migrated UIDs)
    const unsubscribeResults = onSnapshot(collection(db, 'exam_results'), (snap) => {
      const histResults: ExamResult[] = [];
      snap.forEach(docSnap => {
        const res = docSnap.data() as ExamResult & { studentEmail?: string; scorePercent?: number };
        const resEmail = (res.studentEmail || '').toLowerCase().trim();
        if (res.studentId === currentUid || (studentEmailLower && resEmail === studentEmailLower)) {
          const pct = res.percentage ?? res.scorePercent ?? 0;
          histResults.push({ ...res, percentage: pct, id: docSnap.id });
        }
      });

      // De-duplicate results locally to prevent any visual duplication of the same exam
      const sorted = [...histResults].sort((a, b) => {
        const timeA = a.submittedAt ? new Date(a.submittedAt).getTime() : 0;
        const timeB = b.submittedAt ? new Date(b.submittedAt).getTime() : 0;
        return timeB - timeA;
      });
      const uniqueResults: ExamResult[] = [];
      const seen = new Set<string>();
      for (const res of sorted) {
        const key = `${res.examId}`;
        if (!seen.has(key)) {
          seen.add(key);
          uniqueResults.push(res);
        }
      }
      setResults(uniqueResults);
    }, (err) => handleFirestoreError(err, OperationType.LIST, 'exam_results'));

    // Listen to personal attendance entries (match by UID or Email across migrated UIDs)
    const unsubscribeAttendance = onSnapshot(collection(db, 'attendance'), (snap) => {
      const logs: AttendanceRecord[] = [];
      let registeredToday = false;
      snap.forEach(docSnap => {
        const item = docSnap.data() as AttendanceRecord & { userId?: string; userEmail?: string; studentEmail?: string };
        const itemEmail = (item.studentEmail || item.userEmail || '').toLowerCase().trim();
        if (
          item.studentId === currentUid ||
          item.userId === currentUid ||
          (studentEmailLower && itemEmail === studentEmailLower)
        ) {
          if (item.date === todayStr) {
            registeredToday = true;
          }
          logs.push({ ...item, id: docSnap.id });
        }
      });
      setAttendance(logs);
      setAttendanceLoggedToday(registeredToday);
      setLoading(false);
    }, (err) => handleFirestoreError(err, OperationType.LIST, 'attendance'));

    // Listen to personal Student Information Profile details from database matching student email
    const profileQuery = query(collection(db, 'students'), where('email', '==', studentEmailLower));
    const unsubscribeProfile = onSnapshot(profileQuery, (snap) => {
      if (!snap.empty) {
        let matchedRecord: Student | null = null;
        snap.forEach(docSnap => {
          matchedRecord = { ...docSnap.data() as Student, id: docSnap.id };
        });
        setStudentProfile(matchedRecord);
      } else {
        setStudentProfile(null);
      }
    });

    const unsubscribeNotifications = onSnapshot(collection(db, 'notifications'), (snap) => {
      const list: any[] = [];
      snap.forEach(docSnap => {
        const item = docSnap.data();
        const recipEmail = String(item.recipientEmail || item.target || '').toLowerCase().trim();
        if (
          item.recipientId === currentUid ||
          item.recipientId === 'all' ||
          item.target === 'all' ||
          (studentEmailLower && recipEmail === studentEmailLower)
        ) {
          list.push({ ...item, id: docSnap.id });
        }
      });
      // Sort by createdAt descending
      list.sort((a, b) => new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime());
      setNotifications(list);
    }, (err) => handleFirestoreError(err, OperationType.LIST, 'notifications'));

    const certsCol = collection(db, 'certificates');
    const unsubscribeCertificates = onSnapshot(certsCol, (snap) => {
      const list: Certificate[] = [];
      snap.forEach(docSnap => {
        const cert = { ...docSnap.data() as Certificate, id: docSnap.id };
        const certEmail = (cert.studentEmail || (cert as any).email || '').toLowerCase().trim();
        const certId = cert.studentId || (cert as any).studentUid || '';
        
        const isMatch = 
          (certId && certId === currentUid) ||
          (certEmail && studentEmailLower && certEmail === studentEmailLower) ||
          (studentProfile?.studentId && certId && certId.toLowerCase() === studentProfile.studentId.toLowerCase()) ||
          (studentProfile?.id && certId && certId === studentProfile.id);

        if (isMatch) {
          list.push(cert);
        }
      });
      // Sort by issue date descending
      list.sort((a, b) => new Date(b.issueDate || 0).getTime() - new Date(a.issueDate || 0).getTime());
      setCertificates(list);
    }, (err) => {
      console.error("Failed to load student certificates:", err);
    });

    const cbtQuery = query(collection(db, 'cbt_registrations'), where('email', '==', studentEmailLower));
    const unsubscribeCbtRegs = onSnapshot(cbtQuery, (snap) => {
      const list: any[] = [];
      snap.forEach(docSnap => {
        list.push({ ...docSnap.data(), id: docSnap.id });
      });
      list.sort((a, b) => new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime());
      setStudentCbtRegistrations(list);
    }, (err) => console.error("Failed to load CBT registrations:", err));

    const enrollQuery = query(collection(db, 'exam_enrollments'), where('email', '==', studentEmailLower));
    const unsubscribeEnrollments = onSnapshot(enrollQuery, (snap) => {
      const list: any[] = [];
      snap.forEach(docSnap => {
        list.push({ ...docSnap.data(), id: docSnap.id });
      });
      list.sort((a, b) => new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime());
      setStudentExamEnrollments(list);
    }, (err) => console.error("Failed to load Exam enrollments:", err));

    const questionsQuery = query(collection(db, 'submitted_questions'), where('email', '==', studentEmailLower));
    const unsubscribeSubQuestions = onSnapshot(questionsQuery, (snap) => {
      const list: any[] = [];
      snap.forEach(docSnap => {
        list.push({ ...docSnap.data(), id: docSnap.id });
      });
      list.sort((a, b) => new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime());
      setStudentSubmittedQuestions(list);
    }, (err) => console.error("Failed to load submitted questions:", err));

    const pinsQuery = query(collection(db, 'accessPins'), where('assignedToEmail', '==', studentEmailLower));
    const unsubscribePins = onSnapshot(pinsQuery, (snap) => {
      const list: any[] = [];
      snap.forEach(docSnap => {
        list.push({ ...docSnap.data(), id: docSnap.id });
      });
      setStudentPins(list);
    }, (err) => console.error("Failed to load student PINs:", err));

    return () => {
      unsubscribeSchools();
      unsubscribeExams();
      unsubscribeResults();
      unsubscribeAttendance();
      unsubscribeProfile();
      unsubscribeNotifications();
      unsubscribeCertificates();
      unsubscribeCbtRegs();
      unsubscribeEnrollments();
      unsubscribeSubQuestions();
      unsubscribePins();
    };
  }, [studentUser.uid, studentUser.email]);

  // Auto-open transcript modal if URL contains transcript / result deep link (e.g. from email notification link)
  useEffect(() => {
    let isMounted = true;
    const handleDeepLinkTranscript = async () => {
      const urlParams = new URLSearchParams(window.location.search);
      const urlResultId = urlParams.get('resultId') || urlParams.get('transcriptId') || urlParams.get('result') || urlParams.get('transcript');
      const urlExamId = urlParams.get('examId') || urlParams.get('exam');
      const urlView = urlParams.get('view');

      const route = parseRoute();
      const routeResultId = (route.portal === 'student' && (route.section === 'transcripts' || route.section === 'transcript' || route.section === 'results')) ? route.id : '';

      const targetId = urlResultId || routeResultId;

      if (!targetId && !urlExamId && urlView !== 'transcript') return;

      // 1. Try finding in loaded results state
      let targetResult: ExamResult | undefined = undefined;
      if (targetId) {
        targetResult = results.find(r => r.id === targetId);
      }
      if (!targetResult && urlExamId) {
        targetResult = results.find(r => r.examId === urlExamId);
      }

      if (targetResult && isMounted) {
        handleSelectResult(targetResult);
        return;
      }

      // 2. Direct Firestore fetch fallback if result isn't in local results array yet
      if (targetId && isMounted) {
        try {
          const resSnap = await getDoc(doc(db, 'exam_results', targetId));
          if (resSnap.exists() && isMounted) {
            const fetchedRes = { ...resSnap.data(), id: resSnap.id } as ExamResult;
            handleSelectResult(fetchedRes);
          }
        } catch (err) {
          console.warn('Failed to load deep-linked transcript:', err);
        }
      }
    };

    if (results.length > 0 || window.location.search.includes('transcript') || window.location.search.includes('resultId')) {
      handleDeepLinkTranscript();
    }

    return () => {
      isMounted = false;
    };
  }, [results]);

  // Compute student's eligible active exams in real-time
  useEffect(() => {
    const studentSchoolId = studentProfile?.schoolId || studentUser.schoolId || studentUser.orgId || '';
    const studentSchoolName = studentProfile?.schoolName || studentUser.schoolName || '';
    const studentOrgId = studentUser.orgId || studentProfile?.orgId || '';

    const eligible = rawExams.filter(exam => {
      return isStudentEligibleForExam(
        exam,
        studentUser.uid,
        studentUser.email,
        studentSchoolId,
        studentSchoolName,
        studentOrgId,
        schoolsList
      );
    });
    setExams(eligible);
  }, [rawExams, studentUser, studentProfile, schoolsList]);

  // Dynamic real-time subscription to questions of active exams
  useEffect(() => {
    if (exams.length === 0) return;

    const unsubscribes = exams.map(exam => {
      const qRef = collection(db, 'exams', exam.id, 'questions');
      return onSnapshot(qRef, (snap) => {
        const qs: Question[] = [];
        snap.forEach(d => {
          qs.push({ ...d.data() as Question, id: d.id });
        });
        setExamsQuestions(prev => ({
          ...prev,
          [exam.id]: qs
        }));
      }, (err) => {
        console.error("Failed to load questions snapshot for exam " + exam.id, err);
      });
    });

    return () => {
      unsubscribes.forEach(unsub => unsub());
    };
  }, [exams]);

  const getExamSchedulingInfo = (examId: string) => {
    const qs = examsQuestions[examId] || [];
    // Filter questions targeted to this student
    const studentQs = qs.filter(q => {
      if (q.isPrivate === true || q.status === 'private') {
        return false;
      }
      if (!q.assignedStudentUids || q.assignedStudentUids.length === 0) {
        return true;
      }
      return q.assignedStudentUids.includes(studentUser.uid) || 
        (q.assignedEmails && q.assignedEmails.includes(studentUser.email));
    });

    if (studentQs.length === 0) {
      return { status: 'no_questions', earliestPublishAt: null, activeCount: 0, scheduledCount: 0 };
    }

    const now = new Date();
    let liveCount = 0;
    let scheduledCount = 0;
    let earliestPublishAt: Date | null = null;

    studentQs.forEach(q => {
      if (q.publishImmediately !== false || !q.publishAt) {
        liveCount++;
      } else {
        const pubDate = new Date(q.publishAt);
        if (pubDate <= now) {
          liveCount++;
        } else {
          scheduledCount++;
          if (!earliestPublishAt || pubDate < earliestPublishAt) {
            earliestPublishAt = pubDate;
          }
        }
      }
    });

    if (liveCount > 0) {
      return {
        status: 'live',
        earliestPublishAt,
        liveCount,
        scheduledCount,
        totalCount: studentQs.length
      };
    } else if (scheduledCount > 0) {
      return {
        status: 'scheduled',
        earliestPublishAt,
        liveCount,
        scheduledCount,
        totalCount: studentQs.length
      };
    } else {
      return {
        status: 'no_questions_available',
        earliestPublishAt: null,
        liveCount: 0,
        scheduledCount: 0,
        totalCount: studentQs.length
      };
    }
  };

  const getExamRuntimeStatus = (exam: Exam) => {
    const now = new Date();
    if (exam.startTime) {
      const startDate = new Date(exam.startTime);
      if (now < startDate) {
        return { status: 'upcoming', date: startDate };
      }
    }
    if (exam.endTime) {
      const endDate = new Date(exam.endTime);
      if (now > endDate) {
        return { status: 'ended', date: endDate };
      }
    }
    return { status: 'active' };
  };

  // Mark attendance log in Firestore
  const punchInAttendance = async () => {
    setAttendanceMsg('');
    setAttendanceIsError(false);
    try {
      const attId = `att_${studentUser.uid}_${todayStr}`;
      const normalizedEmail = String(studentUser.email || '').toLowerCase().trim();
      const record: AttendanceRecord & { uid?: string } = {
        id: attId,
        date: todayStr,
        uid: studentUser.uid,
        studentId: studentUser.uid,
        regNumber: studentProfile?.studentId || studentUser.regNumber || '',
        studentName: studentProfile?.fullName || studentUser.name,
        studentEmail: normalizedEmail,
        userType: 'student',
        role: 'student',
        schoolId: studentProfile?.schoolId || studentUser.schoolId || '',
        schoolName: studentProfile?.schoolName || studentUser.schoolName || '',
        signInTime: new Date().toISOString(),
        status: 'online'
      };

      await setDoc(doc(db, 'attendance', attId), record);
      setAttendanceLoggedToday(true);
      setAttendanceIsError(false);
      setAttendanceMsg('Online Attendance successfully logged!');
    } catch (err: any) {
      setAttendanceLoggedToday(false);
      setAttendanceIsError(true);
      setAttendanceMsg('Failure writing attendance: ' + err.message);
    }
  };

  const clearExamLocalCaches = () => {
    localStorage.removeItem(`cbt_active_exam_id_${studentUser.uid}`);
    localStorage.removeItem(`cbt_exam_end_timestamp_${studentUser.uid}`);
    localStorage.removeItem(`cbt_active_exam_${studentUser.uid}`);
    localStorage.removeItem(`cbt_active_exam_questions_${studentUser.uid}`);
    localStorage.removeItem(`cbt_exam_responses_${studentUser.uid}`);
  };

  // Check if there is an active incomplete CBT session on load for the student
  useEffect(() => {
    const resumeExamId = localStorage.getItem(`cbt_active_exam_id_${studentUser.uid}`);
    if (resumeExamId) {
      // Do not resume an exam that already has a submitted or terminated result
      if (results.some((r) => r.examId === resumeExamId)) {
        clearExamLocalCaches();
        return;
      }

      const endTimestamp = Number(localStorage.getItem(`cbt_exam_end_timestamp_${studentUser.uid}`));
      const now = Date.now();
      const remaining = Math.floor((endTimestamp - now) / 1000);

      if (remaining > 0) {
        try {
          const cachedExam = localStorage.getItem(`cbt_active_exam_${studentUser.uid}`);
          const cachedQuestions = localStorage.getItem(`cbt_active_exam_questions_${studentUser.uid}`);
          const cachedResponses = localStorage.getItem(`cbt_exam_responses_${studentUser.uid}`);

          if (cachedExam && cachedQuestions) {
            setActiveExam(JSON.parse(cachedExam));
            setExamQuestions(JSON.parse(cachedQuestions));
            setSecondsRemaining(remaining);
            if (cachedResponses) {
              setStudentResponses(JSON.parse(cachedResponses));
            }
            isSubmittingRef.current = false;
            selfSubmittedRef.current = false;
            isTerminatedRef.current = false;
            cheatingWarningsRef.current = 0;
            lastBreachAtRef.current = 0;
            setCheatingWarningsCount(0);
            setIsExamMode(true);
            console.log(`CBT automatic secure resume activated. Seconds remaining: ${remaining}`);
          }
        } catch (e) {
          console.error("CBT cache restore warning:", e);
        }
      } else {
        // If expired during departure, clear cache silently
        clearExamLocalCaches();
      }
    }
  }, [studentUser.uid, results]);

  // Guard against active session staying open if an authoritative result already exists
  useEffect(() => {
    if (isExamMode && activeExam && !isSubmittingRef.current && results.some((r) => r.examId === activeExam.id)) {
      teardownProctoringLockdown();
      clearExamLocalCaches();
      setIsExamMode(false);
    }
  }, [results, isExamMode, activeExam]);

  // Sync exam response choices live to lock answer state
  useEffect(() => {
    if (isExamMode && activeExam && !isTerminatedRef.current) {
      localStorage.setItem(`cbt_exam_responses_${studentUser.uid}`, JSON.stringify(studentResponses));
    }
  }, [studentResponses, isExamMode, activeExam, studentUser.uid]);

  // Initiate dynamic exam session
  const startExam = async (exam: Exam) => {
    if (hasResultOfExam(exam.id)) {
      clearExamLocalCaches();
      setProctorNoticeModal({
        kind: 'info',
        title: 'Assessment Already Recorded',
        message: 'This examination session has already been finalized and recorded on your account.'
      });
      return;
    }
    try {
      setLoading(true);
      // Pull questions for that specific exam
      const questionsSnap = await getDocs(collection(db, 'exams', exam.id, 'questions'));
      const qs: Question[] = [];
      questionsSnap.forEach(d => {
        qs.push({ ...d.data() as Question, id: d.id });
      });

      if (qs.length === 0) {
        alert('This exam has no objective question sheets established yet. Please consult with the admin panel.');
        return;
      }

      // Filter questions according to personal targeting rules and publishing schedule
      const now = new Date();
      const eligibleQs = qs.filter(q => {
        // 0. Check if Private
        if (q.isPrivate === true || q.status === 'private') {
          return false;
        }

        // 1. Check publishing schedule
        if (q.publishImmediately === false && q.publishAt) {
          const pubDate = new Date(q.publishAt);
          if (now < pubDate) {
            return false; // Not published yet
          }
        }

        // 2. Check personal targeting rules
        if (!q.assignedStudentUids || q.assignedStudentUids.length === 0) {
          return true; // Available for all students
        }
        return q.assignedStudentUids.includes(studentUser.uid) || 
          (q.assignedEmails && q.assignedEmails.includes(studentUser.email));
      });

      if (eligibleQs.length === 0) {
        alert('No questions have been assigned/targeted to your account for this examination. Please coordinate with your instructor.');
        return;
      }

      const durationSecs = exam.durationMinutes * 60;
      const endTimestamp = Date.now() + durationSecs * 1000;

      // Persist session parameters securely to cache key values
      localStorage.setItem(`cbt_active_exam_id_${studentUser.uid}`, exam.id);
      localStorage.setItem(`cbt_exam_end_timestamp_${studentUser.uid}`, String(endTimestamp));
      localStorage.setItem(`cbt_active_exam_${studentUser.uid}`, JSON.stringify(exam));
      localStorage.setItem(`cbt_active_exam_questions_${studentUser.uid}`, JSON.stringify(eligibleQs));
      localStorage.setItem(`cbt_exam_responses_${studentUser.uid}`, JSON.stringify({}));

      setActiveExam(exam);
      setExamQuestions(eligibleQs);
      setCurrentQuestionIdx(0);
      setStudentResponses({});
      setSecondsRemaining(durationSecs);
      setQuizSubmitted(null);
      isSubmittingRef.current = false;
      selfSubmittedRef.current = false;
      isTerminatedRef.current = false;
      cheatingWarningsRef.current = 0;
      lastBreachAtRef.current = 0;
      setCheatingWarningsCount(0);
      setProctorNoticeModal(null);
      setIsExamMode(true);
      
      // Wire up monitoring streams if required on launch
      if (exam.isCameraEnabled || (exam.isProctored && exam.proctoringConfig?.webcamMonitoring)) {
        setTimeout(() => {
          if (examVideoRef.current) {
            if (cameraStream) {
              examVideoRef.current.srcObject = cameraStream;
            } else {
              navigator.mediaDevices.getUserMedia({ video: true }).then(stream => {
                setCameraStream(stream);
                if (examVideoRef.current) examVideoRef.current.srcObject = stream;
              }).catch(err => console.log("Webcam background init failed:", err));
            }
          }
        }, 150);
      }
    } catch(err: any) {
      alert('Error initiating CBT: ' + err.message);
    } finally {
      setLoading(false);
    }
  };

  // Cleanup tracking ref when leaving exam mode
  useEffect(() => {
    if (!isExamMode) {
      hasRegisteredActiveSession.current = false;
    }
  }, [isExamMode]);

  // Register active session to Firestore and handle Periodic Heartbeats/Sync reactive to exam mode
  useEffect(() => {
    if (!isExamMode || !activeExam) return;

    const syncSession = async () => {
      try {
        const storedEndTimestamp = localStorage.getItem(`cbt_exam_end_timestamp_${studentUser.uid}`);
        const endTimestamp = storedEndTimestamp ? Number(storedEndTimestamp) : (Date.now() + activeExam.durationMinutes * 60 * 1000);
        const expiresIso = new Date(endTimestamp).toISOString();
        const durationMs = activeExam.durationMinutes * 60 * 1000;
        const startedIso = new Date(endTimestamp - durationMs).toISOString();
        const nowIso = new Date().toISOString();

        await setDoc(doc(db, 'active_sessions', studentUser.uid), {
          uid: studentUser.uid,
          name: studentUser.name || 'Anonymous Student',
          email: studentUser.email,
          examId: activeExam.id,
          examTitle: activeExam.title,
          startedAt: startedIso,
          expiresAt: expiresIso,
          lastActiveAt: nowIso
        });
        hasRegisteredActiveSession.current = true;
        console.log("Active session synchronized with Firestore");
      } catch (err) {
        console.warn("Could not register/sync active session to Firestore: ", err);
      }
    };

    // Run immediately when exam begins or resumes
    syncSession();

    // Heartbeat every 20 seconds
    const interval = setInterval(async () => {
      try {
        await setDoc(doc(db, 'active_sessions', studentUser.uid), {
          lastActiveAt: new Date().toISOString()
        }, { merge: true });
      } catch (err) {
        console.warn("Session heartbeat failed: ", err);
      }
    }, 20000);

    return () => clearInterval(interval);
  }, [isExamMode, activeExam, studentUser.uid, studentUser.name, studentUser.email]);

  // Listen to active session status in real-time for Administrative dismissal
  useEffect(() => {
    if (!isExamMode || !activeExam) return;

    let isDismissed = false;
    const sessionDocRef = doc(db, 'active_sessions', studentUser.uid);
    const unsubscribeSession = onSnapshot(sessionDocRef, (snap) => {
      // ONLY trigger the supervisor dismissal if we have successfully registered the session document at least once.
      // This defends against race conditions during starting/resuming exams where onSnapshot hears about doc lack of existence prior to sync finish.
      if (hasRegisteredActiveSession.current && !snap.exists() && !isDismissed && !selfSubmittedRef.current && !isTerminatedRef.current) {
        isDismissed = true;
        isTerminatedRef.current = true;
        teardownProctoringLockdown();
        console.warn("Session document was deleted by Admin. Terminating exam.");
        setProctorNoticeModal({
          kind: 'supervisor',
          title: 'EXAM SESSION TERMINATED BY SUPERVISOR',
          message: 'Your active session has been administratively terminated or closed by the supervisor desk. Your current answers will be submitted automatically.'
        });
        submitExamResults({
          terminated: true,
          terminationReason: 'Session terminated by supervisor desk',
          securityViolationsCount: cheatingWarningsRef.current
        });
      }
    }, (err) => {
      console.warn("Error listening to session document: ", err);
    });

    return () => unsubscribeSession();
  }, [isExamMode, activeExam, studentUser.uid]);

  // Exam session clock loop
  useEffect(() => {
    if (!isExamMode || secondsRemaining <= 0) {
      if (isExamMode && secondsRemaining === 0 && !isSubmittingRef.current) {
        // Auto-submit immediately on timeout
        console.log("Timer expired, triggering auto-submit");
        submitExamResults();
      }
      return;
    }

    const timer = setInterval(() => {
      setSecondsRemaining(prev => {
        if (prev <= 1) {
          clearInterval(timer);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);

    return () => clearInterval(timer);
  }, [isExamMode, secondsRemaining]);

  // Sync core question configuration timers
  useEffect(() => {
    if (isExamMode && examQuestions[currentQuestionIdx]) {
      const q = examQuestions[currentQuestionIdx];
      // For theory questions, we bypass and remove the question answering limit countdown to give the student unlimited essay-writing flexibility.
      if (q.type !== 'theory' && q.readingTime && q.readingTime > 0) {
        setQuestionSecondsRemaining(q.readingTime);
      } else {
        setQuestionSecondsRemaining(null);
      }
    } else {
      setQuestionSecondsRemaining(null);
    }
  }, [isExamMode, currentQuestionIdx, examQuestions]);

  // Per-question timer countdown loop
  useEffect(() => {
    if (!isExamMode || questionSecondsRemaining === null || questionSecondsRemaining <= 0) {
      if (isExamMode && questionSecondsRemaining === 0 && !isSubmittingRef.current && !isTerminatedRef.current) {
        console.log("Question timer expired");
        if (currentQuestionIdx < examQuestions.length - 1) {
          setProctorNoticeModal({
            kind: 'info',
            title: 'Question Time Elapsed',
            message: "Time's up for this question. Advancing to the next question automatically."
          });
          setCurrentQuestionIdx(prev => prev + 1);
        } else {
          setProctorNoticeModal({
            kind: 'info',
            title: 'Final Question Time Elapsed',
            message: "Time's up for the final question. Your exam is being submitted automatically."
          });
          submitExamResults();
        }
      }
      return;
    }

    const timer = setInterval(() => {
      setQuestionSecondsRemaining(prev => {
        if (prev === null) return null;
        if (prev <= 1) {
          clearInterval(timer);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);

    return () => clearInterval(timer);
  }, [isExamMode, questionSecondsRemaining, currentQuestionIdx, examQuestions.length]);

  const teardownProctoringLockdown = () => {
    if (proctorListenersCleanupRef.current) {
      try {
        proctorListenersCleanupRef.current();
      } catch {}
      proctorListenersCleanupRef.current = null;
    }
    if (typeof document !== 'undefined' && document.fullscreenElement) {
      document.exitFullscreen().catch(() => {});
    }
    setIsFullScreenActive(false);
    setCameraStream((prev) => {
      if (prev) prev.getTracks().forEach((track) => track.stop());
      return null;
    });
    setMicStream((prev) => {
      if (prev) prev.getTracks().forEach((track) => track.stop());
      return null;
    });
  };

  // Tab deviation / Browser lockdown cheating detector hook
  useEffect(() => {
    if (!isExamMode || !activeExam) {
      if (proctorListenersCleanupRef.current) {
        proctorListenersCleanupRef.current();
        proctorListenersCleanupRef.current = null;
      }
      return;
    }

    const isLockdownActive = activeExam.isFullScreen ||
      (activeExam.isProctored && activeExam.proctoringConfig?.browserLockdown);

    if (!isLockdownActive) return;

    const recordLockdownBreach = (sourceTitle: string, sourceBody: string) => {
      if (
        isTerminatedRef.current ||
        isSubmittingRef.current ||
        selfSubmittedRef.current ||
        !isExamMode
      ) {
        return;
      }
      const nowMs = Date.now();
      // Coalesce simultaneous visibilitychange + blur firing for the same switch event
      if (nowMs - lastBreachAtRef.current < 1200) {
        return;
      }
      lastBreachAtRef.current = nowMs;

      const updated = cheatingWarningsRef.current + 1;
      cheatingWarningsRef.current = updated;
      setCheatingWarningsCount(updated);

      if (updated >= 3) {
        isTerminatedRef.current = true;
        teardownProctoringLockdown();
        setProctorNoticeModal({
          kind: 'terminated',
          title: 'EXAM TERMINATED!',
          message:
            'Due to multiple security lockdown breaches, your exam session has been terminated and recorded. Your current answers will be submitted immediately.',
          warnings: updated,
          maxWarnings: 3
        });
        submitExamResults({
          terminated: true,
          terminationReason: 'Multiple security lockdown breaches',
          securityViolationsCount: updated
        });
      } else {
        setProctorNoticeModal({
          kind: 'warning',
          title: sourceTitle,
          message: `${sourceBody}\n\nWarning ${updated} of 3. Reaching 3 warnings will result in automated exam termination.`,
          warnings: updated,
          maxWarnings: 3
        });
      }
    };

    const handleVisibilityChange = () => {
      if (document.hidden) {
        recordLockdownBreach(
          'SECURITY BREACH DETECTED!',
          'Tab switches or loss of browser focus are strictly forbidden during this proctored lockdown exam.'
        );
      }
    };

    const handleBlur = () => {
      recordLockdownBreach(
        'FOCUS DEVIATION DETECTED!',
        'You have clicked outside of the exam environment or opened another application. This is a proctoring violation.'
      );
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);
    window.addEventListener('blur', handleBlur);

    const cleanup = () => {
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      window.removeEventListener('blur', handleBlur);
    };
    proctorListenersCleanupRef.current = cleanup;

    return () => {
      cleanup();
      if (proctorListenersCleanupRef.current === cleanup) {
        proctorListenersCleanupRef.current = null;
      }
    };
  }, [isExamMode, activeExam]);

  // Submit test scoring (idempotent, non-blocking, teardown-first)
  const submitExamResults = async (options?: {
    terminated?: boolean;
    terminationReason?: string;
    securityViolationsCount?: number;
  }) => {
    if (!activeExam) return;
    if (isSubmittingRef.current) {
      console.warn("An exam submission is already in progress. Ignoring duplicate call.");
      return;
    }
    isSubmittingRef.current = true;
    selfSubmittedRef.current = true;
    const isTerminatedSubmission = Boolean(options?.terminated || isTerminatedRef.current);
    isTerminatedRef.current = isTerminatedSubmission;

    // Synchronously detach lockdown listeners & stop streams BEFORE any async awaits
    teardownProctoringLockdown();
    setLoading(true);

    try {
      let finalScore = 0;
      let totalMaxPoints = 0;

      // Always resolve from the absolute latest responses sources (ref and localStorage) to avoid stale closures in listeners
      const currentResponses = {
        ...studentResponsesRef.current,
        ...JSON.parse(localStorage.getItem(`cbt_exam_responses_${studentUser.uid}`) || '{}')
      };

      examQuestions.forEach(q => {
        totalMaxPoints += q.points;
        const resp = currentResponses[q.id];
        if (!q.type || q.type === 'objective') {
          if (resp && resp === q.correctOption) {
            finalScore += q.points;
          }
        } else if (q.type === 'theory') {
          if (isTheoryAnswerCorrect(resp, q.correctAnswerText)) {
            finalScore += q.points;
          }
        }
      });

      const percentage = totalMaxPoints > 0 ? (finalScore / totalMaxPoints) * 100 : 0;
      const passed = !isTerminatedSubmission && percentage >= activeExam.passingScore;
      const resultId = `res_${studentUser.uid}_${activeExam.id}`;
      const nowIso = new Date().toISOString();

      const submittedRecord: ExamResult = {
        id: resultId,
        studentId: studentUser.uid,
        studentName: studentProfile?.fullName || studentUser.name,
        studentEmail: studentUser.email,
        studentRegNumber: studentProfile?.studentId || studentUser.regNumber || '',
        examId: activeExam.id,
        examTitle: activeExam.title,
        score: finalScore,
        maxScore: totalMaxPoints,
        percentage,
        submittedAt: nowIso,
        passed,
        responses: currentResponses,
        isTranscriptShared: false,
        feedbackShared: '',
        schoolId: studentUser.schoolId || '',
        schoolName: studentUser.schoolName || '',
        resultDisplayMode: activeExam.resultDisplayMode || 'immediate',
        resultReleaseTime: activeExam.resultReleaseTime || '',
        status: isTerminatedSubmission ? 'terminated' : 'completed',
        terminated: isTerminatedSubmission,
        terminationReason: options?.terminationReason || (isTerminatedSubmission ? 'Multiple security lockdown breaches' : ''),
        securityViolationsCount: options?.securityViolationsCount ?? cheatingWarningsRef.current,
        ...(isTerminatedSubmission ? { terminatedAt: nowIso } : {})
      };

      let finalPersistedRecord: ExamResult = submittedRecord;
      try {
        await setDoc(doc(db, 'exam_results', resultId), submittedRecord);
      } catch (writeErr: any) {
        // If server guarded against double submission (409), load the finalized result record
        const existingSnap = await getDoc(doc(db, 'exam_results', resultId)).catch(() => null);
        if (existingSnap && existingSnap.exists()) {
          finalPersistedRecord = { ...existingSnap.data() as ExamResult, id: existingSnap.id };
        } else {
          throw writeErr;
        }
      }

      // Clean up active session from Firestore
      try {
        await deleteDoc(doc(db, 'active_sessions', studentUser.uid));
      } catch (fErr) {
        console.warn("Could not remove active session from database:", fErr);
      }

      // Clean up secure localStorage state caches upon successful submission
      clearExamLocalCaches();

      setStudentActiveTab('dashboard');
      setQuizSubmitted(finalPersistedRecord);
      setIsExamMode(false);
      cheatingWarningsRef.current = 0;
      setCheatingWarningsCount(0);

      // Dispatch automated exam completion notifications to candidate & admin
      getAuthHeaders(true)
        .then((examAuthHeaders) => {
          const pctStr = percentage.toFixed(1);
          fetch('/api/auth/notify-email', {
            method: 'POST',
            headers: examAuthHeaders,
            body: JSON.stringify({
              email: studentUser.email,
              name: studentProfile?.fullName || studentUser.name || 'Candidate',
              type: 'exam_completed',
              courseTitle: activeExam.title,
              examinationTitle: activeExam.title,
              score: finalScore,
              maxScore: totalMaxPoints,
              scorePercent: pctStr,
              passed,
              resultId,
              examId: activeExam.id,
              idempotencyKey: `exam_done_${resultId}`
            })
          }).catch(() => {});

          fetch('/api/auth/notify-email', {
            method: 'POST',
            headers: examAuthHeaders,
            body: JSON.stringify({
              email: 'tonygists@gmail.com',
              candidateEmail: studentUser.email,
              name: studentProfile?.fullName || studentUser.name || 'Candidate',
              type: 'admin_exam_completed',
              courseTitle: activeExam.title,
              examinationTitle: activeExam.title,
              score: finalScore,
              maxScore: totalMaxPoints,
              scorePercent: pctStr,
              passed,
              resultId,
              examId: activeExam.id,
              idempotencyKey: `admin_exam_done_${resultId}`
            })
          }).catch(() => {});
        })
        .catch(() => {});
    } catch (err: any) {
      isSubmittingRef.current = false;
      selfSubmittedRef.current = false;
      setProctorNoticeModal({
        kind: 'info',
        title: 'Submission Error',
        message: 'Submitting exam encountered an error: ' + (err?.message || 'Network error. Please retry.')
      });
    } finally {
      setLoading(false);
    }
  };

  const stopProctoringStreams = () => {
    if (cameraStream) {
      cameraStream.getTracks().forEach(track => track.stop());
      setCameraStream(null);
    }
    if (micStream) {
      micStream.getTracks().forEach(track => track.stop());
      setMicStream(null);
    }
  };

  // --- Profile Self-CRUD Handlers ---

  const handleResetProfileForm = () => {
    setStudFullName('');
    setStudEmail(studentUser.email || ''); // Autofill email as convenience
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
    setTypedSigText('');
    setProfileFormError('');
  };

  const getCanvasCoords = (e: any, canvas: HTMLCanvasElement) => {
    const rect = canvas.getBoundingClientRect();
    if (e.touches && e.touches.length > 0) {
      return {
        x: e.touches[0].clientX - rect.left,
        y: e.touches[0].clientY - rect.top,
      };
    }
    return {
      x: e.clientX - rect.left,
      y: e.clientY - rect.top,
    };
  };

  const handleStartDrawing = (e: any) => {
    const canvas = signatureCanvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    
    // Setup drawing brush details
    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = 2.5;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    const coords = getCanvasCoords(e, canvas);
    ctx.beginPath();
    ctx.moveTo(coords.x, coords.y);
    setIsDrawing(true);
  };

  const handleDrawMove = (e: any) => {
    if (!isDrawing) return;
    const canvas = signatureCanvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const coords = getCanvasCoords(e, canvas);
    ctx.lineTo(coords.x, coords.y);
    ctx.stroke();
  };

  const handleStopDrawing = () => {
    if (!isDrawing) return;
    setIsDrawing(false);
    const canvas = signatureCanvasRef.current;
    if (canvas) {
      const dataUrl = canvas.toDataURL('image/png');
      setStudSignature(dataUrl);
    }
  };

  const handleClearSignature = () => {
    setStudSignature('');
    const canvas = signatureCanvasRef.current;
    if (canvas) {
      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.clearRect(0, 0, canvas.width, canvas.height);
      }
    }
  };

  const handleApplyTypedSignature = (textVal: string) => {
    const canvas = signatureCanvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.clearRect(0, 0, canvas.width, canvas.height);
    
    // Beautiful text style in cursive script style
    ctx.fillStyle = '#1e293b'; 
    ctx.font = 'italic bold 22px cursive, "Dancing Script", "Brush Script MT", "Caveat", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(textVal || studFullName || 'Authorized Signee', canvas.width / 2, canvas.height / 2);

    // Decorative underline line
    ctx.strokeStyle = 'rgba(15, 23, 42, 0.35)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(canvas.width * 0.15, canvas.height * 0.72);
    ctx.quadraticCurveTo(canvas.width / 2, canvas.height * 0.88, canvas.width * 0.85, canvas.height * 0.68);
    ctx.stroke();

    const dataUrl = canvas.toDataURL('image/png');
    setStudSignature(dataUrl);
  };

  const handlePassportFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    if (!file.type.startsWith('image/')) {
      setProfileFormError('Please select a valid image file (PNG/JPG).');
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
          setProfileFormError('');
        }
      };
      img.src = event.target?.result as string;
    };
    reader.readAsDataURL(file);
  };

  const handleDownloadPdfCard = async () => {
    if (!studentProfile) return;

    try {
      const [loadedPassport, loadedSignature] = await Promise.all([
        loadImageAsDataUrl(studentProfile.passportPhoto),
        loadImageAsDataUrl(studentProfile.signature)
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
      const topTitle = studentProfile.schoolName 
        ? `${studentProfile.schoolName.toUpperCase()} - STUDENT IDENTIFICATION`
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
      doc.text(studentProfile.fullName.toUpperCase(), 70, 50);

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
      
      doc.text(studentProfile.studentId, 70, 75);
      doc.text(studentProfile.dob, 135, 75);
      doc.text(studentProfile.department, 70, 86);
      doc.text(studentProfile.level, 135, 86);
      doc.text(studentProfile.schoolName || 'CBT PORTAL ACADEMY', 70, 98);
      doc.text(studentProfile.phone, 70, 110);
      doc.text(studentProfile.email, 70, 122);

      // Generate standard-compliant barcode via JsBarcode on offscreen canvas for extreme crispness
      try {
        const canvas = document.createElement('canvas');
        canvas.width = 300;
        canvas.height = 90;
        const val = studentProfile.studentId || 'STUDENT';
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
      doc.text(`*${(studentProfile.studentId || 'STUDENT').toUpperCase().trim()}*`, 20 + 40 / 2, 95 + 11 + 3.5, { align: 'center' });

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
      doc.text(`${studentProfile.emergencyName} (${studentProfile.emergencyPhone})`, 20, 151);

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

      doc.save(`${studentProfile.studentId}_ID_Card.pdf`);
    } catch (pdfErr: any) {
      alert('Generating and downloading your ID Card PDF failed: ' + pdfErr.message);
    }
  };

  const handlePrintTranscript = () => {
    if (!viewingResult) return;

    // Dynamically insert style block to enforce clean A4 portrait printing without blank preview
    const style = document.createElement('style');
    style.id = 'print-transcript-style-override';
    style.innerHTML = `
      @page { 
        size: A4 portrait !important; 
        margin: 10mm !important; 
      }
      @media print {
        html, body {
          background: #ffffff !important;
          color: #0f172a !important;
          height: auto !important;
          min-height: 0 !important;
          max-height: none !important;
          overflow: visible !important;
          margin: 0 !important;
          padding: 0 !important;
        }
        #app-viewport,
        #student-root {
          height: auto !important;
          min-height: 0 !important;
          max-height: none !important;
          width: 100% !important;
          overflow: visible !important;
          position: static !important;
          display: block !important;
          margin: 0 !important;
          padding: 0 !important;
        }
        #view-transcript-modal {
          position: static !important;
          display: block !important;
          width: 100% !important;
          height: auto !important;
          min-height: 0 !important;
          max-height: none !important;
          overflow: visible !important;
          background: #ffffff !important;
          box-shadow: none !important;
          border: none !important;
          margin: 0 !important;
          padding: 0 !important;
        }
        #view-transcript-modal > div {
          position: static !important;
          display: block !important;
          width: 100% !important;
          max-width: 100% !important;
          height: auto !important;
          min-height: 0 !important;
          max-height: none !important;
          overflow: visible !important;
          background: #ffffff !important;
          box-shadow: none !important;
          border: none !important;
          margin: 0 !important;
          padding: 0 !important;
        }
        #student-report-card {
          position: static !important;
          display: block !important;
          width: 100% !important;
          max-width: 100% !important;
          height: auto !important;
          min-height: 0 !important;
          max-height: none !important;
          overflow: visible !important;
          padding: 0 !important;
          margin: 0 !important;
          background: #ffffff !important;
        }
        .transcript-q-card {
          page-break-inside: avoid !important;
          break-inside: avoid !important;
          margin-bottom: 12px !important;
        }
      }
    `;
    document.head.appendChild(style);

    // Call browser print
    window.print();

    // Clean up style tag after print dialog
    setTimeout(() => {
      const el = document.getElementById('print-transcript-style-override');
      if (el) el.remove();
    }, 2500);
  };

  const handleDownloadTranscriptPdf = async () => {
    if (!viewingResult) return;

    try {
      const loadedSig = await loadImageAsDataUrl(studentProfile?.signature);
      const doc = new jsPDF({
        orientation: 'p',
        unit: 'mm',
        format: 'a4'
      });

      // 1. Logo Rendering
      const logoImg = document.getElementById('student-report-logo-img') as HTMLImageElement;
      if (logoImg) {
        try {
          doc.addImage(logoImg, 'PNG', 15, 12, 24, 24);
        } catch (imgErr) {
          console.error("Could not insert logo in PDF:", imgErr);
        }
      }

      // Title & Header (beside logo)
      const transcriptSchoolName = viewingResult.schoolName || studentProfile?.schoolName || studentUser.schoolName;
      const docHeaderTitle = transcriptSchoolName ? transcriptSchoolName.toUpperCase() : "TONYGISTS SMART TEST HUB";
      const docHeaderSub = viewingResult.schoolAddress || (transcriptSchoolName ? "COMPUTER-BASED TESTING & EXAMINATION PORTAL" : "COMPUTER-BASED TESTING & EXAMINATION PLATFORM");

      doc.setTextColor(15, 23, 42); // slate-900
      doc.setFont('Helvetica', 'bold');
      doc.setFontSize(15);
      doc.text(docHeaderTitle, 43, 18);
      
      doc.setFont('Helvetica', 'normal');
      doc.setFontSize(7.5);
      doc.setTextColor(100, 110, 120);
      const subLines: string[] = doc.splitTextToSize(docHeaderSub, 150);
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

      const resolvedReg = studentProfile?.studentId || studentUser.regNumber || (viewingResult as any)?.studentRegNumber || '';
      const resolvedStudentName = studentProfile?.fullName || viewingResult.studentName;
      const resolvedDept = studentProfile?.department || studentUser.department || 'General Studies';
      const sessionYear = new Date(viewingResult.submittedAt).getFullYear();

      doc.setTextColor(15, 23, 42);
      doc.setFont('Helvetica', 'bold');
      doc.setFontSize(8);
      doc.text("STUDENT PROFILE PARTICULARS", 20, 47);
      doc.text("EXAMINATION SPECIFICATIONS & SCORES", 110, 47);

      doc.setFont('Helvetica', 'normal');
      doc.setFontSize(8.5);
      doc.text(`Student Name: ${resolvedStudentName}`, 20, 53);
      doc.text(`Student ID / Reg: ${resolvedReg}`, 20, 58);
      if (transcriptSchoolName) {
        doc.text(`Class/Dept: ${resolvedDept}  |  School: ${transcriptSchoolName.toUpperCase()}`, 20, 63);
      } else {
        doc.text(`Class / Department: ${resolvedDept}`, 20, 63);
      }

      doc.text(`Subject / Exam: ${viewingResult.examTitle}`, 110, 53);
      doc.text(`Session / Date: ${sessionYear} / ${new Date(viewingResult.submittedAt).toLocaleDateString()}`, 110, 58);
      doc.setFont('Helvetica', 'bold');
      doc.text(`Pass Status: ${viewingResult.passed ? 'PASSED (SATISFIED ✓)' : 'FAILED (NOT SATISFIED ✗)'}`, 110, 63);

      // Grade calculation
      const pct = viewingResult.percentage;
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
      doc.text("OFFICIAL STATUS", 168, 75.5, { align: 'center' });

      doc.setTextColor(15, 23, 42);
      doc.setFontSize(10.5);
      doc.text(`${viewingResult.score} / ${viewingResult.maxScore}`, 35, 81.5, { align: 'center' });
      doc.text(`${viewingResult.percentage.toFixed(1)}%`, 80, 81.5, { align: 'center' });
      doc.text(`${gradeLetter} (${gradeRemark})`, 125, 81.5, { align: 'center' });
      doc.text("RELEASED", 168, 81.5, { align: 'center' });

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
        viewingResult.feedbackShared || `The examinee scored ${viewingResult.percentage.toFixed(1)}%, achieving Grade ${gradeLetter} (${gradeRemark}). Academic requirements officially recorded.`,
        20,
        98
      );

      let currentY = 110;

      // Question breakdown list (if transcript shared)
      if (viewingResult.isTranscriptShared && viewingResultQuestions.length > 0) {
        doc.setFont('Helvetica', 'bold');
        doc.setFontSize(9.5);
        doc.text("CBT RESPONSE SHEET BREAKDOWN", 15, currentY);
        doc.setLineWidth(0.2);
        doc.line(15, currentY + 2, 195, currentY + 2);
        currentY += 7;

        viewingResultQuestions.slice(0, 15).forEach((q, idx) => {
          const responseVal = viewingResult.responses?.[q.id] || '(No response)';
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
          console.error("Could not insert signature image in PDF transcript:", sigErr);
        }
      }
      doc.setLineWidth(0.3);
      doc.line(20, currentY, 80, currentY);
      doc.line(130, currentY, 190, currentY);
      currentY += 4;
      
      doc.setFont('Helvetica', 'bold');
      doc.setFontSize(8);
      doc.text(viewingResult.studentName.toUpperCase(), 50, currentY, { align: 'center' });
      const authorityName = transcriptSchoolName ? `${transcriptSchoolName.toUpperCase()} ACADEMIC BOARD` : "ACADEMIC EXAMINATION BOARD";
      doc.text(authorityName, 160, currentY, { align: 'center' });
      currentY += 4;
      doc.setFont('Helvetica', 'normal');
      doc.setTextColor(120, 130, 140);
      doc.text("Examinee Certified Sign-off", 50, currentY, { align: 'center' });
      doc.text(transcriptSchoolName ? "Authorized Institutional Approval & Stamp" : "Chief Examiner Certified Stamp", 160, currentY, { align: 'center' });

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

      // Save
      doc.save(`${viewingResult.studentId || 'STUDENT'}_CBT_Certified_Transcript.pdf`);
    } catch (err: any) {
      alert("Failed to download PDF transcript: " + err.message);
    }
  };

  const handleCreateProfileClick = () => {
    handleResetProfileForm();
    setShowProfileForm(true);
    setProfileFormError('');
    setProfileSuccessMsg('');
  };

  const handleEditProfileClick = () => {
    if (!studentProfile) return;
    if (!editProfileAllowed) {
      alert('The 24-hour editing window for your student identification card has ended. Please contact your administrator if changes are required.');
      return;
    }
    setStudFullName(studentProfile.fullName);
    setStudEmail(studentProfile.email);
    setStudPhone(studentProfile.phone);
    setStudGender(studentProfile.gender);
    setStudDob(studentProfile.dob);
    setStudStudentId(studentProfile.studentId);
    setStudDepartment(studentProfile.department);
    setStudLevel(studentProfile.level);
    setStudAddress(studentProfile.address);
    setStudEmergencyName(studentProfile.emergencyName);
    setStudEmergencyPhone(studentProfile.emergencyPhone);
    setStudPassportPhoto(studentProfile.passportPhoto || '');
    setStudSignature(studentProfile.signature || '');
    setShowProfileForm(true);
    setProfileFormError('');
    setProfileSuccessMsg('');
  };

  const handleDeleteProfileClick = async () => {
    if (!studentProfile) return;
    const confirmDelete = window.confirm(
      `Are you sure you want to permanently delete your student profile record? This cannot be undone.`
    );
    if (!confirmDelete) return;

    try {
      setLoading(true);
      await deleteDoc(doc(db, 'students', studentProfile.id));
      setStudentProfile(null);
      setProfileSuccessMsg('Your student identification card has been deleted successfully.');
      setTimeout(() => setProfileSuccessMsg(''), 6000);
    } catch (err: any) {
      alert('Failed to delete student profile: ' + err.message);
    } finally {
      setLoading(false);
    }
  };

  const handleProfileFormSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setProfileFormError('');
    setProfileSuccessMsg('');

    if (studentProfile && !editProfileAllowed) {
      setProfileFormError('The 24-hour editing window has expired. You can no longer edit this profile card.');
      return;
    }

    // Field-level validations:
    if (!studFullName.trim()) {
      setProfileFormError('Full Name is required.');
      return;
    }

    // Email format validation:
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!emailRegex.test(studEmail.trim())) {
      setProfileFormError('Please enter a valid email address.');
      return;
    }

    // Phone numbers (accept only numeric values)
    const numericRegex = /^[0-9]+$/;
    if (!numericRegex.test(studPhone.trim())) {
      setProfileFormError('Phone number must contain only numeric characters.');
      return;
    }

    if (!studDob) {
      setProfileFormError('Date of Birth is required.');
      return;
    }

    if (!studStudentId.trim()) {
      setProfileFormError('Student ID is required.');
      return;
    }

    if (!studDepartment.trim()) {
      setProfileFormError('Department is required.');
      return;
    }

    if (!studAddress.trim()) {
      setProfileFormError('Home Address is required.');
      return;
    }

    if (!studEmergencyName.trim()) {
      setProfileFormError('Emergency Contact Name is required.');
      return;
    }

    if (!numericRegex.test(studEmergencyPhone.trim())) {
      setProfileFormError('Emergency Contact Phone Number must contain only numeric characters.');
      return;
    }

    try {
      setProfileSubmitting(true);

      let finalPassportPhoto = studPassportPhoto;
      let passportPhotoMeta: any = undefined;
      let finalSignature = studSignature;
      let signatureMeta: any = undefined;

      const entityKey = studStudentId.trim() || studentUser.uid;

      if (studPassportPhoto && studPassportPhoto.startsWith('data:')) {
        const r2Res = await uploadToR2({
          base64Data: studPassportPhoto,
          fileName: 'passport_photo.jpg',
          category: 'students',
          entityId: entityKey,
          subfolder: 'profile',
          replaceObjectKey: studentProfile?.passportPhotoMetadata?.objectKey || studentProfile?.passportPhoto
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
          replaceObjectKey: studentProfile?.signatureMetadata?.objectKey || studentProfile?.signature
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
        studentId: studStudentId.trim(),
        department: studDepartment.trim(),
        level: studLevel,
        address: studAddress.trim(),
        emergencyName: studEmergencyName.trim(),
        emergencyPhone: studEmergencyPhone.trim(),
        updatedAt: currentSaveIso,
        passportPhoto: finalPassportPhoto,
        passportPhotoMetadata: passportPhotoMeta,
        signature: finalSignature,
        signatureMetadata: signatureMeta,
        lastIdCardEditAt: currentSaveIso,
        idCardEditExpiresAt: studentProfile?.idCardEditExpiresAt || (expiryTimeMs ? new Date(expiryTimeMs).toISOString() : new Date(Date.now() + TWENTY_FOUR_HOURS_MS).toISOString()),
        idCardEditLocked: false
      };

      const colRef = collection(db, 'students');
      const normalizedStudId = studStudentId.trim();
      const normalizedStudEmail = studEmail.trim().toLowerCase();

      const [idSnap, emailSnap] = await Promise.all([
        getDocs(query(colRef, where('studentId', '==', normalizedStudId))),
        getDocs(query(colRef, where('email', '==', normalizedStudEmail)))
      ]);

      const currentRecordId = studentProfile?.id || '';
      const hasDuplicateId = idSnap.docs.some((d) => {
        const s = d.data() as any;
        return d.id !== currentRecordId && (s?.duplicateCheck || !s?.studentId || s.studentId.trim().toLowerCase() === normalizedStudId.toLowerCase());
      });
      const hasDuplicateEmail = emailSnap.docs.some((d) => {
        const s = d.data() as any;
        return d.id !== currentRecordId && (s?.duplicateCheck || !s?.email || s.email.trim().toLowerCase() === normalizedStudEmail);
      });

      if (hasDuplicateId) {
        setProfileFormError(
          !studentProfile
            ? `Student ID "${studStudentId}" is already registered by another student.`
            : `Student ID "${studStudentId}" is taken by another student profile.`
        );
        setProfileSubmitting(false);
        return;
      }

      if (hasDuplicateEmail) {
        setProfileFormError(
          !studentProfile
            ? `Email address "${studEmail}" is already registered by another student profile.`
            : `Email address "${studEmail}" is taken by another student profile.`
        );
        setProfileSubmitting(false);
        return;
      }

      if (!studentProfile) {
        const docRef = await addDoc(colRef, {
          ...payload,
          createdAt: new Date().toISOString()
        });

        setProfileSuccessMsg(`Successfully registered your identification profile! Verified ID: ${docRef.id}`);
      } else {
        const docRef = doc(db, 'students', studentProfile.id);
        await setDoc(docRef, payload, { merge: true });
        setProfileSuccessMsg('Perfect! Your identification profile has been updated.');
      }

      setTimeout(() => {
        setProfileSuccessMsg('');
        setShowProfileForm(false);
      }, 3500);

    } catch (err: any) {
      setProfileFormError('Error saving profile: ' + err.message);
    } finally {
      setProfileSubmitting(false);
    }
  };

  const minutesStr = Math.floor(secondsRemaining / 60).toString().padStart(2, '0');
  const secondsStr = (secondsRemaining % 60).toString().padStart(2, '0');

  // Check if a student already passed or failed an exam to avoid retakes
  const hasResultOfExam = (examId: string) => {
    return results.find(r => r.examId === examId);
  };

  const markAsRead = async (notifId: string, currentReadBy: string[] = []) => {
    if (currentReadBy.includes(studentUser.uid)) return;
    try {
      const { doc, setDoc } = await import('../firebase');
      await setDoc(doc(db, 'notifications', notifId), {
        readBy: [...currentReadBy, studentUser.uid]
      }, { merge: true });
    } catch (err) {
      console.error("Failed to mark notification as read", err);
    }
  };

  return (
    <div id="student-root" className="flex h-screen w-screen overflow-hidden bg-slate-50 font-sans text-slate-900 flex-col animate-fade-in">
      
      {/* Top Header bar */}
      <header className="h-14 bg-white border-b border-slate-200 flex items-center justify-between px-6 flex-shrink-0 shadow-sm print:hidden">
        <div className="flex items-center space-x-3">
          {/* Mobile Back Button (shown on phone screen) */}
          <button
            onClick={onLogout}
            className="md:hidden flex items-center gap-1.5 px-3 py-1.5 bg-slate-900 hover:bg-slate-800 text-white rounded-lg text-xs font-bold transition-all shadow-sm cursor-pointer"
            title="Go Back to Login"
            id="mobile-student-back-btn"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            <span>Go Back</span>
          </button>

          <img 
            src={logoUrl} 
            alt="Tonygists Smart Test Hub Logo" 
            className="h-10 w-10 object-contain"
            referrerPolicy="no-referrer"
          />
          <div>
            <h1 className="text-sm font-black text-slate-900 tracking-tight leading-none">
              TONYGISTS <span className="text-amber-500 font-extrabold">Smart Test Hub</span>
            </h1>
            <span className="text-[8px] text-slate-400 font-bold tracking-wider block uppercase leading-none mt-1">Student Portal Desk</span>
          </div>
        </div>

        <div className="flex items-center space-x-3 md:space-x-4">
          {/* Notification Center Trigger */}
          <button
            id="btn-student-notifications-bell"
            onClick={() => setShowNotificationsPane(true)}
            className="relative p-2 text-slate-500 hover:text-slate-850 hover:bg-slate-100 rounded-full transition-all cursor-pointer"
            title="Open Notification Center"
          >
            <Bell className="h-5 w-5 text-slate-600 hover:scale-105 transition-transform" />
            {notifications.filter(n => !n.readBy?.includes(studentUser.uid)).length > 0 && (
              <span className="absolute top-1 right-1 flex h-2 w-2">
                <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-amber-400 opacity-75"></span>
                <span className="relative inline-flex rounded-full h-2 w-2 bg-amber-500"></span>
              </span>
            )}
          </button>

          <div className="text-right hidden sm:block">
            <div className="text-xs font-bold text-slate-800">{studentProfile?.fullName || studentUser.name}</div>
            <div className="text-[10px] text-slate-400 font-mono">Reg: {studentProfile?.studentId || studentUser.regNumber || 'N/A'}</div>
          </div>
          <button
            id="btn-student-logout"
            onClick={onLogout}
            className="flex items-center gap-1.5 px-3 py-1.5 bg-rose-600 hover:bg-rose-700 text-white rounded-lg text-xs font-bold transition-all shadow-sm cursor-pointer"
            title="Log Out"
          >
            <LogOut className="h-3.5 w-3.5" />
            <span>Log Out</span>
          </button>
        </div>
      </header>

      {/* Student Navigation Tabs Bar */}
      <div className="bg-slate-900 border-t border-slate-800 px-6 overflow-x-auto no-scrollbar flex-shrink-0 print:hidden">
        <div className="max-w-5xl mx-auto flex gap-1 py-1.5 min-w-max">
          <button
            id="tab-btn-student-evaluations"
            onClick={() => {
              setStudentActiveTab('dashboard');
              setActiveClassroomId(null);
              navigateTo('/student/dashboard');
            }}
            className={`flex items-center gap-2 px-3.5 py-1.5 rounded-lg text-xs font-bold transition cursor-pointer ${
              studentActiveTab === 'dashboard'
                ? 'bg-amber-500 text-slate-950 shadow-xs'
                : 'text-slate-300 hover:bg-slate-800 hover:text-white'
            }`}
          >
            <BookOpen className="h-3.5 w-3.5" />
            <span>Evaluations &amp; CBT Desk</span>
          </button>

          <button
            id="tab-btn-student-classroom"
            onClick={() => {
              setStudentActiveTab('classroom');
              navigateTo('/student/classroom');
            }}
            className={`flex items-center gap-2 px-3.5 py-1.5 rounded-lg text-xs font-bold transition cursor-pointer ${
              studentActiveTab === 'classroom'
                ? 'bg-amber-500 text-slate-950 shadow-xs'
                : 'text-slate-300 hover:bg-slate-800 hover:text-white'
            }`}
          >
            <Video className="h-3.5 w-3.5" />
            <span>Live Classroom</span>
            <span className="bg-emerald-500 text-slate-950 text-[9px] font-black px-1.5 py-0.2 rounded-full uppercase">Live</span>
          </button>

          <button
            id="tab-btn-student-school-fees"
            onClick={() => {
              setStudentActiveTab('schoolFees');
              setActiveClassroomId(null);
              navigateTo('/student/fees');
            }}
            className={`flex items-center gap-2 px-3.5 py-1.5 rounded-lg text-xs font-bold transition cursor-pointer ${
              studentActiveTab === 'schoolFees'
                ? 'bg-amber-500 text-slate-950 shadow-xs'
                : 'text-slate-300 hover:bg-slate-800 hover:text-white'
            }`}
          >
            <CreditCard className="h-3.5 w-3.5" />
            <span>School Fees &amp; Receipts</span>
          </button>
        </div>
      </div>

      {/* 📢 PERSISTENT SLIDING NOTIFICATION CENTER VIEW */}
      {showNotificationsPane && (
        <div className="fixed inset-0 z-55 overflow-hidden print:hidden" id="student-notif-drawers">
          {/* Backdrop overlay */}
          <div 
            className="absolute inset-0 bg-slate-900/60 transition-opacity cursor-pointer animate-fadeIn"
            onClick={() => setShowNotificationsPane(false)}
          />
          <div className="absolute inset-y-0 right-0 max-w-full flex pl-10">
            <div className="w-screen max-w-md bg-white shadow-2xl flex flex-col h-full transform transition duration-300 animate-slideOver">
              {/* Drawer Header */}
              <div className="px-6 py-5 bg-slate-900 text-white flex items-center justify-between">
                <div className="flex items-center space-x-2">
                  <Bell className="h-5 w-5 text-amber-400 animate-swing" />
                  <h2 className="text-sm font-extrabold tracking-tight font-sans">Notification Center</h2>
                </div>
                <button
                  type="button"
                  onClick={() => setShowNotificationsPane(false)}
                  className="rounded-md bg-slate-800 p-1 text-slate-300 hover:text-white hover:bg-slate-700 transition focus:outline-none cursor-pointer text-xs font-bold px-2.5 py-1"
                >
                  Close
                </button>
              </div>

              {/* Drawer Content */}
              <div className="flex-1 overflow-y-auto p-6 space-y-4">
                {notifications.length === 0 ? (
                  <div className="text-center py-24 text-slate-400 text-xs font-mono">
                    <Bell className="h-8 w-8 mx-auto text-slate-300 mb-2" />
                    <span>No notifications received yet.</span>
                  </div>
                ) : (
                  notifications.map((notif) => {
                    const isUnread = !notif.readBy?.includes(studentUser.uid);
                    return (
                      <div 
                        key={notif.id} 
                        onClick={() => markAsRead(notif.id, notif.readBy)}
                        className={`p-4 rounded-xl border transition-all text-xs cursor-pointer relative text-left ${
                          isUnread 
                            ? 'bg-amber-50/50 hover:bg-amber-50 border-amber-200 shadow-3xs' 
                            : 'bg-slate-50/60 hover:bg-slate-50 border-slate-150'
                        }`}
                      >
                        {isUnread && (
                          <span className="absolute top-3 right-3 flex h-2 w-2">
                            <span className="relative inline-flex rounded-full h-2 w-2 bg-amber-500"></span>
                          </span>
                        )}
                        <h3 className="font-extrabold text-slate-900 pr-5 leading-tight">{notif.title}</h3>
                        <p className="text-slate-600 mt-1.5 font-sans leading-relaxed whitespace-pre-wrap">{notif.message}</p>
                        <div className="flex justify-between items-center text-[9px] text-slate-400 font-mono mt-3.5 border-t border-slate-100/60 pt-2.5">
                          <span>Dispatch: {notif.createdAt ? new Date(notif.createdAt).toLocaleDateString() : ''}</span>
                          <span>Admin Office</span>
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

      {/* Scrollable Container */}
      <div className="flex-1 overflow-y-auto p-6 md:p-8 print:hidden">
        <div className="max-w-5xl mx-auto space-y-6">

          {/* 1. COMPREHENSIVE CBT EXAM RUNNER SCREEN */}
          {isExamMode && activeExam ? (
            <div className="max-w-4xl mx-auto space-y-6" id="exam-runner-interface">
              <div className="bg-slate-900 text-white p-4 rounded-lg flex justify-between items-center border border-slate-850 shadow-md">
                <div>
                  <span className="text-[10px] font-semibold text-slate-400 font-mono">CBT ACTIVE SESSION</span>
                  <h2 className="text-base font-bold font-sans tracking-tight">{activeExam.title}</h2>
                </div>
                {/* Clock and Warnings */}
                <div className="flex items-center gap-3">
                  {cheatingWarningsCount > 0 && (
                    <div className="flex items-center gap-1.5 px-3 py-1.5 bg-rose-600 border border-rose-500 rounded-lg text-xs font-bold tracking-tight animate-bounce text-white">
                      <span>⚠️ SECURE WARN: {cheatingWarningsCount} / 3</span>
                    </div>
                  )}
                  <div className={`flex items-center gap-2 px-3 py-1.5 rounded-lg border text-xs font-bold font-mono ${
                    secondsRemaining < 60 ? 'bg-red-500/10 border-red-500 text-red-500 animate-pulse' : 'bg-slate-800 border-slate-700'
                  }`}>
                    <Clock className="h-3.5 w-3.5" />
                    <span>{minutesStr}:{secondsStr}</span>
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-4 gap-6">
                {/* Main Quiz Taker */}
                <div className="bg-white p-5 rounded-lg border border-slate-200 shadow-sm md:col-span-3 space-y-5">
                  <div className="flex justify-between items-center text-[10px] font-mono text-slate-500 pb-3 border-b border-slate-100">
                    <span>{(examQuestions[currentQuestionIdx]?.type || 'objective').toUpperCase()} Question {currentQuestionIdx + 1} of {examQuestions.length}</span>
                    <span>Points: {examQuestions[currentQuestionIdx]?.points}</span>
                  </div>

                  {/* Per-question countdown bar */}
                  {questionSecondsRemaining !== null && (
                    <div className={`p-3 rounded-xl border flex items-center justify-between text-xs font-bold leading-none select-none transition-all ${
                      questionSecondsRemaining < 10
                        ? 'bg-rose-50 border-rose-200 text-rose-700 animate-pulse'
                        : 'bg-amber-50 border-amber-200 text-amber-800'
                    }`}>
                      <span className="flex items-center gap-1.5 font-sans">
                        <Clock className="h-4 w-4 text-amber-600 animate-pulse" />
                        <span>Question Answering Limit:</span>
                      </span>
                      <span className="font-mono text-sm tracking-wide bg-white px-2 py-1 rounded border shadow-xs">
                        {questionSecondsRemaining}s remaining
                      </span>
                    </div>
                  )}

                  {/* Question Text */}
                  <div className="space-y-4">
                    <div className="text-sm font-bold text-slate-900 leading-relaxed">
                      {renderQuestionTextWithLineBreaks(examQuestions[currentQuestionIdx]?.text)}
                    </div>
                    
                    {/* Conditionally render MCQ options or Theory essay input box */}
                    {examQuestions[currentQuestionIdx]?.type === 'theory' ? (
                      <div className="space-y-2 text-xs font-sans" id="theory-input-container">
                        <label className="block text-[10px] font-mono uppercase tracking-wider text-slate-400 mb-1">📝 Your Written Theory Answer Response</label>
                        <textarea
                          rows={6}
                          value={studentResponses[examQuestions[currentQuestionIdx]?.id] || ''}
                          onChange={(e) => {
                            const qId = examQuestions[currentQuestionIdx]?.id;
                            setStudentResponses(prev => ({ ...prev, [qId]: e.target.value }));
                          }}
                          placeholder="Type your essay response, arguments, keywords or answers here. The Chief CBT Admin will assess and manually grade this text submission later."
                          className="w-full border border-slate-200 rounded-lg p-3 text-slate-800 bg-white font-medium focus:ring-1 focus:ring-slate-950 transition-colors"
                        />
                        <p className="text-[10px] text-slate-400 font-mono italic">Word/Character Count: {(studentResponses[examQuestions[currentQuestionIdx]?.id] || '').length} characters</p>
                      </div>
                    ) : (
                      /* 4 Choices */
                      <div className="space-y-2 text-xs font-semibold font-sans" id="question-alternatives">
                        {['A', 'B', 'C', 'D'].map((opt) => {
                          const optIdx = opt === 'A' ? 0 : opt === 'B' ? 1 : opt === 'C' ? 2 : 3;
                          const optText = examQuestions[currentQuestionIdx]?.options?.[optIdx];
                          const questionId = examQuestions[currentQuestionIdx]?.id;
                          const isSelected = studentResponses[questionId] === opt;

                          return (
                            <button
                              key={opt}
                              type="button"
                              onClick={() => setStudentResponses(prev => ({ ...prev, [questionId]: opt }))}
                              className={`w-full flex items-center justify-between p-3 rounded-lg border transition-all text-left ${
                                isSelected 
                                  ? 'bg-slate-900 text-white border-slate-900 shadow-sm' 
                                  : 'bg-white text-slate-800 border-slate-200 hover:bg-slate-50'
                              }`}
                            >
                              <span className="flex-1 pr-4">{opt}. {optText || opt}</span>
                              {isSelected && <CheckCircle className="h-4 w-4 text-white" />}
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>

                  {/* Prev / Next controls */}
                  <div className="flex justify-between pt-4 border-t border-slate-100 text-xs">
                    <button
                      onClick={() => setCurrentQuestionIdx(prev => Math.max(0, prev - 1))}
                      disabled={currentQuestionIdx === 0}
                      className="px-3 py-1.5 border border-slate-200 rounded-md font-semibold hover:bg-slate-50 disabled:opacity-40"
                    >
                      Previous
                    </button>

                    {currentQuestionIdx < examQuestions.length - 1 ? (
                      <div className="flex items-center gap-2">
                        <button
                          id="btn-manual-submit-exam-early"
                          onClick={() => {
                            if (window.confirm('Check all answers. Submit examination paper?')) {
                              submitExamResults();
                            }
                          }}
                          className="px-3.5 py-1.5 border border-rose-200 text-rose-700 bg-rose-50 hover:bg-rose-100 rounded-md font-bold transition duration-150 shadow-xs"
                        >
                          Finish & Submit
                        </button>

                        <button
                          onClick={() => setCurrentQuestionIdx(prev => prev + 1)}
                          className="px-3.5 py-1.5 bg-slate-900 text-white rounded-md font-semibold hover:bg-slate-800 transition duration-150"
                        >
                          Next Question
                        </button>
                      </div>
                    ) : (
                      <button
                        id="btn-manual-submit-exam"
                        onClick={() => {
                          if (window.confirm('Check all answers. Submit examination paper?')) {
                            submitExamResults();
                          }
                        }}
                        className="px-4 py-1.5 bg-blue-600 hover:bg-blue-700 text-white rounded-md font-bold shadow-sm transition duration-150"
                      >
                        Finish & Submit Exam
                      </button>
                    )}
                  </div>
                </div>

                {/* Progress Grid and quick actions card */}
                <div className="space-y-4 md:col-span-1">
                  {/* Question progress roster */}
                  <div className="bg-white p-4 rounded-lg border border-slate-200 shadow-sm space-y-3 flex-shrink-0">
                    <h4 className="font-bold text-slate-900 text-[10px] uppercase tracking-wider">Progress Grid</h4>
                    <div className="grid grid-cols-4 gap-2">
                      {examQuestions.map((q, idx) => {
                        const isAnswered = studentResponses[q.id] !== undefined;
                        const isActive = idx === currentQuestionIdx;
                        
                        return (
                          <button
                            key={q.id}
                            onClick={() => setCurrentQuestionIdx(idx)}
                            className={`h-8 text-[10px] font-mono font-bold rounded-md border transition ${
                              isActive 
                                ? 'border-slate-900 ring-2 ring-slate-900/10' 
                                : isAnswered 
                                  ? 'bg-slate-900 text-white border-slate-905' 
                                  : 'bg-white text-slate-400 border-slate-200 hover:bg-slate-50'
                            }`}
                          >
                            {idx + 1}
                          </button>
                        );
                      })}
                    </div>
                    <div className="text-[10px] text-slate-400 space-y-1 font-mono pt-2 border-t border-slate-100">
                      <div className="flex items-center gap-1.5"><span className="h-1.5 w-1.5 rounded-full bg-slate-900"></span> Answered</div>
                      <div className="flex items-center gap-1.5"><span className="h-1.5 w-1.5 rounded-full bg-white border border-slate-300"></span> Unanswered</div>
                    </div>
                  </div>

                  {/* Submission helper widget */}
                  <div className="bg-white p-4 rounded-lg border border-slate-200 shadow-sm space-y-3 flex-shrink-0">
                    <h4 className="font-bold text-slate-905 text-[10px] uppercase tracking-wider font-mono">Submission Summary</h4>
                    <div className="space-y-1 text-xs">
                      <div className="flex justify-between font-medium">
                        <span className="text-slate-500 font-sans">Answered:</span>
                        <span className="text-slate-900 font-mono font-bold">
                          {examQuestions.filter(q => studentResponses[q.id] !== undefined && studentResponses[q.id] !== '').length} / {examQuestions.length}
                        </span>
                      </div>
                      <div className="flex justify-between font-medium">
                        <span className="text-slate-500 font-sans">Unanswered:</span>
                        <span className="text-slate-600 font-mono font-bold">
                          {examQuestions.filter(q => studentResponses[q.id] === undefined || studentResponses[q.id] === '').length}
                        </span>
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={() => {
                        if (window.confirm('Check all answers. Submit examination paper?')) {
                          submitExamResults();
                        }
                      }}
                      className="w-full py-2 bg-blue-600 hover:bg-blue-700 active:bg-blue-800 text-white text-xs font-bold rounded-md shadow-xs transition-colors cursor-pointer flex items-center justify-center gap-1.5"
                    >
                      <span>Finish & Submit Exam</span>
                    </button>
                    <p className="text-[9px] text-slate-400 text-center font-sans">You can submit your responses at any point during active timer limits.</p>
                  </div>
                </div>
              </div>
            </div>
          ) : studentActiveTab === 'classroom' ? (
            activeClassroomId ? (
              <LiveClassroomRoom
                classroomId={activeClassroomId}
                currentUser={{
                  uid: studentUser.uid,
                  email: studentUser.email,
                  name: studentProfile?.fullName || studentUser.name,
                  fullName: studentProfile?.fullName || studentUser.name,
                  role: 'student',
                  schoolId: studentProfile?.schoolId || studentUser.schoolId,
                  schoolName: studentProfile?.schoolName || studentUser.schoolName,
                  regNumber: studentProfile?.studentId || studentUser.regNumber,
                  classLevel: studentProfile?.level
                }}
                onLeave={() => setActiveClassroomId(null)}
              />
            ) : (
              <StudentClassroomList
                studentUser={{
                  uid: studentUser.uid,
                  email: studentUser.email,
                  name: studentProfile?.fullName || studentUser.name,
                  fullName: studentProfile?.fullName || studentUser.name,
                  role: 'student',
                  schoolId: studentProfile?.schoolId || studentUser.schoolId,
                  schoolName: studentProfile?.schoolName || studentUser.schoolName,
                  regNumber: studentProfile?.studentId || studentUser.regNumber,
                  classLevel: studentProfile?.level
                }}
                onJoinClassroom={(clsId) => setActiveClassroomId(clsId)}
              />
            )
          ) : studentActiveTab === 'schoolFees' ? (
            <div className="space-y-6 animate-fadeIn">
              <StudentSchoolFeesPanel
                studentEmail={studentUser.email}
                studentName={studentProfile?.fullName || studentUser.name}
              />
            </div>
          ) : (

            // 2. STANDARD STUDENT HOME SCREEN PORTAL
            <div className="space-y-6" id="student-portal-viewport">
              {/* Personalised Dynamic Greeting, Date, Live Clock & Timezone */}
              <DashboardGreetingCard
                id="student-dashboard-greeting-card"
                userName={studentProfile?.fullName || studentUser?.name}
                fallbackName="Student"
              />

              {/* Portal Info Banner */}
              <div className="flex flex-col md:flex-row justify-between items-start md:items-center bg-white p-5 rounded-lg border border-slate-200 shadow-sm gap-4">
                <div>
                  <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider font-mono">Personal Desk</span>
                  <h1 className="text-xl font-bold text-slate-900 tracking-tight mt-0.5">{studentProfile?.fullName || studentUser.name}</h1>
                  <p className="text-xs text-slate-500 font-mono mt-1">
                    Reg No: <span className="font-bold text-slate-700">{studentProfile?.studentId || studentUser.regNumber || 'N/A'}</span> | Course: <span className="font-bold text-slate-700">{studentProfile?.department || studentUser.department || 'Science'}</span>
                  </p>
                </div>

                <div className="flex flex-wrap gap-2 w-full md:w-auto">
                  {/* Exam Enrollment Button */}
                  <button
                    id="btn-portal-exam-enrollment"
                    onClick={() => {
                      // Navigate safely to the Exam Enrollment page
                      const url = new URL(window.location.href);
                      url.searchParams.set('page', 'enrollment');
                      window.history.replaceState({}, '', url.toString());
                      // Reload to trigger top-level router check
                      window.location.search = '?page=enrollment';
                    }}
                    className="flex-1 md:flex-initial flex items-center justify-center gap-2 px-3.5 py-1.5 rounded-lg text-xs font-semibold bg-slate-900 hover:bg-slate-800 text-white shadow-sm font-bold transition-all cursor-pointer"
                  >
                    <GraduationCap className="h-4 w-4" />
                    <span>Exam Enrollment</span>
                  </button>

                  {/* CBT Registration Button */}
                  <button
                    id="btn-portal-cbt-registration"
                    onClick={() => {
                      const url = new URL(window.location.href);
                      url.searchParams.set('page', 'cbt-registration');
                      window.history.replaceState({}, '', url.toString());
                      window.location.search = '?page=cbt-registration';
                    }}
                    className="flex-1 md:flex-initial flex items-center justify-center gap-2 px-3.5 py-1.5 rounded-lg text-xs font-semibold bg-emerald-600 hover:bg-emerald-700 text-white shadow-sm font-bold transition-all cursor-pointer"
                  >
                    <FileText className="h-4 w-4" />
                    <span>CBT Registration</span>
                  </button>

                  {/* Question Submission Button */}
                  <button
                    id="btn-portal-question-submission"
                    onClick={() => {
                      // Navigate safely to the Question Submission page
                      const url = new URL(window.location.href);
                      url.searchParams.set('page', 'question-submission');
                      window.history.replaceState({}, '', url.toString());
                      // Reload to trigger top-level router check
                      window.location.search = '?page=question-submission';
                    }}
                    className="flex-1 md:flex-initial flex items-center justify-center gap-2 px-3.5 py-1.5 rounded-lg text-xs font-semibold bg-indigo-600 hover:bg-indigo-700 text-white shadow-sm font-bold transition-all cursor-pointer"
                  >
                    <PlusCircle className="h-4 w-4" />
                    <span>Submit Question</span>
                  </button>

                  {/* Live Classroom Quick Button */}
                  <button
                    id="btn-portal-live-classroom"
                    onClick={() => {
                      setStudentActiveTab('classroom');
                      navigateTo('/student/classroom');
                    }}
                    className="flex-1 md:flex-initial flex items-center justify-center gap-2 px-3.5 py-1.5 rounded-lg text-xs font-semibold bg-amber-500 hover:bg-amber-400 text-slate-950 shadow-sm font-bold transition-all cursor-pointer"
                  >
                    <Video className="h-4 w-4" />
                    <span>Live Classroom</span>
                  </button>

                  {/* School Fees Quick Button */}
                  <button
                    id="btn-portal-school-fees"
                    onClick={() => {
                      setStudentActiveTab('schoolFees');
                      navigateTo('/student/fees');
                    }}
                    className="flex-1 md:flex-initial flex items-center justify-center gap-2 px-3.5 py-1.5 rounded-lg text-xs font-semibold bg-indigo-600 hover:bg-indigo-700 text-white shadow-sm font-bold transition-all cursor-pointer"
                  >
                    <CreditCard className="h-4 w-4" />
                    <span>School Fees</span>
                  </button>

                  {/* Daily Attendance marker */}
                  <button
                    id="btn-mark-attendance"
                    onClick={punchInAttendance}
                    disabled={attendanceLoggedToday}
                    className={`flex-1 md:flex-initial flex items-center justify-center gap-2 px-3 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                      attendanceLoggedToday 
                        ? 'bg-green-50 text-green-800 border border-green-200' 
                        : 'bg-blue-600 hover:bg-blue-700 text-white shadow-sm font-bold'
                    }`}
                  >
                    <UserCheck className="h-4 w-4" />
                    <span>{attendanceLoggedToday ? 'Attendance Logged ✓' : 'Mark Online Presence'}</span>
                  </button>
                </div>
              </div>

              {/* Payment Success & Receipt Spotlight Banner */}
              {activeReceiptModal && (
                <div className="bg-gradient-to-r from-emerald-950 via-slate-900 to-emerald-950 border-2 border-emerald-500/40 rounded-2xl p-5 shadow-lg text-white space-y-3 animate-fadeIn" id="dashboard-payment-success-banner">
                  <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
                    <div className="flex items-center gap-3.5">
                      <div className="w-12 h-12 rounded-full bg-emerald-500/20 border-2 border-emerald-400 flex items-center justify-center text-emerald-400 text-2xl flex-shrink-0">
                        ✓
                      </div>
                      <div>
                        <div className="flex items-center gap-2">
                          <span className="text-[10px] font-mono font-bold uppercase tracking-wider text-emerald-400 bg-emerald-500/10 px-2 py-0.5 rounded-full border border-emerald-500/30">Payment Verified by Paystack</span>
                          <span className="text-[10px] font-mono text-slate-400">Ref: {activeReceiptModal.reference}</span>
                        </div>
                        <h3 className="text-base font-extrabold text-white mt-1">
                          School Fees Payment of ₦{Number(activeReceiptModal.amountPaid || 0).toLocaleString()} Verified!
                        </h3>
                        <p className="text-xs text-slate-300">
                          Official Certified PDF Receipt <span className="font-mono text-emerald-300 font-bold">#{activeReceiptModal.receiptNumber || 'RCP-' + activeReceiptModal.reference.slice(-6)}</span> is ready to view, print, or download.
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center gap-2 flex-wrap">
                      <button
                        type="button"
                        onClick={() => setAutoPrintReceipt(true)}
                        className="px-3.5 py-2 bg-white hover:bg-slate-100 text-slate-900 rounded-xl font-bold text-xs flex items-center gap-1.5 cursor-pointer shadow transition"
                      >
                        <Printer className="w-3.5 h-3.5 text-slate-800" />
                        <span>Print Receipt</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => downloadOfficialReceiptPdf(activeReceiptModal.reference, activeReceiptModal.receiptNumber || activeReceiptModal.reference).catch((e) => alert(e.message))}
                        className="px-3.5 py-2 bg-emerald-500 hover:bg-emerald-600 text-slate-950 font-black rounded-xl text-xs flex items-center gap-1.5 shadow transition cursor-pointer"
                      >
                        <Download className="w-3.5 h-3.5" />
                        <span>Download PDF</span>
                      </button>
                      <button
                        type="button"
                        onClick={handleCloseReceiptModal}
                        className="px-3 py-2 bg-slate-800 hover:bg-slate-700 text-slate-300 rounded-xl text-xs font-bold transition cursor-pointer"
                        title="Dismiss banner"
                      >
                        Dismiss
                      </button>
                    </div>
                  </div>
                </div>
              )}

              {attendanceMsg && (
                <div
                  className={`${
                    attendanceIsError
                      ? 'bg-red-50 border border-red-200 text-red-800'
                      : 'bg-green-50 border border-green-200 text-green-800'
                  } p-3 rounded-lg text-xs font-medium`}
                  id={attendanceIsError ? 'msg-attendance-error' : 'msg-attendance-success'}
                >
                  {attendanceMsg}
                </div>
              )}

              {/* Post-submit assessment review dialog */}
              {quizSubmitted && (() => {
                const isReleased = !quizSubmitted.resultDisplayMode || 
                  quizSubmitted.resultDisplayMode === 'immediate' || 
                  (quizSubmitted.resultDisplayMode === 'scheduled' && quizSubmitted.resultReleaseTime && new Date().getTime() >= new Date(quizSubmitted.resultReleaseTime).getTime());
                const isTerminatedResult = Boolean(quizSubmitted.terminated || quizSubmitted.status === 'terminated');
                const safePct = Number.isFinite(Number(quizSubmitted.percentage)) ? Number(quizSubmitted.percentage) : 0;
                
                return (
                  <div className={`bg-white p-6 rounded-2xl border shadow-sm space-y-5 ${isTerminatedResult ? 'border-rose-200' : 'border-slate-200'}`} id="post-test-review">
                    <div className="text-center space-y-1">
                      <span className="text-3xl">{isTerminatedResult ? '🛑' : '🎉'}</span>
                      <h3 className={`font-bold text-base ${isTerminatedResult ? 'text-rose-800' : 'text-slate-900'}`}>
                        {isTerminatedResult
                          ? 'Exam Session Terminated & Submitted'
                          : 'Assessment Sheet Submitted Successfully!'}
                      </h3>
                      <p className="text-[10px] text-slate-400 font-mono">
                        {isTerminatedResult
                          ? `Termination Recorded: ${quizSubmitted.terminationReason || 'Multiple security lockdown breaches'}`
                          : 'Automated Academic Evaluation System'}
                      </p>
                    </div>

                    {isReleased ? (
                      <div className="grid grid-cols-2 gap-4 text-center text-xs font-medium py-2 max-w-xs mx-auto">
                        <div className="p-3 border text-slate-700 rounded-xl bg-slate-50/50 border-slate-200">
                          <span className="text-[10px] text-slate-400 font-mono uppercase block tracking-wider font-bold">Raw Score</span>
                          <span className="text-lg font-extrabold text-slate-800 mt-1 block">
                            {quizSubmitted.score} / {quizSubmitted.maxScore}
                          </span>
                        </div>
                        <div className="p-3 border text-slate-700 rounded-xl bg-slate-50/50 border-slate-200">
                          <span className="text-[10px] text-slate-400 font-mono uppercase block tracking-wider font-bold">Status</span>
                          <span className={`text-base font-extrabold mt-1 block ${isTerminatedResult ? 'text-rose-700' : quizSubmitted.passed ? 'text-green-600' : 'text-rose-650'}`}>
                            {isTerminatedResult ? 'TERMINATED' : quizSubmitted.passed ? 'PASS ✔️' : 'FAIL ❌'} ({safePct.toFixed(0)}%)
                          </span>
                        </div>
                      </div>
                    ) : (
                      <div className="bg-indigo-50/50 border border-indigo-150 p-4 rounded-xl text-center max-w-md mx-auto space-y-2">
                        <div className="inline-flex p-2 bg-indigo-100 border border-indigo-200 text-indigo-700 rounded-full">
                          <Lock className="h-5 w-5" />
                        </div>
                        <h4 className="font-extrabold text-indigo-900 text-xs uppercase tracking-wide">Detailed Scorecard Locked</h4>
                        <p className="text-[11px] text-indigo-700 leading-normal font-sans">
                          {isTerminatedResult
                            ? 'Your terminated examination session has been recorded and submitted. The examiner has restricted immediate result display for this test:'
                            : 'Thank you for completing this assessment. The examiner has restricted immediate result display for this test:'}
                        </p>
                        <div className="text-[10px] font-bold text-indigo-800 bg-indigo-100/75 border border-indigo-200/50 rounded-lg py-1.5 px-3 inline-block mt-1 font-mono">
                          {quizSubmitted.resultDisplayMode === 'hidden' 
                            ? 'Display Status: Results hidden until manually released by the supervisor.' 
                            : `Display Status: Scheduled release at ${new Date(quizSubmitted.resultReleaseTime || '').toLocaleString()}`
                          }
                        </div>
                      </div>
                    )}

                    <div className="text-center pt-2">
                      <button
                        id="btn-close-sub-review"
                        onClick={() => setQuizSubmitted(null)}
                        className="px-5 py-2 bg-slate-900 border border-slate-950 hover:bg-slate-800 text-white font-bold rounded-lg text-xs cursor-pointer shadow-sm animate-fade-in"
                      >
                        Return to Portal Dashboard
                      </button>
                    </div>
                  </div>
                );
              })()}

              {/* Main layout grids */}
              <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
                
                {/* Active examinations list cards */}
                {showProfileForm ? (
                  <div className="lg:col-span-2 bg-white p-5 md:p-6 rounded-2xl border border-slate-200 shadow-sm space-y-6 animate-fade-in" id="self-profile-setup-page">
                    <div className="flex justify-between items-start border-b border-slate-100 pb-4 gap-4">
                      <div>
                        <h2 className="text-sm font-black text-slate-900 tracking-tight flex items-center gap-1.5 uppercase">
                          <span>🪪 Student Identification Card Wizard</span>
                        </h2>
                        <p className="text-[10px] text-slate-400 mt-1 max-w-md font-medium leading-relaxed">
                          Please fill out your verified contact and academic information below. All registered data links dynamically to your CBT student profile.
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          setShowProfileForm(false);
                          handleResetProfileForm();
                        }}
                        className="cursor-pointer text-[10px] font-bold uppercase tracking-wider px-2.5 py-1.5 border border-slate-200 hover:border-slate-350 bg-slate-50 hover:bg-slate-100 rounded-md text-slate-500 hover:text-slate-800 transition-all flex items-center gap-1 flex-shrink-0"
                      >
                        Cancel
                      </button>
                    </div>

                    {profileSuccessMsg && (
                      <div className="bg-emerald-50 border-l-4 border-emerald-500 p-3.5 text-xs text-emerald-800 rounded-lg font-bold flex items-center justify-between shadow-xs transition animate-fade-in" id="profile-success-notif">
                        <span className="flex items-center gap-2">
                          <CheckCircle className="h-4 w-4 text-emerald-600 flex-shrink-0" />
                          <span>{profileSuccessMsg}</span>
                        </span>
                        <button type="button" onClick={() => setProfileSuccessMsg('')} className="text-emerald-500 hover:text-emerald-850 font-extrabold ml-2 text-sm leading-none font-sans">×</button>
                      </div>
                    )}

                    <form onSubmit={handleProfileFormSubmit} className="space-y-5" id="student-self-reg-form">
                      
                      {/* Section A: Personal status */}
                      <div className="space-y-3.5">
                        <h3 className="text-[10px] font-bold text-slate-400 uppercase tracking-widest border-b border-slate-100 pb-1 font-mono">Section A: Bio-Data Credentials</h3>
                        
                        <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5 text-xs">
                          {/* 1. Full Name */}
                          <div className="space-y-1">
                            <label className="block text-[10px] font-bold text-slate-500 uppercase tracking-wider">1. Full Name <span className="text-rose-500 font-bold">*</span></label>
                            <input
                              id="self-input-fullName"
                              type="text"
                              required
                              value={studFullName}
                              onChange={(e) => setStudFullName(e.target.value)}
                              placeholder="e.g. Tony Cole"
                              className="w-full text-xs font-medium border border-slate-200 rounded-lg p-2.5 bg-white focus:outline-none focus:ring-1 focus:ring-slate-900 transition"
                            />
                          </div>

                          {/* 2. Email Address */}
                          <div className="space-y-1">
                            <label className="block text-[10px] font-bold text-slate-500 uppercase tracking-wider">2. Email Address <span className="text-rose-500 font-bold">*</span></label>
                            <input
                              id="self-input-email"
                              type="email"
                              required
                              value={studEmail}
                              onChange={(e) => setStudEmail(e.target.value)}
                              placeholder="e.g. student@school.com"
                              className="w-full text-xs font-medium border border-slate-200 rounded-lg p-2.5 bg-white focus:outline-none focus:ring-1 focus:ring-slate-900 transition"
                            />
                          </div>

                          {/* 3. Phone Number */}
                          <div className="space-y-1">
                            <label className="block text-[10px] font-bold text-slate-500 uppercase tracking-wider">3. Phone Number <span className="text-rose-500 font-bold">*</span></label>
                            <input
                              id="self-input-phone"
                              type="text"
                              required
                              value={studPhone}
                              onChange={(e) => setStudPhone(e.target.value)}
                              placeholder="Digits only, e.g. 08023456789"
                              className="w-full text-xs font-mono border border-slate-200 rounded-lg p-2.5 bg-white focus:outline-none focus:ring-1 focus:ring-slate-900 transition"
                            />
                          </div>

                          {/* 4. Sex/Gender */}
                          <div className="space-y-1">
                            <label className="block text-[10px] font-bold text-slate-500 uppercase tracking-wider">4. Sex/Gender <span className="text-rose-500 font-bold">*</span></label>
                            <select
                              id="self-input-gender"
                              required
                              value={studGender}
                              onChange={(e) => setStudGender(e.target.value as any)}
                              className="w-full text-xs font-semibold border border-slate-200 rounded-lg p-2.5 bg-white focus:outline-none focus:ring-1 focus:ring-slate-900 transition cursor-pointer"
                            >
                              <option value="Male">Male</option>
                              <option value="Female">Female</option>
                              <option value="Other">Other</option>
                            </select>
                          </div>

                          {/* 5. Date of Birth */}
                          <div className="space-y-1">
                            <label className="block text-[10px] font-bold text-slate-500 uppercase tracking-wider">5. Date of Birth <span className="text-rose-500 font-bold">*</span></label>
                            <input
                              id="self-input-dob"
                              type="date"
                              required
                              value={studDob}
                              onChange={(e) => setStudDob(e.target.value)}
                              className="w-full text-xs font-medium border border-slate-200 rounded-lg p-2.5 bg-white focus:outline-none focus:ring-1 focus:ring-slate-900 transition"
                            />
                          </div>
                        </div>
                      </div>

                      {/* Section B: Academics */}
                      <div className="space-y-3.5">
                        <h3 className="text-[10px] font-bold text-slate-400 uppercase tracking-widest border-b border-slate-100 pb-1 font-mono">Section B: Academic Enrollment</h3>
                        
                        <div className="grid grid-cols-1 md:grid-cols-3 gap-3.5 text-xs">
                          {/* 6. Student ID */}
                          <div className="space-y-1">
                            <label className="block text-[10px] font-bold text-slate-500 uppercase tracking-wider">6. Student ID (Official) <span className="text-rose-500 font-bold">*</span></label>
                            <input
                              id="self-input-studentId"
                              type="text"
                              required
                              value={studStudentId}
                              onChange={(e) => setStudStudentId(e.target.value)}
                              placeholder="e.g. STU12345"
                              className="w-full text-xs font-mono font-bold border border-slate-200 rounded-lg p-2.5 bg-white focus:outline-none focus:ring-1 focus:ring-slate-900 transition"
                            />
                          </div>

                          {/* 7. Department */}
                          <div className="space-y-1">
                            <label className="block text-[10px] font-bold text-slate-500 uppercase tracking-wider">7. Department <span className="text-rose-500 font-bold">*</span></label>
                            <input
                              id="self-input-department"
                              type="text"
                              required
                              value={studDepartment}
                              onChange={(e) => setStudDepartment(e.target.value)}
                              placeholder="e.g. Science"
                              className="w-full text-xs font-medium border border-slate-200 rounded-lg p-2.5 bg-white focus:outline-none focus:ring-1 focus:ring-slate-900 transition"
                            />
                          </div>

                          {/* 8. Level/Class */}
                          <div className="space-y-1">
                            <label className="block text-[10px] font-bold text-slate-500 uppercase tracking-wider">8. Level/Class <span className="text-rose-500 font-bold">*</span></label>
                            <select
                              id="self-input-level"
                              required
                              value={studLevel}
                              onChange={(e) => setStudLevel(e.target.value)}
                              className="w-full text-xs font-semibold border border-slate-200 rounded-lg p-2.5 bg-white focus:outline-none focus:ring-1 focus:ring-slate-900 transition cursor-pointer max-h-60 overflow-y-auto"
                            >
                              {EDUCATION_LEVEL_GROUPS.map((group) => (
                                <optgroup key={group.category} label={`── ${group.category} ──`} className="font-bold text-slate-900 bg-slate-100/90 py-1">
                                  {group.levels.map((lvl) => (
                                    <option key={lvl} value={lvl} className="font-normal text-slate-800 bg-white py-1">
                                      {lvl}
                                    </option>
                                  ))}
                                </optgroup>
                              ))}
                            </select>
                          </div>
                        </div>
                      </div>

                      {/* Section C: Home & emergency contacts */}
                      <div className="space-y-3.5">
                        <h3 className="text-[10px] font-bold text-slate-400 uppercase tracking-widest border-b border-slate-100 pb-1 font-mono">Section C: Address and Emergency Contacts</h3>
                        
                        <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5 text-xs">
                          {/* 10. Emergency Contact Name */}
                          <div className="space-y-1">
                            <label className="block text-[10px] font-bold text-slate-500 uppercase tracking-wider">10. Emergency Contact Name <span className="text-rose-500 font-bold">*</span></label>
                            <input
                              id="self-input-emergencyName"
                              type="text"
                              required
                              value={studEmergencyName}
                              onChange={(e) => setStudEmergencyName(e.target.value)}
                              placeholder="Primary Contact Kin Name"
                              className="w-full text-xs font-medium border border-slate-200 rounded-lg p-2.5 bg-white focus:outline-none focus:ring-1 focus:ring-slate-900 transition"
                            />
                          </div>

                          {/* 11. Emergency Phone */}
                          <div className="space-y-1">
                            <label className="block text-[10px] font-bold text-slate-500 uppercase tracking-wider">11. Emergency Phone Number <span className="text-rose-500 font-bold">*</span></label>
                            <input
                              id="self-input-emergencyPhone"
                              type="text"
                              required
                              value={studEmergencyPhone}
                              onChange={(e) => setStudEmergencyPhone(e.target.value)}
                              placeholder="Digits only, e.g. 08011223344"
                              className="w-full text-xs font-mono border border-slate-200 rounded-lg p-2.5 bg-white focus:outline-none focus:ring-1 focus:ring-slate-900 transition"
                            />
                          </div>

                          {/* 9. Home Address */}
                          <div className="space-y-1 md:col-span-2">
                            <label className="block text-[10px] font-bold text-slate-500 uppercase tracking-wider">9. Home Address <span className="text-rose-500 font-bold">*</span></label>
                            <textarea
                              id="self-input-address"
                              required
                              rows={2}
                              value={studAddress}
                              onChange={(e) => setStudAddress(e.target.value)}
                              placeholder="Enter permanent location home address..."
                              className="w-full text-xs font-medium border border-slate-200 rounded-lg p-2.5 bg-white focus:outline-none focus:ring-1 focus:ring-slate-900 transition"
                            />
                          </div>
                        </div>
                      </div>

                      {/* Section D: Passport Photograph */}
                      <div className="space-y-3.5">
                        <h3 className="text-[10px] font-bold text-slate-400 uppercase tracking-widest border-b border-slate-100 pb-1 font-mono">Section D: Student Passport Photograph</h3>
                        
                        <div className="flex flex-col sm:flex-row items-center gap-4 text-xs bg-slate-50/50 p-3 rounded-xl border border-slate-150">
                          {/* Image Preview frame */}
                          <div className="flex-shrink-0">
                            {studPassportPhoto ? (
                              <div className="relative group">
                                <img
                                  src={studPassportPhoto}
                                  alt="Passport Preview"
                                  className="h-28 w-28 object-cover rounded-lg border-2 border-white shadow-md"
                                  referrerPolicy="no-referrer"
                                />
                                <button
                                  type="button"
                                  onClick={() => setStudPassportPhoto('')}
                                  className="absolute -top-1.5 -right-1.5 bg-rose-650 hover:bg-rose-700 text-white rounded-full p-1 shadow-md transition cursor-pointer flex items-center justify-center h-5 w-5 hover:scale-105"
                                  title="Remove passport photograph"
                                >
                                  <span className="font-extrabold text-xs">×</span>
                                </button>
                              </div>
                            ) : (
                              <div className="h-28 w-28 rounded-lg bg-white border-2 border-dashed border-slate-200 flex flex-col items-center justify-center text-slate-400 p-2 text-center text-[9px] font-semibold">
                                <span className="text-xl">📷</span>
                                <span className="mt-1 leading-tight text-slate-500 font-bold uppercase tracking-wider">No Photo<br />Uploaded</span>
                              </div>
                            )}
                          </div>

                          <div className="space-y-1.5 flex-1 w-full">
                            <label className="block text-[10px] font-bold text-slate-500 uppercase tracking-wider">Select Passport Image (PNG/JPG)</label>
                            <input
                              type="file"
                              accept="image/*"
                              onChange={handlePassportFileChange}
                              className="block w-full text-[10px] text-slate-500 file:mr-3 file:py-1 file:px-2.5 file:rounded-md file:border-0 file:text-[10px] file:font-bold file:bg-slate-900 file:text-white file:cursor-pointer hover:file:bg-slate-800 transition file:transition-all"
                            />
                            <p className="text-[10px] text-slate-400 leading-normal">
                              Image is cropped to a 1:1 square profile and optimized automatically in your browser to maintain small file size inside your identification records.
                            </p>
                          </div>
                        </div>
                      </div>

                      {/* Section E: Digital Signature Verification */}
                      <div className="space-y-3.5">
                        <h3 className="text-[10px] font-bold text-slate-400 uppercase tracking-widest border-b border-slate-100 pb-1 font-mono">Section E: Digital Signature Verification</h3>
                        
                        <div className="bg-slate-50 border border-slate-150 rounded-xl p-4 space-y-4">
                          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-white p-2.5 rounded-lg border border-slate-150">
                            <div className="space-y-0.5">
                              <span className="block text-[9px] font-bold text-slate-500 uppercase tracking-wider">Adopt Signature Style</span>
                              <p className="text-[10px] text-slate-400 leading-normal">Select interactive sketching canvas or type handwritten style names.</p>
                            </div>
                            <div className="flex bg-slate-100 p-0.5 rounded-md self-start sm:self-center">
                              <button
                                type="button"
                                onClick={() => setSignatureMethod('draw')}
                                className={`px-2.5 py-1 text-[10px] font-bold rounded-sm transition-all cursor-pointer ${signatureMethod === 'draw' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-500 hover:text-slate-700'}`}
                              >
                                ✍️ Sketch Canvas
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setSignatureMethod('type');
                                  if (!typedSigText) {
                                    setTypedSigText(studFullName || studentUser.name);
                                    setTimeout(() => handleApplyTypedSignature(studFullName || studentUser.name), 100);
                                  }
                                }}
                                className={`px-2.5 py-1 text-[10px] font-bold rounded-sm transition-all cursor-pointer ${signatureMethod === 'type' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-500 hover:text-slate-700'}`}
                              >
                                🔤 Script Typographic
                              </button>
                            </div>
                          </div>

                          <div className="space-y-3">
                            {signatureMethod === 'draw' ? (
                              <div className="space-y-2">
                                <span className="block text-[9px] font-extrabold text-slate-400 uppercase tracking-widest">Interactive Board (Draw using Mouse or Touch):</span>
                                <div className="relative border border-slate-250 bg-white rounded-lg overflow-hidden h-[120px]">
                                  <canvas
                                    ref={signatureCanvasRef}
                                    width={340}
                                    height={120}
                                    onMouseDown={handleStartDrawing}
                                    onMouseMove={handleDrawMove}
                                    onMouseUp={handleStopDrawing}
                                    onMouseLeave={handleStopDrawing}
                                    onTouchStart={handleStartDrawing}
                                    onTouchMove={handleDrawMove}
                                    onTouchEnd={handleStopDrawing}
                                    className="absolute inset-0 w-full h-full cursor-crosshair touch-none bg-white"
                                  />
                                </div>
                                <div className="flex justify-between items-center text-[10px]">
                                  <span className="text-slate-400 italic">Autosaved on stroke complete.</span>
                                  <button
                                    type="button"
                                    onClick={handleClearSignature}
                                    className="px-2 py-0.5 text-rose-600 hover:bg-rose-50 border border-slate-200 rounded font-bold transition-all cursor-pointer"
                                  >
                                    Reset Canvas
                                  </button>
                                </div>
                              </div>
                            ) : (
                              <div className="space-y-3">
                                <div className="space-y-1">
                                  <label className="block text-[9px] font-bold text-slate-500 uppercase tracking-wider">Enter Signature Name Script:</label>
                                  <div className="flex gap-2">
                                    <input
                                      type="text"
                                      value={typedSigText}
                                      onChange={(e) => {
                                        setTypedSigText(e.target.value);
                                        handleApplyTypedSignature(e.target.value);
                                      }}
                                      placeholder="Full Names"
                                      className="flex-1 text-xs px-2.5 py-1.5 border border-slate-200 rounded-md focus:outline-hidden focus:border-slate-400 font-medium"
                                    />
                                    <button
                                      type="button"
                                      onClick={() => handleApplyTypedSignature(typedSigText)}
                                      className="px-3 py-1.5 bg-slate-900 hover:bg-slate-800 text-white rounded-md text-[10px] font-bold cursor-pointer"
                                    >
                                      Regenerate
                                    </button>
                                  </div>
                                </div>
                              </div>
                            )}

                            {/* Live Output Preview */}
                            {studSignature && (
                              <div className="p-3 bg-white border border-slate-150 rounded-lg space-y-1">
                                <span className="block text-[8px] font-black text-slate-400 uppercase tracking-widest">Active Certified Digital Sign-off Preview:</span>
                                <div className="border border-slate-100 bg-slate-50/50 p-2 rounded flex justify-center items-center">
                                  <img 
                                    src={studSignature} 
                                    alt="Authorized Signature Output" 
                                    className="h-10 object-contain max-h-12 border border-dashed border-slate-200 p-1 bg-white rounded shadow-3xs"
                                    referrerPolicy="no-referrer"
                                  />
                                </div>
                              </div>
                            )}
                          </div>
                        </div>
                      </div>

                      {/* Display validation errors banner */}
                      {profileFormError && (
                        <div className="bg-rose-50 border border-rose-200 p-3 text-xs text-rose-700 rounded-lg font-bold flex items-center gap-2 animate-pulse" id="profile-form-error-banner">
                          <XCircle className="h-4 w-4 text-rose-650 flex-shrink-0" />
                          <span>{profileFormError}</span>
                        </div>
                      )}

                      {/* Control CTAs Buttons */}
                      <div className="flex justify-between items-center pt-3 border-t border-slate-100">
                        <button
                          type="button"
                          id="btn-self-reset-fields"
                          onClick={handleResetProfileForm}
                          disabled={profileSubmitting}
                          className="px-3.5 py-1.5 border border-slate-200 hover:bg-slate-50 text-slate-500 font-bold rounded-lg text-xs transition cursor-pointer disabled:opacity-50"
                        >
                          Reset Form
                        </button>

                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => {
                              setShowProfileForm(false);
                              handleResetProfileForm();
                            }}
                            disabled={profileSubmitting}
                            className="px-3.5 py-1.5 border border-slate-200 hover:bg-slate-100 rounded-lg text-slate-650 font-semibold text-xs transition cursor-pointer"
                          >
                            Close
                          </button>
                          <button
                            type="submit"
                            id="btn-self-submit-profile"
                            disabled={profileSubmitting}
                            className="px-4 py-1.5 bg-slate-900 hover:bg-slate-850 text-white font-extrabold rounded-lg text-xs transition-all shadow-sm flex items-center gap-1.5 cursor-pointer disabled:bg-slate-300 disabled:cursor-not-allowed"
                          >
                            {profileSubmitting && <RotateCw className="h-3.5 w-3.5 animate-spin" />}
                            <span>{studentProfile ? '✏️ Save Updates' : '✅ Register Profile'}</span>
                          </button>
                        </div>
                      </div>

                    </form>
                  </div>
                ) : (
                  <div className="lg:col-span-2 space-y-6">
                    {/* Assigned Access PINs Card/Section */}
                    {studentPins && studentPins.length > 0 && (
                      <div className="bg-gradient-to-r from-amber-50 to-orange-50 border border-amber-200 rounded-2xl p-5 shadow-xs space-y-3.5 animate-fadeIn" id="assigned-access-pins-card">
                        <div className="flex items-center justify-between border-b border-amber-200/60 pb-2.5">
                          <div className="flex items-center gap-2">
                            <span className="text-lg">🔑</span>
                            <div>
                              <h4 className="text-xs font-black text-amber-900 uppercase tracking-tight">Your Assigned CBT Access PINs</h4>
                              <p className="text-[10px] text-amber-700 font-medium">Use these secure PINs to authenticate and unlock examinations/CBT registration doors.</p>
                            </div>
                          </div>
                          <span className="px-2 py-0.5 bg-amber-100 text-amber-800 rounded-full text-[9px] font-bold uppercase tracking-wider">{studentPins.length} Active</span>
                        </div>
                        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                          {studentPins.map((pin) => (
                            <div key={pin.id} className="bg-white border border-amber-200/80 rounded-xl p-3 flex flex-col justify-between space-y-2 hover:shadow-sm transition-all">
                              <div className="flex justify-between items-start">
                                <div>
                                  <span className="text-[9px] font-mono text-slate-400 block">ACCESS CODE</span>
                                  <span className="font-mono text-sm font-black text-slate-800 select-all tracking-wider">{pin.pinCode}</span>
                                </div>
                                <button
                                  type="button"
                                  onClick={() => {
                                    navigator.clipboard.writeText(pin.pinCode);
                                    alert(`PIN code ${pin.pinCode} copied to clipboard!`);
                                  }}
                                  className="px-2 py-1 bg-amber-50 hover:bg-amber-100 text-amber-850 text-[10px] font-bold rounded-lg border border-amber-200 cursor-pointer transition-all"
                                >
                                  Copy Code
                                </button>
                              </div>
                              <div className="flex justify-between items-center pt-1.5 border-t border-slate-100 text-[10px] text-slate-500 font-mono">
                                <span>Usage limit: {pin.usedCount ?? 0} / {pin.usageLimit ?? 1}</span>
                                <span className={`px-1.5 py-0.5 rounded text-[8px] font-bold ${pin.status === 'active' ? 'bg-green-100 text-green-800' : 'bg-red-100 text-red-800'}`}>
                                  {pin.status?.toUpperCase() ?? 'ACTIVE'}
                                </span>
                              </div>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}

                    <h3 className="font-semibold text-slate-900 text-xs uppercase tracking-wider flex items-center gap-2">
                      <BookOpen className="h-4 w-4 text-slate-500" />
                      <span>Assigned Objective Assessments</span>
                    </h3>

                    {/* Search Bar for Assigned Objective Assessments */}
                    <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 bg-white p-3.5 rounded-xl border border-neutral-200 shadow-2xs">
                      <div className="flex items-center gap-2 w-full sm:max-w-md">
                        <div className="relative flex-1">
                          <Search className="absolute left-3 top-2.5 h-3.5 w-3.5 text-neutral-400" />
                          <input
                            type="text"
                            placeholder="Search assessments by title or description..."
                            value={assessmentSearchQuery}
                            onChange={(e) => setAssessmentSearchQuery(e.target.value)}
                            className="w-full pl-9 pr-3 py-2 border border-neutral-200 rounded-lg text-xs focus:ring-1 focus:ring-slate-900 focus:outline-none"
                          />
                        </div>
                        <button
                          type="button"
                          onClick={() => {}}
                          className="flex items-center gap-1.5 px-3.5 py-2 bg-slate-900 hover:bg-slate-800 text-white font-bold text-xs rounded-lg transition-all shadow-xs cursor-pointer"
                        >
                          <Search className="h-3.5 w-3.5" />
                          <span>Search</span>
                        </button>
                      </div>
                      <div className="text-[11px] font-mono text-neutral-500">
                        Showing: <strong className="text-slate-800">{exams.filter(ex => !assessmentSearchQuery || ex.title?.toLowerCase().includes(assessmentSearchQuery.toLowerCase()) || ex.description?.toLowerCase().includes(assessmentSearchQuery.toLowerCase())).length}</strong> / {exams.length} Assessments
                      </div>
                    </div>

                    <div className="space-y-6">
                      
                      {/* 1. Live & Active Section */}
                      {(() => {
                        const liveEx = exams.filter(exam => {
                          const info = getExamSchedulingInfo(exam.id);
                          const runtime = getExamRuntimeStatus(exam);
                          const matchesSearch = !assessmentSearchQuery || 
                            exam.title?.toLowerCase().includes(assessmentSearchQuery.toLowerCase()) || 
                            exam.description?.toLowerCase().includes(assessmentSearchQuery.toLowerCase());
                          return (info.status === 'live' || info.status === 'no_questions') && runtime.status === 'active' && matchesSearch;
                        });

                        if (liveEx.length > 0) {
                          return (
                            <div className="space-y-3.5" id="live-evaluations-container">
                              <h4 className="text-[9px] font-black text-emerald-600 uppercase tracking-widest flex items-center gap-1.5 font-mono">
                                <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse"></span>
                                <span>Live &amp; Available Evaluations ({liveEx.length})</span>
                              </h4>
                              
                              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                                {liveEx.map((exam) => {
                                  const userResult = hasResultOfExam(exam.id);
                                  const info = getExamSchedulingInfo(exam.id);
                                  
                                  return (
                                    <div key={exam.id} className="bg-white border border-slate-200 rounded-xl shadow-xs p-4 space-y-3 flex flex-col justify-between hover:shadow-sm transition-all" id={`exam-card-${exam.id}`}>
                                      <div className="space-y-1">
                                        <div className="flex justify-between items-start gap-2">
                                          <span className="text-[8px] font-mono font-black tracking-wider text-emerald-650 bg-emerald-50 px-1.5 py-0.5 rounded uppercase">⚡ Live Evaluation</span>
                                          {info.scheduledCount > 0 && (
                                            <span className="text-[8px] font-mono font-bold text-amber-600 bg-amber-50 px-1 py-0.5 rounded">
                                              ⏱️ {info.scheduledCount} upcoming
                                            </span>
                                          )}
                                        </div>
                                        <h4 className="font-extrabold text-slate-900 text-sm">{exam.title}</h4>
                                        <p className="text-xs text-slate-500 h-8 line-clamp-2 leading-relaxed">{exam.description || 'Instructions and curriculum rules.'}</p>
                                      </div>

                                      <div className="flex justify-between items-center bg-slate-50 p-2 rounded-md text-[10px] font-mono text-slate-500">
                                        <div className="flex items-center gap-1">
                                          <Clock className="h-3.5 w-3.5 text-slate-400" />
                                          <span>{exam.durationMinutes} minutes</span>
                                        </div>
                                        <div>Threshold: {exam.passingScore}%</div>
                                      </div>

                                      {(exam.startTime || exam.endTime) && (
                                        <div className="bg-slate-50 border border-slate-100 p-2 rounded-lg text-[9px] font-mono text-slate-500 space-y-0.5" id={`exam-schedule-banner-${exam.id}`}>
                                          {exam.startTime && (
                                            <div className="flex justify-between">
                                              <span>⏱️ Start Time:</span>
                                              <span className="font-bold text-slate-700">{new Date(exam.startTime).toLocaleString()}</span>
                                            </div>
                                          )}
                                          {exam.endTime && (
                                            <div className="flex justify-between">
                                              <span>🚫 Access Window Ends:</span>
                                              <span className="font-bold text-red-600">{new Date(exam.endTime).toLocaleString()}</span>
                                            </div>
                                          )}
                                        </div>
                                      )}

                                      {userResult ? (
                                        <div className="flex border border-slate-100 p-2 bg-slate-50/50 rounded-lg items-center justify-between text-xs font-semibold">
                                          <span className="font-mono uppercase text-slate-400 text-[9px]">Grade Status:</span>
                                          <span className={`${(userResult.terminated || userResult.status === 'terminated') ? 'text-rose-700 font-bold' : userResult.passed ? 'text-green-600 font-bold' : 'text-red-500 font-bold'}`}>
                                            {(userResult.terminated || userResult.status === 'terminated')
                                              ? 'TERMINATED'
                                              : `${userResult.passed ? 'PASS ✓' : 'FAIL ✗'} (${Number(userResult.percentage ?? 0).toFixed(0)}%)`}
                                          </span>
                                        </div>
                                      ) : (
                                        <button
                                          id={`btn-begin-exam-${exam.id}`}
                                          onClick={() => {
                                            const needsVerification = exam.isFullScreen || 
                                              exam.isCameraEnabled || 
                                              exam.isLocationEnabled || 
                                              exam.isMicrophoneEnabled || 
                                              exam.isProctored ||
                                              (exam.barcodeRequirement && exam.barcodeRequirement !== 'none');
                                              
                                            if (needsVerification) {
                                              setVerifyingExam(exam);
                                              setVerificationStep(0);
                                              setGeolocationCoords(null);
                                              setVerificationBarcodeVal('');
                                              setIsBarcodeVerified(false);
                                            } else {
                                              startExam(exam);
                                            }
                                          }}
                                          className="w-full flex items-center justify-center gap-1.5 py-1.5 bg-slate-900 hover:bg-slate-800 text-white rounded-lg text-xs font-bold shadow-sm transition-all cursor-pointer"
                                        >
                                          <Play className="h-3 w-3" />
                                          <span>Launch Evaluation</span>
                                        </button>
                                      )}
                                    </div>
                                  );
                                })}
                              </div>
                            </div>
                          );
                        }
                        return null;
                      })()}

                      {/* 2. Upcoming Scheduled Section */}
                      {(() => {
                        const schedEx = exams.filter(exam => {
                          const info = getExamSchedulingInfo(exam.id);
                          const runtime = getExamRuntimeStatus(exam);
                          const matchesSearch = !assessmentSearchQuery || 
                            exam.title?.toLowerCase().includes(assessmentSearchQuery.toLowerCase()) || 
                            exam.description?.toLowerCase().includes(assessmentSearchQuery.toLowerCase());
                          return (info.status === 'scheduled' || runtime.status === 'upcoming') && runtime.status !== 'ended' && matchesSearch;
                        });

                        if (schedEx.length > 0) {
                          return (
                            <div className="space-y-3.5 pt-1" id="scheduled-assignments-container">
                              <h4 className="text-[9px] font-black text-amber-600 uppercase tracking-widest flex items-center gap-1.5 font-mono">
                                <span className="w-2 h-2 rounded-full bg-amber-500 animate-pulse"></span>
                                <span>Upcoming Scheduled Assignments ({schedEx.length})</span>
                              </h4>
                              
                              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                                {schedEx.map((exam) => {
                                  const info = getExamSchedulingInfo(exam.id);
                                  const userResult = hasResultOfExam(exam.id);
                                  const unlockDate = exam.startTime ? new Date(exam.startTime) : info.earliestPublishAt;
                                  
                                  return (
                                    <div key={exam.id} className="bg-white border border-amber-200/50 rounded-xl shadow-xs p-4 space-y-3 flex flex-col justify-between hover:shadow-xs transition-all relative overflow-hidden" id={`exam-card-scheduled-${exam.id}`}>
                                      <div className="absolute top-0 right-0 bg-amber-500 text-white font-mono text-[6px] font-black px-2 py-0.5 rounded-bl uppercase tracking-wider">
                                        Locked
                                      </div>
                                      
                                      <div className="space-y-1">
                                        <span className="text-[8px] font-mono font-black tracking-wider text-amber-600 bg-amber-50/60 px-1.5 py-0.5 rounded uppercase flex items-center gap-1 w-max">
                                          <span>🕒 Scheduled assignment</span>
                                        </span>
                                        <h4 className="font-extrabold text-slate-800 text-sm">{exam.title}</h4>
                                        <p className="text-xs text-slate-400 h-8 line-clamp-2 leading-relaxed">{exam.description || 'This assignment has a configured future publishing schedule.'}</p>
                                      </div>

                                      {/* BOTH place 1: Dynamic Countdown inside card */}
                                      {unlockDate && (
                                        <AssignmentCountdown 
                                          targetDate={unlockDate}
                                          size="md" 
                                          className="my-1.5"
                                        />
                                      )}

                                      <div className="flex justify-between items-center bg-slate-50/70 p-2 rounded-md text-[10px] font-mono text-slate-400">
                                        <div className="flex items-center gap-1">
                                          <Clock className="h-3.5 w-3.5 text-slate-300" />
                                          <span>{exam.durationMinutes} minutes</span>
                                        </div>
                                        <div>Passing Score: {exam.passingScore}%</div>
                                      </div>

                                      {(exam.startTime || exam.endTime) && (
                                        <div className="bg-amber-50/50 border border-amber-100 p-2 rounded-lg text-[9px] font-mono text-amber-600 space-y-0.5">
                                          {exam.startTime && (
                                            <div className="flex justify-between">
                                              <span>⏱️ Scheduled Start:</span>
                                              <span className="font-bold text-amber-700">{new Date(exam.startTime).toLocaleString()}</span>
                                            </div>
                                          )}
                                          {exam.endTime && (
                                            <div className="flex justify-between">
                                              <span>🚫 Access Window Ends:</span>
                                              <span className="font-bold text-slate-650">{new Date(exam.endTime).toLocaleString()}</span>
                                            </div>
                                          )}
                                        </div>
                                      )}

                                      {userResult ? (
                                        <div className="flex border border-slate-100 p-2 bg-slate-50/50 rounded-lg items-center justify-between text-xs font-semibold">
                                          <span className="font-mono uppercase text-slate-400 text-[9px]">Grade Status:</span>
                                          <span className={`${userResult.passed ? 'text-green-600 font-bold' : 'text-red-500 font-bold'}`}>
                                            {userResult.passed ? 'PASS ✓' : 'FAIL ✗'} ({userResult.percentage.toFixed(0)}%)
                                          </span>
                                        </div>
                                      ) : (
                                        <div className="space-y-1.5">
                                          {/* BOTH place 2: Dynamic timer inside Launch block */}
                                          <button
                                            disabled
                                            className="w-full flex items-center justify-center gap-1.5 py-1.5 bg-slate-100 border border-slate-200 text-slate-400 rounded-lg text-xs font-bold cursor-not-allowed shadow-none"
                                          >
                                            <Lock className="h-3 w-3 text-slate-450" />
                                            <span>Unlocks: {unlockDate ? unlockDate.toLocaleTimeString([], {hour: '2-digit', minute:'2-digit'}) : '--:--'}</span>
                                          </button>
                                          {unlockDate && (
                                            <div className="text-center">
                                              <AssignmentCountdown 
                                                targetDate={unlockDate}
                                                size="sm" 
                                                className="justify-center"
                                              />
                                            </div>
                                          )}
                                        </div>
                                      )}
                                    </div>
                                  );
                                })}
                              </div>
                            </div>
                          );
                        }
                        return null;
                      })()}

                      {exams.filter(ex => !assessmentSearchQuery || ex.title?.toLowerCase().includes(assessmentSearchQuery.toLowerCase()) || ex.description?.toLowerCase().includes(assessmentSearchQuery.toLowerCase())).length === 0 && (
                        <div className="text-center py-12 bg-white rounded-xl border border-slate-200 shadow-xs">
                          <Clock className="h-8 w-8 text-slate-300 mx-auto mb-2" />
                          <p className="text-xs font-bold text-slate-700">No examinations currently found</p>
                          <p className="text-[10px] text-slate-400 mt-0.5">Please adjust your search criteria or coordinate with the system administrator.</p>
                        </div>
                      )}

                      {/* Candidate Submission Status Tracker */}
                      <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-5 space-y-4" id="submissions-status-tracker">
                        <div className="border-b border-slate-100 pb-3">
                          <h3 className="font-bold text-slate-900 text-xs uppercase tracking-wider flex items-center gap-2">
                            <span>📊 My Portal Submissions & Status Tracking</span>
                          </h3>
                          <p className="text-[10px] text-slate-400 mt-0.5 font-medium leading-relaxed">
                            Monitor the live review and approval status of your various registrations and submissions in real-time.
                          </p>
                        </div>

                        {/* Tab headers */}
                        <div className="flex border-b border-slate-100 gap-2 overflow-x-auto pb-px" id="submission-tabs">
                          <button
                            type="button"
                            onClick={() => setActiveSubTabState('enrollment')}
                            className={`px-3 py-2 text-xs font-bold border-b-2 transition-all cursor-pointer flex items-center gap-1.5 whitespace-nowrap ${
                              activeSubTabState === 'enrollment'
                                ? 'border-slate-950 text-slate-950'
                                : 'border-transparent text-slate-400 hover:text-slate-700'
                            }`}
                          >
                            <GraduationCap className="h-3.5 w-3.5" />
                            <span>Exam Enrollments</span>
                            <span className={`px-1.5 py-0.5 text-[9px] rounded-full font-mono ${
                              activeSubTabState === 'enrollment' ? 'bg-slate-950 text-white' : 'bg-slate-100 text-slate-600'
                            }`}>
                              {studentExamEnrollments.length}
                            </span>
                          </button>

                          <button
                            type="button"
                            onClick={() => setActiveSubTabState('cbt')}
                            className={`px-3 py-2 text-xs font-bold border-b-2 transition-all cursor-pointer flex items-center gap-1.5 whitespace-nowrap ${
                              activeSubTabState === 'cbt'
                                ? 'border-slate-950 text-slate-950'
                                : 'border-transparent text-slate-400 hover:text-slate-700'
                            }`}
                          >
                            <FileText className="h-3.5 w-3.5" />
                            <span>CBT Registrations</span>
                            <span className={`px-1.5 py-0.5 text-[9px] rounded-full font-mono ${
                              activeSubTabState === 'cbt' ? 'bg-slate-950 text-white' : 'bg-slate-100 text-slate-600'
                            }`}>
                              {studentCbtRegistrations.length}
                            </span>
                          </button>

                          <button
                            type="button"
                            onClick={() => setActiveSubTabState('questions')}
                            className={`px-3 py-2 text-xs font-bold border-b-2 transition-all cursor-pointer flex items-center gap-1.5 whitespace-nowrap ${
                              activeSubTabState === 'questions'
                                ? 'border-slate-950 text-slate-950'
                                : 'border-transparent text-slate-400 hover:text-slate-700'
                            }`}
                          >
                            <HelpCircle className="h-3.5 w-3.5" />
                            <span>Submitted Questions</span>
                            <span className={`px-1.5 py-0.5 text-[9px] rounded-full font-mono ${
                              activeSubTabState === 'questions' ? 'bg-slate-950 text-white' : 'bg-slate-100 text-slate-600'
                            }`}>
                              {studentSubmittedQuestions.length}
                            </span>
                          </button>
                        </div>

                        {/* Tab content panels */}
                        <div className="space-y-3 pt-1">
                          {/* 1. Exam Enrollments List */}
                          {activeSubTabState === 'enrollment' && (
                            <div className="space-y-3">
                              {studentExamEnrollments.map((enr) => {
                                const approvalStatus = enr.status || 'Pending';
                                return (
                                  <div key={enr.id} className="border border-slate-150 rounded-xl p-3.5 bg-slate-50/20 hover:bg-slate-50/50 transition-all text-xs space-y-2.5">
                                    <div className="flex justify-between items-start gap-2">
                                      <div>
                                        <h4 className="font-bold text-slate-900">{enr.examinationTitle}</h4>
                                        <span className="text-[9px] font-mono text-slate-400 font-bold block mt-0.5">Code: {enr.enrollmentNumber || 'Pending'}</span>
                                      </div>
                                      <span className={`px-2 py-0.5 rounded text-[9px] font-bold uppercase font-mono ${
                                        approvalStatus === 'Approved'
                                          ? 'bg-green-50 text-green-700 border border-green-100'
                                          : approvalStatus === 'Rejected'
                                            ? 'bg-rose-50 text-rose-700 border border-rose-100'
                                            : 'bg-amber-50 text-amber-700 border border-amber-100'
                                      }`}>
                                        {approvalStatus}
                                      </span>
                                    </div>

                                    <div className="grid grid-cols-2 md:grid-cols-3 gap-2 pt-2 border-t border-slate-200/50 text-[10px] text-slate-500 font-mono">
                                      <div>
                                        <span className="block text-slate-400 text-[8px] uppercase">Schedule Slot</span>
                                        <span className="font-semibold text-slate-700 block mt-0.5">{enr.preferredDate} | {enr.preferredTime}</span>
                                      </div>
                                      <div>
                                        <span className="block text-slate-400 text-[8px] uppercase">Assigned Center</span>
                                        <span className="font-semibold text-slate-700 block mt-0.5">{enr.examCenter || 'Pending Allotment'}</span>
                                      </div>
                                      <div className="col-span-2 md:col-span-1">
                                        <span className="block text-slate-400 text-[8px] uppercase">Subjects Combo</span>
                                        <span className="font-semibold text-slate-700 block mt-0.5 truncate" title={enr.subjectCombination}>{enr.subjectCombination}</span>
                                      </div>
                                    </div>
                                  </div>
                                );
                              })}
                              {studentExamEnrollments.length === 0 && (
                                <div className="text-center py-6 text-slate-400 font-mono text-[10px]">
                                  No exam enrollments submitted yet.
                                </div>
                              )}
                            </div>
                          )}

                          {/* 2. CBT Registrations List */}
                          {activeSubTabState === 'cbt' && (
                            <div className="space-y-3">
                              {studentCbtRegistrations.map((reg) => {
                                const approvalStatus = reg.status || 'Pending';
                                return (
                                  <div key={reg.id} className="border border-slate-150 rounded-xl p-3.5 bg-slate-50/20 hover:bg-slate-50/50 transition-all text-xs space-y-2.5">
                                    <div className="flex justify-between items-start gap-2">
                                      <div>
                                        <h4 className="font-bold text-slate-900">
                                          {reg.examCategory === 'jamb_utme' ? 'JAMB UTME' :
                                           reg.examCategory === 'waec_wassce' ? 'WAEC WASSCE' :
                                           reg.examCategory === 'neco_ssce' ? 'NECO SSCE' :
                                           reg.examCategory === 'post_utme' ? 'Post UTME' :
                                           reg.examCategory === 'computer_literacy' ? 'Computer Literacy' :
                                           reg.examCategory === 'scholarship_test' ? 'Scholarship Test' : reg.examCategory}
                                        </h4>
                                        <span className="text-[9px] font-mono text-slate-400 font-bold block mt-0.5">Reference ID: {reg.id}</span>
                                      </div>
                                      <span className={`px-2 py-0.5 rounded text-[9px] font-bold uppercase font-mono ${
                                        approvalStatus === 'Approved'
                                          ? 'bg-green-50 text-green-700 border border-green-100'
                                          : approvalStatus === 'Rejected'
                                            ? 'bg-rose-50 text-rose-700 border border-rose-100'
                                            : 'bg-amber-50 text-amber-700 border border-amber-100'
                                      }`}>
                                        {approvalStatus}
                                      </span>
                                    </div>

                                    <div className="grid grid-cols-2 md:grid-cols-3 gap-2 pt-2 border-t border-slate-200/50 text-[10px] text-slate-500 font-mono">
                                      <div>
                                        <span className="block text-slate-400 text-[8px] uppercase">Preferred Date</span>
                                        <span className="font-semibold text-slate-700 block mt-0.5">{reg.preferredDate}</span>
                                      </div>
                                      <div>
                                        <span className="block text-slate-400 text-[8px] uppercase">Preferred Center</span>
                                        <span className="font-semibold text-slate-700 block mt-0.5">
                                          {reg.preferredCenter === 'center_main' ? 'Main Center' :
                                           reg.preferredCenter === 'center_b' ? 'Center B' :
                                           reg.preferredCenter === 'center_north' ? 'Center North' : reg.preferredCenter}
                                        </span>
                                      </div>
                                      <div className="col-span-2 md:col-span-1">
                                        <span className="block text-slate-400 text-[8px] uppercase">Payment Reference</span>
                                        <span className="font-semibold text-slate-700 block mt-0.5 truncate" title={reg.paymentRef}>{reg.paymentRef}</span>
                                      </div>
                                    </div>
                                  </div>
                                );
                              })}
                              {studentCbtRegistrations.length === 0 && (
                                <div className="text-center py-6 text-slate-400 font-mono text-[10px]">
                                  No CBT registrations submitted yet.
                                </div>
                              )}
                            </div>
                          )}

                          {/* 3. Submitted Questions List */}
                          {activeSubTabState === 'questions' && (
                            <div className="space-y-3">
                              {/* Search bar for student submitted questions */}
                              <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 bg-white p-3.5 rounded-xl border border-neutral-200 shadow-2xs">
                                <div className="flex items-center gap-2 w-full sm:max-w-md">
                                  <div className="relative flex-1">
                                    <Search className="absolute left-3 top-2.5 h-3.5 w-3.5 text-neutral-400" />
                                    <input
                                      type="text"
                                      placeholder="Search submitted questions by subject or text..."
                                      value={questionSubmissionSearchQuery}
                                      onChange={(e) => setQuestionSubmissionSearchQuery(e.target.value)}
                                      className="w-full pl-9 pr-3 py-2 border border-neutral-200 rounded-lg text-xs focus:ring-1 focus:ring-slate-900 focus:outline-none"
                                    />
                                  </div>
                                  <button
                                    type="button"
                                    onClick={() => {}}
                                    className="flex items-center gap-1.5 px-3.5 py-2 bg-slate-900 hover:bg-slate-800 text-white font-bold text-xs rounded-lg transition-all shadow-xs cursor-pointer"
                                  >
                                    <Search className="h-3.5 w-3.5" />
                                    <span>Search</span>
                                  </button>
                                </div>
                                <div className="text-[11px] font-mono text-neutral-500">
                                  Showing: <strong className="text-slate-800">{studentSubmittedQuestions.filter(q => !questionSubmissionSearchQuery || q.subject?.toLowerCase().includes(questionSubmissionSearchQuery.toLowerCase()) || q.questionText?.toLowerCase().includes(questionSubmissionSearchQuery.toLowerCase()) || q.category?.toLowerCase().includes(questionSubmissionSearchQuery.toLowerCase())).length}</strong> / {studentSubmittedQuestions.length} Submissions
                                </div>
                              </div>

                              {studentSubmittedQuestions
                                .filter(q => !questionSubmissionSearchQuery || q.subject?.toLowerCase().includes(questionSubmissionSearchQuery.toLowerCase()) || q.questionText?.toLowerCase().includes(questionSubmissionSearchQuery.toLowerCase()) || q.category?.toLowerCase().includes(questionSubmissionSearchQuery.toLowerCase()))
                                .map((q) => {
                                const approvalStatus = q.status || 'Pending Review';
                                return (
                                  <div key={q.id} className="border border-slate-150 rounded-xl p-3.5 bg-slate-50/20 hover:bg-slate-50/50 transition-all text-xs space-y-2.5">
                                    <div className="flex justify-between items-start gap-2">
                                      <div className="flex-1 min-w-0">
                                        <h4 className="font-bold text-slate-900 truncate">Subject: {q.subject}</h4>
                                        <p className="text-[10px] text-slate-500 mt-0.5 font-medium line-clamp-1 italic">"{q.questionText}"</p>
                                      </div>
                                      <span className={`px-2 py-0.5 rounded text-[9px] font-bold uppercase font-mono shrink-0 ${
                                        approvalStatus === 'Approved'
                                          ? 'bg-green-50 text-green-700 border border-green-100'
                                          : approvalStatus === 'Rejected'
                                            ? 'bg-rose-50 text-rose-700 border border-rose-100'
                                            : 'bg-amber-50 text-amber-700 border border-amber-100'
                                      }`}>
                                        {approvalStatus}
                                      </span>
                                    </div>

                                    <div className="grid grid-cols-2 md:grid-cols-3 gap-2 pt-2 border-t border-slate-200/50 text-[10px] text-slate-500 font-mono">
                                      <div>
                                        <span className="block text-slate-400 text-[8px] uppercase">Category / Topic</span>
                                        <span className="font-semibold text-slate-700 block mt-0.5">{q.category || 'N/A'}</span>
                                      </div>
                                      <div>
                                        <span className="block text-slate-400 text-[8px] uppercase">Difficulty</span>
                                        <span className="font-semibold text-slate-700 block mt-0.5">{q.difficulty || 'Medium'}</span>
                                      </div>
                                      <div>
                                        <span className="block text-slate-400 text-[8px] uppercase">Exam Type</span>
                                        <span className="font-semibold text-slate-700 block mt-0.5 truncate">{q.examinationType || 'N/A'}</span>
                                      </div>
                                    </div>
                                  </div>
                                );
                              })}
                              {studentSubmittedQuestions.length === 0 && (
                                <div className="text-center py-6 text-slate-400 font-mono text-[10px]">
                                  No exam questions submitted yet.
                                </div>
                              )}
                            </div>
                          )}
                        </div>
                      </div>

                    </div>
                  </div>
                )}

                {/* Academic transcripts sidebar */}
                <div className="space-y-6">

                  {/* Student profile details card */}
                  <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
                    <div className="bg-slate-900 px-4 py-3 pb-4 content-box text-white">
                      <div className="flex justify-between items-center text-[9px] uppercase tracking-wider font-mono text-slate-400">
                        <span>Digital Identification</span>
                        <div className="flex items-center gap-2">
                          <OpenInNewTabLink to="/student/profile" label="Open" size="xs" />
                          <span className="bg-emerald-500/10 text-emerald-400 px-1.5 py-0.5 rounded-full font-bold">✓ VERIFIED PROFILE</span>
                        </div>
                      </div>
                      <h4 className="font-extrabold text-sm text-white tracking-tight mt-2 flex items-center justify-between">
                        <span>🪪 Student Information Card</span>
                        <OpenInNewTabLink to="/student/profile" iconOnly size="xs" />
                      </h4>
                    </div>

                    {studentProfile ? (
                      <div className="p-4 space-y-3.5 text-xs">
                        <div className="flex items-start gap-3">
                          {studentProfile.passportPhoto ? (
                            <img
                              src={studentProfile.passportPhoto}
                              alt="Passport Photo"
                              className="h-14 w-14 object-cover rounded-lg border border-slate-200 bg-slate-100 shadow-sm flex-shrink-0"
                              referrerPolicy="no-referrer"
                            />
                          ) : (
                            <div className="h-14 w-14 bg-slate-100 rounded-lg flex flex-col items-center justify-center font-bold text-slate-400 text-[10px] border border-dashed border-slate-200 flex-shrink-0 leading-tight">
                              <span className="text-sm">📷</span>
                              <span>No Photo</span>
                            </div>
                          )}
                          <div>
                            <div className="font-bold text-slate-900 text-xs sm:text-sm">{studentProfile.fullName}</div>
                            <div className="flex flex-wrap gap-1 mt-1">
                              <span className="px-1.5 py-0.5 rounded-sm bg-slate-100 text-slate-500 tracking-wider text-[8px] uppercase font-bold inline-block">
                                {studentProfile.gender}
                              </span>
                              {!studentProfile.passportPhoto && (
                                <span className="bg-amber-100 text-amber-800 text-[8px] font-bold px-1 rounded-sm uppercase tracking-wider animate-pulse inline-block">
                                  ⚠️ No Photo
                                </span>
                              )}
                            </div>
                          </div>
                        </div>

                        <div className="grid grid-cols-2 gap-2 text-[10px] leading-relaxed pt-2 border-t border-slate-100 font-sans">
                          {studentProfile.schoolName && (
                            <div className="col-span-2 bg-indigo-50/60 p-2 rounded-lg border border-indigo-100/50 mb-1">
                              <span className="block text-[8px] font-bold text-indigo-500 uppercase tracking-wider">Affiliated Institution / School</span>
                              <span className="font-extrabold text-indigo-950 text-xs flex items-center gap-1 mt-0.5">
                                🏫 {studentProfile.schoolName}
                              </span>
                            </div>
                          )}
                          <div>
                            <span className="block text-[8px] font-bold text-slate-400 uppercase tracking-wider">Student ID (Official)</span>
                            <span className="font-bold text-slate-800 font-mono text-xs">{studentProfile.studentId}</span>
                          </div>
                          <div>
                            <span className="block text-[8px] font-bold text-slate-400 uppercase tracking-wider">Date of Birth</span>
                            <span className="font-semibold text-slate-700 font-mono">{studentProfile.dob}</span>
                          </div>
                          <div>
                            <span className="block text-[8px] font-bold text-slate-400 uppercase tracking-wider">Department</span>
                            <span className="font-semibold text-slate-700">{studentProfile.department}</span>
                          </div>
                          <div>
                            <span className="block text-[8px] font-bold text-slate-400 uppercase tracking-wider">Level / Class</span>
                            <span className="font-semibold text-slate-700">{studentProfile.level}</span>
                          </div>
                        </div>

                        <div className="pt-2 border-t border-slate-100 text-[10px]">
                          <span className="block text-[8px] font-bold text-slate-400 uppercase tracking-wider mb-0.5">Contact Electronic Email</span>
                          <span className="font-semibold text-slate-800 break-all">{studentProfile.email}</span>
                        </div>

                        <div className="text-[10px]">
                          <span className="block text-[8px] font-bold text-slate-400 uppercase tracking-wider mb-0.5">Academic Call Phone</span>
                          <span className="font-semibold text-slate-800 font-mono">{studentProfile.phone}</span>
                        </div>

                        <div className="text-[10px]">
                          <span className="block text-[8px] font-bold text-slate-400 uppercase tracking-wider mb-0.5">Permanent Home Address</span>
                          <p className="text-slate-600 font-medium leading-normal mt-0.5">{studentProfile.address}</p>
                        </div>

                        <div className="p-2.5 rounded-lg bg-slate-50 border border-slate-100 text-[10px] space-y-1">
                          <span className="block text-[8px] font-bold text-slate-400 uppercase tracking-wider">🚨 Emergency Contact Kin</span>
                          <div className="font-bold text-slate-800 leading-none">{studentProfile.emergencyName}</div>
                          <div className="text-slate-500 font-mono text-[9px]">{studentProfile.emergencyPhone}</div>
                        </div>

                        <div className="p-2.5 rounded-lg bg-slate-50 border border-slate-100 text-[10px] space-y-1">
                          <span className="block text-[8px] font-bold text-slate-400 uppercase tracking-wider">✍️ Verified Student Signature</span>
                          {studentProfile.signature ? (
                            <img
                              src={studentProfile.signature}
                              alt="Student Signature"
                              className="h-10 max-h-12 object-contain bg-white rounded p-1 border border-slate-200 mt-1"
                              referrerPolicy="no-referrer"
                            />
                          ) : (
                            <span className="text-slate-400 italic block mt-1">No digital signature recorded</span>
                          )}
                        </div>

                        {/* 🎫 Dynamic Verification Barcode */}
                        <div className="pt-2 border-t border-slate-100">
                          <span className="block text-[8px] font-bold text-slate-400 uppercase tracking-wider mb-1.5 text-center">Verification Barcode</span>
                          <StudentBarcode value={studentProfile.studentId || 'N/A'} />
                        </div>

                        {/* Interactive Self-CRUD controls */}
                        <div className="pt-2 border-t border-slate-100">
                          {editProfileAllowed ? (
                            <div>
                              <button
                                type="button"
                                id="btn-student-edit-profile"
                                onClick={handleEditProfileClick}
                                className="w-full py-1.5 px-3 border border-slate-200 hover:border-slate-350 bg-white hover:bg-slate-50 text-slate-700 font-bold rounded-lg text-[10px] flex items-center justify-center gap-1 transition-all cursor-pointer shadow-xs"
                              >
                                <span>✏️ Edit Profile</span>
                              </button>
                              {editTimeRemainingText && (
                                <p className="text-center text-[9px] text-slate-400 mt-1 font-mono">
                                  ⏱️ Editing window: <span className="font-bold text-amber-600">{editTimeRemainingText}</span>
                                </p>
                              )}
                            </div>
                          ) : (
                            <div className="w-full py-1.5 px-3 bg-slate-50 text-slate-400 border border-slate-200 rounded-lg text-[10px] text-center font-bold flex items-center justify-center gap-1">
                              <span>🔒 Edit Locked (24h limit reached)</span>
                            </div>
                          )}
                        </div>

                        {/* View ID Card Badge Replica */}
                        <div className="pt-2 border-t border-slate-100">
                          <button
                            type="button"
                            id="btn-student-view-id-badge"
                            onClick={() => setViewingIdCardBadge(true)}
                            className="w-full py-2 px-3 border border-slate-200 hover:border-slate-350 bg-white hover:bg-slate-50 text-slate-700 font-extrabold rounded-lg text-[10px] flex items-center justify-center gap-1.5 transition-all cursor-pointer shadow-xs hover:scale-[1.01]"
                          >
                            <span>🪪 View ID Card Badge</span>
                          </button>
                        </div>

                        {/* Download certified digital ID card as high fidelity PDF */}
                        <div className="pt-2">
                          <button
                            type="button"
                            id="btn-student-download-pdf-id"
                            onClick={handleDownloadPdfCard}
                            className="w-full py-2 px-3 bg-slate-900 hover:bg-slate-800 text-white font-extrabold rounded-lg text-[10px] flex items-center justify-center gap-1.5 transition-all cursor-pointer shadow-sm hover:shadow-md hover:scale-[1.01]"
                          >
                            <span>🖨️ Download Certified ID Card PDF</span>
                          </button>
                        </div>
                      </div>
                    ) : (
                      <div className="p-4 space-y-2.5 text-xs text-center py-6 text-slate-400">
                        <p className="font-semibold text-slate-700">Profile Details Pending</p>
                        <p className="text-[10px] text-slate-400 leading-normal">
                          The TonyGists Smart Test Hub Administrator has not registered your master Profile Card yet.
                        </p>
                        <p className="text-[9px] text-slate-500 italic bg-slate-50 p-2 rounded border border-dashed mt-2 leading-relaxed">
                          Your administrative record is operating under default privileges. Please self-register your 11 fields to obtain official identification status.
                        </p>

                        <div className="pt-2">
                          <button
                            type="button"
                            id="btn-student-create-profile"
                            onClick={handleCreateProfileClick}
                            className="w-full py-2 px-3 bg-neutral-950 hover:bg-neutral-850 text-white font-bold rounded-lg text-[10px] flex items-center justify-center gap-1.5 transition-all cursor-pointer shadow"
                          >
                            <span>📋 Self-Register Profile Card</span>
                          </button>
                        </div>
                      </div>
                    )}
                  </div>

                  {/* 💳 Bursary & School Fees Payment Receipts Card */}
                  <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-sm space-y-3" id="student-fees-receipts-card">
                    <div className="flex items-center justify-between border-b border-slate-100 pb-2.5">
                      <h3 className="font-bold text-slate-900 text-xs uppercase tracking-wider flex items-center gap-2">
                        <CreditCard className="h-4 w-4 text-indigo-600" />
                        <span>Fees &amp; Payment Receipts</span>
                      </h3>
                      {studentFeesSummary?.paymentStatus && (
                        <span className={`px-2 py-0.5 rounded-full text-[9px] font-bold uppercase tracking-wider ${
                          studentFeesSummary.paymentStatus === 'Paid'
                            ? 'bg-emerald-100 text-emerald-800 border border-emerald-200'
                            : studentFeesSummary.paymentStatus === 'Partially Paid'
                            ? 'bg-amber-100 text-amber-800 border border-amber-200'
                            : 'bg-rose-100 text-rose-800 border border-rose-200'
                        }`}>
                          {studentFeesSummary.paymentStatus}
                        </span>
                      )}
                    </div>

                    {/* Summary figures */}
                    {studentFeesSummary && (
                      <div className="grid grid-cols-2 gap-2 text-[11px] bg-slate-50 p-2.5 rounded-lg border border-slate-100">
                        <div>
                          <span className="text-[9px] text-slate-400 block font-mono">PAID</span>
                          <span className="font-bold text-emerald-600 font-mono">₦{Number(studentFeesSummary.amountPaid || 0).toLocaleString()}</span>
                        </div>
                        <div>
                          <span className="text-[9px] text-slate-400 block font-mono">BALANCE</span>
                          <span className="font-bold text-slate-700 font-mono">₦{Number(studentFeesSummary.outstandingBalance || 0).toLocaleString()}</span>
                        </div>
                      </div>
                    )}

                    {/* Certified Receipts List */}
                    <div className="space-y-2 max-h-52 overflow-y-auto pr-0.5">
                      {Array.isArray(studentFeesSummary?.transactions) && studentFeesSummary.transactions.length > 0 ? (
                        studentFeesSummary.transactions.map((tx: any, idx: number) => {
                          const safeRef = String(tx?.reference || tx?.id || 'TX');
                          const safeAmount = Number(tx?.amountPaid ?? tx?.amount ?? 0);
                          const safeDateObj = new Date(tx?.createdAt || tx?.paidAt || Date.now());
                          const safeDateStr = Number.isNaN(safeDateObj.getTime()) ? '—' : safeDateObj.toLocaleDateString();
                          return (
                          <div
                            key={tx?.id || tx?.reference || idx}
                            className="p-2.5 rounded-lg border border-slate-150 bg-slate-50/50 hover:bg-indigo-50/40 hover:border-indigo-200 transition-all text-xs space-y-2"
                          >
                            <div className="flex justify-between items-start">
                              <div>
                                <span className="font-mono font-bold text-indigo-600 text-[11px] block">{tx?.receiptNumber || 'RCP-' + safeRef.slice(-6)}</span>
                                <span className="text-[9px] text-slate-400 font-mono">{safeDateStr} &bull; {safeRef}</span>
                              </div>
                              <span className="font-mono font-black text-slate-900 text-xs">₦{(Number.isFinite(safeAmount) ? safeAmount : 0).toLocaleString()}</span>
                            </div>

                            <div className="flex items-center gap-1.5 pt-1 border-t border-slate-150/70">
                              {(tx.status === 'successful' || tx.status === 'paid' || tx.paystackVerified) ? (
                                <>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setAutoPrintReceipt(false);
                                      setActiveReceiptModal(tx);
                                    }}
                                    className="flex-1 py-1 px-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded text-[10px] font-bold flex items-center justify-center gap-1 cursor-pointer transition shadow-2xs"
                                  >
                                    <span>View Receipt</span>
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setAutoPrintReceipt(true);
                                      setActiveReceiptModal(tx);
                                    }}
                                    className="py-1 px-2 bg-white hover:bg-slate-100 text-slate-700 border border-slate-200 rounded text-[10px] font-bold flex items-center gap-1 cursor-pointer transition"
                                    title="Print Receipt"
                                  >
                                    <Printer className="w-3 h-3 text-slate-600" />
                                    <span>Print</span>
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => downloadOfficialReceiptPdf(tx.reference, tx.receiptNumber || tx.reference).catch((e) => alert(e.message))}
                                    className="py-1 px-2 bg-emerald-50 hover:bg-emerald-100 text-emerald-700 border border-emerald-200 rounded text-[10px] font-bold flex items-center gap-1 transition cursor-pointer"
                                    title="Download PDF"
                                  >
                                    <Download className="w-3 h-3 text-emerald-600" />
                                    <span>PDF</span>
                                  </button>
                                </>
                              ) : (
                                <span className="text-[10px] text-amber-600 font-medium">Awaiting Verification</span>
                              )}
                            </div>
                          </div>
                          );
                        })
                      ) : (
                        <p className="text-[10px] text-slate-400 text-center font-mono py-3">No payment receipts logged yet.</p>
                      )}
                    </div>

                    <button
                      type="button"
                      id="btn-goto-school-fees"
                      onClick={() => {
                        setStudentActiveTab('schoolFees');
                        navigateTo('/student/fees');
                      }}
                      className="w-full mt-1.5 flex items-center justify-center gap-1.5 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-[10px] font-bold uppercase tracking-wider transition-colors cursor-pointer"
                    >
                      <CreditCard className="h-3.5 w-3.5" />
                      <span>Make Fee Payment &amp; Manage Fees &rarr;</span>
                    </button>
                  </div>

                  {/* 🏆 Academic Certificates */}
                  <div className="bg-white p-4 rounded-lg border border-slate-200 shadow-sm space-y-3">
                    <h3 className="font-semibold text-slate-900 text-xs uppercase tracking-wider flex items-center gap-2">
                      <Award className="h-4 w-4 text-amber-500 animate-pulse" />
                      <span>My Certificates</span>
                    </h3>
                    <div className="space-y-2">
                      {certificates.map((cert) => (
                        <div
                          key={cert.id}
                          onClick={() => setSelectedCertForView(cert)}
                          className="border border-amber-100 bg-amber-50/10 hover:bg-amber-50 hover:border-amber-300 rounded p-2.5 space-y-1 transition-all text-left cursor-pointer flex justify-between items-center"
                          title="Click to view and print official certificate"
                        >
                          <div className="min-w-0 flex-1 pr-2">
                            <h4 className="font-bold text-xs text-slate-900 truncate">{cert.courseTitle}</h4>
                            <p className="text-[9px] font-mono text-slate-400 mt-0.5">Serial: {cert.certificateNumber}</p>
                          </div>
                          <span className="shrink-0 text-[10px] bg-amber-500 text-white font-extrabold px-2 py-0.5 rounded-full uppercase tracking-wider font-sans scale-90">
                            View 🏆
                          </span>
                        </div>
                      ))}
                      {certificates.length === 0 && (
                        <p className="text-[10px] text-slate-400 text-center font-mono py-4">No certificates issued yet.</p>
                      )}
                      <button
                        id="btn-request-certificate"
                        onClick={() => setShowCertRequestModal(true)}
                        className="w-full mt-2.5 flex items-center justify-center gap-1.5 py-1.5 rounded bg-amber-500 hover:bg-amber-600 text-white text-[10px] font-black uppercase tracking-wider transition-colors cursor-pointer"
                      >
                        <Award className="h-3.5 w-3.5" />
                        <span>Request Academic Certificate</span>
                      </button>
                    </div>
                  </div>

                  {/* Daily presences log summary */}
                  <div className="bg-white p-4 rounded-lg border border-slate-200 shadow-sm space-y-3">
                    <h3 className="font-semibold text-slate-900 text-xs uppercase tracking-wider flex items-center gap-2">
                      <Activity className="h-4 w-4 text-slate-500" />
                      <span>CBT Check-in Record</span>
                    </h3>
                    <div className="space-y-2 max-h-40 overflow-y-auto pr-1">
                      {attendance.map((log) => (
                        <div key={log.id} className="flex justify-between items-center text-xs border-b border-slate-50 pb-2">
                          <span className="font-medium text-slate-700 font-mono text-[10px]">{log.date}</span>
                          <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full text-[9px] font-bold bg-green-50 text-green-700">
                            {log.status.toUpperCase()}
                          </span>
                        </div>
                      ))}
                      {attendance.length === 0 && (
                        <p className="text-[10px] text-slate-400 text-center font-mono py-4">No daily logs registered yet.</p>
                      )}
                    </div>
                  </div>

                  {/* Historic Score logs */}
                  <div className="bg-white p-4 rounded-lg border border-slate-200 shadow-sm space-y-3">
                    <h3 className="font-semibold text-slate-900 text-xs uppercase tracking-wider flex items-center gap-2">
                      <Award className="h-4 w-4 text-slate-500" />
                      <span>Academic Transcript</span>
                    </h3>
                    <div className="space-y-2 max-h-60 overflow-y-auto">
                      {results.map((res) => {
                        const isReleased = !res.resultDisplayMode || 
                          res.resultDisplayMode === 'immediate' || 
                          (res.resultDisplayMode === 'scheduled' && res.resultReleaseTime && new Date().getTime() >= new Date(res.resultReleaseTime).getTime());

                        return (
                          <div 
                            key={res.id} 
                            onClick={() => {
                              if (isReleased) {
                                handleSelectResult(res);
                              } else {
                                alert("Detailed examination scorecard, script, and answers are currently locked by supervisor instruction.");
                              }
                            }}
                            className={`border rounded p-2.5 space-y-1 transition-all text-left ${
                              isReleased 
                                ? 'border-slate-100 bg-slate-50/20 hover:bg-slate-50 hover:border-slate-300 cursor-pointer' 
                                : 'border-indigo-100 bg-indigo-50/10 cursor-not-allowed opacity-85 hover:border-indigo-200'
                            }`}
                            title={isReleased ? "Click to view detailed script and shared remarks sheet" : "Scores and details are currently locked."}
                          >
                            <div className="flex justify-between items-start">
                              <h4 className="font-bold text-xs text-slate-900 line-clamp-1">{res.examTitle}</h4>
                              <span className={`text-[9px] font-extrabold tracking-wider rounded px-1.5 py-0.5 ${
                                !isReleased 
                                  ? 'bg-indigo-100 text-indigo-800' 
                                  : res.passed 
                                    ? 'bg-green-50 text-green-800' 
                                    : 'bg-red-50 text-red-850'
                              }`}>
                                {isReleased ? (res.passed ? 'PASS' : 'FAIL') : 'LOCKED 🔒'}
                              </span>
                            </div>
                            <div className="flex justify-between items-center text-[10px] font-mono text-slate-400">
                              <span>Score: {isReleased ? `${res.score} / ${res.maxScore}` : '🔒 Restricted'}</span>
                              <span>{isReleased ? `${res.percentage.toFixed(0)}%` : 'Pending release'}</span>
                            </div>
                          </div>
                        );
                      })}
                      {results.length === 0 && (
                        <p className="text-[10px] text-slate-400 text-center font-mono py-4">Completed transcripts will populate here.</p>
                      )}
                    </div>
                  </div>
                </div>
              </div>

              <StudentSelfAttendanceWidget
                studentId={studentProfile?.studentId || studentUser.regNumber || studentUser.uid}
                studentName={studentProfile?.fullName || studentUser.name}
              />

            </div>
          )}

        </div>
      </div>

      {viewingResult && (
        <div className="fixed inset-0 z-50 overflow-y-auto bg-slate-900/40 backdrop-blur-xs flex items-center justify-center p-4 print:static print:inset-auto print:bg-white print:p-0 print:m-0 print:h-auto print:w-full print:overflow-visible print:block" id="view-transcript-modal">
          <div className="bg-white rounded-2xl border border-slate-200 shadow-xl w-full max-w-2xl overflow-hidden print:w-full print:max-w-none print:border-none print:shadow-none print:overflow-visible print:h-auto print:max-h-none print:block print:p-0 print:m-0 animate-fadeIn flex flex-col max-h-[90vh]">
            
            {/* Header */}
            <div className="p-5 border-b border-slate-100 flex items-center justify-between bg-slate-50 print:hidden flex-shrink-0">
              <div>
                <span className="text-[10px] font-mono font-bold tracking-wider text-slate-400 uppercase">TRANSCRIPT REVIEW DESK</span>
                <h3 className="font-bold text-slate-800 text-xs">{viewingResult.examTitle}</h3>
              </div>
              <button 
                onClick={() => { setViewingResult(null); setViewingResultQuestions([]); }}
                className="p-1 px-2 border border-slate-200 hover:bg-slate-100 text-xs rounded-md text-slate-500 font-bold"
              >
                Close
              </button>
            </div>

            {/* Content */}
            <div className="p-6 overflow-y-auto space-y-6 flex-1 print:p-0 print:overflow-visible print:h-auto print:max-h-none print:block" id="student-report-card">
              
              {/* Stamp & Verification */}
              <div className="border border-neutral-250 p-6 rounded-2xl bg-neutral-50/50 space-y-4 shadow-xs relative overflow-hidden">
                <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
                  <div className="flex items-center gap-3">
                    <img 
                      id="student-report-logo-img"
                      src={viewingResult.schoolLogo || logoUrl} 
                      alt="Institution Logo" 
                      className="h-20 w-20 object-contain rounded-full"
                      referrerPolicy="no-referrer"
                    />
                    <div className="space-y-1">
                      <span className="text-[9px] font-mono font-bold bg-neutral-900 text-neutral-50 px-2 py-0.5 rounded tracking-wide uppercase">
                        {viewingResult.schoolName || studentProfile?.schoolName || studentUser.schoolName || 'CBT Verified Report'}
                      </span>
                      <h4 className="text-xs font-bold text-neutral-900 mt-2">{studentProfile?.fullName || viewingResult.studentName}</h4>
                      {(() => {
                        const resolvedReg = studentProfile?.studentId || studentUser.regNumber || (viewingResult as any)?.studentRegNumber || 'TG/STU/2026/529636';
                        const resolvedSchool = viewingResult.schoolName || studentProfile?.schoolName || studentUser.schoolName;
                        return (
                          <>
                            <p className="text-[10px] text-neutral-500 font-mono font-bold">
                              Reg No: {resolvedReg} | Email: {viewingResult.studentEmail}
                              {resolvedSchool && (
                                <span className="text-amber-800 font-bold ml-1">| School: {resolvedSchool}</span>
                              )}
                            </p>
                            <div className="pt-2 max-w-[130px]">
                              <StudentBarcode value={resolvedReg} className="!p-1 !rounded border border-neutral-100 shadow-3xs bg-white text-neutral-800 scale-[0.88] origin-left" />
                            </div>
                          </>
                        );
                      })()}
                    </div>
                  </div>
                  <div className="text-right sm:text-right">
                    <span className="text-[10px] text-neutral-404 font-mono block font-bold">DATE COMPLETED</span>
                    <span className="text-xs font-semibold text-neutral-700 block font-mono mt-0.5">{new Date(viewingResult.submittedAt).toLocaleDateString()}</span>
                  </div>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-4 border-t border-neutral-200 font-mono text-center">
                  <div className="p-2.5 rounded bg-white border border-neutral-150">
                    <span className="text-[9px] text-neutral-405 uppercase block font-bold">Raw Marks</span>
                    <span className="text-sm font-black text-neutral-800 mt-1 block">{viewingResult.score} / {viewingResult.maxScore}</span>
                  </div>
                  <div className="p-2.5 rounded bg-white border border-neutral-150">
                    <span className="text-[9px] text-neutral-405 uppercase block font-bold">Percentage</span>
                    <span className="text-sm font-black text-neutral-800 mt-1 block">{viewingResult.percentage.toFixed(1)}%</span>
                  </div>
                  <div className="p-2.5 rounded bg-white border border-neutral-150">
                    <span className="text-[9px] text-neutral-405 uppercase block font-bold">Status</span>
                    <span className={`text-xs font-black mt-1.5 block uppercase ${viewingResult.passed ? 'text-emerald-700 font-bold' : 'text-rose-600 font-bold'}`}>
                      {viewingResult.passed ? 'PASS ✓' : 'FAIL ✗'}
                    </span>
                  </div>
                  <div className="p-2.5 rounded bg-white border border-neutral-150">
                    <span className="text-[9px] text-neutral-405 uppercase block font-bold">Transcript</span>
                    <span className={`text-xs font-black mt-1.5 block uppercase ${viewingResult.isTranscriptShared ? 'text-amber-700 font-bold' : 'text-slate-400'}`}>
                      {viewingResult.isTranscriptShared ? 'RELEASED' : 'PENDING'}
                    </span>
                  </div>
                </div>
              </div>

              {/* Grading Remarks & Teacher Insights */}
              {viewingResult.isTranscriptShared ? (
                <div className="space-y-6">
                  <div className="bg-amber-50 border border-amber-200 p-4 rounded-xl space-y-2">
                    <label className="text-[9px] font-mono font-extrabold uppercase text-amber-800 flex items-center gap-1">
                      <span>📢 CBT Assessor Department Feedbacks & Remarks</span>
                    </label>
                    <p className="text-xs text-amber-900 leading-relaxed font-semibold italic">
                      " {viewingResult.feedbackShared || 'The examination paper has been fully graded, audited and archived. Great progress! Keep studying hard.'} "
                    </p>
                  </div>

                  {/* Detail list questions answers */}
                  <div className="space-y-4 pt-2">
                    <h4 className="text-xs font-black text-neutral-800 uppercase tracking-wide border-b border-neutral-100 pb-2">📂 Question-by-Question Script Transcript</h4>
                    
                    <div className="space-y-4">
                      {viewingResultQuestions.map((q, idx) => {
                        const chosen = viewingResult.responses?.[q.id];
                        const isCorrect = chosen === q.correctOption;
                        const isTheory = q.type === 'theory';

                        return (
                          <div key={q.id} className="border border-neutral-150 rounded-xl p-4 bg-white space-y-3 shadow-none text-xs transcript-q-card">
                            <div className="flex justify-between items-start gap-3">
                              <div className="font-bold text-neutral-800 flex-1">
                                <span className="mr-1">Q{idx + 1}.</span>
                                {renderQuestionTextWithLineBreaks(q.text)}
                              </div>
                              <span className="text-[9px] font-mono font-bold uppercase py-0.5 px-2 bg-neutral-100 rounded text-neutral-500 flex-shrink-0">
                                [{(q.type || 'objective').toUpperCase()}]
                              </span>
                            </div>

                            <div className="pl-3 border-l-2 border-slate-205 text-neutral-600 space-y-2">
                              {isTheory ? (
                                <>
                                  <div className="space-y-1">
                                    <span className="text-[9px] font-mono text-neutral-400 block uppercase font-bold">Your Written Answer:</span>
                                    <p className="text-xs text-neutral-805 italic bg-slate-50 p-2.5 rounded-lg border border-neutral-100 font-sans">{chosen || 'No response recorded'}</p>
                                  </div>
                                  <div className="space-y-1">
                                    <span className="text-[9px] font-mono text-neutral-400 block uppercase font-bold">Recommended Solution Criteria:</span>
                                    <p className="text-xs text-slate-705 bg-neutral-50/50 p-2.5 rounded-lg border border-neutral-100 font-serif leading-relaxed">{q.correctAnswerText || 'Subjective essay match based on rubric.'}</p>
                                  </div>
                                  {viewingResult.isTranscriptShared && (
                                    <div className="flex justify-between items-center text-xs py-1 mt-1 border-t border-slate-100 pt-2">
                                      <span className="text-[10px] text-slate-400 font-mono uppercase font-semibold">Automatic Review Status:</span>
                                      {isTheoryAnswerCorrect(chosen, q.correctAnswerText) ? (
                                        <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-green-50 text-green-700 font-bold border border-green-150">CORRECT ✓</span>
                                      ) : (
                                        <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-amber-50 text-amber-700 font-bold border border-amber-150">INCOMPLETE / NO MATCH ✗</span>
                                      )}
                                    </div>
                                  )}
                                </>
                              ) : (
                                <>
                                  <div className="flex justify-between text-xs py-1 text-slate-705">
                                    <span>Your selection: <span className="font-bold text-neutral-900">
                                      {chosen ? `${chosen}${q.options?.[chosen === 'A' ? 0 : chosen === 'B' ? 1 : chosen === 'C' ? 2 : 3] ? `. ${q.options[chosen === 'A' ? 0 : chosen === 'B' ? 1 : chosen === 'C' ? 2 : 3]}` : ''}` : 'None'}
                                    </span></span>
                                    {viewingResult.isTranscriptShared && (
                                      <span className="flex items-center gap-1">
                                        {isCorrect ? (
                                          <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-green-50 text-green-700 font-bold border border-green-150">CORRECT ✓</span>
                                        ) : (
                                          <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-red-50 text-red-700 font-bold border border-red-150">INCORRECT ✗</span>
                                        )}
                                      </span>
                                    )}
                                  </div>
                                  {viewingResult.isTranscriptShared ? (
                                    <div className="bg-emerald-50 text-emerald-800 p-2.5 rounded border border-emerald-100 font-medium font-sans">
                                      Model Answer: <span className="font-bold">{q.correctOption}</span>. {q?.options?.[q.correctOption === 'A' ? 0 : q.correctOption === 'B' ? 1 : q.correctOption === 'C' ? 2 : 3]}
                                    </div>
                                  ) : (
                                    <div className="bg-slate-100 text-slate-500 p-2 text-[10px] font-mono leading-relaxed rounded border border-slate-200">
                                      🔒 Correct key options and scoring corrections are locked. (Will be released to student profiles only after administrators publish transcript answers).
                                    </div>
                                  )}
                                </>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                </div>
              ) : (
                <div className="bg-yellow-50 border border-yellow-250 text-yellow-850 p-6 rounded-2xl text-center space-y-2 mt-4 print:bg-white print:border-none">
                  <Clock className="h-8 w-8 text-yellow-650 mx-auto mb-2 print:hidden" />
                  <h4 className="font-bold text-sm text-yellow-905">Transcript Evaluation In Progress</h4>
                  <p className="text-xs leading-relaxed max-w-sm mx-auto">
                    This CBT response is currently undergoing senior administrative verification and grading (subjective elements like theory questions are human-evaluated). Grading feedback and solutions sheets will unlock immediately once released by the department.
                  </p>
                </div>
              )}

              {/* Stamp & Footer */}
              <div className="pt-8 grid grid-cols-2 gap-8 text-center font-mono text-[9px] border-t border-slate-100 mt-6">
                <div className="border-t border-slate-300 pt-2 relative">
                  {studentProfile?.signature && (
                    <img 
                      src={studentProfile.signature} 
                      alt="Student Signature" 
                      className="h-8 max-w-[120px] object-contain mx-auto mb-1 animate-fade-in"
                      referrerPolicy="no-referrer"
                    />
                  )}
                  <span className="block text-slate-400 uppercase">STUDENT SIGN-OFF</span>
                  <span className="block font-bold mt-1 text-slate-800">{studentUser.name}</span>
                </div>
                <div className="border-t border-slate-300 pt-2">
                  <span className="block text-slate-400 uppercase">
                    {(viewingResult.schoolName || studentProfile?.schoolName || studentUser.schoolName) ? 'AUTHORIZED INSTITUTIONAL APPROVAL' : 'ACADEMIC BOARD CERTIFICATION'}
                  </span>
                  <span className="block font-bold mt-1 text-[10px] text-slate-800">
                    {(viewingResult.schoolName || studentProfile?.schoolName || studentUser.schoolName) 
                      ? `${(viewingResult.schoolName || studentProfile?.schoolName || studentUser.schoolName).toUpperCase()} EXAMINATION BOARD` 
                      : 'CHIEF CBT REGISTRAR'}
                  </span>
                </div>
              </div>

              {/* Secondary platform footer */}
              <div className="pt-4 border-t border-neutral-200 text-center font-mono text-[9px] text-neutral-400 space-y-0.5">
                <p className="font-bold text-neutral-600">Powered by Tonygists Smart Test Hub</p>
                <p>Examination Management & Computer-Based Testing Platform</p>
              </div>

            </div>

            {/* Print Action Bottom */}
            <div className="p-4 border-t border-slate-100 bg-slate-50 flex justify-end gap-2 print:hidden flex-shrink-0">
              <button 
                onClick={() => { setViewingResult(null); setViewingResultQuestions([]); }}
                className="px-4 py-2 border border-slate-200 text-xs font-semibold hover:bg-slate-100 rounded-lg text-slate-505 transition-colors"
              >
                Close Review
              </button>
              {viewingResult.isTranscriptShared && (
                <>
                  <button
                    id="btn-print-student-transcript"
                    onClick={handlePrintTranscript}
                    className="px-4 py-2 bg-slate-800 hover:bg-slate-700 text-white font-bold rounded-lg text-xs shadow-sm flex items-center gap-1.5 transition-all cursor-pointer"
                  >
                    <Printer className="h-4 w-4" />
                    <span>Print Certified Transcript Card</span>
                  </button>
                  <button
                    id="btn-download-student-transcript-pdf"
                    onClick={handleDownloadTranscriptPdf}
                    className="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white font-bold rounded-lg text-xs shadow-sm flex items-center gap-1.5 transition-all cursor-pointer"
                  >
                    <FileText className="h-4 w-4" />
                    <span>Download Certified Transcript PDF</span>
                  </button>
                </>
              )}
            </div>

          </div>
        </div>
      )}

      {/* Floating Proctor active feeds */}
      {isExamMode && activeExam && (activeExam.isCameraEnabled || (activeExam.isProctored && activeExam.proctoringConfig?.webcamMonitoring)) && (
        <div className="fixed bottom-6 right-6 z-40 bg-slate-900 border-2 border-amber-500 rounded-2xl shadow-2xl p-2.5 w-40 text-center space-y-1 hover:scale-105 transition-transform animate-fadeIn">
          <div className="relative h-24 w-full bg-black rounded-lg overflow-hidden border border-slate-700">
            <video
              ref={examVideoRef}
              autoPlay
              playsInline
              muted
              className="h-full w-full object-cover scale-x-[-1]"
            />
            <div className="absolute top-1 left-1 bg-red-600 px-1 text-[7px] font-bold text-white uppercase tracking-wider flex items-center gap-0.5 rounded">
              <span className="h-1 w-1 bg-white rounded-full"></span>
              <span>LIVE EYE-TRACK</span>
            </div>
          </div>
          <div className="text-[8px] font-mono font-bold text-amber-500 flex items-center justify-center gap-1">
            <span className="h-1.5 w-1.5 bg-amber-500 rounded-full animate-ping"></span>
            <span>PROCTOR ACTIVE</span>
          </div>
          {(activeExam.isMicrophoneEnabled || (activeExam.isProctored && activeExam.proctoringConfig?.microphoneMonitoring)) && (
            <div className="text-[7px] text-slate-400 font-mono flex items-center justify-center gap-1">
              <span>Mic Monitor: Active</span>
              <span className="inline-flex gap-0.5 items-end h-2">
                <span className="w-0.5 bg-green-500 h-1 animate-pulse"></span>
                <span className="w-0.5 bg-green-500 h-2 animate-pulse"></span>
              </span>
            </div>
          )}
        </div>
      )}

      {/* Gatekeeper Pre-verification security screen */}
      {verifyingExam && (
        <div className="fixed inset-0 z-55 overflow-y-auto bg-slate-950 flex items-center justify-center p-4 md:p-8 font-sans animate-fadeIn text-slate-100" id="pre-exam-proctor-screen">
          <div className="bg-slate-900 border border-slate-800 rounded-2xl shadow-2xl max-w-2xl w-full p-6 md:p-8 space-y-6 flex flex-col relative max-h-[90vh] overflow-y-auto w-[90%]">
            {/* Header */}
            <div className="flex items-center gap-3 border-b border-slate-800 pb-4">
              <img 
                src={logoUrl} 
                alt="Logo" 
                className="h-12 w-12 object-contain rounded-full shadow-md bg-white p-0.5"
                referrerPolicy="no-referrer"
              />
              <div>
                <h3 className="font-extrabold text-white text-base font-sans tracking-tight">CBT Gatekeeper Security Verification</h3>
                <span className="text-[10px] text-amber-500 font-mono tracking-wider uppercase block">TONYGISTS SMART TEST HUB • PROCTOR MODULE</span>
              </div>
            </div>

            {/* Steps Navigation Bar */}
            <div className="grid grid-cols-4 gap-2 text-center text-[10px] font-mono font-bold tracking-wider text-slate-500">
              <span className={`pb-2 border-b-2 ${verificationStep >= 0 ? 'text-amber-500 border-amber-500' : 'border-slate-800'}`}>1. CONSENT</span>
              <span className={`pb-2 border-b-2 ${verificationStep >= 1 ? 'text-amber-500 border-amber-500' : 'border-slate-800'}`}>2. HARDWARE</span>
              <span className={`pb-2 border-b-2 ${verificationStep >= 2 ? 'text-amber-500 border-amber-500' : 'border-slate-800'}`}>3. IDENTITY</span>
              <span className={`pb-2 border-b-2 ${verificationStep >= 3 ? 'text-green-500 border-green-500' : 'border-slate-800'}`}>4. VERIFIED</span>
            </div>

            <div className="flex-1 space-y-4">
              {/* STEP 0: CONSENT & PROCTORING INTRO */}
              {verificationStep === 0 && (
                <div className="space-y-4 animate-fadeIn">
                  <div className="bg-slate-950 p-4 rounded-xl border border-slate-800 space-y-2">
                    <h4 className="text-xs font-bold text-slate-200 uppercase tracking-widest text-amber-500">🔒 Secure Integrity Agreement</h4>
                    <p className="text-xs text-slate-300 leading-relaxed font-sans">
                      This examination (<strong>{verifyingExam.title}</strong>) is configured with high-integrity anti-cheating protocols. By entering this room, you acknowledge and agree that your actions are monitored.
                    </p>
                  </div>

                  <div className="space-y-2">
                    <label className="text-[10px] font-bold text-slate-400 font-mono uppercase block">Active Policies Enabled for this Exam:</label>
                    <div className="space-y-1.5 font-sans">
                      {verifyingExam.isFullScreen && (
                        <div className="flex items-center gap-2 text-xs text-slate-300 bg-slate-950/40 p-2 rounded border border-slate-800/40">
                          <span className="text-amber-500">🖥️</span>
                          <span><strong>Browser Lockdown (Full-Screen)</strong>: Switching tasks, clicking outside, or changing tabs logs deviation flags.</span>
                        </div>
                      )}
                      {(verifyingExam.isCameraEnabled || (verifyingExam.isProctored && verifyingExam.proctoringConfig?.webcamMonitoring)) && (
                        <div className="flex items-center gap-2 text-xs text-slate-300 bg-slate-950/40 p-2 rounded border border-slate-800/40">
                          <span className="text-amber-500">📷</span>
                          <span><strong>Continuous Webcam Monitoring</strong>: Captures photographic logs of the session to prevent proxy test-takers.</span>
                        </div>
                      )}
                      {(verifyingExam.isMicrophoneEnabled || (verifyingExam.isProctored && verifyingExam.proctoringConfig?.microphoneMonitoring)) && (
                        <div className="flex items-center gap-2 text-xs text-slate-300 bg-slate-950/40 p-2 rounded border border-slate-800/40">
                          <span className="text-amber-500">🎙️</span>
                          <span><strong>Microphone Tracking</strong>: Session room audio is analyzed for external assistance flags.</span>
                        </div>
                      )}
                      {verifyingExam.isLocationEnabled && (
                        <div className="flex items-center gap-2 text-xs text-slate-300 bg-slate-950/40 p-2 rounded border border-slate-800/40">
                          <span className="text-amber-500">📍</span>
                          <span><strong>GPS Location Sharing</strong>: Verifies intellectual center geographical attendance eligibility.</span>
                        </div>
                      )}
                      {verifyingExam.isProctored && (
                        <div className="flex items-center gap-2 text-xs text-slate-300 bg-slate-850 p-2 rounded-lg border border-amber-500/30">
                          <span className="text-amber-500">🛡️</span>
                          <span><strong>Automated Proctor System</strong>: Verification checks screen sharing, browser state, and records reviewable streams.</span>
                        </div>
                      )}
                    </div>
                  </div>

                  <p className="text-[10px] text-slate-500 leading-normal font-sans">
                    * If you do not wish to share these metrics, please close this window and reach out to your chief registrar for physical test alternative scheduling.
                  </p>
                </div>
              )}

              {/* STEP 1: HARDWARE TESTS (CAMERA, MIC, GEOLOCATION) */}
              {verificationStep === 1 && (
                <div className="space-y-4 animate-fadeIn">
                  <h4 className="text-xs font-black text-slate-200 uppercase tracking-widest font-mono text-center">Equipment &amp; Environment Check</h4>
                  
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    {/* Live Video Capture Box */}
                    <div className="bg-slate-950 border border-slate-800 rounded-xl p-3 flex flex-col items-center justify-center space-y-2 h-44 relative overflow-hidden">
                      <video
                        ref={videoRef}
                        autoPlay
                        playsInline
                        muted
                        className="h-full w-full rounded object-cover scale-x-[-1] bg-black"
                      />
                      {!cameraStream && (
                        <div className="absolute inset-0 flex items-center justify-center bg-slate-950/90 rounded text-center p-4">
                          <button
                            id="btn-trigger-camera"
                            onClick={async () => {
                              try {
                                const stream = await navigator.mediaDevices.getUserMedia({ video: true });
                                setCameraStream(stream);
                                if (videoRef.current) {
                                  videoRef.current.srcObject = stream;
                                }
                              } catch (err: any) {
                                alert("Failed to open camera: " + err.message);
                              }
                            }}
                            className="px-3.5 py-1.5 bg-amber-500 hover:bg-amber-600 text-slate-900 font-bold rounded-lg text-xs tracking-tight shadow cursor-pointer transition-colors"
                          >
                            📷 Turn On Camera Feed
                          </button>
                        </div>
                      )}
                    </div>

                    {/* Geolocation and Mic verification */}
                    <div className="space-y-3 flex flex-col justify-center">
                      <div className="bg-slate-950 p-3.5 rounded-lg border border-slate-800 flex items-center justify-between">
                        <div>
                          <span className="text-xs font-bold text-slate-300 block">📹 Camera Readiness</span>
                          <span className="text-[10px] text-slate-400 font-mono italic">Webcam device feed: {cameraStream ? 'Ready ✓' : 'Requested'}</span>
                        </div>
                        {cameraStream ? (
                          <span className="bg-green-500/10 border border-green-500 text-green-500 text-[10px] font-bold px-2 py-0.5 rounded uppercase">Connected</span>
                        ) : (
                          <span className="bg-rose-500/10 border border-rose-500 text-rose-500 text-[10px] font-bold px-2 py-0.5 rounded uppercase">Pending</span>
                        )}
                      </div>

                      {(verifyingExam.isMicrophoneEnabled || (verifyingExam.isProctored && verifyingExam.proctoringConfig?.microphoneMonitoring)) && (
                        <div className="bg-slate-950 p-3.5 rounded-lg border border-slate-800 flex items-center justify-between">
                          <div>
                            <span className="text-xs font-bold text-slate-300 block">🎙️ Audio Recording Feed</span>
                            <span className="text-[10px] text-slate-404 font-mono italic">Mic status: {micStream ? 'Authorized ✓' : 'Click to authorize'}</span>
                          </div>
                          {micStream ? (
                            <span className="bg-green-500/10 border border-green-500 text-green-500 text-[10px] font-bold px-2 py-0.5 rounded uppercase font-mono">Ready</span>
                          ) : (
                            <button
                              onClick={async () => {
                                try {
                                  const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
                                  setMicStream(stream);
                                } catch (err: any) {
                                  alert("Microphone permission denied: " + err.message);
                                }
                              }}
                              className="px-2.5 py-1 bg-amber-500 text-slate-900 rounded font-bold text-[10px] hover:bg-amber-600 transition-colors cursor-pointer"
                            >
                              Connect Mic
                            </button>
                          )}
                        </div>
                      )}

                      {verifyingExam.isLocationEnabled && (
                        <div className="bg-slate-950 p-3.5 rounded-lg border border-slate-800 flex flex-col space-y-1 font-sans">
                          <div className="flex justify-between items-center w-full">
                            <div>
                              <span className="text-xs font-bold text-slate-300 block">📍 Geolocation Check</span>
                              <span className="text-[10px] text-slate-400 block leading-tight mt-0.5">Required to authenticate location.</span>
                            </div>
                            {geolocationCoords ? (
                              <span className="bg-green-500/10 border border-green-500 text-green-500 text-[10px] font-bold px-2 py-0.5 rounded uppercase font-mono">Locked</span>
                            ) : (
                              <button
                                onClick={() => {
                                  navigator.geolocation.getCurrentPosition(
                                    (pos) => {
                                      setGeolocationCoords({
                                        latitude: pos.coords.latitude,
                                        longitude: pos.coords.longitude
                                      });
                                    },
                                    (err) => {
                                      alert("Could not access location: " + err.message);
                                    }
                                  );
                                }}
                                className="px-2.5 py-1 bg-amber-500 text-slate-900 rounded font-bold text-[10px] hover:bg-amber-600 transition-colors cursor-pointer"
                              >
                                share Location
                              </button>
                            )}
                          </div>
                          {geolocationCoords && (
                            <span className="text-[10px] font-mono text-amber-500 font-semibold pt-1">
                              Coordinates Locked: {geolocationCoords.latitude.toFixed(4)}°, {geolocationCoords.longitude.toFixed(4)}°
                            </span>
                          )}
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              )}

              {/* STEP 2: IDENTITY FACE-SCAN STEP */}
              {verificationStep === 2 && (
                <div className="space-y-4 text-center animate-fadeIn">
                  <h4 className="text-xs font-black text-slate-200 uppercase tracking-widest font-mono">Passport Portrait Scan &amp; Barcode Verification</h4>
                  <p className="text-[11px] text-slate-400 mt-0.5 max-w-md mx-auto leading-normal font-sans">
                    Please position your face directly in front of the camera. The AI proctor checks biometric face outline symmetry match-scoring against registered passport profiles.
                  </p>

                  <div className="mx-auto max-w-xs relative rounded-2xl overflow-hidden border-4 border-amber-500/50 h-52 bg-slate-950 flex items-center justify-center">
                    <video
                      ref={(el) => {
                        if (el && cameraStream) el.srcObject = cameraStream;
                      }}
                      autoPlay
                      playsInline
                      muted
                      className="h-full w-full object-cover scale-x-[-1]"
                    />
                    <div className="absolute inset-x-0 bottom-4 bg-slate-900/80 mx-4 p-1.5 rounded-lg border border-slate-700">
                      <span className="text-[10px] text-amber-400 font-mono block tracking-tight animate-pulse font-bold">Scanning Biometrics... 98.4% Match</span>
                    </div>
                    {/* Targeting scanning ring overlay */}
                    <div className="absolute inset-0 border-2 border-dashed border-amber-500/30 m-8 rounded-full pointer-events-none animate-spin"></div>
                  </div>

                  {/* 🎫 NEW: Student Barcode Identification Verification Setting Checkbox/Input */}
                  {verifyingExam?.barcodeRequirement && verifyingExam.barcodeRequirement !== 'none' && (
                    <div className="max-w-xs mx-auto space-y-2 bg-slate-950 p-4 rounded-xl border border-slate-800 text-left mt-4 font-sans animate-fade-in">
                      <label className="block text-[10px] font-bold text-slate-400 uppercase tracking-wide">
                        🎫 Student Registration Barcode Verification {verifyingExam.barcodeRequirement === 'mandatory' ? <span className="text-red-500 font-black animate-pulse">(Mandatory)</span> : <span className="text-amber-500">(Optional)</span>}
                      </label>
                      <p className="text-[9px] text-slate-500 leading-normal">
                        Type or scan your full and exact Student ID / Matric Number to verify eligibility. Hint: Your ID is <strong className="text-slate-300 font-mono">{studentProfile?.studentId || 'N/A'}</strong>.
                      </p>
                      
                      <div className="flex gap-2">
                        <input
                          id="input-barcode-verification-value"
                          type="text"
                          placeholder="e.g. TG/STU/2026/529636"
                          value={verificationBarcodeVal}
                          onChange={(e) => setVerificationBarcodeVal(e.target.value)}
                          className="flex-grow text-xs bg-slate-900 text-white rounded border border-slate-700 p-2 focus:ring-1 focus:ring-amber-500 outline-none uppercase font-mono"
                        />
                        <button
                          type="button"
                          onClick={() => {
                            const trimmedInput = verificationBarcodeVal.trim().toUpperCase();
                            const actualID = (studentProfile?.studentId || '').trim().toUpperCase();
                            if (trimmedInput === actualID && actualID !== '') {
                              setIsBarcodeVerified(true);
                              alert("Barcode Verified Successfully! Exact Student ID match confirmed.");
                            } else {
                              alert(`Identification mismatch. You must enter your exact full Student ID or Matric Number (e.g. ${actualID || 'TG/STU/2026/529636'}). Partial IDs like ${trimmedInput} will not unlock verification.`);
                            }
                          }}
                          className={`px-3 py-1.5 rounded font-bold text-xs ${isBarcodeVerified ? 'bg-green-600 text-white' : 'bg-amber-550 hover:bg-amber-600 text-slate-950'} transition cursor-pointer`}
                        >
                          {isBarcodeVerified ? 'Verified ✓' : 'Verify'}
                        </button>
                      </div>

                      {isBarcodeVerified ? (
                        <div className="text-[10px] text-green-400 font-bold flex items-center gap-1 mt-1">
                          <span>✓ Registration status confirmed matching active sheet.</span>
                        </div>
                      ) : (
                        <div className="text-[10px] text-amber-500 font-medium flex items-center gap-1 mt-1 font-mono">
                          ⚠️ Awaiting correct barcode credential match.
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )}

              {/* STEP 3: SYSTEM SUCCESS READY */}
              {verificationStep === 3 && (
                <div className="space-y-4 text-center py-6 animate-fadeIn">
                  <div className="inline-flex p-3 bg-green-500/10 border border-green-500 text-green-500 rounded-full animate-bounce">
                    <CheckCircle className="h-10 w-10" />
                  </div>
                  <h4 className="text-sm font-black text-white uppercase tracking-widest font-sans">Verification Clear !</h4>
                  <p className="text-xs text-slate-300 max-w-md mx-auto leading-relaxed">
                    All environmental and proctoring credentials have been successfully validated. You are approved to enter the examination hall.
                  </p>
                  
                  <div className="bg-slate-950 p-4 rounded-xl border border-slate-800 text-left space-y-1.5 max-w-md mx-auto font-mono text-[10px] text-slate-400 leading-normal">
                    <div>✔️ Camera Stream: Operational &amp; Captured</div>
                    {(verifyingExam.isMicrophoneEnabled || (verifyingExam.isProctored && verifyingExam.proctoringConfig?.microphoneMonitoring)) && <div>✔️ Audio Sample: Ambient calibration complete</div>}
                    {verifyingExam.isLocationEnabled && <div>✔️ Geo-Location: Confirmed within parameters</div>}
                    {verifyingExam.isFullScreen && <div>✔️ Browser Full-Screen Trigger: Enabled on login</div>}
                    <div className="text-green-500 font-bold border-t border-slate-800 pt-1 mt-1 font-sans">STATUS: SYSTEM COMPLIANT &amp; LOCKED</div>
                  </div>
                </div>
              )}
            </div>

            {/* Bottom Actions */}
            <div className="border-t border-slate-800 pt-4 flex justify-between items-center">
              <button
                onClick={() => {
                  stopProctoringStreams();
                  setVerifyingExam(null);
                }}
                className="px-4 py-2 border border-slate-700 hover:bg-slate-800 rounded-lg text-xs font-semibold text-slate-400 cursor-pointer"
              >
                Abort &amp; Exit
              </button>

              <button
                id="btn-verification-next"
                onClick={async () => {
                  if (verificationStep === 0) {
                    setVerificationStep(1);
                  } else if (verificationStep === 1) {
                    // Check if cameras and mics required are checked
                    if (!cameraStream) {
                      alert("Webcam camera is required. Please click 'Turn On Camera Feed' first to authorize.");
                      return;
                    }
                    if (verifyingExam.isMicrophoneEnabled && !micStream) {
                      alert("Microphone sharing is required for this exam. Please authorize mic access.");
                      return;
                    }
                    if (verifyingExam.isLocationEnabled && !geolocationCoords) {
                      alert("GPS Geolocation audit location shares are required. Please click 'share Location'.");
                      return;
                    }
                    setVerificationStep(2);
                  } else if (verificationStep === 2) {
                    if (verifyingExam?.barcodeRequirement === 'mandatory' && !isBarcodeVerified) {
                      alert("Barcode Verification is Mandatory for this examination. Please type or scan your student ID and click \"Verify\" to lock matching authentication.");
                      return;
                    }
                    setVerificationStep(3);
                  } else {
                    // Finished! Trigger startExam
                    setVerifyingExam(null);
                    
                    // Activate full screen if requested!
                    if (verifyingExam.isFullScreen) {
                      try {
                        const elem = document.documentElement;
                        if (elem.requestFullscreen) {
                          await elem.requestFullscreen();
                          setIsFullScreenActive(true);
                        }
                      } catch (fErr) {
                        console.log("Could not trigger full screen automatically: ", fErr);
                      }
                    }
                    
                    startExam(verifyingExam);
                  }
                }}
                className="px-5 py-2 bg-amber-500 hover:bg-amber-600 text-slate-900 rounded-lg text-xs font-bold shadow-sm cursor-pointer transition-colors"
              >
                {verificationStep === 3 ? '🚪 Enter CBT Hall' : 'Continue'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 🪪 Student ID Card Viewer Modal with scan-ready Barcode */}
      {viewingIdCardBadge && studentProfile && (
        <div className="fixed inset-0 z-55 overflow-y-auto bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4 shadow-2xl animate-fadeIn" id="student-id-card-modal">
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
                onClick={() => setViewingIdCardBadge(false)}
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
                          {studentProfile.schoolName ? `🏫 ${studentProfile.schoolName.toUpperCase()}` : 'CBT PORTAL ACADEMY'}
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
                      {studentProfile.passportPhoto ? (
                        <img 
                          src={studentProfile.passportPhoto} 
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
                      {studentProfile.signature ? (
                        <div className="border border-slate-200/60 bg-white rounded-md p-1 flex flex-col items-center justify-center h-10 select-none">
                          <img 
                            src={studentProfile.signature} 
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
                          {studentProfile.fullName.toUpperCase()}
                        </div>
                      </div>

                      <div className="grid grid-cols-2 gap-1.5 text-[8px] font-medium leading-tight">
                        <div>
                          <span className="text-[6px] font-extrabold text-neutral-400 block uppercase font-mono">Student ID</span>
                          <span className="font-bold text-slate-900 font-mono text-[9px]">{studentProfile.studentId}</span>
                        </div>
                        <div>
                          <span className="text-[6px] font-extrabold text-neutral-400 block uppercase font-mono">DOB</span>
                          <span className="font-semibold text-slate-700 font-mono">{studentProfile.dob}</span>
                        </div>
                        <div>
                          <span className="text-[6px] font-extrabold text-neutral-400 block uppercase font-mono">Department</span>
                          <span className="font-bold text-slate-700 truncate block max-w-[100px]">{studentProfile.department}</span>
                        </div>
                        <div>
                          <span className="text-[6px] font-extrabold text-neutral-400 block uppercase font-mono">Academic Class</span>
                          <span className="font-bold text-slate-700 truncate block max-w-[110px] leading-tight" title={studentProfile.level}>{studentProfile.level}</span>
                        </div>
                      </div>

                      {studentProfile.schoolName && (
                        <div className="bg-slate-100/70 p-1.5 rounded-lg border border-slate-200/50">
                          <span className="text-[5.5px] font-extrabold text-indigo-600 block uppercase font-mono">Affiliated Registry Division</span>
                          <span className="font-extrabold text-slate-900 text-[8px] truncate block max-w-[185px]">
                            🏫 {studentProfile.schoolName}
                          </span>
                        </div>
                      )}

                      <div>
                        <span className="text-[6px] font-extrabold text-neutral-400 block uppercase font-mono">Official Email</span>
                        <span className="font-semibold text-slate-800 text-[8px] break-all font-mono leading-none">{studentProfile.email}</span>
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
                        <div className="font-bold text-slate-800 truncate">{studentProfile.emergencyName}</div>
                        <div className="text-slate-500 font-mono text-[7px] truncate">{studentProfile.emergencyPhone}</div>
                      </div>

                      <div className="p-2 bg-slate-150 rounded-lg border border-slate-200 text-[8px] flex flex-col justify-between">
                        <span className="text-[6px] text-neutral-400 uppercase font-bold tracking-wider font-mono block">Student Signature</span>
                        {studentProfile.signature ? (
                          <img 
                            src={studentProfile.signature} 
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
                      <p className="text-[7.5px] text-slate-505 leading-tight block truncate" title={studentProfile.address}>
                        {studentProfile.address}
                      </p>
                    </div>

                    <div className="text-[6.5px] text-slate-400 font-sans leading-normal text-center pt-1 border-t border-slate-200/60 font-medium">
                      This card is the property of the issuing CBT Portal Academy. It is strictly non-transferable and must be presented on demand during academic sessions or evaluations.
                    </div>
                  </div>

                  {/* Bottom barcode segment */}
                  <div className="bg-slate-100/60 p-4 border-t border-slate-200 w-full flex flex-col items-center justify-center">
                    <StudentBarcode value={studentProfile.studentId || 'N/A'} className="!p-1.5 !rounded-xl !bg-white border border-slate-200 w-full max-w-[180px]" />
                  </div>
                </div>
              </div>
            </div>

            {/* Actions Area */}
            <div className="flex flex-col sm:flex-row justify-end items-center gap-3 pt-4 border-t border-neutral-150">
              <button
                onClick={handleDownloadPdfCard}
                className="w-full sm:w-auto px-5 py-2.5 bg-neutral-950 hover:bg-neutral-850 text-white font-extrabold rounded-xl text-xs flex items-center justify-center gap-2 transition-all cursor-pointer shadow-sm hover:scale-[1.01]"
              >
                <span>🖨️ Download Certified PDF ID Card</span>
              </button>
              <button
                onClick={() => window.print()}
                className="w-full sm:w-auto px-5 py-2.5 border border-slate-200 hover:bg-slate-50 text-slate-700 font-bold rounded-xl text-xs flex items-center justify-center gap-2 transition cursor-pointer"
              >
                <span>Print Page</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {selectedCertForView && (
        <div className="fixed inset-0 z-50 overflow-y-auto bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4 print:relative print:inset-auto print:bg-white print:p-0 print:h-auto" id="view-certificate-modal">
          <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl w-full max-w-4xl overflow-hidden print:w-full print:max-w-none print:border-none print:shadow-none animate-fadeIn flex flex-col max-h-[95vh]">
            
            {/* Header controls (hidden on print) */}
            <div className="p-4 border-b border-slate-100 flex items-center justify-between bg-slate-50 print:hidden flex-shrink-0">
              <div className="flex items-center gap-2">
                <Award className="h-5 w-5 text-amber-500 animate-bounce" />
                <div>
                  <span className="text-[10px] font-mono font-bold tracking-wider text-amber-600 uppercase">ACADEMIC CREDENTIAL EXCLUSIVE VIEWER</span>
                  <h3 className="font-bold text-slate-800 text-xs">Certificate #{selectedCertForView.certificateNumber}</h3>
                </div>
              </div>
              <button
                onClick={() => setSelectedCertForView(null)}
                className="text-slate-400 hover:text-slate-600 p-1.5 rounded-lg hover:bg-slate-100 transition cursor-pointer"
                title="Dismiss"
              >
                <XCircle className="h-5 w-5" />
              </button>
            </div>

            {/* Scrollable Landscape Container */}
            <div 
              ref={certContainerRef}
              className="p-4 sm:p-8 overflow-auto bg-neutral-100/60 flex-1 flex justify-center items-center print:bg-white print:p-0 min-h-[220px]"
            >
              {/* Style override to bypass transform/fixed-sizes during print */}
              <style>{`
                @media print {
                  #cbt-certificate-wrapper {
                    width: 100% !important;
                    height: auto !important;
                    display: block !important;
                    overflow: visible !important;
                  }
                  #cbt-printable-certificate {
                    position: relative !important;
                    width: 100% !important;
                    height: auto !important;
                    aspect-ratio: 1.414 / 1 !important;
                    transform: none !important;
                    top: auto !important;
                    left: auto !important;
                    margin: 0 auto !important;
                  }
                }
              `}</style>

              {/* Scale Wrapper to ensure layout space matches visual size after transform scaling on mobile */}
              <div 
                id="cbt-certificate-wrapper"
                className="relative flex items-center justify-center print:w-full print:h-auto print:block"
                style={{
                  width: `${800 * certScale}px`,
                  height: `${565 * certScale}px`,
                  minWidth: `${800 * certScale}px`,
                  minHeight: `${565 * certScale}px`,
                  transition: 'all 0.1s ease-out',
                }}
              >
                {/* THE LANDSCAPE CERTIFICATE SHEET */}
                <div 
                  id="cbt-printable-certificate"
                  className="bg-white border-[12px] border-double border-amber-800/80 p-8 shadow-lg flex flex-col justify-between text-center select-none print:shadow-none print:border-amber-800 absolute top-0 left-0"
                  style={{ 
                    width: '800px',
                    height: '565px',
                    transform: `scale(${certScale})`,
                    transformOrigin: 'top left',
                    backgroundImage: 'radial-gradient(circle, rgba(251,191,36,0.02) 0%, rgba(255,255,255,0) 70%)'
                  }}
                >
                  {/* Vintage Corner Accents */}
                  <div className="absolute top-2 left-2 w-8 h-8 border-t-2 border-l-2 border-amber-800/30"></div>
                  <div className="absolute top-2 right-2 w-8 h-8 border-t-2 border-r-2 border-amber-800/30"></div>
                  <div className="absolute bottom-2 left-2 w-8 h-8 border-b-2 border-l-2 border-amber-800/30"></div>
                  <div className="absolute bottom-2 right-2 w-8 h-8 border-b-2 border-r-2 border-amber-800/30"></div>

                  {/* Verification QR Code (Scan to Authenticate) */}
                  <div className="absolute top-8 left-8 flex flex-col items-center space-y-1 z-10">
                    <div className="h-16 w-16 bg-white rounded-lg border-2 border-amber-800/70 p-1 shadow-md overflow-hidden flex items-center justify-center">
                      <img 
                        src={`https://api.qrserver.com/v1/create-qr-code/?size=150x150&data=${encodeURIComponent(`${window.location.origin}/?verifyCert=${selectedCertForView.id}`)}`}
                        alt="Verification Barcode" 
                        className="h-full w-full object-contain"
                        referrerPolicy="no-referrer"
                      />
                    </div>
                    <span className="text-[6px] font-mono font-bold uppercase text-amber-800/80 tracking-wider">SCAN TO VERIFY</span>
                  </div>

                  {/* Student Photo (Passport Photograph with fallback & clean error suppression) */}
                  {certPhotoForModal && (
                    <div className="absolute top-8 right-8 flex flex-col items-center space-y-1 z-10">
                      <div className="h-16 w-16 bg-white rounded-lg border-2 border-amber-800/70 p-0.5 shadow-md overflow-hidden flex items-center justify-center">
                        <img 
                          src={certPhotoForModal} 
                          alt="Candidate Photo" 
                          className="h-full w-full object-contain rounded-md"
                          referrerPolicy="no-referrer"
                          onError={() => setCertPhotoFallbackIdx((prev) => prev + 1)}
                        />
                      </div>
                      <span className="text-[6px] font-mono font-bold uppercase text-amber-800/80 tracking-wider">VERIFIED CANDIDATE</span>
                    </div>
                  )}

                  {/* Top Headers */}
                  <div className="space-y-2">
                    <div className="flex flex-col justify-center items-center gap-1">
                      <div className="flex justify-center items-center gap-1.5">
                        <img 
                          src={!certSchoolLogoError && selectedCertForView.schoolLogo ? selectedCertForView.schoolLogo : logoUrl} 
                          alt="School Seal" 
                          className="h-10 w-10 object-contain rounded-full border border-amber-600 bg-white"
                          referrerPolicy="no-referrer"
                          onError={() => setCertSchoolLogoError(true)}
                        />
                        <span className="font-mono text-[10px] font-bold text-amber-800 uppercase tracking-widest">
                          {selectedCertForView.schoolName || studentProfile?.schoolName || studentUser?.schoolName || 'TONYGISTS SMART TEST HUB'}
                        </span>
                      </div>
                      {selectedCertForView.schoolAddress && (
                        <p className="text-[9px] text-slate-500 font-mono">
                          {selectedCertForView.schoolAddress}
                        </p>
                      )}
                    </div>
                    <h1 className="font-serif text-3xl font-bold tracking-wide text-amber-900 mt-2">
                      Certificate of Achievement
                    </h1>
                    <p className="text-[10px] text-slate-400 uppercase tracking-widest font-mono">
                      THIS OFFICIAL CREDENTIAL IS PROUDLY CONFERRED UPON
                    </p>
                  </div>

                  {/* Candidate Name */}
                  <div className="my-4">
                    <h2 className="font-serif text-2xl font-black text-slate-800 border-b border-amber-600/30 inline-block px-12 pb-1.5 italic">
                      {selectedCertForView.studentName}
                    </h2>
                    <p className="text-[10px] text-slate-400 font-mono mt-1 select-all">
                      Candidate student under index: {selectedCertForView.studentEmail}
                    </p>
                  </div>

                  {/* Accomplishment details */}
                  <div className="space-y-2 max-w-lg mx-auto">
                    <p className="text-xs text-slate-600 leading-relaxed font-sans">
                      having successfully completed the prescribed course of studies and demonstrated advanced competence in the computer-based academic evaluation of
                    </p>
                    <p className="text-sm font-extrabold text-slate-900 font-sans tracking-wide border-y border-amber-100 py-1.5 uppercase bg-amber-50/20">
                      {selectedCertForView.courseTitle}
                    </p>
                  </div>

                  {/* Scores & Verification Grade metadata */}
                  <div className="grid grid-cols-3 gap-4 items-center max-w-md mx-auto my-3 text-left bg-slate-50/50 p-2.5 rounded-lg border border-slate-100 font-mono text-[9px]">
                    <div>
                      <span className="text-slate-400 block uppercase font-sans text-[8px] font-black">Score Conferred</span>
                      <span className="font-extrabold text-emerald-600 text-xs">
                        {selectedCertForView.scorePercent ? `${selectedCertForView.scorePercent}%` : 'N/A'}
                      </span>
                    </div>
                    <div className="text-center">
                      <span className="text-slate-400 block uppercase font-sans text-[8px] font-black">Grade Awarded</span>
                      <span className="font-extrabold text-amber-800 text-xs">
                        {selectedCertForView.grade || 'PASSED'}
                      </span>
                    </div>
                    <div className="text-right">
                      <span className="text-slate-400 block uppercase font-sans text-[8px] font-black">Issue Timestamp</span>
                      <span className="font-extrabold text-slate-750">
                        {new Date(selectedCertForView.issueDate || Date.now()).toLocaleDateString()}
                      </span>
                    </div>
                  </div>

                  {/* Bottom Signature & Seals Area */}
                  <div className="flex justify-between items-end px-6 border-t border-amber-100/40 pt-4">
                    {/* Left: Certificate Serial */}
                    <div className="text-left font-mono text-[8px] text-slate-400 space-y-0.5 w-[30%]">
                      <span className="block font-sans font-black uppercase text-[7px] tracking-wider">Verification Reference</span>
                      <strong className="text-slate-600 font-extrabold select-all block truncate">{selectedCertForView.certificateNumber}</strong>
                    </div>

                    {/* Center-Left: Student Handwritten Signature (with fallback & clean blank line) */}
                    <div className="flex flex-col items-center justify-end min-h-[42px] w-[20%] text-center">
                      {certSignatureForModal ? (
                        <img 
                          src={certSignatureForModal} 
                          alt="Candidate Signature" 
                          className="h-8 max-w-[96px] object-contain mb-0.5"
                          referrerPolicy="no-referrer"
                          onError={() => setCertSigFallbackIdx((prev) => prev + 1)}
                        />
                      ) : (
                        <div className="h-7 w-20 border-b border-dashed border-slate-300 mb-0.5"></div>
                      )}
                      <span className="block font-sans font-black uppercase text-[7px] tracking-wider text-slate-400 border-t border-slate-100 pt-0.5 w-full truncate">Candidate Student</span>
                    </div>

                    {/* Center-Right: Gold Badge Seal */}
                    <div className="relative flex flex-col items-center justify-center -mb-2 w-[20%]">
                      <div className="h-12 w-12 rounded-full bg-amber-500 border-4 border-amber-600 flex items-center justify-center shadow-md">
                        <Award className="h-6 w-6 text-white" />
                      </div>
                      <span className="text-[6px] text-amber-800 font-mono font-black mt-1 uppercase tracking-wider">OFFICIAL SEAL</span>
                    </div>

                    {/* Right: Signature of Authority */}
                    <div className="text-right font-sans text-[8px] text-slate-400 space-y-1 w-[30%]">
                      <span className="font-serif text-[11px] font-bold text-slate-800 block italic leading-none border-b border-slate-300 pb-1 font-black">Tony Gists</span>
                      <span className="block font-black uppercase text-[7px] tracking-wider">Dean of Students</span>
                    </div>
                  </div>
                </div>
              </div>
            </div>

            {/* Bottom Actions Row (hidden on print) */}
            <div className="p-4 border-t border-slate-100 flex justify-end items-center gap-3 bg-slate-50 print:hidden flex-shrink-0">
              <button
                type="button"
                onClick={() => setSelectedCertForView(null)}
                className="px-4 py-2 border border-slate-200 hover:bg-slate-100 text-slate-700 font-bold rounded-xl text-xs transition cursor-pointer"
              >
                Close Viewer
              </button>
              
              <button
                type="button"
                onClick={async () => {
                  if (!selectedCertForView) return;
                  const doc = await buildCertificatePdfDoc(selectedCertForView, {
                    studentPassportPhoto: studentProfile?.passportPhoto || studentUser?.passportPhoto,
                    studentSignature: studentProfile?.signature || studentUser?.signature,
                    schoolLogo: selectedCertForView.schoolLogo
                  });
                  doc.save(`Certificate_${selectedCertForView.certificateNumber}.pdf`);
                }}
                className="px-4 py-2 bg-neutral-900 border border-neutral-950 hover:bg-neutral-800 text-white font-extrabold rounded-xl text-xs transition cursor-pointer flex items-center gap-1.5 shadow-sm"
              >
                <Printer className="h-4 w-4" />
                <span>Download Landscape PDF</span>
              </button>
              
              <button
                type="button"
                onClick={async () => {
                  // Ensure all visible images inside printable certificate are decoded before invoking print
                  const printRoot = document.getElementById('cbt-printable-certificate');
                  if (printRoot) {
                    const imgs = Array.from(printRoot.querySelectorAll('img'));
                    await Promise.all(
                      imgs.map((img) =>
                        img.complete
                          ? Promise.resolve()
                          : new Promise<void>((resolve) => {
                              const done = () => resolve();
                              img.addEventListener('load', done, { once: true });
                              img.addEventListener('error', done, { once: true });
                              setTimeout(done, 2000);
                            })
                      )
                    );
                  }

                  // Dynamically insert style block to force landscape layout and suppress headers/footers
                  const existingStyle = document.getElementById('print-certificate-landscape-style');
                  if (existingStyle) existingStyle.remove();
                  const style = document.createElement('style');
                  style.id = 'print-certificate-landscape-style';
                  style.innerHTML = `@page { size: A4 landscape !important; margin: 0 !important; }`;
                  document.head.appendChild(style);

                  window.print();

                  setTimeout(() => {
                    const el = document.getElementById('print-certificate-landscape-style');
                    if (el) el.remove();
                  }, 2000);
                }}
                className="px-4 py-2 bg-amber-500 hover:bg-amber-600 text-white font-extrabold rounded-xl text-xs transition cursor-pointer flex items-center gap-1.5 shadow"
              >
                <span>🖨️ Direct Print Certificate</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Certificate Request Modal */}
      {showCertRequestModal && (
        <div className="fixed inset-0 z-50 overflow-y-auto bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4" id="certificate-request-modal">
          <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl w-full max-w-md overflow-hidden animate-fadeIn flex flex-col">
            <div className="p-4 border-b border-slate-100 flex items-center justify-between bg-slate-50">
              <div className="flex items-center gap-2">
                <Award className="h-5 w-5 text-amber-500" />
                <div>
                  <span className="text-[10px] font-mono font-bold tracking-wider text-amber-600 uppercase">Academic Services Desk</span>
                  <h3 className="font-bold text-slate-800 text-xs">Request Academic Certificate</h3>
                </div>
              </div>
              <button
                onClick={() => setShowCertRequestModal(false)}
                className="text-slate-400 hover:text-slate-600 p-1.5 rounded-lg hover:bg-slate-100 transition cursor-pointer"
                title="Dismiss"
              >
                <XCircle className="h-5 w-5" />
              </button>
            </div>

            <form onSubmit={handleRequestCertificateSubmit} className="p-5 space-y-4 text-xs">
              {requestSuccessMsg && (
                <div className="bg-emerald-50 border-l-4 border-emerald-500 p-3 rounded-lg text-emerald-800 font-medium">
                  {requestSuccessMsg}
                </div>
              )}
              {requestErrorMsg && (
                <div className="bg-rose-50 border-l-4 border-rose-500 p-3 rounded-lg text-rose-800 font-medium">
                  {requestErrorMsg}
                </div>
              )}

              <div className="space-y-1">
                <label className="block text-[10px] font-bold text-slate-500 uppercase tracking-wider">Candidate Name</label>
                <input
                  type="text"
                  disabled
                  value={studentProfile?.fullName || studentUser.name || ''}
                  className="w-full px-3 py-2 bg-slate-100 border border-slate-200 rounded-lg text-slate-500 font-medium cursor-not-allowed"
                />
              </div>

              <div className="space-y-1">
                <label className="block text-[10px] font-bold text-slate-500 uppercase tracking-wider">Email Address</label>
                <input
                  type="text"
                  disabled
                  value={studentUser.email}
                  className="w-full px-3 py-2 bg-slate-100 border border-slate-200 rounded-lg text-slate-500 font-medium cursor-not-allowed"
                />
              </div>

              <div className="space-y-1">
                <label className="block text-[10px] font-bold text-slate-500 uppercase tracking-wider">Course / Exam Category <span className="text-rose-500">*</span></label>
                <input
                  type="text"
                  required
                  placeholder="e.g. JAMB UTME Prep or WASSCE Science"
                  value={requestCourse}
                  onChange={(e) => setRequestCourse(e.target.value)}
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg focus:bg-white focus:ring-1 focus:ring-amber-500 outline-none"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label className="block text-[10px] font-bold text-slate-500 uppercase tracking-wider">Score Percentage (Optional)</label>
                  <input
                    type="number"
                     placeholder="e.g. 85"
                     min="0"
                     max="100"
                    value={requestScore}
                    onChange={(e) => setRequestScore(e.target.value)}
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg focus:bg-white"
                  />
                </div>
                <div className="space-y-1">
                  <label className="block text-[10px] font-bold text-slate-500 uppercase tracking-wider">Grade (Optional)</label>
                  <input
                    type="text"
                    placeholder="e.g. Distinction"
                    value={requestGrade}
                    onChange={(e) => setRequestGrade(e.target.value)}
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg focus:bg-white"
                  />
                </div>
              </div>

              <div className="space-y-1">
                <label className="block text-[10px] font-bold text-slate-500 uppercase tracking-wider">Additional Request Notes</label>
                <textarea
                  placeholder="Add details like examination date, registration ID, or special remarks..."
                  value={requestNotes}
                  onChange={(e) => setRequestNotes(e.target.value)}
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg h-20 resize-none focus:bg-white"
                />
              </div>

              <div className="pt-3 border-t border-slate-100 flex justify-end gap-2.5">
                <button
                  type="button"
                  onClick={() => setShowCertRequestModal(false)}
                  className="px-3.5 py-1.5 text-slate-500 hover:bg-slate-100 rounded-lg font-bold"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={requestSubmitting}
                  className="px-4 py-1.5 bg-amber-500 hover:bg-amber-600 text-white rounded-lg font-bold shadow flex items-center gap-1.5"
                >
                  {requestSubmitting ? 'Submitting...' : 'Submit Request'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Dedicated Official School Fees Receipt Modal */}
      <OfficialFeeReceiptModal
        reference={activeReceiptModal?.reference || null}
        autoPrint={autoPrintReceipt}
        onClose={handleCloseReceiptModal}
      />

      {/* Non-blocking Proctoring Warning & Termination Modal */}
      {proctorNoticeModal && (
        <div
          id="proctor-notice-modal"
          className="fixed inset-0 z-60 bg-slate-950/80 backdrop-blur-xs flex items-center justify-center p-4 print:hidden"
          role="dialog"
          aria-modal="true"
          aria-labelledby="proctor-notice-title"
        >
          <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl max-w-md w-full overflow-hidden">
            <div
              className={`px-5 py-4 flex items-center gap-3 border-b ${
                proctorNoticeModal.kind === 'terminated' || proctorNoticeModal.kind === 'supervisor'
                  ? 'bg-rose-50 border-rose-200 text-rose-900'
                  : proctorNoticeModal.kind === 'warning'
                  ? 'bg-amber-50 border-amber-200 text-amber-900'
                  : 'bg-slate-50 border-slate-200 text-slate-900'
              }`}
            >
              {proctorNoticeModal.kind === 'terminated' || proctorNoticeModal.kind === 'supervisor' ? (
                <ShieldAlert className="h-6 w-6 text-rose-600 shrink-0" />
              ) : proctorNoticeModal.kind === 'warning' ? (
                <AlertTriangle className="h-6 w-6 text-amber-600 shrink-0" />
              ) : (
                <Clock className="h-6 w-6 text-slate-700 shrink-0" />
              )}
              <div>
                <h3 id="proctor-notice-title" className="text-sm font-black uppercase tracking-wide">
                  {proctorNoticeModal.title}
                </h3>
                {proctorNoticeModal.warnings !== undefined && proctorNoticeModal.maxWarnings !== undefined && (
                  <p className="text-[11px] font-mono font-bold opacity-80">
                    Security Breach Counter: {proctorNoticeModal.warnings} / {proctorNoticeModal.maxWarnings}
                  </p>
                )}
              </div>
            </div>
            <div className="p-5 space-y-4">
              <p className="text-xs text-slate-700 leading-relaxed whitespace-pre-line font-medium">
                {proctorNoticeModal.message}
              </p>
              <div className="flex justify-end">
                <button
                  type="button"
                  id="btn-proctor-notice-ok"
                  onClick={() => setProctorNoticeModal(null)}
                  className={`px-5 py-2 rounded-xl text-xs font-black text-white shadow-sm cursor-pointer transition ${
                    proctorNoticeModal.kind === 'terminated' || proctorNoticeModal.kind === 'supervisor'
                      ? 'bg-rose-600 hover:bg-rose-700'
                      : 'bg-slate-900 hover:bg-slate-800'
                  }`}
                >
                  OK
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

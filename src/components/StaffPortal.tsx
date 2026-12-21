import React, { useState, useEffect, useMemo } from 'react';
import { parseRoute, navigateTo, OpenInNewTabLink } from '../utils/router';
import { 
  CBTUser, 
  StaffMember, 
  Department,
  ALL_EDUCATION_LEVELS,
  TrainingProgram, 
  StaffTrainingProgress, 
  PromotionExam, 
  PromotionRecord, 
  Exam, 
  Question, 
  ExamResult, 
  Certificate,
  AttendanceRecord,
  isTheoryAnswerCorrect,
  isStaffEligibleForExam
} from '../types';
import { uploadToR2 } from '../services/r2-client';
import { 
  collection, 
  query, 
  where, 
  onSnapshot, 
  doc, 
  getDoc, 
  getDocs, 
  setDoc, 
  addDoc, 
  updateDoc,
  db 
} from '../firebase';
import { authFetch } from '../services/firestore-adapter';
import { StaffIdCard } from './StaffIdCard';
import { DashboardGreetingCard } from './common/DashboardGreetingCard';
import { compressAndFormatImage } from '../utils/imageCompressor';
import { 
  BookOpen, 
  Award, 
  TrendingUp, 
  CheckCircle, 
  XCircle, 
  Clock, 
  User, 
  LogOut, 
  FileText, 
  Play, 
  Check, 
  ShieldCheck, 
  ChevronRight, 
  Download, 
  ExternalLink, 
  Search, 
  Sparkles, 
  AlertCircle, 
  RefreshCw, 
  FileCheck, 
  Building2, 
  Briefcase, 
  GraduationCap, 
  Layers, 
  ArrowUpRight,
  Edit,
  Camera,
  Upload,
  Image as ImageIcon,
  Phone,
  MapPin,
  Heart,
  Save,
  X,
  Plus,
  Trash2,
  CheckCircle2,
  Calendar,
  CreditCard,
  Lock,
  PenTool,
  ShieldAlert,
  UserCheck,
  Video,
  ClipboardCheck
} from 'lucide-react';
import SignatureCapture from './SignatureCapture';
import { ClassroomDashboard } from './classroom/ClassroomDashboard';
import { LiveClassroomRoom } from './classroom/LiveClassroomRoom';
import { StaffAttendanceModule } from './staff/StaffAttendanceModule';
import { StaffLeaveModule } from './staff/StaffLeaveModule';
import { StudentAttendanceRegisterModule } from './attendance/StudentAttendanceRegisterModule';

interface StaffPortalProps {
  staffUser: CBTUser;
  onLogout: () => void;
}

export default function StaffPortal({ staffUser, onLogout }: StaffPortalProps) {
  const [activeTab, setActiveTab] = useState<'overview' | 'studentRegister' | 'attendance' | 'leave' | 'classroom' | 'training' | 'promotions' | 'assessments' | 'results' | 'certificates' | 'profile'>('overview');
  const [activeClassroomId, setActiveClassroomId] = useState<string | null>(null);

  const handleSelectTab = (tabId: 'overview' | 'studentRegister' | 'attendance' | 'leave' | 'classroom' | 'training' | 'promotions' | 'assessments' | 'results' | 'certificates' | 'profile') => {
    setActiveTab(tabId);
    setActiveClassroomId(null);
    const routeMap: Record<string, string> = {
      overview: '/staff/dashboard',
      studentRegister: '/staff/student-register',
      attendance: '/staff/attendance',
      leave: '/staff/leave',
      classroom: '/staff/classroom',
      training: '/staff/training',
      promotions: '/staff/promotion-exams',
      assessments: '/staff/assessments',
      results: '/staff/results',
      certificates: '/staff/certificates',
      profile: '/staff/profile'
    };
    if (routeMap[tabId]) {
      navigateTo(routeMap[tabId]);
    }
  };

  // Sync route path changes with tab state
  useEffect(() => {
    const handleSyncRoute = () => {
      const route = parseRoute(window.location.pathname);
      if (route.portal === 'staff') {
        const sec = route.section;
        if (sec === 'overview' || sec === 'dashboard') setActiveTab('overview');
        else if (sec === 'student-register' || sec === 'studentregister' || sec === 'register') setActiveTab('studentRegister');
        else if (sec === 'attendance') setActiveTab('attendance');
        else if (sec === 'leave' || sec === 'leaves') setActiveTab('leave');
        else if (sec === 'classroom') setActiveTab('classroom');
        else if (sec === 'training') setActiveTab('training');
        else if (sec === 'promotion-exams' || sec === 'promotions') setActiveTab('promotions');
        else if (sec === 'assessments') setActiveTab('assessments');
        else if (sec === 'results') setActiveTab('results');
        else if (sec === 'certificates') setActiveTab('certificates');
        else if (sec === 'profile') setActiveTab('profile');
      }
    };

    handleSyncRoute();
    window.addEventListener('popstate', handleSyncRoute);
    return () => window.removeEventListener('popstate', handleSyncRoute);
  }, []);
  
  // Real-time states
  const [staffProfile, setStaffProfile] = useState<StaffMember | null>(null);
  const [departments, setDepartments] = useState<Department[]>([]);
  const [trainings, setTrainings] = useState<TrainingProgram[]>([]);
  const [userTrainingProgress, setUserTrainingProgress] = useState<Record<string, StaffTrainingProgress>>({});
  const [promotionExams, setPromotionExams] = useState<PromotionExam[]>([]);
  const [promotionRecords, setPromotionRecords] = useState<PromotionRecord[]>([]);
  const [availableExams, setAvailableExams] = useState<Exam[]>([]);
  const [examResults, setExamResults] = useState<ExamResult[]>([]);
  const [certificates, setCertificates] = useState<Certificate[]>([]);
  const [loading, setLoading] = useState<boolean>(true);

  // Staff Daily Attendance States
  const [staffAttendance, setStaffAttendance] = useState<AttendanceRecord[]>([]);
  const [attendanceLoggedToday, setAttendanceLoggedToday] = useState<boolean>(false);
  const [attendanceMsg, setAttendanceMsg] = useState<string>('');
  const [attendanceIsError, setAttendanceIsError] = useState<boolean>(false);
  const [isPunchingAttendance, setIsPunchingAttendance] = useState<boolean>(false);
  const todayStr = useMemo(() => new Date().toISOString().split('T')[0], []);

  // Edit ID Card & Profile Modal States
  const [showEditIdModal, setShowEditIdModal] = useState<boolean>(false);
  const [showSignaturePad, setShowSignaturePad] = useState<boolean>(false);
  const [showLockWarningModal, setShowLockWarningModal] = useState<boolean>(false);
  const [nowTick, setNowTick] = useState<number>(Date.now());
  const [editActiveSection, setEditActiveSection] = useState<'photo_details' | 'dept_role' | 'classes_subjects' | 'preview'>('photo_details');
  const [editName, setEditName] = useState<string>('');
  const [editStaffId, setEditStaffId] = useState<string>('');
  const [editPhone, setEditPhone] = useState<string>('');
  const [editDeptId, setEditDeptId] = useState<string>('');
  const [editDeptName, setEditDeptName] = useState<string>('');
  const [isCustomDept, setIsCustomDept] = useState<boolean>(false);
  const [editJobPosition, setEditJobPosition] = useState<string>('');
  const [editRank, setEditRank] = useState<string>('');
  const [editGradeLevel, setEditGradeLevel] = useState<string>('');
  const [editEmploymentDate, setEditEmploymentDate] = useState<string>('');
  const [editPassportPhoto, setEditPassportPhoto] = useState<string>('');
  const [editSignature, setEditSignature] = useState<string>('');
  const [editEmergencyName, setEditEmergencyName] = useState<string>('');
  const [editEmergencyPhone, setEditEmergencyPhone] = useState<string>('');
  const [editAddress, setEditAddress] = useState<string>('');
  const [editBloodGroup, setEditBloodGroup] = useState<string>('');
  const [editAssignedClasses, setEditAssignedClasses] = useState<string[]>([]);
  const [editAssignedSubjects, setEditAssignedSubjects] = useState<string[]>([]);
  const [newSubjectInput, setNewSubjectInput] = useState<string>('');
  const [isCompressingStaffPhoto, setIsCompressingStaffPhoto] = useState<boolean>(false);
  const [isSavingStaffProfile, setIsSavingStaffProfile] = useState<boolean>(false);
  const [staffSaveNotification, setStaffSaveNotification] = useState<string | null>(null);

  // Live timer tick for real-time 24-hour countdown calculation
  useEffect(() => {
    const timer = setInterval(() => {
      setNowTick(Date.now());
    }, 10000);
    return () => clearInterval(timer);
  }, []);

  // 24-Hour ID Card Policy Lock Evaluation
  // Policy: Staff have a 24-hour setup window from account creation/issuance (or admin grant) to edit their ID card.
  // After the 24 hours elapse, ID card editing locks for the staff member (only Admin can unlock or edit).
  const TWENTY_FOUR_HOURS_MS = 24 * 60 * 60 * 1000;
  let isEditLocked = false;
  let remainingMs = 0;
  let remainingHours = 0;
  let remainingMinutes = 0;
  let remainingSeconds = 0;

  const explicitLock = staffProfile?.idCardEditLocked ?? (staffUser as any).idCardEditLocked;
  let expiryTimeMs = 0;

  if (staffProfile?.idCardEditExpiresAt || (staffUser as any).idCardEditExpiresAt) {
    const parsed = new Date(staffProfile?.idCardEditExpiresAt || (staffUser as any).idCardEditExpiresAt).getTime();
    if (!isNaN(parsed)) {
      expiryTimeMs = parsed;
    }
  } else {
    // Default to 24 hours from creation/joined time
    const createdTimestamp = staffProfile?.createdAt || staffUser.joinedAt || (staffUser as any).createdAt;
    const createdTime = createdTimestamp ? new Date(createdTimestamp).getTime() : NaN;
    if (!isNaN(createdTime)) {
      expiryTimeMs = createdTime + TWENTY_FOUR_HOURS_MS;
    } else {
      expiryTimeMs = nowTick + TWENTY_FOUR_HOURS_MS;
    }
  }

  if (explicitLock) {
    isEditLocked = true;
    remainingMs = 0;
  } else if (expiryTimeMs > nowTick) {
    // Within 24-hour active editing window
    isEditLocked = false;
    remainingMs = expiryTimeMs - nowTick;
    remainingHours = Math.floor(remainingMs / (1000 * 60 * 60));
    remainingMinutes = Math.floor((remainingMs % (1000 * 60 * 60)) / (1000 * 60));
    remainingSeconds = Math.floor((remainingMs % (1000 * 60)) / 1000);
  } else {
    // 24 hours expired -> ID card is locked for staff
    isEditLocked = true;
    remainingMs = 0;
  }

  // Active training course viewer modal state
  const [selectedTraining, setSelectedTraining] = useState<TrainingProgram | null>(null);
  const [activeModuleIndex, setActiveModuleIndex] = useState<number>(0);

  // CBT Exam session state (for promotion exams or training assessments)
  const [activeExamSession, setActiveExamSession] = useState<{
    exam: Exam;
    questions: Question[];
    promotionExamId?: string;
    trainingId?: string;
  } | null>(null);
  const [currentQuestionIdx, setCurrentQuestionIdx] = useState<number>(0);
  const [userAnswers, setUserAnswers] = useState<Record<string, string>>({});
  const [timeRemaining, setTimeRemaining] = useState<number>(0);
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);
  const [lastExamResult, setLastExamResult] = useState<ExamResult | null>(null);

  // Search/Filter states
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [allExams, setAllExams] = useState<Exam[]>([]);
  const [schoolsList, setSchoolsList] = useState<any[]>([]);

  const orgId = staffUser.orgId || staffUser.schoolId || 'default_org';

  const eligibleStaffExams = useMemo(() => {
    const sSchoolId = staffUser.schoolId || staffUser.orgId || '';
    const sSchoolName = staffUser.schoolName || '';
    const sOrgId = staffUser.orgId || staffUser.schoolId || '';

    return allExams.filter(exam => {
      return isStaffEligibleForExam(
        exam,
        staffUser.uid,
        staffUser.email,
        sSchoolId,
        sSchoolName,
        sOrgId,
        schoolsList
      );
    });
  }, [allExams, staffUser, schoolsList]);

  // Open Edit Modal and prefill all fields
  const handleOpenEditModal = () => {
    if (isEditLocked) {
      setShowLockWarningModal(true);
      return;
    }

    if (staffProfile) {
      setEditName(staffProfile.fullName || staffUser.name || '');
      setEditStaffId(staffProfile.staffId || staffUser.staffId || staffUser.regNumber || '');
      setEditPhone(staffProfile.phone || staffUser.phone || '');
      setEditDeptId(staffProfile.departmentId || '');
      setEditDeptName(staffProfile.departmentName || staffUser.department || 'General Staff');
      setIsCustomDept(!departments.some(d => d.id === staffProfile.departmentId));
      setEditJobPosition(staffProfile.jobPosition || staffUser.jobPosition || 'Staff Member');
      setEditRank(staffProfile.rank || staffUser.rank || 'Junior Staff');
      setEditGradeLevel(staffProfile.gradeLevel || staffUser.gradeLevel || 'Level 1');
      setEditEmploymentDate(staffProfile.employmentDate || staffUser.employmentDate || new Date().toISOString().split('T')[0]);
      setEditPassportPhoto(staffProfile.passportPhoto || staffUser.passportPhoto || '');
      setEditSignature(staffProfile.signature || (staffUser as any).signature || '');
      setEditEmergencyName(staffProfile.emergencyContactName || staffUser.emergencyContactName || '');
      setEditEmergencyPhone(staffProfile.emergencyContactPhone || staffUser.emergencyContactPhone || '');
      setEditAddress(staffProfile.address || staffUser.address || '');
      setEditBloodGroup(staffProfile.bloodGroup || staffUser.bloodGroup || '');
      setEditAssignedClasses(staffProfile.assignedClasses ? [...staffProfile.assignedClasses] : []);
      setEditAssignedSubjects(staffProfile.assignedSubjects ? [...staffProfile.assignedSubjects] : []);
    } else {
      setEditName(staffUser.name || '');
      setEditStaffId(staffUser.staffId || staffUser.regNumber || '');
      setEditPhone(staffUser.phone || '');
      setEditDeptId(staffUser.departmentId || '');
      setEditDeptName(staffUser.department || 'General Staff');
      setIsCustomDept(false);
      setEditJobPosition(staffUser.jobPosition || 'Staff Member');
      setEditRank(staffUser.rank || 'Junior Staff');
      setEditGradeLevel(staffUser.gradeLevel || 'Level 1');
      setEditEmploymentDate(staffUser.employmentDate || new Date().toISOString().split('T')[0]);
      setEditPassportPhoto(staffUser.passportPhoto || '');
      setEditSignature((staffUser as any).signature || '');
      setEditEmergencyName(staffUser.emergencyContactName || '');
      setEditEmergencyPhone(staffUser.emergencyContactPhone || '');
      setEditAddress(staffUser.address || '');
      setEditBloodGroup(staffUser.bloodGroup || '');
      setEditAssignedClasses([]);
      setEditAssignedSubjects([]);
    }
    setNewSubjectInput('');
    setEditActiveSection('photo_details');
    setShowEditIdModal(true);
  };

  // Photo file upload & compression
  const handleStaffPhotoSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    try {
      setIsCompressingStaffPhoto(true);
      const compressedDataUrl = await compressAndFormatImage(file, {
        maxWidth: 400,
        maxHeight: 500,
        quality: 0.84,
        format: 'image/jpeg'
      });
      setEditPassportPhoto(compressedDataUrl);
    } catch (err: any) {
      alert(err.message || 'Failed to process image file.');
    } finally {
      setIsCompressingStaffPhoto(false);
    }
  };

  // Add subject tag
  const handleAddSubject = () => {
    const trimmed = newSubjectInput.trim();
    if (!trimmed) return;
    if (!editAssignedSubjects.includes(trimmed)) {
      setEditAssignedSubjects([...editAssignedSubjects, trimmed]);
    }
    setNewSubjectInput('');
  };

  // Remove subject tag
  const handleRemoveSubject = (sub: string) => {
    setEditAssignedSubjects(editAssignedSubjects.filter(s => s !== sub));
  };

  // Toggle class level
  const handleToggleClass = (lvl: string) => {
    if (editAssignedClasses.includes(lvl)) {
      setEditAssignedClasses(editAssignedClasses.filter(c => c !== lvl));
    } else {
      setEditAssignedClasses([...editAssignedClasses, lvl]);
    }
  };

  // Save Staff ID Card & Profile Details to Firestore and sync to users and staff collections
  const handleSaveStaffIdCard = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isEditLocked) {
      setShowLockWarningModal(true);
      return;
    }
    if (!editName.trim()) {
      alert('Please provide your Full Name.');
      return;
    }

    try {
      setIsSavingStaffProfile(true);

      const emailLower = staffUser.email.toLowerCase().trim();
      let finalDeptName = editDeptName.trim();
      if (!isCustomDept && editDeptId) {
        const found = departments.find(d => d.id === editDeptId);
        if (found) finalDeptName = found.name;
      }
      if (!finalDeptName) finalDeptName = 'General Staff';

      const staffDocId = staffProfile?.id || ('staff_' + (staffUser.uid || Math.random().toString(36).substring(2, 9)));
      const staffRef = doc(db, 'staff', staffDocId);
      const currentSaveIso = new Date().toISOString();

      let finalPassportPhoto = editPassportPhoto;
      let passportPhotoMeta: any = undefined;
      let finalSignature = editSignature;
      let signatureMeta: any = undefined;

      const staffEntityKey = editStaffId.trim() || staffUser.uid || staffDocId;

      if (editPassportPhoto && editPassportPhoto.startsWith('data:')) {
        const r2Res = await uploadToR2({
          base64Data: editPassportPhoto,
          fileName: 'staff_passport.jpg',
          category: 'staff',
          entityId: staffEntityKey,
          subfolder: 'profile',
          replaceObjectKey: staffProfile?.passportPhotoMetadata?.objectKey || staffProfile?.passportPhoto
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

      if (editSignature && editSignature.startsWith('data:')) {
        const r2Res = await uploadToR2({
          base64Data: editSignature,
          fileName: 'staff_signature.png',
          category: 'staff',
          entityId: staffEntityKey,
          subfolder: 'signature',
          replaceObjectKey: staffProfile?.signatureMetadata?.objectKey || staffProfile?.signature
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

      const updatedStaffData: StaffMember = {
        id: staffDocId,
        uid: staffUser.uid,
        orgId,
        orgName: staffProfile?.orgName || staffProfile?.schoolName || staffUser.schoolName || 'Organization',
        fullName: editName.trim(),
        staffId: editStaffId.trim() || staffProfile?.staffId || staffUser.staffId || staffUser.regNumber || '',
        email: emailLower,
        phone: editPhone.trim(),
        departmentId: isCustomDept ? '' : editDeptId,
        departmentName: finalDeptName,
        jobPosition: editJobPosition.trim() || 'Staff Member',
        rank: editRank.trim() || 'Junior Staff',
        gradeLevel: editGradeLevel.trim() || 'Level 1',
        employmentDate: editEmploymentDate || new Date().toISOString().split('T')[0],
        employmentStatus: staffProfile?.employmentStatus || 'Active',
        role: staffProfile?.role || 'staff',
        passportPhoto: finalPassportPhoto || undefined,
        passportPhotoMetadata: passportPhotoMeta,
        signature: finalSignature || undefined,
        signatureMetadata: signatureMeta,
        lastIdCardEditAt: currentSaveIso,
        idCardEditExpiresAt: staffProfile?.idCardEditExpiresAt || (expiryTimeMs ? new Date(expiryTimeMs).toISOString() : new Date(Date.now() + TWENTY_FOUR_HOURS_MS).toISOString()),
        idCardEditLocked: false,
        emergencyContactName: editEmergencyName.trim() || undefined,
        emergencyContactPhone: editEmergencyPhone.trim() || undefined,
        address: editAddress.trim() || undefined,
        bloodGroup: editBloodGroup.trim() || undefined,
        assignedClasses: editAssignedClasses,
        assignedSubjects: editAssignedSubjects,
        createdAt: staffProfile?.createdAt || currentSaveIso,
        updatedAt: currentSaveIso
      };

      // 1. Save to "staff" collection
      await setDoc(staffRef, updatedStaffData, { merge: true });

      // 2. Also synchronize to "users" collection so user record matches
      if (staffUser.uid) {
        const userRef = doc(db, 'users', staffUser.uid);
        await setDoc(userRef, {
          name: editName.trim(),
          phone: editPhone.trim(),
          department: finalDeptName,
          departmentId: isCustomDept ? '' : editDeptId,
          jobPosition: editJobPosition.trim() || 'Staff Member',
          rank: editRank.trim() || 'Junior Staff',
          gradeLevel: editGradeLevel.trim() || 'Level 1',
          passportPhoto: finalPassportPhoto || undefined,
          passportPhotoMetadata: passportPhotoMeta,
          signature: finalSignature || undefined,
          signatureMetadata: signatureMeta,
          lastIdCardEditAt: currentSaveIso,
          idCardEditExpiresAt: staffProfile?.idCardEditExpiresAt || (expiryTimeMs ? new Date(expiryTimeMs).toISOString() : new Date(Date.now() + TWENTY_FOUR_HOURS_MS).toISOString()),
          idCardEditLocked: false,
          employmentDate: editEmploymentDate,
          emergencyContactName: editEmergencyName.trim() || undefined,
          emergencyContactPhone: editEmergencyPhone.trim() || undefined,
          address: editAddress.trim() || undefined,
          bloodGroup: editBloodGroup.trim() || undefined,
          assignedClasses: editAssignedClasses,
          assignedSubjects: editAssignedSubjects,
          updatedAt: currentSaveIso
        }, { merge: true });
      }

      // 3. Update local state
      setStaffProfile(updatedStaffData);
      setShowEditIdModal(false);
      setStaffSaveNotification('✓ Staff ID Card, Signature & Details updated successfully! Changes are live across the portal and reflect in the Admin section.');
      setTimeout(() => setStaffSaveNotification(null), 7000);
    } catch (err: any) {
      console.error('Error saving staff ID card:', err);
      alert('Failed to save ID card details: ' + (err.message || 'Unknown error'));
    } finally {
      setIsSavingStaffProfile(false);
    }
  };

  // Fetch staff profile, departments & related dataset
  useEffect(() => {
    // Listen to staff record (deterministically pick canonical record if duplicate docs exist for the same email)
    const staffQuery = query(collection(db, 'staff'), where('email', '==', staffUser.email.toLowerCase().trim()));
    const unsubscribeStaff = onSnapshot(staffQuery, (snap) => {
      if (!snap.empty) {
        const docsWithMeta = snap.docs.map(d => ({ id: d.id, ...(d.data() as StaffMember) }));
        const expectedStaffId = (staffUser.staffId || staffUser.regNumber || '').trim();
        const scoreDoc = (d: StaffMember & { id: string }) => {
          let score = 0;
          if (expectedStaffId && d.staffId === expectedStaffId) score += 100;
          if (d.staffId && d.staffId !== 'TG/STF/2026/000001') score += 50;
          if (d.uid === staffUser.uid || d.id === staffUser.uid || (d as any).firebaseUid === staffUser.uid) score += 25;
          if (d.schoolId && d.schoolId !== 'default_org') score += 10;
          if (Array.isArray(d.assignedClasses) && d.assignedClasses.length > 0) score += 5;
          return score;
        };
        const sortedDocs = [...docsWithMeta].sort((a, b) => scoreDoc(b) - scoreDoc(a));
        const primary = sortedDocs[0];
        const mergedAssignedClasses = Array.from(new Set(sortedDocs.flatMap(d => Array.isArray(d.assignedClasses) ? d.assignedClasses : [])));
        const mergedAssignedSubjects = Array.from(new Set(sortedDocs.flatMap(d => Array.isArray(d.assignedSubjects) ? d.assignedSubjects : [])));
        const resolvedSchoolId = sortedDocs.map(d => d.schoolId).find(s => s && s !== 'default_org') || primary.schoolId;
        const resolvedOrgId = sortedDocs.map(d => d.orgId).find(s => s && s !== 'default_org') || primary.orgId;
        setStaffProfile({
          ...primary,
          staffId: (primary.staffId && primary.staffId !== 'TG/STF/2026/000001') ? primary.staffId : (expectedStaffId || primary.staffId || ''),
          schoolId: resolvedSchoolId || primary.schoolId,
          orgId: resolvedOrgId || primary.orgId,
          assignedClasses: mergedAssignedClasses.length > 0 ? mergedAssignedClasses : primary.assignedClasses,
          assignedSubjects: mergedAssignedSubjects.length > 0 ? mergedAssignedSubjects : primary.assignedSubjects
        });
      } else {
        // Fallback construct from verified staffUser session
        setStaffProfile({
          id: staffUser.uid,
          uid: staffUser.uid,
          orgId,
          fullName: staffUser.name,
          staffId: staffUser.staffId || staffUser.regNumber || 'Pending Assignment',
          email: staffUser.email,
          phone: staffUser.phone || '',
          departmentId: staffUser.departmentId || '',
          departmentName: staffUser.department || 'General Staff',
          jobPosition: staffUser.jobPosition || 'Staff Member',
          rank: staffUser.rank || 'Junior Staff',
          gradeLevel: staffUser.gradeLevel || 'Level 1',
          employmentDate: staffUser.employmentDate || new Date().toISOString().split('T')[0],
          employmentStatus: 'Active',
          passportPhoto: staffUser.passportPhoto || undefined,
          emergencyContactName: staffUser.emergencyContactName || undefined,
          emergencyContactPhone: staffUser.emergencyContactPhone || undefined,
          address: staffUser.address || undefined,
          bloodGroup: staffUser.bloodGroup || undefined,
          role: staffUser.role,
          createdAt: staffUser.joinedAt
        });
      }
    }, (err) => console.error('Failed to load staff profile:', err));

    // Listen to organization departments
    const deptsQuery = query(collection(db, 'departments'), where('orgId', '==', orgId));
    const unsubscribeDepts = onSnapshot(deptsQuery, (snap) => {
      const list: Department[] = [];
      snap.forEach(docSnap => {
        list.push({ ...docSnap.data() as Department, id: docSnap.id });
      });
      setDepartments(list);
    }, (err) => console.error('Failed to load departments:', err));

    // Listen to training programs
    const trainingsQuery = query(collection(db, 'trainings'), where('orgId', '==', orgId));
    const unsubscribeTrainings = onSnapshot(trainingsQuery, (snap) => {
      const list: TrainingProgram[] = [];
      snap.forEach(docSnap => {
        list.push({ ...docSnap.data() as TrainingProgram, id: docSnap.id });
      });
      setTrainings(list.filter(t => t.isActive !== false));
    }, (err) => console.error('Failed to load trainings:', err));

    // Listen to user training progress
    const progressQuery = query(collection(db, 'training_progress'), where('staffUid', '==', staffUser.uid));
    const unsubscribeProgress = onSnapshot(progressQuery, (snap) => {
      const map: Record<string, StaffTrainingProgress> = {};
      snap.forEach(docSnap => {
        const p = docSnap.data() as StaffTrainingProgress;
        map[p.trainingId] = { ...p, id: docSnap.id };
      });
      setUserTrainingProgress(map);
    }, (err) => console.error('Failed to load training progress:', err));

    // Listen to promotion exams
    const promoExamsQuery = query(collection(db, 'promotion_exams'), where('orgId', '==', orgId));
    const unsubscribePromoExams = onSnapshot(promoExamsQuery, (snap) => {
      const list: PromotionExam[] = [];
      snap.forEach(docSnap => {
        list.push({ ...docSnap.data() as PromotionExam, id: docSnap.id });
      });
      setPromotionExams(list.filter(e => e.isActive !== false));
    }, (err) => console.error('Failed to load promotion exams:', err));

    // Listen to promotion records
    const promoRecordsQuery = query(collection(db, 'promotion_records'), where('staffUid', '==', staffUser.uid));
    const unsubscribePromoRecords = onSnapshot(promoRecordsQuery, (snap) => {
      const list: PromotionRecord[] = [];
      snap.forEach(docSnap => {
        list.push({ ...docSnap.data() as PromotionRecord, id: docSnap.id });
      });
      setPromotionRecords(list);
    }, (err) => console.error('Failed to load promotion records:', err));

    // Listen to exam results
    const resultsQuery = query(collection(db, 'results'), where('studentId', '==', staffUser.uid));
    const unsubscribeResults = onSnapshot(resultsQuery, (snap) => {
      const list: ExamResult[] = [];
      snap.forEach(docSnap => {
        list.push({ ...docSnap.data() as ExamResult, id: docSnap.id });
      });
      setExamResults(list.sort((a,b) => new Date(b.submittedAt).getTime() - new Date(a.submittedAt).getTime()));
    }, (err) => console.error('Failed to load results:', err));

    // Listen to all CBT exams
    const unsubscribeExams = onSnapshot(collection(db, 'exams'), (snap) => {
      const list: Exam[] = [];
      snap.forEach(docSnap => {
        const item = docSnap.data() as Exam;
        if (item.isActive) {
          list.push({ ...item, id: docSnap.id });
        }
      });
      setAllExams(list);
    }, (err) => console.error("Failed to load exams:", err));

    // Listen to schools list
    const unsubscribeSchools = onSnapshot(collection(db, 'schools'), (snap) => {
      const list: any[] = [];
      snap.forEach(docSnap => {
        list.push({ ...docSnap.data(), id: docSnap.id });
      });
      setSchoolsList(list);
    }, (err) => console.error("Failed to load schools:", err));

    // Listen to certificates
    const certsQuery = query(collection(db, 'certificates'), where('studentId', '==', staffUser.uid));
    const unsubscribeCerts = onSnapshot(certsQuery, (snap) => {
      const list: Certificate[] = [];
      snap.forEach(docSnap => {
        list.push({ ...docSnap.data() as Certificate, id: docSnap.id });
      });
      setCertificates(list);
      setLoading(false);
    }, (err) => {
      console.error('Failed to load certificates:', err);
      setLoading(false);
    });

    // Listen to personal staff attendance entries
    const attQuery = query(collection(db, 'attendance'), where('studentId', '==', staffUser.uid));
    const unsubscribeAtt = onSnapshot(attQuery, (snap) => {
      const list: AttendanceRecord[] = [];
      let loggedToday = false;
      snap.forEach((docSnap) => {
        const data = { ...docSnap.data() as AttendanceRecord, id: docSnap.id };
        list.push(data);
        if (data.date === todayStr) {
          loggedToday = true;
        }
      });
      setStaffAttendance(list.sort((a, b) => new Date(b.signInTime).getTime() - new Date(a.signInTime).getTime()));
      setAttendanceLoggedToday(loggedToday);
    }, (err) => console.error("Failed to load staff attendance records:", err));

    return () => {
      unsubscribeStaff();
      unsubscribeDepts();
      unsubscribeTrainings();
      unsubscribeProgress();
      unsubscribePromoExams();
      unsubscribePromoRecords();
      unsubscribeResults();
      unsubscribeCerts();
      unsubscribeExams();
      unsubscribeSchools();
      unsubscribeAtt();
    };
  }, [staffUser, orgId, todayStr]);

  // Mark staff daily attendance punch-in in Firestore
  const punchInStaffAttendance = async () => {
    if (attendanceLoggedToday || isPunchingAttendance) return;
    setAttendanceMsg('');
    setAttendanceIsError(false);
    setIsPunchingAttendance(true);
    try {
      const attId = `att_staff_${staffUser.uid}_${todayStr}`;
      const existingTodaySnap = await getDoc(doc(db, 'attendance', attId));
      if (existingTodaySnap.exists()) {
        setAttendanceLoggedToday(true);
        setAttendanceIsError(false);
        setAttendanceMsg('✓ Staff Online Attendance is already logged for today.');
        setTimeout(() => setAttendanceMsg(''), 7000);
        return;
      }

      const resolvedStaffId = staffProfile?.staffId || staffUser.staffId || staffUser.regNumber || 'Not Assigned';
      const resolvedDept = staffProfile?.departmentName || staffUser.department || 'General Staff';
      const resolvedJob = staffProfile?.jobPosition || staffUser.jobPosition || 'Staff Member';

      const record: AttendanceRecord = {
        id: attId,
        date: todayStr,
        studentId: staffUser.uid,
        studentName: staffProfile?.fullName || staffUser.name || 'Staff Member',
        studentEmail: staffUser.email,
        signInTime: new Date().toISOString(),
        status: 'online',
        userType: 'staff',
        role: 'staff',
        staffId: resolvedStaffId,
        regNumber: resolvedStaffId,
        department: resolvedDept,
        jobPosition: resolvedJob,
        schoolId: staffProfile?.schoolId || staffUser.schoolId || '',
        schoolName: staffProfile?.orgName || staffUser.schoolName || '',
        orgId: staffProfile?.orgId || staffUser.orgId || staffUser.schoolId || 'default_org'
      };

      await setDoc(doc(db, 'attendance', attId), record);
      setAttendanceLoggedToday(true);
      setAttendanceIsError(false);
      setAttendanceMsg('✓ Staff Online Attendance successfully logged for today!');
      setTimeout(() => setAttendanceMsg(''), 7000);
    } catch (err: any) {
      setAttendanceLoggedToday(false);
      setAttendanceIsError(true);
      setAttendanceMsg('Failure writing attendance: ' + (err?.message || String(err)));
    } finally {
      setIsPunchingAttendance(false);
    }
  };

  // Exam timer countdown
  useEffect(() => {
    if (!activeExamSession || timeRemaining <= 0) return;
    const interval = setInterval(() => {
      setTimeRemaining(prev => {
        if (prev <= 1) {
          clearInterval(interval);
          handleFinalizeExamSubmit();
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => clearInterval(interval);
  }, [activeExamSession, timeRemaining]);

  // Helper to mark module complete in a training
  const handleMarkModuleComplete = async (training: TrainingProgram, moduleIndex: number) => {
    const mod = training.modules[moduleIndex];
    if (!mod) return;

    const existingProg = userTrainingProgress[training.id];
    const completedIds = existingProg?.completedModuleIds || [];

    if (!completedIds.includes(mod.id)) {
      const updatedIds = [...completedIds, mod.id];
      const progressPercent = Math.round((updatedIds.length / training.modules.length) * 100);
      const isFinished = progressPercent >= 100;

      const progRef = doc(db, 'training_progress', existingProg?.id || `${staffUser.uid}_${training.id}`);
      const payload: StaffTrainingProgress = {
        id: progRef.id,
        orgId,
        staffUid: staffUser.uid,
        staffName: staffUser.name,
        trainingId: training.id,
        trainingTitle: training.title,
        completedModuleIds: updatedIds,
        progressPercent,
        status: isFinished ? 'Completed' : 'In Progress',
        startedAt: existingProg?.startedAt || new Date().toISOString(),
        completedAt: isFinished ? new Date().toISOString() : undefined
      };

      await setDoc(progRef, payload, { merge: true });

      // Auto generate verified certificate server-side if completed
      if (isFinished) {
        await authFetch('/api/staff/issue-training-certificate', {
          method: 'POST',
          body: JSON.stringify({
            trainingId: training.id,
            courseTitle: training.title
          })
        }, true).catch((err) => {
          console.warn('Training certificate issuance warning:', err);
        });
      }
    }

    if (moduleIndex + 1 < training.modules.length) {
      setActiveModuleIndex(moduleIndex + 1);
    }
  };

  // Launch CBT session for an exam or promotion assessment
  const handleStartExam = async (examId: string, promotionExamId?: string, trainingId?: string) => {
    try {
      setLoading(true);
      const examRef = doc(db, 'exams', examId);
      const examSnap = await getDoc(examRef);
      if (!examSnap.exists()) {
        alert('Examination paper not found or inactive.');
        setLoading(false);
        return;
      }
      const examData = { ...examSnap.data() as Exam, id: examSnap.id };

      // Fetch questions
      const qSnap = await getDocs(collection(db, 'exams', examId, 'questions'));
      const questionsList: Question[] = [];
      qSnap.forEach(d => {
        questionsList.push({ ...d.data() as Question, id: d.id });
      });

      if (questionsList.length === 0) {
        alert('This examination paper currently has no questions attached.');
        setLoading(false);
        return;
      }

      setActiveExamSession({
        exam: examData,
        questions: questionsList,
        promotionExamId,
        trainingId
      });
      setCurrentQuestionIdx(0);
      setUserAnswers({});
      setTimeRemaining((examData.durationMinutes || 30) * 60);
      setLoading(false);
    } catch (err) {
      console.error('Error starting exam session:', err);
      alert('Failed to load examination session.');
      setLoading(false);
    }
  };

  // Submit CBT exam session
  const handleFinalizeExamSubmit = async () => {
    if (!activeExamSession) return;
    setIsSubmitting(true);

    try {
      const { exam, questions, promotionExamId, trainingId } = activeExamSession;

      let score = 0;
      let totalPoints = 0;

      questions.forEach(q => {
        const p = q.points || 1;
        totalPoints += p;
        const ans = userAnswers[q.id];

        if (q.type === 'theory') {
          if (isTheoryAnswerCorrect(ans, q.correctAnswerText)) {
            score += p;
          }
        } else {
          if (ans && ans.toUpperCase() === (q.correctOption || '').toUpperCase()) {
            score += p;
          }
        }
      });

      const percentage = totalPoints > 0 ? Math.round((score / totalPoints) * 100) : 0;
      const passed = percentage >= (exam.passingScore || 50);

      // Save Exam Result
      const resultDoc: Omit<ExamResult, 'id'> = {
        studentId: staffUser.uid,
        studentName: staffUser.name,
        studentEmail: staffUser.email,
        examId: exam.id,
        examTitle: exam.title,
        score,
        maxScore: totalPoints,
        percentage,
        submittedAt: new Date().toISOString(),
        passed,
        responses: userAnswers,
        schoolId: orgId,
        schoolName: staffProfile?.departmentName || staffUser.schoolName || 'Organization'
      };

      const resRef = await addDoc(collection(db, 'results'), resultDoc);
      const createdResult: ExamResult = { ...resultDoc, id: resRef.id };
      setLastExamResult(createdResult);

      // If this was a Promotion Exam
      if (promotionExamId) {
        const promoExam = promotionExams.find(p => p.id === promotionExamId);
        const attemptsCount = promotionRecords.filter(r => r.promotionExamId === promotionExamId).length + 1;

        const promoRec: Omit<PromotionRecord, 'id'> = {
          orgId,
          staffUid: staffUser.uid,
          staffName: staffUser.name,
          staffIdNum: staffProfile?.staffId || 'STF-001',
          departmentName: staffProfile?.departmentName || 'General',
          currentPosition: staffProfile?.jobPosition || 'Staff',
          targetPosition: promoExam?.targetPromotionPosition || 'Senior Staff',
          promotionExamId,
          examTitle: promoExam?.title || exam.title,
          score,
          maxScore: totalPoints,
          percentage,
          passed: percentage >= (promoExam?.passMark || 60),
          attemptNumber: attemptsCount,
          status: 'Pending Approval',
          createdAt: new Date().toISOString()
        };

        await addDoc(collection(db, 'promotion_records'), promoRec);
      }

      // If this was part of a training course
      if (trainingId) {
        const training = trainings.find(t => t.id === trainingId);
        if (training) {
          await handleMarkModuleComplete(training, activeModuleIndex);
        }
      }

      setActiveExamSession(null);
    } catch (err) {
      console.error('Error submitting exam answers:', err);
      alert('Failed to submit examination answers.');
    } finally {
      setIsSubmitting(false);
    }
  };

  // Calculate metrics
  const completedTrainingsCount = Object.values(userTrainingProgress).filter((p: any) => p?.status === 'Completed').length;
  const inProgressTrainingsCount = Object.values(userTrainingProgress).filter((p: any) => p?.status === 'In Progress').length;
  const passedPromotionsCount = promotionRecords.filter(r => r.passed).length;

  return (
    <div className="min-h-screen bg-slate-50 text-slate-800 font-sans flex flex-col antialiased">
      {/* Top Header Navbar */}
      <header className="bg-slate-900 text-white sticky top-0 z-30 border-b border-slate-800 shadow-md">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="bg-amber-500 text-slate-950 p-2 rounded-xl font-bold flex items-center justify-center shadow-xs">
              <Building2 className="h-5 w-5" />
            </div>
            <div>
              <h1 className="text-sm font-black tracking-tight text-white flex items-center gap-2">
                <span>Tonygists Smart Test Hub</span>
                <span className="bg-slate-800 text-amber-400 text-[10px] uppercase tracking-wider px-2 py-0.5 rounded-full font-bold border border-slate-700">
                  Staff Portal
                </span>
              </h1>
              <p className="text-[11px] text-slate-400 font-mono">
                {staffProfile?.departmentName || 'Corporate Department'} &bull; {staffProfile?.jobPosition || 'Staff Member'}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-3">
            <div className="hidden md:flex items-center gap-2 bg-slate-800/80 px-3 py-1.5 rounded-xl border border-slate-700/60 text-xs text-slate-300">
              <ShieldCheck className="h-4 w-4 text-emerald-400" />
              <span>ID: <strong>{staffProfile?.staffId || staffUser.staffId || staffUser.regNumber || 'Not Assigned'}</strong></span>
            </div>

            <button
              onClick={() => setActiveTab('profile')}
              className="flex items-center gap-2 bg-slate-800 hover:bg-slate-700 text-white px-3 py-1.5 rounded-xl text-xs font-semibold border border-slate-700 transition"
            >
              <User className="h-3.5 w-3.5 text-amber-400" />
              <span className="hidden sm:inline">{staffUser.name}</span>
            </button>

            <button
              onClick={onLogout}
              className="bg-red-500/10 hover:bg-red-500/20 text-red-400 p-2 rounded-xl border border-red-500/20 transition cursor-pointer"
              title="Sign Out"
            >
              <LogOut className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Navigation Tabs Bar */}
        <div className="bg-slate-900/90 border-t border-slate-800 px-4 sm:px-6 lg:px-8 overflow-x-auto no-scrollbar">
          <div className="max-w-7xl mx-auto flex gap-1 py-1.5 min-w-max">
            {[
              { id: 'overview', label: 'Dashboard Overview', icon: Layers },
              { id: 'studentRegister', label: 'Class Attendance Register', icon: ClipboardCheck },
              { id: 'attendance', label: 'Staff Attendance (GPS)', icon: UserCheck },
              { id: 'leave', label: 'Leave Requests & Balances', icon: Calendar },
              { id: 'classroom', label: 'Classroom', icon: Video },
              { id: 'training', label: 'My Learning & Training', icon: BookOpen, badge: trainings.length },
              { id: 'promotions', label: 'Promotion Exams', icon: TrendingUp, badge: promotionExams.length },
              { id: 'assessments', label: 'Assessments & Quizzes', icon: FileText },
              { id: 'results', label: 'Results & Transcripts', icon: CheckCircle, badge: examResults.length },
              { id: 'certificates', label: 'Certificates', icon: Award, badge: certificates.length },
              { id: 'profile', label: 'Staff Profile', icon: User },
            ].map((tab) => {
              const Icon = tab.icon;
              const isActive = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  onClick={() => handleSelectTab(tab.id as any)}
                  className={`flex items-center gap-2 px-3.5 py-2 rounded-lg text-xs font-bold transition cursor-pointer ${
                    isActive
                      ? 'bg-amber-500 text-slate-950 shadow-xs'
                      : 'text-slate-300 hover:bg-slate-800 hover:text-white'
                  }`}
                >
                  <Icon className="h-3.5 w-3.5" />
                  <span>{tab.label}</span>
                  {tab.badge !== undefined && tab.badge > 0 && (
                    <span className={`text-[10px] px-1.5 py-0.2 rounded-full font-extrabold ${
                      isActive ? 'bg-slate-950 text-amber-400' : 'bg-slate-800 text-amber-400 border border-slate-700'
                    }`}>
                      {tab.badge}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </div>
      </header>

      {/* Main Body View */}
      <main className="flex-1 max-w-7xl w-full mx-auto p-4 sm:p-6 lg:p-8 space-y-6">
        {/* Personalised Dynamic Greeting, Date, Live Clock & Timezone */}
        <DashboardGreetingCard
          id="staff-dashboard-greeting-card"
          userName={staffProfile?.fullName || staffUser?.name}
          fallbackName="Staff"
        />

        {/* Welcome Banner */}
        <div className="bg-gradient-to-r from-slate-900 via-slate-800 to-indigo-950 text-white rounded-2xl p-6 shadow-md border border-slate-800 flex flex-col md:flex-row items-start md:items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <span className="bg-amber-500/20 text-amber-400 text-[10px] font-black uppercase tracking-wider px-2.5 py-0.5 rounded-md border border-amber-500/30">
                Official Staff Account
              </span>
              <span className="text-slate-400 text-xs font-mono">&bull; Status: <strong className="text-emerald-400">{staffProfile?.employmentStatus || 'Active'}</strong></span>
            </div>
            <h2 className="text-xl font-black text-white tracking-tight">
              Welcome back, {staffUser.name}!
            </h2>
            <p className="text-xs text-slate-300 max-w-2xl leading-relaxed">
              Access your personal training courses, professional promotion examinations, performance track records, and verified credentials.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 w-full md:w-auto">
            {/* Daily Attendance Punch-in Button */}
            <button
              id="btn-banner-mark-attendance"
              onClick={punchInStaffAttendance}
              disabled={attendanceLoggedToday || isPunchingAttendance}
              className={`flex-1 md:flex-initial text-xs px-4 py-2.5 rounded-xl shadow-xs flex items-center justify-center gap-2 transition cursor-pointer ${
                attendanceLoggedToday
                  ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40 font-bold'
                  : 'bg-emerald-600 hover:bg-emerald-500 text-white font-black'
              }`}
            >
              <UserCheck className="h-4 w-4 text-emerald-300" />
              <span>{attendanceLoggedToday ? 'Attendance Logged ✓' : (isPunchingAttendance ? 'Logging...' : 'Mark Staff Attendance')}</span>
            </button>
            <button
              onClick={() => handleSelectTab('training')}
              className="flex-1 md:flex-initial bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-xs px-4 py-2.5 rounded-xl shadow-xs flex items-center justify-center gap-2 transition cursor-pointer"
            >
              <BookOpen className="h-4 w-4" />
              <span>Continue Training</span>
            </button>
            <button
              onClick={() => handleSelectTab('promotions')}
              className="flex-1 md:flex-initial bg-slate-800 hover:bg-slate-700 text-white font-bold text-xs px-4 py-2.5 rounded-xl border border-slate-700 flex items-center justify-center gap-2 transition cursor-pointer"
            >
              <TrendingUp className="h-4 w-4 text-emerald-400" />
              <span>Promotion Exams</span>
            </button>
          </div>
        </div>

        {/* Global Attendance Feedback Alert */}
        {attendanceMsg && (
          <div
            className={`${
              attendanceIsError
                ? 'bg-red-50 border border-red-200 text-red-900'
                : 'bg-emerald-50 border border-emerald-200 text-emerald-900'
            } p-3.5 rounded-xl text-xs font-semibold flex items-center justify-between gap-2 shadow-xs`}
            id={attendanceIsError ? 'msg-staff-attendance-error' : 'msg-staff-attendance-success'}
          >
            <div className="flex items-center gap-2.5">
              {attendanceIsError ? (
                <AlertCircle className="w-4 h-4 text-red-600 shrink-0" />
              ) : (
                <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
              )}
              <span>{attendanceMsg}</span>
            </div>
            <button
              onClick={() => {
                setAttendanceMsg('');
                setAttendanceIsError(false);
              }}
              className={`${
                attendanceIsError ? 'text-red-700 hover:text-red-950' : 'text-emerald-700 hover:text-emerald-950'
              } p-1 rounded-md`}
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {/* TAB 1: OVERVIEW */}
        {activeTab === 'overview' && (
          <div className="space-y-6">
            {/* Quick Metrics Cards */}
            <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
              <div className="bg-white p-5 rounded-2xl border border-slate-200/80 shadow-xs space-y-2 relative group">
                <div className="flex items-center justify-between text-slate-500">
                  <span className="text-xs font-bold uppercase tracking-wider">Assigned Training</span>
                  <div className="flex items-center gap-1.5">
                    <OpenInNewTabLink to="/staff/training" iconOnly size="xs" />
                    <div className="p-2 bg-blue-50 text-blue-600 rounded-xl">
                      <BookOpen className="h-4 w-4" />
                    </div>
                  </div>
                </div>
                <div className="text-2xl font-black text-slate-900">{trainings.length}</div>
                <div className="flex items-center justify-between">
                  <p className="text-[11px] text-slate-500 font-medium">{completedTrainingsCount} completed &bull; {inProgressTrainingsCount} in progress</p>
                  <OpenInNewTabLink to="/staff/training" label="Open" size="xs" />
                </div>
              </div>

              <div className="bg-white p-5 rounded-2xl border border-slate-200/80 shadow-xs space-y-2 relative group">
                <div className="flex items-center justify-between text-slate-500">
                  <span className="text-xs font-bold uppercase tracking-wider">Promotion Exams</span>
                  <div className="flex items-center gap-1.5">
                    <OpenInNewTabLink to="/staff/promotion-exams" iconOnly size="xs" />
                    <div className="p-2 bg-emerald-50 text-emerald-600 rounded-xl">
                      <TrendingUp className="h-4 w-4" />
                    </div>
                  </div>
                </div>
                <div className="text-2xl font-black text-slate-900">{promotionExams.length}</div>
                <div className="flex items-center justify-between">
                  <p className="text-[11px] text-slate-500 font-medium">{passedPromotionsCount} examinations passed</p>
                  <OpenInNewTabLink to="/staff/promotion-exams" label="Open" size="xs" />
                </div>
              </div>

              <div className="bg-white p-5 rounded-2xl border border-slate-200/80 shadow-xs space-y-2 relative group">
                <div className="flex items-center justify-between text-slate-500">
                  <span className="text-xs font-bold uppercase tracking-wider">Assessments Taken</span>
                  <div className="flex items-center gap-1.5">
                    <OpenInNewTabLink to="/staff/assessments" iconOnly size="xs" />
                    <div className="p-2 bg-amber-50 text-amber-600 rounded-xl">
                      <FileText className="h-4 w-4" />
                    </div>
                  </div>
                </div>
                <div className="text-2xl font-black text-slate-900">{examResults.length}</div>
                <div className="flex items-center justify-between">
                  <p className="text-[11px] text-slate-500 font-medium">Recent test score records</p>
                  <OpenInNewTabLink to="/staff/assessments" label="Open" size="xs" />
                </div>
              </div>

              <div className="bg-white p-5 rounded-2xl border border-slate-200/80 shadow-xs space-y-2 relative group">
                <div className="flex items-center justify-between text-slate-500">
                  <span className="text-xs font-bold uppercase tracking-wider">Certificates Earned</span>
                  <div className="flex items-center gap-1.5">
                    <OpenInNewTabLink to="/staff/certificates" iconOnly size="xs" />
                    <div className="p-2 bg-purple-50 text-purple-600 rounded-xl">
                      <Award className="h-4 w-4" />
                    </div>
                  </div>
                </div>
                <div className="text-2xl font-black text-slate-900">{certificates.length}</div>
                <div className="flex items-center justify-between">
                  <p className="text-[11px] text-slate-500 font-medium">Verified credentials</p>
                  <OpenInNewTabLink to="/staff/certificates" label="Open" size="xs" />
                </div>
              </div>
            </div>

            {/* Active Training & Promotion Sections */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              {/* Assigned Training Programs Card */}
              <div className="bg-white p-6 rounded-2xl border border-slate-200/80 shadow-xs space-y-4">
                <div className="flex items-center justify-between border-b pb-3 border-slate-100">
                  <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                    <BookOpen className="h-4 w-4 text-blue-600" />
                    <span>Active Training Courses</span>
                  </h3>
                  <button
                    onClick={() => setActiveTab('training')}
                    className="text-xs font-bold text-blue-600 hover:text-blue-800 flex items-center gap-1"
                  >
                    <span>View All</span>
                    <ChevronRight className="h-3.5 w-3.5" />
                  </button>
                </div>

                {trainings.length === 0 ? (
                  <div className="text-center py-8 text-slate-400 space-y-2">
                    <BookOpen className="h-8 w-8 mx-auto text-slate-300" />
                    <p className="text-xs">No active training courses assigned at this moment.</p>
                  </div>
                ) : (
                  <div className="space-y-3">
                    {trainings.slice(0, 3).map((t) => {
                      const prog = userTrainingProgress[t.id];
                      const pct = prog?.progressPercent || 0;
                      return (
                        <div
                          key={t.id}
                          className="p-4 rounded-xl border border-slate-200/80 hover:border-slate-300 transition space-y-3 bg-slate-50/50"
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div>
                              <span className="text-[10px] font-black uppercase tracking-wider px-2 py-0.5 rounded bg-blue-100 text-blue-700">
                                {t.category || 'Professional Development'}
                              </span>
                              <h4 className="text-xs font-bold text-slate-900 mt-1">{t.title}</h4>
                              <p className="text-[11px] text-slate-500 line-clamp-1">{t.description}</p>
                            </div>
                            <button
                              onClick={() => {
                                setSelectedTraining(t);
                                setActiveModuleIndex(0);
                                setActiveTab('training');
                              }}
                              className="bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold px-3 py-1.5 rounded-lg shrink-0 transition"
                            >
                              {pct > 0 ? 'Continue' : 'Start'}
                            </button>
                          </div>

                          <div className="space-y-1">
                            <div className="flex items-center justify-between text-[11px] text-slate-500 font-mono">
                              <span>Progress: {prog?.completedModuleIds?.length || 0} / {t.modules.length} modules</span>
                              <span className="font-bold text-slate-900">{pct}%</span>
                            </div>
                            <div className="w-full bg-slate-200 h-1.5 rounded-full overflow-hidden">
                              <div
                                className="bg-blue-600 h-full transition-all duration-300"
                                style={{ width: `${pct}%` }}
                              />
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Promotion Examinations Card */}
              <div className="bg-white p-6 rounded-2xl border border-slate-200/80 shadow-xs space-y-4">
                <div className="flex items-center justify-between border-b pb-3 border-slate-100">
                  <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                    <TrendingUp className="h-4 w-4 text-emerald-600" />
                    <span>Eligible Promotion Exams</span>
                  </h3>
                  <button
                    onClick={() => setActiveTab('promotions')}
                    className="text-xs font-bold text-emerald-600 hover:text-emerald-800 flex items-center gap-1"
                  >
                    <span>View All</span>
                    <ChevronRight className="h-3.5 w-3.5" />
                  </button>
                </div>

                {promotionExams.length === 0 ? (
                  <div className="text-center py-8 text-slate-400 space-y-2">
                    <TrendingUp className="h-8 w-8 mx-auto text-slate-300" />
                    <p className="text-xs">No active promotion examinations currently scheduled.</p>
                  </div>
                ) : (
                  <div className="space-y-3">
                    {promotionExams.slice(0, 3).map((pe) => {
                      const userRecords = promotionRecords.filter(r => r.promotionExamId === pe.id);
                      const bestRecord = userRecords.sort((a,b) => b.percentage - a.percentage)[0];
                      const attemptsUsed = userRecords.length;

                      return (
                        <div
                          key={pe.id}
                          className="p-4 rounded-xl border border-slate-200/80 hover:border-slate-300 transition space-y-3 bg-slate-50/50"
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div>
                              <div className="flex items-center gap-1.5">
                                <span className="text-[10px] font-black uppercase tracking-wider px-2 py-0.5 rounded bg-emerald-100 text-emerald-800">
                                  Target: {pe.targetPromotionPosition}
                                </span>
                                {bestRecord && (
                                  <span className={`text-[10px] font-bold px-2 py-0.5 rounded ${
                                    bestRecord.passed ? 'bg-emerald-500 text-white' : 'bg-red-500 text-white'
                                  }`}>
                                    {bestRecord.passed ? 'PASSED' : 'FAILED'}
                                  </span>
                                )}
                              </div>
                              <h4 className="text-xs font-bold text-slate-900 mt-1">{pe.title}</h4>
                              <p className="text-[11px] text-slate-500 line-clamp-1">{pe.description}</p>
                            </div>

                            {pe.examId && (
                              <button
                                onClick={() => handleStartExam(pe.examId!, pe.id)}
                                disabled={attemptsUsed >= pe.maxAttempts}
                                className={`text-xs font-bold px-3 py-1.5 rounded-lg shrink-0 transition ${
                                  attemptsUsed >= pe.maxAttempts
                                    ? 'bg-slate-200 text-slate-400 cursor-not-allowed'
                                    : 'bg-emerald-600 hover:bg-emerald-700 text-white shadow-xs cursor-pointer'
                                }`}
                              >
                                {attemptsUsed >= pe.maxAttempts ? 'Max Attempts Reached' : 'Take Exam'}
                              </button>
                            )}
                          </div>

                          <div className="flex items-center justify-between text-[11px] text-slate-500 font-mono pt-1 border-t border-slate-200/50">
                            <span>Pass Mark: <strong>{pe.passMark}%</strong></span>
                            <span>Attempts: <strong>{attemptsUsed} / {pe.maxAttempts}</strong></span>
                            <span>Duration: <strong>{pe.durationMinutes} mins</strong></span>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>

            {/* Recent Examination Results Table */}
            <div className="bg-white p-6 rounded-2xl border border-slate-200/80 shadow-xs space-y-4">
              <div className="flex items-center justify-between border-b pb-3 border-slate-100">
                <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                  <CheckCircle className="h-4 w-4 text-amber-500" />
                  <span>Recent Assessment Scores</span>
                </h3>
                <button
                  onClick={() => setActiveTab('results')}
                  className="text-xs font-bold text-amber-600 hover:text-amber-800 flex items-center gap-1"
                >
                  <span>Full History</span>
                  <ChevronRight className="h-3.5 w-3.5" />
                </button>
              </div>

              {examResults.length === 0 ? (
                <div className="text-center py-6 text-slate-400">
                  <p className="text-xs">No examination results recorded yet.</p>
                </div>
              ) : (
                <div className="overflow-x-auto rounded-xl border border-slate-200">
                  <table className="w-full text-left text-xs border-collapse">
                    <thead>
                      <tr className="bg-slate-50 text-slate-500 font-bold border-b border-slate-200">
                        <th className="p-3">Exam Title</th>
                        <th className="p-3">Date Submitted</th>
                        <th className="p-3">Score</th>
                        <th className="p-3">Percentage</th>
                        <th className="p-3">Outcome</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 font-sans">
                      {examResults.slice(0, 5).map((r) => (
                        <tr key={r.id} className="hover:bg-slate-50/60">
                          <td className="p-3 font-semibold text-slate-900">{r.examTitle}</td>
                          <td className="p-3 text-slate-500 font-mono">{new Date(r.submittedAt).toLocaleString()}</td>
                          <td className="p-3 font-mono font-bold text-slate-800">{r.score} / {r.maxScore}</td>
                          <td className="p-3 font-mono font-bold text-slate-900">{r.percentage}%</td>
                          <td className="p-3">
                            <span className={`inline-flex items-center gap-1 text-[10px] font-black uppercase px-2 py-0.5 rounded-full ${
                              r.passed ? 'bg-emerald-100 text-emerald-800' : 'bg-red-100 text-red-800'
                            }`}>
                              {r.passed ? <Check className="h-3 w-3" /> : <XCircle className="h-3 w-3" />}
                              <span>{r.passed ? 'PASSED' : 'FAILED'}</span>
                            </span>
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

        {/* TAB: DIGITAL STUDENT CLASS ATTENDANCE REGISTER */}
        {activeTab === 'studentRegister' && (
          <StudentAttendanceRegisterModule
            mode="teacher"
            currentUser={{
              name: staffProfile?.fullName || staffUser.name,
              email: staffUser.email,
              role: staffUser.role
            }}
          />
        )}

        {/* TAB: STAFF ATTENDANCE & LOCATION VERIFICATION */}
        {activeTab === 'attendance' && (
          <StaffAttendanceModule
            staffUser={staffUser}
            currentUser={staffUser}
            staffProfile={staffProfile}
          />
        )}

        {/* TAB: STAFF LEAVE MANAGEMENT & BALANCES */}
        {activeTab === 'leave' && (
          <StaffLeaveModule
            staffUser={staffUser}
            currentUser={staffUser}
            staffProfile={staffProfile}
          />
        )}

        {/* TAB 2: MY LEARNING & TRAINING */}
        {activeTab === 'training' && (
          <div className="space-y-6">
            <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 bg-white p-5 rounded-2xl border border-slate-200/80 shadow-xs">
              <div>
                <h2 className="text-base font-black text-slate-900">Assigned Professional Training Programs</h2>
                <p className="text-xs text-slate-500">Complete modules and post-training assessments to acquire certified competencies.</p>
              </div>

              <div className="relative w-full sm:w-64">
                <Search className="h-3.5 w-3.5 absolute left-3 top-3 text-slate-400" />
                <input
                  type="text"
                  placeholder="Search training..."
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  className="w-full pl-9 pr-3 py-2 text-xs border border-slate-200 rounded-xl outline-none focus:border-slate-400 bg-slate-50/50"
                />
              </div>
            </div>

            {/* Course List & Active Course Interactive Viewer */}
            {selectedTraining ? (
              <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden space-y-0">
                {/* Module Viewer Header */}
                <div className="p-6 bg-slate-900 text-white flex flex-col md:flex-row md:items-center justify-between gap-4">
                  <div className="space-y-1">
                    <span className="text-[10px] font-black uppercase tracking-wider text-amber-400 bg-amber-400/10 px-2 py-0.5 rounded border border-amber-400/20">
                      {selectedTraining.category || 'Training Program'}
                    </span>
                    <h3 className="text-lg font-black text-white">{selectedTraining.title}</h3>
                    <p className="text-xs text-slate-300">{selectedTraining.description}</p>
                  </div>

                  <button
                    onClick={() => setSelectedTraining(null)}
                    className="bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs font-bold px-3 py-2 rounded-xl border border-slate-700 transition self-start md:self-auto cursor-pointer"
                  >
                    Close Course Viewer
                  </button>
                </div>

                <div className="grid grid-cols-1 lg:grid-cols-3 divide-y lg:divide-y-0 lg:divide-x divide-slate-200 min-h-[450px]">
                  {/* Left Column: Modules Navigation */}
                  <div className="p-4 bg-slate-50/60 space-y-3">
                    <h4 className="text-xs font-extrabold text-slate-500 uppercase tracking-wider">
                      Course Modules ({selectedTraining.modules.length})
                    </h4>

                    <div className="space-y-2">
                      {selectedTraining.modules.map((m, idx) => {
                        const prog = userTrainingProgress[selectedTraining.id];
                        const isCompleted = prog?.completedModuleIds?.includes(m.id);
                        const isCurrent = activeModuleIndex === idx;

                        return (
                          <button
                            key={m.id || idx}
                            onClick={() => setActiveModuleIndex(idx)}
                            className={`w-full text-left p-3 rounded-xl border transition flex items-center justify-between gap-3 cursor-pointer ${
                              isCurrent
                                ? 'bg-slate-900 text-white border-slate-900 shadow-xs'
                                : 'bg-white text-slate-800 border-slate-200 hover:border-slate-300'
                            }`}
                          >
                            <div className="flex items-center gap-3">
                              <span className={`w-6 h-6 rounded-full flex items-center justify-center text-xs font-bold shrink-0 ${
                                isCompleted
                                  ? 'bg-emerald-500 text-white'
                                  : isCurrent
                                  ? 'bg-amber-500 text-slate-950'
                                  : 'bg-slate-100 text-slate-500'
                              }`}>
                                {isCompleted ? <Check className="h-3.5 w-3.5" /> : idx + 1}
                              </span>
                              <div>
                                <h5 className="text-xs font-bold leading-snug">{m.title}</h5>
                                <span className="text-[10px] opacity-75 uppercase font-mono">{m.contentType} lesson</span>
                              </div>
                            </div>

                            <ChevronRight className={`h-4 w-4 shrink-0 ${isCurrent ? 'text-amber-400' : 'text-slate-400'}`} />
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* Right Column: Module Content Viewer */}
                  <div className="p-6 lg:col-span-2 space-y-6 flex flex-col justify-between">
                    {(() => {
                      const currentMod = selectedTraining.modules[activeModuleIndex];
                      if (!currentMod) return null;

                      const prog = userTrainingProgress[selectedTraining.id];
                      const isModDone = prog?.completedModuleIds?.includes(currentMod.id);

                      return (
                        <>
                          <div className="space-y-4">
                            <div className="flex items-center justify-between border-b pb-3 border-slate-100">
                              <div>
                                <span className="text-[10px] font-black uppercase text-slate-400 tracking-wider">
                                  Module {activeModuleIndex + 1} of {selectedTraining.modules.length}
                                </span>
                                <h3 className="text-base font-black text-slate-900">{currentMod.title}</h3>
                              </div>

                              {isModDone && (
                                <span className="bg-emerald-100 text-emerald-800 text-[10px] font-black px-2.5 py-1 rounded-full flex items-center gap-1">
                                  <Check className="h-3 w-3" />
                                  <span>Completed</span>
                                </span>
                              )}
                            </div>

                            {currentMod.description && (
                              <p className="text-xs text-slate-600 leading-relaxed bg-slate-50 p-3 rounded-xl border border-slate-200/60">
                                {currentMod.description}
                              </p>
                            )}

                            {/* Lesson Content Renderers */}
                            <div className="space-y-4">
                              {currentMod.contentType === 'video' && currentMod.contentUrl && (
                                <div className="aspect-video bg-slate-900 rounded-xl overflow-hidden border border-slate-800 flex items-center justify-center">
                                  {currentMod.contentUrl.includes('youtube.com') || currentMod.contentUrl.includes('youtu.be') ? (
                                    <iframe
                                      src={currentMod.contentUrl.replace('watch?v=', 'embed/')}
                                      className="w-full h-full border-0"
                                      allowFullScreen
                                      title={currentMod.title}
                                    />
                                  ) : (
                                    <video src={currentMod.contentUrl} controls className="w-full h-full object-cover" />
                                  )}
                                </div>
                              )}

                              {currentMod.contentType === 'pdf' && currentMod.contentUrl && (
                                <div className="p-4 bg-slate-50 rounded-xl border border-slate-200 flex items-center justify-between">
                                  <div className="flex items-center gap-3">
                                    <FileText className="h-8 w-8 text-red-500" />
                                    <div>
                                      <h5 className="text-xs font-bold text-slate-900">PDF Training Document</h5>
                                      <p className="text-[11px] text-slate-500">Download or open course learning reference material.</p>
                                    </div>
                                  </div>
                                  <a
                                    href={currentMod.contentUrl}
                                    target="_blank"
                                    rel="noreferrer"
                                    className="bg-slate-900 text-white text-xs font-bold px-3 py-2 rounded-lg flex items-center gap-1.5 hover:bg-slate-800"
                                  >
                                    <ExternalLink className="h-3.5 w-3.5" />
                                    <span>Open Document</span>
                                  </a>
                                </div>
                              )}

                              {currentMod.contentText && (
                                <div className="p-4 bg-slate-50 rounded-xl border border-slate-200 space-y-2 text-xs text-slate-700 leading-relaxed whitespace-pre-wrap font-sans">
                                  {currentMod.contentText}
                                </div>
                              )}

                              {currentMod.contentType === 'link' && currentMod.contentUrl && (
                                <div className="p-4 bg-blue-50/60 rounded-xl border border-blue-200 flex items-center justify-between">
                                  <div className="flex items-center gap-3">
                                    <ExternalLink className="h-6 w-6 text-blue-600" />
                                    <div>
                                      <h5 className="text-xs font-bold text-blue-900">External Learning Resource</h5>
                                      <p className="text-[11px] text-blue-700">Access verified external training materials & portal.</p>
                                    </div>
                                  </div>
                                  <a
                                    href={currentMod.contentUrl}
                                    target="_blank"
                                    rel="noreferrer"
                                    className="bg-blue-600 text-white text-xs font-bold px-3.5 py-2 rounded-lg hover:bg-blue-700"
                                  >
                                    Launch Resource
                                  </a>
                                </div>
                              )}

                              {/* Module Course Document Attachments (PDF, Word, Images, PPT, etc.) */}
                              {currentMod.attachments && currentMod.attachments.length > 0 && (
                                <div className="p-4 bg-slate-50 rounded-2xl border border-slate-200/80 space-y-3">
                                  <div className="flex items-center gap-2">
                                    <FileText className="h-4 w-4 text-amber-500" />
                                    <h5 className="text-xs font-black text-slate-900 uppercase tracking-wider">
                                      Downloadable Learning Documents & Attachments ({currentMod.attachments.length})
                                    </h5>
                                  </div>

                                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                                    {currentMod.attachments.map((att, aIdx) => (
                                      <div key={att.id || aIdx} className="bg-white p-3 rounded-xl border border-slate-200 flex items-center justify-between gap-3 shadow-2xs">
                                        <div className="flex items-center gap-2.5 overflow-hidden">
                                          <div className="w-8 h-8 rounded-lg bg-red-50 text-red-600 font-extrabold flex items-center justify-center text-[10px] shrink-0 border border-red-100 uppercase">
                                            {att.fileType || 'DOC'}
                                          </div>
                                          <div className="truncate">
                                            <h6 className="text-xs font-bold text-slate-900 truncate">{att.fileName}</h6>
                                            <span className="text-[10px] text-slate-400 font-mono">{att.fileSize || 'Attachment'}</span>
                                          </div>
                                        </div>

                                        <a
                                          href={att.fileUrl}
                                          download={att.fileName}
                                          target="_blank"
                                          rel="noreferrer"
                                          className="bg-slate-900 hover:bg-slate-800 text-amber-400 font-bold text-[11px] px-3 py-1.5 rounded-lg flex items-center gap-1 shrink-0 cursor-pointer"
                                        >
                                          <Download className="h-3.5 w-3.5" />
                                          <span>Download</span>
                                        </a>
                                      </div>
                                    ))}
                                  </div>
                                </div>
                              )}

                              {/* Quiz Trigger if Attached */}
                              {currentMod.assessmentExamId && (
                                <div className="p-4 bg-amber-50 rounded-xl border border-amber-200 space-y-2">
                                  <div className="flex items-center justify-between">
                                    <div>
                                      <h5 className="text-xs font-extrabold text-amber-900 uppercase tracking-wider">Module Quiz Assessment</h5>
                                      <p className="text-[11px] text-amber-700">Test your comprehension for this module before proceeding.</p>
                                    </div>
                                    <button
                                      onClick={() => handleStartExam(currentMod.assessmentExamId!, undefined, selectedTraining.id)}
                                      className="bg-amber-500 hover:bg-amber-600 text-slate-950 text-xs font-bold px-4 py-2 rounded-lg transition shadow-xs cursor-pointer"
                                    >
                                      Take Module Quiz
                                    </button>
                                  </div>
                                </div>
                              )}
                            </div>
                          </div>

                          {/* Footer Navigation Buttons */}
                          <div className="pt-4 border-t border-slate-100 flex items-center justify-between">
                            <button
                              disabled={activeModuleIndex === 0}
                              onClick={() => setActiveModuleIndex(prev => prev - 1)}
                              className="px-4 py-2 border border-slate-200 rounded-xl text-xs font-bold text-slate-600 disabled:opacity-40"
                            >
                              Previous Module
                            </button>

                            <button
                              onClick={() => handleMarkModuleComplete(selectedTraining, activeModuleIndex)}
                              className="bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold px-5 py-2 rounded-xl transition shadow-xs flex items-center gap-1.5 cursor-pointer"
                            >
                              <Check className="h-4 w-4" />
                              <span>{activeModuleIndex + 1 === selectedTraining.modules.length ? 'Complete Course' : 'Mark as Done & Next'}</span>
                            </button>
                          </div>
                        </>
                      );
                    })()}
                  </div>
                </div>
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
                {trainings
                  .filter(t => !searchQuery || t.title.toLowerCase().includes(searchQuery.toLowerCase()))
                  .map((t) => {
                    const prog = userTrainingProgress[t.id];
                    const pct = prog?.progressPercent || 0;
                    const isDone = prog?.status === 'Completed';

                    return (
                      <div
                        key={t.id}
                        className="bg-white rounded-2xl border border-slate-200/80 hover:border-slate-300 shadow-xs transition overflow-hidden flex flex-col justify-between"
                      >
                        <div className="p-5 space-y-3">
                          <div className="flex items-center justify-between">
                            <span className="text-[10px] font-black uppercase tracking-wider px-2.5 py-0.5 rounded bg-blue-100 text-blue-800">
                              {t.category || 'Professional Development'}
                            </span>
                            {isDone && (
                              <span className="text-[10px] font-black bg-emerald-100 text-emerald-800 px-2 py-0.5 rounded-full flex items-center gap-1">
                                <Check className="h-3 w-3" />
                                <span>Completed</span>
                              </span>
                            )}
                          </div>

                          <h3 className="text-sm font-black text-slate-900 leading-snug">{t.title}</h3>
                          <p className="text-xs text-slate-500 line-clamp-2">{t.description}</p>

                          <div className="space-y-1 pt-2">
                            <div className="flex items-center justify-between text-[11px] text-slate-500 font-mono">
                              <span>Modules: {t.modules?.length || 0}</span>
                              <span className="font-bold text-slate-900">{pct}%</span>
                            </div>
                            <div className="w-full bg-slate-100 h-2 rounded-full overflow-hidden">
                              <div
                                className={`h-full transition-all duration-300 ${isDone ? 'bg-emerald-500' : 'bg-blue-600'}`}
                                style={{ width: `${pct}%` }}
                              />
                            </div>
                          </div>
                        </div>

                        <div className="p-4 bg-slate-50/80 border-t border-slate-100 flex items-center justify-between">
                          <span className="text-[11px] text-slate-500 font-medium">Requirements: {t.completionRequirements || 'All modules'}</span>
                          <button
                            onClick={() => {
                              setSelectedTraining(t);
                              setActiveModuleIndex(0);
                            }}
                            className="bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold px-3.5 py-2 rounded-xl transition cursor-pointer"
                          >
                            {pct > 0 ? 'Resume Course' : 'Start Course'}
                          </button>
                        </div>
                      </div>
                    );
                  })}
              </div>
            )}
          </div>
        )}

        {/* TAB 3: PROMOTION EXAMINATIONS */}
        {activeTab === 'promotions' && (
          <div className="space-y-6">
            <div className="bg-white p-5 rounded-2xl border border-slate-200/80 shadow-xs space-y-1">
              <h2 className="text-base font-black text-slate-900 flex items-center gap-2">
                <TrendingUp className="h-5 w-5 text-emerald-600" />
                <span>Staff Promotion Examination Board</span>
              </h2>
              <p className="text-xs text-slate-500">
                Eligible employees must pass designated promotion examinations to qualify for rank, grade level, and position advancement.
              </p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
              {promotionExams.map((pe) => {
                const userRecords = promotionRecords.filter(r => r.promotionExamId === pe.id);
                const bestRecord = userRecords.sort((a,b) => b.percentage - a.percentage)[0];
                const attemptsUsed = userRecords.length;

                return (
                  <div
                    key={pe.id}
                    className="bg-white p-5 rounded-2xl border border-slate-200/80 hover:border-slate-300 shadow-xs space-y-4 flex flex-col justify-between"
                  >
                    <div className="space-y-3">
                      <div className="flex items-center justify-between">
                        <span className="text-[10px] font-black uppercase tracking-wider px-2 py-0.5 rounded bg-emerald-100 text-emerald-800">
                          Target: {pe.targetPromotionPosition}
                        </span>
                        {bestRecord && (
                          <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
                            bestRecord.passed ? 'bg-emerald-500 text-white' : 'bg-red-500 text-white'
                          }`}>
                            {bestRecord.passed ? 'PASSED' : 'FAILED'}
                          </span>
                        )}
                      </div>

                      <h3 className="text-sm font-black text-slate-900 leading-tight">{pe.title}</h3>
                      <p className="text-xs text-slate-500 leading-relaxed">{pe.description}</p>

                      <div className="p-3 bg-slate-50 rounded-xl space-y-1.5 text-xs text-slate-600 font-sans">
                        <div className="flex justify-between">
                          <span className="text-slate-400">Department:</span>
                          <span className="font-bold text-slate-800">{pe.departmentName || 'All Departments'}</span>
                        </div>
                        <div className="flex justify-between">
                          <span className="text-slate-400">Eligible Rank/Position:</span>
                          <span className="font-bold text-slate-800">{pe.eligibleRank || pe.eligiblePosition || 'All Eligible'}</span>
                        </div>
                        <div className="flex justify-between">
                          <span className="text-slate-400">Pass Threshold:</span>
                          <span className="font-bold text-emerald-600">{pe.passMark}%</span>
                        </div>
                        <div className="flex justify-between">
                          <span className="text-slate-400">Exam Duration:</span>
                          <span className="font-bold text-slate-800">{pe.durationMinutes} Minutes</span>
                        </div>
                      </div>
                    </div>

                    <div className="pt-2 border-t border-slate-100 flex items-center justify-between">
                      <span className="text-[11px] text-slate-500 font-mono">Attempts: {attemptsUsed} / {pe.maxAttempts}</span>

                      {pe.examId ? (
                        <button
                          onClick={() => handleStartExam(pe.examId!, pe.id)}
                          disabled={attemptsUsed >= pe.maxAttempts}
                          className={`text-xs font-bold px-4 py-2 rounded-xl transition ${
                            attemptsUsed >= pe.maxAttempts
                              ? 'bg-slate-200 text-slate-400 cursor-not-allowed'
                              : 'bg-emerald-600 hover:bg-emerald-700 text-white shadow-xs cursor-pointer'
                          }`}
                        >
                          {attemptsUsed >= pe.maxAttempts ? 'Completed' : 'Launch Exam'}
                        </button>
                      ) : (
                        <span className="text-xs text-slate-400 italic">No Paper Attached</span>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* TAB 4: ASSESSMENTS & QUIZZES */}
        {activeTab === 'assessments' && (
          <div className="space-y-6">
            <div className="bg-white p-5 rounded-2xl border border-slate-200/80 shadow-xs space-y-1">
              <h2 className="text-base font-black text-slate-900">Training & Skills Assessments</h2>
              <p className="text-xs text-slate-500">Take evaluation quizzes, module pre-tests, and skill verification examinations.</p>
            </div>

            {/* General CBT Examinations Section */}
            <div className="bg-white p-6 rounded-2xl border border-slate-200/80 shadow-xs space-y-4">
              <h3 className="text-sm font-bold text-slate-900 border-b pb-2 flex items-center justify-between">
                <span>Assigned CBT Examinations</span>
                <span className="text-xs font-normal text-slate-500 font-mono">{eligibleStaffExams.length} Available</span>
              </h3>

              {eligibleStaffExams.length === 0 ? (
                <div className="py-6 text-center text-slate-400 text-xs">
                  No active general CBT examinations currently assigned.
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {eligibleStaffExams.map((exam) => (
                    <div key={exam.id} className="p-4 rounded-xl border border-slate-200/80 bg-slate-50/50 flex flex-col justify-between gap-3">
                      <div>
                        <div className="flex items-center gap-1.5">
                          <span className="text-[10px] font-black uppercase tracking-wider text-emerald-800 bg-emerald-100 px-2 py-0.5 rounded">
                            {exam.targetAudience?.type === 'schools' ? 'School Assigned' : exam.targetAudience?.type === 'staff' ? 'Staff Restricted' : 'General Assessment'}
                          </span>
                          <span className="text-[10px] text-slate-500 font-mono ml-auto">{exam.durationMinutes} Mins</span>
                        </div>
                        <h4 className="text-xs font-bold text-slate-900 mt-1.5">{exam.title}</h4>
                        {exam.description && <p className="text-[11px] text-slate-500 line-clamp-2 mt-0.5">{exam.description}</p>}
                      </div>

                      <div className="flex items-center justify-between pt-2 border-t border-slate-200/50">
                        <span className="text-[10px] text-slate-500">Pass Mark: <strong className="text-slate-800">{exam.passingScore}%</strong></span>
                        <button
                          onClick={() => handleStartExam(exam.id)}
                          className="bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold px-3.5 py-1.5 rounded-lg transition cursor-pointer shadow-xs"
                        >
                          Start Exam
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Module Assessment Quizzes Section */}
            <div className="bg-white p-6 rounded-2xl border border-slate-200/80 shadow-xs space-y-4">
              <h3 className="text-sm font-bold text-slate-900 border-b pb-2">Course Module Quizzes</h3>
              <p className="text-xs text-slate-500">Select any assigned assessment from your training courses or department tests to begin.</p>

              {trainings.length === 0 ? (
                <div className="py-6 text-center text-slate-400 text-xs">
                  No active course module quizzes scheduled at this time.
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {trainings.flatMap(t => t.modules).filter(m => m.assessmentExamId).map((mod) => (
                    <div key={mod.id} className="p-4 rounded-xl border border-slate-200/80 bg-slate-50/50 flex items-center justify-between gap-3">
                      <div>
                        <span className="text-[10px] font-black uppercase tracking-wider text-amber-600 bg-amber-100 px-2 py-0.5 rounded">
                          Module Assessment
                        </span>
                        <h4 className="text-xs font-bold text-slate-900 mt-1">{mod.title}</h4>
                        <p className="text-[11px] text-slate-500">Comprehension quiz</p>
                      </div>

                      <button
                        onClick={() => handleStartExam(mod.assessmentExamId!)}
                        className="bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold px-3.5 py-2 rounded-xl transition cursor-pointer"
                      >
                        Start Quiz
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}

        {/* TAB 5: RESULTS & TRANSCRIPTS */}
        {activeTab === 'results' && (
          <div className="space-y-6">
            <div className="bg-white p-5 rounded-2xl border border-slate-200/80 shadow-xs space-y-1">
              <h2 className="text-base font-black text-slate-900">Personal Performance Record & Transcripts</h2>
              <p className="text-xs text-slate-500">Detailed transcript of all completed assessments, promotion exams, and training tests.</p>
            </div>

            <div className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden">
              <div className="p-4 bg-slate-50 border-b border-slate-200 font-bold text-xs text-slate-700">
                Examination & Assessment Submissions ({examResults.length})
              </div>

              {examResults.length === 0 ? (
                <div className="py-12 text-center text-slate-400 text-xs">
                  No examination results recorded yet.
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs border-collapse">
                    <thead>
                      <tr className="bg-slate-100/70 text-slate-600 font-bold border-b border-slate-200">
                        <th className="p-3">Paper Title</th>
                        <th className="p-3">Department / Context</th>
                        <th className="p-3">Submitted At</th>
                        <th className="p-3">Score</th>
                        <th className="p-3">Percentage</th>
                        <th className="p-3">Outcome</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 font-sans">
                      {examResults.map((r) => (
                        <tr key={r.id} className="hover:bg-slate-50/80">
                          <td className="p-3 font-bold text-slate-900">{r.examTitle}</td>
                          <td className="p-3 text-slate-500">{r.schoolName || staffProfile?.departmentName || 'Corporate'}</td>
                          <td className="p-3 font-mono text-slate-500">{new Date(r.submittedAt).toLocaleString()}</td>
                          <td className="p-3 font-mono font-bold text-slate-800">{r.score} / {r.maxScore}</td>
                          <td className="p-3 font-mono font-bold text-slate-900">{r.percentage}%</td>
                          <td className="p-3">
                            <span className={`inline-flex items-center gap-1 text-[10px] font-black uppercase px-2.5 py-0.5 rounded-full ${
                              r.passed ? 'bg-emerald-100 text-emerald-800' : 'bg-red-100 text-red-800'
                            }`}>
                              {r.passed ? 'PASSED' : 'FAILED'}
                            </span>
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

        {/* TAB 6: CERTIFICATES */}
        {activeTab === 'certificates' && (
          <div className="space-y-6">
            <div className="bg-white p-5 rounded-2xl border border-slate-200/80 shadow-xs space-y-1">
              <h2 className="text-base font-black text-slate-900 flex items-center gap-2">
                <Award className="h-5 w-5 text-purple-600" />
                <span>Verified Credentials & Certificates</span>
              </h2>
              <p className="text-xs text-slate-500">Official digital certificates issued upon course completion and passed promotion board tests.</p>
            </div>

            {certificates.length === 0 ? (
              <div className="bg-white p-12 rounded-2xl border border-slate-200 text-center space-y-3">
                <Award className="h-10 w-10 text-slate-300 mx-auto" />
                <h3 className="text-sm font-bold text-slate-800">No Certificates Earned Yet</h3>
                <p className="text-xs text-slate-500 max-w-sm mx-auto">
                  Complete assigned professional training programs or pass promotion examinations to automatically earn verified digital certificates.
                </p>
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                {certificates.map((cert) => (
                  <div
                    key={cert.id}
                    className="bg-gradient-to-br from-slate-900 via-slate-800 to-indigo-950 text-white p-6 rounded-2xl border border-slate-800 shadow-md space-y-4 flex flex-col justify-between"
                  >
                    <div className="space-y-3">
                      <div className="flex items-center justify-between">
                        <span className="text-[10px] font-mono tracking-widest text-amber-400 bg-amber-400/10 px-2.5 py-1 rounded border border-amber-400/20">
                          {cert.certificateNumber}
                        </span>
                        <Award className="h-6 w-6 text-amber-400" />
                      </div>

                      <h3 className="text-base font-black text-white">{cert.courseTitle}</h3>
                      <p className="text-xs text-slate-300">Awarded to <strong>{cert.studentName}</strong></p>

                      <div className="p-3 bg-slate-800/80 rounded-xl border border-slate-700/60 text-xs text-slate-300 space-y-1 font-mono">
                        <div className="flex justify-between">
                          <span>Grade:</span>
                          <span className="font-bold text-amber-400">{cert.grade || 'Certified'}</span>
                        </div>
                        <div className="flex justify-between">
                          <span>Issue Date:</span>
                          <span>{new Date(cert.issueDate).toLocaleDateString()}</span>
                        </div>
                      </div>
                    </div>

                    <a
                      href={`/?verifyCert=${cert.certificateNumber}`}
                      target="_blank"
                      rel="noreferrer"
                      className="w-full bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-bold py-2.5 rounded-xl flex items-center justify-center gap-2 transition cursor-pointer"
                    >
                      <ExternalLink className="h-4 w-4" />
                      <span>Verify & View Certificate</span>
                    </a>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* TAB 7: STAFF PROFILE & OFFICIAL ID CARD */}
        {activeTab === 'profile' && (
          <div className="bg-white p-6 rounded-2xl border border-slate-200/80 shadow-xs space-y-6">
            {/* Notification alert banner */}
            {staffSaveNotification && (
              <div className="p-4 bg-emerald-50 border border-emerald-200 rounded-xl flex items-center justify-between gap-3 text-xs text-emerald-900 font-bold animate-in fade-in slide-in-from-top-2">
                <div className="flex items-center gap-2">
                  <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0" />
                  <span>{staffSaveNotification}</span>
                </div>
                <button 
                  onClick={() => setStaffSaveNotification(null)}
                  className="text-emerald-700 hover:text-emerald-950 p-1 rounded-lg hover:bg-emerald-100/60 transition cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            )}

            <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 border-b pb-4 border-slate-100">
              <div className="flex items-center gap-4">
                {staffProfile?.passportPhoto ? (
                  <img 
                    src={staffProfile.passportPhoto} 
                    alt={staffUser.name} 
                    className="w-16 h-20 object-cover rounded-2xl border-2 border-slate-300 shadow-xs bg-white"
                    referrerPolicy="no-referrer"
                  />
                ) : (
                  <div className="w-16 h-16 rounded-2xl bg-slate-900 text-amber-400 flex items-center justify-center font-bold text-xl shadow-xs">
                    {staffUser.name.charAt(0)}
                  </div>
                )}
                <div>
                  <h2 className="text-base font-black text-slate-900">{staffProfile?.fullName || staffUser.name}</h2>
                  <p className="text-xs text-slate-500 font-mono">{staffUser.email} &bull; {staffProfile?.staffId || staffUser.staffId || staffUser.regNumber || 'Not Assigned'}</p>
                  <div className="flex flex-wrap gap-2 mt-1">
                    <span className="bg-blue-100 text-blue-800 text-[10px] font-black px-2 py-0.5 rounded">
                      {staffProfile?.departmentName || 'General Staff'}
                    </span>
                    <span className="bg-emerald-100 text-emerald-800 text-[10px] font-black px-2 py-0.5 rounded">
                      {staffProfile?.jobPosition || 'Staff Member'}
                    </span>
                    {staffProfile?.rank && (
                      <span className="bg-purple-100 text-purple-800 text-[10px] font-black px-2 py-0.5 rounded">
                        {staffProfile.rank}
                      </span>
                    )}
                  </div>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2.5">
                {/* Staff Attendance Button */}
                <button
                  id="btn-profile-mark-attendance"
                  onClick={punchInStaffAttendance}
                  disabled={attendanceLoggedToday || isPunchingAttendance}
                  className={`text-xs px-3.5 py-2 rounded-xl flex items-center gap-2 shadow-xs transition cursor-pointer ${
                    attendanceLoggedToday
                      ? 'bg-emerald-50 text-emerald-800 border border-emerald-200 font-bold'
                      : 'bg-emerald-600 hover:bg-emerald-700 text-white font-black'
                  }`}
                  title={attendanceLoggedToday ? 'Attendance for today is already recorded' : 'Record your daily staff online presence'}
                >
                  <UserCheck className="w-4 h-4 text-emerald-600" />
                  <span>{attendanceLoggedToday ? 'Attendance Logged ✓' : (isPunchingAttendance ? 'Logging...' : 'Mark Staff Attendance')}</span>
                </button>

                {isEditLocked ? (
                  <button
                    onClick={() => setShowLockWarningModal(true)}
                    className="bg-slate-100 hover:bg-slate-200 text-slate-700 border border-slate-300 font-bold text-xs px-3.5 py-2.5 rounded-xl flex items-center gap-2 shadow-xs transition cursor-pointer"
                    title="24-Hour ID Card edit window expired"
                  >
                    <Lock className="w-4 h-4 text-slate-600 shrink-0" />
                    <span className="flex items-center gap-1.5">
                      <span>ID Card Locked</span>
                      <span className="bg-slate-300/80 text-slate-800 font-mono text-[10px] px-2 py-0.5 rounded-md font-bold">
                        24h Expired
                      </span>
                    </span>
                  </button>
                ) : (
                  <button
                    onClick={handleOpenEditModal}
                    className="bg-amber-500 hover:bg-amber-400 text-slate-950 font-black text-xs px-4 py-2.5 rounded-xl flex items-center gap-2 shadow-xs transition cursor-pointer"
                  >
                    <Edit className="w-4 h-4" />
                    <span>Edit ID Card & Profile</span>
                    <span className="bg-slate-950 text-amber-400 font-mono text-[10px] px-2 py-0.5 rounded-md font-black">
                      {remainingHours}h {remainingMinutes}m left
                    </span>
                  </button>
                )}

                <span className="bg-emerald-50 text-emerald-800 border border-emerald-200 text-[10px] font-black px-3 py-1.5 rounded-full uppercase tracking-wider">
                  ✓ Gmail Linked & Approved
                </span>
              </div>
            </div>

            {/* 24-Hour Policy Notice Banner */}
            {isEditLocked ? (
              <div className="p-3.5 bg-slate-100 border border-slate-200 rounded-xl flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 text-xs text-slate-800">
                <div className="flex items-center gap-2.5">
                  <div className="p-1.5 bg-slate-200 rounded-lg shrink-0">
                    <Lock className="w-4 h-4 text-slate-600" />
                  </div>
                  <div>
                    <span className="font-black">24-Hour ID Card Policy:</span>
                    <span className="ml-1 text-slate-600">
                      Your initial 24-hour ID card edit window has expired. Your ID card is locked to ensure institutional credential integrity. Contact Admin for updates.
                    </span>
                  </div>
                </div>
                <button
                  onClick={() => setShowLockWarningModal(true)}
                  className="text-slate-700 hover:text-slate-900 underline font-bold text-[11px] shrink-0 cursor-pointer"
                >
                  View Policy
                </button>
              </div>
            ) : (
              <div className="p-3.5 bg-emerald-50/90 border border-emerald-200/90 rounded-xl flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 text-xs text-emerald-950">
                <div className="flex items-center gap-2.5">
                  <div className="p-1.5 bg-emerald-200/60 rounded-lg shrink-0">
                    <Clock className="w-4 h-4 text-emerald-800 animate-pulse" />
                  </div>
                  <div>
                    <span className="font-black">24-Hour ID Card Setup Window Active:</span>
                    <span className="ml-1 text-slate-700">
                      You have <strong className="font-mono text-emerald-900 font-black">{remainingHours} hours and {remainingMinutes} minutes</strong> left to edit and complete your ID card details. After this 24-hour window, changes will be locked.
                    </span>
                  </div>
                </div>
                <button
                  onClick={handleOpenEditModal}
                  className="bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-[11px] px-3.5 py-1.5 rounded-lg shadow-xs transition shrink-0 cursor-pointer"
                >
                  Edit ID Card Now
                </button>
              </div>
            )}

            {/* Profile Grid */}
            <div className="grid grid-cols-2 md:grid-cols-4 gap-3 text-xs font-sans">
              <div className="p-3.5 bg-slate-50 rounded-xl space-y-1 border border-slate-100">
                <span className="text-slate-400 font-extrabold uppercase text-[9px] tracking-wider block">Staff ID</span>
                <p className="font-mono font-black text-slate-900 text-xs">{staffProfile?.staffId || staffUser.staffId || staffUser.regNumber || 'Not Assigned'}</p>
              </div>

              <div className="p-3.5 bg-slate-50 rounded-xl space-y-1 border border-slate-100">
                <span className="text-slate-400 font-extrabold uppercase text-[9px] tracking-wider block">Department</span>
                <p className="font-bold text-slate-900 truncate">{staffProfile?.departmentName || 'General Staff'}</p>
              </div>

              <div className="p-3.5 bg-slate-50 rounded-xl space-y-1 border border-slate-100">
                <span className="text-slate-400 font-extrabold uppercase text-[9px] tracking-wider block">Rank / Level</span>
                <p className="font-bold text-slate-900 truncate">{staffProfile?.rank || 'Level 1'}</p>
              </div>

              <div className="p-3.5 bg-slate-50 rounded-xl space-y-1 border border-slate-100">
                <span className="text-slate-400 font-extrabold uppercase text-[9px] tracking-wider block">Status</span>
                <p className="font-extrabold text-emerald-600 uppercase">{staffProfile?.employmentStatus || 'ACTIVE'}</p>
              </div>

              {staffProfile?.phone && (
                <div className="p-3.5 bg-slate-50 rounded-xl space-y-1 border border-slate-100">
                  <span className="text-slate-400 font-extrabold uppercase text-[9px] tracking-wider block">Phone Contact</span>
                  <p className="font-bold text-slate-900 truncate">{staffProfile.phone}</p>
                </div>
              )}

              {staffProfile?.bloodGroup && (
                <div className="p-3.5 bg-slate-50 rounded-xl space-y-1 border border-slate-100">
                  <span className="text-slate-400 font-extrabold uppercase text-[9px] tracking-wider block">Blood Group</span>
                  <p className="font-black text-amber-600 uppercase">{staffProfile.bloodGroup}</p>
                </div>
              )}

              {staffProfile?.emergencyContactName && (
                <div className="p-3.5 bg-slate-50 rounded-xl space-y-1 border border-slate-100">
                  <span className="text-slate-400 font-extrabold uppercase text-[9px] tracking-wider block">Emergency Contact</span>
                  <p className="font-bold text-slate-900 truncate">{staffProfile.emergencyContactName} {staffProfile.emergencyContactPhone ? `(${staffProfile.emergencyContactPhone})` : ''}</p>
                </div>
              )}

              {staffProfile?.employmentDate && (
                <div className="p-3.5 bg-slate-50 rounded-xl space-y-1 border border-slate-100">
                  <span className="text-slate-400 font-extrabold uppercase text-[9px] tracking-wider block">Appointed Date</span>
                  <p className="font-bold text-slate-900 truncate">{staffProfile.employmentDate}</p>
                </div>
              )}
            </div>

            {/* Assigned Classes & Subjects */}
            {(staffProfile?.assignedClasses?.length || staffProfile?.assignedSubjects?.length) ? (
              <div className="p-4 bg-slate-50 rounded-2xl border border-slate-200/80 space-y-3 text-xs">
                {staffProfile.assignedClasses && staffProfile.assignedClasses.length > 0 && (
                  <div>
                    <span className="text-[10px] font-black text-slate-400 uppercase tracking-wider block mb-1">
                      Assigned Teaching Classes / Levels:
                    </span>
                    <div className="flex flex-wrap gap-1.5">
                      {staffProfile.assignedClasses.map(c => (
                        <span key={c} className="bg-slate-900 text-white font-bold text-[10px] px-2.5 py-1 rounded-lg">
                          🏫 {c}
                        </span>
                      ))}
                    </div>
                  </div>
                )}

                {staffProfile.assignedSubjects && staffProfile.assignedSubjects.length > 0 && (
                  <div>
                    <span className="text-[10px] font-black text-slate-400 uppercase tracking-wider block mb-1">
                      Assigned Examination Subjects:
                    </span>
                    <div className="flex flex-wrap gap-1.5">
                      {staffProfile.assignedSubjects.map(s => (
                        <span key={s} className="bg-amber-100 text-amber-950 font-bold text-[10px] px-2.5 py-1 rounded-lg border border-amber-200">
                          📚 {s}
                        </span>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            ) : null}

            {/* Embedded Staff ID Card */}
            {staffProfile && (
              <div className="pt-4 border-t border-slate-100 space-y-3">
                <div className="flex items-center justify-between">
                  <div>
                    <h3 className="text-xs font-black text-slate-900 uppercase tracking-wider">Official Digital Staff Badge</h3>
                    <p className="text-[11px] text-slate-500">Live credential verified with institutional database and admin dashboard.</p>
                  </div>
                  {isEditLocked ? (
                    <button
                      onClick={() => setShowLockWarningModal(true)}
                      className="text-xs font-bold text-slate-700 bg-slate-100 hover:bg-slate-200 px-3 py-1.5 rounded-lg border border-slate-300 transition flex items-center gap-1.5 cursor-pointer shadow-xs"
                    >
                      <Lock className="w-3.5 h-3.5 text-slate-600" />
                      <span>ID Card Locked (24h Expired)</span>
                    </button>
                  ) : (
                    <button
                      onClick={handleOpenEditModal}
                      className="text-xs font-bold text-amber-950 bg-amber-400 hover:bg-amber-300 px-3.5 py-1.5 rounded-lg transition flex items-center gap-1.5 cursor-pointer shadow-xs"
                    >
                      <Edit className="w-3.5 h-3.5 text-slate-950" />
                      <span>Edit Card Details ({remainingHours}h {remainingMinutes}m left)</span>
                    </button>
                  )}
                </div>

                <StaffIdCard 
                  staff={staffProfile} 
                  schoolName={staffProfile.orgName || staffProfile.schoolName || staffUser.schoolName}
                />
              </div>
            )}

            {/* Staff Daily Attendance Register & History Card */}
            <div className="pt-6 border-t border-slate-100 space-y-4" id="staff-attendance-history-card">
              <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
                <div className="flex items-center gap-2.5">
                  <div className="p-2 bg-emerald-100 text-emerald-800 rounded-xl">
                    <UserCheck className="w-5 h-5" />
                  </div>
                  <div>
                    <h3 className="text-sm font-black text-slate-900">Staff Daily Online Attendance Register</h3>
                    <p className="text-xs text-slate-500">Track and verify your daily online presence records submitted directly to the Admin Desk.</p>
                  </div>
                </div>

                <button
                  id="btn-profile-card-mark-attendance"
                  onClick={punchInStaffAttendance}
                  disabled={attendanceLoggedToday || isPunchingAttendance}
                  className={`text-xs px-4 py-2.5 rounded-xl flex items-center gap-2 shadow-xs transition cursor-pointer font-bold ${
                    attendanceLoggedToday
                      ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                      : 'bg-emerald-600 hover:bg-emerald-700 text-white'
                  }`}
                >
                  <UserCheck className="w-4 h-4" />
                  <span>{attendanceLoggedToday ? 'Today Logged ✓' : (isPunchingAttendance ? 'Logging...' : 'Punch In Today Attendance')}</span>
                </button>
              </div>

              {/* Attendance Log Table */}
              <div className="bg-slate-50 rounded-2xl border border-slate-200/80 overflow-hidden">
                <div className="p-3.5 bg-slate-100/70 border-b border-slate-200 flex justify-between items-center text-xs font-mono text-slate-600">
                  <span>Total Logged Presences: <strong className="text-slate-900 font-bold">{staffAttendance.length}</strong></span>
                  <span>Today's Date: <strong className="text-slate-900 font-bold">{todayStr}</strong></span>
                </div>

                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs" id="table-staff-attendance-logs">
                    <thead>
                      <tr className="border-b border-slate-200/80 text-slate-500 font-bold bg-white">
                        <th className="py-3 px-4">Date</th>
                        <th className="py-3 px-4">Staff Name & Reg ID</th>
                        <th className="py-3 px-4">Department / Role</th>
                        <th className="py-3 px-4">Check-in Time</th>
                        <th className="py-3 px-4">Verification Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200/60 bg-white">
                      {staffAttendance.map((rec) => (
                        <tr key={rec.id} className="hover:bg-slate-50/60 transition">
                          <td className="py-3 px-4 font-mono font-bold text-slate-900">{rec.date}</td>
                          <td className="py-3 px-4">
                            <span className="font-bold text-slate-800 block">{rec.studentName}</span>
                            <span className="text-[10px] text-slate-400 font-mono">{rec.staffId || staffProfile?.staffId || 'TG/STF/2026/000001'}</span>
                          </td>
                          <td className="py-3 px-4 text-slate-600">
                            <span>{rec.department || staffProfile?.departmentName || 'General Staff'}</span>
                            <span className="text-[10px] text-slate-400 block">{rec.jobPosition || staffProfile?.jobPosition || 'Staff Member'}</span>
                          </td>
                          <td className="py-3 px-4 font-mono text-slate-500 text-[11px]">
                            {new Date(rec.signInTime).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })}
                          </td>
                          <td className="py-3 px-4">
                            <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[10px] font-black bg-emerald-50 text-emerald-800 border border-emerald-200">
                              <span className="h-1.5 w-1.5 rounded-full bg-emerald-600 animate-pulse"></span>
                              RECORDED ONLINE
                            </span>
                          </td>
                        </tr>
                      ))}
                      {staffAttendance.length === 0 && (
                        <tr>
                          <td colSpan={5} className="text-center py-8 text-slate-400 font-mono text-xs">
                            No attendance records logged yet. Click "Punch In Today Attendance" to record your presence.
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* TAB: CLASSROOM */}
        {activeTab === 'classroom' && (
          <div className="space-y-6">
            {activeClassroomId ? (
              <LiveClassroomRoom
                classroomId={activeClassroomId}
                currentUser={{
                  uid: staffUser.uid,
                  email: staffUser.email,
                  name: staffProfile?.fullName || staffUser.name,
                  fullName: staffProfile?.fullName || staffUser.name,
                  role: 'staff',
                  schoolId: staffProfile?.orgId || staffUser.schoolId,
                  schoolName: staffProfile?.orgName || staffUser.schoolName,
                  regNumber: staffProfile?.staffId || staffUser.staffId || staffUser.regNumber
                }}
                onLeave={() => setActiveClassroomId(null)}
              />
            ) : (
              <ClassroomDashboard
                staffUser={{
                  uid: staffUser.uid,
                  email: staffUser.email,
                  name: staffProfile?.fullName || staffUser.name,
                  fullName: staffProfile?.fullName || staffUser.name,
                  schoolId: staffProfile?.orgId || staffUser.schoolId,
                  schoolName: staffProfile?.orgName || staffUser.schoolName,
                  role: staffUser.role || 'Teacher'
                }}
                schools={schoolsList}
                onEnterClassroom={(clsId) => setActiveClassroomId(clsId)}
              />
            )}
          </div>
        )}
      </main>

      {/* ACTIVE CBT EXAMINATION SESSION MODAL */}
      {activeExamSession && (
        <div className="fixed inset-0 bg-slate-950/80 backdrop-blur-xs z-50 flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white rounded-2xl max-w-3xl w-full border border-slate-200 shadow-2xl overflow-hidden space-y-0 my-8">
            {/* Header */}
            <div className="p-4 bg-slate-900 text-white flex items-center justify-between">
              <div>
                <span className="text-[10px] font-black uppercase text-amber-400 tracking-wider">CBT Examination Mode</span>
                <h3 className="text-sm font-black text-white">{activeExamSession.exam.title}</h3>
              </div>

              <div className="flex items-center gap-2 bg-slate-800 px-3 py-1.5 rounded-xl border border-slate-700 text-xs font-mono">
                <Clock className="h-4 w-4 text-amber-400 animate-pulse" />
                <span className="font-bold">{Math.floor(timeRemaining / 60)}:{(timeRemaining % 60).toString().padStart(2, '0')}</span>
              </div>
            </div>

            {/* Questions Body */}
            <div className="p-6 space-y-6">
              {(() => {
                const q = activeExamSession.questions[currentQuestionIdx];
                if (!q) return null;

                return (
                  <div className="space-y-4">
                    <div className="flex items-center justify-between text-xs text-slate-500 font-mono">
                      <span>Question {currentQuestionIdx + 1} of {activeExamSession.questions.length}</span>
                      <span>Points: {q.points || 1}</span>
                    </div>

                    <h4 className="text-sm font-bold text-slate-900 leading-relaxed font-sans">{q.text}</h4>

                    {/* Objective Choices vs Theory Input */}
                    {q.type === 'theory' ? (
                      <div className="space-y-2">
                        <label className="text-xs font-bold text-slate-500">Your Response:</label>
                        <textarea
                          rows={4}
                          value={userAnswers[q.id] || ''}
                          onChange={(e) => setUserAnswers({ ...userAnswers, [q.id]: e.target.value })}
                          placeholder="Type answer here..."
                          className="w-full p-3 text-xs border border-slate-200 rounded-xl outline-none focus:border-slate-400"
                        />
                      </div>
                    ) : (
                      <div className="space-y-2">
                        {['A', 'B', 'C', 'D'].map((opt) => {
                          const optionText = q.options ? q.options[['A', 'B', 'C', 'D'].indexOf(opt)] : null;
                          if (!optionText) return null;

                          const isSelected = userAnswers[q.id] === opt;

                          return (
                            <button
                              key={opt}
                              onClick={() => setUserAnswers({ ...userAnswers, [q.id]: opt })}
                              className={`w-full text-left p-3.5 rounded-xl border text-xs font-medium transition flex items-center gap-3 cursor-pointer ${
                                isSelected
                                  ? 'bg-slate-900 text-white border-slate-900 shadow-xs'
                                  : 'bg-slate-50 hover:bg-slate-100 text-slate-800 border-slate-200'
                              }`}
                            >
                              <span className={`w-6 h-6 rounded-lg font-bold flex items-center justify-center shrink-0 ${
                                isSelected ? 'bg-amber-500 text-slate-950' : 'bg-white border text-slate-500'
                              }`}>
                                {opt}
                              </span>
                              <span>{optionText}</span>
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>
                );
              })()}
            </div>

            {/* Footer Navigation */}
            <div className="p-4 bg-slate-50 border-t border-slate-200 flex items-center justify-between">
              <button
                disabled={currentQuestionIdx === 0}
                onClick={() => setCurrentQuestionIdx(prev => prev - 1)}
                className="px-4 py-2 border border-slate-200 rounded-xl text-xs font-bold disabled:opacity-40"
              >
                Previous
              </button>

              <div className="flex gap-2">
                {currentQuestionIdx + 1 < activeExamSession.questions.length ? (
                  <button
                    onClick={() => setCurrentQuestionIdx(prev => prev + 1)}
                    className="bg-slate-900 text-white px-5 py-2 rounded-xl text-xs font-bold"
                  >
                    Next Question
                  </button>
                ) : (
                  <button
                    onClick={handleFinalizeExamSubmit}
                    disabled={isSubmitting}
                    className="bg-emerald-600 hover:bg-emerald-700 text-white px-6 py-2 rounded-xl text-xs font-bold shadow-xs cursor-pointer"
                  >
                    {isSubmitting ? 'Submitting...' : 'Finalize & Submit'}
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* EXAM RESULT SUMMARY POPUP */}
      {lastExamResult && (
        <div className="fixed inset-0 bg-slate-950/80 backdrop-blur-xs z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-md w-full p-6 space-y-4 text-center border border-slate-200 shadow-2xl">
            <div className={`w-16 h-16 rounded-2xl mx-auto flex items-center justify-center ${
              lastExamResult.passed ? 'bg-emerald-100 text-emerald-600' : 'bg-red-100 text-red-600'
            }`}>
              {lastExamResult.passed ? <CheckCircle className="h-8 w-8" /> : <XCircle className="h-8 w-8" />}
            </div>

            <h3 className="text-lg font-black text-slate-900">
              {lastExamResult.passed ? 'Congratulations!' : 'Examination Attempt Complete'}
            </h3>

            <div className="p-4 bg-slate-50 rounded-xl border border-slate-200 space-y-2">
              <div className="flex justify-between text-xs">
                <span className="text-slate-500">Score:</span>
                <span className="font-bold text-slate-900">{lastExamResult.score} / {lastExamResult.maxScore}</span>
              </div>
              <div className="flex justify-between text-xs">
                <span className="text-slate-500">Percentage:</span>
                <span className="font-black text-slate-900">{lastExamResult.percentage}%</span>
              </div>
              <div className="flex justify-between text-xs">
                <span className="text-slate-500">Status:</span>
                <span className={`font-bold uppercase ${lastExamResult.passed ? 'text-emerald-600' : 'text-red-600'}`}>
                  {lastExamResult.passed ? 'Passed' : 'Failed'}
                </span>
              </div>
            </div>

            <button
              onClick={() => {
                setLastExamResult(null);
                setActiveTab('results');
              }}
              className="w-full bg-slate-900 text-white font-bold text-xs py-3 rounded-xl transition cursor-pointer"
            >
              View Full Transcripts
            </button>
          </div>
        </div>
      )}

      {/* EDIT STAFF ID CARD & PROFILE MODAL */}
      {showEditIdModal && (
        <div className="fixed inset-0 bg-slate-950/80 backdrop-blur-xs z-50 flex items-center justify-center p-3 sm:p-4 overflow-y-auto">
          <div className="bg-white rounded-3xl max-w-2xl w-full border border-slate-200 shadow-2xl overflow-hidden my-6 flex flex-col max-h-[92vh] animate-in fade-in zoom-in-95">
            {/* Modal Header */}
            <div className="px-6 py-4 bg-slate-900 text-white flex items-center justify-between shrink-0">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-amber-500/20 border border-amber-400/30 text-amber-400 flex items-center justify-center">
                  <CreditCard className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-sm font-black text-white">Edit ID Card & Staff Profile</h3>
                  <p className="text-[11px] text-slate-300">Update personal badges, passport photo, emergency & role details</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowEditIdModal(false)}
                className="w-8 h-8 rounded-full bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-white flex items-center justify-center transition cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Navigation Tabs inside modal */}
            <div className="px-6 pt-3 bg-slate-50 border-b border-slate-200 flex items-center gap-2 overflow-x-auto shrink-0">
              <button
                type="button"
                onClick={() => setEditActiveSection('photo_details')}
                className={`px-3.5 py-2 text-xs font-bold rounded-t-xl transition cursor-pointer flex items-center gap-1.5 border-b-2 whitespace-nowrap ${
                  editActiveSection === 'photo_details'
                    ? 'border-amber-500 text-slate-900 bg-white shadow-xs'
                    : 'border-transparent text-slate-500 hover:text-slate-800'
                }`}
              >
                <Camera className="w-3.5 h-3.5" />
                <span>1. Photo, Signature & Info</span>
              </button>

              <button
                type="button"
                onClick={() => setEditActiveSection('dept_role')}
                className={`px-3.5 py-2 text-xs font-bold rounded-t-xl transition cursor-pointer flex items-center gap-1.5 border-b-2 whitespace-nowrap ${
                  editActiveSection === 'dept_role'
                    ? 'border-amber-500 text-slate-900 bg-white shadow-xs'
                    : 'border-transparent text-slate-500 hover:text-slate-800'
                }`}
              >
                <Building2 className="w-3.5 h-3.5" />
                <span>2. Department & Role</span>
              </button>

              <button
                type="button"
                onClick={() => setEditActiveSection('classes_subjects')}
                className={`px-3.5 py-2 text-xs font-bold rounded-t-xl transition cursor-pointer flex items-center gap-1.5 border-b-2 whitespace-nowrap ${
                  editActiveSection === 'classes_subjects'
                    ? 'border-amber-500 text-slate-900 bg-white shadow-xs'
                    : 'border-transparent text-slate-500 hover:text-slate-800'
                }`}
              >
                <GraduationCap className="w-3.5 h-3.5" />
                <span>3. Classes & Subjects</span>
              </button>

              <button
                type="button"
                onClick={() => setEditActiveSection('preview')}
                className={`px-3.5 py-2 text-xs font-bold rounded-t-xl transition cursor-pointer flex items-center gap-1.5 border-b-2 whitespace-nowrap ${
                  editActiveSection === 'preview'
                    ? 'border-amber-500 text-slate-900 bg-white shadow-xs'
                    : 'border-transparent text-slate-500 hover:text-slate-800'
                }`}
              >
                <CreditCard className="w-3.5 h-3.5" />
                <span>4. Badge Preview</span>
              </button>
            </div>

            {/* Modal Body / Form */}
            <form onSubmit={handleSaveStaffIdCard} className="flex flex-col flex-1 overflow-hidden">
              <div className="p-6 overflow-y-auto flex-1 space-y-5">
                
                {/* SECTION 1: PHOTO & PERSONAL DETAILS & DIGITAL SIGNATURE */}
                {editActiveSection === 'photo_details' && (
                  <div className="space-y-5">
                    {/* Passport Photo & Digital Signature Row */}
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                      {/* Passport Photo Upload Box */}
                      <div className="p-4 bg-slate-50 rounded-2xl border border-slate-200/80 flex flex-col justify-between gap-3">
                        <div className="flex items-center justify-between">
                          <h4 className="text-xs font-black text-slate-900 uppercase tracking-wider flex items-center gap-1.5">
                            <Camera className="w-3.5 h-3.5 text-amber-600" />
                            <span>Passport Photograph</span>
                          </h4>
                          {editPassportPhoto && (
                            <button
                              type="button"
                              onClick={() => setEditPassportPhoto('')}
                              className="text-[10px] text-red-600 font-bold hover:underline cursor-pointer"
                            >
                              Remove
                            </button>
                          )}
                        </div>

                        <div className="flex items-center gap-3">
                          <div className="relative group shrink-0">
                            {editPassportPhoto ? (
                              <img 
                                src={editPassportPhoto} 
                                alt="Passport Preview" 
                                className="w-20 h-24 object-cover rounded-xl border-2 border-slate-300 shadow-sm bg-white"
                              />
                            ) : (
                              <div className="w-20 h-24 rounded-xl bg-slate-200 border-2 border-dashed border-slate-300 flex flex-col items-center justify-center text-slate-400">
                                <Camera className="w-6 h-6 mb-0.5" />
                                <span className="text-[9px] font-bold">No Photo</span>
                              </div>
                            )}
                            {isCompressingStaffPhoto && (
                              <div className="absolute inset-0 bg-slate-900/60 rounded-xl flex items-center justify-center text-white text-[10px] font-bold">
                                <RefreshCw className="w-5 h-5 animate-spin" />
                              </div>
                            )}
                          </div>

                          <div className="flex-1 space-y-2">
                            <p className="text-[10px] text-slate-500 leading-tight">
                              Upload front-facing portrait from your phone gallery or take a live camera selfie. Auto-scaled for badge display.
                            </p>
                            
                            <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                              {/* 1. Phone Gallery Upload (No capture attribute to open gallery/photos picker) */}
                              <label className="bg-slate-900 hover:bg-slate-800 text-white text-[10.5px] font-bold px-2.5 py-1.5 rounded-xl inline-flex items-center gap-1.5 transition cursor-pointer shadow-xs">
                                <ImageIcon className="w-3.5 h-3.5 text-amber-400" />
                                <span>{editPassportPhoto ? 'Gallery / Photos' : 'Choose from Gallery'}</span>
                                <input 
                                  type="file" 
                                  accept="image/*" 
                                  onChange={handleStaffPhotoSelect} 
                                  className="hidden" 
                                />
                              </label>

                              {/* 2. Direct Camera Selfie */}
                              <label className="bg-slate-100 hover:bg-slate-200 text-slate-800 text-[10.5px] font-bold px-2.5 py-1.5 rounded-xl inline-flex items-center gap-1.5 transition cursor-pointer border border-slate-200 shadow-2xs">
                                <Camera className="w-3.5 h-3.5 text-slate-700" />
                                <span>Take Photo</span>
                                <input 
                                  type="file" 
                                  accept="image/*" 
                                  capture="user"
                                  onChange={handleStaffPhotoSelect} 
                                  className="hidden" 
                                />
                              </label>
                            </div>
                          </div>
                        </div>
                      </div>

                      {/* Official Digital Signature Box */}
                      <div className="p-4 bg-slate-50 rounded-2xl border border-slate-200/80 flex flex-col justify-between gap-3">
                        <div className="flex items-center justify-between">
                          <h4 className="text-xs font-black text-slate-900 uppercase tracking-wider flex items-center gap-1.5">
                            <PenTool className="w-3.5 h-3.5 text-amber-600" />
                            <span>Digital Signature</span>
                          </h4>
                          {editSignature && (
                            <button
                              type="button"
                              onClick={() => setEditSignature('')}
                              className="text-[10px] text-red-600 font-bold hover:underline cursor-pointer"
                            >
                              Clear
                            </button>
                          )}
                        </div>

                        <div className="flex items-center gap-3">
                          {editSignature ? (
                            <div className="w-28 h-20 bg-white border border-slate-300 rounded-xl p-1.5 flex items-center justify-center shadow-2xs shrink-0">
                              <img 
                                src={editSignature} 
                                alt="Signature Preview" 
                                className="max-h-full max-w-full object-contain"
                              />
                            </div>
                          ) : (
                            <div className="w-28 h-20 rounded-xl border-2 border-dashed border-slate-300 bg-white flex flex-col items-center justify-center text-slate-400 p-1 text-center shrink-0">
                              <PenTool className="w-5 h-5 mb-1 text-slate-300" />
                              <span className="text-[8px] font-bold uppercase text-slate-400">No Signature</span>
                            </div>
                          )}

                          <div className="flex-1 space-y-1.5">
                            <p className="text-[10px] text-slate-500 leading-tight">
                              Sign digitally using touchscreen or mouse to seal your ID badge.
                            </p>
                            <button
                              type="button"
                              onClick={() => setShowSignaturePad(true)}
                              className="bg-amber-500 hover:bg-amber-400 text-slate-950 text-[11px] font-black px-3 py-1.5 rounded-xl flex items-center gap-1.5 transition cursor-pointer shadow-xs"
                            >
                              <PenTool className="w-3 h-3" />
                              <span>{editSignature ? 'Re-sign / Edit' : 'Sign ID Card'}</span>
                            </button>
                          </div>
                        </div>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                      <div>
                        <label className="block text-xs font-black text-slate-700 uppercase tracking-wider mb-1">
                          Full Name *
                        </label>
                        <input
                          type="text"
                          required
                          value={editName}
                          onChange={(e) => setEditName(e.target.value)}
                          placeholder="e.g. Dr. Anthony Adebayo"
                          className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-semibold focus:bg-white focus:border-amber-500 outline-hidden transition"
                        />
                      </div>

                      <div>
                        <label className="block text-xs font-black text-slate-700 uppercase tracking-wider mb-1">
                          Staff ID Number
                        </label>
                        <input
                          type="text"
                          value={editStaffId}
                          onChange={(e) => setEditStaffId(e.target.value)}
                          placeholder="e.g. TG/STF/2026/000001"
                          className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-mono font-bold focus:bg-white focus:border-amber-500 outline-hidden transition"
                        />
                      </div>

                      <div>
                        <label className="block text-xs font-black text-slate-700 uppercase tracking-wider mb-1">
                          Phone Number
                        </label>
                        <div className="relative">
                          <Phone className="w-4 h-4 text-slate-400 absolute left-3 top-3" />
                          <input
                            type="tel"
                            value={editPhone}
                            onChange={(e) => setEditPhone(e.target.value)}
                            placeholder="e.g. +234 803 000 0000"
                            className="w-full pl-9 pr-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-semibold focus:bg-white focus:border-amber-500 outline-hidden transition"
                          />
                        </div>
                      </div>

                      <div>
                        <label className="block text-xs font-black text-slate-700 uppercase tracking-wider mb-1">
                          Blood Group
                        </label>
                        <div className="relative">
                          <Heart className="w-4 h-4 text-rose-400 absolute left-3 top-3" />
                          <select
                            value={editBloodGroup}
                            onChange={(e) => setEditBloodGroup(e.target.value)}
                            className="w-full pl-9 pr-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-semibold focus:bg-white focus:border-amber-500 outline-hidden transition"
                          >
                            <option value="">Select Blood Group (Optional)</option>
                            <option value="O+">O Positive (O+)</option>
                            <option value="O-">O Negative (O-)</option>
                            <option value="A+">A Positive (A+)</option>
                            <option value="A-">A Negative (A-)</option>
                            <option value="B+">B Positive (B+)</option>
                            <option value="B-">B Negative (B-)</option>
                            <option value="AB+">AB Positive (AB+)</option>
                            <option value="AB-">AB Negative (AB-)</option>
                          </select>
                        </div>
                      </div>

                      <div>
                        <label className="block text-xs font-black text-slate-700 uppercase tracking-wider mb-1">
                          Emergency Contact Name
                        </label>
                        <input
                          type="text"
                          value={editEmergencyName}
                          onChange={(e) => setEditEmergencyName(e.target.value)}
                          placeholder="e.g. Mrs. Mary Adebayo (Next of Kin)"
                          className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-semibold focus:bg-white focus:border-amber-500 outline-hidden transition"
                        />
                      </div>

                      <div>
                        <label className="block text-xs font-black text-slate-700 uppercase tracking-wider mb-1">
                          Emergency Contact Phone
                        </label>
                        <input
                          type="tel"
                          value={editEmergencyPhone}
                          onChange={(e) => setEditEmergencyPhone(e.target.value)}
                          placeholder="e.g. +234 802 000 0000"
                          className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-semibold focus:bg-white focus:border-amber-500 outline-hidden transition"
                        />
                      </div>

                      <div className="sm:col-span-2">
                        <label className="block text-xs font-black text-slate-700 uppercase tracking-wider mb-1">
                          Residential / Postal Address
                        </label>
                        <div className="relative">
                          <MapPin className="w-4 h-4 text-slate-400 absolute left-3 top-3" />
                          <input
                            type="text"
                            value={editAddress}
                            onChange={(e) => setEditAddress(e.target.value)}
                            placeholder="e.g. 14 Innovation Drive, Tech District, Abuja, Nigeria"
                            className="w-full pl-9 pr-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-semibold focus:bg-white focus:border-amber-500 outline-hidden transition"
                          />
                        </div>
                      </div>
                    </div>
                  </div>
                )}

                {/* SECTION 2: DEPARTMENT & ROLE */}
                {editActiveSection === 'dept_role' && (
                  <div className="space-y-4">
                    <div>
                      <div className="flex items-center justify-between mb-1">
                        <label className="block text-xs font-black text-slate-700 uppercase tracking-wider">
                          Department *
                        </label>
                        <button
                          type="button"
                          onClick={() => setIsCustomDept(!isCustomDept)}
                          className="text-[11px] font-bold text-amber-600 hover:text-amber-700 underline cursor-pointer"
                        >
                          {isCustomDept ? '← Choose from Organization List' : '+ Enter Custom Department'}
                        </button>
                      </div>

                      {isCustomDept ? (
                        <input
                          type="text"
                          required
                          value={editDeptName}
                          onChange={(e) => setEditDeptName(e.target.value)}
                          placeholder="Type department name (e.g. Digital Marketing, Science Faculty...)"
                          className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-semibold focus:bg-white focus:border-amber-500 outline-hidden transition"
                        />
                      ) : (
                        <select
                          value={editDeptId}
                          onChange={(e) => {
                            setEditDeptId(e.target.value);
                            const found = departments.find(d => d.id === e.target.value);
                            if (found) setEditDeptName(found.name);
                          }}
                          className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-semibold focus:bg-white focus:border-amber-500 outline-hidden transition"
                        >
                          <option value="">-- Select Organization Department --</option>
                          {departments.map(d => (
                            <option key={d.id} value={d.id}>
                              {d.name} {d.code ? `(${d.code})` : ''}
                            </option>
                          ))}
                          <option value="custom_opt">+ Other / Enter Custom Department</option>
                        </select>
                      )}
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                      <div>
                        <label className="block text-xs font-black text-slate-700 uppercase tracking-wider mb-1">
                          Job Position / Designation
                        </label>
                        <input
                          type="text"
                          value={editJobPosition}
                          onChange={(e) => setEditJobPosition(e.target.value)}
                          placeholder="e.g. Digital Marketing Lead / Senior Educator"
                          className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-semibold focus:bg-white focus:border-amber-500 outline-hidden transition"
                        />
                      </div>

                      <div>
                        <label className="block text-xs font-black text-slate-700 uppercase tracking-wider mb-1">
                          Rank / Cadre
                        </label>
                        <input
                          type="text"
                          value={editRank}
                          onChange={(e) => setEditRank(e.target.value)}
                          placeholder="e.g. Senior Instructor / Grade 2"
                          className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-semibold focus:bg-white focus:border-amber-500 outline-hidden transition"
                        />
                      </div>

                      <div>
                        <label className="block text-xs font-black text-slate-700 uppercase tracking-wider mb-1">
                          Grade Level
                        </label>
                        <input
                          type="text"
                          value={editGradeLevel}
                          onChange={(e) => setEditGradeLevel(e.target.value)}
                          placeholder="e.g. Level 4 / GL-08"
                          className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-semibold focus:bg-white focus:border-amber-500 outline-hidden transition"
                        />
                      </div>

                      <div>
                        <label className="block text-xs font-black text-slate-700 uppercase tracking-wider mb-1">
                          Employment / Appointment Date
                        </label>
                        <div className="relative">
                          <Calendar className="w-4 h-4 text-slate-400 absolute left-3 top-3" />
                          <input
                            type="date"
                            value={editEmploymentDate}
                            onChange={(e) => setEditEmploymentDate(e.target.value)}
                            className="w-full pl-9 pr-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-semibold focus:bg-white focus:border-amber-500 outline-hidden transition"
                          />
                        </div>
                      </div>
                    </div>
                  </div>
                )}

                {/* SECTION 3: CLASSES & SUBJECTS */}
                {editActiveSection === 'classes_subjects' && (
                  <div className="space-y-5">
                    {/* Teaching Classes Selector */}
                    <div className="p-4 bg-slate-50 rounded-2xl border border-slate-200/80 space-y-2.5">
                      <div className="flex items-center justify-between">
                        <label className="block text-xs font-black text-slate-900 uppercase tracking-wider">
                          Assigned Teaching Classes / Levels
                        </label>
                        <span className="text-[10px] text-slate-500 font-bold">
                          {editAssignedClasses.length} Selected
                        </span>
                      </div>
                      <p className="text-[11px] text-slate-500">
                        Click on education levels/classes you are assigned to instruct:
                      </p>

                      <div className="flex flex-wrap gap-1.5 pt-1">
                        {ALL_EDUCATION_LEVELS.map(lvl => {
                          const isSelected = editAssignedClasses.includes(lvl);
                          return (
                            <button
                              key={lvl}
                              type="button"
                              onClick={() => handleToggleClass(lvl)}
                              className={`text-[11px] font-bold px-3 py-1.5 rounded-xl border transition cursor-pointer ${
                                isSelected
                                  ? 'bg-slate-900 text-amber-400 border-slate-900 shadow-xs'
                                  : 'bg-white text-slate-700 border-slate-200 hover:border-slate-300'
                              }`}
                            >
                              {isSelected ? '✓ ' : '+ '} {lvl}
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    {/* Examination Subjects */}
                    <div className="p-4 bg-slate-50 rounded-2xl border border-slate-200/80 space-y-3">
                      <label className="block text-xs font-black text-slate-900 uppercase tracking-wider">
                        Assigned Examination / Training Subjects
                      </label>
                      <p className="text-[11px] text-slate-500">
                        Add subjects or core courses you administer (e.g. Mathematics, Digital Marketing, Physics):
                      </p>

                      <div className="flex items-center gap-2">
                        <input
                          type="text"
                          value={newSubjectInput}
                          onChange={(e) => setNewSubjectInput(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                              e.preventDefault();
                              handleAddSubject();
                            }
                          }}
                          placeholder="Type subject name and press Add or Enter..."
                          className="flex-1 px-3.5 py-2 bg-white border border-slate-200 rounded-xl text-xs font-semibold focus:border-amber-500 outline-hidden transition"
                        />
                        <button
                          type="button"
                          onClick={handleAddSubject}
                          className="bg-amber-500 hover:bg-amber-400 text-slate-950 px-4 py-2 rounded-xl text-xs font-black transition flex items-center gap-1 cursor-pointer"
                        >
                          <Plus className="w-3.5 h-3.5" />
                          <span>Add</span>
                        </button>
                      </div>

                      <div className="flex flex-wrap gap-2 pt-1">
                        {editAssignedSubjects.length === 0 ? (
                          <span className="text-[11px] text-slate-400 italic">No specific subjects added yet.</span>
                        ) : (
                          editAssignedSubjects.map(sub => (
                            <span 
                              key={sub}
                              className="bg-amber-100 text-amber-950 border border-amber-200 text-xs font-bold px-2.5 py-1 rounded-lg flex items-center gap-1.5"
                            >
                              <span>📚 {sub}</span>
                              <button
                                type="button"
                                onClick={() => handleRemoveSubject(sub)}
                                className="text-amber-800 hover:text-red-600 p-0.5 rounded-full cursor-pointer"
                              >
                                <X className="w-3 h-3" />
                              </button>
                            </span>
                          ))
                        )}
                      </div>
                    </div>
                  </div>
                )}

                {/* SECTION 4: BADGE PREVIEW */}
                {editActiveSection === 'preview' && (
                  <div className="space-y-4">
                    <div className="p-3 bg-amber-50 border border-amber-200 rounded-xl text-xs text-amber-900 font-medium">
                      💡 <strong>Live Interactive Preview</strong>: This is how your official badge and details will appear on both front and back. Flip the card to inspect back details.
                    </div>

                    <StaffIdCard
                      staff={{
                        id: staffProfile?.id || 'preview_id',
                        uid: staffUser.uid,
                        orgId,
                        orgName: staffProfile?.orgName || staffProfile?.schoolName || staffUser.schoolName || 'Organization',
                        fullName: editName.trim() || staffUser.name || 'Staff Member',
                        staffId: editStaffId.trim() || 'TG/STF/2026/000001',
                        email: staffUser.email,
                        phone: editPhone.trim() || undefined,
                        departmentId: editDeptId,
                        departmentName: isCustomDept ? editDeptName : (departments.find(d => d.id === editDeptId)?.name || editDeptName || 'General Staff'),
                        jobPosition: editJobPosition.trim() || 'Staff Member',
                        rank: editRank.trim() || 'Junior Staff',
                        gradeLevel: editGradeLevel.trim() || 'Level 1',
                        employmentDate: editEmploymentDate || new Date().toISOString().split('T')[0],
                        employmentStatus: staffProfile?.employmentStatus || 'Active',
                        role: 'staff',
                        passportPhoto: editPassportPhoto || undefined,
                        emergencyContactName: editEmergencyName.trim() || undefined,
                        emergencyContactPhone: editEmergencyPhone.trim() || undefined,
                        address: editAddress.trim() || undefined,
                        bloodGroup: editBloodGroup.trim() || undefined,
                        assignedClasses: editAssignedClasses,
                        assignedSubjects: editAssignedSubjects,
                        signature: editSignature || undefined,
                        lastIdCardEditAt: staffProfile?.lastIdCardEditAt || (staffUser as any).lastIdCardEditAt,
                        createdAt: staffProfile?.createdAt || new Date().toISOString()
                      }}
                      schoolName={staffProfile?.orgName || staffProfile?.schoolName || staffUser.schoolName}
                    />
                  </div>
                )}
              </div>

              {/* Modal Footer */}
              <div className="px-6 py-4 bg-slate-50 border-t border-slate-200 flex flex-col sm:flex-row items-center justify-between gap-3 shrink-0">
                <div className="text-[11px] text-slate-500 text-center sm:text-left">
                  🔒 Updates will instantly reflect in both the <strong>Staff Portal</strong> and the <strong>Admin Dashboard</strong> (subject to 24-hour edit security window).
                </div>

                <div className="flex items-center gap-2 w-full sm:w-auto">
                  <button
                    type="button"
                    onClick={() => setShowEditIdModal(false)}
                    disabled={isSavingStaffProfile}
                    className="flex-1 sm:flex-none px-4 py-2.5 bg-slate-200 hover:bg-slate-300 text-slate-700 font-bold text-xs rounded-xl transition cursor-pointer"
                  >
                    Cancel
                  </button>

                  <button
                    type="submit"
                    disabled={isSavingStaffProfile || isCompressingStaffPhoto}
                    className="flex-1 sm:flex-none px-6 py-2.5 bg-slate-900 hover:bg-slate-800 text-amber-400 font-black text-xs rounded-xl shadow-md transition flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
                  >
                    {isSavingStaffProfile ? (
                      <>
                        <RefreshCw className="w-4 h-4 animate-spin" />
                        <span>Saving ID Card...</span>
                      </>
                    ) : (
                      <>
                        <Save className="w-4 h-4" />
                        <span>Save & Sync ID Card</span>
                      </>
                    )}
                  </button>
                </div>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* SIGNATURE CAPTURE MODAL POPUP */}
      {showSignaturePad && (
        <div className="fixed inset-0 bg-slate-950/80 backdrop-blur-xs z-60 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-lg w-full border border-slate-200 shadow-2xl p-6 space-y-4 animate-in fade-in zoom-in-95">
            <div className="flex items-center justify-between border-b pb-3 border-slate-100">
              <div className="flex items-center gap-2">
                <div className="p-2 bg-amber-100 rounded-xl text-amber-900">
                  <PenTool className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="text-sm font-black text-slate-900">Digital Signature Pad</h3>
                  <p className="text-[11px] text-slate-500">Sign with finger, stylus, or mouse to certify your ID card</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowSignaturePad(false)}
                className="text-slate-400 hover:text-slate-700 p-1.5 rounded-lg hover:bg-slate-100 transition cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <SignatureCapture
              initialSignature={editSignature}
              onSave={(sigDataUrl) => {
                setEditSignature(sigDataUrl);
                setShowSignaturePad(false);
              }}
              onCancel={() => setShowSignaturePad(false)}
            />
          </div>
        </div>
      )}

      {/* 24-HOUR EDIT LOCK WARNING MODAL */}
      {showLockWarningModal && (
        <div className="fixed inset-0 bg-slate-950/80 backdrop-blur-xs z-60 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-md w-full border border-slate-200 shadow-2xl overflow-hidden animate-in fade-in zoom-in-95">
            <div className="p-6 bg-linear-to-b from-slate-50 to-white space-y-4">
              <div className="w-12 h-12 rounded-2xl bg-slate-100 border border-slate-300 flex items-center justify-center mx-auto text-slate-700 shadow-xs">
                <Lock className="w-6 h-6" />
              </div>

              <div className="text-center space-y-1.5">
                <h3 className="text-base font-black text-slate-900">
                  24-Hour ID Card Setup Window Expired
                </h3>
                <p className="text-xs text-slate-600 leading-relaxed">
                  Staff members have a 24-hour window upon account creation / issuance to edit and complete their ID card credentials. After 24 hours have elapsed, ID card editing is locked to maintain institutional identity integrity and security.
                </p>
              </div>

              <div className="p-4 bg-slate-100 rounded-xl border border-slate-200 text-center space-y-1">
                <div className="text-[10px] font-black uppercase text-slate-500 tracking-wider">
                  Current ID Card Status
                </div>
                <div className="text-sm font-black font-mono text-slate-900 flex items-center justify-center gap-1.5">
                  <Lock className="w-4 h-4 text-slate-600" />
                  <span>Locked (24-Hour Window Expired)</span>
                </div>
                <div className="text-[10.5px] text-slate-500">
                  Direct self-service editing is no longer available.
                </div>
              </div>

              <div className="p-3 bg-amber-50/80 rounded-xl border border-amber-200/80 text-[11px] text-amber-950 leading-tight space-y-1">
                <p className="font-bold text-amber-900 flex items-center gap-1.5">
                  <span>ℹ️ Need an update or correction?</span>
                </p>
                <p className="text-slate-700">
                  Contact your institution's <strong>Administrator</strong>. Organization Admins have full permissions in the Admin Dashboard to update your credentials directly or grant you a 24-hour edit extension.
                </p>
              </div>

              <button
                type="button"
                onClick={() => setShowLockWarningModal(false)}
                className="w-full py-2.5 bg-slate-900 hover:bg-slate-800 text-white font-bold text-xs rounded-xl shadow-xs transition cursor-pointer"
              >
                I Understand
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

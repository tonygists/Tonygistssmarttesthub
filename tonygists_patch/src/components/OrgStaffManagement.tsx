import React, { useState, useEffect } from 'react';
import { 
  CBTUser, 
  StaffMember, 
  Department, 
  JobPositionRank, 
  PromotionExam, 
  PromotionRecord, 
  TrainingProgram, 
  TrainingModule, 
  CourseAttachment,
  StaffTrainingProgress, 
  Exam, 
  ExamResult, 
  Certificate,
  OrganizationCategory,
  generateStaffIdNumber,
  ALL_EDUCATION_LEVELS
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
  db,
  storage,
  ref,
  uploadBytes,
  getDownloadURL
} from '../firebase';
import { compressAndFormatImage } from '../utils/imageCompressor';
import { saveStaffMember } from '../utils/staffUtils';
import { deleteFromR2 } from '../services/r2-client';
import { StaffIdCard } from './StaffIdCard';
import SignatureCapture from './SignatureCapture';
import { AdminAttendanceManagement } from './admin/AdminAttendanceManagement';
import { AdminLeaveManagement } from './admin/AdminLeaveManagement';
import { 
  Users, 
  Building2, 
  Briefcase, 
  TrendingUp, 
  BookOpen, 
  Award, 
  Plus, 
  Search, 
  Edit, 
  Trash2, 
  Check, 
  X, 
  Filter, 
  FileText, 
  Upload, 
  CheckCircle, 
  XCircle, 
  Clock, 
  ChevronRight, 
  ShieldCheck, 
  UserCheck, 
  UserX, 
  BarChart2, 
  Sparkles, 
  Layers, 
  ExternalLink,
  GraduationCap,
  Camera,
  Image as ImageIcon,
  Shield,
  QrCode,
  CreditCard,
  PenTool,
  RefreshCw,
  Eye,
  Edit3,
  Lock,
  Calendar
} from 'lucide-react';
import { 
  BarChart, 
  Bar, 
  XAxis, 
  YAxis, 
  CartesianGrid, 
  Tooltip, 
  ResponsiveContainer, 
  PieChart, 
  Pie, 
  Cell 
} from 'recharts';
import * as XLSX from 'xlsx';

interface OrgStaffManagementProps {
  adminUser: CBTUser;
  currentOrgCategory: OrganizationCategory;
  onUpdateCategory: (newCategory: OrganizationCategory) => void;
  initialTab?: 'analytics' | 'staff' | 'attendance' | 'leaves' | 'departments' | 'positions' | 'promotions' | 'training' | 'assessor';
  onTabChange?: (tab: 'analytics' | 'staff' | 'attendance' | 'leaves' | 'departments' | 'positions' | 'promotions' | 'training' | 'assessor') => void;
}

const renderSafeString = (val: any, fallback = ''): string => {
  if (val === null || val === undefined) return fallback;
  if (typeof val === 'string') return val;
  if (typeof val.toDate === 'function') {
    try {
      return val.toDate().toLocaleDateString();
    } catch (e) {
      return fallback;
    }
  }
  if (val.seconds) {
    try {
      return new Date(val.seconds * 1000).toLocaleDateString();
    } catch (e) {
      return fallback;
    }
  }
  if (typeof val === 'object') {
    return fallback;
  }
  return String(val);
};

export default function OrgStaffManagement({ 
  adminUser, 
  currentOrgCategory, 
  onUpdateCategory,
  initialTab,
  onTabChange
}: OrgStaffManagementProps) {
  const [activeTab, setActiveTab] = useState<'analytics' | 'staff' | 'attendance' | 'leaves' | 'departments' | 'positions' | 'promotions' | 'training' | 'assessor'>(initialTab || 'analytics');

  useEffect(() => {
    if (initialTab && initialTab !== activeTab) {
      setActiveTab(initialTab);
    }
  }, [initialTab]);

  // Realtime collections
  const [staffList, setStaffList] = useState<StaffMember[]>([]);
  const [departments, setDepartments] = useState<Department[]>([]);
  const [positionsRanks, setPositionsRanks] = useState<JobPositionRank[]>([]);
  const [promotionExams, setPromotionExams] = useState<PromotionExam[]>([]);
  const [promotionRecords, setPromotionRecords] = useState<PromotionRecord[]>([]);
  const [trainings, setTrainings] = useState<TrainingProgram[]>([]);
  const [trainingProgresses, setTrainingProgresses] = useState<StaffTrainingProgress[]>([]);
  const [allExams, setAllExams] = useState<Exam[]>([]);
  const [allResults, setAllResults] = useState<ExamResult[]>([]);

  // Search/Filters
  const [searchQuery, setSearchQuery] = useState('');
  const [deptFilter, setDeptFilter] = useState('ALL');
  const [statusFilter, setStatusFilter] = useState('ALL');

  // Modals
  const [showAddStaffModal, setShowAddStaffModal] = useState(false);
  const [editingStaff, setEditingStaff] = useState<StaffMember | null>(null);
  const [selectedStaffProfile, setSelectedStaffProfile] = useState<StaffMember | null>(null);

  const [showAddDeptModal, setShowAddDeptModal] = useState(false);
  const [editingDept, setEditingDept] = useState<Department | null>(null);

  const [showAddPosModal, setShowAddPosModal] = useState(false);
  const [showAddPromoExamModal, setShowAddPromoExamModal] = useState(false);
  const [showAddTrainingModal, setShowAddTrainingModal] = useState(false);

  // Form States - Staff
  const [staffCustomId, setStaffCustomId] = useState('');
  const [staffName, setStaffName] = useState('');
  const [staffEmail, setStaffEmail] = useState('');
  const [staffPhone, setStaffPhone] = useState('');
  const [staffDeptId, setStaffDeptId] = useState('');
  const [staffPosition, setStaffPosition] = useState('');
  const [staffRank, setStaffRank] = useState('');
  const [staffGrade, setStaffGrade] = useState('');
  const [staffEmpDate, setStaffEmpDate] = useState(new Date().toISOString().split('T')[0]);
  const [staffStatus, setStaffStatus] = useState<'Active' | 'Inactive' | 'On Leave' | 'Terminated'>('Active');
  const [staffPassportPhoto, setStaffPassportPhoto] = useState('');
  const [staffSignature, setStaffSignature] = useState('');
  const [showSignatureModal, setShowSignatureModal] = useState(false);
  const [staffEmergencyName, setStaffEmergencyName] = useState('');
  const [staffEmergencyPhone, setStaffEmergencyPhone] = useState('');
  const [staffAddress, setStaffAddress] = useState('');
  const [staffBloodGroup, setStaffBloodGroup] = useState('');
  const [staffAssignedClasses, setStaffAssignedClasses] = useState<string[]>([]);
  const [staffAssignedSubjects, setStaffAssignedSubjects] = useState<string[]>([]);
  const [subjectInput, setSubjectInput] = useState('');
  const [isCompressingPhoto, setIsCompressingPhoto] = useState(false);
  const [showIdCardModal, setShowIdCardModal] = useState(false);
  const [staffFormTab, setStaffFormTab] = useState<'id_credentials' | 'employment' | 'preview'>('id_credentials');

  // Form States - Department
  const [deptName, setDeptName] = useState('');
  const [deptCode, setDeptCode] = useState('');
  const [deptDesc, setDeptDesc] = useState('');
  const [deptHeadId, setDeptHeadId] = useState('');
  const [isSavingDept, setIsSavingDept] = useState(false);

  // Form States - Position/Rank
  const [posTitle, setPosTitle] = useState('');
  const [posCategory, setPosCategory] = useState<'Position' | 'Rank' | 'Grade Level' | 'Promotion Level'>('Position');
  const [posLevelOrder, setPosLevelOrder] = useState(1);

  // Form States - Promotion Exam
  const [promoTitle, setPromoTitle] = useState('');
  const [promoDesc, setPromoDesc] = useState('');
  const [promoDeptId, setPromoDeptId] = useState('');
  const [promoEligiblePos, setPromoEligiblePos] = useState('');
  const [promoEligibleRank, setPromoEligibleRank] = useState('');
  const [promoTargetPos, setPromoTargetPos] = useState('');
  const [promoExamId, setPromoExamId] = useState('');
  const [promoPassMark, setPromoPassMark] = useState(60);
  const [promoDuration, setPromoDuration] = useState(30);
  const [promoMaxAttempts, setPromoMaxAttempts] = useState(2);

  // Form States - Training Program & Course Details Management
  const [editingTraining, setEditingTraining] = useState<TrainingProgram | null>(null);
  const [trTitle, setTrTitle] = useState('');
  const [trDesc, setTrDesc] = useState('');
  const [trCategory, setTrCategory] = useState('Digital Marketing');
  const [trDeptId, setTrDeptId] = useState('');
  const [trReqs, setTrReqs] = useState('Completion of all modules & final assessment');
  const [trModules, setTrModules] = useState<TrainingModule[]>([]);

  // Module Editor Sub-Form States
  const [selectedModuleIndex, setSelectedModuleIndex] = useState<number | null>(null);
  const [modTitle, setModTitle] = useState('');
  const [modDesc, setModDesc] = useState('');
  const [modContentType, setModContentType] = useState<'video' | 'pdf' | 'doc' | 'text' | 'link'>('pdf');
  const [modContentUrl, setModContentUrl] = useState('');
  const [modContentText, setModContentText] = useState('');
  const [modAttachments, setModAttachments] = useState<CourseAttachment[]>([]);
  const [modExamId, setModExamId] = useState('');
  const [uploadingFile, setUploadingFile] = useState(false);

  const orgId = adminUser.orgId || adminUser.schoolId || 'default_org';

  useEffect(() => {
    // 1. Centralized Staff Listener (loads all staff records from self-signup & admin management)
    const qStaff = query(collection(db, 'staff'));
    const unStaff = onSnapshot(qStaff, (snap) => {
      const list: StaffMember[] = [];
      snap.forEach(d => list.push({ ...d.data() as StaffMember, id: d.id }));
      setStaffList(list);
    });

    // 2. Departments Listener
    const qDept = query(collection(db, 'departments'), where('orgId', '==', orgId));
    const unDept = onSnapshot(qDept, (snap) => {
      const list: Department[] = [];
      snap.forEach(d => list.push({ ...d.data() as Department, id: d.id }));
      setDepartments(list);
    });

    // 3. Positions & Ranks Listener
    const qPos = query(collection(db, 'job_positions'), where('orgId', '==', orgId));
    const unPos = onSnapshot(qPos, (snap) => {
      const list: JobPositionRank[] = [];
      snap.forEach(d => list.push({ ...d.data() as JobPositionRank, id: d.id }));
      setPositionsRanks(list.sort((a,b) => a.levelOrder - b.levelOrder));
    });

    // 4. Promotion Exams
    const qPromoEx = query(collection(db, 'promotion_exams'), where('orgId', '==', orgId));
    const unPromoEx = onSnapshot(qPromoEx, (snap) => {
      const list: PromotionExam[] = [];
      snap.forEach(d => list.push({ ...d.data() as PromotionExam, id: d.id }));
      setPromotionExams(list);
    });

    // 5. Promotion Records
    const qPromoRec = query(collection(db, 'promotion_records'), where('orgId', '==', orgId));
    const unPromoRec = onSnapshot(qPromoRec, (snap) => {
      const list: PromotionRecord[] = [];
      snap.forEach(d => list.push({ ...d.data() as PromotionRecord, id: d.id }));
      setPromotionRecords(list);
    });

    // 6. Trainings Listener with Auto-Seed for Digital Marketing
    const qTr = query(collection(db, 'trainings'), where('orgId', '==', orgId));
    const unTr = onSnapshot(qTr, (snap) => {
      const list: TrainingProgram[] = [];
      snap.forEach(d => list.push({ ...d.data() as TrainingProgram, id: d.id }));
      setTrainings(list);

      // Auto Seed Digital Marketing course if no training programs exist yet
      if (snap.empty) {
        const defaultDigitalMarketing: TrainingProgram = {
          id: 'tr_digital_marketing',
          orgId,
          title: 'Digital Marketing & Growth Strategy',
          description: 'Comprehensive professional training course covering Digital Marketing strategy, SEO, Social Media Campaigns, Content Creation, and Google Analytics.',
          category: 'Digital Marketing',
          departmentName: 'All Departments',
          completionRequirements: 'Complete all course modules and attached learning documents, then pass the post-training assessment test.',
          isActive: true,
          createdAt: new Date().toISOString(),
          modules: [
            {
              id: 'dm_mod_1',
              title: 'Module 1: Foundations of Digital Marketing & Brand Identity',
              description: 'Introduction to online marketing channels, audience personas, digital brand identity, and customer acquisition funnels.',
              contentType: 'text',
              contentText: 'Welcome to Module 1 of Digital Marketing!\n\nCore Topics Covered:\n1. Digital Channel Overview (SEO, SEM, Social, Email, Influencer)\n2. Defining Target Buyer Personas & Market Positioning\n3. Constructing High-Converting Digital Marketing Funnels\n\nPlease download and review the attached course materials below.',
              attachments: [
                {
                  id: 'att_dm_1',
                  fileName: 'Digital_Marketing_Master_Syllabus.pdf',
                  fileType: 'pdf',
                  fileUrl: 'https://www.w3.org/WAI/ER/tests/xhtml/testfiles/resources/pdf/dummy.pdf',
                  fileSize: '1.4 MB',
                  uploadedAt: new Date().toISOString()
                }
              ]
            },
            {
              id: 'dm_mod_2',
              title: 'Module 2: Social Media Content Strategy & Viral Campaigns',
              description: 'Planning, designing, and executing engaging social media campaigns on Facebook, Instagram, LinkedIn, TikTok, and YouTube.',
              contentType: 'video',
              contentUrl: 'https://www.youtube.com/watch?v=nU-IIXBWlS4',
              contentText: 'Watch the video lesson above on social media algorithm optimization and review the content calendar template attachment.',
              attachments: [
                {
                  id: 'att_dm_2',
                  fileName: 'Social_Media_Campaign_Planner.docx',
                  fileType: 'doc',
                  fileUrl: 'data:application/msword;base64,0M8R4KGxGuEAAAAAAAAAAAAAAAAAAAAAPgADAP7/CQAGAAAAAAAAAAAA...',
                  fileSize: '520 KB',
                  uploadedAt: new Date().toISOString()
                }
              ]
            },
            {
              id: 'dm_mod_3',
              title: 'Module 3: Search Engine Optimization (SEO) & Google Analytics',
              description: 'Mastering keyword research, on-page SEO, backlink strategy, and measuring web conversion metrics.',
              contentType: 'pdf',
              contentUrl: 'https://www.w3.org/WAI/ER/tests/xhtml/testfiles/resources/pdf/dummy.pdf',
              contentText: 'Download the comprehensive SEO & Google Analytics guide below to complete this module.',
              attachments: [
                {
                  id: 'att_dm_3',
                  fileName: 'SEO_and_Analytics_Guide.pdf',
                  fileType: 'pdf',
                  fileUrl: 'https://www.w3.org/WAI/ER/tests/xhtml/testfiles/resources/pdf/dummy.pdf',
                  fileSize: '2.8 MB',
                  uploadedAt: new Date().toISOString()
                }
              ]
            }
          ]
        };
        setDoc(doc(db, 'trainings', 'tr_digital_marketing'), defaultDigitalMarketing).catch(console.error);
      }
    });

    // 7. Training Progress
    const qTrProg = query(collection(db, 'training_progress'), where('orgId', '==', orgId));
    const unTrProg = onSnapshot(qTrProg, (snap) => {
      const list: StaffTrainingProgress[] = [];
      snap.forEach(d => list.push({ ...d.data() as StaffTrainingProgress, id: d.id }));
      setTrainingProgresses(list);
    });

    // 8. Core Exams
    const qExams = collection(db, 'exams');
    const unExams = onSnapshot(qExams, (snap) => {
      const list: Exam[] = [];
      snap.forEach(d => list.push({ ...d.data() as Exam, id: d.id }));
      setAllExams(list);
    });

    // 9. Core Results
    const qResults = collection(db, 'results');
    const unResults = onSnapshot(qResults, (snap) => {
      const list: ExamResult[] = [];
      snap.forEach(d => list.push({ ...d.data() as ExamResult, id: d.id }));
      setAllResults(list);
    });

    return () => {
      unStaff(); unDept(); unPos(); unPromoEx(); unPromoRec(); unTr(); unTrProg(); unExams(); unResults();
    };
  }, [orgId]);

  // Handle staff photo compression & selection
  const handlePhotoFileSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    try {
      setIsCompressingPhoto(true);
      const compressedDataUrl = await compressAndFormatImage(file, {
        maxWidth: 400,
        maxHeight: 500,
        quality: 0.82,
        format: 'image/jpeg'
      });
      setStaffPassportPhoto(compressedDataUrl);
    } catch (err: any) {
      alert(err.message || 'Failed to process image file.');
    } finally {
      setIsCompressingPhoto(false);
    }
  };

  const handleOpenEditStaff = (st: StaffMember, initialTab: 'id_credentials' | 'employment' | 'preview' = 'id_credentials') => {
    setEditingStaff(st);
    setStaffCustomId(st.staffId || '');
    setStaffName(st.fullName || '');
    setStaffEmail(st.email || '');
    setStaffPhone(st.phone || '');
    setStaffPassportPhoto(st.passportPhoto || '');
    setStaffSignature(st.signature || '');
    setStaffEmergencyName(st.emergencyContactName || '');
    setStaffEmergencyPhone(st.emergencyContactPhone || '');
    setStaffAddress(st.address || '');
    setStaffBloodGroup(st.bloodGroup || '');
    setStaffDeptId(st.departmentId || '');
    setStaffPosition(st.jobPosition || '');
    setStaffRank(st.rank || '');
    setStaffGrade(st.gradeLevel || '');
    setStaffEmpDate(st.employmentDate || new Date().toISOString().split('T')[0]);
    setStaffStatus(st.employmentStatus || 'Active');
    setStaffAssignedClasses(st.assignedClasses || []);
    setStaffAssignedSubjects(st.assignedSubjects || []);
    setStaffFormTab(initialTab);
    setShowAddStaffModal(true);
  };

  // Create or Update Staff
  const handleSaveStaff = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!staffName.trim() || !staffEmail.trim()) {
      alert('Please fill in Staff Name and Email.');
      return;
    }

    try {
      const selectedDept = departments.find(d => d.id === staffDeptId);
      const emailLower = staffEmail.toLowerCase().trim();
      const docId = editingStaff?.uid || editingStaff?.id || ('stf_' + Math.random().toString(36).substring(2, 10));

      const savedStaff = await saveStaffMember(
        db,
        {
          uid: docId,
          fullName: staffName.trim(),
          email: emailLower,
          phone: staffPhone.trim(),
          departmentId: staffDeptId,
          departmentName: selectedDept?.name || 'General Staff',
          position: staffPosition || 'Staff Member',
          jobPosition: staffPosition || 'Staff Member',
          staffId: staffCustomId.trim() || editingStaff?.staffId,
          status: staffStatus || 'Active',
          employmentStatus: staffStatus as any || 'Active',
          orgId,
          orgName: adminUser.schoolName || adminUser.orgName || 'Organization',
          rank: staffRank || 'Junior',
          gradeLevel: staffGrade || 'Level 1',
          employmentDate: staffEmpDate,
          passportPhoto: staffPassportPhoto || undefined,
          signature: staffSignature || undefined,
          emergencyContactName: staffEmergencyName.trim() || undefined,
          emergencyContactPhone: staffEmergencyPhone.trim() || undefined,
          address: staffAddress.trim() || undefined,
          bloodGroup: staffBloodGroup.trim() || undefined,
          assignedClasses: staffAssignedClasses,
          assignedSubjects: staffAssignedSubjects
        },
        'admin'
      );

      if (selectedStaffProfile && selectedStaffProfile.id === savedStaff.id) {
        setSelectedStaffProfile({ ...savedStaff });
      }

      setShowAddStaffModal(false);
      setEditingStaff(null);
      resetStaffForm();
      alert(`Staff record and ID Card details for ${staffName.trim()} saved successfully!`);
    } catch (err: any) {
      console.error('Error saving staff:', err);
      alert('Failed to save staff record: ' + (err?.message || 'Unknown error'));
    }
  };

  const resetStaffForm = () => {
    setStaffCustomId(generateStaffIdNumber(staffList.length + 1));
    setStaffName('');
    setStaffEmail('');
    setStaffPhone('');
    setStaffPassportPhoto('');
    setStaffSignature('');
    setStaffEmergencyName('');
    setStaffEmergencyPhone('');
    setStaffAddress('');
    setStaffBloodGroup('');
    setStaffDeptId('');
    setStaffPosition('');
    setStaffRank('');
    setStaffGrade('');
    setStaffEmpDate(new Date().toISOString().split('T')[0]);
    setStaffStatus('Active');
    setStaffAssignedClasses([]);
    setStaffAssignedSubjects([]);
    setSubjectInput('');
    setStaffFormTab('id_credentials');
  };

  // Bulk CSV Import Staff
  const handleBulkImportStaff = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = async (evt) => {
      try {
        const bstr = evt.target?.result;
        const wb = XLSX.read(bstr, { type: 'binary' });
        const wsName = wb.SheetNames[0];
        const ws = wb.Sheets[wsName];
        const rows: any[] = XLSX.utils.sheet_to_json(ws);

        for (const r of rows) {
          const name = r['Full Name'] || r['Name'] || r['fullName'];
          const email = r['Email'] || r['Email Address'] || r['email'];
          if (!name || !email) continue;

          const emailLower = String(email).toLowerCase().trim();
          const docId = 'stf_' + Math.random().toString(36).substring(2, 10);

          await saveStaffMember(
            db,
            {
              uid: docId,
              fullName: String(name).trim(),
              email: emailLower,
              phone: r['Phone'] ? String(r['Phone']) : '',
              departmentName: r['Department'] ? String(r['Department']) : 'General Staff',
              position: r['Position'] ? String(r['Position']) : 'Staff Member',
              jobPosition: r['Position'] ? String(r['Position']) : 'Staff Member',
              rank: r['Rank'] ? String(r['Rank']) : 'Junior',
              gradeLevel: r['Grade'] ? String(r['Grade']) : 'Level 1',
              staffId: r['Staff ID'] || undefined,
              status: 'active',
              orgId,
              orgName: adminUser.schoolName || 'Organization'
            },
            'admin'
          );
        }

        alert('Bulk staff import completed successfully!');
      } catch (err) {
        console.error('CSV import error:', err);
        alert('Failed to parse spreadsheet file.');
      }
    };
    reader.readAsBinaryString(file);
  };

  // Toggle Staff Status (Active/Inactive)
  const handleToggleStaffStatus = async (staff: StaffMember) => {
    try {
      const newStatus = staff.employmentStatus === 'Active' ? 'Inactive' : 'Active';
      await updateDoc(doc(db, 'staff', staff.id), { employmentStatus: newStatus });
      if (staff.uid) {
        await updateDoc(doc(db, 'users', staff.uid), { employmentStatus: newStatus }).catch(() => {});
      }
    } catch (err) {
      console.error('Error toggling staff status:', err);
    }
  };

  // Delete Staff Profile Record
  const handleDeleteStaff = async (st: StaffMember) => {
    if (!confirm(`Are you sure you want to permanently delete staff profile for ${renderSafeString(st.fullName) || 'this staff member'}? This will also remove their credentials and cannot be undone.`)) {
      return;
    }
    try {
      const r2Keys = new Set<string>();
      const collectKey = (val?: string) => {
        if (!val) return;
        if (val.startsWith('/api/r2/file/')) {
          r2Keys.add(val.replace(/^\/api\/r2\/file\//, '').split('?')[0]);
        } else if (!val.startsWith('data:') && !val.startsWith('http')) {
          r2Keys.add(val.replace(/^\/+/, ''));
        }
      };
      if (st.passportPhotoMetadata?.objectKey) r2Keys.add(st.passportPhotoMetadata.objectKey);
      if (st.signatureMetadata?.objectKey) r2Keys.add(st.signatureMetadata.objectKey);
      collectKey(st.passportPhoto);
      collectKey(st.signature);

      await deleteDoc(doc(db, 'staff', st.id));
      await deleteDoc(doc(db, 'users', st.id)).catch(() => {});
      if (r2Keys.size > 0) {
        await Promise.allSettled(Array.from(r2Keys).map((key) => deleteFromR2(key).catch(() => false)));
      }
      alert(`✓ Staff profile for ${renderSafeString(st.fullName) || 'Staff'} deleted successfully.`);
    } catch (err: any) {
      console.error("Error deleting staff profile:", err);
      alert("Failed to delete staff profile: " + err.message);
    }
  };

  // Save Department
  const handleSaveDept = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!deptName.trim()) return;

    setIsSavingDept(true);
    try {
      const headStaff = staffList.find(s => s.id === deptHeadId);
      const docId = editingDept ? editingDept.id : ('dept_' + Math.random().toString(36).substring(2, 9));

      const payload: Department = {
        id: docId,
        orgId: orgId || 'default_org',
        name: deptName.trim(),
        code: deptCode.trim().toUpperCase() || deptName.substring(0, 3).toUpperCase(),
        description: deptDesc ? deptDesc.trim() : '',
        headStaffId: deptHeadId || '',
        headStaffName: headStaff?.fullName || '',
        createdAt: editingDept?.createdAt || new Date().toISOString()
      };

      await setDoc(doc(db, 'departments', docId), payload, { merge: true });
      setShowAddDeptModal(false);
      setEditingDept(null);
      setDeptName(''); setDeptCode(''); setDeptDesc(''); setDeptHeadId('');
    } catch (err: any) {
      console.error('Error saving department:', err);
      alert('Failed to save department: ' + (err.message || 'Unknown error'));
    } finally {
      setIsSavingDept(false);
    }
  };

  // Save Job Position / Rank
  const handleSavePos = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!posTitle.trim()) return;

    try {
      const docId = 'pos_' + Math.random().toString(36).substring(2, 9);
      const payload: JobPositionRank = {
        id: docId,
        orgId,
        title: posTitle.trim(),
        category: posCategory,
        levelOrder: Number(posLevelOrder),
        createdAt: new Date().toISOString()
      };

      await setDoc(doc(db, 'job_positions', docId), payload);
      setShowAddPosModal(false);
      setPosTitle(''); setPosLevelOrder(1);
    } catch (err) {
      console.error('Error saving position:', err);
    }
  };

  // Save Promotion Exam
  const handleSavePromoExam = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!promoTitle.trim()) return;

    try {
      const selectedDept = departments.find(d => d.id === promoDeptId);
      const docId = 'promo_ex_' + Math.random().toString(36).substring(2, 9);

      const payload: PromotionExam = {
        id: docId,
        orgId,
        title: promoTitle.trim(),
        description: promoDesc.trim(),
        departmentId: promoDeptId,
        departmentName: selectedDept?.name || 'All Departments',
        eligiblePosition: promoEligiblePos,
        eligibleRank: promoEligibleRank,
        targetPromotionPosition: promoTargetPos || 'Senior Manager',
        examId: promoExamId,
        questionsCount: 20,
        durationMinutes: Number(promoDuration),
        passMark: Number(promoPassMark),
        maxAttempts: Number(promoMaxAttempts),
        randomizeQuestions: true,
        randomizeAnswers: true,
        showResultImmediately: true,
        requireAdminApproval: true,
        isActive: true,
        createdAt: new Date().toISOString()
      };

      await setDoc(doc(db, 'promotion_exams', docId), payload);
      setShowAddPromoExamModal(false);
      setPromoTitle(''); setPromoDesc(''); setPromoTargetPos('');
    } catch (err) {
      console.error('Error saving promotion exam:', err);
    }
  };

  // Approve Promotion Action
  const handleApprovePromotion = async (record: PromotionRecord) => {
    if (!confirm(`Approve promotion for ${record.staffName} to position "${record.targetPosition}"?`)) return;

    try {
      // 1. Update promotion record status
      await updateDoc(doc(db, 'promotion_records', record.id), {
        status: 'Approved',
        approvedBy: adminUser.email,
        approvedAt: new Date().toISOString()
      });

      // 2. Find and update the staff member's position and rank in 'staff' collection
      const staffRef = doc(db, 'staff', record.staffUid);
      await updateDoc(staffRef, {
        jobPosition: record.targetPosition,
        updatedAt: new Date().toISOString()
      }).catch(() => {});

      // 3. Update 'users' collection record if present
      await updateDoc(doc(db, 'users', record.staffUid), {
        jobPosition: record.targetPosition
      }).catch(() => {});

      alert(`Successfully promoted ${record.staffName} to ${record.targetPosition}!`);
    } catch (err) {
      console.error('Error approving promotion:', err);
      alert('Failed to approve promotion.');
    }
  };

  // Course and Module Management Handlers
  const openEditTrainingModal = (training?: TrainingProgram) => {
    if (training) {
      setEditingTraining(training);
      setTrTitle(training.title);
      setTrDesc(training.description || '');
      setTrCategory(training.category || 'Digital Marketing');
      setTrDeptId(training.departmentId || '');
      setTrReqs(training.completionRequirements || 'Completion of all course modules & assessment');
      setTrModules(training.modules || []);
    } else {
      setEditingTraining(null);
      setTrTitle('');
      setTrDesc('');
      setTrCategory('Digital Marketing');
      setTrDeptId('');
      setTrReqs('Completion of all course modules & assessment');
      setTrModules([]);
    }
    // Reset module editor sub-form
    setSelectedModuleIndex(null);
    setModTitle('');
    setModDesc('');
    setModContentType('pdf');
    setModContentUrl('');
    setModContentText('');
    setModAttachments([]);
    setModExamId('');
    setShowAddTrainingModal(true);
  };

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;

    setUploadingFile(true);
    Array.from(files).forEach(async (file: File) => {
      let fType: 'pdf' | 'doc' | 'image' | 'video' | 'other' = 'other';
      const nameLower = file.name.toLowerCase();
      if (file.type.includes('pdf') || nameLower.endsWith('.pdf')) {
        fType = 'pdf';
      } else if (file.type.includes('word') || nameLower.endsWith('.doc') || nameLower.endsWith('.docx') || nameLower.endsWith('.ppt') || nameLower.endsWith('.pptx')) {
        fType = 'doc';
      } else if (file.type.includes('image') || nameLower.endsWith('.jpg') || nameLower.endsWith('.jpeg') || nameLower.endsWith('.png')) {
        fType = 'image';
      } else if (file.type.includes('video') || nameLower.endsWith('.mp4') || nameLower.endsWith('.mov')) {
        fType = 'video';
      }

      let szStr = (file.size / 1024).toFixed(1) + ' KB';
      if (file.size > 1024 * 1024) {
        szStr = (file.size / (1024 * 1024)).toFixed(1) + ' MB';
      }

      const programId = editingTraining?.id || 'general';
      const storageKey = `learning-materials/${programId}/${file.name.replace(/[^a-zA-Z0-9_\-\.]/g, '_')}`;

      try {
        const fileRef = ref(storage, storageKey);
        const uploadSnapshot = await uploadBytes(fileRef, file, {
          contentType: file.type
        });
        const fileUrl = await getDownloadURL(uploadSnapshot.ref);

        const newAttachment: CourseAttachment = {
          id: 'att_' + Math.random().toString(36).substring(2, 9),
          fileName: file.name,
          fileType: fType,
          fileUrl,
          fileSize: szStr,
          uploadedAt: new Date().toISOString(),
          storageProvider: 'cloudflare-r2',
          objectKey: storageKey
        };

        setModAttachments((prev) => [...prev, newAttachment]);
        if (!modContentUrl) {
          setModContentUrl(fileUrl);
        }
      } catch (uploadErr: any) {
        console.error('R2 material upload error:', uploadErr);
        alert(`Failed to upload "${file.name}" to Cloudflare R2: ${uploadErr?.message || 'Storage error'}`);
      } finally {
        setUploadingFile(false);
      }
    });
  };

  const handleSaveModuleToCourse = () => {
    if (!modTitle.trim()) {
      alert('Please enter a module title.');
      return;
    }

    const newModule: TrainingModule = {
      id: selectedModuleIndex !== null && trModules[selectedModuleIndex]?.id
        ? trModules[selectedModuleIndex].id
        : 'mod_' + Math.random().toString(36).substring(2, 9),
      title: modTitle.trim(),
      description: modDesc.trim(),
      contentType: modContentType,
      contentUrl: modContentUrl,
      contentText: modContentText,
      attachments: modAttachments,
      assessmentExamId: modExamId
    };

    if (selectedModuleIndex !== null && selectedModuleIndex >= 0) {
      const updated = [...trModules];
      updated[selectedModuleIndex] = newModule;
      setTrModules(updated);
    } else {
      setTrModules([...trModules, newModule]);
    }

    // Reset module subform
    setSelectedModuleIndex(null);
    setModTitle('');
    setModDesc('');
    setModContentType('pdf');
    setModContentUrl('');
    setModContentText('');
    setModAttachments([]);
    setModExamId('');
  };

  const handleEditModuleInList = (index: number) => {
    const mod = trModules[index];
    if (!mod) return;
    setSelectedModuleIndex(index);
    setModTitle(mod.title || '');
    setModDesc(mod.description || '');
    setModContentType(mod.contentType || 'pdf');
    setModContentUrl(mod.contentUrl || '');
    setModContentText(mod.contentText || '');
    setModAttachments(mod.attachments || []);
    setModExamId(mod.assessmentExamId || '');
  };

  const handleDeleteModuleFromCourse = (index: number) => {
    setTrModules(trModules.filter((_, idx) => idx !== index));
    if (selectedModuleIndex === index) {
      setSelectedModuleIndex(null);
      setModTitle('');
      setModDesc('');
      setModAttachments([]);
    }
  };

  const handleDeleteTrainingCourse = async (courseId: string, courseTitle: string) => {
    if (!confirm(`Are you sure you want to delete the course "${courseTitle}"?`)) return;
    try {
      await deleteDoc(doc(db, 'trainings', courseId));
      alert(`Deleted training course "${courseTitle}".`);
    } catch (err) {
      console.error('Error deleting course:', err);
      alert('Failed to delete course.');
    }
  };

  // Save Training Program
  const handleSaveTraining = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!trTitle.trim()) {
      alert('Please provide a course title.');
      return;
    }

    try {
      const selectedDept = departments.find(d => d.id === trDeptId);
      const docId = editingTraining ? editingTraining.id : ('tr_' + Math.random().toString(36).substring(2, 9));

      const payload: TrainingProgram = {
        id: docId,
        orgId,
        title: trTitle.trim(),
        description: trDesc.trim(),
        category: trCategory || 'Digital Marketing',
        departmentId: trDeptId,
        departmentName: selectedDept?.name || 'All Departments',
        modules: trModules,
        completionRequirements: trReqs,
        isActive: true,
        createdAt: editingTraining ? editingTraining.createdAt : new Date().toISOString()
      };

      await setDoc(doc(db, 'trainings', docId), payload);
      setShowAddTrainingModal(false);
      setEditingTraining(null);
      alert(`Successfully saved training course "${trTitle}"!`);
    } catch (err) {
      console.error('Error saving training program:', err);
      alert('Failed to save training course.');
    }
  };

  // Filtered staff
  const filteredStaff = staffList.filter(s => {
    const matchesSearch = !searchQuery || s.fullName.toLowerCase().includes(searchQuery.toLowerCase()) || s.email.toLowerCase().includes(searchQuery.toLowerCase()) || s.staffId.toLowerCase().includes(searchQuery.toLowerCase());
    const matchesDept = deptFilter === 'ALL' || s.departmentId === deptFilter;
    const matchesStatus = statusFilter === 'ALL' || s.employmentStatus === statusFilter;
    return matchesSearch && matchesDept && matchesStatus;
  });

  // Analytics Metrics
  const totalStaffCount = staffList.length;
  const activeStaffCount = staffList.filter(s => s.employmentStatus === 'Active').length;
  const activeTrainingsCount = trainings.length;
  const staffInTrainingCount = new Set(trainingProgresses.map(p => p.staffUid)).size;
  const totalPassedPromotions = promotionRecords.filter(r => r.passed).length;
  const totalExamAttempts = allResults.length;
  const passRatePercentage = totalExamAttempts > 0 ? Math.round((allResults.filter(r => r.passed).length / totalExamAttempts) * 100) : 0;

  // Chart data for Department Performance
  const deptChartData = departments.map(d => {
    const count = staffList.filter(s => s.departmentId === d.id).length;
    return { name: d.name, Staff: count };
  });

  return (
    <div className="space-y-6 font-sans">
      {/* Category Header Banner */}
      <div className="bg-slate-900 text-white p-6 rounded-2xl shadow-sm border border-slate-800 flex flex-col md:flex-row items-start md:items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <span className="bg-amber-500 text-slate-950 font-black text-[10px] uppercase tracking-wider px-2.5 py-0.5 rounded">
              Organization Management Mode
            </span>
            <span className="text-slate-400 text-xs font-mono">&bull; Category: <strong className="text-amber-400">{currentOrgCategory}</strong></span>
          </div>
          <h2 className="text-xl font-black text-white tracking-tight">
            Staff & Professional Assessment Portal
          </h2>
          <p className="text-xs text-slate-300">
            Manage personnel directories, departments, customizable promotion ranks, training courses, and staff performance analytics.
          </p>
        </div>

        {/* Category Switcher Dropdown */}
        <div className="flex items-center gap-2 bg-slate-800 p-2 rounded-xl border border-slate-700 text-xs">
          <Building2 className="h-4 w-4 text-amber-400" />
          <span className="font-bold text-slate-300">Organization Type:</span>
          <select
            value={currentOrgCategory}
            onChange={(e) => onUpdateCategory(e.target.value as OrganizationCategory)}
            className="bg-slate-900 text-white font-bold px-3 py-1.5 rounded-lg border border-slate-700 outline-none text-xs cursor-pointer"
          >
            {[
              'School',
              'Company / Business',
              'Government Agency',
              'Training Institution',
              'Church / Religious Organization',
              'NGO / Non-Profit Organization',
              'Other Organization'
            ].map((cat) => (
              <option key={cat} value={cat}>{cat}</option>
            ))}
          </select>
        </div>
      </div>

      {/* Navigation Sub-Tabs */}
      <div className="flex gap-2 overflow-x-auto pb-2 border-b border-slate-200 no-scrollbar">
        {[
          { id: 'analytics', label: 'Organization Analytics', icon: BarChart2 },
          { id: 'staff', label: 'Staff Directory', icon: Users, badge: totalStaffCount },
          { id: 'attendance', label: 'Attendance & GPS Control', icon: ShieldCheck },
          { id: 'leaves', label: 'Leave Administration', icon: Calendar },
          { id: 'departments', label: 'Departments', icon: Building2, badge: departments.length },
          { id: 'positions', label: 'Positions & Ranks', icon: Briefcase, badge: positionsRanks.length },
          { id: 'promotions', label: 'Promotion Exams', icon: TrendingUp, badge: promotionExams.length },
          { id: 'training', label: 'Learning & Training', icon: BookOpen, badge: trainings.length },
        ].map((tab) => {
          const Icon = tab.icon;
          const isActive = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              onClick={() => {
                setActiveTab(tab.id as any);
                onTabChange?.(tab.id as any);
              }}
              className={`flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs font-bold transition whitespace-nowrap cursor-pointer ${
                isActive
                  ? 'bg-slate-900 text-white shadow-xs'
                  : 'bg-white text-slate-600 hover:bg-slate-100 border border-slate-200'
              }`}
            >
              <Icon className="h-4 w-4" />
              <span>{tab.label}</span>
              {tab.badge !== undefined && (
                <span className={`text-[10px] px-1.5 py-0.2 rounded-full font-black ${
                  isActive ? 'bg-amber-500 text-slate-950' : 'bg-slate-100 text-slate-700'
                }`}>
                  {tab.badge}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {/* TAB: ATTENDANCE & LOCATION CONTROL */}
      {activeTab === 'attendance' && (
        <AdminAttendanceManagement
          adminUser={adminUser}
          staffList={staffList}
        />
      )}

      {/* TAB: LEAVE ADMINISTRATION */}
      {activeTab === 'leaves' && (
        <AdminLeaveManagement
          adminUser={adminUser}
          staffList={staffList}
        />
      )}

      {/* TAB 1: ANALYTICS DASHBOARD */}
      {activeTab === 'analytics' && (
        <div className="space-y-6">
          <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
            <div className="bg-white p-5 rounded-2xl border border-slate-200/80 shadow-xs space-y-2">
              <span className="text-xs font-bold text-slate-500 uppercase">Total Personnel</span>
              <div className="text-2xl font-black text-slate-900">{totalStaffCount}</div>
              <p className="text-[11px] text-emerald-600 font-bold">{activeStaffCount} Active Accounts</p>
            </div>

            <div className="bg-white p-5 rounded-2xl border border-slate-200/80 shadow-xs space-y-2">
              <span className="text-xs font-bold text-slate-500 uppercase">Departments</span>
              <div className="text-2xl font-black text-slate-900">{departments.length}</div>
              <p className="text-[11px] text-slate-500">Operational units</p>
            </div>

            <div className="bg-white p-5 rounded-2xl border border-slate-200/80 shadow-xs space-y-2">
              <span className="text-xs font-bold text-slate-500 uppercase">Active Trainings</span>
              <div className="text-2xl font-black text-slate-900">{activeTrainingsCount}</div>
              <p className="text-[11px] text-blue-600 font-bold">{staffInTrainingCount} Staff Enrolled</p>
            </div>

            <div className="bg-white p-5 rounded-2xl border border-slate-200/80 shadow-xs space-y-2">
              <span className="text-xs font-bold text-slate-500 uppercase">Overall Pass Rate</span>
              <div className="text-2xl font-black text-slate-900">{passRatePercentage}%</div>
              <p className="text-[11px] text-slate-500">{totalExamAttempts} Total Submissions</p>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div className="bg-white p-6 rounded-2xl border border-slate-200/80 shadow-xs space-y-4">
              <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                <Building2 className="h-4 w-4 text-amber-500" />
                <span>Department Staff Distribution</span>
              </h3>
              <div className="h-64 w-full">
                {deptChartData.length === 0 ? (
                  <div className="h-full flex items-center justify-center text-slate-400 text-xs">No department data recorded</div>
                ) : (
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={deptChartData}>
                      <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#f1f5f9" />
                      <XAxis dataKey="name" tick={{ fontSize: 11 }} />
                      <YAxis tick={{ fontSize: 11 }} />
                      <Tooltip />
                      <Bar dataKey="Staff" fill="#0f172a" radius={[6, 6, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                )}
              </div>
            </div>

            <div className="bg-white p-6 rounded-2xl border border-slate-200/80 shadow-xs space-y-4">
              <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                <TrendingUp className="h-4 w-4 text-emerald-600" />
                <span>Promotion Examination Outcomes</span>
              </h3>
              <div className="p-4 bg-slate-50 rounded-xl space-y-3 font-sans text-xs">
                <div className="flex justify-between items-center">
                  <span className="text-slate-600">Total Promotion Exams Created:</span>
                  <span className="font-bold text-slate-900">{promotionExams.length}</span>
                </div>
                <div className="flex justify-between items-center">
                  <span className="text-slate-600">Total Candidate Attempts:</span>
                  <span className="font-bold text-slate-900">{promotionRecords.length}</span>
                </div>
                <div className="flex justify-between items-center">
                  <span className="text-slate-600">Candidates Passed:</span>
                  <span className="font-bold text-emerald-600">{totalPassedPromotions}</span>
                </div>
                <div className="flex justify-between items-center">
                  <span className="text-slate-600">Approved Promotions:</span>
                  <span className="font-bold text-blue-600">{promotionRecords.filter(r => r.status === 'Approved').length}</span>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* TAB 2: STAFF DIRECTORY */}
      {activeTab === 'staff' && (
        <div className="bg-white p-6 rounded-2xl border border-slate-200/80 shadow-xs space-y-4">
          <div className="flex flex-col md:flex-row items-start md:items-center justify-between gap-4 border-b pb-4 border-slate-100">
            <div>
              <h3 className="text-sm font-bold text-slate-900">Personnel & Staff Directory</h3>
              <p className="text-xs text-slate-500">Manage employee accounts, assign positions, and track employment records.</p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <label className="bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-bold px-3 py-2 rounded-xl border border-slate-200 transition cursor-pointer flex items-center gap-1.5">
                <Upload className="h-3.5 w-3.5" />
                <span>Import CSV</span>
                <input type="file" accept=".csv, .xlsx, .xls" onChange={handleBulkImportStaff} className="hidden" />
              </label>

              <button
                onClick={() => {
                  setEditingStaff(null);
                  resetStaffForm();
                  setShowAddStaffModal(true);
                }}
                className="bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold px-3.5 py-2 rounded-xl shadow-xs flex items-center gap-1.5 transition cursor-pointer"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>Add Staff Member</span>
              </button>
            </div>
          </div>

          {/* Search & Filter Controls */}
          <div className="flex flex-col md:flex-row gap-3">
            <div className="relative flex-1">
              <Search className="h-3.5 w-3.5 absolute left-3 top-3 text-slate-400" />
              <input
                type="text"
                placeholder="Search by name, email, or staff ID..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="w-full pl-9 pr-3 py-2 text-xs border border-slate-200 rounded-xl outline-none focus:border-slate-400"
              />
            </div>

            <select
              value={deptFilter}
              onChange={(e) => setDeptFilter(e.target.value)}
              className="p-2 text-xs border border-slate-200 rounded-xl outline-none bg-white"
            >
              <option value="ALL">All Departments</option>
              {departments.map(d => <option key={d.id} value={d.id}>{d.name}</option>)}
            </select>

            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="p-2 text-xs border border-slate-200 rounded-xl outline-none bg-white"
            >
              <option value="ALL">All Statuses</option>
              <option value="Active">Active</option>
              <option value="Inactive">Inactive</option>
              <option value="On Leave">On Leave</option>
              <option value="Terminated">Terminated</option>
            </select>
          </div>

          {/* Table */}
          <div className="overflow-x-auto rounded-xl border border-slate-200">
            <table className="w-full text-left text-xs border-collapse">
              <thead>
                <tr className="bg-slate-50 text-slate-500 font-bold border-b border-slate-200">
                  <th className="p-3">Staff ID</th>
                  <th className="p-3">Full Name</th>
                  <th className="p-3">Email</th>
                  <th className="p-3">Phone</th>
                  <th className="p-3">Department</th>
                  <th className="p-3">Position</th>
                  <th className="p-3">Role</th>
                  <th className="p-3">Status</th>
                  <th className="p-3">Registered</th>
                  <th className="p-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 font-sans">
                {filteredStaff.length === 0 ? (
                  <tr>
                    <td colSpan={10} className="p-8 text-center text-slate-400">
                      No staff members found matching criteria.
                    </td>
                  </tr>
                ) : (
                  filteredStaff.map((st) => (
                    <tr key={st.id} className="hover:bg-slate-50/60">
                      <td className="p-3 font-mono font-bold text-slate-800">{st.staffId}</td>
                      <td className="p-3 font-bold text-slate-900">{st.fullName}</td>
                      <td className="p-3 text-slate-600 font-mono text-[11px]">{st.email}</td>
                      <td className="p-3 text-slate-600 font-mono text-[11px]">{st.phone || 'N/A'}</td>
                      <td className="p-3 font-medium text-slate-700">{st.departmentName || 'General Staff'}</td>
                      <td className="p-3">
                        <span className="font-bold text-slate-800">{st.position || st.jobPosition || 'Staff'}</span>
                        {st.rank && <div className="text-[10px] text-slate-400">{st.rank} &bull; {st.gradeLevel || 'L1'}</div>}
                      </td>
                      <td className="p-3">
                        <span className="bg-slate-100 text-slate-800 text-[10px] font-black uppercase px-2 py-0.5 rounded">
                          {st.role || 'staff'}
                        </span>
                      </td>
                      <td className="p-3">
                        <button
                          onClick={() => handleToggleStaffStatus(st)}
                          className={`inline-flex items-center gap-1 text-[10px] font-black uppercase px-2.5 py-0.5 rounded-full cursor-pointer ${
                            (st.status === 'active' || st.employmentStatus === 'Active') ? 'bg-emerald-100 text-emerald-800' : 'bg-red-100 text-red-800'
                          }`}
                        >
                          {(st.status === 'active' || st.employmentStatus === 'Active') ? <UserCheck className="h-3 w-3" /> : <UserX className="h-3 w-3" />}
                          <span>{st.status || st.employmentStatus || 'Active'}</span>
                        </button>
                      </td>
                      <td className="p-3 text-[11px] text-slate-500 whitespace-nowrap">
                        {st.createdAt ? new Date(st.createdAt).toLocaleDateString() : 'N/A'}
                      </td>
                      <td className="p-3 text-right">
                        <div className="flex items-center justify-end gap-1">
                          <button
                            onClick={() => setSelectedStaffProfile(st)}
                            className="bg-slate-100 hover:bg-slate-200 text-slate-800 font-bold px-2 py-1 rounded-lg text-[11px] transition inline-flex items-center gap-1 cursor-pointer"
                            title="View Staff Profile & Badge"
                          >
                            <Eye className="w-3 h-3 text-slate-600" />
                            <span>View</span>
                          </button>
                          <button
                            onClick={() => handleOpenEditStaff(st)}
                            className="bg-amber-50 hover:bg-amber-100 text-amber-900 border border-amber-200/80 font-bold px-2 py-1 rounded-lg text-[11px] transition inline-flex items-center gap-1 cursor-pointer"
                            title="Edit Staff ID Card & Details"
                          >
                            <CreditCard className="w-3 h-3 text-amber-700" />
                            <span>ID</span>
                          </button>
                          <button
                            onClick={() => handleOpenEditStaff(st)}
                            className="bg-slate-100 hover:bg-slate-200 text-slate-800 p-1.5 rounded-lg transition cursor-pointer"
                            title="Edit Staff Record"
                          >
                            <Edit className="h-3.5 w-3.5" />
                          </button>
                          <button
                            onClick={() => handleDeleteStaff(st)}
                            className="bg-rose-50 hover:bg-rose-100 text-rose-600 p-1.5 rounded-lg transition cursor-pointer"
                            title="Delete Staff Record"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB 3: DEPARTMENTS */}
      {activeTab === 'departments' && (
        <div className="bg-white p-6 rounded-2xl border border-slate-200/80 shadow-xs space-y-4">
          <div className="flex items-center justify-between border-b pb-4 border-slate-100">
            <div>
              <h3 className="text-sm font-bold text-slate-900">Department Management</h3>
              <p className="text-xs text-slate-500">Define operational units, assign heads of departments, and track personnel headcount.</p>
            </div>
            <button
              onClick={() => {
                setEditingDept(null);
                setDeptName(''); setDeptCode(''); setDeptDesc(''); setDeptHeadId('');
                setShowAddDeptModal(true);
              }}
              className="bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold px-3.5 py-2 rounded-xl shadow-xs flex items-center gap-1.5 transition cursor-pointer"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>Create Department</span>
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {departments.map((d) => {
              const headCount = staffList.filter(s => s.departmentId === d.id).length;
              return (
                <div key={d.id} className="p-4 rounded-xl border border-slate-200 bg-slate-50/50 space-y-3 flex flex-col justify-between">
                  <div className="space-y-1">
                    <div className="flex items-center justify-between">
                      <span className="text-[10px] font-mono font-bold text-amber-600 bg-amber-100 px-2 py-0.5 rounded">
                        {d.code}
                      </span>
                      <span className="text-xs font-bold text-slate-500">{headCount} Staff Members</span>
                    </div>
                    <h4 className="text-sm font-bold text-slate-900 mt-1">{d.name}</h4>
                    {d.description && <p className="text-xs text-slate-500">{d.description}</p>}
                  </div>

                  <div className="pt-2 border-t border-slate-200 flex items-center justify-between text-xs text-slate-600">
                    <span>Head: <strong>{d.headStaffName || 'Unassigned'}</strong></span>
                    <button
                      onClick={async () => {
                        if (confirm(`Delete department ${d.name}?`)) {
                          await deleteDoc(doc(db, 'departments', d.id));
                        }
                      }}
                      className="text-red-500 hover:text-red-700 p-1"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* TAB 4: POSITIONS & RANKS */}
      {activeTab === 'positions' && (
        <div className="bg-white p-6 rounded-2xl border border-slate-200/80 shadow-xs space-y-4">
          <div className="flex items-center justify-between border-b pb-4 border-slate-100">
            <div>
              <h3 className="text-sm font-bold text-slate-900">Job Positions & Progression Ranks</h3>
              <p className="text-xs text-slate-500">Define career ladders and promotion levels (Junior Staff → Senior Staff → Supervisor → Manager → Director).</p>
            </div>
            <button
              onClick={() => setShowAddPosModal(true)}
              className="bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold px-3.5 py-2 rounded-xl shadow-xs flex items-center gap-1.5 transition cursor-pointer"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>Add Position / Rank</span>
            </button>
          </div>

          <div className="overflow-x-auto rounded-xl border border-slate-200">
            <table className="w-full text-left text-xs border-collapse">
              <thead>
                <tr className="bg-slate-50 text-slate-500 font-bold border-b border-slate-200">
                  <th className="p-3">Rank Level</th>
                  <th className="p-3">Title / Designation</th>
                  <th className="p-3">Category</th>
                  <th className="p-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 font-sans">
                {positionsRanks.map((pr) => (
                  <tr key={pr.id} className="hover:bg-slate-50/60">
                    <td className="p-3 font-mono font-bold text-slate-800">Level {pr.levelOrder}</td>
                    <td className="p-3 font-bold text-slate-900">{pr.title}</td>
                    <td className="p-3">
                      <span className="bg-blue-100 text-blue-800 text-[10px] font-bold px-2 py-0.5 rounded">
                        {pr.category}
                      </span>
                    </td>
                    <td className="p-3 text-right">
                      <button
                        onClick={async () => {
                          if (confirm(`Delete ${pr.title}?`)) {
                            await deleteDoc(doc(db, 'job_positions', pr.id));
                          }
                        }}
                        className="text-red-500 hover:text-red-700 p-1"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB 5: PROMOTION EXAMS & RECOMMENDATIONS */}
      {activeTab === 'promotions' && (
        <div className="space-y-6">
          <div className="bg-white p-6 rounded-2xl border border-slate-200/80 shadow-xs space-y-4">
            <div className="flex items-center justify-between border-b pb-4 border-slate-100">
              <div>
                <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                  <TrendingUp className="h-4 w-4 text-emerald-600" />
                  <span>Promotion Examinations Board</span>
                </h3>
                <p className="text-xs text-slate-500">Configure promotion criteria and generate candidate recommendation matrices.</p>
              </div>
              <button
                onClick={() => setShowAddPromoExamModal(true)}
                className="bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold px-3.5 py-2 rounded-xl shadow-xs flex items-center gap-1.5 transition cursor-pointer"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>Create Promotion Exam</span>
              </button>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {promotionExams.map((pe) => (
                <div key={pe.id} className="p-4 rounded-xl border border-slate-200 bg-slate-50/50 space-y-2">
                  <span className="text-[10px] font-black uppercase text-emerald-700 bg-emerald-100 px-2 py-0.5 rounded">
                    Target: {pe.targetPromotionPosition}
                  </span>
                  <h4 className="text-sm font-bold text-slate-900 mt-1">{pe.title}</h4>
                  <p className="text-xs text-slate-500">{pe.description}</p>
                  <div className="text-[11px] text-slate-600 font-mono space-y-0.5 pt-1">
                    <div>Pass Mark: <strong>{pe.passMark}%</strong></div>
                    <div>Department: <strong>{pe.departmentName}</strong></div>
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Promotion Recommendations & Approval Section */}
          <div className="bg-white p-6 rounded-2xl border border-slate-200/80 shadow-xs space-y-4">
            <h3 className="text-sm font-bold text-slate-900">Promotion Recommendations & Approval Queue</h3>
            <p className="text-xs text-slate-500">Review candidates who completed promotion exams and officially approve rank advancement.</p>

            <div className="overflow-x-auto rounded-xl border border-slate-200">
              <table className="w-full text-left text-xs border-collapse">
                <thead>
                  <tr className="bg-slate-50 text-slate-500 font-bold border-b border-slate-200">
                    <th className="p-3">Staff Name & ID</th>
                    <th className="p-3">Department</th>
                    <th className="p-3">Current vs Target Position</th>
                    <th className="p-3">Score & %</th>
                    <th className="p-3">Approval Status</th>
                    <th className="p-3 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 font-sans">
                  {promotionRecords.length === 0 ? (
                    <tr><td colSpan={6} className="p-6 text-center text-slate-400">No promotion examination records submitted yet.</td></tr>
                  ) : (
                    promotionRecords.map((pr) => (
                      <tr key={pr.id} className="hover:bg-slate-50/60">
                        <td className="p-3 font-bold text-slate-900">{pr.staffName} <span className="font-mono text-slate-400 font-normal">({pr.staffIdNum})</span></td>
                        <td className="p-3 text-slate-600">{pr.departmentName}</td>
                        <td className="p-3">
                          <span className="text-slate-500">{pr.currentPosition}</span> &rarr; <strong className="text-emerald-700">{pr.targetPosition}</strong>
                        </td>
                        <td className="p-3 font-mono font-bold text-slate-900">{pr.score} ({pr.percentage}%)</td>
                        <td className="p-3">
                          <span className={`text-[10px] font-black uppercase px-2 py-0.5 rounded-full ${
                            pr.status === 'Approved' ? 'bg-emerald-100 text-emerald-800' : 'bg-amber-100 text-amber-800'
                          }`}>
                            {pr.status}
                          </span>
                        </td>
                        <td className="p-3 text-right">
                          {pr.status !== 'Approved' && (
                            <button
                              onClick={() => handleApprovePromotion(pr)}
                              className="bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs px-3 py-1.5 rounded-lg shadow-xs cursor-pointer transition"
                            >
                              Approve Promotion
                            </button>
                          )}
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

      {/* TAB 6: LEARNING & TRAINING */}
      {activeTab === 'training' && (
        <div className="bg-white p-6 rounded-2xl border border-slate-200/80 shadow-xs space-y-5">
          <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 border-b pb-4 border-slate-100">
            <div>
              <h3 className="text-base font-black text-slate-900">Professional Learning & Training Courses</h3>
              <p className="text-xs text-slate-500">Manage course titles, modules, PDF/Word documents, video lectures, and staff assessments.</p>
            </div>
            <button
              onClick={() => openEditTrainingModal()}
              className="bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold px-4 py-2.5 rounded-xl shadow-xs flex items-center gap-2 transition cursor-pointer"
            >
              <Plus className="h-4 w-4 text-amber-400" />
              <span>Create New Training Course</span>
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
            {trainings.map((t) => {
              const totalAttachments = (t.modules || []).reduce((acc, m) => acc + (m.attachments?.length || 0), 0);

              return (
                <div key={t.id} className="p-5 rounded-2xl border border-slate-200 bg-white shadow-xs space-y-4 flex flex-col justify-between hover:border-slate-300 transition">
                  <div className="space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="text-[10px] font-black uppercase text-blue-700 bg-blue-50 border border-blue-200/60 px-2.5 py-0.5 rounded-md">
                        {t.category || 'Digital Marketing'}
                      </span>
                      <span className="text-[10px] text-slate-400 font-mono font-bold">
                        {t.modules?.length || 0} Modules
                      </span>
                    </div>

                    <h4 className="text-sm font-black text-slate-900 tracking-tight leading-snug">{t.title}</h4>
                    <p className="text-xs text-slate-500 line-clamp-2 leading-relaxed">{t.description}</p>

                    <div className="flex flex-wrap gap-2 text-[10px] text-slate-600 pt-1">
                      {totalAttachments > 0 && (
                        <span className="bg-slate-100 border border-slate-200 px-2 py-0.5 rounded font-mono font-bold text-slate-700 flex items-center gap-1">
                          <FileText className="h-3 w-3 text-red-500" />
                          <span>{totalAttachments} Attached Docs/Files</span>
                        </span>
                      )}
                      <span className="bg-slate-100 border border-slate-200 px-2 py-0.5 rounded font-mono">
                        Dept: {t.departmentName || 'All Departments'}
                      </span>
                    </div>
                  </div>

                  <div className="pt-3 border-t border-slate-100 flex items-center justify-between gap-2">
                    <button
                      onClick={() => openEditTrainingModal(t)}
                      className="flex-1 bg-slate-900 hover:bg-slate-800 text-white font-bold text-xs py-2 px-3 rounded-xl flex items-center justify-center gap-1.5 transition cursor-pointer"
                    >
                      <Edit className="h-3.5 w-3.5 text-amber-400" />
                      <span>Manage Details & Modules</span>
                    </button>
                    <button
                      onClick={() => handleDeleteTrainingCourse(t.id, t.title)}
                      className="p-2 text-slate-400 hover:text-red-600 hover:bg-red-50 rounded-xl transition cursor-pointer border border-transparent hover:border-red-200"
                      title="Delete Course"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* MODAL 1: ADD / EDIT STAFF */}
      {showAddStaffModal && (
        <div className="fixed inset-0 bg-slate-950/70 backdrop-blur-xs z-50 flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white rounded-2xl max-w-2xl w-full p-6 space-y-4 border border-slate-200 shadow-2xl my-6 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between border-b pb-3 border-slate-100">
              <div>
                <h3 className="text-base font-black text-slate-900 flex items-center gap-2">
                  <CreditCard className="w-5 h-5 text-amber-500" />
                  <span>{editingStaff ? `Edit ID Card & Details: ${editingStaff.fullName}` : 'Register New Staff & Issue ID Card'}</span>
                </h3>
                <p className="text-[11px] text-slate-500 font-medium mt-0.5">
                  Manage badge credentials, photos, digital signatures, roles, and institutional assignments.
                </p>
              </div>
              <button 
                onClick={() => setShowAddStaffModal(false)} 
                className="text-slate-400 hover:text-slate-600 p-1 rounded-lg hover:bg-slate-100 transition cursor-pointer"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {/* Modal Navigation Tabs */}
            <div className="flex border-b border-slate-200 gap-1">
              <button
                type="button"
                onClick={() => setStaffFormTab('id_credentials')}
                className={`flex items-center gap-1.5 px-3.5 py-2 text-xs font-black border-b-2 transition cursor-pointer ${
                  staffFormTab === 'id_credentials'
                    ? 'border-amber-500 text-amber-600'
                    : 'border-transparent text-slate-500 hover:text-slate-900'
                }`}
              >
                <CreditCard className="w-3.5 h-3.5" />
                <span>1. ID Card & Credentials</span>
              </button>
              <button
                type="button"
                onClick={() => setStaffFormTab('employment')}
                className={`flex items-center gap-1.5 px-3.5 py-2 text-xs font-black border-b-2 transition cursor-pointer ${
                  staffFormTab === 'employment'
                    ? 'border-amber-500 text-amber-600'
                    : 'border-transparent text-slate-500 hover:text-slate-900'
                }`}
              >
                <Building2 className="w-3.5 h-3.5" />
                <span>2. Role, Dept & Classes</span>
              </button>
              <button
                type="button"
                onClick={() => setStaffFormTab('preview')}
                className={`flex items-center gap-1.5 px-3.5 py-2 text-xs font-black border-b-2 transition cursor-pointer ${
                  staffFormTab === 'preview'
                    ? 'border-amber-500 text-amber-600'
                    : 'border-transparent text-slate-500 hover:text-slate-900'
                }`}
              >
                <Eye className="w-3.5 h-3.5" />
                <span>3. Live ID Card Preview</span>
              </button>
            </div>

            <form onSubmit={handleSaveStaff} className="space-y-4 text-xs">
              {/* TAB 1: ID CARD & CREDENTIALS */}
              {staffFormTab === 'id_credentials' && (
                <div className="space-y-4">
                  {/* Staff ID Number */}
                  <div className="p-3.5 bg-amber-50/70 border border-amber-200/80 rounded-2xl space-y-2">
                    <label className="font-extrabold text-amber-950 block text-[11px] uppercase tracking-wider">
                      Official Staff ID Number (Printed on Card & QR Code)
                    </label>
                    <div className="flex gap-2 items-center">
                      <input
                        type="text"
                        required
                        value={staffCustomId}
                        onChange={(e) => setStaffCustomId(e.target.value)}
                        placeholder="e.g. STF-2026-001"
                        className="flex-1 p-2.5 bg-white border border-amber-300 rounded-xl font-mono font-black text-slate-900 outline-none text-xs"
                      />
                      <button
                        type="button"
                        onClick={() => setStaffCustomId(generateStaffIdNumber(staffList.length + 1))}
                        className="px-3 py-2.5 bg-amber-200 hover:bg-amber-300 text-amber-950 font-black rounded-xl text-xs flex items-center gap-1 transition cursor-pointer"
                        title="Generate New Unique Staff ID"
                      >
                        <RefreshCw className="w-3.5 h-3.5" />
                        <span>Generate ID</span>
                      </button>
                    </div>
                    <p className="text-[10px] text-amber-800 leading-tight">
                      This ID is encoded inside the security QR code on the back and front of the badge.
                    </p>
                  </div>

                  {/* Profile Photo & Signature Upload Section */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    {/* Profile Photo */}
                    <div className="bg-slate-50 p-3 rounded-2xl border border-slate-200/80 space-y-2">
                      <label className="font-extrabold text-slate-800 block text-[11px] uppercase tracking-wider">
                        Staff Passport Photo
                      </label>
                      <div className="flex items-center gap-3">
                        {staffPassportPhoto ? (
                          <div className="relative group shrink-0">
                            <img 
                              src={staffPassportPhoto} 
                              alt="Staff Preview" 
                              className="w-16 h-20 object-cover rounded-xl border-2 border-slate-300 shadow-xs bg-white"
                              referrerPolicy="no-referrer"
                            />
                            <button
                              type="button"
                              onClick={() => setStaffPassportPhoto('')}
                              className="absolute -top-1.5 -right-1.5 bg-red-600 text-white rounded-full p-1 shadow-md hover:bg-red-700 transition cursor-pointer"
                              title="Remove Photo"
                            >
                              <X className="w-2.5 h-2.5" />
                            </button>
                          </div>
                        ) : (
                          <div className="w-16 h-20 rounded-xl border-2 border-dashed border-slate-300 bg-white flex flex-col items-center justify-center text-slate-400 p-1 text-center shrink-0">
                            <Camera className="w-5 h-5 mb-0.5 text-slate-400" />
                            <span className="text-[7px] font-bold uppercase">No Photo</span>
                          </div>
                        )}

                        <div className="space-y-1.5 flex-1">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <label className="inline-flex items-center gap-1.5 px-2.5 py-1.5 bg-slate-900 hover:bg-slate-800 text-white text-[10.5px] font-bold rounded-xl shadow-xs cursor-pointer transition">
                              <ImageIcon className="w-3 h-3 text-amber-400" />
                              <span>{isCompressingPhoto ? 'Processing...' : 'Choose from Gallery'}</span>
                              <input 
                                type="file" 
                                accept="image/*" 
                                onChange={handlePhotoFileSelect}
                                disabled={isCompressingPhoto}
                                className="hidden" 
                              />
                            </label>

                            <label className="inline-flex items-center gap-1.5 px-2.5 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-800 text-[10.5px] font-bold rounded-xl border border-slate-200 shadow-2xs cursor-pointer transition">
                              <Camera className="w-3 h-3 text-slate-700" />
                              <span>Take Photo</span>
                              <input 
                                type="file" 
                                accept="image/*" 
                                capture="user"
                                onChange={handlePhotoFileSelect}
                                disabled={isCompressingPhoto}
                                className="hidden" 
                              />
                            </label>
                          </div>
                          <p className="text-[9px] text-slate-500 leading-tight">
                            Upload from phone gallery or take photo. Auto-compressed for badge.
                          </p>
                        </div>
                      </div>
                    </div>

                    {/* Digital Signature */}
                    <div className="bg-slate-50 p-3 rounded-2xl border border-slate-200/80 space-y-2">
                      <div className="flex items-center justify-between">
                        <label className="font-extrabold text-slate-800 block text-[11px] uppercase tracking-wider">
                          Digital Signature Line
                        </label>
                        {staffSignature && (
                          <button
                            type="button"
                            onClick={() => setStaffSignature('')}
                            className="text-[10px] text-red-600 font-bold hover:underline cursor-pointer"
                          >
                            Clear
                          </button>
                        )}
                      </div>

                      <div className="flex items-center gap-3">
                        {staffSignature ? (
                          <div className="w-24 h-16 bg-white border border-slate-300 rounded-xl p-1 flex items-center justify-center shadow-2xs shrink-0">
                            <img 
                              src={staffSignature} 
                              alt="Signature Preview" 
                              className="max-h-full max-w-full object-contain"
                            />
                          </div>
                        ) : (
                          <div className="w-24 h-16 rounded-xl border-2 border-dashed border-slate-300 bg-white flex flex-col items-center justify-center text-slate-400 p-1 text-center shrink-0">
                            <span className="text-[7.5px] italic text-slate-400 font-serif">Sign to authorize</span>
                            <span className="text-[7px] font-mono uppercase text-slate-400">No Signature</span>
                          </div>
                        )}

                        <div className="space-y-1 flex-1">
                          <button
                            type="button"
                            onClick={() => setShowSignatureModal(true)}
                            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 bg-amber-500 hover:bg-amber-400 text-slate-950 text-[10.5px] font-black rounded-xl shadow-xs transition cursor-pointer"
                          >
                            <PenTool className="w-3 h-3" />
                            <span>{staffSignature ? 'Edit Signature' : 'Sign on Pad'}</span>
                          </button>
                          <p className="text-[9px] text-slate-500 leading-tight">
                            Signs the official badge.
                          </p>
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* ID Card / Emergency Details */}
                  <div className="bg-slate-50 p-3.5 rounded-2xl border border-slate-200 space-y-3">
                    <span className="font-extrabold text-slate-800 block text-[11px] uppercase tracking-wider">
                      Medical & Emergency Information
                    </span>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label className="font-bold text-slate-700">Blood Group</label>
                        <select
                          value={staffBloodGroup}
                          onChange={(e) => setStaffBloodGroup(e.target.value)}
                          className="w-full p-2.5 border rounded-xl border-slate-200 outline-none mt-1 bg-white text-xs"
                        >
                          <option value="">Select Blood Group</option>
                          <option value="O+">O+</option>
                          <option value="O-">O-</option>
                          <option value="A+">A+</option>
                          <option value="A-">A-</option>
                          <option value="B+">B+</option>
                          <option value="B-">B-</option>
                          <option value="AB+">AB+</option>
                          <option value="AB-">AB-</option>
                        </select>
                      </div>
                      <div>
                        <label className="font-bold text-slate-700">Residential Address</label>
                        <input
                          type="text"
                          value={staffAddress}
                          onChange={(e) => setStaffAddress(e.target.value)}
                          placeholder="e.g. 14 Victoria Island, Lagos"
                          className="w-full p-2.5 border rounded-xl border-slate-200 outline-none mt-1 text-xs bg-white"
                        />
                      </div>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label className="font-bold text-slate-700">Emergency Contact Name</label>
                        <input
                          type="text"
                          value={staffEmergencyName}
                          onChange={(e) => setStaffEmergencyName(e.target.value)}
                          placeholder="e.g. Jane Doe (Spouse)"
                          className="w-full p-2.5 border rounded-xl border-slate-200 outline-none mt-1 text-xs bg-white"
                        />
                      </div>
                      <div>
                        <label className="font-bold text-slate-700">Emergency Contact Phone</label>
                        <input
                          type="text"
                          value={staffEmergencyPhone}
                          onChange={(e) => setStaffEmergencyPhone(e.target.value)}
                          placeholder="+234..."
                          className="w-full p-2.5 border rounded-xl border-slate-200 outline-none mt-1 text-xs bg-white"
                        />
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {/* TAB 2: ROLE, DEPT & CLASSES */}
              {staffFormTab === 'employment' && (
                <div className="space-y-4">
                  <div>
                    <label className="font-bold text-slate-700">Staff Full Name *</label>
                    <input
                      type="text"
                      required
                      value={staffName}
                      onChange={(e) => setStaffName(e.target.value)}
                      placeholder="e.g. Dr. John Doe"
                      className="w-full p-2.5 border rounded-xl border-slate-200 outline-none mt-1 focus:border-slate-400 bg-white"
                    />
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="font-bold text-slate-700">Gmail / Email Address *</label>
                      <input
                        type="email"
                        required
                        value={staffEmail}
                        onChange={(e) => setStaffEmail(e.target.value)}
                        placeholder="john@gmail.com"
                        className="w-full p-2.5 border rounded-xl border-slate-200 outline-none mt-1 focus:border-slate-400 bg-white"
                      />
                      <p className="text-[9px] text-emerald-700 font-medium mt-0.5">
                        ✓ Matched automatically when staff signs up via Google.
                      </p>
                    </div>
                    <div>
                      <label className="font-bold text-slate-700">Phone Number</label>
                      <input
                        type="text"
                        value={staffPhone}
                        onChange={(e) => setStaffPhone(e.target.value)}
                        placeholder="+234..."
                        className="w-full p-2.5 border rounded-xl border-slate-200 outline-none mt-1 bg-white"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="font-bold text-slate-700">Department</label>
                      <select
                        value={staffDeptId}
                        onChange={(e) => setStaffDeptId(e.target.value)}
                        className="w-full p-2.5 border rounded-xl border-slate-200 outline-none mt-1 bg-white"
                      >
                        <option value="">Select Department</option>
                        {departments.map(d => <option key={d.id} value={d.id}>{d.name}</option>)}
                      </select>
                    </div>
                    <div>
                      <label className="font-bold text-slate-700">Job Position</label>
                      <input
                        type="text"
                        value={staffPosition}
                        onChange={(e) => setStaffPosition(e.target.value)}
                        placeholder="e.g. Senior Teacher / Manager"
                        className="w-full p-2.5 border rounded-xl border-slate-200 outline-none mt-1 bg-white"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div>
                      <label className="font-bold text-slate-700">Rank</label>
                      <input
                        type="text"
                        value={staffRank}
                        onChange={(e) => setStaffRank(e.target.value)}
                        placeholder="e.g. Senior"
                        className="w-full p-2.5 border rounded-xl border-slate-200 outline-none mt-1 bg-white"
                      />
                    </div>
                    <div>
                      <label className="font-bold text-slate-700">Grade Level</label>
                      <input
                        type="text"
                        value={staffGrade}
                        onChange={(e) => setStaffGrade(e.target.value)}
                        placeholder="e.g. Level 12"
                        className="w-full p-2.5 border rounded-xl border-slate-200 outline-none mt-1 bg-white"
                      />
                    </div>
                    <div>
                      <label className="font-bold text-slate-700">Employment Status</label>
                      <select
                        value={staffStatus}
                        onChange={(e) => setStaffStatus(e.target.value as any)}
                        className="w-full p-2.5 border rounded-xl border-slate-200 outline-none mt-1 bg-white"
                      >
                        <option value="Active">Active</option>
                        <option value="Inactive">Inactive</option>
                        <option value="On Leave">On Leave</option>
                        <option value="Terminated">Terminated</option>
                      </select>
                    </div>
                  </div>

                  {/* Class & Subject Access Permissions */}
                  <div className="bg-slate-50 p-3.5 rounded-2xl border border-slate-200 space-y-3">
                    <div>
                      <label className="font-extrabold text-slate-800 block text-[11px] uppercase tracking-wider mb-1">
                        Assigned Classes / Levels
                      </label>
                      <div className="max-h-32 overflow-y-auto p-2 bg-white rounded-xl border border-slate-200 space-y-1">
                        {ALL_EDUCATION_LEVELS.map((lvl) => {
                          const isChecked = staffAssignedClasses.includes(lvl);
                          return (
                            <label key={lvl} className="flex items-center gap-2 p-1 hover:bg-slate-50 rounded cursor-pointer text-[11px]">
                              <input
                                type="checkbox"
                                checked={isChecked}
                                onChange={(e) => {
                                  if (e.target.checked) {
                                    setStaffAssignedClasses([...staffAssignedClasses, lvl]);
                                  } else {
                                    setStaffAssignedClasses(staffAssignedClasses.filter(c => c !== lvl));
                                  }
                                }}
                                className="rounded text-slate-900 focus:ring-0"
                              />
                              <span className={isChecked ? 'font-bold text-slate-900' : 'text-slate-600'}>{lvl}</span>
                            </label>
                          );
                        })}
                      </div>
                    </div>

                    <div>
                      <label className="font-extrabold text-slate-800 block text-[11px] uppercase tracking-wider mb-1">
                        Assigned Subjects
                      </label>
                      <div className="flex gap-2">
                        <input
                          type="text"
                          value={subjectInput}
                          onChange={(e) => setSubjectInput(e.target.value)}
                          placeholder="e.g. Mathematics"
                          className="flex-1 p-2 border border-slate-200 rounded-xl outline-none bg-white text-xs"
                        />
                        <button
                          type="button"
                          onClick={() => {
                            if (subjectInput.trim() && !staffAssignedSubjects.includes(subjectInput.trim())) {
                              setStaffAssignedSubjects([...staffAssignedSubjects, subjectInput.trim()]);
                              setSubjectInput('');
                            }
                          }}
                          className="px-3 py-2 bg-slate-900 text-white font-bold rounded-xl text-xs cursor-pointer"
                        >
                          Add Subject
                        </button>
                      </div>

                      <div className="flex flex-wrap gap-1.5 mt-2">
                        {staffAssignedSubjects.map((sub) => (
                          <span key={sub} className="bg-amber-100 text-amber-900 font-bold px-2 py-0.5 rounded-lg text-[10px] flex items-center gap-1">
                            <span>{sub}</span>
                            <button
                              type="button"
                              onClick={() => setStaffAssignedSubjects(staffAssignedSubjects.filter(s => s !== sub))}
                              className="hover:text-red-700 font-black cursor-pointer"
                            >
                              ×
                            </button>
                          </span>
                        ))}
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {/* TAB 3: LIVE ID CARD PREVIEW */}
              {staffFormTab === 'preview' && (
                <div className="space-y-4">
                  <div className="p-3 bg-amber-50 border border-amber-200 rounded-xl text-[11px] text-amber-900 flex items-center justify-between">
                    <span>
                      <strong>Live Badge Preview:</strong> Verify staff credentials, photo, QR code, and signature before issuing.
                    </span>
                    <span className="font-mono font-bold text-amber-800">{staffCustomId || 'STF-2026-XXXX'}</span>
                  </div>

                  <div className="flex justify-center p-2 bg-slate-100/70 rounded-2xl border border-slate-200">
                    <StaffIdCard 
                      staff={{
                        id: editingStaff?.id || 'preview_staff_id',
                        orgId,
                        orgName: adminUser.schoolName || adminUser.orgName || 'Organization',
                        fullName: staffName.trim() || 'Staff Full Name',
                        staffId: staffCustomId.trim() || 'STF-2026-XXXX',
                        email: staffEmail.trim() || 'staff@example.com',
                        phone: staffPhone.trim(),
                        emergencyContactName: staffEmergencyName.trim(),
                        emergencyContactPhone: staffEmergencyPhone.trim(),
                        address: staffAddress.trim(),
                        bloodGroup: staffBloodGroup.trim(),
                        departmentId: staffDeptId,
                        departmentName: departments.find(d => d.id === staffDeptId)?.name || 'General Staff',
                        jobPosition: staffPosition || 'Staff Member',
                        rank: staffRank || 'Standard',
                        gradeLevel: staffGrade || 'Level 1',
                        employmentDate: staffEmpDate,
                        employmentStatus: staffStatus,
                        role: 'staff',
                        passportPhoto: staffPassportPhoto,
                        signature: staffSignature,
                        assignedClasses: staffAssignedClasses,
                        assignedSubjects: staffAssignedSubjects,
                        createdAt: editingStaff?.createdAt || new Date().toISOString()
                      }}
                      schoolName={adminUser.schoolName || adminUser.orgName}
                      canRegenerate={false}
                    />
                  </div>
                </div>
              )}

              {/* Modal Footer with tab switching and save */}
              <div className="pt-3 border-t border-slate-100 flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  {staffFormTab === 'id_credentials' && (
                    <button
                      type="button"
                      onClick={() => setStaffFormTab('employment')}
                      className="px-3.5 py-2 bg-slate-100 hover:bg-slate-200 text-slate-800 font-bold rounded-xl text-xs transition cursor-pointer flex items-center gap-1"
                    >
                      <span>Next: Roles & Classes</span>
                      <ChevronRight className="w-3.5 h-3.5" />
                    </button>
                  )}
                  {staffFormTab === 'employment' && (
                    <button
                      type="button"
                      onClick={() => setStaffFormTab('preview')}
                      className="px-3.5 py-2 bg-slate-100 hover:bg-slate-200 text-slate-800 font-bold rounded-xl text-xs transition cursor-pointer flex items-center gap-1"
                    >
                      <span>Next: Live ID Preview</span>
                      <ChevronRight className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setShowAddStaffModal(false)}
                    className="px-4 py-2 border border-slate-200 rounded-xl font-bold text-slate-600 hover:bg-slate-50 transition cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={isCompressingPhoto}
                    className="bg-slate-900 hover:bg-slate-800 text-white font-bold px-5 py-2 rounded-xl shadow-xs cursor-pointer transition flex items-center gap-1.5"
                  >
                    <Check className="w-4 h-4 text-amber-400" />
                    <span>{editingStaff ? 'Save ID Card & Details' : 'Register & Issue ID Card'}</span>
                  </button>
                </div>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL 2: ADD DEPARTMENT */}
      {showAddDeptModal && (
        <div className="fixed inset-0 bg-slate-950/70 backdrop-blur-xs z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-md w-full p-6 space-y-4 border border-slate-200 shadow-2xl">
            <div className="flex items-center justify-between border-b pb-3 border-slate-100">
              <h3 className="text-sm font-black text-slate-900">Create New Department</h3>
              <button onClick={() => setShowAddDeptModal(false)} className="text-slate-400 hover:text-slate-600">
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleSaveDept} className="space-y-3 text-xs">
              <div>
                <label className="font-bold text-slate-600">Department Name</label>
                <input
                  type="text"
                  required
                  value={deptName}
                  onChange={(e) => setDeptName(e.target.value)}
                  placeholder="e.g. Human Resources"
                  className="w-full p-2.5 border rounded-xl border-slate-200 outline-none mt-1"
                />
              </div>

              <div>
                <label className="font-bold text-slate-600">Department Code</label>
                <input
                  type="text"
                  value={deptCode}
                  onChange={(e) => setDeptCode(e.target.value)}
                  placeholder="e.g. HR"
                  className="w-full p-2.5 border rounded-xl border-slate-200 outline-none mt-1"
                />
              </div>

              <div className="pt-3 border-t border-slate-100 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowAddDeptModal(false)}
                  className="px-4 py-2 border border-slate-200 rounded-xl font-bold text-slate-600"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isSavingDept}
                  className="bg-slate-900 hover:bg-slate-800 disabled:bg-slate-400 text-white font-bold px-5 py-2 rounded-xl shadow-xs transition"
                >
                  {isSavingDept ? 'Saving...' : editingDept ? 'Update Department' : 'Create Department'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL 3: ADD POSITION / RANK */}
      {showAddPosModal && (
        <div className="fixed inset-0 bg-slate-950/70 backdrop-blur-xs z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-md w-full p-6 space-y-4 border border-slate-200 shadow-2xl">
            <div className="flex items-center justify-between border-b pb-3 border-slate-100">
              <h3 className="text-sm font-black text-slate-900">Add Position or Rank</h3>
              <button onClick={() => setShowAddPosModal(false)} className="text-slate-400 hover:text-slate-600">
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleSavePos} className="space-y-3 text-xs">
              <div>
                <label className="font-bold text-slate-600">Title / Designation</label>
                <input
                  type="text"
                  required
                  value={posTitle}
                  onChange={(e) => setPosTitle(e.target.value)}
                  placeholder="e.g. Senior Manager"
                  className="w-full p-2.5 border rounded-xl border-slate-200 outline-none mt-1"
                />
              </div>

              <div>
                <label className="font-bold text-slate-600">Level Progression Rank Order (1, 2, 3...)</label>
                <input
                  type="number"
                  required
                  value={posLevelOrder}
                  onChange={(e) => setPosLevelOrder(Number(e.target.value))}
                  className="w-full p-2.5 border rounded-xl border-slate-200 outline-none mt-1"
                />
              </div>

              <div className="pt-3 border-t border-slate-100 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowAddPosModal(false)}
                  className="px-4 py-2 border border-slate-200 rounded-xl font-bold text-slate-600"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="bg-slate-900 text-white font-bold px-5 py-2 rounded-xl shadow-xs"
                >
                  Save Position
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL 4: ADD PROMOTION EXAM */}
      {showAddPromoExamModal && (
        <div className="fixed inset-0 bg-slate-950/70 backdrop-blur-xs z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-md w-full p-6 space-y-4 border border-slate-200 shadow-2xl">
            <div className="flex items-center justify-between border-b pb-3 border-slate-100">
              <h3 className="text-sm font-black text-slate-900">Create Staff Promotion Examination</h3>
              <button onClick={() => setShowAddPromoExamModal(false)} className="text-slate-400 hover:text-slate-600">
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleSavePromoExam} className="space-y-3 text-xs">
              <div>
                <label className="font-bold text-slate-600">Examination Title</label>
                <input
                  type="text"
                  required
                  value={promoTitle}
                  onChange={(e) => setPromoTitle(e.target.value)}
                  placeholder="e.g. 2026 Senior Officer Promotion Test"
                  className="w-full p-2.5 border rounded-xl border-slate-200 outline-none mt-1"
                />
              </div>

              <div>
                <label className="font-bold text-slate-600">Target Promotion Position</label>
                <input
                  type="text"
                  required
                  value={promoTargetPos}
                  onChange={(e) => setPromoTargetPos(e.target.value)}
                  placeholder="e.g. Principal Manager"
                  className="w-full p-2.5 border rounded-xl border-slate-200 outline-none mt-1"
                />
              </div>

              <div>
                <label className="font-bold text-slate-600">Link Core Examination Paper</label>
                <select
                  value={promoExamId}
                  onChange={(e) => setPromoExamId(e.target.value)}
                  className="w-full p-2.5 border rounded-xl border-slate-200 outline-none mt-1 bg-white"
                >
                  <option value="">Select Paper from Question Engine</option>
                  {allExams.map(e => <option key={e.id} value={e.id}>{e.title}</option>)}
                </select>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="font-bold text-slate-600">Pass Mark (%)</label>
                  <input
                    type="number"
                    value={promoPassMark}
                    onChange={(e) => setPromoPassMark(Number(e.target.value))}
                    className="w-full p-2.5 border rounded-xl border-slate-200 outline-none mt-1"
                  />
                </div>
                <div>
                  <label className="font-bold text-slate-600">Duration (Mins)</label>
                  <input
                    type="number"
                    value={promoDuration}
                    onChange={(e) => setPromoDuration(Number(e.target.value))}
                    className="w-full p-2.5 border rounded-xl border-slate-200 outline-none mt-1"
                  />
                </div>
              </div>

              <div className="pt-3 border-t border-slate-100 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowAddPromoExamModal(false)}
                  className="px-4 py-2 border border-slate-200 rounded-xl font-bold text-slate-600"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="bg-slate-900 text-white font-bold px-5 py-2 rounded-xl shadow-xs"
                >
                  Save Promotion Exam
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL 5: ADD / EDIT TRAINING PROGRAM & MODULE DETAILS */}
      {showAddTrainingModal && (
        <div className="fixed inset-0 bg-slate-950/70 backdrop-blur-xs z-50 flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white rounded-2xl max-w-3xl w-full p-6 space-y-5 border border-slate-200 shadow-2xl my-6 max-h-[92vh] overflow-y-auto">
            <div className="flex items-center justify-between border-b pb-3 border-slate-100">
              <div className="flex items-center gap-2">
                <BookOpen className="h-5 w-5 text-amber-500" />
                <h3 className="text-base font-black text-slate-900">
                  {editingTraining ? `Manage Course: ${editingTraining.title}` : 'Create Professional Training Course'}
                </h3>
              </div>
              <button onClick={() => setShowAddTrainingModal(false)} className="text-slate-400 hover:text-slate-600 p-1">
                <X className="h-5 w-5" />
              </button>
            </div>

            <form onSubmit={handleSaveTraining} className="space-y-5 text-xs">
              {/* Course General Metadata Section */}
              <div className="bg-slate-50/80 p-4 rounded-2xl border border-slate-200/80 space-y-3">
                <h4 className="text-xs font-black uppercase text-slate-700 tracking-wider">1. Course Information</h4>
                
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  <div>
                    <label className="font-bold text-slate-700 block">Course Title *</label>
                    <input
                      type="text"
                      required
                      value={trTitle}
                      onChange={(e) => setTrTitle(e.target.value)}
                      placeholder="e.g. Digital Marketing & Social Media Strategy"
                      className="w-full p-2.5 bg-white border rounded-xl border-slate-200 outline-none mt-1 font-bold text-slate-900"
                    />
                  </div>

                  <div>
                    <label className="font-bold text-slate-700 block">Category / Track *</label>
                    <input
                      type="text"
                      required
                      value={trCategory}
                      onChange={(e) => setTrCategory(e.target.value)}
                      placeholder="e.g. Digital Marketing, IT, Leadership"
                      className="w-full p-2.5 bg-white border rounded-xl border-slate-200 outline-none mt-1"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  <div>
                    <label className="font-bold text-slate-700 block">Target Department</label>
                    <select
                      value={trDeptId}
                      onChange={(e) => setTrDeptId(e.target.value)}
                      className="w-full p-2.5 bg-white border rounded-xl border-slate-200 outline-none mt-1"
                    >
                      <option value="">All Departments (Open Access)</option>
                      {departments.map((d) => (
                        <option key={d.id} value={d.id}>{d.name}</option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="font-bold text-slate-700 block">Completion Requirements</label>
                    <input
                      type="text"
                      value={trReqs}
                      onChange={(e) => setTrReqs(e.target.value)}
                      placeholder="e.g. Complete all modules & pass assessment"
                      className="w-full p-2.5 bg-white border rounded-xl border-slate-200 outline-none mt-1"
                    />
                  </div>
                </div>

                <div>
                  <label className="font-bold text-slate-700 block">Course Description & Learning Objectives</label>
                  <textarea
                    rows={2}
                    value={trDesc}
                    onChange={(e) => setTrDesc(e.target.value)}
                    placeholder="Provide a detailed description of what staff will learn..."
                    className="w-full p-2.5 bg-white border rounded-xl border-slate-200 outline-none mt-1"
                  />
                </div>
              </div>

              {/* Course Modules List & Reorder Section */}
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <h4 className="text-xs font-black uppercase text-slate-700 tracking-wider">
                    2. Course Modules ({trModules.length})
                  </h4>
                  <span className="text-[11px] text-slate-500 font-medium">Add topics, video lessons, and upload documents below.</span>
                </div>

                {trModules.length === 0 ? (
                  <div className="p-4 bg-amber-50 border border-amber-200 rounded-xl text-center text-amber-800 text-xs font-semibold">
                    No modules added yet. Use the module builder below to create modules for this course.
                  </div>
                ) : (
                  <div className="space-y-2 max-h-48 overflow-y-auto pr-1">
                    {trModules.map((m, idx) => (
                      <div
                        key={m.id || idx}
                        className={`p-3 rounded-xl border flex items-center justify-between gap-3 ${
                          selectedModuleIndex === idx ? 'bg-amber-50 border-amber-300' : 'bg-slate-50 border-slate-200'
                        }`}
                      >
                        <div className="flex items-center gap-3 overflow-hidden">
                          <span className="w-6 h-6 rounded-full bg-slate-900 text-amber-400 font-extrabold flex items-center justify-center text-xs shrink-0">
                            {idx + 1}
                          </span>
                          <div className="truncate">
                            <h5 className="font-bold text-slate-900 truncate">{m.title}</h5>
                            <p className="text-[10px] text-slate-500 truncate">
                              Type: <strong className="uppercase font-mono">{m.contentType}</strong> &bull; {m.attachments?.length || 0} Attached Files
                            </p>
                          </div>
                        </div>

                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            onClick={() => handleEditModuleInList(idx)}
                            className="p-1.5 bg-white border border-slate-200 rounded-lg text-slate-700 hover:text-slate-900 font-bold"
                          >
                            Edit
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDeleteModuleFromCourse(idx)}
                            className="p-1.5 bg-white border border-slate-200 rounded-lg text-red-600 hover:bg-red-50"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Module Builder & File Upload Section */}
              <div className="bg-slate-900 text-white p-4.5 rounded-2xl space-y-3.5 shadow-md">
                <div className="flex items-center justify-between border-b border-slate-800 pb-2">
                  <h4 className="text-xs font-black uppercase text-amber-400 tracking-wider flex items-center gap-1.5">
                    <Plus className="h-3.5 w-3.5" />
                    <span>{selectedModuleIndex !== null ? `Edit Module ${selectedModuleIndex + 1}` : 'Add New Module to Course'}</span>
                  </h4>
                  {selectedModuleIndex !== null && (
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedModuleIndex(null);
                        setModTitle(''); setModDesc(''); setModAttachments([]); setModContentText(''); setModContentUrl('');
                      }}
                      className="text-[11px] text-slate-400 hover:text-white underline"
                    >
                      Cancel Editing
                    </button>
                  )}
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  <div>
                    <label className="font-bold text-slate-300 block">Module Title *</label>
                    <input
                      type="text"
                      value={modTitle}
                      onChange={(e) => setModTitle(e.target.value)}
                      placeholder="e.g. Module 1: Search Engine Optimization & Google Ads"
                      className="w-full p-2.5 bg-slate-800 border rounded-xl border-slate-700 outline-none text-white mt-1"
                    />
                  </div>

                  <div>
                    <label className="font-bold text-slate-300 block">Primary Content Type</label>
                    <select
                      value={modContentType}
                      onChange={(e) => setModContentType(e.target.value as any)}
                      className="w-full p-2.5 bg-slate-800 border rounded-xl border-slate-700 outline-none text-white mt-1"
                    >
                      <option value="pdf">PDF Document Material</option>
                      <option value="doc">Word Document (.doc / .docx)</option>
                      <option value="video">Video Lesson (YouTube / MP4)</option>
                      <option value="text">Rich Text / Lesson Notes</option>
                      <option value="link">Web Link / External Portal</option>
                    </select>
                  </div>
                </div>

                <div>
                  <label className="font-bold text-slate-300 block">Module Overview / Syllabus</label>
                  <input
                    type="text"
                    value={modDesc}
                    onChange={(e) => setModDesc(e.target.value)}
                    placeholder="Brief summary of what this module covers..."
                    className="w-full p-2.5 bg-slate-800 border rounded-xl border-slate-700 outline-none text-white mt-1"
                  />
                </div>

                {/* File Upload Input for PDF, Word, JPG, PNG, PPT from phone or PC */}
                <div className="bg-slate-800/90 p-3.5 rounded-xl border border-slate-700 space-y-2">
                  <div className="flex items-center justify-between">
                    <label className="font-extrabold text-amber-400 block text-[11px] uppercase tracking-wider flex items-center gap-1">
                      <Upload className="h-3.5 w-3.5" />
                      <span>Upload Documents & Learning Files (PDF, Word, JPG, PNG, PPT from phone)</span>
                    </label>
                    {uploadingFile && <span className="text-[10px] text-amber-400 font-bold animate-pulse">Processing file...</span>}
                  </div>

                  <input
                    type="file"
                    multiple
                    accept=".pdf,.doc,.docx,.ppt,.pptx,.jpg,.jpeg,.png,.gif,.txt"
                    onChange={handleFileUpload}
                    className="w-full text-slate-300 text-xs file:mr-3 file:py-1.5 file:px-3 file:rounded-xl file:border-0 file:text-xs file:font-bold file:bg-amber-500 file:text-slate-950 hover:file:bg-amber-400 cursor-pointer"
                  />

                  {/* Uploaded Attachments Badges */}
                  {modAttachments.length > 0 && (
                    <div className="space-y-1.5 pt-2">
                      <span className="text-[10px] text-slate-400 uppercase font-mono font-bold block">Attached Course Files ({modAttachments.length}):</span>
                      <div className="flex flex-wrap gap-2">
                        {modAttachments.map((att, aIdx) => (
                          <div key={att.id || aIdx} className="bg-slate-900 border border-slate-700 px-2.5 py-1 rounded-lg flex items-center gap-2">
                            <FileText className="h-3.5 w-3.5 text-amber-400 shrink-0" />
                            <span className="text-[11px] text-slate-200 font-medium max-w-[180px] truncate">{att.fileName}</span>
                            <span className="text-[9px] text-slate-400 font-mono">({att.fileSize})</span>
                            <button
                              type="button"
                              onClick={() => setModAttachments(modAttachments.filter((_, idx) => idx !== aIdx))}
                              className="text-slate-400 hover:text-red-400 ml-1"
                            >
                              <X className="h-3 w-3" />
                            </button>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>

                {/* Additional Content Fields depending on type */}
                {modContentType === 'video' && (
                  <div>
                    <label className="font-bold text-slate-300 block">Video URL (YouTube or Direct MP4 Link)</label>
                    <input
                      type="url"
                      value={modContentUrl}
                      onChange={(e) => setModContentUrl(e.target.value)}
                      placeholder="https://www.youtube.com/watch?v=..."
                      className="w-full p-2.5 bg-slate-800 border rounded-xl border-slate-700 outline-none text-white mt-1 font-mono text-[11px]"
                    />
                  </div>
                )}

                <div>
                  <label className="font-bold text-slate-300 block">Detailed Lesson Text & Syllabus Notes</label>
                  <textarea
                    rows={3}
                    value={modContentText}
                    onChange={(e) => setModContentText(e.target.value)}
                    placeholder="Enter comprehensive lesson notes, instructions, and reading guidelines..."
                    className="w-full p-2.5 bg-slate-800 border rounded-xl border-slate-700 outline-none text-white mt-1 leading-relaxed"
                  />
                </div>

                <div>
                  <label className="font-bold text-slate-300 block">Link Assessment Quiz Paper (Optional)</label>
                  <select
                    value={modExamId}
                    onChange={(e) => setModExamId(e.target.value)}
                    className="w-full p-2.5 bg-slate-800 border rounded-xl border-slate-700 outline-none text-white mt-1"
                  >
                    <option value="">No Quiz Linked</option>
                    {allExams.map((ex) => (
                      <option key={ex.id} value={ex.id}>{ex.title}</option>
                    ))}
                  </select>
                </div>

                <div className="pt-2 flex justify-end">
                  <button
                    type="button"
                    onClick={handleSaveModuleToCourse}
                    className="bg-amber-500 hover:bg-amber-400 text-slate-950 font-extrabold px-4 py-2 rounded-xl text-xs flex items-center gap-1.5 shadow-sm cursor-pointer"
                  >
                    <Check className="h-4 w-4" />
                    <span>{selectedModuleIndex !== null ? 'Update Module in Course' : 'Add Module to Course'}</span>
                  </button>
                </div>
              </div>

              {/* Main Modal Actions */}
              <div className="pt-3 border-t border-slate-100 flex items-center justify-between">
                <p className="text-[11px] text-slate-500 font-medium">
                  {trModules.length} Modules configured in course
                </p>

                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => setShowAddTrainingModal(false)}
                    className="px-4 py-2 border border-slate-200 rounded-xl font-bold text-slate-600 hover:bg-slate-50"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    className="bg-slate-900 hover:bg-slate-800 text-white font-black px-6 py-2.5 rounded-xl shadow-md cursor-pointer flex items-center gap-2"
                  >
                    <CheckCircle className="h-4 w-4 text-emerald-400" />
                    <span>Save Course Details & Sync</span>
                  </button>
                </div>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL 6: DETAILED STAFF PROFILE & ID CARD VIEW */}
      {selectedStaffProfile && (
        <div className="fixed inset-0 bg-slate-950/70 backdrop-blur-xs z-50 flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white rounded-2xl max-w-3xl w-full p-6 space-y-5 border border-slate-200 shadow-2xl my-8 max-h-[92vh] overflow-y-auto">
            <div className="flex items-center justify-between border-b pb-3 border-slate-100">
              <div className="flex items-center gap-3">
                {selectedStaffProfile.passportPhoto ? (
                  <img 
                    src={selectedStaffProfile.passportPhoto} 
                    alt={renderSafeString(selectedStaffProfile.fullName, 'Staff Member')} 
                    className="w-12 h-14 object-cover rounded-xl border border-slate-300 shadow-xs bg-white"
                    referrerPolicy="no-referrer"
                  />
                ) : (
                  <div className="w-12 h-12 rounded-xl bg-slate-900 text-amber-400 font-black text-lg flex items-center justify-center">
                    {(renderSafeString(selectedStaffProfile.fullName, 'S')).charAt(0)}
                  </div>
                )}
                <div>
                  <h3 className="text-base font-black text-slate-900">{renderSafeString(selectedStaffProfile.fullName, 'Staff Member')}</h3>
                  <p className="text-xs text-slate-500 font-mono">{renderSafeString(selectedStaffProfile.email, 'N/A')} &bull; {renderSafeString(selectedStaffProfile.staffId, 'N/A')}</p>
                </div>
              </div>

              <div className="flex items-center gap-2">
                <span className={`text-[10px] font-black uppercase px-2.5 py-1 rounded-full border ${
                  selectedStaffProfile.googleAccountLinked || selectedStaffProfile.uid
                    ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                    : 'bg-amber-50 text-amber-800 border-amber-200'
                }`}>
                  {selectedStaffProfile.googleAccountLinked || selectedStaffProfile.uid ? '✓ Gmail Linked' : '⚡ Pending Gmail Login'}
                </span>
                <button onClick={() => setSelectedStaffProfile(null)} className="text-slate-400 hover:text-slate-600 p-1 cursor-pointer">
                  <X className="h-5 w-5" />
                </button>
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs font-sans">
              <div className="p-3 bg-slate-50 rounded-xl">
                <span className="text-[10px] text-slate-400 font-extrabold uppercase block">Department</span>
                <p className="font-bold text-slate-900 truncate">{renderSafeString(selectedStaffProfile.departmentName, 'General')}</p>
              </div>
              <div className="p-3 bg-slate-50 rounded-xl">
                <span className="text-[10px] text-slate-400 font-extrabold uppercase block">Job Position</span>
                <p className="font-bold text-slate-900 truncate">{renderSafeString(selectedStaffProfile.jobPosition || selectedStaffProfile.position, 'Staff')}</p>
              </div>
              <div className="p-3 bg-slate-50 rounded-xl">
                <span className="text-[10px] text-slate-400 font-extrabold uppercase block">Rank & Grade</span>
                <p className="font-bold text-slate-900 truncate">{renderSafeString(selectedStaffProfile.rank, 'Standard')} ({renderSafeString(selectedStaffProfile.gradeLevel, 'L1')})</p>
              </div>
              <div className="p-3 bg-slate-50 rounded-xl">
                <span className="text-[10px] text-slate-400 font-extrabold uppercase block">Employment</span>
                <p className="font-bold text-emerald-700">{renderSafeString(selectedStaffProfile.employmentStatus, 'Active')}</p>
              </div>
            </div>

            {/* Additional Contact & Emergency Details */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs font-sans">
              <div className="p-3 bg-slate-50 rounded-xl">
                <span className="text-[10px] text-slate-400 font-extrabold uppercase block">Phone</span>
                <p className="font-bold text-slate-900 truncate">{renderSafeString(selectedStaffProfile.phone, 'N/A')}</p>
              </div>
              <div className="p-3 bg-slate-50 rounded-xl">
                <span className="text-[10px] text-slate-400 font-extrabold uppercase block">Blood Group</span>
                <p className="font-bold text-rose-700">{renderSafeString(selectedStaffProfile.bloodGroup, 'N/A')}</p>
              </div>
              <div className="p-3 bg-slate-50 rounded-xl">
                <span className="text-[10px] text-slate-400 font-extrabold uppercase block">Emergency Contact</span>
                <p className="font-bold text-slate-900 truncate">
                  {selectedStaffProfile.emergencyContactName ? `${renderSafeString(selectedStaffProfile.emergencyContactName)} (${renderSafeString(selectedStaffProfile.emergencyContactPhone || 'No tel')})` : 'N/A'}
                </p>
              </div>
              <div className="p-3 bg-slate-50 rounded-xl">
                <span className="text-[10px] text-slate-400 font-extrabold uppercase block">Address</span>
                <p className="font-bold text-slate-900 truncate">{renderSafeString(selectedStaffProfile.address, 'N/A')}</p>
              </div>
            </div>

            {/* Class & Subject Assignments */}
            {((Array.isArray(selectedStaffProfile.assignedClasses) && selectedStaffProfile.assignedClasses.length > 0) || 
              (Array.isArray(selectedStaffProfile.assignedSubjects) && selectedStaffProfile.assignedSubjects.length > 0)) && (
              <div className="p-3.5 bg-slate-50 rounded-xl border border-slate-200/70 space-y-2 text-xs">
                {Array.isArray(selectedStaffProfile.assignedClasses) && selectedStaffProfile.assignedClasses.length > 0 && (
                  <div>
                    <span className="text-[10px] font-extrabold text-slate-400 uppercase tracking-wider block mb-1">
                      Assigned Classes / Levels:
                    </span>
                    <div className="flex flex-wrap gap-1">
                      {selectedStaffProfile.assignedClasses.map((c, idx) => (
                        <span key={typeof c === 'string' ? c : idx} className="bg-slate-900 text-white font-bold text-[10px] px-2 py-0.5 rounded-md">
                          {String(c)}
                        </span>
                      ))}
                    </div>
                  </div>
                )}

                {Array.isArray(selectedStaffProfile.assignedSubjects) && selectedStaffProfile.assignedSubjects.length > 0 && (
                  <div>
                    <span className="text-[10px] font-extrabold text-slate-400 uppercase tracking-wider block mb-1">
                      Assigned Subjects:
                    </span>
                    <div className="flex flex-wrap gap-1">
                      {selectedStaffProfile.assignedSubjects.map((s, idx) => (
                        <span key={typeof s === 'string' ? s : idx} className="bg-amber-100 text-amber-900 font-bold text-[10px] px-2 py-0.5 rounded-md">
                          {String(s)}
                        </span>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* 24-Hour ID Card Policy Status & Admin Controls */}
            {(() => {
              const expDate = selectedStaffProfile.idCardEditExpiresAt ? new Date(selectedStaffProfile.idCardEditExpiresAt) : null;
              const crtDate = selectedStaffProfile.createdAt ? new Date(selectedStaffProfile.createdAt) : null;

              let expiryMs = 0;
              if (expDate && !isNaN(expDate.getTime())) {
                expiryMs = expDate.getTime();
              } else if (crtDate && !isNaN(crtDate.getTime())) {
                expiryMs = crtDate.getTime() + 24 * 60 * 60 * 1000;
              } else {
                expiryMs = Date.now() + 24 * 60 * 60 * 1000;
              }

              const isStillEditable = expiryMs > Date.now() && !selectedStaffProfile.idCardEditLocked;
              const remHours = Math.max(0, Math.floor((expiryMs - Date.now()) / (1000 * 60 * 60)));
              const remMins = Math.max(0, Math.floor(((expiryMs - Date.now()) % (1000 * 60 * 60)) / (1000 * 60)));

              return (
                <div className={`p-3.5 rounded-xl border flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 text-xs ${
                  isStillEditable 
                    ? 'bg-emerald-50/90 border-emerald-200 text-emerald-950' 
                    : 'bg-slate-100 border-slate-200 text-slate-800'
                }`}>
                  <div className="space-y-0.5">
                    <div className="flex items-center gap-1.5 font-black">
                      {isStillEditable ? (
                        <Clock className="w-4 h-4 text-emerald-600 animate-pulse" />
                      ) : (
                        <Lock className="w-4 h-4 text-slate-600" />
                      )}
                      <span>24-Hour Staff ID Card Setup Status:</span>
                      {isStillEditable ? (
                        <span className="bg-emerald-200 text-emerald-900 font-mono text-[10px] px-2 py-0.5 rounded font-black">
                          Editable by Staff ({remHours}h {remMins}m left)
                        </span>
                      ) : (
                        <span className="bg-slate-200 text-slate-700 font-mono text-[10px] px-2 py-0.5 rounded font-bold">
                          Locked (24h Window Expired)
                        </span>
                      )}
                    </div>
                    <p className="text-[11px] text-slate-600">
                      {isStillEditable ? (
                        <span>Staff can edit their ID card details in their portal for another <strong>{remHours}h {remMins}m</strong>.</span>
                      ) : (
                        <span>24-hour self-service window has concluded. ID card is locked for staff. Admins can grant a new 24h window anytime.</span>
                      )}
                    </p>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    {isStillEditable ? (
                      <button
                        type="button"
                        onClick={async () => {
                          if (confirm(`Lock ID card editing immediately for ${selectedStaffProfile.fullName || 'Staff'}?`)) {
                            try {
                              const staffRef = doc(db, 'staff', selectedStaffProfile.id);
                              await updateDoc(staffRef, { 
                                idCardEditExpiresAt: new Date(Date.now() - 1000).toISOString(),
                                idCardEditLocked: true 
                              });
                              const userRef = doc(db, 'users', selectedStaffProfile.id);
                              await updateDoc(userRef, { 
                                idCardEditExpiresAt: new Date(Date.now() - 1000).toISOString(),
                                idCardEditLocked: true 
                              }).catch(() => {});
                              setSelectedStaffProfile({ 
                                ...selectedStaffProfile, 
                                idCardEditExpiresAt: new Date(Date.now() - 1000).toISOString(),
                                idCardEditLocked: true 
                              });
                              alert(`ID card locked for ${selectedStaffProfile.fullName || 'Staff'}.`);
                            } catch (e: any) {
                              alert('Failed to lock ID card.');
                            }
                          }
                        }}
                        className="px-3 py-1.5 bg-slate-200 hover:bg-slate-300 text-slate-900 font-extrabold text-[11px] rounded-lg transition cursor-pointer flex items-center gap-1"
                      >
                        <Lock className="w-3 h-3" />
                        <span>Lock Now</span>
                      </button>
                    ) : null}

                    <button
                      type="button"
                      onClick={async () => {
                        const newExpiry = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();
                        if (confirm(`Grant a fresh 24-hour ID card edit window for ${selectedStaffProfile.fullName || 'Staff'}?`)) {
                          try {
                            const staffRef = doc(db, 'staff', selectedStaffProfile.id);
                            await updateDoc(staffRef, { 
                              idCardEditExpiresAt: newExpiry,
                              idCardEditLocked: false 
                            });
                            const userRef = doc(db, 'users', selectedStaffProfile.id);
                            await updateDoc(userRef, { 
                              idCardEditExpiresAt: newExpiry,
                              idCardEditLocked: false 
                            }).catch(() => {});
                            setSelectedStaffProfile({ 
                              ...selectedStaffProfile, 
                              idCardEditExpiresAt: newExpiry,
                              idCardEditLocked: false 
                            });
                            alert(`✓ 24-hour edit window granted to ${selectedStaffProfile.fullName || 'Staff'}.`);
                          } catch (e: any) {
                            alert('Failed to grant 24-hour edit window.');
                          }
                        }
                      }}
                      className="px-3 py-1.5 bg-amber-500 hover:bg-amber-400 text-slate-950 font-black text-[11px] rounded-lg transition cursor-pointer flex items-center gap-1 shadow-xs"
                    >
                      <Clock className="w-3 h-3" />
                      <span>{isStillEditable ? 'Extend 24h Window' : 'Grant 24-Hour Edit Window'}</span>
                    </button>
                  </div>
                </div>
              );
            })()}

            {/* Embedded Staff ID Card */}
            <div className="pt-2 border-t border-slate-100">
              <StaffIdCard 
                staff={selectedStaffProfile} 
                schoolName={adminUser?.schoolName || adminUser?.orgName || 'Tonygists Smart Test Hub'} 
                canRegenerate={true}
                onRegenerate={() => {
                  alert('Staff ID Card re-verified and synchronized.');
                }}
              />
            </div>

            <div className="pt-3 border-t border-slate-100 flex items-center justify-between">
              <button
                type="button"
                onClick={() => {
                  const staffToEdit = selectedStaffProfile;
                  setSelectedStaffProfile(null);
                  handleOpenEditStaff(staffToEdit, 'id_credentials');
                }}
                className="bg-amber-500 hover:bg-amber-400 text-slate-950 font-black text-xs px-4 py-2 rounded-xl transition cursor-pointer flex items-center gap-1.5 shadow-xs"
              >
                <Edit3 className="w-3.5 h-3.5" />
                <span>Edit ID Card & Staff Details</span>
              </button>

              <button
                type="button"
                onClick={() => setSelectedStaffProfile(null)}
                className="bg-slate-900 text-white font-bold text-xs px-5 py-2 rounded-xl hover:bg-slate-800 transition cursor-pointer"
              >
                Close Profile
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Signature Capture Modal */}
      {showSignatureModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/70 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white rounded-3xl p-6 max-w-lg w-full shadow-2xl border border-slate-100 my-8">
            <SignatureCapture
              initialSignature={staffSignature}
              onSave={(sig) => {
                setStaffSignature(sig);
                setShowSignatureModal(false);
              }}
              onCancel={() => setShowSignatureModal(false)}
            />
          </div>
        </div>
      )}
    </div>
  );
}

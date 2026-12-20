import React, { useState, useEffect, useMemo } from 'react';
import { 
  Search, 
  Filter, 
  ArrowUpDown, 
  ChevronLeft, 
  ChevronRight, 
  Eye, 
  Edit2, 
  Trash2, 
  Check, 
  X, 
  Printer, 
  Download, 
  Copy, 
  RefreshCw, 
  SlidersHorizontal, 
  History, 
  Award, 
  BookOpen, 
  PlusCircle, 
  Clipboard, 
  Activity, 
  TrendingUp, 
  CheckCircle2, 
  XCircle, 
  AlertCircle, 
  Volume2, 
  VolumeX, 
  Trash, 
  Undo, 
  FileSpreadsheet, 
  FileText, 
  Archive,
  Clock,
  Shield,
  Info,
  ChevronDown
} from 'lucide-react';
import { 
  collection, 
  getDocs, 
  onSnapshot, 
  doc, 
  setDoc, 
  addDoc, 
  deleteDoc, 
  updateDoc,
  db 
} from '../firebase';
import { ALL_EDUCATION_LEVELS } from '../types';
import { motion, AnimatePresence } from 'motion/react';
import * as XLSX from 'xlsx';
import { jsPDF } from 'jspdf';
// @ts-ignore
import logoUrl from '../assets/images/tonygists_logo_1781254317413.jpg';
import { 
  BarChart, 
  Bar, 
  XAxis, 
  YAxis, 
  CartesianGrid, 
  Tooltip, 
  ResponsiveContainer, 
  AreaChart, 
  Area, 
  PieChart, 
  Pie, 
  Cell 
} from 'recharts';

interface FormsManagementProps {
  adminUser: any;
}

// Global Form Definition
interface FormField {
  key: string;
  label: string;
  type: 'string' | 'number' | 'boolean' | 'date' | 'image' | 'textarea' | 'enum';
  options?: string[];
}

interface FormDefinition {
  id: string; // Collection name
  title: string;
  fields: FormField[];
  primaryNameField: string;
  primaryEmailField: string;
  primaryPhoneField: string;
  dateField: string;
}

export default function FormsManagement({ adminUser }: FormsManagementProps) {
  // Define metadata configuration for all five forms in the system
  const FORM_DEFINITIONS: FormDefinition[] = [
    {
      id: 'students',
      title: 'Candidate Registration',
      primaryNameField: 'fullName',
      primaryEmailField: 'email',
      primaryPhoneField: 'phone',
      dateField: 'createdAt',
      fields: [
        { key: 'fullName', label: 'Full Name', type: 'string' },
        { key: 'email', label: 'Email Address', type: 'string' },
        { key: 'phone', label: 'Phone Number', type: 'string' },
        { key: 'gender', label: 'Gender', type: 'enum', options: ['Male', 'Female', 'Other'] },
        { key: 'dob', label: 'Date of Birth', type: 'date' },
        { key: 'department', label: 'Department / Course', type: 'string' },
        { key: 'level', label: 'Academic Level / Class', type: 'enum', options: ALL_EDUCATION_LEVELS },
        { key: 'address', label: 'Residential Address', type: 'textarea' },
        { key: 'emergencyName', label: 'Emergency Contact Person', type: 'string' },
        { key: 'emergencyPhone', label: 'Emergency Phone Number', type: 'string' },
        { key: 'status', label: 'Status', type: 'enum', options: ['Approved', 'Pending', 'Rejected'] }
      ]
    },
    {
      id: 'cbt_registrations',
      title: 'CBT Registration Form',
      primaryNameField: 'fullName',
      primaryEmailField: 'email',
      primaryPhoneField: 'phone',
      dateField: 'createdAt',
      fields: [
        { key: 'fullName', label: 'Full Name', type: 'string' },
        { key: 'email', label: 'Email Address', type: 'string' },
        { key: 'phone', label: 'Phone Number', type: 'string' },
        { key: 'gender', label: 'Gender', type: 'enum', options: ['Male', 'Female', 'Other'] },
        { key: 'dob', label: 'Date of Birth', type: 'date' },
        { key: 'stateOfOrigin', label: 'State of Origin', type: 'string' },
        { key: 'examCategory', label: 'Exam Category', type: 'enum', options: ['jamb_utme', 'waec_wassce', 'neco_ssce', 'post_utme', 'computer_literacy', 'scholarship_test'] },
        { key: 'preferredDate', label: 'Preferred Exam Date', type: 'date' },
        { key: 'preferredCenter', label: 'Preferred Center', type: 'enum', options: ['center_main', 'center_b', 'center_north'] },
        { key: 'paymentRef', label: 'Payment Reference', type: 'string' },
        { key: 'passportPhoto', label: 'Passport Photograph', type: 'image' },
        { key: 'notes', label: 'Additional Candidate Notes', type: 'textarea' },
        { key: 'status', label: 'Status', type: 'enum', options: ['Pending', 'Approved', 'Rejected'] }
      ]
    },
    {
      id: 'exam_enrollments',
      title: 'Exam Enrollment Form',
      primaryNameField: 'fullName',
      primaryEmailField: 'email',
      primaryPhoneField: 'phone',
      dateField: 'createdAt',
      fields: [
        { key: 'fullName', label: 'Full Name', type: 'string' },
        { key: 'email', label: 'Email Address', type: 'string' },
        { key: 'phone', label: 'Phone Number', type: 'string' },
        { key: 'examinationTitle', label: 'Examination Title', type: 'string' },
        { key: 'subjectCombination', label: 'Subject Combination', type: 'string' },
        { key: 'examSession', label: 'Session / Shift', type: 'string' },
        { key: 'examYear', label: 'Examination Year', type: 'string' },
        { key: 'examCenter', label: 'Assigned Center', type: 'string' },
        { key: 'preferredDate', label: 'Preferred Date', type: 'date' },
        { key: 'preferredTime', label: 'Preferred Time Slot', type: 'string' },
        { key: 'paymentReference', label: 'Payment Reference', type: 'string' },
        { key: 'paymentStatus', label: 'Payment Status', type: 'enum', options: ['Paid', 'Pending', 'Unpaid'] },
        { key: 'receiptUrl', label: 'Payment Receipt File', type: 'image' },
        { key: 'disabilitySupportRequired', label: 'Disability Support Needed', type: 'boolean' },
        { key: 'additionalNotes', label: 'Candidate Notes', type: 'textarea' },
        { key: 'enrollmentNumber', label: 'Enrollment Serial No.', type: 'string' },
        { key: 'status', label: 'Approval Status', type: 'enum', options: ['Approved', 'Pending', 'Rejected'] }
      ]
    },
    {
      id: 'certificate_requests',
      title: 'Certificate Request Form',
      primaryNameField: 'fullName',
      primaryEmailField: 'email',
      primaryPhoneField: 'phone',
      dateField: 'createdAt',
      fields: [
        { key: 'fullName', label: 'Candidate Name', type: 'string' },
        { key: 'email', label: 'Email Address', type: 'string' },
        { key: 'phone', label: 'Phone Number', type: 'string' },
        { key: 'courseTitle', label: 'Course Certified', type: 'string' },
        { key: 'scorePercent', label: 'Score Percentage', type: 'number' },
        { key: 'grade', label: 'Acquired Grade', type: 'string' },
        { key: 'additionalNotes', label: 'Submission Remarks', type: 'textarea' },
        { key: 'certificateNumber', label: 'Assigned Certificate No.', type: 'string' },
        { key: 'status', label: 'Approval Status', type: 'enum', options: ['Pending', 'Approved', 'Rejected'] }
      ]
    },
    {
      id: 'submitted_questions',
      title: 'Question Submission Form',
      primaryNameField: 'contributorName',
      primaryEmailField: 'contributorEmail',
      primaryPhoneField: 'contributorPhone',
      dateField: 'createdAt',
      fields: [
        { key: 'contributorName', label: 'Contributor Name', type: 'string' },
        { key: 'contributorEmail', label: 'Email Address', type: 'string' },
        { key: 'contributorPhone', label: 'Phone Number', type: 'string' },
        { key: 'subject', label: 'Exam Subject', type: 'string' },
        { key: 'category', label: 'Category / Topic', type: 'string' },
        { key: 'difficulty', label: 'Difficulty Level', type: 'enum', options: ['Easy', 'Medium', 'Hard'] },
        { key: 'examinationType', label: 'Examination Type', type: 'string' },
        { key: 'questionText', label: 'Question Content Text', type: 'textarea' },
        { key: 'optionA', label: 'Option A', type: 'string' },
        { key: 'optionB', label: 'Option B', type: 'string' },
        { key: 'optionC', label: 'Option C', type: 'string' },
        { key: 'optionD', label: 'Option D', type: 'string' },
        { key: 'optionE', label: 'Option E', type: 'string' },
        { key: 'correctAnswer', label: 'Correct Choice', type: 'enum', options: ['A', 'B', 'C', 'D', 'E'] },
        { key: 'explanation', label: 'Answer Explanation', type: 'textarea' },
        { key: 'questionId', label: 'Generated Question ID', type: 'string' },
        { key: 'imageUrl', label: 'Attached Image', type: 'image' },
        { key: 'status', label: 'Status', type: 'enum', options: ['Pending Review', 'Approved', 'Rejected', 'Draft'] }
      ]
    }
  ];

  const getInitialFormFromUrl = () => {
    try {
      const formParam = new URLSearchParams(window.location.search).get('form');
      if (formParam) {
        const matched = FORM_DEFINITIONS.find((f) => f.id === formParam);
        if (matched) return { subTab: 'forms' as const, formDef: matched };
      }
      if (window.location.pathname.includes('/admin/certificates')) {
        const certReqForm = FORM_DEFINITIONS.find((f) => f.id === 'certificate_requests');
        if (certReqForm) return { subTab: 'forms' as const, formDef: certReqForm };
      }
    } catch {
      // Ignore URL parse error
    }
    return { subTab: 'dashboard' as const, formDef: FORM_DEFINITIONS[1] };
  };
  const initialFormSelection = getInitialFormFromUrl();

  // Core Management States
  const [activeSubTab, setActiveSubTab] = useState<'dashboard' | 'forms' | 'logs' | 'recycle'>(initialFormSelection.subTab);
  const [selectedFormDef, setSelectedFormDef] = useState<FormDefinition>(initialFormSelection.formDef);
  const [formData, setFormData] = useState<{ [formId: string]: any[] }>({});
  const [recycleBin, setRecycleBin] = useState<any[]>([]);
  const [auditLogs, setAuditLogs] = useState<any[]>([]);
  const [systemNotifications, setSystemNotifications] = useState<any[]>([]);
  const [audioNotificationsEnabled, setAudioNotificationsEnabled] = useState(true);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const handlePop = () => {
      try {
        const formParam = new URLSearchParams(window.location.search).get('form');
        if (formParam) {
          const matched = FORM_DEFINITIONS.find((f) => f.id === formParam);
          if (matched) {
            setSelectedFormDef(matched);
            setActiveSubTab('forms');
          }
        }
      } catch {
        // Ignore
      }
    };
    window.addEventListener('popstate', handlePop);
    return () => window.removeEventListener('popstate', handlePop);
  }, []);

  // Table Sorting, Searching, and Pagination States
  const [searchTerm, setSearchTerm] = useState('');
  const [filterStatus, setFilterStatus] = useState('');
  const [filterDateRange, setFilterDateRange] = useState({ start: '', end: '' });
  const [sortColumn, setSortColumn] = useState('');
  const [sortOrder, setSortOrder] = useState<'asc' | 'desc'>('desc');
  const [selectedRowIds, setSelectedRowIds] = useState<string[]>([]);
  const [currentPage, setCurrentPage] = useState(1);
  const [rowsPerPage, setRowsPerPage] = useState(10);

  // Detail Modal & Inline Edit Modal States
  const [selectedRecord, setSelectedRecord] = useState<any | null>(null);
  const [isEditing, setIsEditing] = useState(false);
  const [editRecordBuffer, setEditRecordBuffer] = useState<any | null>(null);
  const [adminNotesBuffer, setAdminNotesBuffer] = useState('');
  const [imageZoomUrl, setImageZoomUrl] = useState<string | null>(null);

  // Web Audio Synthesis for real-time form alert sound effect
  const playAlertSound = () => {
    if (!audioNotificationsEnabled) return;
    try {
      const audioCtx = new (window.AudioContext || (window as any).webkitAudioContext)();
      const oscillator = audioCtx.createOscillator();
      const gainNode = audioCtx.createGain();
      oscillator.connect(gainNode);
      gainNode.connect(audioCtx.destination);
      oscillator.type = 'sine';
      oscillator.frequency.setValueAtTime(880, audioCtx.currentTime); // Standard notification ring
      gainNode.gain.setValueAtTime(0.06, audioCtx.currentTime);
      oscillator.start();
      oscillator.stop(audioCtx.currentTime + 0.12);
    } catch (err) {
      console.warn("Sound blocked by browser configuration:", err);
    }
  };

  // Real-time listener for all collections
  useEffect(() => {
    setLoading(true);
    const unsubscribes: (() => void)[] = [];
    const firstLoads: { [key: string]: boolean } = {};

    FORM_DEFINITIONS.forEach((formDef) => {
      firstLoads[formDef.id] = true;
      const colRef = collection(db, formDef.id);
      
      const unsub = onSnapshot(colRef, (snapshot) => {
        const records: any[] = [];
        snapshot.forEach((docSnap) => {
          records.push({ id: docSnap.id, ...docSnap.data() });
        });

        // Dynamic status check or mapping if missing
        const stabilizedRecords = records.map(r => {
          if (r.status === undefined) {
            // Safe fallback defaults
            if (r.paymentStatus) r.status = r.paymentStatus;
            else r.status = 'Approved';
          }
          return r;
        });

        setFormData((prev) => ({
          ...prev,
          [formDef.id]: stabilizedRecords
        }));

        // Detect NEW submissions (only AFTER initial load completed)
        if (!firstLoads[formDef.id] && snapshot.docChanges().some(change => change.type === 'added')) {
          const newDoc = snapshot.docChanges().find(change => change.type === 'added')?.doc;
          if (newDoc) {
            const data = newDoc.data();
            const applicantName = data.fullName || data.contributorName || 'Anonymous';
            
            // Push to notification queue
            const newNotif = {
              id: Math.random().toString(),
              formTitle: formDef.title,
              applicantName,
              timestamp: new Date().toISOString(),
              read: false
            };
            
            setSystemNotifications((prev) => [newNotif, ...prev]);
            playAlertSound();
          }
        }

        firstLoads[formDef.id] = false;
      }, (err) => {
        console.error(`Firestore real-time subscription failed for ${formDef.id}:`, err);
      });

      unsubscribes.push(unsub);
    });

    // Subscribing to Audit Logs
    const auditUnsub = onSnapshot(collection(db, 'audit_logs'), (snapshot) => {
      const logs: any[] = [];
      snapshot.forEach((docSnap) => {
        logs.push({ id: docSnap.id, ...docSnap.data() });
      });
      // Sort audit logs desc by date
      logs.sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime());
      setAuditLogs(logs);
    });
    unsubscribes.push(auditUnsub);

    // Subscribing to Recycle Bin
    const recycleUnsub = onSnapshot(collection(db, 'forms_recycle_bin'), (snapshot) => {
      const items: any[] = [];
      snapshot.forEach((docSnap) => {
        items.push({ id: docSnap.id, ...docSnap.data() });
      });
      setRecycleBin(items);
    });
    unsubscribes.push(recycleUnsub);

    setLoading(false);

    return () => {
      unsubscribes.forEach((unsub) => unsub());
    };
  }, []);

  // Filter & Search records based on configuration
  const processedRecords = useMemo(() => {
    const records = formData[selectedFormDef.id] || [];
    let filtered = [...records];

    // Global text search across all defined keys in schema
    if (searchTerm.trim()) {
      const term = searchTerm.toLowerCase();
      filtered = filtered.filter((row) => {
        return selectedFormDef.fields.some((field) => {
          const value = row[field.key];
          if (value === undefined || value === null) return false;
          return String(value).toLowerCase().includes(term);
        });
      });
    }

    // Filter by Status Dropdown
    if (filterStatus) {
      filtered = filtered.filter((row) => {
        const status = (row.status || '').toLowerCase();
        return status === filterStatus.toLowerCase();
      });
    }

    // Filter by Date Range
    if (filterDateRange.start) {
      const startDate = new Date(filterDateRange.start);
      filtered = filtered.filter((row) => {
        const rDate = new Date(row[selectedFormDef.dateField] || row.createdAt);
        return rDate >= startDate;
      });
    }
    if (filterDateRange.end) {
      const endDate = new Date(filterDateRange.end);
      endDate.setHours(23, 59, 59, 999); // Safe bounds
      filtered = filtered.filter((row) => {
        const rDate = new Date(row[selectedFormDef.dateField] || row.createdAt);
        return rDate <= endDate;
      });
    }

    // Sorting columns dynamically
    if (sortColumn) {
      filtered.sort((a, b) => {
        let valA = a[sortColumn];
        let valB = b[sortColumn];

        if (valA === undefined || valA === null) return 1;
        if (valB === undefined || valB === null) return -1;

        if (typeof valA === 'string') {
          return sortOrder === 'asc' 
            ? valA.localeCompare(valB) 
            : valB.localeCompare(valA);
        } else {
          return sortOrder === 'asc' 
            ? (valA > valB ? 1 : -1) 
            : (valA < valB ? 1 : -1);
        }
      });
    } else {
      // Default fallback sorted by submission date descending
      filtered.sort((a, b) => {
        const dateA = new Date(a[selectedFormDef.dateField] || 0).getTime();
        const dateB = new Date(b[selectedFormDef.dateField] || 0).getTime();
        return dateB - dateA;
      });
    }

    return filtered;
  }, [formData, selectedFormDef, searchTerm, filterStatus, filterDateRange, sortColumn, sortOrder]);

  // Paginated Sliced Records
  const paginatedRecords = useMemo(() => {
    const startIndex = (currentPage - 1) * rowsPerPage;
    return processedRecords.slice(startIndex, startIndex + rowsPerPage);
  }, [processedRecords, currentPage, rowsPerPage]);

  const totalPages = Math.ceil(processedRecords.length / rowsPerPage) || 1;

  // Actions logging helper
  const logAdminAction = async (action: string, targetId: string, details: string) => {
    try {
      await addDoc(collection(db, 'audit_logs'), {
        action,
        performedBy: adminUser.email,
        performedByRole: 'admin',
        targetCollection: selectedFormDef.id,
        targetId,
        timestamp: new Date().toISOString(),
        details,
        deviceInfo: navigator.userAgent,
        ipAddress: 'System Console'
      });
    } catch (err) {
      console.error("Failed to append admin audit log:", err);
    }
  };

  // Perform single status updates
  const handleUpdateStatus = async (recordId: string, newStatus: string) => {
    try {
      const docRef = doc(db, selectedFormDef.id, recordId);
      await updateDoc(docRef, { status: newStatus });
      await logAdminAction('Status Changed', recordId, `Updated status to ${newStatus}.`);
      
      // Update selected record view in-place if open
      if (selectedRecord && selectedRecord.id === recordId) {
        setSelectedRecord((prev: any) => ({ ...prev, status: newStatus }));
      }
    } catch (err: any) {
      alert(`Status update failed: ${err.message}`);
    }
  };

  // Append Admin internal review notes
  const handleSaveAdminNotes = async () => {
    if (!selectedRecord) return;
    try {
      const docRef = doc(db, selectedFormDef.id, selectedRecord.id);
      await updateDoc(docRef, { adminNotes: adminNotesBuffer.trim() });
      await logAdminAction('Admin Notes Updated', selectedRecord.id, `Saved custom admin feedback.`);
      setSelectedRecord((prev: any) => ({ ...prev, adminNotes: adminNotesBuffer.trim() }));
      alert('Admin notes successfully saved.');
    } catch (err: any) {
      alert(`Failed to save admin notes: ${err.message}`);
    }
  };

  // Save edits from edit modal
  const handleSaveRecordEdits = async () => {
    if (!editRecordBuffer) return;
    try {
      const docRef = doc(db, selectedFormDef.id, editRecordBuffer.id);
      // Clean undefined variables to prevent Firestore addDoc/updateDoc failures
      const cleanPayload = Object.fromEntries(
        Object.entries(editRecordBuffer).filter(([_, value]) => value !== undefined)
      );
      
      await setDoc(docRef, cleanPayload, { merge: true });
      await logAdminAction('Record Edited', editRecordBuffer.id, `Modified record fields manually.`);
      
      setSelectedRecord(editRecordBuffer);
      setIsEditing(false);
      setEditRecordBuffer(null);
      alert('Record changes saved successfully!');
    } catch (err: any) {
      alert(`Edit save failed: ${err.message}`);
    }
  };

  // Soft delete (Moves to Recycle Bin)
  const handleSoftDeleteRecord = async (record: any) => {
    if (!window.confirm('Are you sure you want to move this submission to the Recycle Bin?')) return;
    try {
      // 1. Move to Recycle Bin
      await addDoc(collection(db, 'forms_recycle_bin'), {
        originalId: record.id,
        originalCollection: selectedFormDef.id,
        collectionTitle: selectedFormDef.title,
        dataPayload: record,
        deletedAt: new Date().toISOString(),
        deletedBy: adminUser.email
      });

      // 2. Delete from original collection
      await deleteDoc(doc(db, selectedFormDef.id, record.id));
      await logAdminAction('Soft Deleted', record.id, `Moved record to system Recycle Bin.`);
      
      setSelectedRowIds((prev) => prev.filter(id => id !== record.id));
      if (selectedRecord && selectedRecord.id === record.id) {
        setSelectedRecord(null);
      }
      alert('Record moved to Recycle Bin successfully.');
    } catch (err: any) {
      alert(`Failed to delete record: ${err.message}`);
    }
  };

  // Bulk actions handlers
  const handleBulkApprove = async () => {
    if (selectedRowIds.length === 0) return alert('No records selected.');
    if (!window.confirm(`Bulk approve ${selectedRowIds.length} selected records?`)) return;
    
    try {
      for (const id of selectedRowIds) {
        const docRef = doc(db, selectedFormDef.id, id);
        const statusVal = selectedFormDef.id === 'submitted_questions' ? 'Approved' : 'Approved';
        await updateDoc(docRef, { status: statusVal });
        await logAdminAction('Bulk Approved', id, `Updated state in batch process.`);
      }
      setSelectedRowIds([]);
      alert(`Successfully approved ${selectedRowIds.length} records.`);
    } catch (err: any) {
      alert(`Bulk approval completed with issues: ${err.message}`);
    }
  };

  const handleBulkReject = async () => {
    if (selectedRowIds.length === 0) return alert('No records selected.');
    if (!window.confirm(`Bulk reject ${selectedRowIds.length} selected records?`)) return;
    
    try {
      for (const id of selectedRowIds) {
        const docRef = doc(db, selectedFormDef.id, id);
        await updateDoc(docRef, { status: 'Rejected' });
        await logAdminAction('Bulk Rejected', id, `Rejected state in batch process.`);
      }
      setSelectedRowIds([]);
      alert(`Successfully rejected ${selectedRowIds.length} records.`);
    } catch (err: any) {
      alert(`Bulk rejection completed with issues: ${err.message}`);
    }
  };

  const handleBulkDelete = async () => {
    if (selectedRowIds.length === 0) return alert('No records selected.');
    if (!window.confirm(`Bulk delete ${selectedRowIds.length} selected records?`)) return;

    try {
      const recordsToMove = (formData[selectedFormDef.id] || []).filter(r => selectedRowIds.includes(r.id));
      for (const record of recordsToMove) {
        await addDoc(collection(db, 'forms_recycle_bin'), {
          originalId: record.id,
          originalCollection: selectedFormDef.id,
          collectionTitle: selectedFormDef.title,
          dataPayload: record,
          deletedAt: new Date().toISOString(),
          deletedBy: adminUser.email
        });
        await deleteDoc(doc(db, selectedFormDef.id, record.id));
        await logAdminAction('Bulk Soft Deleted', record.id, `Batch soft-delete.`);
      }
      setSelectedRowIds([]);
      alert(`Bulk soft deleted ${recordsToMove.length} records.`);
    } catch (err: any) {
      alert(`Bulk deletion had issues: ${err.message}`);
    }
  };

  // Duplicate records helper
  const handleDuplicateRecord = async (record: any) => {
    try {
      const nameKey = selectedFormDef.primaryNameField;
      const duplicatedData = { ...record };
      delete duplicatedData.id;
      if (duplicatedData[nameKey]) {
        duplicatedData[nameKey] = `${duplicatedData[nameKey]} - Copy`;
      }
      duplicatedData.createdAt = new Date().toISOString();
      if (duplicatedData.email) {
        duplicatedData.email = `copy-${Math.floor(Math.random() * 1000)}-${duplicatedData.email}`;
      }
      if (duplicatedData.phone) {
        duplicatedData.phone = `00-${duplicatedData.phone}`;
      }
      
      const cleanPayload = Object.fromEntries(
        Object.entries(duplicatedData).filter(([_, value]) => value !== undefined)
      );

      const docRef = await addDoc(collection(db, selectedFormDef.id), cleanPayload);
      await logAdminAction('Record Duplicated', docRef.id, `Cloned original record ${record.id}`);
      alert('Record duplicated successfully (with non-collision email/phone patch).');
    } catch (err: any) {
      alert(`Duplication failed: ${err.message}`);
    }
  };

  // Recycle Bin restore/purge handlers
  const handleRestoreFromRecycle = async (item: any) => {
    try {
      const originalCol = item.originalCollection;
      const payload = item.dataPayload;
      
      // Save back to original Firestore collection
      await setDoc(doc(db, originalCol, item.originalId), payload);
      // Delete from recycle bin
      await deleteDoc(doc(db, 'forms_recycle_bin', item.id));
      
      await addDoc(collection(db, 'audit_logs'), {
        action: 'Recycle Restored',
        performedBy: adminUser.email,
        performedByRole: 'admin',
        targetCollection: originalCol,
        targetId: item.originalId,
        timestamp: new Date().toISOString(),
        details: `Restored soft-deleted document back to original state.`,
        deviceInfo: navigator.userAgent,
        ipAddress: 'System Console'
      });

      alert('Record restored successfully!');
    } catch (err: any) {
      alert(`Failed to restore record: ${err.message}`);
    }
  };

  const handlePermanentPurge = async (item: any) => {
    if (!window.confirm('CRITICAL WARNING: This will permanently delete this record forever. There is no undo. Proceed?')) return;
    try {
      await deleteDoc(doc(db, 'forms_recycle_bin', item.id));
      alert('Record purged permanently.');
    } catch (err: any) {
      alert(`Failed to purge record: ${err.message}`);
    }
  };

  // CSV and Excel spreadsheet download exporters
  const handleExportCSV = () => {
    const records = processedRecords;
    if (records.length === 0) return alert('No records to export.');

    const headers = selectedFormDef.fields.map(f => f.label).join(',');
    const rows = records.map(r => {
      return selectedFormDef.fields.map(f => {
        let val = r[f.key];
        if (val === undefined || val === null) return '""';
        return `"${String(val).replace(/"/g, '""')}"`;
      }).join(',');
    });

    const csvContent = "data:text/csv;charset=utf-8," + [headers, ...rows].join('\n');
    const encodedUri = encodeURI(csvContent);
    const link = document.createElement("a");
    link.setAttribute("href", encodedUri);
    link.setAttribute("download", `Export_${selectedFormDef.id}_${new Date().toISOString().slice(0, 10)}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  const handleExportExcel = () => {
    const records = processedRecords;
    if (records.length === 0) return alert('No records to export.');

    // Map rows to label-keys for clean headers
    const dataToExport = records.map(r => {
      const obj: any = {};
      selectedFormDef.fields.forEach(f => {
        // Skip base64 image strings to keep Excel compact and non-corrupting
        if (f.type === 'image') {
          obj[f.label] = r[f.key] ? '[Image Asset Attached]' : '[No Asset]';
        } else {
          obj[f.label] = r[f.key];
        }
      });
      obj['Submission ID'] = r.id;
      obj['Date Created'] = r[selectedFormDef.dateField] || r.createdAt;
      return obj;
    });

    const ws = XLSX.utils.json_to_sheet(dataToExport);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "Submissions");
    XLSX.writeFile(wb, `Excel_Export_${selectedFormDef.id}_${new Date().toISOString().slice(0, 10)}.xlsx`);
  };

  // PDF single submission exporter
  const handleDownloadPDF = (record: any) => {
    try {
      const docPdf = new jsPDF();
      
      // Academy logo placement
      if (logoUrl) {
        try {
          docPdf.addImage(logoUrl, 'JPEG', 15, 12, 14, 14);
        } catch (imgErr) {
          console.error("Failed to add logo image to record PDF:", imgErr);
        }
      }

      // Main Academy Header
      docPdf.setFont('Helvetica', 'bold');
      docPdf.setFontSize(14);
      docPdf.setTextColor(15, 23, 42); // slate-900
      docPdf.text('TONYGISTS SMART TEST HUB', 32, 17);

      docPdf.setFont('Helvetica', 'normal');
      docPdf.setFontSize(8);
      docPdf.setTextColor(100, 116, 139); // slate-400
      docPdf.text("NIGERIA'S TRUSTED ONLINE TESTING & EXAMINATION PLATFORM", 32, 21);

      // Document Title
      docPdf.setFont('Helvetica', 'bold');
      docPdf.setFontSize(11);
      docPdf.setTextColor(30, 41, 59); // slate-800
      docPdf.text(`OFFICIAL RECORD LEDGER: ${selectedFormDef.title.toUpperCase()}`, 15, 33);

      docPdf.setDrawColor(200, 200, 200);
      docPdf.setLineWidth(0.5);
      docPdf.line(15, 36, 195, 36);

      docPdf.setFont('Helvetica', 'normal');
      docPdf.setFontSize(8);
      docPdf.setTextColor(100, 116, 139);
      docPdf.text(`Generated on ${new Date().toLocaleString()} | Super Admin: ${adminUser.email}`, 15, 41);
      docPdf.text(`Database ID: ${record.id}`, 15, 45);

      let yPos = 55;
      selectedFormDef.fields.forEach((f) => {
        if (f.type === 'image') return; // Skip image binary strings in PDF text alignment

        // Field Label
        docPdf.setFont('Helvetica', 'bold');
        docPdf.setFontSize(10);
        docPdf.setTextColor(71, 85, 105);
        docPdf.text(`${f.label}:`, 15, yPos);

        // Field Value
        docPdf.setFont('Helvetica', 'normal');
        docPdf.setFontSize(10);
        docPdf.setTextColor(15, 23, 42);
        const valStr = String(record[f.key] || 'N/A');
        
        // Wrap text for multiline textareas
        if (f.type === 'textarea') {
          const splitLines = docPdf.splitTextToSize(valStr, 120);
          docPdf.text(splitLines, 60, yPos);
          yPos += (splitLines.length * 5) + 2;
        } else {
          docPdf.text(valStr, 60, yPos);
          yPos += 7;
        }

        // New page bounds handling
        if (yPos > 270) {
          docPdf.addPage();
          yPos = 20;
        }
      });

      docPdf.setDrawColor(240, 240, 240);
      docPdf.line(15, yPos + 4, 195, yPos + 4);
      docPdf.setFont('Helvetica', 'bold');
      docPdf.text('STATUS RECONFIRMED:', 15, yPos + 10);
      docPdf.setFont('Courier', 'bold');
      docPdf.text(String(record.status || 'PENDING').toUpperCase(), 60, yPos + 10);

      docPdf.save(`Submission_Ledger_${selectedFormDef.id}_${record.id}.pdf`);
    } catch (err: any) {
      alert(`PDF Generation failed: ${err.message}`);
    }
  };

  // Toggle rows selection checkboxes
  const handleToggleRowSelection = (id: string) => {
    setSelectedRowIds((prev) => 
      prev.includes(id) ? prev.filter(r => r !== id) : [...prev, id]
    );
  };

  const handleSelectAllRows = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.checked) {
      setSelectedRowIds(paginatedRecords.map(r => r.id));
    } else {
      setSelectedRowIds([]);
    }
  };

  // Dashboard Stats Calculations
  const statsSummary = useMemo(() => {
    const summary: { [key: string]: { total: number; pending: number; approved: number; rejected: number } } = {};
    
    FORM_DEFINITIONS.forEach(f => {
      const list = formData[f.id] || [];
      summary[f.id] = {
        total: list.length,
        pending: list.filter(r => String(r.status || '').toLowerCase().includes('pending')).length,
        approved: list.filter(r => String(r.status || '').toLowerCase().includes('approved') || String(r.status || '').toLowerCase().includes('paid')).length,
        rejected: list.filter(r => String(r.status || '').toLowerCase().includes('rejected') || String(r.status || '').toLowerCase().includes('unpaid')).length,
      };
    });

    return summary;
  }, [formData]);

  const globalTotalSubmissions = (Object.values(statsSummary) as { total: number; pending: number; approved: number; rejected: number }[]).reduce((sum, item) => sum + item.total, 0);

  // Dynamic Chart Data Formats
  const formDistributionChartData = FORM_DEFINITIONS.map(f => ({
    name: f.title.replace(' Form', ''),
    Submissions: statsSummary[f.id]?.total || 0,
    Approved: statsSummary[f.id]?.approved || 0,
    Pending: statsSummary[f.id]?.pending || 0,
  }));

  const timelineChartData = useMemo(() => {
    // Gather timestamps and bucket them by week/date
    const datesBucket: { [key: string]: number } = {};
    FORM_DEFINITIONS.forEach(f => {
      const list = formData[f.id] || [];
      list.forEach(r => {
        const dStr = new Date(r[f.dateField] || r.createdAt || Date.now()).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
        datesBucket[dStr] = (datesBucket[dStr] || 0) + 1;
      });
    });

    // Convert to sorted array
    return Object.entries(datesBucket).map(([date, count]) => ({
      date,
      submissions: count
    })).slice(-10); // Display last 10 days
  }, [formData]);

  const COLORS = ['#6366f1', '#10b981', '#f59e0b', '#ef4444', '#8b5cf6'];

  return (
    <div className="bg-slate-950 min-h-screen text-slate-100 font-sans pb-12" id="forms-management-master">
      
      {/* Dynamic Notifications Banner */}
      <AnimatePresence>
        {systemNotifications.length > 0 && (
          <div className="bg-indigo-900 border-b border-indigo-700/60 p-3 flex justify-between items-center text-xs px-6 sm:px-8">
            <div className="flex items-center gap-2">
              <span className="flex h-2 w-2 relative">
                <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75"></span>
                <span className="relative inline-flex rounded-full h-2 w-2 bg-emerald-500"></span>
              </span>
              <p className="font-semibold text-indigo-100">
                New registration received: <span className="text-emerald-300">{systemNotifications[0].applicantName}</span> submitted <span className="font-bold underline">{systemNotifications[0].formTitle}</span>.
              </p>
            </div>
            <div className="flex items-center gap-3">
              <button 
                onClick={() => setSystemNotifications([])}
                className="text-[10px] text-indigo-300 hover:text-white uppercase tracking-wider font-extrabold"
              >
                Clear Alert
              </button>
            </div>
          </div>
        )}
      </AnimatePresence>

      {/* Header */}
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-6">
        <div className="flex flex-col md:flex-row justify-between items-start md:items-center bg-slate-900 p-6 rounded-2xl border border-slate-800 shadow-xl gap-4">
          <div>
            <div className="flex items-center gap-2">
              <Shield className="h-5 w-5 text-indigo-500" />
              <span className="text-[10px] font-bold text-indigo-400 uppercase tracking-widest font-mono">Central Forms Core v2.1</span>
            </div>
            <h1 className="text-2xl font-black text-white tracking-tight mt-1">Centralized Forms Management Dashboard</h1>
            <p className="text-xs text-slate-400 mt-0.5">Comprehensive real-time tracking, validation, audit logs, and status workflow controls for all five system forms.</p>
          </div>

          {/* Sound Notification Control Switch */}
          <button 
            onClick={() => {
              setAudioNotificationsEnabled(!audioNotificationsEnabled);
              playAlertSound();
            }}
            className={`flex items-center gap-2 px-3.5 py-1.5 rounded-xl text-xs font-bold transition-all border ${
              audioNotificationsEnabled 
                ? 'bg-emerald-950/40 border-emerald-500/30 text-emerald-300 hover:bg-emerald-900/50' 
                : 'bg-slate-900 border-slate-800 text-slate-400 hover:bg-slate-800'
            }`}
          >
            {audioNotificationsEnabled ? <Volume2 className="h-4 w-4" /> : <VolumeX className="h-4 w-4" />}
            <span>Sound alerts: {audioNotificationsEnabled ? 'ACTIVE' : 'MUTED'}</span>
          </button>
        </div>

        {/* Global Navigation Tabs */}
        <div className="flex flex-wrap gap-2 mt-6 border-b border-slate-800 pb-2">
          <button 
            onClick={() => setActiveSubTab('dashboard')}
            className={`px-4 py-2 rounded-lg text-xs font-bold flex items-center gap-2 transition cursor-pointer ${
              activeSubTab === 'dashboard' ? 'bg-indigo-600 text-white shadow-md shadow-indigo-600/10' : 'text-slate-400 hover:bg-slate-900 hover:text-white'
            }`}
          >
            <Activity className="h-4 w-4" />
            <span>Dashboard & Metrics</span>
          </button>
          
          <button 
            onClick={() => setActiveSubTab('forms')}
            className={`px-4 py-2 rounded-lg text-xs font-bold flex items-center gap-2 transition cursor-pointer ${
              activeSubTab === 'forms' ? 'bg-indigo-600 text-white shadow-md shadow-indigo-600/10' : 'text-slate-400 hover:bg-slate-900 hover:text-white'
            }`}
          >
            <Clipboard className="h-4 w-4" />
            <span>Form Databases</span>
          </button>

          <button 
            onClick={() => setActiveSubTab('logs')}
            className={`px-4 py-2 rounded-lg text-xs font-bold flex items-center gap-2 transition cursor-pointer ${
              activeSubTab === 'logs' ? 'bg-indigo-600 text-white shadow-md shadow-indigo-600/10' : 'text-slate-400 hover:bg-slate-900 hover:text-white'
            }`}
          >
            <History className="h-4 w-4" />
            <span>Visual Audit Logs</span>
            <span className="bg-slate-800 text-slate-400 text-[10px] px-1.5 py-0.5 rounded-full font-mono">{auditLogs.length}</span>
          </button>

          <button 
            onClick={() => setActiveSubTab('recycle')}
            className={`px-4 py-2 rounded-lg text-xs font-bold flex items-center gap-2 transition cursor-pointer ${
              activeSubTab === 'recycle' ? 'bg-indigo-600 text-white shadow-md shadow-indigo-600/10' : 'text-slate-400 hover:bg-slate-900 hover:text-white'
            }`}
          >
            <Archive className="h-4 w-4" />
            <span>Recycle Bin</span>
            <span className="bg-rose-950/50 text-rose-300 text-[10px] px-1.5 py-0.5 rounded-full border border-rose-900/35 font-mono">{recycleBin.length}</span>
          </button>
        </div>

        {/* SUBTAB 1: STATS DASHBOARD & METRICS */}
        {activeSubTab === 'dashboard' && (
          <div className="space-y-6 pt-6" id="view-dashboard-analytics">
            {/* Quick Metrics grid */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              <div className="bg-slate-900 p-5 rounded-2xl border border-slate-800 flex items-center justify-between">
                <div className="space-y-1">
                  <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider font-mono">Total Submissions</span>
                  <p className="text-3xl font-black text-white font-mono">{globalTotalSubmissions}</p>
                </div>
                <div className="bg-indigo-950/60 p-3 rounded-xl border border-indigo-500/20 text-indigo-400">
                  <Clipboard className="h-6 w-6" />
                </div>
              </div>

              <div className="bg-slate-900 p-5 rounded-2xl border border-slate-800 flex items-center justify-between">
                <div className="space-y-1">
                  <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider font-mono">Pending Review</span>
                  <p className="text-3xl font-black text-amber-500 font-mono">
                    {(Object.values(statsSummary) as { total: number; pending: number; approved: number; rejected: number }[]).reduce((sum, item) => sum + item.pending, 0)}
                  </p>
                </div>
                <div className="bg-amber-950/60 p-3 rounded-xl border border-amber-500/20 text-amber-400">
                  <Clock className="h-6 w-6" />
                </div>
              </div>

              <div className="bg-slate-900 p-5 rounded-2xl border border-slate-800 flex items-center justify-between">
                <div className="space-y-1">
                  <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider font-mono">Approved / Paid</span>
                  <p className="text-3xl font-black text-emerald-400 font-mono">
                    {(Object.values(statsSummary) as { total: number; pending: number; approved: number; rejected: number }[]).reduce((sum, item) => sum + item.approved, 0)}
                  </p>
                </div>
                <div className="bg-emerald-950/60 p-3 rounded-xl border border-emerald-500/20 text-emerald-400">
                  <CheckCircle2 className="h-6 w-6" />
                </div>
              </div>

              <div className="bg-slate-900 p-5 rounded-2xl border border-slate-800 flex items-center justify-between">
                <div className="space-y-1">
                  <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider font-mono">Growth Rate</span>
                  <div className="flex items-center gap-1.5 pt-0.5">
                    <TrendingUp className="h-4 w-4 text-indigo-400" />
                    <p className="text-lg font-black text-white font-mono">+12.4% <span className="text-xs text-slate-500 font-normal">W-o-W</span></p>
                  </div>
                </div>
                <div className="bg-slate-950 p-3 rounded-xl border border-slate-800 text-indigo-400">
                  <TrendingUp className="h-6 w-6" />
                </div>
              </div>
            </div>

            {/* Interactive charts visual mapping */}
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
              
              {/* Form Distribution Chart (BarChart) */}
              <div className="bg-slate-900 p-5 rounded-2xl border border-slate-800 lg:col-span-2 space-y-4">
                <div>
                  <h3 className="font-extrabold text-white text-sm">Form Distribution and Category Breakdown</h3>
                  <p className="text-[11px] text-slate-400 mt-0.5">Total count comparing Pending against Approved states for all five form databases.</p>
                </div>
                <div className="h-64 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={formDistributionChartData}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />
                      <XAxis dataKey="name" stroke="#64748b" fontSize={10} />
                      <YAxis stroke="#64748b" fontSize={10} />
                      <Tooltip contentStyle={{ backgroundColor: '#0f172a', borderColor: '#334155', color: '#f1f5f9' }} />
                      <Bar dataKey="Submissions" fill="#6366f1" radius={[4, 4, 0, 0]} />
                      <Bar dataKey="Approved" fill="#10b981" radius={[4, 4, 0, 0]} />
                      <Bar dataKey="Pending" fill="#f59e0b" radius={[4, 4, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </div>

              {/* Submissions Over Time Trend */}
              <div className="bg-slate-900 p-5 rounded-2xl border border-slate-800 space-y-4">
                <div>
                  <h3 className="font-extrabold text-white text-sm">Submission Intake Velocity</h3>
                  <p className="text-[11px] text-slate-400 mt-0.5">Timeline trends for overall inbound submission volumes over active date slots.</p>
                </div>
                <div className="h-64 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <AreaChart data={timelineChartData}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />
                      <XAxis dataKey="date" stroke="#64748b" fontSize={9} />
                      <YAxis stroke="#64748b" fontSize={9} />
                      <Tooltip contentStyle={{ backgroundColor: '#0f172a', borderColor: '#334155' }} />
                      <Area type="monotone" dataKey="submissions" stroke="#6366f1" fillOpacity={0.15} fill="#6366f1" />
                    </AreaChart>
                  </ResponsiveContainer>
                </div>
              </div>

            </div>

            {/* Structured Table summary of active collections */}
            <div className="bg-slate-900 rounded-2xl border border-slate-800 p-5 space-y-4">
              <div>
                <h3 className="font-extrabold text-white text-sm">System Database Performance Status</h3>
                <p className="text-[11px] text-slate-400 mt-0.5">Collection health records, read states, and processing summaries for active forms.</p>
              </div>

              <div className="overflow-x-auto rounded-xl border border-slate-800">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-950 text-slate-400 font-mono text-[10px] border-b border-slate-800">
                    <tr>
                      <th className="p-3">Form Database Name</th>
                      <th className="p-3">Collection Target</th>
                      <th className="p-3">Total Registered</th>
                      <th className="p-3">Pending Action</th>
                      <th className="p-3">Approved / Paid</th>
                      <th className="p-3">Rejected</th>
                      <th className="p-3">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/60">
                    {FORM_DEFINITIONS.map(f => (
                      <tr key={f.id} className="hover:bg-slate-900/40">
                        <td className="p-3 font-bold text-white">{f.title}</td>
                        <td className="p-3 font-mono text-slate-400 text-[11px]">/{f.id}</td>
                        <td className="p-3 font-bold font-mono text-indigo-400">{statsSummary[f.id]?.total || 0}</td>
                        <td className="p-3 font-bold font-mono text-amber-500">{statsSummary[f.id]?.pending || 0}</td>
                        <td className="p-3 font-bold font-mono text-emerald-400">{statsSummary[f.id]?.approved || 0}</td>
                        <td className="p-3 font-bold font-mono text-rose-500">{statsSummary[f.id]?.rejected || 0}</td>
                        <td className="p-3">
                          <span className="text-[9px] bg-emerald-950 text-emerald-400 border border-emerald-900 px-2 py-0.5 rounded-full font-bold uppercase tracking-wider">
                            ACTIVE 🟢
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}

        {/* SUBTAB 2: DATA TABLES AND RECORDS MANAGER */}
        {activeSubTab === 'forms' && (
          <div className="space-y-6 pt-6" id="view-records-manager">
            
            {/* Form Selection Rails */}
            <div className="flex flex-wrap gap-2 p-1.5 bg-slate-900 border border-slate-800 rounded-xl">
              {FORM_DEFINITIONS.map(f => (
                <button 
                  key={f.id}
                  onClick={() => {
                    setSelectedFormDef(f);
                    setSelectedRowIds([]);
                    setCurrentPage(1);
                  }}
                  className={`flex-1 min-w-[150px] px-3 py-2 rounded-lg text-[11px] font-extrabold uppercase tracking-wider transition-colors cursor-pointer text-center ${
                    selectedFormDef.id === f.id 
                      ? 'bg-slate-800 text-white border border-indigo-500/25 shadow-xs' 
                      : 'text-slate-400 hover:bg-slate-950 hover:text-white'
                  }`}
                >
                  {f.title.replace(' Form', '')}
                </button>
              ))}
            </div>

            {/* Advanced Filters Toolbar */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-3 bg-slate-900 p-4 rounded-xl border border-slate-800 text-xs items-center">
              
              {/* Dynamic search input */}
              <div className="lg:col-span-4 relative">
                <Search className="absolute left-3 top-2.5 h-4 w-4 text-slate-500" />
                <input 
                  type="text"
                  placeholder={`Search across all fields in ${selectedFormDef.title}...`}
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  className="w-full bg-slate-950 border border-slate-800 rounded-lg pl-9 pr-4 py-2 text-xs text-slate-200 outline-none focus:ring-1 focus:ring-indigo-500"
                />
              </div>

              {/* Status Filter dropdown */}
              <div className="lg:col-span-2">
                <select
                  value={filterStatus}
                  onChange={(e) => setFilterStatus(e.target.value)}
                  className="w-full bg-slate-950 border border-slate-800 rounded-lg px-3 py-2 text-xs text-slate-200 outline-none"
                >
                  <option value="">All Statuses</option>
                  <option value="Approved">Approved</option>
                  <option value="Pending">Pending</option>
                  <option value="Rejected">Rejected</option>
                  <option value="Paid">Paid (Enrollment Only)</option>
                  <option value="Unpaid">Unpaid (Enrollment Only)</option>
                </select>
              </div>

              {/* Date Filters start/end */}
              <div className="lg:col-span-4 flex items-center gap-2">
                <input 
                  type="date"
                  value={filterDateRange.start}
                  onChange={(e) => setFilterDateRange((prev) => ({ ...prev, start: e.target.value }))}
                  className="bg-slate-950 border border-slate-800 rounded-lg px-2 py-1.5 text-xs text-slate-300 w-full outline-none"
                  title="Submission date range start"
                />
                <span className="text-slate-500 text-[10px] uppercase font-mono">to</span>
                <input 
                  type="date"
                  value={filterDateRange.end}
                  onChange={(e) => setFilterDateRange((prev) => ({ ...prev, end: e.target.value }))}
                  className="bg-slate-950 border border-slate-800 rounded-lg px-2 py-1.5 text-xs text-slate-300 w-full outline-none"
                  title="Submission date range end"
                />
              </div>

              {/* Clear button */}
              <div className="lg:col-span-2 flex justify-end gap-2">
                <button 
                  onClick={() => {
                    setSearchTerm('');
                    setFilterStatus('');
                    setFilterDateRange({ start: '', end: '' });
                  }}
                  className="px-3 py-2 bg-slate-950 hover:bg-slate-800 text-slate-400 hover:text-white rounded-lg transition-colors w-full text-center font-bold"
                >
                  Clear Filters
                </button>
              </div>

            </div>

            {/* Batch Processing operations panel */}
            {selectedRowIds.length > 0 && (
              <motion.div 
                initial={{ opacity: 0, y: -5 }}
                animate={{ opacity: 1, y: 0 }}
                className="bg-indigo-950/40 border border-indigo-500/30 rounded-xl p-3 flex justify-between items-center text-xs text-indigo-200"
              >
                <div className="flex items-center gap-2 font-mono">
                  <Info className="h-4 w-4 text-indigo-400" />
                  <span>Batch Operations Locked: <strong>{selectedRowIds.length} records selected</strong></span>
                </div>
                <div className="flex items-center gap-2">
                  <button 
                    onClick={handleBulkApprove}
                    className="bg-emerald-600 hover:bg-emerald-700 text-white font-bold px-3 py-1.5 rounded-lg transition-all"
                  >
                    Bulk Approve Selected
                  </button>
                  <button 
                    onClick={handleBulkReject}
                    className="bg-amber-600 hover:bg-amber-700 text-white font-bold px-3 py-1.5 rounded-lg transition-all"
                  >
                    Bulk Reject Selected
                  </button>
                  <button 
                    onClick={handleBulkDelete}
                    className="bg-rose-600 hover:bg-rose-700 text-white font-bold px-3 py-1.5 rounded-lg transition-all"
                  >
                    Bulk Delete Selected
                  </button>
                </div>
              </motion.div>
            )}

            {/* Master Data Table Container */}
            <div className="bg-slate-900 rounded-2xl border border-slate-800 overflow-hidden shadow-2xl">
              
              {/* Toolbar Actions */}
              <div className="p-4 bg-slate-950/40 border-b border-slate-800 flex justify-between items-center flex-wrap gap-2">
                <span className="text-[11px] text-slate-400 font-mono font-bold uppercase tracking-wider">
                  Displaying {processedRecords.length} record(s) matches
                </span>

                <div className="flex items-center gap-2">
                  <button 
                    onClick={handleExportCSV}
                    className="bg-slate-900 hover:bg-slate-800 text-slate-300 hover:text-white border border-slate-800 px-3 py-1.5 rounded-lg text-xs font-bold transition flex items-center gap-1.5"
                  >
                    <Download className="h-3.5 w-3.5" />
                    <span>CSV Export</span>
                  </button>
                  
                  <button 
                    onClick={handleExportExcel}
                    className="bg-emerald-950/50 hover:bg-emerald-900/50 text-emerald-300 hover:text-white border border-emerald-900/50 px-3 py-1.5 rounded-lg text-xs font-bold transition flex items-center gap-1.5"
                  >
                    <FileSpreadsheet className="h-3.5 w-3.5" />
                    <span>Excel Export</span>
                  </button>
                </div>
              </div>

              {/* Data Table */}
              <div className="overflow-x-auto min-h-[350px]">
                <table className="w-full text-left text-xs table-auto divide-y divide-slate-800/50">
                  <thead className="bg-slate-950 text-slate-400 font-mono text-[10px] uppercase border-b border-slate-800">
                    <tr>
                      <th className="p-3 w-8">
                        <input 
                          type="checkbox"
                          checked={selectedRowIds.length === paginatedRecords.length && paginatedRecords.length > 0}
                          onChange={handleSelectAllRows}
                          className="rounded text-indigo-600"
                        />
                      </th>
                      
                      {/* Dynamically header map based on configured keys */}
                      <th className="p-3">
                        <button 
                          onClick={() => {
                            setSortColumn(selectedFormDef.primaryNameField);
                            setSortOrder(sortOrder === 'asc' ? 'desc' : 'asc');
                          }}
                          className="flex items-center gap-1.5 text-left hover:text-white uppercase"
                        >
                          <span>Candidate Name</span>
                          <ArrowUpDown className="h-3 w-3 text-slate-500" />
                        </button>
                      </th>

                      <th className="p-3">Email Address</th>
                      <th className="p-3">Phone Number</th>
                      
                      <th className="p-3">
                        <button 
                          onClick={() => {
                            setSortColumn(selectedFormDef.dateField);
                            setSortOrder(sortOrder === 'asc' ? 'desc' : 'asc');
                          }}
                          className="flex items-center gap-1.5 text-left hover:text-white uppercase"
                        >
                          <span>Submitted At</span>
                          <ArrowUpDown className="h-3 w-3 text-slate-500" />
                        </button>
                      </th>

                      <th className="p-3 text-center">Status</th>
                      <th className="p-3 text-right">Actions</th>
                    </tr>
                  </thead>

                  <tbody className="divide-y divide-slate-800/50 text-slate-300">
                    {paginatedRecords.map((row) => {
                      const name = row[selectedFormDef.primaryNameField] || 'N/A';
                      const email = row[selectedFormDef.primaryEmailField] || 'N/A';
                      const phone = row[selectedFormDef.primaryPhoneField] || 'N/A';
                      const dateVal = row[selectedFormDef.dateField] || row.createdAt || '';
                      const dateStr = dateVal ? new Date(dateVal).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' }) : 'N/A';
                      const status = row.status || 'Pending';

                      const isSelected = selectedRowIds.includes(row.id);

                      return (
                        <tr 
                          key={row.id} 
                          className={`hover:bg-slate-900/30 transition-colors ${
                            isSelected ? 'bg-indigo-950/20' : ''
                          }`}
                        >
                          <td className="p-3">
                            <input 
                              type="checkbox"
                              checked={isSelected}
                              onChange={() => handleToggleRowSelection(row.id)}
                              className="rounded text-indigo-600"
                            />
                          </td>

                          {/* Primary Name details */}
                          <td className="p-3 font-bold text-white max-w-[200px] truncate">
                            <div className="flex items-center gap-2">
                              {/* Thumbnail preview if CBT or Enrollment passportphoto exists */}
                              {(row.passportPhoto || row.receiptUrl) && (
                                <img 
                                  src={row.passportPhoto || row.receiptUrl} 
                                  alt="Preview" 
                                  className="h-6 w-6 rounded-full object-cover border border-slate-700 shrink-0"
                                  referrerPolicy="no-referrer"
                                />
                              )}
                              <span>{name}</span>
                            </div>
                          </td>

                          <td className="p-3 font-mono text-slate-400 text-[11px] truncate max-w-[150px]">{email}</td>
                          <td className="p-3 font-mono text-[11px]">{phone}</td>
                          <td className="p-3 text-slate-400 font-mono text-[11px]">{dateStr}</td>
                          
                          {/* Colored badge based on status value */}
                          <td className="p-3 text-center">
                            <span className={`inline-block text-[9px] px-2 py-0.5 rounded-full font-extrabold uppercase tracking-wider ${
                              status.toLowerCase().includes('approved') || status.toLowerCase().includes('paid')
                                ? 'bg-emerald-950 text-emerald-400 border border-emerald-900'
                                : status.toLowerCase().includes('rejected') || status.toLowerCase().includes('unpaid')
                                ? 'bg-rose-950 text-rose-400 border border-rose-900'
                                : 'bg-amber-950 text-amber-400 border border-amber-900'
                            }`}>
                              {status}
                            </span>
                          </td>

                          {/* Compact Action buttons */}
                          <td className="p-3 text-right">
                            <div className="inline-flex gap-1.5">
                              <button 
                                onClick={() => {
                                  setSelectedRecord(row);
                                  setAdminNotesBuffer(row.adminNotes || '');
                                }}
                                className="p-1.5 bg-slate-950 border border-slate-800 text-slate-400 hover:text-white rounded-lg transition-colors cursor-pointer"
                                title="View Details"
                              >
                                <Eye className="h-3.5 w-3.5" />
                              </button>
                              
                              <button 
                                onClick={() => {
                                  setEditRecordBuffer({ ...row });
                                  setIsEditing(true);
                                }}
                                className="p-1.5 bg-slate-950 border border-slate-800 text-slate-400 hover:text-white rounded-lg transition-colors cursor-pointer"
                                title="Edit Record"
                              >
                                <Edit2 className="h-3.5 w-3.5" />
                              </button>

                              <button 
                                onClick={() => handleDuplicateRecord(row)}
                                className="p-1.5 bg-slate-950 border border-slate-800 text-slate-400 hover:text-white rounded-lg transition-colors cursor-pointer"
                                title="Duplicate / Clone"
                              >
                                <Copy className="h-3.5 w-3.5" />
                              </button>

                              <button 
                                onClick={() => handleSoftDeleteRecord(row)}
                                className="p-1.5 bg-rose-950/40 border border-rose-900/35 text-rose-400 hover:text-white rounded-lg transition-colors cursor-pointer"
                                title="Trash (Soft Delete)"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}

                    {paginatedRecords.length === 0 && (
                      <tr>
                        <td colSpan={7} className="p-8 text-center text-slate-500 font-mono">
                          No matching records found inside /{selectedFormDef.id}. Add or submit forms first.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>

              {/* Table Pagination controls */}
              <div className="p-4 bg-slate-950/40 border-t border-slate-800 flex flex-col sm:flex-row justify-between items-center gap-4 text-xs font-mono text-slate-400">
                <div className="flex items-center gap-2">
                  <span>Show</span>
                  <select
                    value={rowsPerPage}
                    onChange={(e) => {
                      setRowsPerPage(Number(e.target.value));
                      setCurrentPage(1);
                    }}
                    className="bg-slate-950 border border-slate-800 rounded px-1.5 py-1 text-slate-300"
                  >
                    <option value="5">5</option>
                    <option value="10">10</option>
                    <option value="25">25</option>
                    <option value="50">50</option>
                  </select>
                  <span>records per page</span>
                </div>

                <div className="flex items-center gap-1.5">
                  <button 
                    onClick={() => setCurrentPage(prev => Math.max(prev - 1, 1))}
                    disabled={currentPage === 1}
                    className="p-1.5 bg-slate-950 border border-slate-800 text-slate-400 rounded hover:text-white disabled:opacity-40"
                  >
                    <ChevronLeft className="h-4 w-4" />
                  </button>
                  
                  <span>Page <strong>{currentPage}</strong> of <strong>{totalPages}</strong></span>

                  <button 
                    onClick={() => setCurrentPage(prev => Math.min(prev + 1, totalPages))}
                    disabled={currentPage === totalPages}
                    className="p-1.5 bg-slate-950 border border-slate-800 text-slate-400 rounded hover:text-white disabled:opacity-40"
                  >
                    <ChevronRight className="h-4 w-4" />
                  </button>
                </div>
              </div>

            </div>

          </div>
        )}

        {/* SUBTAB 3: VISUAL AUDIT TRAIL TIMELINE */}
        {activeSubTab === 'logs' && (
          <div className="space-y-6 pt-6 animate-fadeIn" id="view-audit-logs">
            <div className="bg-slate-900 rounded-2xl border border-slate-800 p-5 space-y-4">
              <div>
                <h3 className="font-extrabold text-white text-md">System Operations Security Log Timeline</h3>
                <p className="text-xs text-slate-400 mt-0.5">Strict database audit trails monitoring all Super Admin additions, state modifications, deletions, and restores.</p>
              </div>

              {/* Log Timeline list */}
              <div className="space-y-4 pt-4 border-l-2 border-slate-800 pl-4 sm:pl-6 ml-2 font-sans text-xs">
                {auditLogs.map((log) => {
                  const dateStr = new Date(log.timestamp).toLocaleString();
                  return (
                    <div key={log.id} className="relative space-y-1">
                      {/* Timeline Dot mark */}
                      <span className="absolute -left-[25px] sm:-left-[33px] top-1.5 h-3.5 w-3.5 rounded-full border-4 border-slate-900 bg-indigo-500 shadow shadow-indigo-600/30"></span>
                      
                      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="bg-indigo-950 text-indigo-400 px-2 py-0.5 rounded font-mono text-[9px] font-bold border border-indigo-900 uppercase">
                            {log.action}
                          </span>
                          <span className="text-slate-400 font-mono text-[10px]">{log.performedBy} ({log.performedByRole})</span>
                        </div>
                        <span className="text-slate-500 font-mono text-[10px]">{dateStr}</span>
                      </div>

                      <p className="text-slate-300 font-medium leading-relaxed">{log.details}</p>
                      
                      <div className="flex gap-4 font-mono text-[10px] text-slate-500 pt-0.5">
                        <span>Terminal: {log.targetCollection || 'system'}</span>
                        <span className="truncate max-w-[200px]">Doc Target: {log.targetId || 'N/A'}</span>
                      </div>
                    </div>
                  );
                })}

                {auditLogs.length === 0 && (
                  <p className="text-slate-500 font-mono py-8 pl-4">No audit logs recorded inside the system yet.</p>
                )}
              </div>

            </div>
          </div>
        )}

        {/* SUBTAB 4: RECYCLE BIN */}
        {activeSubTab === 'recycle' && (
          <div className="space-y-6 pt-6 animate-fadeIn" id="view-recycle-bin">
            <div className="bg-slate-900 rounded-2xl border border-slate-800 p-5 space-y-4">
              <div>
                <h3 className="font-extrabold text-white text-md">Recycle Bin & Recently Deleted Submissions</h3>
                <p className="text-xs text-slate-400 mt-0.5">Safe repository of soft-deleted documents. You can instantly restore them back to their original collection or permanently purge them forever.</p>
              </div>

              {/* Recycle Bin Grid cards */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2">
                {recycleBin.map((item) => {
                  const name = item.dataPayload?.fullName || item.dataPayload?.contributorName || 'N/A';
                  const email = item.dataPayload?.email || item.dataPayload?.contributorEmail || 'N/A';
                  const deletedDate = new Date(item.deletedAt).toLocaleString();

                  return (
                    <div key={item.id} className="bg-slate-950 rounded-xl p-4 border border-slate-800 flex justify-between items-start gap-4 text-xs font-sans">
                      <div className="space-y-2 min-w-0 flex-1">
                        <div>
                          <span className="bg-rose-950/60 text-rose-400 border border-rose-900/40 text-[9px] font-bold uppercase tracking-wider px-2 py-0.5 rounded">
                            {item.collectionTitle || item.originalCollection}
                          </span>
                          <h4 className="font-bold text-white mt-1.5 truncate">{name}</h4>
                          <p className="text-slate-400 font-mono text-[11px] truncate">{email}</p>
                        </div>

                        <div className="space-y-0.5 font-mono text-[10px] text-slate-500">
                          <div>Deleted By: <span className="text-slate-400">{item.deletedBy}</span></div>
                          <div>Deleted At: <span className="text-slate-400">{deletedDate}</span></div>
                        </div>
                      </div>

                      <div className="flex flex-col gap-2 shrink-0">
                        <button 
                          onClick={() => handleRestoreFromRecycle(item)}
                          className="px-3 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white font-bold rounded-lg transition-all flex items-center gap-1 cursor-pointer text-center justify-center"
                        >
                          <Undo className="h-3 w-3" />
                          <span>Restore</span>
                        </button>
                        
                        <button 
                          onClick={() => handlePermanentPurge(item)}
                          className="px-3 py-1.5 bg-rose-600/10 hover:bg-rose-600/20 text-rose-400 hover:text-white border border-rose-900/35 font-bold rounded-lg transition-all flex items-center gap-1 cursor-pointer text-center justify-center"
                        >
                          <Trash className="h-3 w-3" />
                          <span>Purge</span>
                        </button>
                      </div>
                    </div>
                  );
                })}

                {recycleBin.length === 0 && (
                  <div className="md:col-span-2 text-center text-slate-500 font-mono py-12 border border-dashed border-slate-800 rounded-xl">
                    Recycle bin is completely empty. Soft deleted records will populate here.
                  </div>
                )}
              </div>

            </div>
          </div>
        )}

      </div>

      {/* MODAL 1: COMPLETE RECORD DETAILS MODAL */}
      {selectedRecord && !isEditing && (
        <div className="fixed inset-0 z-50 overflow-y-auto bg-slate-950/80 backdrop-blur-xs flex items-center justify-center p-4 text-xs font-sans print:hidden" id="record-details-modal">
          <div className="bg-slate-900 rounded-2xl border border-slate-800 w-full max-w-2xl overflow-hidden shadow-2xl flex flex-col max-h-[90vh]">
            
            {/* Modal Header */}
            <div className="p-4 bg-slate-950 border-b border-slate-800 flex items-center justify-between shrink-0">
              <div>
                <span className="text-[9px] font-mono font-bold tracking-wider text-indigo-400 uppercase">{selectedFormDef.title} Details</span>
                <h3 className="font-extrabold text-white text-sm">Submission ID: {selectedRecord.id}</h3>
              </div>
              <button 
                onClick={() => setSelectedRecord(null)}
                className="text-slate-400 hover:text-white p-1.5 hover:bg-slate-800 rounded-lg transition cursor-pointer"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {/* Modal Body scrollable */}
            <div className="p-5 overflow-y-auto space-y-6 text-slate-300">
              
              {/* Structured detail keys */}
              <div className="bg-slate-950 rounded-xl p-4 border border-slate-800 divide-y divide-slate-800/50 space-y-3.5">
                {selectedFormDef.fields.map((f) => {
                  const val = selectedRecord[f.key];

                  // Render normal fields
                  if (f.type === 'image') {
                    if (!val) return null;
                    return (
                      <div key={f.key} className="py-2 flex flex-col gap-2">
                        <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">{f.label}</span>
                        <div className="relative h-44 w-44 rounded-xl overflow-hidden border border-slate-800 bg-slate-900 group">
                          <img 
                            src={val} 
                            alt={f.label} 
                            className="h-full w-full object-cover cursor-zoom-in group-hover:scale-105 transition-transform"
                            onClick={() => setImageZoomUrl(val)}
                            referrerPolicy="no-referrer"
                          />
                        </div>
                        <span className="text-[9px] text-slate-500 font-mono">Click photograph above to enlarge</span>
                      </div>
                    );
                  }

                  return (
                    <div key={f.key} className="grid grid-cols-3 py-1.5 pt-2 items-start gap-4">
                      <span className="text-slate-400 font-medium">{f.label}</span>
                      <span className="col-span-2 font-bold text-white break-words">
                        {f.type === 'boolean' ? (val ? 'Yes 🟢' : 'No ❌') : String(val !== undefined && val !== null ? val : 'N/A')}
                      </span>
                    </div>
                  );
                })}

                <div className="grid grid-cols-3 py-1.5 pt-2 items-start gap-4">
                  <span className="text-slate-400 font-medium">Submission Timestamp</span>
                  <span className="col-span-2 font-mono text-[11px] text-slate-300">
                    {new Date(selectedRecord[selectedFormDef.dateField] || selectedRecord.createdAt).toLocaleString()}
                  </span>
                </div>
              </div>

              {/* Status Update Actions console */}
              <div className="bg-slate-950/60 p-4 rounded-xl border border-slate-800 space-y-3">
                <h4 className="font-bold text-white text-xs uppercase tracking-wider flex items-center gap-1.5">
                  <SlidersHorizontal className="h-4 w-4 text-indigo-400" />
                  <span>Update Submission Status workflow</span>
                </h4>
                
                <div className="flex flex-wrap gap-2">
                  <button 
                    onClick={() => handleUpdateStatus(selectedRecord.id, 'Approved')}
                    className="flex-1 bg-emerald-950 text-emerald-300 hover:bg-emerald-900 hover:text-white border border-emerald-900 px-3 py-2 rounded-lg font-bold transition text-center cursor-pointer"
                  >
                    Approve Submission
                  </button>
                  <button 
                    onClick={() => handleUpdateStatus(selectedRecord.id, 'Pending')}
                    className="flex-1 bg-amber-950 text-amber-300 hover:bg-amber-900 hover:text-white border border-amber-900 px-3 py-2 rounded-lg font-bold transition text-center cursor-pointer"
                  >
                    Mark as Pending Review
                  </button>
                  <button 
                    onClick={() => handleUpdateStatus(selectedRecord.id, 'Rejected')}
                    className="flex-1 bg-rose-950 text-rose-300 hover:bg-rose-900 hover:text-white border border-rose-900 px-3 py-2 rounded-lg font-bold transition text-center cursor-pointer"
                  >
                    Reject Registration
                  </button>
                </div>
              </div>

              {/* Internal notes area */}
              <div className="space-y-2">
                <label className="block text-[10px] font-bold text-slate-400 uppercase tracking-wider font-mono">Internal Review notes & Comments (Admin Only)</label>
                <textarea
                  placeholder="Enter custom remarks regarding payment authentication, passport quality, or verification records..."
                  value={adminNotesBuffer}
                  onChange={(e) => setAdminNotesBuffer(e.target.value)}
                  className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-xs text-white h-24 outline-none focus:ring-1 focus:ring-indigo-500"
                />
                <div className="flex justify-end">
                  <button 
                    onClick={handleSaveAdminNotes}
                    className="bg-indigo-600 hover:bg-indigo-700 text-white font-bold px-3 py-1.5 rounded-lg transition-colors cursor-pointer"
                  >
                    Save Notes
                  </button>
                </div>
              </div>

            </div>

            {/* Action control bar */}
            <div className="p-4 bg-slate-950 border-t border-slate-800 flex justify-between gap-3 shrink-0">
              <div className="flex gap-2">
                <button 
                  onClick={() => handleDownloadPDF(selectedRecord)}
                  className="px-3.5 py-2 bg-slate-900 hover:bg-slate-800 text-slate-300 hover:text-white border border-slate-800 rounded-lg font-bold transition flex items-center gap-1.5 cursor-pointer"
                >
                  <Download className="h-4 w-4" />
                  <span>Download Ledger</span>
                </button>
                <button 
                  onClick={() => window.print()}
                  className="px-3.5 py-2 bg-slate-900 hover:bg-slate-800 text-slate-300 hover:text-white border border-slate-800 rounded-lg font-bold transition flex items-center gap-1.5 cursor-pointer"
                >
                  <Printer className="h-4 w-4" />
                  <span>Print Details</span>
                </button>
              </div>

              <button 
                onClick={() => setSelectedRecord(null)}
                className="px-4 py-2 bg-slate-800 hover:bg-slate-700 text-white rounded-lg font-bold cursor-pointer"
              >
                Close Details
              </button>
            </div>

          </div>
        </div>
      )}

      {/* PRINT-ONLY LEDGER CARD */}
      {selectedRecord && (
        <div id="record-details-print-ledger" className="hidden print:block bg-white text-slate-900 p-8 font-sans max-w-4xl mx-auto">
          {/* Header with Logo and Title */}
          <div className="flex items-center justify-between border-b border-slate-300 pb-4 mb-6">
            <div className="flex items-center gap-4">
              {/* Logo */}
              {logoUrl && (
                <img 
                  src={logoUrl} 
                  alt="TonyGists Logo" 
                  className="h-14 w-14 object-contain rounded-lg border border-slate-200 animate-fadeIn" 
                  referrerPolicy="no-referrer"
                />
              )}
              <div>
                <h1 className="text-xl font-black text-slate-900 tracking-tight uppercase">
                  Tonygists Smart Test Hub
                </h1>
                <p className="text-[10px] font-semibold text-slate-500 uppercase tracking-wider">
                  Nigeria's Secure CBT Stage & Academy Portal
                </p>
              </div>
            </div>
            <div className="text-right">
              <span className="bg-slate-100 text-slate-800 border border-slate-200 text-[10px] font-black uppercase tracking-wider px-2.5 py-1 rounded-md">
                Official Ledger Sheet
              </span>
            </div>
          </div>

          {/* Title of the Form */}
          <h2 className="text-sm font-extrabold text-slate-800 uppercase tracking-wide">
            OFFICIAL RECORD LEDGER: {selectedFormDef.title.toUpperCase()}
          </h2>

          {/* Metadata */}
          <div className="text-[10px] text-slate-500 mt-2 space-y-0.5 border-b border-slate-200 pb-4 mb-6">
            <div>Generated on {new Date().toLocaleString()} | Super Admin: <span className="font-bold">{adminUser.email}</span></div>
            <div>Database ID: <span className="font-mono font-bold text-slate-700">{selectedRecord.id}</span></div>
          </div>

          {/* Details Table/Grid */}
          <div className="space-y-4 text-xs">
            {selectedFormDef.fields.map((f) => {
              const val = selectedRecord[f.key];
              if (f.type === 'image') {
                if (!val) return null;
                return (
                  <div key={f.key} className="grid grid-cols-3 py-2 items-start border-b border-slate-100 pb-2">
                    <span className="font-bold text-slate-600">{f.label}:</span>
                    <div className="col-span-2">
                      <img 
                        src={val} 
                        alt={f.label} 
                        className="h-24 w-24 object-cover rounded-md border border-slate-200"
                        referrerPolicy="no-referrer"
                      />
                    </div>
                  </div>
                );
              }

              return (
                <div key={f.key} className="grid grid-cols-3 py-1.5 items-start border-b border-slate-100">
                  <span className="font-bold text-slate-600">{f.label}:</span>
                  <span className="col-span-2 font-semibold text-slate-900 break-words">
                    {f.type === 'boolean' ? (val ? 'Yes' : 'No') : String(val !== undefined && val !== null ? val : 'N/A')}
                  </span>
                </div>
              );
            })}

            <div className="grid grid-cols-3 py-1.5 items-start border-b border-slate-100">
              <span className="font-bold text-slate-600">Submission Timestamp:</span>
              <span className="col-span-2 font-mono text-slate-800 font-semibold">
                {new Date(selectedRecord[selectedFormDef.dateField] || selectedRecord.createdAt).toLocaleString()}
              </span>
            </div>
          </div>

          {/* Footer Status Reconfirmed */}
          <div className="mt-8 pt-4 border-t border-slate-300 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <span className="text-xs font-black text-slate-800 uppercase tracking-wider">
                STATUS RECONFIRMED:
              </span>
              <span className="text-xs font-mono font-black text-slate-900 underline uppercase decoration-double">
                {String(selectedRecord.status || 'PENDING').toUpperCase()}
              </span>
            </div>
            <div className="text-[9px] text-slate-400 font-mono">
              Authorized &bull; TonyGists Verification Dispatcher
            </div>
          </div>
        </div>
      )}

      {/* MODAL 2: INLINE FORM EDITOR MODAL */}
      {isEditing && editRecordBuffer && (
        <div className="fixed inset-0 z-50 overflow-y-auto bg-slate-950/80 backdrop-blur-xs flex items-center justify-center p-4 text-xs font-sans" id="record-editor-modal">
          <div className="bg-slate-900 rounded-2xl border border-slate-800 w-full max-w-xl overflow-hidden shadow-2xl flex flex-col max-h-[90vh]">
            
            <div className="p-4 bg-slate-950 border-b border-slate-800 flex items-center justify-between shrink-0">
              <div>
                <span className="text-[10px] font-mono text-indigo-400 uppercase">Editor Panel</span>
                <h3 className="font-extrabold text-white text-sm">Modify Fields: {editRecordBuffer.id}</h3>
              </div>
              <button 
                onClick={() => {
                  setIsEditing(false);
                  setEditRecordBuffer(null);
                }}
                className="text-slate-400 hover:text-white p-1.5 rounded-lg transition"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {/* Editor fields scroll */}
            <div className="p-5 overflow-y-auto space-y-4 text-slate-300">
              {selectedFormDef.fields.map((f) => {
                const val = editRecordBuffer[f.key];

                if (f.type === 'image') return null; // Images cannot be directly edited via keyboard strings

                return (
                  <div key={f.key} className="space-y-1.5">
                    <label className="block text-[10px] font-bold text-slate-400 uppercase tracking-wider">{f.label}</label>
                    {f.type === 'textarea' ? (
                      <textarea
                        value={val !== undefined && val !== null ? String(val) : ''}
                        onChange={(e) => setEditRecordBuffer((prev: any) => ({ ...prev, [f.key]: e.target.value }))}
                        className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-white h-20 resize-none outline-none focus:ring-1 focus:ring-indigo-500"
                      />
                    ) : f.type === 'enum' ? (
                      <select
                        value={val !== undefined && val !== null ? String(val) : ''}
                        onChange={(e) => setEditRecordBuffer((prev: any) => ({ ...prev, [f.key]: e.target.value }))}
                        className="w-full bg-slate-950 border border-slate-800 rounded-lg px-3 py-2 text-white outline-none"
                      >
                        <option value="">Select Option</option>
                        {f.options?.map(opt => (
                          <option key={opt} value={opt}>{opt}</option>
                        ))}
                      </select>
                    ) : (
                      <input
                        type={f.type === 'date' ? 'date' : f.type === 'number' ? 'number' : 'text'}
                        value={val !== undefined && val !== null ? String(val) : ''}
                        onChange={(e) => setEditRecordBuffer((prev: any) => ({ ...prev, [f.key]: e.target.value }))}
                        className="w-full bg-slate-950 border border-slate-800 rounded-lg px-3 py-2 text-white outline-none focus:ring-1 focus:ring-indigo-500"
                      />
                    )}
                  </div>
                );
              })}
            </div>

            <div className="p-4 bg-slate-950 border-t border-slate-800 flex justify-end gap-2.5 shrink-0">
              <button 
                onClick={() => {
                  setIsEditing(false);
                  setEditRecordBuffer(null);
                }}
                className="px-4 py-2 text-slate-400 hover:text-white font-bold"
              >
                Cancel
              </button>
              <button 
                onClick={handleSaveRecordEdits}
                className="px-5 py-2 bg-indigo-600 hover:bg-indigo-700 text-white font-bold rounded-lg transition-colors cursor-pointer"
              >
                Save Changes
              </button>
            </div>

          </div>
        </div>
      )}

      {/* MODAL 3: LIGHTBOX IMAGE ZOOM */}
      {imageZoomUrl && (
        <div 
          className="fixed inset-0 z-55 bg-black/95 flex items-center justify-center p-4 cursor-zoom-out"
          onClick={() => setImageZoomUrl(null)}
          id="image-zoom-lightbox"
        >
          <div className="relative max-w-3xl max-h-[90vh]">
            <img 
              src={imageZoomUrl} 
              alt="Zoomed" 
              className="object-contain max-w-full max-h-[85vh] rounded-lg border border-slate-800"
              referrerPolicy="no-referrer"
            />
            <button 
              onClick={() => setImageZoomUrl(null)}
              className="absolute -top-10 right-0 text-white hover:text-slate-300 font-extrabold text-xs uppercase tracking-wider bg-slate-900 border border-slate-800 px-3 py-1.5 rounded-lg flex items-center gap-1 shrink-0"
            >
              <span>Close Photo ×</span>
            </button>
          </div>
        </div>
      )}

    </div>
  );
}

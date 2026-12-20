import React, { useState, useEffect } from 'react';
import { 
  collection, 
  getDocs, 
  addDoc, 
  query, 
  where,
  db,
  storage,
  ref,
  uploadBytes,
  getDownloadURL
} from '../firebase';
import { 
  GraduationCap, 
  ArrowLeft, 
  Calendar, 
  Clock, 
  CreditCard, 
  AlertTriangle, 
  Loader2, 
  CheckCircle, 
  FileText, 
  UploadCloud, 
  Sparkles, 
  Check, 
  X, 
  HeartHandshake 
} from 'lucide-react';
import { CBTUser, Exam, ExamEnrollment as ExamEnrollmentType } from '../types';

// Optional logo import matching SignupLogin
// @ts-ignore
import logoUrl from '../assets/images/tonygists_logo_1781254317413.jpg';

interface ExamEnrollmentProps {
  currentUser?: CBTUser | null;
  onClose: () => void;
}

export default function ExamEnrollment({ currentUser, onClose }: ExamEnrollmentProps) {
  // Candidate Info state
  const [candidateId, setCandidateId] = useState('');
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');

  // Exam Info state
  const [exams, setExams] = useState<Exam[]>([]);
  const [selectedExamId, setSelectedExamId] = useState('');
  const [selectedExamTitle, setSelectedExamTitle] = useState('');
  const [subjectCombination, setSubjectCombination] = useState('');
  const [examSession, setExamSession] = useState('Morning Session (8:00 AM - 11:00 AM)');
  const [examYear, setExamYear] = useState('2026');
  const [examCenter, setExamCenter] = useState('Tonygists Smart Test Hub - Hall A (High-Performance CBT)');
  const [preferredDate, setPreferredDate] = useState('');
  const [preferredTime, setPreferredTime] = useState('');

  // Payment state
  const [paymentStatus, setPaymentStatus] = useState('Pending Verification');
  const [paymentReference, setPaymentReference] = useState('');
  const [receiptUrl, setReceiptUrl] = useState('');
  const [receiptFileName, setReceiptFileName] = useState('');

  // Special Needs state
  const [disabilitySupportRequired, setDisabilitySupportRequired] = useState(false);
  const [additionalNotes, setAdditionalNotes] = useState('');

  // Logic & UI state
  const [loading, setLoading] = useState(false);
  const [fetchingExams, setFetchingExams] = useState(true);
  const [errorMessage, setErrorMessage] = useState('');
  const [successEnrollment, setSuccessEnrollment] = useState<ExamEnrollmentType | null>(null);
  
  // Review/Summary stage toggle
  const [showSummaryModal, setShowSummaryModal] = useState(false);

  // Popular pre-populated exams fallback list
  const popularExams = [
    { id: 'utme_mock', title: 'Unified Tertiary Matriculation Examination (UTME) Mock' },
    { id: 'wassce_prep', title: 'West African Senior School Certificate Examination (WASSCE) Prep' },
    { id: 'neco_prep', title: 'National Examinations Council (NECO) Prep' },
    { id: 'post_utme_elite', title: 'Post-UTME Elite Smart Test Series' },
    { id: 'cambridge_igcse', title: 'Cambridge IGCSE Academic Assessment' },
    { id: 'general_comp_exam', title: 'General Academic Competency Evaluation (GACE)' }
  ];

  // Load existing exams from Firestore
  useEffect(() => {
    async function loadExams() {
      try {
        const examsCol = collection(db, 'exams');
        const examSnapshot = await getDocs(examsCol);
        const examList: Exam[] = [];
        examSnapshot.forEach((doc) => {
          const data = doc.data();
          if (data.isActive !== false) {
            examList.push({
              id: doc.id,
              title: data.title || 'Untitled Examination',
              description: data.description || '',
              durationMinutes: data.durationMinutes || 60,
              passingScore: data.passingScore || 50,
              createdAt: data.createdAt || '',
              creatorId: data.creatorId || '',
              isActive: data.isActive ?? true,
            });
          }
        });
        setExams(examList);
      } catch (err) {
        console.error('Failed to query exams collection, using fallback catalog:', err);
      } finally {
        setFetchingExams(false);
      }
    }

    loadExams();

    // Prefill fields if user is authenticated
    if (currentUser) {
      setCandidateId(currentUser.regNumber || currentUser.uid);
      setFullName(currentUser.name);
      setEmail(currentUser.email);
    }
  }, [currentUser]);

  // Handle setting examination title dynamically when examinationId is selected
  const handleExamChange = (id: string) => {
    setSelectedExamId(id);
    const selected = exams.find(e => e.id === id) || popularExams.find(e => e.id === id);
    if (selected) {
      setSelectedExamTitle(selected.title);
    } else {
      setSelectedExamTitle('');
    }
  };

  // Convert uploaded receipt to Base64
  const handleReceiptUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      setReceiptFileName(file.name);
      const reader = new FileReader();
      reader.onloadend = () => {
        setReceiptUrl(reader.result as string);
      };
      reader.onerror = () => {
        setErrorMessage('Failed to read payment receipt file.');
      };
      reader.readAsDataURL(file);
    }
  };

  // Drag and drop receipt handler
  const [dragOver, setDragOver] = useState(false);
  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault();
    setDragOver(true);
  };
  const handleDragLeave = () => {
    setDragOver(false);
  };
  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setDragOver(false);
    const file = e.dataTransfer.files?.[0];
    if (file) {
      setReceiptFileName(file.name);
      const reader = new FileReader();
      reader.onloadend = () => {
        setReceiptUrl(reader.result as string);
      };
      reader.readAsDataURL(file);
    }
  };

  // Validate fields and open Summary Preview Modal
  const handleOpenSummary = (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage('');

    if (!fullName.trim()) return setErrorMessage('Full Name is required.');
    if (!email.trim() || !email.includes('@')) return setErrorMessage('A valid email address is required.');
    if (!phone.trim()) return setErrorMessage('Phone Number is required.');
    if (!selectedExamId) return setErrorMessage('Please select an Examination.');
    if (!preferredDate) return setErrorMessage('Preferred Date is required.');
    if (!preferredTime) return setErrorMessage('Preferred Time is required.');
    if (!paymentReference.trim()) return setErrorMessage('Payment Reference code is required.');

    // Receipt upload validation check
    const isReceiptRequired = false; // By default, receipt upload is optional
    if (isReceiptRequired && !receiptUrl) {
      return setErrorMessage('Transaction receipt upload is required to complete this enrollment.');
    }

    // Date validation - must be future date
    const selectedDate = new Date(preferredDate);
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    if (selectedDate < today) {
      return setErrorMessage('Preferred Date cannot be in the past.');
    }

    setShowSummaryModal(true);
  };

  // Submit to Firestore and notify SMTP Server
  const handleFinalEnroll = async () => {
    setLoading(true);
    setErrorMessage('');
    setShowSummaryModal(false);

    try {
      // Receipt upload validation check before calling addDoc
      const isReceiptRequired = false; // By default, receipt upload is optional
      if (isReceiptRequired && !receiptUrl) {
        throw new Error('Transaction receipt upload is required to complete this enrollment.');
      }

      // 1. Generate Enrollment Number automatically
      const randNum = Math.floor(10000 + Math.random() * 90000); // 5 digits
      const generatedEnrollmentNumber = `TGH/ENR/${examYear}/${randNum}`;

      // 2. Check duplicate enrollment (same email and same examination ID)
      const enrollCol = collection(db, 'exam_enrollments');
      const duplicateQuery = query(
        enrollCol, 
        where('email', '==', email.trim().toLowerCase()), 
        where('examinationId', '==', selectedExamId)
      );
      const duplicateSnap = await getDocs(duplicateQuery);
      if (!duplicateSnap.empty) {
        throw new Error(`Duplicate Enrollment: You have already submitted an active registration for "${selectedExamTitle}" under email "${email}".`);
      }

      // 3. Upload receipt to Cloudflare R2 if present
      let finalReceiptUrl = receiptUrl || "";
      if (receiptUrl && receiptUrl.startsWith('data:')) {
        try {
          const normEmail = email.trim().toLowerCase().replace(/[^a-zA-Z0-9_\-]/g, '_');
          const ext = (receiptFileName.split('.').pop() || 'png').toLowerCase();
          const receiptKey = `students/${normEmail}/receipts/receipt_${Date.now()}.${ext}`;
          const receiptRef = ref(storage, receiptKey);
          const uploadRes = await uploadBytes(receiptRef, receiptUrl, {
            contentType: `image/${ext === 'pdf' ? 'pdf' : ext}`,
            uploadedBy: email.trim().toLowerCase()
          });
          const r2Url = await getDownloadURL(uploadRes.ref);
          if (r2Url) finalReceiptUrl = r2Url;
        } catch (r2Err) {
          console.warn('R2 receipt upload fallback:', r2Err);
        }
      }

      // 4. Save to Firestore
      const enrollmentDocData: Omit<ExamEnrollmentType, 'id'> = {
        candidateId: (candidateId || '').trim() || 'GUEST-' + Date.now(),
        fullName: (fullName || '').trim(),
        email: (email || '').trim().toLowerCase(),
        phone: (phone || '').trim(),
        examinationId: selectedExamId || '',
        examinationTitle: selectedExamTitle || '',
        subjectCombination: (subjectCombination || '').trim(),
        examSession: examSession || '',
        examYear: examYear || '',
        examCenter: examCenter || '',
        preferredDate: preferredDate || '',
        preferredTime: preferredTime || '',
        paymentStatus: paymentStatus || '',
        paymentReference: (paymentReference || '').trim(),
        receiptUrl: finalReceiptUrl, // receiptUrl must never be undefined; defaults to empty string
        disabilitySupportRequired: !!disabilitySupportRequired,
        additionalNotes: (additionalNotes || '').trim() || undefined, // undefined fields are filtered out below
        enrollmentNumber: generatedEnrollmentNumber || '',
        createdAt: new Date().toISOString()
      };

      // Safely remove all undefined fields before saving to Firestore to prevent addDoc() crashes
      const cleanEnrollmentData = Object.fromEntries(
        Object.entries(enrollmentDocData).filter(([_, value]) => value !== undefined)
      );

      const docRef = await addDoc(enrollCol, cleanEnrollmentData);
      const savedData: ExamEnrollmentType = {
        id: docRef.id,
        ...enrollmentDocData
      };

      // 4. Send Confirmation Email if configured
      fetch('/api/auth/notify-email', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: savedData.email,
          name: savedData.fullName,
          type: 'exam_enrollment',
          examinationTitle: savedData.examinationTitle,
          enrollmentNumber: savedData.enrollmentNumber,
          subjectCombination: savedData.subjectCombination,
          examSession: savedData.examSession,
          examYear: savedData.examYear,
          examCenter: savedData.examCenter,
          preferredDate: savedData.preferredDate,
          preferredTime: savedData.preferredTime,
          paymentStatus: savedData.paymentStatus,
          paymentReference: savedData.paymentReference
        })
      })
      .then(res => res.json())
      .then(resData => console.log('Notification dispatch successfully parsed:', resData))
      .catch((e) => console.error('Silent SMTP notification dispatch handler failed:', e));

      // 5. Success State!
      setSuccessEnrollment(savedData);
    } catch (err: any) {
      console.error(err);
      setErrorMessage(err.message || 'An unexpected error occurred during enrollment. Please check internet connection.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 text-slate-800 font-sans py-8 px-4 sm:px-6 lg:px-8 animate-fade-in" id="exam-enrollment-viewport">
      <div className="max-w-4xl mx-auto space-y-6">
        
        {/* Header Header */}
        <div className="flex flex-col sm:flex-row justify-between items-center bg-white p-5 rounded-2xl border border-slate-200 shadow-xs gap-4" id="enrollment-header-panel">
          <div className="flex items-center gap-3.5">
            {logoUrl && (
              <img 
                src={logoUrl} 
                alt="TonyGists logo" 
                className="h-12 w-12 rounded-full border border-slate-200 object-cover"
                referrerPolicy="no-referrer"
              />
            )}
            <div>
              <h1 className="text-lg font-black text-slate-900 tracking-tight flex items-center gap-1.5 uppercase">
                <span>🎓 Exam Enrollment Wizard</span>
              </h1>
              <p className="text-[10px] text-slate-400 font-mono tracking-wider uppercase mt-0.5">TonyGists Smart Test Hub &bull; Nigeria</p>
            </div>
          </div>
          
          <button
            onClick={onClose}
            className="w-full sm:w-auto px-4 py-2 hover:bg-slate-50 border border-slate-200 hover:border-slate-300 text-slate-600 hover:text-slate-900 font-bold rounded-xl text-xs cursor-pointer transition-all flex items-center justify-center gap-1.5"
            id="btn-back-to-portal"
          >
            <ArrowLeft className="h-4 w-4" />
            <span>Return to Portal</span>
          </button>
        </div>

        {/* Error notification */}
        {errorMessage && (
          <div className="bg-rose-50 border-l-4 border-rose-500 p-4 rounded-xl text-xs text-rose-800 font-bold flex items-start gap-2.5 shadow-xs animate-shake" id="enrollment-error-notif">
            <AlertTriangle className="h-5 w-5 text-rose-500 flex-shrink-0 mt-0.5" />
            <div className="flex-1">
              <h4 className="font-extrabold uppercase text-[10px] tracking-wider text-rose-950 mb-0.5">Submission Blocked</h4>
              <p className="leading-relaxed font-sans">{errorMessage}</p>
            </div>
            <button type="button" onClick={() => setErrorMessage('')} className="text-rose-500 hover:text-rose-800 font-extrabold text-sm font-sans">×</button>
          </div>
        )}

        {/* Loading Spinner Overlays */}
        {loading && (
          <div className="fixed inset-0 z-50 bg-slate-900/40 backdrop-blur-xs flex items-center justify-center">
            <div className="bg-white p-6 rounded-2xl shadow-xl text-center space-y-4 max-w-xs border border-slate-100 animate-fade-in">
              <Loader2 className="h-10 w-10 text-slate-900 animate-spin mx-auto" />
              <div>
                <h3 className="font-bold text-slate-950 text-xs uppercase tracking-wider font-mono">Securing Slot...</h3>
                <p className="text-[10px] text-slate-400 leading-normal font-sans mt-1">Please wait while we verify details and generate your enrollment credentials.</p>
              </div>
            </div>
          </div>
        )}

        {/* Success screen card */}
        {successEnrollment ? (
          <div className="bg-white rounded-3xl border border-emerald-200 shadow-md p-6 md:p-8 space-y-6 text-center animate-fade-in" id="enrollment-success-card">
            
            {/* Print-Only Header */}
            <div className="hidden print:flex items-center justify-between border-b-2 border-slate-800 pb-4 mb-6 text-left animate-none" id="enroll-print-header">
              <div className="flex items-center gap-4">
                {logoUrl && (
                  <img 
                    src={logoUrl} 
                    alt="TonyGists Logo" 
                    className="h-14 w-14 object-contain rounded-lg"
                    referrerPolicy="no-referrer"
                  />
                )}
                <div>
                  <h1 className="text-lg font-black text-slate-900 uppercase tracking-tight">Tonygists Smart Test Hub</h1>
                  <p className="text-[10px] font-bold text-indigo-600 uppercase tracking-widest font-mono">Exam Enrollment Tracking Slip</p>
                  <p className="text-[9px] text-slate-400">Official Candidate Seat & Schedule Allocation Slip</p>
                </div>
              </div>
              <div className="text-right text-[9px] font-mono text-slate-500">
                <div>Date Printed: {new Date().toLocaleDateString()}</div>
                <div>Status: <span className="text-emerald-600 font-bold uppercase">{successEnrollment.paymentStatus}</span></div>
              </div>
            </div>

            <div className="inline-flex p-4 bg-emerald-50 border border-emerald-100 text-emerald-600 rounded-full print:hidden">
              <CheckCircle className="h-12 w-12" />
            </div>

            <div className="space-y-2 print:hidden">
              <h2 className="text-xl font-extrabold text-slate-900 tracking-tight">Enrollment Completed Successfully!</h2>
              <p className="text-[10px] text-emerald-600 font-mono tracking-wider uppercase font-bold">Registration Confirmed &bull; Academic Slip Generated</p>
            </div>

            {/* Generated ticket details slip */}
            <div className="bg-slate-50 border border-slate-200/60 rounded-2xl p-5 md:p-6 text-left max-w-2xl mx-auto space-y-4 relative overflow-hidden print:bg-white print:border-none print:p-0 print:max-w-none" id="enrollment-ticket-slip">
              <div className="absolute top-0 right-0 w-32 h-32 bg-slate-100 rounded-full translate-x-12 -translate-y-12 -z-10 print:hidden" />
              
              <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center border-b border-slate-200/50 pb-3 gap-2">
                <div>
                  <h4 className="text-[10px] font-mono text-slate-400 uppercase tracking-widest">Enrollment Tracking Code</h4>
                  <span className="text-base font-extrabold text-slate-900 font-mono">{successEnrollment.enrollmentNumber}</span>
                </div>
                <span className="px-3 py-1 bg-emerald-100 text-emerald-800 text-[10px] font-bold uppercase rounded-full tracking-wider print:bg-slate-100">
                  {successEnrollment.paymentStatus}
                </span>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
                <div className="space-y-1">
                  <span className="text-[10px] text-slate-400 font-mono uppercase block">Candidate Name</span>
                  <span className="font-bold text-slate-800">{successEnrollment.fullName}</span>
                </div>
                <div className="space-y-1">
                  <span className="text-[10px] text-slate-400 font-mono uppercase block">Registered Email</span>
                  <span className="font-bold text-slate-800 font-mono">{successEnrollment.email}</span>
                </div>
                <div className="space-y-1">
                  <span className="text-[10px] text-slate-400 font-mono uppercase block">Assigned Examination</span>
                  <span className="font-bold text-slate-800">{successEnrollment.examinationTitle}</span>
                </div>
                {successEnrollment.subjectCombination && (
                  <div className="space-y-1">
                    <span className="text-[10px] text-slate-400 font-mono uppercase block">Subjects Combination</span>
                    <span className="font-medium text-slate-700">{successEnrollment.subjectCombination}</span>
                  </div>
                )}
                <div className="space-y-1">
                  <span className="text-[10px] text-slate-400 font-mono uppercase block">Schedule Slot</span>
                  <span className="font-bold text-slate-800 flex items-center gap-1.5 mt-0.5">
                    <Calendar className="h-3.5 w-3.5 text-slate-400 print:hidden" />
                    <span>{new Date(successEnrollment.preferredDate).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' })}</span>
                    <span className="text-slate-300">|</span>
                    <Clock className="h-3.5 w-3.5 text-slate-400 print:hidden" />
                    <span>{successEnrollment.preferredTime}</span>
                  </span>
                </div>
                <div className="space-y-1">
                  <span className="text-[10px] text-slate-400 font-mono uppercase block">Assigned Test Center</span>
                  <span className="font-medium text-slate-700">{successEnrollment.examCenter}</span>
                </div>
                <div className="space-y-1">
                  <span className="text-[10px] text-slate-400 font-mono uppercase block">Payment Reference</span>
                  <span className="font-mono text-slate-800 font-bold uppercase">{successEnrollment.paymentReference}</span>
                </div>
                <div className="space-y-1">
                  <span className="text-[10px] text-slate-400 font-mono uppercase block">Date Registered</span>
                  <span className="font-medium text-slate-500">{new Date(successEnrollment.createdAt).toLocaleString()}</span>
                </div>
              </div>

              {successEnrollment.receiptUrl && (
                <div className="border-t border-slate-200/50 pt-3 flex items-center gap-2 print:hidden">
                  <FileText className="h-4 w-4 text-slate-400" />
                  <span className="text-[10px] text-slate-500 font-mono">Payment receipt successfully uploaded and saved with transaction slot.</span>
                </div>
              )}
            </div>

            {/* Print-Only Signature & Instructions section */}
            <div className="hidden print:grid grid-cols-2 gap-8 pt-8 mt-8 border-t border-dashed border-slate-300 text-left text-[10px]" id="enroll-print-footer">
              <div className="space-y-2">
                <span className="font-bold text-slate-800 uppercase tracking-wider">Candidate & Slip Instructions:</span>
                <ul className="list-disc list-inside space-y-1 text-slate-600">
                  <li>Keep this enrollment slip secure as it serves as your entry permit at the center.</li>
                  <li>Verify that your subjects combination match your specific academic guidelines.</li>
                  <li>Please arrive exactly at the chosen Schedule Slot with a physical copy of this paper.</li>
                </ul>
              </div>
              <div className="flex flex-col justify-end items-end space-y-12">
                <div className="w-48 border-b border-slate-400"></div>
                <div className="text-[9px] font-bold text-slate-500 mr-8 uppercase">Candidate Signature & Date</div>
              </div>
            </div>

            <p className="text-xs text-slate-500 max-w-md mx-auto leading-relaxed print:hidden">
              We have dispatched a comprehensive registration summary email to <strong className="text-slate-800 font-mono">{successEnrollment.email}</strong>. Please bring a copy of this page or your Enrollment Tracking Code to the designated centre.
            </p>

            <div className="pt-2 flex flex-col sm:flex-row justify-center gap-3 print:hidden">
              <button
                onClick={() => window.print()}
                className="px-6 py-2.5 bg-slate-900 text-white font-bold rounded-xl text-xs hover:bg-slate-800 cursor-pointer shadow-xs transition"
                id="btn-print-success"
              >
                🖨️ Print Slip PDF
              </button>
              <button
                onClick={onClose}
                className="px-6 py-2.5 border border-slate-200 text-slate-700 font-bold rounded-xl text-xs hover:bg-slate-100 cursor-pointer transition"
                id="btn-success-close"
              >
                Return to Dashboard
              </button>
            </div>
          </div>
        ) : (
          /* Main Enrollment Form */
          <form onSubmit={handleOpenSummary} className="bg-white rounded-3xl border border-slate-200 shadow-xs overflow-hidden animate-fade-in" id="exam-enrollment-form-container">
            
            <div className="p-6 md:p-8 space-y-8">
              
              {/* Section 1: Candidate Bio Data */}
              <div className="space-y-4">
                <div className="flex items-center gap-2 border-b border-slate-100 pb-2">
                  <div className="p-1.5 bg-slate-100 rounded-lg text-slate-900">
                    <Sparkles className="h-4 w-4" />
                  </div>
                  <h3 className="text-xs font-black text-slate-900 uppercase tracking-wider font-mono">Section A: Candidate Credentials</h3>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
                  
                  {/* Candidate ID */}
                  <div className="space-y-1">
                    <label className="block text-[10px] font-bold text-slate-500 uppercase tracking-wider">Candidate ID <span className="text-rose-500">*</span></label>
                    <input
                      type="text"
                      required
                      value={candidateId}
                      onChange={(e) => setCandidateId(e.target.value)}
                      placeholder="e.g. TG/STU/2026/89345 or JAMB RegNo"
                      disabled={!!currentUser}
                      className="w-full text-xs font-mono border border-slate-200 rounded-xl p-2.5 bg-white disabled:bg-slate-50 disabled:text-slate-500 focus:outline-none focus:ring-1 focus:ring-slate-900 transition"
                      id="enroll-input-candidateId"
                    />
                    {currentUser && <p className="text-[9px] text-slate-400 font-mono mt-0.5">Prefilled and locked from student user profile.</p>}
                  </div>

                  {/* Full Name */}
                  <div className="space-y-1">
                    <label className="block text-[10px] font-bold text-slate-500 uppercase tracking-wider">Full Name <span className="text-rose-500">*</span></label>
                    <input
                      type="text"
                      required
                      value={fullName}
                      onChange={(e) => setFullName(e.target.value)}
                      placeholder="Enter candidate's full name"
                      className="w-full text-xs border border-slate-200 rounded-xl p-2.5 bg-white focus:outline-none focus:ring-1 focus:ring-slate-900 transition"
                      id="enroll-input-fullName"
                    />
                  </div>

                  {/* Email Address */}
                  <div className="space-y-1">
                    <label className="block text-[10px] font-bold text-slate-500 uppercase tracking-wider">Email Address <span className="text-rose-500">*</span></label>
                    <input
                      type="email"
                      required
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="e.g. candidate@example.com"
                      className="w-full text-xs font-mono border border-slate-200 rounded-xl p-2.5 bg-white focus:outline-none focus:ring-1 focus:ring-slate-900 transition"
                      id="enroll-input-email"
                    />
                  </div>

                  {/* Phone Number */}
                  <div className="space-y-1">
                    <label className="block text-[10px] font-bold text-slate-500 uppercase tracking-wider">Phone Number <span className="text-rose-500">*</span></label>
                    <input
                      type="tel"
                      required
                      value={phone}
                      onChange={(e) => setPhone(e.target.value)}
                      placeholder="digits only, e.g. 08023456789"
                      className="w-full text-xs font-mono border border-slate-200 rounded-xl p-2.5 bg-white focus:outline-none focus:ring-1 focus:ring-slate-900 transition"
                      id="enroll-input-phone"
                    />
                  </div>

                </div>
              </div>

              {/* Section 2: Exam Selection and Schedule */}
              <div className="space-y-4">
                <div className="flex items-center gap-2 border-b border-slate-100 pb-2">
                  <div className="p-1.5 bg-slate-100 rounded-lg text-slate-900">
                    <GraduationCap className="h-4 w-4" />
                  </div>
                  <h3 className="text-xs font-black text-slate-900 uppercase tracking-wider font-mono">Section B: Academic Selection</h3>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
                  
                  {/* Select Examination */}
                  <div className="space-y-1">
                    <label className="block text-[10px] font-bold text-slate-500 uppercase tracking-wider">Select Examination <span className="text-rose-500">*</span></label>
                    <select
                      required
                      value={selectedExamId}
                      onChange={(e) => handleExamChange(e.target.value)}
                      className="w-full text-xs border border-slate-200 rounded-xl p-2.5 bg-white focus:outline-none focus:ring-1 focus:ring-slate-900 transition cursor-pointer"
                      id="enroll-select-exam"
                    >
                      <option value="">-- Choose Examination --</option>
                      {fetchingExams ? (
                        <option disabled>Loading database examinations...</option>
                      ) : (
                        exams.length > 0 && (
                          <optgroup label="Database Active Exams">
                            {exams.map(e => (
                              <option key={e.id} value={e.id}>{e.title}</option>
                            ))}
                          </optgroup>
                        )
                      )}
                      <optgroup label="Standard State Exams">
                        {popularExams.map(pe => (
                          <option key={pe.id} value={pe.id}>{pe.title}</option>
                        ))}
                      </optgroup>
                    </select>
                  </div>

                  {/* Subject Combination */}
                  <div className="space-y-1">
                    <label className="block text-[10px] font-bold text-slate-500 uppercase tracking-wider">Subject Combination <span className="text-slate-400 font-normal">(Optional)</span></label>
                    <input
                      type="text"
                      value={subjectCombination}
                      onChange={(e) => setSubjectCombination(e.target.value)}
                      placeholder="e.g. English, Mathematics, Physics, Chemistry"
                      className="w-full text-xs border border-slate-200 rounded-xl p-2.5 bg-white focus:outline-none focus:ring-1 focus:ring-slate-900 transition"
                      id="enroll-input-subjects"
                    />
                  </div>

                  {/* Exam Session */}
                  <div className="space-y-1">
                    <label className="block text-[10px] font-bold text-slate-500 uppercase tracking-wider">Exam Session <span className="text-rose-500">*</span></label>
                    <select
                      required
                      value={examSession}
                      onChange={(e) => setExamSession(e.target.value)}
                      className="w-full text-xs border border-slate-200 rounded-xl p-2.5 bg-white focus:outline-none focus:ring-1 focus:ring-slate-900 transition cursor-pointer"
                      id="enroll-select-session"
                    >
                      <option value="Morning Session (8:00 AM - 11:00 AM)">Morning Session (8:00 AM - 11:00 AM)</option>
                      <option value="Mid-Day Session (11:30 AM - 2:30 PM)">Mid-Day Session (11:30 AM - 2:30 PM)</option>
                      <option value="Afternoon Session (3:00 PM - 6:00 PM)">Afternoon Session (3:00 PM - 6:00 PM)</option>
                    </select>
                  </div>

                  {/* Exam Year */}
                  <div className="space-y-1">
                    <label className="block text-[10px] font-bold text-slate-500 uppercase tracking-wider">Exam Year <span className="text-rose-500">*</span></label>
                    <select
                      required
                      value={examYear}
                      onChange={(e) => setExamYear(e.target.value)}
                      className="w-full text-xs border border-slate-200 rounded-xl p-2.5 bg-white focus:outline-none focus:ring-1 focus:ring-slate-900 transition cursor-pointer"
                      id="enroll-select-year"
                    >
                      <option value="2026">2026 Academic Year</option>
                      <option value="2027">2027 Academic Year</option>
                    </select>
                  </div>

                  {/* Exam Center */}
                  <div className="space-y-1 md:col-span-2">
                    <label className="block text-[10px] font-bold text-slate-500 uppercase tracking-wider">Exam Center <span className="text-rose-500">*</span></label>
                    <select
                      required
                      value={examCenter}
                      onChange={(e) => setExamCenter(e.target.value)}
                      className="w-full text-xs border border-slate-200 rounded-xl p-2.5 bg-white focus:outline-none focus:ring-1 focus:ring-slate-900 transition cursor-pointer"
                      id="enroll-select-center"
                    >
                      <option value="Tonygists Smart Test Hub - Hall A (High-Performance CBT)">Tonygists Smart Test Hub - Hall A (High-Performance CBT)</option>
                      <option value="Tonygists Smart Test Hub - Hall B (Collaborative)">Tonygists Smart Test Hub - Hall B (Collaborative)</option>
                      <option value="TonyGists Satellite Testing Station - Annex C">TonyGists Satellite Testing Station - Annex C</option>
                      <option value="Online Remote Invigilated (Strict Proctoring)">Online Remote Invigilated (Strict Proctoring)</option>
                    </select>
                  </div>

                  {/* Preferred Date */}
                  <div className="space-y-1">
                    <label className="block text-[10px] font-bold text-slate-500 uppercase tracking-wider">Preferred Date <span className="text-rose-500">*</span></label>
                    <input
                      type="date"
                      required
                      value={preferredDate}
                      onChange={(e) => setPreferredDate(e.target.value)}
                      className="w-full text-xs border border-slate-200 rounded-xl p-2.5 bg-white focus:outline-none focus:ring-1 focus:ring-slate-900 transition cursor-pointer"
                      id="enroll-input-preferredDate"
                    />
                  </div>

                  {/* Preferred Time */}
                  <div className="space-y-1">
                    <label className="block text-[10px] font-bold text-slate-500 uppercase tracking-wider">Preferred Time <span className="text-rose-500">*</span></label>
                    <input
                      type="time"
                      required
                      value={preferredTime}
                      onChange={(e) => setPreferredTime(e.target.value)}
                      className="w-full text-xs border border-slate-200 rounded-xl p-2.5 bg-white focus:outline-none focus:ring-1 focus:ring-slate-900 transition cursor-pointer"
                      id="enroll-input-preferredTime"
                    />
                  </div>

                </div>
              </div>

              {/* Section 3: Payment */}
              <div className="space-y-4">
                <div className="flex items-center gap-2 border-b border-slate-100 pb-2">
                  <div className="p-1.5 bg-slate-100 rounded-lg text-slate-900">
                    <CreditCard className="h-4 w-4" />
                  </div>
                  <h3 className="text-xs font-black text-slate-900 uppercase tracking-wider font-mono">Section C: Financial Settlement</h3>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
                  
                  {/* Payment Status */}
                  <div className="space-y-1">
                    <label className="block text-[10px] font-bold text-slate-500 uppercase tracking-wider">Payment Status <span className="text-rose-500">*</span></label>
                    <select
                      required
                      value={paymentStatus}
                      onChange={(e) => setPaymentStatus(e.target.value)}
                      className="w-full text-xs border border-slate-200 rounded-xl p-2.5 bg-white focus:outline-none focus:ring-1 focus:ring-slate-900 transition cursor-pointer"
                      id="enroll-select-paymentStatus"
                    >
                      <option value="Paid">Fully Paid (Verified)</option>
                      <option value="Pending Verification">Pending Verification (Processing)</option>
                      <option value="Unpaid">Unpaid / Unsettled</option>
                    </select>
                  </div>

                  {/* Payment Reference */}
                  <div className="space-y-1">
                    <label className="block text-[10px] font-bold text-slate-500 uppercase tracking-wider">Payment Reference Code <span className="text-rose-500">*</span></label>
                    <input
                      type="text"
                      required
                      value={paymentReference}
                      onChange={(e) => setPaymentReference(e.target.value)}
                      placeholder="e.g. Bank Transfer ID, Slip Serial, Paystack Code"
                      className="w-full text-xs font-mono border border-slate-200 rounded-xl p-2.5 bg-white focus:outline-none focus:ring-1 focus:ring-slate-900 transition"
                      id="enroll-input-paymentRef"
                    />
                  </div>

                  {/* Upload Receipt (optional) with drag and drop */}
                  <div className="space-y-1.5 md:col-span-2">
                    <label className="block text-[10px] font-bold text-slate-500 uppercase tracking-wider">Upload Transaction Receipt <span className="text-slate-400 font-normal">(Optional)</span></label>
                    
                    <div 
                      onDragOver={handleDragOver}
                      onDragLeave={handleDragLeave}
                      onDrop={handleDrop}
                      className={`border-2 border-dashed rounded-xl p-6 text-center transition-all ${
                        dragOver ? 'border-slate-950 bg-slate-50/70' : 'border-slate-200 hover:border-slate-300bg-slate-50/10'
                      }`}
                    >
                      <div className="space-y-2">
                        <UploadCloud className="h-8 w-8 text-slate-400 mx-auto" />
                        <div className="text-xs text-slate-600">
                          <label className="relative cursor-pointer rounded-md font-bold text-slate-900 hover:text-slate-800 focus-within:outline-none">
                            <span>Upload a payment receipt file</span>
                            <input 
                              type="file" 
                              accept="image/*" 
                              className="sr-only" 
                              onChange={handleReceiptUpload} 
                            />
                          </label>
                          <p className="pl-1 text-[10px] text-slate-400 font-medium">or drag and drop here</p>
                        </div>
                        <p className="text-[9px] text-slate-400 font-mono">PNG, JPG, JPEG up to 3MB</p>
                      </div>
                    </div>

                    {receiptFileName && (
                      <div className="bg-slate-50 border border-slate-200 rounded-lg py-2 px-3 flex items-center justify-between text-xs font-mono text-slate-600">
                        <span className="flex items-center gap-1.5">
                          <FileText className="h-4 w-4 text-slate-400" />
                          <span>{receiptFileName}</span>
                        </span>
                        <button 
                          type="button" 
                          onClick={() => {
                            setReceiptUrl('');
                            setReceiptFileName('');
                          }}
                          className="text-slate-400 hover:text-slate-700 leading-none font-bold font-sans text-sm"
                        >
                          ×
                        </button>
                      </div>
                    )}
                  </div>

                </div>
              </div>

              {/* Section 4: Special Needs */}
              <div className="space-y-4">
                <div className="flex items-center gap-2 border-b border-slate-100 pb-2">
                  <div className="p-1.5 bg-slate-100 rounded-lg text-slate-900">
                    <HeartHandshake className="h-4 w-4" />
                  </div>
                  <h3 className="text-xs font-black text-slate-900 uppercase tracking-wider font-mono">Section D: Inclusive Support & Notes</h3>
                </div>

                <div className="space-y-4 text-xs">
                  
                  {/* Disability Support Required */}
                  <div className="flex items-center gap-2 bg-slate-50/50 p-3.5 border border-slate-200/50 rounded-xl">
                    <input
                      type="checkbox"
                      id="enroll-checkbox-disability"
                      checked={disabilitySupportRequired}
                      onChange={(e) => setDisabilitySupportRequired(e.target.checked)}
                      className="h-4.5 w-4.5 border-slate-200 text-slate-900 rounded-md focus:ring-0 cursor-pointer"
                    />
                    <label htmlFor="enroll-checkbox-disability" className="font-bold text-slate-700 cursor-pointer select-none">
                      I require special physical or technical accessibility support during the CBT session
                    </label>
                  </div>

                  {/* Additional Notes */}
                  <div className="space-y-1">
                    <label className="block text-[10px] font-bold text-slate-500 uppercase tracking-wider">Additional Accommodations / Supervisor Notes <span className="text-slate-400 font-normal">(Optional)</span></label>
                    <textarea
                      rows={3}
                      value={additionalNotes}
                      onChange={(e) => setAdditionalNotes(e.target.value)}
                      placeholder="Please clarify any accessibility assistance details or generic messages for the test supervisor..."
                      className="w-full text-xs border border-slate-200 rounded-xl p-2.5 bg-white focus:outline-none focus:ring-1 focus:ring-slate-900 transition resize-none"
                      id="enroll-textarea-notes"
                    />
                  </div>

                </div>
              </div>

            </div>

            {/* Action Footer Buttons */}
            <div className="bg-slate-50 px-6 py-4 border-t border-slate-200 flex flex-col sm:flex-row justify-end items-center gap-3" id="enrollment-footer-panel">
              <button
                type="button"
                onClick={onClose}
                className="w-full sm:w-auto px-6 py-2.5 bg-white border border-slate-200 hover:border-slate-350 text-slate-600 hover:text-slate-800 font-bold rounded-xl text-xs cursor-pointer transition-all text-center"
                id="btn-cancel-enroll"
              >
                Cancel Registration
              </button>
              <button
                type="submit"
                className="w-full sm:w-auto px-6 py-2.5 bg-slate-900 hover:bg-slate-800 text-white font-bold rounded-xl text-xs cursor-pointer shadow-xs transition-all text-center flex items-center justify-center gap-1"
                id="btn-enroll-submit"
              >
                <span>Proceed to Summary</span>
              </button>
            </div>

          </form>
        )}

        {/* SUMMARY REVIEW OVERLAY MODAL */}
        {showSummaryModal && (
          <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
            <div className="bg-white rounded-2xl shadow-xl max-w-2xl w-full border border-slate-100 overflow-hidden animate-fade-in flex flex-col max-h-[90vh]">
              
              {/* Header */}
              <div className="bg-slate-50 px-6 py-4 border-b border-slate-200 flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <FileText className="h-5 w-5 text-slate-900" />
                  <h3 className="font-extrabold text-slate-900 text-xs uppercase tracking-wider font-mono">Review Enrollment Summary</h3>
                </div>
                <button 
                  onClick={() => setShowSummaryModal(false)}
                  className="text-slate-400 hover:text-slate-600 font-sans font-bold text-lg"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>

              {/* Review details */}
              <div className="p-6 overflow-y-auto space-y-6 text-xs leading-relaxed flex-1">
                <p className="text-slate-500 font-sans">
                  Please thoroughly review the catalog choices and student identification credentials below. Upon confirming, this slot will be committed to the academic testing database.
                </p>

                {/* Grid */}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4 bg-slate-50/50 p-5 rounded-2xl border border-slate-200/60">
                  <div className="space-y-0.5">
                    <span className="text-[9px] uppercase font-bold tracking-wider text-slate-400 font-mono block">Candidate ID:</span>
                    <span className="font-bold text-slate-800 font-mono">{candidateId}</span>
                  </div>
                  <div className="space-y-0.5">
                    <span className="text-[9px] uppercase font-bold tracking-wider text-slate-400 font-mono block">Full Name:</span>
                    <span className="font-bold text-slate-800">{fullName}</span>
                  </div>
                  <div className="space-y-0.5">
                    <span className="text-[9px] uppercase font-bold tracking-wider text-slate-400 font-mono block">Email Address:</span>
                    <span className="font-medium text-slate-700 font-mono">{email}</span>
                  </div>
                  <div className="space-y-0.5">
                    <span className="text-[9px] uppercase font-bold tracking-wider text-slate-400 font-mono block">Phone Number:</span>
                    <span className="font-medium text-slate-700 font-mono">{phone}</span>
                  </div>
                  <div className="space-y-0.5 md:col-span-2 border-t border-slate-200/50 pt-2">
                    <span className="text-[9px] uppercase font-bold tracking-wider text-slate-400 font-mono block">Selected Examination:</span>
                    <span className="font-extrabold text-slate-900 text-xs leading-tight">{selectedExamTitle}</span>
                  </div>
                  {subjectCombination && (
                    <div className="space-y-0.5 md:col-span-2">
                      <span className="text-[9px] uppercase font-bold tracking-wider text-slate-400 font-mono block">Subject Combination:</span>
                      <span className="font-medium text-slate-700">{subjectCombination}</span>
                    </div>
                  )}
                  <div className="space-y-0.5">
                    <span className="text-[9px] uppercase font-bold tracking-wider text-slate-400 font-mono block">Preferred Slot Date:</span>
                    <span className="font-bold text-slate-800">
                      {new Date(preferredDate).toLocaleDateString(undefined, { weekday: 'long', year: 'numeric', month: 'short', day: 'numeric' })}
                    </span>
                  </div>
                  <div className="space-y-0.5">
                    <span className="text-[9px] uppercase font-bold tracking-wider text-slate-400 font-mono block">Preferred Slot Time & Session:</span>
                    <span className="font-bold text-slate-800">{preferredTime} ({examSession})</span>
                  </div>
                  <div className="space-y-0.5">
                    <span className="text-[9px] uppercase font-bold tracking-wider text-slate-400 font-mono block">Assigned Test Hub:</span>
                    <span className="font-medium text-slate-700">{examCenter}</span>
                  </div>
                  <div className="space-y-0.5">
                    <span className="text-[9px] uppercase font-bold tracking-wider text-slate-400 font-mono block">Academic Year:</span>
                    <span className="font-bold text-slate-800">{examYear} Session</span>
                  </div>
                  <div className="space-y-0.5 border-t border-slate-200/50 pt-2">
                    <span className="text-[9px] uppercase font-bold tracking-wider text-slate-400 font-mono block">Payment Status:</span>
                    <span className={`font-bold uppercase ${paymentStatus === 'Paid' ? 'text-green-600' : 'text-amber-600'}`}>{paymentStatus}</span>
                  </div>
                  <div className="space-y-0.5 border-t border-slate-200/50 pt-2">
                    <span className="text-[9px] uppercase font-bold tracking-wider text-slate-400 font-mono block">Payment Reference Code:</span>
                    <span className="font-mono text-slate-800 font-bold uppercase">{paymentReference}</span>
                  </div>
                  {disabilitySupportRequired && (
                    <div className="space-y-0.5 md:col-span-2 border-t border-rose-100 bg-rose-50/40 p-3 rounded-lg mt-2">
                      <span className="text-[9px] uppercase font-bold tracking-wider text-rose-800 font-mono block">Accessibility Support:</span>
                      <p className="font-medium text-rose-950 mt-0.5">Accessibility support is flag-required for this session.</p>
                      {additionalNotes && <p className="font-mono text-[10px] text-rose-800 mt-1 italic">"{additionalNotes}"</p>}
                    </div>
                  )}
                  {!disabilitySupportRequired && additionalNotes && (
                    <div className="space-y-0.5 md:col-span-2 border-t border-slate-200/50 pt-2">
                      <span className="text-[9px] uppercase font-bold tracking-wider text-slate-400 font-mono block">Candidate Notes:</span>
                      <p className="text-slate-600 italic">"{additionalNotes}"</p>
                    </div>
                  )}
                </div>
              </div>

              {/* Action buttons */}
              <div className="bg-slate-50 px-6 py-4 border-t border-slate-200 flex flex-col sm:flex-row justify-end items-center gap-3">
                <button
                  onClick={() => setShowSummaryModal(false)}
                  className="w-full sm:w-auto px-5 py-2 bg-white border border-slate-200 hover:border-slate-300 text-slate-600 hover:text-slate-800 font-bold rounded-xl text-xs cursor-pointer transition-all text-center"
                >
                  Edit Information
                </button>
                <button
                  onClick={handleFinalEnroll}
                  className="w-full sm:w-auto px-5 py-2 bg-slate-900 hover:bg-slate-800 text-white font-bold rounded-xl text-xs cursor-pointer shadow-xs transition-all text-center flex items-center justify-center gap-1"
                  id="btn-final-enroll-confirm"
                >
                  <Check className="h-4 w-4" />
                  <span>Confirm & Enroll</span>
                </button>
              </div>

            </div>
          </div>
        )}

      </div>
    </div>
  );
}

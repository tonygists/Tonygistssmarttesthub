import React, { useState, useEffect } from 'react';
import { 
  User, 
  Mail, 
  Phone, 
  Calendar, 
  MapPin, 
  Camera, 
  Upload, 
  CheckCircle, 
  X, 
  ArrowLeft, 
  FileText, 
  Info,
  AlertCircle,
  HelpCircle,
  Loader2
} from 'lucide-react';
import { motion } from 'motion/react';
import { collection, addDoc, getDocs, query, where, db } from '../firebase';
import { uploadToR2 } from '../services/r2-client';
import { CbtRegistration as CbtRegistrationType, R2FileMetadata } from '../types';
// @ts-ignore
import logoUrl from '../assets/images/tonygists_logo_1781254317413.jpg';

interface CbtRegistrationProps {
  currentUser: any;
  onClose: () => void;
}

export default function CbtRegistration({ currentUser, onClose }: CbtRegistrationProps) {
  // Form States
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [gender, setGender] = useState('');
  const [dob, setDob] = useState('');
  const [stateOfOrigin, setStateOfOrigin] = useState('');
  const [examCategory, setExamCategory] = useState('');
  const [preferredDate, setPreferredDate] = useState('');
  const [preferredCenter, setPreferredCenter] = useState('');
  const [passportPhoto, setPassportPhoto] = useState('');
  const [passportFileName, setPassportFileName] = useState('');
  const [paymentRef, setPaymentRef] = useState('');
  const [notes, setNotes] = useState('');

  // UI States
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState('');
  const [successRegistration, setSuccessRegistration] = useState<CbtRegistrationType | null>(null);
  const [dragOver, setDragOver] = useState(false);

  // Prefill details if user is logged in
  useEffect(() => {
    if (currentUser) {
      setFullName(currentUser.name || '');
      setEmail(currentUser.email || '');
      // Some properties might be in profile
      if (currentUser.phone) setPhone(currentUser.phone);
      if (currentUser.gender) setGender(currentUser.gender);
      if (currentUser.dob) setDob(currentUser.dob);
    }
  }, [currentUser]);

  // Handle Photo Upload & Convert to Base64 with compression/size limit check
  const handlePhotoUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      processPhoto(file);
    }
  };

  const processPhoto = (file: File) => {
    // Check file type
    if (!file.type.startsWith('image/')) {
      setErrorMessage('Please upload a valid image file (JPEG, PNG).');
      return;
    }

    // Safe Size Limit Check (e.g., max 400KB to stay safe in Firestore document size limits)
    if (file.size > 400 * 1024) {
      setErrorMessage('Image size is too large. Please upload a passport photograph smaller than 400KB.');
      return;
    }

    setPassportFileName(file.name);
    setErrorMessage('');

    const reader = new FileReader();
    reader.onloadend = () => {
      setPassportPhoto(reader.result as string);
    };
    reader.onerror = () => {
      setErrorMessage('Failed to read photograph file.');
    };
    reader.readAsDataURL(file);
  };

  // Drag and drop handlers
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
      processPhoto(file);
    }
  };

  // Form Submission
  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage('');

    // Form Validations
    if (!fullName.trim()) return setErrorMessage('Full Name is required.');
    if (!email.trim()) return setErrorMessage('Email Address is required.');
    if (!phone.trim()) return setErrorMessage('Phone Number is required.');
    if (!gender) return setErrorMessage('Gender selection is required.');
    if (!dob) return setErrorMessage('Date of Birth is required.');
    if (!stateOfOrigin.trim()) return setErrorMessage('State of Origin is required.');
    if (!examCategory) return setErrorMessage('Course/Exam Category is required.');
    if (!preferredDate) return setErrorMessage('Preferred Exam Date is required.');
    if (!preferredCenter) return setErrorMessage('Preferred Exam Center is required.');
    if (!passportPhoto) return setErrorMessage('Passport Photograph is required.');
    if (!paymentRef.trim()) return setErrorMessage('Payment/Registration Reference Number is required.');

    // Date Validation: Preferred date must be a future date
    const selectedDateObj = new Date(preferredDate);
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    if (selectedDateObj < today) {
      return setErrorMessage('Preferred Exam Date must be a future date.');
    }

    setIsSubmitting(true);

    try {
      // 1. Prevent duplicate registration (using email or phone number)
      const registrationsCol = collection(db, 'cbt_registrations');
      
      // Query for duplicate email
      const qEmail = query(registrationsCol, where('email', '==', email.trim().toLowerCase()));
      const emailSnap = await getDocs(qEmail);
      if (!emailSnap.empty) {
        throw new Error('A CBT Registration has already been submitted with this email address.');
      }

      // Query for duplicate phone number
      const qPhone = query(registrationsCol, where('phone', '==', phone.trim()));
      const phoneSnap = await getDocs(qPhone);
      if (!phoneSnap.empty) {
        throw new Error('A CBT Registration has already been submitted with this phone number.');
      }

      // 2. Upload passport photo strictly to Cloudflare R2
      const normEmail = email.trim().toLowerCase().replace(/[^a-zA-Z0-9_\-]/g, '_');
      const r2Res = await uploadToR2({
        base64Data: passportPhoto,
        fileName: passportFileName || 'passport.jpg',
        category: 'cbt_registrations',
        entityId: normEmail,
        subfolder: 'passport'
      });
      const finalPassportUrl = r2Res.downloadUrl;
      const passportMetadata: R2FileMetadata = {
        storageProvider: r2Res.storageProvider,
        bucketName: r2Res.bucketName || 'tonygists-smart-test-hubtonygists2gmail',
        objectKey: r2Res.objectKey,
        fileName: r2Res.fileName,
        contentType: r2Res.contentType,
        size: r2Res.size,
        uploadedAt: r2Res.uploadedAt,
        uploadedBy: email.trim().toLowerCase(),
        downloadUrl: r2Res.downloadUrl
      };

      // 3. Prepare database model payload
      const payload: Omit<CbtRegistrationType, 'id'> = {
        fullName: fullName.trim(),
        email: email.trim().toLowerCase(),
        phone: phone.trim(),
        gender,
        dob,
        stateOfOrigin: stateOfOrigin.trim(),
        examCategory,
        preferredDate,
        preferredCenter,
        passportPhoto: finalPassportUrl,
        passportPhotoMetadata: passportMetadata,
        storageProvider: 'cloudflare-r2',
        paymentRef: paymentRef.trim(),
        notes: notes.trim() || "",
        status: 'Pending',
        createdAt: new Date().toISOString()
      };

      // 4. Save to Firestore
      const docRef = await addDoc(registrationsCol, payload);
      
      const savedRegistration: CbtRegistrationType = {
        id: docRef.id,
        ...payload
      };

      setSuccessRegistration(savedRegistration);

      // Trigger automatic Audit Log helper
      try {
        await addDoc(collection(db, 'audit_logs'), {
          action: 'CBT Registration Submitted',
          performedBy: email.trim().toLowerCase(),
          performedByRole: currentUser?.role || 'student',
          targetCollection: 'cbt_registrations',
          targetId: docRef.id,
          timestamp: new Date().toISOString(),
          details: `Candidate ${fullName.trim()} registered for CBT category: ${examCategory}.`,
          deviceInfo: navigator.userAgent,
          ipAddress: 'Derived Client'
        });
      } catch (auditErr) {
        console.warn("Failed to log audit details:", auditErr);
      }

    } catch (err: any) {
      setErrorMessage(err.message || 'An unexpected error occurred. Please verify your internet connection and try again.');
    } finally {
      setIsSubmitting(false);
    }
  };

  // Exam categories
  const EXAM_CATEGORIES = [
    { id: 'jamb_utme', title: 'JAMB UTME Preparation' },
    { id: 'waec_wassce', title: 'WAEC WASSCE CBT Prep' },
    { id: 'neco_ssce', title: 'NECO SSCE CBT Prep' },
    { id: 'post_utme', title: 'Post-UTME Screening Exam' },
    { id: 'computer_literacy', title: 'Basic Computer Literacy Assessment' },
    { id: 'scholarship_test', title: 'National Scholarship Aptitude Test' },
  ];

  // Centers list
  const EXAM_CENTERS = [
    { id: 'center_main', name: 'Tonygists Smart Test Hub Center (Main Campus Hall A)' },
    { id: 'center_b', name: 'Tonygists Smart Test Hub Center (Hall B, Digital Library)' },
    { id: 'center_north', name: 'Tonygists Smart Test Hub Annex Center (North Campus Block C)' },
  ];

  return (
    <div className="min-h-screen bg-slate-50 text-slate-800 font-sans py-8 px-4 sm:px-6 lg:px-8" id="cbt-registration-viewport">
      <div className="max-w-4xl mx-auto space-y-6">
        
        {/* Header Navigation */}
        <div className="flex flex-col sm:flex-row justify-between items-center bg-white p-5 rounded-2xl border border-slate-200 shadow-xs gap-4" id="registration-header">
          <div className="flex items-center gap-3">
            <button 
              id="btn-back-to-home"
              onClick={onClose}
              className="p-2 hover:bg-slate-100 rounded-full text-slate-500 hover:text-slate-800 transition-colors"
            >
              <ArrowLeft className="h-5 w-5" />
            </button>
            <div>
              <span className="text-[10px] font-black text-indigo-600 uppercase tracking-widest font-mono">Student Services</span>
              <h1 className="text-xl font-extrabold text-slate-900 tracking-tight">CBT Registration Terminal</h1>
            </div>
          </div>
          <button 
            id="btn-nav-close"
            onClick={onClose}
            className="text-xs font-bold text-slate-500 hover:text-slate-800 bg-slate-100 hover:bg-slate-200 px-3 py-1.5 rounded-lg transition-colors cursor-pointer"
          >
            Exit Terminal
          </button>
        </div>

        {/* Error Alert Display */}
        {errorMessage && (
          <div className="bg-rose-50 border-l-4 border-rose-500 p-4 rounded-xl text-xs text-rose-800 font-bold flex items-start gap-2.5 shadow-xs" id="registration-error-banner">
            <AlertCircle className="h-4 w-4 text-rose-500 shrink-0 mt-0.5" />
            <div className="space-y-1">
              <span className="block">Registration Validation Error</span>
              <p className="font-medium text-[11px] text-rose-700 font-sans">{errorMessage}</p>
            </div>
          </div>
        )}

        {/* Success Confirmation Card */}
        {successRegistration ? (
          <motion.div 
            initial={{ opacity: 0, scale: 0.95 }}
            animate={{ opacity: 1, scale: 1 }}
            className="bg-white rounded-3xl border border-emerald-200 shadow-md p-6 md:p-8 space-y-6 text-center" 
            id="registration-success-card"
          >
            {/* Print-Only Header */}
            <div className="hidden print:flex items-center justify-between border-b-2 border-slate-800 pb-4 mb-6 text-left" id="cbt-print-header">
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
                  <p className="text-[10px] font-bold text-indigo-600 uppercase tracking-widest font-mono">Computer-Based Test (CBT) Registration Slip</p>
                  <p className="text-[9px] text-slate-400">Official Candidate Examination Confirmation Slip</p>
                </div>
              </div>
              <div className="text-right text-[9px] font-mono text-slate-500">
                <div>Date Printed: {new Date().toLocaleDateString()}</div>
                <div>Status: <span className="text-emerald-600 font-bold uppercase">SECURED</span></div>
              </div>
            </div>

            <div className="inline-flex items-center justify-center h-16 w-16 rounded-full bg-emerald-100 text-emerald-600 mb-2 print:hidden">
              <CheckCircle className="h-10 w-10 animate-bounce" />
            </div>

            <div className="space-y-2 print:hidden">
              <h2 className="text-2xl font-black text-slate-900 tracking-tight">Registration Submitted Successfully!</h2>
              <p className="text-xs text-slate-500 max-w-lg mx-auto">
                Your computer-based test registration has been securely processed and saved. The Super Admin will review your credentials and reference number.
              </p>
            </div>

            <div className="flex flex-col items-center justify-center gap-6 print:flex-row-reverse print:items-start print:justify-between print:w-full print:gap-8" id="cbt-slip-content-wrapper">
              
              {/* Passport Photo Preview inside Success */}
              <div className="flex flex-col items-center gap-2 shrink-0 print:border print:border-slate-300 print:p-2 print:rounded-xl bg-white" id="cbt-slip-photo">
                <div className="relative h-28 w-28 rounded-xl overflow-hidden border-2 border-emerald-500 print:border-slate-400 shadow-sm bg-slate-100">
                  <img 
                    src={successRegistration.passportPhoto} 
                    alt="Candidate Photograph" 
                    className="h-full w-full object-cover"
                    referrerPolicy="no-referrer"
                  />
                </div>
                <div className="hidden print:block text-[8px] font-mono text-slate-400 text-center uppercase tracking-wider mt-1">
                  Candidate Passport
                </div>
              </div>

              {/* Structured details ledger */}
              <div className="bg-slate-50 rounded-2xl p-5 border border-slate-200 w-full max-w-xl text-left divide-y divide-slate-200/60 text-xs space-y-3 print:bg-white print:border-none print:p-0 print:max-w-none print:flex-1" id="cbt-slip-details">
                <div className="grid grid-cols-2 py-1.5">
                  <span className="text-slate-400 font-mono">CBT Reference ID</span>
                  <span className="font-bold text-slate-900 text-right font-mono">{successRegistration.id}</span>
                </div>
                <div className="grid grid-cols-2 py-1.5 pt-2">
                  <span className="text-slate-400">Candidate Name</span>
                  <span className="font-bold text-slate-900 text-right">{successRegistration.fullName}</span>
                </div>
                <div className="grid grid-cols-2 py-1.5 pt-2">
                  <span className="text-slate-400">Email Address</span>
                  <span className="font-medium text-slate-700 text-right font-mono">{successRegistration.email}</span>
                </div>
                <div className="grid grid-cols-2 py-1.5 pt-2">
                  <span className="text-slate-400">Phone Number</span>
                  <span className="font-medium text-slate-700 text-right font-mono">{successRegistration.phone}</span>
                </div>
                <div className="grid grid-cols-2 py-1.5 pt-2">
                  <span className="text-slate-400">Exam Category</span>
                  <span className="font-bold text-indigo-600 text-right">
                    {EXAM_CATEGORIES.find(e => e.id === successRegistration.examCategory)?.title || successRegistration.examCategory}
                  </span>
                </div>
                <div className="grid grid-cols-2 py-1.5 pt-2">
                  <span className="text-slate-400">Preferred Center</span>
                  <span className="font-medium text-slate-700 text-right">
                    {EXAM_CENTERS.find(c => c.id === successRegistration.preferredCenter)?.name || successRegistration.preferredCenter}
                  </span>
                </div>
                <div className="grid grid-cols-2 py-1.5 pt-2">
                  <span className="text-slate-400">Scheduled Date</span>
                  <span className="font-bold text-slate-900 text-right font-mono">{successRegistration.preferredDate}</span>
                </div>
                <div className="grid grid-cols-2 py-1.5 pt-2">
                  <span className="text-slate-400">Payment Reference</span>
                  <span className="font-bold text-slate-900 text-right font-mono bg-emerald-100/50 px-2 py-0.5 rounded text-[11px] print:bg-slate-100">{successRegistration.paymentRef}</span>
                </div>
                {successRegistration.notes && (
                  <div className="grid grid-cols-2 py-1.5 pt-2">
                    <span className="text-slate-400">Additional Notes</span>
                    <span className="text-slate-600 text-right">{successRegistration.notes}</span>
                  </div>
                )}
                <div className="grid grid-cols-2 py-1.5 pt-2">
                  <span className="text-slate-400">Status</span>
                  <span className="font-extrabold text-emerald-600 text-right uppercase tracking-wider text-[10px]">{successRegistration.status}</span>
                </div>
              </div>

            </div>

            {/* Print-Only Signature & Instructions section */}
            <div className="hidden print:grid grid-cols-2 gap-8 pt-8 mt-8 border-t border-dashed border-slate-300 text-left text-[10px]" id="cbt-print-footer">
              <div className="space-y-2">
                <span className="font-bold text-slate-800 uppercase tracking-wider">Candidate Instructions:</span>
                <ul className="list-disc list-inside space-y-1 text-slate-600">
                  <li>Please arrive at the center at least 30 minutes before your scheduled time.</li>
                  <li>Come with a printed copy of this confirmation slip and valid ID.</li>
                  <li>Banned items include bags, mobile phones, or smartwatches.</li>
                </ul>
              </div>
              <div className="flex flex-col justify-end items-end space-y-12">
                <div className="w-48 border-b border-slate-400"></div>
                <div className="text-[9px] font-bold text-slate-500 mr-8 uppercase">Candidate Signature / Date</div>
              </div>
            </div>

            <div className="flex flex-col sm:flex-row justify-center gap-3 max-w-md mx-auto pt-4 print:hidden">
              <button
                id="btn-success-print"
                onClick={() => window.print()}
                className="flex-1 bg-slate-100 hover:bg-slate-200 text-slate-800 py-2 rounded-xl text-xs font-bold transition-all border border-slate-300"
              >
                Print Slip 🖨️
              </button>
              <button
                id="btn-success-done"
                onClick={onClose}
                className="flex-1 bg-indigo-600 hover:bg-indigo-700 text-white py-2 rounded-xl text-xs font-bold shadow-md shadow-indigo-600/10 transition-all"
              >
                Return to Dashboard
              </button>
            </div>
          </motion.div>
        ) : (
          /* CBT REGISTRATION FORM */
          <form onSubmit={handleSubmit} className="bg-white rounded-3xl border border-slate-200 shadow-xs overflow-hidden" id="cbt-registration-form">
            <div className="p-6 md:p-8 space-y-8">
              
              {/* Introduction Card */}
              <div className="bg-indigo-50/50 border border-indigo-100/60 p-4 rounded-2xl text-xs flex gap-3 text-indigo-950">
                <Info className="h-5 w-5 text-indigo-600 shrink-0 mt-0.5" />
                <div className="space-y-1">
                  <h4 className="font-bold">Computer-Based Test (CBT) Registration Guide</h4>
                  <p className="leading-relaxed text-indigo-900">
                    Kindly complete all fields with correct details. Provide a valid Payment Reference number and upload a clear passport photograph (JPEG/PNG, max 400KB). Duplicated submissions with matching email or phone numbers are system-blocked.
                  </p>
                </div>
              </div>

              {/* SECTION A: BIODATA */}
              <div className="space-y-4">
                <div className="border-b border-slate-100 pb-2">
                  <h3 className="text-sm font-black text-slate-900 uppercase tracking-wider font-mono flex items-center gap-2">
                    <User className="h-4 w-4 text-indigo-600" />
                    <span>Section A: Candidate Biodata</span>
                  </h3>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {/* Full Name */}
                  <div className="space-y-1.5">
                    <label className="block text-[10px] font-bold text-slate-500 uppercase tracking-wider">Full Name <span className="text-rose-500">*</span></label>
                    <div className="relative">
                      <User className="absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
                      <input 
                        type="text"
                        required
                        placeholder="e.g. John Doe"
                        value={fullName}
                        onChange={(e) => setFullName(e.target.value)}
                        className="w-full pl-9 pr-4 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs focus:bg-white focus:ring-1 focus:ring-indigo-500 outline-none transition-all"
                        id="reg-input-fullName"
                      />
                    </div>
                  </div>

                  {/* Email Address */}
                  <div className="space-y-1.5">
                    <label className="block text-[10px] font-bold text-slate-500 uppercase tracking-wider">Email Address <span className="text-rose-500">*</span></label>
                    <div className="relative">
                      <Mail className="absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
                      <input 
                        type="email"
                        required
                        placeholder="e.g. johndoe@gmail.com"
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        className="w-full pl-9 pr-4 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs focus:bg-white focus:ring-1 focus:ring-indigo-500 outline-none transition-all"
                        id="reg-input-email"
                      />
                    </div>
                  </div>

                  {/* Phone Number */}
                  <div className="space-y-1.5">
                    <label className="block text-[10px] font-bold text-slate-500 uppercase tracking-wider">Phone Number <span className="text-rose-500">*</span></label>
                    <div className="relative">
                      <Phone className="absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
                      <input 
                        type="tel"
                        required
                        placeholder="e.g. +2348012345678"
                        value={phone}
                        onChange={(e) => setPhone(e.target.value)}
                        className="w-full pl-9 pr-4 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs focus:bg-white focus:ring-1 focus:ring-indigo-500 outline-none transition-all"
                        id="reg-input-phone"
                      />
                    </div>
                  </div>

                  {/* Gender */}
                  <div className="space-y-1.5">
                    <label className="block text-[10px] font-bold text-slate-500 uppercase tracking-wider">Gender <span className="text-rose-500">*</span></label>
                    <select
                      required
                      value={gender}
                      onChange={(e) => setGender(e.target.value)}
                      className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs focus:bg-white focus:ring-1 focus:ring-indigo-500 outline-none transition-all"
                      id="reg-select-gender"
                    >
                      <option value="">Select Gender</option>
                      <option value="Male">Male</option>
                      <option value="Female">Female</option>
                      <option value="Other">Other</option>
                    </select>
                  </div>

                  {/* Date of Birth */}
                  <div className="space-y-1.5">
                    <label className="block text-[10px] font-bold text-slate-500 uppercase tracking-wider">Date of Birth <span className="text-rose-500">*</span></label>
                    <div className="relative">
                      <Calendar className="absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
                      <input 
                        type="date"
                        required
                        value={dob}
                        onChange={(e) => setDob(e.target.value)}
                        className="w-full pl-9 pr-4 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs focus:bg-white focus:ring-1 focus:ring-indigo-500 outline-none transition-all"
                        id="reg-input-dob"
                      />
                    </div>
                  </div>

                  {/* State of Origin */}
                  <div className="space-y-1.5">
                    <label className="block text-[10px] font-bold text-slate-500 uppercase tracking-wider">State of Origin <span className="text-rose-500">*</span></label>
                    <div className="relative">
                      <MapPin className="absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
                      <input 
                        type="text"
                        required
                        placeholder="e.g. Lagos, Delta, Abuja"
                        value={stateOfOrigin}
                        onChange={(e) => setStateOfOrigin(e.target.value)}
                        className="w-full pl-9 pr-4 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs focus:bg-white focus:ring-1 focus:ring-indigo-500 outline-none transition-all"
                        id="reg-input-state"
                      />
                    </div>
                  </div>
                </div>
              </div>

              {/* SECTION B: CBT CATEGORY & PREFERENCE */}
              <div className="space-y-4">
                <div className="border-b border-slate-100 pb-2">
                  <h3 className="text-sm font-black text-slate-900 uppercase tracking-wider font-mono flex items-center gap-2">
                    <FileText className="h-4 w-4 text-indigo-600" />
                    <span>Section B: Exam Preference & Scheduling</span>
                  </h3>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {/* Course/Exam Category */}
                  <div className="space-y-1.5">
                    <label className="block text-[10px] font-bold text-slate-500 uppercase tracking-wider">Course/Exam Category <span className="text-rose-500">*</span></label>
                    <select
                      required
                      value={examCategory}
                      onChange={(e) => setExamCategory(e.target.value)}
                      className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs focus:bg-white focus:ring-1 focus:ring-indigo-500 outline-none transition-all animate-none"
                      id="reg-select-category"
                    >
                      <option value="">Select Category</option>
                      {EXAM_CATEGORIES.map(e => (
                        <option key={e.id} value={e.id}>{e.title}</option>
                      ))}
                    </select>
                  </div>

                  {/* Preferred Exam Center */}
                  <div className="space-y-1.5">
                    <label className="block text-[10px] font-bold text-slate-500 uppercase tracking-wider">Preferred Exam Center <span className="text-rose-500">*</span></label>
                    <select
                      required
                      value={preferredCenter}
                      onChange={(e) => setPreferredCenter(e.target.value)}
                      className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs focus:bg-white focus:ring-1 focus:ring-indigo-500 outline-none transition-all animate-none"
                      id="reg-select-center"
                    >
                      <option value="">Select Center</option>
                      {EXAM_CENTERS.map(c => (
                        <option key={c.id} value={c.id}>{c.name}</option>
                      ))}
                    </select>
                  </div>

                  {/* Preferred Exam Date */}
                  <div className="space-y-1.5">
                    <label className="block text-[10px] font-bold text-slate-500 uppercase tracking-wider">Preferred Exam Date <span className="text-rose-500">*</span></label>
                    <div className="relative">
                      <Calendar className="absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
                      <input 
                        type="date"
                        required
                        value={preferredDate}
                        onChange={(e) => setPreferredDate(e.target.value)}
                        className="w-full pl-9 pr-4 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs focus:bg-white focus:ring-1 focus:ring-indigo-500 outline-none transition-all"
                        id="reg-input-preferredDate"
                      />
                    </div>
                  </div>

                  {/* Payment Reference Number */}
                  <div className="space-y-1.5">
                    <label className="block text-[10px] font-bold text-slate-500 uppercase tracking-wider">Payment Reference Number <span className="text-rose-500">*</span></label>
                    <div className="relative">
                      <FileText className="absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
                      <input 
                        type="text"
                        required
                        placeholder="e.g. PAY-CBT-9021A"
                        value={paymentRef}
                        onChange={(e) => setPaymentRef(e.target.value)}
                        className="w-full pl-9 pr-4 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs focus:bg-white focus:ring-1 focus:ring-indigo-500 outline-none transition-all"
                        id="reg-input-paymentRef"
                      />
                    </div>
                  </div>
                </div>
              </div>

              {/* SECTION C: PASSPORT PHOTOGRAPH & ADDITIONAL NOTES */}
              <div className="space-y-4">
                <div className="border-b border-slate-100 pb-2">
                  <h3 className="text-sm font-black text-slate-900 uppercase tracking-wider font-mono flex items-center gap-2">
                    <Camera className="h-4 w-4 text-indigo-600" />
                    <span>Section C: Passport Photograph & Notes</span>
                  </h3>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                  {/* Photograph Upload with Drag & Drop */}
                  <div className="space-y-1.5">
                    <label className="block text-[10px] font-bold text-slate-500 uppercase tracking-wider">Passport Photograph <span className="text-rose-500">*</span></label>
                    
                    <div 
                      onDragOver={handleDragOver}
                      onDragLeave={handleDragLeave}
                      onDrop={handleDrop}
                      className={`border-2 border-dashed rounded-2xl p-5 text-center flex flex-col items-center justify-center min-h-[140px] cursor-pointer transition-all ${
                        dragOver ? 'border-indigo-500 bg-indigo-50/40' : 'border-slate-300 hover:border-indigo-400 hover:bg-slate-50/50'
                      }`}
                      onClick={() => document.getElementById('passport-upload-input')?.click()}
                      id="passport-dropzone"
                    >
                      <input 
                        type="file"
                        id="passport-upload-input"
                        accept="image/*"
                        className="hidden"
                        onChange={handlePhotoUpload}
                      />
                      {passportPhoto ? (
                        <div className="relative space-y-2">
                          <img 
                            src={passportPhoto} 
                            alt="Passport Preview" 
                            className="h-16 w-16 mx-auto object-cover rounded-full border-2 border-indigo-500 shadow-sm"
                            referrerPolicy="no-referrer"
                          />
                          <span className="block text-[10px] text-emerald-600 font-bold truncate max-w-[200px]">{passportFileName}</span>
                          <span className="text-[9px] text-slate-400 font-medium">Click or drag new to change</span>
                        </div>
                      ) : (
                        <div className="space-y-2">
                          <div className="inline-flex items-center justify-center h-10 w-10 bg-slate-100 rounded-full text-slate-500">
                            <Upload className="h-5 w-5" />
                          </div>
                          <p className="text-[10px] text-slate-500 font-medium">
                            <span className="font-extrabold text-indigo-600">Click to upload</span> or drag and drop
                          </p>
                          <span className="block text-[9px] text-slate-400">JPEG, PNG only (Max 400KB)</span>
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Additional Notes */}
                  <div className="space-y-1.5">
                    <label className="block text-[10px] font-bold text-slate-500 uppercase tracking-wider">Additional Notes (Optional)</label>
                    <textarea
                      placeholder="Enter any special requests, learning disabilities, or notes regarding your schedule..."
                      value={notes}
                      onChange={(e) => setNotes(e.target.value)}
                      className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-2xl text-xs focus:bg-white focus:ring-1 focus:ring-indigo-500 outline-none transition-all h-[140px] resize-none"
                      id="reg-textarea-notes"
                    />
                  </div>
                </div>
              </div>

            </div>

            {/* Footer buttons Panel */}
            <div className="bg-slate-50 px-6 py-4 border-t border-slate-200 flex flex-col sm:flex-row justify-end items-center gap-3" id="registration-footer">
              <button
                type="button"
                onClick={onClose}
                className="w-full sm:w-auto px-4 py-2 rounded-xl text-xs font-bold text-slate-500 hover:text-slate-800 hover:bg-slate-100 transition-colors"
                id="btn-reg-cancel"
              >
                Cancel Registration
              </button>
              <button
                type="submit"
                disabled={isSubmitting}
                className="w-full sm:w-auto px-5 py-2 rounded-xl text-xs font-bold bg-indigo-600 hover:bg-indigo-700 text-white shadow-md shadow-indigo-600/10 hover:shadow-indigo-600/20 active:scale-95 transition-all flex items-center justify-center gap-2 cursor-pointer"
                id="btn-reg-submit"
              >
                {isSubmitting ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    <span>Submitting Registrations...</span>
                  </>
                ) : (
                  <span>Submit CBT Form</span>
                )}
              </button>
            </div>
          </form>
        )}

      </div>
    </div>
  );
}

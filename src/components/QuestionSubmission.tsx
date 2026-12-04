import React, { useState, useEffect } from 'react';
import { 
  collection, 
  getDocs, 
  addDoc, 
  query, 
  where,
  ref, 
  uploadBytes, 
  getDownloadURL,
  db, 
  storage 
} from '../firebase';
import { 
  PlusCircle, 
  ArrowLeft, 
  HelpCircle, 
  User, 
  Mail, 
  Phone, 
  BookOpen, 
  CheckCircle, 
  AlertTriangle, 
  Loader2, 
  Image as ImageIcon, 
  FileText, 
  Tags as TagsIcon, 
  Trash2, 
  Bold, 
  Italic, 
  Code, 
  Link as LinkIcon, 
  RotateCcw, 
  Eye, 
  Check, 
  UploadCloud, 
  Sparkles,
  Info
} from 'lucide-react';
import { CBTUser, SubmittedQuestion } from '../types';

// Optional logo import matching our other portals
// @ts-ignore
import logoUrl from '../assets/images/tonygists_logo_1781254317413.jpg';

interface QuestionSubmissionProps {
  currentUser?: CBTUser | null;
  onClose: () => void;
}

export default function QuestionSubmission({ currentUser, onClose }: QuestionSubmissionProps) {
  // 1. Contributor Info State
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');

  // 2. Question Info State
  const [subject, setSubject] = useState('');
  const [category, setCategory] = useState('');
  const [difficulty, setDifficulty] = useState('Medium');
  const [examinationType, setExaminationType] = useState('UTME');

  // 3. Question State
  const [questionText, setQuestionText] = useState('');

  // 4. Options State
  const [optionA, setOptionA] = useState('');
  const [optionB, setOptionB] = useState('');
  const [optionC, setOptionC] = useState('');
  const [optionD, setOptionD] = useState('');
  const [optionE, setOptionE] = useState('');

  // 5. Correct Answer State
  const [correctAnswer, setCorrectAnswer] = useState('A');

  // 6. Explanation State (With custom Rich Text Markdown editor helpers)
  const [explanation, setExplanation] = useState('');
  const [previewExplanation, setPreviewExplanation] = useState(false);

  // 7. Tags State
  const [tagInput, setTagInput] = useState('');
  const [tags, setTags] = useState<string[]>(['CBT', 'Practice', '2026']);

  // 8. Attachments State (With Image Preview & Drag/Drop)
  const [imageFile, setImageFile] = useState<File | null>(null);
  const [imagePreviewUrl, setImagePreviewUrl] = useState<string>('');
  const [pdfFile, setPdfFile] = useState<File | null>(null);
  
  // Upload details state
  const [uploadingFiles, setUploadingFiles] = useState(false);
  const [uploadProgress, setUploadProgress] = useState('');

  // 9. Process states
  const [loading, setLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState('');
  const [successMessage, setSuccessMessage] = useState('');
  const [submittedData, setSubmittedData] = useState<SubmittedQuestion | null>(null);

  // Load registered user defaults if logged in
  useEffect(() => {
    if (currentUser) {
      setFullName(currentUser.name || '');
      setEmail(currentUser.email || '');
      // If user has a department or details, let's set subject default
      if (currentUser.department) {
        setSubject(currentUser.department);
      }
    }
  }, [currentUser]);

  // Generate continuous question ID preview
  const [tempQuestionId, setTempQuestionId] = useState('');
  useEffect(() => {
    const randomSuffix = Math.floor(1000 + Math.random() * 9000);
    setTempQuestionId(`TGQ-2026-${randomSuffix}`);
  }, []);

  // Handle Tag Addition
  const handleAddTag = (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const cleanTag = tagInput.trim().toUpperCase();
    if (cleanTag && !tags.includes(cleanTag)) {
      setTags([...tags, cleanTag]);
      setTagInput('');
    }
  };

  const handleRemoveTag = (indexToRemove: number) => {
    setTags(tags.filter((_, idx) => idx !== indexToRemove));
  };

  // Drag & Drop handlers for Image
  const [dragOverImage, setDragOverImage] = useState(false);
  const handleImageChange = (file: File) => {
    if (file) {
      if (file.size > 3 * 1024 * 1024) {
        setErrorMessage('Image file is too large (Maximum size is 3MB)');
        return;
      }
      setImageFile(file);
      const reader = new FileReader();
      reader.onloadend = () => {
        setImagePreviewUrl(reader.result as string);
      };
      reader.readAsDataURL(file);
    }
  };

  // Drag & Drop handlers for PDF
  const [dragOverPdf, setDragOverPdf] = useState(false);
  const handlePdfChange = (file: File) => {
    if (file) {
      if (file.size > 5 * 1024 * 1024) {
        setErrorMessage('PDF file is too large (Maximum size is 5MB)');
        return;
      }
      setPdfFile(file);
    }
  };

  // Custom Rich Text Explanation Markdown Helper Toolbar
  const insertMarkdownText = (before: string, after: string = '') => {
    const textarea = document.getElementById('explanation-textarea') as HTMLTextAreaElement;
    if (!textarea) return;

    const start = textarea.selectionStart;
    const end = textarea.selectionEnd;
    const text = textarea.value;
    const selectedText = text.substring(start, end);

    const replacement = before + selectedText + after;
    const newExplanation = text.substring(0, start) + replacement + text.substring(end);
    
    setExplanation(newExplanation);
    
    // Maintain selection focus
    setTimeout(() => {
      textarea.focus();
      textarea.setSelectionRange(start + before.length, start + before.length + selectedText.length);
    }, 50);
  };

  // Form Reset
  const handleResetForm = () => {
    if (window.confirm('Are you sure you want to discard your inputs? This clears the form completely.')) {
      setQuestionText('');
      setOptionA('');
      setOptionB('');
      setOptionC('');
      setOptionD('');
      setOptionE('');
      setCorrectAnswer('A');
      setExplanation('');
      setSubject('');
      setCategory('');
      setDifficulty('Medium');
      setExaminationType('UTME');
      setImageFile(null);
      setImagePreviewUrl('');
      setPdfFile(null);
      setTags(['CBT', 'Practice', '2026']);
      setErrorMessage('');
      setSuccessMessage('');
      setSubmittedData(null);
    }
  };

  // Primary Submission Logic
  const executeSubmission = async (isDraftMode: boolean) => {
    setLoading(true);
    setErrorMessage('');
    setSuccessMessage('');
    setSubmittedData(null);

    try {
      // 1. Strict Form Validation
      if (!fullName.trim()) throw new Error('Contributor Name is required.');
      if (!email.trim() || !email.includes('@')) throw new Error('A valid Contributor Email is required.');
      if (!phone.trim()) throw new Error('Contributor Phone Number is required.');
      if (!subject.trim()) throw new Error('Subject category is required.');
      if (!category.trim()) throw new Error('Question Category/Topic is required.');
      if (!questionText.trim()) throw new Error('Question text is required.');
      if (!optionA.trim() || !optionB.trim() || !optionC.trim() || !optionD.trim()) {
        throw new Error('Options A, B, C, and D are all strictly required.');
      }
      if (!explanation.trim()) throw new Error('Answer Explanation is required.');

      // 2. Prevent Duplicate Submission
      setUploadProgress('Checking for duplicate submissions...');
      const questionsCol = collection(db, 'submitted_questions');
      const dupQuery = query(
        questionsCol,
        where('subject', '==', subject.trim()),
        where('questionText', '==', questionText.trim())
      );
      const dupSnap = await getDocs(dupQuery);
      if (!dupSnap.empty) {
        throw new Error(`Duplicate submission detected: This precise question already exists under the subject "${subject}".`);
      }

      // Generate actual safe unique Question ID
      const randomId = Math.floor(100000 + Math.random() * 900000);
      const generatedId = `TGQ-2026-${randomId}`;

      // 3. Upload Files to Cloudflare R2 Storage (Direct Browser-to-R2)
      let uploadedImageUrl = '';
      let uploadedPdfUrl = '';
      let imageUploadMetadata: any = null;
      let pdfUploadMetadata: any = null;

      if (imageFile) {
        setUploadProgress('Uploading question image directly to Cloudflare R2...');
        const imageRef = ref(storage, `questions/${generatedId}/images/img_${Date.now()}_${imageFile.name}`);
        const uploadSnapshot = await uploadBytes(imageRef, imageFile, {
          contentType: imageFile.type || 'image/jpeg'
        });
        uploadedImageUrl = uploadSnapshot.downloadUrl || `/api/r2/file/${uploadSnapshot.ref.fullPath}`;
        imageUploadMetadata = uploadSnapshot.metadata;
      }

      if (pdfFile) {
        setUploadProgress('Uploading accessory PDF document directly to Cloudflare R2...');
        const pdfRef = ref(storage, `questions/${generatedId}/documents/doc_${Date.now()}_${pdfFile.name}`);
        const uploadSnapshot = await uploadBytes(pdfRef, pdfFile, {
          contentType: pdfFile.type || 'application/pdf'
        });
        uploadedPdfUrl = uploadSnapshot.downloadUrl || `/api/r2/file/${uploadSnapshot.ref.fullPath}`;
        pdfUploadMetadata = uploadSnapshot.metadata;
      }

      // 4. Save to Firestore Collection: `submitted_questions`
      setUploadProgress('Persisting question record...');
      const targetStatus = isDraftMode ? 'Draft' : 'Pending Review';

      const finalRecordData: Omit<SubmittedQuestion, 'id'> = {
        contributorName: fullName.trim(),
        contributorEmail: email.trim().toLowerCase(),
        contributorPhone: phone.trim(),
        subject: subject.trim(),
        category: category.trim(),
        difficulty,
        examinationType,
        questionText: questionText.trim(),
        optionA: optionA.trim(),
        optionB: optionB.trim(),
        optionC: optionC.trim(),
        optionD: optionD.trim(),
        optionE: optionE.trim() || "",
        correctAnswer,
        explanation: explanation.trim(),
        tags,
        imageUrl: uploadedImageUrl || "",
        imageUrlMetadata: imageUploadMetadata || undefined,
        pdfUrl: uploadedPdfUrl || "",
        pdfUrlMetadata: pdfUploadMetadata || undefined,
        status: targetStatus as any,
        questionId: generatedId,
        createdAt: new Date().toISOString()
      };

      const docRef = await addDoc(questionsCol, finalRecordData);
      
      const savedQuestion: SubmittedQuestion = {
        id: docRef.id,
        ...finalRecordData
      };

      // 5. Success states
      setSubmittedData(savedQuestion);
      if (isDraftMode) {
        setSuccessMessage(`Draft preserved successfully under record code ${generatedId}! You can safely resume editing later.`);
      } else {
        setSuccessMessage(`Academic Question Submitted Successfully! ID: ${generatedId}. Marked as Pending Review.`);
      }

      // Generate a new ID for subsequent inputs
      const nextRandomSuffix = Math.floor(1000 + Math.random() * 9000);
      setTempQuestionId(`TGQ-2026-${nextRandomSuffix}`);

    } catch (err: any) {
      console.error('Submission failed:', err);
      setErrorMessage(err.message || 'An unexpected error occurred during document submission. Please try again.');
    } finally {
      setLoading(false);
      setUploadProgress('');
    }
  };

  // Markdown parser helper for simple previews
  const renderMarkdownExplanation = (text: string) => {
    if (!text) return <p className="text-slate-400 italic">No explanation typed yet...</p>;
    
    // Safe parse bold, italics, links, line breaks
    let formatted = text
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
      .replace(/\*([^*]+)\*/g, '<em>$1</em>')
      .replace(/`([^`]+)`/g, '<code class="bg-slate-100 px-1.5 py-0.5 rounded text-rose-600 font-mono text-xs">$1</code>')
      .replace(/\[([^\]]+)\]\(([^)]+)\)/g, '<a href="$2" target="_blank" class="text-indigo-600 underline font-semibold">$1</a>')
      .replace(/\n/g, '<br />');

    return <div className="space-y-2 leading-relaxed" dangerouslySetInnerHTML={{ __html: formatted }} />;
  };

  return (
    <div className="min-h-screen bg-slate-50 text-slate-800 font-sans py-8 px-4 sm:px-6 lg:px-8 animate-fade-in" id="question-submission-viewport">
      <div className="max-w-4xl mx-auto space-y-6">

        {/* Portal Page Header */}
        <div className="flex flex-col sm:flex-row justify-between items-center bg-white p-5 rounded-2xl border border-slate-200 shadow-xs gap-4" id="submission-header-panel">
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
                <span>📝 Question Submission</span>
              </h1>
              <p className="text-[10px] text-slate-400 font-mono tracking-wider uppercase mt-0.5">TonyGists Academic Contributor Pipeline &bull; Nigeria</p>
            </div>
          </div>
          
          <button
            onClick={onClose}
            className="w-full sm:w-auto px-4 py-2 hover:bg-slate-50 border border-slate-200 hover:border-slate-300 text-slate-600 hover:text-slate-900 font-bold rounded-xl text-xs cursor-pointer transition-all flex items-center justify-center gap-1.5"
            id="btn-submission-back-portal"
          >
            <ArrowLeft className="h-4 w-4" />
            <span>Return to Portal</span>
          </button>
        </div>

        {/* Status Messages */}
        {errorMessage && (
          <div className="bg-rose-50 border-l-4 border-rose-500 p-4 rounded-xl text-xs text-rose-800 font-bold flex items-start gap-2.5 shadow-xs animate-shake" id="submission-error-alert">
            <AlertTriangle className="h-5 w-5 text-rose-500 flex-shrink-0 mt-0.5" />
            <div className="flex-1">
              <h4 className="font-extrabold uppercase text-[10px] tracking-wider text-rose-950 mb-0.5">Submission Error</h4>
              <p className="leading-relaxed font-sans">{errorMessage}</p>
            </div>
            <button type="button" onClick={() => setErrorMessage('')} className="text-rose-500 hover:text-rose-800 font-extrabold text-sm font-sans">×</button>
          </div>
        )}

        {successMessage && (
          <div className="bg-emerald-50 border-l-4 border-emerald-500 p-5 rounded-2xl text-xs text-emerald-800 font-bold flex items-start gap-3 shadow-sm animate-fade-in" id="submission-success-alert">
            <CheckCircle className="h-5 w-5 text-emerald-500 flex-shrink-0 mt-0.5" />
            <div className="flex-1 space-y-2">
              <h4 className="font-extrabold uppercase text-[10px] tracking-wider text-emerald-950 mb-0.5">Operation Successful</h4>
              <p className="leading-relaxed font-sans">{successMessage}</p>
              
              {submittedData && (
                <div className="bg-white border border-emerald-100 p-4 rounded-xl space-y-2 text-slate-700 font-normal">
                  <div className="flex justify-between items-center border-b border-slate-100 pb-2">
                    <span className="font-mono font-bold text-slate-900">{submittedData.questionId}</span>
                    <span className="px-2.5 py-0.5 bg-emerald-100 text-emerald-800 font-bold text-[9px] uppercase rounded-full">
                      {submittedData.status}
                    </span>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-[11px]">
                    <div><span className="text-slate-400">Subject:</span> <strong className="text-slate-800">{submittedData.subject}</strong></div>
                    <div><span className="text-slate-400">Category:</span> <strong className="text-slate-800">{submittedData.category}</strong></div>
                    <div><span className="text-slate-400">Contributor:</span> <strong className="text-slate-800">{submittedData.contributorName}</strong></div>
                    <div><span className="text-slate-400">Correct Option:</span> <strong className="text-slate-800">{submittedData.correctAnswer}</strong></div>
                  </div>
                </div>
              )}
            </div>
            <button type="button" onClick={() => setSuccessMessage('')} className="text-emerald-500 hover:text-emerald-800 font-extrabold text-sm font-sans">×</button>
          </div>
        )}

        {/* Loading Spinner Overlays */}
        {loading && (
          <div className="fixed inset-0 z-50 bg-slate-900/40 backdrop-blur-xs flex items-center justify-center">
            <div className="bg-white p-6 rounded-2xl shadow-xl text-center space-y-4 max-w-xs border border-slate-100 animate-fade-in">
              <Loader2 className="h-10 w-10 text-slate-900 animate-spin mx-auto" />
              <div>
                <h3 className="font-bold text-slate-950 text-xs uppercase tracking-wider font-mono">Uploading Data...</h3>
                <p className="text-[10px] text-slate-400 leading-normal font-sans mt-1">{uploadProgress || 'Please wait while we record details and upload assets.'}</p>
              </div>
            </div>
          </div>
        )}

        {/* Main Interactive Form Card */}
        <div className="bg-white rounded-3xl border border-slate-200 shadow-xs overflow-hidden" id="submission-form-container">
          
          <div className="p-6 md:p-8 space-y-8">
            
            {/* Row 1: Contributor Info */}
            <div className="space-y-4">
              <div className="flex items-center gap-2 border-b border-slate-100 pb-2">
                <div className="p-1.5 bg-slate-100 rounded-lg text-slate-900">
                  <User className="h-4 w-4" />
                </div>
                <h3 className="text-xs font-black text-slate-900 uppercase tracking-wider font-mono">Contributor Information</h3>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs">
                {/* Full Name */}
                <div className="space-y-1">
                  <label className="block text-[10px] font-bold text-slate-500 uppercase tracking-wider">Full Name <span className="text-rose-500">*</span></label>
                  <div className="relative">
                    <input
                      type="text"
                      required
                      value={fullName}
                      onChange={(e) => setFullName(e.target.value)}
                      placeholder="Enter contributor's full name"
                      className="w-full text-xs border border-slate-200 rounded-xl p-2.5 pl-9 bg-white focus:outline-none focus:ring-1 focus:ring-slate-900 transition"
                      id="input-contributor-name"
                    />
                    <User className="h-4 w-4 text-slate-400 absolute left-3 top-3" />
                  </div>
                </div>

                {/* Email */}
                <div className="space-y-1">
                  <label className="block text-[10px] font-bold text-slate-500 uppercase tracking-wider">Email Address <span className="text-rose-500">*</span></label>
                  <div className="relative">
                    <input
                      type="email"
                      required
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="e.g. educator@example.com"
                      className="w-full text-xs font-mono border border-slate-200 rounded-xl p-2.5 pl-9 bg-white focus:outline-none focus:ring-1 focus:ring-slate-900 transition"
                      id="input-contributor-email"
                    />
                    <Mail className="h-4 w-4 text-slate-400 absolute left-3 top-3" />
                  </div>
                </div>

                {/* Phone */}
                <div className="space-y-1">
                  <label className="block text-[10px] font-bold text-slate-500 uppercase tracking-wider">Phone Number <span className="text-rose-500">*</span></label>
                  <div className="relative">
                    <input
                      type="tel"
                      required
                      value={phone}
                      onChange={(e) => setPhone(e.target.value)}
                      placeholder="digits only, e.g. 08012345678"
                      className="w-full text-xs font-mono border border-slate-200 rounded-xl p-2.5 pl-9 bg-white focus:outline-none focus:ring-1 focus:ring-slate-900 transition"
                      id="input-contributor-phone"
                    />
                    <Phone className="h-4 w-4 text-slate-400 absolute left-3 top-3" />
                  </div>
                </div>
              </div>
            </div>

            {/* Row 2: Question Context Settings */}
            <div className="space-y-4">
              <div className="flex items-center gap-2 border-b border-slate-100 pb-2">
                <div className="p-1.5 bg-slate-100 rounded-lg text-slate-900">
                  <BookOpen className="h-4 w-4" />
                </div>
                <h3 className="text-xs font-black text-slate-900 uppercase tracking-wider font-mono">Question Categorization</h3>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-4 gap-4 text-xs">
                {/* Subject Category */}
                <div className="space-y-1 sm:col-span-1">
                  <label className="block text-[10px] font-bold text-slate-500 uppercase tracking-wider">Subject <span className="text-rose-500">*</span></label>
                  <select
                    value={subject}
                    onChange={(e) => setSubject(e.target.value)}
                    className="w-full text-xs border border-slate-200 rounded-xl p-2.5 bg-white focus:outline-none focus:ring-1 focus:ring-slate-900 transition cursor-pointer"
                    id="select-question-subject"
                  >
                    <option value="">-- Choose Subject --</option>
                    <option value="Mathematics">Mathematics</option>
                    <option value="English Language">English Language</option>
                    <option value="Physics">Physics</option>
                    <option value="Chemistry">Chemistry</option>
                    <option value="Biology">Biology</option>
                    <option value="Government">Government</option>
                    <option value="Economics">Economics</option>
                    <option value="Literature-in-English">Literature-in-English</option>
                    <option value="Civic Education">Civic Education</option>
                    <option value="General Studies">General Studies</option>
                  </select>
                </div>

                {/* Category / Topic */}
                <div className="space-y-1 sm:col-span-1">
                  <label className="block text-[10px] font-bold text-slate-500 uppercase tracking-wider">Category / Topic <span className="text-rose-500">*</span></label>
                  <input
                    type="text"
                    required
                    value={category}
                    onChange={(e) => setCategory(e.target.value)}
                    placeholder="e.g. Calculus, Mechanics, Grammar"
                    className="w-full text-xs border border-slate-200 rounded-xl p-2.5 bg-white focus:outline-none focus:ring-1 focus:ring-slate-900 transition"
                    id="input-question-category"
                  />
                </div>

                {/* Difficulty Level */}
                <div className="space-y-1 sm:col-span-1">
                  <label className="block text-[10px] font-bold text-slate-500 uppercase tracking-wider">Difficulty Level <span className="text-rose-500">*</span></label>
                  <select
                    value={difficulty}
                    onChange={(e) => setDifficulty(e.target.value)}
                    className="w-full text-xs border border-slate-200 rounded-xl p-2.5 bg-white focus:outline-none focus:ring-1 focus:ring-slate-900 transition cursor-pointer font-semibold text-slate-800"
                    id="select-question-difficulty"
                  >
                    <option value="Easy" className="text-emerald-600 font-bold">🟢 Easy</option>
                    <option value="Medium" className="text-amber-600 font-bold">🟡 Medium</option>
                    <option value="Hard" className="text-rose-600 font-bold">🔴 Hard</option>
                  </select>
                </div>

                {/* Examination Type */}
                <div className="space-y-1 sm:col-span-1">
                  <label className="block text-[10px] font-bold text-slate-500 uppercase tracking-wider">Examination Type <span className="text-rose-500">*</span></label>
                  <select
                    value={examinationType}
                    onChange={(e) => setExaminationType(e.target.value)}
                    className="w-full text-xs border border-slate-200 rounded-xl p-2.5 bg-white focus:outline-none focus:ring-1 focus:ring-slate-900 transition cursor-pointer"
                    id="select-question-exam-type"
                  >
                    <option value="UTME">UTME / JAMB</option>
                    <option value="WASSCE">WASSCE / WAEC</option>
                    <option value="NECO">NECO Prep</option>
                    <option value="POST-UTME">POST-UTME</option>
                    <option value="GCE">GCE General</option>
                    <option value="General CBT">General CBT Practice</option>
                  </select>
                </div>
              </div>
            </div>

            {/* Row 3: Question Text */}
            <div className="space-y-2">
              <div className="flex justify-between items-center border-b border-slate-100 pb-2">
                <div className="flex items-center gap-2">
                  <div className="p-1.5 bg-slate-100 rounded-lg text-slate-900">
                    <HelpCircle className="h-4 w-4" />
                  </div>
                  <h3 className="text-xs font-black text-slate-900 uppercase tracking-wider font-mono">The Question Statement</h3>
                </div>
                <div className="text-[10px] font-mono text-slate-400 uppercase tracking-wider">ID Code: <strong className="text-slate-800">{tempQuestionId}</strong></div>
              </div>

              <div className="space-y-1.5 text-xs">
                <label className="block text-[10px] font-bold text-slate-500 uppercase tracking-wider">Question text <span className="text-rose-500">*</span></label>
                <textarea
                  rows={4}
                  required
                  value={questionText}
                  onChange={(e) => setQuestionText(e.target.value)}
                  placeholder="Type or paste your academic question statement here. Use clear and definitive phrasing..."
                  className="w-full text-xs border border-slate-200 rounded-2xl p-4 bg-white focus:outline-none focus:ring-1 focus:ring-slate-900 transition resize-none"
                  id="textarea-question-text"
                />
              </div>
            </div>

            {/* Row 4: Multiple-Choice Options */}
            <div className="space-y-4">
              <div className="flex items-center gap-2 border-b border-slate-100 pb-2">
                <div className="p-1.5 bg-slate-100 rounded-lg text-slate-900">
                  <PlusCircle className="h-4 w-4" />
                </div>
                <h3 className="text-xs font-black text-slate-900 uppercase tracking-wider font-mono">Multiple-Choice Options</h3>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
                
                {/* Option A */}
                <div className="space-y-1">
                  <label className="block text-[10px] font-bold text-slate-500 uppercase tracking-wider flex justify-between">
                    <span>Option A <span className="text-rose-500">*</span></span>
                    <span className="font-mono text-[9px] text-slate-400">Primary Option</span>
                  </label>
                  <input
                    type="text"
                    required
                    value={optionA}
                    onChange={(e) => setOptionA(e.target.value)}
                    placeholder="Type Option A"
                    className="w-full text-xs border border-slate-200 rounded-xl p-2.5 bg-white focus:outline-none focus:ring-1 focus:ring-slate-900 transition"
                    id="input-option-A"
                  />
                </div>

                {/* Option B */}
                <div className="space-y-1">
                  <label className="block text-[10px] font-bold text-slate-500 uppercase tracking-wider flex justify-between">
                    <span>Option B <span className="text-rose-500">*</span></span>
                    <span className="font-mono text-[9px] text-slate-400">Primary Option</span>
                  </label>
                  <input
                    type="text"
                    required
                    value={optionB}
                    onChange={(e) => setOptionB(e.target.value)}
                    placeholder="Type Option B"
                    className="w-full text-xs border border-slate-200 rounded-xl p-2.5 bg-white focus:outline-none focus:ring-1 focus:ring-slate-900 transition"
                    id="input-option-B"
                  />
                </div>

                {/* Option C */}
                <div className="space-y-1">
                  <label className="block text-[10px] font-bold text-slate-500 uppercase tracking-wider flex justify-between">
                    <span>Option C <span className="text-rose-500">*</span></span>
                    <span className="font-mono text-[9px] text-slate-400">Primary Option</span>
                  </label>
                  <input
                    type="text"
                    required
                    value={optionC}
                    onChange={(e) => setOptionC(e.target.value)}
                    placeholder="Type Option C"
                    className="w-full text-xs border border-slate-200 rounded-xl p-2.5 bg-white focus:outline-none focus:ring-1 focus:ring-slate-900 transition"
                    id="input-option-C"
                  />
                </div>

                {/* Option D */}
                <div className="space-y-1">
                  <label className="block text-[10px] font-bold text-slate-500 uppercase tracking-wider flex justify-between">
                    <span>Option D <span className="text-rose-500">*</span></span>
                    <span className="font-mono text-[9px] text-slate-400">Primary Option</span>
                  </label>
                  <input
                    type="text"
                    required
                    value={optionD}
                    onChange={(e) => setOptionD(e.target.value)}
                    placeholder="Type Option D"
                    className="w-full text-xs border border-slate-200 rounded-xl p-2.5 bg-white focus:outline-none focus:ring-1 focus:ring-slate-900 transition"
                    id="input-option-D"
                  />
                </div>

                {/* Option E (optional) */}
                <div className="space-y-1 md:col-span-2">
                  <label className="block text-[10px] font-bold text-slate-500 uppercase tracking-wider flex justify-between">
                    <span>Option E <span className="text-slate-400 font-normal">(Optional Extra)</span></span>
                    <span className="font-mono text-[9px] text-slate-400">e.g. None of the above</span>
                  </label>
                  <input
                    type="text"
                    value={optionE}
                    onChange={(e) => setOptionE(e.target.value)}
                    placeholder="Type Option E (Leave empty if not required for examination type)"
                    className="w-full text-xs border border-slate-200 rounded-xl p-2.5 bg-white focus:outline-none focus:ring-1 focus:ring-slate-900 transition"
                    id="input-option-E"
                  />
                </div>

              </div>
            </div>

            {/* Row 5: Correct Answer selection */}
            <div className="space-y-4">
              <div className="flex items-center gap-2 border-b border-slate-100 pb-2">
                <div className="p-1.5 bg-slate-100 rounded-lg text-slate-900">
                  <CheckCircle className="h-4 w-4" />
                </div>
                <h3 className="text-xs font-black text-slate-900 uppercase tracking-wider font-mono">Verify Correct Key</h3>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 text-xs">
                {/* Correct Option Dropdown */}
                <div className="space-y-1 sm:col-span-1">
                  <label className="block text-[10px] font-bold text-slate-500 uppercase tracking-wider">Correct Option <span className="text-rose-500">*</span></label>
                  <select
                    value={correctAnswer}
                    onChange={(e) => setCorrectAnswer(e.target.value)}
                    className="w-full text-sm font-bold border border-slate-200 rounded-xl p-2.5 bg-white focus:outline-none focus:ring-1 focus:ring-slate-900 transition cursor-pointer text-indigo-700"
                    id="select-correct-key"
                  >
                    <option value="A">Option A</option>
                    <option value="B">Option B</option>
                    <option value="C">Option C</option>
                    <option value="D">Option D</option>
                    {optionE && <option value="E">Option E (Extra)</option>}
                  </select>
                </div>

                <div className="sm:col-span-2 flex items-center bg-slate-50 p-4 rounded-xl border border-slate-200/50 text-slate-500 gap-2.5">
                  <Info className="h-4 w-4 text-slate-400 flex-shrink-0" />
                  <p className="text-[10px] leading-relaxed">
                    Ensure the designated option is mathematically or grammatically correct. Under Option E, if left empty, the selector locks out "Option E" key choices dynamically.
                  </p>
                </div>
              </div>
            </div>

            {/* Row 6: Custom Rich Text Editor for Explanation */}
            <div className="space-y-3">
              <div className="flex justify-between items-center border-b border-slate-100 pb-2">
                <div className="flex items-center gap-2">
                  <div className="p-1.5 bg-slate-100 rounded-lg text-slate-900">
                    <FileText className="h-4 w-4" />
                  </div>
                  <h3 className="text-xs font-black text-slate-900 uppercase tracking-wider font-mono">Detailed Solution Explanation</h3>
                </div>
                
                {/* Toggle Editor vs Live Preview */}
                <div className="flex bg-slate-100 p-0.5 rounded-lg border border-slate-200 text-[10px]">
                  <button
                    type="button"
                    onClick={() => setPreviewExplanation(false)}
                    className={`px-3 py-1 font-bold rounded-md transition cursor-pointer ${!previewExplanation ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-500 hover:text-slate-950'}`}
                  >
                    Write Explanation
                  </button>
                  <button
                    type="button"
                    onClick={() => setPreviewExplanation(true)}
                    className={`px-3 py-1 font-bold rounded-md transition cursor-pointer flex items-center gap-1 ${previewExplanation ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-500 hover:text-slate-950'}`}
                  >
                    <Eye className="h-3 w-3" />
                    <span>Live Preview</span>
                  </button>
                </div>
              </div>

              {previewExplanation ? (
                /* Live Preview Window */
                <div className="border border-slate-250 bg-slate-50/50 p-5 rounded-2xl min-h-[160px] text-xs">
                  <h5 className="text-[10px] text-indigo-600 font-bold uppercase tracking-wider font-mono mb-2">Formatted Explanation Preview</h5>
                  {renderMarkdownExplanation(explanation)}
                </div>
              ) : (
                /* Textarea Editor and custom Toolbar */
                <div className="space-y-2">
                  {/* Editor Toolbar */}
                  <div className="flex items-center gap-1 bg-slate-50 px-2 py-1.5 border border-slate-200 rounded-xl text-slate-600">
                    <button
                      type="button"
                      title="Bold text"
                      onClick={() => insertMarkdownText('**', '**')}
                      className="p-1.5 hover:bg-white hover:text-slate-950 rounded-lg border border-transparent hover:border-slate-200 transition cursor-pointer"
                    >
                      <Bold className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      title="Italic text"
                      onClick={() => insertMarkdownText('*', '*')}
                      className="p-1.5 hover:bg-white hover:text-slate-950 rounded-lg border border-transparent hover:border-slate-200 transition cursor-pointer"
                    >
                      <Italic className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      title="Insert code snippet"
                      onClick={() => insertMarkdownText('`', '`')}
                      className="p-1.5 hover:bg-white hover:text-slate-950 rounded-lg border border-transparent hover:border-slate-200 transition cursor-pointer"
                    >
                      <Code className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      title="Insert reference hyperlink"
                      onClick={() => insertMarkdownText('[Text Description](', ')') }
                      className="p-1.5 hover:bg-white hover:text-slate-950 rounded-lg border border-transparent hover:border-slate-200 transition cursor-pointer"
                    >
                      <LinkIcon className="h-3.5 w-3.5" />
                    </button>
                    
                    <div className="h-4 w-px bg-slate-200 mx-2" />
                    <span className="text-[10px] text-slate-400 font-mono select-none">Rich Markdown Helper Bar Enabled</span>
                  </div>

                  <div className="space-y-1 text-xs">
                    <label className="block text-[10px] font-bold text-slate-500 uppercase tracking-wider">Answer Explanation <span className="text-rose-500">*</span></label>
                    <textarea
                      id="explanation-textarea"
                      rows={5}
                      required
                      value={explanation}
                      onChange={(e) => setExplanation(e.target.value)}
                      placeholder="Detail how to systematically solve this question. Include theorems, processes, and why option is the correct key..."
                      className="w-full text-xs border border-slate-200 rounded-2xl p-4 bg-white focus:outline-none focus:ring-1 focus:ring-slate-900 transition resize-none font-sans"
                    />
                  </div>
                </div>
              )}
            </div>

            {/* Row 7: Dynamic Multiple Tags */}
            <div className="space-y-3">
              <div className="flex items-center gap-2 border-b border-slate-100 pb-2">
                <div className="p-1.5 bg-slate-100 rounded-lg text-slate-900">
                  <TagsIcon className="h-4 w-4" />
                </div>
                <h3 className="text-xs font-black text-slate-900 uppercase tracking-wider font-mono">Dynamic Search Tags</h3>
              </div>

              <div className="space-y-2 text-xs">
                <label className="block text-[10px] font-bold text-slate-500 uppercase tracking-wider">Add Tags</label>
                
                {/* Tags form */}
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={tagInput}
                    onChange={(e) => setTagInput(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        handleAddTag();
                      }
                    }}
                    placeholder="Type tag (e.g. QUADRATIC, JAMB-2026, FORMULA) and press Enter"
                    className="flex-1 text-xs font-mono border border-slate-200 rounded-xl p-2.5 bg-white focus:outline-none focus:ring-1 focus:ring-slate-900 transition"
                    id="input-tag"
                  />
                  <button
                    type="button"
                    onClick={() => handleAddTag()}
                    className="px-4 py-2.5 bg-slate-900 hover:bg-slate-800 text-white font-bold rounded-xl text-xs cursor-pointer transition"
                  >
                    Add Tag
                  </button>
                </div>

                {/* Display active tags */}
                <div className="flex flex-wrap gap-2 pt-1.5" id="active-tags-list">
                  {tags.length === 0 ? (
                    <span className="text-[10px] text-slate-400 font-medium italic">No tags added yet. Type above and add.</span>
                  ) : (
                    tags.map((tg, index) => (
                      <span 
                        key={index} 
                        className="inline-flex items-center gap-1.5 px-3 py-1 bg-slate-100 hover:bg-rose-50 hover:text-rose-800 text-slate-700 rounded-full font-mono text-[10px] font-bold border border-slate-200/50 transition cursor-pointer"
                        title="Click to remove tag"
                        onClick={() => handleRemoveTag(index)}
                      >
                        <span>#{tg}</span>
                        <span className="text-[10px] opacity-60 hover:opacity-100">&times;</span>
                      </span>
                    ))
                  )}
                </div>
              </div>
            </div>

            {/* Row 8: Attachments & Uploads */}
            <div className="space-y-4">
              <div className="flex items-center gap-2 border-b border-slate-100 pb-2">
                <div className="p-1.5 bg-slate-100 rounded-lg text-slate-900">
                  <UploadCloud className="h-4 w-4" />
                </div>
                <h3 className="text-xs font-black text-slate-900 uppercase tracking-wider font-mono">Reference Attachments (Optional)</h3>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-6 text-xs">
                
                {/* Image upload area */}
                <div className="space-y-2">
                  <label className="block text-[10px] font-bold text-slate-500 uppercase tracking-wider">Reference Image Preview</label>
                  
                  <div 
                    onDragOver={(e) => { e.preventDefault(); setDragOverImage(true); }}
                    onDragLeave={() => setDragOverImage(false)}
                    onDrop={(e) => {
                      e.preventDefault();
                      setDragOverImage(false);
                      const file = e.dataTransfer.files?.[0];
                      if (file) handleImageChange(file);
                    }}
                    className={`border-2 border-dashed rounded-2xl p-6 text-center transition-all flex flex-col justify-center items-center min-h-[140px] ${
                      dragOverImage ? 'border-slate-900 bg-slate-50' : 'border-slate-200 hover:border-slate-300'
                    }`}
                  >
                    {imagePreviewUrl ? (
                      <div className="space-y-3 w-full text-center relative" id="image-preview-container">
                        <img 
                          src={imagePreviewUrl} 
                          alt="Question Reference Preview" 
                          className="max-h-24 mx-auto rounded-lg border border-slate-200 object-contain shadow-xs" 
                        />
                        <div className="text-[10px] text-slate-500 font-mono truncate max-w-xs mx-auto">{imageFile?.name || 'Base64 image asset ready'}</div>
                        <button
                          type="button"
                          onClick={() => {
                            setImageFile(null);
                            setImagePreviewUrl('');
                          }}
                          className="px-2 py-1 bg-rose-100 hover:bg-rose-200 text-rose-700 text-[10px] font-bold rounded-lg cursor-pointer transition inline-flex items-center gap-1 mx-auto"
                        >
                          <Trash2 className="h-3 w-3" />
                          <span>Remove Image</span>
                        </button>
                      </div>
                    ) : (
                      <div className="space-y-2">
                        <ImageIcon className="h-8 w-8 text-slate-400 mx-auto" />
                        <div className="text-slate-600">
                          <label className="relative cursor-pointer rounded-md font-bold text-slate-900 hover:text-slate-800">
                            <span>Upload a reference image</span>
                            <input 
                              type="file" 
                              accept="image/*" 
                              className="sr-only" 
                              onChange={(e) => {
                                const file = e.target.files?.[0];
                                if (file) handleImageChange(file);
                              }} 
                            />
                          </label>
                          <p className="text-[10px] text-slate-400 font-medium">or drag-and-drop here</p>
                        </div>
                        <p className="text-[9px] text-slate-400 font-mono">PNG, JPG, GIF up to 3MB</p>
                      </div>
                    )}
                  </div>
                </div>

                {/* PDF upload area */}
                <div className="space-y-2">
                  <label className="block text-[10px] font-bold text-slate-500 uppercase tracking-wider">Accessory Reference PDF</label>
                  
                  <div 
                    onDragOver={(e) => { e.preventDefault(); setDragOverPdf(true); }}
                    onDragLeave={() => setDragOverPdf(false)}
                    onDrop={(e) => {
                      e.preventDefault();
                      setDragOverPdf(false);
                      const file = e.dataTransfer.files?.[0];
                      if (file) handlePdfChange(file);
                    }}
                    className={`border-2 border-dashed rounded-2xl p-6 text-center transition-all flex flex-col justify-center items-center min-h-[140px] ${
                      dragOverPdf ? 'border-slate-900 bg-slate-50' : 'border-slate-200 hover:border-slate-300'
                    }`}
                  >
                    {pdfFile ? (
                      <div className="space-y-3 w-full text-center relative" id="pdf-preview-container">
                        <FileText className="h-10 w-10 text-rose-500 mx-auto animate-pulse" />
                        <div>
                          <p className="font-extrabold text-slate-900 font-mono truncate max-w-xs mx-auto text-[11px]">{pdfFile.name}</p>
                          <p className="text-[9px] text-slate-400 font-mono">Size: {(pdfFile.size / (1024 * 1024)).toFixed(2)} MB</p>
                        </div>
                        <button
                          type="button"
                          onClick={() => setPdfFile(null)}
                          className="px-2 py-1 bg-rose-100 hover:bg-rose-200 text-rose-700 text-[10px] font-bold rounded-lg cursor-pointer transition inline-flex items-center gap-1 mx-auto"
                        >
                          <Trash2 className="h-3 w-3" />
                          <span>Remove PDF</span>
                        </button>
                      </div>
                    ) : (
                      <div className="space-y-2">
                        <FileText className="h-8 w-8 text-slate-400 mx-auto" />
                        <div className="text-slate-600">
                          <label className="relative cursor-pointer rounded-md font-bold text-slate-900 hover:text-slate-800">
                            <span>Upload a support PDF document</span>
                            <input 
                              type="file" 
                              accept="application/pdf" 
                              className="sr-only" 
                              onChange={(e) => {
                                const file = e.target.files?.[0];
                                if (file) handlePdfChange(file);
                              }} 
                            />
                          </label>
                          <p className="text-[10px] text-slate-400 font-medium">or drag-and-drop here</p>
                        </div>
                        <p className="text-[9px] text-slate-400 font-mono">PDF documents up to 5MB</p>
                      </div>
                    )}
                  </div>
                </div>

              </div>
            </div>

          </div>

          {/* Action Footer Button Panel */}
          <div className="bg-slate-50 px-6 py-5 border-t border-slate-200 flex flex-col sm:flex-row justify-between items-center gap-4" id="submission-footer-panel">
            
            {/* Reset Form Button */}
            <button
              type="button"
              onClick={handleResetForm}
              className="w-full sm:w-auto px-5 py-2.5 border border-slate-200 hover:border-slate-350 bg-white hover:bg-slate-100 text-slate-600 hover:text-slate-900 font-extrabold rounded-xl text-xs cursor-pointer transition-all flex items-center justify-center gap-1.5"
              id="btn-submission-reset"
            >
              <RotateCcw className="h-4 w-4" />
              <span>Reset Fields</span>
            </button>

            {/* Save and Submit Action Stack */}
            <div className="flex flex-col sm:flex-row gap-3 w-full sm:w-auto">
              
              {/* Save Draft */}
              <button
                type="button"
                onClick={() => executeSubmission(true)}
                className="w-full sm:w-auto px-6 py-2.5 bg-slate-200 hover:bg-slate-300 text-slate-800 font-extrabold rounded-xl text-xs cursor-pointer transition-all text-center flex items-center justify-center gap-1.5"
                id="btn-submission-draft"
              >
                <span>📁 Save Draft</span>
              </button>

              {/* Submit Question */}
              <button
                type="button"
                onClick={() => executeSubmission(false)}
                className="w-full sm:w-auto px-6 py-2.5 bg-indigo-600 hover:bg-indigo-700 text-white font-extrabold rounded-xl text-xs cursor-pointer shadow-sm hover:shadow transition-all text-center flex items-center justify-center gap-1.5"
                id="btn-submission-submit"
              >
                <Check className="h-4 w-4" />
                <span>Submit Question</span>
              </button>

            </div>

          </div>

        </div>

      </div>
    </div>
  );
}

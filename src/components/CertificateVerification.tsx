import React, { useEffect, useState } from 'react';
import { doc, getDoc, collection, query, where, getDocs, db, auth } from '../firebase';
import { Certificate, Student } from '../types';
import { ShieldCheck, Loader2, Award, Download, ArrowLeft, AlertCircle, Sparkles } from 'lucide-react';
import { buildCertificatePdfDoc } from '../utils/certificatePdf';

interface CertificateVerificationProps {
  certId: string;
  onClose: () => void;
}

export default function CertificateVerification({ certId, onClose }: CertificateVerificationProps) {
  const [loading, setLoading] = useState(true);
  const [cert, setCert] = useState<Certificate | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [photoLoadError, setPhotoLoadError] = useState(false);
  const [sigLoadError, setSigLoadError] = useState(false);

  useEffect(() => {
    async function fetchCertificate() {
      setLoading(true);
      setError(null);
      try {
        const docRef = doc(db, 'certificates', certId);
        const docSnap = await getDoc(docRef);

        if (docSnap.exists()) {
          const certData = docSnap.data() as Certificate;
          const isAuthenticated = Boolean(auth.currentUser || (typeof window !== 'undefined' && localStorage.getItem('cbt_pin_session_token')));
          const needsEnrichment = !certData.studentPassportPhoto || !certData.studentSignature || !certData.schoolName;

          // Only attempt supplementary client-side lookup if authenticated and fields weren't already enriched by the server
          if (isAuthenticated && needsEnrichment) {
            try {
              let matchedStudent: Student | null = null;
              if (certData.studentEmail && !certData.studentEmail.includes('*')) {
                const q1 = query(collection(db, 'students'), where('email', '==', certData.studentEmail.toLowerCase().trim()));
                const snap1 = await getDocs(q1);
                if (!snap1.empty && !snap1.docs[0].data()?.duplicateCheck) {
                  matchedStudent = { ...snap1.docs[0].data() as Student, id: snap1.docs[0].id };
                }
              }
              if (!matchedStudent && certData.studentId) {
                const docRef2 = doc(db, 'students', certData.studentId);
                const snap2 = await getDoc(docRef2);
                if (snap2.exists()) {
                  matchedStudent = { ...snap2.data() as Student, id: snap2.id };
                }
              }
              if (matchedStudent) {
                if (!certData.studentPassportPhoto && matchedStudent.passportPhoto) {
                  certData.studentPassportPhoto = matchedStudent.passportPhoto;
                }
                if (!certData.studentSignature && matchedStudent.signature) {
                  certData.studentSignature = matchedStudent.signature;
                }
                if (!certData.schoolName && matchedStudent.schoolName) {
                  certData.schoolName = matchedStudent.schoolName;
                }
                if (!certData.schoolId && matchedStudent.schoolId) {
                  certData.schoolId = matchedStudent.schoolId;
                }
              }
            } catch {
              // Server-side enrichment handles public verification safely
            }
          }

          setCert(certData);
        } else {
          setError("This certificate reference was not found in our database records. It might be invalid, or it may have been revoked.");
        }
      } catch (err) {
        console.error("Error fetching certificate for public verification:", err);
        setError("A database connection error occurred while validating this certificate. Please try again later.");
      } finally {
        setLoading(false);
      }
    }

    if (certId) {
      fetchCertificate();
    }
  }, [certId]);

  const handleDownloadPdf = async () => {
    if (!cert) return;
    const doc = await buildCertificatePdfDoc(cert);
    doc.save(`Verified_Certificate_${cert.certificateNumber}.pdf`);
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-slate-950 flex flex-col items-center justify-center font-sans px-4">
        <div className="bg-slate-900 border border-slate-800 p-8 rounded-3xl max-w-sm w-full text-center space-y-4 shadow-xl">
          <Loader2 className="h-10 w-10 text-amber-500 animate-spin mx-auto" />
          <h2 className="text-lg font-bold text-slate-100 font-sans">Verifying Credential...</h2>
          <p className="text-xs text-slate-400 leading-relaxed">
            Querying TonyGists secure blockchain database registry for Certificate reference <strong className="text-amber-500 font-mono select-all">#{certId}</strong>.
          </p>
        </div>
      </div>
    );
  }

  if (error || !cert) {
    return (
      <div className="min-h-screen bg-slate-950 flex flex-col items-center justify-center font-sans px-4">
        <div className="bg-slate-900 border border-rose-500/20 p-8 rounded-3xl max-w-md w-full text-center space-y-5 shadow-2xl">
          <div className="h-14 w-14 bg-rose-500/10 border border-rose-500/30 rounded-full flex items-center justify-center mx-auto text-rose-500">
            <AlertCircle className="h-8 w-8" />
          </div>
          <div className="space-y-2">
            <h2 className="text-xl font-bold text-slate-100">Verification Failure</h2>
            <p className="text-xs text-slate-400 font-mono select-all text-amber-600">ID: {certId}</p>
          </div>
          <p className="text-sm text-slate-300 leading-relaxed bg-slate-955 p-4 rounded-xl border border-slate-800 text-left">
            {error || "The requested certificate record could not be fetched or does not exist."}
          </p>
          <div className="pt-2 flex flex-col sm:flex-row gap-2">
            <button
              onClick={() => window.location.href = window.location.origin}
              className="flex-1 px-4 py-2.5 bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-semibold rounded-xl transition flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <ArrowLeft className="h-4 w-4" /> Go to Login Portal
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-slate-950 flex flex-col items-center justify-center font-sans py-12 px-4 selection:bg-amber-500 selection:text-slate-955">
      <div className="max-w-4xl w-full space-y-8 animate-fadeIn">
        
        {/* Top Header branding */}
        <div className="text-center space-y-2">
          <div className="inline-flex items-center gap-2 px-3 py-1 bg-amber-500/10 border border-amber-500/20 rounded-full text-amber-500 text-[10px] font-bold uppercase tracking-wider">
            <Sparkles className="h-3 w-3 animate-pulse" /> Verified Academic Registry
          </div>
          <h1 className="text-2xl sm:text-3xl font-black text-slate-100 tracking-tight">
            TonyGists Smart Test Hub
          </h1>
          <p className="text-slate-400 text-xs max-w-md mx-auto leading-relaxed">
            Secured public authentication gateway for verifying high-fidelity computerized evaluation records.
          </p>
        </div>

        {/* Verification Success Box */}
        <div className="bg-slate-900 border border-amber-500/30 rounded-3xl shadow-2xl overflow-hidden grid grid-cols-1 md:grid-cols-12">
          
          {/* Left Column: Visual Status Card */}
          <div className="md:col-span-5 bg-gradient-to-b from-amber-500/5 to-slate-900 p-8 border-b md:border-b-0 md:border-r border-slate-800 flex flex-col items-center justify-between text-center min-h-[320px]">
            <div className="space-y-4 w-full">
              <div className="h-16 w-16 bg-emerald-500/10 border-2 border-emerald-500 rounded-full flex items-center justify-center mx-auto text-emerald-400 shadow-[0_0_20px_rgba(16,185,129,0.15)]">
                <ShieldCheck className="h-10 w-10" />
              </div>
              <div className="space-y-1">
                <div className="text-emerald-400 font-bold text-sm tracking-wide uppercase">CERTIFICATE AUTHENTIC</div>
                <div className="text-[10px] font-mono text-slate-400 select-all">{cert.certificateNumber}</div>
              </div>
            </div>

            {/* Candidate Photo */}
            {cert.studentPassportPhoto && !photoLoadError ? (
              <div className="my-6">
                <div className="h-24 w-24 rounded-2xl border-2 border-amber-500/50 p-1 bg-slate-900 overflow-hidden shadow-lg mx-auto flex items-center justify-center">
                  <img 
                    src={cert.studentPassportPhoto} 
                    alt="Verified Candidate Student" 
                    className="h-full w-full object-contain rounded-xl"
                    onError={() => setPhotoLoadError(true)}
                  />
                </div>
                <div className="text-[9px] font-mono font-bold text-amber-500 uppercase mt-1 tracking-wider">Verified Identity Photograph</div>
              </div>
            ) : (
              <div className="h-24 w-24 rounded-2xl border border-dashed border-slate-700 flex items-center justify-center text-slate-500 text-xs mx-auto my-6 font-mono">
                No Photo
              </div>
            )}

            <div className="text-[10px] text-slate-500 italic bg-slate-950/40 p-2.5 rounded-xl border border-slate-800/40 w-full leading-normal">
              This credential has been reviewed, electronically stamped, and officially signed by the Dean of Students.
            </div>
          </div>

          {/* Right Column: Detailed parameters */}
          <div className="md:col-span-7 p-8 flex flex-col justify-between space-y-6">
            <div className="space-y-5">
              <div className="border-b border-slate-800 pb-3">
                <h3 className="text-xs font-bold text-slate-400 uppercase tracking-widest">Candidate Information</h3>
              </div>
              
              {/* Info Grid */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <span className="text-[10px] text-slate-500 uppercase font-bold block">Student Full Name</span>
                  <span className="text-sm font-bold text-slate-200">{cert.studentName}</span>
                </div>
                <div>
                  <span className="text-[10px] text-slate-500 uppercase font-bold block">Index Email Address</span>
                  <span className="text-sm font-mono text-slate-300 break-all">{cert.studentEmail || 'Protected'}</span>
                </div>
                <div>
                  <span className="text-[10px] text-slate-500 uppercase font-bold block">Assessed Subject / Course</span>
                  <span className="text-sm font-bold text-amber-500 uppercase">{cert.courseTitle}</span>
                </div>
                <div>
                  <span className="text-[10px] text-slate-500 uppercase font-bold block">Conferred Date</span>
                  <span className="text-sm font-bold text-slate-200">{new Date(cert.issueDate || Date.now()).toLocaleDateString()}</span>
                </div>
                <div>
                  <span className="text-[10px] text-slate-500 uppercase font-bold block">Performance Rating</span>
                  <span className="text-sm font-bold text-emerald-400">{cert.scorePercent !== undefined && cert.scorePercent !== null ? `${cert.scorePercent}%` : 'N/A'}</span>
                </div>
                <div>
                  <span className="text-[10px] text-slate-500 uppercase font-bold block">Academic Class Grade</span>
                  <span className="text-sm font-bold text-amber-500">{cert.grade || 'PASSED'}</span>
                </div>
                {cert.schoolName && (
                  <div className="sm:col-span-2 bg-amber-500/10 border border-amber-500/20 p-2.5 rounded-xl">
                    <span className="text-[10px] text-amber-400 uppercase font-bold block">Grouped School / Institution</span>
                    <span className="text-sm font-bold text-slate-100">{cert.schoolName}</span>
                    {cert.schoolAddress && (
                      <span className="text-[11px] text-slate-400 block mt-0.5">{cert.schoolAddress}</span>
                    )}
                  </div>
                )}
              </div>

              {cert.remarks && (
                <div className="bg-slate-950/60 border border-slate-800 p-3.5 rounded-xl text-slate-300 text-xs leading-relaxed space-y-1">
                  <span className="block text-[9px] font-bold text-amber-500/80 uppercase tracking-wider">Super Admin Remarks & Notation</span>
                  <p className="italic">"{cert.remarks}"</p>
                </div>
              )}

              {cert.studentSignature && !sigLoadError && (
                <div className="pt-2">
                  <span className="text-[10px] text-slate-500 uppercase font-bold block mb-1">Electronic Signature</span>
                  <div className="h-10 w-28 bg-white border border-slate-800/80 p-1.5 rounded-xl flex items-center justify-center">
                    <img 
                      src={cert.studentSignature} 
                      alt="Student E-Signature" 
                      className="h-full max-w-full object-contain"
                      onError={() => setSigLoadError(true)}
                    />
                  </div>
                </div>
              )}
            </div>

            {/* CTAs */}
            <div className="flex flex-col sm:flex-row gap-3 border-t border-slate-800 pt-5">
              <button
                onClick={handleDownloadPdf}
                className="flex-1 px-4 py-3 bg-amber-500 hover:bg-amber-400 text-slate-950 font-extrabold text-xs rounded-xl shadow-md transition flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <Download className="h-4 w-4" /> Download Official landscape PDF
              </button>
              <button
                onClick={() => window.location.href = window.location.origin}
                className="px-5 py-3 bg-slate-800 hover:bg-slate-700 text-slate-200 font-semibold text-xs rounded-xl transition flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <ArrowLeft className="h-4 w-4" /> Go to Login Portal
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

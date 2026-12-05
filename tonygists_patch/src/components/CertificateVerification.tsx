import React, { useEffect, useState } from 'react';
import { doc, getDoc, collection, query, where, getDocs, db, auth } from '../firebase';
import { Certificate, Student } from '../types';
import { ShieldCheck, Loader2, Award, Download, ArrowLeft, AlertCircle, Sparkles } from 'lucide-react';
import { jsPDF } from 'jspdf';
// @ts-ignore
import logoUrl from '../assets/images/tonygists_logo_1781254317413.jpg';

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
      reader.onerror = () => reject(new Error('Failed to read image blob'));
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

interface CertificateVerificationProps {
  certId: string;
  onClose: () => void;
}

export default function CertificateVerification({ certId, onClose }: CertificateVerificationProps) {
  const [loading, setLoading] = useState(true);
  const [cert, setCert] = useState<Certificate | null>(null);
  const [error, setError] = useState<string | null>(null);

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

    const [loadedPassport, loadedSignature] = await Promise.all([
      loadImageAsDataUrl(cert.studentPassportPhoto),
      loadImageAsDataUrl(cert.studentSignature)
    ]);

    const doc = new jsPDF({
      orientation: 'l',
      unit: 'mm',
      format: 'a4'
    });

    // Outermost golden/bronze double border
    doc.setDrawColor(146, 64, 14); // #92400e (amber-800)
    doc.setLineWidth(1.5);
    doc.rect(10, 10, 277, 190);

    doc.setDrawColor(217, 119, 6); // #d97706 (amber-600)
    doc.setLineWidth(0.5);
    doc.rect(13, 13, 271, 184);

    // Warm cream/parchment background fill
    doc.setFillColor(255, 254, 252);
    doc.rect(14, 14, 269, 182, 'F');

    // Vintage Corner L-Accents
    doc.setDrawColor(146, 64, 14);
    doc.setLineWidth(1);
    // Top-left
    doc.line(16, 16, 24, 16);
    doc.line(16, 16, 16, 24);
    // Top-right
    doc.line(281, 16, 273, 16);
    doc.line(281, 16, 281, 24);
    // Bottom-left
    doc.line(16, 194, 24, 194);
    doc.line(16, 194, 16, 186);
    // Bottom-right
    doc.line(281, 194, 273, 194);
    doc.line(281, 194, 281, 186);

    // Academy logo placement
    if (logoUrl) {
      try {
        doc.addImage(logoUrl, 'JPEG', 143.5, 18, 10, 10);
      } catch (err) {
        console.error("Failed to add logo image to certificate PDF:", err);
      }
    }

    // 1. Academy / School Title
    const institutionTitle = cert.schoolName ? cert.schoolName.toUpperCase() : 'TONYGISTS SMART TEST HUB';
    doc.setFont('Helvetica', 'bold');
    doc.setFontSize(10);
    doc.setTextColor(146, 64, 14); // amber-800
    doc.text(institutionTitle, 148.5, 33, { align: 'center' });
    if (cert.schoolAddress) {
      doc.setFont('Helvetica', 'normal');
      doc.setFontSize(7);
      doc.setTextColor(100, 116, 139);
      doc.text(cert.schoolAddress, 148.5, 38, { align: 'center' });
    }

    // 2. Certificate Title
    doc.setFont('Helvetica', 'bold');
    doc.setFontSize(26);
    doc.setTextColor(120, 53, 4); // #78350f (amber-900)
    doc.text('Certificate of Achievement', 148.5, 46, { align: 'center' });

    // 3. Conferred Subtitle
    doc.setFont('Helvetica', 'bold');
    doc.setFontSize(8);
    doc.setTextColor(180, 83, 9); // amber-700
    doc.text('THIS OFFICIAL CREDENTIAL IS PROUDLY CONFERRED UPON', 148.5, 56, { align: 'center' });

    // 4. Candidate Name
    doc.setFont('Helvetica', 'bold');
    doc.setFontSize(22);
    doc.setTextColor(15, 23, 42); // slate-900
    doc.text(cert.studentName, 148.5, 73, { align: 'center' });

    // Golden separator line
    doc.setDrawColor(245, 158, 11); // amber-500
    doc.setLineWidth(0.5);
    doc.line(80, 77, 217, 77);

    // 5. Contact Index
    doc.setFont('Helvetica', 'normal');
    doc.setFontSize(9);
    doc.setTextColor(100, 116, 139); // slate-500
    doc.text('Candidate student under index: ' + (cert.studentEmail || 'Protected'), 148.5, 83, { align: 'center' });

    // 6. Subtext block
    doc.setFont('Helvetica', 'normal');
    doc.setFontSize(9.5);
    doc.setTextColor(71, 85, 105); // slate-600
    doc.text('having successfully completed the prescribed course of studies and demonstrated advanced', 148.5, 95, { align: 'center' });
    doc.text('competence in the computer-based academic evaluation of', 148.5, 101, { align: 'center' });

    // 7. Course Subject Title (Bold)
    doc.setFont('Helvetica', 'bold');
    doc.setFontSize(15);
    doc.setTextColor(15, 23, 42);
    doc.text(cert.courseTitle.toUpperCase(), 148.5, 113, { align: 'center' });

    // 8. Performance and Timestamp Box Row
    doc.setFillColor(254, 252, 243); // warm light amber fill
    doc.setDrawColor(254, 243, 199); // border
    doc.setLineWidth(0.5);
    doc.rect(58.5, 121, 180, 20, 'FD');

    // Column 1: Score
    doc.setFont('Helvetica', 'normal'); doc.setFontSize(7); doc.setTextColor(100, 116, 139);
    doc.text('SCORE CONFERRED', 88.5, 126, { align: 'center' });
    doc.setFont('Helvetica', 'bold'); doc.setFontSize(11); doc.setTextColor(16, 185, 129);
    doc.text(cert.scorePercent ? cert.scorePercent + '%' : 'N/A', 88.5, 136, { align: 'center' });

    // Column 2: Grade
    doc.setFont('Helvetica', 'normal'); doc.setFontSize(7); doc.setTextColor(100, 116, 139);
    doc.text('GRADE AWARDED', 148.5, 126, { align: 'center' });
    doc.setFont('Helvetica', 'bold'); doc.setFontSize(11); doc.setTextColor(180, 83, 9);
    doc.text(cert.grade || 'PASSED', 148.5, 136, { align: 'center' });

    // Column 3: Timestamp
    doc.setFont('Helvetica', 'normal'); doc.setFontSize(7); doc.setTextColor(100, 116, 139);
    doc.text('ISSUE TIMESTAMP', 208.5, 126, { align: 'center' });
    doc.setFont('Helvetica', 'bold'); doc.setFontSize(10); doc.setTextColor(15, 23, 42);
    doc.text(new Date(cert.issueDate).toLocaleDateString(), 208.5, 136, { align: 'center' });

    // 9. Student Passport Photo Placement
    if (loadedPassport) {
      try {
        doc.addImage(loadedPassport.dataUrl, loadedPassport.format, 240, 20, 28, 28);
        doc.setDrawColor(180, 83, 9);
        doc.setLineWidth(0.75);
        doc.rect(240, 20, 28, 28);
        
        doc.setFont('Helvetica', 'bold');
        doc.setFontSize(5);
        doc.setTextColor(180, 83, 9);
        doc.text('VERIFIED CANDIDATE', 254, 51, { align: 'center' });
      } catch (photoErr) {
        console.error("Could not add photo to PDF:", photoErr);
      }
    }

    // 9b. QR Code verification on top left of PDF (28x28)
    try {
      const qrUrl = `https://api.qrserver.com/v1/create-qr-code/?size=150x150&data=${encodeURIComponent(`${window.location.origin}/?verifyCert=${cert.id}`)}`;
      doc.addImage(qrUrl, 'JPEG', 22, 20, 28, 28);
      doc.setDrawColor(180, 83, 9);
      doc.setLineWidth(0.75);
      doc.rect(22, 20, 28, 28);

      doc.setFont('Helvetica', 'bold');
      doc.setFontSize(5);
      doc.setTextColor(180, 83, 9);
      doc.text('SCAN TO VERIFY', 36, 51, { align: 'center' });
    } catch (qrErr) {
      console.error("Could not add QR Code to PDF:", qrErr);
    }

    // 10. Bottom Verification Serial (Left)
    doc.setFont('Helvetica', 'bold'); doc.setFontSize(7); doc.setTextColor(148, 163, 184);
    doc.text('VERIFICATION REFERENCE', 22, 172);
    doc.setFont('Courier', 'bold'); doc.setFontSize(9); doc.setTextColor(30, 41, 59);
    doc.text(cert.certificateNumber, 22, 178);

    // 11. Student Handwritten Signature (Middle Left)
    doc.setFont('Helvetica', 'bold'); doc.setFontSize(7); doc.setTextColor(148, 163, 184);
    doc.text('CANDIDATE STUDENT', 110, 172, { align: 'center' });
    if (loadedSignature) {
      try {
        doc.addImage(loadedSignature.dataUrl, loadedSignature.format, 95, 154, 30, 11);
      } catch (sigErr) {
        console.error("Could not add student signature to PDF:", sigErr);
      }
    } else {
      doc.setDrawColor(226, 232, 240);
      doc.setLineWidth(0.5);
      doc.line(95, 165, 125, 165);
    }

    // 12. Gold Badge Seal (Middle Right)
    doc.setFillColor(245, 158, 11); // Amber-500
    doc.setDrawColor(180, 83, 9); // Amber-800
    doc.setLineWidth(0.75);
    doc.circle(175, 168, 10, 'FD');
    doc.setTextColor(255, 255, 255);
    doc.setFont('Helvetica', 'bold');
    doc.setFontSize(5);
    doc.text('OFFICIAL', 175, 167, { align: 'center' });
    doc.text('SEAL', 175, 170, { align: 'center' });

    // 13. Dean Signature (Right)
    doc.setFont('Helvetica', 'bold'); doc.setFontSize(7); doc.setTextColor(148, 163, 184);
    doc.text('DEAN OF STUDENTS', 248, 178, { align: 'center' });
    doc.setFont('Times', 'italic'); doc.setFontSize(11); doc.setTextColor(15, 23, 42);
    doc.text('Tony Gists', 248, 168, { align: 'center' });
    doc.setDrawColor(226, 232, 240);
    doc.setLineWidth(0.5);
    doc.line(228, 171, 268, 171);

    // Save the beautiful landscape PDF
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
            {cert.studentPassportPhoto ? (
              <div className="my-6">
                <div className="h-24 w-24 rounded-2xl border-2 border-amber-500/50 p-1 bg-slate-900 overflow-hidden shadow-lg mx-auto flex items-center justify-center">
                  <img 
                    src={cert.studentPassportPhoto} 
                    alt="Verified Candidate Student" 
                    className="h-full w-full object-cover rounded-xl"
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
                  <span className="text-sm font-bold text-slate-200">{new Date(cert.issueDate).toLocaleDateString()}</span>
                </div>
                <div>
                  <span className="text-[10px] text-slate-500 uppercase font-bold block">Performance Rating</span>
                  <span className="text-sm font-bold text-emerald-400">{cert.scorePercent ? `${cert.scorePercent}%` : 'N/A'}</span>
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

              {cert.studentSignature && (
                <div className="pt-2">
                  <span className="text-[10px] text-slate-500 uppercase font-bold block mb-1">Electronic Signature</span>
                  <div className="h-10 w-28 bg-white/5 border border-slate-800/80 p-1.5 rounded-xl flex items-center justify-center">
                    <img 
                      src={cert.studentSignature} 
                      alt="Student E-Signature" 
                      className="h-full max-w-full object-contain invert"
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

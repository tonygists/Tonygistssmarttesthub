import { jsPDF } from 'jspdf';
import { Certificate } from '../types';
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

export async function buildCertificatePdfDoc(cert: Partial<Certificate> & {
  id: string;
  studentName: string;
  courseTitle: string;
  certificateNumber: string;
  issueDate: string;
}): Promise<jsPDF> {
  const origin =
    typeof window !== 'undefined' && window.location?.origin
      ? window.location.origin
      : 'https://sth.tonygists.name.ng';
  const qrImageUrl = `https://api.qrserver.com/v1/create-qr-code/?size=150x150&data=${encodeURIComponent(`${origin}/?verifyCert=${cert.id}`)}`;

  const [loadedPassport, loadedSignature, loadedLogo, loadedQr] = await Promise.all([
    loadImageAsDataUrl(cert.studentPassportPhoto),
    loadImageAsDataUrl(cert.studentSignature),
    loadImageAsDataUrl(logoUrl),
    loadImageAsDataUrl(qrImageUrl)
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
  doc.line(16, 16, 24, 16);
  doc.line(16, 16, 16, 24);
  doc.line(281, 16, 273, 16);
  doc.line(281, 16, 281, 24);
  doc.line(16, 194, 24, 194);
  doc.line(16, 194, 16, 186);
  doc.line(281, 194, 273, 194);
  doc.line(281, 194, 281, 186);

  // Academy logo placement
  if (loadedLogo) {
    try {
      doc.addImage(loadedLogo.dataUrl, loadedLogo.format, 143.5, 18, 10, 10);
    } catch {}
  } else if (logoUrl) {
    try {
      doc.addImage(logoUrl, 'JPEG', 143.5, 18, 10, 10);
    } catch {}
  }

  // 1. Academy / School Title
  const institutionTitle = cert.schoolName ? cert.schoolName.toUpperCase() : 'TONYGISTS SMART TEST HUB';
  doc.setFont('Helvetica', 'bold');
  doc.setFontSize(10);
  doc.setTextColor(146, 64, 14);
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
  doc.setTextColor(120, 53, 4);
  doc.text('Certificate of Achievement', 148.5, 46, { align: 'center' });

  // 3. Conferred Subtitle
  doc.setFont('Helvetica', 'bold');
  doc.setFontSize(8);
  doc.setTextColor(180, 83, 9);
  doc.text('THIS OFFICIAL CREDENTIAL IS PROUDLY CONFERRED UPON', 148.5, 56, { align: 'center' });

  // 4. Candidate Name
  doc.setFont('Helvetica', 'bold');
  doc.setFontSize(22);
  doc.setTextColor(15, 23, 42);
  doc.text(cert.studentName || 'Candidate', 148.5, 73, { align: 'center' });

  // Golden separator line
  doc.setDrawColor(245, 158, 11);
  doc.setLineWidth(0.5);
  doc.line(80, 77, 217, 77);

  // 5. Contact Index
  doc.setFont('Helvetica', 'normal');
  doc.setFontSize(9);
  doc.setTextColor(100, 116, 139);
  doc.text('Candidate student under index: ' + (cert.studentEmail || 'Protected'), 148.5, 83, { align: 'center' });

  // 6. Subtext block
  doc.setFont('Helvetica', 'normal');
  doc.setFontSize(9.5);
  doc.setTextColor(71, 85, 105);
  doc.text('having successfully completed the prescribed course of studies and demonstrated advanced', 148.5, 95, { align: 'center' });
  doc.text('competence in the computer-based academic evaluation of', 148.5, 101, { align: 'center' });

  // 7. Course Subject Title
  doc.setFont('Helvetica', 'bold');
  doc.setFontSize(15);
  doc.setTextColor(15, 23, 42);
  doc.text((cert.courseTitle || 'CBT Evaluation').toUpperCase(), 148.5, 113, { align: 'center' });

  // 8. Performance and Timestamp Box Row
  doc.setFillColor(254, 252, 243);
  doc.setDrawColor(254, 243, 199);
  doc.setLineWidth(0.5);
  doc.rect(58.5, 121, 180, 20, 'FD');

  doc.setFont('Helvetica', 'normal'); doc.setFontSize(7); doc.setTextColor(100, 116, 139);
  doc.text('SCORE CONFERRED', 88.5, 126, { align: 'center' });
  doc.setFont('Helvetica', 'bold'); doc.setFontSize(11); doc.setTextColor(16, 185, 129);
  doc.text(cert.scorePercent !== undefined && cert.scorePercent !== null ? cert.scorePercent + '%' : 'N/A', 88.5, 136, { align: 'center' });

  doc.setFont('Helvetica', 'normal'); doc.setFontSize(7); doc.setTextColor(100, 116, 139);
  doc.text('GRADE AWARDED', 148.5, 126, { align: 'center' });
  doc.setFont('Helvetica', 'bold'); doc.setFontSize(11); doc.setTextColor(180, 83, 9);
  doc.text(cert.grade || 'PASSED', 148.5, 136, { align: 'center' });

  doc.setFont('Helvetica', 'normal'); doc.setFontSize(7); doc.setTextColor(100, 116, 139);
  doc.text('ISSUE TIMESTAMP', 208.5, 126, { align: 'center' });
  doc.setFont('Helvetica', 'bold'); doc.setFontSize(10); doc.setTextColor(15, 23, 42);
  doc.text(new Date(cert.issueDate || Date.now()).toLocaleDateString(), 208.5, 136, { align: 'center' });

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
    } catch {}
  }

  // 9b. QR Code verification
  if (loadedQr) {
    try {
      doc.addImage(loadedQr.dataUrl, loadedQr.format, 22, 20, 28, 28);
      doc.setDrawColor(180, 83, 9);
      doc.setLineWidth(0.75);
      doc.rect(22, 20, 28, 28);
      doc.setFont('Helvetica', 'bold');
      doc.setFontSize(5);
      doc.setTextColor(180, 83, 9);
      doc.text('SCAN TO VERIFY', 36, 51, { align: 'center' });
    } catch {}
  }

  // 10. Bottom Verification Serial
  doc.setFont('Helvetica', 'bold'); doc.setFontSize(7); doc.setTextColor(148, 163, 184);
  doc.text('VERIFICATION REFERENCE', 22, 172);
  doc.setFont('Courier', 'bold'); doc.setFontSize(9); doc.setTextColor(30, 41, 59);
  doc.text(cert.certificateNumber || cert.id, 22, 178);

  // 11. Student Signature
  doc.setFont('Helvetica', 'bold'); doc.setFontSize(7); doc.setTextColor(148, 163, 184);
  doc.text('CANDIDATE STUDENT', 110, 172, { align: 'center' });
  if (loadedSignature) {
    try {
      doc.addImage(loadedSignature.dataUrl, loadedSignature.format, 95, 154, 30, 11);
    } catch {}
  } else {
    doc.setDrawColor(226, 232, 240);
    doc.setLineWidth(0.5);
    doc.line(95, 165, 125, 165);
  }

  // 12. Gold Badge Seal
  doc.setFillColor(245, 158, 11);
  doc.setDrawColor(180, 83, 9);
  doc.setLineWidth(0.75);
  doc.circle(175, 168, 10, 'FD');
  doc.setTextColor(255, 255, 255);
  doc.setFont('Helvetica', 'bold');
  doc.setFontSize(5);
  doc.text('OFFICIAL', 175, 167, { align: 'center' });
  doc.text('SEAL', 175, 170, { align: 'center' });

  // 13. Dean Signature
  doc.setFont('Helvetica', 'bold'); doc.setFontSize(7); doc.setTextColor(148, 163, 184);
  doc.text('DEAN OF STUDENTS', 248, 178, { align: 'center' });
  doc.setFont('Times', 'italic'); doc.setFontSize(11); doc.setTextColor(15, 23, 42);
  doc.text('Tony Gists', 248, 168, { align: 'center' });
  doc.setDrawColor(226, 232, 240);
  doc.setLineWidth(0.5);
  doc.line(228, 171, 268, 171);

  return doc;
}

export async function generateCertificatePdfBase64(cert: Partial<Certificate> & {
  id: string;
  studentName: string;
  courseTitle: string;
  certificateNumber: string;
  issueDate: string;
}): Promise<string> {
  const doc = await buildCertificatePdfDoc(cert);
  return doc.output('datauristring');
}

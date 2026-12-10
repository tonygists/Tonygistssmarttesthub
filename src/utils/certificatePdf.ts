import { jsPDF } from 'jspdf';
import QRCode from 'qrcode';
import { Certificate } from '../types';
// @ts-ignore
import logoUrl from '../assets/images/tonygists_logo_1781254317413.jpg';

export interface LoadedImageMetrics {
  dataUrl: string;
  format: 'JPEG' | 'PNG';
  width: number;
  height: number;
}

function getCandidateImageUrls(rawSrc?: string): string[] {
  if (!rawSrc) return [];
  const trimmed = String(rawSrc).trim();
  if (!trimmed) return [];
  if (trimmed.startsWith('data:image/') || trimmed.startsWith('blob:')) {
    return [trimmed];
  }
  const candidates: string[] = [trimmed];
  if (trimmed.startsWith('/api/r2/file/') || trimmed.includes('/api/r2/file/')) {
    const separator = trimmed.includes('?') ? '&' : '?';
    if (!trimmed.includes('proxy=1')) {
      candidates.push(`${trimmed}${separator}proxy=1`);
    }
  } else if (
    !trimmed.startsWith('http://') &&
    !trimmed.startsWith('https://') &&
    !trimmed.startsWith('/')
  ) {
    // Raw R2 object key stored directly (e.g. "students/.../passportPhoto.jpg")
    const r2Path = `/api/r2/file/${trimmed.replace(/^\/+/, '')}`;
    candidates.push(r2Path, `${r2Path}?proxy=1`);
  }
  return Array.from(new Set(candidates));
}

async function normalizeBlobOrUrlToPngDataUrl(src: string): Promise<LoadedImageMetrics | null> {
  if (typeof document === 'undefined' || typeof Image === 'undefined') {
    return null;
  }

  // Try fetching bytes first (supports same-origin R2 proxy & avoids canvas CORS taint when allowed)
  let objectUrlToRevoke: string | null = null;
  let loadSrc = src;

  try {
    if (!src.startsWith('data:image/') && !src.startsWith('blob:')) {
      const res = await fetch(src, { credentials: 'include' });
      if (res.ok) {
        const ct = (res.headers.get('content-type') || '').toLowerCase();
        const blob = await res.blob();
        if (blob.size > 0 && (!ct || ct.startsWith('image/') || ct.includes('octet-stream'))) {
          objectUrlToRevoke = URL.createObjectURL(blob);
          loadSrc = objectUrlToRevoke;
        } else {
          return null;
        }
      } else {
        return null;
      }
    }

    const metrics = await new Promise<LoadedImageMetrics | null>((resolve) => {
      const img = new Image();
      img.crossOrigin = 'anonymous';
      const timeout = setTimeout(() => resolve(null), 6000);
      img.onload = () => {
        clearTimeout(timeout);
        try {
          const w = img.naturalWidth || img.width || 0;
          const h = img.naturalHeight || img.height || 0;
          if (w <= 0 || h <= 0) {
            resolve(null);
            return;
          }
          const maxDim = 900;
          const scale = Math.min(1, maxDim / Math.max(w, h));
          const canvas = document.createElement('canvas');
          canvas.width = Math.max(1, Math.round(w * scale));
          canvas.height = Math.max(1, Math.round(h * scale));
          const ctx = canvas.getContext('2d');
          if (!ctx) {
            resolve(null);
            return;
          }
          ctx.clearRect(0, 0, canvas.width, canvas.height);
          ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
          const pngDataUrl = canvas.toDataURL('image/png');
          resolve({
            dataUrl: pngDataUrl,
            format: 'PNG',
            width: canvas.width,
            height: canvas.height
          });
        } catch {
          // If canvas export fails for any reason on a data URI, still return dataUrl directly
          if (src.startsWith('data:image/')) {
            resolve({
              dataUrl: src,
              format: src.toLowerCase().startsWith('data:image/png') ? 'PNG' : 'JPEG',
              width: img.naturalWidth || 1,
              height: img.naturalHeight || 1
            });
          } else {
            resolve(null);
          }
        }
      };
      img.onerror = () => {
        clearTimeout(timeout);
        resolve(null);
      };
      img.src = loadSrc;
    });

    return metrics;
  } catch {
    return null;
  } finally {
    if (objectUrlToRevoke) {
      URL.revokeObjectURL(objectUrlToRevoke);
    }
  }
}

export async function loadImageAsDataUrl(src?: string): Promise<LoadedImageMetrics | null> {
  const candidates = getCandidateImageUrls(src);
  for (const candidate of candidates) {
    const loaded = await normalizeBlobOrUrlToPngDataUrl(candidate);
    if (loaded) return loaded;
  }
  return null;
}

export async function loadFirstValidImage(sources: Array<string | undefined | null>): Promise<LoadedImageMetrics | null> {
  const uniqueSources = Array.from(
    new Set(sources.map((s) => String(s || '').trim()).filter(Boolean))
  );
  for (const src of uniqueSources) {
    const loaded = await loadImageAsDataUrl(src);
    if (loaded) return loaded;
  }
  return null;
}

function drawImageAspectFit(
  doc: jsPDF,
  img: LoadedImageMetrics,
  boxX: number,
  boxY: number,
  boxW: number,
  boxH: number
): { x: number; y: number; w: number; h: number } {
  const aspect = img.width > 0 && img.height > 0 ? img.width / img.height : 1;
  let drawW = boxW;
  let drawH = boxW / aspect;
  if (drawH > boxH) {
    drawH = boxH;
    drawW = boxH * aspect;
  }
  const drawX = boxX + (boxW - drawW) / 2;
  const drawY = boxY + (boxH - drawH) / 2;
  doc.addImage(img.dataUrl, img.format, drawX, drawY, drawW, drawH);
  return { x: drawX, y: drawY, w: drawW, h: drawH };
}

async function buildQrDataUrl(verifyUrl: string): Promise<LoadedImageMetrics | null> {
  try {
    const qrDataUrl = await QRCode.toDataURL(verifyUrl, {
      width: 240,
      margin: 1,
      errorCorrectionLevel: 'M'
    });
    if (qrDataUrl && qrDataUrl.startsWith('data:image/')) {
      return {
        dataUrl: qrDataUrl,
        format: 'PNG',
        width: 240,
        height: 240
      };
    }
  } catch {
    // Fallback to remote QR endpoint
  }
  return loadImageAsDataUrl(
    `https://api.qrserver.com/v1/create-qr-code/?size=180x180&data=${encodeURIComponent(verifyUrl)}`
  );
}

export interface CertificatePdfFallbackAssets {
  studentPassportPhoto?: string;
  studentSignature?: string;
  schoolLogo?: string;
}

export async function buildCertificatePdfDoc(
  cert: Partial<Certificate> & {
    id: string;
    studentName: string;
    courseTitle: string;
    certificateNumber: string;
    issueDate: string;
  },
  fallbackAssets?: CertificatePdfFallbackAssets
): Promise<jsPDF> {
  const origin =
    typeof window !== 'undefined' && window.location?.origin
      ? window.location.origin
      : 'https://sth.tonygists.name.ng';
  const verifyUrl = `${origin}/?verifyCert=${encodeURIComponent(cert.id)}`;

  const [loadedPassport, loadedSignature, loadedLogo, loadedQr] = await Promise.all([
    loadFirstValidImage([cert.studentPassportPhoto, fallbackAssets?.studentPassportPhoto]),
    loadFirstValidImage([cert.studentSignature, fallbackAssets?.studentSignature]),
    loadFirstValidImage([cert.schoolLogo, fallbackAssets?.schoolLogo, logoUrl]),
    buildQrDataUrl(verifyUrl)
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

  // Academy logo placement (aspect-ratio preserved)
  if (loadedLogo) {
    try {
      drawImageAspectFit(doc, loadedLogo, 142.5, 17, 12, 12);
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
  const parsedIssue = cert.issueDate ? new Date(cert.issueDate) : new Date();
  doc.text(Number.isNaN(parsedIssue.getTime()) ? new Date().toLocaleDateString() : parsedIssue.toLocaleDateString(), 208.5, 136, { align: 'center' });

  // 9. Student Passport Photo Placement (aspect-ratio preserved inside frame)
  if (loadedPassport) {
    try {
      doc.setFillColor(255, 255, 255);
      doc.rect(240, 20, 28, 28, 'F');
      drawImageAspectFit(doc, loadedPassport, 240.8, 20.8, 26.4, 26.4);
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
      doc.setFillColor(255, 255, 255);
      doc.rect(22, 20, 28, 28, 'F');
      drawImageAspectFit(doc, loadedQr, 23, 21, 26, 26);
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

  // 11. Student Signature (aspect-ratio preserved)
  doc.setFont('Helvetica', 'bold'); doc.setFontSize(7); doc.setTextColor(148, 163, 184);
  doc.text('CANDIDATE STUDENT', 110, 172, { align: 'center' });
  if (loadedSignature) {
    try {
      drawImageAspectFit(doc, loadedSignature, 93, 153, 34, 13);
    } catch {}
  }
  doc.setDrawColor(226, 232, 240);
  doc.setLineWidth(0.5);
  doc.line(93, 167, 127, 167);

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

export async function generateCertificatePdfBase64(
  cert: Partial<Certificate> & {
    id: string;
    studentName: string;
    courseTitle: string;
    certificateNumber: string;
    issueDate: string;
  },
  fallbackAssets?: CertificatePdfFallbackAssets
): Promise<string> {
  const doc = await buildCertificatePdfDoc(cert, fallbackAssets);
  return doc.output('datauristring');
}

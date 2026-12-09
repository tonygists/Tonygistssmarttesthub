import { jsPDF } from 'jspdf';
import * as XLSX from 'xlsx';
import type {
  AttendancePeriodBreakdown,
  ClassAttendanceSummary,
  PaperRegisterMatrix,
  StudentAttendanceRecord,
  StudentAttendanceStatus,
  StudentAttendanceSummary
} from '../types';

export interface AttendanceExportMetadata {
  schoolName: string;
  schoolLogo?: string;
  academicSession: string;
  term: string;
  className: string;
  teacherName: string;
  reportTitle: string;
  subtitle?: string;
}

export interface DailyRegisterExportRow {
  serialNumber: number;
  studentRegNumber: string;
  studentName: string;
  status: StudentAttendanceStatus | null;
  remarks?: string;
}

function escapeHtml(val: unknown): string {
  return String(val ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function formatPct(val: number | null | undefined): string {
  if (val === null || val === undefined || Number.isNaN(val)) return 'N/A';
  return `${val.toFixed(1)}%`;
}

function safeLogoUrl(raw?: string): string {
  const s = String(raw || '').trim();
  if (!s) return '';
  if (s.startsWith('https://') || s.startsWith('http://') || s.startsWith('/') || s.startsWith('data:image/')) {
    return s;
  }
  return '';
}

function triggerHiddenIframePrint(htmlDocument: string): void {
  if (typeof document === 'undefined') return;
  const existing = document.getElementById('sth-attendance-print-frame');
  if (existing) existing.remove();

  const iframe = document.createElement('iframe');
  iframe.id = 'sth-attendance-print-frame';
  iframe.setAttribute('aria-hidden', 'true');
  iframe.style.position = 'fixed';
  iframe.style.right = '0';
  iframe.style.bottom = '0';
  iframe.style.width = '0';
  iframe.style.height = '0';
  iframe.style.border = '0';
  iframe.style.visibility = 'hidden';
  document.body.appendChild(iframe);

  iframe.onload = () => {
    try {
      iframe.contentWindow?.focus();
      iframe.contentWindow?.print();
    } catch {
      window.print();
    }
    setTimeout(() => {
      iframe.remove();
    }, 2000);
  };
  iframe.srcdoc = htmlDocument;
}

function buildPrintDocument(meta: AttendanceExportMetadata, bodyHtml: string, landscape = true): string {
  const logoUrl = safeLogoUrl(meta.schoolLogo);
  const generatedAt = new Date().toLocaleString();
  const logoHtml = logoUrl
    ? `<img src="${escapeHtml(logoUrl)}" alt="${escapeHtml(meta.schoolName)}" style="width:52px;height:52px;object-fit:contain;border-radius:6px;border:1px solid #cbd5e1;" />`
    : `<div style="width:52px;height:52px;border-radius:6px;border:1px solid #1e293b;display:flex;align-items:center;justify-content:center;font-weight:700;font-size:18px;background:#f8fafc;color:#0f172a;">${escapeHtml((meta.schoolName || 'STH').slice(0, 2).toUpperCase())}</div>`;

  return `<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8" />
  <title>${escapeHtml(meta.reportTitle)} - ${escapeHtml(meta.className)}</title>
  <style>
    @page { size: A4 ${landscape ? 'landscape' : 'portrait'}; margin: 10mm; }
    * { box-sizing: border-box; }
    body { font-family: Arial, Helvetica, sans-serif; color: #0f172a; margin: 0; padding: 0; font-size: 11px; }
    .header { display: flex; justify-content: space-between; align-items: center; border-bottom: 2px solid #0f172a; padding-bottom: 8px; margin-bottom: 10px; }
    .brand { display: flex; align-items: center; gap: 12px; }
    .school-title { font-size: 16px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.4px; }
    .report-title { font-size: 13px; font-weight: 700; color: #1e293b; margin-top: 2px; }
    .meta-grid { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 6px; margin-bottom: 10px; background: #f8fafc; border: 1px solid #cbd5e1; padding: 6px 8px; border-radius: 4px; }
    .meta-item { font-size: 10px; }
    .meta-label { color: #475569; font-weight: 600; text-transform: uppercase; font-size: 9px; display: block; }
    table { width: 100%; border-collapse: collapse; margin-bottom: 12px; }
    th, td { border: 1px solid #94a3b8; padding: 4px 5px; text-align: left; font-variant-numeric: tabular-nums; }
    th { background: #e2e8f0; color: #0f172a; font-weight: 700; font-size: 10px; text-align: center; }
    td.num, th.num { text-align: center; }
    .badge-P { color: #15803d; font-weight: 700; }
    .badge-A { color: #b91c1c; font-weight: 700; }
    .badge-L { color: #c2410c; font-weight: 700; }
    .badge-E { color: #1d4ed8; font-weight: 700; }
    .day-col { width: 20px; min-width: 18px; text-align: center; padding: 2px 1px; font-size: 9px; }
    .day-off { background: #f1f5f9; color: #94a3b8; }
    .signatures { display: grid; grid-template-columns: 1fr 1fr; gap: 36px; margin-top: 22px; page-break-inside: avoid; }
    .sig-box { border-top: 1px solid #334155; padding-top: 5px; font-size: 10px; color: #334155; }
    .legend { font-size: 10px; color: #475569; margin-bottom: 8px; }
  </style>
</head>
<body>
  <div class="header">
    <div class="brand">
      ${logoHtml}
      <div>
        <div class="school-title">${escapeHtml(meta.schoolName || 'School Attendance Register')}</div>
        <div class="report-title">${escapeHtml(meta.reportTitle)}</div>
        ${meta.subtitle ? `<div style="font-size:10px;color:#475569;">${escapeHtml(meta.subtitle)}</div>` : ''}
      </div>
    </div>
    <div style="text-align:right;font-size:10px;color:#475569;">
      <div>Generated: ${escapeHtml(generatedAt)}</div>
      <div>Digital Attendance Register</div>
    </div>
  </div>
  <div class="meta-grid">
    <div class="meta-item"><span class="meta-label">Academic Session</span>${escapeHtml(meta.academicSession)}</div>
    <div class="meta-item"><span class="meta-label">Term</span>${escapeHtml(meta.term)}</div>
    <div class="meta-item"><span class="meta-label">Class</span>${escapeHtml(meta.className)}</div>
    <div class="meta-item"><span class="meta-label">Class Teacher / Recorder</span>${escapeHtml(meta.teacherName || 'Assigned Teacher')}</div>
  </div>
  <div class="legend">Legend: <span class="badge-P">P = Present</span> | <span class="badge-A">A = Absent</span> | <span class="badge-L">L = Late</span> | <span class="badge-E">E = Excused (Excluded from countable denominator)</span></div>
  ${bodyHtml}
  <div class="signatures">
    <div class="sig-box">
      <strong>Class Teacher Signature &amp; Date:</strong> ${escapeHtml(meta.teacherName || '')}
    </div>
    <div class="sig-box">
      <strong>Administrator / Head Teacher Signature &amp; Stamp:</strong>
    </div>
  </div>
</body>
</html>`;
}

function drawPdfHeader(doc: jsPDF, meta: AttendanceExportMetadata): number {
  const pageWidth = doc.internal.pageSize.getWidth();
  doc.setDrawColor(15, 23, 42);
  doc.setFillColor(248, 250, 252);
  doc.rect(12, 10, pageWidth - 24, 24, 'FD');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(13);
  doc.setTextColor(15, 23, 42);
  doc.text((meta.schoolName || 'TONY GISTS SMART TEST HUB').toUpperCase(), 16, 17);

  doc.setFontSize(10);
  doc.setFont('helvetica', 'bold');
  doc.text(meta.reportTitle, 16, 23);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(51, 65, 85);
  const infoLine = `Session: ${meta.academicSession}  |  Term: ${meta.term}  |  Class: ${meta.className}  |  Teacher: ${meta.teacherName || 'N/A'}`;
  doc.text(infoLine, 16, 29);

  if (meta.subtitle) {
    doc.text(meta.subtitle, pageWidth - 16, 17, { align: 'right' });
  }
  doc.text(`Generated: ${new Date().toLocaleDateString()}`, pageWidth - 16, 29, { align: 'right' });
  return 40;
}

function drawPdfSignatures(doc: jsPDF, y: number, teacherName: string): void {
  const pageHeight = doc.internal.pageSize.getHeight();
  const pageWidth = doc.internal.pageSize.getWidth();
  let targetY = y + 12;
  if (targetY > pageHeight - 18) {
    doc.addPage();
    targetY = 24;
  }
  doc.setDrawColor(100, 116, 139);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(51, 65, 85);
  doc.line(14, targetY, 95, targetY);
  doc.text(`Class Teacher Signature & Date (${teacherName || 'Teacher'})`, 14, targetY + 4.5);

  doc.line(pageWidth - 105, targetY, pageWidth - 14, targetY);
  doc.text('Administrator / Principal Signature & Stamp', pageWidth - 105, targetY + 4.5);
}

// ==========================================
// 1. DAILY REGISTER EXPORTS
// ==========================================

export function printDailyRegister(
  meta: AttendanceExportMetadata,
  date: string,
  rows: DailyRegisterExportRow[]
): void {
  const tbody = rows
    .map(
      (r) => `<tr>
        <td class="num">${r.serialNumber}</td>
        <td>${escapeHtml(r.studentRegNumber)}</td>
        <td>${escapeHtml(r.studentName)}</td>
        <td class="num badge-${r.status || 'none'}">${escapeHtml(r.status || '-')}</td>
        <td>${escapeHtml(r.remarks || '')}</td>
      </tr>`
    )
    .join('');

  const p = rows.filter((r) => r.status === 'P').length;
  const a = rows.filter((r) => r.status === 'A').length;
  const l = rows.filter((r) => r.status === 'L').length;
  const e = rows.filter((r) => r.status === 'E').length;

  const html = buildPrintDocument(
    { ...meta, subtitle: `Date: ${date} | Present: ${p}, Absent: ${a}, Late: ${l}, Excused: ${e}` },
    `<table>
      <thead>
        <tr>
          <th style="width:40px;">S/N</th>
          <th style="width:120px;">Student ID</th>
          <th>Full Name</th>
          <th style="width:70px;">Status</th>
          <th>Remarks</th>
        </tr>
      </thead>
      <tbody>${tbody}</tbody>
    </table>`,
    false
  );
  triggerHiddenIframePrint(html);
}

export function exportDailyRegisterPdf(
  meta: AttendanceExportMetadata,
  date: string,
  rows: DailyRegisterExportRow[]
): void {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  let y = drawPdfHeader(doc, { ...meta, subtitle: `Attendance Date: ${date}` });

  const headers = [
    { label: 'S/N', x: 14, w: 12 },
    { label: 'Student ID', x: 26, w: 34 },
    { label: 'Student Name', x: 60, w: 72 },
    { label: 'Mark', x: 132, w: 16 },
    { label: 'Remarks', x: 148, w: 48 }
  ];

  const drawRowHeader = () => {
    doc.setFillColor(226, 232, 240);
    doc.rect(14, y, 182, 7, 'F');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.5);
    doc.setTextColor(15, 23, 42);
    for (const h of headers) {
      doc.text(h.label, h.x + 1.5, y + 4.8);
    }
    y += 7;
  };

  drawRowHeader();
  doc.setFont('helvetica', 'normal');
  for (const r of rows) {
    if (y > 268) {
      doc.addPage();
      y = drawPdfHeader(doc, { ...meta, subtitle: `Attendance Date: ${date}` });
      drawRowHeader();
      doc.setFont('helvetica', 'normal');
    }
    doc.setDrawColor(203, 213, 225);
    doc.rect(14, y, 182, 6.5);
    doc.text(String(r.serialNumber), 16, y + 4.5);
    doc.text(String(r.studentRegNumber).slice(0, 18), 27.5, y + 4.5);
    doc.text(String(r.studentName).slice(0, 36), 61.5, y + 4.5);
    doc.text(r.status || '-', 138, y + 4.5, { align: 'center' });
    doc.text(String(r.remarks || '').slice(0, 26), 149.5, y + 4.5);
    y += 6.5;
  }

  drawPdfSignatures(doc, y, meta.teacherName);
  doc.save(`Daily_Register_${meta.className.replace(/\s+/g, '_')}_${date}.pdf`);
}

export function exportDailyRegisterExcel(
  meta: AttendanceExportMetadata,
  date: string,
  rows: DailyRegisterExportRow[]
): void {
  const sheetData: any[][] = [
    [meta.schoolName || 'School Attendance Register'],
    [meta.reportTitle, `Date: ${date}`],
    [`Session: ${meta.academicSession}`, `Term: ${meta.term}`, `Class: ${meta.className}`, `Teacher: ${meta.teacherName}`],
    [],
    ['S/N', 'Student ID', 'Full Name', 'Status (P/A/L/E)', 'Remarks'],
    ...rows.map((r) => [r.serialNumber, r.studentRegNumber, r.studentName, r.status || '-', r.remarks || '']),
    [],
    ['Teacher Signature:', meta.teacherName || '', 'Administrator Signature:', '']
  ];
  const wb = XLSX.utils.book_new();
  const ws = XLSX.utils.aoa_to_sheet(sheetData);
  XLSX.utils.book_append_sheet(wb, ws, 'Daily Register');
  XLSX.writeFile(wb, `Daily_Register_${meta.className.replace(/\s+/g, '_')}_${date}.xlsx`);
}

// ==========================================
// 2. MONTHLY PAPER-STYLE REGISTER EXPORTS
// ==========================================

export function printPaperRegister(meta: AttendanceExportMetadata, matrix: PaperRegisterMatrix): void {
  const dayHeaders = matrix.dayMeta
    .map(
      (d) =>
        `<th class="day-col ${d.isValidSchoolDay ? '' : 'day-off'}" title="${escapeHtml(d.excludedReason || d.date)}">${d.day}<br/><span style="font-weight:400;font-size:8px;">${escapeHtml(d.weekdayShort.slice(0, 2))}</span></th>`
    )
    .join('');

  const tbody = matrix.rows
    .map((r) => {
      const cells = matrix.dayMeta
        .map((d) => {
          const mark = r.dailyMarks[d.day];
          const cls = d.isValidSchoolDay ? (mark ? `badge-${mark}` : '') : 'day-off';
          return `<td class="day-col ${cls}">${escapeHtml(mark || '')}</td>`;
        })
        .join('');
      return `<tr>
        <td class="num">${r.serialNumber}</td>
        <td>${escapeHtml(r.studentRegNumber)}</td>
        <td style="white-space:nowrap;">${escapeHtml(r.studentName)}</td>
        ${cells}
        <td class="num badge-P">${r.present}</td>
        <td class="num badge-A">${r.absent}</td>
        <td class="num badge-L">${r.late}</td>
        <td class="num badge-E">${r.excused}</td>
        <td class="num"><strong>${formatPct(r.attendancePercentage)}</strong></td>
        <td class="num">${formatPct(r.absencePercentage)}</td>
      </tr>`;
    })
    .join('');

  const html = buildPrintDocument(
    { ...meta, reportTitle: `Monthly Attendance Register Book — ${matrix.monthLabel}` },
    `<table>
      <thead>
        <tr>
          <th>S/N</th>
          <th>ID</th>
          <th>Student Full Name</th>
          ${dayHeaders}
          <th>P</th>
          <th>A</th>
          <th>L</th>
          <th>E</th>
          <th>Att%</th>
          <th>Abs%</th>
        </tr>
      </thead>
      <tbody>${tbody}</tbody>
    </table>`,
    true
  );
  triggerHiddenIframePrint(html);
}

export function exportPaperRegisterPdf(meta: AttendanceExportMetadata, matrix: PaperRegisterMatrix): void {
  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
  const titleMeta = { ...meta, reportTitle: `Monthly Paper Attendance Register — ${matrix.monthLabel}` };
  let y = drawPdfHeader(doc, titleMeta);

  const snW = 8;
  const idW = 20;
  const nameW = 44;
  const dayW = 4.6;
  const sumW = 7.5;
  const pctW = 12;

  const drawHeader = () => {
    doc.setFillColor(226, 232, 240);
    doc.setDrawColor(148, 163, 184);
    const totalW = snW + idW + nameW + matrix.daysInMonth * dayW + sumW * 4 + pctW * 2;
    doc.rect(12, y, totalW, 7, 'FD');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(6.5);
    doc.setTextColor(15, 23, 42);
    let x = 12;
    doc.text('S/N', x + 1, y + 4.5);
    x += snW;
    doc.text('ID', x + 1, y + 4.5);
    x += idW;
    doc.text('Student Name', x + 1, y + 4.5);
    x += nameW;
    for (const d of matrix.dayMeta) {
      doc.text(String(d.day), x + dayW / 2, y + 4.5, { align: 'center' });
      x += dayW;
    }
    for (const lbl of ['P', 'A', 'L', 'E']) {
      doc.text(lbl, x + sumW / 2, y + 4.5, { align: 'center' });
      x += sumW;
    }
    doc.text('Att%', x + pctW / 2, y + 4.5, { align: 'center' });
    x += pctW;
    doc.text('Abs%', x + pctW / 2, y + 4.5, { align: 'center' });
    y += 7;
  };

  drawHeader();
  doc.setFontSize(6.5);

  for (const row of matrix.rows) {
    if (y > 186) {
      doc.addPage();
      y = drawPdfHeader(doc, titleMeta);
      drawHeader();
      doc.setFontSize(6.5);
    }
    let x = 12;
    const totalW = snW + idW + nameW + matrix.daysInMonth * dayW + sumW * 4 + pctW * 2;
    doc.setDrawColor(203, 213, 225);
    doc.rect(12, y, totalW, 5.5);
    doc.setFont('helvetica', 'normal');
    doc.setTextColor(15, 23, 42);
    doc.text(String(row.serialNumber), x + 1, y + 3.9);
    x += snW;
    doc.text(String(row.studentRegNumber).slice(0, 11), x + 1, y + 3.9);
    x += idW;
    doc.text(String(row.studentName).slice(0, 24), x + 1, y + 3.9);
    x += nameW;

    for (const d of matrix.dayMeta) {
      if (!d.isValidSchoolDay) {
        doc.setFillColor(241, 245, 249);
        doc.rect(x, y, dayW, 5.5, 'F');
      }
      const mark = row.dailyMarks[d.day] || '';
      if (mark === 'P') doc.setTextColor(21, 128, 61);
      else if (mark === 'A') doc.setTextColor(185, 28, 28);
      else if (mark === 'L') doc.setTextColor(194, 65, 12);
      else if (mark === 'E') doc.setTextColor(29, 78, 216);
      else doc.setTextColor(100, 116, 139);
      doc.text(mark, x + dayW / 2, y + 3.9, { align: 'center' });
      x += dayW;
    }

    doc.setTextColor(15, 23, 42);
    doc.setFont('helvetica', 'bold');
    doc.text(String(row.present), x + sumW / 2, y + 3.9, { align: 'center' });
    x += sumW;
    doc.text(String(row.absent), x + sumW / 2, y + 3.9, { align: 'center' });
    x += sumW;
    doc.text(String(row.late), x + sumW / 2, y + 3.9, { align: 'center' });
    x += sumW;
    doc.text(String(row.excused), x + sumW / 2, y + 3.9, { align: 'center' });
    x += sumW;
    doc.text(formatPct(row.attendancePercentage), x + pctW / 2, y + 3.9, { align: 'center' });
    x += pctW;
    doc.text(formatPct(row.absencePercentage), x + pctW / 2, y + 3.9, { align: 'center' });
    y += 5.5;
  }

  drawPdfSignatures(doc, y, meta.teacherName);
  doc.save(`Paper_Register_${meta.className.replace(/\s+/g, '_')}_${matrix.month}.pdf`);
}

export function exportPaperRegisterExcel(meta: AttendanceExportMetadata, matrix: PaperRegisterMatrix): void {
  const headerRow = [
    'S/N',
    'Student ID',
    'Full Name',
    ...matrix.dayMeta.map((d) => `${d.day} (${d.weekdayShort})`),
    'Present (P)',
    'Absent (A)',
    'Late (L)',
    'Excused (E)',
    'Actual Days',
    'Countable Days',
    'Attendance %',
    'Absence %'
  ];

  const dataRows = matrix.rows.map((r) => [
    r.serialNumber,
    r.studentRegNumber,
    r.studentName,
    ...matrix.dayMeta.map((d) => r.dailyMarks[d.day] || (d.isValidSchoolDay ? '' : 'OFF')),
    r.present,
    r.absent,
    r.late,
    r.excused,
    r.actualSchoolDays,
    r.countableSchoolDays,
    formatPct(r.attendancePercentage),
    formatPct(r.absencePercentage)
  ]);

  const sheetData = [
    [meta.schoolName || 'School Attendance Register'],
    [`Monthly Register Book - ${matrix.monthLabel}`],
    [`Session: ${meta.academicSession}`, `Term: ${meta.term}`, `Class: ${meta.className}`, `Teacher: ${meta.teacherName}`],
    [],
    headerRow,
    ...dataRows,
    [],
    ['Teacher Signature:', meta.teacherName || '', 'Administrator Signature:', '']
  ];
  const wb = XLSX.utils.book_new();
  const ws = XLSX.utils.aoa_to_sheet(sheetData);
  XLSX.utils.book_append_sheet(wb, ws, 'Monthly Register');
  XLSX.writeFile(wb, `Paper_Register_${meta.className.replace(/\s+/g, '_')}_${matrix.month}.xlsx`);
}

// ==========================================
// 3. CLASS / TERMLY / ANNUAL SUMMARY EXPORTS
// ==========================================

export function printClassSummary(
  meta: AttendanceExportMetadata,
  students: StudentAttendanceSummary[],
  classSummary: ClassAttendanceSummary
): void {
  const tbody = students
    .map(
      (s, i) => `<tr>
        <td class="num">${i + 1}</td>
        <td>${escapeHtml(s.studentRegNumber)}</td>
        <td>${escapeHtml(s.studentName)}</td>
        <td class="num badge-P">${s.presentCount}</td>
        <td class="num badge-A">${s.absentCount}</td>
        <td class="num badge-L">${s.lateCount}</td>
        <td class="num badge-E">${s.excusedCount}</td>
        <td class="num">${s.actualSchoolDays}</td>
        <td class="num">${s.countableSchoolDays}</td>
        <td class="num"><strong>${formatPct(s.attendancePercentage)}</strong></td>
        <td class="num">${formatPct(s.absencePercentage)}</td>
        <td class="num"><strong>${formatPct(s.annualSummary.attendancePercentage)}</strong></td>
      </tr>`
    )
    .join('');

  const html = buildPrintDocument(
    {
      ...meta,
      subtitle: `Class Attendance Rate: ${formatPct(classSummary.attendancePercentage)} | Submitted Days: ${classSummary.submittedDaysCount}`
    },
    `<table>
      <thead>
        <tr>
          <th>S/N</th>
          <th>Student ID</th>
          <th>Student Full Name</th>
          <th>Present (P)</th>
          <th>Absent (A)</th>
          <th>Late (L)</th>
          <th>Excused (E)</th>
          <th>Actual Days</th>
          <th>Countable Days</th>
          <th>Attendance %</th>
          <th>Absence %</th>
          <th>Annual %</th>
        </tr>
      </thead>
      <tbody>${tbody}</tbody>
    </table>`,
    true
  );
  triggerHiddenIframePrint(html);
}

export function exportClassSummaryPdf(
  meta: AttendanceExportMetadata,
  students: StudentAttendanceSummary[],
  classSummary: ClassAttendanceSummary
): void {
  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
  const richMeta = {
    ...meta,
    subtitle: `Class Overall: ${formatPct(classSummary.attendancePercentage)} | Submitted Days: ${classSummary.submittedDaysCount}`
  };
  let y = drawPdfHeader(doc, richMeta);

  const cols = [
    { label: 'S/N', x: 12, w: 10 },
    { label: 'ID', x: 22, w: 30 },
    { label: 'Student Name', x: 52, w: 68 },
    { label: 'P', x: 120, w: 14 },
    { label: 'A', x: 134, w: 14 },
    { label: 'L', x: 148, w: 14 },
    { label: 'E', x: 162, w: 14 },
    { label: 'Actual', x: 176, w: 18 },
    { label: 'Countable', x: 194, w: 20 },
    { label: 'Att %', x: 214, w: 22 },
    { label: 'Abs %', x: 236, w: 22 },
    { label: 'Annual %', x: 258, w: 25 }
  ];

  const drawHdr = () => {
    doc.setFillColor(226, 232, 240);
    doc.rect(12, y, 271, 7, 'FD');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8);
    doc.setTextColor(15, 23, 42);
    for (const c of cols) doc.text(c.label, c.x + 1.5, y + 4.8);
    y += 7;
  };
  drawHdr();
  doc.setFont('helvetica', 'normal');

  students.forEach((s, idx) => {
    if (y > 184) {
      doc.addPage();
      y = drawPdfHeader(doc, richMeta);
      drawHdr();
      doc.setFont('helvetica', 'normal');
    }
    doc.setDrawColor(203, 213, 225);
    doc.rect(12, y, 271, 6.2);
    doc.text(String(idx + 1), 13.5, y + 4.3);
    doc.text(String(s.studentRegNumber).slice(0, 15), 23.5, y + 4.3);
    doc.text(String(s.studentName).slice(0, 34), 53.5, y + 4.3);
    doc.text(String(s.presentCount), 124, y + 4.3);
    doc.text(String(s.absentCount), 138, y + 4.3);
    doc.text(String(s.lateCount), 152, y + 4.3);
    doc.text(String(s.excusedCount), 166, y + 4.3);
    doc.text(String(s.actualSchoolDays), 182, y + 4.3);
    doc.text(String(s.countableSchoolDays), 200, y + 4.3);
    doc.text(formatPct(s.attendancePercentage), 217, y + 4.3);
    doc.text(formatPct(s.absencePercentage), 239, y + 4.3);
    doc.text(formatPct(s.annualSummary.attendancePercentage), 261, y + 4.3);
    y += 6.2;
  });

  drawPdfSignatures(doc, y, meta.teacherName);
  doc.save(`Attendance_Summary_${meta.className.replace(/\s+/g, '_')}.pdf`);
}

export function exportClassSummaryExcel(
  meta: AttendanceExportMetadata,
  students: StudentAttendanceSummary[],
  weeklySummaries?: AttendancePeriodBreakdown[]
): void {
  const wb = XLSX.utils.book_new();
  const sheetData = [
    [meta.schoolName || 'School Attendance Summary'],
    [meta.reportTitle],
    [`Session: ${meta.academicSession}`, `Term: ${meta.term}`, `Class: ${meta.className}`, `Teacher: ${meta.teacherName}`],
    [],
    ['S/N', 'Student ID', 'Full Name', 'Present', 'Absent', 'Late', 'Excused', 'Actual Days', 'Countable Days', 'Attended Days', 'Attendance %', 'Absence %', 'Annual Attendance %'],
    ...students.map((s, i) => [
      i + 1,
      s.studentRegNumber,
      s.studentName,
      s.presentCount,
      s.absentCount,
      s.lateCount,
      s.excusedCount,
      s.actualSchoolDays,
      s.countableSchoolDays,
      s.attendanceDays,
      formatPct(s.attendancePercentage),
      formatPct(s.absencePercentage),
      formatPct(s.annualSummary.attendancePercentage)
    ])
  ];
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(sheetData), 'Student Summaries');

  if (weeklySummaries && weeklySummaries.length > 0) {
    const wkSheet = [
      ['Week', 'Present', 'Absent', 'Late', 'Excused', 'Actual Marks', 'Countable', 'Attendance %', 'Absence %'],
      ...weeklySummaries.map((w) => [
        w.label,
        w.present,
        w.absent,
        w.late,
        w.excused,
        w.actualSchoolDays,
        w.countableSchoolDays,
        formatPct(w.attendancePercentage),
        formatPct(w.absencePercentage)
      ])
    ];
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(wkSheet), 'Weekly Summary');
  }

  XLSX.writeFile(wb, `Attendance_Summary_${meta.className.replace(/\s+/g, '_')}.xlsx`);
}

// ==========================================
// 4. INDIVIDUAL STUDENT HISTORY EXPORTS
// ==========================================

export function printIndividualStudent(
  meta: AttendanceExportMetadata,
  student: StudentAttendanceSummary,
  records: StudentAttendanceRecord[]
): void {
  const sorted = records.slice().sort((a, b) => b.attendanceDate.localeCompare(a.attendanceDate));
  const tbody = sorted
    .map(
      (r, idx) => `<tr>
        <td class="num">${idx + 1}</td>
        <td>${escapeHtml(r.attendanceDate)}</td>
        <td>${escapeHtml(r.term)}</td>
        <td class="num badge-${r.status}">${escapeHtml(r.status)}</td>
        <td>${escapeHtml(r.remarks || '')}</td>
        <td>${escapeHtml(r.updatedByName || r.markedByName || '')}</td>
      </tr>`
    )
    .join('');

  const html = buildPrintDocument(
    {
      ...meta,
      reportTitle: `Individual Student Attendance Record — ${student.studentName} (${student.studentRegNumber})`,
      subtitle: `Present: ${student.presentCount}, Absent: ${student.absentCount}, Late: ${student.lateCount}, Excused: ${student.excusedCount} | Rate: ${formatPct(student.attendancePercentage)}`
    },
    `<table>
      <thead>
        <tr>
          <th style="width:40px;">S/N</th>
          <th style="width:110px;">Date</th>
          <th style="width:110px;">Term</th>
          <th style="width:70px;">Status</th>
          <th>Remarks</th>
          <th>Marked By</th>
        </tr>
      </thead>
      <tbody>${tbody}</tbody>
    </table>`,
    false
  );
  triggerHiddenIframePrint(html);
}

export function exportIndividualStudentPdf(
  meta: AttendanceExportMetadata,
  student: StudentAttendanceSummary,
  records: StudentAttendanceRecord[]
): void {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const richMeta: AttendanceExportMetadata = {
    ...meta,
    reportTitle: `Student Attendance Report — ${student.studentName} (${student.studentRegNumber})`,
    subtitle: `Attendance: ${formatPct(student.attendancePercentage)} | Annual: ${formatPct(student.annualSummary.attendancePercentage)}`
  };
  let y = drawPdfHeader(doc, richMeta);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9);
  doc.setTextColor(15, 23, 42);
  doc.text(
    `Present: ${student.presentCount}   Absent: ${student.absentCount}   Late: ${student.lateCount}   Excused: ${student.excusedCount}   Countable Days: ${student.countableSchoolDays}`,
    14,
    y
  );
  y += 6;

  doc.setFillColor(226, 232, 240);
  doc.rect(14, y, 182, 7, 'FD');
  doc.setFontSize(8.5);
  doc.text('S/N', 16, y + 4.8);
  doc.text('Date', 28, y + 4.8);
  doc.text('Term', 56, y + 4.8);
  doc.text('Status', 90, y + 4.8);
  doc.text('Remarks', 110, y + 4.8);
  y += 7;

  doc.setFont('helvetica', 'normal');
  const sorted = records.slice().sort((a, b) => b.attendanceDate.localeCompare(a.attendanceDate));
  sorted.forEach((r, idx) => {
    if (y > 268) {
      doc.addPage();
      y = drawPdfHeader(doc, richMeta);
    }
    doc.setDrawColor(203, 213, 225);
    doc.rect(14, y, 182, 6.2);
    doc.text(String(idx + 1), 16, y + 4.3);
    doc.text(r.attendanceDate, 28, y + 4.3);
    doc.text(r.term, 56, y + 4.3);
    doc.text(r.status, 94, y + 4.3);
    doc.text(String(r.remarks || '').slice(0, 42), 110, y + 4.3);
    y += 6.2;
  });

  drawPdfSignatures(doc, y, meta.teacherName);
  doc.save(`Student_Attendance_${student.studentName.replace(/\s+/g, '_')}.pdf`);
}

export function exportIndividualStudentExcel(
  meta: AttendanceExportMetadata,
  student: StudentAttendanceSummary,
  records: StudentAttendanceRecord[]
): void {
  const sorted = records.slice().sort((a, b) => b.attendanceDate.localeCompare(a.attendanceDate));
  const sheetData = [
    [meta.schoolName || 'Individual Student Attendance Report'],
    [`Student: ${student.studentName} (${student.studentRegNumber})`, `Class: ${meta.className}`],
    [`Session: ${meta.academicSession}`, `Term: ${meta.term}`, `Attendance %: ${formatPct(student.attendancePercentage)}`, `Annual %: ${formatPct(student.annualSummary.attendancePercentage)}`],
    [],
    ['S/N', 'Date', 'Term', 'Status', 'Remarks', 'Marked By'],
    ...sorted.map((r, i) => [i + 1, r.attendanceDate, r.term, r.status, r.remarks || '', r.updatedByName || r.markedByName || ''])
  ];
  const wb = XLSX.utils.book_new();
  const ws = XLSX.utils.aoa_to_sheet(sheetData);
  XLSX.utils.book_append_sheet(wb, ws, 'Student History');
  XLSX.writeFile(wb, `Student_Attendance_${student.studentName.replace(/\s+/g, '_')}.xlsx`);
}

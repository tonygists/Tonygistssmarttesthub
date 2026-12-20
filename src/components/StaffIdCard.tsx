import React, { useRef } from 'react';
import { StaffMember } from '../types';
import { StudentBarcode } from './StudentBarcode';
import { Printer, Download, RefreshCw, Shield, CheckCircle, Building2, User } from 'lucide-react';
// @ts-ignore
import logoUrl from '../assets/images/tonygists_logo_1781254317413.jpg';

export const renderSafeString = (val: any, fallback = ''): string => {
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

interface StaffIdCardProps {
  staff: StaffMember;
  schoolName?: string;
  onRegenerate?: () => void;
  canRegenerate?: boolean;
}

export const StaffIdCard: React.FC<StaffIdCardProps> = ({
  staff,
  schoolName = 'Tonygists Smart Test Hub',
  onRegenerate,
  canRegenerate = false
}) => {
  const printContainerRef = useRef<HTMLDivElement>(null);

  const staffIdCode = renderSafeString(staff?.staffId, 'TG/STF/2026/000001');
  const orgNameDisplay = String(staff?.orgName || staff?.schoolName || schoolName || 'Tonygists Smart Test Hub');
  const validityYear = new Date().getFullYear() + 2;

  const handlePrint = () => {
    const printContent = printContainerRef.current;
    if (!printContent) return;

    const printWindow = window.open('', '_blank');
    if (!printWindow) {
      alert('Please allow popups to print your Staff ID Card.');
      return;
    }

    printWindow.document.write(`
      <!DOCTYPE html>
      <html>
        <head>
          <title>Staff ID Card - ${staff?.fullName || 'Staff Member'}</title>
          <style>
            @media print {
              body {
                margin: 0;
                padding: 20px;
                background: #ffffff;
                -webkit-print-color-adjust: exact;
                print-color-adjust: exact;
              }
            }
            body {
              font-family: system-ui, -apple-system, sans-serif;
              display: flex;
              justify-content: center;
              align-items: center;
              min-height: 100vh;
              background: #f8fafc;
              margin: 0;
            }
            .card-wrapper {
              display: flex;
              gap: 20px;
              flex-wrap: wrap;
            }
          </style>
          <script src="https://cdn.tailwindcss.com"></script>
        </head>
        <body>
          <div class="card-wrapper">
            ${printContent.innerHTML}
          </div>
          <script>
            setTimeout(() => {
              window.print();
              window.close();
            }, 500);
          </script>
        </body>
      </html>
    `);
    printWindow.document.close();
  };

  return (
    <div className="space-y-4">
      {/* Action Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3 bg-slate-900 text-white p-3.5 rounded-2xl border border-slate-800 shadow-sm">
        <div className="flex items-center gap-2">
          <Shield className="w-4 h-4 text-amber-400" />
          <div>
            <h4 className="text-xs font-black tracking-tight text-white">Official Staff Identification Card</h4>
            <span className="text-[10px] text-slate-400 font-mono">STAFF PASS • VERIFIED CREATIVE ENTRY</span>
          </div>
        </div>

        <div className="flex items-center gap-2">
          {canRegenerate && onRegenerate && (
            <button
              type="button"
              onClick={onRegenerate}
              className="px-3 py-1.5 bg-slate-800 hover:bg-slate-700 text-amber-400 text-xs font-bold rounded-lg border border-slate-700 flex items-center gap-1.5 transition cursor-pointer"
              title="Regenerate Card Details"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Regenerate</span>
            </button>
          )}

          <button
            type="button"
            onClick={handlePrint}
            className="px-3.5 py-1.5 bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-black rounded-lg flex items-center gap-1.5 shadow-sm transition cursor-pointer"
          >
            <Printer className="w-3.5 h-3.5" />
            <span>Print / Download ID Card</span>
          </button>
        </div>
      </div>

      {/* ID Card Display Area */}
      <div ref={printContainerRef} className="grid grid-cols-1 md:grid-cols-2 gap-6 p-2">
        
        {/* FRONT OF CARD */}
        <div className="space-y-1">
          <span className="text-[10px] font-mono font-bold text-slate-400 uppercase tracking-wider block text-center">Badge Front</span>
          
          <div className="w-full max-w-[390px] mx-auto bg-white border border-slate-300 rounded-2xl overflow-hidden shadow-xl flex flex-col min-h-[365px] relative select-none font-sans">
            {/* Header Ribbon */}
            <div className="bg-slate-950 p-3 flex items-center justify-between border-b border-amber-500/40">
              <div className="flex items-center gap-2.5">
                <img 
                  src={logoUrl} 
                  alt="Organization Logo" 
                  className="h-9 w-9 object-contain bg-white rounded-full p-0.5 border border-slate-700"
                  referrerPolicy="no-referrer"
                />
                <div>
                  <div className="text-[9px] font-black text-amber-400 tracking-wider leading-none uppercase">
                    TONYGISTS SMART TEST HUB
                  </div>
                  <div className="text-[7px] font-bold text-slate-300 leading-tight truncate max-w-[190px] mt-0.5">
                    {orgNameDisplay.toUpperCase()}
                  </div>
                </div>
              </div>

              <div className="flex flex-col items-end">
                <span className="bg-amber-500 text-slate-950 text-[7px] font-black px-2 py-0.5 rounded uppercase tracking-wider">
                  STAFF PASS
                </span>
                <span className="text-[6px] font-mono font-bold text-slate-400 mt-0.5">
                  EXP: DEC {validityYear}
                </span>
              </div>
            </div>

            {/* Main Badge Content */}
            <div className="p-3 flex-1 flex gap-3 bg-gradient-to-b from-slate-50 via-white to-slate-50">
              {/* Photo, Status & Signature on Front */}
              <div className="w-24 flex-shrink-0 flex flex-col items-center justify-between gap-1">
                {staff?.passportPhoto ? (
                  <img 
                    src={staff.passportPhoto} 
                    alt={staff.fullName || 'Staff Member'} 
                    className="w-24 h-28 object-cover rounded-xl border-2 border-slate-300 shadow-sm bg-white"
                    referrerPolicy="no-referrer"
                  />
                ) : (
                  <div className="w-24 h-28 bg-slate-200 rounded-xl border-2 border-dashed border-slate-300 flex flex-col items-center justify-center text-slate-400">
                    <User className="w-8 h-8 text-slate-400 mb-1" />
                    <span className="text-[8px] font-bold uppercase">No Photo</span>
                  </div>
                )}

                <div className={`w-full py-0.5 rounded text-[7px] font-black text-center uppercase tracking-wider border ${
                  renderSafeString(staff?.employmentStatus) === 'Active'
                    ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                    : 'bg-amber-50 text-amber-800 border-amber-200'
                }`}>
                  ✓ {renderSafeString(staff?.employmentStatus, 'ACTIVE')} STAFF
                </div>

                {/* Cardholder Signature on Front */}
                <div className="w-full bg-white/90 border border-slate-200 rounded-md p-1 flex flex-col items-center justify-center shadow-2xs">
                  {staff?.signature ? (
                    <img 
                      src={staff.signature} 
                      alt="Signature" 
                      className="h-5 max-w-full object-contain filter contrast-125"
                    />
                  ) : (
                    <div className="h-5 w-full flex items-center justify-center border-b border-dashed border-slate-300">
                      <span className="text-[6px] italic text-slate-400 font-serif">Sign to authorize</span>
                    </div>
                  )}
                  <span className="text-[5.5px] font-mono font-bold text-slate-400 uppercase tracking-tighter block mt-0.5 border-t border-slate-200 w-full text-center pt-0.5">
                    Holder Signature
                  </span>
                </div>
              </div>

              {/* Staff Details */}
              <div className="flex-1 text-slate-800 min-w-0 flex flex-col justify-between space-y-1.5">
                <div>
                  <span className="text-[6.5px] font-extrabold text-slate-400 block uppercase font-mono tracking-wider">Full Name</span>
                  <div className="font-extrabold text-slate-950 text-xs sm:text-[13px] leading-tight uppercase tracking-tight">
                    {renderSafeString(staff?.fullName, 'Staff Member')}
                  </div>
                </div>

                {/* Dedicated Staff ID Banner - Stacked layout to guarantee complete fit with zero overflow */}
                <div className="bg-amber-50/90 border border-amber-200/90 px-2 py-1 rounded-lg">
                  <span className="text-[6px] font-extrabold text-amber-800 block uppercase font-mono tracking-wider">Staff ID Number</span>
                  <span className="font-mono font-black text-amber-950 text-[10.5px] tracking-wide block leading-tight">{staffIdCode}</span>
                </div>

                <div className="grid grid-cols-2 gap-x-2 gap-y-1.5 text-[8px] font-medium pt-0.5 border-t border-slate-100">
                  <div className="min-w-0">
                    <span className="text-[6px] font-extrabold text-slate-400 block uppercase font-mono">Department</span>
                    <span className="font-bold text-slate-900 block leading-tight text-[8.5px] break-words">{renderSafeString(staff?.departmentName, 'General Staff')}</span>
                  </div>
                  <div className="min-w-0">
                    <span className="text-[6px] font-extrabold text-slate-400 block uppercase font-mono">Job Position</span>
                    <span className="font-bold text-slate-900 block leading-tight text-[8.5px] break-words">{renderSafeString(staff?.jobPosition || staff?.position, 'Teacher / Staff')}</span>
                  </div>
                  <div className="min-w-0">
                    <span className="text-[6px] font-extrabold text-slate-400 block uppercase font-mono">Rank / Grade</span>
                    <span className="font-semibold text-slate-700 block leading-tight text-[8px] break-words">{renderSafeString(staff?.rank || staff?.gradeLevel, 'Senior Staff')}</span>
                  </div>
                  <div className="min-w-0">
                    <span className="text-[6px] font-extrabold text-slate-400 block uppercase font-mono">Appointed</span>
                    <span className="font-semibold text-slate-700 block leading-tight text-[8px] font-mono">{renderSafeString(staff?.employmentDate, '2026-08-21')}</span>
                  </div>
                </div>

                {/* Scan Barcode */}
                <div className="pt-0.5">
                  <StudentBarcode value={staffIdCode} height={26} className="!p-1 !rounded-lg !bg-white border border-slate-200 shadow-2xs" />
                </div>
              </div>
            </div>

            {/* Bottom Footer Accent */}
            <div className="bg-slate-900 px-3 py-1 flex items-center justify-between text-[7px] text-slate-400 border-t border-slate-800">
              <span className="font-mono">VERIFIED BY TONYGISTS SMART TEST HUB REGISTRY</span>
              <span className="font-black text-amber-400">AUTHENTIC PASS</span>
            </div>
          </div>
        </div>

        {/* BACK OF CARD */}
        <div className="space-y-1">
          <span className="text-[10px] font-mono font-bold text-slate-400 uppercase tracking-wider block text-center">Badge Back</span>
          
          <div className="w-full max-w-[390px] mx-auto bg-slate-950 border border-slate-800 rounded-2xl overflow-hidden shadow-xl flex flex-col min-h-[365px] relative select-none font-sans text-slate-200">
            {/* Header */}
            <div className="bg-slate-900 p-3 border-b border-slate-800 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Building2 className="w-4 h-4 text-amber-400" />
                <span className="text-[9px] font-black text-white uppercase tracking-wider">OFFICIAL TERMS & SECURITY</span>
              </div>
              <span className="text-[7px] font-mono text-slate-400">NON-TRANSFERABLE</span>
            </div>

            {/* Terms Body */}
            <div className="p-4 flex-1 space-y-3 text-[9px] leading-relaxed text-slate-300">
              <p>
                1. This card is the property of <strong className="text-white">{orgNameDisplay}</strong> and must be worn or displayed at all times while on official duty or school premises.
              </p>
              <p>
                2. If found, please return to the nearest Registry Office or contact support at <strong className="text-amber-400">tonygiststv@tonygistsmail.name.ng</strong>, <strong className="text-amber-400">tony@tonygists.name.ng</strong>, or <strong className="text-amber-400">tonygists@gmail.com</strong>.
              </p>
              
              <div className="bg-slate-900/80 p-2.5 rounded-xl border border-slate-800 space-y-1">
                <div className="flex justify-between items-center text-[8px] text-slate-400 font-mono">
                  <span>Card ID: {staffIdCode}</span>
                  <span>Security: 256-BIT QR</span>
                </div>
                <div className="text-[8px] text-slate-300">
                  <span className="text-slate-400">Email:</span> {renderSafeString(staff?.email)}
                </div>
                {staff?.phone && (
                  <div className="text-[8px] text-slate-300">
                    <span className="text-slate-400">Contact:</span> {renderSafeString(staff?.phone)}
                  </div>
                )}
                {staff?.bloodGroup && (
                  <div className="text-[8px] text-slate-300">
                    <span className="text-slate-400">Blood Group:</span> <span className="font-bold text-amber-400">{renderSafeString(staff?.bloodGroup)}</span>
                  </div>
                )}
                {(staff?.emergencyContactName || staff?.emergencyContactPhone) && (
                  <div className="text-[8px] text-slate-300">
                    <span className="text-slate-400">Emergency:</span> {renderSafeString(staff?.emergencyContactName)} {staff?.emergencyContactPhone ? `(${renderSafeString(staff?.emergencyContactPhone)})` : ''}
                  </div>
                )}
              </div>
            </div>

            {/* Dual Signature Section on Card Back */}
            <div className="p-2.5 bg-slate-900 border-t border-slate-800 grid grid-cols-2 gap-2 items-end">
              {/* Staff / Cardholder Signature */}
              <div className="text-center bg-slate-950/60 p-1.5 rounded-lg border border-slate-800 flex flex-col items-center justify-between min-h-[46px]">
                {staff?.signature ? (
                  <img 
                    src={staff.signature} 
                    alt="Cardholder Signature" 
                    className="h-6 max-w-full object-contain filter invert opacity-90 brightness-200"
                  />
                ) : (
                  <div className="h-6 w-full flex items-center justify-center">
                    <span className="font-serif italic text-slate-500 text-[9px] truncate max-w-full">
                      {renderSafeString(staff?.fullName, 'Staff Member')}
                    </span>
                  </div>
                )}
                <div className="text-[6px] font-mono text-slate-400 uppercase tracking-widest border-t border-slate-700 w-full pt-0.5 mt-0.5 text-center">
                  Cardholder Signature
                </div>
              </div>

              {/* Authorized Signatory & Official Seal */}
              <div className="text-center bg-slate-950/60 p-1.5 rounded-lg border border-slate-800 flex flex-col items-center justify-between min-h-[46px]">
                <div className="font-serif italic text-amber-400 text-[11px] tracking-wider leading-tight flex items-center justify-center gap-1">
                  <span>Tony Gists Admin</span>
                </div>
                <div className="text-[6px] font-mono text-slate-400 uppercase tracking-widest border-t border-slate-700 w-full pt-0.5 mt-0.5 flex items-center justify-between px-1">
                  <span>Authorized</span>
                  <span className="text-emerald-400 font-bold">✓ SEALED</span>
                </div>
              </div>
            </div>
          </div>
        </div>

      </div>
    </div>
  );
};

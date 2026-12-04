import React, { useState, useEffect } from 'react';
import { 
  Video, 
  Search, 
  Calendar, 
  Clock, 
  Users, 
  Download, 
  Eye, 
  Trash2, 
  Lock, 
  Unlock, 
  Filter, 
  School as SchoolIcon, 
  History, 
  ShieldCheck, 
  AlertTriangle 
} from 'lucide-react';
import { 
  collection, 
  onSnapshot, 
  doc, 
  updateDoc, 
  deleteDoc,
  db 
} from '../../firebase';
import { LiveClassroom, School as SchoolType } from '../../types';
import { 
  getStoredClassrooms, 
  getStoredTombstones,
  isSimulationClassroom,
  updateClassroomFields, 
  removeClassroom 
} from '../../services/classroomStorage';
import { jsPDF } from 'jspdf';

interface AdminClassroomMonitorProps {
  adminUser: {
    uid: string;
    email: string;
    role: string;
    schoolId?: string;
  };
  schools?: SchoolType[];
  onSuperviseClassroom: (classroomId: string) => void;
}

export const AdminClassroomMonitor: React.FC<AdminClassroomMonitorProps> = ({
  adminUser,
  schools = [],
  onSuperviseClassroom
}) => {
  const [classrooms, setClassrooms] = useState<LiveClassroom[]>([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedSchoolId, setSelectedSchoolId] = useState<string>(adminUser.schoolId || 'all');
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [loading, setLoading] = useState(true);

  const isSuperAdmin = adminUser.role === 'super_admin' || adminUser.role === 'admin';

  useEffect(() => {
    const filterAndSort = (rawList: LiveClassroom[]) => {
      const tombstones = getStoredTombstones();
      const tombstoneIds = new Set(tombstones.map(t => t.classroomId));

      const list = rawList.filter(data => {
        if (!data) return false;
        if (isSimulationClassroom(data)) return false;
        if (data.isDeleted || data.status === 'deleted') return false;
        if (tombstoneIds.has(data.id) || tombstoneIds.has(data.classroomId || '')) return false;
        return isSuperAdmin || !adminUser.schoolId || data.schoolId === adminUser.schoolId;
      });
      list.sort((a, b) => (b.date + b.startTime).localeCompare(a.date + a.startTime));
      return list;
    };

    const initial = filterAndSort(getStoredClassrooms());
    if (initial.length > 0) {
      setClassrooms(initial);
      setLoading(false);
    }

    const handleLocalUpdate = () => {
      setClassrooms(filterAndSort(getStoredClassrooms()));
    };
    window.addEventListener('tg_classrooms_updated', handleLocalUpdate);

    const unsub = onSnapshot(collection(db, 'classrooms'), (snapshot) => {
      const allCloudCls: LiveClassroom[] = [];
      snapshot.forEach((d) => {
        allCloudCls.push({ id: d.id, ...d.data() } as LiveClassroom);
      });

      const localStored = getStoredClassrooms();
      const mergedMap = new Map<string, LiveClassroom>();
      localStored.forEach(item => mergedMap.set(item.id, item));
      allCloudCls.forEach(item => mergedMap.set(item.id, item));
      const combined = Array.from(mergedMap.values());

      try {
        localStorage.setItem('tg_virtual_classrooms_v1', JSON.stringify(combined));
      } catch (e) {}

      setClassrooms(filterAndSort(combined));
      setLoading(false);
    }, (err) => {
      console.warn('Admin classrooms listener error (using local cache):', err);
      setLoading(false);
    });

    return () => {
      window.removeEventListener('tg_classrooms_updated', handleLocalUpdate);
      unsub();
    };
  }, [adminUser.schoolId, isSuperAdmin]);

  // Actions
  const handleTerminateSession = async (cls: LiveClassroom) => {
    if (window.confirm(`Are you sure you want to forcibly end session: "${cls.title}"?`)) {
      await updateClassroomFields(cls.id, {
        status: 'ended',
        actualEndTime: new Date().toISOString()
      });
    }
  };

  const handleDeleteSession = async (cls: LiveClassroom) => {
    if (window.confirm(`Permanently delete classroom record for "${cls.title}"?`)) {
      await removeClassroom(cls.id, cls.code || cls.classroomCode, cls.title, adminUser.email);
    }
  };

  const handleToggleLock = async (cls: LiveClassroom) => {
    await updateClassroomFields(cls.id, { isLocked: !cls.isLocked });
  };

  // Export Comprehensive PDF Audit Report
  const handleExportAuditPDF = () => {
    const docPdf = new jsPDF();
    docPdf.setFont('Helvetica', 'bold');
    docPdf.setFontSize(16);
    docPdf.setTextColor(15, 23, 42);
    docPdf.text('TONYGISTS SMART TEST HUB — VIRTUAL CLASSROOM AUDIT LOG', 14, 20);

    docPdf.setFontSize(10);
    docPdf.setFont('Helvetica', 'normal');
    docPdf.setTextColor(100, 116, 139);
    docPdf.text(`Generated: ${new Date().toLocaleString()} | Total Sessions: ${classrooms.length}`, 14, 28);

    docPdf.setDrawColor(226, 232, 240);
    docPdf.line(14, 32, 196, 32);

    let y = 40;
    docPdf.setFont('Helvetica', 'bold');
    docPdf.setFontSize(9);
    docPdf.setTextColor(15, 23, 42);
    docPdf.text('Code', 14, y);
    docPdf.text('Title & Subject', 38, y);
    docPdf.text('Host Instructor', 98, y);
    docPdf.text('Date/Time', 145, y);
    docPdf.text('Status', 180, y);

    y += 6;

    classrooms.forEach((cls) => {
      if (y > 270) {
        docPdf.addPage();
        y = 20;
      }
      docPdf.setFont('Helvetica', 'normal');
      docPdf.setFontSize(8);
      docPdf.setTextColor(51, 65, 85);
      docPdf.text(cls.code || 'N/A', 14, y);
      docPdf.text(`${cls.title} (${cls.subject})`.substring(0, 32), 38, y);
      docPdf.text(`${cls.staffName}`.substring(0, 24), 98, y);
      docPdf.text(`${cls.date} ${cls.startTime}`, 145, y);
      docPdf.text(cls.status.toUpperCase(), 180, y);
      y += 7;
    });

    docPdf.save(`Classroom_Audit_Report_${new Date().toISOString().slice(0, 10)}.pdf`);
  };

  // Filtered
  const filtered = classrooms.filter((cls) => {
    const matchSearch = !searchQuery || 
      cls.title.toLowerCase().includes(searchQuery.toLowerCase()) ||
      cls.subject.toLowerCase().includes(searchQuery.toLowerCase()) ||
      cls.code.toLowerCase().includes(searchQuery.toLowerCase()) ||
      cls.staffName?.toLowerCase().includes(searchQuery.toLowerCase());

    const matchSchool = selectedSchoolId === 'all' || cls.schoolId === selectedSchoolId;
    const matchStatus = statusFilter === 'all' || cls.status === statusFilter;

    return matchSearch && matchSchool && matchStatus;
  });

  const liveCount = classrooms.filter(c => c.status === 'live').length;
  const totalCount = classrooms.length;
  const totalCompleted = classrooms.filter(c => c.status === 'ended').length;

  return (
    <div className="space-y-6" id="admin-classroom-monitor">
      
      {/* 1. HEADER & ACTIONS */}
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 bg-slate-900 text-white p-6 rounded-2xl border border-slate-800 shadow-md">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <Video className="w-6 h-6 text-indigo-400" />
            <h1 className="text-xl font-extrabold tracking-tight">Institutional Virtual Classroom Supervision</h1>
          </div>
          <p className="text-xs text-slate-400">
            Monitor active broadcasts across campuses, supervise live lectures as observer, review attendance analytics, and inspect class logs.
          </p>
        </div>

        <button
          type="button"
          onClick={handleExportAuditPDF}
          className="px-4 py-2 bg-indigo-600 hover:bg-indigo-500 text-white font-extrabold text-xs rounded-xl flex items-center gap-2 shadow-sm transition-all cursor-pointer"
        >
          <Download className="w-4 h-4" />
          <span>Export Audit PDF</span>
        </button>
      </div>

      {/* 2. STATS ROW */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-xs space-y-1">
          <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider font-mono">Total Classes Scheduled</span>
          <p className="text-2xl font-black text-slate-900">{totalCount}</p>
        </div>

        <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-xs space-y-1">
          <span className="text-[10px] font-bold text-red-600 uppercase tracking-wider font-mono flex items-center gap-1">
            <span className="w-1.5 h-1.5 rounded-full bg-red-500 animate-ping"></span>
            <span>Live Broadcasts Active</span>
          </span>
          <p className="text-2xl font-black text-red-600">{liveCount}</p>
        </div>

        <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-xs space-y-1">
          <span className="text-[10px] font-bold text-emerald-600 uppercase tracking-wider font-mono">Completed &amp; Archived</span>
          <p className="text-2xl font-black text-emerald-600">{totalCompleted}</p>
        </div>
      </div>

      {/* 3. SEARCH & FILTERS */}
      <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 bg-white p-3.5 rounded-xl border border-slate-200 shadow-2xs">
        <div className="relative flex-1 max-w-md">
          <Search className="absolute left-3 top-2.5 h-3.5 w-3.5 text-slate-400" />
          <input
            type="text"
            placeholder="Search by code, title, staff, or subject..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="w-full pl-9 pr-3 py-2 border border-slate-200 rounded-lg text-xs focus:ring-1 focus:ring-slate-900 focus:outline-none"
          />
        </div>

        <div className="flex items-center gap-2">
          {isSuperAdmin && schools.length > 0 && (
            <select
              value={selectedSchoolId}
              onChange={(e) => setSelectedSchoolId(e.target.value)}
              className="border border-slate-200 rounded-lg text-xs py-2 px-3 bg-white focus:outline-none focus:ring-1 focus:ring-slate-900 cursor-pointer"
            >
              <option value="all">All Schools / Campuses</option>
              {schools.map(s => (
                <option key={s.id} value={s.id}>{s.name}</option>
              ))}
            </select>
          )}

          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="border border-slate-200 rounded-lg text-xs py-2 px-3 bg-white focus:outline-none focus:ring-1 focus:ring-slate-900 cursor-pointer"
          >
            <option value="all">All Statuses</option>
            <option value="live">Live Now</option>
            <option value="scheduled">Scheduled</option>
            <option value="ended">Ended</option>
          </select>
        </div>
      </div>

      {/* 4. CLASSROOM MONITOR TABLE */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 border-b border-slate-200 text-slate-500 font-bold uppercase tracking-wider text-[10px] font-mono">
              <tr>
                <th className="py-3.5 px-4">Code</th>
                <th className="py-3.5 px-4">Classroom &amp; Subject</th>
                <th className="py-3.5 px-4">Host Staff</th>
                <th className="py-3.5 px-4">School</th>
                <th className="py-3.5 px-4">Date &amp; Time</th>
                <th className="py-3.5 px-4">Status</th>
                <th className="py-3.5 px-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-150">
              {filtered.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-12 text-center text-slate-400 font-mono">
                    No classroom sessions found matching the query.
                  </td>
                </tr>
              ) : (
                filtered.map((cls) => {
                  const isLive = cls.status === 'live' || cls.status === 'paused';
                  return (
                    <tr key={cls.id} className="hover:bg-slate-50/80 transition-colors">
                      <td className="py-3.5 px-4 font-mono font-bold text-slate-900">
                        {cls.code}
                      </td>
                      <td className="py-3.5 px-4">
                        <div className="font-bold text-slate-900">{cls.title}</div>
                        <div className="text-[11px] text-slate-500 font-sans">{cls.subject} • {cls.level}</div>
                      </td>
                      <td className="py-3.5 px-4">
                        <div className="font-semibold text-slate-800">{cls.staffName}</div>
                        <div className="text-[10px] text-slate-400 font-mono">{cls.staffEmail}</div>
                      </td>
                      <td className="py-3.5 px-4 text-slate-600 font-medium">
                        {cls.schoolName || 'Default School'}
                      </td>
                      <td className="py-3.5 px-4 font-mono text-[11px] text-slate-600">
                        {cls.date} at {cls.startTime}
                      </td>
                      <td className="py-3.5 px-4">
                        {isLive ? (
                          <span className="text-[9px] font-black font-mono px-2 py-0.5 rounded-full bg-red-100 text-red-700 flex items-center gap-1 w-fit uppercase">
                            <span className="w-1.5 h-1.5 rounded-full bg-red-500 animate-ping"></span>
                            <span>Live Now</span>
                          </span>
                        ) : (
                          <span className={`text-[9px] font-black font-mono px-2 py-0.5 rounded-full uppercase ${
                            cls.status === 'ended' ? 'bg-slate-100 text-slate-600' : 'bg-indigo-50 text-indigo-700'
                          }`}>
                            {cls.status}
                          </span>
                        )}
                      </td>
                      <td className="py-3.5 px-4 text-right space-x-1.5">
                        {/* Observer Supervise */}
                        <button
                          type="button"
                          onClick={() => onSuperviseClassroom(cls.id)}
                          className="px-2.5 py-1.5 bg-slate-900 hover:bg-slate-800 text-white rounded-lg text-xs font-bold inline-flex items-center gap-1 cursor-pointer"
                          title="Enter as Supervisor"
                        >
                          <Eye className="w-3 h-3" />
                          <span>Observe</span>
                        </button>

                        {/* Lock / Unlock */}
                        <button
                          type="button"
                          onClick={() => handleToggleLock(cls)}
                          className="p-1.5 bg-white border border-slate-200 hover:bg-slate-50 text-slate-700 rounded-lg cursor-pointer"
                          title={cls.isLocked ? 'Unlock Room' : 'Lock Room'}
                        >
                          {cls.isLocked ? <Lock className="w-3.5 h-3.5 text-rose-500" /> : <Unlock className="w-3.5 h-3.5" />}
                        </button>

                        {/* Terminate Session if live */}
                        {isLive && (
                          <button
                            type="button"
                            onClick={() => handleTerminateSession(cls)}
                            className="px-2.5 py-1.5 bg-rose-600 hover:bg-rose-700 text-white rounded-lg text-xs font-bold inline-flex items-center gap-1 cursor-pointer"
                            title="Forcibly End Broadcast"
                          >
                            <span>End</span>
                          </button>
                        )}

                        {/* Delete Session */}
                        <button
                          type="button"
                          onClick={() => handleDeleteSession(cls)}
                          className="p-1.5 bg-white border border-rose-200 hover:bg-rose-50 text-rose-600 rounded-lg cursor-pointer"
                          title="Delete Record"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

    </div>
  );
};

import React, { useState, useEffect, useCallback } from 'react';
import {
  Video,
  Search,
  Download,
  Eye,
  Trash2,
  Lock,
  Unlock,
  RefreshCw,
  Copy,
  Check,
  ExternalLink,
  Users,
  Radio
} from 'lucide-react';
import { collection, onSnapshot, db } from '../../firebase';
import { LiveClassroom, School as SchoolType } from '../../types';
import {
  fetchClassroomsAnalytics,
  getStoredClassrooms,
  getStoredTombstones,
  isSimulationClassroom,
  updateClassroomFields,
  removeClassroom
} from '../../services/classroomStorage';
import {
  buildClassroomJoinUrl,
  isClassroomLiveStatus,
  isClassroomEndedStatus,
  normalizeClassroomRecord
} from '../../utils/classroomHelpers';
import { navigateTo } from '../../utils/router';
import { jsPDF } from 'jspdf';

interface AdminClassroomMonitorProps {
  adminUser: {
    uid: string;
    email: string;
    role: string;
    schoolId?: string;
  };
  schools?: SchoolType[];
  onSuperviseClassroom?: (classroomId: string) => void;
}

export const AdminClassroomMonitor: React.FC<AdminClassroomMonitorProps> = ({
  adminUser,
  schools = [],
  onSuperviseClassroom
}) => {
  const [classrooms, setClassrooms] = useState<LiveClassroom[]>([]);
  const [serverTotals, setServerTotals] = useState<{
    total: number;
    liveNow: number;
    scheduled: number;
    completed: number;
    totalParticipants: number;
  } | null>(null);
  const [realtimeConfigured, setRealtimeConfigured] = useState<boolean | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedSchoolId, setSelectedSchoolId] = useState<string>(adminUser.schoolId || 'all');
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const isSuperAdmin = adminUser.role === 'super_admin' || adminUser.role === 'admin' || !adminUser.schoolId;

  const filterAndNormalize = useCallback((rawList: any[]) => {
    const tombstones = getStoredTombstones();
    const tombstoneIds = new Set(tombstones.map((t) => t.classroomId));
    const merged = new Map<string, LiveClassroom>();

    for (const raw of rawList) {
      const norm = normalizeClassroomRecord(raw) as LiveClassroom | null;
      if (!norm) continue;
      if (isSimulationClassroom(norm)) continue;
      if (norm.isDeleted || norm.status === 'deleted') continue;
      if (tombstoneIds.has(norm.id) || tombstoneIds.has(norm.classroomId || '')) continue;
      if (!isSuperAdmin && adminUser.schoolId && norm.schoolId && norm.schoolId !== adminUser.schoolId) continue;

      const prev = merged.get(norm.id);
      if (!prev) {
        merged.set(norm.id, norm);
      } else {
        const connectedCount =
          typeof (norm as any).connectedCount === 'number'
            ? (norm as any).connectedCount
            : (prev as any).connectedCount || 0;
        const newer = String(norm.updatedAt || '') >= String(prev.updatedAt || '') ? norm : prev;
        merged.set(norm.id, { ...prev, ...norm, ...newer, connectedCount } as any);
      }
    }

    const list = Array.from(merged.values());
    list.sort((a, b) => {
      const aLive = isClassroomLiveStatus(a.status) ? 1 : 0;
      const bLive = isClassroomLiveStatus(b.status) ? 1 : 0;
      if (aLive !== bLive) return bLive - aLive;
      return String(b.actualStartTime || b.scheduledAt || `${b.date} ${b.startTime}`).localeCompare(
        String(a.actualStartTime || a.scheduledAt || `${a.date} ${a.startTime}`)
      );
    });
    return list;
  }, [adminUser.schoolId, isSuperAdmin]);

  const loadFromServerAnalytics = useCallback(async (isManual = false) => {
    if (isManual) setRefreshing(true);
    try {
      const analytics = await fetchClassroomsAnalytics(selectedSchoolId);
      if (analytics) {
        setRealtimeConfigured(Boolean(analytics.realtimeConfigured));
        setServerTotals({
          total: analytics.total,
          liveNow: analytics.liveNow,
          scheduled: analytics.scheduled,
          completed: analytics.completed,
          totalParticipants: analytics.totalParticipants
        });

        setClassrooms((prev) => {
          const combined = filterAndNormalize([...prev, ...getStoredClassrooms(), ...analytics.classrooms]);
          try {
            localStorage.setItem('tg_virtual_classrooms_v1', JSON.stringify(combined));
          } catch {}
          return combined;
        });
      }
    } finally {
      setLoading(false);
      if (isManual) setRefreshing(false);
    }
  }, [selectedSchoolId, filterAndNormalize]);

  useEffect(() => {
    const initial = filterAndNormalize(getStoredClassrooms());
    if (initial.length > 0) {
      setClassrooms(initial);
      setLoading(false);
    }

    void loadFromServerAnalytics(false);

    const handleLocalUpdate = () => {
      setClassrooms((prev) => filterAndNormalize([...prev, ...getStoredClassrooms()]));
      void loadFromServerAnalytics(false);
    };
    window.addEventListener('tg_classrooms_updated', handleLocalUpdate);

    // Live server refresh every 15s while tab is visible
    const interval = setInterval(() => {
      if (document.visibilityState === 'visible') {
        void loadFromServerAnalytics(false);
      }
    }, 15_000);

    // Real-time Firestore mirror merge
    const unsub = onSnapshot(
      collection(db, 'classrooms'),
      (snapshot) => {
        const allCloudCls: LiveClassroom[] = [];
        snapshot.forEach((d) => {
          allCloudCls.push({ id: d.id, ...d.data() } as LiveClassroom);
        });
        setClassrooms((prev) => filterAndNormalize([...prev, ...getStoredClassrooms(), ...allCloudCls]));
        setLoading(false);
      },
      (err) => {
        console.warn('Admin classrooms listener warning (using server/local data):', err);
        setLoading(false);
      }
    );

    return () => {
      window.removeEventListener('tg_classrooms_updated', handleLocalUpdate);
      clearInterval(interval);
      unsub();
    };
  }, [selectedSchoolId, filterAndNormalize, loadFromServerAnalytics]);

  const handleObserve = (clsId: string) => {
    if (typeof onSuperviseClassroom === 'function') {
      onSuperviseClassroom(clsId);
    } else {
      navigateTo(`/classroom/${encodeURIComponent(clsId)}`);
    }
  };

  const handleCopyJoinLink = async (cls: LiveClassroom) => {
    const url = buildClassroomJoinUrl(window.location.origin, { id: cls.id, code: cls.code });
    try {
      await navigator.clipboard.writeText(url);
      setCopiedId(cls.id);
      setTimeout(() => setCopiedId((prev) => (prev === cls.id ? null : prev)), 2000);
    } catch {}
  };

  const handleTerminateSession = async (cls: LiveClassroom) => {
    if (window.confirm(`Are you sure you want to forcibly end session: "${cls.title}"?`)) {
      await updateClassroomFields(cls.id, {
        status: 'ended',
        actualEndTime: new Date().toISOString()
      });
      await loadFromServerAnalytics(false);
    }
  };

  const handleDeleteSession = async (cls: LiveClassroom) => {
    if (window.confirm(`Permanently delete classroom record for "${cls.title}"?`)) {
      await removeClassroom(cls.id, cls.code || cls.classroomCode, cls.title, adminUser.email);
      setClassrooms((prev) => prev.filter((c) => c.id !== cls.id));
      await loadFromServerAnalytics(false);
    }
  };

  const handleToggleLock = async (cls: LiveClassroom) => {
    await updateClassroomFields(cls.id, { isLocked: !cls.isLocked });
    await loadFromServerAnalytics(false);
  };

  const handleExportAuditPDF = () => {
    const docPdf = new jsPDF();
    docPdf.setFont('Helvetica', 'bold');
    docPdf.setFontSize(15);
    docPdf.setTextColor(15, 23, 42);
    docPdf.text('TONYGISTS SMART TEST HUB — VIRTUAL CLASSROOM AUDIT LOG', 14, 20);

    docPdf.setFontSize(9);
    docPdf.setFont('Helvetica', 'normal');
    docPdf.setTextColor(100, 116, 139);
    docPdf.text(`Generated: ${new Date().toLocaleString()} | Total Sessions: ${classrooms.length}`, 14, 27);

    docPdf.setDrawColor(226, 232, 240);
    docPdf.line(14, 31, 196, 31);

    let y = 39;
    docPdf.setFont('Helvetica', 'bold');
    docPdf.setFontSize(8);
    docPdf.setTextColor(15, 23, 42);
    docPdf.text('ID / Code', 14, y);
    docPdf.text('Title & Topic', 44, y);
    docPdf.text('Teacher', 102, y);
    docPdf.text('Scheduled / Start', 138, y);
    docPdf.text('Status', 175, y);

    y += 6;

    classrooms.forEach((cls) => {
      if (y > 272) {
        docPdf.addPage();
        y = 20;
      }
      docPdf.setFont('Helvetica', 'normal');
      docPdf.setFontSize(7.5);
      docPdf.setTextColor(51, 65, 85);
      docPdf.text(`${cls.code || cls.id}`.substring(0, 18), 14, y);
      docPdf.text(`${cls.title}${cls.topic ? ` — ${cls.topic}` : ''}`.substring(0, 34), 44, y);
      docPdf.text(`${cls.staffName || 'Instructor'}`.substring(0, 20), 102, y);
      docPdf.text(`${cls.date || ''} ${cls.startTime || ''}`.trim().substring(0, 22), 138, y);
      docPdf.text(String(cls.status || '').toUpperCase(), 175, y);
      y += 6.5;
    });

    docPdf.save(`Classroom_Audit_Report_${new Date().toISOString().slice(0, 10)}.pdf`);
  };

  // Filtered rows
  const filtered = classrooms.filter((cls) => {
    const q = searchQuery.trim().toLowerCase();
    const matchSearch =
      !q ||
      cls.id?.toLowerCase().includes(q) ||
      cls.title?.toLowerCase().includes(q) ||
      cls.topic?.toLowerCase().includes(q) ||
      cls.subject?.toLowerCase().includes(q) ||
      cls.code?.toLowerCase().includes(q) ||
      cls.staffName?.toLowerCase().includes(q) ||
      cls.schoolName?.toLowerCase().includes(q);

    const matchSchool = selectedSchoolId === 'all' || cls.schoolId === selectedSchoolId;
    const matchStatus =
      statusFilter === 'all' ||
      (statusFilter === 'live' && isClassroomLiveStatus(cls.status)) ||
      (statusFilter === 'ended' && isClassroomEndedStatus(cls.status)) ||
      cls.status === statusFilter;

    return matchSearch && matchSchool && matchStatus;
  });

  // Authoritative counts (merged view always reflects live + active + paused accurately)
  const localLiveCount = classrooms.filter((c) => isClassroomLiveStatus(c.status)).length;
  const localScheduledCount = classrooms.filter((c) => c.status === 'scheduled').length;
  const localCompletedCount = classrooms.filter((c) => isClassroomEndedStatus(c.status)).length;
  const localParticipantsSum = classrooms
    .filter((c) => isClassroomLiveStatus(c.status))
    .reduce((sum, c) => sum + Number((c as any).connectedCount || 0), 0);

  const totalCount = Math.max(classrooms.length, serverTotals?.total || 0);
  const liveCount = Math.max(localLiveCount, serverTotals?.liveNow || 0);
  const scheduledCount = Math.max(localScheduledCount, serverTotals?.scheduled || 0);
  const totalCompleted = Math.max(localCompletedCount, serverTotals?.completed || 0);
  const liveParticipantsCount = Math.max(localParticipantsSum, serverTotals?.totalParticipants || 0);

  return (
    <div className="space-y-6" id="admin-classroom-monitor">
      {/* 1. HEADER & ACTIONS */}
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 bg-slate-900 text-white p-6 rounded-2xl border border-slate-800 shadow-md">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <Video className="w-6 h-6 text-indigo-400" />
            <h1 className="text-xl font-extrabold tracking-tight">Institutional Virtual Classroom Supervision</h1>
            {realtimeConfigured !== null && (
              <span
                className={`text-[10px] font-mono font-bold px-2.5 py-0.5 rounded-full border ${
                  realtimeConfigured
                    ? 'bg-emerald-950/90 border-emerald-700 text-emerald-300'
                    : 'bg-amber-950/90 border-amber-700 text-amber-300'
                }`}
              >
                {realtimeConfigured ? 'Cloudflare Realtime Active' : 'Cloudflare Realtime Setup Needed'}
              </span>
            )}
          </div>
          <p className="text-xs text-slate-400">
            Monitor active broadcasts across campuses, supervise live lectures, inspect connected participant counts, and manage classroom access.
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => void loadFromServerAnalytics(true)}
            disabled={refreshing}
            className="px-3 py-2 bg-slate-800 hover:bg-slate-700 text-slate-100 font-bold text-xs rounded-xl flex items-center gap-1.5 border border-slate-700 cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </button>
          <button
            type="button"
            onClick={handleExportAuditPDF}
            className="px-4 py-2 bg-indigo-600 hover:bg-indigo-500 text-white font-extrabold text-xs rounded-xl flex items-center gap-2 shadow-sm transition-all cursor-pointer"
          >
            <Download className="w-4 h-4" />
            <span>Export Audit PDF</span>
          </button>
        </div>
      </div>

      {/* 2. AUTHORITATIVE STATS ROW (4 KPI Cards) */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-xs space-y-1">
          <span className="text-[10px] font-bold text-slate-500 uppercase tracking-wider font-mono">Total Classrooms</span>
          <p className="text-2xl font-black text-slate-900">{totalCount}</p>
        </div>

        <div className="bg-white p-4 rounded-xl border border-red-200/80 shadow-xs space-y-1">
          <span className="text-[10px] font-bold text-red-600 uppercase tracking-wider font-mono flex items-center gap-1.5">
            <Radio className="w-3.5 h-3.5 animate-pulse" />
            <span>Live Now</span>
          </span>
          <div className="flex items-baseline justify-between gap-2">
            <p className="text-2xl font-black text-red-600">{liveCount}</p>
            <span className="text-[11px] font-semibold text-slate-500 inline-flex items-center gap-1">
              <Users className="w-3 h-3" />
              {liveParticipantsCount} connected
            </span>
          </div>
        </div>

        <div className="bg-white p-4 rounded-xl border border-indigo-200/80 shadow-xs space-y-1">
          <span className="text-[10px] font-bold text-indigo-600 uppercase tracking-wider font-mono">Scheduled</span>
          <p className="text-2xl font-black text-indigo-600">{scheduledCount}</p>
        </div>

        <div className="bg-white p-4 rounded-xl border border-emerald-200/80 shadow-xs space-y-1">
          <span className="text-[10px] font-bold text-emerald-600 uppercase tracking-wider font-mono">Completed</span>
          <p className="text-2xl font-black text-emerald-600">{totalCompleted}</p>
        </div>
      </div>

      {/* 3. SEARCH & FILTERS */}
      <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 bg-white p-3.5 rounded-xl border border-slate-200 shadow-2xs">
        <div className="relative flex-1 max-w-md">
          <Search className="absolute left-3 top-2.5 h-3.5 w-3.5 text-slate-400" />
          <input
            type="text"
            placeholder="Search by ID, code, topic, title, teacher, or school..."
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
              {schools.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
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
            <option value="ended">Completed</option>
            <option value="cancelled">Cancelled</option>
          </select>
        </div>
      </div>

      {/* 4. CLASSROOM MONITOR TABLE */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs min-w-[980px]">
            <thead className="bg-slate-50 border-b border-slate-200 text-slate-500 font-bold uppercase tracking-wider text-[10px] font-mono">
              <tr>
                <th className="py-3.5 px-4">ID &amp; Code</th>
                <th className="py-3.5 px-4">Topic &amp; Subject</th>
                <th className="py-3.5 px-4">Teacher</th>
                <th className="py-3.5 px-4">School</th>
                <th className="py-3.5 px-4">Scheduled / Start</th>
                <th className="py-3.5 px-4">Status</th>
                <th className="py-3.5 px-4">Connected</th>
                <th className="py-3.5 px-4">Joining Link</th>
                <th className="py-3.5 px-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-150">
              {loading && filtered.length === 0 ? (
                <tr>
                  <td colSpan={9} className="py-12 text-center text-slate-400 font-mono">
                    Loading live classroom telemetry...
                  </td>
                </tr>
              ) : filtered.length === 0 ? (
                <tr>
                  <td colSpan={9} className="py-12 text-center text-slate-400 font-mono">
                    No classroom sessions found matching the current filter.
                  </td>
                </tr>
              ) : (
                filtered.map((cls) => {
                  const isLive = isClassroomLiveStatus(cls.status);
                  const joinUrl = buildClassroomJoinUrl(window.location.origin, { id: cls.id, code: cls.code });
                  const actualStartLabel = cls.actualStartTime
                    ? new Date(cls.actualStartTime).toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })
                    : null;
                  return (
                    <tr key={cls.id} className="hover:bg-slate-50/80 transition-colors">
                      <td className="py-3.5 px-4 font-mono">
                        <div className="font-bold text-slate-900">{cls.id}</div>
                        <div className="text-[10px] text-indigo-600 font-semibold">{cls.code}</div>
                      </td>
                      <td className="py-3.5 px-4">
                        <div className="font-bold text-slate-900">{cls.title}</div>
                        <div className="text-[11px] text-slate-500">
                          {cls.topic ? `${cls.topic} • ` : ''}
                          {cls.subject} ({cls.level})
                        </div>
                      </td>
                      <td className="py-3.5 px-4">
                        <div className="font-semibold text-slate-800">{cls.staffName}</div>
                        <div className="text-[10px] text-slate-400 font-mono">{cls.staffEmail}</div>
                      </td>
                      <td className="py-3.5 px-4 text-slate-600 font-medium">
                        {cls.schoolName || 'Tonygists Smart Test Hub'}
                      </td>
                      <td className="py-3.5 px-4 font-mono text-[11px] text-slate-600">
                        <div>{cls.date || '—'} {cls.startTime || ''}</div>
                        {actualStartLabel && (
                          <div className="text-[10px] text-emerald-700 font-semibold">Started: {actualStartLabel}</div>
                        )}
                      </td>
                      <td className="py-3.5 px-4">
                        {isLive ? (
                          <span className="text-[9px] font-black font-mono px-2 py-0.5 rounded-full bg-red-100 text-red-700 inline-flex items-center gap-1 uppercase">
                            <span className="w-1.5 h-1.5 rounded-full bg-red-500 animate-ping"></span>
                            <span>{cls.status === 'paused' ? 'Paused' : 'Live Now'}</span>
                          </span>
                        ) : (
                          <span
                            className={`text-[9px] font-black font-mono px-2 py-0.5 rounded-full uppercase ${
                              isClassroomEndedStatus(cls.status)
                                ? 'bg-emerald-50 text-emerald-700'
                                : cls.status === 'cancelled'
                                ? 'bg-slate-200 text-slate-700'
                                : 'bg-indigo-50 text-indigo-700'
                            }`}
                          >
                            {isClassroomEndedStatus(cls.status) ? 'Completed' : cls.status}
                          </span>
                        )}
                      </td>
                      <td className="py-3.5 px-4 font-mono font-bold text-slate-800">
                        <span className="inline-flex items-center gap-1">
                          <Users className="w-3.5 h-3.5 text-slate-400" />
                          {Number((cls as any).connectedCount || 0)}
                        </span>
                      </td>
                      <td className="py-3.5 px-4">
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => void handleCopyJoinLink(cls)}
                            className="px-2 py-1 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-md text-[10px] font-mono inline-flex items-center gap-1 cursor-pointer"
                            title={joinUrl}
                          >
                            {copiedId === cls.id ? <Check className="w-3 h-3 text-emerald-600" /> : <Copy className="w-3 h-3" />}
                            <span>{copiedId === cls.id ? 'Copied' : 'Copy'}</span>
                          </button>
                          <a
                            href={joinUrl}
                            target="_blank"
                            rel="noreferrer"
                            className="p-1 text-slate-500 hover:text-indigo-600 rounded"
                            title="Open joining link"
                          >
                            <ExternalLink className="w-3.5 h-3.5" />
                          </a>
                        </div>
                      </td>
                      <td className="py-3.5 px-4 text-right whitespace-nowrap space-x-1.5">
                        <button
                          type="button"
                          onClick={() => handleObserve(cls.id)}
                          className="px-2.5 py-1.5 bg-slate-900 hover:bg-slate-800 text-white rounded-lg text-xs font-bold inline-flex items-center gap-1 cursor-pointer"
                          title="Enter as Supervisor"
                        >
                          <Eye className="w-3 h-3" />
                          <span>Observe</span>
                        </button>

                        <button
                          type="button"
                          onClick={() => void handleToggleLock(cls)}
                          className="p-1.5 bg-white border border-slate-200 hover:bg-slate-50 text-slate-700 rounded-lg cursor-pointer"
                          title={cls.isLocked ? 'Unlock Room' : 'Lock Room'}
                        >
                          {cls.isLocked ? <Lock className="w-3.5 h-3.5 text-rose-500" /> : <Unlock className="w-3.5 h-3.5" />}
                        </button>

                        {isLive && (
                          <button
                            type="button"
                            onClick={() => void handleTerminateSession(cls)}
                            className="px-2.5 py-1.5 bg-rose-600 hover:bg-rose-700 text-white rounded-lg text-xs font-bold inline-flex items-center gap-1 cursor-pointer"
                            title="Forcibly End Broadcast"
                          >
                            <span>End</span>
                          </button>
                        )}

                        <button
                          type="button"
                          onClick={() => void handleDeleteSession(cls)}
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

import React, { useState, useEffect } from 'react';
import { fetchWithCache } from '../../utils/apiCache';
import { 
  Plus, 
  Video, 
  Calendar, 
  Clock, 
  Users, 
  Share2, 
  Play, 
  Copy, 
  Check, 
  QrCode, 
  ExternalLink, 
  Search, 
  Filter, 
  Trash2, 
  Edit3, 
  FileText, 
  History, 
  Download, 
  Sparkles, 
  ShieldCheck, 
  Lock, 
  Unlock, 
  School,
  AlertCircle,
  Film
} from 'lucide-react';
import { RecordingLibrary } from './RecordingLibrary';
import { 
  collection, 
  doc, 
  onSnapshot, 
  setDoc, 
  addDoc, 
  updateDoc, 
  deleteDoc, 
  query, 
  where, 
  orderBy,
  db 
} from '../../firebase';
import { LiveClassroom, ClassroomStatus, School as SchoolType, CBTUser } from '../../types';
import { 
  getStoredClassrooms, 
  getStoredTombstones,
  isSimulationClassroom,
  persistClassroomsToStorage, 
  upsertClassroom, 
  updateClassroomFields, 
  removeClassroom,
  syncAllLocalClassroomsToServer
} from '../../services/classroomStorage';
import QRCode from 'qrcode';
import { jsPDF } from 'jspdf';

interface ClassroomDashboardProps {
  staffUser: {
    uid: string;
    email: string;
    name?: string;
    fullName?: string;
    schoolId?: string;
    schoolName?: string;
    role?: string;
  };
  schools?: SchoolType[];
  students?: CBTUser[];
  onEnterClassroom: (classroomId: string) => void;
}

export const ClassroomDashboard: React.FC<ClassroomDashboardProps> = ({
  staffUser,
  schools = [],
  students = [],
  onEnterClassroom
}) => {
  const [activeSubTab, setActiveSubTab] = useState<'myClassrooms' | 'upcoming' | 'live' | 'past' | 'participants' | 'history' | 'recordings'>('myClassrooms');
  const [classrooms, setClassrooms] = useState<LiveClassroom[]>([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [subjectFilter, setSubjectFilter] = useState<string>('all');

  // Modal States
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [editingClassroom, setEditingClassroom] = useState<LiveClassroom | null>(null);
  const [showShareModal, setShowShareModal] = useState<LiveClassroom | null>(null);
  const [qrCodeDataUrl, setQrCodeDataUrl] = useState<string>('');
  const [copiedLink, setCopiedLink] = useState(false);
  const [copiedCode, setCopiedCode] = useState(false);

  // Form Fields
  const [formTitle, setFormTitle] = useState('');
  const [formSubject, setFormSubject] = useState('');
  const [formLevel, setFormLevel] = useState('Senior Secondary (SSS 1-3)');
  const [formDescription, setFormDescription] = useState('');
  const [formTopic, setFormTopic] = useState('');
  const [formDate, setFormDate] = useState(new Date().toISOString().slice(0, 10));
  const [formStartTime, setFormStartTime] = useState('10:00');
  const [formDuration, setFormDuration] = useState<number>(60);
  const [formSchoolId, setFormSchoolId] = useState(staffUser.schoolId || '');
  const [formBannerUrl, setFormBannerUrl] = useState('');
  const [formAllowLinkJoin, setFormAllowLinkJoin] = useState(true);
  const [formRequireLogin, setFormRequireLogin] = useState(false);
  const [formRequireRegNumber, setFormRequireRegNumber] = useState(true);
  const [formTargetType, setFormTargetType] = useState<'all' | 'classes' | 'students'>('all');
  const [formSelectedClasses, setFormSelectedClasses] = useState<string[]>([]);
  const [formSelectedStudents, setFormSelectedStudents] = useState<string[]>([]);
  const [formError, setFormError] = useState('');
  const [formLoading, setFormLoading] = useState(false);

  // 1. Subscribe to Classrooms created by this staff member (or school) with localStorage fallback
  useEffect(() => {
    const isLiveAndNotDeleted = (data: LiveClassroom) => {
      if (!data) return false;
      if (isSimulationClassroom(data)) return false;
      if (data.isDeleted || data.status === 'deleted') return false;
      const tombstones = getStoredTombstones();
      const tombstoneIds = new Set(tombstones.map(t => t.classroomId));
      if (tombstoneIds.has(data.id) || tombstoneIds.has(data.classroomId || '')) return false;
      return (
        data.staffEmail?.toLowerCase() === staffUser.email.toLowerCase() ||
        (staffUser.schoolId && data.schoolId === staffUser.schoolId)
      );
    };

    // Initial load from local store
    const initialList = getStoredClassrooms().filter(isLiveAndNotDeleted);
    if (initialList.length > 0) {
      initialList.sort((a, b) => (b.date + b.startTime).localeCompare(a.date + a.startTime));
      setClassrooms(initialList);
    }

    // Auto-sync all host classrooms to shared server API so students and public links have instant access
    syncAllLocalClassroomsToServer();

    // Query live server API without stale 60s caching so teachers see status changes immediately
    fetch('/api/classrooms', { cache: 'no-store' })
      .then((res) => (res.ok ? res.json() : null))
      .then(data => {
        if (data?.success && Array.isArray(data.classrooms)) {
          const localStored = getStoredClassrooms();
          const mergedMap = new Map<string, LiveClassroom>();
          localStored.forEach(item => mergedMap.set(item.id, item));
          data.classrooms.forEach((item: LiveClassroom) => mergedMap.set(item.id, item));
          const combined = Array.from(mergedMap.values());

          try {
            localStorage.setItem('tg_virtual_classrooms_v1', JSON.stringify(combined));
          } catch (e) {}

          const filtered = combined.filter(isLiveAndNotDeleted);
          filtered.sort((a, b) => (b.date + b.startTime).localeCompare(a.date + a.startTime));
          setClassrooms(filtered);
        }
      })
      .catch(err => console.warn('Could not query server classrooms:', err));

    const handleLocalUpdate = () => {
      const updated = getStoredClassrooms().filter(isLiveAndNotDeleted);
      updated.sort((a, b) => (b.date + b.startTime).localeCompare(a.date + a.startTime));
      setClassrooms(updated);
    };
    window.addEventListener('tg_classrooms_updated', handleLocalUpdate);

    // Live Cloud Subscription
    const qClassrooms = collection(db, 'classrooms');
    const unsub = onSnapshot(qClassrooms, (snapshot) => {
      const allCloudCls: LiveClassroom[] = [];
      snapshot.forEach((docSnap) => {
        const data = { id: docSnap.id, ...docSnap.data() } as LiveClassroom;
        if (!data.isDeleted && data.status !== 'deleted' && !isSimulationClassroom(data)) {
          allCloudCls.push(data);
        }
      });

      const localStored = getStoredClassrooms();
      const mergedMap = new Map<string, LiveClassroom>();
      localStored.forEach(item => mergedMap.set(item.id, item));
      allCloudCls.forEach(item => mergedMap.set(item.id, item));
      const combined = Array.from(mergedMap.values());

      try {
        localStorage.setItem('tg_virtual_classrooms_v1', JSON.stringify(combined));
      } catch (e) {}

      const filtered = combined.filter(isLiveAndNotDeleted);
      filtered.sort((a, b) => (b.date + b.startTime).localeCompare(a.date + a.startTime));
      setClassrooms(filtered);
    }, (err) => {
      console.warn('Classrooms cloud listener warning (using local store):', err);
    });

    return () => {
      window.removeEventListener('tg_classrooms_updated', handleLocalUpdate);
      unsub();
    };
  }, [staffUser.email, staffUser.schoolId]);

  // 2. Generate QR Code when share modal is opened
  useEffect(() => {
    if (showShareModal) {
      const joinUrl = `${window.location.origin}/classroom/${showShareModal.id}`;
      QRCode.toDataURL(joinUrl, { width: 260, margin: 2 })
        .then(url => setQrCodeDataUrl(url))
        .catch(err => console.error('QR code generation failed:', err));
    } else {
      setQrCodeDataUrl('');
      setCopiedLink(false);
      setCopiedCode(false);
    }
  }, [showShareModal]);

  // Reset Form
  const resetForm = () => {
    setEditingClassroom(null);
    setFormTitle('');
    setFormSubject('');
    setFormLevel('Senior Secondary (SSS 1-3)');
    setFormDescription('');
    setFormTopic('');
    setFormDate(new Date().toISOString().slice(0, 10));
    setFormStartTime('10:00');
    setFormDuration(60);
    setFormSchoolId(staffUser.schoolId || '');
    setFormBannerUrl('');
    setFormAllowLinkJoin(true);
    setFormRequireLogin(false);
    setFormRequireRegNumber(true);
    setFormTargetType('all');
    setFormSelectedClasses([]);
    setFormSelectedStudents([]);
    setFormError('');
  };

  // Populate Edit Form
  const handleEditClick = (cls: LiveClassroom) => {
    setEditingClassroom(cls);
    setFormTitle(cls.title || '');
    setFormSubject(cls.subject || '');
    setFormLevel(cls.level || 'Senior Secondary (SSS 1-3)');
    setFormDescription(cls.description || '');
    setFormTopic(cls.topic || '');
    setFormDate(cls.date || new Date().toISOString().slice(0, 10));
    setFormStartTime(cls.startTime || '10:00');
    setFormDuration(cls.durationMinutes || 60);
    setFormSchoolId(cls.schoolId || staffUser.schoolId || '');
    setFormBannerUrl(cls.bannerUrl || '');
    setFormAllowLinkJoin(cls.allowLinkJoin !== false);
    setFormRequireLogin(cls.requireLogin === true);
    setFormRequireRegNumber(cls.requireRegNumber !== false);
    setFormTargetType(cls.targetAudience?.type === 'classes' ? 'classes' : (cls.targetAudience?.type === 'students' ? 'students' : 'all'));
    setFormSelectedClasses(cls.targetAudience?.classes || []);
    setFormSelectedStudents(cls.targetAudience?.studentIds || []);
    setShowCreateModal(true);
  };

  // Handle Form Submission
  const handleSaveClassroom = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError('');

    if (!formTitle.trim()) {
      setFormError('Classroom title is required.');
      return;
    }
    if (!formSubject.trim()) {
      setFormError('Subject is required.');
      return;
    }

    setFormLoading(true);

    try {
      const clsId = editingClassroom ? editingClassroom.id : ('cls_' + Math.random().toString(36).substring(2, 9));
      const code = editingClassroom?.code || ('CLS-' + Math.floor(1000 + Math.random() * 9000));
      
      const matchedSchool = schools.find(s => s.id === formSchoolId);
      const schoolName = matchedSchool?.name || staffUser.schoolName || 'Tonygists Academy';

      const classroomData: LiveClassroom = {
        id: clsId,
        classroomId: clsId,
        code,
        classroomCode: code,
        isDeleted: false,
        title: formTitle.trim(),
        subject: formSubject.trim(),
        level: formLevel,
        description: formDescription.trim(),
        topic: formTopic.trim() || undefined,
        bannerUrl: formBannerUrl.trim() || undefined,
        date: formDate,
        startTime: formStartTime,
        durationMinutes: Number(formDuration) || 60,
        staffId: staffUser.uid,
        staffName: staffUser.fullName || staffUser.name || staffUser.email,
        staffEmail: staffUser.email,
        staffRole: staffUser.role || 'Teacher',
        schoolId: formSchoolId,
        schoolName,
        allowLinkJoin: formAllowLinkJoin,
        requireLogin: formRequireLogin,
        requireRegNumber: formRequireRegNumber,
        targetAudience: {
          type: formTargetType,
          classes: formTargetType === 'classes' ? formSelectedClasses : [],
          studentIds: formTargetType === 'students' ? formSelectedStudents : []
        },
        status: editingClassroom?.status || 'scheduled',
        isLocked: editingClassroom?.isLocked || false,
        isChatDisabled: editingClassroom?.isChatDisabled || false,
        isAudioMutedAll: editingClassroom?.isAudioMutedAll || false,
        activeParticipantsCount: editingClassroom?.activeParticipantsCount || 0,
        totalAttendanceCount: editingClassroom?.totalAttendanceCount || 0,
        createdAt: editingClassroom?.createdAt || new Date().toISOString(),
        updatedAt: new Date().toISOString()
      };

      await upsertClassroom(classroomData);

      setShowCreateModal(false);
      resetForm();
    } catch (err: any) {
      console.error('Error saving classroom:', err);
      setFormError('Failed to save classroom: ' + err.message);
    } finally {
      setFormLoading(false);
    }
  };

  // Delete Classroom
  const handleDeleteClassroom = async (clsId: string, title: string) => {
    if (!window.confirm(`Are you sure you want to delete classroom: "${title}"?`)) return;
    try {
      const targetCls = classrooms.find(c => c.id === clsId || c.classroomId === clsId);
      // Immediately remove from state
      setClassrooms(prev => prev.filter(c => c.id !== clsId && c.classroomId !== clsId));
      await removeClassroom(clsId, targetCls?.code || targetCls?.classroomCode, title, staffUser.email);
    } catch (err: any) {
      alert('Delete failed: ' + err.message);
    }
  };

  // Quick Start / Launch
  const handleLaunchClassroom = async (cls: LiveClassroom) => {
    try {
      await updateClassroomFields(cls.id, {
        status: 'live',
        actualStartTime: cls.actualStartTime || new Date().toISOString()
      });
      onEnterClassroom(cls.id);
    } catch (err) {
      onEnterClassroom(cls.id);
    }
  };

  // Quick End
  const handleEndClassroom = async (cls: LiveClassroom) => {
    if (window.confirm(`Are you sure you want to conclude the live session for "${cls.title}"?`)) {
      await updateClassroomFields(cls.id, {
        status: 'ended',
        actualEndTime: new Date().toISOString()
      });
    }
  };

  // Toggle Lock
  const handleToggleLock = async (cls: LiveClassroom) => {
    await updateClassroomFields(cls.id, { isLocked: !cls.isLocked });
  };

  // Copy Link / Code
  const handleCopyLink = (cls: LiveClassroom) => {
    const url = `${window.location.origin}/classroom/${cls.id}`;
    navigator.clipboard.writeText(url);
    setCopiedLink(true);
    setTimeout(() => setCopiedLink(false), 3000);
  };

  const handleCopyCode = (code: string) => {
    navigator.clipboard.writeText(code);
    setCopiedCode(true);
    setTimeout(() => setCopiedCode(false), 3000);
  };

  // Filter classrooms by activeSubTab
  const todayStr = new Date().toISOString().slice(0, 10);

  const filteredClassrooms = classrooms.filter((cls) => {
    // Search query
    const matchSearch = !searchQuery || 
      cls.title.toLowerCase().includes(searchQuery.toLowerCase()) ||
      cls.subject.toLowerCase().includes(searchQuery.toLowerCase()) ||
      cls.code.toLowerCase().includes(searchQuery.toLowerCase()) ||
      cls.description?.toLowerCase().includes(searchQuery.toLowerCase());

    // Status filter
    const matchStatus = statusFilter === 'all' || cls.status === statusFilter;

    // Subject filter
    const matchSubject = subjectFilter === 'all' || cls.subject === subjectFilter;

    if (!matchSearch || !matchStatus || !matchSubject) return false;

    // SubTab filters
    if (activeSubTab === 'upcoming') {
      return cls.status === 'scheduled' || (cls.date >= todayStr && cls.status !== 'ended');
    }
    if (activeSubTab === 'live') {
      return cls.status === 'live' || cls.status === 'paused';
    }
    if (activeSubTab === 'past' || activeSubTab === 'history') {
      return cls.status === 'ended' || cls.status === 'cancelled';
    }

    return true; // myClassrooms
  });

  // Metrics
  const totalClasses = classrooms.length;
  const liveCount = classrooms.filter(c => c.status === 'live').length;
  const upcomingCount = classrooms.filter(c => c.status === 'scheduled' && c.date >= todayStr).length;
  const pastCount = classrooms.filter(c => c.status === 'ended').length;

  const uniqueSubjects = Array.from(new Set(classrooms.map(c => c.subject).filter(Boolean)));

  return (
    <div className="space-y-6" id="staff-classroom-root">
      
      {/* 1. TOP HEADER & PROMINENT CREATE BUTTON */}
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 bg-slate-900 text-white p-6 rounded-2xl border border-slate-800 shadow-md">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <Video className="w-6 h-6 text-indigo-400" />
            <h1 className="text-xl font-extrabold tracking-tight font-sans">Live Virtual Classroom Hub</h1>
          </div>
          <p className="text-xs text-slate-400">
            Host real-time interactive lectures, video lessons, collaborative whiteboard sessions, and live student discussions.
          </p>
        </div>

        <button
          type="button"
          id="btn-create-classroom-primary"
          onClick={() => { resetForm(); setShowCreateModal(true); }}
          className="px-5 py-2.5 bg-indigo-600 hover:bg-indigo-500 text-white font-extrabold text-xs rounded-xl flex items-center gap-2 shadow-md hover:shadow-indigo-500/20 transition-all cursor-pointer transform active:scale-95"
        >
          <Plus className="w-4 h-4" />
          <span>+ Create Classroom</span>
        </button>
      </div>

      {/* 2. STATS BANNER */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
        <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-xs space-y-1">
          <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider font-mono">My Classrooms</span>
          <p className="text-2xl font-black text-slate-900">{totalClasses}</p>
        </div>

        <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-xs space-y-1">
          <span className="text-[10px] font-bold text-emerald-600 uppercase tracking-wider font-mono flex items-center gap-1">
            <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-ping"></span>
            <span>Live Now</span>
          </span>
          <p className="text-2xl font-black text-emerald-600">{liveCount}</p>
        </div>

        <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-xs space-y-1">
          <span className="text-[10px] font-bold text-amber-600 uppercase tracking-wider font-mono">Upcoming Classes</span>
          <p className="text-2xl font-black text-amber-600">{upcomingCount}</p>
        </div>

        <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-xs space-y-1">
          <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider font-mono">Completed Classes</span>
          <p className="text-2xl font-black text-slate-700">{pastCount}</p>
        </div>
      </div>

      {/* 3. SUB-NAVIGATION TABS */}
      <div className="flex items-center gap-2 border-b border-slate-200 pb-2 overflow-x-auto text-xs font-bold">
        <button
          type="button"
          onClick={() => setActiveSubTab('myClassrooms')}
          className={`px-4 py-2 rounded-lg transition-all cursor-pointer whitespace-nowrap ${
            activeSubTab === 'myClassrooms' 
              ? 'bg-slate-900 text-white shadow-xs' 
              : 'text-slate-600 hover:bg-slate-100'
          }`}
        >
          My Classrooms ({totalClasses})
        </button>

        <button
          type="button"
          onClick={() => setActiveSubTab('upcoming')}
          className={`px-4 py-2 rounded-lg transition-all cursor-pointer whitespace-nowrap ${
            activeSubTab === 'upcoming' 
              ? 'bg-slate-900 text-white shadow-xs' 
              : 'text-slate-600 hover:bg-slate-100'
          }`}
        >
          Upcoming Classes ({upcomingCount})
        </button>

        <button
          type="button"
          onClick={() => setActiveSubTab('live')}
          className={`px-4 py-2 rounded-lg transition-all cursor-pointer whitespace-nowrap flex items-center gap-1.5 ${
            activeSubTab === 'live' 
              ? 'bg-emerald-600 text-white shadow-xs' 
              : 'text-slate-600 hover:bg-slate-100'
          }`}
        >
          <span className={`w-2 h-2 rounded-full ${liveCount > 0 ? 'bg-white animate-pulse' : 'bg-slate-300'}`}></span>
          <span>Live Classes ({liveCount})</span>
        </button>

        <button
          type="button"
          onClick={() => setActiveSubTab('past')}
          className={`px-4 py-2 rounded-lg transition-all cursor-pointer whitespace-nowrap ${
            activeSubTab === 'past' 
              ? 'bg-slate-900 text-white shadow-xs' 
              : 'text-slate-600 hover:bg-slate-100'
          }`}
        >
          Past Classes ({pastCount})
        </button>

        <button
          type="button"
          onClick={() => setActiveSubTab('history')}
          className={`px-4 py-2 rounded-lg transition-all cursor-pointer whitespace-nowrap flex items-center gap-1 ${
            activeSubTab === 'history' 
              ? 'bg-slate-900 text-white shadow-xs' 
              : 'text-slate-600 hover:bg-slate-100'
          }`}
        >
          <History className="w-3.5 h-3.5" />
          <span>Classroom History</span>
        </button>

        <button
          type="button"
          onClick={() => setActiveSubTab('recordings')}
          className={`px-4 py-2 rounded-lg transition-all cursor-pointer whitespace-nowrap flex items-center gap-1.5 ${
            activeSubTab === 'recordings'
              ? 'bg-indigo-600 text-white shadow-xs'
              : 'text-slate-600 hover:bg-slate-100'
          }`}
        >
          <Film className="w-3.5 h-3.5" />
          <span>Recordings</span>
        </button>
      </div>

      {activeSubTab === 'recordings' ? (
        <RecordingLibrary hostEmail={staffUser.email} />
      ) : (
      <>
      {/* 4. SEARCH & FILTER BAR */}
      <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 bg-white p-3.5 rounded-xl border border-slate-200 shadow-2xs">
        <div className="flex items-center gap-2 flex-1 max-w-md">
          <div className="relative flex-1">
            <Search className="absolute left-3 top-2.5 h-3.5 w-3.5 text-slate-400" />
            <input
              type="text"
              placeholder="Search classrooms by title, subject, or code..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full pl-9 pr-3 py-2 border border-slate-200 rounded-lg text-xs focus:ring-1 focus:ring-slate-900 focus:outline-none"
            />
          </div>
        </div>

        <div className="flex items-center gap-2">
          {/* Subject Filter */}
          <select
            value={subjectFilter}
            onChange={(e) => setSubjectFilter(e.target.value)}
            className="border border-slate-200 rounded-lg text-xs py-2 px-3 bg-white focus:outline-none focus:ring-1 focus:ring-slate-900 cursor-pointer"
          >
            <option value="all">All Subjects</option>
            {uniqueSubjects.map(sub => (
              <option key={sub} value={sub}>{sub}</option>
            ))}
          </select>

          {/* Status Filter */}
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="border border-slate-200 rounded-lg text-xs py-2 px-3 bg-white focus:outline-none focus:ring-1 focus:ring-slate-900 cursor-pointer"
          >
            <option value="all">All Statuses</option>
            <option value="scheduled">Scheduled</option>
            <option value="live">Live Now</option>
            <option value="paused">Paused</option>
            <option value="ended">Ended</option>
          </select>
        </div>
      </div>

      {/* 5. CLASSROOM CARDS GRID */}
      <div className="space-y-4">
        {filteredClassrooms.length === 0 ? (
          <div className="text-center py-24 bg-white rounded-2xl border border-dashed border-slate-300 p-8 space-y-3">
            <Video className="w-10 h-10 mx-auto text-slate-300" />
            <h3 className="font-extrabold text-slate-700 text-sm">No Classrooms Found</h3>
            <p className="text-xs text-slate-400 max-w-sm mx-auto">
              {activeSubTab === 'live' 
                ? 'No live virtual classes are currently broadcasting.'
                : 'Click "+ Create Classroom" above to schedule your live virtual teaching session.'}
            </p>
            <button
              type="button"
              onClick={() => { resetForm(); setShowCreateModal(true); }}
              className="px-4 py-2 bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold rounded-lg cursor-pointer transition shadow-xs"
            >
              + Create Classroom
            </button>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
            {filteredClassrooms.map((cls) => {
              const isLive = cls.status === 'live' || cls.status === 'paused';
              return (
                <div 
                  key={cls.id} 
                  className="bg-white rounded-2xl border border-slate-200 shadow-xs hover:shadow-md transition-all flex flex-col justify-between overflow-hidden group"
                >
                  {/* Card Header & Status Banner */}
                  <div className="p-5 space-y-3">
                    <div className="flex justify-between items-start gap-2">
                      {isLive ? (
                        <span className="text-[9px] font-black font-mono px-2 py-0.5 rounded-full bg-red-100 text-red-600 border border-red-200 flex items-center gap-1 uppercase tracking-wider">
                          <span className="w-1.5 h-1.5 rounded-full bg-red-500 animate-ping"></span>
                          <span>LIVE NOW</span>
                        </span>
                      ) : (
                        <span className={`text-[9px] font-black font-mono px-2 py-0.5 rounded-full uppercase tracking-wider ${
                          cls.status === 'ended' 
                            ? 'bg-slate-100 text-slate-600' 
                            : 'bg-indigo-50 text-indigo-700 border border-indigo-100'
                        }`}>
                          {cls.status === 'scheduled' ? '🗓️ Scheduled' : cls.status.toUpperCase()}
                        </span>
                      )}

                      <span className="text-[10px] font-mono font-bold text-slate-400 bg-slate-50 px-2 py-0.5 rounded border border-slate-100">
                        {cls.code}
                      </span>
                    </div>

                    <div className="space-y-1">
                      <h3 className="font-extrabold text-slate-900 text-base leading-snug group-hover:text-indigo-600 transition-colors">
                        {cls.title}
                      </h3>
                      {cls.topic && (
                        <p className="text-[11px] text-indigo-600 font-semibold font-sans">
                          Topic: {cls.topic}
                        </p>
                      )}
                      <p className="text-xs text-slate-500 line-clamp-2 leading-relaxed">
                        {cls.description || 'Virtual classroom teaching and real-time student collaboration.'}
                      </p>
                    </div>

                    {/* Metadata Badges */}
                    <div className="pt-2 border-t border-slate-100 flex flex-wrap gap-2 text-[10px] font-mono text-slate-600">
                      <span className="bg-slate-50 px-2 py-1 rounded border border-slate-150">
                        📚 {cls.subject}
                      </span>
                      <span className="bg-slate-50 px-2 py-1 rounded border border-slate-150">
                        🎓 {cls.level}
                      </span>
                      <span className="bg-slate-50 px-2 py-1 rounded border border-slate-150 flex items-center gap-1">
                        <Clock className="w-3 h-3 text-slate-400" />
                        <span>{cls.durationMinutes}m</span>
                      </span>
                    </div>

                    {/* Schedule Timing Box */}
                    <div className="bg-slate-50 p-2.5 rounded-xl border border-slate-150 text-[11px] text-slate-600 space-y-1 font-mono">
                      <div className="flex justify-between items-center">
                        <span className="text-slate-400">Date:</span>
                        <span className="font-bold text-slate-800">{cls.date}</span>
                      </div>
                      <div className="flex justify-between items-center">
                        <span className="text-slate-400">Time:</span>
                        <span className="font-bold text-slate-800">{cls.startTime}</span>
                      </div>
                    </div>
                  </div>

                  {/* Card Bottom Actions */}
                  <div className="p-4 bg-slate-50/70 border-t border-slate-100 flex items-center justify-between gap-2">
                    
                    {/* Launch / Enter Room Button */}
                    <button
                      type="button"
                      onClick={() => handleLaunchClassroom(cls)}
                      className={`flex-1 py-2 px-3 rounded-xl font-extrabold text-xs flex items-center justify-center gap-1.5 transition-all cursor-pointer shadow-xs ${
                        isLive 
                          ? 'bg-emerald-600 hover:bg-emerald-500 text-white animate-pulse' 
                          : 'bg-slate-900 hover:bg-slate-800 text-white'
                      }`}
                    >
                      <Play className="w-3.5 h-3.5" />
                      <span>{isLive ? 'Join Live Class' : 'Host / Enter'}</span>
                    </button>

                    {/* Share Modal Trigger */}
                    <button
                      type="button"
                      onClick={() => setShowShareModal(cls)}
                      className="p-2 bg-white border border-slate-200 hover:border-slate-300 text-slate-700 rounded-xl hover:bg-slate-50 transition cursor-pointer"
                      title="Share Classroom Link & QR Code"
                    >
                      <Share2 className="w-4 h-4" />
                    </button>

                    {/* Edit Details */}
                    <button
                      type="button"
                      onClick={() => handleEditClick(cls)}
                      className="p-2 bg-white border border-slate-200 hover:border-slate-300 text-slate-700 rounded-xl hover:bg-slate-50 transition cursor-pointer"
                      title="Edit Classroom Details"
                    >
                      <Edit3 className="w-4 h-4" />
                    </button>

                    {/* Delete */}
                    <button
                      type="button"
                      onClick={() => handleDeleteClassroom(cls.id, cls.title)}
                      className="p-2 bg-white border border-rose-200 hover:border-rose-300 text-rose-600 rounded-xl hover:bg-rose-50 transition cursor-pointer"
                      title="Delete Classroom"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
      </>
      )}

      {/* 6. CREATE / EDIT CLASSROOM MODAL */}
      {showCreateModal && (
        <div className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-sm flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white rounded-2xl w-full max-w-2xl overflow-hidden shadow-2xl border border-slate-200 animate-fadeIn my-8">
            
            {/* Modal Header */}
            <div className="px-6 py-4 bg-slate-900 text-white flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Video className="w-5 h-5 text-indigo-400" />
                <h2 className="text-base font-extrabold tracking-tight font-sans">
                  {editingClassroom ? 'Edit Live Classroom' : 'Create New Virtual Classroom'}
                </h2>
              </div>
              <button
                type="button"
                onClick={() => { setShowCreateModal(false); resetForm(); }}
                className="text-slate-400 hover:text-white text-xs font-bold px-2.5 py-1 rounded-md bg-slate-800 hover:bg-slate-700 cursor-pointer"
              >
                ✕ Close
              </button>
            </div>

            {/* Modal Body / Form */}
            <form onSubmit={handleSaveClassroom} className="p-6 space-y-4 max-h-[80vh] overflow-y-auto text-xs">
              
              {formError && (
                <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 flex items-center gap-2 font-medium">
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  <span>{formError}</span>
                </div>
              )}

              {/* Title & Subject */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-1">
                  <label className="block text-[11px] font-bold text-slate-700 uppercase tracking-wider">
                    Classroom Title <span className="text-rose-500">*</span>
                  </label>
                  <input
                    type="text"
                    required
                    value={formTitle}
                    onChange={(e) => setFormTitle(e.target.value)}
                    placeholder="e.g. Physics Wave Mechanics Live Lecture"
                    className="w-full border border-slate-200 rounded-xl p-2.5 text-xs text-slate-900 focus:ring-1 focus:ring-slate-900 focus:outline-none"
                  />
                </div>

                <div className="space-y-1">
                  <label className="block text-[11px] font-bold text-slate-700 uppercase tracking-wider">
                    Subject / Discipline <span className="text-rose-500">*</span>
                  </label>
                  <input
                    type="text"
                    required
                    value={formSubject}
                    onChange={(e) => setFormSubject(e.target.value)}
                    placeholder="e.g. Physics, Mathematics, Biology"
                    className="w-full border border-slate-200 rounded-xl p-2.5 text-xs text-slate-900 focus:ring-1 focus:ring-slate-900 focus:outline-none"
                  />
                </div>
              </div>

              {/* Level & Topic */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-1">
                  <label className="block text-[11px] font-bold text-slate-700 uppercase tracking-wider">
                    Class / Academic Level
                  </label>
                  <select
                    value={formLevel}
                    onChange={(e) => setFormLevel(e.target.value)}
                    className="w-full border border-slate-200 rounded-xl p-2.5 text-xs text-slate-900 focus:ring-1 focus:ring-slate-900 focus:outline-none cursor-pointer"
                  >
                    <option value="Junior Secondary (JSS 1-3)">Junior Secondary (JSS 1-3)</option>
                    <option value="Senior Secondary (SSS 1-3)">Senior Secondary (SSS 1-3)</option>
                    <option value="JSS 1">JSS 1</option>
                    <option value="JSS 2">JSS 2</option>
                    <option value="JSS 3">JSS 3</option>
                    <option value="SSS 1">SSS 1</option>
                    <option value="SSS 2">SSS 2</option>
                    <option value="SSS 3">SSS 3</option>
                    <option value="100 Level">100 Level</option>
                    <option value="200 Level">200 Level</option>
                    <option value="300 Level">300 Level</option>
                    <option value="400 Level">400 Level</option>
                    <option value="General / All Levels">General / All Levels</option>
                  </select>
                </div>

                <div className="space-y-1">
                  <label className="block text-[11px] font-bold text-slate-700 uppercase tracking-wider">
                    Lesson Topic (Optional)
                  </label>
                  <input
                    type="text"
                    value={formTopic}
                    onChange={(e) => setFormTopic(e.target.value)}
                    placeholder="e.g. Electromagnetic Induction & Lenz's Law"
                    className="w-full border border-slate-200 rounded-xl p-2.5 text-xs text-slate-900 focus:ring-1 focus:ring-slate-900 focus:outline-none"
                  />
                </div>
              </div>

              {/* Description */}
              <div className="space-y-1">
                <label className="block text-[11px] font-bold text-slate-700 uppercase tracking-wider">
                  Description &amp; Objectives
                </label>
                <textarea
                  rows={2}
                  value={formDescription}
                  onChange={(e) => setFormDescription(e.target.value)}
                  placeholder="Outline the key concepts, formulas, and agenda for this live class..."
                  className="w-full border border-slate-200 rounded-xl p-2.5 text-xs text-slate-900 focus:ring-1 focus:ring-slate-900 focus:outline-none"
                />
              </div>

              {/* Date, Start Time & Duration */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div className="space-y-1">
                  <label className="block text-[11px] font-bold text-slate-700 uppercase tracking-wider">
                    Date <span className="text-rose-500">*</span>
                  </label>
                  <input
                    type="date"
                    required
                    value={formDate}
                    onChange={(e) => setFormDate(e.target.value)}
                    className="w-full border border-slate-200 rounded-xl p-2.5 text-xs text-slate-900 focus:ring-1 focus:ring-slate-900 focus:outline-none cursor-pointer"
                  />
                </div>

                <div className="space-y-1">
                  <label className="block text-[11px] font-bold text-slate-700 uppercase tracking-wider">
                    Start Time <span className="text-rose-500">*</span>
                  </label>
                  <input
                    type="time"
                    required
                    value={formStartTime}
                    onChange={(e) => setFormStartTime(e.target.value)}
                    className="w-full border border-slate-200 rounded-xl p-2.5 text-xs text-slate-900 focus:ring-1 focus:ring-slate-900 focus:outline-none cursor-pointer"
                  />
                </div>

                <div className="space-y-1">
                  <label className="block text-[11px] font-bold text-slate-700 uppercase tracking-wider">
                    Duration (Minutes) <span className="text-rose-500">*</span>
                  </label>
                  <input
                    type="number"
                    min={15}
                    max={360}
                    required
                    value={formDuration}
                    onChange={(e) => setFormDuration(Number(e.target.value))}
                    className="w-full border border-slate-200 rounded-xl p-2.5 text-xs text-slate-900 focus:ring-1 focus:ring-slate-900 focus:outline-none"
                  />
                </div>
              </div>

              {/* School Assignment */}
              <div className="space-y-1">
                <label className="block text-[11px] font-bold text-slate-700 uppercase tracking-wider">
                  Associated School
                </label>
                <select
                  value={formSchoolId}
                  onChange={(e) => setFormSchoolId(e.target.value)}
                  className="w-full border border-slate-200 rounded-xl p-2.5 text-xs text-slate-900 focus:ring-1 focus:ring-slate-900 focus:outline-none cursor-pointer"
                >
                  <option value="">Default School ({staffUser.schoolName || 'Tonygists Smart Test Hub'})</option>
                  {schools.map(s => (
                    <option key={s.id} value={s.id}>{s.name} ({s.code || s.id})</option>
                  ))}
                </select>
              </div>

              {/* Access & Security Toggles */}
              <div className="p-4 bg-slate-50 rounded-xl border border-slate-200 space-y-3">
                <h4 className="font-extrabold text-slate-800 text-[11px] uppercase tracking-wider">
                  Access &amp; Security Rules
                </h4>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <label className="flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={formAllowLinkJoin}
                      onChange={(e) => setFormAllowLinkJoin(e.target.checked)}
                      className="rounded text-indigo-600 focus:ring-0 cursor-pointer"
                    />
                    <span className="font-medium text-slate-700">Allow Join via Link</span>
                  </label>

                  <label className="flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={formRequireLogin}
                      onChange={(e) => setFormRequireLogin(e.target.checked)}
                      className="rounded text-indigo-600 focus:ring-0 cursor-pointer"
                    />
                    <span className="font-medium text-slate-700">Require User Login</span>
                  </label>

                  <label className="flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={formRequireRegNumber}
                      onChange={(e) => setFormRequireRegNumber(e.target.checked)}
                      className="rounded text-indigo-600 focus:ring-0 cursor-pointer"
                    />
                    <span className="font-medium text-slate-700">Require Reg Number</span>
                  </label>
                </div>
              </div>

              {/* Modal Actions */}
              <div className="flex justify-end items-center gap-3 pt-4 border-t border-slate-200">
                <button
                  type="button"
                  onClick={() => { setShowCreateModal(false); resetForm(); }}
                  className="px-4 py-2 border border-slate-200 rounded-xl text-slate-600 font-bold hover:bg-slate-50 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={formLoading}
                  className="px-6 py-2 bg-indigo-600 hover:bg-indigo-700 text-white font-extrabold rounded-xl shadow-sm transition-all cursor-pointer"
                >
                  {formLoading ? 'Saving...' : (editingClassroom ? 'Update Classroom' : 'Create Classroom')}
                </button>
              </div>

            </form>
          </div>
        </div>
      )}

      {/* 7. SHARE MODAL (LINK, QR CODE, WHATSAPP, EMAIL) */}
      {showShareModal && (
        <div className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl w-full max-w-md overflow-hidden shadow-2xl border border-slate-200 animate-fadeIn space-y-4 p-6">
            
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div className="flex items-center gap-2">
                <Share2 className="w-5 h-5 text-indigo-600" />
                <h3 className="font-extrabold text-slate-900 text-sm font-sans">Share Virtual Classroom</h3>
              </div>
              <button
                type="button"
                onClick={() => setShowShareModal(null)}
                className="text-slate-400 hover:text-slate-600 font-bold text-xs"
              >
                ✕
              </button>
            </div>

            <div className="space-y-4 text-center">
              <div>
                <h4 className="font-black text-slate-900 text-base">{showShareModal.title}</h4>
                <p className="text-xs text-indigo-600 font-semibold">{showShareModal.subject} • {showShareModal.level}</p>
              </div>

              {/* QR Code */}
              {qrCodeDataUrl && (
                <div className="flex flex-col items-center justify-center p-3 bg-slate-50 rounded-2xl border border-slate-200 w-fit mx-auto shadow-2xs">
                  <img src={qrCodeDataUrl} alt="Classroom QR Code" className="w-44 h-44 rounded-lg" />
                  <span className="text-[10px] font-mono text-slate-400 mt-1">Scan with phone camera to join</span>
                </div>
              )}

              {/* Classroom Code Box */}
              <div className="bg-slate-900 text-white p-3 rounded-xl flex items-center justify-between">
                <div className="text-left">
                  <span className="text-[9px] font-mono text-slate-400 uppercase tracking-wider">Classroom Code</span>
                  <p className="font-mono font-black text-base text-indigo-400">{showShareModal.code}</p>
                </div>
                <button
                  type="button"
                  onClick={() => handleCopyCode(showShareModal.code)}
                  className="px-3 py-1.5 bg-slate-800 hover:bg-slate-700 text-slate-200 rounded-lg text-xs font-bold flex items-center gap-1 cursor-pointer"
                >
                  {copiedCode ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                  <span>{copiedCode ? 'Copied' : 'Copy'}</span>
                </button>
              </div>

              {/* Direct Join Link Box */}
              <div className="space-y-1 text-left">
                <label className="block text-[10px] font-bold text-slate-500 uppercase tracking-wider">Sharable Join Link</label>
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    readOnly
                    value={`${window.location.origin}/classroom/${showShareModal.id}`}
                    className="flex-1 bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs font-mono text-slate-700"
                  />
                  <button
                    type="button"
                    onClick={() => handleCopyLink(showShareModal)}
                    className="px-3 py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-bold flex items-center gap-1 cursor-pointer shrink-0"
                  >
                    {copiedLink ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                    <span>{copiedLink ? 'Copied!' : 'Copy'}</span>
                  </button>
                </div>
              </div>

              {/* Social Quick Share Buttons */}
              <div className="grid grid-cols-2 gap-2 pt-2">
                <a
                  href={`https://api.whatsapp.com/send?text=${encodeURIComponent(`🎓 Join my Live Classroom on TonyGists Smart Test Hub!\nTitle: ${showShareModal.title}\nSubject: ${showShareModal.subject}\nDate: ${showShareModal.date} at ${showShareModal.startTime}\nJoin Link: ${window.location.origin}/classroom/${showShareModal.id}\nClassroom Code: ${showShareModal.code}`)}`}
                  target="_blank"
                  rel="noreferrer"
                  className="py-2 px-3 bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs rounded-xl flex items-center justify-center gap-1.5 shadow-xs"
                >
                  <span>Share WhatsApp</span>
                </a>

                <a
                  href={`mailto:?subject=${encodeURIComponent(`Live Classroom Invitation: ${showShareModal.title}`)}&body=${encodeURIComponent(`Hello,\n\nYou are invited to attend the Live Virtual Classroom:\n\nTitle: ${showShareModal.title}\nSubject: ${showShareModal.subject}\nLevel: ${showShareModal.level}\nDate: ${showShareModal.date} at ${showShareModal.startTime}\n\nJoin directly: ${window.location.origin}/classroom/${showShareModal.id}\nClass Code: ${showShareModal.code}\n\nSee you in class!`)}`}
                  className="py-2 px-3 bg-slate-800 hover:bg-slate-900 text-white font-bold text-xs rounded-xl flex items-center justify-center gap-1.5 shadow-xs"
                >
                  <span>Share Email</span>
                </a>
              </div>
            </div>

          </div>
        </div>
      )}

    </div>
  );
};

import React, { useState, useEffect } from 'react';
import { fetchWithCache } from '../../utils/apiCache';
import { 
  Video, 
  Play, 
  Calendar, 
  Clock, 
  Search, 
  FileText, 
  ExternalLink, 
  CheckCircle, 
  Download, 
  Sparkles, 
  BookOpen, 
  Users, 
  Lock,
  ArrowRight
} from 'lucide-react';
import { 
  collection, 
  onSnapshot, 
  doc, 
  getDoc,
  db 
} from '../../firebase';
import { LiveClassroom } from '../../types';
import { getStoredClassrooms, getStoredTombstones, isSimulationClassroom } from '../../services/classroomStorage';

interface StudentClassroomListProps {
  studentUser: {
    uid: string;
    email: string;
    name?: string;
    fullName?: string;
    schoolId?: string;
    schoolName?: string;
    level?: string;
    studentId?: string;
  };
  onJoinClassroom: (classroomId: string) => void;
}

export const StudentClassroomList: React.FC<StudentClassroomListProps> = ({
  studentUser,
  onJoinClassroom
}) => {
  const [classrooms, setClassrooms] = useState<LiveClassroom[]>([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [codeInput, setCodeInput] = useState('');
  const [codeError, setCodeError] = useState('');
  const [loading, setLoading] = useState(true);

  // Subscribe to all classrooms relevant to this student (school match or public)
  useEffect(() => {
    const filterAndSort = (rawList: LiveClassroom[]) => {
      const tombstones = getStoredTombstones();
      const tombstoneIds = new Set(tombstones.map(t => t.classroomId));

      const list = rawList.filter(data => {
        if (!data) return false;
        if (isSimulationClassroom(data)) return false;
        if (data.isDeleted || data.status === 'deleted') return false;
        if (tombstoneIds.has(data.id) || tombstoneIds.has(data.classroomId || '')) return false;
        return !data.schoolId || !studentUser.schoolId || data.schoolId === studentUser.schoolId;
      });
      list.sort((a, b) => {
        if (a.status === 'live' && b.status !== 'live') return -1;
        if (b.status === 'live' && a.status !== 'live') return 1;
        return (b.date + b.startTime).localeCompare(a.date + a.startTime);
      });
      return list;
    };

    // Initial load from local store
    const initialList = filterAndSort(getStoredClassrooms());
    if (initialList.length > 0) {
      setClassrooms(initialList);
      setLoading(false);
    }

    // Query server API for full synchronized list across all devices with client caching
    const fetchServerClassrooms = () => {
      fetchWithCache('/api/classrooms', undefined, 60000)
        .then(data => {
          if (data.success && Array.isArray(data.classrooms)) {
            const localStored = getStoredClassrooms();
            const mergedMap = new Map<string, LiveClassroom>();
            localStored.forEach(item => mergedMap.set(item.id, item));
            data.classrooms.forEach((item: LiveClassroom) => mergedMap.set(item.id, item));
            const combined = Array.from(mergedMap.values());

            try {
              localStorage.setItem('tg_virtual_classrooms_v1', JSON.stringify(combined));
            } catch (e) {}

            setClassrooms(filterAndSort(combined));
            setLoading(false);
          }
        })
        .catch(err => console.warn('Student classrooms server query warning:', err));
    };

    fetchServerClassrooms();
    // Only refresh on window focus rather than continuous aggressive 5-second polling
    const onFocus = () => {
      if (document.visibilityState === 'visible') {
        fetchServerClassrooms();
      }
    };
    window.addEventListener('visibilitychange', onFocus);

    const handleLocalUpdate = () => {
      setClassrooms(filterAndSort(getStoredClassrooms()));
    };
    window.addEventListener('tg_classrooms_updated', handleLocalUpdate);

    const unsub = onSnapshot(collection(db, 'classrooms'), (snapshot) => {
      const allCloudCls: LiveClassroom[] = [];
      snapshot.forEach((docSnap) => {
        allCloudCls.push({ id: docSnap.id, ...docSnap.data() } as LiveClassroom);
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
      console.warn('Student classrooms listener error (using local cache):', err);
      setLoading(false);
    });

    return () => {
      window.removeEventListener('visibilitychange', onFocus);
      window.removeEventListener('tg_classrooms_updated', handleLocalUpdate);
      unsub();
    };
  }, [studentUser.schoolId]);

  // Join by short code (e.g. CLS-1234) or direct ID (e.g. cls_k0xlk2a)
  const handleJoinByCode = (e: React.FormEvent) => {
    e.preventDefault();
    setCodeError('');
    const rawInput = codeInput.trim();
    if (!rawInput) return;

    onJoinClassroom(rawInput);
  };

  const todayStr = new Date().toISOString().slice(0, 10);
  const liveClassrooms = classrooms.filter(c => c.status === 'live' || c.status === 'paused');
  const upcomingClassrooms = classrooms.filter(c => c.status === 'scheduled' && c.date >= todayStr);
  const pastClassrooms = classrooms.filter(c => c.status === 'ended' || (c.status === 'scheduled' && c.date < todayStr));

  const filteredClassrooms = classrooms.filter(c => {
    if (!searchQuery) return true;
    const q = searchQuery.toLowerCase();
    return c.title.toLowerCase().includes(q) || 
           c.subject.toLowerCase().includes(q) || 
           c.code.toLowerCase().includes(q) || 
           c.staffName?.toLowerCase().includes(q);
  });

  return (
    <div className="space-y-6" id="student-classrooms-view">
      
      {/* 1. HERO BANNER & CODE QUICK JOIN */}
      <div className="bg-gradient-to-r from-slate-900 to-indigo-950 text-white p-6 md:p-8 rounded-2xl border border-slate-800 shadow-md flex flex-col md:flex-row items-start md:items-center justify-between gap-6">
        <div className="space-y-2 max-w-xl">
          <span className="text-[10px] font-black uppercase tracking-widest text-indigo-400 font-mono bg-indigo-950/80 px-2.5 py-1 rounded-full border border-indigo-800/60">
            Tonygists Virtual Classroom Academy
          </span>
          <h1 className="text-xl md:text-2xl font-black tracking-tight font-sans">
            Live Virtual Classrooms &amp; Video Lessons
          </h1>
          <p className="text-xs text-slate-300 leading-relaxed font-sans">
            Join live interactive lectures hosted by your teachers, participate on the collaborative whiteboard, ask questions, and download lecture notes.
          </p>
        </div>

        {/* Quick Join with Code Box */}
        <div className="w-full md:w-80 bg-slate-900/90 p-4 rounded-xl border border-slate-750 shadow-xl space-y-3">
          <span className="text-[11px] font-bold text-slate-200 uppercase tracking-wider block">
            Enter Classroom Code
          </span>
          <form onSubmit={handleJoinByCode} className="space-y-2">
            <div className="relative">
              <input
                type="text"
                value={codeInput}
                onChange={(e) => setCodeInput(e.target.value)}
                placeholder="e.g. CLS-8924"
                className="w-full bg-slate-950 border border-slate-700 rounded-lg py-2 pl-3 pr-10 text-xs font-mono font-bold text-indigo-300 placeholder-slate-500 uppercase focus:outline-none focus:ring-1 focus:ring-indigo-500"
              />
              <button
                type="submit"
                className="absolute right-1 top-1 bottom-1 px-2.5 bg-indigo-600 hover:bg-indigo-500 text-white rounded-md text-xs font-bold transition cursor-pointer flex items-center justify-center"
              >
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>
            {codeError && <p className="text-[10px] text-rose-400 font-medium">{codeError}</p>}
          </form>
        </div>
      </div>

      {/* 2. LIVE NOW BROADCASTS SECTION */}
      {liveClassrooms.length > 0 && (
        <div className="space-y-4" id="live-broadcasts-container">
          <h2 className="text-xs font-extrabold uppercase tracking-wider text-red-600 flex items-center gap-2 font-mono">
            <span className="w-2.5 h-2.5 rounded-full bg-red-500 animate-ping"></span>
            <span>Live Classrooms in Session ({liveClassrooms.length})</span>
          </h2>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {liveClassrooms.map((cls) => (
              <div 
                key={cls.id} 
                className="bg-white border-2 border-red-200 rounded-2xl p-5 shadow-sm hover:shadow-md transition-all flex flex-col justify-between space-y-4 relative overflow-hidden"
              >
                <div className="space-y-2">
                  <div className="flex justify-between items-start">
                    <span className="text-[9px] font-black font-mono px-2 py-0.5 rounded-full bg-red-100 text-red-700 flex items-center gap-1 uppercase tracking-wider">
                      <span className="w-1.5 h-1.5 rounded-full bg-red-500 animate-pulse"></span>
                      <span>BROADCASTING NOW</span>
                    </span>
                    <span className="text-[10px] font-mono font-bold text-slate-400 bg-slate-100 px-2 py-0.5 rounded">
                      {cls.code}
                    </span>
                  </div>

                  <h3 className="font-extrabold text-slate-900 text-base">{cls.title}</h3>
                  {cls.topic && <p className="text-xs text-indigo-600 font-semibold font-sans">Topic: {cls.topic}</p>}
                  <p className="text-xs text-slate-600 line-clamp-2">{cls.description || 'Live virtual classroom teaching.'}</p>
                </div>

                <div className="pt-3 border-t border-slate-100 flex items-center justify-between">
                  <div className="text-[11px] font-mono text-slate-500">
                    <span>Instructor: <strong className="text-slate-800">{cls.staffName}</strong></span>
                  </div>

                  <button
                    type="button"
                    onClick={() => onJoinClassroom(cls.id)}
                    className="px-4 py-2 bg-red-600 hover:bg-red-700 text-white font-extrabold text-xs rounded-xl flex items-center gap-1.5 shadow-sm transition-all cursor-pointer animate-pulse"
                  >
                    <Play className="w-3.5 h-3.5" />
                    <span>Join Class Now</span>
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* 3. UPCOMING & ALL SCHEDULED CLASSES */}
      <div className="space-y-4">
        <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3">
          <h2 className="text-xs font-extrabold uppercase tracking-wider text-slate-700 flex items-center gap-2">
            <Calendar className="w-4 h-4 text-indigo-600" />
            <span>Scheduled Classrooms ({upcomingClassrooms.length})</span>
          </h2>

          {/* Search Box */}
          <div className="relative w-full sm:w-64">
            <Search className="absolute left-3 top-2.5 h-3.5 w-3.5 text-slate-400" />
            <input
              type="text"
              placeholder="Search by subject or teacher..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full pl-9 pr-3 py-1.5 border border-slate-200 rounded-lg text-xs focus:ring-1 focus:ring-slate-900 focus:outline-none bg-white"
            />
          </div>
        </div>

        {filteredClassrooms.length === 0 ? (
          <div className="text-center py-20 bg-white rounded-2xl border border-slate-200 p-6 space-y-2">
            <Video className="w-8 h-8 mx-auto text-slate-300" />
            <p className="text-xs text-slate-500 font-medium">No classrooms scheduled at this time.</p>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {filteredClassrooms.map((cls) => {
              const isLive = cls.status === 'live' || cls.status === 'paused';
              return (
                <div 
                  key={cls.id} 
                  className="bg-white rounded-xl border border-slate-200 shadow-xs hover:shadow-sm transition-all p-4 flex flex-col justify-between space-y-3"
                >
                  <div className="space-y-2">
                    <div className="flex justify-between items-start">
                      <span className={`text-[9px] font-bold font-mono px-2 py-0.5 rounded-full uppercase ${
                        isLive ? 'bg-red-100 text-red-700' : 'bg-slate-100 text-slate-700'
                      }`}>
                        {isLive ? 'Live' : (cls.status === 'ended' ? 'Ended' : 'Scheduled')}
                      </span>
                      <span className="text-[10px] font-mono text-slate-400">{cls.code}</span>
                    </div>

                    <h3 className="font-extrabold text-slate-900 text-sm">{cls.title}</h3>
                    <p className="text-[11px] text-slate-500 line-clamp-2">{cls.description || 'Lesson objectives and study guide.'}</p>
                  </div>

                  <div className="space-y-2 pt-2 border-t border-slate-100 text-[10px] font-mono text-slate-500">
                    <div className="flex justify-between">
                      <span>Subject:</span>
                      <strong className="text-slate-800">{cls.subject}</strong>
                    </div>
                    <div className="flex justify-between">
                      <span>Date &amp; Time:</span>
                      <strong className="text-slate-800">{cls.date} at {cls.startTime}</strong>
                    </div>
                    <div className="flex justify-between">
                      <span>Instructor:</span>
                      <strong className="text-slate-800">{cls.staffName}</strong>
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => onJoinClassroom(cls.id)}
                    className={`w-full py-2 rounded-lg text-xs font-bold transition-all cursor-pointer flex items-center justify-center gap-1.5 ${
                      isLive 
                        ? 'bg-red-600 hover:bg-red-700 text-white' 
                        : 'bg-slate-900 hover:bg-slate-800 text-white'
                    }`}
                  >
                    <Play className="w-3.5 h-3.5" />
                    <span>{isLive ? 'Join Live Now' : 'Enter Classroom Room'}</span>
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </div>

    </div>
  );
};

import React, { useState, useEffect } from 'react';
import { 
  Video, 
  Play, 
  ArrowLeft, 
  Lock, 
  CheckCircle, 
  AlertCircle, 
  User, 
  BookOpen, 
  School,
  Clock,
  Calendar,
  RefreshCw,
  Trash2,
  HelpCircle,
  LogIn,
  KeyRound
} from 'lucide-react';
import { doc, onSnapshot, db } from '../../firebase';
import { LiveClassroom } from '../../types';
import { validateClassroomLink } from '../../services/classroomStorage';
import { isClassroomLiveStatus, isClassroomEndedStatus, isClassroomExpired } from '../../utils/classroomHelpers';
import { LiveClassroomRoom } from './LiveClassroomRoom';
import { navigateTo } from '../../utils/router';

interface ClassroomJoinScreenProps {
  classroomId: string;
  currentUser?: {
    uid: string;
    email: string;
    name?: string;
    fullName?: string;
    role?: string;
    schoolId?: string;
    schoolName?: string;
    regNumber?: string;
    classLevel?: string;
  } | null;
  onBack?: () => void;
}

export const ClassroomJoinScreen: React.FC<ClassroomJoinScreenProps> = ({
  classroomId: initialIdentifier,
  currentUser,
  onBack
}) => {
  const [identifier, setIdentifier] = useState(initialIdentifier);
  const [classroom, setClassroom] = useState<LiveClassroom | null>(null);
  const [isDeleted, setIsDeleted] = useState(false);
  const [notFound, setNotFound] = useState(false);
  const [networkError, setNetworkError] = useState(false);
  const [statusReason, setStatusReason] = useState('');
  const [validationState, setValidationState] = useState<string>('');
  const [loading, setLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [isInsideRoom, setIsInsideRoom] = useState(false);

  // Manual code search input if not found or switching
  const [manualCodeInput, setManualCodeInput] = useState('');

  // Guest input if not logged in
  const [guestName, setGuestName] = useState('');
  const [guestEmail, setGuestEmail] = useState('');
  const [guestRegNumber, setGuestRegNumber] = useState('');
  const [authError, setAuthError] = useState('');
  const [stableGuestUser, setStableGuestUser] = useState<any | null>(null);

  // 1. Resolve Classroom from ID or Code (Timeout-guarded validation — never hangs indefinitely)
  const resolveClassroom = async (lookupKey: string) => {
    setLoading(true);
    setAuthError('');
    setIsDeleted(false);
    setNotFound(false);
    setNetworkError(false);
    setStatusReason('');

    try {
      const result = await validateClassroomLink(lookupKey, currentUser ? {
        uid: currentUser.uid,
        email: currentUser.email,
        role: currentUser.role,
        schoolId: currentUser.schoolId,
        classLevel: currentUser.classLevel
      } : null);

      setValidationState(result.state);
      setStatusReason(result.reason || '');

      if (result.state === 'network_error' || result.networkError) {
        setNetworkError(true);
        setClassroom(null);
      } else if (result.isDeleted || result.state === 'deleted') {
        setIsDeleted(true);
        setClassroom(null);
      } else if (result.classroom) {
        setClassroom(result.classroom);
        setIsDeleted(false);
        setNotFound(false);
        setNetworkError(false);
        if (result.classroom.id && window.location.pathname !== `/classroom/${result.classroom.id}`) {
          window.history.replaceState({}, '', `/classroom/${result.classroom.id}`);
        }
      } else {
        setNotFound(true);
        setClassroom(null);
      }
    } catch (err) {
      console.warn('Error validating classroom:', err);
      setNetworkError(true);
      setStatusReason('Unable to validate this classroom link right now. Please retry.');
    } finally {
      setLoading(false);
      setIsRefreshing(false);
    }
  };

  useEffect(() => {
    if (initialIdentifier && initialIdentifier !== identifier) {
      setIdentifier(initialIdentifier);
    }
  }, [initialIdentifier]);

  useEffect(() => {
    if (identifier) {
      void resolveClassroom(identifier);
    } else {
      setLoading(false);
      setNotFound(true);
    }
  }, [identifier]);

  // 2. Real-time Subscription to Classroom Document (no infinite refetch loop when doc is absent in Firestore)
  useEffect(() => {
    if (!classroom?.id) return;

    const unsub = onSnapshot(doc(db, 'classrooms', classroom.id), (docSnap) => {
      if (docSnap.exists()) {
        const cloudData = { id: docSnap.id, ...docSnap.data() } as LiveClassroom;
        if (cloudData.isDeleted || cloudData.status === 'deleted') {
          setIsDeleted(true);
          setClassroom(null);
        } else {
          setClassroom((prev) => (prev ? { ...prev, ...cloudData } : cloudData));
        }
      }
    }, (err) => {
      console.warn('Real-time classroom subscription warning:', err);
    });

    return () => unsub();
  }, [classroom?.id]);

  // Handle Manual Code Submission from Error/Not Found Screen
  const handleManualCodeSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanCode = manualCodeInput.trim();
    if (!cleanCode) return;
    setIdentifier(cleanCode);
  };

  // Handle Redirect to Login while preserving the Classroom URL
  const handleRedirectToLogin = () => {
    const targetPath = classroom ? `/classroom/${classroom.id}` : window.location.pathname;
    try {
      localStorage.setItem('tg_auth_redirect', targetPath);
    } catch (e) {}
    navigateTo('/');
  };

  // Handle Join Submit
  const handleJoin = (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError('');
    if (!classroom) return;

    // Check Lock
    if (classroom.isLocked) {
      setAuthError('This classroom is currently locked by the instructor.');
      return;
    }

    // Check Authentication Requirement
    if (classroom.requireLogin && !currentUser) {
      setAuthError('This classroom requires you to log in with your Tonygists Student account.');
      return;
    }

    // Check Guest Required Name
    if (!currentUser && !guestName.trim()) {
      setAuthError('Please enter your full name to join the class.');
      return;
    }

    // Check Registration Number
    if (classroom.requireRegNumber && !currentUser?.regNumber && !guestRegNumber.trim()) {
      setAuthError('Registration / Student ID number is required for attendance tracking.');
      return;
    }

    // School Authorization Check
    if (classroom.schoolId && currentUser?.schoolId) {
      if (classroom.schoolId !== currentUser.schoolId && classroom.targetAudience?.type === 'schools') {
        const allowedSchools = classroom.targetAudience.schoolIds || [];
        if (!allowedSchools.includes(currentUser.schoolId)) {
          setAuthError(`Access Restricted: This classroom is exclusive to students of ${classroom.schoolName || 'the hosting school'}.`);
          return;
        }
      }
    }

    // Class/Level Target Check
    if (classroom.targetAudience?.type === 'classes' && currentUser?.classLevel) {
      const allowedClasses = classroom.targetAudience.classes || [];
      if (allowedClasses.length > 0 && !allowedClasses.includes(currentUser.classLevel)) {
        setAuthError(`Access Restricted: This session is designated for ${allowedClasses.join(', ')}.`);
        return;
      }
    }

    // Create stable participant profile
    let sessionUser = currentUser;
    if (!sessionUser) {
      const storedGuestUid = localStorage.getItem('tg_guest_persistent_id') || ('guest_' + Math.random().toString(36).substring(2, 9));
      localStorage.setItem('tg_guest_persistent_id', storedGuestUid);
      
      const cleanGuestName = guestName.trim() || 'Student';
      const cleanEmail = guestEmail.trim() || `${cleanGuestName.toLowerCase().replace(/[^a-z0-9]/g, '_')}@student.hub`;
      const cleanRegNumber = guestRegNumber.trim() || currentUser?.regNumber || ('TG/STU/' + new Date().getFullYear() + '/' + Math.floor(100000 + Math.random() * 900000));

      sessionUser = {
        uid: storedGuestUid,
        email: cleanEmail,
        name: cleanGuestName,
        fullName: cleanGuestName,
        role: 'student' as const,
        schoolId: classroom.schoolId || '',
        schoolName: classroom.schoolName || '',
        regNumber: cleanRegNumber
      };
      setStableGuestUser(sessionUser);
    }

    setIsInsideRoom(true);
  };

  // If inside active room, render the interactive LiveClassroomRoom
  if (isInsideRoom && classroom) {
    const activeSessionUser = currentUser || stableGuestUser || {
      uid: 'guest_active',
      email: `${(guestName || 'student').toLowerCase().replace(/[^a-z0-9]/g, '_')}@student.hub`,
      name: guestName || 'Student',
      fullName: guestName || 'Student',
      role: 'student' as const,
      schoolId: classroom.schoolId || '',
      schoolName: classroom.schoolName || '',
      regNumber: guestRegNumber || 'TG/STU/GUEST'
    };

    return (
      <LiveClassroomRoom
        classroomId={classroom.id}
        currentUser={activeSessionUser as any}
        onLeave={() => {
          setIsInsideRoom(false);
          if (onBack) onBack();
        }}
      />
    );
  }

  // Loading State
  if (loading) {
    return (
      <div className="min-h-[70vh] flex items-center justify-center p-4">
        <div className="max-w-md w-full bg-white rounded-2xl border border-slate-200 p-8 text-center space-y-4 shadow-sm">
          <div className="w-10 h-10 border-4 border-indigo-600 border-t-transparent rounded-full animate-spin mx-auto"></div>
          <h2 className="text-sm font-bold text-slate-800">Validating Virtual Classroom Link...</h2>
          <p className="text-xs text-slate-400 font-mono">Checking classroom status and access permissions</p>
        </div>
      </div>
    );
  }

  // NETWORK ERROR STATE (with Retry)
  if (networkError) {
    return (
      <div className="min-h-[75vh] flex items-center justify-center p-4">
        <div className="max-w-md w-full bg-white rounded-2xl border border-amber-200 p-8 text-center space-y-5 shadow-lg animate-fadeIn" id="classroom-network-error-state">
          <div className="w-14 h-14 bg-amber-50 border border-amber-200 text-amber-600 rounded-2xl flex items-center justify-center mx-auto">
            <AlertCircle className="w-7 h-7" />
          </div>
          <div className="space-y-2">
            <span className="text-[10px] font-black font-mono px-2.5 py-0.5 rounded-full bg-amber-100 text-amber-800 uppercase tracking-wider">
              Connection Interrupted
            </span>
            <h1 className="text-xl font-black text-slate-900 tracking-tight">Unable to Validate Classroom</h1>
            <p className="text-xs text-slate-600 leading-relaxed">
              {statusReason || 'The classroom server could not be reached right now. Please check your internet connection and retry.'}
            </p>
          </div>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => {
                setIsRefreshing(true);
                void resolveClassroom(identifier);
              }}
              className="flex-1 py-2.5 bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-xs rounded-xl flex items-center justify-center gap-2 cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isRefreshing ? 'animate-spin' : ''}`} />
              <span>Retry</span>
            </button>
            <button
              type="button"
              onClick={() => {
                if (onBack) onBack();
                else navigateTo('/');
              }}
              className="px-4 py-2.5 bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-xs rounded-xl cursor-pointer"
            >
              Back
            </button>
          </div>
        </div>
      </div>
    );
  }

  // STATE 4: DELETED CLASSROOM
  if (isDeleted) {
    return (
      <div className="min-h-[75vh] flex items-center justify-center p-4">
        <div className="max-w-md w-full bg-white rounded-2xl border border-rose-200 p-8 text-center space-y-5 shadow-lg animate-fadeIn" id="classroom-deleted-state">
          <div className="w-14 h-14 bg-rose-50 border border-rose-200 text-rose-600 rounded-2xl flex items-center justify-center mx-auto shadow-xs">
            <Trash2 className="w-7 h-7" />
          </div>

          <div className="space-y-2">
            <span className="text-[10px] font-black font-mono px-2.5 py-0.5 rounded-full bg-rose-100 text-rose-700 uppercase tracking-wider">
              Record Unavailable
            </span>
            <h1 className="text-xl font-black text-slate-900 tracking-tight">Classroom Deleted</h1>
            <p className="text-xs text-slate-600 leading-relaxed">
              This classroom has been deleted by the staff member or administrator and is no longer available.
            </p>
          </div>

          <div className="pt-2 border-t border-slate-100 space-y-3">
            <form onSubmit={handleManualCodeSubmit} className="flex gap-2">
              <input
                type="text"
                placeholder="Enter Another Code (e.g. CLS-9844)"
                value={manualCodeInput}
                onChange={(e) => setManualCodeInput(e.target.value)}
                className="flex-1 border border-slate-200 rounded-xl px-3 py-2 text-xs font-mono uppercase focus:ring-1 focus:ring-slate-900 focus:outline-none"
              />
              <button
                type="submit"
                className="px-4 py-2 bg-slate-900 hover:bg-slate-800 text-white font-bold text-xs rounded-xl cursor-pointer"
              >
                Find
              </button>
            </form>

            <button
              type="button"
              onClick={() => {
                if (onBack) onBack();
                else navigateTo('/');
              }}
              className="w-full py-2.5 bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-xs rounded-xl cursor-pointer transition-colors"
            >
              ← Back to Smart Test Hub
            </button>
          </div>
        </div>
      </div>
    );
  }

  // STATE 5: INVALID / NOT FOUND CLASSROOM
  if (notFound || !classroom) {
    return (
      <div className="min-h-[75vh] flex items-center justify-center p-4">
        <div className="max-w-md w-full bg-white rounded-2xl border border-slate-200 p-8 text-center space-y-5 shadow-lg animate-fadeIn" id="classroom-not-found-state">
          <div className="w-14 h-14 bg-amber-50 border border-amber-200 text-amber-600 rounded-2xl flex items-center justify-center mx-auto shadow-xs">
            <HelpCircle className="w-7 h-7" />
          </div>

          <div className="space-y-2">
            <span className="text-[10px] font-black font-mono px-2.5 py-0.5 rounded-full bg-amber-100 text-amber-800 uppercase tracking-wider">
              Lookup Failed
            </span>
            <h1 className="text-xl font-black text-slate-900 tracking-tight">Classroom Not Found</h1>
            <p className="text-xs text-slate-600 leading-relaxed">
              This classroom link or code is invalid. Please double check the link or enter a valid classroom code.
            </p>
          </div>

          <form onSubmit={handleManualCodeSubmit} className="space-y-2 text-left">
            <label className="block text-[10px] font-bold text-slate-700 uppercase tracking-wider">
              Enter Classroom Code
            </label>
            <div className="flex gap-2">
              <div className="relative flex-1">
                <KeyRound className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
                <input
                  type="text"
                  required
                  placeholder="e.g. CLS-9844"
                  value={manualCodeInput}
                  onChange={(e) => setManualCodeInput(e.target.value)}
                  className="w-full border border-slate-200 rounded-xl pl-9 pr-3 py-2 text-xs font-mono uppercase focus:ring-1 focus:ring-slate-900 focus:outline-none"
                />
              </div>
              <button
                type="submit"
                className="px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-xs rounded-xl cursor-pointer shadow-sm transition-all"
              >
                Join
              </button>
            </div>
          </form>

          <div className="pt-2 border-t border-slate-100">
            <button
              type="button"
              onClick={() => {
                if (onBack) onBack();
                else navigateTo('/');
              }}
              className="w-full py-2.5 bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-xs rounded-xl cursor-pointer transition-colors"
            >
              ← Back to Smart Test Hub
            </button>
          </div>
        </div>
      </div>
    );
  }

  // STATE 3: ENDED / CANCELLED / EXPIRED CLASSROOM
  const isExpired = validationState === 'expired' || isClassroomExpired(classroom as any);
  if (isClassroomEndedStatus(classroom.status) || classroom.status === 'cancelled' || isExpired) {
    return (
      <div className="min-h-[75vh] flex items-center justify-center p-4">
        <div className="max-w-md w-full bg-white rounded-2xl border border-slate-200 p-8 text-center space-y-5 shadow-lg animate-fadeIn" id="classroom-ended-state">
          <div className="w-14 h-14 bg-slate-100 border border-slate-200 text-slate-600 rounded-2xl flex items-center justify-center mx-auto shadow-xs">
            <Clock className="w-7 h-7" />
          </div>

          <div className="space-y-2">
            <span className="text-[10px] font-black font-mono px-2.5 py-0.5 rounded-full bg-slate-200 text-slate-700 uppercase tracking-wider">
              {classroom.status === 'cancelled' ? 'Cancelled Session' : isExpired ? 'Expired Link' : 'Concluded Session'}
            </span>
            <h1 className="text-xl font-black text-slate-900 tracking-tight">
              {classroom.status === 'cancelled' ? 'Classroom Cancelled' : isExpired ? 'Classroom Link Expired' : 'Classroom Ended'}
            </h1>
            <p className="text-xs text-slate-600 leading-relaxed">
              {statusReason ||
                (classroom.status === 'cancelled'
                  ? 'This classroom session has been cancelled.'
                  : isExpired
                  ? 'This classroom link has expired and can no longer be joined.'
                  : 'This classroom has ended and is no longer accepting participants.')}
            </p>
          </div>

          <div className="bg-slate-50 p-4 rounded-xl border border-slate-150 text-left text-xs space-y-1">
            <p><span className="font-bold text-slate-800">Class:</span> {classroom.title}</p>
            <p><span className="font-bold text-slate-800">Subject:</span> {classroom.subject}</p>
            <p><span className="font-bold text-slate-800">Teacher:</span> {classroom.staffName}</p>
            <p><span className="font-bold text-slate-800">School:</span> {classroom.schoolName || 'Tonygists Smart Test Hub'}</p>
          </div>

          <div className="pt-2 border-t border-slate-100 space-y-2">
            <button
              type="button"
              onClick={() => {
                if (onBack) onBack();
                else navigateTo('/');
              }}
              className="w-full py-2.5 bg-slate-900 hover:bg-slate-800 text-white font-bold text-xs rounded-xl cursor-pointer transition-colors"
            >
              Back to Smart Test Hub
            </button>
          </div>
        </div>
      </div>
    );
  }

  // STATE 2: SCHEDULED / NOT STARTED CLASSROOM
  const isLive = isClassroomLiveStatus(classroom.status);

  if (!isLive) {
    return (
      <div className="min-h-[75vh] flex items-center justify-center p-4">
        <div className="max-w-lg w-full bg-white rounded-2xl border border-slate-200 shadow-xl overflow-hidden animate-fadeIn" id="classroom-not-started-state">
          
          {/* Header */}
          <div className="bg-gradient-to-r from-slate-900 via-indigo-950 to-slate-900 text-white p-6 relative">
            <div className="flex items-center justify-between mb-3">
              <span className="text-[10px] font-black font-mono px-2.5 py-0.5 rounded-full bg-amber-500 text-slate-950 uppercase tracking-wider font-bold">
                SCHEDULED SESSION
              </span>
              <span className="text-[11px] font-mono text-indigo-200 bg-indigo-900/60 px-2 py-0.5 rounded border border-indigo-700/50">
                Code: {classroom.classroomCode || classroom.code}
              </span>
            </div>

            <h1 className="text-xl font-black tracking-tight">{classroom.title}</h1>
            {classroom.topic && <p className="text-xs text-indigo-300 font-medium mt-1">Topic: {classroom.topic}</p>}
          </div>

          {/* Body */}
          <div className="p-6 space-y-5">
            <div className="p-4 bg-amber-50/80 border border-amber-200/80 rounded-xl text-amber-900 text-xs space-y-1">
              <div className="flex items-center gap-1.5 font-black text-amber-950">
                <Clock className="w-4 h-4 text-amber-700" />
                <span>Classroom Not Started</span>
              </div>
              <p className="text-amber-800 leading-relaxed font-medium">
                Your teacher has not started this classroom yet. This page will automatically transition as soon as the session goes live.
              </p>
            </div>

            <div className="bg-slate-50 p-4 rounded-xl border border-slate-200/80 text-xs space-y-2">
              <div className="flex items-center gap-2 text-slate-700">
                <User className="w-4 h-4 text-slate-400" />
                <span><strong className="text-slate-900">Teacher:</strong> {classroom.staffName} ({classroom.staffEmail})</span>
              </div>
              <div className="flex items-center gap-2 text-slate-700">
                <BookOpen className="w-4 h-4 text-slate-400" />
                <span><strong className="text-slate-900">Subject:</strong> {classroom.subject} — {classroom.level}</span>
              </div>
              <div className="flex items-center gap-2 text-slate-700">
                <School className="w-4 h-4 text-slate-400" />
                <span><strong className="text-slate-900">School:</strong> {classroom.schoolName || 'Tonygists Smart Test Hub'}</span>
              </div>
              <div className="flex items-center gap-2 text-slate-700">
                <Calendar className="w-4 h-4 text-slate-400" />
                <span><strong className="text-slate-900">Date:</strong> {classroom.date}</span>
              </div>
              <div className="flex items-center gap-2 text-slate-700">
                <Clock className="w-4 h-4 text-slate-400" />
                <span><strong className="text-slate-900">Time:</strong> {classroom.startTime} ({classroom.durationMinutes} mins)</span>
              </div>
            </div>

            <div className="flex gap-3">
              <button
                type="button"
                onClick={() => {
                  setIsRefreshing(true);
                  resolveClassroom(classroom.id);
                }}
                disabled={isRefreshing}
                className="flex-1 py-3 bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-xs rounded-xl shadow-sm transition-all flex items-center justify-center gap-2 cursor-pointer"
              >
                <RefreshCw className={`w-4 h-4 ${isRefreshing ? 'animate-spin' : ''}`} />
                <span>Refresh Status</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  if (onBack) onBack();
                  else navigateTo('/');
                }}
                className="px-5 py-3 bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-xs rounded-xl transition-colors cursor-pointer"
              >
                Back
              </button>
            </div>
          </div>
        </div>
      </div>
    );
  }

  // STATE 1: ACTIVE / LIVE CLASSROOM (JOIN PAGE)
  return (
    <div className="min-h-[75vh] flex items-center justify-center p-4">
      <div className="max-w-xl w-full bg-white rounded-2xl border border-slate-200 shadow-xl overflow-hidden animate-fadeIn" id="classroom-active-join-screen">
        
        {/* Header Banner */}
        <div className="bg-gradient-to-r from-slate-900 via-indigo-950 to-slate-900 text-white p-6 relative">
          <div className="flex items-center justify-between mb-3">
            <span className="text-[10px] font-black font-mono px-3 py-1 rounded-full bg-red-600 text-white flex items-center gap-1.5 uppercase tracking-wider animate-pulse shadow-sm">
              <span className="w-2 h-2 rounded-full bg-white animate-ping"></span>
              <span>LIVE CLASSROOM</span>
            </span>

            <span className="text-[11px] font-mono text-indigo-200 bg-indigo-950 px-2.5 py-1 rounded border border-indigo-700/60 font-bold">
              Code: {classroom.classroomCode || classroom.code}
            </span>
          </div>

          <h1 className="text-xl font-black tracking-tight text-white">{classroom.title}</h1>
          {classroom.topic && <p className="text-xs text-indigo-300 font-semibold mt-1">Topic: {classroom.topic}</p>}
        </div>

        {/* Classroom Details */}
        <div className="p-6 space-y-5">
          <div className="space-y-2 text-xs text-slate-600 bg-slate-50 p-4 rounded-xl border border-slate-200/80">
            <p><span className="font-bold text-slate-900">Subject:</span> {classroom.subject} ({classroom.level})</p>
            <p><span className="font-bold text-slate-900">Teacher:</span> {classroom.staffName} ({classroom.staffEmail})</p>
            <p><span className="font-bold text-slate-900">School:</span> {classroom.schoolName || 'Tonygists Smart Test Hub'}</p>
            <p><span className="font-bold text-slate-900">Date & Time:</span> {classroom.date} at {classroom.startTime}</p>
            {classroom.description && (
              <p className="pt-2 border-t border-slate-200 text-slate-600 leading-relaxed font-sans">
                {classroom.description}
              </p>
            )}
          </div>

          {/* Locked Room Warning */}
          {classroom.isLocked && (
            <div className="p-3.5 bg-rose-50 border border-rose-200 rounded-xl flex items-center gap-2.5 text-xs font-semibold text-rose-800">
              <Lock className="w-4 h-4 text-rose-600 shrink-0" />
              <span>This classroom is currently locked by the host. Please wait for the teacher to unlock the session.</span>
            </div>
          )}

          {/* Auth Error Warning */}
          {authError && (
            <div className="p-3.5 bg-rose-50 border border-rose-200 rounded-xl flex items-center gap-2.5 text-xs font-bold text-rose-700 animate-fadeIn">
              <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
              <span>{authError}</span>
            </div>
          )}

          {/* Join Form */}
          <form onSubmit={handleJoin} className="space-y-4">
            {currentUser ? (
              <div className="p-4 rounded-xl bg-indigo-50/80 border border-indigo-200 flex items-center justify-between text-xs">
                <div>
                  <span className="text-[10px] font-mono text-indigo-700 uppercase font-bold block mb-0.5">Authenticated Participant</span>
                  <p className="font-extrabold text-indigo-950 text-sm">{currentUser.fullName || currentUser.name || currentUser.email}</p>
                  <p className="text-[11px] text-slate-500 font-mono mt-0.5">{currentUser.regNumber || currentUser.email} • {currentUser.schoolName || 'Student'}</p>
                </div>
                <CheckCircle className="w-6 h-6 text-indigo-600 shrink-0" />
              </div>
            ) : classroom.requireLogin ? (
              <div className="p-5 bg-indigo-50/70 border border-indigo-200 rounded-xl text-center space-y-3">
                <LogIn className="w-6 h-6 text-indigo-600 mx-auto" />
                <div>
                  <h3 className="text-xs font-bold text-indigo-950">Student Login Required</h3>
                  <p className="text-[11px] text-slate-600 mt-0.5">
                    This classroom requires an active student account. You will be returned here immediately after logging in.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={handleRedirectToLogin}
                  className="w-full py-2.5 bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-xs rounded-xl shadow-sm cursor-pointer transition-all flex items-center justify-center gap-1.5"
                >
                  <LogIn className="w-3.5 h-3.5" />
                  <span>Log In to Tonygists Hub</span>
                </button>
              </div>
            ) : (
              <div className="space-y-3.5">
                <div>
                  <label className="block text-[11px] font-bold text-slate-700 uppercase tracking-wider mb-1">
                    Your Full Name <span className="text-rose-500">*</span>
                  </label>
                  <input
                    type="text"
                    required
                    value={guestName}
                    onChange={(e) => setGuestName(e.target.value)}
                    placeholder="e.g. Samuel Adebayo"
                    className="w-full border border-slate-200 rounded-xl p-2.5 text-xs text-slate-900 focus:ring-1 focus:ring-slate-900 focus:outline-none"
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-bold text-slate-700 uppercase tracking-wider mb-1">
                    Email Address (Optional)
                  </label>
                  <input
                    type="email"
                    value={guestEmail}
                    onChange={(e) => setGuestEmail(e.target.value)}
                    placeholder="e.g. samuel@example.com"
                    className="w-full border border-slate-200 rounded-xl p-2.5 text-xs text-slate-900 focus:ring-1 focus:ring-slate-900 focus:outline-none"
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-bold text-slate-700 uppercase tracking-wider mb-1">
                    Student Registration / ID Number {classroom.requireRegNumber && <span className="text-rose-500">*</span>}
                  </label>
                  <input
                    type="text"
                    required={classroom.requireRegNumber}
                    value={guestRegNumber}
                    onChange={(e) => setGuestRegNumber(e.target.value)}
                    placeholder="e.g. STU/2026/0491"
                    className="w-full border border-slate-200 rounded-xl p-2.5 text-xs text-slate-900 font-mono focus:ring-1 focus:ring-slate-900 focus:outline-none"
                  />
                </div>
              </div>
            )}

            <button
              type="submit"
              disabled={classroom.isLocked}
              className="w-full py-3.5 bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white font-black text-xs uppercase tracking-wider rounded-xl transition-all shadow-md hover:shadow-indigo-500/20 cursor-pointer flex items-center justify-center gap-2"
            >
              <Play className="w-4 h-4 fill-white" />
              <span>Join Classroom</span>
            </button>
          </form>
        </div>

      </div>
    </div>
  );
};


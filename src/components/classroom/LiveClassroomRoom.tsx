import React, { useState, useEffect, useRef } from 'react';
import { 
  Mic, 
  MicOff, 
  Video, 
  VideoOff, 
  MonitorUp, 
  PhoneOff, 
  Hand, 
  MessageSquare, 
  Users, 
  HelpCircle, 
  BarChart2, 
  FileText, 
  Settings, 
  Lock, 
  Unlock, 
  VolumeX, 
  Play, 
  Pause, 
  Plus, 
  Trash2, 
  Check, 
  ThumbsUp, 
  Clock, 
  Shield, 
  ExternalLink, 
  Download, 
  Radio, 
  Maximize, 
  Minimize, 
  LayoutGrid, 
  UserCheck, 
  Share2,
  AlertTriangle,
  Award,
  Volume2,
  X,
  UploadCloud,
  Upload,
  Image as ImageIcon,
  FileDown,
  Paperclip,
  Bell,
  Pin,
  CornerDownRight,
  CheckCircle2,
  Loader2,
  Send
} from 'lucide-react';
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
  serverTimestamp,
  increment,
  db
} from '../../firebase';
import { 
  LiveClassroom, 
  ClassroomParticipant, 
  ClassroomMessage, 
  ClassroomQuestion, 
  ClassroomPoll, 
  ClassroomMaterial,
  ClassroomNotification,
  ClassroomRecording
} from '../../types';
import { getStoredClassrooms, updateClassroomFields } from '../../services/classroomStorage';
import { getAuthHeaders } from '../../services/firestore-adapter';
import {
  CloudflareRealtimeSessionClient,
  type RealtimeConnectionStatus
} from '../../services/cloudflareRealtimeClient';
import type {
  ClassroomParticipantRecord,
  PublishedTrackDescriptor
} from '../../utils/classroomHelpers';
import { ClassroomWhiteboard } from './ClassroomWhiteboard';
import { ClassroomLiveNotes } from './ClassroomLiveNotes';
import { ClassroomNoteViewerModal } from './ClassroomNoteViewerModal';
import { ClassroomVideoGallery, RemoteVideoTile } from './ClassroomVideoGallery';
import { jsPDF } from 'jspdf';


interface LiveClassroomRoomProps {
  classroomId: string;
  currentUser: {
    uid: string;
    email: string;
    name?: string;
    fullName?: string;
    role: 'staff' | 'student' | 'admin' | 'guest';
    schoolId?: string;
    schoolName?: string;
    regNumber?: string;
  };
  onLeave: () => void;
}

export const LiveClassroomRoom: React.FC<LiveClassroomRoomProps> = ({
  classroomId,
  currentUser,
  onLeave
}) => {
  // Main Classroom State
  const [classroom, setClassroom] = useState<LiveClassroom | null>(null);
  const [loading, setLoading] = useState(true);
  const [activeTab, setActiveTab] = useState<'chat' | 'participants' | 'qa' | 'polls' | 'materials' | 'settings' | null>('chat');
  const [stageMode, setStageMode] = useState<'speaker' | 'grid' | 'whiteboard' | 'notes'>('grid');
  const [pinnedParticipantId, setPinnedParticipantId] = useState<string | null>(null);
  const [isFullscreen, setIsFullscreen] = useState(false);

  // Subcollections State
  const [participants, setParticipants] = useState<ClassroomParticipant[]>([]);
  const [messages, setMessages] = useState<ClassroomMessage[]>([]);
  const [questions, setQuestions] = useState<ClassroomQuestion[]>([]);
  const [polls, setPolls] = useState<ClassroomPoll[]>([]);
  const [materials, setMaterials] = useState<ClassroomMaterial[]>([]);

  // AV & Device State
  const [isMuted, setIsMuted] = useState(false);
  const [isVideoOn, setIsVideoOn] = useState(true);
  const [isScreenSharing, setIsScreenSharing] = useState(false);
  const [isHandRaised, setIsHandRaised] = useState(false);
  const [speakingUserId, setSpeakingUserId] = useState<string | null>(null);

  // Chat input
  const [chatText, setChatText] = useState('');
  const [chatType, setChatType] = useState<'public' | 'teacher_direct'>('public');

  // New Question & Poll Forms
  const [newQuestionText, setNewQuestionText] = useState('');
  const [showNewPollModal, setShowNewPollModal] = useState(false);
  const [newPollQuestion, setNewPollQuestion] = useState('');
  const [newPollOptions, setNewPollOptions] = useState<string[]>(['', '']);

  // New Material & Notes Form State
  const [showNewMaterialModal, setShowNewMaterialModal] = useState(false);
  const [materialTitle, setMaterialTitle] = useState('');
  const [materialUrl, setMaterialUrl] = useState('');
  const [materialContent, setMaterialContent] = useState('');
  const [materialType, setMaterialType] = useState<'pdf' | 'doc' | 'image' | 'link' | 'cbt_exam' | 'note'>('pdf');
  const [materialExamId, setMaterialExamId] = useState('');
  const [materialUploadSource, setMaterialUploadSource] = useState<'device' | 'url'>('device');
  const [uploadedFileBase64, setUploadedFileBase64] = useState<string>('');
  const [uploadedFileName, setUploadedFileName] = useState<string>('');
  const [uploadedFileSize, setUploadedFileSize] = useState<string>('');
  const [isReadingFile, setIsReadingFile] = useState<boolean>(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [readingNote, setReadingNote] = useState<ClassroomMaterial | null>(null);

  // Audio & Stream refs
  const localVideoRef = useRef<HTMLVideoElement | null>(null);
  const screenVideoRef = useRef<HTMLVideoElement | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const screenStreamRef = useRef<MediaStream | null>(null);
  const chatBottomRef = useRef<HTMLDivElement | null>(null);

  // Cross-tab presence channel
  const presenceChannelRef = useRef<BroadcastChannel | null>(null);

  // Cloudflare Realtime SFU State (Zero third-party TURN, zero fake streams)
  const [realtimeStatus, setRealtimeStatus] = useState<RealtimeConnectionStatus>('checking');
  const [realtimeStatusMessage, setRealtimeStatusMessage] = useState<string>('Checking Cloudflare Realtime...');
  const [mediaNotice, setMediaNotice] = useState<string>('');
  const [hasLocalAudio, setHasLocalAudio] = useState(false);
  const [hasLocalVideo, setHasLocalVideo] = useState(false);
  const [audioDevices, setAudioDevices] = useState<MediaDeviceInfo[]>([]);
  const [videoDevices, setVideoDevices] = useState<MediaDeviceInfo[]>([]);
  const [selectedAudioDeviceId, setSelectedAudioDeviceId] = useState('');
  const [selectedVideoDeviceId, setSelectedVideoDeviceId] = useState('');
  const [showDeviceMenu, setShowDeviceMenu] = useState(false);

  const [remoteStreams, setRemoteStreams] = useState<{ [peerId: string]: MediaStream }>({});
  const [remoteScreenStream, setRemoteScreenStream] = useState<MediaStream | null>(null);
  const [remoteScreenOwnerId, setRemoteScreenOwnerId] = useState<string | null>(null);
  const remoteScreenVideoRef = useRef<HTMLVideoElement | null>(null);
  const realtimeClientRef = useRef<CloudflareRealtimeSessionClient | null>(null);
  const sfuSessionIdRef = useRef<string | null>(null);
  const publishedTracksRef = useRef<PublishedTrackDescriptor[]>([]);
  const sharedAudioCtxRef = useRef<AudioContext | null>(null);
  const audioAnalysersRef = useRef<Map<string, { source: MediaStreamAudioSourceNode; analyser: AnalyserNode; streamId: string }>>(new Map());
  const serverParticipantsRef = useRef<Map<string, ClassroomParticipant>>(new Map());
  const firestoreParticipantsRef = useRef<Map<string, ClassroomParticipant>>(new Map());
  const participantsRef = useRef<ClassroomParticipant[]>([]);
  const isMutedRef = useRef(isMuted);
  const isVideoOnRef = useRef(isVideoOn);
  const isHandRaisedRef = useRef(isHandRaised);
  const isScreenSharingRef = useRef(isScreenSharing);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const recordedChunksRef = useRef<Blob[]>([]);
  const whiteboardCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const compositorRafRef = useRef<number | null>(null);
  const compositorAudioCtxRef = useRef<AudioContext | null>(null);
  const stageModeRef = useRef(stageMode);
  const [isRecording, setIsRecording] = useState(false);
  const [activeRecordingId, setActiveRecordingId] = useState<string | null>(null);
  const [recordingStartedAt, setRecordingStartedAt] = useState<string | null>(null);
  const [recordingElapsedSec, setRecordingElapsedSec] = useState(0);
  const [recordingUploadState, setRecordingUploadState] = useState<'idle' | 'uploading' | 'processing' | 'ready' | 'error'>('idle');
  const [recordingStatusMsg, setRecordingStatusMsg] = useState('');
  const [readyRecordingPrompt, setReadyRecordingPrompt] = useState<{
    recording: ClassroomRecording;
    downloadUrl: string;
    fileName: string;
    isMp4Ready: boolean;
  } | null>(null);

  // Enhanced Q&A threading & official answer state
  const [serverQuestionsMap, setServerQuestionsMap] = useState<Map<string, ClassroomQuestion>>(new Map());
  const [replyingToQId, setReplyingToQId] = useState<string | null>(null);
  const [replyDraft, setReplyDraft] = useState('');
  const [answeringQId, setAnsweringQId] = useState<string | null>(null);
  const [answerDraft, setAnswerDraft] = useState('');
  const [unreadQaCount, setUnreadQaCount] = useState(0);
  const activeTabRef = useRef(activeTab);

  // Real-time notification popup queue (deduplicated per client)
  const [liveToast, setLiveToast] = useState<ClassroomNotification | null>(null);
  const seenNotificationIdsRef = useRef<Set<string>>(new Set());
  const notificationsHydratedRef = useRef(false);
  const liveToastTimerRef = useRef<number | null>(null);

  useEffect(() => { isMutedRef.current = isMuted; }, [isMuted]);
  useEffect(() => { isVideoOnRef.current = isVideoOn; }, [isVideoOn]);
  useEffect(() => { isHandRaisedRef.current = isHandRaised; }, [isHandRaised]);
  useEffect(() => { isScreenSharingRef.current = isScreenSharing; }, [isScreenSharing]);
  useEffect(() => { participantsRef.current = participants; }, [participants]);
  useEffect(() => { stageModeRef.current = stageMode; }, [stageMode]);
  useEffect(() => {
    activeTabRef.current = activeTab;
    if (activeTab === 'qa') setUnreadQaCount(0);
  }, [activeTab]);

  // Format elapsed seconds as HH:MM:SS
  const formatRecTimer = (secs: number) => {
    const s = Math.max(0, Math.floor(secs || 0));
    const h = Math.floor(s / 3600);
    const m = Math.floor((s % 3600) / 60);
    const r = s % 60;
    return [h, m, r].map((n) => String(n).padStart(2, '0')).join(':');
  };

  // Authoritative timestamp-based live recording timer (accurate across tab switches)
  useEffect(() => {
    const effectiveStart = recordingStartedAt || (classroom?.isRecording ? classroom?.activeRecordingStartedAt : null);
    if (!effectiveStart || (!isRecording && !classroom?.isRecording)) {
      if (!isRecording) setRecordingElapsedSec(0);
      return;
    }
    const startMs = new Date(effectiveStart).getTime();
    if (!Number.isFinite(startMs)) return;
    const tick = () => setRecordingElapsedSec(Math.max(0, Math.floor((Date.now() - startMs) / 1000)));
    tick();
    const id = window.setInterval(tick, 500);
    return () => window.clearInterval(id);
  }, [isRecording, recordingStartedAt, classroom?.isRecording, classroom?.activeRecordingStartedAt]);

  // Hydrate & poll Q&A threads (with replies & official answers) + real-time classroom notifications
  const fetchQuestionsAndNotifications = React.useCallback(async () => {
    if (!classroomId) return;
    try {
      const qRes = await fetch(`/api/classrooms/${encodeURIComponent(classroomId)}/questions`);
      if (qRes.ok) {
        const qData = await qRes.json();
        if (Array.isArray(qData?.questions)) {
          const nextMap = new Map<string, ClassroomQuestion>();
          qData.questions.forEach((item: any) => {
            if (item && item.id) {
              nextMap.set(item.id, {
                ...item,
                questionText: item.questionText || item.text || '',
                replies: Array.isArray(item.replies) ? item.replies : []
              });
            }
          });
          setServerQuestionsMap(nextMap);
        }
      }
    } catch {}

    try {
      const nRes = await fetch(`/api/classrooms/${encodeURIComponent(classroomId)}/notifications`);
      if (!nRes.ok) return;
      const nData = await nRes.json();
      const items: ClassroomNotification[] = Array.isArray(nData?.notifications) ? nData.notifications : [];
      if (!notificationsHydratedRef.current) {
        // Seed existing IDs on first load so reconnecting users do not get flooded with old popups
        items.forEach((n) => seenNotificationIdsRef.current.add(n.id));
        notificationsHydratedRef.current = true;
        return;
      }
      const newestUnseen = items
        .slice()
        .reverse()
        .filter((n) => n && n.id && !seenNotificationIdsRef.current.has(n.id));
      for (const n of newestUnseen) {
        seenNotificationIdsRef.current.add(n.id);
        if (n.type === 'new_question' && activeTabRef.current !== 'qa') {
          setUnreadQaCount((c) => c + 1);
        }
        // Do not toast a user's own question back to them
        if (n.actorId && n.actorId === currentUser.uid && (n.type === 'new_question' || n.type === 'new_reply')) {
          continue;
        }
        setLiveToast(n);
        if (liveToastTimerRef.current) window.clearTimeout(liveToastTimerRef.current);
        liveToastTimerRef.current = window.setTimeout(() => setLiveToast(null), 6500);
      }
    } catch {}
  }, [classroomId, currentUser.uid]);

  useEffect(() => {
    notificationsHydratedRef.current = false;
    seenNotificationIdsRef.current.clear();
    void fetchQuestionsAndNotifications();
    const id = window.setInterval(() => {
      void fetchQuestionsAndNotifications();
    }, 4000);
    return () => {
      window.clearInterval(id);
      if (liveToastTimerRef.current) window.clearTimeout(liveToastTimerRef.current);
    };
  }, [fetchQuestionsAndNotifications]);

  // Merge server API and Firestore participants without ever letting Firestore wipe out SFU tracks
  const mergeAndSetParticipants = React.useCallback(() => {
    const combined = new Map<string, ClassroomParticipant>();

    firestoreParticipantsRef.current.forEach((fp, id) => {
      if (fp.status === 'left' || fp.status === 'kicked') return;
      combined.set(id, { ...fp });
    });

    serverParticipantsRef.current.forEach((sp, id) => {
      if (sp.status === 'left' || sp.status === 'kicked') {
        combined.delete(id);
        return;
      }
      const existing = combined.get(id);
      if (existing) {
        combined.set(id, {
          ...existing,
          ...sp,
          // Preserve newest SFU session/track descriptors from either source
          sfuSessionId: sp.sfuSessionId || existing.sfuSessionId,
          publishedTracks:
            Array.isArray(sp.publishedTracks) && sp.publishedTracks.length > 0
              ? sp.publishedTracks
              : existing.publishedTracks
        });
      } else {
        combined.set(id, { ...sp });
      }
    });

    const merged = Array.from(combined.values());
    participantsRef.current = merged;
    setParticipants(merged);
  }, []);

  const isTeacher = 
    currentUser.role === 'staff' || 
    currentUser.role === 'admin' || 
    currentUser.role === 'super_admin' || 
    currentUser.role === 'teacher' ||
    Boolean(classroom && classroom.staffEmail && currentUser.email && classroom.staffEmail.toLowerCase() === currentUser.email.toLowerCase()) ||
    Boolean(classroom && classroom.staffId && currentUser.uid && classroom.staffId === currentUser.uid);

  const myParticipantId = `p_${(currentUser.uid || currentUser.email || 'guest').replace(/[^a-zA-Z0-9_-]/g, '_')}`;

  // Switch stage mode with synchronous broadcast to students if instructor
  const switchStageMode = (mode: 'speaker' | 'grid' | 'whiteboard' | 'notes') => {
    setStageMode(mode);
    if (isTeacher) {
      setClassroom(prev => prev ? { ...prev, activeStageMode: mode } : null);
      try {
        presenceChannelRef.current?.postMessage({
          type: 'stage_mode_changed',
          stageMode: mode
        });
      } catch (e) {}

      updateDoc(doc(db, 'classrooms', classroomId), { activeStageMode: mode }).catch(() => {});
      fetch(`/api/classrooms/${encodeURIComponent(classroomId)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ activeStageMode: mode })
      }).catch(() => {});
    }
  };

  // 1. Subscribe to Live Classroom Document & Server Polling
  useEffect(() => {
    // Initial local cache check
    const localCls = getStoredClassrooms().find(c => c.id === classroomId);
    if (localCls) {
      setClassroom(localCls);
      setLoading(false);
    }

    // Server API fetch & status check
    const pollServerStatus = async () => {
      try {
        const res = await fetch(`/api/classrooms/${encodeURIComponent(classroomId)}`);
        if (res.ok) {
          const data = await res.json();
          if (data?.success && data?.classroom) {
            const sc = data.classroom as LiveClassroom;
            setClassroom(prev => {
              if (!prev) return sc;
              // If status or live notes changed, update immediately!
              if (
                sc.status !== prev.status || 
                sc.isAudioMutedAll !== prev.isAudioMutedAll || 
                sc.isLocked !== prev.isLocked ||
                (sc.lectureNotes !== undefined && sc.lectureNotes !== prev.lectureNotes) ||
                (sc.activeStageMode !== undefined && sc.activeStageMode !== prev.activeStageMode)
              ) {
                return { ...prev, ...sc };
              }
              return prev;
            });
            if (sc.isAudioMutedAll && !isTeacher) {
              setIsMuted(true);
            }
            setLoading(false);
          }
        }
      } catch (err) {
        // silent fallback
      }
    };

    pollServerStatus();
    // Use a relaxed 30s backup interval instead of aggressive 2.5s polling since onSnapshot handles real-time updates
    const serverPollInterval = setInterval(() => {
      if (document.visibilityState === 'visible') {
        pollServerStatus();
      }
    }, 30000);

    const unsubClassroom = onSnapshot(doc(db, 'classrooms', classroomId), (snapshot) => {
      if (snapshot.exists()) {
        const data = { id: snapshot.id, ...snapshot.data() } as LiveClassroom;
        setClassroom(data);
        if (data.isAudioMutedAll && !isTeacher) {
          setIsMuted(true);
        }
      }
      setLoading(false);
    }, (err) => {
      console.warn('Classroom cloud fetch warning (using local store):', err);
      setLoading(false);
    });

    return () => {
      clearInterval(serverPollInterval);
      unsubClassroom();
    };
  }, [classroomId, isTeacher]);

  // 2. Register Participant Presence in Subcollection, Server API & Cross-Tab Broadcast Channel
  useEffect(() => {
    if (!classroomId) return;
    const participantRef = doc(db, 'classrooms', classroomId, 'participants', myParticipantId);

    const joinedTime = new Date().toISOString();
    const myName = currentUser.fullName || currentUser.name || currentUser.email.split('@')[0] || (isTeacher ? (classroom?.staffName || 'Teacher') : 'Student');

    const participantData: ClassroomParticipant = {
      id: myParticipantId,
      classroomId,
      userId: currentUser.uid || myParticipantId,
      userName: myName,
      userEmail: currentUser.email,
      userRole: isTeacher ? 'teacher' : (currentUser.role === 'admin' ? 'admin' : 'student'),
      regNumber: currentUser.regNumber || '',
      schoolId: currentUser.schoolId || '',
      schoolName: currentUser.schoolName || '',
      joinedAt: joinedTime,
      lastSeenAt: joinedTime,
      durationSeconds: 0,
      status: 'online',
      isHandRaised: false,
      isAudioMuted: false,
      isVideoOn: true,
      isScreenSharing: false
    };

    // 2a. Register into Cloud Firestore
    setDoc(participantRef, participantData, { merge: true }).catch(err => console.error('Participant register error:', err));

    // 2b. Register with Server API (including Cloudflare Realtime SFU session & published tracks)
    const syncWithServerParticipants = async () => {
      try {
        const livePayload = {
          ...participantData,
          isHandRaised: isHandRaisedRef.current,
          isAudioMuted: isMutedRef.current,
          isVideoOn: isVideoOnRef.current,
          isScreenSharing: isScreenSharingRef.current,
          sfuSessionId: sfuSessionIdRef.current || undefined,
          publishedTracks: publishedTracksRef.current
        };
        await fetch(`/api/classrooms/${encodeURIComponent(classroomId)}/participants`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(livePayload)
        });

        // Fetch authoritative participant list from server
        const pRes = await fetch(`/api/classrooms/${encodeURIComponent(classroomId)}/participants`, {
          cache: 'no-store'
        });
        if (pRes.ok) {
          const pData = await pRes.json();
          if (pData?.success && Array.isArray(pData.participants)) {
            const nextMap = new Map<string, ClassroomParticipant>();
            pData.participants.forEach((sp: ClassroomParticipant) => {
              if (sp?.id && sp.status !== 'left' && sp.status !== 'kicked') {
                nextMap.set(sp.id, sp);
              }
            });
            serverParticipantsRef.current = nextMap;
            mergeAndSetParticipants();
            // Subscribe to any newly advertised Cloudflare Realtime SFU remote tracks
            realtimeClientRef.current?.syncRemoteSubscriptions(
              participantsRef.current as ClassroomParticipantRecord[]
            ).catch(() => {});
          }
        }
      } catch {
        // silent fallback
      }
    };

    syncWithServerParticipants();

    // 2c. Multi-Window / Multi-Tab Broadcast Presence
    let channel: BroadcastChannel | null = null;
    try {
      channel = new BroadcastChannel(`tg_room_presence_${classroomId}`);
      presenceChannelRef.current = channel;
      // Announce arrival
      channel.postMessage({ type: 'user_joined', participant: participantData });
      // Request active peers
      channel.postMessage({ type: 'request_presence' });

      channel.onmessage = (event) => {
        if (event.data?.type === 'request_presence') {
          channel?.postMessage({ type: 'user_presence', participant: participantData });
        } else if (event.data?.type === 'user_joined' || event.data?.type === 'user_presence') {
          if (event.data?.participant && event.data.participant.id !== myParticipantId) {
            setParticipants(prev => {
              const map = new Map<string, ClassroomParticipant>();
              prev.forEach(p => map.set(p.id, p));
              map.set(event.data.participant.id, event.data.participant);
              return Array.from(map.values());
            });
          }
        } else if (event.data?.type === 'class_ended') {
          setClassroom(prev => prev ? { ...prev, status: 'ended', actualEndTime: event.data.actualEndTime || new Date().toISOString() } : null);
        } else if (event.data?.type === 'user_left') {
          const leftId = event.data.participantId;
          if (leftId) {
            setParticipants(prev => prev.filter(p => p.id !== leftId));
          }
        } else if (event.data?.type === 'participant_media_updated') {
          const { participantId, isAudioMuted, isVideoOn } = event.data;
          if (participantId && participantId !== myParticipantId) {
            setParticipants(prev => prev.map(p => {
              if (p.id === participantId || p.userId === participantId) {
                return {
                  ...p,
                  ...(isAudioMuted !== undefined ? { isAudioMuted } : {}),
                  ...(isVideoOn !== undefined ? { isVideoOn } : {})
                };
              }
              return p;
            }));
          }
        } else if (event.data?.type === 'lecture_notes_updated') {
          if (event.data.notes !== undefined) {
            setClassroom(prev => prev ? { ...prev, lectureNotes: event.data.notes } : null);
          }
        } else if (event.data?.type === 'whiteboard_update') {
          if (event.data.whiteboardData !== undefined) {
            setClassroom(prev => prev ? { ...prev, whiteboardData: event.data.whiteboardData } : null);
          }
        } else if (event.data?.type === 'stage_mode_changed') {
          if (event.data.stageMode) {
            setStageMode(event.data.stageMode);
          }
        } else if (event.data?.type === 'material_added') {
          if (event.data.material) {
            setMaterials(prev => {
              if (prev.some(m => m.id === event.data.material.id)) return prev;
              return [event.data.material, ...prev];
            });
          }
        }
      };
    } catch (e) {}

    // Heartbeat to maintain online status and duration (both in Firestore and Server API)
    const heartbeat = setInterval(() => {
      updateDoc(participantRef, {
        lastSeenAt: new Date().toISOString(),
        status: 'online',
        durationSeconds: increment(10)
      }).catch(() => {});

      syncWithServerParticipants();
      
      try {
        channel?.postMessage({ type: 'user_presence', participant: participantData });
      } catch (e) {}
    }, 4000);

    // Unload cleanup
    const handleBeforeUnload = () => {
      updateDoc(participantRef, { status: 'left' }).catch(() => {});
      fetch(`/api/classrooms/${encodeURIComponent(classroomId)}/participants/${encodeURIComponent(myParticipantId)}`, {
        method: 'DELETE',
        keepalive: true
      }).catch(() => {});
      try {
        channel?.postMessage({ type: 'user_left', participantId: myParticipantId });
      } catch (e) {}
    };
    window.addEventListener('beforeunload', handleBeforeUnload);

    return () => {
      clearInterval(heartbeat);
      window.removeEventListener('beforeunload', handleBeforeUnload);
      try {
        channel?.postMessage({ type: 'user_left', participantId: myParticipantId });
        channel?.close();
      } catch (e) {}
      presenceChannelRef.current = null;
      updateDoc(participantRef, { status: 'left' }).catch(() => {});
      fetch(`/api/classrooms/${encodeURIComponent(classroomId)}/participants/${encodeURIComponent(myParticipantId)}`, {
        method: 'DELETE'
      }).catch(() => {});
    };
  }, [classroomId, myParticipantId, isTeacher]);

  // Sync Audio/Video/HandRaise states to Firestore doc without restarting lifecycle
  useEffect(() => {
    if (!classroomId || !myParticipantId) return;
    const participantRef = doc(db, 'classrooms', classroomId, 'participants', myParticipantId);
    updateDoc(participantRef, {
      isHandRaised,
      isAudioMuted: isMuted,
      isVideoOn,
      isScreenSharing
    }).catch(() => {});
  }, [classroomId, myParticipantId, isHandRaised, isMuted, isVideoOn, isScreenSharing]);

  // 3. Real-time Subscriptions (Participants, Messages, Questions, Polls, Materials)
  useEffect(() => {
    if (!classroomId) return;

    // Participants Live Query (merged with server SFU metadata so tracks are never wiped)
    const qParticipants = collection(db, 'classrooms', classroomId, 'participants');
    const unsubParticipants = onSnapshot(qParticipants, (snap) => {
      const nextFs = new Map<string, ClassroomParticipant>();
      snap.forEach((docSnap) => {
        const p = { id: docSnap.id, ...docSnap.data() } as ClassroomParticipant;
        if (p.status !== 'left' && p.status !== 'kicked') {
          nextFs.set(p.id, p);
        }
      });
      firestoreParticipantsRef.current = nextFs;
      mergeAndSetParticipants();
    }, (err) => {
      console.warn('Participant subscription warning:', err);
    });

    // Messages
    const qMessages = query(collection(db, 'classrooms', classroomId, 'messages'), orderBy('createdAt', 'asc'));
    const unsubMessages = onSnapshot(qMessages, (snap) => {
      const msgs: ClassroomMessage[] = [];
      snap.forEach(doc => msgs.push({ id: doc.id, ...doc.data() } as ClassroomMessage));
      setMessages(msgs);
      setTimeout(() => chatBottomRef.current?.scrollIntoView({ behavior: 'smooth' }), 100);
    });

    // Questions
    const qQuestions = query(collection(db, 'classrooms', classroomId, 'questions'), orderBy('upvotes', 'desc'));
    const unsubQuestions = onSnapshot(qQuestions, (snap) => {
      const qs: ClassroomQuestion[] = [];
      snap.forEach(doc => qs.push({ id: doc.id, ...doc.data() } as ClassroomQuestion));
      setQuestions(qs);
    });

    // Polls
    const qPolls = query(collection(db, 'classrooms', classroomId, 'polls'), orderBy('createdAt', 'desc'));
    const unsubPolls = onSnapshot(qPolls, (snap) => {
      const pls: ClassroomPoll[] = [];
      snap.forEach(doc => pls.push({ id: doc.id, ...doc.data() } as ClassroomPoll));
      setPolls(pls);
    });

    // Materials
    const qMaterials = query(collection(db, 'classrooms', classroomId, 'materials'), orderBy('uploadedAt', 'desc'));
    const unsubMaterials = onSnapshot(qMaterials, (snap) => {
      const mats: ClassroomMaterial[] = [];
      snap.forEach(doc => mats.push({ id: doc.id, ...doc.data() } as ClassroomMaterial));
      setMaterials(mats);
    });

    return () => {
      unsubParticipants();
      unsubMessages();
      unsubQuestions();
      unsubPolls();
      unsubMaterials();
    };
  }, [classroomId]);

  // Compute Full Combined Participant List (Host + All Students + Self) - Strictly Deduplicated
  const displayedParticipants = React.useMemo(() => {
    const list: ClassroomParticipant[] = [];

    const hostEmail = (classroom?.staffEmail || 'tonygiststv@gmail.com').trim().toLowerCase();
    const hostId = classroom?.staffId || `p_${hostEmail.replace(/[^a-zA-Z0-9_-]/g, '_')}`;

    // Helper to find existing matching participant
    const findIndex = (item: Partial<ClassroomParticipant>) => {
      const itemEmail = (item.userEmail || '').trim().toLowerCase();
      const itemUid = item.userId ? String(item.userId).trim() : '';
      const itemId = item.id ? String(item.id).trim() : '';
      const itemReg = (item.regNumber || '').trim().toLowerCase();

      return list.findIndex(existing => {
        const eEmail = (existing.userEmail || '').trim().toLowerCase();
        const eUid = existing.userId ? String(existing.userId).trim() : '';
        const eId = existing.id ? String(existing.id).trim() : '';
        const eReg = (existing.regNumber || '').trim().toLowerCase();

        // Match by email
        if (itemEmail && eEmail && itemEmail === eEmail) return true;
        // Match by user ID
        if (itemUid && eUid && itemUid === eUid) return true;
        // Match by participant ID
        if (itemId && eId && itemId === eId) return true;
        // Match by reg number if present
        if (itemReg && eReg && itemReg === eReg) return true;
        return false;
      });
    };

    const upsert = (item: ClassroomParticipant) => {
      const idx = findIndex(item);
      if (idx >= 0) {
        list[idx] = {
          ...list[idx],
          ...item,
          userRole: (list[idx].userRole === 'teacher' || item.userRole === 'teacher') ? 'teacher' : item.userRole,
          status: item.status === 'online' ? 'online' : list[idx].status,
          userName: item.userName || list[idx].userName
        };
      } else {
        list.push(item);
      }
    };

    // 1. Real-time participants only (include host entry if teacher has joined or when alone viewing room)
    const hasTeacherOnline = participants.some(
      (p) =>
        p.status !== 'left' &&
        p.status !== 'kicked' &&
        (p.userRole === 'teacher' ||
          (classroom?.staffId && p.userId === classroom.staffId) ||
          (hostEmail && p.userEmail?.toLowerCase() === hostEmail))
    );
    if (!hasTeacherOnline && isTeacher && classroom?.staffName) {
      upsert({
        id: hostId,
        classroomId,
        userId: hostId,
        userName: classroom.staffName,
        userEmail: hostEmail,
        userRole: 'teacher',
        schoolName: classroom.schoolName || 'Tonygists Smart Test Hub',
        joinedAt: classroom.scheduledAt || new Date().toISOString(),
        lastSeenAt: new Date().toISOString(),
        durationSeconds: 0,
        status: 'online',
        isHandRaised: false,
        isAudioMuted: isMuted,
        isVideoOn,
        isScreenSharing
      });
    }

    // 2. Real-time participants from Server API & Cloud Firestore
    participants.forEach((p) => {
      if (p.status !== 'left' && p.status !== 'kicked') {
        const pEmail = (p.userEmail || '').trim().toLowerCase();
        const isHost = Boolean(
          p.userRole === 'teacher' ||
          (classroom?.staffId && p.userId === classroom.staffId) ||
          (hostEmail && pEmail === hostEmail)
        );

        upsert({
          ...p,
          userRole: isHost ? 'teacher' : p.userRole
        });
      }
    });

    // 3. Current Active User (Self)
    const myEmail = (currentUser.email || '').trim().toLowerCase();
    const myName = currentUser.fullName || currentUser.name || (myEmail ? myEmail.split('@')[0] : (isTeacher ? (classroom?.staffName || 'Teacher') : 'Student'));
    const myRole = isTeacher ? 'teacher' : (currentUser.role === 'admin' ? 'admin' : 'student');

    if (isTeacher) {
      // If current user is the host/teacher, merge directly into the host record
      const hostIdx = list.findIndex(p => p.userRole === 'teacher' || (hostEmail && p.userEmail?.toLowerCase() === hostEmail));
      if (hostIdx >= 0) {
        list[hostIdx] = {
          ...list[hostIdx],
          id: myParticipantId,
          userId: currentUser.uid || myParticipantId,
          userName: myName || list[hostIdx].userName,
          userEmail: myEmail || list[hostIdx].userEmail,
          userRole: 'teacher',
          isAudioMuted: isMuted,
          isVideoOn,
          isScreenSharing,
          isHandRaised
        };
      } else {
        upsert({
          id: myParticipantId,
          classroomId,
          userId: currentUser.uid || myParticipantId,
          userName: myName,
          userEmail: myEmail || hostEmail,
          userRole: 'teacher',
          regNumber: currentUser.regNumber || '',
          schoolId: currentUser.schoolId || '',
          schoolName: currentUser.schoolName || '',
          joinedAt: new Date().toISOString(),
          lastSeenAt: new Date().toISOString(),
          durationSeconds: 0,
          status: 'online',
          isHandRaised,
          isAudioMuted: isMuted,
          isVideoOn,
          isScreenSharing
        });
      }
    } else {
      // Student / Participant Self
      upsert({
        id: myParticipantId,
        classroomId,
        userId: currentUser.uid || myParticipantId,
        userName: myName,
        userEmail: myEmail,
        userRole: myRole,
        regNumber: currentUser.regNumber || '',
        schoolId: currentUser.schoolId || '',
        schoolName: currentUser.schoolName || '',
        joinedAt: new Date().toISOString(),
        lastSeenAt: new Date().toISOString(),
        durationSeconds: 0,
        status: 'online',
        isHandRaised,
        isAudioMuted: isMuted,
        isVideoOn,
        isScreenSharing
      });
    }

    // Sort: Host/Teachers first, then current user, then alphabetical
    return list.sort((a, b) => {
      if (a.userRole === 'teacher' && b.userRole !== 'teacher') return -1;
      if (b.userRole === 'teacher' && a.userRole !== 'teacher') return 1;
      if (a.id === myParticipantId || a.userId === currentUser.uid) return -1;
      if (b.id === myParticipantId || b.userId === currentUser.uid) return 1;
      return a.userName.localeCompare(b.userName);
    });
  }, [classroom, participants, currentUser, isTeacher, isHandRaised, isMuted, isVideoOn, isScreenSharing, myParticipantId, classroomId]);

  // Helper: Refresh available cameras and microphones
  const refreshMediaDevices = async () => {
    try {
      if (!navigator.mediaDevices?.enumerateDevices) return;
      const devices = await navigator.mediaDevices.enumerateDevices();
      const mics = devices.filter((d) => d.kind === 'audioinput');
      const cams = devices.filter((d) => d.kind === 'videoinput');
      setAudioDevices(mics);
      setVideoDevices(cams);
      setSelectedAudioDeviceId((prev) => prev || mics[0]?.deviceId || '');
      setSelectedVideoDeviceId((prev) => prev || cams[0]?.deviceId || '');
    } catch {
      // Ignore if enumerateDevices is blocked
    }
  };

  // Helper: Broadcast current published SFU tracks into presence (Server API + Firestore) immediately
  const pushPresenceNow = async (overrides?: Partial<ClassroomParticipant> & { sfuSessionId?: string | null; publishedTracks?: PublishedTrackDescriptor[] }) => {
    const payload: Record<string, any> = {
      id: myParticipantId,
      classroomId,
      userId: currentUser.uid || myParticipantId,
      userName: currentUser.fullName || currentUser.name || currentUser.email,
      userEmail: currentUser.email,
      userRole: isTeacher ? 'teacher' : (currentUser.role === 'admin' ? 'admin' : 'student'),
      isAudioMuted: isMutedRef.current,
      isVideoOn: isVideoOnRef.current,
      isHandRaised: isHandRaisedRef.current,
      isScreenSharing: isScreenSharingRef.current,
      status: 'online',
      sfuSessionId: sfuSessionIdRef.current || undefined,
      publishedTracks: publishedTracksRef.current,
      ...overrides
    };

    try {
      await fetch(`/api/classrooms/${encodeURIComponent(classroomId)}/participants`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });
    } catch {
      // silent
    }

    // Also mirror SFU session/track descriptors into Firestore so cross-device late joiners see every track immediately
    if (classroomId && myParticipantId && (overrides?.sfuSessionId !== undefined || overrides?.publishedTracks !== undefined)) {
      const cleanPatch: Record<string, any> = {
        lastSeenAt: new Date().toISOString()
      };
      if (payload.sfuSessionId) cleanPatch.sfuSessionId = payload.sfuSessionId;
      if (Array.isArray(payload.publishedTracks)) cleanPatch.publishedTracks = payload.publishedTracks;
      updateDoc(doc(db, 'classrooms', classroomId, 'participants', myParticipantId), cleanPatch).catch(() => {});
    }
  };

  // 4. Initialize Real Local Media (Camera & Mic) + Cloudflare Realtime SFU Client
  useEffect(() => {
    let mounted = true;

    const client = new CloudflareRealtimeSessionClient({
      classroomId,
      participantId: myParticipantId,
      onStatus: (status, message) => {
        if (!mounted) return;
        setRealtimeStatus(status);
        setRealtimeStatusMessage(message || '');
      },
      onPublishedChanged: (sessionId, tracks) => {
        sfuSessionIdRef.current = sessionId;
        publishedTracksRef.current = tracks;
        void pushPresenceNow({ sfuSessionId: sessionId, publishedTracks: tracks });
      },
      onRemoteTrack: (evt) => {
        if (!mounted) return;
        if (evt.source === 'screen') {
          const sStream = new MediaStream([evt.track]);
          setRemoteScreenStream(sStream);
          setRemoteScreenOwnerId(evt.participantId);
          return;
        }
        setRemoteStreams((prev) => {
          const existing = prev[evt.participantId];
          const nextTracks = existing
            ? existing.getTracks().filter((t) => t.kind !== evt.kind)
            : [];
          nextTracks.push(evt.track);
          return {
            ...prev,
            [evt.participantId]: new MediaStream(nextTracks)
          };
        });
      },
      onRemoteTrackEnded: (participantId, source) => {
        if (!mounted) return;
        if (source === 'screen') {
          setRemoteScreenOwnerId((prev) => {
            if (prev === participantId) {
              setRemoteScreenStream(null);
              return null;
            }
            return prev;
          });
          return;
        }
        setRemoteStreams((prev) => {
          const existing = prev[participantId];
          if (!existing) return prev;
          const remaining = existing.getTracks().filter((t) =>
            source === 'microphone' ? t.kind !== 'audio' : t.kind !== 'video'
          );
          if (remaining.length === 0) {
            const copy = { ...prev };
            delete copy[participantId];
            return copy;
          }
          return { ...prev, [participantId]: new MediaStream(remaining) };
        });
      }
    });

    realtimeClientRef.current = client;

    const acquireAndConnect = async () => {
      // Acquire real camera/mic with graceful audio-only -> listen-only fallback (NEVER fake streams)
      let stream: MediaStream | null = null;
      if (navigator.mediaDevices?.getUserMedia) {
        try {
          stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: true });
          if (mounted) setMediaNotice('');
        } catch (avErr: any) {
          try {
            stream = await navigator.mediaDevices.getUserMedia({ audio: true, video: false });
            if (mounted) {
              setIsVideoOn(false);
              setMediaNotice('Camera unavailable or denied. Joined with live microphone audio only.');
            }
          } catch (audioErr: any) {
            if (mounted) {
              setIsMuted(true);
              setIsVideoOn(false);
              setMediaNotice(
                audioErr?.name === 'NotAllowedError'
                  ? 'Camera and microphone permissions were denied. You are in listen-only mode — allow permissions in your browser to speak.'
                  : 'No camera or microphone detected. You are in listen-only mode.'
              );
            }
          }
        }
      } else if (mounted) {
        setIsMuted(true);
        setIsVideoOn(false);
        setMediaNotice('This browser does not support camera/microphone capture. Joined in listen-only mode.');
      }

      if (!mounted) {
        stream?.getTracks().forEach((t) => t.stop());
        return;
      }

      if (stream) {
        mediaStreamRef.current = stream;
        setHasLocalAudio(stream.getAudioTracks().length > 0);
        setHasLocalVideo(stream.getVideoTracks().length > 0);
        if (localVideoRef.current) {
          localVideoRef.current.srcObject = stream;
        }
      }

      void refreshMediaDevices();

      const connected = await client.connect();
      if (connected && stream && mounted) {
        await client.publishLocalStream(stream).catch((pubErr) => {
          console.warn('Cloudflare Realtime publish warning:', pubErr);
        });
      }
      if (connected && mounted && participantsRef.current.length > 0) {
        await client.syncRemoteSubscriptions(participantsRef.current as ClassroomParticipantRecord[]).catch(() => {});
      }
    };

    void acquireAndConnect();

    return () => {
      mounted = false;
      client.close();
      realtimeClientRef.current = null;
      sfuSessionIdRef.current = null;
      publishedTracksRef.current = [];
      if (mediaStreamRef.current) {
        mediaStreamRef.current.getTracks().forEach((track) => track.stop());
        mediaStreamRef.current = null;
      }
      if (screenStreamRef.current) {
        screenStreamRef.current.getTracks().forEach((track) => track.stop());
        screenStreamRef.current = null;
      }
      if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
        try {
          mediaRecorderRef.current.stop();
        } catch {}
      }
      audioAnalysersRef.current.forEach(({ source, analyser }) => {
        try { source.disconnect(); } catch {}
        try { analyser.disconnect(); } catch {}
      });
      audioAnalysersRef.current.clear();
      if (sharedAudioCtxRef.current) {
        sharedAudioCtxRef.current.close().catch(() => {});
        sharedAudioCtxRef.current = null;
      }
    };
  }, [classroomId, myParticipantId]);

  // Enforce Mute All on local mic track ONLY (never mutes remote audio playback)
  useEffect(() => {
    if (classroom?.isAudioMutedAll && !isTeacher) {
      setIsMuted(true);
      if (mediaStreamRef.current) {
        mediaStreamRef.current.getAudioTracks().forEach((t) => {
          t.enabled = false;
        });
      }
    }
  }, [classroom?.isAudioMutedAll, isTeacher]);

  // Cleanly disconnect camera/mic and SFU when teacher ends the classroom
  useEffect(() => {
    if (classroom?.status === 'ended') {
      realtimeClientRef.current?.close();
      realtimeClientRef.current = null;
      if (mediaStreamRef.current) {
        mediaStreamRef.current.getTracks().forEach((t) => t.stop());
        mediaStreamRef.current = null;
      }
      if (screenStreamRef.current) {
        screenStreamRef.current.getTracks().forEach((t) => t.stop());
        screenStreamRef.current = null;
      }
      setRemoteStreams({});
      setRemoteScreenStream(null);
      setRemoteScreenOwnerId(null);
    }
  }, [classroom?.status]);

  // Keep remote subscriptions synced AND prune departed participant streams immediately
  useEffect(() => {
    const activeIds = new Set(participants.map((p) => p.id));
    setRemoteStreams((prev) => {
      let changed = false;
      const next: { [peerId: string]: MediaStream } = {};
      for (const [peerId, stream] of Object.entries(prev) as [string, MediaStream][]) {
        if (activeIds.has(peerId)) {
          next[peerId] = stream;
        } else {
          changed = true;
          const entry = audioAnalysersRef.current.get(peerId);
          if (entry) {
            try { entry.source.disconnect(); } catch {}
            try { entry.analyser.disconnect(); } catch {}
            audioAnalysersRef.current.delete(peerId);
          }
        }
      }
      return changed ? next : prev;
    });

    if (!realtimeClientRef.current || realtimeStatus !== 'connected') return;
    realtimeClientRef.current
      .syncRemoteSubscriptions(participants as ClassroomParticipantRecord[])
      .catch(() => {});
  }, [participants, realtimeStatus]);

  // Bind local & remote screen share video elements
  useEffect(() => {
    if (localVideoRef.current && mediaStreamRef.current) {
      if (localVideoRef.current.srcObject !== mediaStreamRef.current) {
        localVideoRef.current.srcObject = mediaStreamRef.current;
      }
      localVideoRef.current.play().catch(() => {});
    }
  }, [isVideoOn, stageMode, isTeacher, hasLocalVideo, pinnedParticipantId, displayedParticipants.length]);

  useEffect(() => {
    if (remoteScreenVideoRef.current && remoteScreenStream) {
      remoteScreenVideoRef.current.srcObject = remoteScreenStream;
      remoteScreenVideoRef.current.play().catch(() => {});
    }
  }, [remoteScreenStream, stageMode]);

  // Active speaker indicator using ONE shared Web Audio AudioContext (scales to 12+ users safely)
  useEffect(() => {
    const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
    if (!AudioCtx) return;

    const timer = setInterval(() => {
      let loudestId: string | null = null;
      let loudestLevel = 22;

      const checkStream = (id: string, stream: MediaStream | null | undefined) => {
        if (!stream || stream.getAudioTracks().filter((t) => t.enabled && t.readyState === 'live').length === 0) return;
        if (!sharedAudioCtxRef.current || sharedAudioCtxRef.current.state === 'closed') {
          try {
            sharedAudioCtxRef.current = new AudioCtx();
          } catch {
            return;
          }
        }
        const ctx = sharedAudioCtxRef.current;
        let entry = audioAnalysersRef.current.get(id);
        if (!entry || entry.streamId !== stream.id) {
          if (entry) {
            try { entry.source.disconnect(); } catch {}
            try { entry.analyser.disconnect(); } catch {}
          }
          try {
            const source = ctx.createMediaStreamSource(stream);
            const analyser = ctx.createAnalyser();
            analyser.fftSize = 256;
            source.connect(analyser);
            entry = { source, analyser, streamId: stream.id };
            audioAnalysersRef.current.set(id, entry);
          } catch {
            return;
          }
        }
        const data = new Uint8Array(entry.analyser.frequencyBinCount);
        entry.analyser.getByteFrequencyData(data);
        const avg = data.reduce((sum, v) => sum + v, 0) / (data.length || 1);
        if (avg > loudestLevel) {
          loudestLevel = avg;
          loudestId = id;
        }
      };

      if (!isMuted) checkStream(myParticipantId, mediaStreamRef.current);
      (Object.entries(remoteStreams) as [string, MediaStream][]).forEach(([peerId, stream]) =>
        checkStream(peerId, stream)
      );

      setSpeakingUserId(loudestId);
    }, 350);

    return () => clearInterval(timer);
  }, [remoteStreams, isMuted, myParticipantId]);

  // Device switching helpers (camera & microphone)
  const switchAudioDevice = async (deviceId: string) => {
    setSelectedAudioDeviceId(deviceId);
    if (!navigator.mediaDevices?.getUserMedia) return;
    try {
      const next = await navigator.mediaDevices.getUserMedia({ audio: { deviceId: { exact: deviceId } }, video: false });
      const newTrack = next.getAudioTracks()[0];
      if (!newTrack) return;
      newTrack.enabled = !isMuted;
      if (mediaStreamRef.current) {
        mediaStreamRef.current.getAudioTracks().forEach((t) => {
          t.stop();
          mediaStreamRef.current?.removeTrack(t);
        });
        mediaStreamRef.current.addTrack(newTrack);
      } else {
        mediaStreamRef.current = new MediaStream([newTrack]);
      }
      setHasLocalAudio(true);
      await realtimeClientRef.current?.replaceLocalTrack('microphone', newTrack);
    } catch (err) {
      console.warn('Microphone switch failed:', err);
    }
  };

  const switchVideoDevice = async (deviceId: string) => {
    setSelectedVideoDeviceId(deviceId);
    if (!navigator.mediaDevices?.getUserMedia) return;
    try {
      const next = await navigator.mediaDevices.getUserMedia({ video: { deviceId: { exact: deviceId } }, audio: false });
      const newTrack = next.getVideoTracks()[0];
      if (!newTrack) return;
      newTrack.enabled = isVideoOn;
      if (mediaStreamRef.current) {
        mediaStreamRef.current.getVideoTracks().forEach((t) => {
          t.stop();
          mediaStreamRef.current?.removeTrack(t);
        });
        mediaStreamRef.current.addTrack(newTrack);
      } else {
        mediaStreamRef.current = new MediaStream([newTrack]);
      }
      setHasLocalVideo(true);
      if (localVideoRef.current) localVideoRef.current.srcObject = mediaStreamRef.current;
      await realtimeClientRef.current?.replaceLocalTrack('camera', newTrack);
    } catch (err) {
      console.warn('Camera switch failed:', err);
    }
  };

  // Screen share handler (publishes dedicated `screen` track via Cloudflare Realtime SFU)
  const toggleScreenShare = async () => {
    if (isScreenSharing) {
      if (screenStreamRef.current) {
        screenStreamRef.current.getTracks().forEach((track) => track.stop());
        screenStreamRef.current = null;
      }
      await realtimeClientRef.current?.unpublishSource('screen').catch(() => {});
      setIsScreenSharing(false);
      void pushPresenceNow({ isScreenSharing: false });
    } else {
      try {
        if (navigator.mediaDevices?.getDisplayMedia) {
          const screenStream = await navigator.mediaDevices.getDisplayMedia({ video: true });
          const screenTrack = screenStream.getVideoTracks()[0];
          screenStreamRef.current = screenStream;
          if (screenVideoRef.current) {
            screenVideoRef.current.srcObject = screenStream;
          }
          setIsScreenSharing(true);
          if (screenTrack) {
            await realtimeClientRef.current?.publishScreenTrack(screenTrack).catch((err) => {
              console.warn('Cloudflare screen track publish warning:', err);
            });
            screenTrack.onended = () => {
              screenStreamRef.current = null;
              setIsScreenSharing(false);
              void realtimeClientRef.current?.unpublishSource('screen').catch(() => {});
              void pushPresenceNow({ isScreenSharing: false });
            };
          }
          void pushPresenceNow({ isScreenSharing: true });
        } else {
          setMediaNotice('Screen sharing is not supported in this browser.');
        }
      } catch (err) {
        console.warn('Screen share canceled or denied:', err);
      }
    }
  };

  // Composite recording pipeline: captures video gallery / screen share / live whiteboard + mixed audio -> R2 + FFmpeg MP4
  const cleanupCompositor = () => {
    if (compositorRafRef.current) {
      cancelAnimationFrame(compositorRafRef.current);
      compositorRafRef.current = null;
    }
    if (compositorAudioCtxRef.current) {
      compositorAudioCtxRef.current.close().catch(() => {});
      compositorAudioCtxRef.current = null;
    }
  };

  const uploadRecordingBlob = async (
    blob: Blob,
    recId: string | null,
    startedAtIso: string,
    durationSec: number,
    mimeType: string
  ) => {
    setRecordingUploadState('uploading');
    setRecordingStatusMsg('Uploading recording to Cloudflare R2 and converting to MP4...');
    try {
      const authHeaders = await getAuthHeaders(true);
      const title = `${classroom?.title || 'Classroom'} — ${new Date(startedAtIso).toLocaleDateString()}`;
      const res = await fetch(`/api/classrooms/${encodeURIComponent(classroomId)}/recordings/upload`, {
        method: 'POST',
        headers: {
          ...authHeaders,
          'Content-Type': mimeType.split(';')[0] || 'video/webm',
          'x-source-mime': mimeType || 'video/webm',
          'x-recording-id': recId || '',
          'x-started-at': startedAtIso,
          'x-duration-seconds': String(Math.max(0, Math.round(durationSec))),
          'x-recording-title': encodeURIComponent(title)
        },
        body: blob
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.success || !data?.recording) {
        throw new Error(data?.error || 'Recording upload failed.');
      }
      const savedRec: ClassroomRecording = data.recording;
      const isMp4Ready = Boolean(savedRec.downloadReady && savedRec.processingStatus === 'ready');
      setRecordingUploadState(isMp4Ready ? 'ready' : 'processing');
      setRecordingStatusMsg(
        isMp4Ready
          ? 'MP4 recording saved to Cloudflare R2 and ready to download!'
          : data?.warning || savedRec.processingError || 'Raw recording saved to Cloudflare R2 (pending MP4 conversion).'
      );
      if (savedRec.id) {
        try {
          const accessRes = await fetch(`/api/recordings/${encodeURIComponent(savedRec.id)}/access`, {
            headers: authHeaders
          });
          const accessData = await accessRes.json().catch(() => ({}));
          if (accessRes.ok && accessData?.downloadUrl) {
            setReadyRecordingPrompt({
              recording: savedRec,
              downloadUrl: accessData.downloadUrl,
              fileName: accessData.fileName || `${savedRec.title.replace(/[^a-zA-Z0-9_-]+/g, '_')}.${isMp4Ready ? 'mp4' : 'webm'}`,
              isMp4Ready
            });
          }
        } catch {}
      }
    } catch (err: any) {
      setRecordingUploadState('error');
      setRecordingStatusMsg(err?.message || 'Could not upload recording to Cloudflare R2.');
    }
  };

  const stopActiveRecording = async () => {
    const recorder = mediaRecorderRef.current;
    const recId = activeRecordingId;
    const startedAtIso = recordingStartedAt || new Date().toISOString();
    const startMs = new Date(startedAtIso).getTime();
    const durationSec = Number.isFinite(startMs) ? Math.max(0, Math.round((Date.now() - startMs) / 1000)) : recordingElapsedSec;
    setIsRecording(false);
    setRecordingStartedAt(null);
    setActiveRecordingId(null);

    try {
      const authHeaders = await getAuthHeaders(true);
      await fetch(`/api/classrooms/${encodeURIComponent(classroomId)}/recordings/stop`, {
        method: 'POST',
        headers: { ...authHeaders, 'Content-Type': 'application/json' },
        body: JSON.stringify({ recordingId: recId, durationSeconds: durationSec })
      }).catch(() => {});
    } catch {}

    if (recorder && recorder.state !== 'inactive') {
      try {
        recorder.stop();
      } catch {
        cleanupCompositor();
      }
    } else {
      cleanupCompositor();
    }
  };

  const toggleRecording = async () => {
    if (isRecording) {
      await stopActiveRecording();
      return;
    }

    if (typeof MediaRecorder === 'undefined') {
      setMediaNotice('Recording is not supported in this browser.');
      return;
    }

    const startNowIso = new Date().toISOString();
    let recId: string | null = null;
    try {
      const authHeaders = await getAuthHeaders(true);
      const startRes = await fetch(`/api/classrooms/${encodeURIComponent(classroomId)}/recordings/start`, {
        method: 'POST',
        headers: { ...authHeaders, 'Content-Type': 'application/json' },
        body: JSON.stringify({ title: `${classroom?.title || 'Classroom'} — ${startNowIso.slice(0, 10)}` })
      });
      const startData = await startRes.json().catch(() => ({}));
      if (startRes.ok && startData?.recording?.id) {
        recId = startData.recording.id;
        setActiveRecordingId(recId);
        setRecordingStartedAt(startData.recording.startedAt || startNowIso);
      } else {
        setRecordingStartedAt(startNowIso);
      }
    } catch {
      setRecordingStartedAt(startNowIso);
    }

    try {
      // Build 1280x720 offscreen canvas compositing whiteboard annotations OR active video gallery / screen share
      const canvas = document.createElement('canvas');
      canvas.width = 1280;
      canvas.height = 720;
      const ctx = canvas.getContext('2d');

      const drawFrame = () => {
        if (ctx) {
          ctx.fillStyle = '#090d16';
          ctx.fillRect(0, 0, canvas.width, canvas.height);

          const wbCanvas = whiteboardCanvasRef.current;
          if (stageModeRef.current === 'whiteboard' && wbCanvas && wbCanvas.width > 0 && wbCanvas.height > 0) {
            ctx.drawImage(wbCanvas, 0, 0, canvas.width, canvas.height);
            // Draw small instructor PIP in bottom-right corner if camera is active
            if (localVideoRef.current && localVideoRef.current.readyState >= 2) {
              ctx.save();
              ctx.strokeStyle = '#6366f1';
              ctx.lineWidth = 3;
              ctx.fillStyle = '#0f172a';
              ctx.fillRect(1020, 540, 236, 152);
              ctx.drawImage(localVideoRef.current, 1020, 540, 236, 152);
              ctx.strokeRect(1020, 540, 236, 152);
              ctx.restore();
            }
          } else if (screenStreamRef.current && remoteScreenVideoRef.current && remoteScreenVideoRef.current.readyState >= 2) {
            ctx.drawImage(remoteScreenVideoRef.current, 0, 0, canvas.width, canvas.height);
          } else {
            // Draw all visible <video> elements inside the classroom gallery container in a balanced grid
            const videos = Array.from(document.querySelectorAll('#classroom-video-stage video')) as HTMLVideoElement[];
            const readyVideos = videos.filter((v) => v.readyState >= 2 && v.videoWidth > 0);
            if (readyVideos.length > 0) {
              const cols = readyVideos.length === 1 ? 1 : readyVideos.length <= 4 ? 2 : 3;
              const rows = Math.ceil(readyVideos.length / cols);
              const pad = 10;
              const cellW = (canvas.width - pad * (cols + 1)) / cols;
              const cellH = (canvas.height - pad * (rows + 1)) / rows;
              readyVideos.forEach((vid, i) => {
                const c = i % cols;
                const r = Math.floor(i / cols);
                const dx = pad + c * (cellW + pad);
                const dy = pad + r * (cellH + pad);
                const ratio = Math.min(cellW / vid.videoWidth, cellH / vid.videoHeight);
                const dw = vid.videoWidth * ratio;
                const dh = vid.videoHeight * ratio;
                ctx.fillStyle = '#111827';
                ctx.fillRect(dx, dy, cellW, cellH);
                ctx.drawImage(vid, dx + (cellW - dw) / 2, dy + (cellH - dh) / 2, dw, dh);
              });
            } else if (localVideoRef.current && localVideoRef.current.readyState >= 2) {
              ctx.drawImage(localVideoRef.current, 0, 0, canvas.width, canvas.height);
            } else {
              ctx.fillStyle = '#e2e8f0';
              ctx.font = 'bold 28px sans-serif';
              ctx.textAlign = 'center';
              ctx.fillText(classroom?.title || 'Tonygists Live Classroom', canvas.width / 2, canvas.height / 2);
              ctx.textAlign = 'left';
            }
          }
        }
        compositorRafRef.current = requestAnimationFrame(drawFrame);
      };
      drawFrame();

      const canvasStream = canvas.captureStream(20);
      const outputTracks: MediaStreamTrack[] = [...canvasStream.getVideoTracks()];

      // Mix local mic + all remote participant audio tracks via Web Audio destination
      try {
        const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
        const audioCtx = new AudioCtx();
        compositorAudioCtxRef.current = audioCtx;
        const dest = audioCtx.createMediaStreamDestination();
        const addAudioStream = (stream?: MediaStream | null) => {
          if (!stream || stream.getAudioTracks().length === 0) return;
          try {
            const src = audioCtx.createMediaStreamSource(stream);
            src.connect(dest);
          } catch {}
        };
        addAudioStream(mediaStreamRef.current);
        addAudioStream(screenStreamRef.current);
        (Object.values(remoteStreams) as MediaStream[]).forEach((rs) => addAudioStream(rs));
        dest.stream.getAudioTracks().forEach((t) => outputTracks.push(t));
      } catch {
        // Fallback: attach local audio track directly if AudioContext fails
        mediaStreamRef.current?.getAudioTracks().forEach((t) => outputTracks.push(t));
      }

      const combined = new MediaStream(outputTracks);
      const preferredTypes = [
        'video/mp4;codecs=avc1,mp4a.40.2',
        'video/webm;codecs=vp9,opus',
        'video/webm;codecs=vp8,opus',
        'video/webm'
      ];
      const mimeType = preferredTypes.find((t) => MediaRecorder.isTypeSupported(t)) || '';
      const recorder = mimeType
        ? new MediaRecorder(combined, { mimeType, videoBitsPerSecond: 1_800_000 })
        : new MediaRecorder(combined);

      const capturedStartIso = startNowIso;
      const capturedRecId = recId;
      recordedChunksRef.current = [];
      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) recordedChunksRef.current.push(ev.data);
      };
      recorder.onstop = () => {
        cleanupCompositor();
        const finalMime = recorder.mimeType || mimeType || 'video/webm';
        const blob = new Blob(recordedChunksRef.current, { type: finalMime });
        const endMs = Date.now();
        const startMs = new Date(capturedStartIso).getTime();
        const finalDur = Number.isFinite(startMs) ? Math.max(1, Math.round((endMs - startMs) / 1000)) : 0;
        if (blob.size > 128) {
          void uploadRecordingBlob(blob, capturedRecId, capturedStartIso, finalDur, finalMime);
        } else {
          setRecordingUploadState('error');
          setRecordingStatusMsg('Recorded clip was empty. Please ensure camera, screen, or whiteboard is active.');
        }
      };

      mediaRecorderRef.current = recorder;
      recorder.start(1000);
      setIsRecording(true);
      setRecordingUploadState('idle');
      setRecordingStatusMsg('');
    } catch (err) {
      cleanupCompositor();
      setMediaNotice('Unable to start composite recording in this browser.');
      setIsRecording(false);
    }
  };

  // Toggle Mic
  const toggleMic = () => {
    if (!hasLocalAudio) {
      setMediaNotice('No active microphone found. Select a microphone in Device Settings or allow browser permission.');
      return;
    }
    const nextMuted = !isMuted;
    setIsMuted(nextMuted);

    if (mediaStreamRef.current) {
      mediaStreamRef.current.getAudioTracks().forEach((track) => {
        track.enabled = !nextMuted;
      });
    }

    setParticipants((prev) =>
      prev.map((p) => (p.id === myParticipantId || p.userId === currentUser.uid ? { ...p, isAudioMuted: nextMuted } : p))
    );

    try {
      presenceChannelRef.current?.postMessage({
        type: 'participant_media_updated',
        participantId: myParticipantId,
        isAudioMuted: nextMuted
      });
    } catch {}

    void pushPresenceNow({ isAudioMuted: nextMuted });

    if (classroomId && myParticipantId) {
      const participantRef = doc(db, 'classrooms', classroomId, 'participants', myParticipantId);
      updateDoc(participantRef, {
        isAudioMuted: nextMuted,
        updatedAt: new Date().toISOString()
      }).catch(() => {});
    }
  };

  // Toggle Video
  const toggleVideo = () => {
    if (!hasLocalVideo) {
      setMediaNotice('No active camera found. Select a camera in Device Settings or allow browser permission.');
      return;
    }
    const nextVideo = !isVideoOn;
    setIsVideoOn(nextVideo);

    if (mediaStreamRef.current) {
      mediaStreamRef.current.getVideoTracks().forEach((track) => {
        track.enabled = nextVideo;
      });
    }

    setParticipants((prev) =>
      prev.map((p) => (p.id === myParticipantId || p.userId === currentUser.uid ? { ...p, isVideoOn: nextVideo } : p))
    );

    try {
      presenceChannelRef.current?.postMessage({
        type: 'participant_media_updated',
        participantId: myParticipantId,
        isVideoOn: nextVideo
      });
    } catch {}

    void pushPresenceNow({ isVideoOn: nextVideo });

    if (classroomId && myParticipantId) {
      const participantRef = doc(db, 'classrooms', classroomId, 'participants', myParticipantId);
      updateDoc(participantRef, {
        isVideoOn: nextVideo,
        updatedAt: new Date().toISOString()
      }).catch(() => {});
    }
  };

  // Toggle Hand Raise
  const toggleHandRaise = async () => {
    const nextState = !isHandRaised;
    setIsHandRaised(nextState);
    const participantRef = doc(db, 'classrooms', classroomId, 'participants', myParticipantId);
    await updateDoc(participantRef, {
      isHandRaised: nextState,
      handRaisedAt: nextState ? new Date().toISOString() : ''
    }).catch(() => {});

    if (nextState) {
      // Send quick system notice to chat
      await addDoc(collection(db, 'classrooms', classroomId, 'messages'), {
        classroomId,
        senderId: 'system',
        senderName: 'Classroom System',
        senderEmail: '',
        senderRole: 'admin',
        text: `✋ ${currentUser.fullName || currentUser.name || currentUser.email} raised their hand!`,
        type: 'announcement',
        createdAt: new Date().toISOString()
      }).catch(() => {});
    }
  };

  // Chat message send
  const handleSendMessage = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!chatText.trim()) return;
    if (classroom?.isChatDisabled && !isTeacher) {
      alert('Student chat has been disabled by the teacher.');
      return;
    }

    const myName = currentUser.fullName || currentUser.name || currentUser.email.split('@')[0];
    const newMsg: ClassroomMessage = {
      id: 'msg_' + Math.random().toString(36).substring(2, 9),
      classroomId,
      senderId: currentUser.uid || myParticipantId,
      senderName: myName,
      senderEmail: currentUser.email,
      senderRole: isTeacher ? 'teacher' : (currentUser.role === 'admin' ? 'admin' : 'student'),
      text: chatText.trim(),
      type: chatType,
      recipientId: chatType === 'teacher_direct' ? classroom?.staffId : undefined,
      recipientName: chatType === 'teacher_direct' ? classroom?.staffName : undefined,
      createdAt: new Date().toISOString()
    };

    try {
      await addDoc(collection(db, 'classrooms', classroomId, 'messages'), newMsg);
      setChatText('');
    } catch (err) {
      console.error('Send message error:', err);
    }
  };

  // Post Question to Q&A (syncs Firestore + backend API so real-time notifications trigger for everyone)
  const handleAskQuestion = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = newQuestionText.trim();
    if (!trimmed) return;

    const myName = currentUser.fullName || currentUser.name || currentUser.email.split('@')[0];
    const qId = 'q_' + Date.now() + '_' + Math.random().toString(36).substring(2, 7);
    const newQ: ClassroomQuestion = {
      id: qId,
      classroomId,
      studentId: currentUser.uid || myParticipantId,
      studentName: myName,
      studentEmail: currentUser.email,
      questionText: trimmed,
      upvotes: 1,
      upvotedBy: [currentUser.uid || myParticipantId],
      isAnswered: false,
      status: 'pending',
      isPinned: false,
      repliesCount: 0,
      replies: [],
      createdAt: new Date().toISOString()
    };

    try {
      setDoc(doc(db, 'classrooms', classroomId, 'questions', qId), newQ).catch(() => {});
      const authHeaders = await getAuthHeaders(true).catch(() => ({}));
      await fetch(`/api/classrooms/${encodeURIComponent(classroomId)}/questions`, {
        method: 'POST',
        headers: { ...authHeaders, 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: qId, text: trimmed, studentName: myName })
      });
      setNewQuestionText('');
      void fetchQuestionsAndNotifications();
    } catch (err) {
      console.error('Post question error:', err);
    }
  };

  // Upvote Question
  const handleUpvoteQuestion = async (qItem: ClassroomQuestion) => {
    const myId = currentUser.uid || myParticipantId;
    const isUpvoted = qItem.upvotedBy?.includes(myId);
    const updatedUpvotedBy = isUpvoted
      ? qItem.upvotedBy.filter((id) => id !== myId)
      : [...(qItem.upvotedBy || []), myId];

    const qRef = doc(db, 'classrooms', classroomId, 'questions', qItem.id);
    await updateDoc(qRef, {
      upvotes: updatedUpvotedBy.length,
      upvotedBy: updatedUpvotedBy
    }).catch(() => {});
  };

  // Post Reply to a Question Thread
  const handlePostReply = async (qId: string) => {
    const text = replyDraft.trim();
    if (!text) return;
    const myName = currentUser.fullName || currentUser.name || currentUser.email.split('@')[0];
    try {
      const authHeaders = await getAuthHeaders(true).catch(() => ({}));
      const res = await fetch(`/api/classrooms/${encodeURIComponent(classroomId)}/questions/${encodeURIComponent(qId)}/replies`, {
        method: 'POST',
        headers: { ...authHeaders, 'Content-Type': 'application/json' },
        body: JSON.stringify({ text, authorName: myName })
      });
      if (res.ok) {
        setReplyDraft('');
        setReplyingToQId(null);
        await fetchQuestionsAndNotifications();
      }
    } catch (err) {
      console.error('Post reply error:', err);
    }
  };

  // Submit Official Instructor Answer
  const handleSubmitInstructorAnswer = async (qId: string) => {
    if (!isTeacher) return;
    const text = answerDraft.trim();
    if (!text) return;
    const myName = currentUser.fullName || currentUser.name || currentUser.email.split('@')[0];
    try {
      const authHeaders = await getAuthHeaders(true).catch(() => ({}));
      const res = await fetch(`/api/classrooms/${encodeURIComponent(classroomId)}/questions/${encodeURIComponent(qId)}/answer`, {
        method: 'POST',
        headers: { ...authHeaders, 'Content-Type': 'application/json' },
        body: JSON.stringify({ answer: text, authorName: myName })
      });
      if (res.ok) {
        updateDoc(doc(db, 'classrooms', classroomId, 'questions', qId), {
          isAnswered: true,
          status: 'answered',
          instructorAnswer: text,
          instructorAnswerBy: myName,
          instructorAnswerAt: new Date().toISOString()
        }).catch(() => {});
        setAnswerDraft('');
        setAnsweringQId(null);
        await fetchQuestionsAndNotifications();
      }
    } catch (err) {
      console.error('Official answer error:', err);
    }
  };

  // Moderate Question (Pin / Close / Reopen)
  const handleModerateQuestion = async (qId: string, patch: { status?: 'pending' | 'answered' | 'closed'; isPinned?: boolean }) => {
    if (!isTeacher) return;
    try {
      const authHeaders = await getAuthHeaders(true).catch(() => ({}));
      await fetch(`/api/classrooms/${encodeURIComponent(classroomId)}/questions/${encodeURIComponent(qId)}`, {
        method: 'PATCH',
        headers: { ...authHeaders, 'Content-Type': 'application/json' },
        body: JSON.stringify(patch)
      });
      updateDoc(doc(db, 'classrooms', classroomId, 'questions', qId), {
        ...patch,
        ...(patch.status === 'answered' ? { isAnswered: true } : patch.status === 'pending' ? { isAnswered: false } : {})
      }).catch(() => {});
      await fetchQuestionsAndNotifications();
    } catch {}
  };

  // Delete Question (teacher/admin or original student author)
  const handleDeleteQuestion = async (qId: string) => {
    try {
      const authHeaders = await getAuthHeaders(true).catch(() => ({}));
      const res = await fetch(`/api/classrooms/${encodeURIComponent(classroomId)}/questions/${encodeURIComponent(qId)}`, {
        method: 'DELETE',
        headers: authHeaders
      });
      if (res.ok) {
        deleteDoc(doc(db, 'classrooms', classroomId, 'questions', qId)).catch(() => {});
        setQuestions((prev) => prev.filter((item) => item.id !== qId));
        await fetchQuestionsAndNotifications();
      }
    } catch {}
  };

  // Mark Question Answered Toggle
  const handleMarkQuestionAnswered = async (qId: string, currentStatus: boolean) => {
    if (!isTeacher) return;
    await handleModerateQuestion(qId, { status: currentStatus ? 'pending' : 'answered' });
  };

  // Merged Q&A list combining Firestore real-time items with server threaded replies & official answers
  const mergedQuestions = React.useMemo(() => {
    const byId = new Map<string, ClassroomQuestion>();
    for (const q of questions) {
      byId.set(q.id, { ...q });
    }
    serverQuestionsMap.forEach((sq, id) => {
      const existing = byId.get(id);
      if (existing) {
        byId.set(id, {
          ...existing,
          ...sq,
          questionText: existing.questionText || sq.questionText,
          upvotes: Math.max(existing.upvotes || 0, sq.upvotes || 0),
          replies: sq.replies || existing.replies || [],
          repliesCount: (sq.replies || existing.replies || []).length
        });
      } else {
        byId.set(id, sq);
      }
    });
    return Array.from(byId.values()).sort((a, b) => {
      if (Boolean(a.isPinned) !== Boolean(b.isPinned)) return a.isPinned ? -1 : 1;
      return (b.upvotes || 0) - (a.upvotes || 0);
    });
  }, [questions, serverQuestionsMap]);

  // Create Poll
  const handleCreatePoll = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newPollQuestion.trim()) return;
    const validOptions = newPollOptions.filter(opt => opt.trim() !== '');
    if (validOptions.length < 2) {
      alert('Please provide at least 2 poll options.');
      return;
    }

    const pollData: ClassroomPoll = {
      id: 'poll_' + Math.random().toString(36).substring(2, 9),
      classroomId,
      question: newPollQuestion.trim(),
      options: validOptions.map(opt => ({ text: opt.trim(), votesCount: 0 })),
      votes: {},
      isActive: true,
      createdBy: currentUser.email,
      createdAt: new Date().toISOString()
    };

    try {
      await addDoc(collection(db, 'classrooms', classroomId, 'polls'), pollData);
      setNewPollQuestion('');
      setNewPollOptions(['', '']);
      setShowNewPollModal(false);
    } catch (err) {
      console.error('Create poll error:', err);
    }
  };

  // Vote in Poll
  const handleVotePoll = async (poll: ClassroomPoll, optionIndex: number) => {
    const myId = currentUser.uid || myParticipantId;
    const updatedVotes = { ...poll.votes, [myId]: optionIndex };
    
    // Recalculate options counts
    const updatedOptions = poll.options.map((opt, idx) => {
      const count = Object.values(updatedVotes).filter(val => val === idx).length;
      return { ...opt, votesCount: count };
    });

    const pollRef = doc(db, 'classrooms', classroomId, 'polls', poll.id);
    await updateDoc(pollRef, {
      votes: updatedVotes,
      options: updatedOptions
    }).catch(err => console.error('Vote error:', err));
  };

  // Close Poll
  const handleClosePoll = async (pollId: string) => {
    if (!isTeacher) return;
    const pollRef = doc(db, 'classrooms', classroomId, 'polls', pollId);
    await updateDoc(pollRef, {
      isActive: false,
      closedAt: new Date().toISOString()
    }).catch(err => console.error('Close poll error:', err));
  };

  // Peer stream lookup helper (strictly isolated per participant — never falls back to another user's stream)
  const getPeerStream = (p: ClassroomParticipant): MediaStream | undefined => {
    if (!p || p.id === myParticipantId || (currentUser.uid && p.userId === currentUser.uid)) {
      return undefined;
    }
    if (remoteStreams[p.id]) return remoteStreams[p.id];
    if (p.userId && remoteStreams[p.userId]) return remoteStreams[p.userId];

    const pEmail = (p.userEmail || '').trim().toLowerCase();
    if (pEmail) {
      const emailKey = pEmail.replace(/[^a-zA-Z0-9_-]/g, '_');
      for (const [peerKey, stream] of Object.entries(remoteStreams) as [string, MediaStream][]) {
        if (peerKey.toLowerCase() === `p_${emailKey}` || peerKey.toLowerCase().includes(emailKey)) {
          return stream;
        }
      }
      const matchPeer = displayedParticipants.find(
        (dp) => dp.id !== myParticipantId && dp.userEmail?.toLowerCase() === pEmail
      );
      if (matchPeer) {
        if (remoteStreams[matchPeer.id]) return remoteStreams[matchPeer.id];
        if (matchPeer.userId && remoteStreams[matchPeer.userId]) return remoteStreams[matchPeer.userId];
      }
    }
    return undefined;
  };

  // Whiteboard sync and save handler
  const handleSaveWhiteboard = async (jsonString: string) => {
    if (!isTeacher) return;
    setClassroom(prev => prev ? { ...prev, whiteboardData: jsonString } : null);

    try {
      presenceChannelRef.current?.postMessage({
        type: 'whiteboard_update',
        whiteboardData: jsonString
      });
    } catch (e) {}

    fetch(`/api/classrooms/${encodeURIComponent(classroomId)}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ whiteboardData: jsonString })
    }).catch(() => {});

    updateDoc(doc(db, 'classrooms', classroomId), { whiteboardData: jsonString }).catch(() => {});
  };

  // Live lecture notes sync and save handler
  const handleSaveNotes = async (notesText: string) => {
    if (!isTeacher) return;
    setClassroom(prev => prev ? { ...prev, lectureNotes: notesText } : null);

    // Update local persistence immediately
    updateClassroomFields(classroomId, { lectureNotes: notesText });

    try {
      presenceChannelRef.current?.postMessage({
        type: 'lecture_notes_updated',
        notes: notesText
      });
    } catch (e) {}

    fetch(`/api/classrooms/${encodeURIComponent(classroomId)}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ lectureNotes: notesText })
    }).catch(() => {});

    updateDoc(doc(db, 'classrooms', classroomId), { lectureNotes: notesText }).catch(() => {});
  };

  // Share lecture notes directly to classroom materials list
  const handleShareNotesAsMaterial = async (title: string, content: string) => {
    if (!isTeacher) return;
    const myName = currentUser.fullName || currentUser.name || classroom?.staffName || 'Instructor';
    const newMat: ClassroomMaterial = {
      id: `mat_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`,
      classroomId,
      title: title.trim(),
      fileUrl: '#',
      fileType: 'note',
      content: content.trim(),
      uploadedBy: currentUser.email || 'host',
      uploadedByName: myName,
      uploadedAt: new Date().toISOString()
    };

    setMaterials(prev => [newMat, ...prev]);

    try {
      presenceChannelRef.current?.postMessage({
        type: 'material_added',
        material: newMat
      });
    } catch (e) {}

    fetch(`/api/classrooms/${encodeURIComponent(classroomId)}/materials`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(newMat)
    }).catch(() => {});

    addDoc(collection(db, 'classrooms', classroomId, 'materials'), newMat).catch(() => {});
  };

  // Handle Phone Gallery / Device File Selection
  const handleFileSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    // Check size limit (15MB)
    if (file.size > 15 * 1024 * 1024) {
      alert('File size exceeds 15MB limit. Please select a smaller file.');
      return;
    }

    setIsReadingFile(true);
    setUploadedFileName(file.name);
    
    // Auto-fill title if blank
    if (!materialTitle.trim()) {
      const cleanName = file.name.replace(/\.[^/.]+$/, '');
      setMaterialTitle(cleanName);
    }

    // Format size
    const sizeStr = file.size > 1024 * 1024 
      ? `${(file.size / (1024 * 1024)).toFixed(1)} MB` 
      : `${Math.round(file.size / 1024)} KB`;
    setUploadedFileSize(sizeStr);

    const reader = new FileReader();
    reader.onload = () => {
      setUploadedFileBase64(reader.result as string);
      setIsReadingFile(false);
    };
    reader.onerror = () => {
      alert('Failed to read file. Please try again.');
      setIsReadingFile(false);
    };
    reader.readAsDataURL(file);
  };

  const handleResetFile = () => {
    setUploadedFileBase64('');
    setUploadedFileName('');
    setUploadedFileSize('');
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
  };

  // Add Material
  const handleAddMaterial = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!materialTitle.trim()) return;

    let finalFileUrl = '#';
    if (materialType === 'note') {
      finalFileUrl = '#';
    } else if (materialUploadSource === 'device' && uploadedFileBase64) {
      finalFileUrl = uploadedFileBase64;
    } else {
      finalFileUrl = materialUrl.trim() || '#';
    }

    const myName = currentUser.fullName || currentUser.name || currentUser.email;
    const newMat: ClassroomMaterial = {
      id: 'mat_' + Math.random().toString(36).substring(2, 9),
      classroomId,
      title: materialTitle.trim(),
      fileUrl: finalFileUrl,
      fileType: materialType,
      content: materialType === 'note' ? materialContent.trim() : undefined,
      linkedExamId: materialType === 'cbt_exam' ? materialExamId.trim() : undefined,
      uploadedBy: currentUser.email,
      uploadedByName: myName,
      uploadedAt: new Date().toISOString()
    };

    setMaterials(prev => [newMat, ...prev]);

    try {
      presenceChannelRef.current?.postMessage({
        type: 'material_added',
        material: newMat
      });
    } catch (e) {}

    fetch(`/api/classrooms/${encodeURIComponent(classroomId)}/materials`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(newMat)
    }).catch(() => {});

    try {
      await addDoc(collection(db, 'classrooms', classroomId, 'materials'), newMat);
      setMaterialTitle('');
      setMaterialUrl('');
      setMaterialContent('');
      setMaterialExamId('');
      handleResetFile();
      setShowNewMaterialModal(false);
    } catch (err) {
      console.error('Add material error:', err);
    }
  };

  // Teacher Classroom Status Controls
  const handleUpdateClassStatus = async (newStatus: 'live' | 'paused' | 'ended') => {
    if (!isTeacher || !classroom) return;
    if (newStatus === 'ended') {
      await handleEndClass();
      return;
    }
    try {
      const updates: any = { 
        status: newStatus,
        updatedAt: new Date().toISOString()
      };
      if (newStatus === 'live' && !classroom.actualStartTime) {
        updates.actualStartTime = new Date().toISOString();
      }
      
      // Update local storage for immediate persistence
      await updateClassroomFields(classroomId, updates);
      // Update Express Server API
      fetch(`/api/classrooms/${encodeURIComponent(classroomId)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(updates)
      }).catch(() => {});
      // Update Firestore
      await updateDoc(doc(db, 'classrooms', classroomId), updates).catch((err) => {
        console.warn('Cloud sync note:', err);
      });

      setClassroom(prev => prev ? { ...prev, ...updates } : null);
    } catch (err) {
      console.error('Update classroom status error:', err);
    }
  };

  // End Class Action Handler
  const handleEndClass = async () => {
    if (!isTeacher || !classroom) return;
    if (!window.confirm('Are you sure you want to conclude and end this live classroom session for all participants?')) {
      return;
    }

    // Stop & finalize active recording asynchronously without blocking class termination
    if (isRecording) {
      void stopActiveRecording();
    }

    // Stop all local active media tracks
    if (mediaStreamRef.current) {
      mediaStreamRef.current.getTracks().forEach(track => track.stop());
    }
    if (screenStreamRef.current) {
      screenStreamRef.current.getTracks().forEach(track => track.stop());
    }
    setIsScreenSharing(false);

    const targetDocId = classroom.id || classroom.classroomId || classroomId;
    const updates = {
      status: 'ended' as const,
      actualEndTime: new Date().toISOString(),
      updatedAt: new Date().toISOString()
    };

    try {
      // 1. Sync to local storage for zero latency
      await updateClassroomFields(targetDocId, updates);
      if (targetDocId !== classroomId) {
        await updateClassroomFields(classroomId, updates);
      }

      // 2. Sync to Express Server API so all students receive it immediately
      fetch(`/api/classrooms/${encodeURIComponent(targetDocId)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(updates)
      }).catch(() => {});
      if (targetDocId !== classroomId) {
        fetch(`/api/classrooms/${encodeURIComponent(classroomId)}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(updates)
        }).catch(() => {});
      }

      // 3. Broadcast to all open tabs/windows
      try {
        const bc = new BroadcastChannel(`tg_room_presence_${classroomId}`);
        bc.postMessage({ type: 'class_ended', actualEndTime: updates.actualEndTime });
        bc.close();
      } catch (e) {}

      // 4. Sync to cloud Firestore for all remote clients
      await setDoc(doc(db, 'classrooms', targetDocId), updates, { merge: true }).catch((err) => {
        console.warn('Cloud end status sync note:', err);
      });
      if (targetDocId !== classroomId) {
        await setDoc(doc(db, 'classrooms', classroomId), updates, { merge: true }).catch(() => {});
      }

      // 5. Dispatch local event for instant UI update on current window
      window.dispatchEvent(new Event('tg_classrooms_updated'));

      // 6. Update local state
      setClassroom(prev => prev ? { ...prev, ...updates } : null);
    } catch (err) {
      console.error('Failed to end classroom session:', err);
    }
  };

  // Teacher Classroom Locking / Mute All / Chat Toggle
  const handleToggleRoomLock = async () => {
    if (!isTeacher || !classroom) return;
    await updateDoc(doc(db, 'classrooms', classroomId), { isLocked: !classroom.isLocked });
  };

  const handleToggleMuteAll = async () => {
    if (!isTeacher || !classroom) return;
    const nextMuted = !classroom.isAudioMutedAll;
    await updateDoc(doc(db, 'classrooms', classroomId), { isAudioMutedAll: nextMuted });
  };

  const handleToggleChatDisabled = async () => {
    if (!isTeacher || !classroom) return;
    await updateDoc(doc(db, 'classrooms', classroomId), { isChatDisabled: !classroom.isChatDisabled });
  };

  // Kick Participant
  const handleKickParticipant = async (p: ClassroomParticipant) => {
    if (!isTeacher) return;
    if (window.confirm(`Remove ${p.userName} from this live session?`)) {
      await updateDoc(doc(db, 'classrooms', classroomId, 'participants', p.id), { status: 'kicked' });
    }
  };

  // Export Classroom Attendance Report (PDF & CSV)
  const handleExportAttendancePDF = () => {
    const docPdf = new jsPDF();
    docPdf.setFont('Helvetica', 'bold');
    docPdf.setFontSize(16);
    docPdf.setTextColor(15, 23, 42);
    docPdf.text('TONYGISTS SMART TEST HUB — LIVE CLASSROOM ATTENDANCE', 14, 20);

    docPdf.setFontSize(11);
    docPdf.setFont('Helvetica', 'normal');
    docPdf.setTextColor(100, 116, 139);
    docPdf.text(`Classroom: ${classroom?.title || 'Live Classroom'} | Subject: ${classroom?.subject || 'N/A'}`, 14, 28);
    docPdf.text(`Teacher: ${classroom?.staffName || 'Staff'} (${classroom?.staffEmail || ''}) | Date: ${new Date().toLocaleDateString()}`, 14, 34);

    docPdf.setDrawColor(226, 232, 240);
    docPdf.line(14, 38, 196, 38);

    docPdf.setFont('Helvetica', 'bold');
    docPdf.setFontSize(10);
    docPdf.setTextColor(15, 23, 42);
    docPdf.text('No.', 14, 46);
    docPdf.text('Participant Name', 24, 46);
    docPdf.text('Role', 80, 46);
    docPdf.text('Reg Number', 110, 46);
    docPdf.text('Joined At', 145, 46);
    docPdf.text('Duration (Mins)', 175, 46);

    let y = 54;
    displayedParticipants.forEach((p, idx) => {
      if (y > 270) {
        docPdf.addPage();
        y = 20;
      }
      docPdf.setFont('Helvetica', 'normal');
      docPdf.setFontSize(9);
      docPdf.setTextColor(51, 65, 85);
      docPdf.text(`${idx + 1}`, 14, y);
      docPdf.text(`${p.userName} (${p.userEmail})`.substring(0, 32), 24, y);
      docPdf.text(p.userRole.toUpperCase(), 80, y);
      docPdf.text(p.regNumber || 'N/A', 110, y);
      docPdf.text(new Date(p.joinedAt).toLocaleTimeString(), 145, y);
      docPdf.text(`${Math.max(1, Math.round((p.durationSeconds || 0) / 60))} mins`, 175, y);
      y += 8;
    });

    docPdf.save(`Classroom_Attendance_${classroom?.code || 'CLASS'}_${new Date().toISOString().slice(0, 10)}.pdf`);
  };

  const handRaisedParticipants = displayedParticipants.filter(p => p.isHandRaised);

  if (loading) {
    return (
      <div className="flex flex-col items-center justify-center min-h-[500px] bg-slate-950 text-white rounded-2xl p-8 space-y-4">
        <div className="w-10 h-10 border-4 border-indigo-500 border-t-transparent rounded-full animate-spin"></div>
        <p className="text-sm font-semibold tracking-wide text-slate-300">Connecting to Live Classroom...</p>
      </div>
    );
  }

  // Classroom Deleted / Removed View
  if (classroom?.isDeleted || classroom?.status === 'deleted') {
    return (
      <div className="flex flex-col items-center justify-center min-h-[600px] h-full bg-slate-950 text-white p-6 rounded-2xl border border-slate-800 animate-fadeIn">
        <div className="max-w-md w-full bg-slate-900 border border-slate-800 rounded-3xl p-6 md:p-8 space-y-6 text-center shadow-2xl">
          <div className="w-16 h-16 bg-red-950/80 border border-red-800 rounded-2xl flex items-center justify-center mx-auto text-red-400">
            <Trash2 className="w-8 h-8" />
          </div>

          <div className="space-y-1">
            <span className="inline-block px-3 py-1 bg-red-950 text-red-300 border border-red-800/60 rounded-full text-[11px] font-mono font-bold uppercase tracking-wider mb-2">
              Classroom Removed
            </span>
            <h2 className="text-xl font-black text-white">{classroom.title || 'Virtual Classroom'}</h2>
            <p className="text-xs text-slate-400">This live classroom session has been deleted by the administrator or host instructor.</p>
          </div>

          <button
            type="button"
            onClick={onLeave}
            className="w-full py-3 bg-red-600 hover:bg-red-700 text-white rounded-xl text-xs font-bold transition shadow-lg cursor-pointer"
          >
            Return to Classroom Directory
          </button>
        </div>
      </div>
    );
  }

  // Session Concluded / Ended View
  if (classroom?.status === 'ended') {
    return (
      <div className="flex flex-col items-center justify-center min-h-[600px] h-full bg-slate-950 text-white p-6 rounded-2xl border border-slate-800 animate-fadeIn">
        <div className="max-w-md w-full bg-slate-900 border border-slate-800 rounded-3xl p-6 md:p-8 space-y-6 text-center shadow-2xl">
          <div className="w-16 h-16 bg-rose-950/60 border border-rose-800/80 rounded-2xl flex items-center justify-center mx-auto text-rose-400">
            <PhoneOff className="w-8 h-8" />
          </div>

          <div className="space-y-1">
            <span className="inline-block px-3 py-1 bg-rose-950 text-rose-300 border border-rose-800/60 rounded-full text-[11px] font-mono font-bold uppercase tracking-wider mb-2">
              Class Concluded
            </span>
            <h2 className="text-xl font-black text-white">{classroom.title}</h2>
            <p className="text-xs text-slate-400">{classroom.subject} • {classroom.level}</p>
          </div>

          {/* Session Summary Card */}
          <div className="bg-slate-950 border border-slate-800 rounded-2xl p-4 space-y-2.5 text-left text-xs">
            <div className="flex justify-between items-center text-slate-400">
              <span>Host Instructor:</span>
              <strong className="text-slate-200">{classroom.staffName} ({classroom.staffEmail || 'tonygiststv@gmail.com'})</strong>
            </div>
            <div className="flex justify-between items-center text-slate-400">
              <span>Classroom Code:</span>
              <strong className="font-mono text-indigo-400">{classroom.code}</strong>
            </div>
            <div className="flex justify-between items-center text-slate-400">
              <span>Total Attendees:</span>
              <strong className="text-emerald-400">{displayedParticipants.length} Participants</strong>
            </div>
            {classroom.actualEndTime && (
              <div className="flex justify-between items-center text-slate-400">
                <span>Ended At:</span>
                <strong className="text-slate-300 font-mono">{new Date(classroom.actualEndTime).toLocaleTimeString()}</strong>
              </div>
            )}
          </div>

          {/* Action Buttons */}
          <div className="space-y-2.5">
            {isTeacher && (
              <button
                type="button"
                onClick={handleExportAttendancePDF}
                className="w-full py-2.5 bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 rounded-xl text-xs font-bold transition flex items-center justify-center gap-2 cursor-pointer"
              >
                <Download className="w-4 h-4 text-indigo-400" />
                <span>Download Final Attendance Report (PDF)</span>
              </button>
            )}

            <button
              type="button"
              onClick={onLeave}
              className="w-full py-3 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-bold transition shadow-lg cursor-pointer"
            >
              Leave & Return to Classrooms
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className={`flex flex-col h-screen max-h-screen bg-slate-950 text-slate-100 overflow-hidden font-sans ${isFullscreen ? 'fixed inset-0 z-50' : 'relative rounded-2xl border border-slate-800'}`} id="live-classroom-container">
      
      {/* 1. TOP HEADER BAR */}
      <header className="bg-slate-900 border-b border-slate-800 px-2.5 sm:px-4 py-2 flex flex-wrap lg:flex-nowrap items-center justify-between gap-2 flex-shrink-0 z-20 min-h-14">
        <div className="flex items-center space-x-2 min-w-0 max-w-full">
          {/* Live Indicator */}
          <div className="flex items-center gap-1.5 px-2 py-0.5 sm:px-2.5 sm:py-1 bg-red-950/80 border border-red-800 rounded-full text-red-400 text-[10px] sm:text-xs font-bold font-mono flex-shrink-0">
            <span className="w-2 h-2 rounded-full bg-red-500 animate-ping"></span>
            <span>{classroom?.status === 'live' ? 'LIVE NOW' : (classroom?.status === 'paused' ? 'PAUSED' : 'SCHEDULED')}</span>
          </div>

          <div className="min-w-0 flex-1">
            <h1 className="text-xs sm:text-sm font-extrabold text-white tracking-tight flex items-center gap-1.5 truncate">
              <span className="truncate">{classroom?.title}</span>
              <span className="text-[10px] sm:text-[11px] font-normal text-slate-400 font-mono hidden md:inline">({classroom?.subject} • {classroom?.level})</span>
            </h1>
            <p className="text-[10px] text-slate-400 truncate">
              Host: <strong className="text-slate-300">{classroom?.staffName}</strong> • Code: <span className="font-mono font-bold text-indigo-400">{classroom?.code}</span>
            </p>
          </div>
        </div>

        {/* Top Controls & Honest Cloudflare Realtime Status */}
        <div className="flex items-center space-x-1 sm:space-x-2 flex-shrink-0 ml-auto">
          <span
            title={realtimeStatusMessage || 'Cloudflare Realtime SFU'}
            className={`hidden md:inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[10px] font-mono font-bold border ${
              realtimeStatus === 'connected'
                ? 'bg-emerald-950/80 border-emerald-700 text-emerald-300'
                : realtimeStatus === 'reconnecting' || realtimeStatus === 'connecting' || realtimeStatus === 'checking'
                ? 'bg-amber-950/80 border-amber-700 text-amber-300'
                : 'bg-rose-950/80 border-rose-700 text-rose-300'
            }`}
          >
            <span className={`w-1.5 h-1.5 rounded-full ${
              realtimeStatus === 'connected'
                ? 'bg-emerald-400'
                : realtimeStatus === 'reconnecting' || realtimeStatus === 'connecting' || realtimeStatus === 'checking'
                ? 'bg-amber-400 animate-pulse'
                : 'bg-rose-400'
            }`} />
            <span>
              {realtimeStatus === 'connected'
                ? 'Cloudflare Realtime'
                : realtimeStatus === 'not_configured'
                ? 'Media Setup Needed'
                : realtimeStatus === 'reconnecting'
                ? 'Reconnecting...'
                : realtimeStatus === 'connecting' || realtimeStatus === 'checking'
                ? 'Connecting Media...'
                : 'Media Offline'}
            </span>
          </span>
          {/* Stage View Switcher */}
          <div className="bg-slate-950 p-0.5 rounded-lg border border-slate-800 flex items-center text-[10px] sm:text-xs">
            <button
              type="button"
              onClick={() => switchStageMode('speaker')}
              className={`px-2 py-1 rounded-md transition font-medium cursor-pointer ${stageMode === 'speaker' ? 'bg-indigo-600 text-white shadow-xs' : 'text-slate-400 hover:text-white'}`}
              title="Speaker View"
            >
              Speaker
            </button>
            <button
              type="button"
              onClick={() => switchStageMode('grid')}
              className={`px-2 py-1 rounded-md transition font-medium cursor-pointer ${stageMode === 'grid' ? 'bg-indigo-600 text-white shadow-xs' : 'text-slate-400 hover:text-white'}`}
              title="Grid View"
            >
              <LayoutGrid className="w-3 h-3 inline sm:mr-1" />
              <span className="hidden sm:inline">Grid</span>
            </button>
            <button
              type="button"
              onClick={() => switchStageMode('whiteboard')}
              className={`px-2 py-1 rounded-md transition font-medium cursor-pointer ${stageMode === 'whiteboard' ? 'bg-emerald-600 text-white shadow-xs' : 'text-slate-400 hover:text-white'}`}
              title="Interactive Whiteboard"
            >
              <span className="hidden sm:inline">Whiteboard</span>
              <span className="sm:hidden">Board</span>
            </button>
            <button
              type="button"
              onClick={() => switchStageMode('notes')}
              className={`px-2 py-1 rounded-md transition font-medium cursor-pointer ${stageMode === 'notes' ? 'bg-amber-600 text-white shadow-xs' : 'text-slate-400 hover:text-white'}`}
              title="Live Lecture Notes"
            >
              <FileText className="w-3 h-3 inline sm:mr-1" />
              <span>Notes</span>
            </button>
          </div>

          {/* Fullscreen Button */}
          <button
            type="button"
            onClick={() => setIsFullscreen(prev => !prev)}
            className="p-1.5 sm:p-2 text-slate-400 hover:text-white hover:bg-slate-800 rounded-lg transition cursor-pointer"
            title={isFullscreen ? 'Exit Fullscreen' : 'Fullscreen'}
          >
            {isFullscreen ? <Minimize className="w-3.5 h-3.5 sm:w-4 sm:h-4" /> : <Maximize className="w-3.5 h-3.5 sm:w-4 sm:h-4" />}
          </button>

          {/* Leave / Exit */}
          <button
            type="button"
            onClick={onLeave}
            className="px-2.5 py-1 sm:px-3 sm:py-1.5 bg-rose-600 hover:bg-rose-700 text-white text-[10px] sm:text-xs font-bold rounded-lg transition-all flex items-center gap-1 shadow-sm cursor-pointer"
          >
            <PhoneOff className="w-3.5 h-3.5" />
            <span className="hidden xs:inline">Leave</span>
          </button>
        </div>
      </header>

      {/* 2. HAND RAISED ALERT BANNER FOR TEACHER */}
      {isTeacher && handRaisedParticipants.length > 0 && (
        <div className="bg-amber-950/90 border-b border-amber-800/80 px-4 py-2 flex items-center justify-between text-amber-200 text-xs font-semibold animate-pulse z-15">
          <div className="flex items-center gap-2">
            <Hand className="w-4 h-4 text-amber-400 animate-bounce" />
            <span>{handRaisedParticipants.length} student(s) have their hand raised: {handRaisedParticipants.map(p => p.userName).join(', ')}</span>
          </div>
          <button
            type="button"
            onClick={() => setActiveTab('participants')}
            className="px-2.5 py-0.5 bg-amber-600 text-slate-950 rounded font-bold text-[11px] hover:bg-amber-500 cursor-pointer"
          >
            Review Queue
          </button>
        </div>
      )}

      {/* 2b. HONEST MEDIA / CLOUDFLARE REALTIME NOTICE BANNER */}
      {(realtimeStatus === 'not_configured' || realtimeStatus === 'error' || mediaNotice) && (
        <div className={`border-b px-4 py-2 flex flex-wrap items-center justify-between gap-2 text-xs z-15 ${
          realtimeStatus === 'not_configured' || realtimeStatus === 'error'
            ? 'bg-rose-950/90 border-rose-800/80 text-rose-200'
            : 'bg-amber-950/85 border-amber-800/70 text-amber-200'
        }`}>
          <div className="flex items-center gap-2 min-w-0">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span className="break-words">
              {realtimeStatus === 'not_configured' || realtimeStatus === 'error'
                ? realtimeStatusMessage || 'Cloudflare Realtime credentials are not yet configured on this server.'
                : mediaNotice}
            </span>
          </div>
          {mediaNotice && realtimeStatus !== 'not_configured' && realtimeStatus !== 'error' && (
            <button
              type="button"
              onClick={() => setMediaNotice('')}
              className="p-1 hover:bg-white/10 rounded cursor-pointer"
              title="Dismiss"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      )}

      {/* 3. MAIN WORKSPACE (STAGE + COLLAPSIBLE SIDE PANEL) */}
      <div className="flex-1 flex overflow-hidden relative">
        
        {/* LEFT / CENTER: PRIMARY STAGE */}
        <div id="classroom-video-stage" className="flex-1 min-w-0 flex flex-col bg-slate-950 p-2 sm:p-3 overflow-hidden relative">
          
          {/* Real-time Classroom Notification Toast Popup */}
          {liveToast && (
            <div className="absolute top-3 right-3 z-40 max-w-xs sm:max-w-sm w-[calc(100%-1.5rem)] bg-slate-900/95 border border-indigo-500/60 rounded-2xl shadow-2xl p-3.5 text-white backdrop-blur-md">
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-start gap-2.5 min-w-0">
                  <div className="p-1.5 rounded-lg bg-indigo-600/25 text-indigo-300 shrink-0 mt-0.5">
                    <Bell className="w-4 h-4" />
                  </div>
                  <div className="min-w-0">
                    <p className="text-[10px] font-black uppercase tracking-wider text-indigo-300">{liveToast.title}</p>
                    {liveToast.actorName && (
                      <p className="text-[11px] font-semibold text-slate-200 truncate">{liveToast.actorName}</p>
                    )}
                    <p className="text-xs text-slate-300 line-clamp-2 mt-0.5">{liveToast.message}</p>
                    {(liveToast.type === 'new_question' || liveToast.type === 'new_reply' || liveToast.type === 'instructor_answer') && (
                      <button
                        type="button"
                        onClick={() => {
                          setActiveTab('qa');
                          setUnreadQaCount(0);
                          setLiveToast(null);
                        }}
                        className="mt-2 px-2.5 py-1 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-[11px] font-bold cursor-pointer"
                      >
                        View Question
                      </button>
                    )}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setLiveToast(null)}
                  className="text-slate-400 hover:text-white cursor-pointer p-0.5"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          )}

          {/* Recording Upload / Processing Status & Automatic MP4 Download Prompt */}
          {(recordingUploadState !== 'idle' || readyRecordingPrompt) && isTeacher && (
            <div className={`mb-2 px-3 py-2 rounded-xl border text-xs flex flex-wrap items-center justify-between gap-2 z-30 ${
              recordingUploadState === 'ready'
                ? 'bg-emerald-950/90 border-emerald-700 text-emerald-100'
                : recordingUploadState === 'error'
                ? 'bg-rose-950/90 border-rose-700 text-rose-100'
                : 'bg-indigo-950/90 border-indigo-700 text-indigo-100'
            }`}>
              <div className="flex items-center gap-2 min-w-0">
                {recordingUploadState === 'uploading' || recordingUploadState === 'processing' ? (
                  <Loader2 className="w-4 h-4 animate-spin shrink-0" />
                ) : recordingUploadState === 'ready' ? (
                  <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                ) : (
                  <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0" />
                )}
                <span className="break-words">{recordingStatusMsg || 'Recording ready.'}</span>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                {readyRecordingPrompt && (
                  <a
                    href={readyRecordingPrompt.downloadUrl}
                    download={readyRecordingPrompt.fileName}
                    className="px-3 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-[11px] flex items-center gap-1"
                  >
                    <Download className="w-3.5 h-3.5" />
                    Download {readyRecordingPrompt.isMp4Ready ? 'MP4' : 'Video'}
                  </a>
                )}
                <button
                  type="button"
                  onClick={() => {
                    setRecordingUploadState('idle');
                    setRecordingStatusMsg('');
                    setReadyRecordingPrompt(null);
                  }}
                  className="p-1 hover:bg-white/10 rounded cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          )}

          {/* Student-visible Live Recording Indicator */}
          {!isTeacher && classroom?.isRecording && (
            <div className="mb-2 px-3 py-1.5 rounded-xl bg-rose-950/80 border border-rose-800/80 text-rose-100 text-[11px] font-semibold flex items-center gap-2 w-fit">
              <span className="w-2 h-2 rounded-full bg-rose-500 animate-pulse" />
              <span>Recording in progress</span>
              <span className="font-mono text-rose-300">{formatRecTimer(recordingElapsedSec)}</span>
            </div>
          )}

          {/* A. STAGE: WHITEBOARD MODE */}
          {stageMode === 'whiteboard' && (
            <div className="flex-1 w-full h-full relative flex flex-col">
              <div className="flex-1 relative min-h-0">
                <ClassroomWhiteboard
                  classroomId={classroomId}
                  isTeacher={isTeacher}
                  whiteboardData={classroom?.whiteboardData}
                  allowStudentAnnotations={Boolean(classroom?.allowStudentAnnotations)}
                  isLocked={Boolean(classroom?.isWhiteboardLocked)}
                  currentUserId={currentUser.uid || myParticipantId}
                  currentUserName={currentUser.fullName || currentUser.name || currentUser.email}
                  onSaveData={handleSaveWhiteboard}
                  onCanvasReady={(c) => { whiteboardCanvasRef.current = c; }}
                  getAuthHeaders={() => getAuthHeaders(true)}
                  onToggleStudentAnnotations={async () => {
                    const nextVal = !classroom?.allowStudentAnnotations;
                    setClassroom((prev) => (prev ? { ...prev, allowStudentAnnotations: nextVal } : prev));
                    await updateClassroomFields(classroomId, { allowStudentAnnotations: nextVal });
                    const authHeaders = await getAuthHeaders(true).catch(() => ({}));
                    fetch(`/api/classrooms/${encodeURIComponent(classroomId)}`, {
                      method: 'PATCH',
                      headers: { ...authHeaders, 'Content-Type': 'application/json' },
                      body: JSON.stringify({ allowStudentAnnotations: nextVal })
                    }).catch(() => {});
                  }}
                  onToggleLock={async () => {
                    const nextVal = !classroom?.isWhiteboardLocked;
                    setClassroom((prev) => (prev ? { ...prev, isWhiteboardLocked: nextVal } : prev));
                    await updateClassroomFields(classroomId, { isWhiteboardLocked: nextVal });
                    const authHeaders = await getAuthHeaders(true).catch(() => ({}));
                    fetch(`/api/classrooms/${encodeURIComponent(classroomId)}`, {
                      method: 'PATCH',
                      headers: { ...authHeaders, 'Content-Type': 'application/json' },
                      body: JSON.stringify({ isWhiteboardLocked: nextVal })
                    }).catch(() => {});
                  }}
                />
              </div>
              {/* Active Participants AV Strip while on Whiteboard */}
              <div className="h-24 sm:h-28 bg-slate-900 border-t border-slate-800 p-1.5 sm:p-2 flex items-center gap-2 overflow-x-auto scrollbar-thin shrink-0">
                {displayedParticipants.map((p) => {
                  const isSelf = p.id === myParticipantId || p.userId === currentUser.uid;
                  return (
                    <div key={p.id} className="h-full aspect-video rounded-xl bg-slate-950 border border-slate-800 overflow-hidden relative shrink-0">
                      {isSelf ? (
                        isVideoOn && hasLocalVideo ? (
                          <video ref={localVideoRef} autoPlay muted playsInline className="w-full h-full object-cover transform -scale-x-100" />
                        ) : (
                          <div className="w-full h-full flex items-center justify-center text-xs font-bold text-slate-300">
                            {p.userName.charAt(0).toUpperCase()}
                          </div>
                        )
                      ) : (
                        <RemoteVideoTile
                          stream={getPeerStream(p)}
                          participant={p}
                          isHostTile={p.userRole === 'teacher'}
                        />
                      )}
                      <span className="absolute bottom-1 left-1.5 text-[9px] font-bold bg-slate-950/80 px-1 rounded text-slate-300 truncate max-w-[90px] z-10">
                        {p.userName} {isSelf && '(You)'}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* B. STAGE: LIVE LECTURE NOTES MODE */}
          {stageMode === 'notes' && (
            <div className="flex-1 w-full h-full relative flex flex-col">
              <div className="flex-1 relative min-h-0">
                <ClassroomLiveNotes
                  classroomId={classroomId}
                  isTeacher={isTeacher}
                  notesText={classroom?.lectureNotes || ''}
                  onSaveNotes={handleSaveNotes}
                  onShareAsMaterial={handleShareNotesAsMaterial}
                />
              </div>
              {/* Active Participants AV Strip while on Notes */}
              <div className="h-24 sm:h-28 bg-slate-900 border-t border-slate-800 p-1.5 sm:p-2 flex items-center gap-2 overflow-x-auto scrollbar-thin shrink-0">
                {displayedParticipants.map((p) => {
                  const isSelf = p.id === myParticipantId || p.userId === currentUser.uid;
                  return (
                    <div key={p.id} className="h-full aspect-video rounded-xl bg-slate-950 border border-slate-800 overflow-hidden relative shrink-0">
                      {isSelf ? (
                        isVideoOn && hasLocalVideo ? (
                          <video ref={localVideoRef} autoPlay muted playsInline className="w-full h-full object-cover transform -scale-x-100" />
                        ) : (
                          <div className="w-full h-full flex items-center justify-center text-xs font-bold text-slate-300">
                            {p.userName.charAt(0).toUpperCase()}
                          </div>
                        )
                      ) : (
                        <RemoteVideoTile
                          stream={getPeerStream(p)}
                          participant={p}
                          isHostTile={p.userRole === 'teacher'}
                        />
                      )}
                      <span className="absolute bottom-1 left-1.5 text-[9px] font-bold bg-slate-950/80 px-1 rounded text-slate-300 truncate max-w-[90px] z-10">
                        {p.userName} {isSelf && '(You)'}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* C. STAGE: GOOGLE MEET-STYLE MULTI-PARTICIPANT VIDEO GALLERY */}
          {stageMode !== 'whiteboard' && stageMode !== 'notes' && (
            <div className="flex-1 min-h-0 flex flex-col justify-center items-center gap-2 overflow-hidden w-full bg-[#131314] rounded-2xl p-1.5 sm:p-2">
              {/* Screen Share Window (local OR remote participant via Cloudflare Realtime SFU) */}
              {(isScreenSharing || remoteScreenStream) && (
                <div className="w-full flex-1 min-h-0 bg-slate-950 rounded-xl border border-indigo-500/40 overflow-hidden relative shadow-2xl flex items-center justify-center">
                  <video
                    ref={isScreenSharing ? screenVideoRef : remoteScreenVideoRef}
                    autoPlay
                    playsInline
                    muted={isScreenSharing}
                    className="w-full h-full object-contain"
                  />
                  <div className="absolute top-3 left-3 bg-indigo-900/90 backdrop-blur-md px-3 py-1 rounded-full text-xs font-bold text-indigo-200 flex items-center gap-2 border border-indigo-700">
                    <MonitorUp className="w-3.5 h-3.5 animate-pulse" />
                    <span>
                      {isScreenSharing
                        ? 'You are sharing your screen'
                        : `${displayedParticipants.find((p) => p.id === remoteScreenOwnerId)?.userName || 'Presenter'} is sharing screen`}
                    </span>
                  </div>
                </div>
              )}

              <ClassroomVideoGallery
                participants={displayedParticipants}
                myParticipantId={myParticipantId}
                currentUserId={currentUser.uid}
                hostStaffId={classroom?.staffId}
                hostEmail={classroom?.staffEmail}
                localVideoRef={localVideoRef}
                isMuted={isMuted}
                isVideoOn={isVideoOn}
                hasLocalVideo={hasLocalVideo}
                speakingId={speakingUserId}
                getPeerStream={getPeerStream}
                mode={stageMode === 'speaker' ? 'speaker' : 'grid'}
                pinnedParticipantId={pinnedParticipantId}
                onSelectPin={setPinnedParticipantId}
                hasScreenShare={Boolean(isScreenSharing || remoteScreenStream)}
              />
            </div>
          )}

          {/* 4. BOTTOM AV CONTROLS TOOLBAR */}
          <div className="bg-slate-900/95 backdrop-blur-md border border-slate-800 rounded-2xl p-2 sm:px-3 sm:py-2 mt-2 z-10 shadow-2xl w-full min-w-0 flex flex-wrap items-center justify-center md:justify-between gap-2">
            
            {/* Left & Middle: Core AV & Classroom Controls */}
            <div className="flex flex-wrap items-center justify-center sm:justify-start gap-1.5 min-w-0 max-w-full">
              <button
                type="button"
                onClick={toggleMic}
                className={`px-2.5 py-2 rounded-xl transition cursor-pointer flex items-center gap-1.5 text-[11px] sm:text-xs font-bold whitespace-nowrap shrink-0 ${
                  isMuted ? 'bg-rose-600 hover:bg-rose-700 text-white' : 'bg-slate-800 hover:bg-slate-700 text-slate-200'
                }`}
                title={isMuted ? 'Unmute Microphone' : 'Mute Microphone'}
              >
                {isMuted ? <MicOff className="w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0" /> : <Mic className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-emerald-400 shrink-0" />}
                <span>{isMuted ? 'Unmute' : 'Mute'}</span>
              </button>

              <button
                type="button"
                onClick={toggleVideo}
                className={`px-2.5 py-2 rounded-xl transition cursor-pointer flex items-center gap-1.5 text-[11px] sm:text-xs font-bold whitespace-nowrap shrink-0 ${
                  !isVideoOn ? 'bg-rose-600 hover:bg-rose-700 text-white' : 'bg-slate-800 hover:bg-slate-700 text-slate-200'
                }`}
                title={isVideoOn ? 'Turn Off Camera' : 'Turn On Camera'}
              >
                {!isVideoOn ? <VideoOff className="w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0" /> : <Video className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-indigo-400 shrink-0" />}
                <span>{isVideoOn ? 'Camera' : 'Off'}</span>
              </button>

              {(isTeacher || !classroom?.isLocked) && (
                <button
                  type="button"
                  onClick={toggleScreenShare}
                  className={`px-2.5 py-2 rounded-xl transition cursor-pointer flex items-center gap-1.5 text-[11px] sm:text-xs font-bold whitespace-nowrap shrink-0 ${
                    isScreenSharing ? 'bg-indigo-600 text-white' : 'bg-slate-800 hover:bg-slate-700 text-slate-200'
                  }`}
                  title="Share Screen"
                >
                  <MonitorUp className="w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0" />
                  <span>{isScreenSharing ? 'Stop Share' : 'Share'}</span>
                </button>
              )}

              {/* Camera & Microphone Device Selector */}
              <div className="relative shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    void refreshMediaDevices();
                    setShowDeviceMenu((prev) => !prev);
                  }}
                  className={`p-2 rounded-xl transition cursor-pointer flex items-center justify-center text-xs font-bold ${
                    showDeviceMenu ? 'bg-indigo-600 text-white' : 'bg-slate-800 hover:bg-slate-700 text-slate-200'
                  }`}
                  title="Camera & Microphone Settings"
                >
                  <Settings className="w-4 h-4 shrink-0" />
                </button>

                {showDeviceMenu && (
                  <div className="fixed sm:absolute bottom-20 sm:bottom-14 left-4 right-4 sm:left-0 sm:right-auto sm:w-72 bg-slate-900 border border-slate-700 rounded-2xl shadow-2xl p-4 space-y-3 z-50 text-left">
                    <div className="flex items-center justify-between">
                      <h4 className="text-xs font-bold text-white">Audio & Video Devices</h4>
                      <button type="button" onClick={() => setShowDeviceMenu(false)} className="text-slate-400 hover:text-white cursor-pointer">
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                    <div className="space-y-1">
                      <label className="block text-[10px] font-bold uppercase text-slate-400">Microphone</label>
                      <select
                        value={selectedAudioDeviceId}
                        onChange={(e) => void switchAudioDevice(e.target.value)}
                        className="w-full bg-slate-950 border border-slate-700 rounded-lg px-2 py-1.5 text-xs text-slate-100"
                      >
                        {audioDevices.length === 0 ? (
                          <option value="">No microphone detected</option>
                        ) : (
                          audioDevices.map((d, idx) => (
                            <option key={d.deviceId || idx} value={d.deviceId}>
                              {d.label || `Microphone ${idx + 1}`}
                            </option>
                          ))
                        )}
                      </select>
                    </div>
                    <div className="space-y-1">
                      <label className="block text-[10px] font-bold uppercase text-slate-400">Camera</label>
                      <select
                        value={selectedVideoDeviceId}
                        onChange={(e) => void switchVideoDevice(e.target.value)}
                        className="w-full bg-slate-950 border border-slate-700 rounded-lg px-2 py-1.5 text-xs text-slate-100"
                      >
                        {videoDevices.length === 0 ? (
                          <option value="">No camera detected</option>
                        ) : (
                          videoDevices.map((d, idx) => (
                            <option key={d.deviceId || idx} value={d.deviceId}>
                              {d.label || `Camera ${idx + 1}`}
                            </option>
                          ))
                        )}
                      </select>
                    </div>
                    <p className="text-[10px] text-slate-400 font-mono">
                      Media engine: Cloudflare Realtime SFU
                    </p>
                  </div>
                )}
              </div>

              {!isTeacher && (
                <button
                  type="button"
                  onClick={toggleHandRaise}
                  className={`px-2.5 py-2 rounded-xl transition cursor-pointer flex items-center gap-1.5 text-[11px] sm:text-xs font-bold whitespace-nowrap shrink-0 ${
                    isHandRaised ? 'bg-amber-500 text-slate-950 animate-bounce' : 'bg-slate-800 hover:bg-slate-700 text-amber-300'
                  }`}
                  title="Raise / Lower Hand"
                >
                  <Hand className="w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0" />
                  <span>{isHandRaised ? 'Hand Down' : 'Raise Hand'}</span>
                </button>
              )}

              {/* Teacher Classroom Management Controls */}
              {isTeacher && (
                <>
                  <button
                    type="button"
                    onClick={toggleRecording}
                    className={`px-2.5 py-2 font-bold text-[11px] sm:text-xs rounded-xl flex items-center gap-1.5 cursor-pointer transition shadow-xs whitespace-nowrap shrink-0 ${
                      isRecording
                        ? 'bg-rose-600 hover:bg-rose-700 text-white'
                        : 'bg-slate-800 hover:bg-slate-700 text-slate-200'
                    }`}
                    title={isRecording ? 'Stop Recording & Export MP4 to R2' : 'Record Classroom Session (MP4)'}
                  >
                    {isRecording ? (
                      <>
                        <span className="w-2 h-2 rounded-full bg-white animate-ping shrink-0" />
                        <span>Stop Rec</span>
                        <span className="font-mono text-[10px] sm:text-[11px] bg-rose-800/80 px-1.5 py-0.5 rounded">
                          {formatRecTimer(recordingElapsedSec)}
                        </span>
                      </>
                    ) : (
                      <>
                        <Radio className="w-3.5 h-3.5 shrink-0 text-rose-400" />
                        <span>Record</span>
                      </>
                    )}
                  </button>

                  {classroom?.status === 'live' ? (
                    <button
                      type="button"
                      onClick={() => handleUpdateClassStatus('paused')}
                      className="px-2.5 py-2 bg-amber-600 hover:bg-amber-500 text-white font-bold text-[11px] sm:text-xs rounded-xl flex items-center gap-1 cursor-pointer shadow-xs whitespace-nowrap shrink-0"
                      title="Pause Classroom"
                    >
                      <Pause className="w-3.5 h-3.5 shrink-0" />
                      <span>Pause</span>
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => handleUpdateClassStatus('live')}
                      className="px-2.5 py-2 bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-[11px] sm:text-xs rounded-xl flex items-center gap-1 cursor-pointer shadow-xs whitespace-nowrap shrink-0"
                      title="Start / Resume Class"
                    >
                      <Play className="w-3.5 h-3.5 shrink-0" />
                      <span>Start</span>
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={handleEndClass}
                    className="px-2.5 py-2 bg-rose-700 hover:bg-rose-800 text-white font-bold text-[11px] sm:text-xs rounded-xl flex items-center gap-1 cursor-pointer transition shadow-xs whitespace-nowrap shrink-0"
                    title="End Class Session"
                  >
                    <PhoneOff className="w-3.5 h-3.5 shrink-0" />
                    <span>End</span>
                  </button>

                  <button
                    type="button"
                    onClick={handleExportAttendancePDF}
                    className="px-2.5 py-2 bg-indigo-950 border border-indigo-700 text-indigo-300 hover:bg-indigo-900 font-bold text-[11px] sm:text-xs rounded-xl flex items-center gap-1 cursor-pointer transition whitespace-nowrap shrink-0"
                    title="Export Live Attendance"
                  >
                    <Download className="w-3.5 h-3.5 shrink-0" />
                    <span>Attendance</span>
                  </button>
                </>
              )}
            </div>

            {/* Right: Side Panel Tabs Selectors */}
            <div className="flex flex-wrap items-center justify-center sm:justify-end gap-1 min-w-0 max-w-full">
              <button
                type="button"
                onClick={() => setActiveTab(prev => prev === 'chat' ? null : 'chat')}
                className={`p-2 rounded-xl transition cursor-pointer relative flex items-center gap-1 text-xs font-semibold shrink-0 whitespace-nowrap ${
                  activeTab === 'chat' ? 'bg-indigo-600 text-white' : 'text-slate-400 hover:bg-slate-800 hover:text-white'
                }`}
                title="Classroom Chat"
              >
                <MessageSquare className="w-4 h-4 shrink-0" />
                <span className="text-[11px] sm:hidden">Chat</span>
                {messages.length > 0 && (
                  <span className="w-1.5 h-1.5 bg-indigo-300 rounded-full shrink-0"></span>
                )}
              </button>

              <button
                type="button"
                onClick={() => setActiveTab(prev => prev === 'participants' ? null : 'participants')}
                className={`p-2 rounded-xl transition cursor-pointer relative flex items-center gap-1 text-xs font-semibold shrink-0 whitespace-nowrap ${
                  activeTab === 'participants' ? 'bg-indigo-600 text-white' : 'text-slate-400 hover:bg-slate-800 hover:text-white'
                }`}
                title="Participants"
              >
                <Users className="w-4 h-4 shrink-0" />
                <span className="text-[11px] font-mono font-bold">{displayedParticipants.length}</span>
              </button>

              <button
                type="button"
                onClick={() => { setActiveTab(prev => prev === 'qa' ? null : 'qa'); setUnreadQaCount(0); }}
                className={`p-2 rounded-xl transition cursor-pointer relative flex items-center gap-1 text-xs font-semibold shrink-0 whitespace-nowrap ${
                  activeTab === 'qa' ? 'bg-indigo-600 text-white' : 'text-slate-400 hover:bg-slate-800 hover:text-white'
                }`}
                title="Q&A Questions"
              >
                <HelpCircle className="w-4 h-4 shrink-0" />
                <span className="text-[11px] sm:hidden">Q&A</span>
                {unreadQaCount > 0 && (
                  <span className="px-1.5 py-0.2 rounded-full bg-rose-500 text-white text-[9px] font-black leading-tight">
                    {unreadQaCount}
                  </span>
                )}
              </button>

              <button
                type="button"
                onClick={() => setActiveTab(prev => prev === 'polls' ? null : 'polls')}
                className={`p-2 rounded-xl transition cursor-pointer flex items-center gap-1 text-xs font-semibold shrink-0 whitespace-nowrap ${
                  activeTab === 'polls' ? 'bg-indigo-600 text-white' : 'text-slate-400 hover:bg-slate-800 hover:text-white'
                }`}
                title="Live Polls"
              >
                <BarChart2 className="w-4 h-4 shrink-0" />
                <span className="text-[11px] sm:hidden">Polls</span>
              </button>

              <button
                type="button"
                onClick={() => setActiveTab(prev => prev === 'materials' ? null : 'materials')}
                className={`p-2 rounded-xl transition cursor-pointer flex items-center gap-1 text-xs font-semibold shrink-0 whitespace-nowrap ${
                  activeTab === 'materials' ? 'bg-indigo-600 text-white' : 'text-slate-400 hover:bg-slate-800 hover:text-white'
                }`}
                title="Materials & Files"
              >
                <FileText className="w-4 h-4 shrink-0" />
                <span className="text-[11px] sm:hidden">Files</span>
              </button>

              {isTeacher && (
                <button
                  type="button"
                  onClick={() => setActiveTab(prev => prev === 'settings' ? null : 'settings')}
                  className={`p-2 rounded-xl transition cursor-pointer flex items-center gap-1 text-xs font-semibold shrink-0 whitespace-nowrap ${
                    activeTab === 'settings' ? 'bg-indigo-600 text-white' : 'text-slate-400 hover:bg-slate-800 hover:text-white'
                  }`}
                  title="Classroom Security & Rules"
                >
                  <Settings className="w-4 h-4 shrink-0" />
                  <span className="text-[11px] sm:hidden">Rules</span>
                </button>
              )}
            </div>

          </div>
        </div>

        {/* RIGHT: TABBED SIDE PANEL */}
        {activeTab && (
          <aside className="fixed inset-y-0 right-0 w-full sm:w-80 lg:w-80 xl:w-96 lg:relative lg:inset-auto bg-slate-900 border-l border-slate-800 flex flex-col h-full overflow-hidden shadow-2xl flex-shrink-0 z-30">
            
            {/* Panel Header */}
            <div className="px-4 py-3 bg-slate-950 border-b border-slate-800 flex items-center justify-between">
              <h2 className="text-xs font-extrabold uppercase tracking-wider text-slate-300 flex items-center gap-2">
                {activeTab === 'chat' && <><MessageSquare className="w-4 h-4 text-indigo-400" /><span>Classroom Chat</span></>}
                {activeTab === 'participants' && <><Users className="w-4 h-4 text-indigo-400" /><span>Participants ({displayedParticipants.length})</span></>}
                {activeTab === 'qa' && <><HelpCircle className="w-4 h-4 text-indigo-400" /><span>Questions &amp; Answers ({questions.length})</span></>}
                {activeTab === 'polls' && <><BarChart2 className="w-4 h-4 text-indigo-400" /><span>Interactive Polls ({polls.length})</span></>}
                {activeTab === 'materials' && <><FileText className="w-4 h-4 text-indigo-400" /><span>Class Materials ({materials.length})</span></>}
                {activeTab === 'settings' && <><Settings className="w-4 h-4 text-indigo-400" /><span>Classroom Security</span></>}
              </h2>

              <div className="flex items-center gap-2">
                {/* Quick Context Action */}
                {activeTab === 'polls' && isTeacher && (
                  <button
                    type="button"
                    onClick={() => setShowNewPollModal(true)}
                    className="px-2.5 py-1 bg-indigo-600 hover:bg-indigo-700 text-white rounded text-[11px] font-bold flex items-center gap-1 cursor-pointer"
                  >
                    <Plus className="w-3 h-3" />
                    <span>New Poll</span>
                  </button>
                )}

                {activeTab === 'materials' && isTeacher && (
                  <button
                    type="button"
                    onClick={() => setShowNewMaterialModal(true)}
                    className="px-2.5 py-1 bg-indigo-600 hover:bg-indigo-700 text-white rounded text-[11px] font-bold flex items-center gap-1 cursor-pointer"
                  >
                    <Plus className="w-3 h-3" />
                    <span>Share File</span>
                  </button>
                )}

                {/* Close Panel Button */}
                <button
                  type="button"
                  onClick={() => setActiveTab(null)}
                  className="p-1 text-slate-400 hover:text-white hover:bg-slate-800 rounded-lg transition cursor-pointer"
                  title="Close Panel"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

          {/* Panel Content Area */}
          <div className="flex-1 overflow-y-auto p-4 space-y-4">
            
            {/* 1. CHAT TAB */}
            {activeTab === 'chat' && (
              <div className="flex flex-col h-full justify-between -m-4 p-4">
                {/* Messages Stream */}
                <div className="flex-1 overflow-y-auto space-y-3 pr-1 text-xs">
                  {messages.length === 0 ? (
                    <div className="text-center py-20 text-slate-500 text-xs font-mono">
                      <MessageSquare className="w-8 h-8 mx-auto text-slate-600 mb-2 opacity-40" />
                      <span>Welcome to the classroom chat! Say hello to your teacher and classmates.</span>
                    </div>
                  ) : (
                    messages.map((m) => {
                      const isMe = m.senderEmail === currentUser.email;
                      const isTeacherMsg = m.senderRole === 'teacher';
                      const isDirect = m.type === 'teacher_direct';

                      if (isDirect && !isMe && !isTeacher) return null; // Private message privacy

                      return (
                        <div 
                          key={m.id} 
                          className={`p-3 rounded-xl border ${
                            m.type === 'announcement'
                              ? 'bg-indigo-950/40 border-indigo-800/60 text-indigo-200'
                              : isDirect
                              ? 'bg-amber-950/40 border-amber-800/60 text-amber-200'
                              : isMe
                              ? 'bg-indigo-600 text-white ml-6 border-indigo-500'
                              : 'bg-slate-800/80 text-slate-200 mr-6 border-slate-700'
                          }`}
                        >
                          <div className="flex justify-between items-center text-[10px] opacity-70 mb-1">
                            <span className="font-bold flex items-center gap-1">
                              {isTeacherMsg && <Shield className="w-3 h-3 text-amber-400" />}
                              {m.senderName}
                              {isDirect && <span className="text-[9px] bg-amber-500 text-slate-950 px-1 rounded font-black">DIRECT TO TEACHER</span>}
                            </span>
                            <span className="font-mono">{m.createdAt ? new Date(m.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : ''}</span>
                          </div>
                          <p className="whitespace-pre-wrap leading-relaxed font-sans">{m.text}</p>
                        </div>
                      );
                    })
                  )}
                  <div ref={chatBottomRef} />
                </div>

                {/* Chat Input Box */}
                <form onSubmit={handleSendMessage} className="pt-3 border-t border-slate-800 space-y-2">
                  <div className="flex items-center justify-between text-[10px] text-slate-400">
                    <label className="flex items-center gap-1 cursor-pointer">
                      <input
                        type="radio"
                        checked={chatType === 'public'}
                        onChange={() => setChatType('public')}
                        className="accent-indigo-500"
                      />
                      <span>To Everyone</span>
                    </label>
                    <label className="flex items-center gap-1 cursor-pointer">
                      <input
                        type="radio"
                        checked={chatType === 'teacher_direct'}
                        onChange={() => setChatType('teacher_direct')}
                        className="accent-indigo-500"
                      />
                      <span>Direct to Teacher 🔒</span>
                    </label>
                  </div>

                  <div className="flex items-center gap-2">
                    <input
                      type="text"
                      value={chatText}
                      onChange={(e) => setChatText(e.target.value)}
                      placeholder={classroom?.isChatDisabled && !isTeacher ? "Chat disabled by host" : "Type a message..."}
                      disabled={classroom?.isChatDisabled && !isTeacher}
                      className="flex-1 bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-xs text-white placeholder-slate-500 focus:outline-none focus:ring-1 focus:ring-indigo-500"
                    />
                    <button
                      type="submit"
                      disabled={!chatText.trim() || (classroom?.isChatDisabled && !isTeacher)}
                      className="px-3.5 py-2 bg-indigo-600 hover:bg-indigo-700 disabled:opacity-40 text-white rounded-xl text-xs font-bold transition cursor-pointer"
                    >
                      Send
                    </button>
                  </div>
                </form>
              </div>
            )}

            {/* 2. PARTICIPANTS TAB */}
            {activeTab === 'participants' && (
              <div className="space-y-4">
                <div className="flex justify-between items-center text-xs text-slate-400 pb-2 border-b border-slate-800">
                  <span>Total In Room: <strong className="text-white">{displayedParticipants.length}</strong></span>
                  {isTeacher && (
                    <button
                      type="button"
                      onClick={handleToggleMuteAll}
                      className="text-[11px] font-bold text-rose-400 hover:text-rose-300 cursor-pointer flex items-center gap-1"
                    >
                      <VolumeX className="w-3.5 h-3.5" />
                      <span>{classroom?.isAudioMutedAll ? 'Unmute All' : 'Mute All'}</span>
                    </button>
                  )}
                </div>

                <div className="space-y-2">
                  {displayedParticipants.map((p) => (
                    <div key={p.id} className="p-2.5 rounded-xl bg-slate-800/60 border border-slate-750 flex items-center justify-between text-xs">
                      <div className="flex items-center gap-2.5">
                        <div className="w-8 h-8 rounded-full bg-slate-700 flex items-center justify-center font-bold text-slate-200">
                          {p.userName.charAt(0).toUpperCase()}
                        </div>
                        <div>
                          <p className="font-bold text-slate-100 flex items-center gap-1.5">
                            <span>{p.userName}</span>
                            {p.userRole === 'teacher' && (
                              <span className="text-[9px] bg-indigo-500 text-white px-1.5 py-0.2 rounded font-black uppercase tracking-wider">Teacher</span>
                            )}
                            {p.isHandRaised && (
                              <span className="text-[9px] bg-amber-500 text-slate-950 px-1 py-0.2 rounded font-black animate-pulse">✋ Raised</span>
                            )}
                          </p>
                          <p className="text-[10px] text-slate-400 font-mono">{p.regNumber || p.userEmail}</p>
                        </div>
                      </div>

                      {/* Host Actions for this student */}
                      {isTeacher && p.userRole !== 'teacher' && (
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => handleKickParticipant(p)}
                            className="p-1.5 text-rose-400 hover:bg-rose-950/60 rounded cursor-pointer transition"
                            title="Remove Student"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* 3. ENHANCED Q&A QUESTIONS TAB (Threaded Replies + Official Instructor Answer + Moderation) */}
            {activeTab === 'qa' && (
              <div className="space-y-4">
                <form onSubmit={handleAskQuestion} className="bg-slate-800/70 p-3 rounded-xl border border-slate-750 space-y-2">
                  <h3 className="text-xs font-bold text-slate-200">Ask a Question to the Instructor</h3>
                  <textarea
                    rows={2}
                    value={newQuestionText}
                    onChange={(e) => setNewQuestionText(e.target.value)}
                    placeholder="Type your question clearly..."
                    className="w-full bg-slate-950 border border-slate-700 rounded-lg p-2 text-xs text-white focus:outline-none focus:ring-1 focus:ring-indigo-500"
                  />
                  <button
                    type="submit"
                    disabled={!newQuestionText.trim()}
                    className="w-full py-1.5 bg-indigo-600 hover:bg-indigo-700 disabled:opacity-40 text-white font-bold text-xs rounded-lg transition cursor-pointer"
                  >
                    Post Question
                  </button>
                </form>

                <div className="space-y-3">
                  {mergedQuestions.length === 0 ? (
                    <div className="text-center py-16 text-slate-500 text-xs font-mono">
                      <HelpCircle className="w-8 h-8 mx-auto text-slate-600 mb-2 opacity-40" />
                      <span>No questions posted yet.</span>
                    </div>
                  ) : (
                    mergedQuestions.map((q) => {
                      const myId = currentUser.uid || myParticipantId;
                      const isUpvoted = q.upvotedBy?.includes(myId);
                      const status = q.status || (q.isAnswered ? 'answered' : 'pending');
                      const isClosed = status === 'closed';
                      const canDelete = isTeacher || q.studentId === myId || (q.studentEmail && q.studentEmail.toLowerCase() === currentUser.email.toLowerCase());
                      const replies = Array.isArray(q.replies) ? q.replies : [];

                      return (
                        <div
                          key={q.id}
                          className={`p-3 rounded-xl border transition-all space-y-2.5 ${
                            q.isPinned
                              ? 'bg-indigo-950/35 border-indigo-500/60'
                              : status === 'answered'
                              ? 'bg-emerald-950/25 border-emerald-800/60'
                              : isClosed
                              ? 'bg-slate-900/60 border-slate-700 opacity-80'
                              : 'bg-slate-800/70 border-slate-750'
                          }`}
                        >
                          <div className="flex justify-between items-start gap-2">
                            <div className="min-w-0">
                              {q.isPinned && (
                                <span className="inline-flex items-center gap-1 text-[9px] font-black uppercase text-indigo-300 mb-1">
                                  <Pin className="w-2.5 h-2.5" /> Pinned
                                </span>
                              )}
                              <p className="text-xs font-semibold text-slate-100 break-words">{q.questionText}</p>
                              <p className="text-[10px] text-slate-400 font-mono mt-1">
                                Asked by {q.studentName}
                                {q.createdAt ? ` • ${new Date(q.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}` : ''}
                              </p>
                            </div>
                            <button
                              type="button"
                              onClick={() => handleUpvoteQuestion(q)}
                              className={`flex items-center gap-1 px-2 py-1 rounded-lg text-xs font-bold transition cursor-pointer shrink-0 ${
                                isUpvoted ? 'bg-indigo-600 text-white' : 'bg-slate-700 text-slate-300 hover:bg-slate-600'
                              }`}
                            >
                              <ThumbsUp className="w-3 h-3" />
                              <span>{q.upvotes || 0}</span>
                            </button>
                          </div>

                          {/* Official Instructor Answer Highlight */}
                          {q.instructorAnswer && (
                            <div className="bg-emerald-950/60 border border-emerald-700/70 rounded-lg p-2.5 space-y-1">
                              <span className="text-[9px] font-black uppercase tracking-wider text-emerald-300 flex items-center gap-1">
                                <CheckCircle2 className="w-3 h-3" /> Instructor Answer • {q.instructorAnswerBy || 'Instructor'}
                              </span>
                              <p className="text-xs text-emerald-100 break-words">{q.instructorAnswer}</p>
                            </div>
                          )}

                          {/* Chronological Threaded Replies */}
                          {replies.length > 0 && (
                            <div className="pl-2.5 border-l-2 border-slate-700 space-y-2">
                              {replies.map((rep) => (
                                <div key={rep.id} className="text-[11px] bg-slate-900/60 rounded-lg p-2">
                                  <div className="flex items-center justify-between gap-2 mb-0.5">
                                    <span className={`font-bold ${rep.isInstructorAnswer || rep.authorRole === 'teacher' || rep.authorRole === 'admin' ? 'text-emerald-300' : 'text-indigo-300'}`}>
                                      {rep.authorName}
                                      {rep.isInstructorAnswer && <span className="ml-1 text-[9px] bg-emerald-700/40 px-1 rounded">Official</span>}
                                    </span>
                                    <span className="text-[9px] text-slate-500 font-mono">
                                      {rep.createdAt ? new Date(rep.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : ''}
                                    </span>
                                  </div>
                                  <p className="text-slate-200 break-words">{(rep as any).replyText || (rep as any).text}</p>
                                </div>
                              ))}
                            </div>
                          )}

                          {/* Action Bar */}
                          <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-750 text-[10px]">
                            <span className={`font-bold flex items-center gap-1 ${
                              status === 'answered' ? 'text-emerald-400' : isClosed ? 'text-slate-400' : 'text-amber-400'
                            }`}>
                              {status === 'answered' ? (
                                <><Check className="w-3 h-3" /> Answered</>
                              ) : isClosed ? (
                                <>Closed</>
                              ) : (
                                <>Pending Response</>
                              )}
                            </span>

                            <div className="flex flex-wrap items-center gap-2">
                              {!isClosed && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setReplyingToQId(replyingToQId === q.id ? null : q.id);
                                    setAnsweringQId(null);
                                  }}
                                  className="text-slate-300 hover:text-white font-semibold flex items-center gap-0.5 cursor-pointer"
                                >
                                  <CornerDownRight className="w-3 h-3" /> Reply
                                </button>
                              )}

                              {isTeacher && (
                                <>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setAnsweringQId(answeringQId === q.id ? null : q.id);
                                      setReplyingToQId(null);
                                    }}
                                    className="text-emerald-300 hover:text-emerald-200 font-bold cursor-pointer"
                                  >
                                    Answer
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => handleModerateQuestion(q.id, { isPinned: !q.isPinned })}
                                    className="text-indigo-300 hover:text-indigo-200 cursor-pointer"
                                    title={q.isPinned ? 'Unpin' : 'Pin'}
                                  >
                                    <Pin className="w-3 h-3" />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => handleModerateQuestion(q.id, { status: isClosed ? 'pending' : 'closed' })}
                                    className="text-amber-300 hover:text-amber-200 font-semibold cursor-pointer"
                                  >
                                    {isClosed ? 'Reopen' : 'Close'}
                                  </button>
                                </>
                              )}

                              {canDelete && (
                                <button
                                  type="button"
                                  onClick={() => handleDeleteQuestion(q.id)}
                                  className="text-rose-400 hover:text-rose-300 cursor-pointer"
                                  title="Delete Question"
                                >
                                  <Trash2 className="w-3 h-3" />
                                </button>
                              )}
                            </div>
                          </div>

                          {/* Reply Input Box */}
                          {replyingToQId === q.id && (
                            <div className="flex items-center gap-1.5 pt-1">
                              <input
                                type="text"
                                value={replyDraft}
                                onChange={(e) => setReplyDraft(e.target.value)}
                                onKeyDown={(e) => { if (e.key === 'Enter') void handlePostReply(q.id); }}
                                placeholder="Write a reply..."
                                className="flex-1 bg-slate-950 border border-slate-700 rounded-lg px-2.5 py-1.5 text-[11px] text-white focus:outline-none focus:ring-1 focus:ring-indigo-500"
                              />
                              <button
                                type="button"
                                onClick={() => void handlePostReply(q.id)}
                                className="p-1.5 bg-indigo-600 hover:bg-indigo-500 text-white rounded-lg cursor-pointer"
                              >
                                <Send className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          )}

                          {/* Official Instructor Answer Input Box */}
                          {isTeacher && answeringQId === q.id && (
                            <div className="space-y-1.5 pt-1">
                              <textarea
                                rows={2}
                                value={answerDraft}
                                onChange={(e) => setAnswerDraft(e.target.value)}
                                placeholder="Type official instructor answer..."
                                className="w-full bg-slate-950 border border-emerald-700 rounded-lg p-2 text-[11px] text-white focus:outline-none focus:ring-1 focus:ring-emerald-500"
                              />
                              <div className="flex justify-end gap-1.5">
                                <button
                                  type="button"
                                  onClick={() => setAnsweringQId(null)}
                                  className="px-2.5 py-1 rounded-lg bg-slate-800 text-slate-300 text-[10px] font-semibold cursor-pointer"
                                >
                                  Cancel
                                </button>
                                <button
                                  type="button"
                                  onClick={() => void handleSubmitInstructorAnswer(q.id)}
                                  className="px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-[10px] font-bold cursor-pointer"
                                >
                                  Post Official Answer
                                </button>
                              </div>
                            </div>
                          )}
                        </div>
                      );
                    })
                  )}
                </div>
              </div>
            )}

            {/* 4. LIVE POLLS TAB */}
            {activeTab === 'polls' && (
              <div className="space-y-4">
                {polls.length === 0 ? (
                  <div className="text-center py-20 text-slate-500 text-xs font-mono">
                    <BarChart2 className="w-8 h-8 mx-auto text-slate-600 mb-2 opacity-40" />
                    <span>No active polls in this session.</span>
                  </div>
                ) : (
                  polls.map((poll) => {
                    const myId = currentUser.uid || myParticipantId;
                    const myVote = poll.votes?.[myId];
                    const hasVoted = myVote !== undefined;
                    const totalVotes = Object.keys(poll.votes || {}).length;

                    return (
                      <div key={poll.id} className="p-4 rounded-xl bg-slate-800/80 border border-slate-750 space-y-3 text-xs">
                        <div className="flex justify-between items-start">
                          <h3 className="font-extrabold text-white text-sm">{poll.question}</h3>
                          {poll.isActive ? (
                            <span className="text-[10px] bg-emerald-900 text-emerald-300 px-2 py-0.5 rounded font-black font-mono">ACTIVE</span>
                          ) : (
                            <span className="text-[10px] bg-slate-700 text-slate-400 px-2 py-0.5 rounded font-mono">CLOSED</span>
                          )}
                        </div>

                        {/* Options and vote progress bars */}
                        <div className="space-y-2 pt-1">
                          {poll.options.map((opt, idx) => {
                            const percent = totalVotes > 0 ? Math.round(((opt.votesCount || 0) / totalVotes) * 100) : 0;
                            const isMyChoice = myVote === idx;

                            return (
                              <button
                                key={idx}
                                type="button"
                                disabled={!poll.isActive}
                                onClick={() => handleVotePoll(poll, idx)}
                                className={`w-full text-left p-2.5 rounded-lg border transition-all cursor-pointer relative overflow-hidden ${
                                  isMyChoice 
                                    ? 'border-indigo-500 bg-indigo-950/40 text-white' 
                                    : 'border-slate-700 bg-slate-900/60 hover:bg-slate-900 text-slate-300'
                                }`}
                              >
                                {/* Progress background fill */}
                                <div 
                                  className="absolute inset-y-0 left-0 bg-indigo-600/20 transition-all duration-500"
                                  style={{ width: `${percent}%` }}
                                />

                                <div className="relative z-10 flex justify-between items-center">
                                  <span className="font-semibold flex items-center gap-1.5">
                                    {isMyChoice && <Check className="w-3.5 h-3.5 text-indigo-400" />}
                                    {opt.text}
                                  </span>
                                  <span className="font-mono font-bold text-slate-400">{percent}% ({opt.votesCount || 0})</span>
                                </div>
                              </button>
                            );
                          })}
                        </div>

                        <div className="flex justify-between items-center text-[10px] text-slate-400 pt-2 border-t border-slate-750">
                          <span>Total Votes: <strong className="text-white">{totalVotes}</strong></span>
                          {isTeacher && poll.isActive && (
                            <button
                              type="button"
                              onClick={() => handleClosePoll(poll.id)}
                              className="text-rose-400 hover:text-rose-300 font-bold cursor-pointer"
                            >
                              Close Poll
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            )}

            {/* 5. MATERIALS & FILES TAB */}
            {activeTab === 'materials' && (
              <div className="space-y-3">
                {/* Real-time Lecture Notes Banner */}
                <div className="p-3.5 rounded-xl bg-gradient-to-r from-amber-950/40 via-slate-900 to-slate-900 border border-amber-600/30 space-y-2">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <div className="p-1.5 rounded-lg bg-amber-500/20 text-amber-400">
                        <FileText className="w-4 h-4" />
                      </div>
                      <div>
                        <h4 className="font-extrabold text-white text-xs">Live Synchronized Lecture Notes</h4>
                        <p className="text-[10px] text-amber-200/70">
                          {classroom?.lectureNotes ? `${classroom.lectureNotes.length} characters written by host` : 'Host has not typed notes yet'}
                        </p>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => switchStageMode('notes')}
                      className="px-2.5 py-1 bg-amber-600 hover:bg-amber-500 text-white rounded-lg text-xs font-bold transition flex items-center gap-1 cursor-pointer shadow-xs"
                    >
                      <span>{isTeacher ? 'Edit on Stage' : 'View on Stage'}</span>
                      <ExternalLink className="w-3 h-3" />
                    </button>
                  </div>
                  {classroom?.lectureNotes && (
                    <div className="p-2 rounded-lg bg-slate-950/70 border border-slate-800 text-[11px] text-slate-300 font-mono line-clamp-2">
                      {classroom.lectureNotes}
                    </div>
                  )}
                </div>

                {materials.length === 0 ? (
                  <div className="text-center py-16 text-slate-500 text-xs font-mono">
                    <FileText className="w-8 h-8 mx-auto text-slate-600 mb-2 opacity-40" />
                    <span>No lecture notes or files shared yet.</span>
                  </div>
                ) : (
                  materials.map((mat) => (
                    <div key={mat.id} className="p-3.5 rounded-xl bg-slate-800/80 border border-slate-750 space-y-2 text-xs">
                      <div className="flex justify-between items-start">
                        <div className="space-y-0.5">
                          <h4 className="font-bold text-white text-xs">{mat.title}</h4>
                          <span className="text-[10px] font-mono text-indigo-400 uppercase tracking-wider">{mat.fileType} Document</span>
                        </div>
                        {mat.fileType === 'note' ? (
                          <button
                            type="button"
                            onClick={() => setReadingNote(mat)}
                            className="px-2.5 py-1 bg-amber-600 hover:bg-amber-500 text-white rounded font-bold text-[11px] flex items-center gap-1 cursor-pointer shadow-xs"
                          >
                            <FileText className="w-3 h-3" />
                            <span>Read Note</span>
                          </button>
                        ) : mat.fileType === 'cbt_exam' ? (
                          <a
                            href={`/student/dashboard?exam=${mat.linkedExamId}`}
                            target="_blank"
                            rel="noreferrer"
                            className="px-2.5 py-1 bg-emerald-600 hover:bg-emerald-500 text-white rounded font-bold text-[11px] flex items-center gap-1"
                          >
                            <span>Open CBT Test</span>
                            <ExternalLink className="w-3 h-3" />
                          </a>
                        ) : (
                          <a
                            href={mat.fileUrl}
                            target="_blank"
                            rel="noreferrer"
                            className="p-1.5 text-indigo-300 hover:text-white bg-slate-700 hover:bg-slate-600 rounded"
                            title="Download / Open Material"
                          >
                            <Download className="w-3.5 h-3.5" />
                          </a>
                        )}
                      </div>
                      <div className="text-[10px] text-slate-400 flex justify-between items-center border-t border-slate-750/50 pt-2 font-mono">
                        <span>By {mat.uploadedByName}</span>
                        <span>{mat.uploadedAt ? new Date(mat.uploadedAt).toLocaleDateString() : ''}</span>
                      </div>
                    </div>
                  ))
                )}
              </div>
            )}

            {/* 6. SETTINGS & RULES (FOR TEACHER) */}
            {activeTab === 'settings' && isTeacher && (
              <div className="space-y-4 text-xs">
                <div className="p-4 rounded-xl bg-slate-800/60 border border-slate-750 space-y-3">
                  <h3 className="font-extrabold text-white text-xs uppercase tracking-wider">Classroom Access Controls</h3>
                  
                  {/* Room Lock */}
                  <div className="flex items-center justify-between pt-2 border-t border-slate-750">
                    <div>
                      <p className="font-bold text-slate-200">Lock Classroom</p>
                      <p className="text-[10px] text-slate-400">Prevent new students from entering room</p>
                    </div>
                    <button
                      type="button"
                      onClick={handleToggleRoomLock}
                      className={`px-3 py-1 rounded-lg font-bold text-xs cursor-pointer ${
                        classroom?.isLocked ? 'bg-rose-600 text-white' : 'bg-slate-700 text-slate-300'
                      }`}
                    >
                      {classroom?.isLocked ? 'Locked' : 'Unlocked'}
                    </button>
                  </div>

                  {/* Disable Chat */}
                  <div className="flex items-center justify-between pt-2 border-t border-slate-750">
                    <div>
                      <p className="font-bold text-slate-200">Student Live Chat</p>
                      <p className="text-[10px] text-slate-400">Allow or restrict messages between students</p>
                    </div>
                    <button
                      type="button"
                      onClick={handleToggleChatDisabled}
                      className={`px-3 py-1 rounded-lg font-bold text-xs cursor-pointer ${
                        classroom?.isChatDisabled ? 'bg-rose-600 text-white' : 'bg-emerald-600 text-white'
                      }`}
                    >
                      {classroom?.isChatDisabled ? 'Disabled' : 'Enabled'}
                    </button>
                  </div>

                  {/* Mute All */}
                  <div className="flex items-center justify-between pt-2 border-t border-slate-750">
                    <div>
                      <p className="font-bold text-slate-200">Force Mute Students</p>
                      <p className="text-[10px] text-slate-400">Silence all participant microphones</p>
                    </div>
                    <button
                      type="button"
                      onClick={handleToggleMuteAll}
                      className={`px-3 py-1 rounded-lg font-bold text-xs cursor-pointer ${
                        classroom?.isAudioMutedAll ? 'bg-rose-600 text-white' : 'bg-slate-700 text-slate-300'
                      }`}
                    >
                      {classroom?.isAudioMutedAll ? 'Muted All' : 'Normal'}
                    </button>
                  </div>
                </div>

                {/* Session Info */}
                <div className="p-4 rounded-xl bg-slate-800/60 border border-slate-750 space-y-2 text-[11px] font-mono">
                  <p><span className="text-slate-400">Classroom Code:</span> <strong className="text-indigo-400">{classroom?.code}</strong></p>
                  <p><span className="text-slate-400">Direct Join URL:</span> <span className="text-slate-300 break-all">{window.location.origin}/classroom/{classroomId}</span></p>
                  <p><span className="text-slate-400">Total Registered Attendees:</span> <strong className="text-emerald-400">{participants.length}</strong></p>
                </div>
              </div>
            )}

          </div>
        </aside>
        )}
      </div>

      {/* 4. MODALS (CREATE POLL / SHARE MATERIAL) */}
      {showNewPollModal && (
        <div className="fixed inset-0 z-50 bg-slate-950/80 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-slate-900 border border-slate-800 w-full max-w-md rounded-2xl p-5 space-y-4 shadow-2xl animate-fadeIn">
            <h3 className="text-sm font-extrabold text-white flex items-center gap-2">
              <BarChart2 className="w-4 h-4 text-indigo-400" />
              <span>Create Interactive Live Poll</span>
            </h3>

            <form onSubmit={handleCreatePoll} className="space-y-3">
              <div>
                <label className="block text-[11px] font-bold text-slate-400 uppercase tracking-wider mb-1">Poll Question</label>
                <input
                  type="text"
                  required
                  value={newPollQuestion}
                  onChange={(e) => setNewPollQuestion(e.target.value)}
                  placeholder="e.g. Which formula represents Newton's 2nd Law?"
                  className="w-full bg-slate-950 border border-slate-700 rounded-xl p-2.5 text-xs text-white focus:outline-none focus:ring-1 focus:ring-indigo-500"
                />
              </div>

              <div className="space-y-2">
                <label className="block text-[11px] font-bold text-slate-400 uppercase tracking-wider">Answer Choices</label>
                {newPollOptions.map((opt, idx) => (
                  <input
                    key={idx}
                    type="text"
                    required
                    value={opt}
                    onChange={(e) => {
                      const updated = [...newPollOptions];
                      updated[idx] = e.target.value;
                      setNewPollOptions(updated);
                    }}
                    placeholder={`Option ${idx + 1}`}
                    className="w-full bg-slate-950 border border-slate-700 rounded-lg p-2 text-xs text-white focus:outline-none focus:ring-1 focus:ring-indigo-500"
                  />
                ))}

                {newPollOptions.length < 5 && (
                  <button
                    type="button"
                    onClick={() => setNewPollOptions(prev => [...prev, ''])}
                    className="text-[11px] font-bold text-indigo-400 hover:text-indigo-300 cursor-pointer"
                  >
                    + Add Option
                  </button>
                )}
              </div>

              <div className="flex justify-end gap-2 pt-2 border-t border-slate-800">
                <button
                  type="button"
                  onClick={() => setShowNewPollModal(false)}
                  className="px-4 py-2 bg-slate-800 text-slate-300 rounded-xl text-xs font-bold hover:bg-slate-700 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-bold cursor-pointer"
                >
                  Launch Poll
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {showNewMaterialModal && (
        <div className="fixed inset-0 z-50 bg-slate-950/80 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-slate-900 border border-slate-800 w-full max-w-md rounded-2xl p-5 space-y-4 shadow-2xl animate-fadeIn max-h-[90vh] overflow-y-auto">
            <h3 className="text-sm font-extrabold text-white flex items-center gap-2">
              <FileText className="w-4 h-4 text-indigo-400" />
              <span>Share Lecture Notes / Learning Material</span>
            </h3>

            <form onSubmit={handleAddMaterial} className="space-y-3">
              <div>
                <label className="block text-[11px] font-bold text-slate-400 uppercase tracking-wider mb-1">Title</label>
                <input
                  type="text"
                  required
                  value={materialTitle}
                  onChange={(e) => setMaterialTitle(e.target.value)}
                  placeholder="e.g. Chapter 4 Lecture Slides (PDF)"
                  className="w-full bg-slate-950 border border-slate-700 rounded-xl p-2.5 text-xs text-white focus:outline-none focus:ring-1 focus:ring-indigo-500"
                />
              </div>

              <div>
                <label className="block text-[11px] font-bold text-slate-400 uppercase tracking-wider mb-1">Material Type</label>
                <select
                  value={materialType}
                  onChange={(e: any) => {
                    setMaterialType(e.target.value);
                    if (e.target.value === 'pdf' || e.target.value === 'image' || e.target.value === 'doc') {
                      setMaterialUploadSource('device');
                    }
                  }}
                  className="w-full bg-slate-950 border border-slate-700 rounded-xl p-2.5 text-xs text-white focus:outline-none focus:ring-1 focus:ring-indigo-500 cursor-pointer"
                >
                  <option value="pdf">PDF Document / Lecture Slides</option>
                  <option value="note">Lecture Notes (Rich Text)</option>
                  <option value="image">Diagram / Chart / Gallery Photo</option>
                  <option value="doc">Word / Text Document</option>
                  <option value="link">Web Resource Link</option>
                  <option value="cbt_exam">Link TonyGists CBT Assessment</option>
                </select>
              </div>

              {materialType === 'note' ? (
                <div>
                  <label className="block text-[11px] font-bold text-slate-400 uppercase tracking-wider mb-1">Lecture Notes Text</label>
                  <textarea
                    rows={4}
                    required
                    value={materialContent}
                    onChange={(e) => setMaterialContent(e.target.value)}
                    placeholder="Type or paste comprehensive notes here for students..."
                    className="w-full bg-slate-950 border border-slate-700 rounded-xl p-2.5 text-xs text-white focus:outline-none focus:ring-1 focus:ring-indigo-500 font-mono"
                  />
                </div>
              ) : materialType === 'cbt_exam' ? (
                <div>
                  <label className="block text-[11px] font-bold text-slate-400 uppercase tracking-wider mb-1">Exam Document ID</label>
                  <input
                    type="text"
                    required
                    value={materialExamId}
                    onChange={(e) => setMaterialExamId(e.target.value)}
                    placeholder="e.g. exam_12345"
                    className="w-full bg-slate-950 border border-slate-700 rounded-xl p-2.5 text-xs text-white focus:outline-none focus:ring-1 focus:ring-indigo-500 font-mono"
                  />
                </div>
              ) : (materialType === 'pdf' || materialType === 'image' || materialType === 'doc') ? (
                <div className="space-y-2.5">
                  {/* Upload Method Toggle */}
                  <div className="flex rounded-xl bg-slate-950 p-1 border border-slate-800 text-xs">
                    <button
                      type="button"
                      onClick={() => setMaterialUploadSource('device')}
                      className={`flex-1 py-1.5 rounded-lg font-bold flex items-center justify-center gap-1.5 transition cursor-pointer ${
                        materialUploadSource === 'device' 
                          ? 'bg-indigo-600 text-white shadow-xs' 
                          : 'text-slate-400 hover:text-white'
                      }`}
                    >
                      <UploadCloud className="w-3.5 h-3.5" />
                      <span>{materialType === 'pdf' ? 'Upload PDF from Phone / PC' : 'Upload from Device'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setMaterialUploadSource('url')}
                      className={`flex-1 py-1.5 rounded-lg font-bold flex items-center justify-center gap-1.5 transition cursor-pointer ${
                        materialUploadSource === 'url' 
                          ? 'bg-indigo-600 text-white shadow-xs' 
                          : 'text-slate-400 hover:text-white'
                      }`}
                    >
                      <ExternalLink className="w-3.5 h-3.5" />
                      <span>Web Link</span>
                    </button>
                  </div>

                  {materialUploadSource === 'device' ? (
                    <div>
                      <input
                        type="file"
                        ref={fileInputRef}
                        onChange={handleFileSelect}
                        accept={
                          materialType === 'pdf'
                            ? 'application/pdf,.pdf'
                            : materialType === 'image'
                            ? 'image/*,.jpg,.jpeg,.png,.webp,.gif'
                            : '.pdf,.doc,.docx,.ppt,.pptx,.txt'
                        }
                        className="hidden"
                      />

                      {!uploadedFileBase64 ? (
                        <div
                          onClick={() => fileInputRef.current?.click()}
                          className="border-2 border-dashed border-slate-700 hover:border-indigo-500/80 bg-slate-950/60 hover:bg-slate-950 rounded-xl p-5 text-center cursor-pointer transition space-y-2 group"
                        >
                          <div className="w-10 h-10 mx-auto rounded-full bg-indigo-950/80 border border-indigo-700/50 flex items-center justify-center text-indigo-400 group-hover:scale-105 transition">
                            {materialType === 'image' ? (
                              <ImageIcon className="w-5 h-5" />
                            ) : (
                              <UploadCloud className="w-5 h-5" />
                            )}
                          </div>
                          <div>
                            <p className="text-xs font-bold text-slate-200">
                              {materialType === 'pdf' 
                                ? 'Tap to choose PDF from Phone Gallery / Files' 
                                : materialType === 'image'
                                ? 'Tap to select Photo from Phone Gallery'
                                : 'Tap to select File from Phone or Computer'}
                            </p>
                            <p className="text-[10px] text-slate-400 mt-0.5">Supports PDF documents and camera gallery (Max 15MB)</p>
                          </div>
                          {isReadingFile && (
                            <p className="text-xs font-bold text-indigo-400 animate-pulse">Reading file...</p>
                          )}
                        </div>
                      ) : (
                        <div className="p-3 bg-slate-950 border border-indigo-700/50 rounded-xl flex items-center justify-between">
                          <div className="flex items-center gap-2.5 overflow-hidden">
                            <div className="p-2 bg-indigo-900/40 text-indigo-400 rounded-lg shrink-0">
                              <FileText className="w-4 h-4" />
                            </div>
                            <div className="overflow-hidden">
                              <p className="text-xs font-bold text-white truncate max-w-[200px]">{uploadedFileName}</p>
                              <span className="text-[10px] text-slate-400 font-mono">{uploadedFileSize}</span>
                            </div>
                          </div>
                          <div className="flex items-center gap-1 shrink-0">
                            <button
                              type="button"
                              onClick={() => fileInputRef.current?.click()}
                              className="px-2 py-1 bg-slate-800 hover:bg-slate-700 text-slate-300 rounded text-[10px] font-bold cursor-pointer"
                            >
                              Change
                            </button>
                            <button
                              type="button"
                              onClick={handleResetFile}
                              className="p-1 text-rose-400 hover:bg-rose-950/60 rounded cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  ) : (
                    <div>
                      <label className="block text-[11px] font-bold text-slate-400 uppercase tracking-wider mb-1">Document URL / Cloud Link</label>
                      <input
                        type="url"
                        required
                        value={materialUrl}
                        onChange={(e) => setMaterialUrl(e.target.value)}
                        placeholder="https://..."
                        className="w-full bg-slate-950 border border-slate-700 rounded-xl p-2.5 text-xs text-white focus:outline-none focus:ring-1 focus:ring-indigo-500"
                      />
                    </div>
                  )}
                </div>
              ) : (
                <div>
                  <label className="block text-[11px] font-bold text-slate-400 uppercase tracking-wider mb-1">Resource Link URL</label>
                  <input
                    type="url"
                    required
                    value={materialUrl}
                    onChange={(e) => setMaterialUrl(e.target.value)}
                    placeholder="https://..."
                    className="w-full bg-slate-950 border border-slate-700 rounded-xl p-2.5 text-xs text-white focus:outline-none focus:ring-1 focus:ring-indigo-500"
                  />
                </div>
              )}

              <div className="flex justify-end gap-2 pt-2 border-t border-slate-800">
                <button
                  type="button"
                  onClick={() => setShowNewMaterialModal(false)}
                  className="px-4 py-2 bg-slate-800 text-slate-300 rounded-xl text-xs font-bold hover:bg-slate-700 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={
                    (materialUploadSource === 'device' && (materialType === 'pdf' || materialType === 'image' || materialType === 'doc') && !uploadedFileBase64) ||
                    isReadingFile
                  }
                  className="px-4 py-2 bg-indigo-600 hover:bg-indigo-700 disabled:opacity-40 text-white rounded-xl text-xs font-bold cursor-pointer"
                >
                  Share to Class
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Note Viewer Modal */}
      {readingNote && (
        <ClassroomNoteViewerModal
          note={readingNote}
          onClose={() => setReadingNote(null)}
        />
      )}

    </div>
  );
};

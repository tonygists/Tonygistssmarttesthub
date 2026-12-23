import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Hand,
  Mic,
  MicOff,
  Shield,
  VideoOff,
  Volume2
} from 'lucide-react';
import type { ClassroomParticipant } from '../../types';

const AVATAR_PALETTE = [
  'bg-emerald-700',
  'bg-indigo-600',
  'bg-sky-700',
  'bg-violet-600',
  'bg-amber-700',
  'bg-rose-700',
  'bg-teal-700',
  'bg-fuchsia-700'
];

export function getAvatarColor(seed: string): string {
  let hash = 0;
  for (let i = 0; i < seed.length; i++) {
    hash = ((hash << 5) - hash + seed.charCodeAt(i)) | 0;
  }
  return AVATAR_PALETTE[Math.abs(hash) % AVATAR_PALETTE.length];
}

export function getInitials(name?: string): string {
  const clean = (name || 'U').trim();
  const parts = clean.split(/\s+/).filter(Boolean);
  if (parts.length >= 2) {
    return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
  }
  return clean.slice(0, 1).toUpperCase() || 'U';
}

export function getRoleLabel(role?: string, isHost?: boolean): string {
  if (isHost || role === 'teacher' || role === 'staff') return 'Teacher';
  if (role === 'admin' || role === 'super_admin') return 'Administrator';
  return 'Student';
}

/**
 * Google Meet-style balanced row distribution:
 * 1 -> [1]
 * 2 -> [2]
 * 3 -> [3] (wide) / [2, 1] (compact)
 * 4 -> [2, 2]
 * 5 -> [3, 2] (matches Google Meet reference screenshot)
 * 6 -> [3, 3]
 * 7 -> [4, 3]
 * 8 -> [4, 4]
 * 9 -> [3, 3, 3]
 * 10 -> [4, 4, 2]
 * 11 -> [4, 4, 3]
 * 12 -> [4, 4, 4]
 * 13+ -> rows of 4 (scrollable)
 */
export function computeGalleryRows<T>(items: T[], compact = false): T[][] {
  const n = items.length;
  if (n === 0) return [];
  if (n === 1) return [items];
  if (n === 2) return compact ? [[items[0]], [items[1]]] : [items];

  const patternMap: Record<number, number[]> = compact
    ? {
        3: [2, 1],
        4: [2, 2],
        5: [2, 2, 1],
        6: [2, 2, 2],
        7: [2, 2, 2, 1],
        8: [2, 2, 2, 2],
        9: [3, 3, 3]
      }
    : {
        3: [3],
        4: [2, 2],
        5: [3, 2],
        6: [3, 3],
        7: [4, 3],
        8: [4, 4],
        9: [3, 3, 3],
        10: [4, 4, 2],
        11: [4, 4, 3],
        12: [4, 4, 4]
      };

  const sizes = patternMap[n];
  if (sizes) {
    const rows: T[][] = [];
    let offset = 0;
    for (const sz of sizes) {
      rows.push(items.slice(offset, offset + sz));
      offset += sz;
    }
    return rows;
  }

  const perRow = compact ? 2 : 4;
  const rows: T[][] = [];
  for (let i = 0; i < n; i += perRow) {
    rows.push(items.slice(i, i + perRow));
  }
  return rows;
}

const SpeakingWave: React.FC = () => (
  <span className="inline-flex items-end gap-[2px] h-3" aria-hidden="true">
    <span className="w-[2.5px] h-1.5 bg-white rounded-full animate-pulse" />
    <span className="w-[2.5px] h-3 bg-white rounded-full animate-pulse [animation-delay:120ms]" />
    <span className="w-[2.5px] h-2 bg-white rounded-full animate-pulse [animation-delay:240ms]" />
  </span>
);

export const RemoteVideoTile: React.FC<{
  stream?: MediaStream | null;
  participant: ClassroomParticipant;
  isHostTile?: boolean;
  isSpeaking?: boolean;
  compact?: boolean;
  onPin?: () => void;
}> = ({ stream, participant, isHostTile, isSpeaking, compact, onPin }) => {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [audioBlocked, setAudioBlocked] = useState(false);

  const hasVideoTrack = Boolean(
    stream &&
      stream.getVideoTracks().some((t) => t.enabled && t.readyState === 'live')
  );
  const showLiveVideo = Boolean(participant.isVideoOn && stream && hasVideoTrack);

  useEffect(() => {
    const el = videoRef.current;
    if (!el) return;
    if (showLiveVideo && stream) {
      if (el.srcObject !== stream) {
        el.srcObject = stream;
      }
      el.play().catch(() => {});
    } else if (el.srcObject) {
      el.srcObject = null;
    }
  }, [stream, showLiveVideo]);

  // Dedicated single audio playback path — never mute remote audio when local user mutes self
  useEffect(() => {
    const el = audioRef.current;
    if (!el) return;
    if (stream && stream.getAudioTracks().length > 0) {
      if (el.srcObject !== stream) {
        el.srcObject = stream;
      }
      el.muted = false;
      const playPromise = el.play();
      if (playPromise !== undefined) {
        playPromise
          .then(() => setAudioBlocked(false))
          .catch(() => setAudioBlocked(true));
      }
    } else {
      el.srcObject = null;
      setAudioBlocked(false);
    }
  }, [stream]);

  const handleEnableAudio = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (audioRef.current) {
      audioRef.current.muted = false;
      audioRef.current
        .play()
        .then(() => setAudioBlocked(false))
        .catch(() => {});
    }
  };

  const roleLabel = getRoleLabel(participant.userRole, isHostTile);
  const avatarBg = getAvatarColor(participant.userEmail || participant.id || participant.userName || 'user');
  const initials = getInitials(participant.userName);

  return (
    <div
      onClick={onPin}
      className={`relative w-full h-full min-h-0 flex items-center justify-center rounded-xl overflow-hidden transition-all duration-200 select-none ${
        showLiveVideo ? 'bg-[#1a1c20]' : 'bg-[#2b2d31]'
      } ${
        isSpeaking
          ? 'ring-2 ring-sky-400 border border-sky-400 shadow-[0_0_20px_rgba(56,189,248,0.28)]'
          : 'border border-white/10 hover:border-white/25'
      } ${onPin ? 'cursor-pointer' : ''}`}
    >
      {/* Remote audio track ONLY plays here (video element is muted to prevent duplicate audio/echo) */}
      <audio ref={audioRef} autoPlay playsInline />

      {showLiveVideo ? (
        <video
          ref={videoRef}
          autoPlay
          playsInline
          muted
          className="w-full h-full object-cover"
        />
      ) : (
        <div className="flex flex-col items-center justify-center p-3 text-center">
          <div
            className={`${avatarBg} ${
              compact ? 'w-14 h-14 text-lg' : 'w-16 h-16 sm:w-20 sm:h-20 lg:w-24 lg:h-24 text-2xl sm:text-3xl'
            } rounded-full flex items-center justify-center text-white font-semibold shadow-lg ring-2 ring-white/10`}
          >
            {initials}
          </div>
          {!compact && participant.isVideoOn && !hasVideoTrack && (
            <span className="mt-2 text-[10px] text-slate-300/80 font-medium">
              Connecting video…
            </span>
          )}
        </div>
      )}

      {/* Hand Raised Top-Left */}
      {participant.isHandRaised && (
        <div className="absolute top-2.5 left-2.5 bg-amber-400 text-slate-950 text-[10px] font-extrabold px-2 py-0.5 rounded-full flex items-center gap-1 shadow-md animate-bounce z-10">
          <Hand className="w-3 h-3" />
          {!compact && <span>Hand Raised</span>}
        </div>
      )}

      {/* Top-Right: Mic / Camera / Autoplay Controls */}
      <div className="absolute top-2.5 right-2.5 flex items-center gap-1.5 z-10">
        {audioBlocked && !participant.isAudioMuted && (
          <button
            type="button"
            onClick={handleEnableAudio}
            className="px-2 py-1 bg-emerald-600 hover:bg-emerald-500 text-white rounded-full text-[10px] font-bold flex items-center gap-1 shadow-md cursor-pointer animate-pulse"
            title="Click to enable audio for this participant"
          >
            <Volume2 className="w-3 h-3" />
            <span>Unmute Audio</span>
          </button>
        )}

        {!participant.isVideoOn && (
          <span
            className="w-6 h-6 rounded-full bg-black/55 backdrop-blur-sm text-slate-200 flex items-center justify-center"
            title="Camera off"
          >
            <VideoOff className="w-3 h-3" />
          </span>
        )}

        <span
          className={`h-6 min-w-6 px-1.5 rounded-full flex items-center justify-center gap-1 text-white shadow-sm backdrop-blur-sm ${
            participant.isAudioMuted
              ? 'bg-black/65'
              : isSpeaking
              ? 'bg-sky-500'
              : 'bg-black/50'
          }`}
          title={participant.isAudioMuted ? 'Microphone muted' : isSpeaking ? 'Speaking' : 'Microphone on'}
        >
          {participant.isAudioMuted ? (
            <MicOff className="w-3 h-3 text-rose-400" />
          ) : isSpeaking ? (
            <SpeakingWave />
          ) : (
            <Mic className="w-3 h-3 text-emerald-400" />
          )}
        </span>
      </div>

      {/* Bottom-Left: Name + Role */}
      <div className="absolute bottom-2 left-2.5 max-w-[85%] bg-black/55 backdrop-blur-sm px-2 py-0.5 rounded-md flex items-center gap-1.5 text-white shadow-sm z-10">
        {isHostTile && <Shield className="w-3 h-3 text-amber-400 shrink-0" />}
        <span className="text-[11px] sm:text-xs font-medium truncate">
          {participant.userName || 'Participant'}
        </span>
        {!compact && (
          <span
            className={`text-[9px] font-bold uppercase tracking-wide px-1.5 py-[1px] rounded shrink-0 ${
              roleLabel === 'Teacher'
                ? 'bg-amber-500/25 text-amber-300'
                : roleLabel === 'Administrator'
                ? 'bg-indigo-500/25 text-indigo-300'
                : 'bg-white/15 text-slate-200'
            }`}
          >
            {roleLabel}
          </span>
        )}
      </div>
    </div>
  );
};

export const LocalVideoTile: React.FC<{
  participant: ClassroomParticipant;
  localVideoRef: React.RefObject<HTMLVideoElement | null>;
  isMuted: boolean;
  isVideoOn: boolean;
  hasLocalVideo: boolean;
  isHostTile?: boolean;
  isSpeaking?: boolean;
  compact?: boolean;
  onPin?: () => void;
}> = ({
  participant,
  localVideoRef,
  isMuted,
  isVideoOn,
  hasLocalVideo,
  isHostTile,
  isSpeaking,
  compact,
  onPin
}) => {
  const showLive = Boolean(isVideoOn && hasLocalVideo);
  const roleLabel = getRoleLabel(participant.userRole, isHostTile);
  const avatarBg = getAvatarColor(participant.userEmail || participant.id || participant.userName || 'self');
  const initials = getInitials(participant.userName);

  return (
    <div
      onClick={onPin}
      className={`relative w-full h-full min-h-0 flex items-center justify-center rounded-xl overflow-hidden transition-all duration-200 select-none ${
        showLive ? 'bg-[#1a1c20]' : 'bg-[#2b2d31]'
      } ${
        isSpeaking
          ? 'ring-2 ring-sky-400 border border-sky-400 shadow-[0_0_20px_rgba(56,189,248,0.28)]'
          : 'border border-white/10 hover:border-white/25'
      } ${onPin ? 'cursor-pointer' : ''}`}
    >
      {showLive ? (
        <video
          ref={localVideoRef}
          autoPlay
          muted
          playsInline
          className="w-full h-full object-cover transform -scale-x-100"
        />
      ) : (
        <div className="flex flex-col items-center justify-center p-3 text-center">
          <div
            className={`${avatarBg} ${
              compact ? 'w-14 h-14 text-lg' : 'w-16 h-16 sm:w-20 sm:h-20 lg:w-24 lg:h-24 text-2xl sm:text-3xl'
            } rounded-full flex items-center justify-center text-white font-semibold shadow-lg ring-2 ring-white/10`}
          >
            {initials}
          </div>
        </div>
      )}

      {participant.isHandRaised && (
        <div className="absolute top-2.5 left-2.5 bg-amber-400 text-slate-950 text-[10px] font-extrabold px-2 py-0.5 rounded-full flex items-center gap-1 shadow-md animate-bounce z-10">
          <Hand className="w-3 h-3" />
          {!compact && <span>Hand Raised</span>}
        </div>
      )}

      <div className="absolute top-2.5 right-2.5 flex items-center gap-1.5 z-10">
        {!showLive && (
          <span
            className="w-6 h-6 rounded-full bg-black/55 backdrop-blur-sm text-slate-200 flex items-center justify-center"
            title="Camera off"
          >
            <VideoOff className="w-3 h-3" />
          </span>
        )}
        <span
          className={`h-6 min-w-6 px-1.5 rounded-full flex items-center justify-center gap-1 text-white shadow-sm backdrop-blur-sm ${
            isMuted ? 'bg-black/65' : isSpeaking ? 'bg-sky-500' : 'bg-black/50'
          }`}
          title={isMuted ? 'You are muted' : isSpeaking ? 'You are speaking' : 'Your mic is on'}
        >
          {isMuted ? (
            <MicOff className="w-3 h-3 text-rose-400" />
          ) : isSpeaking ? (
            <SpeakingWave />
          ) : (
            <Mic className="w-3 h-3 text-emerald-400" />
          )}
        </span>
      </div>

      <div className="absolute bottom-2 left-2.5 max-w-[85%] bg-black/55 backdrop-blur-sm px-2 py-0.5 rounded-md flex items-center gap-1.5 text-white shadow-sm z-10">
        {isHostTile && <Shield className="w-3 h-3 text-amber-400 shrink-0" />}
        <span className="text-[11px] sm:text-xs font-medium truncate">
          {participant.userName || 'You'} <span className="text-slate-300">(You)</span>
        </span>
        {!compact && (
          <span
            className={`text-[9px] font-bold uppercase tracking-wide px-1.5 py-[1px] rounded shrink-0 ${
              roleLabel === 'Teacher'
                ? 'bg-amber-500/25 text-amber-300'
                : roleLabel === 'Administrator'
                ? 'bg-indigo-500/25 text-indigo-300'
                : 'bg-white/15 text-slate-200'
            }`}
          >
            {roleLabel}
          </span>
        )}
      </div>
    </div>
  );
};

interface ClassroomVideoGalleryProps {
  participants: ClassroomParticipant[];
  myParticipantId: string;
  currentUserId?: string;
  hostStaffId?: string;
  hostEmail?: string;
  localVideoRef: React.RefObject<HTMLVideoElement | null>;
  isMuted: boolean;
  isVideoOn: boolean;
  hasLocalVideo: boolean;
  speakingId: string | null;
  getPeerStream: (p: ClassroomParticipant) => MediaStream | undefined;
  mode: 'grid' | 'speaker';
  pinnedParticipantId?: string | null;
  onSelectPin?: (participantId: string | null) => void;
  hasScreenShare?: boolean;
}

export const ClassroomVideoGallery: React.FC<ClassroomVideoGalleryProps> = ({
  participants,
  myParticipantId,
  currentUserId,
  hostStaffId,
  hostEmail,
  localVideoRef,
  isMuted,
  isVideoOn,
  hasLocalVideo,
  speakingId,
  getPeerStream,
  mode,
  pinnedParticipantId,
  onSelectPin,
  hasScreenShare
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [isCompactWidth, setIsCompactWidth] = useState(false);

  useEffect(() => {
    const el = containerRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver((entries) => {
      const width = entries[0]?.contentRect?.width ?? 1024;
      setIsCompactWidth(width < 640);
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const isSelfParticipant = (p: ClassroomParticipant) =>
    p.id === myParticipantId || Boolean(currentUserId && p.userId === currentUserId);

  const isHostParticipant = (p: ClassroomParticipant) =>
    p.userRole === 'teacher' ||
    Boolean(hostStaffId && p.userId === hostStaffId) ||
    Boolean(hostEmail && p.userEmail && p.userEmail.trim().toLowerCase() === hostEmail.trim().toLowerCase());

  const isParticipantSpeaking = (p: ClassroomParticipant) =>
    Boolean(speakingId && (speakingId === p.id || (p.userId && speakingId === p.userId)));

  const renderTile = (p: ClassroomParticipant, compact = false) => {
    const self = isSelfParticipant(p);
    const host = isHostParticipant(p);
    const speaking = isParticipantSpeaking(p);
    const handleTogglePin = onSelectPin
      ? () => onSelectPin(pinnedParticipantId === p.id ? null : p.id)
      : undefined;

    if (self) {
      return (
        <LocalVideoTile
          key={p.id}
          participant={p}
          localVideoRef={localVideoRef}
          isMuted={isMuted}
          isVideoOn={isVideoOn}
          hasLocalVideo={hasLocalVideo}
          isHostTile={host}
          isSpeaking={speaking}
          compact={compact}
          onPin={handleTogglePin}
        />
      );
    }

    return (
      <RemoteVideoTile
        key={p.id}
        stream={getPeerStream(p)}
        participant={p}
        isHostTile={host}
        isSpeaking={speaking}
        compact={compact}
        onPin={handleTogglePin}
      />
    );
  };

  const rows = useMemo(
    () => computeGalleryRows(participants, isCompactWidth),
    [participants, isCompactWidth]
  );

  // When a screen share is active, show all participants in a clean horizontal filmstrip
  if (hasScreenShare) {
    return (
      <div
        ref={containerRef}
        className="w-full flex items-center gap-2 overflow-x-auto pb-1 shrink-0 h-28 sm:h-32"
      >
        {participants.map((p) => (
          <div key={p.id} className="h-full aspect-video shrink-0">
            {renderTile(p, true)}
          </div>
        ))}
      </div>
    );
  }

  // Speaker view: active speaker / pinned / host featured prominently + filmstrip of everyone else
  if (mode === 'speaker' && participants.length > 0) {
    const featured =
      participants.find((p) => pinnedParticipantId && p.id === pinnedParticipantId) ||
      participants.find((p) => isParticipantSpeaking(p) && !isSelfParticipant(p)) ||
      participants.find((p) => isHostParticipant(p)) ||
      participants[0];
    const others = participants.filter((p) => p.id !== featured.id);

    return (
      <div ref={containerRef} className="w-full flex-1 min-h-0 flex flex-col gap-2">
        <div className="flex-1 min-h-0 w-full flex items-center justify-center">
          <div className="w-full h-full max-w-5xl max-h-full flex items-center justify-center">
            <div className="w-full h-full aspect-video max-h-full">{renderTile(featured, false)}</div>
          </div>
        </div>
        {others.length > 0 && (
          <div className="h-24 sm:h-28 flex items-center justify-center gap-2 overflow-x-auto shrink-0 pb-0.5">
            {others.map((p) => (
              <div key={p.id} className="h-full aspect-video shrink-0">
                {renderTile(p, true)}
              </div>
            ))}
          </div>
        )}
      </div>
    );
  }

  // Google Meet-style balanced multi-participant gallery (default!)
  const maxRowSize = rows.reduce((m, r) => Math.max(m, r.length), 1);
  const needsScroll = rows.length >= 4 || (isCompactWidth && participants.length >= 5);

  return (
    <div
      ref={containerRef}
      className={`w-full flex-1 min-h-0 flex flex-col ${
        needsScroll ? 'overflow-y-auto justify-start' : 'justify-center overflow-hidden'
      } gap-2 sm:gap-2.5 p-0.5 sm:p-1`}
    >
      {rows.map((row, rowIdx) => (
        <div
          key={`row-${rowIdx}`}
          className={`w-full flex items-stretch justify-center gap-2 sm:gap-2.5 ${
            needsScroll ? 'shrink-0' : 'flex-1 min-h-0'
          }`}
        >
          {row.map((p) => {
            // Compute Google Meet-style balanced tile width so orphan bottom rows stay centered and match top row proportions
            const widthPercent =
              participants.length === 1
                ? 'w-full max-w-5xl'
                : maxRowSize === 1
                ? 'w-full max-w-3xl'
                : maxRowSize === 2
                ? 'w-[calc(50%-0.32rem)]'
                : maxRowSize === 3
                ? 'w-[calc(33.333%-0.44rem)]'
                : 'w-[calc(25%-0.48rem)]';

            const compactTile = isCompactWidth || maxRowSize >= 4;

            return (
              <div
                key={p.id}
                className={`${widthPercent} ${
                  needsScroll ? 'aspect-video min-h-[140px] sm:min-h-[170px]' : 'h-full min-h-[130px] sm:min-h-0'
                } max-w-full flex items-center justify-center`}
              >
                {renderTile(p, compactTile)}
              </div>
            );
          })}
        </div>
      ))}
    </div>
  );
};

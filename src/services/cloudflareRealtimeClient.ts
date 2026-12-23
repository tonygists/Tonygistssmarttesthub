/**
 * Browser client for Cloudflare Realtime SFU (proxied through Tonygists backend API).
 *
 * Security & media invariants:
 * - Zero Cloudflare secrets in browser code; all SFU calls route through /api/classrooms/:id/realtime/*
 * - Zero third-party TURN servers and zero hardcoded Google STUN servers (iceServers: [])
 *   Cloudflare Anycast ICE candidates are delivered directly in the SFU SDP answer.
 * - Serializes all SDP/track mutations targeting the same SFU session.
 * - Never fabricates fake streams or fake connected states.
 */

import { getAuthHeaders } from './firestore-adapter';
import type { ClassroomParticipantRecord, PublishedTrackDescriptor } from '../utils/classroomHelpers';

export interface RealtimeStatusResponse {
  success: boolean;
  provider: string;
  configured: boolean;
  diagnosticMessage: string;
}

export type RealtimeConnectionStatus =
  | 'idle'
  | 'checking'
  | 'not_configured'
  | 'connecting'
  | 'connected'
  | 'reconnecting'
  | 'disconnected'
  | 'error';

export interface RemoteTrackEvent {
  participantId: string;
  trackName: string;
  source: 'camera' | 'microphone' | 'screen';
  kind: 'audio' | 'video';
  track: MediaStreamTrack;
  mid: string;
}

export async function fetchRealtimeStatus(classroomId: string): Promise<RealtimeStatusResponse> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 6000);
  try {
    const res = await fetch(`/api/classrooms/${encodeURIComponent(classroomId)}/realtime/status`, {
      cache: 'no-store',
      signal: controller.signal
    });
    const data = await res.json().catch(() => ({}));
    return {
      success: Boolean(res.ok && data?.success),
      provider: String(data?.provider || 'cloudflare-realtime-sfu'),
      configured: Boolean(data?.configured),
      diagnosticMessage: String(data?.diagnosticMessage || 'Unable to verify Cloudflare Realtime status.')
    };
  } catch (err: any) {
    return {
      success: false,
      provider: 'cloudflare-realtime-sfu',
      configured: false,
      diagnosticMessage:
        err?.name === 'AbortError'
          ? 'Realtime status check timed out.'
          : err?.message || 'Unable to reach realtime status endpoint.'
    };
  } finally {
    clearTimeout(timer);
  }
}

interface SubscribedEntry {
  key: string; // `${remoteSessionId}:${trackName}`
  participantId: string;
  remoteSessionId: string;
  trackName: string;
  kind: 'audio' | 'video';
  source: 'camera' | 'microphone' | 'screen';
  mid?: string;
}

interface PublishedEntry {
  mid: string;
  trackName: string;
  kind: 'audio' | 'video';
  source: 'camera' | 'microphone' | 'screen';
  sender: RTCRtpSender;
}

export class CloudflareRealtimeSessionClient {
  public readonly classroomId: string;
  public readonly participantId: string;

  private pc: RTCPeerConnection | null = null;
  private sessionId: string | null = null;
  private queue: Promise<any> = Promise.resolve();
  private closed = false;
  private reconnectAttempts = 0;
  private readonly maxReconnectAttempts = 5;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private disconnectGraceTimer: ReturnType<typeof setTimeout> | null = null;

  private publishedBySource = new Map<'camera' | 'microphone' | 'screen', PublishedEntry>();
  private subscribedByKey = new Map<string, SubscribedEntry>();
  private pendingMidMeta = new Map<string, SubscribedEntry>();
  private lastLocalStream: MediaStream | null = null;
  private lastScreenTrack: MediaStreamTrack | null = null;
  private lastRemoteParticipants: ClassroomParticipantRecord[] = [];

  private onStatus: (status: RealtimeConnectionStatus, message?: string) => void;
  private onRemoteTrack: (evt: RemoteTrackEvent) => void;
  private onRemoteTrackEnded: (participantId: string, source: 'camera' | 'microphone' | 'screen', trackName: string) => void;
  private onPublishedChanged: (sessionId: string | null, tracks: PublishedTrackDescriptor[]) => void;

  constructor(options: {
    classroomId: string;
    participantId: string;
    onStatus: (status: RealtimeConnectionStatus, message?: string) => void;
    onRemoteTrack: (evt: RemoteTrackEvent) => void;
    onRemoteTrackEnded: (participantId: string, source: 'camera' | 'microphone' | 'screen', trackName: string) => void;
    onPublishedChanged: (sessionId: string | null, tracks: PublishedTrackDescriptor[]) => void;
  }) {
    this.classroomId = options.classroomId;
    this.participantId = options.participantId;
    this.onStatus = options.onStatus;
    this.onRemoteTrack = options.onRemoteTrack;
    this.onRemoteTrackEnded = options.onRemoteTrackEnded;
    this.onPublishedChanged = options.onPublishedChanged;
  }

  public getSessionId(): string | null {
    return this.sessionId;
  }

  public getPublishedDescriptors(): PublishedTrackDescriptor[] {
    const now = new Date().toISOString();
    return Array.from(this.publishedBySource.values()).map((entry) => ({
      mid: entry.mid,
      trackName: entry.trackName,
      kind: entry.kind,
      source: entry.source,
      enabled: entry.sender.track ? entry.sender.track.enabled : false,
      publishedAt: now
    }));
  }

  private enqueue<T>(fn: () => Promise<T>): Promise<T> {
    const run = this.queue.then(() => {
      if (this.closed) {
        return Promise.reject(new Error('Realtime session closed.'));
      }
      return fn();
    });
    this.queue = run.catch(() => undefined);
    return run;
  }

  private async apiRequest<T = any>(path: string, method: 'POST' | 'PUT' | 'GET', body?: unknown): Promise<T> {
    const authHeaders = await getAuthHeaders(true).catch(() => ({ 'Content-Type': 'application/json' }));
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 14_000);
    try {
      const res = await fetch(`/api/classrooms/${encodeURIComponent(this.classroomId)}/realtime${path}`, {
        method,
        headers: authHeaders,
        body: body !== undefined ? JSON.stringify(body) : undefined,
        signal: controller.signal
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        const err: any = new Error(data?.error || `Realtime API error (${res.status})`);
        err.code = data?.code;
        err.status = res.status;
        throw err;
      }
      return data as T;
    } finally {
      clearTimeout(timer);
    }
  }

  private createPeerConnection(): RTCPeerConnection {
    // Cloudflare Realtime SFU provides Anycast ICE directly in SDP — no Google STUN or third-party TURN needed.
    const pc = new RTCPeerConnection({
      iceServers: [],
      bundlePolicy: 'max-bundle'
    });

    pc.ontrack = (event) => {
      const mid = event.transceiver?.mid || '';
      const meta = this.pendingMidMeta.get(mid);
      if (!meta) return;

      const emit = () => {
        this.onRemoteTrack({
          participantId: meta.participantId,
          trackName: meta.trackName,
          source: meta.source,
          kind: meta.kind,
          track: event.track,
          mid
        });
      };

      emit();
      event.track.onunmute = emit;
      event.track.onended = () => {
        this.onRemoteTrackEnded(meta.participantId, meta.source, meta.trackName);
      };
    };

    pc.onconnectionstatechange = () => {
      if (this.closed) return;
      const state = pc.connectionState;
      if (state === 'connected') {
        if (this.disconnectGraceTimer) {
          clearTimeout(this.disconnectGraceTimer);
          this.disconnectGraceTimer = null;
        }
        this.reconnectAttempts = 0;
        this.onStatus('connected', 'Connected (Cloudflare Realtime)');
      } else if (state === 'disconnected') {
        if (!this.disconnectGraceTimer) {
          this.disconnectGraceTimer = setTimeout(() => {
            if (!this.closed && this.pc?.connectionState === 'disconnected') {
              this.onStatus('reconnecting', 'Reconnecting to Cloudflare Realtime...');
              void this.attemptReconnect();
            }
          }, 4000);
        }
      } else if (state === 'failed') {
        this.onStatus('reconnecting', 'Connection lost. Reconnecting...');
        void this.attemptReconnect();
      }
    };

    return pc;
  }

  public async connect(): Promise<boolean> {
    if (this.closed) return false;
    this.onStatus('checking', 'Checking Cloudflare Realtime configuration...');

    const status = await fetchRealtimeStatus(this.classroomId);
    if (!status.configured) {
      this.onStatus('not_configured', status.diagnosticMessage);
      return false;
    }

    return this.enqueue(async () => {
      this.onStatus('connecting', 'Connecting to Cloudflare Realtime...');
      try {
        const res = await this.apiRequest<{ sessionId: string }>('/session', 'POST', {
          participantId: this.participantId
        });
        if (!res.sessionId) throw new Error('Server did not return a Cloudflare Realtime sessionId.');

        this.sessionId = res.sessionId;
        if (this.pc) {
          try {
            this.pc.close();
          } catch {}
        }
        this.publishedBySource.clear();
        this.subscribedByKey.clear();
        this.pendingMidMeta.clear();
        this.pc = this.createPeerConnection();
        this.onPublishedChanged(this.sessionId, []);
        this.onStatus('connected', 'Connected (Cloudflare Realtime)');
        return true;
      } catch (err: any) {
        if (err?.code === 'REALTIME_NOT_CONFIGURED' || err?.status === 503) {
          this.onStatus('not_configured', err.message);
        } else {
          this.onStatus('error', err?.message || 'Unable to connect to Cloudflare Realtime.');
        }
        return false;
      }
    });
  }

  private async attemptReconnect() {
    if (this.closed) return;
    if (this.reconnectAttempts >= this.maxReconnectAttempts) {
      this.onStatus('error', 'Unable to reconnect to Cloudflare Realtime. Please refresh or check your network.');
      return;
    }
    if (this.reconnectTimer) return;

    const delayMs = Math.min(10_000, 1200 * Math.pow(2, this.reconnectAttempts));
    this.reconnectAttempts++;
    this.reconnectTimer = setTimeout(async () => {
      this.reconnectTimer = null;
      if (this.closed) return;
      const ok = await this.connect();
      if (ok) {
        if (this.lastLocalStream) {
          await this.publishLocalStream(this.lastLocalStream).catch(() => {});
        }
        if (this.lastScreenTrack && this.lastScreenTrack.readyState === 'live') {
          await this.publishScreenTrack(this.lastScreenTrack).catch(() => {});
        }
        if (this.lastRemoteParticipants.length > 0) {
          await this.syncRemoteSubscriptions(this.lastRemoteParticipants).catch(() => {});
        }
      } else {
        void this.attemptReconnect();
      }
    }, delayMs);
  }

  public async publishLocalStream(stream: MediaStream): Promise<void> {
    this.lastLocalStream = stream;
    if (!this.sessionId || !this.pc || this.closed) return;

    return this.enqueue(async () => {
      if (!this.sessionId || !this.pc) return;

      const audioTrack = stream.getAudioTracks()[0] || null;
      const videoTrack = stream.getVideoTracks()[0] || null;

      // Replace existing tracks smoothly where already published
      const pendingNew: Array<{
        source: 'camera' | 'microphone';
        kind: 'audio' | 'video';
        track: MediaStreamTrack;
        trackName: string;
        transceiver: RTCRtpTransceiver;
      }> = [];

      if (audioTrack && audioTrack.readyState === 'live') {
        const existing = this.publishedBySource.get('microphone');
        if (existing) {
          await existing.sender.replaceTrack(audioTrack);
        } else {
          const transceiver = this.pc.addTransceiver(audioTrack, { direction: 'sendonly' });
          pendingNew.push({
            source: 'microphone',
            kind: 'audio',
            track: audioTrack,
            trackName: `${this.participantId}-mic`,
            transceiver
          });
        }
      }

      if (videoTrack && videoTrack.readyState === 'live') {
        const existing = this.publishedBySource.get('camera');
        if (existing) {
          await existing.sender.replaceTrack(videoTrack);
        } else {
          const transceiver = this.pc.addTransceiver(videoTrack, { direction: 'sendonly' });
          pendingNew.push({
            source: 'camera',
            kind: 'video',
            track: videoTrack,
            trackName: `${this.participantId}-cam`,
            transceiver
          });
        }
      }

      if (pendingNew.length === 0) {
        this.onPublishedChanged(this.sessionId, this.getPublishedDescriptors());
        return;
      }

      const offer = await this.pc.createOffer();
      await this.pc.setLocalDescription(offer);

      const tracksPayload = pendingNew
        .map((item) => ({
          mid: item.transceiver.mid || '',
          trackName: item.trackName,
          kind: item.kind,
          source: item.source,
          enabled: item.track.enabled
        }))
        .filter((t) => Boolean(t.mid));

      if (tracksPayload.length === 0) return;

      const res = await this.apiRequest<{
        sessionDescription?: { type: 'answer'; sdp: string };
      }>('/publish', 'POST', {
        sessionId: this.sessionId,
        participantId: this.participantId,
        sessionDescription: { type: offer.type, sdp: offer.sdp },
        tracks: tracksPayload
      });

      if (res.sessionDescription?.sdp) {
        await this.pc.setRemoteDescription(new RTCSessionDescription(res.sessionDescription));
      }

      for (const item of pendingNew) {
        if (item.transceiver.mid) {
          this.publishedBySource.set(item.source, {
            mid: item.transceiver.mid,
            trackName: item.trackName,
            kind: item.kind,
            source: item.source,
            sender: item.transceiver.sender
          });
        }
      }

      this.onPublishedChanged(this.sessionId, this.getPublishedDescriptors());
    });
  }

  public async publishScreenTrack(screenTrack: MediaStreamTrack): Promise<void> {
    this.lastScreenTrack = screenTrack;
    if (!this.sessionId || !this.pc || this.closed) return;

    return this.enqueue(async () => {
      if (!this.sessionId || !this.pc) return;
      const existing = this.publishedBySource.get('screen');
      if (existing) {
        await existing.sender.replaceTrack(screenTrack);
        this.onPublishedChanged(this.sessionId, this.getPublishedDescriptors());
        return;
      }

      const transceiver = this.pc.addTransceiver(screenTrack, { direction: 'sendonly' });
      const offer = await this.pc.createOffer();
      await this.pc.setLocalDescription(offer);
      const mid = transceiver.mid || '';
      if (!mid) return;

      const trackName = `${this.participantId}-screen`;
      const res = await this.apiRequest<{
        sessionDescription?: { type: 'answer'; sdp: string };
      }>('/publish', 'POST', {
        sessionId: this.sessionId,
        participantId: this.participantId,
        sessionDescription: { type: offer.type, sdp: offer.sdp },
        tracks: [
          {
            mid,
            trackName,
            kind: 'video',
            source: 'screen',
            enabled: true
          }
        ]
      });

      if (res.sessionDescription?.sdp) {
        await this.pc.setRemoteDescription(new RTCSessionDescription(res.sessionDescription));
      }

      this.publishedBySource.set('screen', {
        mid,
        trackName,
        kind: 'video',
        source: 'screen',
        sender: transceiver.sender
      });
      this.onPublishedChanged(this.sessionId, this.getPublishedDescriptors());
    });
  }

  public async unpublishSource(source: 'camera' | 'microphone' | 'screen'): Promise<void> {
    if (source === 'screen') this.lastScreenTrack = null;
    if (!this.sessionId || !this.pc || this.closed) return;

    return this.enqueue(async () => {
      const entry = this.publishedBySource.get(source);
      if (!entry || !this.sessionId) return;
      this.publishedBySource.delete(source);
      try {
        await this.apiRequest('/tracks/close', 'PUT', {
          sessionId: this.sessionId,
          participantId: this.participantId,
          tracks: [{ mid: entry.mid }],
          trackNames: [entry.trackName]
        });
      } catch {
        // Non-fatal during teardown
      }
      this.onPublishedChanged(this.sessionId, this.getPublishedDescriptors());
    });
  }

  public async replaceLocalTrack(source: 'camera' | 'microphone', newTrack: MediaStreamTrack): Promise<void> {
    if (!this.pc || this.closed) return;
    const entry = this.publishedBySource.get(source);
    if (entry) {
      await entry.sender.replaceTrack(newTrack);
      this.onPublishedChanged(this.sessionId, this.getPublishedDescriptors());
    } else if (this.lastLocalStream) {
      await this.publishLocalStream(this.lastLocalStream);
    }
  }

  public async syncRemoteSubscriptions(participants: ClassroomParticipantRecord[]): Promise<void> {
    this.lastRemoteParticipants = participants;
    if (!this.sessionId || !this.pc || this.closed) return;

    return this.enqueue(async () => {
      if (!this.sessionId || !this.pc) return;

      const desiredKeys = new Set<string>();
      const toSubscribe: SubscribedEntry[] = [];

      for (const p of participants) {
        if (!p || p.id === this.participantId) continue;
        if (!p.sfuSessionId || !Array.isArray(p.publishedTracks)) continue;

        for (const t of p.publishedTracks) {
          if (!t?.trackName) continue;
          const key = `${p.sfuSessionId}:${t.trackName}`;
          desiredKeys.add(key);
          if (!this.subscribedByKey.has(key)) {
            toSubscribe.push({
              key,
              participantId: p.id,
              remoteSessionId: p.sfuSessionId,
              trackName: t.trackName,
              kind: t.kind === 'audio' ? 'audio' : 'video',
              source: t.source === 'screen' ? 'screen' : t.kind === 'audio' ? 'microphone' : 'camera'
            });
          }
        }
      }

      // Close stale remote tracks no longer advertised
      const toClose: SubscribedEntry[] = [];
      for (const [key, entry] of this.subscribedByKey.entries()) {
        if (!desiredKeys.has(key)) {
          toClose.push(entry);
          this.subscribedByKey.delete(key);
          if (entry.mid) this.pendingMidMeta.delete(entry.mid);
          this.onRemoteTrackEnded(entry.participantId, entry.source, entry.trackName);
        }
      }

      if (toClose.length > 0) {
        const mids = toClose.filter((t) => t.mid).map((t) => ({ mid: t.mid! }));
        if (mids.length > 0) {
          await this.apiRequest('/tracks/close', 'PUT', {
            sessionId: this.sessionId,
            tracks: mids
          }).catch(() => {});
        }
      }

      if (toSubscribe.length === 0) return;

      const res = await this.apiRequest<{
        sessionDescription?: { type: 'offer' | 'answer'; sdp: string };
        tracks?: Array<{ mid?: string; trackName?: string; sessionId?: string; errorCode?: string }>;
        requiresImmediateRenegotiation?: boolean;
      }>('/subscribe', 'POST', {
        sessionId: this.sessionId,
        tracks: toSubscribe.map((s) => ({
          sessionId: s.remoteSessionId,
          trackName: s.trackName
        }))
      });

      const returnedTracks = Array.isArray(res.tracks) ? res.tracks : [];
      for (const rt of returnedTracks) {
        if (rt.errorCode || !rt.mid || !rt.trackName) continue;
        const match = toSubscribe.find(
          (s) => s.trackName === rt.trackName && (!rt.sessionId || s.remoteSessionId === rt.sessionId)
        );
        if (match) {
          match.mid = rt.mid;
          this.subscribedByKey.set(match.key, match);
          this.pendingMidMeta.set(rt.mid, match);
        }
      }

      if (res.sessionDescription?.sdp) {
        await this.pc.setRemoteDescription(new RTCSessionDescription(res.sessionDescription));
        if (res.sessionDescription.type === 'offer') {
          const answer = await this.pc.createAnswer();
          await this.pc.setLocalDescription(answer);
          if (res.requiresImmediateRenegotiation) {
            await this.apiRequest('/renegotiate', 'PUT', {
              sessionId: this.sessionId,
              sessionDescription: { type: 'answer', sdp: answer.sdp }
            });
          }
        }
      }
    });
  }

  public close() {
    this.closed = true;
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.disconnectGraceTimer) {
      clearTimeout(this.disconnectGraceTimer);
      this.disconnectGraceTimer = null;
    }
    if (this.pc) {
      try {
        this.pc.close();
      } catch {}
      this.pc = null;
    }
    this.publishedBySource.clear();
    this.subscribedByKey.clear();
    this.pendingMidMeta.clear();
    this.sessionId = null;
  }
}

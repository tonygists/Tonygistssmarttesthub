import React, { useState, useEffect, useCallback } from 'react';
import {
  Film,
  Search,
  Play,
  Download,
  Trash2,
  RefreshCw,
  Calendar,
  Clock,
  HardDrive,
  AlertCircle,
  CheckCircle2,
  Loader2,
  X,
  ArrowUpDown,
  RotateCcw
} from 'lucide-react';
import { ClassroomRecording } from '../../types';
import { getAuthHeaders } from '../../services/firestore-adapter';

interface RecordingLibraryProps {
  hostEmail?: string;
}

function formatDuration(totalSeconds: number): string {
  const s = Math.max(0, Math.floor(totalSeconds || 0));
  const hrs = Math.floor(s / 3600);
  const mins = Math.floor((s % 3600) / 60);
  const secs = s % 60;
  return [hrs, mins, secs].map((n) => String(n).padStart(2, '0')).join(':');
}

function formatBytes(bytes: number): string {
  if (!bytes || bytes <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB'];
  let val = bytes;
  let idx = 0;
  while (val >= 1024 && idx < units.length - 1) {
    val /= 1024;
    idx++;
  }
  return `${val.toFixed(val >= 10 || idx === 0 ? 0 : 1)} ${units[idx]}`;
}

export const RecordingLibrary: React.FC<RecordingLibraryProps> = () => {
  const [recordings, setRecordings] = useState<ClassroomRecording[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');
  const [dateFilter, setDateFilter] = useState('');
  const [sortOrder, setSortOrder] = useState<'newest' | 'oldest'>('newest');
  const [notice, setNotice] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const [busyId, setBusyId] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<ClassroomRecording | null>(null);
  const [activePlayer, setActivePlayer] = useState<{
    recording: ClassroomRecording;
    playbackUrl: string;
    downloadUrl: string;
    fileName: string;
    isMp4Ready: boolean;
  } | null>(null);

  const loadRecordings = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const headers = await getAuthHeaders(true);
      const params = new URLSearchParams();
      if (search.trim()) params.set('search', search.trim());
      if (dateFilter) params.set('date', dateFilter);
      params.set('sort', sortOrder);

      const res = await fetch(`/api/recordings?${params.toString()}`, { headers });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.success) {
        throw new Error(data?.error || 'Failed to load recordings library.');
      }
      setRecordings(Array.isArray(data.recordings) ? data.recordings : []);
    } catch (err: any) {
      setError(err?.message || 'Unable to load recordings.');
    } finally {
      setLoading(false);
    }
  }, [search, dateFilter, sortOrder]);

  useEffect(() => {
    loadRecordings();
  }, [loadRecordings]);

  const showNotice = (type: 'success' | 'error', text: string) => {
    setNotice({ type, text });
    setTimeout(() => setNotice(null), 5000);
  };

  const handleOpenPlayer = async (rec: ClassroomRecording) => {
    setBusyId(rec.id);
    try {
      const headers = await getAuthHeaders(true);
      const res = await fetch(`/api/recordings/${encodeURIComponent(rec.id)}/access`, { headers });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.success || !data?.playbackUrl) {
        throw new Error(data?.error || 'Unable to generate secure playback link.');
      }
      setActivePlayer({
        recording: rec,
        playbackUrl: data.playbackUrl,
        downloadUrl: data.downloadUrl || data.playbackUrl,
        fileName: data.fileName || `${rec.title}.mp4`,
        isMp4Ready: Boolean(data.isMp4Ready)
      });
    } catch (err: any) {
      showNotice('error', err?.message || 'Playback unavailable.');
    } finally {
      setBusyId(null);
    }
  };

  const handleDownload = async (rec: ClassroomRecording) => {
    setBusyId(rec.id);
    try {
      const headers = await getAuthHeaders(true);
      const res = await fetch(`/api/recordings/${encodeURIComponent(rec.id)}/access`, { headers });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.success || !data?.downloadUrl) {
        throw new Error(data?.error || 'Download link unavailable.');
      }
      const a = document.createElement('a');
      a.href = data.downloadUrl;
      a.download = data.fileName || `${rec.title.replace(/[^a-zA-Z0-9_-]+/g, '_')}.mp4`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      showNotice('success', `Started download for "${rec.title}".`);
    } catch (err: any) {
      showNotice('error', err?.message || 'Download failed.');
    } finally {
      setBusyId(null);
    }
  };

  const handleRetryProcessing = async (rec: ClassroomRecording) => {
    setBusyId(rec.id);
    try {
      const headers = await getAuthHeaders(true);
      const res = await fetch(`/api/recordings/${encodeURIComponent(rec.id)}/retry`, {
        method: 'POST',
        headers
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.success) {
        throw new Error(data?.error || 'Retry failed.');
      }
      showNotice('success', `MP4 conversion completed for "${rec.title}".`);
      await loadRecordings();
    } catch (err: any) {
      showNotice('error', err?.message || 'Could not retry MP4 processing.');
    } finally {
      setBusyId(null);
    }
  };

  const handleDeleteConfirmed = async () => {
    if (!confirmDelete) return;
    const rec = confirmDelete;
    setConfirmDelete(null);
    setBusyId(rec.id);
    try {
      const headers = await getAuthHeaders(true);
      const res = await fetch(`/api/recordings/${encodeURIComponent(rec.id)}`, {
        method: 'DELETE',
        headers
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.success) {
        throw new Error(data?.error || 'Failed to delete recording.');
      }
      setRecordings((prev) => prev.filter((item) => item.id !== rec.id));
      const cleanupMsg =
        data?.queuedForRetryCount > 0
          ? 'Removed from library; Cloudflare R2 deletion queued for retry.'
          : 'Recording and Cloudflare R2 media file deleted.';
      showNotice('success', cleanupMsg);
    } catch (err: any) {
      showNotice('error', err?.message || 'Deletion failed.');
    } finally {
      setBusyId(null);
    }
  };

  const readyCount = recordings.filter((r) => r.processingStatus === 'ready' && r.downloadReady).length;
  const totalBytes = recordings.reduce((acc, r) => acc + (Number(r.fileSizeBytes) || 0), 0);
  const failedCount = recordings.filter((r) => r.processingStatus === 'failed').length;

  const renderStatusBadge = (rec: ClassroomRecording) => {
    if (rec.processingStatus === 'ready' && rec.downloadReady) {
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200">
          <CheckCircle2 className="w-3 h-3" />
          MP4 Ready
        </span>
      );
    }
    if (rec.processingStatus === 'processing') {
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-indigo-50 text-indigo-700 border border-indigo-200">
          <Loader2 className="w-3 h-3 animate-spin" />
          Converting MP4
        </span>
      );
    }
    if (rec.processingStatus === 'failed') {
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-rose-50 text-rose-700 border border-rose-200">
          <AlertCircle className="w-3 h-3" />
          Processing Failed
        </span>
      );
    }
    if (rec.uploadStatus === 'recording') {
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-red-50 text-red-700 border border-red-200">
          <span className="w-1.5 h-1.5 rounded-full bg-red-500 animate-pulse" />
          Recording Live
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-50 text-amber-700 border border-amber-200">
        <Clock className="w-3 h-3" />
        Pending MP4
      </span>
    );
  };

  return (
    <div className="space-y-4">
      {/* Compact Stats Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <div className="bg-white p-3.5 rounded-xl border border-slate-200">
          <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider font-mono">Total Recordings</span>
          <p className="text-xl font-black text-slate-900 mt-0.5">{recordings.length}</p>
        </div>
        <div className="bg-white p-3.5 rounded-xl border border-slate-200">
          <span className="text-[10px] font-bold text-emerald-600 uppercase tracking-wider font-mono">MP4 Ready</span>
          <p className="text-xl font-black text-emerald-600 mt-0.5">{readyCount}</p>
        </div>
        <div className="bg-white p-3.5 rounded-xl border border-slate-200">
          <span className="text-[10px] font-bold text-indigo-600 uppercase tracking-wider font-mono">R2 Storage Used</span>
          <p className="text-xl font-black text-indigo-600 mt-0.5">{formatBytes(totalBytes)}</p>
        </div>
        <div className="bg-white p-3.5 rounded-xl border border-slate-200">
          <span className="text-[10px] font-bold text-rose-500 uppercase tracking-wider font-mono">Needs Retry</span>
          <p className="text-xl font-black text-rose-600 mt-0.5">{failedCount}</p>
        </div>
      </div>

      {notice && (
        <div
          className={`px-4 py-2.5 rounded-xl text-xs font-semibold flex items-center justify-between border ${
            notice.type === 'success'
              ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
              : 'bg-rose-50 text-rose-800 border-rose-200'
          }`}
        >
          <span>{notice.text}</span>
          <button type="button" onClick={() => setNotice(null)} className="cursor-pointer opacity-70 hover:opacity-100">
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Search, Date Filter & Sort Controls */}
      <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 bg-white p-3.5 rounded-xl border border-slate-200">
        <div className="relative flex-1 max-w-md">
          <Search className="absolute left-3 top-2.5 h-3.5 w-3.5 text-slate-400" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by recording title, classroom, or code..."
            className="w-full pl-9 pr-3 py-2 border border-slate-200 rounded-lg text-xs focus:ring-1 focus:ring-slate-900 focus:outline-none"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1.5 border border-slate-200 rounded-lg px-2.5 py-1.5 bg-white">
            <Calendar className="w-3.5 h-3.5 text-slate-400" />
            <input
              type="date"
              value={dateFilter}
              onChange={(e) => setDateFilter(e.target.value)}
              className="text-xs text-slate-700 focus:outline-none bg-transparent"
            />
            {dateFilter && (
              <button
                type="button"
                onClick={() => setDateFilter('')}
                className="text-slate-400 hover:text-slate-700 cursor-pointer"
                title="Clear date filter"
              >
                <X className="w-3 h-3" />
              </button>
            )}
          </div>

          <button
            type="button"
            onClick={() => setSortOrder((prev) => (prev === 'newest' ? 'oldest' : 'newest'))}
            className="px-3 py-2 border border-slate-200 rounded-lg text-xs font-semibold text-slate-700 hover:bg-slate-50 flex items-center gap-1.5 cursor-pointer"
          >
            <ArrowUpDown className="w-3.5 h-3.5" />
            {sortOrder === 'newest' ? 'Newest First' : 'Oldest First'}
          </button>

          <button
            type="button"
            onClick={loadRecordings}
            disabled={loading}
            className="p-2 border border-slate-200 rounded-lg text-slate-600 hover:bg-slate-50 cursor-pointer disabled:opacity-50"
            title="Refresh recordings"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </div>

      {/* Recordings List */}
      {loading ? (
        <div className="py-16 bg-white rounded-2xl border border-slate-200 flex flex-col items-center justify-center gap-2 text-slate-500">
          <Loader2 className="w-6 h-6 animate-spin text-indigo-600" />
          <span className="text-xs font-medium">Loading classroom recordings...</span>
        </div>
      ) : error ? (
        <div className="py-12 bg-white rounded-2xl border border-rose-200 flex flex-col items-center justify-center gap-2 text-rose-700 px-4 text-center">
          <AlertCircle className="w-6 h-6" />
          <p className="text-sm font-bold">{error}</p>
          <button
            type="button"
            onClick={loadRecordings}
            className="mt-2 px-4 py-1.5 bg-slate-900 text-white rounded-lg text-xs font-semibold cursor-pointer"
          >
            Try Again
          </button>
        </div>
      ) : recordings.length === 0 ? (
        <div className="text-center py-20 bg-white rounded-2xl border border-dashed border-slate-300 px-6 space-y-2">
          <Film className="w-10 h-10 mx-auto text-slate-300" />
          <h3 className="text-sm font-extrabold text-slate-700">No Classroom Recordings Yet</h3>
          <p className="text-xs text-slate-400 max-w-sm mx-auto">
            Start a recording inside any live virtual classroom. Completed sessions are converted to MP4, stored in Cloudflare R2, and listed here for playback and download.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {recordings.map((rec) => {
            const started = rec.startedAt ? new Date(rec.startedAt) : null;
            const ended = rec.endedAt ? new Date(rec.endedAt) : null;
            const isBusy = busyId === rec.id;
            const canPlay = Boolean(rec.r2ObjectKey || rec.rawR2ObjectKey);
            const canRetry = rec.processingStatus === 'failed' && Boolean(rec.rawR2ObjectKey);

            return (
              <div
                key={rec.id}
                className="bg-white rounded-2xl border border-slate-200 p-4 shadow-xs hover:shadow-sm transition flex flex-col justify-between gap-3"
              >
                <div className="space-y-2">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <h4 className="text-sm font-extrabold text-slate-900 truncate">{rec.title}</h4>
                      <p className="text-[11px] text-slate-500 truncate">
                        {rec.classroomTitle}
                        {rec.classroomCode ? ` • ${rec.classroomCode}` : ''}
                      </p>
                    </div>
                    {renderStatusBadge(rec)}
                  </div>

                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-slate-600">
                    <span className="inline-flex items-center gap-1">
                      <Calendar className="w-3 h-3 text-slate-400" />
                      {started ? started.toLocaleDateString() : '—'}
                    </span>
                    <span className="inline-flex items-center gap-1">
                      <Clock className="w-3 h-3 text-slate-400" />
                      {started ? started.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : '—'}
                      {ended ? ` – ${ended.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}` : ''}
                    </span>
                    <span className="font-mono font-semibold text-slate-800">
                      {formatDuration(rec.durationSeconds)}
                    </span>
                    <span className="inline-flex items-center gap-1">
                      <HardDrive className="w-3 h-3 text-slate-400" />
                      {formatBytes(rec.fileSizeBytes)}
                    </span>
                    <span className="uppercase font-mono text-[10px] font-bold px-1.5 py-0.5 rounded bg-slate-100 text-slate-700">
                      {rec.downloadReady ? 'MP4 (H.264/AAC)' : rec.sourceFormat}
                    </span>
                  </div>

                  {rec.processingError && (
                    <p className="text-[11px] text-rose-600 bg-rose-50 border border-rose-100 rounded-lg px-2.5 py-1.5">
                      {rec.processingError}
                    </p>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-slate-100">
                  <button
                    type="button"
                    disabled={!canPlay || isBusy}
                    onClick={() => handleOpenPlayer(rec)}
                    className="px-3 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer disabled:opacity-40"
                  >
                    {isBusy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Play className="w-3.5 h-3.5" />}
                    Play
                  </button>

                  <button
                    type="button"
                    disabled={!canPlay || isBusy}
                    onClick={() => handleDownload(rec)}
                    className="px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer disabled:opacity-40"
                  >
                    <Download className="w-3.5 h-3.5" />
                    {rec.downloadReady ? 'Download MP4' : 'Download Raw'}
                  </button>

                  {canRetry && (
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => handleRetryProcessing(rec)}
                      className="px-3 py-1.5 rounded-lg bg-amber-100 hover:bg-amber-200 text-amber-800 text-xs font-semibold flex items-center gap-1.5 cursor-pointer disabled:opacity-40"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                      Retry MP4
                    </button>
                  )}

                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => setConfirmDelete(rec)}
                    className="ml-auto px-2.5 py-1.5 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-600 text-xs font-semibold flex items-center gap-1 cursor-pointer disabled:opacity-40"
                    title="Delete recording and R2 file"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    Delete
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Integrated Video Player Modal */}
      {activePlayer && (
        <div className="fixed inset-0 z-50 bg-slate-950/80 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-slate-900 border border-slate-700 rounded-2xl max-w-4xl w-full overflow-hidden shadow-2xl">
            <div className="px-4 py-3 border-b border-slate-800 flex items-center justify-between gap-3">
              <div className="min-w-0">
                <h3 className="text-sm font-bold text-white truncate">{activePlayer.recording.title}</h3>
                <p className="text-[11px] text-slate-400">
                  {activePlayer.isMp4Ready ? 'Genuine H.264/AAC MP4 • Streamed securely from Cloudflare R2' : 'Raw source preview (pending MP4 conversion)'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setActivePlayer(null)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="bg-black aspect-video w-full">
              <video
                src={activePlayer.playbackUrl}
                controls
                autoPlay
                playsInline
                className="w-full h-full object-contain"
              />
            </div>
            <div className="px-4 py-3 border-t border-slate-800 flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="text-slate-400">
                Duration: <strong className="text-white">{formatDuration(activePlayer.recording.durationSeconds)}</strong> • Size:{' '}
                <strong className="text-white">{formatBytes(activePlayer.recording.fileSizeBytes)}</strong>
              </span>
              <a
                href={activePlayer.downloadUrl}
                download={activePlayer.fileName}
                className="px-3.5 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white font-semibold flex items-center gap-1.5"
              >
                <Download className="w-3.5 h-3.5" />
                Download {activePlayer.isMp4Ready ? 'MP4' : 'Video'}
              </a>
            </div>
          </div>
        </div>
      )}

      {/* Delete Confirmation Modal */}
      {confirmDelete && (
        <div className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-slate-200 max-w-sm w-full p-5 shadow-2xl space-y-3">
            <h3 className="text-base font-extrabold text-slate-900">Delete Recording?</h3>
            <p className="text-xs text-slate-600 leading-relaxed">
              This will permanently remove <strong>{confirmDelete.title}</strong> from your library and schedule verified deletion of its media files from Cloudflare R2.
            </p>
            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setConfirmDelete(null)}
                className="px-3.5 py-2 rounded-lg border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleDeleteConfirmed}
                className="px-3.5 py-2 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold cursor-pointer"
              >
                Delete Permanently
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

import React, { useState, useEffect, useRef } from 'react';
import { 
  FileText, 
  Copy, 
  Check, 
  Download, 
  Share2, 
  Sparkles, 
  List, 
  BookOpen, 
  Clock, 
  Code,
  Edit3,
  FileDown
} from 'lucide-react';
import { jsPDF } from 'jspdf';

interface ClassroomLiveNotesProps {
  classroomId: string;
  isTeacher: boolean;
  notesText?: string;
  onSaveNotes: (notes: string) => void;
  onShareAsMaterial?: (title: string, content: string) => void;
  isStageView?: boolean;
}

export const ClassroomLiveNotes: React.FC<ClassroomLiveNotesProps> = ({
  classroomId,
  isTeacher,
  notesText = '',
  onSaveNotes,
  onShareAsMaterial,
  isStageView = false
}) => {
  const [text, setText] = useState<string>(notesText);
  const [copied, setCopied] = useState<boolean>(false);
  const [isSaved, setIsSaved] = useState<boolean>(true);
  const [showShareDialog, setShowShareDialog] = useState<boolean>(false);
  const [shareTitle, setShareTitle] = useState<string>('Lecture Notes');
  const debounceTimerRef = useRef<any>(null);
  const channelRef = useRef<BroadcastChannel | null>(null);

  // Cross-tab broadcast listener for instant synchronization
  useEffect(() => {
    if (!classroomId) return;
    try {
      const channel = new BroadcastChannel(`tg_live_notes_${classroomId}`);
      channelRef.current = channel;

      channel.onmessage = (event) => {
        if (event.data?.type === 'notes_update' && typeof event.data.notes === 'string') {
          if (!isTeacher) {
            setText(event.data.notes);
          }
        }
      };

      return () => {
        channel.close();
      };
    } catch (e) {}
  }, [classroomId, isTeacher]);

  // Sync with prop when external or teacher updates
  useEffect(() => {
    if (notesText !== undefined) {
      setText(notesText);
    }
  }, [notesText]);

  // Change handler for instructor
  const handleChange = (e: React.ChangeEvent<HTMLTextAreaElement>) => {
    const updated = e.target.value;
    setText(updated);
    setIsSaved(false);

    // 1. Instant cross-tab broadcast
    try {
      channelRef.current?.postMessage({
        type: 'notes_update',
        notes: updated
      });
    } catch (e) {}

    // 2. Debounced save to Firestore and Server API
    if (debounceTimerRef.current) {
      clearTimeout(debounceTimerRef.current);
    }
    debounceTimerRef.current = setTimeout(() => {
      onSaveNotes(updated);
      setIsSaved(true);
    }, 400);
  };

  // Helper to insert snippet/template
  const insertTemplate = (snippet: string) => {
    if (!isTeacher) return;
    const newText = text ? `${text}\n\n${snippet}` : snippet;
    setText(newText);
    setIsSaved(false);

    try {
      channelRef.current?.postMessage({
        type: 'notes_update',
        notes: newText
      });
    } catch (e) {}

    if (debounceTimerRef.current) clearTimeout(debounceTimerRef.current);
    debounceTimerRef.current = setTimeout(() => {
      onSaveNotes(newText);
      setIsSaved(true);
    }, 300);
  };

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch (e) {
      console.warn('Copy failed:', e);
    }
  };

  const handleDownloadTxt = () => {
    const element = document.createElement('a');
    const file = new Blob([text], { type: 'text/plain;charset=utf-8' });
    element.href = URL.createObjectURL(file);
    element.download = `Classroom_Notes_${new Date().toISOString().slice(0, 10)}.txt`;
    document.body.appendChild(element);
    element.click();
    document.body.removeChild(element);
  };

  const handleDownloadPDF = () => {
    if (!text.trim()) return;
    const docPdf = new jsPDF();
    docPdf.setFont('Helvetica', 'bold');
    docPdf.setFontSize(16);
    docPdf.setTextColor(15, 23, 42);
    docPdf.text('CLASSROOM LECTURE NOTES', 14, 20);

    docPdf.setFontSize(10);
    docPdf.setFont('Helvetica', 'normal');
    docPdf.setTextColor(100, 116, 139);
    docPdf.text(`Generated: ${new Date().toLocaleString()} | Live Classroom Session`, 14, 28);

    docPdf.setDrawColor(226, 232, 240);
    docPdf.line(14, 32, 196, 32);

    docPdf.setFont('Helvetica', 'normal');
    docPdf.setFontSize(11);
    docPdf.setTextColor(30, 41, 59);

    const splitText = docPdf.splitTextToSize(text, 180);
    let cursorY = 42;

    for (let i = 0; i < splitText.length; i++) {
      if (cursorY > 280) {
        docPdf.addPage();
        cursorY = 20;
      }
      docPdf.text(splitText[i], 14, cursorY);
      cursorY += 6.5;
    }

    docPdf.save(`Classroom_Lecture_Notes_${new Date().toISOString().slice(0, 10)}.pdf`);
  };

  const handleShareMaterialSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!shareTitle.trim() || !text.trim()) return;
    if (onShareAsMaterial) {
      onShareAsMaterial(shareTitle.trim(), text);
    }
    setShowShareDialog(false);
  };

  return (
    <div className={`w-full h-full flex flex-col bg-slate-900 border border-slate-800 rounded-2xl overflow-hidden shadow-2xl ${isStageView ? 'p-3 sm:p-5' : 'p-3'}`}>
      
      {/* Header Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-800">
        <div className="flex items-center gap-2.5">
          <div className="p-2 bg-indigo-950/80 border border-indigo-700/50 rounded-xl text-indigo-400">
            <FileText className="w-4 h-4" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h3 className="text-xs sm:text-sm font-extrabold text-white">Live Classroom Lecture Notes</h3>
              <span className="px-2 py-0.5 rounded-full text-[10px] font-mono font-bold bg-indigo-900/60 text-indigo-300 border border-indigo-700/40">
                {isTeacher ? 'Instructor Mode' : 'Live Sync Feed'}
              </span>
            </div>
            <p className="text-[10px] text-slate-400">
              {isTeacher ? (
                isSaved ? 'Changes saved and synced to all participants' : 'Syncing notes to classroom...'
              ) : (
                'Live notes typed by instructor in real-time'
              )}
            </p>
          </div>
        </div>

        {/* Action Buttons */}
        <div className="flex items-center gap-1.5 flex-wrap">
          <button
            type="button"
            onClick={handleCopy}
            disabled={!text}
            className="px-2.5 py-1.5 bg-slate-800 hover:bg-slate-700 disabled:opacity-40 text-slate-200 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition cursor-pointer"
            title="Copy Notes to Clipboard"
          >
            {copied ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
            <span>{copied ? 'Copied' : 'Copy'}</span>
          </button>

          <button
            type="button"
            onClick={handleDownloadPDF}
            disabled={!text.trim()}
            className="px-2.5 py-1.5 bg-rose-950/60 hover:bg-rose-900/80 border border-rose-800/60 disabled:opacity-40 text-rose-200 rounded-lg text-xs font-bold flex items-center gap-1.5 transition cursor-pointer shadow-xs"
            title="Download Notes as PDF"
          >
            <FileDown className="w-3.5 h-3.5 text-rose-400" />
            <span>PDF</span>
          </button>

          <button
            type="button"
            onClick={handleDownloadTxt}
            disabled={!text}
            className="px-2.5 py-1.5 bg-slate-800 hover:bg-slate-700 disabled:opacity-40 text-slate-200 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition cursor-pointer"
            title="Download Notes as TXT"
          >
            <Download className="w-3.5 h-3.5 text-indigo-400" />
            <span className="hidden sm:inline">TXT</span>
          </button>

          {isTeacher && (
            <button
              type="button"
              onClick={() => setShowShareDialog(true)}
              disabled={!text.trim()}
              className="px-3 py-1.5 bg-indigo-600 hover:bg-indigo-500 disabled:opacity-40 text-white rounded-lg text-xs font-bold flex items-center gap-1.5 transition cursor-pointer shadow-sm"
              title="Save & Share as Note Material"
            >
              <Share2 className="w-3.5 h-3.5" />
              <span>Publish as Note</span>
            </button>
          )}
        </div>
      </div>

      {/* Formatting & Quick Insert Bar for Instructor */}
      {isTeacher && (
        <div className="py-2 flex items-center gap-1.5 overflow-x-auto border-b border-slate-800 scrollbar-none text-[11px]">
          <span className="text-[10px] font-bold text-slate-500 uppercase tracking-wider pl-1">Insert:</span>
          <button
            type="button"
            onClick={() => insertTemplate('## [Topic Title]\n- Key Principle:\n- Objective:')}
            className="px-2 py-1 bg-slate-800 hover:bg-slate-700 text-slate-300 rounded-md shrink-0 flex items-center gap-1 cursor-pointer font-medium"
          >
            <BookOpen className="w-3 h-3 text-amber-400" />
            <span>Section Header</span>
          </button>
          <button
            type="button"
            onClick={() => insertTemplate('### 📌 Key Takeaway:\n> ')}
            className="px-2 py-1 bg-slate-800 hover:bg-slate-700 text-slate-300 rounded-md shrink-0 flex items-center gap-1 cursor-pointer font-medium"
          >
            <Sparkles className="w-3 h-3 text-indigo-400" />
            <span>Key Takeaway</span>
          </button>
          <button
            type="button"
            onClick={() => insertTemplate('### 📐 Formula / Theorem:\n$$\n \n$$')}
            className="px-2 py-1 bg-slate-800 hover:bg-slate-700 text-slate-300 rounded-md shrink-0 flex items-center gap-1 cursor-pointer font-medium"
          >
            <Code className="w-3 h-3 text-emerald-400" />
            <span>Formula</span>
          </button>
          <button
            type="button"
            onClick={() => insertTemplate('### 📝 Practice Problem / Exercise:\n1. ')}
            className="px-2 py-1 bg-slate-800 hover:bg-slate-700 text-slate-300 rounded-md shrink-0 flex items-center gap-1 cursor-pointer font-medium"
          >
            <List className="w-3 h-3 text-sky-400" />
            <span>Problem / Task</span>
          </button>
          <button
            type="button"
            onClick={() => insertTemplate(`### 📅 Homework Assignment (Due: Next Class):\n- Read Chapter \n- Complete Exercises `)}
            className="px-2 py-1 bg-slate-800 hover:bg-slate-700 text-slate-300 rounded-md shrink-0 flex items-center gap-1 cursor-pointer font-medium"
          >
            <Clock className="w-3 h-3 text-rose-400" />
            <span>Homework</span>
          </button>
        </div>
      )}

      {/* Editor / Live Viewer Area */}
      <div className="flex-1 min-h-[220px] w-full pt-3 overflow-hidden flex flex-col">
        {isTeacher ? (
          <textarea
            value={text}
            onChange={handleChange}
            placeholder="Type lecture notes, definitions, explanations, formulas, or homework here... What you type reflects immediately on all student screens."
            className="w-full h-full flex-1 bg-slate-950/80 text-slate-100 p-4 rounded-xl border border-slate-800/80 focus:border-indigo-500 focus:outline-none resize-none font-sans text-xs sm:text-sm leading-relaxed tracking-wide placeholder-slate-600 shadow-inner"
          />
        ) : (
          <div className="w-full h-full flex-1 bg-slate-950/80 text-slate-100 p-4 rounded-xl border border-slate-800/80 overflow-y-auto font-sans text-xs sm:text-sm leading-relaxed tracking-wide shadow-inner">
            {text ? (
              <div className="whitespace-pre-wrap select-text">
                {text}
              </div>
            ) : (
              <div className="h-full flex flex-col items-center justify-center text-center p-6 text-slate-500 space-y-2">
                <Edit3 className="w-8 h-8 text-slate-600 animate-pulse" />
                <p className="text-xs font-semibold text-slate-400">Instructor has not typed any lecture notes yet.</p>
                <p className="text-[10px] text-slate-500">As soon as the host types or shares notes, they will appear right here in real time.</p>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Publish as Material Modal */}
      {showShareDialog && (
        <div className="fixed inset-0 z-50 bg-slate-950/80 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-slate-900 border border-slate-800 w-full max-w-md rounded-2xl p-5 space-y-4 shadow-2xl animate-fadeIn">
            <h3 className="text-sm font-extrabold text-white flex items-center gap-2">
              <Share2 className="w-4 h-4 text-indigo-400" />
              <span>Publish Lecture Notes to Class Materials</span>
            </h3>
            <p className="text-xs text-slate-400">
              This will permanently save your typed lecture notes to the classroom's materials list so students can access and download them anytime.
            </p>

            <form onSubmit={handleShareMaterialSubmit} className="space-y-3">
              <div>
                <label className="block text-[11px] font-bold text-slate-400 uppercase tracking-wider mb-1">
                  Note Document Title
                </label>
                <input
                  type="text"
                  required
                  value={shareTitle}
                  onChange={(e) => setShareTitle(e.target.value)}
                  placeholder="e.g. Chapter 4 Lecture Notes & Summary"
                  className="w-full bg-slate-950 border border-slate-700 rounded-xl p-2.5 text-xs text-white focus:outline-none focus:ring-1 focus:ring-indigo-500"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2 border-t border-slate-800">
                <button
                  type="button"
                  onClick={() => setShowShareDialog(false)}
                  className="px-4 py-2 bg-slate-800 text-slate-300 rounded-xl text-xs font-bold hover:bg-slate-700 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-bold cursor-pointer"
                >
                  Publish & Share
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

    </div>
  );
};


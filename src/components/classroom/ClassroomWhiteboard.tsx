import React, { useRef, useState, useEffect, useCallback } from 'react';
import {
  Pen,
  Highlighter,
  Eraser,
  Square,
  Circle,
  Minus,
  ArrowRight,
  Type,
  RotateCcw,
  RotateCw,
  Trash2,
  Download,
  Lock,
  Unlock,
  Users,
  Save,
  Check
} from 'lucide-react';
import { ClassroomWhiteboardStroke } from '../../types';

interface ClassroomWhiteboardProps {
  classroomId: string;
  isTeacher: boolean;
  whiteboardData?: string;
  allowStudentAnnotations?: boolean;
  isLocked?: boolean;
  currentUserId?: string;
  currentUserName?: string;
  onSaveData?: (dataJson: string) => void;
  onToggleStudentAnnotations?: () => void;
  onToggleLock?: () => void;
  onCanvasReady?: (canvas: HTMLCanvasElement | null) => void;
  getAuthHeaders?: () => Promise<Record<string, string>>;
  className?: string;
}

const PRESET_COLORS = [
  '#0f172a',
  '#dc2626',
  '#2563eb',
  '#059669',
  '#d97706',
  '#7c3aed',
  '#db2777',
  '#ffffff'
];

function mergeUniqueStrokes(
  existing: ClassroomWhiteboardStroke[],
  incoming: ClassroomWhiteboardStroke[]
): ClassroomWhiteboardStroke[] {
  const byId = new Map<string, ClassroomWhiteboardStroke>();
  for (const s of existing) {
    if (s && s.id) byId.set(s.id, s);
  }
  for (const s of incoming) {
    if (s && s.id && !byId.has(s.id)) byId.set(s.id, s);
  }
  return Array.from(byId.values());
}

export const ClassroomWhiteboard: React.FC<ClassroomWhiteboardProps> = ({
  classroomId,
  isTeacher,
  whiteboardData,
  allowStudentAnnotations = false,
  isLocked = false,
  currentUserId,
  currentUserName,
  onSaveData,
  onToggleStudentAnnotations,
  onToggleLock,
  onCanvasReady,
  getAuthHeaders,
  className = ''
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);

  const [tool, setTool] = useState<'pen' | 'highlighter' | 'eraser' | 'line' | 'rect' | 'circle' | 'arrow' | 'text'>('pen');
  const [color, setColor] = useState<string>('#0f172a');
  const [lineWidth, setLineWidth] = useState<number>(3);
  const [isDrawing, setIsDrawing] = useState<boolean>(false);
  const [strokes, setStrokes] = useState<ClassroomWhiteboardStroke[]>([]);
  const [history, setHistory] = useState<ClassroomWhiteboardStroke[][]>([]);
  const [redoStack, setRedoStack] = useState<ClassroomWhiteboardStroke[][]>([]);
  const [textInput, setTextInput] = useState<{ x: number; y: number; nx: number; ny: number; text: string; show: boolean }>({
    x: 0,
    y: 0,
    nx: 0,
    ny: 0,
    text: '',
    show: false
  });
  const [currentStroke, setCurrentStroke] = useState<ClassroomWhiteboardStroke | null>(null);
  const [remotePreviewStroke, setRemotePreviewStroke] = useState<ClassroomWhiteboardStroke | null>(null);
  const [savingSnapshot, setSavingSnapshot] = useState(false);
  const [savedFeedback, setSavedFeedback] = useState(false);
  const [showClearConfirm, setShowClearConfirm] = useState(false);

  const channelRef = useRef<BroadcastChannel | null>(null);
  const strokesRef = useRef<ClassroomWhiteboardStroke[]>([]);
  const currentStrokeRef = useRef<ClassroomWhiteboardStroke | null>(null);
  const lastEmitRef = useRef<number>(0);

  const canDraw = isTeacher || (allowStudentAnnotations && !isLocked);

  useEffect(() => {
    strokesRef.current = strokes;
  }, [strokes]);

  // Expose live canvas element to parent so recordings composite whiteboard strokes seamlessly
  useEffect(() => {
    if (onCanvasReady) {
      onCanvasReady(canvasRef.current);
      return () => onCanvasReady(null);
    }
  }, [onCanvasReady]);

  // Persist individual strokes to backend API (best-effort, non-blocking)
  const postStrokesToServer = useCallback(
    async (newStrokes: ClassroomWhiteboardStroke[]) => {
      if (!classroomId || newStrokes.length === 0) return;
      try {
        const headers: Record<string, string> = {
          'Content-Type': 'application/json',
          ...(getAuthHeaders ? await getAuthHeaders() : {})
        };
        await fetch(`/api/classrooms/${encodeURIComponent(classroomId)}/annotations`, {
          method: 'POST',
          headers,
          body: JSON.stringify({ strokes: newStrokes })
        });
      } catch {
        // Non-blocking fallback; Firestore/BroadcastChannel keep live sync active
      }
    },
    [classroomId, getAuthHeaders]
  );

  // Hydrate existing strokes for late joiners from backend API
  useEffect(() => {
    if (!classroomId) return;
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch(`/api/classrooms/${encodeURIComponent(classroomId)}/annotations`);
        if (!res.ok || cancelled) return;
        const data = await res.json();
        if (!cancelled && Array.isArray(data?.strokes) && data.strokes.length > 0) {
          setStrokes((prev) => mergeUniqueStrokes(prev, data.strokes));
        }
      } catch {
        // Ignore offline/unavailable
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [classroomId]);

  // Real-time cross-tab sync via BroadcastChannel
  useEffect(() => {
    if (!classroomId) return;
    try {
      const channel = new BroadcastChannel(`tg_whiteboard_${classroomId}`);
      channelRef.current = channel;

      channel.onmessage = (event) => {
        if (event.data?.type === 'whiteboard_strokes' && Array.isArray(event.data.strokes)) {
          if (event.data.replace) {
            setStrokes(event.data.strokes);
          } else {
            setStrokes((prev) => mergeUniqueStrokes(prev, event.data.strokes));
          }
        } else if (event.data?.type === 'whiteboard_drawing_preview') {
          if (event.data.senderId && event.data.senderId === currentUserId) return;
          setRemotePreviewStroke(event.data.stroke || null);
        }
      };

      return () => {
        channel.close();
      };
    } catch {
      // BroadcastChannel unsupported
    }
  }, [classroomId, currentUserId]);

  // Sync whiteboard JSON updates from Firestore/parent props (deduplicated by stroke ID)
  useEffect(() => {
    if (!whiteboardData) return;
    try {
      const parsed = JSON.parse(whiteboardData);
      if (Array.isArray(parsed)) {
        if (parsed.length === 0) {
          setStrokes([]);
        } else {
          setStrokes((prev) => {
            // If incoming snapshot replaced/shrank (e.g. teacher cleared or undid), trust it directly
            if (parsed.length < prev.length && parsed.every((p) => p?.id)) {
              return parsed;
            }
            return mergeUniqueStrokes(prev, parsed);
          });
        }
      }
    } catch {
      // Ignore malformed JSON
    }
  }, [whiteboardData]);

  // Redraw canvas converting normalized 0..1 coordinates to actual canvas dimensions
  const redraw = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const w = canvas.width;
    const h = canvas.height;

    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, w, h);

    // Subtle graph paper grid for pedagogical precision
    ctx.strokeStyle = '#f1f5f9';
    ctx.lineWidth = 1;
    const gridSize = Math.max(20, Math.round(w / 32));
    for (let x = 0; x < w; x += gridSize) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, h);
      ctx.stroke();
    }
    for (let y = 0; y < h; y += gridSize) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(w, y);
      ctx.stroke();
    }

    const toPx = (stroke: ClassroomWhiteboardStroke, px: number, py: number) => {
      if (stroke.normalized) {
        return { x: px * w, y: py * h };
      }
      const refW = stroke.canvasWidth || w || 1;
      const refH = stroke.canvasHeight || h || 1;
      return { x: (px / refW) * w, y: (py / refH) * h };
    };

    const allStrokes: ClassroomWhiteboardStroke[] = [...strokes];
    if (remotePreviewStroke) allStrokes.push(remotePreviewStroke);
    if (currentStroke) allStrokes.push(currentStroke);

    const scaleFactor = Math.max(0.6, Math.min(2, w / 900));

    allStrokes.forEach((stroke) => {
      ctx.save();
      ctx.strokeStyle = stroke.color;
      ctx.fillStyle = stroke.color;
      ctx.lineWidth = Math.max(1, stroke.width * scaleFactor);
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';

      if (stroke.type === 'highlighter') {
        ctx.globalAlpha = 0.35;
        ctx.lineWidth = stroke.width * 2.5 * scaleFactor;
      } else if (stroke.type === 'eraser') {
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = stroke.width * 3.2 * scaleFactor;
      }

      if (stroke.type === 'pen' || stroke.type === 'highlighter' || stroke.type === 'eraser') {
        if (stroke.points.length >= 2) {
          const p0 = toPx(stroke, stroke.points[0], stroke.points[1]);
          ctx.beginPath();
          ctx.moveTo(p0.x, p0.y);
          for (let i = 2; i < stroke.points.length; i += 2) {
            const pt = toPx(stroke, stroke.points[i], stroke.points[i + 1]);
            ctx.lineTo(pt.x, pt.y);
          }
          ctx.stroke();
        }
      } else if (stroke.type === 'line' && stroke.points.length >= 4) {
        const p1 = toPx(stroke, stroke.points[0], stroke.points[1]);
        const p2 = toPx(stroke, stroke.points[2], stroke.points[3]);
        ctx.beginPath();
        ctx.moveTo(p1.x, p1.y);
        ctx.lineTo(p2.x, p2.y);
        ctx.stroke();
      } else if (stroke.type === 'rect' && stroke.points.length >= 4) {
        const p1 = toPx(stroke, stroke.points[0], stroke.points[1]);
        const p2 = toPx(stroke, stroke.points[2], stroke.points[3]);
        ctx.strokeRect(p1.x, p1.y, p2.x - p1.x, p2.y - p1.y);
      } else if (stroke.type === 'circle' && stroke.points.length >= 4) {
        const p1 = toPx(stroke, stroke.points[0], stroke.points[1]);
        const p2 = toPx(stroke, stroke.points[2], stroke.points[3]);
        const radius = Math.hypot(p2.x - p1.x, p2.y - p1.y);
        ctx.beginPath();
        ctx.arc(p1.x, p1.y, radius, 0, 2 * Math.PI);
        ctx.stroke();
      } else if (stroke.type === 'arrow' && stroke.points.length >= 4) {
        const p1 = toPx(stroke, stroke.points[0], stroke.points[1]);
        const p2 = toPx(stroke, stroke.points[2], stroke.points[3]);
        const headlen = Math.max(10, 14 * scaleFactor);
        const angle = Math.atan2(p2.y - p1.y, p2.x - p1.x);

        ctx.beginPath();
        ctx.moveTo(p1.x, p1.y);
        ctx.lineTo(p2.x, p2.y);
        ctx.stroke();

        ctx.beginPath();
        ctx.moveTo(p2.x, p2.y);
        ctx.lineTo(p2.x - headlen * Math.cos(angle - Math.PI / 6), p2.y - headlen * Math.sin(angle - Math.PI / 6));
        ctx.lineTo(p2.x - headlen * Math.cos(angle + Math.PI / 6), p2.y - headlen * Math.sin(angle + Math.PI / 6));
        ctx.closePath();
        ctx.fill();
      } else if (stroke.type === 'text' && stroke.text && stroke.x !== undefined && stroke.y !== undefined) {
        const pt = toPx(stroke, stroke.x, stroke.y);
        ctx.font = `600 ${Math.round((stroke.width * 4 + 12) * scaleFactor)}px sans-serif`;
        ctx.fillText(stroke.text, pt.x, pt.y);
      }

      ctx.restore();
    });
  }, [strokes, currentStroke, remotePreviewStroke]);

  useEffect(() => {
    const handleResize = () => {
      const container = containerRef.current;
      const canvas = canvasRef.current;
      if (!container || !canvas) return;
      const rect = container.getBoundingClientRect();
      const width = Math.max(Math.round(rect.width), 320);
      const height = Math.max(Math.round(rect.height), 260);
      canvas.width = width;
      canvas.height = height;
      redraw();
    };

    handleResize();
    const observer = new ResizeObserver(handleResize);
    if (containerRef.current) observer.observe(containerRef.current);
    return () => observer.disconnect();
  }, [redraw]);

  useEffect(() => {
    redraw();
  }, [redraw]);

  const getCoords = (e: React.MouseEvent<HTMLCanvasElement> | React.TouchEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return { x: 0, y: 0, nx: 0, ny: 0 };
    const rect = canvas.getBoundingClientRect();
    let clientX = 0;
    let clientY = 0;
    if ('touches' in e) {
      if (e.touches.length > 0) {
        clientX = e.touches[0].clientX;
        clientY = e.touches[0].clientY;
      }
    } else {
      clientX = e.clientX;
      clientY = e.clientY;
    }
    const x = Math.max(0, Math.min(rect.width, clientX - rect.left));
    const y = Math.max(0, Math.min(rect.height, clientY - rect.top));
    const nx = rect.width > 0 ? Number((x / rect.width).toFixed(5)) : 0;
    const ny = rect.height > 0 ? Number((y / rect.height).toFixed(5)) : 0;
    return { x, y, nx, ny };
  };

  const broadcastStrokes = (updated: ClassroomWhiteboardStroke[], replace = false) => {
    try {
      channelRef.current?.postMessage({ type: 'whiteboard_strokes', strokes: updated, replace });
      channelRef.current?.postMessage({ type: 'whiteboard_drawing_preview', stroke: null, senderId: currentUserId });
    } catch {
      // Ignore
    }
    if (onSaveData) onSaveData(JSON.stringify(updated));
  };

  const handleStart = (e: React.MouseEvent<HTMLCanvasElement> | React.TouchEvent<HTMLCanvasElement>) => {
    if (!canDraw) return;
    const { x, y, nx, ny } = getCoords(e);

    if (tool === 'text') {
      setTextInput({ x, y, nx, ny, text: '', show: true });
      return;
    }

    setIsDrawing(true);
    const newStroke: ClassroomWhiteboardStroke = {
      id: `str_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      type: tool,
      points: [nx, ny],
      color: tool === 'eraser' ? '#ffffff' : color,
      width: lineWidth,
      normalized: true,
      userId: currentUserId,
      userName: currentUserName,
      createdAt: new Date().toISOString()
    };
    setCurrentStroke(newStroke);
    currentStrokeRef.current = newStroke;
  };

  const handleMove = (e: React.MouseEvent<HTMLCanvasElement> | React.TouchEvent<HTMLCanvasElement>) => {
    if (!isDrawing || !currentStrokeRef.current) return;
    const { nx, ny } = getCoords(e);
    const active = currentStrokeRef.current;

    const updated: ClassroomWhiteboardStroke =
      tool === 'pen' || tool === 'highlighter' || tool === 'eraser'
        ? { ...active, points: [...active.points, nx, ny] }
        : { ...active, points: [active.points[0], active.points[1], nx, ny] };

    setCurrentStroke(updated);
    currentStrokeRef.current = updated;

    const now = Date.now();
    if (now - lastEmitRef.current > 45) {
      lastEmitRef.current = now;
      try {
        channelRef.current?.postMessage({
          type: 'whiteboard_drawing_preview',
          stroke: updated,
          senderId: currentUserId
        });
      } catch {
        // Ignore
      }
    }
  };

  const handleEnd = () => {
    if (!isDrawing || !currentStrokeRef.current) return;
    setIsDrawing(false);
    const finished = currentStrokeRef.current;
    currentStrokeRef.current = null;
    setCurrentStroke(null);

    const prevStrokes = strokesRef.current;
    setHistory((prev) => [...prev.slice(-29), prevStrokes]);
    setRedoStack([]);
    const updatedStrokes = mergeUniqueStrokes(prevStrokes, [finished]);
    setStrokes(updatedStrokes);

    broadcastStrokes(updatedStrokes, false);
    void postStrokesToServer([finished]);
  };

  const handleAddText = () => {
    if (!textInput.text.trim()) {
      setTextInput((prev) => ({ ...prev, show: false }));
      return;
    }

    const newStroke: ClassroomWhiteboardStroke = {
      id: `str_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      type: 'text',
      points: [],
      color,
      width: lineWidth,
      text: textInput.text.trim(),
      x: textInput.nx,
      y: textInput.ny,
      normalized: true,
      userId: currentUserId,
      userName: currentUserName,
      createdAt: new Date().toISOString()
    };

    const prevStrokes = strokesRef.current;
    setHistory((prev) => [...prev.slice(-29), prevStrokes]);
    setRedoStack([]);
    const updated = mergeUniqueStrokes(prevStrokes, [newStroke]);
    setStrokes(updated);
    setTextInput({ x: 0, y: 0, nx: 0, ny: 0, text: '', show: false });

    broadcastStrokes(updated, false);
    void postStrokesToServer([newStroke]);
  };

  const handleUndo = () => {
    if (!canDraw) return;
    if (history.length === 0) {
      if (strokes.length > 0 && isTeacher) {
        setRedoStack((prev) => [...prev, strokes]);
        setStrokes([]);
        broadcastStrokes([], true);
      }
      return;
    }
    const previous = history[history.length - 1];
    setHistory((prev) => prev.slice(0, -1));
    setRedoStack((prev) => [...prev.slice(-29), strokes]);
    setStrokes(previous);
    broadcastStrokes(previous, true);
  };

  const handleRedo = () => {
    if (!canDraw || redoStack.length === 0) return;
    const restored = redoStack[redoStack.length - 1];
    setRedoStack((prev) => prev.slice(0, -1));
    setHistory((prev) => [...prev.slice(-29), strokes]);
    setStrokes(restored);
    broadcastStrokes(restored, true);
  };

  const handleClearConfirmed = async () => {
    setShowClearConfirm(false);
    setHistory((prev) => [...prev.slice(-29), strokes]);
    setRedoStack([]);
    setStrokes([]);
    broadcastStrokes([], true);
    try {
      const headers: Record<string, string> = getAuthHeaders ? await getAuthHeaders() : {};
      await fetch(`/api/classrooms/${encodeURIComponent(classroomId)}/annotations`, {
        method: 'DELETE',
        headers
      });
    } catch {
      // Ignore
    }
  };

  const handleSaveSnapshot = async () => {
    setSavingSnapshot(true);
    try {
      if (onSaveData) onSaveData(JSON.stringify(strokes));
      await postStrokesToServer(strokes);
      setSavedFeedback(true);
      setTimeout(() => setSavedFeedback(false), 2000);
    } finally {
      setSavingSnapshot(false);
    }
  };

  const handleExportImage = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const url = canvas.toDataURL('image/png');
    const a = document.createElement('a');
    a.href = url;
    a.download = `Classroom_Whiteboard_${new Date().toISOString().slice(0, 10)}.png`;
    a.click();
  };

  return (
    <div
      className={`flex flex-col h-full bg-slate-900 border border-slate-800 rounded-2xl overflow-hidden shadow-2xl relative select-none ${className}`}
      id="classroom-whiteboard-root"
    >
      {/* Top Toolbar */}
      <div className="bg-slate-950/95 border-b border-slate-800 px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-white z-10 backdrop-blur-md">
        <div className="flex items-center gap-1 overflow-x-auto py-0.5 max-w-full">
          <button
            type="button"
            disabled={!canDraw}
            onClick={() => setTool('pen')}
            className={`p-2 rounded-lg text-xs font-bold flex items-center gap-1 transition-all cursor-pointer disabled:opacity-40 ${
              tool === 'pen' ? 'bg-indigo-600 text-white shadow-sm' : 'text-slate-300 hover:bg-slate-800'
            }`}
            title="Pen"
          >
            <Pen className="w-3.5 h-3.5" />
            <span className="hidden md:inline">Pen</span>
          </button>

          <button
            type="button"
            disabled={!canDraw}
            onClick={() => setTool('highlighter')}
            className={`p-2 rounded-lg text-xs font-bold flex items-center gap-1 transition-all cursor-pointer disabled:opacity-40 ${
              tool === 'highlighter' ? 'bg-amber-600 text-white shadow-sm' : 'text-slate-300 hover:bg-slate-800'
            }`}
            title="Highlighter"
          >
            <Highlighter className="w-3.5 h-3.5" />
            <span className="hidden md:inline">Highlight</span>
          </button>

          <div className="flex items-center gap-0.5 bg-slate-900 p-0.5 rounded-lg border border-slate-800">
            <button
              type="button"
              disabled={!canDraw}
              onClick={() => setTool('line')}
              className={`p-1.5 rounded text-xs transition cursor-pointer disabled:opacity-40 ${tool === 'line' ? 'bg-indigo-600 text-white' : 'text-slate-400 hover:text-white'}`}
              title="Line"
            >
              <Minus className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              disabled={!canDraw}
              onClick={() => setTool('arrow')}
              className={`p-1.5 rounded text-xs transition cursor-pointer disabled:opacity-40 ${tool === 'arrow' ? 'bg-indigo-600 text-white' : 'text-slate-400 hover:text-white'}`}
              title="Arrow"
            >
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              disabled={!canDraw}
              onClick={() => setTool('rect')}
              className={`p-1.5 rounded text-xs transition cursor-pointer disabled:opacity-40 ${tool === 'rect' ? 'bg-indigo-600 text-white' : 'text-slate-400 hover:text-white'}`}
              title="Rectangle"
            >
              <Square className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              disabled={!canDraw}
              onClick={() => setTool('circle')}
              className={`p-1.5 rounded text-xs transition cursor-pointer disabled:opacity-40 ${tool === 'circle' ? 'bg-indigo-600 text-white' : 'text-slate-400 hover:text-white'}`}
              title="Circle"
            >
              <Circle className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              disabled={!canDraw}
              onClick={() => setTool('text')}
              className={`p-1.5 rounded text-xs transition cursor-pointer disabled:opacity-40 ${tool === 'text' ? 'bg-indigo-600 text-white' : 'text-slate-400 hover:text-white'}`}
              title="Text"
            >
              <Type className="w-3.5 h-3.5" />
            </button>
          </div>

          <button
            type="button"
            disabled={!canDraw}
            onClick={() => setTool('eraser')}
            className={`p-2 rounded-lg text-xs font-bold flex items-center gap-1 transition-all cursor-pointer disabled:opacity-40 ${
              tool === 'eraser' ? 'bg-rose-600 text-white shadow-sm' : 'text-slate-300 hover:bg-slate-800'
            }`}
            title="Eraser"
          >
            <Eraser className="w-3.5 h-3.5" />
          </button>
        </div>

        {/* Colors, Width, Undo/Redo, Permissions & Save */}
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1">
            {PRESET_COLORS.map((c) => (
              <button
                key={c}
                type="button"
                onClick={() => setColor(c)}
                className={`w-4 h-4 rounded-full border transition-all cursor-pointer ${
                  color === c ? 'scale-125 border-white ring-2 ring-indigo-500' : 'border-slate-600 hover:scale-110'
                }`}
                style={{ backgroundColor: c }}
                title={`Color ${c}`}
              />
            ))}
          </div>

          <select
            value={lineWidth}
            onChange={(e) => setLineWidth(Number(e.target.value))}
            className="bg-slate-900 text-slate-200 border border-slate-700 rounded-lg text-[11px] px-1.5 py-1 focus:outline-none cursor-pointer"
            title="Thickness"
          >
            <option value={2}>2px</option>
            <option value={4}>4px</option>
            <option value={8}>8px</option>
            <option value={14}>14px</option>
          </select>

          <div className="flex items-center gap-1 border-l border-slate-800 pl-2">
            <button
              type="button"
              onClick={handleUndo}
              disabled={!canDraw || (history.length === 0 && strokes.length === 0)}
              className="p-1.5 text-slate-300 hover:text-white hover:bg-slate-800 rounded disabled:opacity-30 cursor-pointer transition"
              title="Undo"
            >
              <RotateCcw className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={handleRedo}
              disabled={!canDraw || redoStack.length === 0}
              className="p-1.5 text-slate-300 hover:text-white hover:bg-slate-800 rounded disabled:opacity-30 cursor-pointer transition"
              title="Redo"
            >
              <RotateCw className="w-3.5 h-3.5" />
            </button>

            {isTeacher && onToggleStudentAnnotations && (
              <button
                type="button"
                onClick={onToggleStudentAnnotations}
                className={`px-2 py-1 rounded-lg text-[11px] font-semibold flex items-center gap-1 transition cursor-pointer ${
                  allowStudentAnnotations
                    ? 'bg-emerald-600/20 text-emerald-300 border border-emerald-500/40'
                    : 'bg-slate-800 text-slate-300 border border-slate-700 hover:bg-slate-700'
                }`}
                title="Allow students to draw on the whiteboard"
              >
                <Users className="w-3.5 h-3.5" />
                <span className="hidden lg:inline">{allowStudentAnnotations ? 'Students On' : 'Students Off'}</span>
              </button>
            )}

            {isTeacher && onToggleLock && (
              <button
                type="button"
                onClick={onToggleLock}
                className={`p-1.5 rounded-lg transition cursor-pointer ${
                  isLocked
                    ? 'bg-amber-600/20 text-amber-300 border border-amber-500/40'
                    : 'text-slate-300 hover:bg-slate-800'
                }`}
                title={isLocked ? 'Unlock Whiteboard' : 'Lock Whiteboard'}
              >
                {isLocked ? <Lock className="w-3.5 h-3.5" /> : <Unlock className="w-3.5 h-3.5" />}
              </button>
            )}

            {canDraw && (
              <button
                type="button"
                onClick={handleSaveSnapshot}
                disabled={savingSnapshot}
                className="p-1.5 text-indigo-300 hover:text-indigo-200 hover:bg-indigo-950/60 rounded cursor-pointer transition"
                title="Save Annotation Snapshot"
              >
                {savedFeedback ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Save className="w-3.5 h-3.5" />}
              </button>
            )}

            {isTeacher && (
              <button
                type="button"
                onClick={() => setShowClearConfirm(true)}
                disabled={strokes.length === 0}
                className="p-1.5 text-rose-400 hover:text-rose-300 hover:bg-rose-950/50 rounded disabled:opacity-30 cursor-pointer transition"
                title="Clear Board"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            )}

            <button
              type="button"
              onClick={handleExportImage}
              className="p-1.5 text-emerald-400 hover:text-emerald-300 hover:bg-emerald-950/50 rounded cursor-pointer transition"
              title="Download Snapshot (PNG)"
            >
              <Download className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </div>

      {/* Canvas Drawing Surface */}
      <div
        ref={containerRef}
        className={`flex-1 w-full h-full relative bg-white overflow-hidden touch-none ${canDraw ? 'cursor-crosshair' : 'cursor-default'}`}
      >
        <canvas
          ref={canvasRef}
          onMouseDown={handleStart}
          onMouseMove={handleMove}
          onMouseUp={handleEnd}
          onMouseLeave={handleEnd}
          onTouchStart={handleStart}
          onTouchMove={handleMove}
          onTouchEnd={handleEnd}
          className="w-full h-full block"
        />

        {textInput.show && (
          <div
            className="absolute z-20 bg-white p-2 rounded-xl shadow-2xl border border-slate-300 flex items-center gap-2"
            style={{
              left: Math.min(textInput.x, Math.max(20, (containerRef.current?.clientWidth || 320) - 240)),
              top: Math.min(textInput.y, Math.max(20, (containerRef.current?.clientHeight || 260) - 60))
            }}
          >
            <input
              type="text"
              autoFocus
              value={textInput.text}
              onChange={(e) => setTextInput((prev) => ({ ...prev, text: e.target.value }))}
              onKeyDown={(e) => {
                if (e.key === 'Enter') handleAddText();
                if (e.key === 'Escape') setTextInput((prev) => ({ ...prev, show: false }));
              }}
              placeholder="Type text..."
              className="px-2.5 py-1 text-xs border border-slate-200 rounded-lg text-slate-900 focus:outline-none focus:ring-1 focus:ring-indigo-500 font-sans w-36"
            />
            <button
              type="button"
              onClick={handleAddText}
              className="px-2.5 py-1 bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold rounded-lg cursor-pointer"
            >
              Add
            </button>
            <button
              type="button"
              onClick={() => setTextInput((prev) => ({ ...prev, show: false }))}
              className="px-2 py-1 bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs rounded-lg cursor-pointer"
            >
              ✕
            </button>
          </div>
        )}

        {showClearConfirm && (
          <div className="absolute inset-0 z-30 bg-slate-950/60 backdrop-blur-sm flex items-center justify-center p-4">
            <div className="bg-slate-900 border border-slate-700 rounded-2xl p-4 max-w-xs w-full text-center shadow-2xl">
              <p className="text-sm font-bold text-white mb-1">Clear Whiteboard?</p>
              <p className="text-xs text-slate-400 mb-4">This clears all synced annotations for everyone in the room.</p>
              <div className="flex items-center justify-center gap-2">
                <button
                  type="button"
                  onClick={() => setShowClearConfirm(false)}
                  className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-semibold cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={handleClearConfirmed}
                  className="px-3 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-xs font-semibold cursor-pointer"
                >
                  Clear Board
                </button>
              </div>
            </div>
          </div>
        )}

        {!canDraw && (
          <div className="absolute bottom-3 left-3 bg-slate-900/85 backdrop-blur-sm text-slate-200 text-[10px] font-medium px-2.5 py-1 rounded-full border border-slate-700 flex items-center gap-1.5 pointer-events-none">
            <span className="w-1.5 h-1.5 rounded-full bg-amber-400"></span>
            <span>{isLocked ? 'Whiteboard locked by instructor' : 'Viewer mode — annotations disabled for students'}</span>
          </div>
        )}

        {canDraw && !isTeacher && (
          <div className="absolute bottom-3 left-3 bg-emerald-950/85 backdrop-blur-sm text-emerald-200 text-[10px] font-medium px-2.5 py-1 rounded-full border border-emerald-700/70 flex items-center gap-1.5 pointer-events-none">
            <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse"></span>
            <span>Collaborative annotation enabled</span>
          </div>
        )}
      </div>
    </div>
  );
};

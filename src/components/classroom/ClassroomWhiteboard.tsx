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
  Trash2, 
  Download, 
  Palette,
  Maximize2
} from 'lucide-react';
import { ClassroomWhiteboardStroke } from '../../types';

interface ClassroomWhiteboardProps {
  classroomId: string;
  isTeacher: boolean;
  whiteboardData?: string;
  onSaveData?: (dataJson: string) => void;
  className?: string;
}

const PRESET_COLORS = [
  '#0f172a', // Slate 900
  '#dc2626', // Red 600
  '#2563eb', // Blue 600
  '#059669', // Emerald 600
  '#d97706', // Amber 600
  '#7c3aed', // Purple 600
  '#db2777', // Pink 600
  '#ffffff', // White
];

export const ClassroomWhiteboard: React.FC<ClassroomWhiteboardProps> = ({
  classroomId,
  isTeacher,
  whiteboardData,
  onSaveData,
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
  const [textInput, setTextInput] = useState<{ x: number; y: number; text: string; show: boolean }>({ x: 0, y: 0, text: '', show: false });
  const [currentStroke, setCurrentStroke] = useState<ClassroomWhiteboardStroke | null>(null);
  const channelRef = useRef<BroadcastChannel | null>(null);

  // Set up real-time cross-tab sync channel
  useEffect(() => {
    if (!classroomId) return;
    try {
      const channel = new BroadcastChannel(`tg_whiteboard_${classroomId}`);
      channelRef.current = channel;

      channel.onmessage = (event) => {
        if (event.data?.type === 'whiteboard_strokes') {
          if (Array.isArray(event.data.strokes)) {
            setStrokes(event.data.strokes);
          }
        } else if (event.data?.type === 'whiteboard_drawing_preview') {
          // Live drawing preview from instructor
          if (!isTeacher && event.data.stroke) {
            setCurrentStroke(event.data.stroke);
          } else if (!isTeacher && event.data.stroke === null) {
            setCurrentStroke(null);
          }
        }
      };

      return () => {
        channel.close();
      };
    } catch (e) {}
  }, [classroomId, isTeacher]);

  // Load initial or synced whiteboard data from props
  useEffect(() => {
    if (whiteboardData) {
      try {
        const parsed = JSON.parse(whiteboardData);
        if (Array.isArray(parsed)) {
          setStrokes(parsed);
        }
      } catch (err) {
        console.error('Failed to parse whiteboard data:', err);
      }
    } else {
      setStrokes([]);
    }
  }, [whiteboardData]);

  // Redraw canvas
  const redraw = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    // Clear canvas
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    // Draw grid lines background for pedagogical precision
    ctx.strokeStyle = '#f1f5f9';
    ctx.lineWidth = 1;
    const gridSize = 25;
    for (let x = 0; x < canvas.width; x += gridSize) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, canvas.height);
      ctx.stroke();
    }
    for (let y = 0; y < canvas.height; y += gridSize) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(canvas.width, y);
      ctx.stroke();
    }

    const allStrokes = currentStroke ? [...strokes, currentStroke] : strokes;

    allStrokes.forEach((stroke) => {
      ctx.save();
      ctx.strokeStyle = stroke.color;
      ctx.fillStyle = stroke.color;
      ctx.lineWidth = stroke.width;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';

      if (stroke.type === 'highlighter') {
        ctx.globalAlpha = 0.35;
        ctx.lineWidth = stroke.width * 2.5;
      } else if (stroke.type === 'eraser') {
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = stroke.width * 3;
      }

      if (stroke.type === 'pen' || stroke.type === 'highlighter' || stroke.type === 'eraser') {
        if (stroke.points.length >= 2) {
          ctx.beginPath();
          ctx.moveTo(stroke.points[0], stroke.points[1]);
          for (let i = 2; i < stroke.points.length; i += 2) {
            ctx.lineTo(stroke.points[i], stroke.points[i + 1]);
          }
          ctx.stroke();
        }
      } else if (stroke.type === 'line' && stroke.points.length >= 4) {
        ctx.beginPath();
        ctx.moveTo(stroke.points[0], stroke.points[1]);
        ctx.lineTo(stroke.points[2], stroke.points[3]);
        ctx.stroke();
      } else if (stroke.type === 'rect' && stroke.points.length >= 4) {
        const x = stroke.points[0];
        const y = stroke.points[1];
        const w = stroke.points[2] - x;
        const h = stroke.points[3] - y;
        ctx.strokeRect(x, y, w, h);
      } else if (stroke.type === 'circle' && stroke.points.length >= 4) {
        const x1 = stroke.points[0];
        const y1 = stroke.points[1];
        const x2 = stroke.points[2];
        const y2 = stroke.points[3];
        const radius = Math.sqrt(Math.pow(x2 - x1, 2) + Math.pow(y2 - y1, 2));
        ctx.beginPath();
        ctx.arc(x1, y1, radius, 0, 2 * Math.PI);
        ctx.stroke();
      } else if (stroke.type === 'arrow' && stroke.points.length >= 4) {
        const fromx = stroke.points[0];
        const fromy = stroke.points[1];
        const tox = stroke.points[2];
        const toy = stroke.points[3];
        const headlen = 12;
        const angle = Math.atan2(toy - fromy, tox - fromx);

        ctx.beginPath();
        ctx.moveTo(fromx, fromy);
        ctx.lineTo(tox, toy);
        ctx.stroke();

        ctx.beginPath();
        ctx.moveTo(tox, toy);
        ctx.lineTo(tox - headlen * Math.cos(angle - Math.PI / 6), toy - headlen * Math.sin(angle - Math.PI / 6));
        ctx.lineTo(tox - headlen * Math.cos(angle + Math.PI / 6), toy - headlen * Math.sin(angle + Math.PI / 6));
        ctx.closePath();
        ctx.fill();
      } else if (stroke.type === 'text' && stroke.text && stroke.x !== undefined && stroke.y !== undefined) {
        ctx.font = `${stroke.width * 5 + 12}px sans-serif`;
        ctx.fillText(stroke.text, stroke.x, stroke.y);
      }

      ctx.restore();
    });
  }, [strokes, currentStroke]);

  // Adjust canvas resolution to container size
  useEffect(() => {
    const handleResize = () => {
      const container = containerRef.current;
      const canvas = canvasRef.current;
      if (!container || !canvas) return;

      const rect = container.getBoundingClientRect();
      const dpr = window.devicePixelRatio || 1;
      
      const width = Math.max(rect.width, 600);
      const height = Math.max(rect.height, 400);

      canvas.width = width;
      canvas.height = height;

      redraw();
    };

    handleResize();
    const observer = new ResizeObserver(handleResize);
    if (containerRef.current) {
      observer.observe(containerRef.current);
    }

    return () => observer.disconnect();
  }, [redraw]);

  useEffect(() => {
    redraw();
  }, [redraw]);

  // Coordinates helper
  const getCanvasCoords = (e: React.MouseEvent<HTMLCanvasElement> | React.TouchEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return { x: 0, y: 0 };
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

    return {
      x: clientX - rect.left,
      y: clientY - rect.top
    };
  };

  const handleStart = (e: React.MouseEvent<HTMLCanvasElement> | React.TouchEvent<HTMLCanvasElement>) => {
    if (!isTeacher) return; // Only teacher/authorized can draw
    const { x, y } = getCanvasCoords(e);

    if (tool === 'text') {
      setTextInput({ x, y, text: '', show: true });
      return;
    }

    setIsDrawing(true);
    const newStroke: ClassroomWhiteboardStroke = {
      id: 'str_' + Math.random().toString(36).substring(2, 9),
      type: tool,
      points: [x, y],
      color: tool === 'eraser' ? '#ffffff' : color,
      width: lineWidth
    };
    setCurrentStroke(newStroke);
  };

  const currentStrokeRef = useRef<ClassroomWhiteboardStroke | null>(null);
  const lastEmitRef = useRef<number>(0);

  const handleMove = (e: React.MouseEvent<HTMLCanvasElement> | React.TouchEvent<HTMLCanvasElement>) => {
    if (!isDrawing || !currentStroke) return;
    const { x, y } = getCanvasCoords(e);

    let updated: ClassroomWhiteboardStroke;
    if (tool === 'pen' || tool === 'highlighter' || tool === 'eraser') {
      updated = {
        ...currentStroke,
        points: [...currentStroke.points, x, y]
      };
    } else {
      // Shape tools: update endpoint [x1, y1, x2, y2]
      updated = {
        ...currentStroke,
        points: [currentStroke.points[0], currentStroke.points[1], x, y]
      };
    }

    setCurrentStroke(updated);
    currentStrokeRef.current = updated;

    const now = Date.now();
    if (now - lastEmitRef.current > 45) {
      lastEmitRef.current = now;
      try {
        channelRef.current?.postMessage({
          type: 'whiteboard_drawing_preview',
          stroke: updated
        });
      } catch (e) {}
    }
  };

  const handleEnd = () => {
    if (!isDrawing || !currentStroke) return;
    setIsDrawing(false);

    setHistory(prev => [...prev, strokes]);
    const updatedStrokes = [...strokes, currentStroke];
    setStrokes(updatedStrokes);
    setCurrentStroke(null);

    // Broadcast update across tabs
    try {
      channelRef.current?.postMessage({
        type: 'whiteboard_strokes',
        strokes: updatedStrokes
      });
      channelRef.current?.postMessage({
        type: 'whiteboard_drawing_preview',
        stroke: null
      });
    } catch (e) {}

    // Broadcast update to parent / Firestore / Server
    if (onSaveData) {
      onSaveData(JSON.stringify(updatedStrokes));
    }
  };

  const handleAddText = () => {
    if (!textInput.text.trim()) {
      setTextInput(prev => ({ ...prev, show: false }));
      return;
    }

    const newStroke: ClassroomWhiteboardStroke = {
      id: 'str_' + Math.random().toString(36).substring(2, 9),
      type: 'text',
      points: [],
      color: color,
      width: lineWidth,
      text: textInput.text,
      x: textInput.x,
      y: textInput.y
    };

    setHistory(prev => [...prev, strokes]);
    const updated = [...strokes, newStroke];
    setStrokes(updated);
    setTextInput({ x: 0, y: 0, text: '', show: false });

    try {
      channelRef.current?.postMessage({
        type: 'whiteboard_strokes',
        strokes: updated
      });
    } catch (e) {}

    if (onSaveData) {
      onSaveData(JSON.stringify(updated));
    }
  };

  const handleUndo = () => {
    if (history.length === 0) {
      if (strokes.length > 0) {
        setStrokes([]);
        try {
          channelRef.current?.postMessage({ type: 'whiteboard_strokes', strokes: [] });
        } catch (e) {}
        if (onSaveData) onSaveData(JSON.stringify([]));
      }
      return;
    }
    const previous = history[history.length - 1];
    setHistory(prev => prev.slice(0, -1));
    setStrokes(previous);

    try {
      channelRef.current?.postMessage({ type: 'whiteboard_strokes', strokes: previous });
    } catch (e) {}

    if (onSaveData) {
      onSaveData(JSON.stringify(previous));
    }
  };

  const handleClear = () => {
    if (strokes.length === 0) return;
    if (window.confirm('Clear all whiteboard drawings?')) {
      setHistory(prev => [...prev, strokes]);
      setStrokes([]);

      try {
        channelRef.current?.postMessage({ type: 'whiteboard_strokes', strokes: [] });
      } catch (e) {}

      if (onSaveData) {
        onSaveData(JSON.stringify([]));
      }
    }
  };

  const handleExportImage = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const url = canvas.toDataURL('image/png');
    const a = document.createElement('a');
    a.href = url;
    a.download = `Classroom_Whiteboard_Notes_${new Date().toISOString().slice(0, 10)}.png`;
    a.click();
  };

  return (
    <div className={`flex flex-col h-full bg-slate-900 border border-slate-800 rounded-2xl overflow-hidden shadow-2xl relative select-none ${className}`} id="classroom-whiteboard-root">
      {/* Top Toolbar */}
      <div className="bg-slate-950/90 border-b border-slate-800 px-4 py-2.5 flex flex-wrap items-center justify-between gap-3 text-white z-10 backdrop-blur-md">
        <div className="flex items-center gap-1.5 overflow-x-auto py-1">
          {/* Pen Tool */}
          <button
            type="button"
            onClick={() => setTool('pen')}
            className={`p-2 rounded-lg text-xs font-bold flex items-center gap-1.5 transition-all cursor-pointer ${
              tool === 'pen' ? 'bg-indigo-600 text-white shadow-sm' : 'text-slate-300 hover:bg-slate-800'
            }`}
            title="Pen Tool"
          >
            <Pen className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Pen</span>
          </button>

          {/* Highlighter */}
          <button
            type="button"
            onClick={() => setTool('highlighter')}
            className={`p-2 rounded-lg text-xs font-bold flex items-center gap-1.5 transition-all cursor-pointer ${
              tool === 'highlighter' ? 'bg-amber-600 text-white shadow-sm' : 'text-slate-300 hover:bg-slate-800'
            }`}
            title="Highlighter"
          >
            <Highlighter className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Highlight</span>
          </button>

          {/* Shapes Menu */}
          <div className="flex items-center gap-1 bg-slate-900 p-0.5 rounded-lg border border-slate-800">
            <button
              type="button"
              onClick={() => setTool('line')}
              className={`p-1.5 rounded text-xs transition cursor-pointer ${tool === 'line' ? 'bg-indigo-600 text-white' : 'text-slate-400 hover:text-white'}`}
              title="Line"
            >
              <Minus className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => setTool('arrow')}
              className={`p-1.5 rounded text-xs transition cursor-pointer ${tool === 'arrow' ? 'bg-indigo-600 text-white' : 'text-slate-400 hover:text-white'}`}
              title="Arrow"
            >
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => setTool('rect')}
              className={`p-1.5 rounded text-xs transition cursor-pointer ${tool === 'rect' ? 'bg-indigo-600 text-white' : 'text-slate-400 hover:text-white'}`}
              title="Rectangle"
            >
              <Square className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => setTool('circle')}
              className={`p-1.5 rounded text-xs transition cursor-pointer ${tool === 'circle' ? 'bg-indigo-600 text-white' : 'text-slate-400 hover:text-white'}`}
              title="Circle"
            >
              <Circle className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => setTool('text')}
              className={`p-1.5 rounded text-xs transition cursor-pointer ${tool === 'text' ? 'bg-indigo-600 text-white' : 'text-slate-400 hover:text-white'}`}
              title="Text"
            >
              <Type className="w-3.5 h-3.5" />
            </button>
          </div>

          {/* Eraser */}
          <button
            type="button"
            onClick={() => setTool('eraser')}
            className={`p-2 rounded-lg text-xs font-bold flex items-center gap-1.5 transition-all cursor-pointer ${
              tool === 'eraser' ? 'bg-rose-600 text-white shadow-sm' : 'text-slate-300 hover:bg-slate-800'
            }`}
            title="Eraser"
          >
            <Eraser className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Eraser</span>
          </button>
        </div>

        {/* Colors and Thickness Controls */}
        <div className="flex items-center gap-2">
          {/* Preset Color Swatches */}
          <div className="flex items-center gap-1">
            {PRESET_COLORS.map(c => (
              <button
                key={c}
                type="button"
                onClick={() => setColor(c)}
                className={`w-5 h-5 rounded-full border transition-all cursor-pointer ${
                  color === c ? 'scale-125 border-white ring-2 ring-indigo-500' : 'border-slate-600 hover:scale-110'
                }`}
                style={{ backgroundColor: c }}
                title={`Color: ${c}`}
              />
            ))}
          </div>

          {/* Stroke Width Selector */}
          <select
            value={lineWidth}
            onChange={(e) => setLineWidth(Number(e.target.value))}
            className="bg-slate-900 text-slate-200 border border-slate-700 rounded-lg text-xs px-2 py-1 focus:outline-none cursor-pointer"
            title="Stroke Thickness"
          >
            <option value={2}>Thin (2px)</option>
            <option value={4}>Medium (4px)</option>
            <option value={8}>Thick (8px)</option>
            <option value={14}>Heavy (14px)</option>
          </select>

          {/* Actions: Undo, Clear, Export */}
          <div className="flex items-center gap-1 border-l border-slate-800 pl-2">
            <button
              type="button"
              onClick={handleUndo}
              disabled={strokes.length === 0}
              className="p-1.5 text-slate-300 hover:text-white hover:bg-slate-800 rounded disabled:opacity-30 cursor-pointer transition"
              title="Undo Stroke"
            >
              <RotateCcw className="w-4 h-4" />
            </button>

            {isTeacher && (
              <button
                type="button"
                onClick={handleClear}
                disabled={strokes.length === 0}
                className="p-1.5 text-rose-400 hover:text-rose-300 hover:bg-rose-950/50 rounded disabled:opacity-30 cursor-pointer transition"
                title="Clear Board"
              >
                <Trash2 className="w-4 h-4" />
              </button>
            )}

            <button
              type="button"
              onClick={handleExportImage}
              className="p-1.5 text-emerald-400 hover:text-emerald-300 hover:bg-emerald-950/50 rounded cursor-pointer transition"
              title="Download Notes (PNG)"
            >
              <Download className="w-4 h-4" />
            </button>
          </div>
        </div>
      </div>

      {/* Canvas Drawing Surface */}
      <div ref={containerRef} className="flex-1 w-full h-full relative bg-white cursor-crosshair overflow-hidden touch-none">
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

        {/* Text Input Popup when user clicks with Text Tool */}
        {textInput.show && (
          <div 
            className="absolute z-20 bg-white p-2 rounded-xl shadow-2xl border border-slate-300 flex items-center gap-2 animate-fadeIn"
            style={{ left: Math.min(textInput.x, 300), top: Math.min(textInput.y, 250) }}
          >
            <input
              type="text"
              autoFocus
              value={textInput.text}
              onChange={(e) => setTextInput(prev => ({ ...prev, text: e.target.value }))}
              onKeyDown={(e) => {
                if (e.key === 'Enter') handleAddText();
                if (e.key === 'Escape') setTextInput(prev => ({ ...prev, show: false }));
              }}
              placeholder="Type whiteboard text..."
              className="px-2.5 py-1 text-xs border border-slate-200 rounded-lg text-slate-900 focus:outline-none focus:ring-1 focus:ring-indigo-500 font-sans"
            />
            <button
              type="button"
              onClick={handleAddText}
              className="px-3 py-1 bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold rounded-lg cursor-pointer"
            >
              Add
            </button>
            <button
              type="button"
              onClick={() => setTextInput(prev => ({ ...prev, show: false }))}
              className="px-2 py-1 bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs rounded-lg cursor-pointer"
            >
              ✕
            </button>
          </div>
        )}

        {!isTeacher && (
          <div className="absolute bottom-3 left-3 bg-slate-900/80 backdrop-blur-sm text-slate-300 text-[10px] font-mono px-2.5 py-1 rounded-full border border-slate-700 flex items-center gap-1.5 pointer-events-none">
            <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse"></span>
            <span>Live Interactive Whiteboard (Viewer Mode)</span>
          </div>
        )}
      </div>
    </div>
  );
};

import React, { useRef, useState, useEffect } from 'react';
import { PenTool, Type, Upload, Trash2, Check, X, RotateCcw } from 'lucide-react';

interface SignatureCaptureProps {
  initialSignature?: string;
  onSave: (signatureDataUrl: string) => void;
  onCancel?: () => void;
  title?: string;
}

export default function SignatureCapture({
  initialSignature,
  onSave,
  onCancel,
  title = 'Staff Official Digital Signature'
}: SignatureCaptureProps) {
  const [tab, setTab] = useState<'draw' | 'type' | 'upload'>('draw');
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [isDrawing, setIsDrawing] = useState(false);
  const [hasDrawn, setHasDrawn] = useState(false);
  const [penColor, setPenColor] = useState<'#0f172a' | '#1e3a8a' | '#0369a1'>('#0f172a');
  const [penWidth, setPenWidth] = useState<number>(2.5);

  // Type-to-sign state
  const [typedName, setTypedName] = useState('');
  const [selectedFont, setSelectedFont] = useState<'cursive-1' | 'cursive-2' | 'cursive-3' | 'cursive-4'>('cursive-1');

  // Uploaded signature preview
  const [uploadedImage, setUploadedImage] = useState<string | null>(initialSignature || null);

  // Initialize canvas
  useEffect(() => {
    if (tab !== 'draw') return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    // Set canvas dimensions based on CSS display size for high DPI
    const rect = canvas.getBoundingClientRect();
    const dpr = window.devicePixelRatio || 1;
    canvas.width = rect.width * dpr;
    canvas.height = rect.height * dpr;
    ctx.scale(dpr, dpr);

    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.strokeStyle = penColor;
    ctx.lineWidth = penWidth;

    if (initialSignature && !hasDrawn) {
      const img = new Image();
      img.crossOrigin = 'anonymous';
      img.onload = () => {
        ctx.clearRect(0, 0, rect.width, rect.height);
        ctx.drawImage(img, (rect.width - 200) / 2, (rect.height - 80) / 2, 200, 80);
        setHasDrawn(true);
      };
      img.src = initialSignature;
    }
  }, [tab]);

  // Drawing handlers
  const getCoordinates = (e: React.MouseEvent | React.TouchEvent | MouseEvent | TouchEvent) => {
    const canvas = canvasRef.current;
    if (!canvas) return { x: 0, y: 0 };
    const rect = canvas.getBoundingClientRect();
    if ('touches' in e && e.touches.length > 0) {
      return {
        x: e.touches[0].clientX - rect.left,
        y: e.touches[0].clientY - rect.top
      };
    } else if ('clientX' in e) {
      return {
        x: e.clientX - rect.left,
        y: e.clientY - rect.top
      };
    }
    return { x: 0, y: 0 };
  };

  const startDrawing = (e: React.MouseEvent | React.TouchEvent) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    setIsDrawing(true);
    setHasDrawn(true);
    const { x, y } = getCoordinates(e);

    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.strokeStyle = penColor;
    ctx.lineWidth = penWidth;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
  };

  const draw = (e: React.MouseEvent | React.TouchEvent) => {
    if (!isDrawing) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const { x, y } = getCoordinates(e);
    ctx.lineTo(x, y);
    ctx.stroke();
  };

  const stopDrawing = () => {
    if (!isDrawing) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.closePath();
    setIsDrawing(false);
  };

  const handleClearCanvas = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const rect = canvas.getBoundingClientRect();
    ctx.clearRect(0, 0, rect.width, rect.height);
    setHasDrawn(false);
  };

  // Convert typed name to canvas signature
  const generateTypedSignatureDataUrl = (): string => {
    const tempCanvas = document.createElement('canvas');
    tempCanvas.width = 450;
    tempCanvas.height = 140;
    const ctx = tempCanvas.getContext('2d');
    if (!ctx) return '';

    ctx.clearRect(0, 0, 450, 140);
    ctx.fillStyle = penColor;
    
    let fontStyle = 'italic bold 38px "Brush Script MT", "Caveat", "Segoe Script", cursive';
    if (selectedFont === 'cursive-2') {
      fontStyle = 'italic 34px "Lucida Handwriting", "Dancing Script", cursive';
    } else if (selectedFont === 'cursive-3') {
      fontStyle = 'italic bold 32px "Edwardian Script ITC", "Allura", cursive';
    } else if (selectedFont === 'cursive-4') {
      fontStyle = 'italic 36px "Segoe Print", "Comic Sans MS", cursive';
    }

    ctx.font = fontStyle;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(typedName || 'Staff Signature', 225, 70);

    return tempCanvas.toDataURL('image/png');
  };

  // File Upload
  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = (event) => {
      const img = new Image();
      img.onload = () => {
        const tempCanvas = document.createElement('canvas');
        tempCanvas.width = 400;
        tempCanvas.height = 160;
        const ctx = tempCanvas.getContext('2d');
        if (!ctx) return;

        // Draw and trim/contrast
        ctx.clearRect(0, 0, 400, 160);
        ctx.drawImage(img, 0, 0, 400, 160);
        const dataUrl = tempCanvas.toDataURL('image/png');
        setUploadedImage(dataUrl);
      };
      img.src = event.target?.result as string;
    };
    reader.readAsDataURL(file);
  };

  // Final Save Handler
  const handleConfirmSave = () => {
    if (tab === 'draw') {
      const canvas = canvasRef.current;
      if (!canvas || !hasDrawn) {
        alert('Please draw your signature first on the pad.');
        return;
      }
      const dataUrl = canvas.toDataURL('image/png');
      onSave(dataUrl);
    } else if (tab === 'type') {
      if (!typedName.trim()) {
        alert('Please type your full name to generate a script signature.');
        return;
      }
      const dataUrl = generateTypedSignatureDataUrl();
      onSave(dataUrl);
    } else if (tab === 'upload') {
      if (!uploadedImage) {
        alert('Please select an image file of your signature.');
        return;
      }
      onSave(uploadedImage);
    }
  };

  return (
    <div className="bg-white rounded-2xl border border-slate-200 shadow-xl overflow-hidden p-5 space-y-4 max-w-lg mx-auto">
      {/* Header */}
      <div className="flex items-center justify-between border-b border-slate-100 pb-3">
        <div className="flex items-center gap-2">
          <div className="w-8 h-8 rounded-xl bg-amber-500/10 text-amber-600 flex items-center justify-center font-bold">
            <PenTool className="w-4 h-4" />
          </div>
          <div>
            <h4 className="text-xs font-black text-slate-900 uppercase tracking-wider">{title}</h4>
            <p className="text-[10px] text-slate-500">Sign with mouse/finger, type cursive, or upload an image</p>
          </div>
        </div>
        {onCancel && (
          <button 
            type="button" 
            onClick={onCancel}
            className="text-slate-400 hover:text-slate-700 p-1 rounded-lg transition"
          >
            <X className="w-4 h-4" />
          </button>
        )}
      </div>

      {/* Tabs */}
      <div className="grid grid-cols-3 gap-1.5 p-1 bg-slate-100 rounded-xl text-xs font-bold">
        <button
          type="button"
          onClick={() => setTab('draw')}
          className={`py-1.5 rounded-lg flex items-center justify-center gap-1.5 transition ${
            tab === 'draw' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
          }`}
        >
          <PenTool className="w-3.5 h-3.5" />
          <span>Draw Pad</span>
        </button>

        <button
          type="button"
          onClick={() => setTab('type')}
          className={`py-1.5 rounded-lg flex items-center justify-center gap-1.5 transition ${
            tab === 'type' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
          }`}
        >
          <Type className="w-3.5 h-3.5" />
          <span>Type Name</span>
        </button>

        <button
          type="button"
          onClick={() => setTab('upload')}
          className={`py-1.5 rounded-lg flex items-center justify-center gap-1.5 transition ${
            tab === 'upload' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
          }`}
        >
          <Upload className="w-3.5 h-3.5" />
          <span>Upload File</span>
        </button>
      </div>

      {/* TAB 1: DRAW CANVAS */}
      {tab === 'draw' && (
        <div className="space-y-3">
          <div className="flex items-center justify-between text-[11px]">
            <div className="flex items-center gap-2">
              <span className="text-slate-500 font-bold">Ink Color:</span>
              <button
                type="button"
                onClick={() => setPenColor('#0f172a')}
                className={`w-5 h-5 rounded-full bg-slate-900 border-2 transition ${
                  penColor === '#0f172a' ? 'border-amber-400 scale-110' : 'border-transparent'
                }`}
                title="Black Ink"
              />
              <button
                type="button"
                onClick={() => setPenColor('#1e3a8a')}
                className={`w-5 h-5 rounded-full bg-blue-900 border-2 transition ${
                  penColor === '#1e3a8a' ? 'border-amber-400 scale-110' : 'border-transparent'
                }`}
                title="Navy Blue Ink"
              />
              <button
                type="button"
                onClick={() => setPenColor('#0369a1')}
                className={`w-5 h-5 rounded-full bg-sky-700 border-2 transition ${
                  penColor === '#0369a1' ? 'border-amber-400 scale-110' : 'border-transparent'
                }`}
                title="Royal Blue Ink"
              />
            </div>

            <div className="flex items-center gap-2">
              <span className="text-slate-500 font-bold">Thickness:</span>
              <button
                type="button"
                onClick={() => setPenWidth(1.8)}
                className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                  penWidth === 1.8 ? 'bg-slate-900 text-white' : 'bg-slate-200 text-slate-700'
                }`}
              >
                Fine
              </button>
              <button
                type="button"
                onClick={() => setPenWidth(2.6)}
                className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                  penWidth === 2.6 ? 'bg-slate-900 text-white' : 'bg-slate-200 text-slate-700'
                }`}
              >
                Medium
              </button>
            </div>
          </div>

          {/* Interactive Signature Canvas Box */}
          <div className="relative border-2 border-dashed border-slate-300 rounded-2xl bg-gradient-to-b from-slate-50 to-white overflow-hidden shadow-inner touch-none">
            <canvas
              ref={canvasRef}
              onMouseDown={startDrawing}
              onMouseMove={draw}
              onMouseUp={stopDrawing}
              onMouseLeave={stopDrawing}
              onTouchStart={startDrawing}
              onTouchMove={draw}
              onTouchEnd={stopDrawing}
              className="w-full h-36 cursor-crosshair block"
            />

            {/* Baseline Guide */}
            <div className="absolute left-6 right-6 bottom-7 border-b border-slate-300 pointer-events-none flex items-center justify-between">
              <span className="text-[9px] font-mono text-slate-400 uppercase tracking-widest">Sign on the line</span>
              <span className="text-[9px] font-mono text-slate-400">✖</span>
            </div>

            {!hasDrawn && (
              <div className="absolute inset-0 flex items-center justify-center pointer-events-none text-slate-400 text-xs font-semibold">
                Draw your signature here with touch or mouse
              </div>
            )}
          </div>

          <div className="flex justify-end">
            <button
              type="button"
              onClick={handleClearCanvas}
              className="text-xs text-rose-600 hover:text-rose-700 font-bold flex items-center gap-1.5 px-3 py-1.5 rounded-lg hover:bg-rose-50 transition"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Clear Pad</span>
            </button>
          </div>
        </div>
      )}

      {/* TAB 2: TYPE NAME */}
      {tab === 'type' && (
        <div className="space-y-3">
          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1">
              Type your Full Name / Initials:
            </label>
            <input
              type="text"
              value={typedName}
              onChange={(e) => setTypedName(e.target.value)}
              placeholder="e.g. Anthony Adebayo"
              className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-semibold focus:bg-white focus:border-amber-500 outline-hidden"
            />
          </div>

          <div>
            <span className="block text-xs font-bold text-slate-700 mb-2">
              Select Script Calligraphy Style:
            </span>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setSelectedFont('cursive-1')}
                className={`p-3 rounded-xl border text-center transition ${
                  selectedFont === 'cursive-1'
                    ? 'border-amber-500 bg-amber-50/50 shadow-xs'
                    : 'border-slate-200 bg-white hover:border-slate-300'
                }`}
              >
                <span className="font-serif italic text-base block text-slate-900">
                  {typedName || 'Style 1 Script'}
                </span>
                <span className="text-[9px] font-mono text-slate-400 uppercase mt-1 block">Classic Brush</span>
              </button>

              <button
                type="button"
                onClick={() => setSelectedFont('cursive-2')}
                className={`p-3 rounded-xl border text-center transition ${
                  selectedFont === 'cursive-2'
                    ? 'border-amber-500 bg-amber-50/50 shadow-xs'
                    : 'border-slate-200 bg-white hover:border-slate-300'
                }`}
              >
                <span className="italic text-base block text-slate-900 font-sans tracking-wide">
                  {typedName || 'Style 2 Script'}
                </span>
                <span className="text-[9px] font-mono text-slate-400 uppercase mt-1 block">Formal Flow</span>
              </button>

              <button
                type="button"
                onClick={() => setSelectedFont('cursive-3')}
                className={`p-3 rounded-xl border text-center transition ${
                  selectedFont === 'cursive-3'
                    ? 'border-amber-500 bg-amber-50/50 shadow-xs'
                    : 'border-slate-200 bg-white hover:border-slate-300'
                }`}
              >
                <span className="font-serif italic font-bold text-base block text-slate-900">
                  {typedName || 'Style 3 Script'}
                </span>
                <span className="text-[9px] font-mono text-slate-400 uppercase mt-1 block">Executive Elegance</span>
              </button>

              <button
                type="button"
                onClick={() => setSelectedFont('cursive-4')}
                className={`p-3 rounded-xl border text-center transition ${
                  selectedFont === 'cursive-4'
                    ? 'border-amber-500 bg-amber-50/50 shadow-xs'
                    : 'border-slate-200 bg-white hover:border-slate-300'
                }`}
              >
                <span className="italic text-base block text-slate-900 font-mono">
                  {typedName || 'Style 4 Script'}
                </span>
                <span className="text-[9px] font-mono text-slate-400 uppercase mt-1 block">Modern Signature</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* TAB 3: UPLOAD FILE */}
      {tab === 'upload' && (
        <div className="space-y-3">
          <div className="border-2 border-dashed border-slate-300 rounded-2xl p-4 bg-slate-50 text-center space-y-2">
            {uploadedImage ? (
              <div className="space-y-2">
                <img 
                  src={uploadedImage} 
                  alt="Uploaded Signature" 
                  className="max-h-24 max-w-full mx-auto object-contain bg-white border rounded-xl p-2 shadow-xs"
                />
                <button
                  type="button"
                  onClick={() => setUploadedImage(null)}
                  className="text-xs text-rose-600 font-bold hover:underline"
                >
                  Remove & Choose Another
                </button>
              </div>
            ) : (
              <div>
                <Upload className="w-8 h-8 text-slate-400 mx-auto mb-1" />
                <p className="text-xs font-bold text-slate-800">Upload photo or scan of your signature</p>
                <p className="text-[10px] text-slate-500">Supports PNG, JPG, or JPEG on white paper</p>
                <label className="inline-block mt-2 px-4 py-2 bg-slate-900 hover:bg-slate-800 text-white font-bold text-xs rounded-xl cursor-pointer shadow-xs transition">
                  Browse File
                  <input
                    type="file"
                    accept="image/*"
                    onChange={handleFileUpload}
                    className="hidden"
                  />
                </label>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Footer Controls */}
      <div className="flex items-center justify-between pt-2 border-t border-slate-100">
        <div className="text-[10px] text-slate-400 font-medium">
          ✓ Applies automatically to Front and Back of your ID Badge
        </div>
        <div className="flex items-center gap-2">
          {onCancel && (
            <button
              type="button"
              onClick={onCancel}
              className="px-3.5 py-2 text-xs font-bold text-slate-600 hover:text-slate-900 rounded-xl hover:bg-slate-100 transition"
            >
              Cancel
            </button>
          )}
          <button
            type="button"
            onClick={handleConfirmSave}
            className="px-5 py-2 bg-amber-500 hover:bg-amber-400 text-slate-950 font-black text-xs rounded-xl flex items-center gap-1.5 shadow-xs transition cursor-pointer"
          >
            <Check className="w-4 h-4" />
            <span>Apply Signature</span>
          </button>
        </div>
      </div>
    </div>
  );
}

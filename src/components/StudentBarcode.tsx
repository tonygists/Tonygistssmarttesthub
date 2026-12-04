import React, { useEffect, useRef } from 'react';
import JsBarcode from 'jsbarcode';

interface StudentBarcodeProps {
  value: string;
  className?: string;
  height?: number;
  hideText?: boolean;
}

export const StudentBarcode: React.FC<StudentBarcodeProps> = ({ 
  value, 
  className = '', 
  height = 40,
  hideText = false 
}) => {
  const svgRef = useRef<SVGSVGElement>(null);

  useEffect(() => {
    if (svgRef.current && value) {
      try {
        // Detect if the value contains characters incompatible with standard CODE39
        // CODE39 only supports uppercase letters, numbers, spaces, and: - . $ / + %
        const canUseCode39 = /^[A-Z0-9\-\.\ \$\/\+\%]+$/.test(value);
        const format = canUseCode39 ? 'CODE39' : 'CODE128';

        JsBarcode(svgRef.current, value, {
          format: format,
          width: 1.8,          // Standard clean bar width for clear camera pick up
          height: height,      // Decent bar height for quick line alignment by scanner
          displayValue: false, // We render the clean raw text label below ourselves
          margin: 0,          // No default margin, we style it in Tailwind
          background: 'transparent',
          lineColor: '#0f172a', // slate-900 / High-contrast dark lines
        });
      } catch (err) {
        console.error("Error generating standard barcode via JsBarcode:", err);
      }
    }
  }, [value, height]);

  return (
    <div className={`p-1.5 bg-neutral-50/50 border border-neutral-200 rounded-xl flex flex-col items-center justify-center overflow-hidden ${className}`}>
      {/* Barcode high-fidelity SVG graphics container */}
      <div className="w-full bg-white border border-neutral-100 rounded px-2 py-1 flex items-center justify-center select-none overflow-hidden">
        <svg
          ref={svgRef}
          className="w-full h-auto text-neutral-900"
          style={{ maxHeight: `${height}px` }}
        />
      </div>
      {/* Raw representation text below standard barcode */}
      {!hideText && (
        <span className="text-[7.5px] sm:text-[8px] font-mono font-bold tracking-wider text-neutral-600 mt-0.5 select-none text-center block">
          *{value}*
        </span>
      )}
    </div>
  );
};

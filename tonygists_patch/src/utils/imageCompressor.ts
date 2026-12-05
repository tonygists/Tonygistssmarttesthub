/**
 * Utility for client-side image compression and photo upload handling.
 * Supports file uploads from phone gallery or direct phone camera capture.
 */

export interface CompressionOptions {
  maxWidth?: number;
  maxHeight?: number;
  quality?: number; // 0.1 to 1.0
  maxSizeBytes?: number; // e.g. 500 * 1024 for 500KB
  format?: 'image/jpeg' | 'image/png' | 'image/webp';
}

/**
 * Compresses an image File using HTML5 Canvas and returns a Base64 Data URL string.
 */
export async function compressAndFormatImage(
  file: File,
  options: CompressionOptions = {}
): Promise<string> {
  const {
    maxWidth = 600,
    maxHeight = 600,
    quality = 0.82
  } = options;

  // 1. Format validation
  const validTypes = ['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'image/svg+xml'];
  if (!validTypes.includes(file.type.toLowerCase())) {
    throw new Error('Unsupported file format. Please select a JPEG, PNG, WEBP, or GIF image.');
  }

  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Failed to read image file.'));
    reader.onload = (e) => {
      const img = new Image();
      img.onerror = () => reject(new Error('Failed to load image element.'));
      img.onload = () => {
        let width = img.width;
        let height = img.height;

        // Calculate aspect ratio maintained dimensions
        if (width > maxWidth) {
          height = Math.round((height * maxWidth) / width);
          width = maxWidth;
        }
        if (height > maxHeight) {
          width = Math.round((width * maxHeight) / height);
          height = maxHeight;
        }

        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;

        const ctx = canvas.getContext('2d');
        if (!ctx) {
          reject(new Error('Failed to get 2D canvas context.'));
          return;
        }

        // Draw image on white background (prevents transparent PNGs becoming black background on JPEG convert)
        ctx.fillStyle = '#FFFFFF';
        ctx.fillRect(0, 0, width, height);
        ctx.drawImage(img, 0, 0, width, height);

        // Convert to lightweight high-quality JPEG Data URL
        const dataUrl = canvas.toDataURL('image/jpeg', quality);
        resolve(dataUrl);
      };
      img.src = e.target?.result as string;
    };
    reader.readAsDataURL(file);
  });
}

/**
 * Helper to generate unique Staff Registration Number format.
 * Format e.g.: TG/STF/2026/000001 or STF-2026-X82F
 */
export function generateStaffIdNumber(sequenceNum?: number): string {
  const year = new Date().getFullYear();
  if (sequenceNum !== undefined && sequenceNum > 0) {
    const padded = String(sequenceNum).padStart(6, '0');
    return `TG/STF/${year}/${padded}`;
  }
  const randomSixDigits = Math.floor(100000 + Math.random() * 900000);
  return `TG/STF/${year}/${randomSixDigits}`;
}

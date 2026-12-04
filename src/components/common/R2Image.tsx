import React from 'react';
import { useR2PresignedUrl } from '../../services/r2-url-resolver';

interface R2ImageProps extends React.ImgHTMLAttributes<HTMLImageElement> {
  src?: string;
  fallbackSrc?: string;
}

/**
 * Image component that automatically resolves direct Cloudflare R2 presigned URLs,
 * ensuring file bytes are retrieved directly from Cloudflare R2 without routing through Google Cloud.
 */
export const R2Image: React.FC<R2ImageProps> = ({ src, fallbackSrc, alt, className, ...props }) => {
  const directR2Url = useR2PresignedUrl(src, fallbackSrc);

  return (
    <img
      src={directR2Url || fallbackSrc || ''}
      alt={alt || ''}
      className={className}
      onError={(e) => {
        if (fallbackSrc && (e.currentTarget.src !== fallbackSrc)) {
          e.currentTarget.src = fallbackSrc;
        }
      }}
      {...props}
    />
  );
};
export default R2Image;

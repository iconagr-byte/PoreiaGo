import {
  officeLogoFrameStyle,
  officeLogoImgStyle,
} from '../../lib/branding/officeBrand.js';
import '../../styles/office-logo-frame.css';

/**
 * Framed office logo — honors size, zoom, shape, fit, padding, and background.
 */
export default function OfficeLogoMark({
  src,
  alt = '',
  appearance = {},
  compact = false,
  heightPx,
  maxWidthPx,
  maxHeightPx,
  className = '',
  imgClassName = '',
  onError,
}) {
  if (!src) return null;
  const opts = { compact, heightPx, maxWidthPx, maxHeightPx };
  return (
    <span
      className={`office-logo-frame${compact ? ' office-logo-frame--compact' : ''}${
        className ? ` ${className}` : ''
      }`}
      style={officeLogoFrameStyle(appearance, opts)}
    >
      <img
        src={src}
        alt={alt}
        className={`office-logo-frame__img${imgClassName ? ` ${imgClassName}` : ''}`}
        style={officeLogoImgStyle(appearance, opts)}
        onError={onError}
      />
    </span>
  );
}

import React from 'react';

interface BrandLogoProps {
  className?: string;
}

/**
 * Custom civic emblem combining a microphone (citizen voice),
 * connected citizen nodes (community), and a civic bridge arch (PrajaSetu).
 */
export const BrandLogo: React.FC<BrandLogoProps> = ({ className = 'w-8 h-8' }) => {
  return (
    <svg
      viewBox="0 0 36 36"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-hidden="true"
    >
      <rect width="36" height="36" rx="8" fill="#102A43" />
      {/* Civic bridge arch */}
      <path
        d="M6 26C9.5 19.5 26.5 19.5 30 26"
        stroke="#0D9488"
        strokeWidth="2.2"
        strokeLinecap="round"
      />
      <path d="M5 26.5H31" stroke="#F8FAFC" strokeWidth="1.6" strokeLinecap="round" strokeOpacity="0.85" />
      {/* Connected people nodes on bridge flanks */}
      <circle cx="9.5" cy="17.5" r="2" fill="#F59E0B" />
      <circle cx="26.5" cy="17.5" r="2" fill="#F59E0B" />
      <path
        d="M9.5 19.5V23.2M26.5 19.5V23.2"
        stroke="#F59E0B"
        strokeWidth="1.5"
        strokeLinecap="round"
      />
      {/* Central microphone */}
      <rect x="15" y="7.5" width="6" height="9.5" rx="3" fill="#FFFFFF" />
      <path
        d="M12.5 13.8C12.5 16.8376 14.9624 19.3 18 19.3C21.0376 19.3 23.5 16.8376 23.5 13.8"
        stroke="#F59E0B"
        strokeWidth="1.8"
        strokeLinecap="round"
      />
      <path d="M18 19.3V22.2" stroke="#FFFFFF" strokeWidth="1.8" strokeLinecap="round" />
    </svg>
  );
};

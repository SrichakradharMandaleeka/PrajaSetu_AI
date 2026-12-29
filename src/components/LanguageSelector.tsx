import React from 'react';
import { LanguageMode } from '../types';

interface LanguageSelectorProps {
  value: LanguageMode;
  onChange: (lang: LanguageMode) => void;
}

const OPTIONS: Array<{ id: LanguageMode; label: string }> = [
  { id: 'telugu', label: 'తెలుగు' },
  { id: 'tenglish', label: 'Tenglish' },
  { id: 'english', label: 'English' },
];

export const LanguageSelector: React.FC<LanguageSelectorProps> = ({ value, onChange }) => {
  return (
    <div
      role="radiogroup"
      aria-label="Select preferred language"
      className="inline-flex items-center p-1 bg-slate-200/80 rounded-lg"
    >
      {OPTIONS.map((option) => {
        const selected = value === option.id;
        return (
          <button
            key={option.id}
            type="button"
            role="radio"
            aria-checked={selected}
            onClick={() => onChange(option.id)}
            className={`px-4 py-2 text-sm font-medium rounded-md whitespace-nowrap shrink-0 transition-all focus:outline-none focus-visible:ring-2 focus-visible:ring-[#102A43] ${
              selected
                ? 'bg-white text-[#102A43] shadow-xs font-semibold'
                : 'text-slate-600 hover:text-[#102A43]'
            }`}
          >
            {option.label}
          </button>
        );
      })}
    </div>
  );
};

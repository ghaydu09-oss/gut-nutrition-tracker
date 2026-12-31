import type { BristolType } from '../db/types';

export interface BristolMeta {
  type: BristolType;
  label: string;
  shortDesc: string;
  category: 'hard' | 'ideal' | 'loose';
  categoryLabel: string;
  dotColor: string;
  badgeBg: string;
  badgeText: string;
  borderActive: string;
}

export const SYMPTOM_TAGS = [
  'Straining',
  'Bloating',
  'Incomplete',
  'Abdominal Pain',
  'Gas',
  'Easy / Complete',
] as const;

export const BRISTOL_SCALE: BristolMeta[] = [
  {
    type: 1,
    label: 'Separate hard lumps',
    shortDesc: 'Hard to pass (like nuts)',
    category: 'hard',
    categoryLabel: 'Constipated',
    dotColor: '#dc2626',
    badgeBg: 'bg-red-50',
    badgeText: 'text-red-700',
    borderActive: 'border-red-500 ring-2 ring-red-200 bg-red-50/70',
  },
  {
    type: 2,
    label: 'Lumpy & sausage-like',
    shortDesc: 'Firm, hard to pass',
    category: 'hard',
    categoryLabel: 'Constipated',
    dotColor: '#ea580c',
    badgeBg: 'bg-orange-50',
    badgeText: 'text-orange-700',
    borderActive: 'border-orange-500 ring-2 ring-orange-200 bg-orange-50/70',
  },
  {
    type: 3,
    label: 'Cracked sausage',
    shortDesc: 'Normal with surface cracks',
    category: 'ideal',
    categoryLabel: 'Ideal',
    dotColor: '#059669',
    badgeBg: 'bg-emerald-50',
    badgeText: 'text-emerald-700',
    borderActive: 'border-emerald-500 ring-2 ring-emerald-200 bg-emerald-50/70',
  },
  {
    type: 4,
    label: 'Smooth & soft',
    shortDesc: 'Ideal, easy to pass',
    category: 'ideal',
    categoryLabel: 'Ideal',
    dotColor: '#0d9488',
    badgeBg: 'bg-teal-50',
    badgeText: 'text-teal-700',
    borderActive: 'border-teal-500 ring-2 ring-teal-200 bg-teal-50/70',
  },
  {
    type: 5,
    label: 'Soft blobs',
    shortDesc: 'Clear-cut edges, easy',
    category: 'loose',
    categoryLabel: 'Loose',
    dotColor: '#0284c7',
    badgeBg: 'bg-sky-50',
    badgeText: 'text-sky-700',
    borderActive: 'border-sky-500 ring-2 ring-sky-200 bg-sky-50/70',
  },
  {
    type: 6,
    label: 'Mushy / fluffy',
    shortDesc: 'Ragged edges, soft',
    category: 'loose',
    categoryLabel: 'Loose',
    dotColor: '#2563eb',
    badgeBg: 'bg-blue-50',
    badgeText: 'text-blue-700',
    borderActive: 'border-blue-500 ring-2 ring-blue-200 bg-blue-50/70',
  },
  {
    type: 7,
    label: 'Watery / liquid',
    shortDesc: 'No solid pieces',
    category: 'loose',
    categoryLabel: 'Diarrhea',
    dotColor: '#4f46e5',
    badgeBg: 'bg-indigo-50',
    badgeText: 'text-indigo-700',
    borderActive: 'border-indigo-500 ring-2 ring-indigo-200 bg-indigo-50/70',
  },
];

export function getBristolInfo(type: BristolType): BristolMeta {
  return BRISTOL_SCALE.find((b) => b.type === type) ?? BRISTOL_SCALE[3];
}

export function BristolSvg({
  type,
  className = 'w-12 h-8',
}: {
  type: BristolType;
  className?: string;
}) {
  const fill =
    type <= 2 ? '#92400e' : type <= 4 ? '#78350f' : type <= 6 ? '#a16207' : '#ca8a04';
  const stroke = type <= 2 ? '#451a03' : '#713f12';

  switch (type) {
    case 1:
      return (
        <svg viewBox="0 0 64 40" className={className} aria-hidden="true">
          <circle cx="15" cy="15" r="6" fill={fill} stroke={stroke} strokeWidth="1.5" />
          <circle cx="31" cy="12" r="5.5" fill={fill} stroke={stroke} strokeWidth="1.5" />
          <circle cx="47" cy="17" r="6" fill={fill} stroke={stroke} strokeWidth="1.5" />
          <circle cx="24" cy="28" r="5.5" fill={fill} stroke={stroke} strokeWidth="1.5" />
          <circle cx="40" cy="29" r="5" fill={fill} stroke={stroke} strokeWidth="1.5" />
        </svg>
      );
    case 2:
      return (
        <svg viewBox="0 0 64 40" className={className} aria-hidden="true">
          <circle cx="15" cy="21" r="8" fill={fill} stroke={stroke} strokeWidth="1.5" />
          <circle cx="26" cy="18" r="8.5" fill={fill} stroke={stroke} strokeWidth="1.5" />
          <circle cx="38" cy="21" r="8.5" fill={fill} stroke={stroke} strokeWidth="1.5" />
          <circle cx="49" cy="19" r="7.5" fill={fill} stroke={stroke} strokeWidth="1.5" />
        </svg>
      );
    case 3:
      return (
        <svg viewBox="0 0 64 40" className={className} aria-hidden="true">
          <rect x="8" y="12" width="48" height="16" rx="8" fill={fill} stroke={stroke} strokeWidth="1.5" />
          <path d="M20 12 L22 19 L19 25" stroke={stroke} strokeWidth="1.5" fill="none" strokeLinecap="round" />
          <path d="M33 13 L31 20 L35 27" stroke={stroke} strokeWidth="1.5" fill="none" strokeLinecap="round" />
          <path d="M45 14 L43 21" stroke={stroke} strokeWidth="1.5" fill="none" strokeLinecap="round" />
        </svg>
      );
    case 4:
      return (
        <svg viewBox="0 0 64 40" className={className} aria-hidden="true">
          <path
            d="M10 24 C16 14, 28 14, 34 20 C40 26, 48 24, 54 16"
            stroke={fill}
            strokeWidth="12"
            strokeLinecap="round"
            fill="none"
          />
          <path
            d="M12 22 C18 15, 27 15, 33 20"
            stroke="#b45309"
            strokeOpacity="0.45"
            strokeWidth="3"
            strokeLinecap="round"
            fill="none"
          />
        </svg>
      );
    case 5:
      return (
        <svg viewBox="0 0 64 40" className={className} aria-hidden="true">
          <ellipse cx="18" cy="18" rx="9" ry="7" fill={fill} stroke={stroke} strokeWidth="1.2" />
          <ellipse cx="42" cy="14" rx="10" ry="6.5" fill={fill} stroke={stroke} strokeWidth="1.2" />
          <ellipse cx="32" cy="28" rx="10" ry="6" fill={fill} stroke={stroke} strokeWidth="1.2" />
        </svg>
      );
    case 6:
      return (
        <svg viewBox="0 0 64 40" className={className} aria-hidden="true">
          <path
            d="M10 22 C12 13, 21 10, 27 15 C31 9, 43 11, 46 18 C54 17, 56 26, 49 29 C43 32, 34 29, 28 31 C19 33, 9 29, 10 22 Z"
            fill={fill}
            fillOpacity="0.88"
            stroke={stroke}
            strokeWidth="1.2"
          />
          <circle cx="14" cy="13" r="2.2" fill={fill} />
          <circle cx="51" cy="12" r="2" fill={fill} />
        </svg>
      );
    case 7:
      return (
        <svg viewBox="0 0 64 40" className={className} aria-hidden="true">
          <path
            d="M8 24 Q16 14 24 22 T40 20 T56 24 L56 30 Q40 35 24 32 T8 30 Z"
            fill={fill}
            fillOpacity="0.72"
            stroke={stroke}
            strokeWidth="1.2"
          />
          <circle cx="18" cy="13" r="2.2" fill={fill} fillOpacity="0.75" />
          <circle cx="34" cy="10" r="1.8" fill={fill} fillOpacity="0.75" />
          <circle cx="48" cy="13" r="2.3" fill={fill} fillOpacity="0.75" />
        </svg>
      );
  }
}

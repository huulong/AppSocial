import React from 'react';
import { PublicProfile } from '../types/social';
import { Avatar } from './Avatar';

interface MentionAutocompleteProps {
  query: string;
  profiles: PublicProfile[];
  currentUserId: string;
  onSelect: (profile: PublicProfile) => void;
  position?: 'top' | 'bottom';
}

export function MentionAutocomplete({
  query,
  profiles,
  currentUserId,
  onSelect,
  position = 'bottom',
}: MentionAutocompleteProps) {
  const q = query.trim().toLowerCase();
  const matches = profiles
    .filter((p) => p.uid !== currentUserId)
    .filter((p) => {
      if (!q) return true;
      return (
        p.displayName.toLowerCase().includes(q) ||
        p.handle.toLowerCase().includes(q)
      );
    })
    .slice(0, 6);

  if (matches.length === 0) return null;

  return (
    <div
      role="listbox"
      aria-label="Gợi ý gắn thẻ người dùng"
      className={`absolute left-0 right-0 sm:w-72 z-30 bg-white dark:bg-slate-800 rounded-xl border border-slate-200 dark:border-slate-700 shadow-lg py-1.5 max-h-56 overflow-y-auto ${
        position === 'top' ? 'bottom-full mb-1.5' : 'top-full mt-1.5'
      }`}
    >
      <div className="px-3 py-1 text-[11px] font-semibold text-slate-400 dark:text-slate-500">
        Gắn thẻ thành viên
      </div>
      {matches.map((p) => (
        <button
          key={p.uid}
          type="button"
          onMouseDown={(e) => {
            e.preventDefault();
            onSelect(p);
          }}
          className="w-full px-3 py-2 flex items-center gap-2.5 hover:bg-slate-50 dark:hover:bg-slate-700/60 text-left cursor-pointer"
        >
          <Avatar src={p.avatarUrl} name={p.displayName} size="sm" />
          <div className="min-w-0">
            <div className="text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">
              {p.displayName}
            </div>
            <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
              @{p.handle}
            </div>
          </div>
        </button>
      ))}
    </div>
  );
}

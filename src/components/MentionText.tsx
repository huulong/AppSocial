import React from 'react';
import { PublicProfile } from '../types/social';

interface MentionTextProps {
  text: string;
  profiles: PublicProfile[];
  onSelectProfile: (uid: string) => void;
  className?: string;
}

export function extractMentionedUids(
  text: string,
  profiles: PublicProfile[]
): string[] {
  if (!text.includes('@') || profiles.length === 0) return [];
  const lowerText = text.toLowerCase();
  const found: string[] = [];

  for (const p of profiles) {
    const byName = `@${p.displayName.toLowerCase()}`;
    const byHandle = `@${p.handle.toLowerCase()}`;
    if (lowerText.includes(byName) || lowerText.includes(byHandle)) {
      if (!found.includes(p.uid)) {
        found.push(p.uid);
      }
    }
    if (found.length >= 10) break;
  }

  return found;
}

export function getActiveMentionQuery(
  text: string,
  cursorIndex: number
): { start: number; query: string } | null {
  const safeCursor = Math.max(0, Math.min(cursorIndex, text.length));
  const before = text.slice(0, safeCursor);
  const atIndex = before.lastIndexOf('@');
  if (atIndex === -1) return null;

  if (atIndex > 0 && !/\s/.test(before.charAt(atIndex - 1))) {
    return null;
  }

  const fragment = before.slice(atIndex + 1);
  if (fragment.includes('\n') || fragment.length > 28) {
    return null;
  }

  return { start: atIndex, query: fragment };
}

export function MentionText({
  text,
  profiles,
  onSelectProfile,
  className = '',
}: MentionTextProps) {
  if (!text.includes('@') || profiles.length === 0) {
    return <span className={className}>{text}</span>;
  }

  const tokens: { label: string; uid: string }[] = [];
  for (const p of profiles) {
    if (p.displayName) {
      tokens.push({ label: `@${p.displayName}`, uid: p.uid });
    }
    if (p.handle) {
      tokens.push({ label: `@${p.handle}`, uid: p.uid });
    }
  }
  tokens.sort((a, b) => b.label.length - a.label.length);

  const nodes: React.ReactNode[] = [];
  const lower = text.toLowerCase();
  let idx = 0;

  while (idx < text.length) {
    if (text.charAt(idx) === '@') {
      let matched: { label: string; uid: string } | null = null;
      for (const t of tokens) {
        if (lower.startsWith(t.label.toLowerCase(), idx)) {
          const nextChar = text.charAt(idx + t.label.length);
          if (!nextChar || /[\s.,!?:;()[\]"']/.test(nextChar)) {
            matched = t;
            break;
          }
        }
      }

      if (matched) {
        const displaySlice = text.slice(idx, idx + matched.label.length);
        const targetUid = matched.uid;
        nodes.push(
          <button
            key={`m_${idx}_${targetUid}`}
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onSelectProfile(targetUid);
            }}
            className="text-[#0066D6] dark:text-sky-400 font-semibold hover:underline cursor-pointer inline"
          >
            {displaySlice}
          </button>
        );
        idx += matched.label.length;
        continue;
      }
    }

    const nextAt = text.indexOf('@', idx + 1);
    const end = nextAt === -1 ? text.length : nextAt;
    nodes.push(text.slice(idx, end));
    idx = end;
  }

  return <span className={className}>{nodes}</span>;
}

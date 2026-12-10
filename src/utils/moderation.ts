const BLOCKED_KEYWORDS = [
  'lừa đảo',
  'lua dao',
  'web sex',
  'cá độ',
  'ca do',
  'tín dụng đen',
  'tin dung den',
];

export function containsBlockedKeywords(text: string): boolean {
  const normalized = text.trim().toLowerCase();
  if (!normalized) return false;
  return BLOCKED_KEYWORDS.some((kw) => normalized.includes(kw));
}

export function extractHashtags(text: string): string[] {
  if (!text) return [];
  const matches = text.match(/#[\p{L}\p{N}_]{2,32}/gu) || [];
  return Array.from(new Set(matches.map((tag) => tag.toLowerCase()))).slice(
    0,
    10
  );
}

export function formatExportFilename(uid: string): string {
  const datePart = new Date().toISOString().slice(0, 10);
  return `socialapp-data-${uid.slice(0, 8)}-${datePart}.json`;
}

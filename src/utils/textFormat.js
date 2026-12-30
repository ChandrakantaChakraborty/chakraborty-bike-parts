export function toTitleCase(rawValue) {
  const str = String(rawValue ?? '');
  const trimmed = str.trim();
  if (!trimmed) return '';

  return trimmed
    .replace(/\s+/g, ' ')
    .split(' ')
    .map((word) => {
      if (!word) return '';
      const firstChar = word.charAt(0);
      const restChars = word.slice(1);
      if (firstChar.toUpperCase() === firstChar.toLowerCase()) {
        return word;
      }
      return firstChar.toUpperCase() + restChars.toLowerCase();
    })
    .join(' ');
}

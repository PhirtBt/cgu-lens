/**
 * Construction d'expressions régulières sûres pour le français.
 *
 * En JavaScript, `\b` et `\w` ne connaissent que l'ASCII, même avec le drapeau `u` :
 * « publicités » ne correspond pas à `publicit\w*\b`. `rx()` réécrit donc la source :
 * - `\w` devient une classe Unicode (lettres, chiffres, souligné) ;
 * - `\b` devient une frontière de mot Unicode.
 */
const WORD_CLASS_BODY = '\\p{L}\\p{N}_';
const UNICODE_BOUNDARY =
  '(?:(?<![\\p{L}\\p{N}_])(?=[\\p{L}\\p{N}_])|(?<=[\\p{L}\\p{N}_])(?![\\p{L}\\p{N}_]))';

/** Réécrit `\w` et `\b` hors et dans les classes de caractères. */
export function unicodeSource(source: string): string {
  let out = '';
  let inClass = false;
  for (let i = 0; i < source.length; i++) {
    const char = source.charAt(i);
    if (char === '\\') {
      const next = source.charAt(i + 1);
      if (next === 'w') out += inClass ? WORD_CLASS_BODY : `[${WORD_CLASS_BODY}]`;
      else if (next === 'b' && !inClass) out += UNICODE_BOUNDARY;
      else out += char + next;
      i++;
      continue;
    }
    if (char === '[' && !inClass) inClass = true;
    else if (char === ']' && inClass) inClass = false;
    out += char;
  }
  return out;
}

export function rx(source: string, flags = 'iu'): RegExp {
  const withFlags = flags.includes('u') ? flags : `${flags}u`;
  return new RegExp(unicodeSource(source), withFlags);
}

/** Variante sensible à la casse (sigles comme « IA », « AI », « UE »). */
export function rxCase(source: string): RegExp {
  return rx(source, 'u');
}

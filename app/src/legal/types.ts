/** A run of text in a legal document (built by scripts/build-legal.mjs). */
export type LegalSpan = { s: string; b?: true; href?: string };

export type LegalBlock =
  | { t: 'h1' | 'h2' | 'h3' | 'p'; text: LegalSpan[] }
  | { t: 'ul'; items: LegalSpan[][] }
  | { t: 'ol'; items: LegalSpan[][]; start?: number }
  | { t: 'table'; head: LegalSpan[][]; rows: LegalSpan[][][] }
  | { t: 'hr' };

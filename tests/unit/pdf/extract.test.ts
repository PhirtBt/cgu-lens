import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';
import { describe, expect, it } from 'vitest';
import { analyzeDocument } from '../../../src/analyzer/analyze';
import { buildDocument } from '../../../src/analyzer/text';
import { extractPdf, pageBlocks } from '../../../src/pdf/extract';

const PDF_DIR = join(import.meta.dirname, '..', '..', 'fixtures', 'pdf');

function fixture(name: string): Uint8Array {
  return new Uint8Array(readFileSync(join(PDF_DIR, name)));
}

describe('regroupement du texte d’une page', () => {
  it('assemble les lignes en paragraphes selon l’interligne', () => {
    const item = (str: string, y: number, hasEOL = true) => ({
      str,
      dir: 'ltr',
      transform: [10, 0, 0, 10, 50, y],
      width: 100,
      height: 10,
      fontName: 'f1',
      hasEOL,
    });
    const blocks = pageBlocks(
      [
        item('Article 1 ', 700, false),
        item('Objet', 700),
        item('Les présentes conditions', 680),
        item('régissent le service.', 668),
        { type: 'beginMarkedContent' },
        item('Article 2 Données', 630),
      ],
      4,
    );
    expect(blocks).toEqual([
      { text: 'Article 1 Objet', page: 4 },
      { text: 'Les présentes conditions régissent le service.', page: 4 },
      { text: 'Article 2 Données', page: 4 },
    ]);
  });
});

describe('extraction PDF (pdf.js local)', () => {
  it('lit un PDF texte, numérote les pages et permet des citations exactes', async () => {
    const result = await extractPdf(pdfjs, fixture('en-github-terms.pdf'));
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.pageCount).toBeGreaterThan(5);
    expect(result.pagesRead).toBe(result.pageCount);
    expect(result.truncated).toBe(false);
    expect(result.pagesWithoutText).toEqual([]);
    expect(result.title).toBe('GitHub Terms of Service - GitHub Docs');
    expect(result.blocks.some((b) => b.text.startsWith('Thank you for using GitHub!'))).toBe(true);
    expect(result.blocks.every((b) => b.page !== undefined && b.page >= 1)).toBe(true);

    const doc = buildDocument(result.blocks, {
      url: 'https://exemple.invalid/terms.pdf',
      title: result.title ?? '',
      kind: 'pdf',
      pageCount: result.pageCount,
    });
    const analysis = analyzeDocument(doc);
    expect(analysis.ok).toBe(true);
    expect(analysis.findings.length).toBeGreaterThan(5);
    for (const finding of analysis.findings) {
      expect(doc.text.slice(finding.start, finding.end)).toBe(finding.quote);
      expect(finding.page).toBeGreaterThanOrEqual(1);
      expect(finding.page).toBeLessThanOrEqual(result.pageCount);
    }
  });

  it('lit un PDF en français', async () => {
    const result = await extractPdf(pdfjs, fixture('fr-ngc-cgu.pdf'));
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const text = result.blocks.map((b) => b.text).join(' ');
    expect(text).toContain('Les présentes conditions générales d');
  });

  it('PDF chiffré : demande un mot de passe et ne lit rien sans lui', async () => {
    expect(await extractPdf(pdfjs, fixture('fr-ngc-cgu-password.pdf'))).toEqual({
      ok: false,
      error: 'pdf-password',
      wrongPassword: false,
    });
    expect(
      await extractPdf(pdfjs, fixture('fr-ngc-cgu-password.pdf'), { password: 'mauvais' }),
    ).toEqual({ ok: false, error: 'pdf-password', wrongPassword: true });
    const unlocked = await extractPdf(pdfjs, fixture('fr-ngc-cgu-password.pdf'), {
      password: 'cgu-lens-test',
    });
    expect(unlocked.ok).toBe(true);
  });

  it('PDF dont l’auteur interdit la copie : refus explicite', async () => {
    const result = await extractPdf(pdfjs, fixture('fr-ngc-cgu-nocopy.pdf'));
    expect(result).toEqual({ ok: false, error: 'pdf-protected', pageCount: 2 });
  });

  it('PDF scanné sans couche texte : signalé, pas d’OCR', async () => {
    const result = await extractPdf(pdfjs, fixture('fr-ngc-cgu-scanned.pdf'));
    expect(result).toEqual({ ok: false, error: 'pdf-no-text-layer', pageCount: 2 });
  });

  it('fichier corrompu : erreur explicite', async () => {
    const result = await extractPdf(pdfjs, fixture('invalid.pdf'));
    expect(result).toEqual({ ok: false, error: 'pdf-invalid' });
  });

  it('document long : lecture limitée et signalée comme partielle', async () => {
    const pages: number[] = [];
    const result = await extractPdf(pdfjs, fixture('en-github-terms.pdf'), {
      maxPages: 2,
      onProgress: (page) => pages.push(page),
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.pagesRead).toBe(2);
    expect(result.truncated).toBe(true);
    expect(pages).toEqual([1, 2]);
    expect(result.blocks.every((b) => (b.page ?? 0) <= 2)).toBe(true);
  });
});

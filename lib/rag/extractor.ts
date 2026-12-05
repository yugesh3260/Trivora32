import mammoth from 'mammoth';

export interface ExtractedSegment {
  text: string;
  pageNumber?: number;
  sectionRef?: string;
}

export interface TextChunk {
  chunkIndex: number;
  title: string;
  content: string;
  pageNumber: number | null;
  sectionRef: string | null;
  tokenEstimate: number;
}

/**
 * Splits plain text / markdown / meeting transcripts into section-aware segments
 * so section headings or speaker/timestamp markers are preserved in citations.
 */
export function splitPlainTextIntoSections(rawText: string): ExtractedSegment[] {
  const normalized = rawText.replace(/\r\n/g, '\n').trim();
  if (!normalized) return [];

  const lines = normalized.split('\n');
  const segments: ExtractedSegment[] = [];
  let currentSection = 'Section 1';
  let buffer: string[] = [];
  let sectionCounter = 1;

  const flush = () => {
    const joined = buffer.join('\n').trim();
    if (joined) {
      segments.push({ text: joined, sectionRef: currentSection });
    }
    buffer = [];
  };

  for (const line of lines) {
    const trimmed = line.trim();
    const headingMatch = trimmed.match(/^#{1,4}\s+(.+)$/);
    const timestampMatch = trimmed.match(/^\[(\d{1,2}:\d{2}(?::\d{2})?)\]/);

    if (headingMatch) {
      flush();
      currentSection = headingMatch[1].slice(0, 80);
      buffer.push(trimmed);
    } else if (timestampMatch && buffer.join('\n').length > 400) {
      flush();
      sectionCounter += 1;
      currentSection = `Timestamp ${timestampMatch[1]}`;
      buffer.push(trimmed);
    } else {
      buffer.push(line);
      if (buffer.join('\n').length > 3500) {
        flush();
        sectionCounter += 1;
        currentSection = `Section ${sectionCounter}`;
      }
    }
  }
  flush();

  return segments;
}

export async function extractDocumentSegments(params: {
  buffer: Buffer;
  mimeType: string;
  filename: string;
}): Promise<ExtractedSegment[]> {
  const ext = (params.filename.split('.').pop() || '').toLowerCase();
  const mime = (params.mimeType || '').toLowerCase();

  if (ext === 'pdf' || mime === 'application/pdf') {
    const { extractText } = await import('unpdf');
    const result = await extractText(new Uint8Array(params.buffer), {
      mergePages: false,
    });
    const pages = Array.isArray(result.text) ? result.text : [String(result.text ?? '')];
    return pages
      .map((pageText, idx) => ({
        text: pageText.trim(),
        pageNumber: idx + 1,
        sectionRef: `Page ${idx + 1}`,
      }))
      .filter((seg) => seg.text.length > 0);
  }

  if (
    ext === 'docx' ||
    mime === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
  ) {
    const { value } = await mammoth.extractRawText({ buffer: params.buffer });
    return splitPlainTextIntoSections(value);
  }

  // TXT, MD, CSV, JSON, transcripts
  const raw = params.buffer.toString('utf8');
  return splitPlainTextIntoSections(raw);
}

/**
 * Splits extracted segments into meaningful overlapping chunks while preserving
 * page numbers and section references.
 */
export function chunkSegments(
  segments: ExtractedSegment[],
  docTitle: string,
  options?: { maxChars?: number; overlapChars?: number }
): TextChunk[] {
  const maxChars = options?.maxChars ?? 1100;
  const overlapChars = options?.overlapChars ?? 180;
  const chunks: TextChunk[] = [];

  for (const seg of segments) {
    const clean = seg.text.replace(/\s+\n/g, '\n').trim();
    if (!clean) continue;

    if (clean.length <= maxChars) {
      chunks.push({
        chunkIndex: chunks.length,
        title: `${docTitle}${seg.sectionRef ? ` · ${seg.sectionRef}` : ''}`,
        content: clean,
        pageNumber: seg.pageNumber ?? null,
        sectionRef: seg.sectionRef ?? null,
        tokenEstimate: Math.ceil(clean.length / 4),
      });
      continue;
    }

    let start = 0;
    let part = 1;
    while (start < clean.length) {
      let end = Math.min(start + maxChars, clean.length);
      if (end < clean.length) {
        const lastPeriod = clean.lastIndexOf('. ', end);
        const lastNewline = clean.lastIndexOf('\n', end);
        const splitAt = Math.max(lastPeriod, lastNewline);
        if (splitAt > start + Math.floor(maxChars * 0.5)) {
          end = splitAt + 1;
        }
      }

      const slice = clean.slice(start, end).trim();
      if (slice.length > 0) {
        chunks.push({
          chunkIndex: chunks.length,
          title: `${docTitle}${seg.sectionRef ? ` · ${seg.sectionRef}` : ''} (Part ${part})`,
          content: slice,
          pageNumber: seg.pageNumber ?? null,
          sectionRef: seg.sectionRef ?? null,
          tokenEstimate: Math.ceil(slice.length / 4),
        });
        part += 1;
      }

      if (end >= clean.length) break;
      start = Math.max(0, end - overlapChars);
    }
  }

  return chunks;
}

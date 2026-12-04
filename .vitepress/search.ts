/** Kept self-contained: VitePress serializes this function for browser search. */
export function tokenizeDocumentation(text: string): string[] {
  const segmenter = new Intl.Segmenter('zh-CN', { granularity: 'word' });
  return Array.from(segmenter.segment(text))
    .filter(segment => segment.isWordLike)
    .map(segment => segment.segment.toLowerCase());
}

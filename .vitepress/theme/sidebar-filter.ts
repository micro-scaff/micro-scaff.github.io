/** A title and its native sidebar descendants, independent of how VitePress renders them. */
export type SidebarEntry<T> = {
  value: T;
  title: string;
  isLink: boolean;
  children: SidebarEntry<T>[];
};

function normalize(value: string) {
  return value.normalize('NFKC').toLocaleLowerCase('zh-CN').trim();
}

export function filterSidebar<T>(entries: SidebarEntry<T>[], search: string) {
  const terms = normalize(search).split(/\s+/u).filter(Boolean);
  const visible = new Set<T>();
  const expanded = new Set<T>();
  let count = 0;

  function visit(entry: SidebarEntry<T>, parents: string): boolean {
    const text = `${parents} ${normalize(entry.title)}`.trim();
    // A matching folder title also includes its descendants. Multiple terms can
    // match a folder and one of its document titles together.
    const matches = terms.every(term => text.includes(term));
    let childMatches = false;
    for (const child of entry.children) {
      if (visit(child, text)) childMatches = true;
    }
    if (matches && entry.isLink) count += 1;
    if (childMatches) expanded.add(entry.value);
    if (!matches && !childMatches) return false;
    visible.add(entry.value);
    return true;
  }

  for (const entry of entries) visit(entry, '');
  return { visible, expanded, count };
}

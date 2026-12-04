/** 卡片标题排序：数字、英文在前，中文按拼音在后；忽略大小写并按数值比较序号。 */
const english = new Intl.Collator('en', { numeric: true, sensitivity: 'base' });
const chinese = new Intl.Collator('zh-CN-u-co-pinyin', { numeric: true, sensitivity: 'base' });

function titleKey(title: string) {
  // 包名的 @、引号及全角字符不应改变标题所属的字母分组。
  return title.normalize('NFKC').trim().replace(/^[^\p{L}\p{N}]+/u, '');
}

function titleGroup(title: string) {
  if (/^[a-z0-9]/i.test(title)) return 0;
  if (/^\p{Script=Han}/u.test(title)) return 1;
  return 2;
}

export function compareDocumentTitles(
  a: { title: string; relative: string },
  b: { title: string; relative: string }
): number {
  const left = titleKey(a.title);
  const right = titleKey(b.title);
  const group = titleGroup(left);
  return group - titleGroup(right)
    || (group === 1 ? chinese : english).compare(left, right)
    || english.compare(a.relative, b.relative)
    || (a.relative < b.relative ? -1 : a.relative > b.relative ? 1 : 0);
}

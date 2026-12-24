/** 卡片标题排序：数字、英文在前，中文按拼音在后；忽略大小写并按数值比较序号。 */
const english = new Intl.Collator("en", {
  numeric: true,
  sensitivity: "base"
});

const chinese = new Intl.Collator("zh-CN-u-co-pinyin", {
  numeric: true,
  sensitivity: "base"
});

/**
 * 归一化全角字符并忽略标题前的装饰符号。
 * @param title 原始文档标题。
 * @returns 用于确定分组和组内排序的标题。
 */
function titleKey(title: string): string {

  // 包名的 @、引号及全角字符不应改变标题所属的字母分组。
  return title.normalize("NFKC").trim().replace(/^[^\p{L}\p{N}]+/u, "");
}

/**
 * 按归一化后的首字符确定排序优先级。
 * @param title 已去除前导符号的标题。
 * @returns 数字或英文为 0，汉字为 1，其余为 2。
 */
function titleGroup(title: string): number {
  if ((/^[a-z0-9]/i).test(title)) {
    return 0;
  }

  if ((/^\p{Script=Han}/u).test(title)) {
    return 1;
  }

  return 2;
}

interface IDocumentTitle {
  title: string;
  relative: string;
}

/**
 * 按标题所在组和对应语言排序，同名时按原始路径区分，避免构建顺序影响显示。
 * @param a 左侧文档。
 * @param b 右侧文档。
 * @returns 负数表示左侧在前，正数表示右侧在前，零表示排序相等。
 */
export function compareDocumentTitles(a: IDocumentTitle, b: IDocumentTitle): number {
  const left = titleKey(a.title);

  const right = titleKey(b.title);

  const group = titleGroup(left);

  return group - titleGroup(right)
    || (group === 1 ? chinese : english).compare(left, right)
    || english.compare(a.relative, b.relative)
    || (a.relative < b.relative ? -1 : (a.relative > b.relative ? 1 : 0));
}

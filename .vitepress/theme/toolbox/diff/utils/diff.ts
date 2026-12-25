/**
 * 差异计算核心：代码按原文逐行比较，JSON 先生成保留数值精度的规范视图。
 * 输入长度、行数及动态规划空间均有上限，防止超长内容耗尽浏览器资源。
 */
const MAX_DIFF_LENGTH = 100_000;

const MAX_DIFF_LINES = 3000;

const MAX_JSON_DEPTH = 100;

const MAX_FORMATTED_LENGTH = MAX_DIFF_LENGTH * 4;

type TDiffMode = "json" | "code";

interface IDiffPart {
  text: string;
  changed: boolean;
}

interface IDiffLine {
  number: number;
  text: string;
  parts?: IDiffPart[];
}

interface IDiffRow {
  kind: "equal" | "change" | "add" | "remove";
  left: IDiffLine | null;
  right: IDiffLine | null;
}

interface IDiffResult {
  rows: IDiffRow[];
  added: number;
  removed: number;
  changed: number;
  identical: boolean;
  leftLineCount: number;
  rightLineCount: number;
}

type TJsonNode = {
  kind: "object";
  entries: Map<string, TJsonNode>;
} | {
  kind: "array";
  items: TJsonNode[];
} | {
  kind: "scalar";
  text: string;
};

/**
 * 生成带有输入侧标识的错误。
 * @param label 对比区域名称。
 * @param text 原始错误说明。
 * @returns 标明错误所在输入框的异常。
 */
function sideError(label: string, text: string): Error {
  return new Error(`${label}：${text}`);
}

/**
 * 校验文本大小并按换行符切分，末尾换行需保留为空行。
 * @param source 待比较的原文。
 * @param label 对比区域名称。
 * @returns 各行文本，空文件返回空数组。
 */
function splitLines(source: string, label: string): string[] {
  if (typeof source !== "string") {
    throw sideError(label, "请输入文本。");
  }

  if (source.length > MAX_DIFF_LENGTH) {
    throw sideError(label, `内容不能超过 ${MAX_DIFF_LENGTH.toLocaleString()} 个字符。`);
  }

  const lines = source === "" ? [] : source.replaceAll("\r\n", "\n").split("\n");

  if (lines.length > MAX_DIFF_LINES) {
    throw sideError(label, `内容不能超过 ${MAX_DIFF_LINES.toLocaleString()} 行。`);
  }

  return lines;
}

/**
 * 直接规范化十进制系数和指数，避免浮点舍入使不同的大整数被判为相同。
 * @param raw JSON 数字原文。
 * @param invalid 抛出包含输入区域和字符位置的异常。
 * @returns 精度不变的十进制或科学计数法文本。
 */
function canonicalNumber(raw: string, invalid: (message: string) => never): string {
  const match = (/^(-?)(\d+)(?:\.(\d+))?(?:e([+-]?\d+))?$/i).exec(raw);

  if (!match) {
    return invalid("数字格式无效。");
  }

  const [
    , sign,
    integer,
    fraction = "",
    rawExponent = "0"
  ] = match;

  let digits = (integer + fraction).replace(/^0+/, "");

  if (!digits) {
    return "0";
  }

  const exponentDigits = rawExponent.replace(/^[+-]/, "").replace(/^0+/, "");

  // 指数合法时也限制长度，避免超长整数运算。
  if (exponentDigits.length > 1024) {
    invalid("数字指数过长，无法安全格式化。");
  }

  // 工具箱需兼容无法解析大整数字面量的手机内核，仅在实际比较数字时调用 BigInt。
  const exponentSign = BigInt(rawExponent.startsWith("-") ? -1 : 1);

  let exponent = exponentSign * BigInt(exponentDigits || "0") - BigInt(fraction.length);

  let end = digits.length;

  while (end && digits[end - 1] === "0") {
    end--;
  }

  const zeros = digits.length - end;

  if (zeros) {
    digits = digits.slice(0, -zeros);
    exponent += BigInt(zeros);
  }

  const point = BigInt(digits.length) + exponent;

  // 普通数字优先使用十进制写法，数量级过大或过小时保留科学计数法。
  if (point > 0 && point <= 21) {
    const position = Number(point);

    return sign + (position >= digits.length
      ? digits.padEnd(position, "0")
      : `${digits.slice(0, position)}.${digits.slice(position)}`);
  }

  if (point <= 0 && point >= -5) {
    return `${sign}0.${"0".repeat(Number(-point))}${digits}`;
  }

  const scientificExponent = BigInt(digits.length - 1) + exponent;

  const mantissa = digits.length > 1 ? `${digits[0]}.${digits.slice(1)}` : digits;

  return `${sign}${mantissa}e${scientificExponent >= 0 ? "+" : ""}${scientificExponent}`;
}

/**
 * 将 JSON 解析为专用于对比的规范行，数字保留精度，对象键存入 Map 并排序。
 * @param source JSON 原文。
 * @param label 输入区域名称。
 * @returns 统一缩进和键顺序后的各行文本。
 */
function canonicalJsonLines(source: string, label: string): string[] {
  let index = 0;

  const numberPattern = /-?(?:0|[1-9]\d*)(?:\.\d+)?(?:e[+-]?\d+)?/iy;

  /**
   * 在解析失败时报告当前位置。
   * @param message 语法错误原因，缺省时使用通用说明。
   * @throws 输入区域和错误位置对应的语法异常。
   */
  function invalid(message = "JSON 语法无效。"): never {
    throw sideError(label, `${message}（字符 ${index + 1}）`);
  }

  /**
   * 跳过 JSON 允许的空白字符。
   * @returns {void} 无返回值
   */
  function skip(): void {
    while (index < source.length && (/[ \t\n\r]/).test(source[index])) {
      index++;
    }
  }

  /**
   * 读取一对双引号之间的字符串，校验并解码转义序列。
   * @returns 解码后的字符串。
   */
  function parseString(): string {
    if (source[index] !== "\"") {
      invalid("JSON 字符串或对象键应以双引号开始。");
    }

    const start = index++;

    while (index < source.length) {
      const char = source[index++];

      if (char === "\\") {
        index++;
      } else if (char === "\"") {
        try {
          return JSON.parse(source.slice(start, index)) as string;
        } catch {
          invalid("JSON 字符串无效。");
        }
      }
    }

    invalid("JSON 字符串没有结束。");
  }

  /**
   * 从当前游标读取一个 JSON 值，拒绝重复键和过深的嵌套。
   * @param depth 当前层级，根节点为 0。
   * @returns 供后续排版的 JSON 节点。
   */
  function parseValue(depth: number): TJsonNode {
    if (depth > MAX_JSON_DEPTH) {
      invalid(`JSON 嵌套不能超过 ${MAX_JSON_DEPTH} 层。`);
    }

    skip();
    const char = source[index];

    switch (char) {
      case "{": {
        index++;
        const entries = new Map<string, TJsonNode>();

        skip();

        if (source[index] === "}") {
          index++;

          return {
            kind: "object",
            entries
          };
        }

        while (index < source.length) {
          const key = parseString();

          if (entries.has(key)) {
            invalid(`JSON 对象包含重复键 ${JSON.stringify(key).slice(0, 100)}。`);
          }

          skip();

          if (source[index++] !== ":") {
            invalid("JSON 对象键后缺少冒号。");
          }

          entries.set(key, parseValue(depth + 1));
          skip();

          if (source[index] === "}") {
            index++;

            return {
              kind: "object",
              entries
            };
          }

          if (source[index++] !== ",") {
            invalid("JSON 对象缺少逗号或结束括号。");
          }

          skip();
        }

        invalid();

        break;
      }
      case "[": {
        index++;
        const items: TJsonNode[] = [];

        skip();

        if (source[index] === "]") {
          index++;

          return {
            kind: "array",
            items
          };
        }

        while (index < source.length) {
          items.push(parseValue(depth + 1));
          skip();

          if (source[index] === "]") {
            index++;

            return {
              kind: "array",
              items
            };
          }

          if (source[index++] !== ",") {
            invalid("JSON 数组缺少逗号或结束括号。");
          }

          skip();
        }

        invalid();

        break;
      }
      case "\"": {
        return {
          kind: "scalar",
          text: JSON.stringify(parseString())
        };
      }

    // No default
    }

    for (const literal of [
      "true",
      "false",
      "null"
    ]) {
      if (source.startsWith(literal, index)) {
        index += literal.length;

        return {
          kind: "scalar",
          text: literal
        };
      }
    }

    numberPattern.lastIndex = index;
    const match = numberPattern.exec(source);

    if (match) {
      index = numberPattern.lastIndex;

      return {
        kind: "scalar",
        text: canonicalNumber(match[0], invalid)
      };
    }

    invalid();
  }

  const root = parseValue(0);

  skip();

  if (index !== source.length) {
    invalid("JSON 值之后存在无效内容。");
  }

  const lines: string[] = [];

  let length = 0;

  /**
   * 逐行追加规范文本，单独限制格式化后的字符数和行数。
   * @param line 需要写入的一行。
   * @returns {void} 无返回值
   */
  function emit(line: string): void {
    length += line.length + (lines.length > 0 ? 1 : 0);

    if (lines.length >= MAX_DIFF_LINES || length > MAX_FORMATTED_LENGTH) {
      throw sideError(label, `JSON 格式化后的内容过大（最多 ${MAX_DIFF_LINES.toLocaleString()} 行），请缩小对比范围。`);
    }

    lines.push(line);
  }

  /**
   * 递归输出 JSON 节点，按键名排序对象并保持数组元素顺序。
   * @param node 当前节点。
   * @param depth 影响缩进的嵌套深度。
   * @param prefix 可选的对象键及冒号。
   * @param suffix 末尾可选的分隔逗号。
   * @returns {void} 无返回值
   */
  function format(node: TJsonNode, depth: number, prefix = "", suffix = ""): void {
    const indent = "  ".repeat(depth);

    if (node.kind === "scalar") {
      emit(indent + prefix + node.text + suffix);

      return;
    }

    const object = node.kind === "object";

    let children: [string, TJsonNode][] | TJsonNode[];

    if (object) {
      const entries = [
        ...node.entries
      ];

      entries.sort((a, b) => {
        return (a[0] === b[0] ? 0 : (a[0] < b[0] ? -1 : 1));
      });
      children = entries;
    } else {
      children = node.items;
    }

    const open = object ? "{" : "[";

    const close = object ? "}" : "]";

    if (children.length === 0) {
      emit(indent + prefix + open + close + suffix);

      return;
    }

    emit(indent + prefix + open);

    for (const [
      position,
      child
    ] of children.entries()) {
      const comma = position === children.length - 1 ? "" : ",";

      if (Array.isArray(child)) {
        format(child[1], depth + 1, `${JSON.stringify(child[0])}: `, comma);
      } else {
        format(child, depth + 1, "", comma);
      }
    }

    emit(indent + close + suffix);
  }

  format(root, 0);

  return lines;
}

/**
 * 按 Unicode 码点剥离相同前后缀，仅高亮成对修改行的中间差异。
 * @param left 左侧行文本。
 * @param right 右侧行文本。
 * @returns 左右两侧各自的高亮片段。
 */
function changedParts(left: string, right: string): [IDiffPart[], IDiffPart[]] {
  const a = [
    ...left
  ];

  const b = [
    ...right
  ];

  let head = 0;

  while (head < a.length && head < b.length && a[head] === b[head]) {
    head++;
  }

  let tail = 0;

  while (tail < a.length - head && tail < b.length - head &&
    a[a.length - 1 - tail] === b[b.length - 1 - tail]) {
    tail++;
  }

  /**
   * 划分前缀、修改部分及后缀并去掉空片段。
   * @param value 某侧文本的码点列表。
   * @returns 按展示顺序排列的片段。
   */
  const segments = (value: string[]): IDiffPart[] => {
    return [
      {
        text: value.slice(0, head).join(""),
        changed: false
      },
      {
        text: value.slice(head, value.length - tail).join(""),
        changed: true
      },
      {
        text: value.slice(value.length - tail).join(""),
        changed: false
      }
    ].filter(part => {
      return part.text !== "";
    });
  };

  return [
    segments(a),
    segments(b)
  ];
}

/**
 * 以最长公共子序列为锚点对齐左右文本，并合并相邻增删。
 * @param left 左侧文本行。
 * @param right 右侧文本行。
 * @returns 对齐结果和行数统计。
 */
function alignLines(left: string[], right: string[]): IDiffResult {
  const rows: IDiffRow[] = [];

  let added = 0;

  let removed = 0;

  let changed = 0;

  /**
   * 将数组索引转换为用户可见的行号。
   * @param lines 某侧全部文本行。
   * @param index 从零开始的行索引。
   * @returns 含行号的结果行。
   */
  function line(lines: string[], index: number): IDiffLine {
    return {
      number: index + 1,
      text: lines[index]
    };
  }

  /**
   * 记录左右两侧匹配的一行。
   * @param i 左侧索引。
   * @param j 右侧索引。
   * @returns {void} 无返回值
   */
  function equal(i: number, j: number): void {
    rows.push({
      kind: "equal",
      left: line(left, i),
      right: line(right, j)
    });
  }

  /**
   * 合并两侧未匹配的连续区域，成对标记修改，其余标记为新增或删除。
   * @param leftStart 左侧起始索引。
   * @param leftEnd 左侧结束索引，不含本行。
   * @param rightStart 右侧起始索引。
   * @param rightEnd 右侧结束索引，不含本行。
   * @returns {void} 无返回值
   */
  function emitChanges(leftStart: number, leftEnd: number, rightStart: number, rightEnd: number): void {
    const deletions = leftEnd - leftStart;

    const insertions = rightEnd - rightStart;

    removed += deletions;
    added += insertions;
    changed += Math.min(deletions, insertions);

    for (let offset = 0; offset < Math.max(deletions, insertions); offset++) {
      const l = offset < deletions ? line(left, leftStart + offset) : null;

      const r = offset < insertions ? line(right, rightStart + offset) : null;

      if (l && r) {
        const [
          leftParts,
          rightParts
        ] = changedParts(l.text, r.text);

        l.parts = leftParts;
        r.parts = rightParts;
        rows.push({
          kind: "change",
          left: l,
          right: r
        });
      } else {
        rows.push({
          kind: l ? "remove" : "add",
          left: l,
          right: r
        });
      }
    }
  }

  // 公共前后缀无需参与动态规划，仅为中间差异区域分配空间。
  let start = 0;

  while (start < left.length && start < right.length && left[start] === right[start]) {
    equal(start, start);
    start++;
  }

  let leftEnd = left.length;

  let rightEnd = right.length;

  while (leftEnd > start && rightEnd > start && left[leftEnd - 1] === right[rightEnd - 1]) {
    leftEnd--;
    rightEnd--;
  }

  const a = leftEnd - start;

  const b = rightEnd - start;

  if (!a || !b) {
    emitChanges(start, leftEnd, start, rightEnd);
  } else {

    // 每个分数占两个字节，在行数上限内最多占用约 18 MB。
    const stride = b + 1;

    const table = new Uint16Array((a + 1) * stride);

    const ids = new Map<string, number>();

    /**
     * 为相同行复用数字标识，减少动态规划中的长文本比较。
     * @param text 行文本。
     * @returns 本次对比中的唯一行内容编号。
     */
    function getId(text: string): number {
      const existing = ids.get(text);

      if (existing !== undefined) {
        return existing;
      }

      const nextId = ids.size + 1;

      ids.set(text, nextId);

      return nextId;
    }

    const leftIds = left.slice(start, leftEnd).map(text => {
      return getId(text);
    });

    const rightIds = right.slice(start, rightEnd).map(text => {
      return getId(text);
    });

    for (let i = a - 1; i >= 0; i--) {
      const row = i * stride;

      const next = row + stride;

      for (let j = b - 1; j >= 0; j--) {
        table[row + j] = leftIds[i] === rightIds[j]
          ? table[next + j + 1] + 1
          : Math.max(table[next + j], table[row + j + 1]);
      }
    }

    let i = 0;

    let j = 0;

    let runLeft = 0;

    let runRight = 0;

    while (i < a && j < b) {
      if (leftIds[i] === rightIds[j]) {
        emitChanges(start + runLeft, start + i, start + runRight, start + j);
        equal(start + i, start + j);
        runLeft = ++i;
        runRight = ++j;
      } else if (table[(i + 1) * stride + j] >= table[i * stride + j + 1]) {
        i++;
      } else {
        j++;
      }
    }

    emitChanges(start + runLeft, leftEnd, start + runRight, rightEnd);
  }

  while (leftEnd < left.length) {
    equal(leftEnd++, rightEnd++);
  }

  return {
    rows,
    added,
    removed,
    changed,
    identical: added === 0 && removed === 0,
    leftLineCount: left.length,
    rightLineCount: right.length
  };
}

/**
 * 比较原文或规范化后的 JSON，保留原有数值精度。
 * @param before 原始文本。
 * @param after 修改后文本。
 * @param options 对比设置。
 * @param options.mode 默认为 code，传入 json 时忽略键顺序与格式差异。
 * @returns 对齐行、增删修改统计及是否一致的判断。
 */
function compareDiff(before: string, after: string, options: { mode?: TDiffMode } = {}): IDiffResult {
  const {
    mode = "code"
  } = options;

  let left = splitLines(before, "原始内容");

  let right = splitLines(after, "修改后内容");

  if (mode === "json") {
    left = canonicalJsonLines(before, "原始 JSON");
    right = canonicalJsonLines(after, "修改后 JSON");
  } else if (mode !== "code") {
    throw new Error("未知的对比模式。");
  }

  return alignLines(left, right);
}

export type {
  TDiffMode, IDiffPart, IDiffLine, IDiffRow, IDiffResult
};
export {
  MAX_DIFF_LENGTH, MAX_DIFF_LINES, compareDiff
};

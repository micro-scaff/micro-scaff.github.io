/**
 * 差异计算核心：代码按原文逐行比较，JSON 先生成保留数值精度的规范视图。
 * 输入长度、行数及动态规划空间均有上限，防止超长内容耗尽浏览器资源。
 */
// The diff runs in a dedicated worker. Keep both the input and the
// dynamic-programming table bounded so pasting a large file cannot exhaust it.
export const MAX_DIFF_LENGTH = 100_000;
export const MAX_DIFF_LINES = 3_000;
const MAX_JSON_DEPTH = 100;
const MAX_FORMATTED_LENGTH = MAX_DIFF_LENGTH * 4;

const sideError = (label, text) => new Error(`${label}：${text}`);

function splitLines(source, label) {
  if (typeof source !== 'string') throw sideError(label, '请输入文本。');
  if (source.length > MAX_DIFF_LENGTH) {
    throw sideError(label, `内容不能超过 ${MAX_DIFF_LENGTH.toLocaleString()} 个字符。`);
  }
  // An empty file has no lines. A trailing newline is a separate blank
  // line in the comparison, so adding/removing it cannot look identical.
  const lines = source === '' ? [] : source.replace(/\r\n/g, '\n').split('\n');
  if (lines.length > MAX_DIFF_LINES) {
    throw sideError(label, `内容不能超过 ${MAX_DIFF_LINES.toLocaleString()} 行。`);
  }
  return lines;
}

// Normalize decimal coefficients and exponents without converting them to
// IEEE-754 numbers. For example, 1.0 equals 1e0, but two consecutive unsafe
// integers do not become equal because of rounding.
function canonicalNumber(raw, invalid) {
  const [, sign, integer, fraction = '', rawExponent = '0'] =
    /^(-?)(\d+)(?:\.(\d+))?(?:[eE]([+-]?\d+))?$/.exec(raw);
  let digits = (integer + fraction).replace(/^0+/, '');
  if (!digits) return '0';
  const exponentDigits = rawExponent.replace(/^[+-]/, '').replace(/^0+/, '');
  // An extreme exponent is valid JSON, but we reject it explicitly rather
  // than attempt arbitrary-precision arithmetic on a giant exponent.
  if (exponentDigits.length > 1024) invalid('数字指数过长，无法安全格式化。');
  const exponentSign = rawExponent.startsWith('-') ? -1n : 1n;
  let exponent = exponentSign * BigInt(exponentDigits || '0') - BigInt(fraction.length);
  let end = digits.length;
  while (end && digits[end - 1] === '0') end--;
  const zeros = digits.length - end;
  if (zeros) {
    digits = digits.slice(0, -zeros);
    exponent += BigInt(zeros);
  }
  const point = BigInt(digits.length) + exponent;
  // Prefer plain decimal spelling for ordinary values; use normalized
  // scientific notation for very large or small values without expanding.
  if (point > 0n && point <= 21n) {
    const position = Number(point);
    return sign + (position >= digits.length
      ? digits + '0'.repeat(position - digits.length)
      : digits.slice(0, position) + '.' + digits.slice(position));
  }
  if (point <= 0n && point >= -5n) {
    return sign + '0.' + '0'.repeat(Number(-point)) + digits;
  }
  const scientificExponent = point - 1n;
  return sign + digits[0] + (digits.length > 1 ? '.' + digits.slice(1) : '') +
    'e' + (scientificExponent >= 0n ? '+' : '') + String(scientificExponent);
}

/**
 * A deliberately small JSON parser used for comparison only. JSON strings are
 * decoded by JSON.parse; numbers stay decimal text and object keys are held in
 * Maps (including "__proto__" and "constructor"). No code is executed.
 */
function canonicalJsonLines(source, label) {
  let index = 0;
  const numberPattern = /-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?/y;
  const invalid = (message = 'JSON 语法无效。') => {
    throw sideError(label, `${message}（字符 ${index + 1}）`);
  };
  const skip = () => {
    while (index < source.length && /[ \t\n\r]/.test(source[index])) index++;
  };

  function parseString() {
    if (source[index] !== '"') invalid('JSON 字符串或对象键应以双引号开始。');
    const start = index++;
    while (index < source.length) {
      const char = source[index++];
      if (char === '\\') index++;
      else if (char === '"') {
        try { return JSON.parse(source.slice(start, index)); }
        catch { invalid('JSON 字符串无效。'); }
      }
    }
    invalid('JSON 字符串没有结束。');
  }

  function parseValue(depth) {
    if (depth > MAX_JSON_DEPTH) invalid(`JSON 嵌套不能超过 ${MAX_JSON_DEPTH} 层。`);
    skip();
    const char = source[index];
    if (char === '{') {
      index++;
      const entries = new Map();
      skip();
      if (source[index] === '}') {
        index++;
        return { kind: 'object', entries };
      }
      while (index < source.length) {
        const key = parseString();
        if (entries.has(key)) invalid(`JSON 对象包含重复键 ${JSON.stringify(key).slice(0, 100)}。`);
        skip();
        if (source[index++] !== ':') invalid('JSON 对象键后缺少冒号。');
        entries.set(key, parseValue(depth + 1));
        skip();
        if (source[index] === '}') {
          index++;
          return { kind: 'object', entries };
        }
        if (source[index++] !== ',') invalid('JSON 对象缺少逗号或结束括号。');
        skip();
      }
      invalid();
    }
    if (char === '[') {
      index++;
      const items = [];
      skip();
      if (source[index] === ']') {
        index++;
        return { kind: 'array', items };
      }
      while (index < source.length) {
        items.push(parseValue(depth + 1));
        skip();
        if (source[index] === ']') {
          index++;
          return { kind: 'array', items };
        }
        if (source[index++] !== ',') invalid('JSON 数组缺少逗号或结束括号。');
        skip();
      }
      invalid();
    }
    if (char === '"') return { kind: 'scalar', text: JSON.stringify(parseString()) };
    for (const literal of ['true', 'false', 'null']) {
      if (source.startsWith(literal, index)) {
        index += literal.length;
        return { kind: 'scalar', text: literal };
      }
    }
    numberPattern.lastIndex = index;
    const match = numberPattern.exec(source);
    if (match) {
      index = numberPattern.lastIndex;
      return { kind: 'scalar', text: canonicalNumber(match[0], invalid) };
    }
    invalid();
  }

  const root = parseValue(0);
  skip();
  if (index !== source.length) invalid('JSON 值之后存在无效内容。');

  // Emit lines directly, rather than building increasingly large temporary
  // strings at each nested level. Formatting has independent size limits.
  const lines = [];
  let length = 0;
  function emit(line) {
    length += line.length + (lines.length ? 1 : 0);
    if (lines.length >= MAX_DIFF_LINES || length > MAX_FORMATTED_LENGTH) {
      throw sideError(label, `JSON 格式化后的内容过大（最多 ${MAX_DIFF_LINES.toLocaleString()} 行），请缩小对比范围。`);
    }
    lines.push(line);
  }

  function format(node, depth, prefix = '', suffix = '') {
    const indent = '  '.repeat(depth);
    if (node.kind === 'scalar') {
      emit(indent + prefix + node.text + suffix);
      return;
    }
    const object = node.kind === 'object';
    const children = object
      ? [...node.entries].sort(([a], [b]) => a === b ? 0 : a < b ? -1 : 1)
      : node.items;
    const open = object ? '{' : '[';
    const close = object ? '}' : ']';
    if (!children.length) {
      emit(indent + prefix + open + close + suffix);
      return;
    }
    emit(indent + prefix + open);
    children.forEach((child, position) => {
      const comma = position === children.length - 1 ? '' : ',';
      if (object) format(child[1], depth + 1, JSON.stringify(child[0]) + ': ', comma);
      else format(child, depth + 1, '', comma);
    });
    emit(indent + close + suffix);
  }

  format(root, 0);
  return lines;
}

// For a paired changed row, emphasize only the changed middle portions.
// Unicode code points prevent breaking a surrogate pair at either boundary.
function changedParts(left, right) {
  const a = Array.from(left);
  const b = Array.from(right);
  let head = 0;
  while (head < a.length && head < b.length && a[head] === b[head]) head++;
  let tail = 0;
  while (tail < a.length - head && tail < b.length - head &&
    a[a.length - 1 - tail] === b[b.length - 1 - tail]) tail++;
  const segments = value => [
    { text: value.slice(0, head).join(''), changed: false },
    { text: value.slice(head, value.length - tail).join(''), changed: true },
    { text: value.slice(value.length - tail).join(''), changed: false }
  ].filter(part => part.text !== '');
  return [segments(a), segments(b)];
}

function alignLines(left, right) {
  const rows = [];
  let added = 0;
  let removed = 0;
  let changed = 0;
  const line = (lines, index) => ({ number: index + 1, text: lines[index] });
  const equal = (i, j) => rows.push({ kind: 'equal', left: line(left, i), right: line(right, j) });
  function emitChanges(leftStart, leftEnd, rightStart, rightEnd) {
    const deletions = leftEnd - leftStart;
    const insertions = rightEnd - rightStart;
    removed += deletions;
    added += insertions;
    changed += Math.min(deletions, insertions);
    for (let offset = 0; offset < Math.max(deletions, insertions); offset++) {
      const l = offset < deletions ? line(left, leftStart + offset) : null;
      const r = offset < insertions ? line(right, rightStart + offset) : null;
      if (l && r) {
        [l.parts, r.parts] = changedParts(l.text, r.text);
        rows.push({ kind: 'change', left: l, right: r });
      } else {
        rows.push({ kind: l ? 'remove' : 'add', left: l, right: r });
      }
    }
  }

  // Common prefixes/suffixes need no table, so normal small edits in a long
  // file only allocate space for the changed middle.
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
    // LCS with 16-bit scores: at most 3,001 × 3,001 cells (~18 MB) under
    // MAX_DIFF_LINES, with deterministic tie-breaking. Intern text as
    // integers to keep even repeated comparisons of long lines cheap.
    const stride = b + 1;
    const table = new Uint16Array((a + 1) * stride);
    const ids = new Map();
    const getId = text => {
      if (!ids.has(text)) ids.set(text, ids.size + 1);
      return ids.get(text);
    };
    const leftIds = left.slice(start, leftEnd).map(getId);
    const rightIds = right.slice(start, rightEnd).map(getId);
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
  while (leftEnd < left.length) equal(leftEnd++, rightEnd++);

  return {
    rows, added, removed, changed,
    identical: added === 0 && removed === 0,
    leftLineCount: left.length,
    rightLineCount: right.length
  };
}

/** Compare locally, either verbatim code or a canonical, lossless JSON view. */
export function compareDiff(before, after, { mode = 'code' } = {}) {
  let left = splitLines(before, '原始内容');
  let right = splitLines(after, '修改后内容');
  if (mode === 'json') {
    left = canonicalJsonLines(before, '原始 JSON');
    right = canonicalJsonLines(after, '修改后 JSON');
  } else if (mode !== 'code') {
    throw new Error('未知的对比模式。');
  }
  return alignLines(left, right);
}

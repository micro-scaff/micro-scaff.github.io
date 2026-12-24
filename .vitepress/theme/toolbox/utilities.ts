/**
 * 通用转换函数：JSON、日期、颜色与编码共用输入限制和明确的错误提示。
 * 日期显示截取到百分之一秒，但底层时间戳和 ISO 结果保留完整毫秒，避免显示规则损坏数据。
 */
type TJsonAction = "validate" | "format" | "compress";
type TTimestampUnit = "seconds" | "milliseconds";
type TDateZone = "local" | "utc";
type TEncodingMode = "url" | "base64";
type TEncodingDirection = "encode" | "decode";

interface IDateDescription {
  milliseconds: string;
  seconds: string;
  iso: string;
  local: string;
  localZone: string;
  localOffset: string;
}

interface IColorDescription {
  hex: string;
  rgb: string;
  hsl: string;
}

const MAX_TEXT_LENGTH = 100_000;

const MAX_ENCODED_TEXT_LENGTH = MAX_TEXT_LENGTH * 9;

const MAX_MARKDOWN_LENGTH = 30_000;

/**
 * 校验输入长度，超出上限时中止转换。
 * @param text 待检查的文本。
 * @param max 允许的最大 UTF-16 单元数。
 * @returns 未被截断的原始输入。
 */
function limited(text: string, max = MAX_TEXT_LENGTH): string {
  if (text.length > max) {
    throw new Error(`输入内容不能超过 ${max.toLocaleString()} 个字符。`);
  }

  return text;
}

/**
 * 校验 JSON，并按所选方式输出。
 * @param text 原始 JSON 文本。
 * @param action 校验、格式化或压缩操作。
 * @returns 仅校验时返回原文，否则返回重新序列化的 JSON。
 */
function transformJson(text: string, action: TJsonAction): string {
  const value: unknown = JSON.parse(limited(text));

  if (action === "validate") {
    return text;
  }

  if (action !== "format" && action !== "compress") {
    throw new Error("请选择 JSON 操作。");
  }

  return JSON.stringify(value, null, action === "format" ? 2 : 0);
}

/**
 * 将整数毫秒或最多三位小数的秒时间戳转换成日期。
 * @param text 时间戳文本。
 * @param unit 输入单位。
 * @returns 对应的日期时间。
 */
function dateFromTimestamp(text: string, unit: TTimestampUnit): Date {
  const input = text.trim();

  if (!(/^-?\d+(?:\.\d{1,3})?$/).test(input)) {
    throw new Error("请输入有效的数字时间戳（秒最多支持 3 位小数）。");
  }

  if (unit !== "seconds" && unit !== "milliseconds") {
    throw new Error("请选择时间戳单位。");
  }

  if (unit === "milliseconds" && !(/^-?\d+$/).test(input)) {
    throw new Error("毫秒时间戳必须为整数。");
  }

  const amount = Number(input);

  // 秒转为整数毫秒时先四舍五入，消除浮点误差。
  const milliseconds = unit === "seconds" ? Math.round(amount * 1000) : amount;

  if (!Number.isSafeInteger(milliseconds) || Math.abs(milliseconds) > 8.64e15) {
    throw new Error("时间戳超出 JavaScript 日期支持的范围。");
  }

  return new Date(milliseconds);
}

/**
 * 按所选时区解析日期，并逐项检查日期是否被自动进位。
 * @param text 年月日和时间文本。
 * @param zone 输入日期使用的本地时区或 UTC。
 * @returns 校验通过的日期时间。
 */
function dateFromText(text: string, zone: TDateZone): Date {
  const parts = text.trim().match(/^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})(?::(\d{2})(?:\.(\d{1,3}))?)?$/);

  if (!parts) {
    throw new Error("请使用 YYYY-MM-DD HH:mm:ss.SS 格式（秒和小数可省略，小数最多 3 位）。");
  }

  const [
    , y,
    m,
    d,
    hour,
    minute,
    second = "0",
    fraction = "0"
  ] = parts;

  const fields = [
    Number(y),
    Number(m) - 1,
    Number(d),
    Number(hour),
    Number(minute),
    Number(second),
    Number(fraction.padEnd(3, "0"))
  ];

  const [
    year,
    month,
    day,
    h,
    min,
    s,
    ms
  ] = fields;

  if (zone !== "utc" && zone !== "local") {
    throw new Error("请选择日期时区。");
  }

  const date = new Date(0);

  if (zone === "utc") {
    date.setUTCFullYear(year, month, day);
    date.setUTCHours(h, min, s, ms);
  } else {
    date.setFullYear(year, month, day);
    date.setHours(h, min, s, ms);
  }

  const actual = zone === "utc"
    ? [
      date.getUTCFullYear(),
      date.getUTCMonth(),
      date.getUTCDate(),
      date.getUTCHours(),
      date.getUTCMinutes(),
      date.getUTCSeconds(),
      date.getUTCMilliseconds()
    ]
    : [
      date.getFullYear(),
      date.getMonth(),
      date.getDate(),
      date.getHours(),
      date.getMinutes(),
      date.getSeconds(),
      date.getMilliseconds()
    ];

  if (fields.some((field, index) => {
    return field !== actual[index];
  })) {
    throw new Error("日期或时间不存在，请检查月份、天数和时区。");
  }

  return date;
}

/**
 * 在日期或时区数字前补零。
 * @param n 待显示的数值。
 * @param digits 最少位数，默认两位。
 * @returns 补零后的文本。
 */
const pad = (n: number, digits = 2): string => {
  return String(n).padStart(digits, "0");
};

/**
 * 生成日期输入框使用的时间文本，显示至百分之一秒。
 * @param date 待显示的日期时间。
 * @param zone 显示时区，默认为本地时区。
 * @returns 日期时间文本。
 */
function formatDateInput(date: Date, zone: TDateZone = "local"): string {
  if (!Number.isFinite(date.getTime())) {
    throw new TypeError("日期无效。");
  }

  if (zone !== "utc" && zone !== "local") {
    throw new Error("请选择日期时区。");
  }

  const [
    year,
    month,
    day,
    hour,
    minute,
    second,
    milliseconds
  ] = zone === "utc"
    ? [
      date.getUTCFullYear(),
      date.getUTCMonth() + 1,
      date.getUTCDate(),
      date.getUTCHours(),
      date.getUTCMinutes(),
      date.getUTCSeconds(),
      date.getUTCMilliseconds()
    ]
    : [
      date.getFullYear(),
      date.getMonth() + 1,
      date.getDate(),
      date.getHours(),
      date.getMinutes(),
      date.getSeconds(),
      date.getMilliseconds()
    ];

  return `${pad(year, 4)}-${pad(month)}-${pad(day)} ${pad(hour)}:${pad(minute)}:${pad(second)}.${pad(Math.floor(milliseconds / 10))}`;
}

/**
 * 汇总同一时刻的时间戳、ISO 时间与本地显示信息。
 * @param date 待转换的日期时间。
 * @returns 供结果区展示的时间及本地时区信息。
 */
function describeDate(date: Date): IDateDescription {
  const milliseconds = date.getTime();

  if (!Number.isFinite(milliseconds)) {
    throw new TypeError("日期无效。");
  }

  const offset = -date.getTimezoneOffset();

  const localZone = new Intl.DateTimeFormat().resolvedOptions().timeZone || "浏览器本地时区";

  const offsetText = `${offset < 0 ? "-" : "+"}${pad(Math.floor(Math.abs(offset) / 60))}:${pad(Math.abs(offset) % 60)}`;

  const local = formatDateInput(date, "local");

  return {
    milliseconds: String(milliseconds),
    seconds: String(milliseconds / 1000),
    iso: date.toISOString(),
    local,
    localZone,
    localOffset: `UTC${offsetText}`
  };
}

/**
 * 判断通道数值是否有限且位于闭区间内。
 * @param n 待检查的通道值。
 * @param min 最小值。
 * @param max 最大值。
 * @returns 通道值是否有效。
 */
function range(n: number, min: number, max: number): boolean {
  return Number.isFinite(n) && n >= min && n <= max;
}

/**
 * 限制颜色通道值，避免浮点误差导致越界。
 * @param value 待限制的数值。
 * @param min 最小值。
 * @param max 最大值。
 * @returns 限制后的通道值。
 */
const clamp = (value: number, min: number, max: number): number => {
  return Math.max(min, Math.min(max, value));
};

/**
 * 按指定精度取舍颜色通道值。
 * @param value 待处理的数值。
 * @param digits 保留的小数位数，默认一位。
 * @returns 四舍五入后的数值。
 */
const round = (value: number, digits = 1): number => {
  return Number(value.toFixed(digits));
};

/**
 * 将 HSL 分量换算为 RGB 通道。
 * @param hue 色相角度，允许跨越完整色环。
 * @param saturation 饱和度百分比。
 * @param lightness 亮度百分比。
 * @returns 红、绿、蓝通道的整数值。
 */
function rgbFromHsl(hue: number, saturation: number, lightness: number): number[] {
  const h = ((hue % 360) + 360) % 360;

  const s = saturation / 100;

  const l = lightness / 100;

  const c = (1 - Math.abs(2 * l - 1)) * s;

  const x = c * (1 - Math.abs((h / 60) % 2 - 1));

  const m = l - c / 2;

  // 色相环每 60 度切换一次通道排列，h 已限制在 [0, 360)。
  const rgb = [
    [
      c,
      x,
      0
    ],
    [
      x,
      c,
      0
    ],
    [
      0,
      c,
      x
    ],
    [
      0,
      x,
      c
    ],
    [
      x,
      0,
      c
    ],
    [
      c,
      0,
      x
    ]
  ][Math.floor(h / 60)];

  return rgb.map(value => {
    return Math.round(clamp((value + m) * 255, 0, 255));
  });
}

/**
 * 将 RGB 通道换算为 HSL 分量。
 * @param rgb 红、绿、蓝通道值。
 * @returns 色相角度、饱和度百分比与亮度百分比。
 */
function hslFromRgb(rgb: readonly number[]): [number, number, number] {
  const [
    r,
    g,
    b
  ] = rgb.map(value => {
    return value / 255;
  });

  const min = Math.min(r, g, b);

  const max = Math.max(r, g, b);

  const delta = max - min;

  const l = (max + min) / 2;

  let h = 0;

  let s = 0;

  if (delta !== 0) {
    s = delta / (1 - Math.abs(2 * l - 1));
    h = max === r ? ((g - b) / delta) % 6 : (max === g ? (b - r) / delta + 2 : (r - g) / delta + 4);
    h = (h * 60 + 360) % 360;
  }

  return [
    round(h),
    round(s * 100),
    round(l * 100)
  ];
}

/**
 * 解析颜色文本并生成各格式的显示值。
 * @param text HEX、RGB 或 HSL 颜色文本。
 * @returns 同一颜色的三种表示。
 */
function convertColor(text: string): IColorDescription {
  const input = limited(text.trim(), 100).toLowerCase();

  let rgb: number[];

  if ((/^#(?:[\da-f]{3}|[\da-f]{6})$/).test(input)) {
    const value = input.length === 4 ? input.slice(1).replaceAll(/./g, char => {
      return char + char;
    }) : input.slice(1);

    rgb = [
      0,
      2,
      4
    ].map(index => {
      return Number.parseInt(value.slice(index, index + 2), 16);
    });
  } else {
    const channels = input.match(/^rgb\(\s*(\d+(?:\.\d+)?)\s*,\s*(\d+(?:\.\d+)?)\s*,\s*(\d+(?:\.\d+)?)\s*\)$/);

    const hsl = input.match(/^hsl\(\s*(-?\d+(?:\.\d+)?)(?:deg)?\s*,\s*(\d+(?:\.\d+)?)%\s*,\s*(\d+(?:\.\d+)?)%\s*\)$/);

    if (channels) {
      const values = channels.slice(1).map(Number);

      if (values.some(value => {
        return !range(value, 0, 255);
      })) {
        throw new Error("RGB 通道必须在 0–255 之间。");
      }

      rgb = values.map(value => {
        return Math.round(value);
      });
    } else if (hsl) {
      const [
        h,
        s,
        l
      ] = hsl.slice(1).map(Number);

      if (!Number.isFinite(h) || !range(s, 0, 100) || !range(l, 0, 100)) {
        throw new Error("HSL 饱和度和亮度必须在 0–100% 之间。");
      }

      rgb = rgbFromHsl(h, s, l);
    } else {
      throw new Error("请输入 HEX、rgb(r, g, b) 或 hsl(h, s%, l%) 颜色。");
    }
  }

  const [
    h,
    s,
    l
  ] = hslFromRgb(rgb);

  const hex = rgb.map(value => {
    return value.toString(16).padStart(2, "0");
  }).join("").toUpperCase();

  return {
    hex: `#${hex}`,
    rgb: `rgb(${rgb.join(", ")})`,
    hsl: `hsl(${h}, ${s}%, ${l}%)`
  };
}

/**
 * 将文本按 UTF-8 编码，分块转为 Base64。
 * @param text 待编码的文本。
 * @returns 标准 Base64 字符串。
 */
function encodeBase64(text: string): string {
  const bytes = new TextEncoder().encode(limited(text));

  let binary = "";

  const chunkSize = 8192;

  for (let start = 0; start < bytes.length; start += chunkSize) {
    binary += String.fromCodePoint(...bytes.subarray(start, start + chunkSize));
  }

  // eslint-disable-next-line unicorn/prefer-uint8array-base64 -- 兼容尚未提供 Uint8Array.toBase64 的浏览器。
  return btoa(binary);
}

/**
 * 校验 Base64 后严格按 UTF-8 解码。
 * @param text 允许包含空白或省略尾部填充的 Base64 字符串。
 * @returns 解码后的文本。
 */
function decodeBase64(text: string): string {
  let input = limited(text, MAX_ENCODED_TEXT_LENGTH).replaceAll(/\s/g, "");

  if (!(/^[A-Z0-9+/]*={0,2}$/i).test(input) || input.length % 4 === 1 || (input.includes("=") && input.length % 4 !== 0)) {
    throw new Error("请输入有效的标准 Base64 文本。");
  }

  input = input.padEnd(Math.ceil(input.length / 4) * 4, "=");

  try {
    // eslint-disable-next-line unicorn/prefer-uint8array-base64 -- 兼容尚未提供 Uint8Array.fromBase64 的浏览器。
    const binary = atob(input);

    const bytes = Uint8Array.from(binary, char => {
      return char.codePointAt(0) ?? 0;
    });

    return new TextDecoder("utf-8", {
      fatal: true
    }).decode(bytes);
  } catch {
    throw new Error("Base64 内容无效或解码后不是 UTF-8 文本。");
  }
}

/**
 * 统一校验编码转换操作及输入长度。
 * @param text 待转换的文本。
 * @param mode URL 或 Base64 编码方式。
 * @param direction 编码或解码方向。
 * @returns 转换后的文本。
 */
function transformEncoding(text: string, mode: TEncodingMode, direction: TEncodingDirection): string {
  if (direction !== "encode" && direction !== "decode") {
    throw new Error("请选择编码或解码。");
  }

  limited(text, direction === "decode" ? MAX_ENCODED_TEXT_LENGTH : MAX_TEXT_LENGTH);

  if (mode === "base64") {
    return direction === "encode" ? encodeBase64(text) : decodeBase64(text);
  }

  if (mode !== "url") {
    throw new Error("请选择编码类型。");
  }

  try {
    return direction === "encode" ? encodeURIComponent(text) : decodeURIComponent(text);
  } catch {
    throw new Error("文本或 URL 百分号编码无效。");
  }
}

export {
  MAX_TEXT_LENGTH, MAX_ENCODED_TEXT_LENGTH, MAX_MARKDOWN_LENGTH,
  transformJson, dateFromTimestamp, dateFromText, formatDateInput, describeDate,
  convertColor, encodeBase64, decodeBase64, transformEncoding
};
export type {
  TJsonAction, TTimestampUnit, TDateZone, TEncodingMode, TEncodingDirection
};

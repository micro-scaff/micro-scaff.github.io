/** 转换时间戳与日期文本，保留原始毫秒精度并提供本地时区信息。 */
import {
  formatDateInput,
  pad
} from "../../utils/date.ts";
import type {
  TDateZone
} from "../../utils/date.ts";

type TTimestampUnit = "seconds" | "milliseconds";

interface IDateDescription {
  milliseconds: string;
  seconds: string;
  iso: string;
  local: string;
  localZone: string;
  localOffset: string;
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

  // 先在十进制文本上补齐三位小数，再一次性转成整数。大时间戳先转浮点秒会丢失毫秒精度。
  const [
    whole,
    fraction = ""
  ] = input.split(".");

  const milliseconds = Number(unit === "seconds" ? whole + fraction.padEnd(3, "0") : input);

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

export {
  dateFromText, dateFromTimestamp, describeDate
};
export type {
  IDateDescription, TTimestampUnit
};

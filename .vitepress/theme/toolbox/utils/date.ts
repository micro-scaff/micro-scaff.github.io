/** 为日期转换和图片计数历史提供统一的时间格式和补零规则。 */
type TDateZone = "local" | "utc";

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

export {
  formatDateInput, pad
};
export type { TDateZone };

/**
 * 通用转换函数：JSON、日期、颜色与编码共用输入限制和明确的错误提示。
 * 日期显示截取到百分之一秒，但底层时间戳和 ISO 结果保留完整毫秒，避免显示规则损坏数据。
 */
/** Browser-only developer utilities; pure transforms are shared with the tests. */
export const MAX_TEXT_LENGTH = 100_000;
export const MAX_ENCODED_TEXT_LENGTH = MAX_TEXT_LENGTH * 9;
export const MAX_MARKDOWN_LENGTH = 30_000;

function limited(text, max = MAX_TEXT_LENGTH) {
  if (text.length > max) throw new Error(`输入内容不能超过 ${max.toLocaleString()} 个字符。`);
  return text;
}

export function transformJson(text, action) {
  const value = JSON.parse(limited(text));
  if (action === 'validate') return text;
  if (action !== 'format' && action !== 'compress') throw new Error('请选择 JSON 操作。');
  return JSON.stringify(value, null, action === 'format' ? 2 : 0);
}

export function dateFromTimestamp(text, unit) {
  const input = text.trim();
  if (!/^-?\d+(?:\.\d{1,3})?$/.test(input)) throw new Error('请输入有效的数字时间戳（秒最多支持 3 位小数）。');
  if (unit !== 'seconds' && unit !== 'milliseconds') throw new Error('请选择时间戳单位。');
  if (unit === 'milliseconds' && !/^-?\d+$/.test(input)) throw new Error('毫秒时间戳必须为整数。');
  const amount = Number(input);
  // Round to integer milliseconds to avoid floating-point artifacts in fractional seconds.
  const milliseconds = unit === 'seconds' ? Math.round(amount * 1000) : amount;
  if (!Number.isSafeInteger(milliseconds) || Math.abs(milliseconds) > 8.64e15) throw new Error('时间戳超出 JavaScript 日期支持的范围。');
  return new Date(milliseconds);
}

export function dateFromText(text, zone) {
  const parts = text.trim().match(/^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})(?::(\d{2})(?:\.(\d{1,3}))?)?$/);
  if (!parts) throw new Error('请使用 YYYY-MM-DD HH:mm:ss.SS 格式（秒和小数可省略，小数最多 3 位）。');
  const [, y, m, d, hour, minute, second = '0', fraction = '0'] = parts;
  const fields = [Number(y), Number(m) - 1, Number(d), Number(hour), Number(minute), Number(second), Number(fraction.padEnd(3, '0'))];
  const [year, month, day, h, min, s, ms] = fields;
  if (zone !== 'utc' && zone !== 'local') throw new Error('请选择日期时区。');
  const date = new Date(0);
  if (zone === 'utc') {
    date.setUTCFullYear(year, month, day);
    date.setUTCHours(h, min, s, ms);
  } else {
    date.setFullYear(year, month, day);
    date.setHours(h, min, s, ms);
  }
  const actual = zone === 'utc'
    ? [date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate(), date.getUTCHours(), date.getUTCMinutes(), date.getUTCSeconds(), date.getUTCMilliseconds()]
    : [date.getFullYear(), date.getMonth(), date.getDate(), date.getHours(), date.getMinutes(), date.getSeconds(), date.getMilliseconds()];
  if (fields.some((field, index) => field !== actual[index])) throw new Error('日期或时间不存在，请检查月份、天数和时区。');
  return date;
}

const pad = (n, digits = 2) => String(n).padStart(digits, '0');
/** Format a Date for the date-time input in the selected timezone. */
export function formatDateInput(date, zone = 'local') {
  if (!Number.isFinite(date.getTime())) throw new Error('日期无效。');
  if (zone !== 'utc' && zone !== 'local') throw new Error('请选择日期时区。');
  const [year, month, day, hour, minute, second, milliseconds] = zone === 'utc'
    ? [date.getUTCFullYear(), date.getUTCMonth() + 1, date.getUTCDate(), date.getUTCHours(), date.getUTCMinutes(), date.getUTCSeconds(), date.getUTCMilliseconds()]
    : [date.getFullYear(), date.getMonth() + 1, date.getDate(), date.getHours(), date.getMinutes(), date.getSeconds(), date.getMilliseconds()];
  return `${pad(year, 4)}-${pad(month)}-${pad(day)} ${pad(hour)}:${pad(minute)}:${pad(second)}.${pad(Math.floor(milliseconds / 10))}`;
}
export function describeDate(date) {
  const milliseconds = date.getTime();
  if (!Number.isFinite(milliseconds)) throw new Error('日期无效。');
  const offset = -date.getTimezoneOffset();
  const localZone = Intl.DateTimeFormat().resolvedOptions().timeZone || '浏览器本地时区';
  const offsetText = `${offset < 0 ? '-' : '+'}${pad(Math.floor(Math.abs(offset) / 60))}:${pad(Math.abs(offset) % 60)}`;
  const local = formatDateInput(date, 'local');
  return { milliseconds: String(milliseconds), seconds: String(milliseconds / 1000), iso: date.toISOString(), local, localZone, localOffset: `UTC${offsetText}` };
}

function range(n, min, max) { return Number.isFinite(n) && n >= min && n <= max; }
const clamp = (number, min, max) => Math.max(min, Math.min(max, number));
const round = (value, digits = 1) => Number(value.toFixed(digits));
function rgbFromHsl(hue, saturation, lightness) {
  const h = ((hue % 360) + 360) % 360;
  const s = saturation / 100;
  const l = lightness / 100;
  const c = (1 - Math.abs(2 * l - 1)) * s;
  const x = c * (1 - Math.abs((h / 60) % 2 - 1));
  const m = l - c / 2;
  const rgb = h < 60 ? [c, x, 0] : h < 120 ? [x, c, 0] : h < 180 ? [0, c, x] : h < 240 ? [0, x, c] : h < 300 ? [x, 0, c] : [c, 0, x];
  return rgb.map(value => Math.round(clamp((value + m) * 255, 0, 255)));
}
function hslFromRgb(rgb) {
  const [r, g, b] = rgb.map(value => value / 255);
  const min = Math.min(r, g, b);
  const max = Math.max(r, g, b);
  const delta = max - min;
  const l = (max + min) / 2;
  let h = 0;
  let s = 0;
  if (delta !== 0) {
    s = delta / (1 - Math.abs(2 * l - 1));
    h = max === r ? ((g - b) / delta) % 6 : max === g ? (b - r) / delta + 2 : (r - g) / delta + 4;
    h = (h * 60 + 360) % 360;
  }
  return [round(h), round(s * 100), round(l * 100)];
}
export function convertColor(text) {
  const input = limited(text.trim(), 100).toLowerCase();
  let rgb;
  if (/^#(?:[\da-f]{3}|[\da-f]{6})$/.test(input)) {
    const value = input.length === 4 ? input.slice(1).replace(/./g, char => char + char) : input.slice(1);
    rgb = [0, 2, 4].map(index => parseInt(value.slice(index, index + 2), 16));
  } else {
    const channels = input.match(/^rgb\(\s*(\d+(?:\.\d+)?)\s*,\s*(\d+(?:\.\d+)?)\s*,\s*(\d+(?:\.\d+)?)\s*\)$/);
    const hsl = input.match(/^hsl\(\s*(-?\d+(?:\.\d+)?)(?:deg)?\s*,\s*(\d+(?:\.\d+)?)%\s*,\s*(\d+(?:\.\d+)?)%\s*\)$/);
    if (channels) {
      const values = channels.slice(1).map(Number);
      if (values.some(value => !range(value, 0, 255))) throw new Error('RGB 通道必须在 0–255 之间。');
      rgb = values.map(Math.round);
    } else if (hsl) {
      const [h, s, l] = hsl.slice(1).map(Number);
      if (!Number.isFinite(h) || !range(s, 0, 100) || !range(l, 0, 100)) throw new Error('HSL 饱和度和亮度必须在 0–100% 之间。');
      rgb = rgbFromHsl(h, s, l);
    } else throw new Error('请输入 HEX、rgb(r, g, b) 或 hsl(h, s%, l%) 颜色。');
  }
  const [h, s, l] = hslFromRgb(rgb);
  return { hex: '#' + rgb.map(value => value.toString(16).padStart(2, '0')).join('').toUpperCase(), rgb: `rgb(${rgb.join(', ')})`, hsl: `hsl(${h}, ${s}%, ${l}%)` };
}

export function encodeBase64(text) {
  const bytes = new TextEncoder().encode(limited(text));
  let binary = '';
  const chunkSize = 8192;
  for (let start = 0; start < bytes.length; start += chunkSize) binary += String.fromCharCode(...bytes.subarray(start, start + chunkSize));
  return btoa(binary);
}
export function decodeBase64(text) {
  let input = limited(text, MAX_ENCODED_TEXT_LENGTH).replace(/\s/g, '');
  if (!/^[A-Za-z0-9+/]*={0,2}$/.test(input) || input.length % 4 === 1 || (input.includes('=') && input.length % 4 !== 0)) throw new Error('请输入有效的标准 Base64 文本。');
  input = input.padEnd(Math.ceil(input.length / 4) * 4, '=');
  try {
    const binary = atob(input);
    const bytes = Uint8Array.from(binary, char => char.charCodeAt(0));
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch { throw new Error('Base64 内容无效或解码后不是 UTF-8 文本。'); }
}
export function transformEncoding(text, mode, direction) {
  if (direction !== 'encode' && direction !== 'decode') throw new Error('请选择编码或解码。');
  limited(text, direction === 'decode' ? MAX_ENCODED_TEXT_LENGTH : MAX_TEXT_LENGTH);
  if (mode === 'base64') return direction === 'encode' ? encodeBase64(text) : decodeBase64(text);
  if (mode !== 'url') throw new Error('请选择编码类型。');
  try { return direction === 'encode' ? encodeURIComponent(text) : decodeURIComponent(text); }
  catch { throw new Error('文本或 URL 百分号编码无效。'); }
}

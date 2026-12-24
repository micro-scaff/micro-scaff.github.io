/** 校验并转换 HEX、RGB 和 HSL 颜色，统一各通道的范围和显示精度。 */
import {
  limited
} from "../../utils/text.ts";

interface IColorDescription {
  hex: string;
  rgb: string;
  hsl: string;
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

export { convertColor };
export type { IColorDescription };

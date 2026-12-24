/** 在不同图像尺度上用梯度投票定位圆心，按圆周边缘覆盖率统计相连的管材与棒材端面。 */
import {
  getGrayscale,
  MAX_INDUSTRIAL_COUNT
} from "./object-count.ts";
import type {
  ICountBox
} from "./object-count.ts";

interface IPlane {
  width: number;
  height: number;
  pixels: Float32Array;
}

interface IGradients {
  width: number;
  height: number;
  dx: Float32Array;
  dy: Float32Array;
  strength: Float32Array;
}

interface ICircle {
  x: number;
  y: number;
  radius: number;
  score: number;
}

const MAX_RADIUS = 24;

const SAMPLE_COUNT = 48;

const unitX = new Float32Array(SAMPLE_COUNT);

const unitY = new Float32Array(SAMPLE_COUNT);

for (let i = 0; i < SAMPLE_COUNT; i++) {
  const angle = i * 2 * Math.PI / SAMPLE_COUNT;

  unitX[i] = Math.cos(angle);
  unitY[i] = Math.sin(angle);
}

/**
 * 对相邻四个像素取均值，下一层以相同计算量覆盖两倍直径。
 * @param plane 当前灰度图。
 * @returns 宽高减半的灰度图。
 */
function downsample(plane: IPlane): IPlane {
  const width = Math.floor(plane.width / 2);

  const height = Math.floor(plane.height / 2);

  const pixels = new Float32Array(width * height);

  const source = plane.pixels;

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = 2 * (y * plane.width + x);

      pixels[y * width + x] = (source[i] + source[i + 1] + source[i + plane.width] + source[i + plane.width + 1]) / 4;
    }
  }

  return {
    width,
    height,
    pixels
  };
}

/**
 * 以 3 × 3 高斯核平滑，再计算归一化梯度，抑制弱纹理的虚假圆心。
 * @param plane 当前灰度图。
 * @param contrast 最小亮度差，透明端面可用多层轮廓互相验证，允许更弱的边缘。
 * @returns 水平梯度、垂直梯度及边缘强度。
 */
function gradients(plane: IPlane, contrast: number): IGradients {
  const {
    width, height, pixels
  } = plane;

  const blurred = new Float32Array(pixels);

  const dx = new Float32Array(pixels.length);

  const dy = new Float32Array(pixels.length);

  const strength = new Float32Array(pixels.length);

  for (let y = 1; y < height - 1; y++) {
    for (let x = 1; x < width - 1; x++) {
      const i = y * width + x;

      const corners = pixels[i - width - 1] + pixels[i - width + 1] + pixels[i + width - 1] + pixels[i + width + 1];

      const sides = pixels[i - 1] + pixels[i + 1] + pixels[i - width] + pixels[i + width];

      blurred[i] = (corners + 2 * sides + 4 * pixels[i]) / 16;
    }
  }

  for (let y = 1; y < height - 1; y++) {
    for (let x = 1; x < width - 1; x++) {
      const i = y * width + x;

      const gx = blurred[i + 1] - blurred[i - 1];

      const gy = blurred[i + width] - blurred[i - width];

      const magnitude = Math.hypot(gx, gy);

      if (magnitude >= contrast) {
        dx[i] = gx / magnitude;
        dy[i] = gy / magnitude;
        strength[i] = magnitude;
      }
    }
  }

  return {
    width,
    height,
    dx,
    dy,
    strength
  };
}

/**
 * 只保留沿梯度方向的局部强边缘，朝法线两端投票，兼容亮底暗面和暗底亮面。
 * @param edges 当前尺度的边缘方向和强度。
 * @param minimum 最小检测半径，单位为像素。
 * @returns 聚合相邻 3 × 3 像素后的圆心票数。
 */
function voteCenters(edges: IGradients, minimum: number): Uint16Array {
  const {
    width, height, dx, dy, strength
  } = edges;

  const votes = new Uint16Array(width * height);

  const totals = new Uint16Array(width * height);

  for (let i = 0; i < strength.length; i++) {
    if (strength[i] === 0) {
      continue;
    }

    const step = Math.round(dx[i]) + Math.round(dy[i]) * width;

    if (strength[i] < strength[i - step] || strength[i] <= strength[i + step]) {
      continue;
    }

    const x = i % width;

    const y = Math.floor(i / width);

    for (let r = minimum; r <= MAX_RADIUS; r++) {
      const cx = Math.round(r * dx[i]);

      const cy = Math.round(r * dy[i]);

      const offset = cy * width + cx;

      if (x + cx >= 0 && x + cx < width && y + cy >= 0 && y + cy < height) {
        votes[i + offset]++;
      }

      if (x >= cx && x - cx < width && y >= cy && y - cy < height) {
        votes[i - offset]++;
      }
    }
  }

  for (let i = width + 1; i < votes.length - width - 1; i++) {
    for (let j = i - width; j <= i + width; j += width) {
      totals[i] += votes[j - 1] + votes[j] + votes[j + 1];
    }
  }

  return totals;
}

/**
 * 逐个方向采样，分别统计径向变亮与变暗的边缘，避免把两种极性混作完整轮廓。
 * @param edges 当前图层的梯度。
 * @param x 候选中心横坐标。
 * @param y 候选中心纵坐标。
 * @param radius 采样半径。
 * @param tolerance 径向容差，精查时允许轮廓有一个像素偏差。
 * @returns 整数部分为方向一致的采样点数，小数部分为打破平局的对比度权重。
 */
function ringSupport(edges: IGradients, x: number, y: number, radius: number, tolerance: number): number {
  const {
    width, height, dx, dy, strength
  } = edges;

  let outward = 0;

  let inward = 0;

  let intensity = 0;

  for (let k = 0; k < SAMPLE_COUNT; k++) {
    let radial = 0;

    let weight = 0;

    for (let r = radius - tolerance; r <= radius + tolerance; r++) {
      const px = Math.round(x + unitX[k] * r);

      const py = Math.round(y + unitY[k] * r);

      if (px >= 0 && py >= 0 && px < width && py < height) {
        const i = py * width + px;

        const alignment = unitX[k] * dx[i] + unitY[k] * dy[i];

        if (Math.abs(alignment) > Math.abs(radial)) {
          radial = alignment;
          weight = strength[i];
        }
      }
    }

    // 仅统计与半径夹角接近 0 或 180 度的法线。
    if (Math.abs(radial) < 0.95) {
      continue;
    }

    if (radial > 0) {
      outward++;
    } else {
      inward++;
    }

    intensity += weight;
  }

  return Math.max(outward, inward) + intensity / (SAMPLE_COUNT * 400);
}

/**
 * 粗筛多个半径后，只对最吻合的圆周做带容差的精查。
 * @param edges 当前图层的梯度。
 * @param x 候选中心横坐标。
 * @param y 候选中心纵坐标。
 * @param minimum 最小检测半径。
 * @returns 通过圆周一致性检查的圆，缺边过多时不返回结果。
 */
function fitCircle(edges: IGradients, x: number, y: number, minimum: number): ICircle | undefined {
  const maximum = Math.min(MAX_RADIUS, x + 1, y + 1, edges.width - x, edges.height - y);

  let best = 0;

  let radius = 0;

  for (let r = minimum; r <= maximum; r++) {
    const support = ringSupport(edges, x, y, r, 0);

    if (support > best) {
      best = support;
      radius = r;
    }
  }

  if (best < SAMPLE_COUNT * 0.38) {
    return;
  }

  const hits = Math.floor(ringSupport(edges, x, y, radius, 1));

  // 方形边缘在四个角附近也可能聚票，要求至少 60% 的法线指向同一圆心。
  if (hits < SAMPLE_COUNT * 0.6) {
    return;
  }

  return {
    x,
    y,
    radius,
    score: Math.round(hits * 100 / SAMPLE_COUNT)
  };
}

/**
 * 验证透明端面的多层同心结构。沿半径分成三段，内外边缘可以有不同的明暗方向。
 * 每个圆心只保留支持度最高的外径，避免把笔帽的内圈当成另一支笔。
 * @param edges 当前图层的梯度。
 * @param x 圆心横坐标。
 * @param y 圆心纵坐标。
 * @returns 三段均有足够径向边缘的圆，只有单层边缘时返回 undefined。
 */
function fitConcentric(edges: IGradients, x: number, y: number): ICircle | undefined {
  const support = new Uint8Array(MAX_RADIUS + 1);

  let best = 0;

  let radius = 0;

  for (let r = 3; r <= MAX_RADIUS; r++) {
    support[r] = Math.floor(ringSupport(edges, x, y, r, 1));

    if (r < 12 || support[r] < SAMPLE_COUNT / 3) {
      continue;
    }

    const split = Math.round(r / 3) + 1;

    const inner = Math.max(...support.subarray(3, split));

    const middle = Math.max(...support.subarray(split, Math.round(r * 2 / 3) + 1));

    const total = inner + middle + support[r];

    if (Math.min(inner, middle) >= SAMPLE_COUNT / 3 && total >= best) {
      best = total;
      radius = r;
    }
  }

  const score = Math.round(best * 100 / (3 * SAMPLE_COUNT));

  if (score >= 44) {
    return {
      x,
      y,
      radius,
      score
    };
  }
}

/**
 * 在局部票数峰值处验证圆周，按像素中心映射回原图坐标。
 * @param plane 当前尺度的灰度图。
 * @param scale 当前像素对应的原图像素数。
 * @param candidates 各尺度共用的候选列表。
 * @param concentric 是否要求多层同心边缘。
 * @returns {void} 无返回值
 */
function collectCircles(plane: IPlane, scale: number, candidates: ICircle[], concentric: boolean): void {
  const minimum = concentric ? 3 : (scale === 1 ? 5 : 10);

  // 同心端面需要多层边缘共同指向圆心，提高投票门槛以排除背景弱纹理。
  const minVotes = concentric ? 220 : 30;

  const edges = gradients(plane, concentric ? 4 : 12);

  const totals = voteCenters(edges, minimum);

  const {
    width, height
  } = plane;

  for (let y = minimum - 1; y <= height - minimum; y++) {
    for (let x = minimum - 1; x <= width - minimum; x++) {
      const i = y * width + x;

      const votes = totals[i];

      const peak = votes >= minVotes && votes > totals[i - 1] && votes > totals[i - width] &&
        votes >= totals[i + 1] && votes >= totals[i + width];

      const circle = peak && (concentric ? fitConcentric(edges, x, y) : fitCircle(edges, x, y, minimum));

      if (circle) {
        candidates.push({
          x: (x + 0.5) * scale,
          y: (y + 0.5) * scale,
          radius: circle.radius * scale,
          score: circle.score
        });
      }
    }
  }
}

/**
 * 按邻近关系筛选直径接近的多层端面，允许圆群只占画面的一小部分。
 * 筛除孤立的反光点或衣物纽扣，避免干扰成束物件的计数。
 * @param circles 多尺度去重后的同心端面。
 * @returns 有足够清晰端面支持的密集圆群。
 */
function clusteredCircles(circles: ICircle[]): ICircle[] {
  const seen = new Set<ICircle>();

  const output: ICircle[] = [];

  for (const seed of circles) {
    if (seen.has(seed)) {
      continue;
    }

    const group = [
      seed
    ];

    seen.add(seed);
    let strong = 0;

    // 以直径为尺度向相邻端面扩展，组内允许少量因透视、遮挡而较弱的端面。
    let cursor = 0;

    while (cursor < group.length) {
      const item = group[cursor++];

      if (item.score >= 65) {
        strong++;
      }

      for (const other of circles) {
        const similar = Math.min(item.radius, other.radius) >= Math.max(item.radius, other.radius) * 0.67;

        const reach = (item.radius + other.radius) * 1.8;

        if (!seen.has(other) && similar && Math.hypot(item.x - other.x, item.y - other.y) <= reach) {
          group.push(other);
          seen.add(other);
        }
      }
    }

    if (group.length >= 4 && strong >= group.length / 3) {
      output.push(...group);
    }
  }

  return output;
}

/**
 * 统计正视图中的管材、棒材或成束笔帽等圆形端面。
 * @param image 最长边已缩至 900 像素以内的 RGBA 图片。
 * @param concentric 为 true 时只保留成组的多层同心端面。
 * @returns 去除同心轮廓和跨尺度重复项的端面百分比框。
 */
function detectCircles(image: ImageData, concentric = false): ICountBox[] {
  const {
    width, height
  } = image;

  let plane: IPlane = {
    width,
    height,
    pixels: getGrayscale(image)
  };

  const candidates: ICircle[] = [];

  const circles: ICircle[] = [];

  for (let scale = 1; Math.min(plane.width, plane.height) >= 10; scale *= 2) {
    collectCircles(plane, scale, candidates, concentric);

    if (Math.min(plane.width, plane.height) < 40) {
      break;
    }

    plane = downsample(plane);
  }

  // 多层结构优先采用有足够边缘支持的外圈，避免内圈在高分辨率下抢占同一圆心。
  candidates.sort((a, b) => {
    return concentric ? b.score * Math.sqrt(b.radius) - a.score * Math.sqrt(a.radius) : b.score - a.score;
  });

  for (const circle of candidates) {
    if (circles.some(other => {
      return (circle.x - other.x) ** 2 + (circle.y - other.y) ** 2 < (0.7 * (circle.radius + other.radius)) ** 2;
    })) {
      continue;
    }

    circles.push(circle);

    if (circles.length > MAX_INDUSTRIAL_COUNT) {
      throw new Error("目标过多，请裁剪图片后分批计数。");
    }
  }

  const selected = concentric ? clusteredCircles(circles) : circles;

  return selected.map(({
    x, y, radius, score
  }) => {
    const left = Math.max(0, x - radius);

    const top = Math.max(0, y - radius);

    return {
      label: "圆形端面",
      round: true,
      score,
      left: 100 * left / width,
      top: 100 * top / height,
      width: 100 * (Math.min(width, x + radius) - left) / width,
      height: 100 * (Math.min(height, y + radius) - top) / height
    };
  });
}

export { detectCircles };

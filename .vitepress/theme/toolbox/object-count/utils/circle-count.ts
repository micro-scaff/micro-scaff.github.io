/** 用多尺度梯度投票定位管材和成束笔帽，校正圆心并合并重复轮廓。逐行分段兼容无工作线程的手机。 */
import {
  APPEARANCE_SIZE,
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
  zoom: number;
  width: number;
  height: number;
  offsets: Int32Array;
  dx: Float32Array;
  dy: Float32Array;
  strength: Float32Array;
  blurred: Float32Array;
  support: Uint8Array;
}

interface ICircle {
  x: number;
  y: number;
  radius: number;
  score: number;
}

interface ICandidate extends ICircle {
  priority: number;
}

const MAX_RADIUS = 24;

const SAMPLE_COUNT = 48;

/** 至少六成采样方向能验证多层轮廓，才把这个圆心当作成束端面的可靠参照。 */
const STRONG_SUPPORT = 60;

const unitX = new Float32Array(SAMPLE_COUNT);

const unitY = new Float32Array(SAMPLE_COUNT);

for (let i = 0; i < SAMPLE_COUNT; i++) {
  const angle = i * 2 * Math.PI / SAMPLE_COUNT;

  unitX[i] = Math.cos(angle);
  unitY[i] = Math.sin(angle);
}

/**
 * 每张图独占一份工作区，各尺度和两轮端面检测复用，避免手机频繁分配大数组。
 * @param image 本次计数的输入图像。
 * @param checkBundle 是否需要验证多层端面。只查普通圆时按原图分配内存。
 * @returns 初始内容全为零的梯度和临时灰度缓冲区。
 */
function createCircleWorkspace(image: ImageData, checkBundle = true): IGradients {
  const longest = Math.max(image.width, image.height);

  // 小图里相邻环带有时只隔一两个像素。仅在有空间放大至少一半时补采样，
  // 保持同心环之间的间距，同时不超过手机原有的长边上限。
  const zoom = checkBundle && longest * 1.5 <= APPEARANCE_SIZE ? Math.min(2, APPEARANCE_SIZE / longest) : 1;

  const size = Math.round(image.width * zoom) * Math.round(image.height * zoom);

  return {
    zoom,
    width: image.width,
    height: image.height,
    offsets: new Int32Array((MAX_RADIUS + 2) * SAMPLE_COUNT),
    dx: new Float32Array(size),
    dy: new Float32Array(size),
    strength: new Float32Array(size),
    blurred: new Float32Array(size),
    support: new Uint8Array(MAX_RADIUS + 1)
  };
}

/**
 * 双线性插值只用于小图的同心端面检测。按像素中心对齐，边缘复制最近像素，
 * 让工作线程和主线程使用同样的采样方式，保留原图供普通轮廓和通用模型使用。
 * @param image 尚未叠加标记的输入图片。
 * @param zoom 采样倍率，原尺寸为 1，最大为 2。
 * @returns 分段生成的独立灰度图，后续金字塔可以在其中原地缩小。
 */
function *samplePlane(image: ImageData, zoom: number): Generator<void, IPlane> {
  const source = getGrayscale(image);

  if (zoom === 1) {
    return {
      width: image.width,
      height: image.height,
      pixels: source
    };
  }

  const width = Math.round(image.width * zoom);

  const height = Math.round(image.height * zoom);

  const pixels = new Float32Array(width * height);

  for (let y = 0; y < height; y++) {
    if (y % 32 === 0) {
      yield;
    }

    const sy = Math.max(0, (y + 0.5) * image.height / height - 0.5);

    const top = Math.floor(sy);

    const bottom = Math.min(top + 1, image.height - 1);

    const dy = sy - top;

    for (let x = 0; x < width; x++) {
      const sx = Math.max(0, (x + 0.5) * image.width / width - 0.5);

      const left = Math.floor(sx);

      const right = Math.min(left + 1, image.width - 1);

      const dx = sx - left;

      const upper = source[top * image.width + left] * (1 - dx) + source[top * image.width + right] * dx;

      const lower = source[bottom * image.width + left] * (1 - dx) + source[bottom * image.width + right] * dx;

      pixels[y * width + x] = upper * (1 - dy) + lower * dy;
    }
  }

  return {
    width,
    height,
    pixels
  };
}

/**
 * 对相邻四个像素取均值。输出索引始终不大于已读索引，可以原地缩小独立灰度图。
 * @param plane 当前灰度图。
 * @returns 宽高减半的灰度图。
 */
function downsample(plane: IPlane): IPlane {
  const width = Math.floor(plane.width / 2);

  const height = Math.floor(plane.height / 2);

  const source = plane.pixels;

  const pixels = source.subarray(0, width * height);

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
 * @param edges 复用的梯度工作区。每次只清理当前图层使用的部分，防止前一轮残留边缘。
 * @returns 分段写入水平梯度、垂直梯度及边缘强度。
 */
function *gradients(plane: IPlane, contrast: number, edges: IGradients): Generator<void, void> {
  const {
    width, height, pixels
  } = plane;

  const {
    dx, dy, strength, blurred
  } = edges;

  const minimumSquared = contrast * contrast;

  edges.width = width;
  edges.height = height;

  // 同一层所有候选共享采样位置，只需要在宽度变化后重算一次行偏移。
  for (let radius = 1; radius <= MAX_RADIUS + 1; radius++) {
    for (let k = 0; k < SAMPLE_COUNT; k++) {
      edges.offsets[radius * SAMPLE_COUNT + k] = Math.round(unitX[k] * radius) + Math.round(unitY[k] * radius) * width;
    }
  }

  blurred.set(pixels);
  dx.fill(0, 0, pixels.length);
  dy.fill(0, 0, pixels.length);
  strength.fill(0, 0, pixels.length);

  for (let y = 1; y < height - 1; y++) {
    if (y % 32 === 0) {
      yield;
    }

    for (let x = 1; x < width - 1; x++) {
      const i = y * width + x;

      const corners = pixels[i - width - 1] + pixels[i - width + 1] + pixels[i + width - 1] + pixels[i + width + 1];

      const sides = pixels[i - 1] + pixels[i + 1] + pixels[i - width] + pixels[i + width];

      blurred[i] = (corners + 2 * sides + 4 * pixels[i]) / 16;
    }
  }

  for (let y = 1; y < height - 1; y++) {
    if (y % 32 === 0) {
      yield;
    }

    for (let x = 1; x < width - 1; x++) {
      const i = y * width + x;

      const gx = blurred[i + 1] - blurred[i - 1];

      const gy = blurred[i + width] - blurred[i - width];

      // 亮度差的绝对值最多 255。先比较平方，弱边缘省去开方。
      const squared = gx * gx + gy * gy;

      if (squared >= minimumSquared) {
        const magnitude = Math.sqrt(squared);

        dx[i] = gx / magnitude;
        dy[i] = gy / magnitude;
        strength[i] = magnitude;
      }
    }
  }
}

/**
 * 只保留沿梯度方向的局部强边缘，朝法线两端投票，兼容亮底暗面和暗底亮面。
 * @param edges 当前尺度的边缘方向和强度。
 * @param minimum 最小检测半径，单位为像素。
 * @returns 聚合相邻 3 × 3 像素后的圆心票数。
 */
function *voteCenters(edges: IGradients, minimum: number): Generator<void, Uint16Array> {
  const {
    width, height, dx, dy, strength, blurred
  } = edges;

  // 计算完梯度后不再需要平滑图。每个 Float32 像素的四个字节恰好容纳两张 Uint16 票数图。
  const size = width * height;

  const votes = new Uint16Array(blurred.buffer, blurred.byteOffset, size);

  const totals = new Uint16Array(blurred.buffer, blurred.byteOffset + votes.byteLength, size);

  votes.fill(0);
  totals.fill(0);

  for (let i = 0; i < size; i++) {
    if (i % 16_384 === 0) {
      yield;
    }

    if (strength[i] === 0) {
      continue;
    }

    const step = Math.round(dx[i]) + Math.round(dy[i]) * width;

    if (strength[i] < strength[i - step] || strength[i] <= strength[i + step]) {
      continue;
    }

    const x = i % width;

    const y = Math.floor(i / width);

    // 内部像素按最大半径投票也不会越界，可省去每个半径的八次边界比较。
    const interior = x >= MAX_RADIUS && y >= MAX_RADIUS && x < width - MAX_RADIUS && y < height - MAX_RADIUS;

    for (let r = minimum; r <= MAX_RADIUS; r++) {
      const cx = Math.round(r * dx[i]);

      const cy = Math.round(r * dy[i]);

      const offset = cy * width + cx;

      if (interior || (x + cx >= 0 && x + cx < width && y + cy >= 0 && y + cy < height)) {
        votes[i + offset]++;
      }

      if (interior || (x >= cx && x - cx < width && y >= cy && y - cy < height)) {
        votes[i - offset]++;
      }
    }
  }

  for (let y = 1; y < height - 1; y++) {
    if (y % 32 === 0) {
      yield;
    }

    for (let x = 1; x < width - 1; x++) {
      const i = y * width + x;

      totals[i] = votes[i - width - 1] + votes[i - width] + votes[i - width + 1]
        + votes[i - 1] + votes[i] + votes[i + 1]
        + votes[i + width - 1] + votes[i + width] + votes[i + width + 1];
    }
  }

  return totals;
}

/**
 * 检查完全位于图内的圆，直接读取预计算的采样偏移。靠边的圆另行逐点检查边界。
 * @param edges 当前图层的梯度和圆周偏移。
 * @param center 圆心的一维像素索引。
 * @param radius 待检查的半径。
 * @param refine 为 true 时比较相邻三个半径，取各方向最吻合的边缘，减少缩放引起的断环。
 * @returns 径向支持分数，精查只需要方向一致的采样点数。
 */
function interiorSupport(edges: IGradients, center: number, radius: number, refine = false): number {
  const {
    offsets, dx, dy, strength
  } = edges;

  const base = radius * SAMPLE_COUNT;

  let outward = 0;

  let inward = 0;

  let intensity = 0;

  for (let k = 0; k < SAMPLE_COUNT; k++) {
    const offset = base + k;

    const i = center + offsets[offset];

    let radial = unitX[k] * dx[i] + unitY[k] * dy[i];

    if (refine) {
      const inner = center + offsets[offset - SAMPLE_COUNT];

      const outer = center + offsets[offset + SAMPLE_COUNT];

      const near = unitX[k] * dx[inner] + unitY[k] * dy[inner];

      const far = unitX[k] * dx[outer] + unitY[k] * dy[outer];

      if (Math.abs(near) >= Math.abs(radial)) {
        radial = near;
      }

      if (Math.abs(far) > Math.abs(radial)) {
        radial = far;
      }
    }

    if (radial >= 0.95) {
      outward++;
    } else if (radial <= -0.95) {
      inward++;
    } else {
      continue;
    }

    intensity += strength[i];
  }

  return Math.max(outward, inward) + (refine ? 0 : intensity / (SAMPLE_COUNT * 400));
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
  const margin = Math.min(x, y, edges.width - x - 1, edges.height - y - 1);

  const maximum = Math.min(MAX_RADIUS, margin + 1);

  const center = y * edges.width + x;

  let best = 0;

  let radius = 0;

  for (let r = minimum; r <= maximum; r++) {
    const support = r <= margin ? interiorSupport(edges, center, r) : ringSupport(edges, x, y, r, 0);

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
  const {
    support, width, height
  } = edges;

  const margin = Math.min(x, y, width - x - 1, height - y - 1);

  const center = y * width + x;

  let innerMax = 0;

  let best = 0;

  let radius = 0;

  for (let r = 3; r <= MAX_RADIUS; r++) {
    support[r] = margin > r ? interiorSupport(edges, center, r, true) : Math.floor(ringSupport(edges, x, y, r, 1));

    // 任意外径的内圈都在前 1/3 范围内。连内圈都没有时跳过后续精查，
    // 避免在纹理密集的照片中为每个反光点扫描到最大半径。
    innerMax = Math.max(innerMax, support[r]);

    if (r === MAX_RADIUS / 3 && innerMax < SAMPLE_COUNT / 3) {
      return;
    }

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
 * 相机的降采样、压缩和圆心落在像素之间都可能让票数峰值偏移。
 * 只在峰值本身证据不足时，复核周围一像素内仍有足够票数的位置。
 * @param edges 当前尺度的梯度缓冲区。
 * @param totals 每个像素的邻域总票数。
 * @param x 票数峰值横坐标。
 * @param y 票数峰值纵坐标。
 * @returns 同心结构最清晰的一个端面，所有位置都无法通过验证时返回 undefined。
 */
function refineCenter(edges: IGradients, totals: Uint16Array, x: number, y: number): ICircle | undefined {
  let best = fitConcentric(edges, x, y);

  if (best && best.score >= STRONG_SUPPORT) {
    return best;
  }

  const minimum = totals[y * edges.width + x] * 0.8;

  // 按行扫描峰值周围的 3 × 3 像素，跳过已检查的中心。
  for (let index = 0; index < 9; index++) {
    const row = y - 1 + Math.floor(index / 3);

    const col = x - 1 + index % 3;

    if (index === 4 || totals[row * edges.width + col] < minimum) {
      continue;
    }

    const candidate = fitConcentric(edges, col, row);

    if (candidate && (!best || candidate.score > best.score)) {
      best = candidate;
    }
  }

  return best;
}

/**
 * 在局部票数峰值处验证圆周，按像素中心映射回原图坐标。
 * @param plane 当前尺度的灰度图。
 * @param scale 当前像素对应的原图像素数。
 * @param candidates 各尺度共用的候选列表。
 * @param concentric 是否要求多层同心边缘。
 * @param edges 本次检测独占的梯度工作区。
 * @param contrast 本层保留的最小梯度，浅色端面允许更弱的亮度变化。
 * @returns 分段填充候选列表，调用方可在两段间让出主线程。
 */
function *collectCircles(plane: IPlane, scale: number, candidates: ICandidate[], concentric: boolean, edges: IGradients, contrast: number): Generator<void, void> {
  const minimum = concentric ? 3 : (scale === 1 ? 5 : 10);

  // 同心端面需要多层边缘共同指向圆心，提高投票门槛以排除背景弱纹理。
  const minVotes = concentric ? 220 : 30;

  yield* gradients(plane, contrast, edges);

  const totals = yield* voteCenters(edges, minimum);

  const {
    width, height
  } = plane;

  for (let y = minimum - 1; y <= height - minimum; y++) {

    // 高纹理背景会在一行内产生大量峰值，圆周验证比计算梯度更频繁地让出执行权。
    if (y % 4 === 0) {
      yield;
    }

    for (let x = minimum - 1; x <= width - minimum; x++) {
      const i = y * width + x;

      const votes = totals[i];

      const peak = votes >= minVotes && votes > totals[i - 1] && votes > totals[i - width] &&
        votes >= totals[i + 1] && votes >= totals[i + width];

      const circle = peak && (concentric ? refineCenter(edges, totals, x, y) : fitCircle(edges, x, y, minimum));

      if (circle) {
        const radius = circle.radius * scale;

        candidates.push({
          x: (circle.x + 0.5) * scale,
          y: (circle.y + 0.5) * scale,
          radius,
          score: circle.score,

          // 大尺度下多个相邻物体可能凑成大圆。还要看多少边缘真正投给了这个圆心。
          priority: concentric ? circle.score * votes * Math.sqrt(radius) : circle.score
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

      if (item.score >= STRONG_SUPPORT) {
        strong++;
      }

      for (const other of circles) {

        // 反光可能只留下清楚的内圈。两侧都有可靠的同心结构时，
        // 允许一侧按内圈估径；弱轮廓仍须与邻居的外径接近。
        const reliable = Math.min(item.score, other.score) >= STRONG_SUPPORT;

        const similar = Math.min(item.radius, other.radius) >= Math.max(item.radius, other.radius) * (reliable ? 0.4 : 0.6);

        const reach = (item.radius + other.radius) * (reliable ? 2 : 1.8);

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
 * 分段统计正视图中的管材、棒材或成束笔帽等圆形端面。
 * @param image 最长边已缩至 900 像素以内的 RGBA 图片。
 * @param concentric 为 true 时只保留成组的多层同心端面。
 * @param edges 本张图片复用的工作区，不与上一次计数共享。
 * @param lowContrast 平整且对比度很低的底图可降低单圈检测门槛，避免遗漏浅色薄壁管。
 * @returns 去除同心轮廓和跨尺度重复项的端面百分比框。
 */
function *detectCircleSteps(image: ImageData, concentric: boolean, edges: IGradients, lowContrast = false): Generator<void, ICountBox[]> {

  // 插值把相同的亮度变化分散到更多像素。按倍率折算梯度，避免小图中
  // 已经被 JPEG 压缩削弱的浅色环带在放大后再次被过滤。
  const contrast = concentric ? 4 / edges.zoom : (lowContrast ? 6 : 12);

  let plane = yield* samplePlane(image, concentric ? edges.zoom : 1);

  // 取采样后的真实宽高计算百分比，避免奇数尺寸取整使标记偏移。
  const {
    width, height
  } = plane;

  const candidates: ICandidate[] = [];

  const circles: ICircle[] = [];

  for (let scale = 1; Math.min(plane.width, plane.height) >= 10; scale *= 2) {
    yield* collectCircles(plane, scale, candidates, concentric, edges, contrast);

    if (Math.min(plane.width, plane.height) < 40) {
      break;
    }

    plane = downsample(plane);
  }

  // 先保留证据最强的候选，再去掉同一端面的内圈和跨尺度重复标记。
  candidates.sort((a, b) => {
    return b.priority - a.priority;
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

/**
 * 工作线程中可直接执行到结束，避免每个分段都触发异步调度。
 * @param steps 一次独立的检测步骤。
 * @returns 生成器完整执行后的结果，保留空数组与无法判断的区别。
 */
function finishSteps<T>(steps: Generator<void, T>): T {
  let step = steps.next();

  while (!step.done) {
    step = steps.next();
  }

  return step.value;
}

/**
 * 同步统计指定类型的圆形端面，供独立的圆形检测入口使用。
 * @param image 最长边已缩至 900 像素以内的 RGBA 图片。
 * @param concentric 为 true 时只保留成组的多层同心端面。
 * @returns 去重后的端面百分比框。
 */
function detectCircles(image: ImageData, concentric = false): ICountBox[] {
  return finishSteps(detectCircleSteps(image, concentric, createCircleWorkspace(image, concentric)));
}

export {
  createCircleWorkspace, detectCircles, detectCircleSteps, finishSteps
};

/** 提取分开摆放的零件或成束端面，工作线程与手机主线程分段计数共用同一套判定。 */
import {
  createCircleWorkspace,
  detectCircleSteps,
  finishSteps
} from "./circle-count.ts";
import type {
  ICountBox,
  IRegion
} from "./object-count.ts";
import {
  MAX_INDUSTRIAL_COUNT
} from "./object-count.ts";

interface IForeground {
  distance: Uint8ClampedArray;
  threshold: number;
  noise: number;
  smooth: boolean;
}

interface IPart {
  region: IRegion;
  appearance: IAppearance;
}

interface IEndFace {
  box: ICountBox;
  x: number;
  y: number;
}

/** 面积与长宽比取对数，使相同百分比的尺寸变化具有相同权重。 */
interface IAppearance {
  color: number[];
  logArea: number;
  elongation: number;
  density: number;
  corners: number;
}

/**
 * 将一个颜色分量按透明度合成到白底，避免改写传入的像素。
 * @param data RGBA 像素数组。
 * @param pixel 像素索引。
 * @param channel 红、绿、蓝的通道索引。
 * @returns 合成后的颜色分量。
 */
function channelValue(data: ImageData["data"], pixel: number, channel: number): number {
  const start = pixel * 4;

  return 255 - (255 - data[start + channel]) * data[start + 3] / 255;
}

/**
 * 用四条边的通道中位数估计渐变背景，边缘噪声越大，前景阈值越高。
 * @param image 已缩放的 RGBA 图像。
 * @returns 各像素的最大通道差和前景阈值。
 */
function *foreground(image: ImageData): Generator<void, IForeground> {
  const {
    data, width, height
  } = image;

  const distance = new Uint8ClampedArray(width * height);

  const across = Math.max(1, width - 1);

  const down = Math.max(1, height - 1);

  for (let channel = 0; channel < 3; channel++) {

    /**
     * 沿图像的一条边取中位数，避免少数边缘零件影响背景估计。
     * @param start 起始像素。
     * @param stride 像素间距。
     * @param length 采样点数。
     * @returns 当前通道的中位数。
     */
    const median = (start: number, stride: number, length: number): number => {
      const values = new Float32Array(length);

      for (let i = 0; i < length; i++) {
        values[i] = channelValue(data, start + i * stride, channel);
      }

      return values.sort()[Math.floor(length / 2)];
    };

    const left = median(0, width, height);

    const right = median(width - 1, width, height);

    const top = median(0, 1, width);

    const bottom = median((height - 1) * width, 1, width);

    const dx = (right - left) / across;

    const dy = (bottom - top) / down;

    const center = (left + right + top + bottom) / 4;

    for (let y = 0; y < height; y++) {
      if (y % 32 === 0) {
        yield;
      }

      const start = center + dy * (y - down / 2) - dx * across / 2;

      for (let x = 0; x < width; x++) {
        const pixel = y * width + x;

        const delta = Math.abs(channelValue(data, pixel, channel) - (start + dx * x));

        distance[pixel] = Math.max(distance[pixel], delta);
      }
    }
  }

  const edges: number[] = [];

  for (let x = 0; x < width; x++) {
    edges.push(distance[x], distance[(height - 1) * width + x]);
  }

  for (let y = 1; y < height - 1; y++) {
    edges.push(distance[y * width], distance[(y + 1) * width - 1]);
  }

  edges.sort((a, b) => {
    return a - b;
  });
  const noise = edges[Math.floor(edges.length * 0.7)];

  const threshold = Math.max(22, noise * 2 + 8);

  return {
    distance,
    threshold,
    noise,
    smooth: threshold <= 42 && edges[Math.floor(edges.length * 0.9)] < 28
  };
}

/**
 * 用八邻域搜索一个连通区域，薄圆环的对角相邻像素也属于同一个零件。
 * @param start 尚未访问的前景像素。
 * @param width 图像宽度。
 * @param mask 前景差值图，像素入队时清零以防重复计数。
 * @param queue 所有连通域复用的像素队列。
 * @returns 队列内属于当前零件的像素数。
 */
function *collect(start: number, width: number, mask: IForeground, queue: Uint32Array): Generator<void, number> {
  const {
    distance, threshold
  } = mask;

  let size = 1;

  /**
   * 把图内尚未访问的前景像素加入队列。
   * @param next 邻居的线性索引，首行及末行的相邻行可能越界。
   * @returns {void} 无返回值
   */
  const enqueue = (next: number): void => {
    if (next < 0 || next >= distance.length || distance[next] < threshold) {
      return;
    }

    distance[next] = 0;
    queue[size++] = next;
  };

  queue[0] = start;
  distance[start] = 0;

  for (let i = 0; i < size; i++) {
    if (i > 0 && i % 16_384 === 0) {
      yield;
    }

    const pixel = queue[i];

    const x = pixel % width;

    const left = x === 0 ? 0 : -1;

    const right = x === width - 1 ? 0 : 1;

    for (let row = pixel - width; row <= pixel + width; row += width) {
      for (let next = row + left; next <= row + right; next++) {
        enqueue(next);
      }
    }
  }

  return size;
}

/**
 * 用像素分布的主轴估计细长度和填充率，允许同形零件旋转，并区分圆环与实心圆片。
 * @param image 输入图像。
 * @param pixels 当前连通域的像素索引。
 * @returns 百分比外接框和分组特征，过细的线状噪声返回 null。
 */
function *describe(image: ImageData, pixels: Uint32Array): Generator<void, IPart | null> {
  const {
    width, height, data
  } = image;

  const area = pixels.length;

  let left = width;

  let top = height;

  let right = 0;

  let bottom = 0;

  let sumX = 0;

  let sumY = 0;

  let xx = 0;

  let yy = 0;

  let xy = 0;

  const color = [
    0,
    0,
    0
  ];

  for (let i = 0; i < area; i++) {
    if (i > 0 && i % 16_384 === 0) {
      yield;
    }

    const pixel = pixels[i];

    const x = pixel % width;

    const y = Math.floor(pixel / width);

    left = Math.min(left, x);
    top = Math.min(top, y);
    right = Math.max(right, x + 1);
    bottom = Math.max(bottom, y + 1);
    sumX += x;
    sumY += y;
    xx += x * x;
    yy += y * y;
    xy += x * y;

    for (let channel = 0; channel < 3; channel++) {
      color[channel] += channelValue(data, pixel, channel);
    }
  }

  const centerX = sumX / area;

  const centerY = sumY / area;

  xx = xx / area - centerX ** 2;
  yy = yy / area - centerY ** 2;
  xy = xy / area - centerX * centerY;
  const spread = Math.hypot(xx - yy, 2 * xy);

  const minor = (xx + yy - spread) / 2;

  if (minor < 0.5) {
    return null;
  }

  // 椭圆内的点距中心最远约为两个标准差，矩形的四角会超出这一范围。
  let corners = 0;

  const major = (xx + yy + spread) / 2;

  const determinant = major * minor;

  for (let i = 0; i < area; i++) {
    if (i > 0 && i % 16_384 === 0) {
      yield;
    }

    const pixel = pixels[i];

    const x = pixel % width - centerX;

    const y = Math.floor(pixel / width) - centerY;

    if (yy * x * x + xx * y * y - 2 * xy * x * y > 4.1 * determinant) {
      corners++;
    }
  }

  return {
    region: {
      left: left * 100 / width,
      top: top * 100 / height,
      width: (right - left) * 100 / width,
      height: (bottom - top) * 100 / height
    },
    appearance: {
      color: color.map(sum => {
        return sum / area;
      }),
      logArea: Math.log(area),
      elongation: Math.log(major / minor) / 2,
      density: area / (12 * Math.sqrt(determinant)),
      corners: corners / area
    }
  };
}

/**
 * 比较颜色、面积、细长度、空心程度与棱角，任一特征差异明显时分为不同组。
 * @param a 当前零件的特征。
 * @param b 已有组的首个样本特征。
 * @returns 各项差异与允许偏差之比的最大值，超过 1 时不合并。
 */
function difference(a: IAppearance, b: IAppearance): number {
  return Math.max(
      Math.abs(a.logArea - b.logArea) / 0.42,
      Math.abs(a.elongation - b.elongation) / 0.35,
      Math.abs(a.density - b.density) / 0.15,
      Math.abs(a.corners - b.corners) / 0.045,
      ...a.color.map((value, index) => {
        return Math.abs(value - b.color[index]) / 48;
      })
  );
}

/**
 * 判断当前空心圆环是否为已发现端面的内圈。按行扫描会先找到外圈；
 * 只合并中心重合且嵌套的空心圆，保留环内偏心摆放的独立零件。
 * @param inner 当前空心圆环的外接框。
 * @param outer 已发现的空心圆环外接框。
 * @param image 输入图像，用于换算像素偏差。
 * @returns 两个圆环能否视为同一端面的内外轮廓。
 */
function isInnerRing(inner: IRegion, outer: IRegion, image: ImageData): boolean {
  if (inner.width >= outer.width || inner.height >= outer.height) {
    return false;
  }

  const dx = inner.left - outer.left + (inner.width - outer.width) / 2;

  const dy = inner.top - outer.top + (inner.height - outer.height) / 2;

  const tolerance = Math.max(1.5, outer.width * image.width / 100 * 0.05);

  return Math.hypot(dx * image.width / 100, dy * image.height / 100) <= tolerance;
}

/**
 * 消耗已计算的前景差值图，按最接近的样本合并分离的零件。
 * @param image 长边已缩放至 900 像素以内的图像。
 * @param mask 与背景的色差及分割阈值。
 * @param suppressNoise 在有纹理的背景上剔除远小于主体的碎片。
 * @returns 零件分组框，固定分值仅供统一显示，不代表模型置信度。
 */
function *groupParts(image: ImageData, mask: IForeground, suppressNoise = false): Generator<void, ICountBox[]> {
  const {
    width, height
  } = image;

  const queue = new Uint32Array(width * height);

  const minArea = Math.max(12, Math.ceil(queue.length / 20_000));

  const boxes: ICountBox[] = [];

  const parts: IPart[] = [];

  const rings: IRegion[] = [];

  let largest = 0;

  const groups: IAppearance[] = [];

  for (let start = 0; start < queue.length; start++) {
    if (start % 16_384 === 0) {
      yield;
    }

    if (mask.distance[start] < mask.threshold) {
      continue;
    }

    const size = yield* collect(start, width, mask, queue);

    if (size < minArea) {
      continue;
    }

    const part = yield* describe(image, queue.subarray(0, size));

    if (!part) {
      continue;
    }

    if (part.appearance.elongation < 0.1 && part.appearance.density < 0.8) {
      if (rings.some(outer => {
        return isInnerRing(part.region, outer, image);
      })) {
        continue;
      }

      rings.push(part.region);
    }

    parts.push(part);

    // 无需按相对面积过滤的照片可在超限时直接停止，不为密集散点继续创建特征对象。
    if (!suppressNoise && parts.length > MAX_INDUSTRIAL_COUNT) {
      throw new Error(`零件候选超过 ${MAX_INDUSTRIAL_COUNT} 个，请裁剪图片后分批识别。`);
    }

    largest = Math.max(largest, part.appearance.logArea);
  }

  // 只有背景本身有纹理时才按相对面积过滤，避免纯色底上的小零件被误删。
  for (const part of parts) {
    if (suppressNoise && part.appearance.logArea < largest - Math.log(25)) {
      continue;
    }

    if (boxes.length >= MAX_INDUSTRIAL_COUNT) {
      throw new Error(`零件候选超过 ${MAX_INDUSTRIAL_COUNT} 个，请裁剪图片后分批识别。`);
    }

    if (boxes.length % 16 === 0) {
      yield;
    }

    let group = groups.length;

    let best = 1;

    for (const [
      index,
      sample
    ] of groups.entries()) {
      const delta = difference(part.appearance, sample);

      if (delta <= best) {
        group = index;
        best = delta;
      }
    }

    if (group === groups.length) {
      groups.push(part.appearance);
    }

    boxes.push({
      ...part.region,
      label: `组 ${group + 1}`,
      score: 100
    });
  }

  return boxes;
}

/**
 * 对背景平整的零件图直接执行连通域分割。
 * @param image 长边已缩放至 900 像素以内的图像。
 * @returns 按外观分组的百分比框，组号只在当前图片内有效。
 */
function detectParts(image: ImageData): ICountBox[] {
  if (image.width < 3 || image.height < 3) {
    return [];
  }

  const mask = finishSteps(foreground(image));

  return finishSteps(groupParts(image, mask));
}

/**
 * 按最外侧圆心到边界的距离估计半径并核对相切间距。圆检测有时定位在内孔上，
 * 因此用实物的外边界核实，而不能只按检测半径或圆的数量区分管件和多孔板。
 * @param part 单个连通区域的百分比框。
 * @param faces 落在当前区域中的候选圆，圆心使用像素坐标。
 * @param image 输入图像。
 * @param visited 连通搜索后的差值图，零值对应已访问的前景像素。
 * @returns 外边界与相切圆吻合时返回 true。
 */
function *matchesOutline(part: ICountBox, faces: IEndFace[], image: ImageData, visited: Uint8ClampedArray): Generator<void, boolean> {
  const {
    width, height
  } = image;

  const left = part.left * width / 100;

  const top = part.top * height / 100;

  const right = left + part.width * width / 100;

  const bottom = top + part.height * height / 100;

  const xs = faces.map(face => {
    return face.x;
  });

  const ys = faces.map(face => {
    return face.y;
  });

  const margins = [
    Math.min(...xs) - left,
    right - Math.max(...xs),
    Math.min(...ys) - top,
    bottom - Math.max(...ys)
  ];

  const radius = margins.reduce((sum, value) => {
    return sum + value;
  }, 0) / margins.length;

  if (radius < 4 || margins.some(value => {
    return Math.abs(value - radius) > radius * 0.25;
  })) {
    return false;
  }

  let exposed = 0;

  let perimeter = 0;

  const samples = 24;

  for (const [
    index,
    face
  ] of faces.entries()) {
    if (index % 16 === 0) {
      yield;
    }

    let nearest = Infinity;

    for (const other of faces) {
      if (other !== face) {
        nearest = Math.min(nearest, (face.x - other.x) ** 2 + (face.y - other.y) ** 2);
      }
    }

    // 单独散落在大框内的孔以及过密的装饰点都不能解释整个连通域。
    if (nearest < (1.6 * radius) ** 2 || nearest > (2.4 * radius) ** 2) {
      return false;
    }

    // 只核对整束最外侧的圆弧。密集排列时内部端面会被邻居包围，四周可能都没有背景。
    for (let i = 0; i < samples; i++) {
      const angle = (i + 0.5) * 2 * Math.PI / samples;

      const x = Math.floor(face.x + Math.cos(angle) * radius * 1.1);

      const y = Math.floor(face.y + Math.sin(angle) * radius * 1.1);

      if (Math.min(x - left, right - x, y - top, bottom - y) <= radius / 2) {
        perimeter++;

        if (x < 0 || y < 0 || x >= width || y >= height || visited[y * width + x] !== 0) {
          exposed++;
        }
      }
    }
  }

  return perimeter > 0 && exposed >= perimeter * 0.65;
}

/**
 * 只拆分通过轮廓校验的粘连圆件。每个圆只归入包含其中心的最小框，
 * 其余分离的螺栓、方件和单个垫圈保留原分组，避免整张图二选一漏数。
 * @param parts 平整背景中的连通域框。
 * @param circles 已按圆心去重的候选端面。
 * @param image 输入图像。
 * @param visited 连通搜索后的差值图。
 * @returns 各区域独立核验后合并的完整结果。
 */
function *splitTouchingParts(parts: ICountBox[], circles: ICountBox[], image: ImageData, visited: Uint8ClampedArray): Generator<void, ICountBox[]> {
  const groups = new Map<ICountBox, IEndFace[]>();

  for (const [
    index,
    box
  ] of circles.entries()) {
    if (index % 16 === 0) {
      yield;
    }

    const x = box.left + box.width / 2;

    const y = box.top + box.height / 2;

    let owner: ICountBox | undefined;

    for (const part of parts) {
      const contains = x >= part.left && x <= part.left + part.width && y >= part.top && y <= part.top + part.height;

      if (contains && (!owner || part.width * part.height < owner.width * owner.height)) {
        owner = part;
      }
    }

    if (owner) {
      const faces = groups.get(owner) ?? [];

      faces.push({
        box,
        x: x * image.width / 100,
        y: y * image.height / 100
      });
      groups.set(owner, faces);
    }
  }

  const result: ICountBox[] = [];

  for (const part of parts) {
    const faces = groups.get(part);

    if (faces && faces.length >= 2 && (yield* matchesOutline(part, faces, image, visited))) {
      for (const face of faces) {
        result.push(face.box);
      }
    } else {
      result.push(part);
    }

    if (result.length > MAX_INDUSTRIAL_COUNT) {
      throw new Error(`零件候选超过 ${MAX_INDUSTRIAL_COUNT} 个，请裁剪图片后分批识别。`);
    }
  }

  return result;
}

/**
 * 优先保留分离零件的外观分组，按局部轮廓拆分相切端面。
 * @param image 长边已缩放至 900 像素以内的图像。
 * @returns 可靠的分组框，空白图返回空数组，背景或分割不可靠时返回 null 以启用通用模型。
 */
function *detectAutomaticPartsSteps(image: ImageData): Generator<void, ICountBox[] | null> {
  if (image.width < 3 || image.height < 3) {
    return [];
  }

  const mask = yield* foreground(image);

  const {
    distance, threshold, smooth
  } = mask;

  let foregroundCount = 0;

  let backgroundCount = 0;

  let transitions = 0;

  let fadingEdges = 0;

  const histogram = new Uint32Array(256);

  for (let i = 0; i < distance.length; i++) {
    if (i % 32_768 === 0) {
      yield;
    }

    const delta = distance[i];

    histogram[delta]++;

    if (delta <= 14) {
      backgroundCount++;

      // 搜索时会把已访问的前景置零。提前保留 0 作为标记，轮廓校验即可复用
      // 同一个缓冲区。最小分割阈值始终高于 1，不改变任何像素的前景归属。
      if (delta === 0) {
        distance[i] = 1;
      }
    }

    if (delta >= threshold) {
      foregroundCount++;

      const x = i % image.width;

      const previous = distance[i - 1];

      if (x > 0 && previous >= threshold && Math.abs(previous - delta) > 25) {
        transitions++;

        // 手机缩图的边缘有几个像素的明暗过渡。若较浅一侧继续向背景渐变，
        // 这段是抗锯齿轮廓，只有反复变化的明暗才计入纹理。
        const fading = previous < delta
          ? x > 1 && distance[i - 2] <= previous - 8
          : x + 1 < image.width && distance[i + 1] <= delta - 8;

        if (fading) {
          fadingEdges++;
        }
      }
    }
  }

  let peak = 255;

  while (peak > 0 && histogram[peak] === 0) {
    peak--;
  }

  // 仅边框平整的噪点图不能降阈值。图内也应有足够像素落在边缘噪声范围内，
  // 允许一个亮度级的取整误差。
  let cleanBackground = 0;

  for (let delta = 0; delta <= Math.min(255, mask.noise + 1); delta++) {
    cleanBackground += histogram[delta];
  }

  const lowContrast = smooth && peak <= 34 && cleanBackground >= distance.length * 0.3;

  // 浅色端面和缩图后的薄边有时仅留下零散像素。平整且整体对比度低时，
  // 可在不低于边缘噪声的前提下保留弱轮廓，避免内外壁断裂为多个零件。
  if (lowContrast && threshold === 22 && peak >= 10 && (peak <= 24 || foregroundCount < distance.length * 0.12)) {
    const contrast = peak <= 24 ? 0.65 : 0.4;

    mask.threshold = Math.max(9, mask.noise * 2 + 8, Math.round(peak * contrast));

    for (let delta = mask.threshold; delta < threshold; delta++) {
      foregroundCount += histogram[delta];
    }
  }

  const coverage = foregroundCount / distance.length;

  // 只有过渡边缘占绝大多数时才放宽纹理判据。反光、金属拉丝也会产生少量
  // 单向渐变，直接扣除会把镜面反射的碎片当成多个独立零件。
  const texture = fadingEdges >= transitions * 0.75 ? transitions - fadingEdges : transitions;

  const plain = smooth && backgroundCount >= distance.length * 0.3 && coverage <= 0.65 && texture <= foregroundCount * 0.12;

  if (plain && foregroundCount === 0) {
    return [];
  }

  // 木纹和投影会把分开的实物连为一片。用前景中较强的色差估算实体边缘，
  // 减弱低对比度的投影，避免少数镜面高光直接决定阈值。
  const suppressNoise = plain && threshold > 22 && coverage > 0.05;

  if (suppressNoise) {
    let remaining = foregroundCount * 0.2;

    for (let delta = 255; delta >= threshold; delta--) {
      remaining -= histogram[delta];

      if (remaining <= 0) {
        mask.threshold = Math.max(threshold, Math.round(delta * 0.8));

        break;
      }
    }
  }

  const parts = plain ? yield* groupParts(image, mask, suppressNoise) : null;

  const checkBundle = !parts || parts.length <= 1;

  const edges = createCircleWorkspace(image, checkBundle);

  yield;

  // 手持成束的透明物件往往只占画面一角，且笔帽与手部相连。优先检查局部同心圆群。
  let bundle: ICountBox[] = [];

  if (checkBundle) {
    bundle = yield* detectCircleSteps(image, true, edges);

    if (!parts?.length && bundle.length > 0) {
      return bundle;
    }
  }

  const detected = yield* detectCircleSteps(image, false, edges, lowContrast);

  const circles = detected.filter(box => {
    return box.score >= 70;
  });

  if (parts && parts.length > 0) {
    const split = circles.length >= 2 ? yield* splitTouchingParts(parts, circles, image, distance) : parts;

    // 管材的内缘也可能被识别为多层端面，候选往往不全。对有可靠前景的照片，
    // 仅在同心端面解释了更多目标且同样与外轮廓吻合时才采用它。
    if (bundle.length > split.length) {
      const grouped = yield* splitTouchingParts(parts, bundle, image, distance);

      if (grouped.length > split.length) {
        return grouped;
      }
    }

    return split;
  }

  if (circles.length >= 4) {
    const diameters = circles.map(box => {
      return box.width;
    });

    diameters.sort((a, b) => {
      return a - b;
    });

    const middle = diameters[Math.floor(diameters.length / 2)];

    const similar = diameters.filter(diameter => {
      return Math.abs(diameter - middle) <= middle * 0.3;
    });

    const fraction = circles.reduce((sum, box) => {
      return sum + box.width * box.height;
    }, 0) * Math.PI / 40_000;

    if (similar.length >= circles.length * 0.7 && fraction >= 0.18) {
      return circles;
    }
  }

  if (!parts || (parts.length === 0 && coverage > 0.003)) {
    return null;
  }

  return parts;
}

/**
 * 工作线程同步执行所有步骤，不在每个分段间引入额外等待。
 * @param image 长边已缩放至 900 像素以内的图像。
 * @returns 可靠的分组框，空白图返回空数组，分割不可靠时返回 null。
 */
function detectAutomaticParts(image: ImageData): ICountBox[] | null {
  return finishSteps(detectAutomaticPartsSteps(image));
}

export {
  detectAutomaticParts, detectAutomaticPartsSteps, detectParts
};

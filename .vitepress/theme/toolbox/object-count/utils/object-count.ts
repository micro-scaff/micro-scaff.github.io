/** 校验和缩放本地图片，筛选通用模型的检测框并生成可随预览缩放的标记和分类统计。 */

import type {
  BoundingBox,
  Detection
} from "@mediapipe/tasks-vision";

/** 预览坐标相对原图的百分比，避免窗口缩放时重新计算。 */
interface IRegion {
  left: number;
  top: number;
  width: number;
  height: number;
}

interface ICountBox extends IRegion {
  label: string;
  score: number;
  round?: boolean;
}

interface IImageSize {
  width: number;
  height: number;
}

interface IModelFrame extends IImageSize {
  x: number;
  y: number;
}

/** 保留模型原始坐标和分数，避免裁剪和四舍五入改变去重结果。 */
interface IModelCandidate {
  bounds: BoundingBox;
  score: number;
  order: number;
  box: ICountBox;
}

interface ICountSummary {
  boxes: ICountBox[];
  groups: {
    label: string;
    count: number;
  }[];
}

const IMAGE_TYPES = new Set([
  "image/jpeg",
  "image/jpg",
  "image/pjpeg",
  "image/png",
  "image/webp",
  "image/heic",
  "image/heif"
]);

const MAX_IMAGE_MB = 20;

const MAX_INDUSTRIAL_COUNT = 500;

const APPEARANCE_SIZE = 900;

const MIN_CONFIDENCE = 40;

const MODEL_SIZE = 448;

// 模型内嵌的 COCO 标签有空位，使用英文名称映射，避免把数组下标当作类别编号。
const labels = new Map(Object.entries({
  person: "人",
  bicycle: "自行车",
  car: "汽车",
  motorcycle: "摩托车",
  airplane: "飞机",
  bus: "公交车",
  train: "火车",
  truck: "卡车",
  boat: "船",
  "traffic light": "交通信号灯",
  "fire hydrant": "消防栓",
  "stop sign": "停车标志",
  "parking meter": "停车计时器",
  bench: "长椅",
  bird: "鸟",
  cat: "猫",
  dog: "狗",
  horse: "马",
  sheep: "羊",
  cow: "牛",
  elephant: "大象",
  bear: "熊",
  zebra: "斑马",
  giraffe: "长颈鹿",
  backpack: "背包",
  umbrella: "伞",
  handbag: "手提包",
  tie: "领带",
  suitcase: "行李箱",
  frisbee: "飞盘",
  skis: "双板滑雪板",
  snowboard: "单板滑雪板",
  "sports ball": "球",
  kite: "风筝",
  "baseball bat": "棒球棒",
  "baseball glove": "棒球手套",
  skateboard: "滑板",
  surfboard: "冲浪板",
  "tennis racket": "网球拍",
  bottle: "瓶子",
  "wine glass": "高脚杯",
  cup: "杯子",
  fork: "叉子",
  knife: "刀",
  spoon: "勺子",
  bowl: "碗",
  banana: "香蕉",
  apple: "苹果",
  sandwich: "三明治",
  orange: "橙子",
  broccoli: "西兰花",
  carrot: "胡萝卜",
  "hot dog": "热狗",
  pizza: "披萨",
  donut: "甜甜圈",
  cake: "蛋糕",
  chair: "椅子",
  couch: "沙发",
  "potted plant": "盆栽",
  bed: "床",
  "dining table": "餐桌",
  toilet: "马桶",
  tv: "电视",
  laptop: "笔记本电脑",
  mouse: "鼠标",
  remote: "遥控器",
  keyboard: "键盘",
  "cell phone": "手机",
  microwave: "微波炉",
  oven: "烤箱",
  toaster: "烤面包机",
  sink: "水槽",
  refrigerator: "冰箱",
  book: "书",
  clock: "时钟",
  vase: "花瓶",
  scissors: "剪刀",
  "teddy bear": "玩具熊",
  "hair drier": "吹风机",
  toothbrush: "牙刷"
}));

/**
 * 比较裁剪前的检测框。异类物体可能相互遮挡，只有框完全相同时才视为重复。
 * @param first 已保留的高分候选。
 * @param second 等待检查的候选。
 * @returns 两个框是否极可能标记了同一物体。
 */
function isDuplicate(first: IModelCandidate, second: IModelCandidate): boolean {
  const a = first.bounds;

  const b = second.bounds;

  if (first.box.label !== second.box.label) {
    return a.originX === b.originX && a.originY === b.originY && a.width === b.width && a.height === b.height;
  }

  const width = Math.min(a.originX + a.width, b.originX + b.width) - Math.max(a.originX, b.originX);

  const height = Math.min(a.originY + a.height, b.originY + b.height) - Math.max(a.originY, b.originY);

  if (width <= 0 || height <= 0) {
    return false;
  }

  const intersection = width * height;

  const union = a.width * a.height + b.width * b.height - intersection;

  // 同类别只合并交并比至少 95% 的框，保留密集排列时部分重叠的相邻物体。
  return intersection / union >= 0.95;
}

/**
 * 将 RGBA 图像叠在白底上，提取用于圆形检测的亮度。
 * @param image 输入图片的像素数据。
 * @returns 按行排列的亮度数组，各像素的取值范围为 0 到 255。
 */
export function getGrayscale(image: ImageData): Float32Array {
  const {
    width, height, data
  } = image;

  const gray = new Float32Array(width * height);

  for (let i = 0; i < gray.length; i++) {
    const base = i * 4;

    const light = (data[base] + data[base + 1] * 2 + data[base + 2]) / 4;

    gray[i] = 255 - (255 - light) * data[base + 3] / 255;
  }

  return gray;
}

/**
 * 在解码和加载模型前检查所选文件。
 * @param {FileList | File[]} files 文件选择框或拖放事件提供的文件列表。
 * @returns {string} 校验失败的原因，通过时返回空字符串。
 */
export function validateImages(files: FileList | readonly File[]): string {
  if (files.length !== 1 || !files[0]) {
    return "请一次选择一张图片。";
  }

  // 部分相机返回的 FileList 只有数字下标，不支持迭代器。
  const {
    0: file
  } = files;

  const type = file.type?.toLowerCase() || "";

  // 仅在选择器未声明具体类型时才信任扩展名，最终仍由浏览器实际解码。
  const unknown = !type || type === "application/octet-stream";

  if (!IMAGE_TYPES.has(type) && !(unknown && (/\.(?:jpe?g|png|webp|heic|heif)$/i).test(file.name))) {
    return "请选择 JPG、PNG、WebP 或设备支持的 HEIC 图片。";
  }

  if (file.size === 0) {
    return "图片文件为空，请重新选择。";
  }

  if (file.size > MAX_IMAGE_MB * 1024 * 1024) {
    return `图片不能超过 ${MAX_IMAGE_MB} MB。`;
  }

  return "";
}

/**
 * 限制图片最长边并保持比例，小图不放大，极窄图片至少保留一个像素。
 * @param source 原始图片或画布的像素尺寸。
 * @param source.width 原图宽度，单位为像素。
 * @param source.height 原图高度，单位为像素。
 * @param maxSide 缩放后的最长边上限，单位为像素。
 * @returns 预览或计数画布使用的整数尺寸。
 */
export function fitImageSize(source: IImageSize, maxSide: number): IImageSize {
  const scale = Math.min(1, maxSide / Math.max(source.width, source.height));

  return {
    width: Math.max(1, Math.round(source.width * scale)),
    height: Math.max(1, Math.round(source.height * scale))
  };
}

/**
 * 等比缩放至模型的方形输入区，标记图像实际占用的区域，避免横图和竖图变形。
 * @param {number} width 预览宽度，单位为像素。
 * @param {number} height 预览高度，单位为像素。
 * @returns 图片在模型输入中的左上角位置和宽高，单位为像素。
 */
export function fitModelFrame(width: number, height: number): IModelFrame {
  const scale = MODEL_SIZE / Math.max(width, height);

  const w = Math.max(1, Math.round(width * scale));

  const h = Math.max(1, Math.round(height * scale));

  return {
    x: Math.round((MODEL_SIZE - w) / 2),
    y: Math.round((MODEL_SIZE - h) / 2),
    width: w,
    height: h
  };
}

/**
 * 每个检测框只统计得分最高的有效类别。去掉补边并裁剪越界部分，排除空框和重复框。
 * @param {import('@mediapipe/tasks-vision').Detection[]} detections 模型返回的物体检测结果。
 * @param {ReturnType<typeof fitModelFrame>} frame 输入中原图所在的区域。
 * @param {number} confidence 最低置信度百分比。
 * @returns 通过筛选的百分比坐标框和按数量降序排列的类别列表。
 */
export function countObjects(detections: readonly Detection[], frame: IModelFrame, confidence: number): ICountSummary {
  const {
    width, height, x, y
  } = frame;

  const candidates: IModelCandidate[] = [];

  const minimum = Math.max(0, confidence / 100);

  for (const {
    categories, boundingBox
  } of detections) {
    if (!boundingBox) {
      continue;
    }

    const {
      originX, originY, width: w, height: h
    } = boundingBox;

    // 先拒绝异常数值，避免无穷大的边长在裁剪后成为合法的整幅图检测框。
    if (!Number.isFinite(originX) || !Number.isFinite(originY) || !Number.isFinite(w) || !Number.isFinite(h)) {
      continue;
    }

    const left = Math.max(0, originX - x);

    const top = Math.max(0, originY - y);

    const right = Math.min(width, originX + w - x);

    const bottom = Math.min(height, originY + h - y);

    if (!(right > left && bottom > top)) {
      continue;
    }

    let label = "";

    let score = -1;

    for (const {
      categoryName, score: probability
    } of categories) {
      const name = labels.get(categoryName);

      if (name && Number.isFinite(probability) && probability >= minimum && probability <= 1 && probability > score) {
        label = name;
        score = probability;
      }
    }

    if (!label) {
      continue;
    }

    candidates.push({
      bounds: boundingBox,
      score,
      order: candidates.length,
      box: {
        label,
        score: Math.round(score * 100),
        left: left / width * 100,
        top: top / height * 100,
        width: (right - left) / width * 100,
        height: (bottom - top) / height * 100
      }
    });
  }

  candidates.sort((a, b) => {
    return b.score - a.score;
  });

  const selected: IModelCandidate[] = [];

  for (const candidate of candidates) {
    if (selected.every(other => {
      return !isDuplicate(other, candidate);
    })) {
      selected.push(candidate);
    }
  }

  // 恢复原有标记顺序，避免仅因分数高低改变同数量分组的颜色。
  selected.sort((a, b) => {
    return a.order - b.order;
  });

  return summarizeBoxes(selected.map(candidate => {
    return candidate.box;
  }));
}

/**
 * 按显示名称合并同类物体，再按数量从多到少排序。
 * @param boxes 已经筛选的识别框。
 * @returns 预览标记和各类别的数量。
 */
export function summarizeBoxes(boxes: ICountBox[]): ICountSummary {
  const counts = new Map<string, number>();

  for (const {
    label
  } of boxes) {
    counts.set(label, (counts.get(label) ?? 0) + 1);
  }

  const groups = Array.from(counts, ([
    label,
    count
  ]) => {
    return {
      label,
      count
    };
  });

  groups.sort((a, b) => {
    return b.count - a.count;
  });

  return {
    boxes,
    groups
  };
}

export {
  APPEARANCE_SIZE, MAX_IMAGE_MB, MAX_INDUSTRIAL_COUNT, MIN_CONFIDENCE, MODEL_SIZE
};

export type {
  ICountBox, IRegion, ICountSummary
};

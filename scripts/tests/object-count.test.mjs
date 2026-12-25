/** 验证手机选图限制、通用模型的分类去重和检测框在缩放预览中的位置。 */
import {
  test
} from "node:test";
import assert from "node:assert/strict";

import {
  countObjects,
  fitImageSize,
  fitModelFrame,
  MAX_IMAGE_MB,
  validateImages
} from "../../.vitepress/theme/toolbox/object-count/utils/object-count.ts";

/**
 * 构造单张图片的文件列表，只提供校验需要的元数据。
 * @param {string} type 图片的 MIME 类型。
 * @param {number} size 文件字节数。
 * @returns 用于校验的文件列表。
 */
function singleImage(type, size) {
  return [
    {
      type,
      size
    }
  ];
}

test("只接受一张非空的支持格式图片，允许恰好达到大小上限", () => {
  const limit = MAX_IMAGE_MB * 1024 * 1024;

  for (const type of [
    "image/jpeg",
    "image/png",
    "image/webp",
    "image/heic",
    "image/heif",
    "image/jpg",
    "image/pjpeg"
  ]) {
    assert.equal(validateImages(singleImage(type, limit)), "");
  }

  const images = singleImage("image/jpeg", 1);

  assert.match(validateImages([]), /一张/);
  assert.match(validateImages([
    ...images,
    ...images
  ]), /一张/);
  assert.match(validateImages(singleImage("image/svg+xml", 1)), /JPG/);
  assert.match(validateImages(singleImage("image/jpeg", 0)), /为空/);
  assert.match(validateImages(singleImage("image/jpeg", limit + 1)), /超过/);
});

test("相机未返回具体 MIME 或文件列表缺少迭代器时仍能选图，明确声明的其他类型不能伪装成图片", () => {
  const files = {
    length: 1,
    0: {
      type: "",
      size: 1024,
      name: "微信图片.JPG"
    }
  };

  assert.equal(validateImages(files), "");
  files[0].type = "application/octet-stream";
  files[0].name = "IMG_0101.HEIF";
  assert.equal(validateImages(files), "");
  files[0].type = "image/svg+xml";
  assert.match(validateImages(files), /JPG/);
  files[0].type = "";
  files[0].name = "样图.jpg.txt";
  assert.match(validateImages(files), /JPG/);
  assert.match(validateImages({
    length: 1
  }), /一张/);
});

const frame = {
  x: 0,
  y: 0,
  width: 200,
  height: 100
};

/**
 * 按模型输入像素生成检测框，默认使用左上角的 40 × 30 区域。
 * @param {number} originX 左边界。
 * @param {number} originY 上边界。
 * @param {number} width 框宽。
 * @param {number} height 框高。
 * @returns MediaPipe 检测框。
 */
function box(originX = 0, originY = 0, width = 40, height = 30) {
  return {
    originX,
    originY,
    width,
    height
  };
}

/**
 * 模拟模型返回的一条检测结果。
 * @param {object | undefined} boundingBox 为缺框场景传入 undefined。
 * @param {...object} categories 同一检测框的候选类别。
 * @returns 含候选类别和位置的检测结果。
 */
function detection(boundingBox, ...categories) {
  return {
    boundingBox,
    categories
  };
}

const person = {
  categoryName: "person",
  score: 0.95
};

const cat = {
  categoryName: "cat",
  score: 0.8
};

test("每个框只计入得分最高的类别，同类多个物体合并统计并按数量降序排列", () => {
  const detections = [
    detection(box(), person, cat),
    detection(box(50), cat),
    detection(box(100), cat)
  ];

  const result = countObjects(detections, frame, 50);

  assert.deepEqual(result.groups, [
    {
      label: "猫",
      count: 2
    },
    {
      label: "人",
      count: 1
    }
  ]);
  assert.equal(result.boxes.length, 3);
});

test("按原始置信度筛选，保留恰好达到阈值的物体，排除四舍五入后才达标的物体", () => {
  const detections = [
    detection(box(), {
      ...person,
      score: 0.499
    }),
    detection(box(50), {
      ...cat,
      score: 0.5
    })
  ];

  assert.deepEqual(countObjects(detections, frame, 50).groups, [
    {
      label: "猫",
      count: 1
    }
  ]);
});

test("同一物体的重复框只保留未取整分数最高的一项，保留其他物体的标记顺序", () => {
  const detections = [
    detection(box(0), cat),
    detection(box(50), {
      ...cat,
      score: 0.949
    }),
    detection(box(51), {
      ...cat,
      score: 0.951
    }),
    detection(box(51), person)
  ];

  const result = countObjects(detections, frame, 50);

  assert.deepEqual(result.groups, [
    {
      label: "猫",
      count: 2
    }
  ]);
  assert.deepEqual(result.boxes.map(item => {
    return item.left;
  }), [
    0,
    25.5
  ]);
});

test("相邻遮挡、异类近重合、大小不同的嵌套框和仅裁剪后相同的框都分别计数", () => {
  const detections = [
    detection(box(), person),
    detection(box(5), person),
    detection(box(6), cat),
    detection(box(10, 5, 20, 20), cat),
    detection(box(160, 50, 50, 30), cat),
    detection(box(160, 50, 90, 30), cat)
  ];

  const result = countObjects(detections, frame, 50);

  assert.equal(result.boxes.length, detections.length);
  assert.deepEqual(result.groups, [
    {
      label: "猫",
      count: 4
    },
    {
      label: "人",
      count: 2
    }
  ]);
});

test("丢弃无效坐标和越界得分，在未排序的候选类别中选择最高的有效得分", () => {
  const invalid = {
    ...cat,
    score: 1.1
  };

  const detections = [
    detection(box(0, 0, Infinity), person),
    detection(box(0, 0, 20, Infinity), cat),
    detection(box(NaN), cat),
    detection(box(50), invalid),
    detection(box(100), invalid, cat, person)
  ];

  assert.deepEqual(countObjects(detections, frame, 50).groups, [
    {
      label: "人",
      count: 1
    }
  ]);
});

test("空结果、占位标签、缺失类别或检测框都不产生计数", () => {
  const empty = {
    boxes: [],
    groups: []
  };

  const invalid = [
    detection(box(), {
      categoryName: "???",
      score: 1
    }),
    detection(box()),
    detection(undefined, person)
  ];

  assert.deepEqual(countObjects([], frame, 50), empty);
  assert.deepEqual(countObjects(invalid, frame, 50), empty);
});

test("越界框裁剪到图内后按宽高分别换算为百分比，完全越界或无面积的框不计入", () => {
  const detections = [
    detection(box(-10, -10, 60, 30), person),
    detection(box(160, 75, 60, 50), cat),
    detection(box(210), cat),
    detection(box(0, 0, 40, 0), cat)
  ];

  const result = countObjects(detections, frame, 50);

  assert.deepEqual(result.boxes, [
    {
      label: "人",
      score: 95,
      left: 0,
      top: 0,
      width: 25,
      height: 20
    },
    {
      label: "猫",
      score: 80,
      left: 80,
      top: 75,
      width: 20,
      height: 25
    }
  ]);
  assert.equal(result.groups.find(group => {
    return group.label === "猫";
  }).count, 1);
});

test("移动端预览和兼容计数按同一比例缩小，不放大小图且窄边至少保留一像素", () => {
  const portrait = fitImageSize({
    width: 3024,
    height: 4032
  }, 1600);

  assert.deepEqual(portrait, {
    width: 1200,
    height: 1600
  });
  assert.deepEqual(fitImageSize(portrait, 900), {
    width: 675,
    height: 900
  });
  assert.deepEqual(fitImageSize(portrait, 120), {
    width: 90,
    height: 120
  });
  assert.deepEqual(fitImageSize({
    width: 810,
    height: 1440
  }, 900), {
    width: 506,
    height: 900
  });
  assert.deepEqual(fitImageSize({
    width: 48,
    height: 32
  }, 120), {
    width: 48,
    height: 32
  });
  assert.deepEqual(fitImageSize({
    width: 8000,
    height: 1
  }, 900), {
    width: 900,
    height: 1
  });
});

test("宽图和竖图等比居中，还原框时剔除补边中的误检", () => {
  const landscape = fitModelFrame(1200, 600);

  const portrait = fitModelFrame(810, 1080);

  assert.deepEqual(landscape, {
    x: 0,
    y: 112,
    width: 448,
    height: 224
  });
  assert.deepEqual(portrait, {
    x: 56,
    y: 0,
    width: 336,
    height: 448
  });

  for (const area of [
    landscape,
    portrait
  ]) {
    const detections = [
      detection(box(area.x, area.y, area.width, area.height), person),
      detection(box(), cat)
    ];

    assert.deepEqual(countObjects(detections, area, 50).boxes, [
      {
        label: "人",
        score: 95,
        left: 0,
        top: 0,
        width: 100,
        height: 100
      }
    ]);
  }
});

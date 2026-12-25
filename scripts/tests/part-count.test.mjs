/** 使用合成像素验证混合零件、成束端面、数量上限和移动端分段处理。 */
import {
  test
} from "node:test";
import assert from "node:assert/strict";

import {
  detectAutomaticParts,
  detectAutomaticPartsSteps,
  detectParts
} from "../../.vitepress/theme/toolbox/object-count/utils/part-count.ts";
import {
  MAX_INDUSTRIAL_COUNT
} from "../../.vitepress/theme/toolbox/object-count/utils/object-count.ts";

/**
 * 创建无需浏览器依赖的白底像素图。
 * @param {number} width 图像宽度。
 * @param {number} height 图像高度。
 * @returns 供算法读取的 RGBA 像素图。
 */
function photo(width, height) {
  return {
    width,
    height,
    data: new Uint8ClampedArray(width * height * 4).fill(255)
  };
}

/**
 * 在指定范围填入不透明颜色。
 * @param {object} image 目标像素图。
 * @param {number} x 左边界。
 * @param {number} y 上边界。
 * @param {number} width 宽度。
 * @param {number} height 高度。
 * @param {number[]} color RGB 颜色。
 * @returns {void} 无返回值
 */
function paint(image, x, y, width, height, color) {
  const rgba = [
    ...color,
    255
  ];

  for (let row = y; row < y + height; row++) {
    for (let col = x; col < x + width; col++) {
      image.data.set(rgba, (row * image.width + col) * 4);
    }
  }
}

const dark = [
  20,
  20,
  20
];

const light = [
  230,
  235,
  240
];

test("同色同尺寸的零件旋转后仍为一组，颜色或大小明显不同时分开", () => {
  const image = photo(200, 100);

  paint(image, 10, 10, 20, 10, dark);
  paint(image, 50, 10, 10, 20, [
    25,
    23,
    20
  ]);
  paint(image, 80, 10, 20, 10, [
    215,
    10,
    10
  ]);
  paint(image, 120, 10, 40, 20, dark);
  const boxes = detectParts(image);

  assert.deepEqual(detectAutomaticParts(image), boxes);

  assert.deepEqual(boxes.map(box => {
    return box.label;
  }), [
    "组 1",
    "组 1",
    "组 2",
    "组 3"
  ]);
  assert.deepEqual(boxes[0], {
    label: "组 1",
    score: 100,
    left: 5,
    top: 10,
    width: 10,
    height: 10
  });
});

test("暗底空心圆环不拆分，实心圆片和方块各自分组", () => {
  const image = photo(160, 60);

  paint(image, 0, 0, 160, 60, dark);

  for (let y = -12; y <= 12; y++) {
    for (let x = -12; x <= 12; x++) {
      const radius = Math.hypot(x, y);

      if (radius <= 12) {
        paint(image, 100 + x, 30 + y, 1, 1, light);

        if (radius >= 6) {
          paint(image, 20 + x, 30 + y, 1, 1, light);
          paint(image, 60 + x, 30 + y, 1, 1, light);
        }
      }
    }
  }

  paint(image, 128, 18, 25, 25, light);
  const boxes = detectParts(image);

  assert.deepEqual(detectAutomaticParts(image), boxes);

  assert.deepEqual(boxes.map(box => {
    return box.label;
  }), [
    "组 1",
    "组 1",
    "组 2",
    "组 3"
  ]);
});

test("适应渐变背景与边缘噪声，忽略细小颗粒", () => {
  const image = photo(200, 100);

  for (let x = 0; x < image.width; x++) {
    const value = 45 + x / 2 + x % 5;

    paint(image, x, 0, 1, 100, [
      value,
      value,
      value
    ]);
  }

  paint(image, 30, 30, 2, 2, light);
  paint(image, 18, 0, 1, 1, light);
  assert.deepEqual(detectParts(image), []);
  assert.deepEqual(detectAutomaticParts(image), []);
  paint(image, 30, 40, 15, 15, light);
  paint(image, 130, 40, 15, 15, light);
  assert.deepEqual(detectAutomaticParts(image), detectParts(image));
  assert.deepEqual(detectParts(image).map(box => {
    return box.label;
  }), [
    "组 1",
    "组 1"
  ]);
});

test("透明像素按白底合成，触边零件不跨行粘连，原始像素保持不变", () => {
  const image = photo(100, 100);

  image.data.fill(0);
  paint(image, 0, 20, 10, 10, dark);
  paint(image, 90, 20, 10, 10, dark);
  const before = new Uint8ClampedArray(image.data);

  assert.deepEqual(detectParts(image).map(box => {
    return box.left;
  }), [
    0,
    90
  ]);
  assert.deepEqual(image.data, before);
});

test("达到上限时仍返回全部零件，超过上限时提示裁剪分批识别", () => {
  const image = photo(300, 300);

  for (let i = 0; i < MAX_INDUSTRIAL_COUNT; i++) {
    paint(image, 5 + i % 25 * 10, 5 + Math.floor(i / 25) * 10, 5, 5, dark);
  }

  assert.equal(detectParts(image).length, MAX_INDUSTRIAL_COUNT);
  paint(image, 5, 290, 5, 5, dark);
  assert.throws(() => {
    return detectParts(image);
  }, /裁剪图片后分批识别/);
});

/**
 * 绘制填充圆，多个同心圆用于模拟金属管壁及其内孔。
 * @param {object} image 合成图像。
 * @param {number} x 圆心横坐标。
 * @param {number} y 圆心纵坐标。
 * @param {number} radius 半径。
 * @param {number[]} color RGB 颜色。
 * @returns {void} 无返回值
 */
function disk(image, x, y, radius, color) {
  for (let dy = -radius; dy <= radius; dy++) {
    const dx = Math.floor(Math.sqrt(radius ** 2 - dy ** 2));

    paint(image, x - dx, y + dy, dx * 2 + 1, 1, color);
  }
}

test("相切圆件和独立方件分别计数，圆件占比小或只检测到内孔时也保留方件", () => {
  for (const radius of [
    20,
    40
  ]) {
    for (const hollow of [
      true,
      false
    ]) {
      const image = photo(600, 240);

      for (let i = 0; i < 4; i++) {
        const x = 80 + i * radius * 2;

        disk(image, x, 90, radius, dark);

        if (hollow) {
          disk(image, x, 90, Math.round(radius * 0.55), [
            255,
            255,
            255
          ]);
        }
      }

      paint(image, 450, 80, 80, 95, dark);
      const boxes = detectAutomaticParts(image);

      assert.equal(boxes.length, 5);
      assert.equal(boxes.filter(box => {
        return box.round;
      }).length, 4);
      assert.ok(boxes.some(box => {
        return !box.round && box.left === 75 && box.width === 80 * 100 / image.width;
      }));
    }
  }
});

test("手机缩图产生的渐变边缘不算密集纹理，前景内部反复变亮时仍交由通用模型", () => {
  const image = photo(240, 160);

  const edge = [
    210,
    210,
    210
  ];

  const middle = [
    130,
    130,
    130
  ];

  const positions = [
    40,
    100,
    160
  ];

  for (const x of positions) {
    paint(image, x, 40, 24, 80, edge);
    paint(image, x + 1, 40, 22, 80, middle);
    paint(image, x + 2, 40, 20, 80, dark);
  }

  assert.equal(detectAutomaticParts(image).length, positions.length);

  for (const x of positions) {
    paint(image, x + 11, 40, 2, 80, middle);
  }

  assert.equal(detectAutomaticParts(image), null);
});

test("同一块板上的大通孔有规则圆心，但外轮廓不支持拆成多件", () => {
  const image = photo(600, 240);

  paint(image, 40, 50, 400, 98, dark);

  for (let i = 0; i < 4; i++) {
    disk(image, 90 + i * 100, 99, 44, [
      255,
      255,
      255
    ]);
  }

  const boxes = detectAutomaticParts(image);

  assert.equal(boxes.length, 1);
  assert.deepEqual(boxes, detectParts(image));
});

test("浅色端面内外环同心时只计一次，环内独立放置的偏心小件仍计入", () => {
  const white = [
    255,
    255,
    255
  ];

  for (const shade of [
    235,
    219
  ]) {
    const image = photo(300, 140);

    const color = [
      shade,
      shade,
      shade
    ];

    for (const x of [
      65,
      150,
      235
    ]) {
      disk(image, x, 70, 36, color);
      disk(image, x, 70, 28, white);
      disk(image, x, 70, 19, color);
      disk(image, x, 70, 12, white);
    }

    const boxes = detectAutomaticParts(image);

    assert.equal(boxes.length, 3);
    assert.ok(boxes.every(box => {
      return box.width === 73 * 100 / image.width;
    }));
    disk(image, 70, 70, 4, color);
    assert.equal(detectAutomaticParts(image).length, 4);
  }
});

test("纯色边框内的微弱噪点不会触发浅色轮廓检测", () => {
  const image = photo(240, 160);

  let seed = 12;

  for (let y = 5; y < image.height - 5; y++) {
    for (let x = 5; x < image.width - 5; x++) {
      seed = (Math.imul(1_664_525, seed) + 1_013_904_223) >>> 0;
      const tone = 255 - seed / 2 ** 32 * 12;

      paint(image, x, y, 1, 1, [
        tone,
        tone,
        tone
      ]);
    }
  }

  assert.deepEqual(detectAutomaticParts(image), []);
});

test("密排管材仅在整束外围露出背景，不把内部遮挡当作缺件", () => {
  const image = photo(300, 240);

  for (let row = 0; row < 8; row++) {
    for (let col = 0; col < 8; col++) {
      const x = 54 + col * 23 + row % 2 * 11;

      const y = 48 + row * 20;

      disk(image, x, y, 12, dark);
      disk(image, x, y, 8, [
        255,
        255,
        255
      ]);
    }
  }

  assert.equal(detectAutomaticParts(image).length, 64);
});

test("合并分离和相切目标后仍执行总数上限，不返回截断的数量", () => {
  const image = photo(320, 360);

  for (let i = 0; i < MAX_INDUSTRIAL_COUNT - 2; i++) {
    paint(image, 5 + i % 25 * 10, 5 + Math.floor(i / 25) * 10, 5, 5, dark);
  }

  disk(image, 70, 270, 30, dark);
  disk(image, 130, 270, 30, dark);
  assert.equal(detectAutomaticParts(image).length, MAX_INDUSTRIAL_COUNT);
  paint(image, 280, 190, 5, 5, dark);
  assert.throws(() => {
    return detectAutomaticParts(image);
  }, /裁剪图片后分批识别/);
});

/**
 * 在明暗两块背景上绘制一束低对比度的笔帽和一个远离笔束的干扰圆环。
 * @param {number} rows 笔束的行数。
 * @param {number} columns 每行笔帽的数量。
 * @returns 合成图像及需要计数的笔帽圆心坐标。
 */
function capBundle(rows, columns) {
  const image = photo(600, 840);

  const centers = [];

  paint(image, 0, 0, 600, 420, [
    186,
    186,
    186
  ]);
  paint(image, 0, 420, 600, 420, [
    104,
    104,
    104
  ]);

  for (let row = 0; row < rows; row++) {
    for (let col = 0; col < columns; col++) {
      centers.push([
        130 + col * 40 + row % 2 * 18,
        180 + row * 39
      ]);
    }
  }

  for (const [
    x,
    y
  ] of [
      ...centers,
      [
        470,
        724
      ]
    ]) {
    for (const radius of [
      18,
      15,
      9,
      7,
      3
    ]) {
      const tone = radius === 15 || radius === 7 ? 151 : 169;

      disk(image, x, y, radius, [
        tone,
        tone,
        tone
      ]);
    }
  }

  return {
    image,
    centers
  };
}

test("成束笔帽只占画面一角时，每个端面只标一次，排除远处的同心圆", () => {
  for (const columns of [
    3,
    5
  ]) {
    const {
      image, centers
    } = capBundle(4, columns);

    const boxes = detectAutomaticParts(image);

    assert.equal(boxes?.length, centers.length);

    for (const [
      x,
      y
    ] of centers) {
      assert.ok(boxes.some(box => {
        const cx = (box.left + box.width / 2) * image.width / 100;

        const cy = (box.top + box.height / 2) * image.height / 100;

        return box.round && box.label === boxes[0].label && Math.hypot(cx - x, cy - y) <= 3;
      }), `未在 (${x}, ${y}) 找到同组端面`);
    }
  }
});

test("复杂背景中的零散圆环不足以确定成束端面时，继续使用通用模型", () => {
  const {
    image
  } = capBundle(3, 1);

  assert.equal(detectAutomaticParts(image), null);
});

test("两张照片交错分段时不共享工作区，结束前不给出部分结果", () => {
  const bundle = capBundle(4, 5).image;

  const uncertain = capBundle(3, 1).image;

  const first = detectAutomaticPartsSteps(bundle);

  const second = detectAutomaticPartsSteps(uncertain);

  let a = first.next();

  let b = second.next();

  let steps = 0;

  while (!a.done || !b.done) {
    if (!a.done) {
      assert.equal(a.value, undefined);
      a = first.next();
    }

    if (!b.done) {
      assert.equal(b.value, undefined);
      b = second.next();
    }

    steps++;
  }

  assert.ok(steps > 1);
  assert.equal(a.value.length, 20);
  assert.deepEqual(a.value, detectAutomaticParts(bundle));
  assert.equal(b.value, null);
});

test("主线程中断识别后可以从未被修改的原图重试", () => {
  const image = photo(320, 240);

  paint(image, 40, 50, 180, 120, dark);
  const before = new Uint8ClampedArray(image.data);

  const interrupted = detectAutomaticPartsSteps(image);

  assert.equal(interrupted.next().done, false);
  interrupted.return();
  assert.equal(interrupted.next().done, true);
  assert.deepEqual(image.data, before);
  assert.deepEqual(detectAutomaticParts(image), detectParts(image));
});

test("自动选择端面检测，四排相切管材不会合并为单件或重复计数", () => {
  const image = photo(720, 420);

  paint(image, 0, 0, 720, 420, [
    242,
    244,
    245
  ]);

  for (let i = 0; i < 24; i++) {
    const row = Math.floor(i / 6);

    const x = 107 + row % 2 * 48 + i % 6 * 96;

    const y = 85 + row * 83;

    disk(image, x, y, 48, [
      49,
      62,
      80
    ]);
    disk(image, x, y, 45, [
      152,
      167,
      184
    ]);
    disk(image, x, y, 37, [
      28,
      35,
      46
    ]);
  }

  const boxes = detectAutomaticParts(image);

  assert.equal(boxes.length, 24);
  assert.ok(boxes.every(box => {
    return box.label === "圆形端面" && box.score >= 70;
  }));
});

test("螺栓、垫圈和矩形件共存时保留三组，圆检测不会覆盖其他零件", () => {
  const image = photo(720, 420);

  const white = [
    242,
    244,
    245
  ];

  paint(image, 0, 0, 720, 420, white);

  for (let i = 0; i < 4; i++) {
    const x = 105 + i * 170;

    paint(image, x - 32, 43, 64, 25, dark);
    paint(image, x - 16, 67, 32, 93, dark);

    for (let dy = 0; dy < 65; dy += 8) {
      paint(image, x - 14, 91 + dy, 28, 4, [
        114,
        136,
        155
      ]);
    }
  }

  for (let i = 0; i < 3; i++) {
    disk(image, 120 + i * 130, 290, 43, dark);
    disk(image, 120 + i * 130, 290, 22, white);
  }

  for (let i = 0; i < 2; i++) {
    paint(image, 467 + i * 107, 247, 82, 86, [
      198,
      100,
      40
    ]);
  }

  const boxes = detectAutomaticParts(image);

  assert.equal(boxes.length, 9);
  assert.deepEqual(boxes, detectParts(image));
  assert.equal(new Set(boxes.map(box => {
    return box.label;
  })).size, 3);
});

test("空白图直接返回空数组，纹理背景及前景占比过高时交由通用模型", () => {
  const image = photo(160, 120);

  assert.deepEqual(detectAutomaticParts(image), []);
  paint(image, 5, 5, 150, 110, dark);
  assert.equal(detectAutomaticParts(image), null);

  for (let x = 0; x < 160; x += 2) {
    paint(image, x, 0, 1, 120, light);
  }

  assert.equal(detectAutomaticParts(image), null);
});

test("有轻微纹理的底板上，连片阴影和小块污渍不会合并或增加零件数", () => {
  const image = photo(240, 160);

  for (let x = 0; x < image.width; x++) {
    const value = 220 + (x % 3 - 1) * 12;

    paint(image, x, 0, 1, image.height, [
      value,
      value,
      value
    ]);
  }

  paint(image, 26, 46, 178, 70, [
    170,
    170,
    170
  ]);
  paint(image, 28, 40, 48, 64, dark);
  paint(image, 86, 40, 48, 64, dark);
  paint(image, 146, 40, 48, 64, dark);
  paint(image, 210, 120, 5, 5, dark);
  const boxes = detectAutomaticParts(image);

  assert.equal(boxes.length, 3);
  assert.equal(new Set(boxes.map(box => {
    return box.label;
  })).size, 1);
});

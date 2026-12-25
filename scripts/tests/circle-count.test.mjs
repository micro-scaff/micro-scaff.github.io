/** 用可复现的合成图逐个核对圆心，验证缩放、方向、同心去重和数量上限。 */
import {
  test
} from "node:test";
import assert from "node:assert/strict";

import {
  createCircleWorkspace,
  detectCircles,
  detectCircleSteps,
  finishSteps
} from "../../.vitepress/theme/toolbox/object-count/utils/circle-count.ts";
import {
  MAX_INDUSTRIAL_COUNT
} from "../../.vitepress/theme/toolbox/object-count/utils/object-count.ts";

/**
 * 构造透明底的 RGBA 图像。
 * @param {number} width 图片宽度，单位为像素。
 * @param {number} height 图片高度，单位为像素。
 * @returns 可直接传给识别函数的图像数据。
 */
function imageOf(width, height) {
  return {
    width,
    height,
    data: new Uint8ClampedArray(width * height * 4)
  };
}

/**
 * 在图片内绘制深色圆盘或圆环。
 * @param {object} image 测试图像。
 * @param {number} x 圆心横坐标。
 * @param {number} y 圆心纵坐标。
 * @param {number} outer 外半径。
 * @param {number} inner 内半径，默认为 0，表示实心。
 * @param {number} alpha 不透明度，0 到 255，较小值模拟浅色端面。
 * @returns {void} 无返回值
 */
function drawCircle(image, x, y, outer, inner = 0, alpha = 255) {
  for (let dy = -outer; dy <= outer; dy++) {
    for (let dx = -outer; dx <= outer; dx++) {
      const distance = Math.hypot(dx, dy);

      if (distance <= outer && distance >= inner) {
        image.data[((y + dy) * image.width + x + dx) * 4 + 3] = alpha;
      }
    }
  }
}

/**
 * 绘制交错排列的多层浅色端面，使圆心落在不同的缩放网格上。
 * @param {number} radius 原图端面半径，单位为像素。
 * @param {boolean} portrait 为 true 时交换宽高和横纵坐标。
 * @returns 原图及按像素中心定义的参考坐标。
 */
function makeBundle(radius, portrait) {
  const width = radius * 15 + 1;

  const height = radius * 11 + 3;

  const image = portrait ? imageOf(height, width) : imageOf(width, height);

  // 小图模拟先缩放再压缩的照片，内外圈只剩六个亮度级的差异。
  const rim = radius <= 11 ? 6 : 17;

  const centers = [];

  for (let i = 0; i < 12; i++) {
    const row = Math.floor(i / 4);

    const a = (3 + row % 2) * radius + i % 4 * (2 * radius + 2);

    const b = 3 * radius + row * (2 * radius + 1);

    const x = portrait ? b : a;

    const y = portrait ? a : b;

    centers.push([
      x + 0.5,
      y + 0.5
    ]);
    drawCircle(image, x, y, radius, 0, rim);
    drawCircle(image, x, y, Math.floor(radius * 0.83), 0, rim * 2);
    drawCircle(image, x, y, Math.floor(radius / 2), 0, rim);
    drawCircle(image, x, y, Math.floor(radius * 0.39), 0, rim * 2);
    drawCircle(image, x, y, Math.floor(radius * 0.18), 0, rim);
  }

  return {
    image,
    centers
  };
}

test("小图和横竖图中的浅色端面逐一对应，复用工作区不污染下一轮单圈检测", () => {
  for (const radius of [
    8,
    11,
    16,
    24,
    36,
    43
  ]) {
    for (const portrait of [
      false,
      true
    ]) {
      const {
        image, centers
      } = makeBundle(radius, portrait);

      const edges = createCircleWorkspace(image);

      const boxes = finishSteps(detectCircleSteps(image, true, edges));

      assert.equal(boxes.length, centers.length, `半径 ${radius}，竖图 ${portrait}`);

      for (const [
        x,
        y
      ] of centers) {
        const matches = boxes.filter(box => {
          const cx = (box.left + box.width / 2) * image.width / 100;

          const cy = (box.top + box.height / 2) * image.height / 100;

          return Math.hypot(cx - x, cy - y) < 3;
        });

        assert.equal(matches.length, 1, `圆心 (${x}, ${y}) 只能对应一个标记`);
      }

      assert.deepEqual(finishSteps(detectCircleSteps(image, false, edges)), detectCircles(image));
    }
  }
});

test("透明背景上紧挨的空心管材分别计数，同心内外圈只保留一次", () => {
  const image = imageOf(180, 130);

  for (let row = 0; row < 3; row++) {
    for (let col = 0; col < 4; col++) {
      drawCircle(image, 25 + col * 38 + row % 2 * 19, 30 + row * 33, 19, 14);
    }
  }

  const boxes = detectCircles(image);

  assert.equal(boxes.length, 12);

  for (const box of boxes) {
    assert.equal(box.label, "圆形端面");
    assert.ok(Number.isSafeInteger(box.score) && box.score >= 70 && box.score <= 100);
    assert.ok(box.left >= 0 && box.left + box.width <= 100);
    assert.ok(box.top >= 0 && box.top + box.height <= 100);
  }
});

test("大、小实心端面跨尺度去重，百分比定位可还原到原图", () => {
  const image = imageOf(400, 200);

  drawCircle(image, 100, 100, 72);
  drawCircle(image, 300, 50, 10);
  const boxes = detectCircles(image);

  assert.equal(boxes.length, 2);
  boxes.sort((a, b) => {
    return a.left - b.left;
  });
  const [
    large,
    small
  ] = boxes;

  assert.ok(Math.abs(large.left + large.width / 2 - 25) < 1);
  assert.ok(Math.abs(large.top + large.height / 2 - 50) < 2);
  assert.ok(Math.abs(large.width - 36) < 3);
  assert.ok(Math.abs(small.left + small.width / 2 - 75) < 1);
  assert.ok(Math.abs(small.top + small.height / 2 - 25) < 1);
  assert.ok(Math.abs(small.width - 5) < 1);
});

test("奇数尺寸原地缩小不串行，边缘小圆与多尺度大圆都能正确定位", () => {
  const image = imageOf(255, 181);

  const circles = [
    [
      10,
      10,
      10
    ],
    [
      245,
      95,
      9
    ],
    [
      10,
      170,
      10
    ],
    [
      134,
      94,
      68
    ],
    [
      224,
      150,
      12
    ]
  ];

  for (const circle of circles) {
    drawCircle(image, ...circle);
  }

  const before = new Uint8ClampedArray(image.data);

  const boxes = detectCircles(image);

  assert.equal(boxes.length, circles.length);
  assert.deepEqual(image.data, before);

  for (const [
    x,
    y,
    radius
  ] of circles) {
    assert.ok(boxes.some(box => {
      const cx = (box.left + box.width / 2) * image.width / 100;

      const cy = (box.top + box.height / 2) * image.height / 100;

      return Math.hypot(cx - x, cy - y) < 2 && Math.abs(box.width * image.width / 200 - radius) < 1;
    }));
  }
});

test("空白图和矩形边缘不产生圆形计数", () => {
  const image = imageOf(160, 100);

  assert.deepEqual(detectCircles(image), []);

  for (let row = 20; row < 80; row++) {
    for (let col = 30; col < 130; col++) {
      image.data[(row * image.width + col) * 4 + 3] = 255;
    }
  }

  assert.deepEqual(detectCircles(image), []);
});

test("端面超过数量上限时提示分批计数，避免静默截断", () => {
  const columns = Math.ceil(Math.sqrt(MAX_INDUSTRIAL_COUNT + 1));

  const image = imageOf(columns * 22, columns * 22);

  for (let i = 0; i <= MAX_INDUSTRIAL_COUNT; i++) {
    drawCircle(image, 11 + i % columns * 22, 11 + Math.floor(i / columns) * 22, 8);
  }

  assert.throws(() => {
    return detectCircles(image);
  }, /目标过多，请裁剪图片后分批计数/);
});

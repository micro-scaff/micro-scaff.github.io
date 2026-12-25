/** 根据构建产物验证站点入口、工具线程与模型资源、文档目录和阅读界面。 */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import {
  test
} from "node:test";

const dist = path.resolve(".vitepress/dist");

/**
 * 沿用构建输出目录读取页面和随站点发布的 JSON 示例。
 * @param {...string} parts 相对产物根目录的路径片段。
 * @returns {string} 文件的 UTF-8 文本内容。
 */
const readHtml = (...parts) => {
  return fs.readFileSync(path.join(dist, ...parts), "utf8");
};

const {
  documents
} = JSON.parse(fs.readFileSync(".vitepress/generated/documents.json", "utf8"));

test("首页和独立功能页持久源码正确生成，保留真实分类和已有入口", () => {
  const home = readHtml("index.html");

  for (const text of [
    "知识分类",
    "工具与组件",
    "学习笔记",
    "项目实践",
    "我的阅读",
    "继续阅读",
    "我的收藏",
    "精选文档",
    "最近更新",
    "开发者工具箱",
    "搜索技术文档"
  ]) {
    assert.ok(home.includes(text), text);
  }

  assert.doesNotMatch(home, /面试资料|interview-files/);
  assert.match(home, /<strong[^>]*>3<\/strong> 大知识分类/);
  const visibleCount = documents.filter(doc => {
    return !doc.relative.startsWith("interview-files/");
  }).length;

  assert.match(home, new RegExp(`<strong[^>]*>${visibleCount}</strong> 篇文档`));
  assert.match(home, /\/document-center\//);
  assert.match(home, /\/developer-tools\//);
  const center = readHtml("document-center", "index.html");

  assert.match(center, /全部文档/);
  assert.ok(!center.includes("class=\"VPSidebar\""), "独立文档中心不应显示文章侧栏");
  const toolbox = readHtml("developer-tools", "index.html");

  const toolLabels = [
    "JSON 格式化",
    "JSON / 代码对比",
    "日期时间",
    "颜色转换",
    "编码与 URL",
    "正则测试",
    "Markdown 预览",
    "常用工具集",
    "接口请求",
    "图片物体计数"
  ];

  for (const label of toolLabels) {
    assert.ok(toolbox.includes(label), label);
  }

  assert.equal((toolbox.match(/class="toolbox-nav-card"/g) || []).length, toolLabels.length, "每个工具应有一张入口卡片");
  assert.match(toolbox, /id="tool-json-input"/, "默认工作区应随首屏一起渲染");
  assert.match(toolbox, /id="tool-json-output"/);
  assert.ok(fs.existsSync(path.join(dist, "models", "efficientdet_lite2_int8.tflite")), "本地识别模型应随站点发布");
  assert.ok(!toolbox.includes("efficientdet_lite2_int8.tflite"), "首次打开工具箱不应预加载模型");
  assert.ok(fs.existsSync(path.join(dist, "micro-scaff-mark.svg")));

  // 同源公开示例用于接口调用自检，必须随静态站点发布。
  const example = JSON.parse(readHtml("toolbox-api-example.json"));

  assert.equal(example.success, true);
  assert.equal(example.data.name, "Micro Scaff");
});

test("对比、正则和通用模型的独立线程随生产构建发布", () => {
  const assets = fs.readdirSync(path.join(dist, "assets"));

  for (const tool of [
    "diff",
    "regex",
    "model"
  ]) {
    assert.ok(assets.some(name => {
      return name.startsWith(`${tool}-worker-`) && name.endsWith(".js");
    }), `${tool} 缺少 Worker 构建产物`);
  }
});

test("轮廓线程内联在工具页中，通用模型按需加载且配套资源完整", () => {
  const assets = fs.readdirSync(path.join(dist, "assets"));

  const pages = assets.filter(name => {
    return name.startsWith("developer-tools_index.md.") && name.endsWith(".js");
  });

  const worker = assets.find(name => {
    return name.startsWith("model-worker-") && name.endsWith(".js");
  });

  assert.ok(worker && pages.length > 0);
  const model = readHtml("assets", worker);

  for (const file of pages) {
    const page = readHtml("assets", file);

    // 直达页和站内切换分别使用精简包与完整包，两者都需包含内联线程的就绪消息。
    assert.ok(page.includes("text/javascript") && (/postMessage\(\{stage:.ready/).test(page), file);
    assert.ok(page.includes(worker), file);
    assert.ok(!page.includes("vision_wasm_internal-"), file);
  }

  for (const ext of [
    ".js",
    ".wasm"
  ]) {
    assert.ok(assets.some(name => {
      return name.startsWith("vision_wasm_internal-") && name.endsWith(ext) && model.includes(name);
    }), `通用检测缺少对应的 ${ext} 资源`);
  }
});

test("真实文档路由均发布且不被新功能页混入目录", () => {
  assert.ok(documents.length > 0);

  for (const doc of documents) {
    assert.ok(!(/^\/(?:document-center|developer-tools)\//).test(doc.url), doc.url);
    let output = decodeURIComponent(doc.url.replace(/^\//, ""));

    if (output.endsWith("/")) {
      output += "index.html";
    }

    assert.ok(fs.existsSync(path.join(dist, output)), `缺少页面：${doc.url}`);
    assert.ok(Number.isFinite(doc.readingMinutes) && doc.readingMinutes >= 1, `缺少阅读时长：${doc.url}`);
  }
});

test("协作笔记在本机技能未发布时展示安装路径，页面不留下失效的技能链接", context => {
  const guide = "learn/我的全局 AI 协作说明.md";

  const skill = "skills/project-agent-generator/SKILL.md";

  const source = path.join("src", guide);

  // 笔记来自外部仓库，删除笔记、移除引用或正式发布技能后，不再要求降级为本机路径。
  if (!fs.existsSync(source) || fs.existsSync(path.join(path.dirname(source), skill))) {
    context.skip("当前站点没有这篇笔记，或已包含对应的技能页面");

    return;
  }

  const markdown = fs.readFileSync(source, "utf8");

  if (!markdown.includes(`](${skill})`) && !markdown.includes(`](./${skill})`)) {
    context.skip("当前笔记没有引用本机技能");

    return;
  }

  const page = readHtml(guide.replace(/\.md$/, ".html"));

  assert.ok(page.includes(`~/.codex/${skill}`), "应显示本地安装路径");
  assert.doesNotMatch(page, /href="(?:\.\/|\/learn\/)?skills\/project-agent-generator\/SKILL(?:\.md|\.html)?"/);
});

test("文档中心完整展示所需分区，排除面试资料且不分页", () => {
  const center = readHtml("document-center", "index.html").match(/<main class="document-center"[\s\S]*?<\/main>/)?.[0];

  assert.ok(center, "应生成文档中心内容");
  const visible = documents.filter(doc => {
    return !doc.relative.startsWith("interview-files/");
  });

  assert.equal((center.match(/class="document-card"/g) || []).length, visible.length);

  for (const doc of documents) {
    assert.equal(center.includes(`href="${doc.url}"`), !doc.relative.startsWith("interview-files/"), doc.relative);
  }

  assert.doesNotMatch(center, /面试资料|interview-files/);
  assert.doesNotMatch(center, /文档列表分页|center-pagination|上一页|下一页/);
});

test("现有文章构建保留侧栏、搜索、阅读工具和章节导航", () => {
  const doc = documents.find(item => {
    return item.relative === "learn/Webpack.md";
  }) || documents[0];

  const relative = decodeURIComponent(doc.url.replace(/^\//, ""));

  const page = readHtml(relative.endsWith("/") ? `${relative}index.html` : relative);

  for (const label of [
    "筛选文档目录",
    "搜索文档",
    "收藏",
    "专注",
    "排版",
    "页面导航"
  ]) {
    assert.ok(page.includes(label), `SSR 缺少 ${label}`);
  }

  assert.match(page, /VPSidebar/);
  assert.match(page, /ms-reading-tools/);

  if (doc.relative === "learn/Webpack.md") {
    assert.match(page, /<font\s[^>]+>/i, "旧文档中的 font 应作为原生 HTML 渲染");
    assert.match(page, /title="复制代码"/, "代码复制提示应使用中文");
  }
});

test("站内选择控件统一复用 UiSelect，静态页面保留可访问的选择入口", () => {
  const theme = path.resolve(".vitepress/theme");

  // 仅检查站内实际功能组件，文档中的原生 select 示例不受此约束。
  for (const file of [
    "DocumentCenter.vue",
    "ReadingTools.vue",
    "toolbox/date/index.vue",
    "toolbox/common/components/NetworkLookup.vue",
    "toolbox/common/components/TextWorkspace.vue",
    "toolbox/api/index.vue"
  ]) {
    const source = fs.readFileSync(path.join(theme, file), "utf8");

    assert.match(source, /import\s+UiSelect\s+from\s+["'][^"']*\/UiSelect\.vue["']/, `${file} 应引入共享组件`);
    assert.match(source, /<UiSelect\b/, `${file} 应使用共享组件`);
    assert.doesNotMatch(source, /<select\b/i, `${file} 不应混用原生选择框`);
  }

  const center = readHtml("document-center", "index.html");

  const buttons = center.match(/<button\b[^>]*>/g) ?? [];

  const sort = buttons.find(button => {
    return button.includes("aria-label=\"排序方式\"");
  });

  assert.ok(sort, "排序方式应有独立的可访问名称");
  assert.match(sort, /role="combobox"/);
  assert.match(sort, /aria-expanded="false"/);
  assert.match(center, /最近更新优先/);
  assert.doesNotMatch(center, /<select\b/i);
});

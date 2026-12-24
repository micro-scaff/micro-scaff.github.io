<script setup lang="ts">

/** 管理开发者工具的普通与独立展示、工作区切换、地址恢复和全屏状态。 */
import {
  computed,
  nextTick,
  onBeforeUnmount,
  onMounted,
  ref,
  watch
} from "vue";

import {
  useRoute
} from "vitepress";

import MarkdownWorkspace from "./toolbox/MarkdownWorkspace.vue";
import DiffWorkspace from "./toolbox/DiffWorkspace.vue";
import UrlQueryWorkspace from "./toolbox/UrlQueryWorkspace.vue";
import CommonTools from "./toolbox/CommonTools.vue";
import HttpApiWorkspace from "./toolbox/HttpApiWorkspace.vue";
import ObjectCountWorkspace from "./toolbox/ObjectCountWorkspace.vue";
import UiSelect from "./UiSelect.vue";
import {
  readToolRoute,
  readToolView,
  writeToolRoute
} from "./toolbox/tool-route.ts";
import {
  MAX_TEXT_LENGTH,
  MAX_ENCODED_TEXT_LENGTH,
  transformJson,
  dateFromTimestamp,
  dateFromText,
  describeDate,
  formatDateInput,
  convertColor,
  transformEncoding
} from "./toolbox/utilities.ts";
import {
  MAX_REGEX_PATTERN,
  MAX_REGEX_TEXT,
  MAX_REGEX_RESULTS,
  highlightRegex
} from "./toolbox/regex.ts";
import type {
  TToolId,
  TCommonToolId,
  TEncodingToolId
} from "./toolbox/tool-route.ts";
import type {
  IRegexMatch
} from "./toolbox/regex.ts";
import type {
  IRegexWorkerRequest,
  TRegexWorkerResponse
} from "./toolbox/regex-worker.ts";
import type {
  TJsonAction,
  TTimestampUnit,
  TDateZone,
  TEncodingMode,
  TEncodingDirection
} from "./toolbox/utilities.ts";

interface Notice { kind: "success" | "error";
text: string; }
const tools: { id: TToolId;
name: string;
description: string;
icon: string; }[] = [
  {
    id: "json",
    name: "JSON 格式化",
    description: "美化、压缩与语法校验",
    icon: "M9 3H7a2 2 0 0 0-2 2v4a3 3 0 0 1-3 3 3 3 0 0 1 3 3v4a2 2 0 0 0 2 2h2m6-18h2a2 2 0 0 1 2 2v4a3 3 0 0 0 3 3 3 3 0 0 0-3 3v4a2 2 0 0 1-2 2h-2"
  },
  {
    id: "diff",
    name: "JSON / 代码对比",
    description: "双栏差异、逐行标记与结构对比",
    icon: "M3 4h18v16H3zM12 4v16M5.5 9h4m5 3h4m-2-2v4M5.5 15h4"
  },
  {
    id: "date",
    name: "日期时间",
    description: "秒、毫秒与本地 / UTC 时间",
    icon: "M12 8v5l3 2M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0Z"
  },
  {
    id: "color",
    name: "颜色转换",
    description: "HEX、RGB、HSL 转换与取色",
    icon: "M21 12a9 9 0 1 0-9 9h2a2 2 0 0 0 0-4h-1a2 2 0 0 1 0-4h6a2 2 0 0 0 2-1ZM7.5 11h.01M11 6.5h.01m5 2h.01M7 15h.01"
  },
  {
    id: "encoding",
    name: "编码与 URL",
    description: "编解码、URL 参数解析与编辑",
    icon: "m8 6-5 6 5 6m8-12 5 6-5 6m-2-14-4 16"
  },
  {
    id: "regex",
    name: "正则测试",
    description: "匹配位置、捕获组及标志位",
    icon: "M3 3v18h18M7 11h.01M15 4v12m-5-9 10 6m0-6-10 6"
  },
  {
    id: "markdown",
    name: "Markdown 预览",
    description: "本地记事、实时预览与文件导出",
    icon: "M3 6h18v12H3V6Zm3 9V9l3 3 3-3v6m4-5v5m-2-2 2 2 2-2"
  },
  {
    id: "common",
    name: "常用工具集",
    description: "IP 查询、DNS 查询与文本处理",
    icon: "M3 7h18v13H3zM8 7V4h8v3M3 12h18M10 11v3h4v-3"
  },
  {
    id: "api",
    name: "接口请求",
    description: "HTTP 请求调试与响应查看",
    icon: "M3 7h17m-4-4 4 4-4 4M21 17H4m4-4-4 4 4 4"
  },
  {
    id: "object-count",
    name: "图片物体计数",
    description: "自动分组计数，用不同颜色标记",
    icon: "M8 3H5a2 2 0 0 0-2 2v3m13-5h3a2 2 0 0 1 2 2v3M3 16v3a2 2 0 0 0 2 2h3m8 0h3a2 2 0 0 0 2-2v-3M7 9.5 12 7l5 2.5v5L12 17l-5-2.5zM7 9.5l5 2.5 5-2.5M12 12v5"
  }
];

// 服务端和首次客户端渲染统一使用默认标签，挂载后再恢复地址状态，避免水合不一致。
const active = ref<TToolId>("json");

const standalone = ref(false);

const pageRoute = useRoute();

const commonSubtool = ref<TCommonToolId>("ip");

const urlVisited = ref(false);

const visitedTools = ref(new Set<TToolId>());

const currentTool = computed(() => {
  return tools.find(tool => {
    return tool.id === active.value;
  })!;
});

const canFullscreen = computed(() => {
  return [
    "json",
    "markdown",
    "diff",
    "common"
  ].includes(active.value);
});

const panel = ref<HTMLElement | null>(null);

const nativeFullscreen = ref(false);

const viewportFullscreen = ref(false);

const pageFullscreen = ref(false);

const fullscreenPending = ref(false);

const fullscreenMenuOpen = ref(false);

const fullscreenMenu = ref<HTMLElement | null>(null);

const fullscreenButton = ref<HTMLButtonElement | null>(null);

const fullscreen = computed(() => {
  return nativeFullscreen.value || viewportFullscreen.value || pageFullscreen.value;
});

let savedOverflow: { root: string;
body: string;
x: number;
y: number; } | undefined;

let mounted = false;

const notice = ref<Notice | null>(null);

const clipboardNotice = ref<Notice | null>(null);

function show(kind: Notice["kind"], text: string) {
  notice.value = {
    kind,
    text
  };
}

function fail(error: unknown) {
  show("error", error instanceof Error ? error.message : "操作失败，请检查输入。");
}

function resetFeedback() {
  notice.value = null; clipboardNotice.value = null;
}

watch(active, resetFeedback);

function syncFullscreen() {
  nativeFullscreen.value = !!panel.value && document.fullscreenElement === panel.value;
}

// 页面铺满与浏览器不支持原生全屏时的回退模式均锁定背景滚动。
// 保存原始内联样式和滚动位置；仅移动同一工具容器，不重建编辑器。
function enterLayoutFullscreen(mode: "page" | "viewport") {
  if (!mounted || !canFullscreen.value || fullscreen.value) {
    return;
  }

  savedOverflow = {
    root: document.documentElement.style.overflow,
    body: document.body.style.overflow,
    x: window.scrollX,
    y: window.scrollY
  };
  document.documentElement.style.overflow = "hidden";
  document.body.style.overflow = "hidden";

  if (mode === "page") {

    // 窄屏网站导航原本会随页面滚动；页面全屏期间固定在顶部。
    document.documentElement.classList.add("ms-toolbox-page-fullscreen");
    pageFullscreen.value = true;
  } else {
    viewportFullscreen.value = true;
  }
}

function exitLayoutFullscreen(restorePosition = true) {
  const previous = savedOverflow;

  pageFullscreen.value = false;
  viewportFullscreen.value = false;
  document.documentElement.classList.remove("ms-toolbox-page-fullscreen");

  if (previous) {
    document.documentElement.style.overflow = previous.root;
    document.body.style.overflow = previous.body;
    savedOverflow = undefined;

    // 等面板回归普通文档流后再恢复滚动位置，防止退出后跳到页面顶端。
    if (restorePosition) {
      void nextTick(() => {
        if (mounted && !fullscreen.value) {
          window.scrollTo(previous.x, previous.y);
        }
      });
    }
  }
}

async function exitFullscreen() {
  fullscreenMenuOpen.value = false;

  if (viewportFullscreen.value || pageFullscreen.value) {
    exitLayoutFullscreen();
  }

  if (panel.value && document.fullscreenElement === panel.value) {
    try {
      await document.exitFullscreen();
    } catch {
      if (mounted) {
        show("error", "无法退出全屏，请按 Esc 键退出。");
      }
    }
  }

  syncFullscreen();
}

function toggleFullscreenMenu() {
  if (fullscreenPending.value) {
    return;
  }

  if (fullscreen.value) {
    void exitFullscreen();

    return;
  }

  fullscreenMenuOpen.value = !fullscreenMenuOpen.value;
}

async function chooseFullscreen(mode: "page" | "browser") {
  if (!panel.value || !canFullscreen.value || fullscreenPending.value || fullscreen.value) {
    return;
  }

  fullscreenMenuOpen.value = false;
  const requestedTool = active.value;

  if (mode === "page") {
    enterLayoutFullscreen("page");
    void nextTick(() => {
      return fullscreenButton.value?.focus({
        preventScroll: true
      });
    });

    return;
  }

  fullscreenPending.value = true;

  try {

    // 浏览器全屏沿用原生元素 Fullscreen API，也保留不支持该 API 时的整屏回退。
    if (document.fullscreenEnabled && typeof panel.value.requestFullscreen === "function") {
      try {
        await panel.value.requestFullscreen();
        syncFullscreen();

        if (!mounted || active.value !== requestedTool) {
          if (nativeFullscreen.value) {
            await exitFullscreen();
          }

          return;
        }

        if (nativeFullscreen.value) {
          return;
        }
      } catch { /* 原生全屏被拒绝时回退到铺满整个视口。 */ }
    }

    if (mounted && active.value === requestedTool) {
      enterLayoutFullscreen("viewport");
    }
  } finally {
    fullscreenPending.value = false;

    if (mounted && fullscreen.value) {
      void nextTick(() => {
        return fullscreenButton.value?.focus({
          preventScroll: true
        });
      });
    }
  }
}

// 下拉选项由用户点击或键盘打开，点击/聚焦到外部时关闭，不依赖悬停。
function dismissFullscreenMenu(event: Event) {
  if (fullscreenMenuOpen.value && event.target instanceof Node && !fullscreenMenu.value?.contains(event.target)) {
    fullscreenMenuOpen.value = false;
  }
}

function onFullscreenKeydown(event: KeyboardEvent) {
  if (event.defaultPrevented) {
    return;
  }

  if (event.key === "Escape" && fullscreenMenuOpen.value) {
    event.preventDefault();
    fullscreenMenuOpen.value = false;
    fullscreenButton.value?.focus({
      preventScroll: true
    });

    return;
  }

  // 页面全屏保留顶部导航的键盘交互；仅原生全屏的整屏回退模式需要限制 Tab 焦点。
  if ((!pageFullscreen.value && !viewportFullscreen.value) || !panel.value) {
    return;
  }

  if (event.key === "Escape") {

    // 允许已经打开的站内搜索或模态弹窗先处理自己的 Esc。
    if (document.querySelector("dialog[open], .VPLocalSearchBox, [role=\"alertdialog\"]")) {
      return;
    }

    event.preventDefault();
    void exitFullscreen();
    void nextTick(() => {
      return fullscreenButton.value?.focus({
        preventScroll: true
      });
    });
  } else if (event.key === "Tab" && viewportFullscreen.value) {
    const controls = [
      ...panel.value.querySelectorAll<HTMLElement>("button:not([disabled]), input:not([disabled]), textarea:not([disabled]), select:not([disabled]), a[href], [tabindex]")
    ].filter(el => {
      return el.tabIndex >= 0 && el.getClientRects().length > 0;
    });

    if (controls.length === 0) {
      return;
    }

    const first = controls[0];

    const last = controls[controls.length - 1];

    if (!panel.value.contains(document.activeElement) || (event.shiftKey ? document.activeElement === first : document.activeElement === last)) {
      event.preventDefault();
      (event.shiftKey ? last : first).focus();
    }
  }
}

onMounted(() => {
  mounted = true;
  restoreToolRoute();
  window.addEventListener("popstate", restoreToolRoute);
  document.addEventListener("fullscreenchange", syncFullscreen);
  document.addEventListener("keydown", onFullscreenKeydown);
  document.addEventListener("pointerdown", dismissFullscreenMenu);
  document.addEventListener("focusin", dismissFullscreenMenu);
});
onBeforeUnmount(() => {
  mounted = false;
  document.documentElement.classList.remove("ms-toolbox-standalone");
  window.removeEventListener("popstate", restoreToolRoute);
  document.removeEventListener("fullscreenchange", syncFullscreen);
  document.removeEventListener("keydown", onFullscreenKeydown);
  document.removeEventListener("pointerdown", dismissFullscreenMenu);
  document.removeEventListener("focusin", dismissFullscreenMenu);
  exitLayoutFullscreen(false);

  if (panel.value && document.fullscreenElement === panel.value) {
    void document.exitFullscreen().catch(() => {});
  }
});

// VitePress 站内跳转仅修改查询参数时不会触发 popstate。
watch(() => {
  return pageRoute.query;
}, restoreToolRoute);
watch([
  active,
  standalone
], () => {
  fullscreenMenuOpen.value = false;

  if (fullscreen.value) {
    void exitFullscreen();
  }
});

async function copyText(value: string) {
  try {
    if (!navigator.clipboard?.writeText) {
      throw new Error("剪贴板不可用");
    }

    await navigator.clipboard.writeText(value);
    clipboardNotice.value = {
      kind: "success",
      text: "已复制到剪贴板。"
    };
  } catch {
    clipboardNotice.value = {
      kind: "error",
      text: "无法访问剪贴板，请选中结果后手动复制。"
    };
  }
}

// JSON：统一捕获解析错误；失败时清空旧结果，避免误复制上一次的输出。
const jsonInput = ref("");

const jsonOutput = ref("");

/**
 * 按选择的操作处理 JSON 内容并显示结果。
 * @param action 格式化、压缩或校验。
 * @returns {void} 无返回值
 */
function runJson(action: TJsonAction): void {
  resetFeedback();

  try {
    jsonOutput.value = transformJson(jsonInput.value, action);
    show("success", action === "validate" ? "JSON 语法正确。" : (action === "format" ? "格式化完成。" : "压缩完成。"));
  } catch (error) {
    jsonOutput.value = ""; fail(error);
  }
}

function clearJson() {
  jsonInput.value = ""; jsonOutput.value = ""; resetFeedback();
}

function sampleJson() {
  clearJson(); jsonInput.value = "{\"name\":\"Micro Scaff\",\"tags\":[\"Vue\",\"VitePress\"],\"published\":true}";
}

// 日期时间：转换方向、时间戳单位、输入时区分别指定，原始毫秒精度不受显示格式影响。
const stampInput = ref("");

const stampUnit = ref<TTimestampUnit>("milliseconds");

const stampUnitOptions = [
  {
    value: "milliseconds",
    label: "毫秒（ms）"
  },
  {
    value: "seconds",
    label: "秒（s）"
  }
] as const;

const dateInput = ref("");

const dateZone = ref<TDateZone>("local");

const dateZoneOptions = [
  {
    value: "local",
    label: "浏览器本地时区"
  },
  {
    value: "utc",
    label: "UTC 世界协调时间"
  }
] as const;

const dateResult = ref<ReturnType<typeof describeDate> | null>(null);

const dateFields = computed(() => {
  return (dateResult.value ? [
    {
      label: "毫秒时间戳",
      value: dateResult.value.milliseconds
    },
    {
      label: "秒时间戳",
      value: dateResult.value.seconds
    },
    {
      label: "UTC（ISO 8601）",
      value: dateResult.value.iso
    },
    {
      label: `本地时间（${dateResult.value.localZone}，${dateResult.value.localOffset}）`,
      value: dateResult.value.local
    }
  ] : []);
});

function runDate(direction: "timestamp" | "date") {
  resetFeedback();

  try {
    const date = direction === "timestamp" ? dateFromTimestamp(stampInput.value, stampUnit.value) : dateFromText(dateInput.value, dateZone.value);

    dateResult.value = describeDate(date);
    show("success", "时间转换完成。");
  } catch (error) {
    dateResult.value = null; fail(error);
  }
}

function useNow() {
  stampInput.value = String(Date.now()); stampUnit.value = "milliseconds"; runDate("timestamp");
}

function clearDate() {
  stampInput.value = ""; dateInput.value = ""; dateResult.value = null; resetFeedback();
}

function sampleDate() {
  clearDate();

  // The example's centisecond display and timestamp should describe exactly the same instant.
  const now = new Date(Math.floor(Date.now() / 10) * 10);

  stampInput.value = String(stampUnit.value === "seconds" ? now.getTime() / 1000 : now.getTime());
  dateInput.value = formatDateInput(now, dateZone.value);
}

// 颜色：文本输入和取色器走同一转换函数，保证不同入口产生一致的格式。
const colorInput = ref("");

const colorResult = ref<ReturnType<typeof convertColor> | null>(null);

const colorFields = computed(() => {
  return (colorResult.value ? [
    {
      label: "HEX",
      value: colorResult.value.hex
    },
    {
      label: "RGB",
      value: colorResult.value.rgb
    },
    {
      label: "HSL",
      value: colorResult.value.hsl
    }
  ] : []);
});

function runColor() {
  resetFeedback();

  try {
    colorResult.value = convertColor(colorInput.value); show("success", "颜色已转换。");
  } catch (error) {
    colorResult.value = null; fail(error);
  }
}

function pickColor(event: Event) {
  colorInput.value = (event.target as HTMLInputElement).value; runColor();
}

function clearColor() {
  colorInput.value = ""; colorResult.value = null; resetFeedback();
}

function sampleColor() {
  clearColor(); colorInput.value = "#4F46E5"; runColor();
}

// 编码转换与 URL 参数编辑共用入口，分别保存输入，切换子标签时仅清除提示信息。
const encodingSubtool = ref<TEncodingToolId>("encode");

/**
 * 切换子标签并同步地址。
 * @param id 目标子标签。
 * @returns {void} 无返回值
 */
function chooseEncodingSubtool(id: TEncodingToolId): void {
  if (id === "url") {
    urlVisited.value = true;
  }

  encodingSubtool.value = id;
  updateToolRoute();
  resetFeedback();
}

const encodingMode = ref<TEncodingMode>("url");

const encodingInput = ref("");

const encodingOutput = ref("");

/**
 * 按当前编码格式转换输入内容。
 * @param direction 编码或解码。
 * @returns {void} 无返回值
 */
function runEncoding(direction: TEncodingDirection): void {
  resetFeedback();

  try {
    encodingOutput.value = transformEncoding(encodingInput.value, encodingMode.value, direction); show("success", direction === "encode" ? "编码完成。" : "解码完成。");
  } catch (error) {
    encodingOutput.value = ""; fail(error);
  }
}

function clearEncoding() {
  encodingInput.value = ""; encodingOutput.value = ""; resetFeedback();
}

function sampleEncoding() {
  clearEncoding(); encodingInput.value = "Micro Scaff · 学习笔记";
}

function reuseEncodingOutput() {
  encodingInput.value = encodingOutput.value; encodingOutput.value = ""; resetFeedback();
}

watch(encodingMode, () => {
  encodingOutput.value = ""; resetFeedback();
});

// 正则：用户表达式在独立 Worker 中运行，使用超时和取消机制避免复杂回溯阻塞页面。
const regexPattern = ref("");

const regexFlags = ref<string[]>([
  "g"
]);

const availableFlags = [
  {
    value: "g",
    label: "全局匹配"
  },
  {
    value: "i",
    label: "忽略大小写"
  },
  {
    value: "m",
    label: "多行"
  },
  {
    value: "s",
    label: "点号匹配换行"
  },
  {
    value: "u",
    label: "Unicode"
  },
  {
    value: "v",
    label: "Unicode 集合"
  },
  {
    value: "y",
    label: "粘连匹配"
  }
];

const regexText = ref("");

const regexMatches = ref<IRegexMatch[] | null>(null);

const regexTruncated = ref(false);

const regexPending = ref(false);

const regexRealtime = ref(true);

const regexResultText = ref("");

const regexParts = computed(() => {
  return (regexMatches.value === null ? [] : highlightRegex(regexResultText.value, regexMatches.value));
});

const regexSummary = computed(() => {
  return (regexMatches.value === null ? "" : (regexTruncated.value ? `匹配超过 ${MAX_REGEX_RESULTS} 项，仅显示前 ${MAX_REGEX_RESULTS} 项。` : `共匹配 ${regexMatches.value.length} 项。`));
});

let regexWorker: Worker | null = null;

let regexTimer: ReturnType<typeof setTimeout> | undefined;

let regexDebounce: ReturnType<typeof setTimeout> | undefined;

function stopRegex() {
  if (regexDebounce !== undefined) {
    clearTimeout(regexDebounce);
  }

  regexDebounce = undefined;

  if (regexTimer !== undefined) {
    clearTimeout(regexTimer);
  }

  regexTimer = undefined;
  regexWorker?.terminate(); regexWorker = null; regexPending.value = false;
}

function cancelRegex() {
  if (!regexPending.value) {
    return;
  }

  stopRegex(); show("error", "已取消匹配。");
}

/**
 * 校验正则输入并在独立线程执行匹配，终止超时或过期的任务。
 * @returns {void} 无返回值
 */
function runRegex(): void {
  stopRegex(); resetFeedback(); regexMatches.value = null; regexTruncated.value = false;

  try {
    if (regexFlags.value.includes("u") && regexFlags.value.includes("v")) {
      throw new Error("u 与 v 标志位不能同时使用。");
    }

    if (regexPattern.value.length > MAX_REGEX_PATTERN || regexText.value.length > MAX_REGEX_TEXT) {
      throw new Error("表达式或文本超出长度限制。");
    }

    const worker = new Worker(new URL("toolbox/regex-worker.ts", import.meta.url), {
      type: "module"
    });

    regexWorker = worker;
    const sourceText = regexText.value;

    regexPending.value = true;

    worker.onmessage = (event: MessageEvent<TRegexWorkerResponse>) => {
      if (regexWorker !== worker) {
        return;
      }

      const {
        data
      } = event;

      stopRegex();

      if (!data.ok) {
        show("error", `匹配失败：${data.error}`);

        return;
      }

      regexMatches.value = data.matches; regexTruncated.value = data.truncated; regexResultText.value = sourceText;
      show("success", regexSummary.value);
    };

    worker.onerror = () => {
      if (regexWorker !== worker) {
    	return;
      }

      stopRegex(); show("error", "匹配任务无法启动，请重试。");
    };

    // Covers both worker initialization and evaluation; never leave a busy pattern running.
    regexTimer = setTimeout(() => {
      if (regexWorker !== worker) {
    	return;
      }

      stopRegex(); show("error", "匹配耗时过长，已停止。请简化表达式或缩短文本。");
    }, 2000);
    worker.postMessage({
      pattern: regexPattern.value,
      flags: regexFlags.value.join(""),
      text: sourceText
    } satisfies IRegexWorkerRequest);
  } catch (error) {
    stopRegex(); fail(error);
  }
}

function clearRegex() {
  stopRegex(); regexPattern.value = ""; regexText.value = ""; regexMatches.value = null; regexTruncated.value = false; resetFeedback();
}

function sampleRegex() {
  clearRegex(); regexPattern.value = "(\\w+)-(\\d+)"; regexFlags.value = [
    "g"
  ]; regexText.value = "Vue-3 React-19 Vite-8";
}

watch([
  regexPattern,
  regexFlags,
  regexText,
  active,
  regexRealtime
], () => {
  stopRegex();

  if (active.value !== "regex") {
    return;
  }

  resetFeedback(); regexMatches.value = null; regexTruncated.value = false;

  if (regexRealtime.value && regexPattern.value.length > 0) {
    regexDebounce = setTimeout(runRegex, 300);
  }
}, {
  deep: true
});
onBeforeUnmount(stopRegex);

/**
 * 点击卡片和恢复地址时都按需挂载工作区，切换后保留内存中的输入与结果。
 * @param id 要显示的工具标识。
 * @returns {void} 无返回值
 */
function activateTool(id: TToolId): void {
  visitedTools.value.add(id);
  active.value = id;
}

/**
 * 处理用户选择并同步工具地址。
 * @param id 用户点击的工具标识。
 * @returns {void} 无返回值
 */
function chooseTool(id: TToolId): void {
  activateTool(id);
  updateToolRoute();
}

// 地址只记录标签，不保存输入内容。replaceState 不触发导航、重挂载或页面滚动。
// 保留路由器已有的 history.state；浏览器限制 history 时，标签仍然可以正常使用。
function updateToolRoute() {
  if (!mounted) {
    return;
  }

  const subtool = active.value === "encoding" ? encodingSubtool.value : commonSubtool.value;

  try {
    const next = writeToolRoute(window.location.href, active.value, subtool);

    if (next !== window.location.pathname + window.location.search + window.location.hash) {
      window.history.replaceState(window.history.state, "", next);
    }
  } catch { /* 地址写入失败不应影响本地工具和正在编辑的内容。 */ }
}

/**
 * 客户端挂载后从地址恢复展示模式和工作区，仅替换旧版接口调用链接。
 * @returns {void} 无返回值
 */
function restoreToolRoute(): void {
  if (!mounted) {
    return;
  }

  const route = readToolRoute(window.location.href);

  standalone.value = readToolView(window.location.search) === "standalone";
  document.documentElement.classList.toggle("ms-toolbox-standalone", standalone.value);

  if (route.tool === "encoding") {
    encodingSubtool.value = route.subtool;

    if (route.subtool === "url") {
      urlVisited.value = true;
    }
  }

  if (route.tool === "common") {
    commonSubtool.value = route.subtool;
  }

  activateTool(route.tool);

  if (route.tool === "api" && new URLSearchParams(window.location.search).get("tool") === "common") {
    updateToolRoute();
  }
}

/**
 * 切换子标签并同步地址。
 * @param id 目标子标签。
 * @returns {void} 无返回值
 */
function chooseCommonSubtool(id: TCommonToolId): void {
  commonSubtool.value = id;
  resetFeedback();
  updateToolRoute();
}
</script>

<template>
  <main
    class="developer-toolbox"
    :class="{ 'is-standalone': standalone }"
    :aria-labelledby="standalone ? 'toolbox-panel-title' : 'developer-toolbox-title'"
  >
    <header
      v-if="!standalone"
      class="toolbox-intro"
      :inert="pageFullscreen"
    >
      <div class="toolbox-eyebrow">
        <span class="toolbox-dot"></span> DEVELOPER UTILITIES
      </div>
      <h1 id="developer-toolbox-title">
        开发者工具箱
      </h1>
      <p>常用文本、数据和前端开发工具集中于此。无需登录，大部分工具在浏览器中本地处理；IP、DNS 查询和接口调用仅在主动发起时联网。</p>
    </header>

    <nav
      v-if="!standalone"
      class="toolbox-nav"
      :inert="pageFullscreen"
      aria-label="选择开发工具"
    >
      <button
        v-for="tool in tools"
        :key="tool.id"
        type="button"
        class="toolbox-nav-card"
        :aria-pressed="active === tool.id"
        @click="chooseTool(tool.id)"
      >
        <span class="toolbox-nav-icon">
          <svg
            width="22"
            height="22"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            stroke-width="1.7"
            stroke-linecap="round"
            stroke-linejoin="round"
            aria-hidden="true"
          >
            <path :d="tool.icon" />
          </svg>
        </span>
        <span class="toolbox-nav-copy">
          <strong>{{ tool.name }}</strong><span>{{ tool.description }}</span>
        </span>
      </button>
    </nav>

    <section
      ref="panel"
      class="toolbox-panel"
      :class="{ 'is-markdown': active === 'markdown', 'is-json': active === 'json', 'can-fullscreen': canFullscreen, 'is-fullscreen': fullscreen, 'is-viewport-fullscreen': viewportFullscreen, 'is-page-fullscreen': pageFullscreen }"
      :aria-label="currentTool.name"
      :role="viewportFullscreen ? 'dialog' : undefined"
      :aria-modal="viewportFullscreen ? true : undefined"
    >
      <header
        class="toolbox-panel-header"
        :class="{ 'is-object-count': active === 'object-count' }"
      >
        <div>
          <h2 id="toolbox-panel-title">
            {{ currentTool.name }}
          </h2><p>{{ currentTool.description }}</p>
        </div>
        <div class="toolbox-panel-actions">
          <div
            v-if="canFullscreen"
            ref="fullscreenMenu"
            class="toolbox-fullscreen-menu"
          >
            <button
              ref="fullscreenButton"
              type="button"
              class="toolbox-btn small toolbox-fullscreen-btn"
              :disabled="fullscreenPending"
              :aria-pressed="fullscreen ? true : undefined"
              :aria-expanded="!fullscreen ? fullscreenMenuOpen : undefined"
              :aria-controls="!fullscreen ? 'toolbox-fullscreen-options' : undefined"
              :aria-label="fullscreen ? '退出全屏' : '全屏选项'"
              :title="fullscreen ? '退出全屏（Esc）' : '选择全屏模式'"
              @click="toggleFullscreenMenu"
            >
              <svg
                width="16"
                height="16"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                stroke-width="1.8"
                stroke-linecap="round"
                stroke-linejoin="round"
                aria-hidden="true"
              >
                <path
                  v-if="fullscreen"
                  d="M4 9h5V4m6 0v5h5m0 6h-5v5m-6 0v-5H4"
                />
                <path
                  v-else
                  d="M9 4H4v5m11-5h5v5m0 6v5h-5M4 15v5h5"
                />
              </svg>
              {{ fullscreen ? '退出全屏' : '全屏' }}
              <svg
                v-if="!fullscreen"
                width="12"
                height="12"
                viewBox="0 0 12 12"
                fill="none"
                stroke="currentColor"
                stroke-width="1.5"
                stroke-linecap="round"
                stroke-linejoin="round"
                aria-hidden="true"
              >
                <path d="m1 4 5 5 5-5" />
              </svg>
            </button>
            <div
              v-show="fullscreenMenuOpen && !fullscreen"
              id="toolbox-fullscreen-options"
              class="toolbox-fullscreen-options"
              role="group"
              aria-label="全屏模式"
            >
              <button
                type="button"
                @click="chooseFullscreen('page')"
              >
                <strong>页面全屏</strong><span>{{ standalone ? '铺满当前页面' : '保留网站顶部导航' }}</span>
              </button>
              <button
                type="button"
                @click="chooseFullscreen('browser')"
              >
                <strong>浏览器全屏</strong><span>铺满整个屏幕</span>
              </button>
            </div>
          </div>
          <span
            v-if="active !== 'api' && (active !== 'common' || commonSubtool === 'text')"
            class="toolbox-local"
          >
            <svg
              width="16"
              height="16"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              stroke-width="1.8"
              aria-hidden="true"
            >
              <rect
                x="5"
                y="11"
                width="14"
                height="10"
                rx="2"
              /><path d="M8 11V7a4 4 0 0 1 8 0v4" />
            </svg>本地处理
          </span>
          <span
            v-else
            class="toolbox-local"
          >
            <svg
              width="16"
              height="16"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              stroke-width="1.8"
              aria-hidden="true"
            >
              <circle
                cx="12"
                cy="12"
                r="9"
              /><path d="M3 12h18M12 3a15 15 0 0 1 0 18 15 15 0 0 1 0-18Z" />
            </svg>按需联网
          </span>
        </div>
      </header>

      <template v-if="active === 'json'">
        <div class="toolbox-edit-grid">
          <div class="toolbox-field">
            <div class="toolbox-field-header">
              <label for="tool-json-input">
                输入 JSON
              </label><span>{{ jsonInput.length.toLocaleString() }} 字符</span>
            </div>
            <textarea
              id="tool-json-input"
              v-model="jsonInput"
              class="toolbox-editor"
              :maxlength="MAX_TEXT_LENGTH"
              placeholder="例如 {&quot;name&quot;: &quot;Micro Scaff&quot;}"
              spellcheck="false"
            ></textarea>
          </div>
          <div class="toolbox-field">
            <div class="toolbox-field-header">
              <label for="tool-json-output">
                转换结果
              </label><button
                type="button"
                class="toolbox-btn small"
                :disabled="!jsonOutput"
                @click="copyText(jsonOutput)"
              >
                复制
              </button>
            </div>
            <textarea
              id="tool-json-output"
              :value="jsonOutput"
              readonly
              class="toolbox-editor toolbox-output"
              placeholder="转换结果将显示在这里"
              spellcheck="false"
            ></textarea>
          </div>
        </div>
        <div class="toolbox-controls">
          <button
            type="button"
            class="toolbox-btn primary"
            @click="runJson('format')"
          >
            格式化
          </button>
          <button
            type="button"
            class="toolbox-btn"
            @click="runJson('compress')"
          >
            压缩
          </button>
          <button
            type="button"
            class="toolbox-btn"
            @click="runJson('validate')"
          >
            语法校验
          </button>
          <span class="toolbox-spacer"></span>
          <button
            type="button"
            class="toolbox-btn ghost"
            @click="sampleJson"
          >
            填入示例
          </button>
          <button
            type="button"
            class="toolbox-btn ghost"
            @click="clearJson"
          >
            清空
          </button>
        </div>
        <p class="toolbox-hint">
          使用标准 JavaScript JSON 解析；超出安全整数范围的数字可能失去精度，格式化前请将精确的大整数写为字符串。
        </p>
      </template>

      <template v-else-if="active === 'date'">
        <div class="toolbox-edit-grid toolbox-date-grid">
          <div class="toolbox-field toolbox-inner-card">
            <label for="tool-timestamp">
              时间戳
            </label>
            <input
              id="tool-timestamp"
              v-model="stampInput"
              type="text"
              inputmode="decimal"
              class="toolbox-input mono"
              placeholder="1767225600000"
              maxlength="25"
            />
            <label
              for="tool-timestamp-unit"
              class="toolbox-secondary-label"
            >
              单位
            </label>
            <UiSelect
              id="tool-timestamp-unit"
              v-model="stampUnit"
              :options="stampUnitOptions"
              label="时间戳单位"
            />
            <button
              type="button"
              class="toolbox-btn primary"
              @click="runDate('timestamp')"
            >
              时间戳转日期
            </button>
          </div>
          <div class="toolbox-field toolbox-inner-card">
            <label for="tool-datetime">
              日期时间
            </label>
            <input
              id="tool-datetime"
              v-model="dateInput"
              type="text"
              class="toolbox-input mono"
              placeholder="2026-12-04 14:30:50.61"
              maxlength="30"
              autocomplete="off"
            />
            <label
              for="tool-date-zone"
              class="toolbox-secondary-label"
            >
              日期所属时区
            </label>
            <UiSelect
              id="tool-date-zone"
              v-model="dateZone"
              :options="dateZoneOptions"
              label="日期所属时区"
            />
            <button
              type="button"
              class="toolbox-btn primary"
              @click="runDate('date')"
            >
              日期转时间戳
            </button>
          </div>
        </div>
        <div class="toolbox-controls">
          <button
            type="button"
            class="toolbox-btn"
            @click="useNow"
          >
            获取当前时间
          </button>
          <span class="toolbox-spacer"></span>
          <button
            type="button"
            class="toolbox-btn ghost"
            @click="sampleDate"
          >
            填入示例
          </button>
          <button
            type="button"
            class="toolbox-btn ghost"
            @click="clearDate"
          >
            清空
          </button>
        </div>
        <div class="toolbox-result-list">
          <div
            v-for="field in dateFields"
            :key="field.label"
            class="toolbox-result-row"
          >
            <div><span>{{ field.label }}</span><code>{{ field.value }}</code></div><button
              type="button"
              class="toolbox-btn small"
              :aria-label="`复制${field.label}`"
              @click="copyText(field.value)"
            >
              复制
            </button>
          </div>
          <p
            v-if="!dateResult"
            class="toolbox-empty"
          >
            选择转换方式后，这里会同时显示秒、毫秒、UTC 与本地时间。
          </p>
        </div>
        <p class="toolbox-hint">
          日期显示为 YYYY-MM-DD HH:mm:ss.SS（两位小数，截去第三位）；输入最多支持三位小数，时间戳与 ISO 8601 保留完整毫秒精度。
        </p>
      </template>

      <template v-else-if="active === 'color'">
        <div class="toolbox-color-grid">
          <div class="toolbox-field">
            <label for="tool-color-input">
              输入颜色
            </label>
            <input
              id="tool-color-input"
              v-model="colorInput"
              type="text"
              class="toolbox-input mono"
              placeholder="#4F46E5"
              maxlength="100"
              @keydown.enter="runColor"
            />
            <p class="toolbox-hint">
              支持 #RGB、#RRGGBB、rgb(r, g, b) 与 hsl(h, s%, l%)（不含透明通道）。
            </p>
            <label
              class="toolbox-picker"
              for="tool-color-picker"
            >
              <input
                id="tool-color-picker"
                type="color"
                :value="colorResult?.hex || '#4F46E5'"
                @input="pickColor"
              /><span>从取色器选择颜色</span>
            </label>
            <div class="toolbox-controls">
              <button
                type="button"
                class="toolbox-btn primary"
                @click="runColor"
              >
                转换颜色
              </button><button
                type="button"
                class="toolbox-btn ghost"
                @click="sampleColor"
              >
                填入示例
              </button><button
                type="button"
                class="toolbox-btn ghost"
                @click="clearColor"
              >
                清空
              </button>
            </div>
          </div>
          <div
            class="toolbox-field"
            aria-label="颜色转换结果"
          >
            <div
              class="toolbox-swatch"
              :class="{ empty: !colorResult }"
              :style="colorResult ? { backgroundColor: colorResult.hex } : {}"
              role="img"
              :aria-label="colorResult ? `颜色样本 ${colorResult.hex}` : '暂无颜色样本'"
            >
              <span v-if="!colorResult">
                颜色预览
              </span>
            </div>
            <div class="toolbox-result-list">
              <div
                v-for="field in colorFields"
                :key="field.label"
                class="toolbox-result-row"
              >
                <div><span>{{ field.label }}</span><code>{{ field.value }}</code></div><button
                  type="button"
                  class="toolbox-btn small"
                  :aria-label="`复制${field.label}`"
                  @click="copyText(field.value)"
                >
                  复制
                </button>
              </div>
              <p
                v-if="!colorResult"
                class="toolbox-empty"
              >
                转换后显示 HEX、RGB 和 HSL 数值。
              </p>
            </div>
          </div>
        </div>
      </template>

      <template v-else-if="active === 'encoding'">
        <div
          class="toolbox-subtabs"
          role="group"
          aria-label="编码与 URL 子工具"
        >
          <button
            type="button"
            :aria-pressed="encodingSubtool === 'encode'"
            @click="chooseEncodingSubtool('encode')"
          >
            编码转换
          </button>
          <button
            type="button"
            :aria-pressed="encodingSubtool === 'url'"
            @click="chooseEncodingSubtool('url')"
          >
            URL 参数解析
          </button>
        </div>
        <template v-if="encodingSubtool === 'encode'">
          <fieldset class="toolbox-choice-row">
            <legend>编码类型</legend><label><input
              v-model="encodingMode"
              type="radio"
              value="url"
              name="tool-encoding"
            /> URL 百分号编码</label><label><input
              v-model="encodingMode"
              type="radio"
              value="base64"
              name="tool-encoding"
            /> Base64（UTF-8）</label>
          </fieldset>
          <div class="toolbox-edit-grid">
            <div class="toolbox-field">
              <div class="toolbox-field-header">
                <label for="tool-encoding-input">
                  输入内容
                </label><span>{{ encodingInput.length.toLocaleString() }} 字符</span>
              </div><textarea
                id="tool-encoding-input"
                v-model="encodingInput"
                :maxlength="MAX_ENCODED_TEXT_LENGTH"
                class="toolbox-editor"
                placeholder="输入文本或待解码内容"
                spellcheck="false"
              ></textarea>
            </div>
            <div class="toolbox-field">
              <div class="toolbox-field-header">
                <label for="tool-encoding-result">
                  转换结果
                </label><button
                  type="button"
                  class="toolbox-btn small"
                  :disabled="!encodingOutput"
                  @click="copyText(encodingOutput)"
                >
                  复制
                </button>
              </div><textarea
                id="tool-encoding-result"
                :value="encodingOutput"
                readonly
                class="toolbox-editor toolbox-output"
                placeholder="转换结果将显示在这里"
                spellcheck="false"
              ></textarea>
            </div>
          </div>
          <div class="toolbox-controls">
            <button
              type="button"
              class="toolbox-btn primary"
              @click="runEncoding('encode')"
            >
              编码
            </button><button
              type="button"
              class="toolbox-btn"
              @click="runEncoding('decode')"
            >
              解码
            </button><button
              type="button"
              class="toolbox-btn"
              :disabled="!encodingOutput"
              @click="reuseEncodingOutput"
            >
              将结果作为输入
            </button><span class="toolbox-spacer"></span><button
              type="button"
              class="toolbox-btn ghost"
              @click="sampleEncoding"
            >
              填入示例
            </button><button
              type="button"
              class="toolbox-btn ghost"
              @click="clearEncoding"
            >
              清空
            </button>
          </div>
          <p class="toolbox-hint">
            {{ encodingMode === 'url' ? '按 URL 组件编码规则转换文本；解码时“+”保留为加号，需要解码的空格应为 %20。' : '使用标准 Base64 与 UTF-8，支持中文和其他 Unicode 字符。编码不是加密。' }} 原文最多 100,000 字符，解码输入最多 900,000 字符。
          </p>
        </template>
      </template>

      <template v-else-if="active === 'regex'">
        <div class="toolbox-field">
          <label for="tool-regex-pattern">
            正则表达式（不包含首尾 /）
          </label><input
            id="tool-regex-pattern"
            v-model="regexPattern"
            :maxlength="MAX_REGEX_PATTERN"
            type="text"
            class="toolbox-input mono"
            placeholder="(\\w+)-(\\d+)"
            spellcheck="false"
          />
        </div>
        <fieldset class="toolbox-choice-row regex-flags">
          <legend>标志位</legend><label
            v-for="flag in availableFlags"
            :key="flag.value"
            :title="flag.label"
          >
            <input
              v-model="regexFlags"
              type="checkbox"
              :value="flag.value"
            /><code>{{ flag.value }}</code><span>{{ flag.label }}</span>
          </label>
        </fieldset>
        <div class="toolbox-edit-grid">
          <div class="toolbox-field">
            <div class="toolbox-field-header">
              <label for="tool-regex-text">
                待匹配文本
              </label><span>{{ regexText.length.toLocaleString() }} / {{ MAX_REGEX_TEXT.toLocaleString() }}</span>
            </div><textarea
              id="tool-regex-text"
              v-model="regexText"
              :maxlength="MAX_REGEX_TEXT"
              class="toolbox-editor"
              placeholder="输入需要测试的文本"
              spellcheck="false"
            ></textarea>
          </div>
          <div class="toolbox-field">
            <div class="toolbox-field-header">
              <span class="toolbox-field-label">
                匹配结果
              </span><button
                type="button"
                class="toolbox-btn small"
                :disabled="!regexMatches?.length"
                @click="copyText(JSON.stringify(regexMatches, null, 2))"
              >
                复制 JSON
              </button>
            </div>
            <div
              class="toolbox-matches"
              :aria-busy="regexPending"
            >
              <p
                v-if="regexPending"
                class="toolbox-empty"
              >
                正在独立匹配任务中执行…
              </p>
              <p
                v-else-if="regexMatches === null"
                class="toolbox-empty"
              >
                执行匹配以查看位置、匹配内容及捕获组。
              </p>
              <p
                v-else-if="regexMatches.length === 0"
                class="toolbox-empty"
              >
                未找到匹配项。
              </p>
              <ol v-else>
                <li
                  v-for="(match, index) in regexMatches"
                  :key="index"
                >
                  <div class="toolbox-match-meta">
                    #{{ index + 1 }} · 索引 {{ match.index }} · 长度 {{ match.length }}
                  </div><code>{{ match.text || '（空匹配）' }}</code><div
                    v-if="match.groups.length > 0"
                    class="toolbox-match-groups"
                  >
                    捕获组：{{ match.groups.map(group => group === null ? '未匹配' : JSON.stringify(group)).join(' · ') }}<span v-if="match.captureCount > match.groups.length">
                      （仅显示前 {{ match.groups.length }} 组）
                    </span>
                  </div>
                </li>
              </ol>
            </div>
          </div>
        </div>
        <div
          v-if="regexMatches !== null"
          class="toolbox-highlight"
          aria-label="原文匹配高亮"
        >
          <div class="toolbox-field-label">
            原文匹配高亮
          </div><pre><template
v-for="(part, index) in regexParts"
                               :key="index"
><mark v-if="part.matched && !part.empty">{{ part.text }}</mark><span
v-else-if="part.empty"
                                                                                                                 class="toolbox-zero-match"
aria-label="空匹配"
          >▏</span><span v-else>{{ part.text }}</span></template></pre>
        </div>
        <div class="toolbox-controls">
          <button
            type="button"
            class="toolbox-btn primary"
            :disabled="regexPending"
            @click="runRegex"
          >
            执行匹配
          </button><button
            v-if="regexPending"
            type="button"
            class="toolbox-btn"
            @click="cancelRegex"
          >
            取消
          </button><label class="toolbox-realtime">
            <input
              v-model="regexRealtime"
              type="checkbox"
            />实时匹配
          </label><span class="toolbox-spacer"></span><button
            type="button"
            class="toolbox-btn ghost"
            @click="sampleRegex"
          >
            填入示例
          </button><button
            type="button"
            class="toolbox-btn ghost"
            @click="clearRegex"
          >
            清空
          </button>
        </div>
        <p class="toolbox-hint">
          表达式最长 500 字符、文本最长 20,000 字符；独立 Worker 最长执行 2 秒，最多显示 200 项。索引与长度按 JavaScript UTF-16 代码单元计数，每项最多展示 20 个捕获组，较长匹配内容会截断。
        </p>
      </template>

      <MarkdownWorkspace
        v-if="visitedTools.has('markdown')"
        v-show="active === 'markdown'"
        :active="active === 'markdown'"
        :fullscreen="fullscreen && active === 'markdown'"
        @copy="copyText"
      />
      <DiffWorkspace
        v-if="visitedTools.has('diff')"
        v-show="active === 'diff'"
        :active="active === 'diff'"
        :fullscreen="fullscreen && active === 'diff'"
      />
      <UrlQueryWorkspace
        v-if="urlVisited"
        v-show="active === 'encoding' && encodingSubtool === 'url'"
        @copy="copyText"
      />
      <CommonTools
        v-if="visitedTools.has('common')"
        v-show="active === 'common'"
        :fullscreen="fullscreen && active === 'common'"
        :subtool="commonSubtool"
        @copy="copyText"
        @change="chooseCommonSubtool"
      />
      <HttpApiWorkspace
        v-if="visitedTools.has('api')"
        v-show="active === 'api'"
        @copy="copyText"
      />
      <ObjectCountWorkspace
        v-if="visitedTools.has('object-count')"
        v-show="active === 'object-count'"
      />

      <div
        v-if="notice"
        class="toolbox-notice"
        :class="notice.kind"
        :role="notice.kind === 'error' ? 'alert' : 'status'"
      >
        {{ notice.text }}
      </div>
      <div
        v-if="clipboardNotice"
        class="toolbox-notice"
        :class="clipboardNotice.kind"
        :role="clipboardNotice.kind === 'error' ? 'alert' : 'status'"
      >
        {{ clipboardNotice.text }}
      </div>
    </section>
    <footer
      v-if="!standalone"
      class="toolbox-footer"
      :inert="pageFullscreen"
    >
      除主动发起的网络查询和接口调用外，工具均在浏览器内完成运算，不上传输入内容。Markdown 文件和图片计数历史保存在当前浏览器中，清理浏览器数据会删除这些记录。其他工具的输入和转换结果刷新后清除。
    </footer>
  </main>
</template>

<style scoped>
.developer-toolbox {
  --tool-surface: var(--ms-surface, var(--vp-c-bg));
  --tool-muted: var(--ms-surface-muted, var(--vp-c-bg-soft));
  --tool-border: var(--ms-border, var(--vp-c-divider));
  max-width: 1200px; width: 100%; margin: 0 auto; padding: 56px 32px 72px; color: var(--vp-c-text-1);
}
/* 隐藏工具页外层的导航和页脚，保留原工作区实例及其编辑状态。 */
:global(html.ms-toolbox-standalone .ms-developer-tools-page > :not(.VPContent)) { display: none; }
:global(html.ms-toolbox-standalone .ms-developer-tools-page > .VPContent) { margin: 0; padding: 0; }
:global(html.ms-toolbox-standalone .ms-developer-tools-page .developer-toolbox:not(.is-standalone)) { visibility: hidden; }
.developer-toolbox.is-standalone { padding: clamp(8px, 2vw, 24px); }
.is-standalone .toolbox-panel.is-page-fullscreen { inset: 0; }
.toolbox-intro { margin-bottom: 30px; }
.toolbox-eyebrow { display: flex; align-items: center; gap: 8px; color: var(--vp-c-brand-1); font-size: 12px; font-weight: 700; letter-spacing: .12em; }
.toolbox-dot { width: 8px; height: 8px; border-radius: 50%; background: var(--vp-c-brand-1); }
.toolbox-intro h1 { margin: 12px 0 8px; color: var(--vp-c-text-1); font-size: clamp(29px, 4vw, 42px); font-weight: 700; letter-spacing: -.035em; line-height: 1.25; }
.toolbox-intro p, .toolbox-panel-header p { color: var(--vp-c-text-2); line-height: 1.7; font-size: 14px; }
.toolbox-nav { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px; margin-bottom: 28px; }
.toolbox-nav-card {
  text-align: left; display: flex; gap: 12px; align-items: center; width: 100%; min-width: 0; padding: 16px; border: 1px solid var(--tool-border); border-radius: var(--ms-radius-md, 12px); background: var(--tool-surface); cursor: pointer; transition: border-color 150ms, background-color 150ms;
}
.toolbox-nav-card:hover { border-color: var(--vp-c-brand-1); }
.toolbox-nav-card[aria-pressed="true"] { border-color: var(--vp-c-brand-1); background: var(--vp-c-brand-soft); }
.toolbox-nav-icon { display: grid; place-items: center; flex: 0 0 44px; height: 44px; color: var(--vp-c-brand-1); background: var(--vp-c-brand-soft); border-radius: 8px; }
.toolbox-nav-copy { display: flex; flex-direction: column; gap: 4px; min-width: 0; }
.toolbox-nav-copy strong { font-weight: 650; font-size: 15px; }
.toolbox-nav-copy span { font-size: 12px; line-height: 1.5; color: var(--vp-c-text-2); }
.toolbox-panel { background: var(--tool-surface); border: 1px solid var(--tool-border); border-radius: var(--ms-radius-lg, 16px); padding: 26px; min-width: 0; }
.toolbox-panel-header { display: flex; align-items: center; justify-content: space-between; gap: 12px; padding-bottom: 20px; margin-bottom: 22px; border-bottom: 1px solid var(--tool-border); }
.toolbox-panel-header h2 { color: var(--vp-c-text-1); font-size: 22px; font-weight: 650; line-height: 1.35; margin: 0 0 5px; }
.toolbox-panel-actions { display: flex; align-items: center; gap: 8px; flex-shrink: 0; flex-wrap: wrap; }
.toolbox-panel-header > div:first-child { min-width: 0; }
.toolbox-fullscreen-btn { display: inline-flex; align-items: center; justify-content: center; gap: 6px; }
.toolbox-fullscreen-btn:is([aria-pressed="true"], [aria-expanded="true"]) { border-color: var(--vp-c-brand-1); color: var(--vp-c-brand-1); background: var(--vp-c-brand-soft); }
/* 两个全屏选项共用一个操作入口，窄屏下也不会挤压工具标题。 */
.toolbox-fullscreen-menu { position: relative; flex: none; }
.toolbox-fullscreen-options {
  position: absolute; top: calc(100% + 8px); right: 0; z-index: 5;
  min-width: 188px; max-width: calc(100vw - 48px); padding: 6px;
  border: 1px solid var(--tool-border); border-radius: var(--ms-radius-md);
  background: var(--tool-surface); box-shadow: var(--ms-shadow-popover);
}
.toolbox-fullscreen-options button {
  display: flex; flex-direction: column; align-items: flex-start; justify-content: center;
  width: 100%; min-height: var(--ms-form-height); padding: 8px var(--ms-form-padding);
  border-radius: var(--ms-form-radius); text-align: left; cursor: pointer;
}
.toolbox-fullscreen-options button strong { font-size: 13px; font-weight: 600; line-height: var(--ms-form-line-height); }
.toolbox-fullscreen-options button span { font-size: 12px; line-height: 18px; color: var(--vp-c-text-2); }
.toolbox-fullscreen-options button:hover { background: var(--vp-c-brand-soft); color: var(--vp-c-brand-1); }
.toolbox-fullscreen-options button:focus-visible { outline: 2px solid var(--vp-c-brand-1); outline-offset: -2px; }
.toolbox-local { white-space: nowrap; display: inline-flex; align-items: center; justify-content: center; gap: 6px; min-height: var(--ms-form-compact-height); box-sizing: border-box; color: var(--vp-c-text-2); background: var(--tool-muted); border: 1px solid transparent; border-radius: 99px; padding: 5px 12px; font-size: 12px; line-height: var(--ms-form-line-height); }
.toolbox-panel:is(.is-fullscreen, :fullscreen) {
  display: flex;
  flex-direction: column;
  width: 100%;
  height: 100vh;
  height: 100dvh;
  margin: 0;
  padding: clamp(16px, 2.2vw, 32px);
  border: 0;
  border-radius: 0;
  background: var(--tool-surface);
  overflow: auto;
  overscroll-behavior: contain;
}
.toolbox-panel.is-viewport-fullscreen { position: fixed; z-index: 1000; inset: 0; }
/* 页面全屏只占据顶部网站导航以下的区域；导航及其菜单仍可操作。 */
.toolbox-panel.is-page-fullscreen {
  position: fixed;
  z-index: calc(var(--vp-z-index-nav, 30) - 1);
  inset: calc(var(--vp-nav-height, 64px) + var(--vp-layout-top-height, 0px)) 0 0;
  height: auto;
}
:global(html.ms-toolbox-page-fullscreen .VPNav) { position: fixed; }
.toolbox-panel:fullscreen::backdrop { background: var(--tool-surface); }
.toolbox-panel.is-fullscreen .toolbox-panel-header {
  position: sticky;
  top: 0;
  z-index: 2;
  flex: none;
  background: var(--tool-surface);
  padding-top: 4px;
  padding-bottom: 12px;
  margin-bottom: 16px;
}
.toolbox-panel.is-json.is-fullscreen > .toolbox-edit-grid { flex: 1 1 auto; min-height: 280px; align-items: stretch; }
.toolbox-panel.is-json.is-fullscreen .toolbox-field { min-height: 0; }
.toolbox-panel.is-json.is-fullscreen .toolbox-editor { flex: 1 1 auto; height: auto; min-height: 240px; resize: none; }
.toolbox-subtabs { display: inline-flex; max-width: 100%; padding: 4px; gap: 4px; margin-bottom: 18px; border: 1px solid var(--tool-border); border-radius: 10px; background: var(--tool-muted); }
.toolbox-subtabs button { min-height: var(--ms-form-height); line-height: var(--ms-form-line-height); padding: 8px 16px; border: 1px solid transparent; border-radius: 6px; color: var(--vp-c-text-2); font-size: 14px; font-weight: 600; cursor: pointer; white-space: nowrap; transition: background-color 150ms, color 150ms, border-color 150ms; }
.toolbox-subtabs button:hover { color: var(--vp-c-brand-1); }
.toolbox-subtabs button[aria-pressed="true"] { color: var(--vp-c-brand-1); border-color: var(--tool-border); background: var(--tool-surface); }
.toolbox-subtabs button:focus-visible { outline: 2px solid var(--vp-c-brand-1); outline-offset: 2px; }
.toolbox-edit-grid, .toolbox-color-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 20px; align-items: start; min-width: 0; }
.toolbox-field { display: flex; flex-direction: column; gap: 8px; min-width: 0; }
.toolbox-field > label, .toolbox-field-label, .toolbox-field-header label, .toolbox-choice-row legend { font-size: 14px; font-weight: 600; }
/* 并列编辑器使用同一标题行高度，复制按钮不会把输出编辑器向下撑。 */
.toolbox-field-header { display: flex; justify-content: space-between; align-items: center; min-height: var(--ms-form-compact-height); gap: 8px; line-height: var(--ms-form-line-height); }
.toolbox-field-header > span:not(.toolbox-field-label) { flex-shrink: 0; font-variant-numeric: tabular-nums; font-size: 12px; color: var(--vp-c-text-2); }
.toolbox-editor, .toolbox-input, .toolbox-matches { width: 100%; border: 1px solid var(--tool-border); border-radius: var(--ms-form-radius); background-color: var(--tool-surface); color: var(--vp-c-text-1); box-sizing: border-box; min-width: 0; }
.toolbox-editor { display: block; min-height: 260px; height: 260px; padding: 14px; resize: vertical; overflow: auto; font-family: var(--vp-font-family-mono); font-size: 13px; line-height: 1.7; }
.toolbox-output, .toolbox-matches { background: var(--tool-muted); }
.toolbox-input { min-height: var(--ms-form-height); font-size: 14px; line-height: var(--ms-form-line-height); }
.toolbox-input { padding: 8px var(--ms-form-padding); }
.toolbox-input.mono { font-family: var(--vp-font-family-mono); }
.toolbox-input::placeholder, .toolbox-editor::placeholder { color: var(--vp-c-text-2); opacity: .8; }
.toolbox-controls { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; margin-top: 16px; }
.toolbox-btn { display: inline-flex; align-items: center; justify-content: center; gap: 6px; box-sizing: border-box; font-size: 13px; line-height: var(--ms-form-line-height); font-weight: 600; min-height: var(--ms-form-height); border: 1px solid var(--tool-border); border-radius: var(--ms-form-radius); padding: 8px var(--ms-form-padding); background: var(--tool-surface); color: var(--vp-c-text-1); white-space: nowrap; cursor: pointer; transition: background-color 150ms, color 150ms, border-color 150ms; }
.toolbox-btn:hover:not(:disabled) { background: var(--vp-c-brand-soft); border-color: var(--vp-c-brand-1); color: var(--vp-c-brand-1); }
.toolbox-btn.primary { color: var(--vp-button-brand-text, #fff); background: var(--vp-button-brand-bg, #4F46E5); border-color: transparent; }
.toolbox-btn.primary:hover:not(:disabled) { background: var(--vp-button-brand-hover-bg, #4338CA); color: var(--vp-button-brand-hover-text, #fff); border-color: transparent; }
.toolbox-btn.ghost { border-color: transparent; background: transparent; color: var(--vp-c-text-2); }
.toolbox-btn.small { padding: 5px var(--ms-form-padding); min-height: var(--ms-form-compact-height); font-size: 12px; }
.toolbox-btn:disabled { opacity: .5; cursor: not-allowed; }
.toolbox-btn:focus-visible, .toolbox-nav-card:focus-visible, .toolbox-input:focus-visible, .toolbox-editor:focus-visible, .toolbox-choice-row input:focus-visible, .toolbox-picker input:focus-visible { outline: 2px solid var(--vp-c-brand-1); outline-offset: 2px; }
.toolbox-spacer { flex: 1; }
.toolbox-hint { margin-top: 14px; font-size: 12px; line-height: 1.7; color: var(--vp-c-text-2); }
.toolbox-field > .toolbox-hint { margin: 0; }
.toolbox-notice { margin-top: 12px; padding: 10px 12px; border: 1px solid var(--tool-border); border-radius: 8px; font-size: 13px; line-height: 1.6; overflow-wrap: anywhere; }
.toolbox-notice.success { background: var(--vp-c-brand-soft); border-color: transparent; color: var(--vp-c-brand-1); }
.toolbox-notice.error { background: var(--vp-c-danger-soft); border-color: transparent; color: var(--vp-c-danger-1); }
.toolbox-inner-card { border: 1px solid var(--tool-border); background: var(--tool-muted); border-radius: 12px; padding: 16px; }
.toolbox-inner-card .toolbox-btn { margin-top: 7px; align-self: start; }
.toolbox-field > .toolbox-secondary-label { font-size: 12px; color: var(--vp-c-text-2); }
.toolbox-result-list { display: flex; flex-direction: column; border: 1px solid var(--tool-border); border-radius: 8px; margin-top: 16px; overflow: hidden; min-width: 0; }
.toolbox-color-grid .toolbox-result-list { margin-top: 0; }
.toolbox-result-row { display: flex; align-items: center; justify-content: space-between; gap: 10px; padding: 12px 14px; background: var(--tool-muted); }
.toolbox-result-row + .toolbox-result-row { border-top: 1px solid var(--tool-border); }
.toolbox-result-row > div { min-width: 0; display: flex; flex-direction: column; gap: 4px; }
.toolbox-result-row span { color: var(--vp-c-text-2); font-size: 12px; }
.toolbox-result-row code { font-family: var(--vp-font-family-mono); font-size: 14px; color: var(--vp-c-text-1); overflow-wrap: anywhere; }
.toolbox-empty { color: var(--vp-c-text-2); padding: 20px; line-height: 1.7; font-size: 13px; text-align: center; }
.toolbox-picker { display: flex; gap: 10px; align-items: center; min-height: 44px; cursor: pointer; color: var(--vp-c-text-2); }
.toolbox-picker > input { width: 52px; height: var(--ms-form-height); cursor: pointer; padding: 3px; border: 1px solid var(--tool-border); border-radius: 8px; }
.toolbox-swatch { display: grid; place-items: center; min-height: 110px; border: 1px solid var(--tool-border); border-radius: 10px; color: var(--vp-c-text-2); font-size: 13px; }
.toolbox-swatch.empty { background: var(--tool-muted); }
.toolbox-choice-row { display: flex; align-items: center; flex-wrap: wrap; gap: 8px 16px; margin: 0 0 16px; padding: 0; border: 0; min-width: 0; }
.toolbox-choice-row legend { padding: 0; margin-bottom: 7px; }
.toolbox-choice-row label { display: inline-flex; align-items: center; gap: 8px; min-height: var(--ms-form-height); cursor: pointer; font-size: 13px; color: var(--vp-c-text-2); }
.toolbox-choice-row input { width: 16px; height: 16px; appearance: auto; accent-color: var(--vp-c-brand-1); cursor: pointer; }
.toolbox-choice-row code { color: var(--vp-c-text-1); font-family: var(--vp-font-family-mono); font-weight: 600; }
.regex-flags { margin-top: 12px; }
.toolbox-matches { height: 260px; overflow: auto; }
.toolbox-matches ol { padding: 0; margin: 0; list-style: none; }
.toolbox-matches li { padding: 10px 12px; border-bottom: 1px solid var(--tool-border); }
.toolbox-matches li:last-child { border-bottom: 0; }
.toolbox-match-meta { font-size: 12px; color: var(--vp-c-text-2); }
.toolbox-matches code { color: var(--vp-c-text-1); font-family: var(--vp-font-family-mono); font-size: 13px; overflow-wrap: anywhere; white-space: pre-wrap; }
.toolbox-realtime { display: inline-flex; align-items: center; gap: 8px; min-height: var(--ms-form-height); cursor: pointer; color: var(--vp-c-text-2); font-size: 13px; }
.toolbox-realtime input { width: 16px; height: 16px; appearance: auto; accent-color: var(--vp-c-brand-1); }
.toolbox-realtime input:focus-visible { outline: 2px solid var(--vp-c-brand-1); outline-offset: 2px; }
.toolbox-highlight { margin-top: 16px; min-width: 0; }
.toolbox-highlight pre { margin-top: 8px; padding: 12px; max-height: 180px; overflow: auto; white-space: pre-wrap; overflow-wrap: anywhere; font-family: var(--vp-font-family-mono); font-size: 13px; line-height: 1.8; border: 1px solid var(--tool-border); border-radius: 8px; background: var(--tool-muted); color: var(--vp-c-text-1); }
.toolbox-highlight mark { color: var(--vp-c-brand-1); background: var(--vp-c-brand-soft); border-bottom: 2px solid var(--vp-c-brand-1); border-radius: 2px; }
.toolbox-zero-match { color: var(--vp-c-brand-1); font-weight: 700; }
.toolbox-match-groups { margin-top: 4px; color: var(--vp-c-text-2); font-size: 12px; white-space: pre-wrap; overflow-wrap: anywhere; }
.toolbox-footer { margin-top: 18px; color: var(--vp-c-text-2); font-size: 12px; line-height: 1.6; text-align: center; }

@media (min-width: 1040px) {
  .toolbox-nav {
    grid-template-columns: repeat(5, minmax(0, 1fr));
  }

  .toolbox-nav-card {
    padding: 12px;
    gap: 8px;
  }

  .toolbox-nav-icon {
    flex-basis: 34px;
    height: 34px;
  }

  .toolbox-nav-copy span {
    text-wrap: balance;
  }
}
@media (max-width: 900px) { .toolbox-nav { grid-template-columns: repeat(2, minmax(0,1fr)); } .developer-toolbox { padding: 40px 24px 56px; } }
@media (max-width: 640px) {
  .developer-toolbox { padding: 28px 16px 40px; }
  .toolbox-intro { margin-bottom: 22px; }
  .toolbox-nav { gap: 8px; margin-bottom: 18px; }
  .toolbox-nav-card { padding: 12px; gap: 8px; }
  .toolbox-nav-icon { flex-basis: 32px; height: 32px; }
  .toolbox-nav-icon svg { width: 18px; height: 18px; }
  .toolbox-nav-copy strong { font-size: 13px; }
  .toolbox-nav-copy span { font-size: 12px; }
  .toolbox-panel { padding: 16px; }
  .toolbox-panel-header { margin-bottom: 16px; padding-bottom: 16px; }
  .toolbox-panel-header { flex-wrap: wrap; }
  .toolbox-subtabs { display: flex; }
  .toolbox-subtabs button { flex: 1; padding-inline: 8px; }
  .toolbox-panel.can-fullscreen .toolbox-panel-actions { margin-left: auto; position: relative; }
  /* 窄屏以整组头部操作为锚点，避免菜单从前方按钮向左展开时超出视口。 */
  .toolbox-fullscreen-menu { position: static; }
  .toolbox-panel.is-json.is-fullscreen > .toolbox-edit-grid { flex: none; }
  .toolbox-panel.is-json.is-fullscreen .toolbox-editor { flex: none; min-height: 260px; height: clamp(260px, 48dvh, 500px); }
  .toolbox-panel-header h2 { font-size: 20px; }
  .toolbox-local { font-size: 12px; min-height: var(--ms-form-height); }
  /* 计数页将本地处理标识与标题并排，说明文字独占下一行。 */
  .toolbox-panel-header.is-object-count { display: grid; grid-template-columns: minmax(0, 1fr) auto; gap: 4px 8px; }
  .toolbox-panel-header.is-object-count > div:first-child { display: contents; }
  .toolbox-panel-header.is-object-count h2 { margin: 0; }
  .toolbox-panel-header.is-object-count p { grid-column: 1 / -1; }
  .toolbox-panel-header.is-object-count .toolbox-panel-actions { grid-area: 1 / 2; }
  .toolbox-panel-header.is-object-count .toolbox-local { padding: 4px 8px; min-height: 30px; }
  .toolbox-field-header { min-height: var(--ms-form-height); }
  .toolbox-input, .toolbox-editor { font-size: 16px; }
  .toolbox-edit-grid, .toolbox-color-grid { grid-template-columns: minmax(0, 1fr); gap: 14px; }
  .toolbox-editor, .toolbox-matches { min-height: 190px; height: 190px; }
  .toolbox-btn.small { min-height: var(--ms-form-height); }
  .toolbox-controls { gap: 8px; }
  .toolbox-spacer { display: none; }
}
@media (max-width: 370px) { .toolbox-nav { grid-template-columns: minmax(0, 1fr); } }
@media (prefers-reduced-motion: reduce) { .toolbox-nav-card, .toolbox-btn, .toolbox-subtabs button { transition: none; } }
</style>

<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue';
import SafeMarkdown from './toolbox/SafeMarkdown.vue';
import {
  MAX_TEXT_LENGTH, MAX_ENCODED_TEXT_LENGTH, MAX_MARKDOWN_LENGTH,
  transformJson, dateFromTimestamp, dateFromText, describeDate,
  convertColor, transformEncoding
} from './toolbox/utilities.mjs';
import { MAX_REGEX_PATTERN, MAX_REGEX_TEXT, MAX_REGEX_RESULTS, highlightRegex } from './toolbox/regex.mjs';

type ToolId = 'json' | 'date' | 'color' | 'encoding' | 'regex' | 'markdown';
type Notice = { kind: 'success' | 'error'; text: string };
type RegexMatch = { text: string; index: number; length: number; groups: (string | null)[]; captureCount: number };
const tools: { id: ToolId; name: string; description: string; icon: string }[] = [
  { id: 'json', name: 'JSON 格式化', description: '美化、压缩与语法校验', icon: 'M9 3H7a2 2 0 0 0-2 2v4a3 3 0 0 1-3 3 3 3 0 0 1 3 3v4a2 2 0 0 0 2 2h2m6-18h2a2 2 0 0 1 2 2v4a3 3 0 0 0 3 3 3 3 0 0 0-3 3v4a2 2 0 0 1-2 2h-2' },
  { id: 'date', name: '时间戳转换', description: '秒、毫秒与本地 / UTC 时间', icon: 'M12 8v5l3 2M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0Z' },
  { id: 'color', name: '颜色转换', description: 'HEX、RGB、HSL 转换与取色', icon: 'M21 12a9 9 0 1 0-9 9h2a2 2 0 0 0 0-4h-1a2 2 0 0 1 0-4h6a2 2 0 0 0 2-1ZM7.5 11h.01M11 6.5h.01m5 2h.01M7 15h.01' },
  { id: 'encoding', name: '编码转换', description: 'URL 与 UTF-8 Base64 编解码', icon: 'm8 6-5 6 5 6m8-12 5 6-5 6m-2-14-4 16' },
  { id: 'regex', name: '正则测试', description: '匹配位置、捕获组及标志位', icon: 'M3 3v18h18M7 11h.01M15 4v12m-5-9 10 6m0-6-10 6' },
  { id: 'markdown', name: 'Markdown 预览', description: '实时编辑与安全渲染', icon: 'M3 6h18v12H3V6Zm3 9V9l3 3 3-3v6m4-5v5m-2-2 2 2 2-2' }
];
const active = ref<ToolId>('json');
const currentTool = computed(() => tools.find(tool => tool.id === active.value)!);
const notice = ref<Notice | null>(null);
const clipboardNotice = ref<Notice | null>(null);
function show(kind: Notice['kind'], text: string) { notice.value = { kind, text }; }
function fail(error: unknown) { show('error', error instanceof Error ? error.message : '操作失败，请检查输入。'); }
function resetFeedback() { notice.value = null; clipboardNotice.value = null; }
watch(active, resetFeedback);

async function copyText(value: string) {
  try {
    if (!navigator.clipboard?.writeText) throw new Error('剪贴板不可用');
    await navigator.clipboard.writeText(value);
    clipboardNotice.value = { kind: 'success', text: '已复制到剪贴板。' };
  } catch {
    clipboardNotice.value = { kind: 'error', text: '无法访问剪贴板，请选中结果后手动复制。' };
  }
}

// JSON
const jsonInput = ref('');
const jsonOutput = ref('');
function runJson(action: 'format' | 'compress' | 'validate') {
  resetFeedback();
  try {
    jsonOutput.value = transformJson(jsonInput.value, action);
    show('success', action === 'validate' ? 'JSON 语法正确。' : action === 'format' ? '格式化完成。' : '压缩完成。');
  } catch (error) { jsonOutput.value = ''; fail(error); }
}
function clearJson() { jsonInput.value = ''; jsonOutput.value = ''; resetFeedback(); }
function sampleJson() { clearJson(); jsonInput.value = '{"name":"Micro Scaff","tags":["Vue","VitePress"],"published":true}'; }

// Timestamp
const stampInput = ref('');
const stampUnit = ref<'seconds' | 'milliseconds'>('milliseconds');
const dateInput = ref('');
const dateZone = ref<'local' | 'utc'>('local');
const dateResult = ref<ReturnType<typeof describeDate> | null>(null);
const dateFields = computed(() => dateResult.value ? [
  { label: '毫秒时间戳', value: dateResult.value.milliseconds },
  { label: '秒时间戳', value: dateResult.value.seconds },
  { label: 'UTC（ISO 8601）', value: dateResult.value.iso },
  { label: `本地时间（${dateResult.value.localZone}）`, value: dateResult.value.local }
] : []);
function runDate(direction: 'timestamp' | 'date') {
  resetFeedback();
  try {
    const date = direction === 'timestamp' ? dateFromTimestamp(stampInput.value, stampUnit.value) : dateFromText(dateInput.value, dateZone.value);
    dateResult.value = describeDate(date);
    show('success', '时间转换完成。');
  } catch (error) { dateResult.value = null; fail(error); }
}
function useNow() { stampInput.value = String(Date.now()); stampUnit.value = 'milliseconds'; runDate('timestamp'); }
function clearDate() { stampInput.value = ''; dateInput.value = ''; dateResult.value = null; resetFeedback(); }
function sampleDate() { clearDate(); stampInput.value = '1767225600000'; stampUnit.value = 'milliseconds'; dateInput.value = '2026-01-01 00:00:00'; dateZone.value = 'utc'; }

// Color
const colorInput = ref('');
const colorResult = ref<ReturnType<typeof convertColor> | null>(null);
const colorFields = computed(() => colorResult.value ? [
  { label: 'HEX', value: colorResult.value.hex },
  { label: 'RGB', value: colorResult.value.rgb },
  { label: 'HSL', value: colorResult.value.hsl }
] : []);
function runColor() {
  resetFeedback();
  try { colorResult.value = convertColor(colorInput.value); show('success', '颜色已转换。'); }
  catch (error) { colorResult.value = null; fail(error); }
}
function pickColor(event: Event) { colorInput.value = (event.target as HTMLInputElement).value; runColor(); }
function clearColor() { colorInput.value = ''; colorResult.value = null; resetFeedback(); }
function sampleColor() { clearColor(); colorInput.value = '#4F46E5'; runColor(); }

// Encodings
const encodingMode = ref<'url' | 'base64'>('url');
const encodingInput = ref('');
const encodingOutput = ref('');
function runEncoding(direction: 'encode' | 'decode') {
  resetFeedback();
  try { encodingOutput.value = transformEncoding(encodingInput.value, encodingMode.value, direction); show('success', direction === 'encode' ? '编码完成。' : '解码完成。'); }
  catch (error) { encodingOutput.value = ''; fail(error); }
}
function clearEncoding() { encodingInput.value = ''; encodingOutput.value = ''; resetFeedback(); }
function sampleEncoding() { clearEncoding(); encodingInput.value = 'Micro Scaff · 学习笔记'; }
function reuseEncodingOutput() { encodingInput.value = encodingOutput.value; encodingOutput.value = ''; resetFeedback(); }
watch(encodingMode, () => { encodingOutput.value = ''; resetFeedback(); });

// Regex: run user-entered patterns in a worker; no arbitrary pattern is run on main thread.
const regexPattern = ref('');
const regexFlags = ref<string[]>(['g']);
const availableFlags = [
  { value: 'g', label: '全局匹配' }, { value: 'i', label: '忽略大小写' }, { value: 'm', label: '多行' },
  { value: 's', label: '点号匹配换行' }, { value: 'u', label: 'Unicode' }, { value: 'v', label: 'Unicode 集合' },
  { value: 'y', label: '粘连匹配' }
];
const regexText = ref('');
const regexMatches = ref<RegexMatch[] | null>(null);
const regexTruncated = ref(false);
const regexPending = ref(false);
const regexRealtime = ref(true);
const regexResultText = ref('');
const regexParts = computed(() => regexMatches.value === null ? [] : highlightRegex(regexResultText.value, regexMatches.value));
const regexSummary = computed(() => regexMatches.value === null ? '' : regexTruncated.value ? `匹配超过 ${MAX_REGEX_RESULTS} 项，仅显示前 ${MAX_REGEX_RESULTS} 项。` : `共匹配 ${regexMatches.value.length} 项。`);
let regexWorker: Worker | null = null;
let regexTimer: ReturnType<typeof setTimeout> | undefined;
let regexDebounce: ReturnType<typeof setTimeout> | undefined;
function stopRegex() {
  if (regexDebounce !== undefined) clearTimeout(regexDebounce);
  regexDebounce = undefined;
  if (regexTimer !== undefined) clearTimeout(regexTimer);
  regexTimer = undefined;
  regexWorker?.terminate(); regexWorker = null; regexPending.value = false;
}
function cancelRegex() { if (regexPending.value) { stopRegex(); show('error', '已取消匹配。'); } }
function runRegex() {
  stopRegex(); resetFeedback(); regexMatches.value = null; regexTruncated.value = false;
  try {
    if (regexFlags.value.includes('u') && regexFlags.value.includes('v')) throw new Error('u 与 v 标志位不能同时使用。');
    if (regexPattern.value.length > MAX_REGEX_PATTERN || regexText.value.length > MAX_REGEX_TEXT) throw new Error('表达式或文本超出长度限制。');
    const worker = new Worker(new URL('./toolbox/regex-worker.js', import.meta.url), { type: 'module' });
    regexWorker = worker;
    const sourceText = regexText.value;
    regexPending.value = true;
    worker.onmessage = event => {
      if (regexWorker !== worker) return;
      const data = event.data;
      stopRegex();
      if (!data.ok) { show('error', `匹配失败：${data.error}`); return; }
      regexMatches.value = data.matches; regexTruncated.value = data.truncated; regexResultText.value = sourceText;
      show('success', regexSummary.value);
    };
    worker.onerror = () => { if (regexWorker === worker) { stopRegex(); show('error', '匹配任务无法启动，请重试。'); } };
    // Covers both worker initialization and evaluation; never leave a busy pattern running.
    regexTimer = setTimeout(() => { if (regexWorker === worker) { stopRegex(); show('error', '匹配耗时过长，已停止。请简化表达式或缩短文本。'); } }, 2000);
    worker.postMessage({ pattern: regexPattern.value, flags: regexFlags.value.join(''), text: sourceText });
  } catch (error) { stopRegex(); fail(error); }
}
function clearRegex() { stopRegex(); regexPattern.value = ''; regexText.value = ''; regexMatches.value = null; regexTruncated.value = false; resetFeedback(); }
function sampleRegex() { clearRegex(); regexPattern.value = '(\\w+)-(\\d+)'; regexFlags.value = ['g']; regexText.value = 'Vue-3 React-19 Vite-8'; }
watch([regexPattern, regexFlags, regexText, active, regexRealtime], () => {
  stopRegex();
  if (active.value !== 'regex') return;
  resetFeedback(); regexMatches.value = null; regexTruncated.value = false;
  if (regexRealtime.value && regexPattern.value.length) regexDebounce = setTimeout(runRegex, 300);
}, { deep: true });
onBeforeUnmount(stopRegex);

// Markdown preview is rendered as inert structured text, without v-html or resource fetches.
const markdownInput = ref('');
function clearMarkdown() { markdownInput.value = ''; resetFeedback(); }
function sampleMarkdown() {
  resetFeedback();
  markdownInput.value = '# 开发笔记\n\n用 **Markdown** 整理技术知识。\n\n## 今日计划\n\n- [x] 阅读文档\n- [ ] 整理代码示例\n\n> 保持好奇，记录实践。\n\n```js\nconst greeting = "Hello, Micro Scaff!";\n```\n\n| 技术 | 用途 |\n| --- | --- |\n| Vue | UI 组件 |\n| Vite | 前端构建 |';
}
function chooseTool(id: ToolId) { active.value = id; }
</script>

<template>
  <main class="developer-toolbox" aria-labelledby="developer-toolbox-title">
    <header class="toolbox-intro">
      <div class="toolbox-eyebrow"><span class="toolbox-dot"></span> DEVELOPER UTILITIES</div>
      <h1 id="developer-toolbox-title">开发者工具箱</h1>
      <p>常用文本、数据和前端开发工具集中于此。输入内容仅在当前浏览器中处理，无需登录。</p>
    </header>

    <nav class="toolbox-nav" aria-label="选择开发工具">
      <button v-for="tool in tools" :key="tool.id" type="button" class="toolbox-nav-card" :aria-pressed="active === tool.id" @click="chooseTool(tool.id)">
        <span class="toolbox-nav-icon">
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path :d="tool.icon"/></svg>
        </span>
        <span class="toolbox-nav-copy"><strong>{{ tool.name }}</strong><span>{{ tool.description }}</span></span>
      </button>
    </nav>

    <section class="toolbox-panel" :aria-label="currentTool.name">
      <header class="toolbox-panel-header">
        <div><h2>{{ currentTool.name }}</h2><p>{{ currentTool.description }}</p></div>
        <span class="toolbox-local"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/></svg>本地处理</span>
      </header>

      <template v-if="active === 'json'">
        <div class="toolbox-edit-grid">
          <div class="toolbox-field">
            <div class="toolbox-field-header"><label for="tool-json-input">输入 JSON</label><span>{{ jsonInput.length.toLocaleString() }} 字符</span></div>
            <textarea id="tool-json-input" v-model="jsonInput" class="toolbox-editor" :maxlength="MAX_TEXT_LENGTH" placeholder='例如 {"name": "Micro Scaff"}' spellcheck="false"></textarea>
          </div>
          <div class="toolbox-field">
            <div class="toolbox-field-header"><label for="tool-json-output">转换结果</label><button type="button" class="toolbox-btn small" :disabled="!jsonOutput" @click="copyText(jsonOutput)">复制</button></div>
            <textarea id="tool-json-output" :value="jsonOutput" readonly class="toolbox-editor toolbox-output" placeholder="转换结果将显示在这里" spellcheck="false"></textarea>
          </div>
        </div>
        <div class="toolbox-controls">
          <button type="button" class="toolbox-btn primary" @click="runJson('format')">格式化</button>
          <button type="button" class="toolbox-btn" @click="runJson('compress')">压缩</button>
          <button type="button" class="toolbox-btn" @click="runJson('validate')">语法校验</button>
          <span class="toolbox-spacer"></span>
          <button type="button" class="toolbox-btn ghost" @click="sampleJson">填入示例</button>
          <button type="button" class="toolbox-btn ghost" @click="clearJson">清空</button>
        </div>
        <p class="toolbox-hint">使用标准 JavaScript JSON 解析；超出安全整数范围的数字可能失去精度，格式化前请将精确的大整数写为字符串。</p>
      </template>

      <template v-else-if="active === 'date'">
        <div class="toolbox-edit-grid toolbox-date-grid">
          <div class="toolbox-field toolbox-inner-card">
            <label for="tool-timestamp">时间戳</label>
            <input id="tool-timestamp" v-model="stampInput" type="text" inputmode="decimal" class="toolbox-input mono" placeholder="1767225600000" maxlength="25">
            <label for="tool-timestamp-unit" class="toolbox-secondary-label">单位</label>
            <select id="tool-timestamp-unit" v-model="stampUnit" class="toolbox-input"><option value="milliseconds">毫秒（ms）</option><option value="seconds">秒（s）</option></select>
            <button type="button" class="toolbox-btn primary" @click="runDate('timestamp')">时间戳转日期</button>
          </div>
          <div class="toolbox-field toolbox-inner-card">
            <label for="tool-datetime">日期时间</label>
            <input id="tool-datetime" v-model="dateInput" type="text" class="toolbox-input mono" placeholder="2026-01-01 00:00:00" maxlength="30" autocomplete="off">
            <label for="tool-date-zone" class="toolbox-secondary-label">日期所属时区</label>
            <select id="tool-date-zone" v-model="dateZone" class="toolbox-input"><option value="local">浏览器本地时区</option><option value="utc">UTC 世界协调时间</option></select>
            <button type="button" class="toolbox-btn primary" @click="runDate('date')">日期转时间戳</button>
          </div>
        </div>
        <div class="toolbox-controls">
          <button type="button" class="toolbox-btn" @click="useNow">获取当前时间</button>
          <span class="toolbox-spacer"></span>
          <button type="button" class="toolbox-btn ghost" @click="sampleDate">填入示例</button>
          <button type="button" class="toolbox-btn ghost" @click="clearDate">清空</button>
        </div>
        <div class="toolbox-result-list">
          <div v-for="field in dateFields" :key="field.label" class="toolbox-result-row">
            <div><span>{{ field.label }}</span><code>{{ field.value }}</code></div><button type="button" class="toolbox-btn small" :aria-label="`复制${field.label}`" @click="copyText(field.value)">复制</button>
          </div>
          <p v-if="!dateResult" class="toolbox-empty">选择转换方式后，这里会同时显示秒、毫秒、UTC 与本地时间。</p>
        </div>
        <p class="toolbox-hint">日期使用 YYYY-MM-DD HH:mm:ss 格式，时间戳单位和输入时区均需明确选择。</p>
      </template>

      <template v-else-if="active === 'color'">
        <div class="toolbox-color-grid">
          <div class="toolbox-field">
            <label for="tool-color-input">输入颜色</label>
            <input id="tool-color-input" v-model="colorInput" type="text" class="toolbox-input mono" placeholder="#4F46E5" maxlength="100" @keydown.enter="runColor">
            <p class="toolbox-hint">支持 #RGB、#RRGGBB、rgb(r, g, b) 与 hsl(h, s%, l%)（不含透明通道）。</p>
            <label class="toolbox-picker" for="tool-color-picker"><input id="tool-color-picker" type="color" :value="colorResult?.hex || '#4F46E5'" @input="pickColor"><span>从取色器选择颜色</span></label>
            <div class="toolbox-controls"><button type="button" class="toolbox-btn primary" @click="runColor">转换颜色</button><button type="button" class="toolbox-btn ghost" @click="sampleColor">填入示例</button><button type="button" class="toolbox-btn ghost" @click="clearColor">清空</button></div>
          </div>
          <div class="toolbox-field" aria-label="颜色转换结果">
            <div class="toolbox-swatch" :class="{ empty: !colorResult }" :style="colorResult ? { backgroundColor: colorResult.hex } : {}" role="img" :aria-label="colorResult ? `颜色样本 ${colorResult.hex}` : '暂无颜色样本'"><span v-if="!colorResult">颜色预览</span></div>
            <div class="toolbox-result-list">
              <div v-for="field in colorFields" :key="field.label" class="toolbox-result-row"><div><span>{{ field.label }}</span><code>{{ field.value }}</code></div><button type="button" class="toolbox-btn small" :aria-label="`复制${field.label}`" @click="copyText(field.value)">复制</button></div>
              <p v-if="!colorResult" class="toolbox-empty">转换后显示 HEX、RGB 和 HSL 数值。</p>
            </div>
          </div>
        </div>
      </template>

      <template v-else-if="active === 'encoding'">
        <fieldset class="toolbox-choice-row"><legend>编码类型</legend><label><input v-model="encodingMode" type="radio" value="url" name="tool-encoding"> URL 百分号编码</label><label><input v-model="encodingMode" type="radio" value="base64" name="tool-encoding"> Base64（UTF-8）</label></fieldset>
        <div class="toolbox-edit-grid">
          <div class="toolbox-field"><label for="tool-encoding-input">输入内容</label><textarea id="tool-encoding-input" v-model="encodingInput" :maxlength="MAX_ENCODED_TEXT_LENGTH" class="toolbox-editor" placeholder="输入文本或待解码内容" spellcheck="false"></textarea></div>
          <div class="toolbox-field"><div class="toolbox-field-header"><label for="tool-encoding-result">转换结果</label><button type="button" class="toolbox-btn small" :disabled="!encodingOutput" @click="copyText(encodingOutput)">复制</button></div><textarea id="tool-encoding-result" :value="encodingOutput" readonly class="toolbox-editor toolbox-output" placeholder="转换结果将显示在这里" spellcheck="false"></textarea></div>
        </div>
        <div class="toolbox-controls"><button type="button" class="toolbox-btn primary" @click="runEncoding('encode')">编码</button><button type="button" class="toolbox-btn" @click="runEncoding('decode')">解码</button><button type="button" class="toolbox-btn" :disabled="!encodingOutput" @click="reuseEncodingOutput">将结果作为输入</button><span class="toolbox-spacer"></span><button type="button" class="toolbox-btn ghost" @click="sampleEncoding">填入示例</button><button type="button" class="toolbox-btn ghost" @click="clearEncoding">清空</button></div>
        <p class="toolbox-hint">{{ encodingMode === 'url' ? '按 URL 组件编码规则转换文本；解码时“+”保留为加号，需要解码的空格应为 %20。' : '使用标准 Base64 与 UTF-8，支持中文和其他 Unicode 字符。编码不是加密。' }} 原文最多 100,000 字符，解码输入最多 900,000 字符。</p>
      </template>

      <template v-else-if="active === 'regex'">
        <div class="toolbox-field"><label for="tool-regex-pattern">正则表达式（不包含首尾 /）</label><input id="tool-regex-pattern" v-model="regexPattern" :maxlength="MAX_REGEX_PATTERN" type="text" class="toolbox-input mono" placeholder="(\\w+)-(\\d+)" spellcheck="false"></div>
        <fieldset class="toolbox-choice-row regex-flags"><legend>标志位</legend><label v-for="flag in availableFlags" :key="flag.value" :title="flag.label"><input v-model="regexFlags" type="checkbox" :value="flag.value"><code>{{ flag.value }}</code><span>{{ flag.label }}</span></label></fieldset>
        <div class="toolbox-edit-grid">
          <div class="toolbox-field"><div class="toolbox-field-header"><label for="tool-regex-text">待匹配文本</label><span>{{ regexText.length.toLocaleString() }} / {{ MAX_REGEX_TEXT.toLocaleString() }}</span></div><textarea id="tool-regex-text" v-model="regexText" :maxlength="MAX_REGEX_TEXT" class="toolbox-editor" placeholder="输入需要测试的文本" spellcheck="false"></textarea></div>
          <div class="toolbox-field"><div class="toolbox-field-header"><span class="toolbox-field-label">匹配结果</span><button type="button" class="toolbox-btn small" :disabled="!regexMatches?.length" @click="copyText(JSON.stringify(regexMatches, null, 2))">复制 JSON</button></div>
            <div class="toolbox-matches" :aria-busy="regexPending">
              <p v-if="regexPending" class="toolbox-empty">正在独立匹配任务中执行…</p>
              <p v-else-if="regexMatches === null" class="toolbox-empty">执行匹配以查看位置、匹配内容及捕获组。</p>
              <p v-else-if="!regexMatches.length" class="toolbox-empty">未找到匹配项。</p>
              <ol v-else><li v-for="(match, index) in regexMatches" :key="index"><div class="toolbox-match-meta">#{{ index + 1 }} · 索引 {{ match.index }} · 长度 {{ match.length }}</div><code>{{ match.text || '（空匹配）' }}</code><div v-if="match.groups.length" class="toolbox-match-groups">捕获组：{{ match.groups.map(group => group === null ? '未匹配' : JSON.stringify(group)).join(' · ') }}<span v-if="match.captureCount > match.groups.length">（仅显示前 {{ match.groups.length }} 组）</span></div></li></ol>
            </div>
          </div>
        </div>
        <div v-if="regexMatches !== null" class="toolbox-highlight" aria-label="原文匹配高亮"><div class="toolbox-field-label">原文匹配高亮</div><pre><template v-for="(part, index) in regexParts" :key="index"><mark v-if="part.matched && !part.empty">{{ part.text }}</mark><span v-else-if="part.empty" class="toolbox-zero-match" aria-label="空匹配">▏</span><span v-else>{{ part.text }}</span></template></pre></div>
        <div class="toolbox-controls"><button type="button" class="toolbox-btn primary" :disabled="regexPending" @click="runRegex">执行匹配</button><button v-if="regexPending" type="button" class="toolbox-btn" @click="cancelRegex">取消</button><label class="toolbox-realtime"><input v-model="regexRealtime" type="checkbox">实时匹配</label><span class="toolbox-spacer"></span><button type="button" class="toolbox-btn ghost" @click="sampleRegex">填入示例</button><button type="button" class="toolbox-btn ghost" @click="clearRegex">清空</button></div>
        <p class="toolbox-hint">表达式最长 500 字符、文本最长 20,000 字符；独立 Worker 最长执行 2 秒，最多显示 200 项。索引与长度按 JavaScript UTF-16 代码单元计数，每项最多展示 20 个捕获组，较长匹配内容会截断。</p>
      </template>

      <template v-else>
        <div class="toolbox-edit-grid">
          <div class="toolbox-field"><div class="toolbox-field-header"><label for="tool-markdown-input">Markdown 原文</label><span>{{ markdownInput.length.toLocaleString() }} / {{ MAX_MARKDOWN_LENGTH.toLocaleString() }}</span></div><textarea id="tool-markdown-input" v-model="markdownInput" :maxlength="MAX_MARKDOWN_LENGTH" class="toolbox-editor markdown-editor" placeholder="输入 # 标题 开始编写" spellcheck="false"></textarea></div>
          <div class="toolbox-field"><div class="toolbox-field-header"><span class="toolbox-field-label">实时预览</span><span class="toolbox-live">实时</span></div><div class="toolbox-markdown-preview" aria-label="Markdown 实时预览"><SafeMarkdown v-if="markdownInput.trim()" :markdown="markdownInput"/><p v-else class="toolbox-empty">Markdown 渲染结果将显示在这里。</p></div></div>
        </div>
        <div class="toolbox-controls"><button type="button" class="toolbox-btn primary" :disabled="!markdownInput" @click="copyText(markdownInput)">复制 Markdown</button><span class="toolbox-spacer"></span><button type="button" class="toolbox-btn ghost" @click="sampleMarkdown">填入示例</button><button type="button" class="toolbox-btn ghost" @click="clearMarkdown">清空</button></div>
        <p class="toolbox-hint">支持标题、列表、代码块、引用、表格等常用 Markdown 语法。原始 HTML 作为文本显示，图片和链接地址仅作预览，不主动加载或导航。</p>
      </template>

      <div v-if="notice" class="toolbox-notice" :class="notice.kind" :role="notice.kind === 'error' ? 'alert' : 'status'">{{ notice.text }}</div>
      <div v-if="clipboardNotice" class="toolbox-notice" :class="clipboardNotice.kind" :role="clipboardNotice.kind === 'error' ? 'alert' : 'status'">{{ clipboardNotice.text }}</div>
    </section>
    <footer class="toolbox-footer">所有工具均在浏览器内完成运算，不上传输入内容。页面刷新后，输入和转换结果将清除。</footer>
  </main>
</template>

<style scoped>
.developer-toolbox {
  --tool-surface: var(--ms-surface, var(--vp-c-bg));
  --tool-muted: var(--ms-surface-muted, var(--vp-c-bg-soft));
  --tool-border: var(--ms-border, var(--vp-c-divider));
  max-width: 1200px; width: 100%; margin: 0 auto; padding: 56px 32px 72px; color: var(--vp-c-text-1);
}
.toolbox-intro { margin-bottom: 30px; }
.toolbox-eyebrow { display: flex; align-items: center; gap: 8px; color: var(--vp-c-brand-1); font-size: 12px; font-weight: 700; letter-spacing: .12em; }
.toolbox-dot { width: 8px; height: 8px; border-radius: 50%; background: var(--vp-c-brand-1); }
.toolbox-intro h1 { margin: 12px 0 8px; color: var(--vp-c-text-1); font-size: clamp(29px, 4vw, 42px); font-weight: 700; letter-spacing: -.035em; line-height: 1.25; }
.toolbox-intro p, .toolbox-panel-header p { color: var(--vp-c-text-2); line-height: 1.7; font-size: 14px; }
.toolbox-nav { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 12px; margin-bottom: 28px; }
.toolbox-nav-card {
  text-align: left; display: flex; gap: 12px; align-items: center; width: 100%; min-width: 0; padding: 16px; border: 1px solid var(--tool-border); border-radius: var(--ms-radius-md, 12px); background: var(--tool-surface); cursor: pointer; transition: border-color 150ms, background-color 150ms;
}
.toolbox-nav-card:hover { border-color: var(--vp-c-brand-1); }
.toolbox-nav-card[aria-pressed="true"] { border-color: var(--vp-c-brand-1); background: var(--vp-c-brand-soft); }
.toolbox-nav-icon { display: grid; place-items: center; flex: 0 0 42px; height: 42px; color: var(--vp-c-brand-1); background: var(--vp-c-brand-soft); border-radius: 8px; }
.toolbox-nav-copy { display: flex; flex-direction: column; gap: 4px; min-width: 0; }
.toolbox-nav-copy strong { font-weight: 650; font-size: 15px; }
.toolbox-nav-copy span { font-size: 12px; line-height: 1.5; color: var(--vp-c-text-2); }
.toolbox-panel { background: var(--tool-surface); border: 1px solid var(--tool-border); border-radius: var(--ms-radius-lg, 16px); padding: 26px; min-width: 0; }
.toolbox-panel-header { display: flex; align-items: flex-start; justify-content: space-between; gap: 12px; padding-bottom: 20px; margin-bottom: 22px; border-bottom: 1px solid var(--tool-border); }
.toolbox-panel-header h2 { color: var(--vp-c-text-1); font-size: 22px; font-weight: 650; line-height: 1.35; margin: 0 0 5px; }
.toolbox-local { white-space: nowrap; display: inline-flex; align-items: center; gap: 4px; color: var(--vp-c-text-2); background: var(--tool-muted); border-radius: 99px; padding: 5px 9px; font-size: 12px; }
.toolbox-edit-grid, .toolbox-color-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 20px; align-items: start; min-width: 0; }
.toolbox-field { display: flex; flex-direction: column; gap: 9px; min-width: 0; }
.toolbox-field > label, .toolbox-field-label, .toolbox-field-header label, .toolbox-choice-row legend { font-size: 14px; font-weight: 600; }
.toolbox-field-header { display: flex; justify-content: space-between; align-items: center; min-height: 32px; gap: 8px; }
.toolbox-field-header > span:not(.toolbox-field-label) { font-size: 12px; color: var(--vp-c-text-2); }
.toolbox-editor, .toolbox-input, .toolbox-matches, .toolbox-markdown-preview { width: 100%; border: 1px solid var(--tool-border); border-radius: 8px; background: var(--tool-surface); color: var(--vp-c-text-1); box-sizing: border-box; }
.toolbox-editor { display: block; min-height: 260px; height: 260px; padding: 14px; resize: vertical; overflow: auto; font-family: var(--vp-font-family-mono); font-size: 13px; line-height: 1.7; }
.toolbox-output, .toolbox-matches, .toolbox-markdown-preview { background: var(--tool-muted); }
.toolbox-input { min-height: 44px; padding: 9px 12px; font-size: 14px; }
.toolbox-input.mono { font-family: var(--vp-font-family-mono); }
.toolbox-input::placeholder, .toolbox-editor::placeholder { color: var(--vp-c-text-2); opacity: .8; }
.toolbox-controls { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; margin-top: 16px; }
.toolbox-btn { font-size: 13px; font-weight: 600; min-height: 40px; border: 1px solid var(--tool-border); border-radius: 8px; padding: 8px 14px; background: var(--tool-surface); color: var(--vp-c-text-1); white-space: nowrap; cursor: pointer; transition: background-color 150ms, color 150ms, border-color 150ms; }
.toolbox-btn:hover:not(:disabled) { background: var(--vp-c-brand-soft); border-color: var(--vp-c-brand-1); color: var(--vp-c-brand-1); }
.toolbox-btn.primary { color: var(--vp-button-brand-text, #fff); background: var(--vp-button-brand-bg, #4F46E5); border-color: transparent; }
.toolbox-btn.primary:hover:not(:disabled) { background: var(--vp-button-brand-hover-bg, #4338CA); color: var(--vp-button-brand-hover-text, #fff); border-color: transparent; }
.toolbox-btn.ghost { border-color: transparent; background: transparent; color: var(--vp-c-text-2); }
.toolbox-btn.small { padding: 5px 10px; min-height: 32px; font-size: 12px; }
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
.toolbox-picker > input { width: 50px; height: 40px; cursor: pointer; padding: 3px; border: 1px solid var(--tool-border); border-radius: 8px; }
.toolbox-swatch { display: grid; place-items: center; min-height: 110px; border: 1px solid var(--tool-border); border-radius: 10px; color: var(--vp-c-text-2); font-size: 13px; }
.toolbox-swatch.empty { background: var(--tool-muted); }
.toolbox-choice-row { display: flex; align-items: center; flex-wrap: wrap; gap: 5px 16px; margin: 0 0 14px; padding: 0; border: 0; min-width: 0; }
.toolbox-choice-row legend { padding: 0; margin-bottom: 7px; }
.toolbox-choice-row label { display: inline-flex; align-items: center; gap: 6px; min-height: 36px; cursor: pointer; font-size: 13px; color: var(--vp-c-text-2); }
.toolbox-choice-row input { width: 16px; height: 16px; appearance: auto; accent-color: var(--vp-c-brand-1); cursor: pointer; }
.toolbox-choice-row code { color: var(--vp-c-text-1); font-family: var(--vp-font-family-mono); font-weight: 600; }
.regex-flags { margin-top: 12px; }
.toolbox-matches { height: 260px; overflow: auto; }
.toolbox-matches ol { padding: 0; margin: 0; list-style: none; }
.toolbox-matches li { padding: 10px 12px; border-bottom: 1px solid var(--tool-border); }
.toolbox-matches li:last-child { border-bottom: 0; }
.toolbox-match-meta { font-size: 12px; color: var(--vp-c-text-2); }
.toolbox-matches code { color: var(--vp-c-text-1); font-family: var(--vp-font-family-mono); font-size: 13px; overflow-wrap: anywhere; white-space: pre-wrap; }
.toolbox-realtime { display: inline-flex; align-items: center; gap: 7px; min-height: 40px; cursor: pointer; color: var(--vp-c-text-2); font-size: 13px; }
.toolbox-realtime input { width: 16px; height: 16px; appearance: auto; accent-color: var(--vp-c-brand-1); }
.toolbox-realtime input:focus-visible { outline: 2px solid var(--vp-c-brand-1); outline-offset: 2px; }
.toolbox-highlight { margin-top: 16px; min-width: 0; }
.toolbox-highlight pre { margin-top: 8px; padding: 12px; max-height: 180px; overflow: auto; white-space: pre-wrap; overflow-wrap: anywhere; font-family: var(--vp-font-family-mono); font-size: 13px; line-height: 1.8; border: 1px solid var(--tool-border); border-radius: 8px; background: var(--tool-muted); color: var(--vp-c-text-1); }
.toolbox-highlight mark { color: var(--vp-c-brand-1); background: var(--vp-c-brand-soft); border-bottom: 2px solid var(--vp-c-brand-1); border-radius: 2px; }
.toolbox-zero-match { color: var(--vp-c-brand-1); font-weight: 700; }
.toolbox-match-groups { margin-top: 4px; color: var(--vp-c-text-2); font-size: 12px; white-space: pre-wrap; overflow-wrap: anywhere; }
.toolbox-editor.markdown-editor, .toolbox-markdown-preview { height: 420px; min-height: 420px; }
.toolbox-markdown-preview { overflow: auto; padding: 16px; }
.toolbox-markdown-preview .toolbox-empty { padding: 4px; }
.toolbox-field-header .toolbox-live { color: var(--vp-c-brand-1); }
.toolbox-markdown-preview :deep(.tool-markdown-content) { font-size: 14px; line-height: 1.75; overflow-wrap: anywhere; }
.toolbox-markdown-preview :deep(.tool-markdown-content > :first-child) { margin-top: 0; }
.toolbox-markdown-preview :deep(p), .toolbox-markdown-preview :deep(blockquote), .toolbox-markdown-preview :deep(ul), .toolbox-markdown-preview :deep(ol), .toolbox-markdown-preview :deep(pre) { margin: 10px 0; }
.toolbox-markdown-preview :deep(.tool-md-heading) { line-height: 1.4; margin: 20px 0 10px; font-weight: 650; font-size: 16px; }
.toolbox-markdown-preview :deep([data-depth="1"]) { font-size: 24px; }
.toolbox-markdown-preview :deep([data-depth="2"]) { font-size: 20px; }
.toolbox-markdown-preview :deep(ul), .toolbox-markdown-preview :deep(ol) { padding-left: 24px; }
.toolbox-markdown-preview :deep(ul) { list-style: disc; }
.toolbox-markdown-preview :deep(ol) { list-style: decimal; }
.toolbox-markdown-preview :deep(blockquote) { padding: 4px 12px; border-left: 3px solid var(--vp-c-brand-1); color: var(--vp-c-text-2); }
.toolbox-markdown-preview :deep(hr) { margin: 18px 0; border: 0; border-top: 1px solid var(--tool-border); }
.toolbox-markdown-preview :deep(pre) { padding: 12px; background: var(--tool-surface); border: 1px solid var(--tool-border); border-radius: 6px; overflow: auto; white-space: pre; }
.toolbox-markdown-preview :deep(code) { font-family: var(--vp-font-family-mono); font-size: 12px; }
.toolbox-markdown-preview :deep(:not(pre) > code) { background: var(--vp-c-brand-soft); color: var(--vp-c-brand-1); padding: 2px 5px; border-radius: 3px; }
.toolbox-markdown-preview :deep(.tool-md-link) { color: var(--vp-c-brand-1); text-decoration: underline dotted; }
.toolbox-markdown-preview :deep(.tool-md-image) { color: var(--vp-c-text-2); font-style: italic; }
.toolbox-markdown-preview :deep(.tool-md-table) { max-width: 100%; overflow-x: auto; }
.toolbox-markdown-preview :deep(table) { border-collapse: collapse; width: 100%; margin: 10px 0; }
.toolbox-markdown-preview :deep(td), .toolbox-markdown-preview :deep(th) { padding: 7px 10px; border: 1px solid var(--tool-border); text-align: left; }
.toolbox-markdown-preview :deep(th) { background: var(--tool-surface); font-weight: 600; }
.toolbox-footer { margin-top: 18px; color: var(--vp-c-text-2); font-size: 12px; line-height: 1.6; text-align: center; }
@media (max-width: 900px) { .toolbox-nav { grid-template-columns: repeat(2, minmax(0,1fr)); } .developer-toolbox { padding: 40px 24px 56px; } }
@media (max-width: 640px) {
  .developer-toolbox { padding: 28px 16px 40px; }
  .toolbox-intro { margin-bottom: 22px; }
  .toolbox-nav { gap: 8px; margin-bottom: 18px; }
  .toolbox-nav-card { padding: 12px; gap: 8px; }
  .toolbox-nav-icon { flex-basis: 30px; height: 32px; }
  .toolbox-nav-icon svg { width: 18px; height: 18px; }
  .toolbox-nav-copy strong { font-size: 13px; }
  .toolbox-nav-copy span { font-size: 11px; }
  .toolbox-panel { padding: 16px; }
  .toolbox-panel-header { margin-bottom: 16px; padding-bottom: 16px; }
  .toolbox-panel-header h2 { font-size: 20px; }
  .toolbox-local { font-size: 11px; }
  .toolbox-edit-grid, .toolbox-color-grid { grid-template-columns: minmax(0, 1fr); gap: 14px; }
  .toolbox-editor, .toolbox-matches { min-height: 190px; height: 190px; }
  .toolbox-editor.markdown-editor, .toolbox-markdown-preview { min-height: 315px; height: 315px; }
  .toolbox-btn, .toolbox-btn.small, .toolbox-choice-row label, .toolbox-realtime { min-height: 44px; }
  .toolbox-controls { gap: 6px; }
  .toolbox-spacer { display: none; }
}
@media (max-width: 370px) { .toolbox-nav { grid-template-columns: minmax(0, 1fr); } }
@media (prefers-reduced-motion: reduce) { .toolbox-nav-card, .toolbox-btn { transition: none; } }
</style>

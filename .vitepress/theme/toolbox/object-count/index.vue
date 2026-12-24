<script setup lang="ts">

/** 选图或拍照后自动计数，标记分组并展示当前浏览器的计数历史和空间提示。 */
import {
  computed,
  nextTick,
  onBeforeUnmount,
  ref,
  shallowRef
} from "vue";

import {
  withBase
} from "vitepress";

import ObjectCountHistory from "./components/ObjectCountHistory.vue";
import {
  isQuotaError,
  saveHistory
} from "./utils/history-service.ts";
import {
  countHistoryRepository
} from "./utils/indexed-db.ts";
import type {
  ICountHistory
} from "./types.ts";
import {
  fitImageSize,
  IMAGE_TYPES,
  MAX_IMAGE_MB,
  validateImages
} from "./utils/object-count.ts";
import type {
  ICountSummary,
  IRegion
} from "./utils/object-count.ts";
import {
  decodePhoto,
  prepareInput
} from "./utils/image-input.ts";
import type {
  TCountResponse
} from "./workers/object-count-worker.ts";

const picker = ref<HTMLInputElement>();

const camera = ref<HTMLInputElement>();

const preview = ref<HTMLCanvasElement>();

const photoActions = ref<HTMLDivElement>();

const historyPanel = ref<InstanceType<typeof ObjectCountHistory>>();

const currentRecord = shallowRef<ICountHistory>();

const saving = ref(0);

const opening = ref(false);

const historyError = ref("");

const rotationNotice = ref("");

const photo = ref<{
  name: string;
  width: number;
  height: number;
}>();

const summary = shallowRef<ICountSummary>();

const selectedLabel = ref("");

const showBoxes = ref(true);

const dragging = ref(false);

const pending = ref("");

const error = ref("");

// 前几组使用高对比色，更多分组沿色环错开。编号使相近颜色也能区分。
const colors = [
  "#5146d8",
  "#008365",
  "#d55509",
  "#bc2861",
  "#006aae",
  "#815414",
  "#9b39c0",
  "#457619"
];

const markers = computed(() => {
  return new Map((summary.value?.groups ?? []).map(({
    label
  }, index) => {
    const color = colors[index] ?? `hsl(${(index * 137.508) % 360} 76% 39%)`;

    return [
      label,
      {
        color,
        number: index + 1
      }
    ] as const;
  }));
});

const task: {
  worker?: Worker;
  timer?: ReturnType<typeof setTimeout>;
  revision: number;
} = {
  revision: 0
};

/**
 * 释放识别线程及模型内存，同时撤销超时回调。
 * @returns {void} 无返回值
 */
function stopWorker(): void {
  clearTimeout(task.timer);
  task.worker?.terminate();
  task.worker = undefined;
}

/**
 * 作废上一轮计数，重新计数或换图时只复用空闲的工作线程。
 * @returns {void} 无返回值
 */
function clearResults(): void {
  task.revision++;

  if (pending.value) {
    stopWorker();
  }

  summary.value = undefined;
  selectedLabel.value = "";
  showBoxes.value = true;
  pending.value = "";
  error.value = "";
  historyError.value = "";
  rotationNotice.value = "";
  opening.value = false;
}

/**
 * 清除当前预览并释放工作线程，不修改已保存的历史。
 * @returns {void} 无返回值
 */
function reset(): void {
  clearResults();
  stopWorker();

  photo.value = undefined;
  currentRecord.value = undefined;

  if (preview.value) {
    preview.value.width = 0;
  }
}

onBeforeUnmount(() => {
  return reset();
});

/**
 * 在任务失败后允许使用当前预览重试，旧任务不得覆盖新图片的状态。
 * @param id 启动识别时的任务编号。
 * @param message 可显示给用户的错误原因。
 * @returns {void} 无返回值
 */
function fail(id: number, message: string): void {
  if (task.revision !== id) {
    return;
  }

  stopWorker();
  pending.value = "";
  error.value = message;
}

/**
 * 独立保存成功的识别结果，换图后仍保存上一张图片，但不会把旧记录关联到新预览。
 * @param result 本次识别的全部标记和分组。
 * @returns 提交本地记录并刷新历史列表，存储失败时仍可查看识别结果。
 */
async function persistCount(result: ICountSummary): Promise<void> {
  if (!preview.value || !photo.value) {
    return;
  }

  const id = task.revision;

  saving.value++;

  try {
    const record = await saveHistory(preview.value, photo.value.name, result, currentRecord.value, removed => {
      if (task.revision === id) {
        rotationNotice.value = `本地空间不足，已移除最早的 ${removed} 条计数记录。`;
      }
    });

    if (task.revision === id) {
      currentRecord.value = record;
    }
  } catch (error) {
    if (id !== task.revision) {
      return;
    }

    historyError.value = isQuotaError(error)
      ? "本地空间仍不足，本次结果未保存。请释放设备空间或换用较小的图片。"
      : "本次结果未保存，请检查浏览器的存储权限或可用空间。";
  } finally {
    saving.value--;

    // 腾出空间后仍可能写入失败，列表始终以已提交的历史为准。
    historyPanel.value?.refresh();
  }
}

/**
 * 每个线程只注册一次事件。被替换的线程即使迟到也不会写入结果。
 * @returns 负责当前图片识别的工作线程。
 */
function createWorker(): Worker {
  const worker = new Worker(new URL("workers/object-count-worker.ts", import.meta.url), {
    type: "module"
  });

  worker.addEventListener("error", () => {
    if (worker === task.worker) {
      fail(task.revision, "无法启动本地识别，请刷新页面或更换浏览器重试。");
    }
  });
  worker.addEventListener("message", ({
    data
  }: MessageEvent<TCountResponse>) => {
    if (worker !== task.worker) {
      return;
    }

    if ("error" in data) {
      return fail(task.revision, data.error);
    }

    clearTimeout(task.timer);

    summary.value = data.result;
    pending.value = "";
    void persistCount(data.result);
  });

  return worker;
}

/**
 * 初次和重新识别都使用当前预览的副本，计数期间忽略重复请求。
 * @returns 位图已发送或本次计数已取消。
 */
async function detect(): Promise<void> {
  if (!preview.value || !photo.value || pending.value || opening.value) {
    return;
  }

  clearResults();
  const id = task.revision;

  pending.value = "正在本机计数…";

  try {
    const input = await prepareInput(preview.value, withBase("/models/efficientdet_lite2_int8.tflite"));

    if (task.revision !== id) {
      if ("bitmap" in input) {
        input.bitmap.close();
      }

      return;
    }

    task.worker ??= createWorker();
    task.timer = setTimeout(() => {
      return fail(id, "计数超时，请重试或更换图片。");
    }, 90_000);
    const transferable = "bitmap" in input ? input.bitmap : input.pixels.data.buffer;

    task.worker.postMessage(input, [
      transferable
    ]);
  } catch {
    fail(id, "浏览器无法处理这张图片，请重试或更换浏览器。");
  }
}

/**
 * 将结果框的位置映射到缩放后的预览。
 * @param box 百分比区域。
 * @returns 相对预览图的定位样式。
 */
function boxStyle(box: IRegion): Record<keyof IRegion, string> {
  return {
    left: `${box.left}%`,
    top: `${box.top}%`,
    width: `${box.width}%`,
    height: `${box.height}%`
  };
}

/**
 * 将已解码的图片放入预览画布，首次识别与回看共用同一个缩放比例。
 * @param canvas 显示图片的画布。
 * @param source 已按正确方向解码的图片。
 * @param name 当前图片的原文件名。
 * @returns {void} 无返回值
 */
function drawPreview(canvas: HTMLCanvasElement, source: HTMLImageElement, name: string): void {
  const context = canvas.getContext("2d");

  if (!context) {
    throw new Error("无法创建预览。");
  }

  const {
    width, height
  } = fitImageSize({
    width: source.naturalWidth,
    height: source.naturalHeight
  }, 1600);

  canvas.width = width;
  canvas.height = height;
  context.drawImage(source, 0, 0, canvas.width, canvas.height);
  photo.value = {
    name,
    width: canvas.width,
    height: canvas.height
  };
}

/**
 * 恢复原始标记与分组，不启动检测线程。读取时如果用户换图或清空，则放弃迟到的详情。
 * @param recordId 选中的本地记录标识。
 * @returns 已恢复选中记录，或保留原预览并提示失败。
 */
async function openHistory(recordId: string): Promise<void> {
  if (opening.value || pending.value || saving.value) {
    return;
  }

  const id = ++task.revision;

  let source: HTMLImageElement | undefined;

  opening.value = true;
  historyError.value = "";

  try {
    const record = await countHistoryRepository.get(recordId);

    if (!record) {
      historyPanel.value?.refresh();

      throw new Error("记录不存在。");
    }

    source = await decodePhoto(record.image);

    if (task.revision !== id || !preview.value) {
      return;
    }

    drawPreview(preview.value, source, record.fileName);
    clearResults();
    currentRecord.value = record;
    summary.value = record.result;
    await nextTick();

    // 从历史列表回看时，让操作栏、总数和图片依次出现在固定导航下方。
    if (currentRecord.value === record) {
      photoActions.value?.scrollIntoView({
        block: "nearest"
      });
    }
  } catch {
    if (task.revision === id) {
      historyError.value = "无法打开这条记录，图片可能已被移除或损坏。";
    }
  } finally {
    source?.removeAttribute("src");

    if (task.revision === id) {
      opening.value = false;
    }
  }
}

/**
 * 移除历史时保留屏幕上的图片，再次识别可保存为一条新记录。
 * @param id 已删除的记录标识，清空全部历史时省略。
 * @returns {void} 无返回值
 */
function detachHistory(id?: string): void {
  if (!id || id === currentRecord.value?.id) {
    currentRecord.value = undefined;
  }
}

/**
 * 统一处理点击选图和拖放。预览与识别共用同一帧，避免方向、缩放或动图帧不一致。
 * @param files 本次用户选择的文件列表。
 * @returns {Promise<void>} 读取图片并启动计数后返回。
 */
async function readImage(files: FileList): Promise<void> {
  dragging.value = false;
  error.value = validateImages(files);

  if (error.value) {
    return;
  }

  if (pending.value) {
    stopWorker();
  }

  opening.value = false;
  const id = ++task.revision;

  const [
    file
  ] = files;

  pending.value = "正在读取图片…";
  let source: HTMLImageElement | undefined;

  try {
    source = await decodePhoto(file);
    const canvas = preview.value;

    if (task.revision !== id || !canvas) {
      return;
    }

    // 新图片可用后再替换当前结果，选错格式或文件损坏时保留原预览。
    drawPreview(canvas, source, file.name);
    source.removeAttribute("src");
    source = undefined;
    currentRecord.value = undefined;
    pending.value = "";
    void detect();
  } catch {
    if (task.revision !== id) {
      return;
    }

    pending.value = "";
    error.value = "无法读取图片，请检查文件是否损坏或尝试较小的图片。";
  } finally {
    source?.removeAttribute("src");
  }
}

/**
 * 选图后重置原生输入框，允许再次选择同一个文件。
 * @param event 文件选择框的变更事件。
 * @returns {void} 无返回值
 */
function chooseImage(event: Event): void {
  const input = event.target as HTMLInputElement;

  if (input.files?.length) {
    void readImage(input.files);
  }

  input.value = "";
}
</script>

<template>
  <div
    class="object-counter"
    :class="{ dragging }"
    @dragover.prevent="dragging = true"
    @dragleave="dragging = false"
    @drop.prevent="$event.dataTransfer && readImage($event.dataTransfer.files)"
  >
    <input
      ref="picker"
      type="file"
      hidden
      :accept="IMAGE_TYPES.join(',')"
      aria-label="上传图片"
      @change="chooseImage"
    />
    <input
      ref="camera"
      type="file"
      hidden
      capture="environment"
      :accept="IMAGE_TYPES.join(',')"
      aria-label="现场拍照"
      @change="chooseImage"
    />
    <div
      v-if="photo"
      ref="photoActions"
      class="photo-actions"
    >
      <strong :title="photo.name">
        {{ photo.name }}
      </strong>
      <button
        type="button"
        :disabled="!!pending || !!saving || opening"
        @click="detect"
      >
        {{ pending ? '识别中…' : '重新识别' }}
      </button>
      <button
        type="button"
        @click="picker?.click()"
      >
        更换图片
      </button>
      <button
        type="button"
        class="retake"
        aria-label="重新拍照"
        @click="camera?.click()"
      >
        重拍
      </button>
      <button
        type="button"
        @click="reset()"
      >
        清空
      </button>
    </div>
    <p
      v-if="error"
      role="alert"
      class="error"
    >
      {{ error }}
    </p>
    <p
      v-if="pending"
      role="status"
      class="pending"
    >
      {{ pending }}
    </p>
    <div class="results">
      <div class="image-column">
        <button
          v-if="!photo"
          type="button"
          class="upload-area"
          @click="picker?.click()"
        >
          <svg
            width="44"
            height="44"
            viewBox="0 0 48 48"
            fill="none"
            stroke="currentColor"
            stroke-width="2.3"
            stroke-linecap="round"
            stroke-linejoin="round"
            aria-hidden="true"
          >
            <path d="M25 8H10a5 5 0 0 0-5 5v22a5 5 0 0 0 5 5h26a5 5 0 0 0 5-5V23M6 34l10-10a3 3 0 0 1 4 0l8 8 5-5a3 3 0 0 1 4 0l4 4" />
            <circle
              cx="16"
              cy="17"
              r="3"
            />
            <path d="M36 19V5m-6 6 6-6 6 6" />
          </svg>
          <strong>{{ dragging ? '松开以识别图片' : '选择图片或拖放到这里' }}</strong>
          <span>支持 JPG、PNG 和 WebP，单张不超过 {{ MAX_IMAGE_MB }} MB</span>
          <span class="upload-action">
            选择图片
          </span>
        </button>
        <button
          v-if="!photo"
          type="button"
          class="camera"
          @click="camera?.click()"
        >
          拍照计数
        </button>
        <div
          v-show="photo"
          class="stage"
        >
          <div
            class="frame"
            :style="{ '--ratio': photo ? photo.width / photo.height : 1 }"
          >
            <canvas
              ref="preview"
              role="img"
              :aria-label="photo?.name"
            ></canvas>
            <template v-if="showBoxes && summary">
              <div
                v-for="(box, i) in summary.boxes"
                v-show="!selectedLabel || selectedLabel === box.label"
                :key="i"
                class="box"
                :class="{ round: box.round }"
                aria-hidden="true"
                :title="`第 ${markers.get(box.label)?.number} 组`"
                :style="{ ...boxStyle(box), '--color': markers.get(box.label)?.color }"
              >
                <span v-if="summary.groups.length > 1">
                  {{ markers.get(box.label)?.number }}
                </span>
              </div>
            </template>
          </div>
        </div>
      </div>
      <div class="side-column">
        <section
          v-if="summary"
          class="summary"
          aria-label="识别结果"
        >
          <div
            class="totals"
            role="status"
          >
            共 <strong>{{ summary.boxes.length }}</strong> 个
            <span>{{ summary.groups.length }} 组</span>
          </div>
          <div
            v-if="summary.groups.length > 0"
            class="categories"
            role="group"
            aria-label="按分组查看标记"
          >
            <button
              v-for="group in summary.groups"
              :key="group.label"
              type="button"
              :aria-pressed="selectedLabel === group.label"
              :disabled="!showBoxes"
              @click="selectedLabel = selectedLabel === group.label ? '' : group.label"
            >
              <i :style="{ backgroundColor: markers.get(group.label)?.color }"></i>
              第 {{ markers.get(group.label)?.number }} 组 <strong>{{ group.count }} 个</strong>
            </button>
          </div>
          <p v-else>
            未检测到物体。请尽量分开放置，使用对比明显的背景。
          </p>
          <label class="toggle">
            <input
              v-model="showBoxes"
              type="checkbox"
            />显示标记
          </label>
        </section>
        <p
          v-if="historyError"
          class="error"
          role="alert"
        >
          {{ historyError }}
        </p>
        <p
          v-if="opening || saving"
          class="pending"
          role="status"
        >
          {{ opening ? '正在读取历史记录…' : '正在保存到本机…' }}
        </p>
        <p
          v-if="rotationNotice"
          role="status"
          class="hint"
        >
          {{ rotationNotice }}
        </p>
        <ObjectCountHistory
          ref="historyPanel"
          :active-id="currentRecord?.id"
          :busy="!!pending || !!saving || opening"
          @open="openHistory"
          @removed="detachHistory"
        />
      </div>
    </div>
    <p class="hint">
      图片和计数结果仅保存在当前浏览器。空间不足时，自动从最早的记录开始覆盖。
    </p>
  </div>
</template>

<style scoped>
.object-counter {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  min-width: 0;
  font-size: 14px;
  gap: 16px;
}

button {
  cursor: pointer;
}

button:focus-visible,
input:focus-visible {
  outline: 2px solid var(--vp-c-brand-1);
  outline-offset: 3px;
}

.camera {
  display: none;
  padding: 8px 16px;
  border: 1px solid var(--tool-border);
  border-radius: 6px;
  background: var(--tool-surface);
  min-height: var(--ms-form-height);
  font-weight: 600;
  color: var(--vp-c-brand-1);
}

.upload-area {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  padding: 28px 16px;
  border: 1px dashed var(--ms-border-strong);
  border-radius: var(--ms-radius-md);
  background: var(--tool-muted);
  min-height: 270px;
  line-height: 1.6;
  font-size: 13px;
  color: var(--vp-c-text-2);
  gap: 8px;
}

.upload-area > * {
  pointer-events: none;
}

.upload-area:hover,
.dragging .upload-area {
  border-color: var(--vp-c-brand-1);
  background: var(--vp-c-brand-soft);
}

.upload-area svg {
  margin-bottom: 8px;
  color: var(--vp-c-brand-1);
}

.upload-area strong {
  font-size: 17px;
  color: var(--vp-c-text-1);
}

.upload-action,
.photo-actions button {
  display: inline-flex;
  flex: none;
  align-items: center;
  justify-content: center;
  border-radius: var(--ms-form-radius);
  min-height: var(--ms-form-height);
  font-size: 14px;
  font-weight: 600;
  padding-inline: 16px;
}

.upload-action,
.photo-actions button:first-of-type {
  background: var(--ms-brand-fill);
  color: white;
}

.upload-area:hover .upload-action,
.photo-actions button:first-of-type:enabled:hover {
  background: var(--ms-brand-hover);
}

.upload-action {
  margin-top: 12px;
  padding-inline: 26px;
}

.photo-actions,
.totals,
.toggle,
.categories button {
  display: flex;
  align-items: center;
  gap: 10px;
}

.photo-actions {
  scroll-margin-top: calc(var(--vp-nav-height, 64px) + 8px);
}

:global(html.ms-toolbox-standalone .object-counter .photo-actions) {
  scroll-margin-top: 12px;
}

.photo-actions strong {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.photo-actions .retake {
  display: none;
}

.photo-actions button:disabled {
  opacity: 0.6;
  cursor: wait;
}

.photo-actions button:not(:first-of-type) {
  border: 1px solid var(--tool-border);
}

.photo-actions button:not(:first-of-type):hover {
  border-color: var(--vp-c-brand-1);
  color: var(--vp-c-brand-1);
}

.hint,
.summary p:not(.error, .pending) {
  line-height: 1.7;
  font-size: 13px;
  color: var(--vp-c-text-2);
}

.error {
  color: var(--vp-c-danger-1);
}

.pending {
  color: var(--vp-c-brand-1);
}

.results {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(280px, 28%);
  gap: 24px;
  align-items: start;
}

.image-column,
.side-column {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  min-width: 0;
  gap: 16px;
}

.summary ~ .count-history {
  padding-top: 14px;
  border-top: 1px solid var(--tool-border);
}

.stage {
  display: grid;
  border-radius: var(--ms-radius-md);
  background: var(--tool-muted);
  min-height: 260px;
  overflow: hidden;
  place-items: center;
}

.dragging .stage {
  outline: 2px dashed var(--vp-c-brand-1);
  outline-offset: 3px;
}

.frame {
  position: relative;
  width: min(100%, calc(58vh * var(--ratio)));
  width: min(100%, calc(58svh * var(--ratio)));
  overflow: hidden;
}

canvas {
  display: block;
  width: 100%;
  height: auto;
}

.box.round {
  border-radius: 50%;
}

.box {
  container-type: size;
  position: absolute;
  border: 2px solid var(--color);
  box-shadow:
    0 0 0 1px #fff9,
    inset 0 0 0 1px #fff9;
}

.box span {
  position: absolute;
  top: -1px;
  left: -1px;
  padding: 1px 5px 2px;
  border-bottom-right-radius: 4px;
  background: var(--color);
  line-height: 1.4;
  font-size: 12px;
  font-weight: 600;
  white-space: nowrap;
  color: white;
}

@container (width < 28px) or (height < 22px) {
  .box span {
    display: none;
  }
}

.summary {
  display: grid;
  gap: 16px;
  padding: 4px 0;
}

.totals {
  gap: 6px;
  color: var(--vp-c-text-2);
}

.totals strong {
  line-height: 1.2;
  font-size: 30px;
  color: var(--vp-c-brand-1);
}

.totals span,
.categories strong {
  margin-left: auto;
  font-variant-numeric: tabular-nums;
}

.categories {
  display: grid;
  margin: -4px;
  padding: 4px;
  max-height: 300px;
  overflow-y: auto;
  gap: 6px;
}

.categories button {
  padding: 8px 12px;
  border: 1px solid var(--tool-border);
  border-radius: var(--ms-form-radius);
  min-height: var(--ms-form-height);
}

.categories button:disabled {
  cursor: default;
}

.categories button:enabled:is(:hover, [aria-pressed="true"]) {
  border-color: var(--vp-c-brand-1);
  background: var(--vp-c-brand-soft);
}

.categories i {
  border-radius: 50%;
  width: 10px;
  height: 10px;
}

.toggle {
  width: fit-content;
  min-height: var(--ms-form-height);
}

.toggle input {
  width: 16px;
  height: 16px;
}

input,
label {
  cursor: pointer;
  accent-color: var(--vp-c-brand-1);
}

@media (any-pointer: coarse), (max-width: 760px) {
  .camera {
    display: block;
  }

  .photo-actions .retake {
    display: inline-flex;
  }
}

@media (max-width: 760px) {
  .results {
    grid-template-columns: minmax(0, 1fr);
    gap: 14px;
  }

  .side-column,
  .summary {
    display: contents;
  }

  .totals {
    order: -1;
  }

  .object-counter,
  .image-column {
    gap: 12px;
  }

  .photo-actions {
    gap: 6px;
    flex-wrap: wrap;
  }

  .photo-actions strong {
    flex-basis: 100%;
  }

  .photo-actions button {
    flex: 1 0 auto;
    padding-inline: 6px;
    min-width: 44px;
  }

  .upload-area {
    min-height: 210px;
  }

  .stage {
    min-height: 160px;
  }
}
</style>

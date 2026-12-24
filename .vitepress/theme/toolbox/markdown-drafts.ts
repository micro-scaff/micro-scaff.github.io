/**
 * 草稿存储模型：集中处理文件名规范化、容量限制、数据校验与本地持久化。
 * 组件通过这些纯函数修改记录；读入的历史数据仍需校验，不能假定 localStorage 内容有效。
 */
import {
  MAX_MARKDOWN_LENGTH
} from "./utilities.ts";

interface IDraft {
  id: string;
  name: string;
  content: string;
  createdAt: string;
  updatedAt: string;
}

interface IDraftState {
  activeId: string | null;
  drafts: IDraft[];
}

type TDraftText = Pick<IDraft, "name" | "content">;
type TDraftTime = Date | string | number;

const DRAFT_STORAGE_KEY = "micro-scaff:markdown-drafts:v1";

const MAX_DRAFTS = 50;

const MAX_DRAFT_NAME_LENGTH = 120;

/**
 * 创建未选中任何文件的空草稿集合。
 * @returns 独立的初始状态。
 */
function emptyDraftState(): IDraftState {
  return {
    activeId: null,
    drafts: []
  };
}

/**
 * 判断读取的值能否作为记录检查字段。
 * @param value 可能来自旧版或损坏存储的数据。
 * @returns 是否为非空且非数组的对象。
 */
const record = (value: unknown): value is Record<string, unknown> => {
  return value !== null && typeof value === "object" && !Array.isArray(value);
};

/**
 * 检查时间是否符合暂存数据使用的标准 ISO 格式。
 * @param value 待读取的时间字段。
 * @returns 是否为有效的 ISO 时间字符串。
 */
const validDate = (value: unknown): value is string => {
  if (typeof value !== "string" || !Number.isFinite(Date.parse(value))) {
    return false;
  }

  return new Date(value).toISOString() === value;
};

/**
 * 按更新时间倒序排列草稿，同一时刻的记录按标识排序。
 * @param drafts 待排序的草稿。
 * @returns 排序后的新数组。
 */
const sorted = (drafts: readonly IDraft[]): IDraft[] => {
  const result = [
    ...drafts
  ];

  result.sort((a, b) => {
    return Date.parse(b.updatedAt) - Date.parse(a.updatedAt) || (a.id < b.id ? -1 : (a.id > b.id ? 1 : 0));
  });

  return result;
};

/**
 * 检查草稿名称和正文的类型及长度上限。
 * @param name 草稿名称。
 * @param content Markdown 正文。
 * @returns 通过校验的名称和正文。
 */
function validateText(name: unknown, content: unknown): TDraftText {
  if (typeof name !== "string" || typeof content !== "string") {
    throw new TypeError("草稿文件名或正文无效。");
  }

  if (name.length > MAX_DRAFT_NAME_LENGTH) {
    throw new Error(`文件名不能超过 ${MAX_DRAFT_NAME_LENGTH} 个字符。`);
  }

  if (content.length > MAX_MARKDOWN_LENGTH) {
    throw new Error(`Markdown 正文不能超过 ${MAX_MARKDOWN_LENGTH.toLocaleString()} 个字符。`);
  }

  return {
    name,
    content
  };
}

/**
 * 校验单份草稿并去掉无法识别的字段。
 * @param draft 读取或编辑后的草稿。
 * @returns 可安全保存的草稿副本。
 */
function validateDraft(draft: unknown): IDraft {
  if (!record(draft) || typeof draft.id !== "string" || !draft.id.trim() ||
      !validDate(draft.createdAt) || !validDate(draft.updatedAt) ||
      Date.parse(draft.updatedAt) < Date.parse(draft.createdAt)) {
    throw new Error("本地 Markdown 草稿数据格式无效。");
  }

  const {
    name, content
  } = validateText(draft.name, draft.content);

  return {
    id: draft.id,
    name,
    content,
    createdAt: draft.createdAt,
    updatedAt: draft.updatedAt
  };
}

/**
 * 检查草稿总数、唯一标识和当前文件索引。
 * @param state 待校验的完整草稿状态。
 * @returns 已校验并排序的状态。
 */
function validateState(state: unknown): IDraftState {
  if (!record(state) || !Array.isArray(state.drafts) ||
      (state.activeId !== null && typeof state.activeId !== "string")) {
    throw new Error("本地 Markdown 草稿数据格式无效。");
  }

  if (state.drafts.length > MAX_DRAFTS) {
    throw new Error(`最多可暂存 ${MAX_DRAFTS} 份 Markdown 文件。`);
  }

  const drafts = state.drafts.map((draft: unknown) => {
    return validateDraft(draft);
  });

  const ids = new Set(drafts.map(draft => {
    return draft.id;
  }));

  if (ids.size !== drafts.length || (state.activeId !== null && !ids.has(state.activeId))) {
    throw new Error("本地 Markdown 草稿索引无效。");
  }

  return {
    activeId: state.activeId,
    drafts: sorted(drafts)
  };
}

/**
 * 从调用方指定的存储读取草稿，损坏的数据会触发异常。
 * @param storage 提供读取方法的本地存储。
 * @returns 已验证的草稿状态，首次使用时返回空集合。
 */
function loadDraftState(storage: Pick<Storage, "getItem"> | null): IDraftState {
  if (!storage || typeof storage.getItem !== "function") {
    throw new Error("当前浏览器无法读取本地暂存。");
  }

  const raw = storage.getItem(DRAFT_STORAGE_KEY);

  if (raw === null) {
    return emptyDraftState();
  }

  let state: unknown;

  try {
    state = JSON.parse(raw);
  } catch {
    throw new Error("本地 Markdown 草稿无法读取，原数据未被覆盖。");
  }

  return validateState(state);
}

/**
 * 校验并保存草稿，历史数据损坏时保留原始记录。
 * @param storage 提供读写方法的本地存储。
 * @param state 需要写入的草稿状态。
 * @returns 实际写入的草稿状态。
 */
function saveDraftState(storage: Pick<Storage, "getItem" | "setItem"> | null, state: IDraftState): IDraftState {
  if (!storage || typeof storage.setItem !== "function") {
    throw new Error("当前浏览器无法写入本地暂存。");
  }

  const next = validateState(state);

  // 先确认历史记录可以读取，再尝试写入。访问或配额错误由调用方提示。
  loadDraftState(storage);
  storage.setItem(DRAFT_STORAGE_KEY, JSON.stringify(next));

  return next;
}

const fallbackIds = {
  sequence: 0
};

/**
 * 为新草稿分配标识，浏览器未提供 UUID 时组合时间戳、序号和随机值。
 * @returns 供暂存索引使用的标识。
 */
function createId(): string {
  if (typeof globalThis.crypto?.randomUUID === "function") {
    return crypto.randomUUID();
  }

  fallbackIds.sequence++;

  return `md-${Date.now().toString(36)}-${fallbackIds.sequence.toString(36)}-${Math.random().toString(36).slice(2)}`;
}

/**
 * 创建草稿，默认使用空名称和空正文。
 * @param text 可选的初始名称及正文。
 * @param now 创建时间，默认为当前时间。
 * @returns 带独立标识的新草稿。
 */
function createDraft(text: Partial<TDraftText> = {}, now: TDraftTime = new Date()): IDraft {
  const {
    name = "", content = ""
  } = text;

  validateText(name, content);
  const timestamp = new Date(now).toISOString();

  return {
    id: createId(),
    name,
    content,
    createdAt: timestamp,
    updatedAt: timestamp
  };
}

/**
 * 按标识插入或更新草稿，重命名沿用原记录。
 * @param state 更新前的草稿状态。
 * @param draft 要保存的草稿。
 * @param now 更新时间，默认为当前时间。
 * @returns 选中该草稿后的新状态。
 */
function upsertDraft(state: IDraftState, draft: IDraft, now: TDraftTime = new Date()): IDraftState {
  const current = validateState(state);

  const valid = validateDraft(draft);

  const previous = current.drafts.find(item => {
    return item.id === valid.id;
  });

  if (!previous && current.drafts.length >= MAX_DRAFTS) {
    throw new Error(`最多可暂存 ${MAX_DRAFTS} 份 Markdown 文件，请先导出或删除不再需要的文件。`);
  }

  const timestamp = new Date(now).toISOString();

  const modified = !previous || previous.name !== valid.name || previous.content !== valid.content;

  const updated = {
    ...valid,
    createdAt: previous?.createdAt ?? valid.createdAt,

    // 设备时钟回拨时也要保持时间顺序。
    updatedAt: modified
      ? new Date(Math.max(Date.parse(timestamp), Date.parse(previous?.updatedAt ?? valid.updatedAt))).toISOString()
      : previous.updatedAt
  };

  return {
    activeId: updated.id,
    drafts: sorted([
      ...current.drafts.filter(item => {
        return item.id !== updated.id;
      }),
      updated
    ])
  };
}

/**
 * 移除指定记录，删除当前文件时选中最近更新的草稿。
 * @param state 删除前的草稿状态。
 * @param id 待删除的草稿标识。
 * @returns 重新确定当前文件后的状态。
 */
function removeDraft(state: IDraftState, id: string): IDraftState {
  const current = validateState(state);

  const drafts = current.drafts.filter(item => {
    return item.id !== id;
  });

  return {
    activeId: drafts.some(item => {
      return item.id === current.activeId;
    }) ? current.activeId : drafts[0]?.id ?? null,
    drafts
  };
}

/**
 * 查找代码围栏以外的第一个一级标题。
 * @param content Markdown 正文。
 * @returns 标题文本，没有匹配时返回空字符串。
 */
function firstHeading(content: string): string {
  let fence: string | null = null;

  let preceding = "";

  for (const line of content.split(/\r\n?|\n/)) {
    if (fence) {
      const close = line.match(/^ {0,3}(`{3,}|~{3,})[ \t]*$/);

      if (close && close[1][0] === fence[0] && close[1].length >= fence.length) {
        fence = null;
      }

      continue;
    }

    const open = line.match(/^ {0,3}(`{3,}|~{3,})/);

    if (open) {
      [
        , fence
      ] = open;
      preceding = "";

      continue;
    }

    const heading = line.match(/^ {0,3}#[ \t]+(?![ \t])(.+)$/);

    if (heading) {
      const title = heading[1].replace(/[ \t]+#+[ \t]*$/, "").trim();

      if (title) {
        return title;
      }
    }

    if (preceding && (/^ {0,3}=+[ \t]*$/).test(line)) {
      return preceding;
    }

    preceding = (/^ {0,3}[^\s#]/).test(line) ? line.trim() : "";
  }

  return "";
}

const reserved = /^(?:CON|PRN|AUX|NUL|COM[1-9¹²³]|LPT[1-9¹²³]|CONIN\$|CONOUT\$)(?:\.|$)/i;

/**
 * 同时限制 UTF-8 字节数与 UTF-16 长度，保留完整的代理对。
 * @param stem 不含扩展名的文件名。
 * @returns 截断后的安全长度文件名。
 */
function limitFilename(stem: string): string {
  const encoder = new TextEncoder();

  let result = "";

  let bytes = 0;

  for (const char of stem) {
    const size = encoder.encode(char).length;

    if (result.length + char.length > MAX_DRAFT_NAME_LENGTH || bytes + size > 240) {
      break;
    }

    result += char;
    bytes += size;
  }

  return result;
}

/**
 * 过滤文件名中的非法字符、保留名称和重复扩展名。
 * @param value 用户指定的名称或标题。
 * @returns 可用的文件名主体，无有效字符时返回空字符串。
 */
function safeStem(value: string): string {
  let stem = value.trim().
      replaceAll(/[<>:"/\\|?*\p{Cc}\u{202A}-\u{202E}\u{2066}-\u{2069}]+/gu, "-").
      replace(/(?:\.md)+$/i, "").
      replaceAll(/^[. ]+|[. ]+$/g, "");

  if (!stem || !(/[^\s._-]/).test(stem)) {
    return "";
  }

  if (reserved.test(stem)) {
    stem = `_${stem}`;
  }

  return limitFilename(stem).replaceAll(/[. ]+$/g, "");
}

/**
 * 将日期分量补齐为两位。
 * @param value 月份或日期。
 * @returns 两位数字文本。
 */
const pad = (value: number): string => {
  return String(value).padStart(2, "0");
};

/**
 * 依次尝试使用自定义名称、首个一级标题和日期生成下载文件名。
 * @param name 用户指定的文件名。
 * @param content Markdown 正文。
 * @param now 缺少有效名称与标题时使用的日期。
 * @returns 已包含 .md 扩展名的文件名。
 */
function markdownFilename(name: string, content: string, now: TDraftTime = new Date()): string {
  let stem = safeStem(name) || safeStem(firstHeading(content));

  if (!stem) {
    const date = new Date(now);

    if (!Number.isFinite(date.getTime())) {
      throw new TypeError("文件日期无效。");
    }

    stem = `临时记录-${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
  }

  return `${stem}.md`;
}

export {
  DRAFT_STORAGE_KEY, MAX_DRAFTS, MAX_DRAFT_NAME_LENGTH, emptyDraftState,
  loadDraftState, saveDraftState, createDraft, upsertDraft, removeDraft, markdownFilename
};
export type {
  IDraft, IDraftState
};

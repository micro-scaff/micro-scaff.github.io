/** 校验工具箱的展示模式、主标签与子标签，兼容旧链接并保留地址中的其他状态。 */
const tools = [
  "json",
  "diff",
  "date",
  "color",
  "encoding",
  "regex",
  "markdown",
  "common",
  "api",
  "object-count"
] as const;

type TToolId = typeof tools[number];
type TCommonToolId = "ip" | "dns" | "text";
type TEncodingToolId = "encode" | "url";

/**
 * 只在明确指定独立展示时隐藏站点外层，旧链接或未知值沿用工具箱。
 * @param search 当前地址的查询字符串。
 * @returns 独立展示或默认工具箱模式。
 */
function readToolView(search: string): "standalone" | "toolbox" {
  return new URLSearchParams(search).get("view") === "standalone" ? "standalone" : "toolbox";
}

type TToolRoute =
  | {
    tool: "common";
    subtool: TCommonToolId;
  }
  | {
    tool: "encoding";
    subtool: TEncodingToolId;
  }
  | {
    tool: Exclude<TToolId, "common" | "encoding">;
    subtool: null;
  };

/**
 * 统一解析读写时的标签组合，缺失或非法的值回退到对应默认标签。
 * @param requested 请求的主标签。
 * @param subtool 请求的子标签。
 * @returns 经过校验的工具和与之匹配的子标签。
 */
function resolveRoute(requested: string | null, subtool?: string | null): TToolRoute {
  const tool = tools.find(id => {
    return id === requested;
  }) ?? "json";

  if (tool === "common") {
    return {
      tool,
      subtool: subtool === "dns" || subtool === "text" ? subtool : "ip"
    };
  }

  if (tool === "encoding") {
    return {
      tool,
      subtool: subtool === "url" ? subtool : "encode"
    };
  }

  return {
    tool,
    subtool: null
  };
}

/**
 * 恢复工具标签，将此前常用工具集中的接口调用链接解析为独立工具。
 * @param href 当前页面地址。
 * @returns 主工具及对应的子标签，无子标签时 subtool 为 null。
 */
export function readToolRoute(href: string | URL): TToolRoute {
  const {
    searchParams
  } = new URL(href);

  const tool = searchParams.get("tool");

  const subtool = searchParams.get("subtool");

  if (tool === "common" && subtool === "api") {
    return {
      tool: "api",
      subtool: null
    };
  }

  return resolveRoute(tool, subtool);
}

/**
 * 更新工具参数，保留其他查询参数和锚点，非集合工具移除子标签。
 * @param href 当前页面地址。
 * @param tool 目标工具标识。
 * @param subtool 目标工具的子标签标识。
 * @returns 新的相对地址。
 */
export function writeToolRoute(href: string | URL, tool: TToolId, subtool?: TCommonToolId | TEncodingToolId): string {
  const url = new URL(href);

  const route = resolveRoute(tool, subtool);

  url.searchParams.set("tool", route.tool);

  if (route.subtool) {
    url.searchParams.set("subtool", route.subtool);
  } else {
    url.searchParams.delete("subtool");
  }

  return url.pathname + url.search + url.hash;
}

export { readToolView };
export type {
  TCommonToolId, TEncodingToolId, TToolId
};

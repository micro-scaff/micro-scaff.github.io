/** 工具箱地址状态：只允许已知工具标识，避免非法参数使界面找不到当前面板。 */
const tools = ['json', 'diff', 'date', 'color', 'encoding', 'regex', 'markdown', 'common', 'api'];
const subtabs = { encoding: ['encode', 'url'], common: ['ip', 'dns', 'text'] };

/** 缺失或未知参数回退默认值；不读取正文、草稿等用户数据。 */
export function readToolRoute(href) {
  const url = new URL(href);
  // 兼容此前常用工具集中的接口调用链接，恢复为独立主工具。
  if (url.searchParams.get('tool') === 'common' && url.searchParams.get('subtool') === 'api') return { tool: 'api', subtool: null };
  const tool = tools.includes(url.searchParams.get('tool')) ? url.searchParams.get('tool') : 'json';
  const allowed = subtabs[tool];
  const subtool = allowed ? (allowed.includes(url.searchParams.get('subtool')) ? url.searchParams.get('subtool') : allowed[0]) : null;
  return { tool, subtool };
}

/** 仅更新工具参数，保留其他查询参数和锚点；非集合工具移除不适用的子标签参数。 */
export function writeToolRoute(href, tool, subtool) {
  const url = new URL(href);
  const validTool = tools.includes(tool) ? tool : 'json';
  url.searchParams.set('tool', validTool);
  const allowed = subtabs[validTool];
  if (allowed) url.searchParams.set('subtool', allowed.includes(subtool) ? subtool : allowed[0]);
  else url.searchParams.delete('subtool');
  return url.pathname + url.search + url.hash;
}

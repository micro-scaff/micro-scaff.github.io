/** 文档复制入口共用的项目根目录和 npm 包元数据文件名。 */
import path from "node:path";

export const projectRoot = path.resolve(import.meta.dirname, "../..");

export const readmeFileName = "README.md";
export const packageJsonFileName = "package.json";

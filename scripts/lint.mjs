/**
 * 依次执行三项检查或修复，保留每项诊断，任一失败时返回非零退出码。
 */
import {
  spawnSync
} from "node:child_process";

const fix = process.argv.includes("--fix");

const fixFlag = fix ? " --fix" : "";

// 修复时先展开单行 CSS，避免 Stylelint 仍报告修复前的声明数量。
const formatOptions = fix ? "--write \".vitepress/**/*.css\"" : "--check";

const commands = [
  `prettier ${formatOptions} "**/*.{md,mdx,yaml,yml,html}"`,
  `eslint .${fixFlag}`,
  `stylelint ".vitepress/**/*.{css,vue}"${fixFlag}`
];

for (const command of commands) {
  const result = spawnSync(command, {
    shell: true,
    stdio: "inherit"
  });

  if (result.error) {
    throw result.error;
  }

  if (result.status !== 0) {
    process.exitCode = 1;
  }
}

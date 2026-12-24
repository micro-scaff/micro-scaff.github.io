/**
 * 在隔离的本地仓库运行实际更新脚本，确保有待提交工作时只快进外部仓库。
 * 测试不配置主仓库的推送地址，所有输入均为临时目录中的 Git 仓库。
 */
import assert from "node:assert/strict";
import {
  execFileSync
} from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  test
} from "node:test";

test("准备发布时复用外部仓库并保护本地文件和暂存区", context => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "micro-scaff-update-"));

  context.after(() => {
    fs.rmSync(root, {
      recursive: true,
      force: true
    });
  });
  const site = path.join(root, "site");

  const source = path.join(root, "source");

  const copy = path.join(site, "packages/module");

  const script = path.join(site, "scripts/update-packages.sh");

  /**
   * 在指定目录执行 Git 命令，仅为临时提交传入身份，避免依赖个人配置。
   * @param {string} cwd 临时仓库目录。
   * @param {...string} args Git 子命令和参数。
   * @returns {string} 去掉首尾空白后的命令输出。
   */
  function git(cwd, ...args) {
    return execFileSync("git", [
      "-c",
      "user.name=Test",
      "-c",
      "user.email=test@example.invalid",
      ...args
    ], {
      cwd,
      encoding: "utf8",
      stdio: "pipe"
    }).trim();
  }

  /**
   * 显式指定运行模式，避免宿主 CI 环境干扰本地保护逻辑的验证。
   * @param {boolean} ci 本次是否模拟发布流水线。
   * @returns {void} 无返回值。
   */
  function update(ci) {
    execFileSync("bash", [
      script
    ], {
      cwd: site,
      env: {
        ...process.env,
        CI: String(ci)
      },
      stdio: "pipe"
    });
  }

  git(root, "init", "-b", "main", site);
  git(root, "init", "-b", "main", source);
  git(source, "commit", "--allow-empty", "-m", "初始文档");
  fs.mkdirSync(path.dirname(script));
  fs.copyFileSync("scripts/update-packages.sh", script);
  fs.writeFileSync(path.join(site, ".gitmodules"), `[submodule "packages/module"]\npath = packages/module\nurl = ${source}\n`);
  git(site, "add", ".gitmodules", "scripts");
  git(site, "commit", "-m", "站点初始状态");
  update(true);
  const before = git(site, "rev-parse", "HEAD");

  fs.writeFileSync(path.join(site, "draft.md"), "已有的暂存内容");
  git(site, "add", "draft.md");
  fs.writeFileSync(path.join(copy, "note.md"), "本地笔记");
  git(source, "commit", "--allow-empty", "-m", "更新文档");

  update(false);
  assert.equal(git(copy, "rev-parse", "HEAD"), git(source, "rev-parse", "HEAD"));
  assert.equal(fs.readFileSync(path.join(copy, "note.md"), "utf8"), "本地笔记");
  assert.equal(git(site, "rev-parse", "HEAD"), before);
  assert.equal(git(site, "diff", "--cached", "--name-only"), "draft.md");
  assert.equal(git(site, "show", ":draft.md"), "已有的暂存内容");
});

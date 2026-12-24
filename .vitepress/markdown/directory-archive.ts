/** 使用 Node 内置压缩能力生成可复现的 ZIP 下载文件，浏览器无需加载压缩库。 */
import fs from "node:fs";
import path from "node:path";
import {
  createHash
} from "node:crypto";
import {
  deflateRawSync
} from "node:zlib";

// 每个字节以其索引生成 CRC-32 表项，后续校验只需按字节查表。
const crcTable = Array.from({
  length: 256
}, (_value, index) => {
  let value = index;

  for (let bit = 0; bit < 8; bit++) {
    value = value & 1 ? 0xED_B8_83_20 ^ (value >>> 1) : value >>> 1;
  }

  return value >>> 0;
});

/**
 * 计算文件原始字节的 CRC-32，写入 ZIP 本地文件头和中央目录。
 * @param data 压缩前的文件内容，目录为空缓冲区。
 * @returns ZIP 使用的无符号 32 位校验和。
 */
function crc32(data: Buffer): number {
  let value = 0xFF_FF_FF_FF;

  for (const byte of data) {
    value = crcTable[(value ^ byte) & 255] ^ (value >>> 8);
  }

  return (value ^ 0xFF_FF_FF_FF) >>> 0;
}

/**
 * 将被引用的整个目录打包，保留根目录、隐藏文件、二进制内容和空目录。
 * 符号链接不跟随，避免意外打包引用目录以外的内容或形成循环。
 * 使用内容哈希命名，文件更新后下载地址同步更新，也避免同名目录互相覆盖。
 * @param directory 待归档的目录绝对路径。
 * @param outputRoot 存放 ZIP 的静态资源目录。
 * @returns 指向归档的站内地址，同一份内容重复构建时复用已有文件。
 */
export function createDirectoryArchive(directory: string, outputRoot: string): string {
  const entries: Array<{
    name: string;
    data: Buffer;
  }> = [];

  const parent = path.dirname(directory);

  /**
   * 按固定的 UTF-16 字典序递归收集目录和文件，避免构建机区域设置影响文件哈希。
   * @param current 当前目录项的完整路径。
   * @returns {void} 无返回值。
   */
  function collect(current: string): void {
    const name = path.relative(parent, current).replaceAll("\\", "/");

    const stat = fs.lstatSync(current);

    if (stat.isDirectory()) {
      entries.push({
        name: `${name}/`,
        data: Buffer.alloc(0)
      });

      const children = fs.readdirSync(current).toSorted((left, right) => {
        if (left === right) {
          return 0;
        }

        return left < right ? -1 : 1;
      });

      for (const child of children) {
        collect(path.join(current, child));
      }
    } else if (stat.isFile()) {
      entries.push({
        name,
        data: fs.readFileSync(current)
      });
    }
  }

  collect(directory);

  // ZIP 由每个文件的本地头及压缩内容、中央目录索引、结束记录三部分组成。
  const localParts: Buffer[] = [];

  const centralParts: Buffer[] = [];

  let offset = 0;

  let centralSize = 0;

  for (const entry of entries) {
    const name = Buffer.from(entry.name, "utf8");

    const compressed = deflateRawSync(entry.data);

    // 本实现使用标准 ZIP；过大附件明确报错，避免输出无法解压的归档。
    if (entries.length > 65_535 || name.length > 65_535 || entry.data.length > 0xFF_FF_FF_FF || offset + compressed.length + name.length + 30 > 0xFF_FF_FF_FF) {
      throw new Error(`目录超出标准 ZIP 容量：${directory}`);
    }

    const checksum = crc32(entry.data);

    // 本地文件头记录 CRC、压缩前后长度、文件名长度，后接文件名和压缩内容。
    const local = Buffer.alloc(30);

    local.writeUInt32LE(0x04_03_4B_50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0x8_00, 6); // UTF-8 文件名，避免中文路径解压乱码。
    local.writeUInt16LE(8, 8); // Deflate 压缩。
    local.writeUInt16LE(33, 12); // 固定日期 1980-01-01，使相同内容生成相同归档。
    local.writeUInt32LE(checksum, 14);
    local.writeUInt32LE(compressed.length, 18);
    local.writeUInt32LE(entry.data.length, 22);
    local.writeUInt16LE(name.length, 26);
    localParts.push(local, name, compressed);

    // 中央目录保存对应本地文件头的偏移量，供解压器快速定位文件。
    const central = Buffer.alloc(46);

    central.writeUInt32LE(0x02_01_4B_50, 0);
    central.writeUInt16LE(20, 4);
    local.copy(central, 6, 4, 30);
    central.writeUInt32LE(entry.name.endsWith("/") ? 16 : 0, 38);
    central.writeUInt32LE(offset, 42);
    centralParts.push(central, name);
    centralSize += central.length + name.length;
    offset += local.length + name.length + compressed.length;
  }

  // 结束记录指明文件数量和中央目录位置；ZIP64 不在此实现范围内。
  if (centralSize > 0xFF_FF_FF_FF) {
    throw new Error(`目录超出标准 ZIP 容量：${directory}`);
  }

  const end = Buffer.alloc(22);

  end.writeUInt32LE(0x06_05_4B_50, 0);
  end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(centralSize, 12);
  end.writeUInt32LE(offset, 16);
  const archive = Buffer.concat([
    ...localParts,
    ...centralParts,
    end
  ]);

  const filename = `${createHash("sha256").update(archive).digest("hex")}.zip`;

  fs.mkdirSync(outputRoot, {
    recursive: true
  });

  // 相同内容无需反复写入，避免开发服务因相同 ZIP 更新再次触发刷新。
  const target = path.join(outputRoot, filename);

  if (!fs.existsSync(target)) {
    fs.writeFileSync(target, archive);
  }

  return `/attachment-archives/${filename}`;
}

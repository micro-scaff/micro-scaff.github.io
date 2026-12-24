/** 图片计数历史的轻量列表、完整记录和存储接口。 */
import type {
  ICountSummary
} from "./utils/object-count.ts";

/** 列表仅读取缩略图和摘要，时间使用 Unix 毫秒时间戳。 */
interface ICountHistoryItem {
  id: string;
  fileName: string;
  createdAt: number;
  updatedAt: number;
  count: number;
  groupCount: number;
  thumbnail: Blob;
  revision: number;
}

/** 打开历史记录时再读取图片和计数框，保留生成结果时的算法版本。 */
interface ICountHistory extends ICountHistoryItem {
  image: Blob;
  imageWidth: number;
  imageHeight: number;
  result: ICountSummary;
  algorithmVersion: string;
}

/** 复合游标与更新时间索引一一对应，相同时间戳下仍可稳定翻页。 */
type TCountHistoryCursor = Pick<ICountHistoryItem, "updatedAt" | "id">;

interface ICountHistoryPage {
  items: ICountHistoryItem[];
  total: number;
}

/** 计数工作区只依赖此接口，不直接操作浏览器存储。 */
interface ICountHistoryRepository {

  /**
   * 保存完整记录，同一标识的重试更新原记录。
   * @param record 要保存的图片与计数结果。
   * @returns 事务提交后完成。
   */
  save(record: ICountHistory): Promise<void>;

  /**
   * 取回完整的历史记录。
   * @param id 记录标识。
   * @returns 图片及其计数结果，记录不存在时返回 null。
   */
  get(id: string): Promise<ICountHistory | null>;

  /**
   * 读取最近更新的历史摘要。
   * @param limit 最多返回的条数，零表示仅统计总数。
   * @param before 上一页最后一条记录的更新时间和标识，省略时从最新记录开始。
   * @returns 按更新时间和标识倒序排列的本页摘要与全部记录总数。
   */
  list(limit: number, before?: TCountHistoryCursor): Promise<ICountHistoryPage>;

  /**
   * 同时移除一条记录的摘要和详情。
   * @param id 待删除的记录标识。
   * @returns 删除事务提交后完成。
   */
  remove(id: string): Promise<void>;

  /**
   * 本地空间不足时，移除最近识别时间最早的另一条记录。
   * @param incoming 正在保存的记录，保留同一标识的原记录及更新的记录。
   * @returns 已移除一条时返回 true，没有可替换的历史时返回 false。
   */
  removeOldest(incoming: TCountHistoryCursor): Promise<boolean>;

  /**
   * 清空全部图片计数历史。
   * @returns 清空事务提交后完成。
   */
  clear(): Promise<void>;
}

export type {
  ICountHistory, ICountHistoryItem, ICountHistoryPage, ICountHistoryRepository, TCountHistoryCursor
};

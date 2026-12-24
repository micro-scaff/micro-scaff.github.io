/** 维护导航下拉菜单的外部资料和联系方式。 */
import type {
  DefaultTheme
} from "vitepress";

const externalLinkItems = [
  {
    text: "前端学习与面试笔记",
    link: "https://liyangting.github.io/share-files/"
  },
  {
    text: "掘金",
    link: "https://juejin.im/user/3465273327490062/posts"
  },
  {
    text: "NPM",
    link: "https://www.npmjs.com/~not-have-warehouse"
  },
  {
    text: "CSDN",
    link: "https://blog.csdn.net/qq_45669178"
  },
  {
    text: "学习 Demo",
    link: "https://github.com/Not-have/demo/"
  },
  {
    text: "联系邮箱",
    link: "mailto:2233792530@qq.com"
  }
];

/**
 * 顶部导航中的外部链接集合。
 *
 * @returns 使用纯文本标题且隐藏链接图标的导航分组。
 */
export default function menuExternalLink(): DefaultTheme.NavItemWithChildren {
  return {

    // 折叠菜单和桌面菜单共用纯文本标题，避免窄屏更多菜单展示 HTML 标签。
    text: "外部链接",
    items: externalLinkItems.map(item => {
      return {
        text: item.text,
        link: item.link,
        noIcon: true
      };
    })
  };
}

import { App, PluginSettingTab, Setting } from "obsidian";
import type ZhihuFavoritesPlugin from "./main";
import { ZhihuQrLoginModal } from "./qr-login";

export class ZhihuSettingTab extends PluginSettingTab {
  constructor(app: App, private readonly plugin: ZhihuFavoritesPlugin) {
    super(app, plugin);
  }

  display(): void {
    const { containerEl } = this;
    containerEl.empty();
    containerEl.createEl("h2", { text: "知乎收藏同步" });
    containerEl.createEl("p", {
      text: "Cookie 仅保存在当前 Obsidian 仓库的插件数据中，并只发送给 zhihu.com。请勿分享 data.json。",
      cls: "setting-item-description"
    });

    new Setting(containerEl)
      .setName("扫码登录")
      .setDesc(this.plugin.settings.cookie ? "当前已保存登录状态；可重新扫码刷新。" : "使用知乎 App 扫码登录，无需手动复制 Cookie。")
      .addButton((button) => button
        .setButtonText(this.plugin.settings.cookie ? "重新扫码登录" : "扫码登录")
        .setCta()
        .onClick(() => {
          new ZhihuQrLoginModal(this.app, async (cookie) => {
            this.plugin.settings.cookie = cookie;
            await this.plugin.saveSettings();
            this.display();
          }).open();
        }));

    new Setting(containerEl)
      .setName("收藏夹 ID")
      .setDesc("收藏夹网址末尾的数字，例如 https://www.zhihu.com/collection/123456789 中的 123456789。")
      .addText((text) => text
        .setPlaceholder("123456789")
        .setValue(this.plugin.settings.collectionId)
        .onChange(async (value) => { this.plugin.settings.collectionId = extractCollectionId(value); await this.plugin.saveSettings(); }));

    new Setting(containerEl)
      .setName("知乎 Cookie")
      .setDesc("扫码登录会自动填写；也可从浏览器开发者工具 Network 请求头中手动复制。Cookie 失效后需要重新登录。")
      .addTextArea((text) => {
        text.setPlaceholder("z_c0=...; d_c0=...")
          .setValue(this.plugin.settings.cookie)
          .onChange(async (value) => { this.plugin.settings.cookie = value.trim(); await this.plugin.saveSettings(); });
        text.inputEl.rows = 4;
        text.inputEl.style.width = "100%";
      });

    new Setting(containerEl)
      .setName("保存目录")
      .setDesc("相对于当前 Obsidian 仓库根目录。")
      .addText((text) => text
        .setPlaceholder("知乎收藏")
        .setValue(this.plugin.settings.outputFolder)
        .onChange(async (value) => { this.plugin.settings.outputFolder = value.trim() || "知乎收藏"; await this.plugin.saveSettings(); }));

    new Setting(containerEl)
      .setName("下载图片")
      .setDesc("将正文图片保存到收藏目录的 assets 子目录，避免外链失效。")
      .addToggle((toggle) => toggle
        .setValue(this.plugin.settings.downloadImages)
        .onChange(async (value) => { this.plugin.settings.downloadImages = value; await this.plugin.saveSettings(); }));

    new Setting(containerEl)
      .setName("更新已有笔记")
      .setDesc("开启后再次同步会覆盖同一知乎内容对应的笔记；关闭后会跳过。")
      .addToggle((toggle) => toggle
        .setValue(this.plugin.settings.updateExisting)
        .onChange(async (value) => { this.plugin.settings.updateExisting = value; await this.plugin.saveSettings(); }));

    new Setting(containerEl)
      .setName("每页数量")
      .setDesc("知乎接口每次请求的条目数，推荐 20。")
      .addText((text) => text
        .setValue(String(this.plugin.settings.pageSize))
        .onChange(async (value) => {
          const parsed = Number.parseInt(value, 10);
          if (Number.isFinite(parsed)) this.plugin.settings.pageSize = Math.max(1, Math.min(50, parsed));
          await this.plugin.saveSettings();
        }));
  }
}

function extractCollectionId(value: string): string {
  return value.trim().match(/(?:collection\/)?(\d+)/)?.[1] ?? value.trim();
}

import { Notice, Plugin } from "obsidian";
import { ZhihuSettingTab } from "./settings";
import { ZhihuSyncService } from "./sync";
import type { ZhihuSyncSettings } from "./types";

const DEFAULT_SETTINGS: ZhihuSyncSettings = {
  collectionId: "",
  cookie: "",
  outputFolder: "知乎收藏",
  downloadImages: true,
  updateExisting: true,
  pageSize: 20
};

export default class ZhihuFavoritesPlugin extends Plugin {
  settings: ZhihuSyncSettings = DEFAULT_SETTINGS;
  private syncing = false;

  async onload(): Promise<void> {
    await this.loadSettings();
    this.addSettingTab(new ZhihuSettingTab(this.app, this));
    this.addCommand({
      id: "sync-zhihu-favorites",
      name: "同步知乎收藏夹",
      callback: () => void this.runSync()
    });
    this.addRibbonIcon("download", "同步知乎收藏夹", () => void this.runSync());
  }

  async loadSettings(): Promise<void> {
    this.settings = Object.assign({}, DEFAULT_SETTINGS, await this.loadData());
  }

  async saveSettings(): Promise<void> {
    await this.saveData(this.settings);
  }

  private async runSync(): Promise<void> {
    if (this.syncing) {
      new Notice("知乎收藏夹正在同步中。", 3000);
      return;
    }
    if (!/^\d+$/.test(this.settings.collectionId)) {
      new Notice("请先在插件设置中填写有效的知乎收藏夹 ID。", 5000);
      return;
    }
    if (!this.settings.cookie) {
      new Notice("请先在插件设置中填写知乎 Cookie。", 5000);
      return;
    }

    this.syncing = true;
    const progress = new Notice("正在同步知乎收藏夹…", 0);
    try {
      const service = new ZhihuSyncService(this.app.vault, this.settings);
      const result = await service.sync((message) => progress.setMessage(message));
      progress.hide();
      new Notice(`知乎同步完成：新增 ${result.created}，更新 ${result.updated}，跳过 ${result.skipped}，失败 ${result.failed}。`, 10000);
    } catch (error) {
      progress.hide();
      const message = error instanceof Error ? error.message : String(error);
      console.error("Zhihu Favorites Sync failed", error);
      new Notice(`知乎同步失败：${message}`, 10000);
    } finally {
      this.syncing = false;
    }
  }
}

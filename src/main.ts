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
  pageSize: 20,
  aiClassification: false,
  aiProvider: "deepseek",
  aiProtocol: "openai",
  aiApiKey: "",
  aiBaseUrl: "https://api.deepseek.com",
  aiModel: "deepseek-v4-flash",
  aiCategories: "技术与编程, 职场与商业, 个人成长, 心理与关系, 社会与文化, 历史与政治, 科学与健康, 教育, 财经与投资, 生活方式, 文学与艺术, 其他",
  reclassifyOnSync: false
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
    const loaded = (await this.loadData()) as Partial<ZhihuSyncSettings> & { openAiApiKey?: string; openAiModel?: string } | null;
    this.settings = Object.assign({}, DEFAULT_SETTINGS, loaded || {});
    if (!this.settings.aiApiKey && loaded?.openAiApiKey) this.settings.aiApiKey = loaded.openAiApiKey;
    if (loaded?.openAiModel && !loaded.aiModel) {
      this.settings.aiProvider = "openai";
      this.settings.aiProtocol = "openai";
      this.settings.aiBaseUrl = "https://api.openai.com/v1";
      this.settings.aiModel = loaded.openAiModel;
    }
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
    if (this.settings.aiClassification && !this.settings.aiApiKey.trim()) {
      new Notice("已启用 AI 自动分类，请先填写 AI 服务 API Key。", 5000);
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

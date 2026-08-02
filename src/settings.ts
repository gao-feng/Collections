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

    containerEl.createEl("h3", { text: "AI 自动分类" });
    new Setting(containerEl)
      .setName("启用 AI 自动分类")
      .setDesc("根据标题和全文生成分类、标签和摘要，并保存到分类子目录。调用 API 会产生费用。")
      .addToggle((toggle) => toggle
        .setValue(this.plugin.settings.aiClassification)
        .onChange(async (value) => { this.plugin.settings.aiClassification = value; await this.plugin.saveSettings(); }));

    new Setting(containerEl)
      .setName("AI 服务商")
      .setDesc("选择预设后会自动填写协议、Base URL 和模型，仍可继续手动修改。")
      .addDropdown((dropdown) => dropdown
        .addOptions({
          deepseek: "DeepSeek",
          minimax: "MiniMax",
          openai: "OpenAI",
          anthropic: "Anthropic",
          custom: "自定义"
        })
        .setValue(this.plugin.settings.aiProvider)
        .onChange(async (value) => {
          applyProviderPreset(this.plugin.settings, value as typeof this.plugin.settings.aiProvider);
          await this.plugin.saveSettings();
          this.display();
        }));

    new Setting(containerEl)
      .setName("兼容协议")
      .setDesc("OpenAI 使用 Chat Completions；Anthropic 使用 Messages API。")
      .addDropdown((dropdown) => dropdown
        .addOptions({ openai: "OpenAI 兼容", anthropic: "Anthropic 兼容" })
        .setValue(this.plugin.settings.aiProtocol)
        .onChange(async (value) => {
          this.plugin.settings.aiProtocol = value as "openai" | "anthropic";
          this.plugin.settings.aiProvider = "custom";
          await this.plugin.saveSettings();
        }));

    new Setting(containerEl)
      .setName("Base URL")
      .setDesc("可填写服务根地址、/v1 地址或完整的 chat/completions、messages 地址。")
      .addText((text) => text
        .setValue(this.plugin.settings.aiBaseUrl)
        .onChange(async (value) => {
          this.plugin.settings.aiBaseUrl = value.trim();
          await this.plugin.saveSettings();
        }));

    new Setting(containerEl)
      .setName("API Key")
      .setDesc("仅保存在当前 Vault 的插件 data.json 中，并只发送到上方 Base URL。请勿分享该文件。")
      .addText((text) => {
        text.setPlaceholder("sk-...")
          .setValue(this.plugin.settings.aiApiKey)
          .onChange(async (value) => { this.plugin.settings.aiApiKey = value.trim(); await this.plugin.saveSettings(); });
        text.inputEl.type = "password";
      });

    new Setting(containerEl)
      .setName("分类模型")
      .setDesc("模型名由服务商决定，例如 deepseek-v4-flash、MiniMax-M2.7、gpt-5.6-luna。")
      .addText((text) => text
        .setValue(this.plugin.settings.aiModel)
        .onChange(async (value) => { this.plugin.settings.aiModel = value.trim(); await this.plugin.saveSettings(); }));

    new Setting(containerEl)
      .setName("可选分类")
      .setDesc("使用逗号或换行分隔。AI 必须从这些分类中选择一个。")
      .addTextArea((text) => {
        text.setValue(this.plugin.settings.aiCategories)
          .onChange(async (value) => { this.plugin.settings.aiCategories = value; await this.plugin.saveSettings(); });
        text.inputEl.rows = 5;
        text.inputEl.style.width = "100%";
      });

    new Setting(containerEl)
      .setName("每次同步重新分类")
      .setDesc("关闭时复用笔记中的 ai_category，避免重复调用 API；开启后每次重新分析。")
      .addToggle((toggle) => toggle
        .setValue(this.plugin.settings.reclassifyOnSync)
        .onChange(async (value) => { this.plugin.settings.reclassifyOnSync = value; await this.plugin.saveSettings(); }));
  }
}

function extractCollectionId(value: string): string {
  return value.trim().match(/(?:collection\/)?(\d+)/)?.[1] ?? value.trim();
}

function applyProviderPreset(settings: ZhihuFavoritesPlugin["settings"], provider: ZhihuFavoritesPlugin["settings"]["aiProvider"]): void {
  settings.aiProvider = provider;
  const presets = {
    deepseek: { protocol: "openai" as const, baseUrl: "https://api.deepseek.com", model: "deepseek-v4-flash" },
    minimax: { protocol: "openai" as const, baseUrl: "https://api.minimaxi.com/v1", model: "MiniMax-M2.7" },
    openai: { protocol: "openai" as const, baseUrl: "https://api.openai.com/v1", model: "gpt-5.6-luna" },
    anthropic: { protocol: "anthropic" as const, baseUrl: "https://api.anthropic.com", model: "claude-sonnet-5" }
  };
  if (provider === "custom") return;
  const preset = presets[provider];
  settings.aiProtocol = preset.protocol;
  settings.aiBaseUrl = preset.baseUrl;
  settings.aiModel = preset.model;
}

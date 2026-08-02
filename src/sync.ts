import { normalizePath, TFile, TFolder, Vault } from "obsidian";
import { contentTitle, safeFilename, toMarkdown } from "./markdown";
import type { SyncResult, ZhihuContent, ZhihuSyncSettings } from "./types";
import { ZhihuApi } from "./zhihu-api";
import { AiClassifier } from "./ai-classifier";
import type { AiClassification } from "./types";

export class ZhihuSyncService {
  constructor(private readonly vault: Vault, private readonly settings: ZhihuSyncSettings) {}

  async sync(onProgress?: (message: string) => void): Promise<SyncResult> {
    const result: SyncResult = { created: 0, updated: 0, skipped: 0, failed: 0 };
    const api = new ZhihuApi(this.settings.cookie);
    const root = normalizePath(this.settings.outputFolder || "知乎收藏");
    await this.ensureFolder(root);
    const items = await api.getAllCollectionContents(
      this.settings.collectionId,
      this.settings.pageSize,
      (loaded, total) => onProgress?.(`正在读取收藏夹：${loaded}${total ? `/${total}` : ""}`)
    );

    for (let index = 0; index < items.length; index++) {
      const item = items[index];
      onProgress?.(`正在导入 ${index + 1}/${items.length}：${contentTitle(item)}`);
      try {
        await this.saveItem(api, root, item, result);
      } catch (error) {
        console.error("Zhihu Favorites Sync: item failed", item.id, error);
        result.failed++;
      }
    }
    return result;
  }

  private async saveItem(api: ZhihuApi, root: string, item: ZhihuContent, result: SyncResult): Promise<void> {
    const filename = `${safeFilename(contentTitle(item))} [zhihu-${item.type}-${item.id}].md`;
    const suffix = ` [zhihu-${item.type}-${item.id}].md`;
    const folder = this.vault.getAbstractFileByPath(root);
    const existing = folder instanceof TFolder ? findByStableId(folder, suffix) : undefined;
    if (existing && !this.settings.updateExisting) {
      result.skipped++;
      return;
    }

    const fullItem = await api.getFullContent(item);
    let classification: AiClassification | undefined;
    if (this.settings.aiClassification) {
      classification = existing && !this.settings.reclassifyOnSync
        ? await this.readCachedClassification(existing)
        : undefined;
      classification ??= await new AiClassifier(this.settings).classify(fullItem);
    }
    const targetFolder = classification
      ? normalizePath(`${root}/${safeFilename(classification.category)}`)
      : root;
    await this.ensureFolder(targetFolder);
    const targetPath = normalizePath(`${targetFolder}/${existing?.name || filename}`);
    if (existing && existing.path !== targetPath) {
      const collision = this.vault.getAbstractFileByPath(targetPath);
      if (collision && collision !== existing) throw new Error(`分类目标文件已存在：${targetPath}`);
      await this.vault.rename(existing, targetPath);
    }

    let markdown = toMarkdown(fullItem, classification);
    if (this.settings.downloadImages) markdown = await this.localizeImages(api, root, fullItem, markdown);
    if (existing) {
      await this.vault.process(existing, () => markdown);
      result.updated++;
    } else {
      await this.vault.create(targetPath, markdown);
      result.created++;
    }
  }

  private async readCachedClassification(file: TFile): Promise<AiClassification | undefined> {
    const markdown = await this.vault.cachedRead(file);
    const frontmatter = markdown.match(/^---\n([\s\S]*?)\n---/)?.[1];
    if (!frontmatter) return undefined;
    const category = parseYamlString(frontmatter.match(/^ai_category:\s*(.+)$/m)?.[1]);
    const summary = parseYamlString(frontmatter.match(/^ai_summary:\s*(.+)$/m)?.[1]);
    if (!category || !summary) return undefined;
    const tagsBlock = frontmatter.match(/^tags:\s*\n((?:\s+-.*\n?)*)/m)?.[1] || "";
    const tags = [...tagsBlock.matchAll(/^\s+-\s+(.+)$/gm)]
      .map((match) => parseYamlString(match[1]))
      .filter((tag): tag is string => Boolean(tag && tag !== "知乎收藏"));
    return { category, summary, tags };
  }

  private async localizeImages(api: ZhihuApi, root: string, item: ZhihuContent, markdown: string): Promise<string> {
    const matches = [...markdown.matchAll(/!\[([^\]]*)\]\((https?:\/\/[^)\s]+)(?:\s+"[^"]*")?\)/g)];
    if (!matches.length) return markdown;
    const assetFolder = normalizePath(`${root}/assets/${item.type}-${item.id}`);
    await this.ensureFolder(assetFolder);
    let output = markdown;
    for (let index = 0; index < matches.length; index++) {
      const [whole, alt, url] = matches[index];
      try {
        const extension = imageExtension(url);
        const imagePath = normalizePath(`${assetFolder}/${String(index + 1).padStart(3, "0")}.${extension}`);
        if (!this.vault.getAbstractFileByPath(imagePath)) {
          await this.vault.createBinary(imagePath, await api.download(url));
        }
        output = output.replace(whole, `![${alt}](${encodeURI(imagePath)})`);
      } catch (error) {
        console.warn("Zhihu Favorites Sync: image failed", url, error);
      }
    }
    return output;
  }

  private async ensureFolder(path: string): Promise<void> {
    const parts = normalizePath(path).split("/");
    let current = "";
    for (const part of parts) {
      current = current ? `${current}/${part}` : part;
      if (!this.vault.getAbstractFileByPath(current)) await this.vault.createFolder(current);
    }
  }
}

function findByStableId(folder: TFolder, suffix: string): TFile | undefined {
  for (const child of folder.children) {
    if (child instanceof TFile && child.name.endsWith(suffix)) return child;
    if (child instanceof TFolder) {
      const nested = findByStableId(child, suffix);
      if (nested) return nested;
    }
  }
  return undefined;
}

function parseYamlString(value?: string): string | undefined {
  if (!value) return undefined;
  const trimmed = value.trim();
  if (trimmed.startsWith('"')) {
    try { return JSON.parse(trimmed) as string; } catch { return undefined; }
  }
  return trimmed;
}

function imageExtension(url: string): string {
  const match = url.split("?")[0].match(/\.([a-zA-Z0-9]{2,5})$/);
  const ext = match?.[1]?.toLowerCase();
  return ext && ["jpg", "jpeg", "png", "gif", "webp", "svg"].includes(ext) ? ext : "jpg";
}

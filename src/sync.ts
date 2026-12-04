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

    const localIndex = await this.buildLocalIndex(root);

    const items = await api.getAllCollectionContents(
      this.settings.collectionId,
      this.settings.pageSize,
      (loaded, total) => onProgress?.(`正在读取收藏夹：${loaded}${total ? `/${total}` : ""}`)
    );

    for (let index = 0; index < items.length; index++) {
      const item = items[index];
      onProgress?.(`正在导入 ${index + 1}/${items.length}：${contentTitle(item)}`);
      try {
        await this.saveItem(api, root, localIndex, item, result);
      } catch (error) {
        console.error("Zhihu Favorites Sync: item failed", item.id, error);
        result.failed++;
      }
    }
    return result;
  }

  private async buildLocalIndex(root: string): Promise<Map<string, TFile>> {
    const index = new Map<string, TFile>();
    const folder = this.vault.getAbstractFileByPath(root);
    if (folder instanceof TFolder) collectNotes(folder, index);
    return index;
  }

  private async saveItem(
    api: ZhihuApi,
    root: string,
    localIndex: Map<string, TFile>,
    item: ZhihuContent,
    result: SyncResult
  ): Promise<void> {
    const stableKey = `${item.type}-${item.id}`;
    const filename = `${safeFilename(contentTitle(item))} [zhihu-${stableKey}].md`;
    const existing = localIndex.get(stableKey);

    if (existing && !this.settings.updateExisting) {
      result.skipped++;
      return;
    }

    if (existing && !this.shouldReclassify() && await this.isContentUnchanged(item, existing)) {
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

  private shouldReclassify(): boolean {
    return Boolean(this.settings.aiClassification && this.settings.reclassifyOnSync);
  }

  private async isContentUnchanged(item: ZhihuContent, file: TFile): Promise<boolean> {
    if (typeof item.updated_time !== "number") return false;
    const remoteMs = item.updated_time * 1000;
    const markdown = await this.vault.cachedRead(file);
    const frontmatter = markdown.match(/^---\n([\s\S]*?)\n---/)?.[1];
    const raw = frontmatter ? parseYamlString(frontmatter.match(/^updated:\s*(.+)$/m)?.[1]) : undefined;
    if (!raw) return false;
    const localMs = Date.parse(raw);
    return Number.isFinite(localMs) && remoteMs <= localMs;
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
    const byUrl = new Map<string, string>();
    for (const [whole, alt, url] of matches) {
      try {
        const localized = byUrl.get(url);
        if (localized) {
          output = output.replace(whole, "");
          continue;
        }
        const extension = imageExtension(url);
        const imagePath = normalizePath(`${assetFolder}/${imageKey(url)}.${extension}`);
        if (!this.vault.getAbstractFileByPath(imagePath)) {
          await this.vault.createBinary(imagePath, await api.download(url));
        }
        byUrl.set(url, imagePath);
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

function collectNotes(folder: TFolder, index: Map<string, TFile>): void {
  for (const child of folder.children) {
    if (child instanceof TFile && child.extension === "md") {
      const match = child.name.match(/\[zhihu-([a-z]+)-(\d+)\]\.md$/);
      if (match) index.set(`${match[1]}-${match[2]}`, child);
    } else if (child instanceof TFolder) {
      collectNotes(child, index);
    }
  }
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

function imageKey(url: string): string {
  // 去掉 query / hash，避免同一张图因 ?source=... 被当成两张
  const normalized = url.split("?")[0].split("#")[0];
  let h1 = 2166136261; // FNV-1a
  let h2 = 5381; // djb2
  for (let i = 0; i < normalized.length; i++) {
    const c = normalized.charCodeAt(i);
    h1 ^= c;
    h1 = Math.imul(h1, 16777619) >>> 0;
    h2 = (Math.imul(h2, 33) + c) >>> 0;
  }
  return (h1.toString(16).padStart(8, "0") + h2.toString(16).padStart(8, "0")).slice(0, 16);
}

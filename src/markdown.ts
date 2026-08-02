import TurndownService from "turndown";
import type { AiClassification, ZhihuContent } from "./types";

const turndown = new TurndownService({
  headingStyle: "atx",
  bulletListMarker: "-",
  codeBlockStyle: "fenced",
  emDelimiter: "*"
});

turndown.addRule("lazyImages", {
  filter: "img",
  replacement: (_content, node) => {
    const element = node as HTMLImageElement;
    const src = element.getAttribute("data-original") || element.getAttribute("data-actualsrc") || element.src;
    const alt = element.alt || "image";
    return src ? `![${alt}](${src})` : "";
  }
});

export function contentTitle(item: ZhihuContent): string {
  return cleanText(item.question?.title || item.title || item.excerpt || `${item.type}-${item.id}`).slice(0, 120);
}

export function sourceUrl(item: ZhihuContent): string {
  if (item.type === "answer" && item.question?.id) {
    return `https://www.zhihu.com/question/${item.question.id}/answer/${item.id}`;
  }
  if (item.type === "article") return `https://zhuanlan.zhihu.com/p/${item.id}`;
  if (item.url?.startsWith("http")) return item.url;
  return `https://www.zhihu.com/${item.type}/${item.id}`;
}

export function toMarkdown(item: ZhihuContent, classification?: AiClassification): string {
  const title = contentTitle(item);
  const author = cleanText(item.author?.name || "未知作者");
  const body = item.content ? turndown.turndown(item.content) : (item.excerpt || "");
  const created = formatTimestamp(item.created_time);
  const updated = formatTimestamp(item.updated_time);
  const frontmatter = [
    "---",
    `title: ${yamlString(title)}`,
    `author: ${yamlString(author)}`,
    `source: ${yamlString(sourceUrl(item))}`,
    `zhihu_id: ${yamlString(String(item.id))}`,
    `zhihu_type: ${yamlString(item.type)}`,
    classification ? `ai_category: ${yamlString(classification.category)}` : "",
    classification ? `ai_summary: ${yamlString(classification.summary)}` : "",
    created ? `created: ${created}` : "",
    updated ? `updated: ${updated}` : "",
    "tags:",
    "  - 知乎收藏",
    ...(classification?.tags || []).map((tag) => `  - ${yamlString(tag)}`),
    "---"
  ].filter(Boolean).join("\n");
  return `${frontmatter}\n\n# ${title}\n\n> 作者：${author} · [查看知乎原文](${sourceUrl(item)})\n\n${body.trim()}\n`;
}

export function safeFilename(value: string): string {
  return value.replace(/[\\/:*?"<>|#^[\]]/g, "-").replace(/\s+/g, " ").replace(/\.+$/g, "").trim() || "未命名";
}

function cleanText(value: string): string {
  return value.replace(/<[^>]+>/g, " ").replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/\s+/g, " ").trim();
}

function yamlString(value: string): string {
  return JSON.stringify(value);
}

function formatTimestamp(value?: number): string {
  if (!value) return "";
  return new Date(value * 1000).toISOString();
}

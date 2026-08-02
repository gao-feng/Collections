import { requestUrl } from "obsidian";
import type { AiClassification, ZhihuContent, ZhihuSyncSettings } from "./types";
import { contentTitle } from "./markdown";

interface OpenAiChatResult {
  choices?: Array<{ message?: { content?: string } }>;
  error?: { message?: string };
}

interface AnthropicResult {
  content?: Array<{ type?: string; text?: string }>;
  error?: { message?: string };
}

export class AiClassifier {
  constructor(private readonly settings: ZhihuSyncSettings) {}

  async classify(item: ZhihuContent): Promise<AiClassification> {
    const categories = parseCategories(this.settings.aiCategories);
    if (!this.settings.aiApiKey.trim()) throw new Error("尚未配置 AI 服务 API Key。");
    if (!this.settings.aiBaseUrl.trim()) throw new Error("尚未配置 AI 服务 Base URL。");
    if (!this.settings.aiModel.trim()) throw new Error("尚未配置分类模型。");
    const plainText = htmlToPlainText(item.content || item.excerpt || "").slice(0, 16_000);
    const systemPrompt = "你是中文知识库整理助手。只输出合法 JSON，不要输出 Markdown 代码块或解释。JSON 格式必须是：{\"category\":\"分类\",\"tags\":[\"标签\"],\"summary\":\"摘要\"}。根据标题、作者和正文选择最匹配的一个分类，生成1到5个简洁中文标签和一句不超过60字的摘要。分类必须来自给定列表，不要创造新分类。";
    const userPrompt = `可选分类：${categories.join("、")}\n标题：${contentTitle(item)}\n作者：${item.author?.name || "未知"}\n内容：\n${plainText}`;
    const text = this.settings.aiProtocol === "anthropic"
      ? await this.requestAnthropic(systemPrompt, userPrompt)
      : await this.requestOpenAi(systemPrompt, userPrompt);
    const result = parseJsonResult(text);
    if (!categories.includes(result.category) || !Array.isArray(result.tags) || !result.summary) {
      throw new Error("AI 分类结果格式不正确。");
    }
    return {
      category: result.category,
      tags: result.tags.map(cleanLabel).filter(Boolean).slice(0, 5),
      summary: result.summary.trim().slice(0, 200)
    };
  }

  private async requestOpenAi(systemPrompt: string, userPrompt: string): Promise<string> {
    const response = await requestUrl({
      url: endpointUrl(this.settings.aiBaseUrl, "openai"),
      method: "POST",
      headers: {
        Authorization: `Bearer ${this.settings.aiApiKey.trim()}`,
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        model: this.settings.aiModel.trim(),
        messages: [
          { role: "system", content: systemPrompt },
          { role: "user", content: userPrompt }
        ],
        response_format: { type: "json_object" },
        max_tokens: 800,
        stream: false
      }),
      throw: false
    });
    const data = response.json as OpenAiChatResult;
    if (response.status < 200 || response.status >= 300) {
      throw new Error(`AI 分类请求失败（HTTP ${response.status}）：${data.error?.message || "未知错误"}`);
    }
    const text = data.choices?.[0]?.message?.content;
    if (!text) throw new Error("AI 分类响应中没有结构化结果。");
    return text;
  }

  private async requestAnthropic(systemPrompt: string, userPrompt: string): Promise<string> {
    const response = await requestUrl({
      url: endpointUrl(this.settings.aiBaseUrl, "anthropic"),
      method: "POST",
      headers: {
        "x-api-key": this.settings.aiApiKey.trim(),
        Authorization: `Bearer ${this.settings.aiApiKey.trim()}`,
        "anthropic-version": "2023-06-01",
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        model: this.settings.aiModel.trim(),
        system: systemPrompt,
        messages: [{ role: "user", content: userPrompt }],
        max_tokens: 800,
        stream: false
      }),
      throw: false
    });
    const data = response.json as AnthropicResult;
    if (response.status < 200 || response.status >= 300) {
      throw new Error(`AI 分类请求失败（HTTP ${response.status}）：${data.error?.message || "未知错误"}`);
    }
    const text = data.content?.find((content) => content.type === "text")?.text;
    if (!text) throw new Error("AI 分类响应中没有文本结果。");
    return text;
  }
}

export function parseCategories(value: string): string[] {
  const categories = value.split(/[，,\n]/).map(cleanLabel).filter(Boolean);
  return [...new Set(categories)].slice(0, 30).length ? [...new Set(categories)].slice(0, 30) : ["其他"];
}

function cleanLabel(value: string): string {
  return value.replace(/[\\/:*?"<>|#^[\]]/g, "-").replace(/\s+/g, " ").trim().slice(0, 40);
}

function htmlToPlainText(value: string): string {
  const document = new DOMParser().parseFromString(value, "text/html");
  return (document.body.textContent || "").replace(/\s+/g, " ").trim();
}

function endpointUrl(baseUrl: string, protocol: "openai" | "anthropic"): string {
  const base = baseUrl.trim().replace(/\/+$/, "");
  if (protocol === "openai") {
    if (/\/chat\/completions$/i.test(base)) return base;
    return `${base}/chat/completions`;
  }
  if (/\/messages$/i.test(base)) return base;
  return /\/v1$/i.test(base) ? `${base}/messages` : `${base}/v1/messages`;
}

function parseJsonResult(text: string): AiClassification {
  const trimmed = text.trim().replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "");
  try {
    return JSON.parse(trimmed) as AiClassification;
  } catch {
    const object = trimmed.match(/\{[\s\S]*\}/)?.[0];
    if (!object) throw new Error("AI 没有返回 JSON 分类结果。");
    try { return JSON.parse(object) as AiClassification; }
    catch { throw new Error("AI 返回的 JSON 分类结果无法解析。"); }
  }
}

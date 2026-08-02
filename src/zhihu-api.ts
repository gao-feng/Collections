import { requestUrl } from "obsidian";
import JSONBigFactory from "json-bigint";
import type { ZhihuContent, ZhihuPage } from "./types";

const JSONBig = JSONBigFactory({ storeAsString: true });

const COLLECTION_INCLUDE = [
  "data[*].content,content.type,content.id,content.title,content.url,content.excerpt",
  "content.created_time,content.updated_time,content.author.name,content.author.url_token",
  "content.question.id,content.question.title"
].join(",");

const ANSWER_INCLUDE = [
  "content,excerpt,created_time,updated_time",
  "author.name,author.url_token",
  "question.id,question.title"
].join(",");

export class ZhihuApi {
  constructor(private readonly cookie: string) {}

  async getCollectionPage(collectionId: string, offset: number, limit: number): Promise<ZhihuPage> {
    const url = new URL(`https://www.zhihu.com/api/v4/collections/${encodeURIComponent(collectionId)}/contents`);
    url.searchParams.set("offset", String(offset));
    url.searchParams.set("limit", String(limit));
    url.searchParams.set("include", COLLECTION_INCLUDE);
    const response = await requestUrl({
      url: url.toString(),
      method: "GET",
      headers: this.headers(),
      throw: false
    });
    if (response.status === 401 || response.status === 403) {
      throw new Error("知乎登录已失效，请在设置中更新 Cookie。");
    }
    if (response.status < 200 || response.status >= 300) {
      throw new Error(`知乎接口请求失败（HTTP ${response.status}）。`);
    }
    return parseZhihuJson<ZhihuPage>(response.text);
  }

  async getAllCollectionContents(
    collectionId: string,
    pageSize: number,
    onProgress?: (loaded: number, total?: number) => void
  ): Promise<ZhihuContent[]> {
    const results: ZhihuContent[] = [];
    let offset = 0;
    for (;;) {
      const page = await this.getCollectionPage(collectionId, offset, pageSize);
      const items = (page.data ?? [])
        .map((item) => {
          const nested = item.content;
          return nested && typeof nested === "object" ? nested : item as ZhihuContent;
        })
        .filter((item): item is ZhihuContent => Boolean(item?.id && item?.type));
      results.push(...items);
      onProgress?.(results.length, page.paging?.totals);
      if (page.paging?.is_end || items.length === 0) break;
      offset += items.length;
    }
    return results;
  }

  async getFullContent(item: ZhihuContent): Promise<ZhihuContent> {
    const id = encodeURIComponent(String(item.id));
    let url: string;
    if (item.type === "answer") {
      const endpoint = new URL(`https://www.zhihu.com/api/v4/answers/${id}`);
      endpoint.searchParams.set("include", ANSWER_INCLUDE);
      url = endpoint.toString();
    } else if (item.type === "article") {
      url = `https://zhuanlan.zhihu.com/api/articles/${id}`;
    } else if (item.type === "pin") {
      url = `https://www.zhihu.com/api/v4/pins/${id}`;
    } else {
      if (item.content?.trim()) return item;
      throw new Error(`暂不支持获取 ${item.type} 类型的完整正文。`);
    }

    const response = await requestUrl({
      url,
      method: "GET",
      headers: this.headers(item.type === "article" ? "https://zhuanlan.zhihu.com/" : undefined),
      throw: false
    });
    if (response.status === 401 || response.status === 403) {
      throw new Error(`获取 ${item.type} ${item.id} 全文时登录状态失效。`);
    }
    if (response.status < 200 || response.status >= 300) {
      throw new Error(`获取 ${item.type} ${item.id} 全文失败（HTTP ${response.status}）。`);
    }
    const detail = parseZhihuJson<ZhihuContent & { created?: number; updated?: number }>(response.text);
    if (!detail?.content?.trim()) {
      throw new Error(`知乎没有返回 ${item.type} ${item.id} 的完整正文。`);
    }
    return {
      ...item,
      ...detail,
      created_time: detail.created_time ?? detail.created ?? item.created_time,
      updated_time: detail.updated_time ?? detail.updated ?? item.updated_time,
      author: { ...item.author, ...detail.author },
      question: { ...item.question, ...detail.question }
    };
  }

  async download(url: string): Promise<ArrayBuffer> {
    const response = await requestUrl({ url, method: "GET", headers: this.headers(), throw: false });
    if (response.status < 200 || response.status >= 300) {
      throw new Error(`图片下载失败（HTTP ${response.status}）`);
    }
    return response.arrayBuffer;
  }

  private headers(referer = "https://www.zhihu.com/"): Record<string, string> {
    return {
      Cookie: this.cookie.trim(),
      Referer: referer,
      "User-Agent": "Mozilla/5.0 (Obsidian Zhihu Favorites Sync)",
      Accept: "application/json, text/plain, */*"
    };
  }
}

function parseZhihuJson<T>(text: string): T {
  try {
    return JSONBig.parse(text) as T;
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    throw new Error(`知乎返回的数据无法解析：${message}`);
  }
}

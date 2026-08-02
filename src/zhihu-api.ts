import { requestUrl } from "obsidian";
import type { ZhihuContent, ZhihuPage } from "./types";

const COLLECTION_INCLUDE = [
  "data[*].content,content.type,content.id,content.title,content.url,content.excerpt",
  "content.created_time,content.updated_time,content.author.name,content.author.url_token",
  "content.question.id,content.question.title"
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
    return response.json as ZhihuPage;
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

  async download(url: string): Promise<ArrayBuffer> {
    const response = await requestUrl({ url, method: "GET", headers: this.headers(), throw: false });
    if (response.status < 200 || response.status >= 300) {
      throw new Error(`图片下载失败（HTTP ${response.status}）`);
    }
    return response.arrayBuffer;
  }

  private headers(): Record<string, string> {
    return {
      Cookie: this.cookie.trim(),
      Referer: "https://www.zhihu.com/",
      "User-Agent": "Mozilla/5.0 (Obsidian Zhihu Favorites Sync)",
      Accept: "application/json, text/plain, */*"
    };
  }
}

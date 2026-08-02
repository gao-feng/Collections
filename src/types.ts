export interface ZhihuSyncSettings {
  collectionId: string;
  cookie: string;
  outputFolder: string;
  downloadImages: boolean;
  updateExisting: boolean;
  pageSize: number;
  aiClassification: boolean;
  aiProvider: "openai" | "deepseek" | "minimax" | "anthropic" | "custom";
  aiProtocol: "openai" | "anthropic";
  aiApiKey: string;
  aiBaseUrl: string;
  aiModel: string;
  aiCategories: string;
  reclassifyOnSync: boolean;
}

export interface AiClassification {
  category: string;
  tags: string[];
  summary: string;
}

export interface ZhihuAuthor {
  name?: string;
  url_token?: string;
  url?: string;
}

export interface ZhihuQuestion {
  id?: number | string;
  title?: string;
}

export interface ZhihuContent {
  id: number | string;
  type: string;
  title?: string;
  content?: string;
  excerpt?: string;
  url?: string;
  created_time?: number;
  updated_time?: number;
  author?: ZhihuAuthor;
  question?: ZhihuQuestion;
}

export interface ZhihuPage {
  data: Array<ZhihuContent | { content?: ZhihuContent }>;
  paging?: {
    is_end?: boolean;
    next?: string;
    totals?: number;
  };
}

export interface SyncResult {
  created: number;
  updated: number;
  skipped: number;
  failed: number;
}

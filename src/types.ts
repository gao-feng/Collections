export interface ZhihuSyncSettings {
  collectionId: string;
  cookie: string;
  outputFolder: string;
  downloadImages: boolean;
  updateExisting: boolean;
  pageSize: number;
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

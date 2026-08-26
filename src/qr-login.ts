import { Modal, Notice, requestUrl, RequestUrlResponse } from "obsidian";

interface ElectronCookie {
  name: string;
  value: string;
}

interface BrowserWindowLike {
  isDestroyed(): boolean;
  close(): void;
  show(): void;
  loadURL(url: string): Promise<void>;
  once(event: "ready-to-show" | "closed", listener: () => void): void;
  webContents: {
    session: {
      cookies: {
        get(filter: { url: string }): Promise<ElectronCookie[]>;
      };
    };
  };
}

interface BrowserWindowConstructor {
  new(options: Record<string, unknown>): BrowserWindowLike;
}

interface ElectronRendererExports {
  BrowserWindow?: BrowserWindowConstructor;
  remote?: {
    BrowserWindow?: BrowserWindowConstructor;
  };
}

const BASE_URL = "https://www.zhihu.com";
const SIGNIN_URL = `${BASE_URL}/signin`;
const QR_API = `${BASE_URL}/api/v3/account/api/login/qrcode`;
const CAPTCHA_URL = `${BASE_URL}/api/v3/oauth/captcha/v2?type=captcha_sign_in`;
const USER_AGENT = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/145.0.0.0 Safari/537.36";

interface QrCreationResponse {
  token?: string;
  qrcode_token?: string;
  link?: string;
}

interface ScanResponse {
  status?: number;
  access_token?: string;
  user_id?: string | number;
  cookie?: string;
  cookies?: string | Record<string, unknown>;
  z_c0?: string;
  login_status?: string;
  success?: boolean;
  logged_in?: boolean;
}

export class ZhihuQrLogin {
  private readonly cookies = new Map<string, string>();

  async create(): Promise<{ token: string; link: string }> {
    await this.send(SIGNIN_URL, "GET");
    await this.send(`${BASE_URL}/udid`, "POST", "{}");
    await this.send(CAPTCHA_URL, "GET");
    const response = await this.send(QR_API, "POST", "{}");
    this.assertOk(response, "生成登录二维码失败");
    const data = response.json as QrCreationResponse;
    const token = data.token || data.qrcode_token;
    if (!token || !data.link) throw new Error("知乎未返回二维码 token 或链接。");
    return { token, link: data.link };
  }

  async poll(token: string): Promise<"waiting" | "scanned" | "confirmed"> {
    const response = await this.send(`${QR_API}/${encodeURIComponent(token)}/scan_info`, "GET", undefined, true);
    if (response.status === 401 || response.status === 403) throw new Error("知乎拒绝了扫码状态请求，请重新生成二维码。");
    this.assertOk(response, "查询扫码状态失败");
    const info = (response.json || {}) as ScanResponse;
    this.absorbBodyCookies(info);
    if (this.cookies.has("z_c0") || info.access_token || info.user_id != null || info.success || info.logged_in) return "confirmed";
    const status = (info.login_status || "").toUpperCase();
    if (["CONFIRMED", "LOGIN_SUCCESS", "SUCCESS", "OK", "LOGGED_IN"].includes(status)) return "confirmed";
    if (typeof info.status === "number" && info.status >= 2) return "confirmed";
    return info.status === 1 ? "scanned" : "waiting";
  }

  async finish(): Promise<string> {
    await this.send(`${BASE_URL}/api/v4/me`, "GET");
    if (!this.cookies.has("z_c0")) throw new Error("扫码已确认，但没有取得登录凭证，请重新尝试。");
    return [...this.cookies.entries()].map(([name, value]) => `${name}=${value}`).join("; ");
  }

  private async send(url: string, method: "GET" | "POST", body?: string, polling = false): Promise<RequestUrlResponse> {
    const xsrf = this.cookies.get("_xsrf");
    const headers: Record<string, string> = {
      Accept: polling ? "*/*" : "application/json, text/plain, */*",
      "Accept-Language": "zh-CN,zh;q=0.9,en;q=0.8",
      "User-Agent": USER_AGENT,
      Referer: polling ? `${SIGNIN_URL}?next=%2F` : SIGNIN_URL,
      Origin: BASE_URL,
      "x-requested-with": "fetch",
      "sec-ch-ua": '"Not:A-Brand";v="99", "Google Chrome";v="145", "Chromium";v="145"',
      "sec-ch-ua-mobile": "?0",
      "sec-ch-ua-platform": '"Windows"'
    };
    if (body !== undefined) headers["Content-Type"] = "application/json";
    if (this.cookies.size) headers.Cookie = this.cookieHeader();
    if (xsrf) headers["x-xsrftoken"] = xsrf;
    if (polling) {
      headers["sec-fetch-dest"] = "empty";
      headers["sec-fetch-mode"] = "cors";
      headers["sec-fetch-site"] = "same-origin";
      headers["x-zse-93"] = "101_3_3.0";
    }
    const response = await requestUrl({ url, method, headers, body, throw: false });
    this.absorbResponseCookies(response);
    return response;
  }

  private absorbResponseCookies(response: RequestUrlResponse): void {
    // Obsidian's type declares header values as strings, but Electron returns
    // repeated Set-Cookie headers as string arrays on some platforms.
    const headers = response.headers as unknown as Record<string, unknown>;
    const raw = Object.entries(headers).find(([name]) => name.toLowerCase() === "set-cookie")?.[1];
    if (!raw) return;
    const cookieLines = normalizeSetCookieHeaders(raw);
    for (const line of cookieLines) {
      const pair = line.trim().split(";", 1)[0];
      const separator = pair.indexOf("=");
      if (separator <= 0) continue;
      const name = pair.slice(0, separator).trim();
      const value = pair.slice(separator + 1).trim();
      if (value) this.cookies.set(name, value);
      else this.cookies.delete(name);
    }
  }

  private absorbBodyCookies(info: ScanResponse): void {
    const raw = info.cookie || info.cookies;
    if (typeof raw === "string") {
      for (const part of raw.split(";")) {
        const separator = part.indexOf("=");
        if (separator > 0) this.cookies.set(part.slice(0, separator).trim(), part.slice(separator + 1).trim());
      }
    } else if (raw && typeof raw === "object") {
      for (const [name, value] of Object.entries(raw)) {
        if (value != null) this.cookies.set(name, String(value));
      }
    }
    if (info.z_c0) this.cookies.set("z_c0", String(info.z_c0));
  }

  private cookieHeader(): string {
    return [...this.cookies.entries()].map(([name, value]) => `${name}=${value}`).join("; ");
  }

  private assertOk(response: RequestUrlResponse, prefix: string): void {
    if (response.status < 200 || response.status >= 300) throw new Error(`${prefix}（HTTP ${response.status}）。`);
  }
}

export class ZhihuQrLoginModal extends Modal {
  private cancelled = false;
  private loginWindow: BrowserWindowLike | null = null;

  constructor(
    app: import("obsidian").App,
    private readonly onLogin: (cookie: string) => Promise<void>
  ) {
    super(app);
  }

  onOpen(): void {
    void this.run();
  }

  onClose(): void {
    this.cancelled = true;
    if (this.loginWindow && !this.loginWindow.isDestroyed()) this.loginWindow.close();
    this.loginWindow = null;
    this.contentEl.empty();
  }

  private async run(): Promise<void> {
    const { contentEl } = this;
    contentEl.empty();
    contentEl.createEl("h2", { text: "知乎扫码登录" });
    const status = contentEl.createEl("p", { text: "正在打开知乎官方登录窗口…" });
    try {
      const cookie = await this.loginInOfficialWindow(status);
      if (this.cancelled) return;
      status.setText("登录成功，正在保存登录状态…");
      await this.onLogin(cookie);
      new Notice("知乎扫码登录成功。", 5000);
      this.close();
    } catch (error) {
      if (this.cancelled) return;
      const message = error instanceof Error ? error.message : String(error);
      status.setText(`扫码登录失败：${message}`);
      console.error("Zhihu QR login failed", error);
    }
  }

  private async loginInOfficialWindow(status: HTMLElement): Promise<string> {
    const BrowserWindow = resolveBrowserWindowConstructor();
    const loginWindow = new BrowserWindow({
      width: 520,
      height: 720,
      title: "知乎登录",
      show: false,
      webPreferences: {
        partition: "persist:obsidian-zhihu-favorites-sync",
        nodeIntegration: false,
        contextIsolation: true,
        sandbox: true
      }
    });
    this.loginWindow = loginWindow;
    loginWindow.once("ready-to-show", () => {
      if (!this.cancelled) {
        loginWindow.show();
        status.setText("请在知乎官方窗口中扫码并确认登录。此窗口会在登录成功后自动关闭。");
      }
    });
    await loginWindow.loadURL(`${SIGNIN_URL}?next=%2F`);

    return await new Promise<string>((resolve, reject) => {
      let settled = false;
      const finish = (callback: () => void): void => {
        if (settled) return;
        settled = true;
        window.clearInterval(timer);
        callback();
      };
      const timer = window.setInterval(() => {
        void loginWindow.webContents.session.cookies.get({ url: `${BASE_URL}/` })
          .then((cookies) => {
            if (!cookies.some((cookie) => cookie.name === "z_c0")) return;
            const cookieHeader = cookies.map((cookie) => `${cookie.name}=${cookie.value}`).join("; ");
            finish(() => {
              if (!loginWindow.isDestroyed()) loginWindow.close();
              resolve(cookieHeader);
            });
          })
          .catch((error: unknown) => finish(() => reject(error instanceof Error ? error : new Error(String(error)))));
      }, 1000);
      loginWindow.once("closed", () => {
        this.loginWindow = null;
        finish(() => reject(new Error("登录窗口已关闭，未检测到知乎登录状态。")));
      });
    });
  }
}

function normalizeSetCookieHeaders(raw: unknown): string[] {
  if (Array.isArray(raw)) return raw.flatMap(normalizeSetCookieHeaders);
  if (typeof raw !== "string") return [];
  return raw.split(/\r?\n|,(?=\s*[^;,=\s]+=[^;,]*)/).filter(Boolean);
}

type RequireFn = (id: string) => unknown;

function resolveBrowserWindowConstructor(): BrowserWindowConstructor {
  const win = window as unknown as { require?: RequireFn };
  const runtimeRequire: RequireFn = win.require ?? (require as RequireFn);
  const electron = runtimeRequire("electron") as ElectronRendererExports;
  if (typeof electron.BrowserWindow === "function") return electron.BrowserWindow;
  if (typeof electron.remote?.BrowserWindow === "function") return electron.remote.BrowserWindow;
  try {
    const remote = runtimeRequire("@electron/remote") as { BrowserWindow?: BrowserWindowConstructor };
    if (typeof remote.BrowserWindow === "function") return remote.BrowserWindow;
  } catch {
    // @electron/remote is optional and depends on the Obsidian Electron build.
  }
  throw new Error("当前 Obsidian 版本未提供创建独立登录窗口的 Electron 接口，请暂时使用手动 Cookie 登录。");
}

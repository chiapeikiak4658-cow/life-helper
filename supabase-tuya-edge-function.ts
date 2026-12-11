// ============================================================================
// 牛牛生活小管家 — Smart Life / 涂鸦 Wi-Fi 开关云端中转函数 (Supabase Edge Function)
// 部署方式：Supabase 后台 -> Edge Functions -> Create function -> 命名为 tuya-switch -> Via Editor 粘贴此全文 -> Deploy
// 注意：无需任何外部第三方依赖；若界面出现 "Verify JWT" 开关，请关闭（本代码已内置严格身份校验）
// 需要在 Edge Functions -> Secrets 填入：
//   1. TUYA_ACCESS_ID     （涂鸦项目的 Access ID / Client ID）
//   2. TUYA_ACCESS_SECRET （涂鸦项目的 Access Secret / Client Secret）
//   3. TUYA_BASE_URL      （可选，默认新加坡数据中心 https://openapi-sg.iotbing.com）
//   4. TUYA_UID           （可选，涂鸦后台关联 Smart Life 账号后的 UID）
// ============================================================================

const CORS_HEADERS: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Content-Type": "application/json; charset=utf-8",
};

const EMPTY_BODY_SHA256 = "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855";

interface TuyaConfig {
  clientId: string;
  secret: string;
  baseUrl: string;
  uid: string;
}

interface TuyaApiResponse<T = unknown> {
  success?: boolean;
  code?: number;
  msg?: string;
  t?: number;
  result?: T;
}

interface SwitchDatapoint {
  code: string;
  value: boolean | null;
}

let cachedToken = {
  token: "",
  expiresAtMs: 0,
  cacheKey: "",
};

function jsonResponse(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: CORS_HEADERS,
  });
}

function bytesToHex(bytes: Uint8Array, upper = false): string {
  let out = "";
  for (let i = 0; i < bytes.length; i++) {
    out += bytes[i].toString(16).padStart(2, "0");
  }
  return upper ? out.toUpperCase() : out;
}

async function sha256Hex(text: string): Promise<string> {
  if (!text) return EMPTY_BODY_SHA256;
  const data = new TextEncoder().encode(text);
  const digest = await crypto.subtle.digest("SHA-256", data);
  return bytesToHex(new Uint8Array(digest), false);
}

async function hmacSha256UpperHex(secret: string, text: string): Promise<string> {
  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const sig = await crypto.subtle.sign("HMAC", key, encoder.encode(text));
  return bytesToHex(new Uint8Array(sig), true);
}

function canonicalizePath(pathAndQuery: string): string {
  const qIndex = pathAndQuery.indexOf("?");
  if (qIndex === -1) return pathAndQuery;
  const path = pathAndQuery.slice(0, qIndex);
  const rawQuery = pathAndQuery.slice(qIndex + 1);
  if (!rawQuery) return path;

  const pairs = rawQuery
    .split("&")
    .filter((part) => part.length > 0)
    .map((part) => {
      const eqIdx = part.indexOf("=");
      const key = eqIdx === -1 ? part : part.slice(0, eqIdx);
      return { key, raw: part };
    });

  pairs.sort((a, b) => a.key.localeCompare(b.key));
  return path + "?" + pairs.map((p) => p.raw).join("&");
}

async function buildTuyaHeaders(params: {
  clientId: string;
  secret: string;
  method: string;
  pathAndQuery: string;
  bodyStr: string;
  accessToken?: string;
}): Promise<Record<string, string>> {
  const t = String(Date.now());
  const contentSha256 = await sha256Hex(params.bodyStr);
  const canonicalPath = canonicalizePath(params.pathAndQuery);
  const stringToSign = `${params.method.toUpperCase()}\n${contentSha256}\n\n${canonicalPath}`;
  const signStr = params.clientId + (params.accessToken || "") + t + stringToSign;
  const sign = await hmacSha256UpperHex(params.secret, signStr);

  const headers: Record<string, string> = {
    client_id: params.clientId,
    sign,
    t,
    sign_method: "HMAC-SHA256",
  };
  if (params.accessToken) {
    headers.access_token = params.accessToken;
  }
  if (params.bodyStr) {
    headers["Content-Type"] = "application/json";
  }
  return headers;
}

function translateTuyaError(code?: number, msg?: string): string {
  switch (Number(code)) {
    case 1004:
      return "签名无效，请检查 Supabase Secrets 里的 TUYA_ACCESS_SECRET 是否复制完整（不要多空格）。";
    case 1106:
      return "权限不足或数据中心选错，请确认涂鸦后台已开通「IoT Core」并核对 TUYA_BASE_URL（如新加坡 https://openapi-sg.iotbing.com）。";
    case 2001:
      return "设备已离线，请检查家里 Wi-Fi 或开关电源。";
    case 28841002:
      return "涂鸦免费试用（IoT Core）已到期！请点击「去涂鸦官网免费续期」免费延长 6 个月。";
    case 28841101:
      return "尚未开通相关 API 权限，请在涂鸦后台 Cloud -> API Products 开通「IoT Core」。";
    default:
      return `涂鸦接口返回错误 (${code ?? "未知"}): ${msg || "请求失败"}`;
  }
}

class TuyaApiError extends Error {
  code?: number;
  rawMsg?: string;
  constructor(code: number | undefined, rawMsg: string | undefined) {
    super(translateTuyaError(code, rawMsg));
    this.code = code;
    this.rawMsg = rawMsg;
  }
}

async function getAccessToken(config: TuyaConfig, forceRefresh = false): Promise<string> {
  const key = `${config.clientId}|${config.baseUrl}`;
  if (
    !forceRefresh &&
    cachedToken.token &&
    cachedToken.cacheKey === key &&
    Date.now() < cachedToken.expiresAtMs
  ) {
    return cachedToken.token;
  }

  const path = "/v1.0/token?grant_type=1";
  const canonicalPath = canonicalizePath(path);
  const headers = await buildTuyaHeaders({
    clientId: config.clientId,
    secret: config.secret,
    method: "GET",
    pathAndQuery: canonicalPath,
    bodyStr: "",
  });

  const res = await fetch(config.baseUrl + canonicalPath, {
    method: "GET",
    headers,
  });

  const json = (await res.json()) as TuyaApiResponse<{ access_token?: string; expire_time?: number }>;
  if (!res.ok || !json.success || !json.result?.access_token) {
    throw new TuyaApiError(json.code ?? res.status, json.msg || "获取涂鸦 Access Token 失败");
  }

  const expireSeconds = Number(json.result.expire_time) || 7200;
  const marginSeconds = Math.min(60, Math.floor(expireSeconds / 2));
  cachedToken = {
    token: json.result.access_token,
    expiresAtMs: Date.now() + Math.max(30, expireSeconds - marginSeconds) * 1000,
    cacheKey: key,
  };
  return cachedToken.token;
}

async function tuyaRequest<T = unknown>(
  config: TuyaConfig,
  method: string,
  pathAndQuery: string,
  bodyObj?: unknown,
): Promise<T> {
  const canonicalPath = canonicalizePath(pathAndQuery);
  const bodyStr = bodyObj !== undefined ? JSON.stringify(bodyObj) : "";

  for (let attempt = 0; attempt < 2; attempt++) {
    const token = await getAccessToken(config, attempt === 1);
    const headers = await buildTuyaHeaders({
      clientId: config.clientId,
      secret: config.secret,
      method,
      pathAndQuery: canonicalPath,
      bodyStr,
      accessToken: token,
    });

    const res = await fetch(config.baseUrl + canonicalPath, {
      method: method.toUpperCase(),
      headers,
      body: bodyStr || undefined,
    });

    const json = (await res.json()) as TuyaApiResponse<T>;
    if (attempt === 0 && (json.code === 1010 || json.code === 1011)) {
      cachedToken.token = "";
      continue;
    }
    if (!res.ok || !json.success) {
      throw new TuyaApiError(json.code ?? res.status, json.msg || res.statusText);
    }
    return json.result as T;
  }

  throw new Error("获取涂鸦授权令牌失败，请稍后重试");
}

function extractSwitches(statusList: unknown): SwitchDatapoint[] {
  if (!Array.isArray(statusList)) return [];
  return statusList
    .filter((item): item is { code: string; value: boolean } => {
      if (!item || typeof item !== "object") return false;
      const code = String((item as Record<string, unknown>).code || "");
      const value = (item as Record<string, unknown>).value;
      return (/switch|^power$/i.test(code)) && typeof value === "boolean";
    })
    .map((item) => ({
      code: String(item.code),
      value: Boolean(item.value),
    }));
}

function sanitizeDeviceId(id: unknown): string {
  const s = String(id || "").trim();
  return /^[a-zA-Z0-9_-]{4,64}$/.test(s) ? s : "";
}

function isFatalTuyaError(err: unknown): boolean {
  return err instanceof TuyaApiError && (err.code === 1004 || err.code === 28841002);
}

function extractDeviceList(res: unknown): Array<Record<string, unknown>> {
  if (Array.isArray(res)) return res as Array<Record<string, unknown>>;
  if (res && typeof res === "object") {
    const obj = res as Record<string, unknown>;
    if (Array.isArray(obj.devices)) return obj.devices as Array<Record<string, unknown>>;
    if (Array.isArray(obj.list)) return obj.list as Array<Record<string, unknown>>;
  }
  return [];
}

function extractShadowProperties(res: unknown): Array<{ code: string; value: unknown }> {
  if (Array.isArray(res)) return res as Array<{ code: string; value: unknown }>;
  if (res && typeof res === "object") {
    const props = (res as Record<string, unknown>).properties;
    if (Array.isArray(props)) return props as Array<{ code: string; value: unknown }>;
  }
  return [];
}

async function fetchStatusMap(
  config: TuyaConfig,
  deviceIds: string[],
): Promise<Record<string, Array<{ code: string; value: unknown }>>> {
  const map: Record<string, Array<{ code: string; value: unknown }>> = {};
  if (!deviceIds.length) return map;

  try {
    const batchResult = await tuyaRequest<Array<{ id?: string; device_id?: string; status?: Array<{ code: string; value: unknown }> }>>(
      config,
      "GET",
      `/v1.0/iot-03/devices/status?device_ids=${deviceIds.join(",")}`,
    );
    if (Array.isArray(batchResult)) {
      for (const entry of batchResult) {
        const id = String(entry?.id || entry?.device_id || "");
        if (id && Array.isArray(entry.status) && entry.status.length > 0) {
          map[id] = entry.status;
        }
      }
    }
  } catch (err) {
    if (isFatalTuyaError(err)) throw err;
  }

  for (const id of deviceIds) {
    if (Array.isArray(map[id]) && map[id].length > 0) continue;

    // 1. Tuya v2.0 Shadow Properties
    try {
      const shadowRes = await tuyaRequest<unknown>(
        config,
        "GET",
        `/v2.0/cloud/thing/${id}/shadow/properties`,
      );
      const props = extractShadowProperties(shadowRes);
      if (props.length > 0) {
        map[id] = props;
        continue;
      }
    } catch (err) {
      if (isFatalTuyaError(err)) throw err;
    }

    // 2. Tuya v1.0 IoT-03 Status
    try {
      const status = await tuyaRequest<Array<{ code: string; value: unknown }>>(
        config,
        "GET",
        `/v1.0/iot-03/devices/${id}/status`,
      );
      if (Array.isArray(status) && status.length > 0) {
        map[id] = status;
        continue;
      }
    } catch (err) {
      if (isFatalTuyaError(err)) throw err;
    }

    // 3. Legacy v1.0 Device Status
    try {
      const legacyStatus = await tuyaRequest<Array<{ code: string; value: unknown }>>(
        config,
        "GET",
        `/v1.0/devices/${id}/status`,
      );
      if (Array.isArray(legacyStatus) && legacyStatus.length > 0) {
        map[id] = legacyStatus;
      }
    } catch (err) {
      if (isFatalTuyaError(err)) throw err;
    }
  }

  return map;
}

function normalizeDeviceDetail(raw: unknown): {
  name?: string;
  online?: boolean;
  status?: Array<{ code: string; value: unknown }>;
} | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  const name = r.custom_name || r.name;
  const online = typeof r.is_online === "boolean"
    ? r.is_online
    : (typeof r.online === "boolean" ? r.online : undefined);
  return {
    name: typeof name === "string" ? name : undefined,
    online,
    status: Array.isArray(r.status) ? (r.status as Array<{ code: string; value: unknown }>) : undefined,
  };
}

async function fetchDeviceDetail(
  config: TuyaConfig,
  deviceId: string,
): Promise<{ name?: string; online?: boolean; status?: Array<{ code: string; value: unknown }> } | null> {
  const detailPaths = [
    `/v2.0/cloud/thing/${deviceId}`,
    `/v1.0/iot-03/devices/${deviceId}`,
    `/v1.0/devices/${deviceId}`,
  ];
  for (const p of detailPaths) {
    try {
      const raw = await tuyaRequest<unknown>(config, "GET", p);
      const norm = normalizeDeviceDetail(raw);
      if (norm) return norm;
    } catch (err) {
      if (isFatalTuyaError(err)) throw err;
    }
  }
  return null;
}

const SWITCH_FALLBACK_CATEGORIES = new Set(["kg", "cz", "pc", "tdq", "dlq", "dj", "dd", "dc", "xdd", "fwd"]);
const LIGHT_FALLBACK_CATEGORIES = new Set(["dj", "dd", "xdd", "dc", "fwd"]);

async function handleDiscover(config: TuyaConfig, uidOverride?: string) {
  let rawList: Array<Record<string, unknown>> = [];
  let firstError: unknown = null;

  // 1. Primary (Tuya IoT Core v2.0 Cloud Thing List)
  try {
    const collected: Array<Record<string, unknown>> = [];
    const seenIds = new Set<string>();
    let lastId = "";
    for (let page = 0; page < 5; page++) {
      const queryPath = lastId
        ? `/v2.0/cloud/thing/device?page_size=20&last_id=${encodeURIComponent(lastId)}`
        : "/v2.0/cloud/thing/device?page_size=20";
      const pageRes = await tuyaRequest<unknown>(config, "GET", queryPath);
      const items = extractDeviceList(pageRes);
      for (const item of items) {
        const itemId = sanitizeDeviceId(item.id || item.device_id);
        if (!itemId || seenIds.has(itemId)) continue;
        seenIds.add(itemId);
        collected.push(item);
      }
      if (items.length < 20) break;
      const tailId = sanitizeDeviceId(items[items.length - 1]?.id || items[items.length - 1]?.device_id);
      if (!tailId || tailId === lastId) break;
      lastId = tailId;
    }
    rawList = collected;
  } catch (err) {
    firstError = err;
    if (isFatalTuyaError(err)) throw err;
  }

  // 2. Fallback 1 (v1.0 Smart Home Associated Users)
  if (rawList.length === 0) {
    try {
      const res = await tuyaRequest<unknown>(
        config,
        "GET",
        "/v1.0/iot-01/associated-users/devices?size=50",
      );
      const items = extractDeviceList(res);
      if (items.length > 0) {
        rawList = items;
        firstError = null;
      }
    } catch (err) {
      if (!firstError) firstError = err;
      if (isFatalTuyaError(err)) throw err;
    }
  }

  // 3. Fallback 2 (v1.0 Specific UID Devices)
  const effectiveUid = String(uidOverride || config.uid || "").trim();
  if (rawList.length === 0 && effectiveUid) {
    try {
      const resByUid = await tuyaRequest<unknown>(
        config,
        "GET",
        `/v1.0/users/${encodeURIComponent(effectiveUid)}/devices`,
      );
      const items = extractDeviceList(resByUid);
      if (items.length > 0) {
        rawList = items;
        firstError = null;
      }
    } catch (err) {
      if (!firstError) firstError = err;
      if (isFatalTuyaError(err)) throw err;
    }
  }

  if (rawList.length === 0 && firstError) {
    throw firstError;
  }

  const missingStatusIds: string[] = [];
  for (const d of rawList) {
    const id = sanitizeDeviceId(d.id || d.device_id);
    if (id && (!Array.isArray(d.status) || d.status.length === 0)) {
      missingStatusIds.push(id);
    }
  }

  const fetchedStatuses = missingStatusIds.length
    ? await fetchStatusMap(config, missingStatusIds.slice(0, 30))
    : {};

  const devices = rawList
    .map((d) => {
      const deviceId = sanitizeDeviceId(d.id || d.device_id);
      if (!deviceId) return null;
      const statusList = Array.isArray(d.status) && d.status.length > 0
        ? d.status
        : (fetchedStatuses[deviceId] || []);
      const category = String(d.category || "").trim().toLowerCase();
      let switches = extractSwitches(statusList);
      if (switches.length === 0 && SWITCH_FALLBACK_CATEGORIES.has(category)) {
        switches = [{
          code: LIGHT_FALLBACK_CATEGORIES.has(category) ? "switch_led" : "switch_1",
          value: null,
        }];
      }
      const online = typeof d.is_online === "boolean"
        ? d.is_online
        : (typeof d.online === "boolean" ? d.online : true);
      return {
        deviceId,
        name: String(d.custom_name || d.name || "未命名开关"),
        category,
        productName: String(d.product_name || ""),
        online,
        switches,
      };
    })
    .filter(Boolean);

  return { ok: true, devices };
}

async function handleStatus(
  config: TuyaConfig,
  rawDeviceIds: unknown,
  includeDetails = false,
) {
  const uniqueIds = Array.from(
    new Set(
      (Array.isArray(rawDeviceIds) ? rawDeviceIds : [])
        .map(sanitizeDeviceId)
        .filter(Boolean),
    ),
  ).slice(0, 30);

  if (!uniqueIds.length) {
    return { ok: true, devices: {} };
  }

  const statusMap = await fetchStatusMap(config, uniqueIds);
  const shouldFetchDetails = Boolean(includeDetails) || uniqueIds.length === 1;
  const devices: Record<string, unknown> = {};

  for (const id of uniqueIds) {
    const detail = shouldFetchDetails ? await fetchDeviceDetail(config, id) : null;
    const statusList = statusMap[id] || (detail && Array.isArray(detail.status) ? detail.status : []);
    devices[id] = {
      name: detail?.name,
      online: typeof detail?.online === "boolean" ? detail.online : undefined,
      status: statusList,
      switches: extractSwitches(statusList),
    };
  }

  return { ok: true, devices };
}

async function handleToggle(
  config: TuyaConfig,
  rawDeviceId: unknown,
  rawCode: unknown,
  rawValue: unknown,
) {
  const deviceId = sanitizeDeviceId(rawDeviceId);
  if (!deviceId) {
    return { error: "Device ID 格式不正确，请检查是否填写完整", status: 400 };
  }

  const code = String(rawCode || "switch_1").trim();
  if (!/^[a-zA-Z0-9_]{1,40}$/.test(code)) {
    return { error: "开关指令代码 (DP Code) 格式不正确，例如 switch_1", status: 400 };
  }

  if (typeof rawValue !== "boolean") {
    return { error: "开关目标状态必须为开启 (true) 或关闭 (false)", status: 400 };
  }

  const v1Payload = { commands: [{ code, value: rawValue }] };
  const attempts: Array<{ path: string; body: unknown }> = [
    { path: `/v1.0/iot-03/devices/${deviceId}/commands`, body: v1Payload },
    { path: `/v2.0/cloud/thing/${deviceId}/shadow/properties/issue`, body: { properties: JSON.stringify({ [code]: rawValue }) } },
    { path: `/v1.0/devices/${deviceId}/commands`, body: v1Payload },
  ];

  let lastErr: unknown = null;
  for (const attempt of attempts) {
    try {
      await tuyaRequest(config, "POST", attempt.path, attempt.body);
      return { ok: true, deviceId, code, value: rawValue };
    } catch (err) {
      if (isFatalTuyaError(err) || (err instanceof TuyaApiError && err.code === 2001)) {
        throw err;
      }
      lastErr = err;
    }
  }

  throw lastErr || new Error("发送开关指令失败，请稍后重试");
}

Deno.serve(async (req: Request): Promise<Response> => {
  if (req.method === "OPTIONS") {
    return new Response(null, { status: 204, headers: CORS_HEADERS });
  }

  if (req.method !== "POST") {
    return jsonResponse({ ok: false, error: "仅支持 POST 请求" }, 405);
  }

  try {
    // 1. 校验调用者必须已登录 Supabase 账号（兼容 HS256 与新版 ES256 Token）
    const authHeader = req.headers.get("Authorization") || "";
    if (!authHeader.startsWith("Bearer ")) {
      return jsonResponse({ ok: false, error: "未提供登录凭证，请先登录云端账号" }, 401);
    }

    const supabaseUrl = (Deno.env.get("SUPABASE_URL") || "").replace(/\/+$/, "");
    const apikeyHeader = Deno.env.get("SUPABASE_ANON_KEY") || req.headers.get("apikey") || "";
    if (!supabaseUrl) {
      return jsonResponse({ ok: false, error: "Supabase 运行环境缺少 SUPABASE_URL 配置" }, 500);
    }

    const userRes = await fetch(`${supabaseUrl}/auth/v1/user`, {
      method: "GET",
      headers: {
        Authorization: authHeader,
        apikey: apikeyHeader,
      },
    });
    if (!userRes.ok) {
      return jsonResponse({ ok: false, error: "登录状态已失效，请重新登录云端账号后再试" }, 401);
    }
    const userJson = (await userRes.json()) as { id?: string; email?: string };
    if (!userJson?.id) {
      return jsonResponse({ ok: false, error: "登录状态已失效，请重新登录云端账号后再试" }, 401);
    }

    const allowedEmail = (Deno.env.get("ALLOWED_USER_EMAIL") || "").trim();
    if (allowedEmail && String(userJson.email || "").toLowerCase() !== allowedEmail.toLowerCase()) {
      return jsonResponse({ ok: false, error: "当前账号无权控制此家庭开关" }, 403);
    }

    // 2. 读取涂鸦 Secrets
    const clientId = (Deno.env.get("TUYA_ACCESS_ID") || "").trim();
    const secret = (Deno.env.get("TUYA_ACCESS_SECRET") || "").trim();
    const baseUrl = (Deno.env.get("TUYA_BASE_URL") || "https://openapi-sg.iotbing.com")
      .trim()
      .replace(/\/+$/, "");
    const tuyaUid = (Deno.env.get("TUYA_UID") || "").trim();

    if (!clientId || !secret) {
      return jsonResponse(
        {
          ok: false,
          error:
            "尚未在 Supabase Edge Functions -> Secrets 配置 TUYA_ACCESS_ID 和 TUYA_ACCESS_SECRET，请按说明填入涂鸦项目的两串密钥。",
        },
        400,
      );
    }

    const config: TuyaConfig = { clientId, secret, baseUrl, uid: tuyaUid };

    // 3. 解析并分发指令
    const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    const action = String(body.action || "").trim();

    if (action === "ping") {
      await getAccessToken(config, true);
      return jsonResponse({
        ok: true,
        baseUrl: config.baseUrl,
        hasUid: Boolean(config.uid),
        userEmail: userJson.email || "",
        serverTime: new Date().toISOString(),
      });
    }

    if (action === "discover") {
      const result = await handleDiscover(config, typeof body.uid === "string" ? body.uid : undefined);
      return jsonResponse(result);
    }

    if (action === "status") {
      const result = await handleStatus(config, body.deviceIds, Boolean(body.includeDetails));
      return jsonResponse(result);
    }

    if (action === "toggle") {
      const result = await handleToggle(config, body.deviceId, body.code, body.value);
      if ("error" in result) {
        return jsonResponse({ ok: false, error: result.error }, result.status || 400);
      }
      return jsonResponse(result);
    }

    return jsonResponse({ ok: false, error: `未知的操作类型: ${action || "空"}` }, 400);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err || "服务器内部错误");
    return jsonResponse({ ok: false, error: message }, 400);
  }
});

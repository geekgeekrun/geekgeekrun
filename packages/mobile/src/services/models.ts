import { ProtocolError, scopedId, idNumber } from "@recovered/zhijue-ai-sdk";
import type { AiSseEvent, JsonRecord } from "@recovered/zhijue-ai-sdk";

export const record = (value: unknown): JsonRecord =>
  value && typeof value === "object" && !Array.isArray(value)
    ? (value as JsonRecord)
    : {};
export const text = (value: unknown, fallback = "") =>
  typeof value === "string" || typeof value === "number"
    ? String(value)
    : fallback;
export function apiOrigin(input: string): string {
  const url = new URL(input.trim());
  if (
    url.protocol !== "https:" ||
    url.username ||
    url.password ||
    url.search ||
    url.hash ||
    url.pathname !== "/"
  )
    throw new TypeError("请输入不含路径和账号的 HTTPS 服务地址");
  return url.origin;
}
export function positiveId(value: unknown): string {
  const id = scopedId("AiMessageId", value);
  idNumber("AiMessageId", id);
  return id.value;
}
function optionalAiMessageId(value: unknown): string | undefined {
  try {
    return positiveId(value);
  } catch {
    return undefined;
  }
}
export function messageText(input: unknown): string {
  const content = record(record(input).content);
  return Array.isArray(content.parts)
    ? content.parts
        .map((part) => text(record(part).text))
        .filter(Boolean)
        .join("\n")
    : "";
}
export interface JobCard {
  id: string;
  title: string;
  brand: string;
  salary: string;
  city: string;
  experience: string;
  degree: string;
  skills: string[];
  description: string;
  raw: JsonRecord;
}
export function pendingCard(raw: JsonRecord): JobCard {
  const content = record(raw.content),
    job = record(content.job_info || content.jobInfo);
  const id = scopedId("PendingResultId", raw.id).value;
  scopedId("PendingJobId", job.jobId || job.job_id);
  scopedId("PendingBossId", job.bossId || job.boss_id);
  return {
    id,
    title: text(job.positionName || job.title, "未命名岗位"),
    brand: text(job.brand, "公司信息待补充"),
    salary: text(job.salary, "薪资面议"),
    city: text(job.cityName),
    experience: text(job.experienceName),
    degree: text(job.degreeName),
    skills: Array.isArray(job.skills)
      ? job.skills.map((v) => text(v)).filter(Boolean)
      : [],
    description: text(job.description),
    raw,
  };
}
export interface Contact {
  id: string;
  name: string;
  title: string;
  brand: string;
  jobId: string;
  peerId: string;
  raw: JsonRecord;
}
export function deliveryContact(raw: JsonRecord): Contact {
  const snapshot = record(raw.jobSnapshot);
  return {
    id: scopedId("DeliveryRecordId", raw.id).value,
    name: text(snapshot.bossName, "招聘方"),
    title: text(snapshot.title, "职位沟通"),
    brand: text(snapshot.brand),
    jobId: scopedId("DeliveryZpJobId", snapshot.jobId ?? raw.zpJobId).value,
    peerId: scopedId("RecordBossUid", raw.zpBossUid || snapshot.bossId).value,
    raw,
  };
}
export interface ChatLine {
  id: string;
  role: "user" | "assistant";
  text: string;
  status?: string;
  jobs?: AiJobPreview[];
}
// A result card is display-only. Its IDs are deliberately not converted into
// pending-confirmation IDs: the server-side relationship is not established.
export interface AiJobPreview {
  title: string;
  brand: string;
  salary: string;
  city: string;
  experience: string;
  degree: string;
  skills: string[];
  description: string;
}
export function aiJobPreview(value: unknown): AiJobPreview | null {
  const job = record(value);
  const title = text(job.title || job.positionName || job.jobName).trim();
  const brand = text(job.brand || job.brandName || job.companyName).trim();
  if (!title && !brand) return null;
  return {
    title: title || "未命名岗位",
    brand,
    salary: text(job.salary || job.salaryDesc).trim(),
    city: text(job.cityName).trim(),
    experience: text(job.experienceName).trim(),
    degree: text(job.degreeName).trim(),
    skills: Array.isArray(job.skills)
      ? job.skills.map((skill) => text(skill).trim()).filter(Boolean)
      : [],
    description: text(job.description).trim(),
  };
}
export function aiMessageJobs(message: unknown): AiJobPreview[] {
  const parts = record(record(message).content).parts;
  if (!Array.isArray(parts)) return [];
  const jobs: AiJobPreview[] = [];
  for (const value of parts) {
    const part = record(value);
    if (part.content_type !== "job_list" || !Array.isArray(part.content))
      continue;
    for (const item of part.content) {
      const row = record(item);
      const job = aiJobPreview(row.content_type === "job" ? row.content : row);
      if (job) jobs.push(job);
    }
  }
  return jobs;
}
export function taskResultJobs(result: unknown): AiJobPreview[] {
  const content = record(record(result).content);
  const items: unknown[] = [];
  if (content.job_info || content.jobInfo)
    items.push(content.job_info || content.jobInfo);
  for (const list of [content.jobs, content.job_list])
    if (Array.isArray(list)) items.push(...list);
  return items.flatMap((item) => {
    const row = record(item);
    const job = aiJobPreview(row.job_info || row.jobInfo || row);
    return job ? [job] : [];
  });
}
export function taskStatusLabel(value: unknown): string {
  const status = typeof value === "string" ? value.trim().toUpperCase() : "";
  return (
    (
      {
        CREATED: "已创建",
        PENDING: "等待中",
        RUNNING: "进行中",
        WORKING: "进行中",
        SUCCESS: "已完成",
        COMPLETED: "已完成",
        FAILED: "未完成",
        ERROR: "未完成",
        CANCELLED: "已取消",
        CANCELED: "已取消",
      } as Record<string, string>
    )[status] || "状态待确认"
  );
}
export interface AiState {
  conversationId?: string;
  parentId?: string;
  messages: JsonRecord[];
  streamedIds?: Set<string>;
}
const auxiliaryContentTypes = new Set([
  "career_analysis",
  "competitiveness_analyze",
  "multi_part_competitive_card",
  "home_job_diagnosis",
  "card_app_homepage_greet",
  "multi_part_app_homepage_greet",
  "local_greet_header",
  "feTool",
  "thinking",
  "card_thinking",
  "instruction",
  "douzi_work_mode_job_seeking",
  "douzi_work_mode_market_matching",
  "market_matching_init",
  "data_market_matching",
  "douzi_new_session",
  "local_new_conversation_divider",
]);
function eligibleAiParent(message: JsonRecord): boolean {
  const meta = record(message.metadata);
  return (
    ![
      meta.career_analysis_sse,
      meta.is_local_followup_card,
      meta.local_user_sending,
      meta.is_visually_hidden_from_conversation,
    ].some((value) => value === true) &&
    !["stop_by_user", "agent_job_chat"].includes(text(meta.style).trim()) &&
    !auxiliaryContentTypes.has(
      text(record(message.content).content_type).trim(),
    )
  );
}
// Apply only the documented, bounded message patch shapes. Unknown shapes are
// replaced by a canonical messages/list refresh after DONE, never interpreted as jobs.
export function applyAiEvent(state: AiState, event: AiSseEvent): void {
  const data = record(event.data);
  if (event.event === "create_conversation") {
    const id = positiveId(data.id);
    if (state.conversationId && id !== state.conversationId)
      throw new ProtocolError("Conversation changed during stream");
    state.conversationId = id;
  }
  if (event.event !== "delta") return;
  const value = record(data.v);
  if (data.o === "add" && value.id !== undefined) {
    const id = positiveId(value.id);
    if (value.conversation_id !== undefined) {
      const cid = positiveId(value.conversation_id);
      if (state.conversationId && cid !== state.conversationId)
        throw new ProtocolError("Conversation changed during stream");
      state.conversationId = cid;
    }
    const index = state.messages.findIndex(
      (message) => optionalAiMessageId(message.id) === id,
    );
    const copy = structuredClone(value);
    if (index < 0) state.messages.push(copy);
    else state.messages[index] = copy;
    (state.streamedIds ??= new Set()).add(id);
    // A repeated add updates that row; it does not make an older message the
    // latest conversation parent after a newer SSE message has arrived.
    if (index < 0 && eligibleAiParent(copy)) state.parentId = id;
    else if (!eligibleAiParent(copy) && state.parentId === id)
      state.parentId = undefined;
    return;
  }
  const targetId = optionalAiMessageId(data.id);
  const target =
    targetId &&
    state.messages.find(
      (message) => optionalAiMessageId(message.id) === targetId,
    );
  if (
    !target ||
    typeof data.p !== "string" ||
    !["append", "replace", "patch"].includes(String(data.o))
  )
    return;
  const path = data.p.replace(/^\//, "").split(/[/.]/).filter(Boolean);
  if (
    !path.length ||
    path.length > 12 ||
    path.some((key) => ["__proto__", "prototype", "constructor"].includes(key))
  )
    return;
  let parent: JsonRecord | unknown[] = target;
  for (const key of path.slice(0, -1)) {
    if (
      Array.isArray(parent) &&
      (!/^(0|[1-9]\d*)$/.test(key) || Number(key) >= parent.length)
    )
      return;
    const next = (parent as JsonRecord)[key];
    if (!next || typeof next !== "object") return;
    parent = next as JsonRecord;
  }
  const key = path.at(-1)!;
  if (
    Array.isArray(parent) &&
    (!/^(0|[1-9]\d*)$/.test(key) || Number(key) >= parent.length)
  )
    return;
  if (path.length === 1 && ["id", "conversation_id"].includes(key)) return;
  const row = parent as JsonRecord;
  if (
    data.o === "append" &&
    typeof row[key] === "string" &&
    typeof data.v === "string"
  )
    row[key] += data.v;
  else if (data.o === "replace") row[key] = structuredClone(data.v);
  else if (
    data.o === "patch" &&
    row[key] &&
    typeof row[key] === "object" &&
    !Array.isArray(row[key])
  ) {
    const patch = record(data.v);
    for (const [field, v] of Object.entries(patch))
      if (!["__proto__", "prototype", "constructor"].includes(field))
        (row[key] as JsonRecord)[field] = structuredClone(v);
  }
  (state.streamedIds ??= new Set()).add(targetId);
  if (state.parentId === targetId && !eligibleAiParent(target))
    state.parentId = undefined;
}
function hiddenAiMessage(message: JsonRecord): boolean {
  const meta = record(message.metadata);
  return (
    Boolean(meta.is_visually_hidden_from_conversation) ||
    meta.local_user_sending === true ||
    text(meta.style).trim() === "agent_job_chat"
  );
}
export function aiLines(messages: JsonRecord[]): ChatLine[] {
  return messages
    .filter((message) => !hiddenAiMessage(message))
    .map(
      (message): ChatLine => ({
        id: optionalAiMessageId(message.id) ?? text(message.id),
        role: record(message.author).role === "user" ? "user" : "assistant",
        text: messageText(message),
        jobs: aiMessageJobs(message),
      }),
    )
    .filter((line) => line.text.trim() || line.jobs?.length);
}
function includesStreamedContent(
  server: JsonRecord,
  streamed: JsonRecord,
): boolean {
  const meta = record(server.metadata);
  if (
    meta.is_visually_hidden_from_conversation ||
    text(meta.style).trim() === "agent_job_chat"
  )
    return true;
  if (meta.local_user_sending === true) return false;
  const oldText = messageText(streamed),
    newText = messageText(server);
  if (oldText && !newText.includes(oldText)) return false;
  const available = aiMessageJobs(server);
  for (const old of aiMessageJobs(streamed)) {
    const index = available.findIndex(
      (job) =>
        (
          ["title", "brand", "salary", "city", "experience", "degree"] as const
        ).every((field) => !old[field] || job[field] === old[field]) &&
        (!old.description || job.description.includes(old.description)) &&
        old.skills.every((skill) => job.skills.includes(skill)),
    );
    if (index < 0) return false;
    available.splice(index, 1);
  }
  return true;
}
/** A delayed history response must not replace newer, already displayed SSE content. */
export function mergeAiHistory(
  current: JsonRecord[],
  rows: JsonRecord[],
  conversationId: string,
  streamedIds: ReadonlySet<string> = new Set(
    current
      .map((row) => optionalAiMessageId(row.id))
      .filter((id): id is string => Boolean(id)),
  ),
): {
  messages: JsonRecord[];
  missingVisible: boolean;
  synchronizedIds: string[];
} {
  for (const row of rows) {
    if (
      row.conversation_id != null &&
      positiveId(row.conversation_id) !== conversationId
    )
      throw new ProtocolError("History belongs to a different conversation");
  }
  const key = (row: JsonRecord) => optionalAiMessageId(row.id) ?? text(row.id);
  const received = new Set<string>(),
    previous = new Map(
      current.filter((row) => row.id != null).map((row) => [key(row), row]),
    );
  const synchronizedIds: string[] = [];
  let missingVisible = false;
  const messages = rows.map((row) => {
    if (row.id == null) return row;
    const id = key(row);
    if (received.has(id))
      throw new ProtocolError("History contains a duplicate message ID");
    received.add(id);
    const streamed = previous.get(id);
    if (streamed && streamedIds.has(id)) {
      if (!includesStreamedContent(row, streamed)) {
        if (aiLines([streamed]).length) missingVisible = true;
        return streamed;
      }
      synchronizedIds.push(id);
    }
    return row;
  });
  const retained = current.filter(
    (row) => row.id != null && !received.has(key(row)),
  );
  return {
    messages: [...messages, ...retained],
    missingVisible: missingVisible || aiLines(retained).length > 0,
    synchronizedIds,
  };
}
export interface PendingAiLine extends ChatLine {
  role: "user";
  previousIds: ReadonlySet<string>;
}
/** Match only one new, visible server user message. Ambiguous echoes remain visible. */
export function mergeAiLines(
  messages: JsonRecord[],
  pending: PendingAiLine[],
): {
  lines: ChatLine[];
  pending: PendingAiLine[];
} {
  const lines = aiLines(messages);
  const validServerId = (id: string) => {
    try {
      positiveId(id);
      return true;
    } catch {
      return false;
    }
  };
  const matches = pending.map((draft) =>
    lines.filter(
      (line) =>
        line.role === "user" &&
        line.text.trim() === draft.text &&
        validServerId(line.id) &&
        !draft.previousIds.has(line.id),
    ),
  );
  const contenders = new Map<string, number>();
  for (const candidates of matches)
    for (const line of candidates)
      contenders.set(line.id, (contenders.get(line.id) || 0) + 1);
  const unresolved = pending.filter(
    (_draft, index) =>
      matches[index].length !== 1 || contenders.get(matches[index][0].id) !== 1,
  );
  const result = [...lines];
  for (const draft of unresolved) {
    const before = result.findIndex(
      (line) =>
        !line.id.startsWith("local-") && !draft.previousIds.has(line.id),
    );
    const { previousIds: _previousIds, ...line } = draft;
    result.splice(before < 0 ? result.length : before, 0, line);
  }
  return { lines: result, pending: unresolved };
}
/** Require both ends of a live message to match the active one-to-one chat. */
export function isChatPeerMessage(
  value: unknown,
  self: string,
  peer: string,
): boolean {
  if (!self || !peer || self === peer) return false;
  const message = record(value),
    from = text(record(message.from).uid),
    to = text(record(message.to).uid);
  return (from === self && to === peer) || (from === peer && to === self);
}
const chatStatusRank: Record<string, number> = {
  已排队: 0,
  服务器已接收: 1,
  "结果未确认，请核对会话": 2,
  服务器已确认: 3,
  已读: 4,
};
export function advanceChatStatus(line: ChatLine, status: string): void {
  if (
    (chatStatusRank[status] ?? -1) >= (chatStatusRank[line.status ?? ""] ?? -1)
  )
    line.status = status;
}
export function errorMessage(error: unknown, write = false): string {
  const name = error instanceof Error ? error.name : "";
  const code = record(error).code;
  if (code === 7002) return "验证码无效或已过期，请重新获取";
  if (code === 400403) return "此账号需要邀请码，请联系服务方";
  if (code === 2002) return "账号暂不可用，请联系服务方";
  if (record(error).status === 429) return "操作过于频繁，请稍后重试";
  if (name === "AbortError") return "已停止本次请求";
  if (
    [
      "ReauthenticationRequiredError",
      "AuthenticationError",
      "LoginRejectedError",
    ].includes(name)
  )
    return "登录已失效或验证码无效，请重新登录";
  if (name === "LoginBootstrapError")
    return "已取得登录凭证，账号资料暂未加载成功，可稍后刷新";
  if (name === "SessionChangedError") return "账号已切换，本次操作已终止";
  if (name === "IncompleteStreamError")
    return "回复连接提前结束，请刷新对话核对结果";
  if (name === "ConfirmationRejectedError")
    return "服务未接受此次投递，请刷新岗位状态";
  if (name === "PendingSelectionChangedError")
    return "岗位记录重复或已更新，请刷新后重新选择";
  if (name === "RuntimeAssociationRequiredError")
    return "岗位与招聘方信息未能核对，请刷新投递记录";
  if (name === "BossHistoryUnavailableError")
    return "暂无法建立会话，请刷新投递记录核对联系状态";
  if (write) return "未能确认操作结果，请先刷新记录核对，避免重复提交";
  return "连接或数据格式异常，请检查服务配置后重试";
}

import { reactive, toRaw } from "vue";
import { Capacitor } from "@capacitor/core";
import { Browser } from "@capacitor/browser";
import { App as NativeApp } from "@capacitor/app";
import {
  BossHttpClient,
  BossImClient,
  TaskDeliveryClient,
  buildDouziText,
  buildPendingRowConfirmation,
  createAuthenticatedClient,
  enrichDeliveryRecords,
  requireRows,
  scopedId,
  selectPendingRow,
} from "@recovered/zhijue-ai-sdk";
import type {
  AuthSession,
  BossCredentials,
  CaptchaProof,
  JsonRecord,
  SseSession,
} from "@recovered/zhijue-ai-sdk";
import {
  MobileBridge,
  createNativeBossFactory,
  createNativeFetch,
  isNative,
} from "./native.ts";
import {
  advanceChatStatus,
  aiLines,
  apiOrigin,
  applyAiEvent,
  deliveryContact,
  errorMessage,
  isChatPeerMessage,
  mergeAiHistory,
  mergeAiLines,
  pendingCard,
  record,
  text,
} from "./models.ts";
import type {
  AiState,
  ChatLine,
  Contact,
  JobCard,
  PendingAiLine,
} from "./models.ts";
import { demoAiJobs, demoContacts, demoJobs, welcome } from "./demo.ts";

type Runtime = ReturnType<typeof createAuthenticatedClient>;
const stored = () => {
  try {
    return record(
      JSON.parse(localStorage.getItem("geekgeekrun.config") || "{}"),
    );
  } catch {
    return {};
  }
};
export function createWorkspace() {
  const settings = stored();
  const state = reactive({
    tab: "assistant",
    demo: true,
    origin: text(settings.origin),
    verificationUrl: text(settings.verificationUrl),
    loggedIn: false,
    userName: "求职者",
    busy: "",
    error: "",
    notice: "",
    aiReceiving: false,
    connection: "未连接",
    ai: [{ id: "welcome", role: "assistant", text: welcome }] as ChatLine[],
    jobs: demoJobs(),
    contacts: demoContacts(),
    chat: [] as ChatLine[],
    tasks: [] as JsonRecord[],
    results: [] as JsonRecord[],
    currentContact: null as Contact | null,
    workModeSignal: "",
    expiresAt: 0,
    privacy: false,
  });
  let runtime: Runtime | undefined;
  let scopeVersion = 0;
  let stream: SseSession | undefined;
  let im: BossImClient | undefined;
  let credentials: BossCredentials | undefined;
  let peerId = "";
  let chatVersion = 0;
  let aiState: AiState = { messages: [] };
  let pendingAi: PendingAiLine[] = [];
  let aiGeneration = 0;
  let pendingListRevision = 0;
  const pendingOwners = new WeakMap<
    object,
    { scope: number; revision: number }
  >();
  let unsubscribe: (() => void) | undefined;
  let proofNonce = "";
  let proofPhone = "";
  let verificationProof: CaptchaProof | undefined;
  let vaultQueue: Promise<unknown> = Promise.resolve();
  const nativeFetch = isNative() ? createNativeFetch(MobileBridge) : undefined;
  const nativeBossFactory = isNative()
    ? createNativeBossFactory(MobileBridge)
    : undefined;
  function resetViews() {
    chatVersion++;
    aiGeneration++;
    stream?.abort();
    stream = undefined;
    im?.disconnect();
    im = undefined;
    credentials = undefined;
    peerId = "";
    aiState = { messages: [] };
    pendingAi = [];
    state.aiReceiving = false;
    state.ai = [];
    state.jobs = [];
    state.contacts = [];
    state.tasks = [];
    state.results = [];
    state.chat = [];
    state.currentContact = null;
    state.workModeSignal = "";
    state.connection = "未连接";
    state.userName = "求职者";
  }
  function persist() {
    if (!runtime || !isNative()) return;
    const session = runtime.sessions.exportSession();
    const value = session
      ? JSON.stringify({ origin: state.origin, session })
      : null;
    vaultQueue = vaultQueue
      .catch(() => {})
      .then(() =>
        value
          ? MobileBridge.writeSession({ value })
          : MobileBridge.clearSession(),
      )
      .catch(() => {
        state.notice = "凭证未能保存，退出应用后需要重新登录";
      });
  }
  function detach() {
    scopeVersion++;
    unsubscribe?.();
    unsubscribe = undefined;
    resetViews();
    runtime?.client.dispose();
    runtime = undefined;
    state.loggedIn = false;
    state.expiresAt = 0;
  }
  function configure(origin: string) {
    detach();
    state.origin = apiOrigin(origin);
    runtime = createAuthenticatedClient({
      baseUrl: state.origin,
      fetch: nativeFetch,
    });
    const current = runtime;
    unsubscribe = current.sessions.onSessionChange(() => {
      if (current !== runtime) return;
      scopeVersion++;
      resetViews();
      state.loggedIn = current.sessions.authenticated;
      state.expiresAt = current.sessions.snapshot().expiresAt ?? 0;
      persist();
    });
    localStorage.setItem(
      "geekgeekrun.config",
      JSON.stringify({
        origin: state.origin,
        verificationUrl: state.verificationUrl,
      }),
    );
  }
  function live() {
    if (state.demo || !runtime) throw new Error("请先连接服务");
    if (!runtime.sessions.authenticated)
      throw Object.assign(new Error("需要登录"), {
        name: "ReauthenticationRequiredError",
      });
    return runtime;
  }
  async function run(
    label: string,
    operation: () => Promise<void>,
    write = false,
  ) {
    if (state.busy) return;
    state.busy = label;
    state.error = "";
    state.notice = "";
    const owner = scopeVersion;
    try {
      await operation();
    } catch (error) {
      if (owner === scopeVersion || label === "login") {
        state.error = errorMessage(error, write);
        if (label === "chat") state.connection = "连接已断开";
        if (runtime) {
          state.loggedIn = runtime.sessions.authenticated;
          state.expiresAt = runtime.sessions.snapshot().expiresAt ?? 0;
          persist();
        }
      }
    } finally {
      if (state.busy === label) state.busy = "";
    }
  }
  function connect(origin: string, verificationUrl: string) {
    try {
      if (verificationUrl) {
        const u = new URL(verificationUrl);
        if (u.protocol !== "https:" || u.username || u.password || u.hash)
          throw new TypeError("HTTPS verification URL required");
      }
      state.verificationUrl = verificationUrl.trim();
      configure(origin);
      state.demo = false;
      state.notice = "服务已配置，请使用验证码登录";
      return true;
    } catch {
      state.error = "请输入有效的 HTTPS 服务地址和验证页面地址";
      return false;
    }
  }
  function experience() {
    detach();
    state.demo = true;
    state.ai = [{ id: "welcome", role: "assistant", text: welcome }];
    state.jobs = demoJobs();
    state.contacts = demoContacts();
    state.error = "";
    state.notice = "体验数据已重置";
  }
  async function restore() {
    if (!isNative() || !state.origin) return;
    const origin = state.origin;
    let ownedVersion = scopeVersion;
    const clearOwnedVault = () => {
      const version = ownedVersion;
      vaultQueue = vaultQueue
        .catch(() => {})
        .then(() => {
          if (version === scopeVersion) return MobileBridge.clearSession();
        });
      return vaultQueue;
    };
    try {
      const saved = await MobileBridge.readSession();
      if (ownedVersion !== scopeVersion || origin !== state.origin) return;
      if (!saved.value) return;
      const parsed = JSON.parse(saved.value) as {
        origin: string;
        session: AuthSession;
      };
      if (apiOrigin(parsed.origin) !== apiOrigin(origin)) return;
      configure(origin);
      ownedVersion = scopeVersion;
      if (parsed.session.expiresAt <= Date.now()) {
        await clearOwnedVault();
        return;
      }
      runtime!.sessions.setSession(parsed.session);
      state.demo = false;
      state.notice = "已恢复本机登录，可手动刷新数据";
    } catch {
      await clearOwnedVault().catch(() => {});
    }
  }
  async function openVerification(phone: string) {
    if (!/^1\d{10}$/.test(phone)) {
      state.error = "请输入正确的手机号";
      return;
    }
    if (!state.verificationUrl) {
      state.error = "请先配置服务方提供的验证页面";
      return;
    }
    if (!isNative()) {
      state.error = "网页预览仅支持输入已获取的验证码；验证回调需要安装应用";
      return;
    }
    proofNonce = crypto.randomUUID();
    proofPhone = phone;
    verificationProof = undefined;
    const url = new URL(state.verificationUrl);
    url.searchParams.set("phone", phone);
    url.searchParams.set("state", proofNonce);
    url.searchParams.set("redirect_uri", "geekgeekrun://auth/proof");
    await Browser.open({ url: url.toString() });
  }
  async function onUrl(url: string) {
    try {
      const u = new URL(url);
      if (
        u.protocol !== "geekgeekrun:" ||
        u.host !== "auth" ||
        u.pathname !== "/proof" ||
        !proofNonce ||
        u.searchParams.get("state") !== proofNonce
      )
        return;
      proofNonce = "";
      const raw = u.searchParams.get("proof");
      if (!raw || raw.length > 16000) throw new Error();
      const p = JSON.parse(raw);
      if (![1, 3, 4].includes(p.type)) throw new Error();
      verificationProof = p;
      await Browser.close();
      await run(
        "code",
        async () => {
          if (!runtime) throw new Error();
          await runtime.auth.sendPhoneCode(proofPhone, verificationProof!);
          verificationProof = undefined;
          state.notice = "验证码已发送，请查收短信";
        },
        true,
      );
    } catch {
      verificationProof = undefined;
      state.error = "验证回调不完整，请重新完成验证";
    }
  }
  async function login(phone: string, code: string) {
    await run("login", async () => {
      if (!runtime || state.demo) throw new Error();
      if (!/^1\d{10}$/.test(phone) || !/^\d{4,8}$/.test(code))
        throw Object.assign(new Error(), { name: "LoginRejectedError" });
      const out = await runtime.auth.loginWithPhoneCode(phone, code, {
        platform: Capacitor.getPlatform() === "ios" ? "ios" : "android",
      });
      state.userName = text(out.profile?.data?.name, "求职者");
      state.notice =
        out.authorizationRequired === true
          ? "登录成功；请在账号页完成 BOSS 数据授权"
          : "登录成功，可开始对话";
    });
  }
  async function authorize() {
    await run(
      "authorize",
      async () => {
        const rt = live();
        await rt.auth.authorizeBossData();
        state.notice = "BOSS 数据授权流程已完成";
      },
      true,
    );
  }
  async function logout() {
    await run("logout", async () => {
      const current = runtime;
      let serverConfirmed = false;
      try {
        if (current?.sessions.hasSession) {
          await current.auth.logout();
          serverConfirmed = true;
        }
      } finally {
        current?.sessions.clear();
        await vaultQueue;
        await MobileBridge.clearSession().catch(() => {});
        state.loggedIn = false;
        state.notice = serverConfirmed
          ? "已退出登录并清除本机凭证"
          : "本机登录已清除，服务端退出尚未确认";
      }
    });
  }
  async function canonical(rt: Runtime, version: number) {
    const conversationId = aiState.conversationId;
    if (!conversationId) return { synced: false, missingVisible: false };
    const response = await rt.client.messages({
      conversation_id: conversationId,
    });
    if (version !== scopeVersion)
      return { synced: false, missingVisible: false };
    const rows = requireRows(response, "messages/list");
    const merged = mergeAiHistory(
      aiState.messages,
      rows,
      conversationId,
      aiState.streamedIds,
    );
    aiState.messages = merged.messages;
    for (const id of merged.synchronizedIds) aiState.streamedIds?.delete(id);
    renderAI();
    // History ordering is not verified. Keep the parent observed in this SSE
    // round; never replace it with an assumed newest/oldest array element.
    return { synced: true, missingVisible: merged.missingVisible };
  }
  function renderAI() {
    const merged = mergeAiLines(aiState.messages, pendingAi);
    pendingAi = merged.pending;
    state.ai = merged.lines;
  }
  function setPendingStatus(id: string, status: string) {
    const pending = pendingAi.find((line) => line.id === id);
    if (pending) pending.status = status;
    renderAI();
  }
  async function sendAI(input: string) {
    if (!input.trim()) return false;
    let submitted = false;
    await run(
      "ai",
      async () => {
        if (state.demo) {
          submitted = true;
          const generation = ++aiGeneration;
          state.aiReceiving = true;
          state.ai.push({
            id: crypto.randomUUID(),
            role: "user",
            text: input.trim(),
          });
          await new Promise((resolve) => setTimeout(resolve, 350));
          if (generation !== aiGeneration) return;
          state.aiReceiving = false;
          state.ai.push({
            id: crypto.randomUUID(),
            role: "assistant",
            text: "我整理了 3 个示例岗位，覆盖前端、AI 应用和移动端方向。\n\n这些是虚构数据。连接你有权使用的服务后，可获取真实结果。",
            jobs: demoAiJobs(),
          });
          return;
        }
        const rt = live(),
          version = scopeVersion;
        submitted = true;
        const localId = "local-" + crypto.randomUUID();
        pendingAi.push({
          id: localId,
          role: "user",
          text: input.trim(),
          status: "发送中",
          previousIds: new Set(
            aiLines(aiState.messages).map((message) => message.id),
          ),
        });
        renderAI();
        let next: SseSession | undefined;
        try {
          next = rt.client.userSay(
            buildDouziText(input, {
              context: {
                parent: aiState.parentId,
                conversation_id: aiState.conversationId,
              },
            }),
          );
          stream = next;
          state.aiReceiving = true;
          for await (const event of next) {
            if (version !== scopeVersion) return;
            applyAiEvent(aiState, event);
            renderAI();
            if (event.workModeSignal)
              state.workModeSignal = event.workModeSignal;
          }
          const completion = await next.completion;
          if (completion.termination === "done" && version === scopeVersion) {
            state.aiReceiving = false;
            state.notice = "正在同步对话…";
            setPendingStatus(localId, "状态待核对");
            try {
              const result = await canonical(rt, version);
              if (version === scopeVersion)
                state.notice = !result.synced
                  ? "回复已完成，暂不能同步对话。"
                  : result.missingVisible
                    ? "部分记录暂未在历史中出现，已保留当前显示。"
                    : "回复已完成，可查看任务进度。";
            } catch {
              if (version === scopeVersion) {
                state.loggedIn = rt.sessions.authenticated;
                state.expiresAt = rt.sessions.snapshot().expiresAt ?? 0;
                if (!state.loggedIn) {
                  persist();
                  state.notice = "回复已收到；登录已失效，请先保存内容再重新登录。";
                } else state.notice = "回复已完成，对话同步失败，可稍后刷新。";
              }
              return;
            }
          }
        } catch (error) {
          if (version === scopeVersion) setPendingStatus(localId, "状态待核对");
          if (next?.signal.aborted) {
            if (version === scopeVersion)
              state.notice = "已停止接收，任务状态可在任务进度中查看。";
            return;
          }
          throw error;
        } finally {
          if (stream === next) {
            stream = undefined;
            state.aiReceiving = false;
          }
        }
      },
      true,
    );
    return submitted;
  }
  async function stopAI() {
    aiGeneration++;
    stream?.abort();
    stream = undefined;
    state.aiReceiving = false;
    state.notice = state.demo
      ? "已停止体验回复。"
      : "已停止接收，任务状态可在任务进度中查看。";
  }
  async function refreshAI() {
    await run("history", async () => {
      const rt = live();
      const version = scopeVersion,
        result = await canonical(rt, version);
      if (version === scopeVersion && (!result.synced || result.missingVisible))
        state.notice = !result.synced
          ? "暂无可刷新的对话记录。"
          : "部分记录暂未在历史中出现，已保留当前显示。";
    });
  }
  function newConversation() {
    if (state.busy) return;
    aiState = { messages: [] };
    pendingAi = [];
    state.ai = [{ id: "welcome", role: "assistant", text: welcome }];
    state.tasks = [];
    state.results = [];
    state.workModeSignal = "";
    state.error = "";
    state.notice = "已开始新对话；先前的后台任务可能仍在运行";
  }
  async function refreshTasks() {
    await run("tasks", async () => {
      if (state.demo) {
        state.tasks = [{ id: 9401, status: "COMPLETED", messageId: 9402 }];
        state.results = [
          {
            id: 9403,
            status: "COMPLETED",
            content: {
              summary: "已找到 3 个示例岗位",
              jobs: demoJobs().map((job) =>
                record(record(job.raw.content).job_info),
              ),
            },
          },
        ];
        return;
      }
      const rt = live(),
        v = scopeVersion;
      if (!aiState.conversationId) {
        state.notice = "先发送一条消息，建立对话后再查询任务";
        return;
      }
      const rows = requireRows(
        await new TaskDeliveryClient(rt.client).tasks(
          scopedId("AiConversationId", aiState.conversationId),
          rt.client.sessionOptions(),
        ),
        "task/list",
      );
      if (v !== scopeVersion) return;
      state.tasks = rows;
      state.results = [];
    });
  }
  async function taskResults(task: JsonRecord) {
    await run("results", async () => {
      if (state.demo) return;
      const rt = live(),
        v = scopeVersion;
      const rows = requireRows(
        await new TaskDeliveryClient(rt.client).results(
          scopedId("AiTaskId", task.id),
          rt.client.sessionOptions(),
        ),
        "result/list",
      );
      if (v === scopeVersion) state.results = rows;
    });
  }
  async function refreshJobs() {
    await run("jobs", async () => {
      if (state.demo) {
        state.jobs = demoJobs();
        return;
      }
      const rt = live(),
        v = scopeVersion,
        revision = ++pendingListRevision;
      try {
        const rows = requireRows(
          await new TaskDeliveryClient(rt.client).pending(
            rt.client.sessionOptions(),
          ),
          "pending",
        );
        if (v !== scopeVersion) return;
        const cards = rows.map(pendingCard);
        if (new Set(cards.map((card) => card.id)).size !== cards.length)
          throw Object.assign(new Error(), {
            name: "PendingSelectionChangedError",
          });
        for (const card of cards)
          pendingOwners.set(card, { scope: v, revision });
        state.jobs = cards;
      } catch (error) {
        if (v === scopeVersion && revision === pendingListRevision)
          state.jobs = [];
        throw error;
      }
    });
  }
  function selectJob(job: JobCard): JobCard {
    const raw = toRaw(job);
    const copy = JSON.parse(JSON.stringify(raw)) as JobCard;
    const owner = pendingOwners.get(raw);
    if (owner) pendingOwners.set(copy, owner);
    return copy;
  }
  async function confirmJob(job: JobCard) {
    await run(
      "delivery",
      async () => {
        if (state.demo) {
          state.jobs = state.jobs.filter((row) => row.id !== job.id);
          state.notice = "体验投递已确认，没有向外部服务发送请求";
          return;
        }
        const rt = live(),
          v = scopeVersion;
        const owner = pendingOwners.get(toRaw(job));
        if (
          !owner ||
          owner.scope !== v ||
          owner.revision !== pendingListRevision
        )
          throw Object.assign(new Error(), {
            name: "PendingSelectionChangedError",
          });
        const scope = rt.client.sessionOptions();
        let original: ReturnType<typeof selectPendingRow>;
        try {
          const id = scopedId("PendingResultId", job.id);
          original = selectPendingRow([job.raw], id, scope);
          const selection = selectPendingRow(
            state.jobs.map((row) => row.raw),
            id,
            scope,
          );
          if (
            JSON.stringify(buildPendingRowConfirmation(original)) !==
            JSON.stringify(buildPendingRowConfirmation(selection))
          )
            throw new Error();
        } catch {
          throw Object.assign(new Error(), {
            name: "PendingSelectionChangedError",
          });
        }
        await new TaskDeliveryClient(rt.client).confirmPending(original);
        if (v !== scopeVersion) return;
        state.jobs = state.jobs.filter((row) => row.id !== job.id);
        state.notice = "已提交确认，实际状态请刷新投递记录核对";
      },
      true,
    );
  }
  async function refreshContacts() {
    await run("contacts", async () => {
      if (state.demo) {
        state.contacts = demoContacts();
        return;
      }
      const rt = live(),
        v = scopeVersion,
        http = new BossHttpClient(rt.client),
        scope = rt.client.sessionOptions();
      let rows = await http.deliveryRecords({}, scope);
      const ids = rows
        .map((row) => row.zpJobId || record(row.jobSnapshot).jobId)
        .filter(Boolean) as string[];
      if (ids.length)
        rows = enrichDeliveryRecords(
          rows,
          await http.lookupDeliveryJobs(ids, scope),
        );
      const contacts = rows.map(deliveryContact);
      if (v === scopeVersion) state.contacts = contacts;
    });
  }
  async function openContact(contact: Contact) {
    await run("chat", async () => {
      const connectionVersion = ++chatVersion;
      im?.disconnect();
      im = undefined;
      state.currentContact = contact;
      state.chat = [];
      state.connection = "正在连接";
      if (state.demo) {
        state.connection = "体验会话";
        state.chat = [
          {
            id: "demo-hi",
            role: "assistant",
            text: "你好，很高兴认识你。这是体验会话，消息仅保留在本次体验中。",
          },
        ];
        return;
      }
      const rt = live(),
        v = scopeVersion,
        epoch = rt.sessions.epoch,
        scope = { sessionEpoch: epoch },
        http = new BossHttpClient(rt.client);
      if (!nativeBossFactory) throw new Error("Native transport required");
      const resolved = await http.resolvePeer(
        { jobId: contact.jobId, friendId: contact.peerId },
        scope,
      );
      const creds = await http.getCredentials(scope);
      const history = await http.history(
        { userId: creds.zpUserId, friendId: resolved.friendId },
        scope,
      );
      if (v !== scopeVersion || connectionVersion !== chatVersion) return;
      if (history.code !== 0)
        throw Object.assign(new Error("History unavailable"), {
          name: "BossHistoryUnavailableError",
        });
      const historyRows = history.result?.messageList ?? [];
      state.chat = historyRows.map((value, index) => {
        const m = record(value),
          body = record(m.body),
          from = record(m.from);
        return {
          id: text(m.mid, String(index)),
          role:
            text(from.uid || m.fromUid) === creds.zpUserId
              ? ("user" as const)
              : ("assistant" as const),
          text: text(body.text || m.text, "[暂不支持的消息类型]"),
        };
      });
      credentials = creds;
      peerId = resolved.friendId;
      const socket = new BossImClient({
        credentials: creds,
        webSocketFactory: nativeBossFactory,
      });
      im = socket;
      socket.on("state", (status) => {
        if (
          v === scopeVersion &&
          connectionVersion === chatVersion &&
          im === socket
        )
          state.connection =
            status === "connected"
              ? "已连接"
              : status === "connecting"
                ? "正在连接"
                : "连接已断开";
      });
      socket.on("message", (message) => {
        if (
          v !== scopeVersion ||
          connectionVersion !== chatVersion ||
          im !== socket
        )
          return;
        const m = record(message),
          from = record(m.from);
        if (!isChatPeerMessage(m, creds.zpUserId, resolved.friendId)) return;
        const identifiers = [text(m.mid), text(m.cmid)].filter(Boolean);
        if (state.chat.some((line) => identifiers.includes(line.id))) return;
        state.chat.push({
          id: text(m.mid, crypto.randomUUID()),
          role: text(from.uid) === creds.zpUserId ? "user" : "assistant",
          text: text(record(m.body).text, "[暂不支持的消息类型]"),
        });
      });
      socket.on("error", () => {
        if (
          v === scopeVersion &&
          connectionVersion === chatVersion &&
          im === socket
        )
          state.error = "聊天连接中断，请手动重新连接；未自动重发消息";
      });
      await socket.connect();
    });
  }
  async function sendBoss(input: string) {
    if (!input.trim()) return;
    await run(
      "send",
      async () => {
        if (state.demo) {
          state.chat.push({
            id: crypto.randomUUID(),
            role: "user",
            text: input.trim(),
            status: "体验消息",
          });
          return;
        }
        live();
        if (!im || !credentials || !peerId) throw new Error();
        const v = scopeVersion,
          connectionVersion = chatVersion,
          handle = im.sendText({ to: peerId, text: input.trim() });
        const line: ChatLine = {
          id: handle.cmid,
          role: "user",
          text: input.trim(),
          status: "已排队",
        };
        state.chat.push(line);
        const update = (status: string) => {
          if (v !== scopeVersion || connectionVersion !== chatVersion) return;
          const row = state.chat.find((item) => item.id === handle.cmid);
          if (row) advanceChatStatus(row, status);
        };
        void handle.brokerReceived
          .then(() => update("服务器已接收"))
          .catch(() => {});
        void handle.read.then(() => update("已读")).catch(() => {});
        try {
          await handle.brokerAck;
          update("服务器已确认");
        } catch (error) {
          update("结果未确认，请核对会话");
          throw error;
        }
      },
      true,
    );
  }
  function closeContact() {
    chatVersion++;
    im?.disconnect();
    im = undefined;
    credentials = undefined;
    peerId = "";
    state.currentContact = null;
    state.chat = [];
    state.connection = "未连接";
  }
  if (isNative()) {
    void NativeApp.addListener("appUrlOpen", (event) => {
      void onUrl(event.url);
    });
    void NativeApp.addListener("appStateChange", (event) => {
      if (!event.isActive) {
        stream?.abort();
        chatVersion++;
        im?.disconnect();
        im = undefined;
        credentials = undefined;
        peerId = "";
        state.connection = "连接已断开";
      } else if (
        runtime?.sessions.hasSession &&
        !runtime.sessions.authenticated
      ) {
        state.loggedIn = false;
        state.expiresAt = 0;
        state.notice = "登录已过期，请重新登录";
      }
    });
  }
  void restore();
  return {
    state,
    connect,
    experience,
    openVerification,
    login,
    authorize,
    logout,
    sendAI,
    stopAI,
    refreshAI,
    newConversation,
    refreshTasks,
    taskResults,
    refreshJobs,
    selectJob,
    confirmJob,
    refreshContacts,
    openContact,
    closeContact,
    sendBoss,
  };
}

import test from "node:test";
import assert from "node:assert/strict";
import {
  createAuthenticatedClient,
  buildPendingRowConfirmation,
  scopedId,
  selectPendingRow,
  TaskDeliveryClient,
  SseSession,
} from "@recovered/zhijue-ai-sdk";
import {
  advanceChatStatus,
  aiLines,
  applyAiEvent,
  apiOrigin,
  deliveryContact,
  isChatPeerMessage,
  mergeAiHistory,
  mergeAiLines,
  pendingCard,
  errorMessage,
  taskResultJobs,
  taskStatusLabel,
} from "../src/services/models.ts";
import {
  createNativeBossFactory,
  createNativeFetch,
  fromBase64,
  toBase64,
} from "../src/services/native.ts";
const pending = () => ({
  id: 501,
  content: {
    job_info: { jobId: 601, bossId: 701, title: "测试岗位", skills: ["Vue"] },
  },
});
const tick = () => new Promise((resolve) => setImmediate(resolve));
function bridge(overrides = {}) {
  const listeners = {},
    calls = [];
  return {
    calls,
    listeners,
    addListener: async (name, listener) => {
      listeners[name] = listener;
      return { remove: async () => {} };
    },
    request: async (options) => {
      calls.push(options);
      return {
        status: 200,
        headers: { "content-type": "application/json" },
        data: toBase64(new TextEncoder().encode('{"code":0,"result":[]}')),
      };
    },
    stream: async (options) => {
      calls.push(options);
    },
    cancel: async (options) => {
      calls.push({ cancel: options.id });
    },
    openSocket: async (options) => {
      calls.push(options);
    },
    sendSocket: async (options) => {
      calls.push({ send: options });
    },
    closeSocket: async (options) => {
      calls.push({ close: options.id });
    },
    ...overrides,
  };
}
test("pending confirmation uses independently selected P.id without inventing task or result IDs", async () => {
  const requests = [];
  const rt = createAuthenticatedClient({
    baseUrl: "https://service.example",
    fetch: async (url, init) => {
      requests.push({ url, body: JSON.parse(init.body) });
      return Response.json({ code: 0, result: { status: "ADD_FRIEND" } });
    },
  });
  rt.sessions.setSession({
    accessToken: "fixture",
    userId: 1,
    expiresAt: Date.now() + 60000,
  });
  const row = pending(),
    selection = selectPendingRow(
      [row],
      scopedId("PendingResultId", 501),
      rt.client.sessionOptions(),
    );
  row.content.job_info.title = "changed";
  const outcome = await new TaskDeliveryClient(rt.client).confirmPending(
    selection,
  );
  assert.equal(outcome.status, "ADD_FRIEND");
  assert.equal(outcome.resumeAttachmentReceipt, "unknown");
  assert.equal(requests.length, 1);
  assert.equal(requests[0].body.messageId, 501);
  assert.equal(requests[0].body.jobDetail.jobId, 601);
  assert.equal(requests[0].body.jobDetail.title, "测试岗位");
  assert.equal("taskId" in requests[0].body, false);
  rt.client.dispose();
});
test("pending identity tampering and cross-account submission fail before a write", async () => {
  let writes = 0;
  const rt = createAuthenticatedClient({
    baseUrl: "https://service.example",
    fetch: async () => {
      writes++;
      return Response.json({});
    },
  });
  rt.sessions.setSession({ accessToken: "a", expiresAt: Date.now() + 60000 });
  const selected = selectPendingRow(
    [pending()],
    scopedId("PendingResultId", 501),
    rt.client.sessionOptions(),
  );
  selected.raw.id = 999;
  assert.throws(
    () => buildPendingRowConfirmation(selected),
    /identity changed/,
  );
  const original = selectPendingRow(
    [pending()],
    scopedId("PendingResultId", 501),
    rt.client.sessionOptions(),
  );
  rt.sessions.setSession({ accessToken: "b", expiresAt: Date.now() + 60000 });
  await assert.rejects(
    new TaskDeliveryClient(rt.client).confirmPending(original),
    { name: "SessionChangedError" },
  );
  assert.equal(writes, 0);
  rt.client.dispose();
});
test("confirmation uncertainty is not retried or shown as successful delivery", async () => {
  let writes = 0;
  const rt = createAuthenticatedClient({
    baseUrl: "https://service.example",
    fetch: async () => {
      writes++;
      return Response.json({ code: 0, result: { status: "PENDING" } });
    },
  });
  rt.sessions.setSession({ accessToken: "a", expiresAt: Date.now() + 60000 });
  const selected = selectPendingRow(
    [pending()],
    scopedId("PendingResultId", 501),
    rt.client.sessionOptions(),
  );
  await assert.rejects(
    new TaskDeliveryClient(rt.client).confirmPending(selected),
    { name: "ConfirmationRejectedError" },
  );
  assert.equal(writes, 1);
  assert.match(errorMessage(new Error(), true), /核对/);
  rt.client.dispose();
});
test("card and contact namespaces come from their own payloads, not AI task fields", () => {
  assert.equal(pendingCard(pending()).id, "501");
  assert.throws(() => pendingCard({ id: 1, task_result_id: 501 }));
  const contact = deliveryContact({
    id: 801,
    zpJobId: 901,
    zpBossUid: 1001,
    jobSnapshot: { jobId: 902, bossId: 1002, bossName: "模拟招聘方" },
  });
  assert.equal(contact.id, "801");
  assert.equal(contact.jobId, "902");
  assert.equal(contact.peerId, "1001");
  for (const url of [
    "http://service.example",
    "https://name:secret@service.example",
    "https://service.example/path",
    "https://service.example/?token=a",
  ])
    assert.throws(() => apiOrigin(url));
  assert.equal(
    apiOrigin("https://service.example/"),
    "https://service.example",
  );
});
test("AI reducer keeps conversation ownership and refuses prototype patch paths", () => {
  const state = { messages: [] };
  const ev = (data) => ({
    event: "delta",
    data,
    done: false,
    raw: { data: "" },
  });
  applyAiEvent(
    state,
    ev({
      o: "add",
      v: {
        id: 11,
        conversation_id: 10,
        content: { parts: [{ text: "你好" }] },
      },
    }),
  );
  applyAiEvent(
    state,
    ev({ o: "append", id: 11, p: "/content/parts/0/text", v: "世界" }),
  );
  assert.equal(state.messages[0].content.parts[0].text, "你好世界");
  applyAiEvent(
    state,
    ev({ o: "replace", id: 11, p: "/__proto__/polluted", v: true }),
  );
  assert.equal({}.polluted, undefined);
  assert.throws(
    () =>
      applyAiEvent(state, ev({ o: "add", v: { id: 12, conversation_id: 99 } })),
    /Conversation changed/,
  );
});
test("AI job cards remain display-only and task results never become pending IDs", () => {
  const job = {
    jobId: 601,
    bossId: 701,
    title: "测试岗位",
    brand: "示例公司",
    salary: "20K",
    description: "岗位说明",
  };
  const message = {
    id: 11,
    author: { role: "assistant" },
    content: {
      parts: [
        {
          content_type: "job_list",
          content: [{ content_type: "job", content: job, task_result_id: 501 }],
        },
      ],
    },
  };
  const [line] = aiLines([message]);
  assert.equal(line.text, "");
  assert.equal(line.jobs.length, 1);
  assert.equal(line.jobs[0].title, "测试岗位");
  assert.equal("id" in line.jobs[0], false);
  assert.equal("raw" in line.jobs[0], false);
  assert.equal("task_result_id" in line.jobs[0], false);
  const results = taskResultJobs({
    id: 501,
    content: { job_info: job, jobs: [{ title: "另一个岗位" }] },
  });
  assert.deepEqual(
    results.map((item) => item.title),
    ["测试岗位", "另一个岗位"],
  );
  assert.ok(results.every((item) => !("id" in item) && !("raw" in item)));
  assert.deepEqual(
    taskResultJobs({ id: 501, content: { summary: "只是总结" } }),
    [],
  );
  assert.equal(taskStatusLabel("RUNNING"), "进行中");
  assert.equal(taskStatusLabel("SUCCESS"), "已完成");
  assert.equal(taskStatusLabel("unknown-server-status"), "状态待确认");
});
test("AI parent skips hidden and auxiliary messages; patches cannot grow sparse arrays or replace identity", () => {
  const state = { messages: [] },
    ev = (data) => ({ event: "delta", data, done: false, raw: { data: "" } });
  applyAiEvent(
    state,
    ev({
      o: "add",
      v: {
        id: 11,
        content: { content_type: "text", parts: [{ text: "回复" }] },
      },
    }),
  );
  applyAiEvent(
    state,
    ev({
      o: "add",
      v: { id: 12, metadata: { is_visually_hidden_from_conversation: true } },
    }),
  );
  applyAiEvent(
    state,
    ev({
      o: "add",
      v: { id: 13, content: { content_type: "douzi_work_mode_job_seeking" } },
    }),
  );
  assert.equal(state.parentId, "11");
  applyAiEvent(
    state,
    ev({
      o: "add",
      v: {
        id: 14,
        content: { content_type: "text", parts: [{ text: "较新回复" }] },
      },
    }),
  );
  applyAiEvent(
    state,
    ev({
      o: "add",
      v: {
        id: 11,
        content: { content_type: "text", parts: [{ text: "较旧回复更新" }] },
      },
    }),
  );
  assert.equal(state.parentId, "14");
  applyAiEvent(
    state,
    ev({
      o: "add",
      v: {
        id: 14,
        content: { content_type: "text", parts: [{ text: "较新回复更新" }] },
      },
    }),
  );
  assert.equal(state.parentId, "14");
  applyAiEvent(
    state,
    ev({
      o: "replace",
      id: 11,
      p: "/content/parts/4294967294",
      v: { text: "unexpected" },
    }),
  );
  applyAiEvent(state, ev({ o: "replace", id: 11, p: "/id", v: 99 }));
  assert.equal(state.messages[0].content.parts.length, 1);
  assert.equal(state.messages[0].id, 11);
  applyAiEvent(
    state,
    ev({
      o: "replace",
      id: 14,
      p: "/metadata",
      v: { is_visually_hidden_from_conversation: true },
    }),
  );
  assert.equal(state.parentId, undefined);
});
test("optimistic questions survive assistant-only updates and resolve only against a unique new user echo", () => {
  const pending = [
    {
      id: "local-1",
      role: "user",
      text: "想找岗位",
      status: "发送中",
      previousIds: new Set(["1"]),
    },
  ];
  const assistant = {
    id: 2,
    author: { role: "assistant" },
    content: { parts: [{ text: "这是建议" }] },
  };
  let merged = mergeAiLines([assistant], pending);
  assert.deepEqual(
    merged.lines.map((item) => item.text),
    ["想找岗位", "这是建议"],
  );
  assert.equal(merged.pending.length, 1);
  const echo = {
    id: 3,
    author: { role: "user" },
    content: { parts: [{ text: "想找岗位" }] },
  };
  merged = mergeAiLines([echo, assistant], pending);
  assert.deepEqual(
    merged.lines.map((item) => item.text),
    ["想找岗位", "这是建议"],
  );
  assert.equal(merged.pending.length, 0);
  merged = mergeAiLines([echo, { ...echo, id: 4 }, assistant], pending);
  assert.equal(
    merged.pending.length,
    1,
    "ambiguous echoes must not erase the local question",
  );
  merged = mergeAiLines(
    [echo, assistant],
    [pending[0], { ...pending[0], id: "local-2" }],
  );
  assert.equal(
    merged.pending.length,
    2,
    "one echo must not be assigned to either of two identical pending questions",
  );
  merged = mergeAiLines([{ ...echo, id: "local_3" }, assistant], pending);
  assert.equal(
    merged.pending.length,
    1,
    "a client-local ID is not a server echo",
  );
  merged = mergeAiLines(
    [{ ...echo, metadata: { style: "agent_job_chat" } }, assistant],
    pending,
  );
  assert.equal(
    merged.pending.length,
    1,
    "a hidden command is not a visible user echo",
  );
});
test("incomplete history preserves streamed messages and rejects a different conversation", () => {
  const streamed = [
    {
      id: 11,
      conversation_id: 10,
      content: { parts: [{ text: "已经收到的回复" }] },
    },
  ];
  const partial = mergeAiHistory(streamed, [], "10");
  assert.equal(partial.missingVisible, true);
  assert.equal(aiLines(partial.messages)[0].text, "已经收到的回复");
  assert.throws(
    () => mergeAiHistory(streamed, [{ id: 12, conversation_id: 99 }], "10"),
    /different conversation/,
  );
  const stale = mergeAiHistory(
    streamed,
    [
      {
        id: 11,
        conversation_id: 10,
        content: { parts: [{ text: "已经收到" }] },
      },
    ],
    "10",
  );
  assert.equal(stale.missingVisible, true);
  assert.equal(aiLines(stale.messages)[0].text, "已经收到的回复");
  assert.deepEqual(stale.synchronizedIds, []);
  const synced = mergeAiHistory(
    streamed,
    [{ id: 11, conversation_id: 10, content: { parts: [{ text: "已同步" }] } }],
    "10",
  );
  assert.equal(
    synced.missingVisible,
    true,
    "different canonical text cannot silently overwrite current SSE output",
  );
  const completed = mergeAiHistory(
    streamed,
    [
      {
        id: 11,
        conversation_id: 10,
        content: { parts: [{ text: "已经收到的回复。" }] },
      },
    ],
    "10",
  );
  assert.equal(completed.missingVisible, false);
  assert.deepEqual(completed.synchronizedIds, ["11"]);
  assert.equal(aiLines(completed.messages)[0].text, "已经收到的回复。");
  assert.throws(
    () => mergeAiHistory(streamed, [{ id: 11 }, { id: "0011" }], "10"),
    /duplicate/,
  );
});
test("numeric string IDs are normalized consistently across SSE patches and history", () => {
  const state = { messages: [] },
    ev = (data) => ({ event: "delta", data, done: false, raw: { data: "" } });
  applyAiEvent(
    state,
    ev({
      o: "add",
      v: {
        id: "0011",
        conversation_id: 10,
        content: { content_type: "text", parts: [{ text: "你" }] },
      },
    }),
  );
  applyAiEvent(
    state,
    ev({ o: "append", id: 11, p: "/content/parts/0/text", v: "好" }),
  );
  assert.equal(aiLines(state.messages)[0].text, "你好");
  assert.equal(aiLines(state.messages)[0].id, "11");
  const merged = mergeAiHistory(
    state.messages,
    [{ id: 11, conversation_id: 10, content: { parts: [{ text: "你好" }] } }],
    "10",
  );
  assert.equal(merged.messages.length, 1);
  assert.equal(merged.missingVisible, false);
  applyAiEvent(
    state,
    ev({
      o: "replace",
      id: 11,
      p: "/metadata",
      v: { is_visually_hidden_from_conversation: true },
    }),
  );
  assert.equal(state.parentId, undefined);
});
test("live chat requires both participants and acknowledgments cannot downgrade read status", () => {
  const message = (from, to) => ({ from: { uid: from }, to: { uid: to } });
  assert.equal(isChatPeerMessage(message("100", "200"), "100", "200"), true);
  assert.equal(isChatPeerMessage(message("200", "100"), "100", "200"), true);
  assert.equal(isChatPeerMessage(message("999", "200"), "100", "200"), false);
  assert.equal(isChatPeerMessage(message("200", "999"), "100", "200"), false);
  assert.equal(isChatPeerMessage(message("100", "100"), "100", "100"), false);
  const line = { id: "1", role: "user", text: "离线测试", status: "已排队" };
  advanceChatStatus(line, "已读");
  advanceChatStatus(line, "服务器已接收");
  advanceChatStatus(line, "服务器已确认");
  advanceChatStatus(line, "结果未确认，请核对会话");
  assert.equal(line.status, "已读");
});
test("native SSE preserves fragmented multibyte data through SDK DONE and cancels reader once", async () => {
  const b = bridge();
  const transport = createNativeFetch(b);
  const stream = new SseSession((signal) =>
    transport("https://service.example/stream", {
      signal,
      headers: { Accept: "text/event-stream" },
    }),
  );
  const result = (async () => {
    const rows = [];
    for await (const event of stream) rows.push(event);
    return rows;
  })();
  await tick();
  const id = b.calls[0].id;
  b.listeners.network({
    id,
    kind: "headers",
    status: 200,
    headers: { "content-type": "text/event-stream" },
  });
  const bytes = new TextEncoder().encode(
    'event: delta\ndata: {"o":"append","v":"中文😀"}\n\ndata: [DONE]\n\n',
  );
  for (let i = 0; i < bytes.length; i += 3)
    b.listeners.network({
      id,
      kind: "chunk",
      data: toBase64(bytes.slice(i, i + 3)),
    });
  const rows = await result;
  assert.equal(rows[0].data.v, "中文😀");
  assert.equal((await stream.completion).termination, "done");
  assert.equal(b.calls.filter((value) => value.cancel === id).length, 1);
  b.listeners.network({ id, kind: "end" });
});
test("native transport aborts pending HTTP immediately and ignores its late response", async () => {
  let complete;
  const b = bridge({
    request: (options) => {
      b.calls.push(options);
      return new Promise((resolve) => {
        complete = resolve;
      });
    },
  });
  const transport = createNativeFetch(b),
    controller = new AbortController();
  const promise = transport("https://service.example", {
    signal: controller.signal,
  });
  controller.abort();
  await assert.rejects(promise, { name: "AbortError" });
  complete({ status: 200, headers: {}, data: "" });
  assert.equal(b.calls.filter((value) => value.cancel).length, 1);
});
test("native stream rejects missing headers and handles cancellation before headers", async () => {
  const b = bridge(),
    transport = createNativeFetch(b);
  const missing = transport("https://service.example", {
    headers: { accept: "text/event-stream" },
  });
  await tick();
  b.listeners.network({ id: b.calls[0].id, kind: "end" });
  await assert.rejects(missing, /before headers/);
  const controller = new AbortController(),
    promise = transport("https://service.example", {
      headers: { accept: "text/event-stream" },
      signal: controller.signal,
    });
  await tick();
  controller.abort();
  await assert.rejects(promise, { name: "AbortError" });
  assert.equal(b.calls.filter((value) => value.cancel).length, 2);
});
test("native JSON, empty HTTP and multipart bodies retain status, headers and bytes", async () => {
  const b = bridge(),
    transport = createNativeFetch(b);
  assert.deepEqual(
    await (
      await transport("https://service.example", {
        method: "POST",
        headers: { Authorization: "Bearer fixture" },
        body: "{}",
      })
    ).json(),
    { code: 0, result: [] },
  );
  assert.equal(b.calls[0].headers.authorization, "Bearer fixture");
  const form = new FormData();
  form.append(
    "file",
    new Blob([new Uint8Array([0, 255, 10])], { type: "application/pdf" }),
    "resume.pdf",
  );
  await transport("https://service.example/upload", {
    method: "POST",
    body: form,
  });
  assert.deepEqual([...fromBase64(b.calls[1].parts[0].data)], [0, 255, 10]);
  const empty = createNativeFetch(
    bridge({ request: async () => ({ status: 204, headers: {}, data: "" }) }),
  );
  assert.equal((await empty("https://service.example")).body, null);
  await assert.rejects(transport("http://service.example"));
  const cancelled = new AbortController();
  cancelled.abort();
  await assert.rejects(
    transport("https://service.example", { signal: cancelled.signal }),
    { name: "AbortError" },
  );
});
test("native MQTT adapter forwards required upgrade headers and binary frames, close prevents a late open", async () => {
  const b = bridge(),
    factory = createNativeBossFactory(b);
  const options = {
    protocols: ["mqtt"],
    headers: {
      wt: "fixture-token",
      wt2: "fixture-ticket",
      zp_product_id: "fixture-product",
    },
  };
  const socket = factory("wss://socket.example/chat", options);
  let received,
    opened = false;
  socket.onMessage((value) => {
    received = value;
  });
  socket.onOpen(() => {
    opened = true;
  });
  await tick();
  const id = b.calls[0].id;
  assert.deepEqual(b.calls[0].headers, options.headers);
  assert.deepEqual(b.calls[0].protocols, ["mqtt"]);
  b.listeners.socket({ id, kind: "open" });
  b.listeners.socket({
    id,
    kind: "message",
    data: toBase64(new Uint8Array([32, 2, 0, 0])),
  });
  assert.equal(opened, true);
  assert.deepEqual([...received], [32, 2, 0, 0]);
  await socket.send(new Uint8Array([192, 0]));
  assert.equal(b.calls[1].send.data, "wAA=");
  socket.close();
  b.listeners.socket({ id, kind: "message", data: "AA==" });
  assert.deepEqual([...received], [32, 2, 0, 0]);
  const closed = factory("wss://socket.example/chat", options);
  closed.close();
  await tick();
  assert.equal(b.calls.filter((value) => value.url).length, 1);
});

test("AI context rejects unsafe numeric IDs and login errors keep actionable meaning", () => {
  const state = { messages: [] };
  assert.throws(
    () =>
      applyAiEvent(state, {
        event: "create_conversation",
        data: { id: "9007199254740993" },
        done: false,
        raw: { data: "" },
      }),
    /exceeds/,
  );
  assert.match(
    errorMessage(Object.assign(new Error(), { code: 7002 })),
    /验证码无效/,
  );
  assert.match(
    errorMessage(Object.assign(new Error(), { status: 429 })),
    /频繁/,
  );
});

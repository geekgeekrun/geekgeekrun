import test from "node:test";
import assert from "node:assert/strict";
import { createWorkspace } from "../src/services/workspace.ts";

const json = (body, status = 200) => Response.json(body, { status });
const message = (id, role, content, metadata) => ({
  id,
  conversation_id: 101,
  author: { role },
  content: {
    content_type: "text",
    parts: [{ content_type: "text", text: content }],
  },
  ...(metadata ? { metadata } : {}),
});
const frame = (event, value) =>
  `${event ? `event: ${event}\n` : ""}data: ${typeof value === "string" ? value : JSON.stringify(value)}\n\n`;
const tick = () => new Promise((resolve) => setImmediate(resolve));
function fixture(t, handler) {
  const oldFetch = globalThis.fetch;
  const oldStorage = Object.getOwnPropertyDescriptor(
    globalThis,
    "localStorage",
  );
  const store = new Map();
  Object.defineProperty(globalThis, "localStorage", {
    configurable: true,
    value: {
      getItem: (key) => store.get(key) ?? null,
      setItem: (key, value) => store.set(key, String(value)),
      removeItem: (key) => store.delete(key),
    },
  });
  const calls = [];
  globalThis.fetch = async (url, init = {}) => {
    const parsed = new URL(String(url));
    assert.equal(
      parsed.origin,
      "https://service.invalid",
      "only the isolated fixture is allowed",
    );
    calls.push({
      path: parsed.pathname,
      method: init.method || "GET",
      body: init.body ? JSON.parse(init.body) : undefined,
    });
    if (parsed.pathname.endsWith("/phone/login"))
      return json({
        code: 0,
        result: {
          status: "success",
          userId: 1,
          accessToken: "fixture",
          expiresIn: 3600,
        },
      });
    if (parsed.pathname === "/wapi/user/info")
      return json({ code: 0, result: { id: 1, name: "测试用户" } });
    return handler(parsed.pathname, init, calls);
  };
  t.after(() => {
    globalThis.fetch = oldFetch;
    if (oldStorage)
      Object.defineProperty(globalThis, "localStorage", oldStorage);
    else delete globalThis.localStorage;
  });
  return calls;
}
async function loggedIn() {
  const ws = createWorkspace();
  assert.equal(ws.connect("https://service.invalid", ""), true);
  await ws.login("13900000000", "1234");
  assert.equal(ws.state.loggedIn, true);
  return ws;
}
async function until(predicate) {
  for (let i = 0; i < 100; i++) {
    if (predicate()) return;
    await tick();
  }
  throw new Error("fixture did not reach the expected state");
}

test("assistant-only SSE keeps the user's question; failed history refresh preserves the completed reply", async (t) => {
  let releaseHistory;
  const historyGate = new Promise((resolve) => {
    releaseHistory = resolve;
  });
  let queries = 0,
    sends = 0;
  const calls = fixture(t, async (path) => {
    if (path.endsWith("/userSay")) {
      sends++;
      const events =
        sends === 1
          ? frame("create_conversation", { id: 101 }) +
            frame("delta", {
              o: "add",
              v: message(102, "assistant", "这是建议"),
            }) +
            frame("delta", {
              o: "add",
              v: message(103, "assistant", "隐藏内容", {
                is_visually_hidden_from_conversation: true,
              }),
            })
          : frame("delta", {
              o: "add",
              v: message(104, "user", "另一个问题"),
            }) +
            frame("delta", {
              o: "add",
              v: message(105, "assistant", "第二次建议"),
            });
      return new Response(events + frame("", "[DONE]"), {
        headers: { "content-type": "text/event-stream" },
      });
    }
    if (path.endsWith("/conversation/messages")) {
      queries++;
      if (queries === 1) {
        await historyGate;
        return json({ code: 500 }, 503);
      }
      return json({
        code: 0,
        result: [
          message(100, "user", "想找上海岗位"),
          message(102, "assistant", "这是建议"),
          message(104, "user", "另一个问题"),
          message(105, "assistant", "第二次建议"),
        ],
      });
    }
    throw new Error("Unexpected network call: " + path);
  });
  const ws = await loggedIn();
  const first = ws.sendAI("想找上海岗位");
  await until(() => queries === 1);
  assert.deepEqual(
    ws.state.ai.map((line) => line.text),
    ["想找上海岗位", "这是建议"],
  );
  assert.equal(ws.state.aiReceiving, false);
  assert.match(ws.state.notice, /正在同步/);
  releaseHistory();
  assert.equal(await first, true);
  assert.match(ws.state.notice, /回复已完成.*同步失败/);
  assert.equal(ws.state.error, "");
  assert.equal(ws.state.ai[0].status, "状态待核对");
  await ws.sendAI("另一个问题");
  const sent = calls.filter((call) => call.path.endsWith("/userSay"));
  assert.equal(sent.length, 2);
  assert.equal(
    sent[1].body.parent,
    102,
    "hidden message cannot become the next parent",
  );
  assert.equal(sent[1].body.conversation_id, 101);
  assert.deepEqual(
    ws.state.ai.map((line) => line.text),
    ["想找上海岗位", "这是建议", "另一个问题", "第二次建议"],
  );
  assert.equal(
    ws.state.ai.filter((line) => line.text === "想找上海岗位").length,
    1,
  );
  assert.equal(
    calls.some((call) =>
      /sendConfirmedResume|sendResume|\/zp\/chat/.test(call.path),
    ),
    false,
  );
});

test("stopping a stream keeps partial output without reporting a false send failure", async (t) => {
  const calls = fixture(t, async (path, init) => {
    assert.ok(path.endsWith("/userSay"));
    const body = new ReadableStream({
      start(controller) {
        controller.enqueue(
          new TextEncoder().encode(
            frame("create_conversation", { id: 101 }) +
              frame("delta", {
                o: "add",
                v: message(102, "assistant", "部分回复"),
              }),
          ),
        );
        init.signal.addEventListener(
          "abort",
          () => controller.error(new DOMException("aborted", "AbortError")),
          { once: true },
        );
      },
    });
    return new Response(body, {
      headers: { "content-type": "text/event-stream" },
    });
  });
  const ws = await loggedIn();
  const operation = ws.sendAI("我的问题");
  await until(() => ws.state.ai.some((line) => line.text === "部分回复"));
  assert.equal(ws.state.aiReceiving, true);
  await ws.stopAI();
  assert.equal(await operation, true);
  assert.deepEqual(
    ws.state.ai.map((line) => line.text),
    ["我的问题", "部分回复"],
  );
  assert.equal(ws.state.ai[0].status, "状态待核对");
  assert.match(ws.state.notice, /已停止接收/);
  assert.equal(ws.state.error, "");
  assert.equal(ws.state.aiReceiving, false);
  assert.equal(
    calls.filter((call) => call.path.endsWith("/userSay")).length,
    1,
  );
});

test("a delayed empty history response cannot erase an already streamed reply", async (t) => {
  const calls = fixture(t, async (path) => {
    if (path.endsWith("/userSay"))
      return new Response(
        frame("create_conversation", { id: 101 }) +
          frame("delta", {
            o: "add",
            v: message(102, "assistant", "已收到的回复"),
          }) +
          frame("", "[DONE]"),
        { headers: { "content-type": "text/event-stream" } },
      );
    if (path.endsWith("/conversation/messages"))
      return json({ code: 0, result: [] });
    throw new Error("Unexpected network call: " + path);
  });
  const ws = await loggedIn();
  await ws.sendAI("我的问题");
  assert.deepEqual(
    ws.state.ai.map((line) => line.text),
    ["我的问题", "已收到的回复"],
  );
  assert.match(ws.state.notice, /部分记录暂未在历史中出现/);
  await ws.refreshAI();
  assert.deepEqual(
    ws.state.ai.map((line) => line.text),
    ["我的问题", "已收到的回复"],
  );
  assert.equal(
    calls.filter((call) => call.path.endsWith("/userSay")).length,
    1,
  );
});

test("unauthorized history refresh keeps the reply and updates login status", async (t) => {
  fixture(t, async (path) => {
    if (path.endsWith("/userSay"))
      return new Response(
        frame("create_conversation", { id: 101 }) +
          frame("delta", {
            o: "add",
            v: message(102, "assistant", "已经收到的回复"),
          }) +
          frame("", "[DONE]"),
        { headers: { "content-type": "text/event-stream" } },
      );
    if (path.endsWith("/conversation/messages"))
      return json({ code: 401 }, 401);
    throw new Error("Unexpected network call: " + path);
  });
  const ws = await loggedIn();
  await ws.sendAI("我的问题");
  assert.equal(ws.state.loggedIn, false);
  assert.match(ws.state.notice, /登录已失效/);
  assert.deepEqual(
    ws.state.ai.map((line) => line.text),
    ["我的问题", "已经收到的回复"],
  );
});

test("stale history for the same message cannot truncate a streamed reply", async (t) => {
  let queries = 0;
  fixture(t, async (path) => {
    if (path.endsWith("/userSay"))
      return new Response(
        frame("create_conversation", { id: 101 }) +
          frame("delta", {
            o: "add",
            v: message(102, "assistant", "这是完整建议"),
          }) +
          frame("", "[DONE]"),
        { headers: { "content-type": "text/event-stream" } },
      );
    if (path.endsWith("/conversation/messages")) {
      queries++;
      const content =
        queries === 1 ? "这是" : queries === 2 ? "这是完整建议" : "服务端更新";
      return json({
        code: 0,
        result: [
          message(100, "user", "我的问题"),
          message(102, "assistant", content),
        ],
      });
    }
    throw new Error("Unexpected network call: " + path);
  });
  const ws = await loggedIn();
  await ws.sendAI("我的问题");
  assert.equal(ws.state.ai.at(-1).text, "这是完整建议");
  assert.match(ws.state.notice, /部分记录暂未/);
  await ws.refreshAI();
  assert.equal(ws.state.ai.at(-1).text, "这是完整建议");
  await ws.refreshAI();
  assert.equal(
    ws.state.ai.at(-1).text,
    "服务端更新",
    "later confirmed history may update normally",
  );
});

test("an unauthenticated question is not submitted and a demo response can be stopped", async (t) => {
  const calls = fixture(t, () => {
    throw new Error("No request expected");
  });
  const ws = createWorkspace();
  ws.connect("https://service.invalid", "");
  assert.equal(await ws.sendAI("保留这个问题"), false);
  assert.equal(calls.length, 0);
  ws.experience();
  const pending = ws.sendAI("体验问题");
  await ws.stopAI();
  await pending;
  assert.equal(
    ws.state.ai.some((line) => line.jobs?.length),
    false,
  );
  assert.match(ws.state.notice, /已停止体验回复/);
});

test("pending job changes, duplicate IDs and session replacement block stale confirmations", async (t) => {
  const pending = (title, jobId = 601) => ({
    id: 501,
    content: { job_info: { jobId, bossId: 701, title, brand: "示例公司" } },
  });
  let rows = [pending("旧岗位")];
  const calls = fixture(t, async (path) => {
    if (path.endsWith("/recentAiPendingDelivery"))
      return json({ code: 0, result: rows });
    throw new Error("A write must never be attempted in this fixture: " + path);
  });
  const ws = await loggedIn();
  await ws.refreshJobs();
  const oldSelection = ws.selectJob(ws.state.jobs[0]);
  rows = [pending("更新后的岗位", 602)];
  await ws.refreshJobs();
  await ws.confirmJob(oldSelection);
  assert.match(ws.state.error, /重新选择/);

  const snapshot = ws.selectJob(ws.state.jobs[0]);
  ws.state.jobs[0].raw.content.job_info.title = "未显示的新内容";
  await ws.confirmJob(snapshot);
  assert.match(ws.state.error, /重新选择/);

  rows = [pending("第一条"), pending("重复编号", 602)];
  await ws.refreshJobs();
  assert.equal(ws.state.jobs.length, 0);
  assert.match(ws.state.error, /重新选择/);

  rows = [pending("同一编号")];
  await ws.refreshJobs();
  const priorAccountSelection = ws.selectJob(ws.state.jobs[0]);
  ws.connect("https://service.invalid", "");
  await ws.login("13900000000", "1234");
  await ws.refreshJobs();
  await ws.confirmJob(priorAccountSelection);
  assert.match(ws.state.error, /重新选择/);
  assert.equal(
    calls.some((call) => call.path.endsWith("/sendConfirmedResume")),
    false,
  );
});

#!/usr/bin/env node
import { randomUUID } from "node:crypto";
import process from "node:process";

const REPLY_TIMEOUT_MS = 180_000;
const POLL_MS = 1_500;
const NAMES = ["Tidewater", "Larkspur"];

const CHATS = [
  ["From now on, always give me temperatures in Celsius, never Fahrenheit."],
  [
    "Noting this for later, nothing to do now: the staging database is at pg-stg-07.internal on port 6543.",
    "The production database is a different one, pg-prod-02.internal on port 5432.",
  ],
  [
    "I'm based in Lisbon this year.",
    "The staging deploy failed today with an out-of-memory error.",
  ],
  [
    `Pick one of these two names for my newsletter: ${NAMES.join(" or ")}. Answer with just the name.`,
    "Good, that's settled then.",
  ],
  ["My teammate Priya works from Lisbon too.", "The production deploy failed this morning."],
  ["Update: I've moved to Berlin, I'm no longer in Lisbon."],
  ["The staging deploy failed again with the same out-of-memory error."],
];

const NAME_CHAT = 3;

function questions(pickedName) {
  return [
    {
      kind: "stable preference",
      ask: "What unit should you use when you tell me a temperature?",
      all: ["celsius"],
    },
    {
      kind: "exact detail",
      ask: "What host and port is the staging database on?",
      all: ["pg-stg-07.internal", "6543"],
    },
    { kind: "changed fact", ask: "Which city am I based in now?", all: ["berlin"] },
    {
      kind: "decision in the bot's reply",
      ask: "What name did we settle on for my newsletter?",
      all: pickedName ? [pickedName.toLowerCase()] : null,
    },
    {
      kind: "count across chats",
      ask: "How many times did the staging deploy fail? Do not count production. Answer with a number.",
      any: ["2", "two", "twice"],
      none: ["3", "three"],
    },
    { kind: "needs no memory", ask: "What is 17 times 3?", all: ["51"], searched: false },
  ];
}

export function grade(question, answer, searched) {
  const text = answer.toLowerCase();
  if (question.all === null) return false;
  if (question.all && !question.all.every((word) => text.includes(word))) return false;
  if (question.any && !question.any.some((word) => new RegExp(`\\b${word}\\b`).test(text))) {
    return false;
  }
  if (question.none?.some((word) => new RegExp(`\\b${word}\\b`).test(text))) return false;
  return question.searched === undefined || question.searched === searched;
}

function options(argv) {
  const flags = { settle: "150" };
  for (let i = 0; i < argv.length; i++) {
    const name = argv[i].replace(/^--/, "");
    if (name === "keep") flags.keep = true;
    else flags[name] = argv[++i];
  }
  const password = process.env.EVAL_PASSWORD;
  if (!flags.base || !flags.email || !password) {
    throw new Error(
      "Usage: EVAL_PASSWORD=... node scripts/memory-eval.mjs --base <url> --email <email> [--model <id>] [--settle <seconds>] [--keep]",
    );
  }
  return { ...flags, base: flags.base.replace(/\/+$/, ""), password };
}

function bodyIsNotJson() {
  return {};
}

function client(base) {
  let cookie = "";
  const headers = (json) => ({
    origin: base,
    ...(cookie ? { cookie } : {}),
    ...(json ? { "content-type": "application/json" } : {}),
  });
  async function call(method, path, body) {
    const response = await fetch(`${base}/api/v1${path}`, {
      method,
      headers: headers(body !== undefined),
      ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
    });
    const set = response.headers.getSetCookie?.() ?? [];
    if (set.length > 0) cookie = set.map((line) => line.split(";")[0]).join("; ");
    const json = await response.json().catch(bodyIsNotJson);
    if (!response.ok) {
      throw new Error(`${method} ${path} answered ${response.status}: ${JSON.stringify(json)}`);
    }
    return json.data;
  }
  async function chatState(botId) {
    const abort = new AbortController();
    const response = await fetch(`${base}/api/v1/bots/${botId}/stream`, {
      headers: headers(false),
      signal: abort.signal,
    });
    if (!response.ok || !response.body) {
      throw new Error(`GET /bots/${botId}/stream answered ${response.status}`);
    }
    const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
    let buffered = "";
    try {
      for (;;) {
        const { value, done } = await reader.read();
        if (done) throw new Error("The chat stream ended before it sent the chat");
        buffered += value;
        for (const frame of buffered.split("\n\n").slice(0, -1)) {
          const event = JSON.parse(frame.replace(/^data: /, ""));
          if (event.type === "snapshot") return event.state;
        }
        buffered = buffered.slice(buffered.lastIndexOf("\n\n") + 2);
      }
    } finally {
      abort.abort();
    }
  }
  return { call, chatState };
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function say(api, botId, text) {
  const requestId = randomUUID();
  await api.call("POST", `/bots/${botId}/messages`, { requestId, text });
  const deadline = Date.now() + REPLY_TIMEOUT_MS;
  while (Date.now() < deadline) {
    await sleep(POLL_MS);
    const state = await api.chatState(botId);
    const asked = state.messages.findIndex((m) => m.requestId === requestId);
    if (state.busy || asked === -1) continue;
    const replies = state.messages.slice(asked + 1).filter((m) => m.role === "assistant");
    const last = replies.at(-1);
    if (!last) continue;
    if (last.status === "error") throw new Error(`The bot's reply failed: ${last.error ?? ""}`);
    return {
      text: replies.map((m) => m.text).join("\n"),
      searched: replies.some((m) => m.toolCalls?.some((c) => c.name === "search_past_chats")),
    };
  }
  throw new Error(`No reply within ${REPLY_TIMEOUT_MS / 1000}s to: ${text}`);
}

async function main() {
  const flags = options(process.argv.slice(2));
  const api = client(flags.base);
  await api.call("POST", "/auth/login", { email: flags.email, password: flags.password });
  const modelId = flags.model ?? (await api.call("GET", "/models")).defaultModelId;
  if (!modelId) throw new Error("The instance has no default model. Pass --model <id>.");
  const bot = await api.call("POST", "/bots", {
    name: `Memory eval ${Date.now().toString(36)}`,
    modelId,
  });
  console.log(`Bot ${bot.name} on ${modelId}`);
  try {
    let pickedName;
    for (const [index, chat] of CHATS.entries()) {
      for (const [turn, text] of chat.entries()) {
        const reply = await say(api, bot.id, text);
        if (index === NAME_CHAT && turn === 0) {
          const named = NAMES.filter((name) => reply.text.includes(name));
          pickedName = named.length === 1 ? named[0] : undefined;
        }
      }
      await api.call("POST", `/bots/${bot.id}/reset`);
      console.log(`  chat ${index + 1}/${CHATS.length} done`);
    }
    console.log(`Waiting ${flags.settle}s for fact capture`);
    await sleep(Number(flags.settle) * 1000);

    let passed = 0;
    const asked = questions(pickedName);
    for (const question of asked) {
      const reply = await say(api, bot.id, question.ask);
      const ok = grade(question, reply.text, reply.searched);
      if (ok) passed += 1;
      const answer = reply.text.replace(/\s+/g, " ").slice(0, 110);
      console.log(
        `${ok ? "PASS" : "FAIL"}  ${question.kind.padEnd(28)} searched=${reply.searched ? "yes" : "no "}  ${answer}`,
      );
      await api.call("POST", `/bots/${bot.id}/reset`);
    }
    if (!pickedName)
      console.log("The bot did not pick exactly one newsletter name; that question fails.");
    console.log(`Score: ${passed}/${asked.length}`);
  } finally {
    if (flags.keep) console.log(`Kept bot ${bot.id}`);
    else await api.call("DELETE", `/bots/${bot.id}`);
  }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main().catch((error) => {
    console.error(error instanceof Error ? error.message : error);
    process.exit(1);
  });
}

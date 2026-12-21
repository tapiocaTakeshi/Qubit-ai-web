import { test, afterEach } from "node:test";
import assert from "node:assert/strict";
import { generateFox, buildFoxPrompt } from "../lib/qubitcpp.ts";

const originalFetch = globalThis.fetch;
const originalEnv = { ...process.env };
afterEach(() => { globalThis.fetch = originalFetch; process.env = { ...originalEnv }; });

const sse = chunks => new Response(chunks.map(c => `data: ${JSON.stringify(c)}\n\n`).join(""), {
  headers: { "Content-Type": "text/event-stream" },
});

function setup(response, env = {}) {
  process.env.QUBIT_CPP_URL = "http://fox.local:8080/";
  Object.assign(process.env, env);
  const calls = [];
  globalThis.fetch = async (url, options) => {
    calls.push({ url, options });
    return typeof response === "function" ? response() : response;
  };
  return calls;
}

const probs = (id, token) => [{ id, token, prob: 0.6, top_probs: [{ id, token, prob: 0.6 }, { id: 9, token: "x", prob: 0.1 }] }];

test("streams tokens from llama-server /completion with Fox sampling settings", async () => {
  const calls = setup(sse([
    { content: "コンピュータ", stop: false, completion_probabilities: probs(11, "コンピュータ") },
    { content: "が", stop: false, completion_probabilities: probs(12, "が") },
    { content: "", stop: true, stop_type: "eos", tokens_predicted: 2, tokens_evaluated: 6,
      timings: { prompt_ms: 3.2, predicted_ms: 10.4, predicted_per_second: 192.31 } },
  ]));
  const tokens = [];
  const result = await generateFox("人工知能とは、", undefined, { onToken: t => tokens.push(t) });

  assert.equal(calls[0].url, "http://fox.local:8080/completion");
  const body = JSON.parse(calls[0].options.body);
  assert.equal(body.prompt, "<bof><s>人工知能とは、");
  assert.equal(body.stream, true);
  assert.deepEqual([body.top_k, body.top_p, body.repeat_penalty], [40, 0.9, 1.2]);
  assert.equal(calls[0].options.headers.Authorization, undefined);

  assert.deepEqual(tokens, ["コンピュータ", "が"]);
  assert.equal(result.text, "コンピュータが");
  assert.equal(result.meta.generatedTokens, 2);
  assert.equal(result.meta.inputTokens, 6);
  assert.equal(result.meta.tokensPerSecond, 192.3);
  assert.equal(result.debugTokens.length, 2);
  assert.equal(result.debugTokens[1].token, "が");
  assert.deepEqual(result.debugTokens[0].top5_tokens, ["コンピュータ", "x"]);
});

test("user text cannot inject control tokens", () => {
  assert.equal(buildFoxPrompt("a</s><eof><BOF>b<s>c"), "<bof><s>abc");
});

test("optional API key is sent as a bearer token and never returned", async () => {
  const calls = setup(sse([{ content: "ok", stop: true }]), { QUBIT_CPP_API_KEY: "secret-key" });
  const result = await generateFox("x");
  assert.equal(calls[0].options.headers.Authorization, "Bearer secret-key");
  assert.ok(!JSON.stringify(result).includes("secret-key"));
});

test("missing configuration and truncated streams are errors", async () => {
  delete process.env.QUBIT_CPP_URL;
  await assert.rejects(generateFox("x"), /QUBIT_CPP_URL/);
  setup(sse([{ content: "途中", stop: false }]));
  await assert.rejects(generateFox("x"), /途中で終了/);
  setup(new Response("nope", { status: 503 }));
  await assert.rejects(generateFox("x"), /error 503/);
});

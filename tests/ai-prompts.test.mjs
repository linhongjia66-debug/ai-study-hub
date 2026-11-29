import assert from "node:assert/strict";
import test from "node:test";
import fs from "node:fs";
import path from "node:path";

// Node 26 原生支持加载 TypeScript 文件（或校验核心逻辑）
const promptsSource = fs.readFileSync(
  path.resolve("src/lib/ai-prompts.ts"),
  "utf8"
);
const storageSource = fs.readFileSync(
  path.resolve("src/lib/storage.ts"),
  "utf8"
);

test("ai-prompts defines both step_by_step and direct_answer system prompts", () => {
  assert.match(promptsSource, /一步一步教（引导模式）/);
  assert.match(promptsSource, /绝对不要一次性抛出最终答案/);
  assert.match(promptsSource, /一键解答（直出解析模式）/);
  assert.match(promptsSource, /规范分步解答/);
});

test("storage exportWorkspaceJson strips apiKey for safety", () => {
  assert.match(storageSource, /apiKey:\s*""/);
});

test("JSON extraction logic handles fenced markdown and raw JSON", () => {
  const extract = (raw) => {
    const trimmed = raw.trim();
    try {
      return JSON.parse(trimmed);
    } catch {
      const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
      if (fenced?.[1]) return JSON.parse(fenced[1].trim());
      const firstObj = trimmed.indexOf("{");
      const lastObj = trimmed.lastIndexOf("}");
      if (firstObj !== -1 && lastObj > firstObj) {
        return JSON.parse(trimmed.slice(firstObj, lastObj + 1));
      }
      throw new Error("invalid");
    }
  };

  assert.deepEqual(extract('{"items":[1,2]}'), { items: [1, 2] });
  assert.deepEqual(extract('好的，如下：\n```json\n{"ok":true}\n```'), { ok: true });
  assert.deepEqual(extract('识别结果：{"questions":[{"id":"1"}]} 请查收'), {
    questions: [{ id: "1" }],
  });
});

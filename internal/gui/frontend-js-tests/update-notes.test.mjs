import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { runInNewContext } from "node:vm";

// 更新说明改为应用内弹窗渲染：feed 的 stable.notes 经 Status.release_notes
// 进前端，由 renderNotesMarkdown 渲染；settings 的「更新说明」按钮不再跳网页。

const page = readFileSync(new URL("../frontend/main.html", import.meta.url), "utf8");

function loadRenderer() {
  const start = page.indexOf("function renderNotesMarkdown(");
  assert.ok(start > 0, "main.html 应包含 renderNotesMarkdown");
  let escapeHTML = null;
  {
    const es = page.indexOf("function escapeHTML(");
    assert.ok(es > 0, "main.html 应包含 escapeHTML");
    let depth = 0;
    let i = page.indexOf("{", es);
    let begin = i;
    for (; i < page.length; i++) {
      if (page[i] === "{") depth++;
      else if (page[i] === "}") {
        depth--;
        if (depth === 0) break;
      }
    }
    escapeHTML = page.slice(es, i + 1);
  }
  let braces = 0;
  let endOf = start;
  for (let i = page.indexOf("{", start); i < page.length; i++) {
    if (page[i] === "{") braces++;
    else if (page[i] === "}") {
      braces--;
      if (braces === 0) {
        endOf = i + 1;
        break;
      }
    }
  }
  const sandbox = {};
  runInNewContext(escapeHTML + "\n" + page.slice(start, endOf), sandbox);
  return sandbox.renderNotesMarkdown;
}

test("renderNotesMarkdown 渲染六段式说明的标题、列表与行内格式", () => {
  const render = loadRenderer();
  const html = render(
    "# Quota Keepalive 0.3.1\n\n## 更新摘要\n\n- 应用内**查看**说明，支持 `code`\n1. 第一步\n2. 第二步\n\n### 兼容性\n\n> 请先退出运行中的任务\n\n| 平台 | 结果 |\n| --- | --- |\n| macOS | 通过 |\n\n```sh\nmake test\n```\n\n[了解更多](https://example.com/release)\n",
  );
  assert.ok(html.includes("<h2>Quota Keepalive 0.3.1</h2>"), html);
  assert.ok(html.includes("<h3>兼容性</h3>"), html);
  assert.ok(html.includes("<ul>"), html);
  assert.ok(html.includes("<strong>查看</strong>"), html);
  assert.ok(html.includes("<code>code</code>"), html);
  assert.ok(html.includes("<ol>"), html);
  assert.ok(html.includes("<blockquote>请先退出运行中的任务</blockquote>"), html);
  assert.ok(html.includes("<table><tbody>"), html);
  assert.ok(html.includes("<td>macOS</td>"), html);
  assert.ok(html.includes("<pre><code>make test</code></pre>"), html);
  assert.ok(/<a href="https:\/\/example\.com\/release"[^>]*>了解更多<\/a>/.test(html), html);
});

test("renderNotesMarkdown 全程转义，HTML 注入不生效", () => {
  const render = loadRenderer();
  const html = render("- <img src=x onerror=alert(1)> **<script>alert(1)</script>**\n");
  assert.ok(!html.includes("<img"), html);
  assert.ok(!html.includes("<script>alert"), html);
  assert.ok(html.includes("&lt;img"), html);
});

test("没有说明时给占位段落，不渲染空弹层", () => {
  const render = loadRenderer();
  const html = render("");
  assert.ok(html.includes("<p>"), html);
  assert.ok(html.includes("没有附带说明"), html);
});

test("更新说明入口指向应用内弹窗，不再调用 OpenURL 跳网页", () => {
  assert.ok(page.includes('id="update-notes-modal"'), "弹窗 markup 缺失");
  assert.ok(page.includes("function openUpdateNotesModal("), "打开函数缺失");
  assert.ok(page.includes("notes.hidden = !view.release_notes;"), "按钮应按 release_notes 显隐");
  assert.ok(!page.includes("OpenURL(view.release_url)"), "不应再跳转 release 网页");
});

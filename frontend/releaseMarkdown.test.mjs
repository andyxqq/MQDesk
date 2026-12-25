import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import "./testImports.mjs";

const { parseReleaseMarkdown, parseInline, safeExternalUrl } = await import(
  "./releaseMarkdown.ts"
);

function textOf(nodes) {
  return nodes
    .map((n) => {
      if (n.type === "text" || n.type === "code") return n.value;
      if (n.type === "break") return "\n";
      return textOf(n.children);
    })
    .join("");
}

test("parses real v0.2.0 release notes with tables, code blocks, lists, and links", async () => {
  const md = await readFile(
    new URL("../releases/v0.2.0.md", import.meta.url),
    "utf8",
  );
  const blocks = parseReleaseMarkdown(md);

  const headings = blocks.filter((b) => b.type === "heading");
  assert.deepEqual(
    headings.map((h) => [h.depth, textOf(h.children)]),
    [
      [2, "Downloads · 选择安装包"],
      [2, "English"],
      [3, "Highlights"],
      [3, "Before you start"],
      [2, "简体中文"],
      [3, "主要更新"],
      [3, "使用须知"],
    ],
  );

  const tables = blocks.filter((b) => b.type === "table");
  assert.equal(tables.length, 1);
  assert.equal(tables[0].header.length, 3);
  assert.equal(tables[0].rows.length, 6);
  assert.equal(textOf(tables[0].header[0]), "Platform · 平台");
  assert.equal(tables[0].rows[0][1][0].type, "code");
  assert.equal(tables[0].rows[0][1][0].value, "MQDesk-0.2.0-Setup-x64.exe");
  assert.equal(tables[0].rows[5][1][0].value, "MQDesk-0.2.0-Linux-x64.tar.gz");

  const codeBlocks = blocks.filter((b) => b.type === "code");
  assert.equal(codeBlocks.length, 1);
  assert.equal(codeBlocks[0].lang, "sh");
  assert.equal(codeBlocks[0].value, "sudo apt install ./MQDesk-0.2.0-Linux-x64.deb");

  const lists = blocks.filter((b) => b.type === "list");
  assert.equal(lists.length, 4);
  assert.equal(lists[0].items.length, 7);
  assert.equal(lists[2].items.length, 7);

  // Verify CJK punctuation immediately inside bold delimiters parses as <strong>.
  const zhFirstItem = lists[2].items[0].blocks[0];
  assert.equal(zhFirstItem.type, "paragraph");
  assert.equal(zhFirstItem.children[0].type, "strong");
  assert.equal(textOf(zhFirstItem.children[0].children), "键盘工作流。");

  // Verify footer links parse cleanly.
  const footer = blocks[blocks.length - 1];
  assert.equal(footer.type, "paragraph");
  const links = footer.children.filter((n) => n.type === "link");
  assert.equal(links.length, 3);
  assert.equal(
    links[2].href,
    "https://github.com/andyxqq/MQDesk/issues",
  );
});

test("handles inline formatting, CJK adjacency, escapes, and identifier underscores", () => {
  const inline = parseInline(
    "在**Assets**中，保留 foo_bar_baz，*斜体*，***粗斜体***，~~删除~~，`a **b** c`，\\*literal\\*",
  );
  assert.ok(inline.some((n) => n.type === "strong" && textOf(n.children) === "Assets"));
  assert.ok(inline.some((n) => n.type === "text" && n.value.includes("foo_bar_baz")));
  assert.ok(inline.some((n) => n.type === "em" && textOf(n.children) === "斜体"));
  assert.ok(
    inline.some(
      (n) =>
        n.type === "strong" &&
        n.children[0]?.type === "em" &&
        textOf(n.children[0].children) === "粗斜体",
    ),
  );
  assert.ok(inline.some((n) => n.type === "del" && textOf(n.children) === "删除"));
  assert.ok(inline.some((n) => n.type === "code" && n.value === "a **b** c"));
  assert.ok(inline.some((n) => n.type === "text" && n.value.includes("*literal*")));
});

test("handles table alignment, escaped pipes, and pipes inside inline code", () => {
  const blocks = parseReleaseMarkdown(
    [
      "| Left | Center | Right |",
      "| :--- | :---: | ---: |",
      "| a \\| b | `x|y` | **ok** |",
    ].join("\n"),
  );
  assert.equal(blocks.length, 1);
  assert.equal(blocks[0].type, "table");
  assert.deepEqual(blocks[0].align, ["left", "center", "right"]);
  assert.deepEqual(
    blocks[0].rows[0].map((c) => textOf(c)),
    ["a | b", "x|y", "ok"],
  );
  assert.equal(blocks[0].rows[0][1][0].type, "code");
  assert.equal(blocks[0].rows[0][2][0].type, "strong");
});

test("handles blockquotes, ordered lists, nested lists, hr, and unclosed fences", () => {
  const md = [
    "> Note line",
    "> - nested quote item",
    "",
    "---",
    "",
    "2. Second",
    "   - Child",
    "3. Third",
    "",
    "```txt",
    "unclosed code line",
  ].join("\n");
  const blocks = parseReleaseMarkdown(md);
  assert.equal(blocks[0].type, "blockquote");
  assert.equal(blocks[0].blocks[1].type, "list");
  assert.equal(blocks[1].type, "hr");
  assert.equal(blocks[2].type, "list");
  assert.equal(blocks[2].ordered, true);
  assert.equal(blocks[2].start, 2);
  assert.equal(blocks[2].items[0].blocks[1].type, "list");
  assert.equal(blocks[3].type, "code");
  assert.equal(blocks[3].lang, "txt");
  assert.equal(blocks[3].value, "unclosed code line");
});

test("sanitizes unsafe URLs and keeps raw HTML as plain text", () => {
  assert.equal(safeExternalUrl("javascript:alert(1)"), null);
  assert.equal(safeExternalUrl("data:text/html,hi"), null);
  assert.equal(safeExternalUrl("file:///etc/passwd"), null);
  assert.equal(safeExternalUrl("https://user:pass@example.com"), null);
  assert.equal(
    safeExternalUrl("https://github.com/andyxqq/MQDesk"),
    "https://github.com/andyxqq/MQDesk",
  );

  const inline = parseInline(
    '[bad](javascript:alert(1)) <script>alert(1)</script> ![img](javascript:x)',
  );
  assert.equal(
    inline.filter((n) => n.type === "link").length,
    0,
  );
  assert.ok(textOf(inline).includes("<script>alert(1)</script>"));
});

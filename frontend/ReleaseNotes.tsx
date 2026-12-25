import { createElement, Fragment, useMemo, type ReactNode } from "react";
import {
  parseReleaseMarkdown,
  type MarkdownBlock,
  type MarkdownInline,
} from "./releaseMarkdown";

function renderInline(
  nodes: MarkdownInline[],
  keyPrefix: string,
  onOpenLink?: (url: string) => void,
): ReactNode[] {
  return nodes.map((node, index) => {
    const key = `${keyPrefix}-${index}`;
    switch (node.type) {
      case "text":
        return <Fragment key={key}>{node.value}</Fragment>;
      case "break":
        return <br key={key} />;
      case "code":
        return <code key={key}>{node.value}</code>;
      case "strong":
        return (
          <strong key={key}>
            {renderInline(node.children, key, onOpenLink)}
          </strong>
        );
      case "em":
        return (
          <em key={key}>{renderInline(node.children, key, onOpenLink)}</em>
        );
      case "del":
        return (
          <del key={key}>{renderInline(node.children, key, onOpenLink)}</del>
        );
      case "link":
        return (
          <a
            key={key}
            href={node.href}
            target="_blank"
            rel="noopener noreferrer"
            onClick={
              onOpenLink
                ? (event) => {
                    event.preventDefault();
                    onOpenLink(node.href);
                  }
                : undefined
            }
          >
            {renderInline(node.children, key, onOpenLink)}
          </a>
        );
    }
  });
}

function renderBlocks(
  blocks: MarkdownBlock[],
  keyPrefix: string,
  onOpenLink?: (url: string) => void,
): ReactNode[] {
  return blocks.map((block, index) => {
    const key = `${keyPrefix}-${index}`;
    switch (block.type) {
      case "heading":
        return createElement(
          `h${block.depth}`,
          { key },
          renderInline(block.children, key, onOpenLink),
        );
      case "paragraph":
        return (
          <p key={key}>{renderInline(block.children, key, onOpenLink)}</p>
        );
      case "code":
        return (
          <pre key={key}>
            <code data-lang={block.lang || undefined}>{block.value}</code>
          </pre>
        );
      case "blockquote":
        return (
          <blockquote key={key}>
            {renderBlocks(block.blocks, key, onOpenLink)}
          </blockquote>
        );
      case "hr":
        return <hr key={key} />;
      case "list": {
        const items = block.items.map((item, itemIndex) => {
          const itemKey = `${key}-i${itemIndex}`;
          return (
            <li key={itemKey}>
              {renderBlocks(item.blocks, itemKey, onOpenLink)}
            </li>
          );
        });
        return block.ordered ? (
          <ol key={key} start={block.start !== 1 ? block.start : undefined}>
            {items}
          </ol>
        ) : (
          <ul key={key}>{items}</ul>
        );
      }
      case "table":
        return (
          <div key={key} className="update-table-wrap">
            <table>
              <thead>
                <tr>
                  {block.header.map((cell, col) => (
                    <th
                      key={`${key}-h${col}`}
                      style={
                        block.align[col]
                          ? { textAlign: block.align[col]! }
                          : undefined
                      }
                    >
                      {renderInline(cell, `${key}-h${col}`, onOpenLink)}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {block.rows.map((row, rowIndex) => (
                  <tr key={`${key}-r${rowIndex}`}>
                    {row.map((cell, col) => (
                      <td
                        key={`${key}-r${rowIndex}-c${col}`}
                        style={
                          block.align[col]
                            ? { textAlign: block.align[col]! }
                            : undefined
                        }
                      >
                        {renderInline(
                          cell,
                          `${key}-r${rowIndex}-c${col}`,
                          onOpenLink,
                        )}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        );
    }
  });
}

export function ReleaseNotes({
  notes,
  onOpenLink,
}: {
  notes: string;
  onOpenLink?: (url: string) => void;
}) {
  const blocks = useMemo(() => parseReleaseMarkdown(notes), [notes]);
  return (
    <div className="update-notes">
      {renderBlocks(blocks, "rn", onOpenLink)}
    </div>
  );
}

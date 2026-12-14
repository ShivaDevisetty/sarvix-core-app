import { Fragment, type ReactNode } from "react";

/**
 * Small, safe Markdown renderer for notes: headings, bullet and numbered
 * lists, task items, **bold**, *italic*, `code` and clickable http(s) links.
 * Builds React elements only (no HTML injection).
 */
const INLINE = /(\*\*[^*]+\*\*|\*[^*\s][^*]*\*|`[^`]+`|\[[^\]]+\]\(https?:\/\/[^\s)]+\)|https?:\/\/[^\s<>()]+)/g;

function inline(text: string): ReactNode[] {
  return text.split(INLINE).map((part, i) => {
    if (!part) return null;
    if (part.startsWith("**") && part.endsWith("**")) return <strong key={i}>{part.slice(2, -2)}</strong>;
    if (part.startsWith("`") && part.endsWith("`")) return <code key={i} className="rounded bg-surface-raised px-1 text-[0.9em]">{part.slice(1, -1)}</code>;
    const link = /^\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)$/.exec(part);
    const url = link ? link[2] : /^https?:\/\//.test(part) ? part : null;
    if (url)
      return (
        <a key={i} href={url} target="_blank" rel="noopener noreferrer nofollow" className="font-medium text-primary hover:underline">
          {link ? link[1] : part}
        </a>
      );
    if (part.length > 2 && part.startsWith("*") && part.endsWith("*")) return <em key={i}>{part.slice(1, -1)}</em>;
    return <Fragment key={i}>{part}</Fragment>;
  });
}

export function Markdown({ source }: { source: string }) {
  const blocks: ReactNode[] = [];
  let list: { ordered: boolean; items: ReactNode[] } | null = null;
  const flush = () => {
    if (!list) return;
    const Tag = list.ordered ? "ol" : "ul";
    blocks.push(<Tag key={blocks.length} className={list.ordered ? "list-decimal pl-5" : "list-disc pl-5"}>{list.items}</Tag>);
    list = null;
  };
  for (const line of source.split("\n")) {
    const heading = /^(#{1,3})\s+(.*)$/.exec(line);
    const bullet = /^\s*[-*]\s+(\[[ xX]\]\s+)?(.*)$/.exec(line);
    const numbered = /^\s*\d+[.)]\s+(.*)$/.exec(line);
    if (bullet || numbered) {
      const ordered = Boolean(numbered);
      if (!list || list.ordered !== ordered) {
        flush();
        list = { ordered, items: [] };
      }
      const task = bullet?.[1];
      list.items.push(
        <li key={list.items.length} className={task ? "list-none -ml-5" : undefined}>
          {task && <span aria-hidden="true">{/x/i.test(task) ? "☑ " : "☐ "}</span>}
          {inline(bullet ? bullet[2] : numbered![1])}
        </li>,
      );
      continue;
    }
    flush();
    if (heading) {
      const size = ["text-xl", "text-lg", "text-base"][heading[1].length - 1];
      blocks.push(<p key={blocks.length} className={`${size} font-semibold`}>{inline(heading[2])}</p>);
    } else if (line.trim()) {
      blocks.push(<p key={blocks.length}>{inline(line)}</p>);
    } else {
      blocks.push(<div key={blocks.length} className="h-2" />);
    }
  }
  flush();
  return <div className="flex flex-col gap-1 break-words text-sm leading-relaxed">{blocks}</div>;
}

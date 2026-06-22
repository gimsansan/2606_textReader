import {
  createContext,
  useContext,
  useRef,
  type ComponentProps,
  type ReactNode,
} from "react";
import type { Components } from "react-markdown";

export type MarkdownCopyHandler = (text: string) => Promise<void>;

const MarkdownPreContext = createContext(false);

function extractText(node: ReactNode): string {
  if (typeof node === "string" || typeof node === "number") {
    return String(node);
  }

  if (Array.isArray(node)) {
    return node.map(extractText).join("");
  }

  if (node && typeof node === "object" && "props" in node) {
    const children = (node as { props: { children?: ReactNode } }).props.children;
    return extractText(children);
  }

  return "";
}

function getLanguageFromClassName(className?: string): string | null {
  if (!className) return null;
  const match = /language-([\w-]+)/.exec(className);
  return match?.[1] ?? null;
}

function getCodeLanguage(children: ReactNode): string | null {
  if (!children || typeof children !== "object") return null;

  if (Array.isArray(children)) {
    for (const child of children) {
      const language = getCodeLanguage(child);
      if (language) return language;
    }
    return null;
  }

  if ("props" in children) {
    const props = (children as { props: { className?: string; children?: ReactNode } }).props;
    const language = getLanguageFromClassName(props.className);
    if (language) return language;
    return getCodeLanguage(props.children);
  }

  return null;
}

function tableElementToCsv(table: HTMLTableElement): string {
  return [...table.querySelectorAll("tr")]
    .map((row) =>
      [...row.querySelectorAll("th, td")]
        .map((cell) => `"${(cell.textContent ?? "").replaceAll('"', '""')}"`)
        .join(","),
    )
    .join("\n");
}

function tableElementToMarkdown(table: HTMLTableElement): string {
  const rows = [...table.querySelectorAll("tr")];
  if (rows.length === 0) return "";

  return rows
    .map((row, index) => {
      const cells = [...row.querySelectorAll("th, td")].map((cell) => (cell.textContent ?? "").trim());
      const line = `| ${cells.join(" | ")} |`;
      if (index === 0) {
        return `${line}\n| ${cells.map(() => "---").join(" | ")} |`;
      }
      return line;
    })
    .join("\n");
}

function CopyIcon() {
  return (
    <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2">
      <rect x="9" y="9" width="13" height="13" rx="2" />
      <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" />
    </svg>
  );
}

function CopyButton({
  label,
  title,
  onCopy,
  className,
  children,
}: {
  label: string;
  title: string;
  onCopy: () => void;
  className?: string;
  children?: ReactNode;
}) {
  return (
    <button
      type="button"
      className={className ?? "md-copy-btn"}
      aria-label={label}
      title={title}
      onClick={onCopy}
    >
      {children ?? <CopyIcon />}
    </button>
  );
}

function MarkdownTable({
  copyText,
  children,
  ...props
}: ComponentProps<"table"> & { copyText: MarkdownCopyHandler }) {
  const tableRef = useRef<HTMLTableElement>(null);

  return (
    <div className="md-block-wrap md-table-wrap">
      <div className="md-block-toolbar">
        <CopyButton
          className="md-copy-btn md-copy-btn-text"
          label="표를 마크다운으로 복사"
          title="마크다운으로 복사"
          onCopy={() => {
            if (tableRef.current) {
              void copyText(tableElementToMarkdown(tableRef.current));
            }
          }}
        >
          MD
        </CopyButton>
        <CopyButton
          className="md-copy-btn md-copy-btn-text"
          label="표를 CSV로 복사"
          title="CSV로 복사"
          onCopy={() => {
            if (tableRef.current) {
              void copyText(tableElementToCsv(tableRef.current));
            }
          }}
        >
          CSV
        </CopyButton>
      </div>
      <table ref={tableRef} {...props}>
        {children}
      </table>
    </div>
  );
}

export function createMarkdownPreviewComponents(onCopy: MarkdownCopyHandler): Components {
  function MarkdownPre({ children, ...props }: ComponentProps<"pre">) {
    const text = extractText(children);
    const language = getCodeLanguage(children);

    return (
      <MarkdownPreContext.Provider value={true}>
        <div className="md-block-wrap md-code-block-wrap">
          <div className="md-block-toolbar">
            {language ? <span className="md-lang-label">{language}</span> : null}
            <CopyButton label="코드 복사" title="코드 복사" onCopy={() => void onCopy(text)} />
          </div>
          <pre {...props}>{children}</pre>
        </div>
      </MarkdownPreContext.Provider>
    );
  }

  function MarkdownCode({ className, children, ...props }: ComponentProps<"code">) {
    const insidePre = useContext(MarkdownPreContext);

    if (insidePre) {
      return (
        <code className={className} {...props}>
          {children}
        </code>
      );
    }

    const text = extractText(children);

    return (
      <span className="md-inline-code-wrap">
        <code className={className} {...props}>
          {children}
        </code>
        <CopyButton
          className="md-copy-btn md-copy-btn-inline"
          label="코드 복사"
          title="복사"
          onCopy={() => void onCopy(text)}
        />
      </span>
    );
  }

  function MarkdownBlockquote({ children, ...props }: ComponentProps<"blockquote">) {
    const text = extractText(children).trim();

    return (
      <div className="md-block-wrap md-blockquote-wrap">
        <div className="md-block-toolbar">
          <CopyButton label="인용문 복사" title="인용문 복사" onCopy={() => void onCopy(text)} />
        </div>
        <blockquote {...props}>{children}</blockquote>
      </div>
    );
  }

  function MarkdownTableWrapper({ children, ...props }: ComponentProps<"table">) {
    return (
      <MarkdownTable copyText={onCopy} {...props}>
        {children}
      </MarkdownTable>
    );
  }

  return {
    pre: MarkdownPre,
    code: MarkdownCode,
    table: MarkdownTableWrapper,
    blockquote: MarkdownBlockquote,
  };
}

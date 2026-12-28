import { Fragment } from "react";
import { tokenizeCodeSpans } from "../shared/code-spans.ts";

interface InlineTextProps {
  text: string;
  className?: string;
}

export function InlineText({ text, className }: InlineTextProps): React.JSX.Element {
  const nodes: React.JSX.Element[] = [];
  let offset = 0;
  for (const tok of tokenizeCodeSpans(text)) {
    const key = `${offset}:${tok.type}`;
    offset += tok.value.length;
    nodes.push(
      tok.type === "code" ? (
        <code key={key} className={className ?? "ocs-inline-code"}>
          {tok.value}
        </code>
      ) : (
        <Fragment key={key}>{tok.value}</Fragment>
      ),
    );
  }
  return <>{nodes}</>;
}

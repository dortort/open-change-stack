import { Fragment, useContext } from "react";
import { tokenizeRefs } from "../shared/ref-tokens.ts";
import { RefIndexContext } from "./ref-context.tsx";
import { WorkspaceActionsContext } from "./workspace-context.tsx";

interface InlineTextProps {
  text: string;
  className?: string;
  links?: boolean;
}

export function InlineText({ text, className, links = true }: InlineTextProps): React.JSX.Element {
  const index = useContext(RefIndexContext);
  const actions = useContext(WorkspaceActionsContext);
  const linkable = links && actions !== null;

  const nodes: React.JSX.Element[] = [];
  tokenizeRefs(text, index).forEach((tok, i) => {
    const key = `${i}:${tok.kind}`;
    if (tok.kind === "code") {
      nodes.push(
        <code key={key} className={className ?? "ocs-inline-code"}>
          {tok.text}
        </code>,
      );
    } else if (tok.kind === "ref" && linkable && actions !== null) {
      const { layerId, hunkId } = tok;
      nodes.push(
        <button
          key={key}
          type="button"
          className="ocs-ref ocs-focus"
          data-ocs-ref-layer={layerId}
          data-ocs-ref-hunk={hunkId ?? ""}
          onClick={(e) => {
            e.stopPropagation();
            actions.openLayer(layerId, hunkId);
          }}
        >
          {tok.label}
        </button>,
      );
    } else {
      nodes.push(<Fragment key={key}>{tok.kind === "ref" ? tok.label : tok.text}</Fragment>);
    }
  });
  return <>{nodes}</>;
}

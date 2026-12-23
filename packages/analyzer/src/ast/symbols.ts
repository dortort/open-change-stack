import type { ParsedHunk } from "@open-changestack/schema";
import type { Node } from "web-tree-sitter";
import type { GrammarId } from "./languages.ts";

export interface SymbolSpan {
  name: string;
  kind: string;
  startLine: number;
  endLine: number;
  exported: boolean;
}

interface GrammarSymbolSpec {
  leaf: Record<string, string>;
  container: Record<string, string>;
  structural: Set<string>;
  exportWrapper: string | null;
  inheritExport: boolean;
  nameOf?: (node: Node) => string | null;
  exportedOf?: (node: Node, name: string) => boolean;
}

function fieldNameText(node: Node): string | null {
  const name = node.childForFieldName("name");
  return name === null ? null : name.text;
}

function hasVisibilityPub(node: Node): boolean {
  for (const child of node.children) {
    if (child !== null && child.type === "visibility_modifier" && child.text.startsWith("pub")) return true;
  }
  return false;
}

function hasModifierText(node: Node, text: string): boolean {
  for (const child of node.children) {
    if (child === null) continue;
    if (child.type === "modifiers" && child.text.includes(text)) return true;
    if (child.type === "modifier" && child.text === text) return true;
  }
  return false;
}

const TS_SPEC: GrammarSymbolSpec = {
  leaf: {
    function_declaration: "function",
    generator_function_declaration: "function",
    method_definition: "method",
    variable_declarator: "variable",
    public_field_definition: "field",
    function_signature: "function",
    abstract_method_signature: "method",
    method_signature: "method",
    property_signature: "property",
  },
  container: {
    class_declaration: "class",
    abstract_class_declaration: "class",
    interface_declaration: "interface",
    type_alias_declaration: "type",
    enum_declaration: "enum",
    internal_module: "namespace",
    module: "namespace",
  },
  structural: new Set([
    "export_statement",
    "class_body",
    "interface_body",
    "object_type",
    "enum_body",
    "lexical_declaration",
    "variable_declaration",
    "statement_block",
  ]),
  exportWrapper: "export_statement",
  inheritExport: true,
};

const PY_SPEC: GrammarSymbolSpec = {
  leaf: {
    function_definition: "function",
    assignment: "variable",
  },
  container: {
    class_definition: "class",
  },
  structural: new Set(["block", "decorated_definition", "expression_statement"]),
  exportWrapper: null,
  inheritExport: false,
  nameOf(node: Node): string | null {
    if (node.type === "assignment") {
      const left = node.child(0);
      return left !== null && left.type === "identifier" ? left.text : null;
    }
    return fieldNameText(node);
  },
  exportedOf(_node: Node, name: string): boolean {
    return !name.startsWith("_");
  },
};

const GO_SPEC: GrammarSymbolSpec = {
  leaf: {
    function_declaration: "function",
    method_declaration: "method",
    type_spec: "type",
    const_spec: "const",
    var_spec: "variable",
  },
  container: {},
  structural: new Set(["type_declaration", "const_declaration", "var_declaration"]),
  exportWrapper: null,
  inheritExport: false,
  exportedOf(_node: Node, name: string): boolean {
    return /^\p{Lu}/u.test(name);
  },
};

const RUST_SPEC: GrammarSymbolSpec = {
  leaf: {
    function_item: "function",
    const_item: "const",
    static_item: "static",
    type_item: "type",
  },
  container: {
    struct_item: "struct",
    enum_item: "enum",
    trait_item: "trait",
    mod_item: "module",
    union_item: "union",
  },
  structural: new Set(["impl_item", "declaration_list"]),
  exportWrapper: null,
  inheritExport: false,
  exportedOf(node: Node): boolean {
    return hasVisibilityPub(node);
  },
};

const JAVA_SPEC: GrammarSymbolSpec = {
  leaf: {
    method_declaration: "method",
    constructor_declaration: "constructor",
    field_declaration: "field",
  },
  container: {
    class_declaration: "class",
    interface_declaration: "interface",
    enum_declaration: "enum",
    record_declaration: "record",
    annotation_type_declaration: "annotation",
  },
  structural: new Set(["class_body", "interface_body", "enum_body", "enum_body_declarations"]),
  exportWrapper: null,
  inheritExport: false,
  nameOf(node: Node): string | null {
    if (node.type === "field_declaration") {
      const declarator = node.childForFieldName("declarator");
      const inner = declarator?.childForFieldName("name") ?? null;
      return inner === null ? null : inner.text;
    }
    return fieldNameText(node);
  },
  exportedOf(node: Node): boolean {
    return hasModifierText(node, "public");
  },
};

const CSHARP_SPEC: GrammarSymbolSpec = {
  leaf: {
    method_declaration: "method",
    constructor_declaration: "constructor",
    property_declaration: "property",
  },
  container: {
    class_declaration: "class",
    interface_declaration: "interface",
    struct_declaration: "struct",
    enum_declaration: "enum",
    record_declaration: "record",
  },
  structural: new Set(["declaration_list", "namespace_declaration", "file_scoped_namespace_declaration"]),
  exportWrapper: null,
  inheritExport: false,
  exportedOf(node: Node): boolean {
    return hasModifierText(node, "public");
  },
};

const RUBY_SPEC: GrammarSymbolSpec = {
  leaf: {
    method: "method",
    singleton_method: "method",
  },
  container: {
    class: "class",
    module: "module",
  },
  structural: new Set(["body_statement"]),
  exportWrapper: null,
  inheritExport: false,
  exportedOf(): boolean {
    return true;
  },
};

const SPECS: Record<GrammarId, GrammarSymbolSpec> = {
  typescript: TS_SPEC,
  tsx: TS_SPEC,
  javascript: TS_SPEC,
  python: PY_SPEC,
  go: GO_SPEC,
  rust: RUST_SPEC,
  java: JAVA_SPEC,
  c_sharp: CSHARP_SPEC,
  ruby: RUBY_SPEC,
};

function nameFor(spec: GrammarSymbolSpec, node: Node): string | null {
  return spec.nameOf ? spec.nameOf(node) : fieldNameText(node);
}

function exportedFor(spec: GrammarSymbolSpec, node: Node, name: string, inherited: boolean): boolean {
  if (spec.inheritExport) return inherited;
  return spec.exportedOf ? spec.exportedOf(node, name) : false;
}

export function extractTopLevelSymbols(grammar: GrammarId, root: Node): SymbolSpan[] {
  const spec = SPECS[grammar];
  const out: SymbolSpan[] = [];

  const visit = (node: Node, inherited: boolean): void => {
    for (const child of node.namedChildren) {
      if (child === null) continue;
      const leafKind = spec.leaf[child.type];
      const containerKind = spec.container[child.type];
      if (leafKind !== undefined) {
        const name = nameFor(spec, child);
        if (name !== null) {
          out.push({
            name,
            kind: leafKind,
            startLine: child.startPosition.row + 1,
            endLine: child.endPosition.row + 1,
            exported: exportedFor(spec, child, name, inherited),
          });
        }
      } else if (containerKind !== undefined) {
        const name = nameFor(spec, child);
        const exported = name !== null ? exportedFor(spec, child, name, inherited) : inherited;
        if (name !== null) {
          out.push({
            name,
            kind: containerKind,
            startLine: child.startPosition.row + 1,
            endLine: child.endPosition.row + 1,
            exported,
          });
        }
        visit(child, exported);
      } else if (spec.structural.has(child.type)) {
        const next = spec.inheritExport && child.type === spec.exportWrapper ? true : inherited;
        visit(child, next);
      }
    }
  };

  visit(root, false);
  return out;
}

export function modifiedSymbols(
  hunk: ParsedHunk,
  base: SymbolSpan[],
  head: SymbolSpan[],
): Array<{ name: string; exported: boolean }> {
  const found = new Map<string, boolean>();

  const mark = (spans: SymbolSpan[], line: number): void => {
    for (const span of spans) {
      if (line >= span.startLine && line <= span.endLine) {
        found.set(span.name, (found.get(span.name) ?? false) || span.exported);
      }
    }
  };

  for (const line of hunk.lines) {
    if (line.kind === "del" && line.oldLine !== null) mark(base, line.oldLine);
    else if (line.kind === "add" && line.newLine !== null) mark(head, line.newLine);
  }

  return [...found.entries()]
    .map(([name, exported]) => ({ name, exported }))
    .sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
}

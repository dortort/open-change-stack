export function renderTemplate(template, context, options) {
  const compiled = compileTemplate(template, options);
  const output = compiled.map((segment) => segment.render(context));
  const joined = output.join(options.separator);
  const trimmed = joined.trim();
  return options.escape ? escapeHtml(trimmed) : trimmed;
}

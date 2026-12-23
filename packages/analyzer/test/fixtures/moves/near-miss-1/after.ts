export function renderTemplate(template, context) {
  const output = template.replace(/\{(\w+)\}/g, (_, key) => {
    return context[key] ?? "";
  });
  return output.trim();
}

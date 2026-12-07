/**
 * A2UI v1.0 resolves data bindings from `@path`; v0.9 and older payloads use
 * `path`. Messages already stored in chats may carry the legacy key, which the
 * v1.0 binder treats as a literal object: fields render "[object Object]" and
 * two-way binding is a no-op. Keep the legacy key for v0.9 surfaces and add
 * `@path` beside it for v1.0.
 */
export function normalizeA2uiMessages(messages: unknown): unknown {
  if (!Array.isArray(messages)) return messages;
  return messages.map((message) => {
    if (!message || typeof message !== 'object' || Array.isArray(message)) return message;
    const record = message as Record<string, unknown>;
    const env = record['updateComponents'];
    if (!env || typeof env !== 'object' || Array.isArray(env)) return message;
    const surface = env as Record<string, unknown>;
    if (!Array.isArray(surface['components'])) return message;
    return {
      ...record,
      updateComponents: {
        ...surface,
        components: surface['components'].map(normalizeComponent),
      },
    };
  });
}

function normalizeComponent(component: unknown): unknown {
  if (!component || typeof component !== 'object' || Array.isArray(component)) return component;
  return normalizeValue(component);
}

function normalizeValue(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(normalizeValue);
  if (!value || typeof value !== 'object') return value;
  const record = value as Record<string, unknown>;
  const keys = Object.keys(record);
  // A structural child template is {componentId, path}; a data binding is the
  // single-key {path}. Only the latter is a value binding.
  if (keys.length === 1 && keys[0] === 'path' && typeof record['path'] === 'string') {
    return { path: record['path'], '@path': record['path'] };
  }
  const out: Record<string, unknown> = {};
  for (const [key, item] of Object.entries(record)) out[key] = normalizeValue(item);
  return out;
}

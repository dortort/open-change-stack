export function parseConfig(raw) {
  const config = JSON.parse(raw);
  config.retries = config.retries ?? 3;
  config.timeout = config.timeout ?? 1000;
  return config;
}

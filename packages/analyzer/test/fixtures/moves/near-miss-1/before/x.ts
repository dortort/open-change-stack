export function parseConfig(raw, defaults) {
  const config = JSON.parse(raw);
  config.retries = config.retries ?? defaults.retries;
  config.timeout = config.timeout ?? defaults.timeout;
  config.headers = config.headers ?? defaults.headers;
  config.verbose = config.verbose ?? defaults.verbose;
  return config;
}

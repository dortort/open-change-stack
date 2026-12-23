import type { RpcRequest, RpcResult } from "../shared/rpc.ts";

export function rpc<T extends RpcRequest>(req: T): Promise<RpcResult<T>> {
  return new Promise((resolve) => {
    try {
      chrome.runtime.sendMessage({ ocs: 1, req }, (result: RpcResult<T>) => {
        const lastError = chrome.runtime.lastError;
        if (lastError) {
          resolve({ ok: false, error: { code: "NETWORK", message: lastError.message ?? "messaging failed" } });
          return;
        }
        resolve(result);
      });
    } catch (err) {
      resolve({ ok: false, error: { code: "NETWORK", message: err instanceof Error ? err.message : String(err) } });
    }
  });
}

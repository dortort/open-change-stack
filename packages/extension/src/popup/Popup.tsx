import { useEffect, useState } from "react";
import { rpc } from "../content/rpc-client.ts";
import { type AiProvider, type AuthScope, type AuthStatus, OLLAMA_URL } from "../shared/rpc.ts";
import { SignIn } from "../ui/SignIn.tsx";

const PROVIDER_ORIGIN: Record<AiProvider, string> = {
  openai: "https://api.openai.com/*",
  anthropic: "https://api.anthropic.com/*",
  gemini: "https://generativelanguage.googleapis.com/*",
  ollama: "http://localhost:11434/*",
};

export function Popup(): React.JSX.Element {
  const [auth, setAuth] = useState<AuthStatus>({ signedIn: false, login: null, scopes: [], kind: null });
  const [scope, setScope] = useState<AuthScope>("repo");
  const [clientId, setClientId] = useState("");
  const [pat, setPat] = useState("");
  const [provider, setProvider] = useState<AiProvider>("openai");
  const [storedProvider, setStoredProvider] = useState<AiProvider | null>(null);
  const [model, setModel] = useState("");
  const [apiKey, setApiKey] = useState("");
  const [aiEnabled, setAiEnabled] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  const refresh = async (): Promise<void> => {
    const [a, c, ai] = await Promise.all([
      rpc({ type: "auth.status" }),
      rpc({ type: "config.get" }),
      rpc({ type: "ai.status" }),
    ]);
    if (a.ok) setAuth(a.data);
    if (c.ok) {
      setScope(c.data.scope);
      setClientId(c.data.clientId ?? "");
    }
    if (ai.ok) {
      setStoredProvider(ai.data.provider);
      if (ai.data.provider) {
        setProvider(ai.data.provider);
        if (ai.data.model) setModel(ai.data.model);
        setAiEnabled(await chrome.permissions.contains({ origins: [PROVIDER_ORIGIN[ai.data.provider]] }));
      } else {
        setAiEnabled(false);
      }
    }
  };

  const selectProvider = async (next: AiProvider): Promise<void> => {
    setProvider(next);
    const granted =
      next === storedProvider && (await chrome.permissions.contains({ origins: [PROVIDER_ORIGIN[next]] }));
    setAiEnabled(granted);
  };

  // biome-ignore lint/correctness/useExhaustiveDependencies: load current state once when the popup opens
  useEffect(() => {
    void refresh();
  }, []);

  const saveConfig = async (nextScope: AuthScope): Promise<void> => {
    setScope(nextScope);
    await rpc({ type: "config.set", clientId: clientId.trim() === "" ? null : clientId.trim(), scope: nextScope });
    setNotice("Settings saved.");
  };

  const setToken = async (): Promise<void> => {
    const res = await rpc({ type: "auth.pat.set", token: pat.trim() });
    if (res.ok) {
      setAuth(res.data);
      setPat("");
      setNotice("Token saved.");
    } else {
      setNotice(res.error.message);
    }
  };

  const signOut = async (): Promise<void> => {
    const res = await rpc({ type: "auth.signOut" });
    if (res.ok) setAuth(res.data);
  };

  const saveAi = async (): Promise<void> => {
    const res = await rpc({
      type: "ai.config.set",
      provider,
      model,
      apiKey: provider === "ollama" ? null : apiKey.trim() === "" ? null : apiKey.trim(),
    });
    if (res.ok) {
      setApiKey("");
      setStoredProvider(res.data.provider);
      setAiEnabled(res.data.enabled);
      setNotice("Ask AI provider saved.");
    }
  };

  const enableProvider = async (): Promise<void> => {
    const granted = await chrome.permissions.request({ origins: [PROVIDER_ORIGIN[provider]] });
    setAiEnabled(granted && provider === storedProvider);
    setNotice(granted ? "Provider enabled." : "Permission was not granted.");
  };

  return (
    <div className="p-wrap">
      <div className="p-title">Open Change Stack</div>
      {notice ? <div className="p-muted">{notice}</div> : null}

      <div className="p-section">
        <h3>GitHub account</h3>
        {auth.signedIn ? (
          <div className="p-row">
            <span>
              Signed in as <strong>{auth.login}</strong> ({auth.kind})
            </span>
            <button
              type="button"
              className="p-btn"
              style={{ marginLeft: "auto" }}
              onClick={signOut}
              data-testid="ocs-signout"
            >
              Sign out
            </button>
          </div>
        ) : (
          <>
            <SignIn onSignedIn={refresh} showTokenHint={false} />
            <label className="p-muted">
              Scope
              <select className="p-select" value={scope} onChange={(e) => void saveConfig(e.target.value as AuthScope)}>
                <option value="repo">repo (private + public)</option>
                <option value="public_repo">public_repo (public only)</option>
              </select>
            </label>
            <label className="p-muted">
              OAuth client id (optional override)
              <input
                className="p-input"
                value={clientId}
                onChange={(e) => setClientId(e.target.value)}
                onBlur={() => void saveConfig(scope)}
              />
            </label>
            <label className="p-muted">
              Personal access token
              <input
                className="p-input"
                type="password"
                value={pat}
                placeholder="ghp_…"
                onChange={(e) => setPat(e.target.value)}
                data-testid="ocs-pat"
              />
            </label>
            <button type="button" className="p-btn" onClick={setToken} disabled={pat.trim() === ""}>
              Use token
            </button>
          </>
        )}
      </div>

      <div className="p-section">
        <h3>Ask AI</h3>
        <label className="p-muted">
          Provider
          <select
            className="p-select"
            value={provider}
            onChange={(e) => void selectProvider(e.target.value as AiProvider)}
          >
            <option value="openai">OpenAI</option>
            <option value="anthropic">Anthropic</option>
            <option value="gemini">Gemini</option>
            <option value="ollama">Ollama (local)</option>
          </select>
        </label>
        <label className="p-muted">
          Model
          <input
            className="p-input"
            value={model}
            onChange={(e) => setModel(e.target.value)}
            placeholder="model name"
          />
        </label>
        {provider === "ollama" ? (
          <div className="p-muted">
            Ollama runs at {OLLAMA_URL}. Set <code>OLLAMA_ORIGINS=chrome-extension://{chrome.runtime.id}</code>.
          </div>
        ) : (
          <label className="p-muted">
            API key
            <input className="p-input" type="password" value={apiKey} onChange={(e) => setApiKey(e.target.value)} />
          </label>
        )}
        <div className="p-row">
          <button type="button" className="p-btn" onClick={saveAi}>
            Save provider
          </button>
          <button type="button" className="p-btn p-btn-primary" onClick={enableProvider} data-testid="ocs-ai-enable">
            {aiEnabled ? "Enabled" : "Enable"}
          </button>
        </div>
      </div>
    </div>
  );
}

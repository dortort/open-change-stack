import { useEffect, useState } from "react";
import { rpc } from "../content/rpc-client.ts";
import { type AiProvider, type AuthScope, type AuthStatus, OLLAMA_URL } from "../shared/rpc.ts";
import { BrandMark } from "../ui/components/brand-mark.tsx";
import { Button } from "../ui/components/ui/button.tsx";
import { Input } from "../ui/components/ui/input.tsx";
import { Separator } from "../ui/components/ui/separator.tsx";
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
    <div className="flex flex-col gap-4 p-4">
      <div className="flex items-center gap-2 text-[15px] font-semibold text-foreground">
        <BrandMark className="size-4 shrink-0" />
        Open Change Stack
      </div>
      {notice ? <div className="text-[12px] text-muted-foreground">{notice}</div> : null}

      <section className="flex flex-col gap-2.5 rounded-[var(--radius)] border border-border p-3">
        <h3 className="text-[12px] font-semibold text-muted-foreground">GitHub account</h3>
        {auth.signedIn ? (
          <div className="flex items-center gap-2 text-[13px]">
            <span>
              Signed in as <strong>{auth.login}</strong> ({auth.kind})
            </span>
            <Button variant="secondary" size="sm" className="ml-auto" onClick={signOut} data-testid="ocs-signout">
              Sign out
            </Button>
          </div>
        ) : (
          <>
            <SignIn onSignedIn={refresh} showTokenHint={false} />
            <label className="flex flex-col gap-1 text-[12px] text-muted-foreground">
              Scope
              <select className="p-select" value={scope} onChange={(e) => void saveConfig(e.target.value as AuthScope)}>
                <option value="repo">repo (private + public)</option>
                <option value="public_repo">public_repo (public only)</option>
              </select>
            </label>
            <label htmlFor="ocs-popup-clientid" className="flex flex-col gap-1 text-[12px] text-muted-foreground">
              OAuth client id (optional override)
              <Input
                id="ocs-popup-clientid"
                value={clientId}
                onChange={(e) => setClientId(e.target.value)}
                onBlur={() => void saveConfig(scope)}
              />
            </label>
            <label htmlFor="ocs-popup-pat" className="flex flex-col gap-1 text-[12px] text-muted-foreground">
              Personal access token
              <Input
                id="ocs-popup-pat"
                type="password"
                value={pat}
                placeholder="ghp_…"
                onChange={(e) => setPat(e.target.value)}
                data-testid="ocs-pat"
              />
            </label>
            <Button
              variant="secondary"
              size="sm"
              className="self-start"
              onClick={setToken}
              disabled={pat.trim() === ""}
            >
              Use token
            </Button>
          </>
        )}
      </section>

      <Separator />

      <section className="flex flex-col gap-2.5 rounded-[var(--radius)] border border-border p-3">
        <h3 className="text-[12px] font-semibold text-muted-foreground">Ask AI</h3>
        <label className="flex flex-col gap-1 text-[12px] text-muted-foreground">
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
        <label htmlFor="ocs-popup-model" className="flex flex-col gap-1 text-[12px] text-muted-foreground">
          Model
          <Input
            id="ocs-popup-model"
            value={model}
            onChange={(e) => setModel(e.target.value)}
            placeholder="model name"
          />
        </label>
        {provider === "ollama" ? (
          <div className="text-[12px] leading-snug text-muted-foreground">
            Ollama runs at {OLLAMA_URL}. Set{" "}
            <code className="font-mono">OLLAMA_ORIGINS=chrome-extension://{chrome.runtime.id}</code>.
          </div>
        ) : (
          <label htmlFor="ocs-popup-apikey" className="flex flex-col gap-1 text-[12px] text-muted-foreground">
            API key
            <Input id="ocs-popup-apikey" type="password" value={apiKey} onChange={(e) => setApiKey(e.target.value)} />
          </label>
        )}
        <div className="flex items-center gap-2">
          <Button variant="secondary" size="sm" onClick={saveAi}>
            Save provider
          </Button>
          <Button size="sm" onClick={enableProvider} data-testid="ocs-ai-enable">
            {aiEnabled ? "Enabled" : "Enable"}
          </Button>
        </div>
      </section>
    </div>
  );
}

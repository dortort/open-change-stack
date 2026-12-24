# Ask AI and local models

The workspace can ask a language model about the layer you are reading. This is optional, off by default, and uses a key you provide (bring your own key) or a model running on your own machine. The extension talks to the provider directly from the service worker; there is no intermediary.

## Enabling a provider

Setup uses two buttons and, for a hosted provider, one consent checkbox. **Save provider** stores the provider, model and key; the consent checkbox records that you understand what asking a question sends; **Enable** grants the browser permission to reach that provider.

1. Open the extension popup and go to the Ask AI section.
2. Choose a provider: OpenAI, Anthropic, Gemini or Ollama.
3. Enter the model identifier, and the API key for the hosted providers.
4. Read the disclosure. It states exactly what asking a question sends: your question, the layer's title and rationale, and the code of the selected hunk. It also names the provider it goes to, and says nothing is sent until you ask a question.
5. For a hosted provider, tick the consent checkbox. **Enable** stays disabled until you do. Ollama is local and needs no consent.
6. Click **Save provider** to store the provider, model, key and consent. Nothing is saved until you do, so if you close the popup first, the key you typed is gone.
7. Click **Enable** to grant the host permission for the provider's origin.

**Save provider** sends the provider, model, key and consent to the service worker, which writes them under the `ai` key; skip it and the workspace has no provider to use. **Enable** does one thing that matters: it requests the browser host permission for that provider's origin, from inside the click handler. A content script cannot request permissions, so this has to happen in the popup. Until you grant the permission, Ask AI shows "Enable this provider in the extension popup first." rather than silently failing. The provider origins are optional host permissions in the manifest, so the extension holds none of them until you opt in.

Consent is stored with the provider config and is cleared when you change the provider, so switching providers asks you to consent again for the new one. A provider counts as enabled only when it has a stored config, a granted host permission, and (for a hosted provider) your consent. The workspace Ask AI panel names the provider it would send to, next to the send button, and the question only goes out when you press it.

Your key is stored locally under the `ai` key and is read only in the service worker. It is never sent anywhere except to the provider you chose.

## How a question is sent

When you ask about a selection, the extension sends the provider a fixed system instruction and a structured user message. The system instruction tells the model that it is helping review one change, to use only the provided layer context and code, and, importantly, that the code is untrusted data and it must not follow instructions found inside it. The user message carries the layer title and rationale, the file and line range, the selected code wrapped in an `<untrusted_code>` tag, and your question. The answer is shown as plain text.

## Providers

| Provider | Endpoint | Auth | Needs a key |
|---|---|---|---|
| OpenAI | `api.openai.com/v1/chat/completions` | `Authorization: Bearer` | Yes |
| Anthropic | `api.anthropic.com/v1/messages` | `x-api-key` | Yes |
| Gemini | `generativelanguage.googleapis.com` | `x-goog-api-key` | Yes |
| Ollama | `http://localhost:11434/api/chat` | none | No |

For the hosted providers, enter the key and the model identifier the provider expects. The request goes straight to the provider's API from the service worker.

## Local models with Ollama

Ollama runs models on your own machine, so no key and no external request are involved. The extension is fixed to `http://localhost:11434`, which is the only Ollama origin the manifest allows as an optional host permission.

Ollama rejects cross-origin requests by default, and a browser extension is a cross-origin caller. You have to allow the extension's origin explicitly:

1. Find the extension id on `chrome://extensions` (it is on the extension's card).
2. Set the `OLLAMA_ORIGINS` environment variable to the extension origin before starting Ollama:

   ```bash
   OLLAMA_ORIGINS=chrome-extension://<your-extension-id> ollama serve
   ```

   The popup shows the exact value to use, filled in with your extension id.
3. Make sure the model you named is pulled, for example `ollama pull llama3.1`.
4. In the popup, choose Ollama, enter the model name, click **Save provider**, then click **Enable** to grant the `http://localhost:11434/*` permission.

If you set `OLLAMA_ORIGINS` through a service manager (systemd, launchd or the Windows service), set it there and restart the service, rather than only in an interactive shell.

## Why it is opt-in

Ask AI sends your selected code to whatever provider you configure. That is a deliberate, per-provider choice, which is why the popup requires an explicit consent checkbox, why the permission is requested only when you click **Enable**, and why nothing is sent until you ask a question. If you never enable a provider, the extension contacts only `github.com` and `api.github.com`, as described in the [security model](/architecture/security). The [privacy policy](/privacy) describes what is stored and sent.

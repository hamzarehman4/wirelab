"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { AI_LIMITS, PROVIDERS, getProvider } from "../lib/ai/providers";
import { labFetch } from "./labApi";
import { LabIcon, Modal, Spinner, btn, btnPrimary, iconBtn, input, label } from "./labUi";
import { chooseModel, modelKey, reloadAi, useAi } from "./useAi";

/**
 * AI settings: connect a provider with your own key (or Ollama on this computer), choose which of
 * its models to use, and test them. Nothing needs a restart. Keys go to the server once and never
 * come back: a saved one is only shown by its last characters.
 */

const card = "rounded-xl border border-slate-200 bg-surface";
const seconds = (ms) => (ms < 100 ? "under 0.1 s" : `${(ms / 1000).toFixed(ms < 9950 ? 1 : 0)} s`);

export default function AiSettings({ onClose }) {
  const { loaded, connections } = useAi();
  const [form, setForm] = useState(null); // { provider, saved? }
  const [adding, setAdding] = useState(false);
  const [error, setError] = useState("");
  const [failed, setFailed] = useState(false);

  const load = useCallback(() => {
    setFailed(false);
    reloadAi().catch((e) => {
      setFailed(true);
      setError(e.message);
    });
  }, []);
  useEffect(load, [load]);

  const remove = async (c) => {
    if (!window.confirm(`Remove ${c.name}? Its key is deleted from WireLab.`)) return;
    setError("");
    try {
      await labFetch(`/api/ai/${c.id}`, { method: "DELETE" });
      await reloadAi();
    } catch (e) {
      setError(e.message);
    }
  };

  if (form)
    return (
      <Modal title={form.saved ? `Edit ${form.saved.name}` : `Connect ${form.provider.id === "custom" ? "an OpenAI-compatible API" : form.provider.name}`} onClose={onClose} size="max-w-xl">
        <ConnectionForm
          provider={form.provider}
          saved={form.saved}
          onBack={() => setForm(null)}
          onSaved={async (c) => {
            if (!connections.length) chooseModel(modelKey(c.id, c.models[0]));
            await reloadAi().catch((e) => setError(e.message));
            setForm(null);
            setAdding(false);
          }}
        />
      </Modal>
    );

  const choosing = loaded && (adding || !connections.length);
  return (
    <Modal title="AI settings" onClose={onClose} size="max-w-xl">
      <div className="space-y-4 pb-1 text-[13px] leading-relaxed text-slate-600" data-ai-settings>
        {error ? (
          <p role="alert" className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-rose-900">
            {error}
            {failed ? (
              <button type="button" onClick={() => { setError(""); load(); }} className="ml-2 font-semibold underline underline-offset-2">
                Try again
              </button>
            ) : null}
          </p>
        ) : null}
        {!loaded && !failed ? (
          <p className="flex items-center gap-2 py-6 text-slate-500">
            <Spinner /> Loading…
          </p>
        ) : null}

        {connections.length ? (
          <ul className="space-y-2">
            {connections.map((c) => (
              <SavedConnection key={c.id} c={c} onEdit={() => setForm({ provider: getProvider(c.provider), saved: c })} onRemove={() => remove(c)} />
            ))}
          </ul>
        ) : null}

        {choosing ? (
          <div>
            <p className="mb-2">{connections.length ? "Add another provider:" : "Connect a provider with your own key, or use a model on this computer. The assistant can then read your circuit and help you with it."}</p>
            <div className="grid gap-2 sm:grid-cols-2">
              {PROVIDERS.map((p) => (
                <button key={p.id} type="button" onClick={() => setForm({ provider: p })} data-ai-provider={p.id} className={`${card} px-3 py-2.5 text-left transition-colors sm:last:odd:col-span-2 hover:border-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent`}>
                  <span className="block text-[13.5px] font-semibold text-slate-900">{p.name}</span>
                  <span className="block text-[12px] leading-snug text-slate-500">{p.about}</span>
                </button>
              ))}
            </div>
          </div>
        ) : loaded ? (
          <button type="button" onClick={() => setAdding(true)} className={`${btn} h-9`}>
            <LabIcon name="plus" className="h-3.5 w-3.5" />
            Add a provider
          </button>
        ) : null}

        <p className="border-t border-slate-200 pt-3 text-[12px] text-slate-500">When you ask the assistant something, your question, circuit, code and what the running sketch shows go to the provider you chose. A real board's Serial output goes only if you tick the box for it. Keys are kept in WireLab's database on this computer and are sent only to their own provider.</p>
      </div>
    </Modal>
  );
}

/** Runs tests and keeps each model's result: { [model]: "busy" | { ms } | { error } } */
function useTests() {
  const [results, setResults] = useState({});
  const test = useCallback(async (model, body) => {
    setResults((r) => ({ ...r, [model]: "busy" }));
    const result = await labFetch("/api/ai", { method: "POST", body: { ...body, op: "test", model } }).then(({ ms }) => ({ ms }), (e) => ({ error: e.message }));
    setResults((r) => ({ ...r, [model]: result }));
  }, []);
  return [results, test, setResults];
}

function TestResult({ result }) {
  if (!result) return null;
  if (result === "busy")
    return (
      <span className="inline-flex shrink-0 items-center gap-1.5 text-[12px] text-slate-500">
        <Spinner className="h-3 w-3" /> Testing…
      </span>
    );
  if (result.error) return <span className="block w-full text-[12px] leading-snug text-rose-700" data-test-result="failed">{result.error}</span>;
  return (
    <span className="inline-flex shrink-0 items-center gap-1 text-[12px] text-emerald-700" data-test-result="ok">
      <LabIcon name="check" className="h-3.5 w-3.5" /> Works, answered in {seconds(result.ms)}
    </span>
  );
}

function SavedConnection({ c, onEdit, onRemove }) {
  const [results, test] = useTests();
  const busy = c.models.some((m) => results[m] === "busy");
  const provider = getProvider(c.provider);
  return (
    <li className={`${card} px-3 py-2.5`} data-ai-connection={c.id}>
      <div className="flex items-center gap-2">
        <div className="min-w-0 flex-1">
          <p className="truncate text-[13.5px] font-semibold text-slate-900">{c.name}</p>
          <p className="truncate text-[12px] text-slate-500">
            {c.fromEnv ? "Set in the .env file" : c.hasKey ? (c.keyEnd ? `Key ending in ${c.keyEnd}` : "Key saved") : provider.editable ? c.url : "No key"}
          </p>
        </div>
        <button type="button" onClick={() => c.models.forEach((m) => void test(m, { id: c.id }))} disabled={busy} className={`${btn} h-8`}>
          Test
        </button>
        {c.fromEnv ? null : (
          <>
            <button type="button" onClick={onEdit} className={`${btn} h-8`}>
              Edit
            </button>
            <button type="button" onClick={onRemove} className={iconBtn} aria-label={`Remove ${c.name}`} title="Remove">
              <LabIcon name="trash" />
            </button>
          </>
        )}
      </div>
      <ul className="mt-2 space-y-1 border-t border-slate-100 pt-2">
        {c.models.map((m) => (
          <li key={m} className="flex flex-wrap items-center justify-between gap-x-3 text-[12.5px] text-slate-700">
            <span className="min-w-0 break-all">{m}</span>
            <TestResult result={results[m]} />
          </li>
        ))}
      </ul>
    </li>
  );
}

function ConnectionForm({ provider, saved = null, onBack, onSaved }) {
  const [name, setName] = useState(saved?.name || "");
  const [url, setUrl] = useState(saved?.url || provider.url);
  const [apiKey, setApiKey] = useState("");
  const [found, setFound] = useState(null); // the provider's models, once asked
  const [picked, setPicked] = useState(saved?.models || []);
  const [query, setQuery] = useState("");
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [results, test, setResults] = useTests();

  const values = () => ({
    ...(saved ? { id: saved.id } : { provider: provider.id }),
    ...(provider.editable ? { url } : {}),
    ...(provider.id === "custom" ? { name } : {}),
    ...(apiKey.trim() ? { apiKey: apiKey.trim() } : {})
  });
  const changed = (fn) => (e) => {
    fn(e.target.value);
    setError("");
    setResults({}); // they were for the old values
  };

  const connect = async () => {
    setBusy("models");
    setError("");
    try {
      const { models } = await labFetch("/api/ai", { method: "POST", body: { ...values(), op: "models" } });
      setFound(models);
      if (models.length === 1 && !picked.length) setPicked([models[0].id]);
      if (!models.length) setError(provider.id === "ollama" ? "Ollama is running but has no models yet. Get one with: ollama pull llama3.2" : "Connected, but this provider listed no models. Type the name of one below.");
    } catch (e) {
      setError(e.message);
      // Some servers have no list of models; their names can still be typed.
      if (provider.id === "custom" && e.body?.code === "NOT_FOUND") setFound([]);
    } finally {
      setBusy("");
    }
  };

  const save = async () => {
    setBusy("save");
    setError("");
    try {
      const { id: _id, ...body } = values();
      const { connection } = await labFetch(saved ? `/api/ai/${saved.id}` : "/api/ai", { method: saved ? "PATCH" : "POST", body: { ...body, models: picked } });
      await onSaved(connection);
    } catch (e) {
      setError(e.message);
      setBusy("");
    }
  };

  const toggle = (id) => setPicked((list) => (list.includes(id) ? list.filter((m) => m !== id) : [...list, id]));
  const typed = query.trim();
  const shown = useMemo(() => {
    const words = typed.toLowerCase().split(/\s+/).filter(Boolean);
    return (found || []).filter((m) => words.every((w) => `${m.id} ${m.name}`.toLowerCase().includes(w)));
  }, [found, typed]);
  const canType = typed && !picked.includes(typed) && !(found || []).some((m) => m.id === typed);
  const testing = picked.some((m) => results[m] === "busy");
  const full = picked.length >= AI_LIMITS.models;

  return (
    <div className="space-y-4 pb-1 text-[13px] text-slate-600" data-ai-form={provider.id}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void connect();
        }}
        className="space-y-3"
      >
        {provider.id === "custom" ? (
          <label className="block">
            <span className={label}>Name</span>
            <input className={input} value={name} onChange={(e) => setName(e.target.value)} maxLength={AI_LIMITS.name} placeholder="What to call it" />
          </label>
        ) : null}
        {provider.editable ? (
          <label className="block">
            <span className={label}>Address</span>
            <input className={input} value={url} onChange={changed(setUrl)} maxLength={AI_LIMITS.url} placeholder="https://api.example.com/v1" spellCheck={false} data-ai-url />
          </label>
        ) : null}
        {provider.key !== "none" ? (
          <div>
            <div className="mb-1 flex items-baseline justify-between gap-3">
              <label htmlFor="ai-key" className="text-[12px] font-medium text-slate-600">
                {provider.key === "optional" ? "Key, if it needs one" : "Key"}
              </label>
              {provider.keyPage ? (
                <a href={provider.keyPage} target="_blank" rel="noreferrer" className="rounded text-[12px] font-medium text-accent underline underline-offset-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent">
                  Get a key
                </a>
              ) : null}
            </div>
            <input id="ai-key" type="password" className={input} value={apiKey} onChange={changed(setApiKey)} maxLength={AI_LIMITS.key} autoComplete="off" spellCheck={false} placeholder={saved?.hasKey ? `Saved${saved.keyEnd ? `, ending in ${saved.keyEnd}` : ""}. Paste a new one to replace it` : "Paste your key"} data-ai-key />
          </div>
        ) : null}
        <button type="submit" disabled={Boolean(busy) || (provider.key === "required" && !apiKey.trim() && !saved?.hasKey) || (provider.editable && !url.trim())} className={`${found || saved ? btn : btnPrimary} h-9`} data-ai-connect>
          {busy === "models" ? <Spinner className="h-3.5 w-3.5" /> : null}
          {saved || found ? "Refresh the models" : "Connect"}
        </button>
      </form>

      {error ? (
        <p role="alert" className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 leading-snug text-rose-900">
          {error}
        </p>
      ) : null}

      {found || picked.length ? (
        <div className="border-t border-slate-200 pt-3">
          <p className="mb-2 text-[13px] font-semibold text-slate-900">Models to use</p>
          {picked.length ? (
            <ul className="mb-2.5 space-y-1.5" aria-label="Chosen models">
              {picked.map((m) => (
                <li key={m} className="flex flex-wrap items-center gap-x-3 rounded-lg bg-slate-100 py-1 pl-2.5 pr-1 text-[12.5px] text-slate-800" data-ai-picked={m}>
                  <span className="min-w-0 flex-1 break-all">{m}</span>
                  {results[m]?.error ? null : <TestResult result={results[m]} />}
                  <button type="button" onClick={() => toggle(m)} className={`${iconBtn} !h-6 !w-6`} aria-label={`Don't use ${m}`}>
                    <LabIcon name="close" className="h-3 w-3" />
                  </button>
                  {results[m]?.error ? <TestResult result={results[m]} /> : null}
                </li>
              ))}
            </ul>
          ) : (
            <p className="mb-2 text-[12.5px]">Choose one or more. You can switch between them in the assistant.</p>
          )}
          {found ? (
            <>
              <input className={input} value={query} onChange={(e) => setQuery(e.target.value)} maxLength={AI_LIMITS.model} placeholder={found.length ? `Search ${found.length} model${found.length === 1 ? "" : "s"}, or type a name` : "Type a model's name"} aria-label="Search models" spellCheck={false} data-ai-search />
              <ul className="mt-1.5 max-h-52 overflow-y-auto rounded-lg border border-slate-200" aria-label="Models">
                {canType ? (
                  <li>
                    <button type="button" disabled={full} onClick={() => { toggle(typed); setQuery(""); }} className="w-full px-2.5 py-1.5 text-left text-[12.5px] text-slate-700 hover:bg-slate-100 focus-visible:bg-slate-100 focus-visible:outline-none disabled:opacity-50">
                      Use the name “{typed}”
                    </button>
                  </li>
                ) : null}
                {shown.map((m) => (
                  <li key={m.id}>
                    <label className="flex cursor-pointer items-center gap-2.5 px-2.5 py-1.5 text-[12.5px] text-slate-800 hover:bg-slate-100" data-ai-model={m.id}>
                      <input type="checkbox" checked={picked.includes(m.id)} disabled={full && !picked.includes(m.id)} onChange={() => toggle(m.id)} />
                      <span className="min-w-0 flex-1 truncate">{m.name}</span>
                      {m.name !== m.id ? <span className="max-w-[45%] truncate text-[11.5px] text-slate-500">{m.id}</span> : null}
                    </label>
                  </li>
                ))}
                {!shown.length && !canType ? <li className="px-2.5 py-2 text-[12.5px] text-slate-500">No models listed.</li> : null}
              </ul>
            </>
          ) : null}
        </div>
      ) : null}

      <div className="flex items-center gap-2 border-t border-slate-200 pt-3">
        <button type="button" onClick={onBack} className={`${btn} h-9`}>
          <LabIcon name="back" className="h-3.5 w-3.5" />
          Back
        </button>
        <button type="button" onClick={() => picked.forEach((m) => void test(m, values()))} disabled={!picked.length || testing || Boolean(busy)} className={`${btn} ml-auto h-9`} title="Asks each chosen model for one word" data-ai-test>
          Test connection
        </button>
        <button type="button" onClick={() => void save()} disabled={!picked.length || Boolean(busy)} className={`${btnPrimary} h-9`} data-ai-save>
          {busy === "save" ? <Spinner className="h-3.5 w-3.5" /> : null}
          Save
        </button>
      </div>
    </div>
  );
}

'use client';

import { useState, useEffect, useMemo, useCallback } from 'react';
import { Check, Loader2 } from 'lucide-react';
import { useInteractiveCommandStore } from '@/stores/interactive-command-store';
import { cn } from '@/lib/utils';
import { fetchGet, fetchPost } from '@/lib/fetch-with-auth';
import {
  AGENT_MODEL_CATALOG,
  type AgentCatalogEntry,
  type ModelProvider,
  getDefaultCatalogModelId,
} from '@/lib/agent-model-catalog';

const PROVIDER_ORDER: ModelProvider[] = ['anthropic', 'openai', 'google', 'xai'];

const PROVIDER_LABELS: Record<ModelProvider, string> = {
  anthropic: 'Anthropic (Claude)',
  openai: 'OpenAI (GPT & Codex)',
  google: 'Google (Gemini)',
  xai: 'xAI (Grok)',
};

interface ModelSelectorProps {
  currentModel: string;
}

function modelsByProvider(provider: ModelProvider): AgentCatalogEntry[] {
  return AGENT_MODEL_CATALOG.filter((m) => m.provider === provider);
}

export function ModelSelector({ currentModel }: ModelSelectorProps) {
  const baseline = currentModel.trim() || getDefaultCatalogModelId();
  const [serverModel, setServerModel] = useState<string | null>(null);
  const [selectedModel, setSelectedModel] = useState<string>(baseline);
  const [saving, setSaving] = useState(false);
  const { closeCommand, setError } = useInteractiveCommandStore();

  const effectiveCurrent = serverModel ?? baseline;

  const orderedIds = useMemo(() => AGENT_MODEL_CATALOG.map((m) => m.id), []);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const res = await fetchGet('/api/config/model');
      if (!res.ok || cancelled) return;
      const data = (await res.json()) as { model?: string };
      if (typeof data.model === 'string' && !cancelled) {
        setServerModel(data.model);
        setSelectedModel(data.model);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const handleSelect = useCallback(
    async (modelId: string) => {
      if (modelId === effectiveCurrent) {
        closeCommand();
        return;
      }

      setSelectedModel(modelId);
      setSaving(true);

      try {
        const res = await fetchPost('/api/config/model', { model: modelId });

        if (!res.ok) {
          const data = await res.json();
          throw new Error(data.error || 'Failed to switch model');
        }

        setServerModel(modelId);
        closeCommand();
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Failed to switch model');
      } finally {
        setSaving(false);
      }
    },
    [closeCommand, effectiveCurrent, setError]
  );

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      const currentIndex = orderedIds.indexOf(selectedModel);
      const safeIndex = currentIndex === -1 ? 0 : currentIndex;

      if (e.key === 'ArrowDown') {
        e.preventDefault();
        const nextIndex = Math.min(safeIndex + 1, orderedIds.length - 1);
        setSelectedModel(orderedIds[nextIndex]);
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        const prevIndex = Math.max(safeIndex - 1, 0);
        setSelectedModel(orderedIds[prevIndex]);
      } else if (e.key === 'Enter') {
        e.preventDefault();
        void handleSelect(selectedModel);
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [handleSelect, orderedIds, selectedModel]);

  return (
    <div className="divide-y max-h-[min(28rem,70vh)] overflow-y-auto">
      {PROVIDER_ORDER.map((provider) => {
        const models = modelsByProvider(provider);
        if (models.length === 0) return null;
        return (
          <div key={provider}>
            <div className="px-4 py-2 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground bg-muted/40 sticky top-0 z-[1] border-b">
              {PROVIDER_LABELS[provider]}
            </div>
            {models.map((model) => (
              <button
                key={model.id}
                type="button"
                onClick={() => void handleSelect(model.id)}
                disabled={saving}
                className={cn(
                  'w-full flex items-start gap-3 px-4 py-3 text-left transition-colors',
                  'hover:bg-muted/50 disabled:opacity-50',
                  selectedModel === model.id && 'bg-primary/10 border-l-2 border-l-primary'
                )}
              >
                <div className="flex-1 min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-medium text-sm">{model.label}</span>
                    {model.isDefault && (
                      <span className="text-[10px] px-1.5 py-0.5 rounded bg-muted text-muted-foreground">
                        Mặc định
                      </span>
                    )}
                  </div>
                  <p className="text-[11px] text-muted-foreground font-mono mt-0.5">
                    {model.id} · {model.context} · credits {model.credits}
                  </p>
                  {model.description && (
                    <p className="text-xs text-muted-foreground mt-1">{model.description}</p>
                  )}
                </div>
                <div className="shrink-0 pt-0.5">
                  {model.id === effectiveCurrent ? (
                    <Check className="size-4 text-primary" />
                  ) : saving && selectedModel === model.id ? (
                    <Loader2 className="size-4 animate-spin text-muted-foreground" />
                  ) : null}
                </div>
              </button>
            ))}
          </div>
        );
      })}

      <div className="px-4 py-3 bg-muted/30">
        <p className="text-xs text-muted-foreground">
          <kbd className="px-1 bg-muted rounded">↑↓</kbd> navigate
          <span className="mx-2">·</span>
          <kbd className="px-1 bg-muted rounded">Enter</kbd> select
        </p>
      </div>
    </div>
  );
}

'use client';

import { useState, FormEvent, useRef, useEffect, forwardRef, useImperativeHandle, useCallback } from 'react';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { Send, Loader2, Paperclip, Square, TrendingUp, ChevronDown, Check } from 'lucide-react';
import { toast } from 'sonner';
import { CommandSelector } from './command-selector';
import { FileDropZone } from './file-drop-zone';
import { AttachmentBar } from './attachment-bar';
import { FileMentionDropdown } from './file-mention-dropdown';
import { FileIcon } from '@/components/sidebar/file-browser/file-icon';
import { useInteractiveCommandStore } from '@/stores/interactive-command-store';
import { useAttachmentStore } from '@/stores/attachment-store';
import { useContextMentionStore } from '@/stores/context-mention-store';
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuItem,
  DropdownMenuSeparator,
} from '@/components/ui/dropdown-menu';
import { AGENT_MODEL_CATALOG, type ModelProvider } from '@/lib/agent-model-catalog';
import { cn } from '@/lib/utils';
import { X } from 'lucide-react';

const MODEL_PROVIDER_ORDER: ModelProvider[] = ['anthropic', 'openai', 'google', 'xai'];
const MODEL_PROVIDER_LABELS: Record<ModelProvider, string> = {
  anthropic: 'Anthropic',
  openai: 'OpenAI',
  google: 'Google',
  xai: 'xAI',
};

export interface PromptInputRef {
  submit: () => void;
  focus: () => void;
  setValue: (text: string) => void;
}

interface PromptInputProps {
  onSubmit: (prompt: string, displayPrompt?: string, fileIds?: string[]) => void;
  onCancel?: () => void;
  disabled?: boolean;
  placeholder?: string;
  className?: string;
  taskId?: string;
  projectId?: string;
  hideSendButton?: boolean;
  disableSubmitShortcut?: boolean;
  hideStats?: boolean;
  onChange?: (prompt: string) => void;
  initialValue?: string;
  minRows?: number;
  maxRows?: number;
}

export const PromptInput = forwardRef<PromptInputRef, PromptInputProps>(({
  onSubmit,
  onCancel,
  disabled = false,
  placeholder = 'Describe what you want Claude to do...',
  className,
  taskId,
  projectId,
  hideSendButton = false,
  disableSubmitShortcut = false,
  hideStats = false,
  onChange,
  initialValue,
  minRows = 1,
  maxRows = 5,
}, ref) => {
  const [prompt, setPrompt] = useState(initialValue || '');
  const [showCommands, setShowCommands] = useState(false);
  const [commandFilter, setCommandFilter] = useState('');
  const [selectedCommand, setSelectedCommand] = useState<string | null>(null);
  // File mention state (for @ dropdown)
  const [showFileMention, setShowFileMention] = useState(false);
  const [fileMentionQuery, setFileMentionQuery] = useState('');
  const [mentionStartIndex, setMentionStartIndex] = useState(-1);

  // Context mention store (for both @file and @file#lines from Cmd+L)
  const { getMentions, addFileMention, removeMention, clearMentions, buildPromptWithMentions } = useContextMentionStore();
  const mentions = taskId ? getMentions(taskId) : [];
  const [taskStats, setTaskStats] = useState<{
    totalTokens: number;
    totalCostUSD: number;
    totalTurns: number;
    totalDurationMs: number;
    totalAdditions: number;
    totalDeletions: number;
    filesChanged: number;
    contextUsed: number;
    contextLimit: number;
    contextPercentage: number;
  } | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const { openCommand } = useInteractiveCommandStore();

  // Model selector state
  const [currentModel, setCurrentModel] = useState<string>('');
  const [modelSaving, setModelSaving] = useState(false);

  // Fetch current model on mount
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch('/api/config/model');
        if (!res.ok || cancelled) return;
        const data = await res.json();
        if (typeof data.model === 'string' && !cancelled) {
          setCurrentModel(data.model);
        }
      } catch {
        // ignore
      }
    })();
    return () => { cancelled = true; };
  }, []);

  const handleModelSelect = useCallback(async (modelId: string) => {
    if (modelId === currentModel) return;
    setModelSaving(true);
    try {
      const res = await fetch('/api/config/model', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ model: modelId }),
      });
      if (!res.ok) {
        const data = await res.json();
        throw new Error(data.error || 'Failed to switch model');
      }
      setCurrentModel(modelId);
      toast.success(`Switched to ${AGENT_MODEL_CATALOG.find(m => m.id === modelId)?.label || modelId}`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to switch model');
    } finally {
      setModelSaving(false);
    }
  }, [currentModel]);

  // Derive short display label for current model
  const currentModelLabel = AGENT_MODEL_CATALOG.find(m => m.id === currentModel)?.label || currentModel || 'Model';

  // Attachment store
  const {
    getPendingFiles,
    addFiles,
    removeFile,
    clearFiles,
    retryUpload,
    getUploadedFileIds,
    hasUploadingFiles,
  } = useAttachmentStore();

  const pendingFiles = taskId ? getPendingFiles(taskId) : [];

  // Wrapper to update prompt and notify parent
  const updatePrompt = (newPrompt: string) => {
    setPrompt(newPrompt);
    onChange?.(newPrompt);
  };

  // Detect @ mention for file search
  const checkForFileMention = useCallback((text: string, cursorPos: number) => {
    // Look backwards from cursor to find @
    let atIndex = -1;
    for (let i = cursorPos - 1; i >= 0; i--) {
      const char = text[i];
      if (char === '@') {
        atIndex = i;
        break;
      }
      // Stop if we hit a space or newline before finding @
      if (char === ' ' || char === '\n') {
        break;
      }
    }

    if (atIndex >= 0) {
      const query = text.slice(atIndex + 1, cursorPos);
      // Only show if query doesn't contain spaces (still typing the filename)
      if (!query.includes(' ')) {
        setShowFileMention(true);
        setFileMentionQuery(query);
        setMentionStartIndex(atIndex);
        return;
      }
    }

    setShowFileMention(false);
    setFileMentionQuery('');
    setMentionStartIndex(-1);
  }, []);

  // Handle file selection from dropdown
  const handleFileSelect = useCallback((filePath: string) => {
    if (mentionStartIndex >= 0 && taskId) {
      // Get just the filename for display
      const fileName = filePath.split('/').pop() || filePath;

      // Remove the @query from textarea (just show chip above)
      const before = prompt.slice(0, mentionStartIndex);
      const cursorPos = textareaRef.current?.selectionStart || prompt.length;
      const after = prompt.slice(cursorPos);
      const newPrompt = `${before}${after}`.trim();
      updatePrompt(newPrompt);

      // Add to context mention store
      addFileMention(taskId, fileName, filePath);

      // Focus back on textarea
      setTimeout(() => {
        textareaRef.current?.focus();
      }, 0);
    }
    setShowFileMention(false);
    setFileMentionQuery('');
    setMentionStartIndex(-1);
  }, [mentionStartIndex, prompt, updatePrompt, taskId, addFileMention]);

  const handleFileMentionClose = useCallback(() => {
    setShowFileMention(false);
    setFileMentionQuery('');
    setMentionStartIndex(-1);
  }, []);

  // Remove a mentioned file/lines
  const handleRemoveMention = useCallback((displayName: string) => {
    if (taskId) {
      removeMention(taskId, displayName);
    }
  }, [taskId, removeMention]);

  // Detect slash command input
  useEffect(() => {
    // Clear selected command if prompt no longer matches it
    if (selectedCommand && !prompt.startsWith(`/${selectedCommand}`)) {
      setSelectedCommand(null);
    }

    if (prompt.startsWith('/')) {
      // Show commands if not yet selected or if only "/" or still typing command name
      const afterSlash = prompt.slice(1);
      const hasSpace = afterSlash.includes(' ');

      if (!hasSpace || !selectedCommand) {
        setShowCommands(true);
        const filter = afterSlash.split(' ')[0];
        setCommandFilter(filter);
      } else {
        setShowCommands(false);
      }
    } else {
      setShowCommands(false);
      setCommandFilter('');
    }
  }, [prompt, selectedCommand]);

  // Fetch task stats when taskId changes
  useEffect(() => {
    if (!taskId) return;

    const fetchStats = async () => {
      try {
        const res = await fetch(`/api/tasks/${taskId}/stats`);
        if (res.ok) {
          const data = await res.json();
          setTaskStats(data);
        }
      } catch (error) {
        console.error('Failed to fetch task stats:', error);
      }
    };

    fetchStats();
    // Poll every 5 seconds while task is open
    const interval = setInterval(fetchStats, 5000);
    return () => clearInterval(interval);
  }, [taskId]);

  const handleFilesSelected = async (files: File[]) => {
    if (!taskId) return;
    try {
      await addFiles(taskId, files);
    } catch (error: any) {
      toast.error(error.message || 'Failed to upload files');
    }
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    // Allow submit if there's text OR context mentions
    if ((!prompt.trim() && mentions.length === 0) || disabled) return;

    // Check if files are still uploading
    if (taskId && hasUploadingFiles(taskId)) {
      toast.error('Please wait for files to finish uploading');
      return;
    }

    const originalPrompt = prompt.trim();
    let finalPrompt = originalPrompt;
    let displayPrompt: string | undefined;

    // Build prompt with context mentions (files and lines)
    if (taskId && mentions.length > 0) {
      const result = buildPromptWithMentions(taskId, originalPrompt);
      finalPrompt = result.finalPrompt;
      displayPrompt = result.displayPrompt;
    }

    // If it's a command, process it
    if (selectedCommand || prompt.startsWith('/')) {
      const match = prompt.match(/^\/([^\s]+)\s*([\s\S]*)/);
      if (match) {
        const [, fullCmdName, args] = match;
        displayPrompt = originalPrompt;
        try {
          const res = await fetch(`/api/commands/${encodeURIComponent(fullCmdName)}`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              arguments: args.trim(),
              projectId,
            }),
          });
          if (res.ok) {
            const data = await res.json();
            finalPrompt = data.prompt;
          }
        } catch (error) {
          console.error('Failed to process command:', error);
        }
      }
    }

    // Get uploaded file IDs
    const fileIds = taskId ? getUploadedFileIds(taskId) : [];

    onSubmit(finalPrompt, displayPrompt, fileIds.length > 0 ? fileIds : undefined);

    // Clear state
    updatePrompt('');
    setSelectedCommand(null);
    setShowCommands(false);
    if (taskId) {
      clearMentions(taskId);
      clearFiles(taskId);
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    // Let file mention dropdown handle these keys when visible
    if (showFileMention && (e.key === 'ArrowUp' || e.key === 'ArrowDown' || e.key === 'Tab' || e.key === 'Enter' || e.key === 'Escape')) {
      // Don't prevent default for Tab/Enter if no results - those are handled by dropdown
      return;
    }

    if (showCommands && (e.key === 'ArrowUp' || e.key === 'ArrowDown' || e.key === 'Enter' || e.key === 'Escape')) {
      return;
    }

    // Enter to send, Shift+Enter or Ctrl+Enter for newline
    if (!disableSubmitShortcut && e.key === 'Enter') {
      if (e.shiftKey || e.ctrlKey) {
        // Allow newline (default behavior)
        return;
      }
      // Send message
      e.preventDefault();
      handleSubmit(e as any);
    }

    if (e.key === 'Escape') {
      if (showFileMention) {
        e.preventDefault();
        handleFileMentionClose();
      } else if (showCommands) {
        e.preventDefault();
        setShowCommands(false);
        updatePrompt('');
      }
    }
  };

  // Handle input change - check for @ mentions
  // Handle paste event for images from clipboard
  const handlePaste = useCallback(
    (e: React.ClipboardEvent<HTMLTextAreaElement>) => {
      if (!taskId) return;

      const clipboardItems = e.clipboardData?.items;
      if (!clipboardItems) return;

      const imageFiles: File[] = [];
      for (let i = 0; i < clipboardItems.length; i++) {
        const item = clipboardItems[i];
        if (item.type.startsWith('image/')) {
          const file = item.getAsFile();
          if (file) {
            // Give pasted images a meaningful name
            const ext = item.type.split('/')[1] || 'png';
            const namedFile = new File(
              [file],
              `pasted-image-${Date.now()}.${ext}`,
              { type: file.type }
            );
            imageFiles.push(namedFile);
          }
        }
      }

      if (imageFiles.length > 0) {
        e.preventDefault(); // Prevent pasting image data as text
        handleFilesSelected(imageFiles);
      }
    },
    [taskId, handleFilesSelected]
  );

  const handleInputChange = (e: React.ChangeEvent<HTMLTextAreaElement>) => {
    const newValue = e.target.value;
    updatePrompt(newValue);

    // Check for file mention
    const cursorPos = e.target.selectionStart || 0;
    checkForFileMention(newValue, cursorPos);
  };

  const handleCommandSelect = (command: string, isInteractive?: boolean) => {
    if (isInteractive && taskId) {
      setShowCommands(false);
      updatePrompt('');

      switch (command) {
        case 'rewind':
          openCommand({ type: 'rewind', taskId });
          break;
        case 'model':
          openCommand({ type: 'model', currentModel: 'claude-sonnet-4.6' });
          break;
        case 'config':
          openCommand({ type: 'config' });
          break;
        case 'clear':
          openCommand({ type: 'clear', taskId });
          break;
        case 'compact':
          openCommand({ type: 'compact', taskId });
          break;
        default:
          const cmdText = `/${command} `;
          updatePrompt(cmdText);
          setSelectedCommand(command);
          textareaRef.current?.focus();
      }
      return;
    }

    const cmdText = `/${command} `;
    updatePrompt(cmdText);
    setSelectedCommand(command);
    setShowCommands(false);
    textareaRef.current?.focus();
  };

  const handleCommandClose = () => {
    setShowCommands(false);
    if (prompt === '/' || (prompt.startsWith('/') && !prompt.includes(' '))) {
      updatePrompt('');
    }
  };

  const openFilePicker = () => {
    fileInputRef.current?.click();
  };

  // Expose submit and focus functions to parent via ref
  useImperativeHandle(ref, () => ({
    submit: () => {
      if (!prompt.trim() || disabled) return;
      handleSubmit({ preventDefault: () => { } } as FormEvent);
    },
    focus: () => {
      textareaRef.current?.focus();
    },
    setValue: (text: string) => {
      setPrompt(text);
      onChange?.(text);
      // Focus and move cursor to end
      setTimeout(() => {
        if (textareaRef.current) {
          textareaRef.current.focus();
          textareaRef.current.selectionStart = text.length;
          textareaRef.current.selectionEnd = text.length;
        }
      }, 0);
    },
  }));

  return (
    <FileDropZone
      onFilesSelected={handleFilesSelected}
      disabled={disabled}
      className={cn('relative flex flex-col overflow-visible', className)}
    >
      <form onSubmit={handleSubmit} className="flex flex-col gap-2 w-full min-w-0 overflow-visible">
        {/* Context Mentions Bar (files and line selections) */}
        {mentions.length > 0 && (
          <div className="flex flex-wrap gap-1.5 px-1">
            {mentions.map((mention) => (
              <div
                key={mention.displayName}
                className="inline-flex items-center gap-1 px-1.5 py-0.5 bg-muted/80 rounded text-xs group"
                title={mention.type === 'lines' ? `${mention.filePath}#L${mention.startLine}-${mention.endLine}` : mention.filePath}
              >
                <FileIcon name={mention.fileName} type="file" className="size-3" />
                <span className="text-foreground">{mention.displayName}</span>
                <button
                  type="button"
                  onClick={() => handleRemoveMention(mention.displayName)}
                  className="text-muted-foreground hover:text-foreground opacity-60 group-hover:opacity-100 transition-opacity"
                >
                  <X className="size-3" />
                </button>
              </div>
            ))}
          </div>
        )}

        {/* Attachment Bar */}
        {taskId && pendingFiles.length > 0 && (
          <AttachmentBar
            files={pendingFiles}
            onRemove={(tempId) => removeFile(taskId, tempId)}
            onRetry={(tempId) => retryUpload(taskId, tempId)}
            onAddFiles={openFilePicker}
          />
        )}

        {/* Input area */}
        <div className="relative w-full min-w-0 max-w-full overflow-visible">
          {/* Command Selector */}
          <CommandSelector
            isOpen={showCommands}
            onSelect={handleCommandSelect}
            onClose={handleCommandClose}
            filter={commandFilter}
            projectId={projectId}
          />

          {/* File Mention Dropdown */}
          <FileMentionDropdown
            query={fileMentionQuery}
            onSelect={handleFileSelect}
            onClose={handleFileMentionClose}
            visible={showFileMention}
          />

          {/* Textarea and buttons as a single block */}
          <div className="rounded-md border border-input overflow-hidden bg-background w-full max-w-full">
            <div className="relative w-full max-w-full">
              <Textarea
                ref={textareaRef}
                value={prompt}
                onChange={handleInputChange}
                onKeyDown={handleKeyDown}
                onPaste={handlePaste}
                onFocus={() => {
                  // Set cursor position on focus (removed scrollIntoView to prevent layout shift)
                  setTimeout(() => {
                    textareaRef.current?.setSelectionRange(textareaRef.current.value.length, textareaRef.current.value.length);
                  }, 100);
                }}
                placeholder={placeholder}
                disabled={disabled}
                rows={minRows}
                className="resize-none w-full min-w-0 break-words overflow-y-auto overflow-x-hidden border-0 rounded-none focus-visible:ring-0 focus-visible:ring-offset-0 text-sm"
                style={{
                  fontSize: '14px',
                  // Only use fieldSizing when minRows is 1 (auto-sizing from 1 row)
                  // Otherwise respect the minRows setting
                  ...(minRows === 1 ? { fieldSizing: 'content' } : {}),
                  minHeight: `${minRows * 24 + 16}px`,
                  maxHeight: `${maxRows * 24 + 16}px`,
                } as React.CSSProperties}
              />
            </div>

            {/* Buttons row - below textarea */}
            <div className="flex items-center justify-between px-2 py-1.5 bg-transparent dark:bg-input/30">
              {/* Left side buttons */}
              <div className="flex items-center gap-1">
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  onClick={openFilePicker}
                  disabled={disabled}
                  title="Attach files"
                  className="size-8"
                >
                  <Paperclip className="size-4" />
                </Button>

                {/* Model selector dropdown */}
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      disabled={modelSaving}
                      className="h-7 px-2 gap-1 text-xs text-muted-foreground hover:text-foreground font-normal"
                      title="Select model"
                    >
                      {modelSaving ? (
                        <Loader2 className="size-3 animate-spin" />
                      ) : null}
                      <span className="max-w-[120px] truncate">{currentModelLabel}</span>
                      <ChevronDown className="size-3 opacity-50" />
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="start" className="w-72 max-h-80 overflow-y-auto">
                    {MODEL_PROVIDER_ORDER.map((provider, providerIdx) => {
                      const models = AGENT_MODEL_CATALOG.filter(m => m.provider === provider);
                      if (models.length === 0) return null;
                      return (
                        <div key={provider}>
                          {providerIdx > 0 && <DropdownMenuSeparator />}
                          <DropdownMenuLabel className="text-[10px] uppercase tracking-wide text-muted-foreground">
                            {MODEL_PROVIDER_LABELS[provider]}
                          </DropdownMenuLabel>
                          {models.map((model) => (
                            <DropdownMenuItem
                              key={model.id}
                              onClick={() => void handleModelSelect(model.id)}
                              className="flex items-center justify-between gap-2"
                            >
                              <div className="flex flex-col min-w-0">
                                <span className="text-sm truncate">{model.label}</span>
                                <span className="text-[10px] text-muted-foreground font-mono truncate">
                                  {model.context !== '—' ? model.context : ''}
                                  {model.context !== '—' && model.credits !== '—' ? ' · ' : ''}
                                  {model.credits !== '—' ? `credits ${model.credits}` : ''}
                                </span>
                              </div>
                              {currentModel === model.id && (
                                <Check className="size-4 text-primary shrink-0" />
                              )}
                            </DropdownMenuItem>
                          ))}
                        </div>
                      );
                    })}
                  </DropdownMenuContent>
                </DropdownMenu>

                {prompt.startsWith('/') && (() => {
                  const cmdPart = prompt.split(' ')[0];
                  return (
                    <span className="inline-flex items-center px-2 py-0.5 bg-primary/15 text-primary text-xs font-medium rounded">
                      {cmdPart}
                    </span>
                  );
                })()}
              </div>

              {/* Send/Stop button - right */}
              {!hideSendButton && (
                disabled && onCancel ? (
                  <Button
                    type="button"
                    size="sm"
                    variant="destructive"
                    onClick={onCancel}
                  >
                    <Square className="size-4" />
                    Stop
                  </Button>
                ) : (
                  <Button
                    type="submit"
                    disabled={disabled || (!prompt.trim() && mentions.length === 0)}
                    size="sm"
                  >
                    {disabled ? (
                      <>
                        <Loader2 className="size-4 animate-spin" />
                        Running...
                      </>
                    ) : (
                      <>
                        <Send className="size-4" />
                        Send
                      </>
                    )}
                  </Button>
                )
              )}
            </div>
          </div>
        </div>

        {/* Stats and hints bar - below input */}
        {taskId && !hideStats && (
          <div className="flex items-center justify-between gap-2 sm:gap-3 text-[10px] text-muted-foreground px-1">
              {/* Keyboard hints - left side */}
              <div className="hidden sm:flex items-center gap-3">
                <span className="flex items-center gap-1">
                  <kbd className="px-1 py-0.5 bg-muted rounded text-[9px] font-mono">/</kbd>
                  <span>commands</span>
                </span>
                <span className="flex items-center gap-1">
                  <kbd className="px-1 py-0.5 bg-muted rounded text-[9px] font-mono">@</kbd>
                  <span>files</span>
                </span>
              </div>

              {/* Stats - right side: git changes, then context % */}
              <div className="flex items-center gap-2 sm:gap-3 ml-auto">
                {/* Git changes */}
                <div className="flex items-center gap-0.5 sm:gap-1">
                  <span className="text-green-600 text-[9px] sm:text-[10px]">+{taskStats?.totalAdditions || 0}</span>
                  <span className="text-red-600 text-[9px] sm:text-[10px]">-{taskStats?.totalDeletions || 0}</span>
                </div>

                {/* Context Usage */}
                <div className="flex items-center gap-1">
                  <TrendingUp className="size-3 hidden sm:inline" />
                  <div className="flex items-center gap-0.5 sm:gap-1">
                    <div className="hidden sm:flex gap-0.5">
                      {Array.from({ length: 10 }).map((_, i) => {
                        const percentage = taskStats?.contextPercentage || 0;
                        const filled = (percentage / 10) > i;
                        let color = 'bg-muted';
                        if (filled) {
                          if (percentage > 90) {
                            color = 'bg-red-500';
                          } else if (percentage >= 60) {
                            color = 'bg-yellow-500';
                          } else {
                            color = 'bg-green-500';
                          }
                        }
                        return (
                          <div
                            key={i}
                            className={`w-1.5 h-2 rounded-[1px] ${color}`}
                          />
                        );
                      })}
                    </div>
                    <span className={`font-medium text-[9px] sm:text-[10px] ${
                      (taskStats?.contextPercentage || 0) > 90
                        ? 'text-red-500'
                        : (taskStats?.contextPercentage || 0) >= 60
                          ? 'text-yellow-500'
                          : ''
                    }`}>
                      {taskStats?.contextPercentage || 0}%
                    </span>
                  </div>
                </div>
              </div>
          </div>
        )}
      </form>

      {/* Hidden file input for Paperclip button */}
      <input
        ref={fileInputRef}
        type="file"
        accept="image/*,.pdf,.txt,.md,.ts,.tsx,.js,.jsx,.json,.css,.html"
        multiple
        className="hidden"
        onChange={(e) => {
          const files = Array.from(e.target.files || []);
          if (files.length > 0) {
            handleFilesSelected(files);
          }
          e.target.value = '';
        }}
        disabled={disabled}
      />
    </FileDropZone>
  );
});

PromptInput.displayName = 'PromptInput';


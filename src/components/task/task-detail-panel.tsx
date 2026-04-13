'use client';

import { useState, useCallback, useEffect, useRef } from 'react';
import { X, ChevronDown, ChevronRight, Minimize2, Maximize2, Check, ExternalLink, ClipboardPaste, Loader2 } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Separator } from '@/components/ui/separator';
import { ResizeHandle } from '@/components/ui/resize-handle';
import { PromptInput, PromptInputRef } from './prompt-input';
import { MarkdownContent } from '@/components/claude/message-block';
import { AttachmentPreviewModal } from '@/components/jira/attachment-preview-modal';
import { ConversationView } from './conversation-view';
import { InteractiveCommandOverlay, QuestionPrompt } from './interactive-command';
import { ShellToggleBar, ShellExpandedPanel } from './task-shell-indicator';
import { useResizable } from '@/hooks/use-resizable';
import { useShellStore } from '@/stores/shell-store';
import { useTaskStore } from '@/stores/task-store';
import { useProjectStore } from '@/stores/project-store';
import { usePanelLayoutStore, PANEL_CONFIGS } from '@/stores/panel-layout-store';
import { useAttemptStream } from '@/hooks/use-attempt-stream';
import { useInteractiveCommandStore } from '@/stores/interactive-command-store';
import { useAttachmentStore } from '@/stores/attachment-store';
import { cn } from '@/lib/utils';
import { DetachableWindow } from '@/components/ui/detachable-window';
import type { TaskStatus, PendingFile } from '@/types';

const { minWidth: MIN_WIDTH, maxWidth: MAX_WIDTH } = PANEL_CONFIGS.taskDetail;
const MOBILE_BREAKPOINT = 768;

interface TaskDetailPanelProps {
  className?: string;
}

const STATUS_CONFIG: Record<TaskStatus, { label: string; variant: 'default' | 'secondary' | 'outline' | 'destructive' }> = {
  todo: { label: 'To Do', variant: 'outline' },
  in_progress: { label: 'In Progress', variant: 'secondary' },
  in_review: { label: 'In Review', variant: 'default' },
  done: { label: 'Done', variant: 'default' },
  cancelled: { label: 'Cancelled', variant: 'destructive' },
};

const STATUSES: TaskStatus[] = ['todo', 'in_progress', 'in_review', 'done', 'cancelled'];

export function TaskDetailPanel({ className }: TaskDetailPanelProps) {
  const { selectedTask, setSelectedTask, updateTaskStatus, setTaskChatInit, pendingAutoStartTask, pendingAutoStartPrompt, pendingAutoStartFileIds, setPendingAutoStartTask, moveTaskToInProgress } = useTaskStore();
  const { activeProjectId, selectedProjectIds } = useProjectStore();
  const { widths, setWidth: setPanelWidth } = usePanelLayoutStore();
  const { getPendingFiles, clearFiles, addFiles } = useAttachmentStore();
  const [conversationKey, setConversationKey] = useState(0);
  const [currentAttemptFiles, setCurrentAttemptFiles] = useState<PendingFile[]>([]);
  const [isMobile, setIsMobile] = useState(false);
  const [hasSentFirstMessage, setHasSentFirstMessage] = useState(false);
  const [showStatusDropdown, setShowStatusDropdown] = useState(false);
  const [shellPanelExpanded, setShellPanelExpanded] = useState(false);
  const [descriptionExpanded, setDescriptionExpanded] = useState(false);
  const [isApplyingContext, setIsApplyingContext] = useState(false);
  const [previewAttachment, setPreviewAttachment] = useState<{ url: string; filename: string } | null>(null);
  const [isDetached, setIsDetached] = useState(() => {
    if (typeof window === 'undefined') return false;
    try {
      return localStorage.getItem('chat-window-detached') === 'true';
    } catch {
      return false;
    }
  });

  // Persist detached state
  useEffect(() => {
    try {
      localStorage.setItem('chat-window-detached', String(isDetached));
    } catch {
      // Ignore storage errors
    }
  }, [isDetached]);

  const panelRef = useRef<HTMLDivElement>(null);
  const promptInputRef = useRef<PromptInputRef>(null);
  const { shells } = useShellStore();
  const hasAutoStartedRef = useRef(false);
  const lastCompletedTaskRef = useRef<string | null>(null);

  const { width, isResizing, handleMouseDown: handleResizeMouseDown } = useResizable({
    initialWidth: widths.taskDetail,
    minWidth: MIN_WIDTH,
    maxWidth: MAX_WIDTH,
    direction: 'left',
    onWidthChange: (w) => setPanelWidth('taskDetail', w),
  });

  // Detect mobile
  useEffect(() => {
    const checkMobile = () => setIsMobile(window.innerWidth < MOBILE_BREAKPOINT);
    checkMobile();
    window.addEventListener('resize', checkMobile);
    return () => window.removeEventListener('resize', checkMobile);
  }, []);

  // Close status dropdown when clicking outside
  useEffect(() => {
    if (!showStatusDropdown) return;
    const handleClickOutside = (e: MouseEvent) => {
      if (panelRef.current && !panelRef.current.contains(e.target as Node)) {
        setShowStatusDropdown(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, [showStatusDropdown]);

  // Handle task completion - move to review and show notification
  const handleTaskComplete = useCallback(
    async (taskId: string) => {
      // Prevent duplicate completion for the same task
      if (lastCompletedTaskRef.current === taskId) {
        return;
      }
      lastCompletedTaskRef.current = taskId;

      await updateTaskStatus(taskId, 'in_review');
      toast.success('Task completed!', {
        description: 'Moved to In Review',
      });
    },
    [updateTaskStatus]
  );

  const {
    messages,
    startAttempt,
    cancelAttempt,
    isRunning,
    isConnected,
    currentAttemptId,
    currentPrompt,
    activeQuestion,
    answerQuestion,
    cancelQuestion,
  } = useAttemptStream({
    taskId: selectedTask?.id,
    onComplete: handleTaskComplete,
  });

  // Auto-start task when pendingAutoStartTask matches the selected task
  useEffect(() => {
    if (
      pendingAutoStartTask &&
      selectedTask?.id === pendingAutoStartTask &&
      !hasAutoStartedRef.current &&
      !isRunning &&
      isConnected &&
      (pendingAutoStartPrompt || selectedTask.description)
    ) {
      hasAutoStartedRef.current = true;
      // Move task to In Progress when auto-starting
      if (selectedTask.status !== 'in_progress') {
        moveTaskToInProgress(selectedTask.id);
      }
      // Set chatInit to true on auto-start
      if (!selectedTask.chatInit) {
        setTaskChatInit(selectedTask.id, true);
        setHasSentFirstMessage(true);
      }
      // Capture fileIds and pending files before clearing
      const fileIds = pendingAutoStartFileIds || undefined;
      const pendingFiles = getPendingFiles(selectedTask.id);
      setCurrentAttemptFiles(pendingFiles);

      // Small delay to ensure component and socket are ready
      setTimeout(() => {
        // Double-check isRunning and hasAutoStartedRef to prevent duplicate starts
        if (!isRunning && hasAutoStartedRef.current && selectedTask?.id === pendingAutoStartTask) {
          // For commands: use processed prompt to send, original command for display
          // For regular messages: use the same for both
          const promptToSend = pendingAutoStartPrompt || selectedTask.description!;
          const promptToDisplay = pendingAutoStartPrompt ? selectedTask.description! : undefined;
          startAttempt(selectedTask.id, promptToSend, promptToDisplay, fileIds);

          // Clear files from attachment store after starting (they're now part of the attempt)
          clearFiles(selectedTask.id);
        }
        setPendingAutoStartTask(null);
      }, 50);
    }
    // Reset the flag when task changes
    if (selectedTask?.id !== pendingAutoStartTask) {
      hasAutoStartedRef.current = false;
    }
  }, [pendingAutoStartTask, pendingAutoStartPrompt, pendingAutoStartFileIds, selectedTask, isRunning, isConnected, setPendingAutoStartTask, startAttempt, setTaskChatInit, moveTaskToInProgress, getPendingFiles, clearFiles]);

  // Reset state when selectedTask changes
  useEffect(() => {
    setConversationKey(prev => prev + 1);
    setShowStatusDropdown(false);
    setHasSentFirstMessage(false);
    setCurrentAttemptFiles([]);
    setShellPanelExpanded(false);
    setDescriptionExpanded(false);
    lastCompletedTaskRef.current = null;
    hasAutoStartedRef.current = false;

    // Auto-focus on chat input when task is selected
    // Small delay to ensure component is mounted
    setTimeout(() => {
      promptInputRef.current?.focus();
    }, 100);
  }, [selectedTask?.id]);

  // Get current project ID and check for shells
  const currentProjectId = activeProjectId || selectedProjectIds[0];
  const hasShells = currentProjectId
    ? Array.from(shells.values()).some((s) => s.projectId === currentProjectId)
    : false;

  // Arrow down to open shell panel (when typing in input at end)
  useEffect(() => {
    if (shellPanelExpanded || !hasShells) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement;
      const isTyping = target.tagName === 'TEXTAREA' || target.tagName === 'INPUT';

      if (e.key === 'ArrowDown' && isTyping && !e.shiftKey && !e.ctrlKey && !e.metaKey) {
        const input = target as HTMLTextAreaElement | HTMLInputElement;
        const isAtEnd = input.selectionStart === input.value.length;

        if (isAtEnd) {
          e.preventDefault();
          setShellPanelExpanded(true);
        }
      }
    };

    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [shellPanelExpanded, hasShells]);

  if (!selectedTask) {
    return null;
  }

  const statusConfig = STATUS_CONFIG[selectedTask.status];

  const handleClose = () => {
    setIsDetached(false);
    setSelectedTask(null);
  };

  const handlePromptSubmit = (prompt: string, displayPrompt?: string, fileIds?: string[]) => {
    // Set chatInit to true on first message send
    if (!selectedTask.chatInit && !hasSentFirstMessage) {
      setTaskChatInit(selectedTask.id, true);
      setHasSentFirstMessage(true);
    }

    // Reset completion tracking when starting a new attempt
    lastCompletedTaskRef.current = null;

    // Capture pending files before they get cleared
    const pendingFiles = getPendingFiles(selectedTask.id);
    setCurrentAttemptFiles(pendingFiles);
    startAttempt(selectedTask.id, prompt, displayPrompt, fileIds);
  };

  // Handle "Use as context" - paste description text into prompt + attach all files (images + documents)
  const handleUseAsContext = async () => {
    if (!selectedTask?.description || !promptInputRef.current) return;

    setIsApplyingContext(true);
    try {
      const description = selectedTask.description;

      // 1. Extract image URLs from markdown syntax ![alt](url)
      const imageRegex = /!\[([^\]]*)\]\(([^)]+)\)/g;
      const images: { alt: string; url: string }[] = [];
      let match;
      while ((match = imageRegex.exec(description)) !== null) {
        images.push({ alt: match[1], url: match[2] });
      }

      // 2. Extract attachment links from markdown syntax [text](url) where url points to /api/jira/attachment/
      const attachLinkRegex = /\[([^\]]*)\]\((\/api\/jira\/attachment\/[^)]+)\)/g;
      const attachLinks: { text: string; url: string }[] = [];
      let attachMatch: RegExpExecArray | null;
      while ((attachMatch = attachLinkRegex.exec(description)) !== null) {
        // Skip image links (already captured above)
        const matchUrl = attachMatch[2];
        const isImage = images.some(img => img.url === matchUrl);
        if (!isImage) {
          attachLinks.push({ text: attachMatch[1], url: matchUrl });
        }
      }

      // 3. Download and attach all files (images + documents)
      const filesToAttach: File[] = [];

      // Download images
      for (const img of images) {
        try {
          const res = await fetch(img.url);
          if (!res.ok) continue;
          const blob = await res.blob();
          const filename = img.alt || `image-${Date.now()}.png`;
          filesToAttach.push(new File([blob], filename, { type: blob.type || 'image/png' }));
        } catch (e) {
          console.warn('Failed to download image:', img.url, e);
        }
      }

      // Download non-image attachments (e.g. .md, .pdf, .txt files)
      for (const link of attachLinks) {
        try {
          const res = await fetch(link.url);
          if (!res.ok) continue;
          const blob = await res.blob();
          // Extract filename from link text or URL query param
          const urlParams = new URLSearchParams(link.url.split('?')[1] || '');
          const filename = urlParams.get('filename') || link.text || `attachment-${Date.now()}`;
          filesToAttach.push(new File([blob], filename, { type: blob.type || 'application/octet-stream' }));
        } catch (e) {
          console.warn('Failed to download attachment:', link.url, e);
        }
      }

      if (filesToAttach.length > 0) {
        await addFiles(selectedTask.id, filesToAttach);
      }

      // 4. Strip image markdown and attachment links from text, paste into prompt
      const textOnly = description
        // Remove image markdown: ![alt](url)
        .replace(/!\[[^\]]*\]\([^)]+\)\n*/g, '')
        // Remove attachment link lines that point to our proxy
        .replace(/\[([^\]]*)\]\(\/api\/jira\/attachment\/[^)]+\)\s*(\([^)]*\))?\n*/g, '')
        // Remove "Attachments:" header and separator if nothing left after
        .replace(/\n*---\n*\*\*Attachments:\*\*\n*/g, '')
        .trim();
      promptInputRef.current.setValue(textOnly);

      const fileCount = filesToAttach.length;
      toast.success(
        fileCount > 0
          ? `Description added to prompt with ${fileCount} file${fileCount > 1 ? 's' : ''}`
          : 'Description added to prompt'
      );
    } catch (error) {
      console.error('Failed to apply context:', error);
      toast.error('Failed to apply description as context');
    } finally {
      setIsApplyingContext(false);
    }
  };

  // Render just the conversation view
  const renderConversation = () => (
    <div className="flex-1 overflow-hidden min-w-0 relative z-0">
      <ConversationView
        key={conversationKey}
        taskId={selectedTask.id}
        currentMessages={messages}
        currentAttemptId={currentAttemptId}
        currentPrompt={currentPrompt || undefined}
        currentFiles={isRunning ? currentAttemptFiles : undefined}
        isRunning={isRunning}
      />
    </div>
  );

  // Render the input area footer
  const renderFooter = () => (
    <>
      <Separator />
      {/* Prompt Input with Interactive Command Overlay or Question Prompt */}
      <div className="relative">
        {activeQuestion ? (
          <div className="border-t bg-muted/30">
            <QuestionPrompt
              questions={activeQuestion.questions}
              onAnswer={(answers) => {
                // Move task to In Progress when answering a question
                if (selectedTask?.status !== 'in_progress') {
                  moveTaskToInProgress(selectedTask.id);
                }
                // Pass questions and answers in SDK format
                // answers is Record<string, string> keyed by question text
                answerQuestion(activeQuestion.questions, answers as Record<string, string>);
              }}
              onCancel={cancelQuestion}
            />
          </div>
        ) : shellPanelExpanded && currentProjectId ? (
          /* Shell Panel - replaces input when expanded */
          <ShellExpandedPanel
            projectId={currentProjectId}
            onClose={() => setShellPanelExpanded(false)}
          />
        ) : (
          <div className="p-3 sm:p-4">
            <PromptInput
              key={`${selectedTask.id}-${hasSentFirstMessage ? 'sent' : 'initial'}`}
              ref={promptInputRef}
              onSubmit={handlePromptSubmit}
              onCancel={cancelAttempt}
              disabled={isRunning}
              taskId={selectedTask.id}
              projectId={selectedTask.projectId}
              initialValue={!hasSentFirstMessage && !selectedTask.chatInit && !pendingAutoStartTask && selectedTask.description ? selectedTask.description : undefined}
            />
            <InteractiveCommandOverlay />
          </div>
        )}
      </div>

      {/* Shell Toggle Bar - always visible when shells exist */}
      {currentProjectId && (
        <ShellToggleBar
          projectId={currentProjectId}
          isExpanded={shellPanelExpanded}
          onToggle={() => setShellPanelExpanded(!shellPanelExpanded)}
        />
      )}
    </>
  );

  // Render the main content (conversation + input) - used for inline panel
  const renderContent = () => (
    <>
      {renderConversation()}
      {renderFooter()}
    </>
  );

  // When detached, render only the floating window
  if (isDetached) {
    return (
      <DetachableWindow
        isOpen={isDetached}
        onClose={() => {
          setIsDetached(false);
          setSelectedTask(null);
        }}
        initialSize={{ width: 500, height: 600 }}
        footer={renderFooter()}
        storageKey="chat"
        titleCenter={selectedTask.title}
        title={
          <div className="flex items-center gap-2">
            <div className="relative">
              <button
                onClick={() => setShowStatusDropdown(!showStatusDropdown)}
                className="flex items-center gap-1 hover:opacity-80 transition-opacity"
              >
                <Badge variant={statusConfig.variant} className="cursor-pointer">
                  {statusConfig.label}
                </Badge>
                <ChevronDown className="size-3 text-muted-foreground" />
              </button>
              {showStatusDropdown && (
                <div className="absolute top-full left-0 mt-1.5 z-[9999] bg-popover border rounded-lg shadow-lg min-w-[140px] py-1 overflow-hidden">
                  {STATUSES.map((status) => (
                    <button
                      key={status}
                      onClick={async () => {
                        setShowStatusDropdown(false);
                        if (status !== selectedTask.status) {
                          await updateTaskStatus(selectedTask.id, status);
                        }
                      }}
                      className={cn(
                        'w-full text-left px-3 py-2 text-sm hover:bg-accent transition-colors flex items-center justify-between gap-2',
                        status === selectedTask.status && 'bg-accent/50'
                      )}
                    >
                      <span className="flex items-center gap-2">
                        <Badge variant={STATUS_CONFIG[status].variant} className="text-xs">
                          {STATUS_CONFIG[status].label}
                        </Badge>
                      </span>
                      {status === selectedTask.status && (
                        <Check className="size-4 text-primary" />
                      )}
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>
        }
        headerEnd={
          <Button
            variant="ghost"
            size="icon-sm"
            onClick={() => setIsDetached(false)}
            title="Maximize to panel"
          >
            <Maximize2 className="size-4" />
          </Button>
        }
      >
        {renderConversation()}
      </DetachableWindow>
    );
  }

  // Normal inline panel
  return (
    <div
      ref={panelRef}
      className={cn(
        'h-full bg-background border-l flex flex-col shrink-0 relative overflow-x-hidden',
        isMobile && 'fixed inset-0 z-50 border-l-0 overflow-x-hidden',
        isResizing && 'select-none',
        className
      )}
      style={{
        width: isMobile ? '100vw' : `${width}px`,
        maxWidth: isMobile ? '100vw' : undefined,
      }}
    >
      {/* Resize handle - left edge, hidden on mobile */}
      {!isMobile && (
        <ResizeHandle
          position="left"
          onMouseDown={handleResizeMouseDown}
          isResizing={isResizing}
        />
      )}
      {/* Header */}
      <div className="px-3 sm:px-4 py-2 border-b w-full max-w-full overflow-visible relative z-10">
        <div className="flex items-center justify-between gap-2 mb-1 w-full">
          <div className="flex items-center gap-2">
            <div className="relative">
              <button
                onClick={() => setShowStatusDropdown(!showStatusDropdown)}
                className="flex items-center gap-1 hover:opacity-80 transition-opacity"
              >
                <Badge variant={statusConfig.variant} className="cursor-pointer">
                  {statusConfig.label}
                </Badge>
                <ChevronDown className="size-3 text-muted-foreground" />
              </button>
              {showStatusDropdown && (
                <div className="absolute top-full left-0 mt-1.5 z-[9999] bg-popover border rounded-lg shadow-lg min-w-[140px] py-1 overflow-hidden">
                  {STATUSES.map((status) => (
                    <button
                      key={status}
                      onClick={async () => {
                        setShowStatusDropdown(false);
                        if (status !== selectedTask.status) {
                          await updateTaskStatus(selectedTask.id, status);
                        }
                      }}
                      className={cn(
                        'w-full text-left px-3 py-2 text-sm hover:bg-accent transition-colors flex items-center justify-between gap-2',
                        status === selectedTask.status && 'bg-accent/50'
                      )}
                    >
                      <span className="flex items-center gap-2">
                        <Badge variant={STATUS_CONFIG[status].variant} className="text-xs">
                          {STATUS_CONFIG[status].label}
                        </Badge>
                      </span>
                      {status === selectedTask.status && (
                        <Check className="size-4 text-primary" />
                      )}
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>
          <div className="flex items-center gap-1 shrink-0">
            {!isMobile && (
              <Button
                variant="ghost"
                size="icon-sm"
                onClick={() => setIsDetached(!isDetached)}
                title={isDetached ? "Attach window" : "Detach window"}
              >
                <Minimize2 className="size-4" />
              </Button>
            )}
            <Button variant="ghost" size="icon-sm" onClick={handleClose}>
              <X className="size-4" />
            </Button>
          </div>
        </div>
        <h2 className="text-base sm:text-lg font-semibold line-clamp-2">{selectedTask.title}</h2>
        {/* Task context: Jira badge + collapsible description */}
        {(selectedTask.jiraKey || selectedTask.description) && (
          <div className="mt-1 space-y-1">
            <div className="flex items-center gap-2 flex-wrap">
              {/* Jira link badge */}
              {selectedTask.jiraKey && (
                <a
                  href={selectedTask.jiraUrl || '#'}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 text-xs text-blue-600 dark:text-blue-400 hover:underline font-mono"
                >
                  {selectedTask.jiraKey}
                  <ExternalLink className="size-3" />
                </a>
              )}
              {/* Jira status */}
              {selectedTask.jiraStatus && (
                <span className="text-xs text-muted-foreground">
                  {selectedTask.jiraStatus}
                </span>
              )}
              {/* Description toggle */}
              {selectedTask.description && (
                <button
                  onClick={() => setDescriptionExpanded(!descriptionExpanded)}
                  className="text-xs text-blue-600 dark:text-blue-400 hover:underline flex items-center gap-0.5 cursor-pointer"
                >
                  {descriptionExpanded ? <ChevronDown className="size-3" /> : <ChevronRight className="size-3" />}
                  Description
                </button>
              )}
            </div>
            {/* Expanded description */}
            {descriptionExpanded && selectedTask.description && (
              <div className="text-sm bg-muted/50 border rounded-md p-3 max-h-[400px] overflow-y-auto">
                <MarkdownContent
                  content={selectedTask.description}
                  onAttachmentClick={(url, filename) => setPreviewAttachment({ url, filename })}
                />
                {/* Use as context button */}
                <div className="mt-3 pt-2 border-t flex justify-end">
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={handleUseAsContext}
                    disabled={isApplyingContext}
                    className="text-xs h-7"
                  >
                    {isApplyingContext ? (
                      <>
                        <Loader2 className="size-3 mr-1 animate-spin" />
                        Applying...
                      </>
                    ) : (
                      <>
                        <ClipboardPaste className="size-3 mr-1" />
                        Use as context
                      </>
                    )}
                  </Button>
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      {renderContent()}

      {/* Attachment preview modal */}
      {previewAttachment && (
        <AttachmentPreviewModal
          url={previewAttachment.url}
          filename={previewAttachment.filename}
          isOpen={true}
          onClose={() => setPreviewAttachment(null)}
        />
      )}
    </div>
  );
}

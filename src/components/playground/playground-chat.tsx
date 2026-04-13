'use client';

import { useEffect, useRef, useState, useCallback, useMemo } from 'react';
import { Terminal, ArrowLeft, Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { ScrollArea } from '@/components/ui/scroll-area';
import { MessageBlock } from '@/components/claude/message-block';
import { ToolUseBlock } from '@/components/claude/tool-use-block';
import { RunningDots, useRandomStatusVerb } from '@/components/ui/running-dots';
import { PromptInput, type PromptInputRef } from '@/components/task/prompt-input';
import { QuestionPrompt } from '@/components/task/interactive-command/question-prompt';
import { usePlaygroundStream } from '@/hooks/use-playground-stream';
import { usePlaygroundStore, type PlaygroundSession } from '@/stores/playground-store';
import { useAttachmentStore } from '@/stores/attachment-store';
import { cn } from '@/lib/utils';
import type { ClaudeOutput, ClaudeContentBlock } from '@/types';

// --- Rendering helpers (shared logic with ConversationView) ---

function buildToolResultsMap(messages: ClaudeOutput[]): Map<string, { result: string; isError: boolean }> {
  const map = new Map<string, { result: string; isError: boolean }>();
  for (const msg of messages) {
    if (msg.type === 'tool_result') {
      const toolUseId = (msg.tool_data?.tool_use_id as string) || (msg.tool_data?.id as string);
      if (toolUseId) {
        let resultStr = '';
        if (typeof msg.result === 'string') {
          resultStr = msg.result;
        } else if (msg.result && typeof msg.result === 'object') {
          const resultObj = msg.result as { text?: string };
          resultStr = resultObj.text || JSON.stringify(msg.result);
        }
        map.set(toolUseId, { result: resultStr, isError: msg.is_error || false });
      }
    }
  }
  return map;
}

function findLastToolUseId(messages: ClaudeOutput[]): string | null {
  let lastToolUseId: string | null = null;
  for (const msg of messages) {
    if (msg.type === 'assistant' && msg.message?.content) {
      for (const block of msg.message.content) {
        if (block.type === 'tool_use' && block.id) lastToolUseId = block.id;
      }
    }
    if (msg.type === 'tool_use' && msg.id) lastToolUseId = msg.id;
  }
  return lastToolUseId;
}

function hasVisibleContent(messages: ClaudeOutput[]): boolean {
  return messages.some(msg => {
    if (msg.type === 'assistant' && msg.message?.content?.length) {
      return msg.message.content.some(block =>
        (block.type === 'text' && block.text) ||
        (block.type === 'thinking' && block.thinking) ||
        block.type === 'tool_use'
      );
    }
    if (msg.type === 'tool_use') return true;
    return false;
  });
}

// --- Component ---

interface PlaygroundChatProps {
  projectId: string;
  projectName: string;
  session?: PlaygroundSession | null;
  onBack?: () => void;
}

interface HistoryTurn {
  type: 'user' | 'assistant';
  prompt?: string;
  messages: ClaudeOutput[];
  attemptId: string;
  timestamp: number;
}

export function PlaygroundChat({ projectId, projectName, session, onBack }: PlaygroundChatProps) {
  const promptRef = useRef<PromptInputRef>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const [historyTurns, setHistoryTurns] = useState<HistoryTurn[]>([]);
  const [isLoadingHistory, setIsLoadingHistory] = useState(false);
  const statusVerb = useRandomStatusVerb();
  const { setActiveSession, fetchSessions } = usePlaygroundStore();
  const { clearFiles } = useAttachmentStore();

  // Synthetic key for attachment store (no real taskId in playground)
  const attachmentKey = useMemo(() => `playground-${projectId}`, [projectId]);

  const {
    messages: streamMessages,
    isConnected,
    startSession,
    cancelSession,
    currentAttemptId,
    currentPrompt,
    isRunning,
    activeQuestion,
    answerQuestion,
    cancelQuestion,
  } = usePlaygroundStream({
    onStarted: (attemptId) => {
      setActiveSession(null, attemptId);
    },
    onComplete: () => {
      fetchSessions(projectId);
    },
  });

  // Load conversation history when a session is selected
  useEffect(() => {
    if (!session?.attemptId) {
      setHistoryTurns([]);
      return;
    }

    const loadHistory = async () => {
      setIsLoadingHistory(true);
      try {
        const res = await fetch(`/api/playground/sessions/${session.attemptId}/conversation`);
        if (res.ok) {
          const data = await res.json();
          setHistoryTurns(data.turns || []);
        }
      } catch (error) {
        console.error('Failed to load session history:', error);
      } finally {
        setIsLoadingHistory(false);
      }
    };

    loadHistory();
  }, [session?.attemptId]);

  // Auto-scroll during streaming
  useEffect(() => {
    if (!isRunning) return;
    let rafId: number;
    const autoScroll = () => {
      const viewport = scrollRef.current?.querySelector('[data-slot="scroll-area-viewport"]');
      if (viewport) {
        const threshold = 150;
        const nearBottom = viewport.scrollHeight - viewport.scrollTop - viewport.clientHeight < threshold;
        if (nearBottom) {
          viewport.scrollTop = viewport.scrollHeight;
        }
      }
      rafId = requestAnimationFrame(autoScroll);
    };
    rafId = requestAnimationFrame(autoScroll);
    return () => cancelAnimationFrame(rafId);
  }, [isRunning]);

  // Scroll to bottom when history loads
  useEffect(() => {
    if (!isLoadingHistory && historyTurns.length > 0) {
      setTimeout(() => {
        const viewport = scrollRef.current?.querySelector('[data-slot="scroll-area-viewport"]');
        if (viewport) viewport.scrollTop = viewport.scrollHeight;
      }, 100);
    }
  }, [isLoadingHistory, historyTurns]);

  const handleSubmit = useCallback(
    (prompt: string, _displayPrompt?: string, fileIds?: string[]) => {
      if (!prompt.trim() || !projectId) return;
      const resumeSessionId = session?.sessionId || undefined;
      startSession(projectId, prompt, resumeSessionId, fileIds);
      // Clear attachment state after submission
      clearFiles(attachmentKey);
    },
    [projectId, session?.sessionId, startSession, clearFiles, attachmentKey]
  );

  // --- Render helpers ---
  const renderContentBlock = (
    block: ClaudeContentBlock,
    index: number,
    lastToolUseId: string | null,
    toolResultsMap: Map<string, { result: string; isError: boolean }>,
    isStreaming: boolean
  ) => {
    if (block.type === 'text' && block.text) {
      return <MessageBlock key={index} content={block.text} isStreaming={isStreaming} />;
    }
    if (block.type === 'thinking' && block.thinking) {
      return <MessageBlock key={index} content={block.thinking} isThinking isStreaming={isStreaming} />;
    }
    if (block.type === 'tool_use') {
      const toolId = block.id || '';
      const toolResult = toolResultsMap.get(toolId);
      const executing = isStreaming && !toolResultsMap.has(toolId) && toolId === lastToolUseId;
      return (
        <ToolUseBlock
          key={toolId || index}
          name={block.name || 'Unknown'}
          input={block.input}
          result={toolResult?.result}
          isError={toolResult?.isError}
          isStreaming={executing}
        />
      );
    }
    return null;
  };

  const renderMessage = (output: ClaudeOutput, index: number, isStreaming: boolean, allMessages: ClaudeOutput[]) => {
    const toolResultsMap = buildToolResultsMap(allMessages);
    const lastToolUseId = findLastToolUseId(allMessages);

    if (output.type === 'assistant' && output.message?.content) {
      return (
        <div key={(output as any)._msgId || index} className="space-y-1 w-full max-w-full overflow-hidden">
          {output.message.content.map((block, bi) =>
            renderContentBlock(block, bi, lastToolUseId, toolResultsMap, isStreaming)
          )}
        </div>
      );
    }

    if (output.type === 'tool_use') {
      const toolId = output.id || '';
      const toolResult = toolResultsMap.get(toolId);
      const executing = isStreaming && !toolResultsMap.has(toolId) && toolId === lastToolUseId;
      return (
        <ToolUseBlock
          key={(output as any)._msgId || toolId || index}
          name={output.tool_name || 'Unknown'}
          input={output.tool_data}
          result={toolResult?.result}
          isError={toolResult?.isError}
          isStreaming={executing}
        />
      );
    }

    return null;
  };

  const renderUserTurn = (turn: HistoryTurn) => (
    <div key={`user-${turn.attemptId}-${turn.timestamp}`} className="bg-muted/40 rounded-lg px-4 py-3 text-[15px] leading-relaxed break-words w-full max-w-full overflow-hidden">
      {turn.prompt}
    </div>
  );

  const renderAssistantTurn = (turn: HistoryTurn) => (
    <div key={`assistant-${turn.attemptId}-${turn.timestamp}`} className="space-y-4 w-full max-w-full overflow-hidden">
      {turn.messages.map((msg, idx) => renderMessage(msg, idx, false, turn.messages))}
    </div>
  );

  const hasSession = !!session || !!currentAttemptId;
  const isEmpty = historyTurns.length === 0 && streamMessages.length === 0 && !isRunning;

  return (
    <div className="flex flex-col h-full">
      {/* Header bar */}
      <div className="flex items-center gap-3 px-4 py-2.5 border-b bg-background">
        {onBack && (
          <Button variant="ghost" size="icon" onClick={onBack} className="size-8">
            <ArrowLeft className="size-4" />
          </Button>
        )}
        <div className="flex items-center gap-2 text-sm">
          <Terminal className="size-4 text-muted-foreground" />
          <span className="font-medium">{projectName}</span>
        </div>
        <div className="ml-auto flex items-center gap-2 text-xs text-muted-foreground">
          {!isConnected && <span className="text-yellow-500">Disconnected</span>}
          {isRunning && <span className="text-blue-500 animate-pulse">Running...</span>}
          {session?.sessionId && (
            <span className="font-mono text-[10px] opacity-50">
              {session.sessionId.substring(0, 8)}
            </span>
          )}
        </div>
      </div>

      {/* Chat area */}
      <div className="flex-1 overflow-hidden">
        {isLoadingHistory ? (
          <div className="flex items-center justify-center h-full">
            <Loader2 className="size-5 animate-spin text-muted-foreground" />
          </div>
        ) : isEmpty && !hasSession ? (
          <div className="flex flex-col items-center justify-center h-full gap-4 text-center px-8">
            <div className="rounded-full bg-muted p-4">
              <Terminal className="size-8 text-muted-foreground" />
            </div>
            <div>
              <h3 className="font-semibold text-lg">Playground</h3>
              <p className="text-sm text-muted-foreground mt-1 max-w-md">
                Chat with Claude directly on <strong>{projectName}</strong>.
                Start a new conversation or select a session from the sidebar.
              </p>
            </div>
          </div>
        ) : (
          <ScrollArea ref={scrollRef} className="h-full w-full max-w-full overflow-x-hidden">
            <div className="space-y-6 p-4 pb-24 w-full max-w-full overflow-x-hidden box-border">
              {/* Historical turns */}
              {historyTurns.map((turn) =>
                turn.type === 'user' ? renderUserTurn(turn) : renderAssistantTurn(turn)
              )}

              {/* Current streaming prompt + response */}
              {currentAttemptId && (streamMessages.length > 0 || isRunning) && (
                <>
                  {currentPrompt && (
                    <div className="bg-muted/40 rounded-lg px-4 py-3 text-[15px] leading-relaxed break-words w-full max-w-full overflow-hidden">
                      {currentPrompt}
                    </div>
                  )}
                  <div className="space-y-4 w-full max-w-full overflow-hidden">
                    {streamMessages.map((msg, idx) => renderMessage(msg, idx, true, streamMessages))}
                  </div>
                  {/* Running indicator */}
                  {isRunning && !hasVisibleContent(streamMessages) && (
                    <div className="flex items-center gap-2 text-muted-foreground">
                      <RunningDots />
                      <span className="text-sm">{statusVerb}</span>
                    </div>
                  )}
                </>
              )}
            </div>
          </ScrollArea>
        )}
      </div>

      {/* Question prompt */}
      {activeQuestion && (
        <div className="border-t p-3">
          <QuestionPrompt
            questions={activeQuestion.questions}
            onAnswer={(answers) => answerQuestion(activeQuestion.questions, answers as Record<string, string>)}
            onCancel={cancelQuestion}
          />
        </div>
      )}

      {/* Input area */}
      {!activeQuestion && (
        <div className="border-t p-3">
          <PromptInput
            ref={promptRef}
            onSubmit={(prompt, displayPrompt, fileIds) => handleSubmit(prompt, displayPrompt, fileIds)}
            onCancel={isRunning ? cancelSession : undefined}
            disabled={isRunning}
            placeholder={
              session ? 'Continue the conversation...' : 'What would you like Claude to do?'
            }
            hideStats
            taskId={attachmentKey}
            projectId={projectId}
          />
        </div>
      )}
    </div>
  );
}

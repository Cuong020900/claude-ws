'use client';

import { useEffect, useState, useCallback, useRef } from 'react';
import { io, Socket } from 'socket.io-client';
import type { ClaudeOutput, WsAttemptFinished } from '@/types';

// Question types for AskUserQuestion (same as attempt stream)
interface QuestionOption {
  label: string;
  description: string;
}

interface Question {
  question: string;
  header: string;
  options: QuestionOption[];
  multiSelect: boolean;
}

interface ActiveQuestion {
  attemptId: string;
  toolUseId: string;
  questions: Question[];
}

interface UsePlaygroundStreamResult {
  messages: ClaudeOutput[];
  isConnected: boolean;
  startSession: (projectId: string, prompt: string, resumeSessionId?: string, fileIds?: string[]) => void;
  cancelSession: () => void;
  currentAttemptId: string | null;
  currentPrompt: string | null;
  isRunning: boolean;
  activeQuestion: ActiveQuestion | null;
  answerQuestion: (questions: Question[], answers: Record<string, string>) => void;
  cancelQuestion: () => void;
}

interface UsePlaygroundStreamOptions {
  onStarted?: (attemptId: string, projectId: string) => void;
  onComplete?: (attemptId: string) => void;
}

export function usePlaygroundStream(
  options?: UsePlaygroundStreamOptions
): UsePlaygroundStreamResult {
  const onStartedRef = useRef(options?.onStarted);
  const onCompleteRef = useRef(options?.onComplete);
  const socketRef = useRef<Socket | null>(null);
  const currentAttemptIdRef = useRef<string | null>(null);

  const [messages, setMessages] = useState<ClaudeOutput[]>([]);
  const [isConnected, setIsConnected] = useState(false);
  const [currentAttemptId, setCurrentAttemptId] = useState<string | null>(null);
  const [currentPrompt, setCurrentPrompt] = useState<string | null>(null);
  const [isRunning, setIsRunning] = useState(false);
  const [activeQuestion, setActiveQuestion] = useState<ActiveQuestion | null>(null);

  // Keep callback refs updated
  onStartedRef.current = options?.onStarted;
  onCompleteRef.current = options?.onComplete;

  useEffect(() => {
    const socketInstance = io({
      reconnection: true,
      reconnectionDelay: 1000,
    });

    socketRef.current = socketInstance;

    socketInstance.on('connect', () => {
      console.log('[PlaygroundStream] Socket connected:', socketInstance.id);
      setIsConnected(true);
      // Re-subscribe on reconnect
      setCurrentAttemptId((currentId) => {
        if (currentId) {
          socketInstance.emit('attempt:subscribe', { attemptId: currentId });
        }
        return currentId;
      });
    });

    socketInstance.on('disconnect', () => {
      setIsConnected(false);
    });

    // Playground started
    socketInstance.on('playground:started', (data: { attemptId: string; projectId: string }) => {
      console.log('[PlaygroundStream] Session started:', data.attemptId);
      currentAttemptIdRef.current = data.attemptId;
      setCurrentAttemptId(data.attemptId);
      setIsRunning(true);
      onStartedRef.current?.(data.attemptId, data.projectId);
    });

    // Reuse same output events as attempt stream
    socketInstance.on('output:json', (data: { attemptId: string; data: ClaudeOutput }) => {
      const { attemptId, data: output } = data;

      // Filter to current attempt
      if (currentAttemptIdRef.current && attemptId !== currentAttemptIdRef.current) {
        return;
      }

      if (output.type === 'result') {
        setIsRunning(false);
      }

      setMessages((prev) => {
        // Handle streaming deltas
        if (output.type === 'content_block_delta' && (output as any).delta) {
          const delta = (output as any).delta;

          if (delta.type !== 'text_delta' && delta.type !== 'thinking_delta') {
            return prev;
          }

          const existingIndex = prev.findLastIndex(
            (m) => m.type === 'assistant' && (m as any)._attemptId === attemptId
          );

          let assistantMsg: any;
          let content: any[];

          if (existingIndex >= 0 && (prev[existingIndex] as any)._fromStreaming) {
            assistantMsg = { ...prev[existingIndex] };
            content = [...(assistantMsg.message?.content || [])];
          } else {
            assistantMsg = {
              type: 'assistant',
              message: { role: 'assistant', content: [] },
              _attemptId: attemptId,
              _msgId: Math.random().toString(36),
              _fromStreaming: true,
            };
            content = [];
          }

          if (delta.type === 'text_delta' && delta.text) {
            const textBlockIndex = content.findIndex((b: any) => b.type === 'text');
            if (textBlockIndex >= 0) {
              content[textBlockIndex] = {
                ...content[textBlockIndex],
                text: (content[textBlockIndex].text || '') + delta.text,
              };
            } else {
              content.push({ type: 'text', text: delta.text });
            }
          }

          if (delta.type === 'thinking_delta' && delta.thinking) {
            const thinkingBlockIndex = content.findIndex((b: any) => b.type === 'thinking');
            if (thinkingBlockIndex >= 0) {
              content[thinkingBlockIndex] = {
                ...content[thinkingBlockIndex],
                thinking: (content[thinkingBlockIndex].thinking || '') + delta.thinking,
              };
            } else {
              content.push({ type: 'thinking', thinking: delta.thinking });
            }
          }

          assistantMsg.message = { ...assistantMsg.message, content };

          const shouldUpdate = existingIndex >= 0 && (prev[existingIndex] as any)._fromStreaming;
          if (shouldUpdate) {
            const updated = [...prev];
            updated[existingIndex] = assistantMsg;
            return updated;
          }
          return [...prev, assistantMsg];
        }

        const msgId = Math.random().toString(36);
        const taggedOutput = { ...output, _attemptId: attemptId, _msgId: msgId } as ClaudeOutput & { _attemptId: string; _msgId: string };

        // Handle tool_use dedup
        if (output.type === 'tool_use' && output.id) {
          const existingIndex = prev.findIndex(
            (m) => m.type === 'tool_use' && m.id === output.id
          );
          if (existingIndex >= 0) {
            const updated = [...prev];
            updated[existingIndex] = taggedOutput;
            return updated;
          }
        }

        // Handle tool_result dedup
        if (output.type === 'tool_result' && output.tool_data?.tool_use_id) {
          const toolUseId = output.tool_data.tool_use_id;
          const existingIndex = prev.findIndex(
            (m) => m.type === 'tool_result' && m.tool_data?.tool_use_id === toolUseId
          );
          if (existingIndex >= 0) {
            const updated = [...prev];
            updated[existingIndex] = taggedOutput;
            return updated;
          }
        }

        // Handle assistant message merge
        if (output.type === 'assistant' && output.message?.content) {
          const existingIndex = prev.findLastIndex(
            (m) => m.type === 'assistant' && (m as any)._attemptId === attemptId
          );
          if (existingIndex >= 0) {
            const updated = [...prev];
            updated[existingIndex] = taggedOutput;
            return updated;
          }
        }

        return [...prev, taggedOutput];
      });
    });

    // Handle attempt finished
    socketInstance.on('attempt:finished', (data: WsAttemptFinished) => {
      if (currentAttemptIdRef.current && data.attemptId === currentAttemptIdRef.current) {
        setIsRunning(false);
        if (data.status === 'completed') {
          onCompleteRef.current?.(data.attemptId);
        }
      }
    });

    // Handle questions
    socketInstance.on('question:ask', (data: { attemptId: string; toolUseId: string; questions: Question[] }) => {
      if (currentAttemptIdRef.current && data.attemptId === currentAttemptIdRef.current) {
        setActiveQuestion({
          attemptId: data.attemptId,
          toolUseId: data.toolUseId,
          questions: data.questions,
        });
      }
    });

    socketInstance.on('error', (data: { message: string }) => {
      console.error('[PlaygroundStream] Socket error:', data.message);
    });

    return () => {
      socketInstance.disconnect();
    };
  }, []);

  const startSession = useCallback(
    (projectId: string, prompt: string, resumeSessionId?: string, fileIds?: string[]) => {
      if (!socketRef.current) return;

      // Clear previous state
      setMessages([]);
      setActiveQuestion(null);
      setCurrentPrompt(prompt);
      setIsRunning(true);

      socketRef.current.emit('playground:start', {
        projectId,
        prompt,
        resumeSessionId,
        fileIds,
      });
    },
    []
  );

  const cancelSession = useCallback(() => {
    if (!socketRef.current || !currentAttemptIdRef.current) return;

    socketRef.current.emit('playground:cancel', {
      attemptId: currentAttemptIdRef.current,
    });

    setIsRunning(false);
  }, []);

  const answerQuestion = useCallback(
    (questions: Question[], answers: Record<string, string>) => {
      if (!socketRef.current || !currentAttemptIdRef.current) return;

      socketRef.current.emit('question:answer', {
        attemptId: currentAttemptIdRef.current,
        questions,
        answers,
      });

      setActiveQuestion(null);
    },
    []
  );

  const cancelQuestion = useCallback(() => {
    if (!socketRef.current || !currentAttemptIdRef.current) return;

    socketRef.current.emit('question:cancel', {
      attemptId: currentAttemptIdRef.current,
    });

    setActiveQuestion(null);
  }, []);

  return {
    messages,
    isConnected,
    startSession,
    cancelSession,
    currentAttemptId,
    currentPrompt,
    isRunning,
    activeQuestion,
    answerQuestion,
    cancelQuestion,
  };
}

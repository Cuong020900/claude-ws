import { NextRequest, NextResponse } from 'next/server';
import { db, schema } from '@/lib/db';
import { eq, asc } from 'drizzle-orm';
import type { ClaudeOutput, ClaudeContentBlock } from '@/types';

interface ConversationTurn {
  type: 'user' | 'assistant';
  prompt?: string;
  messages: ClaudeOutput[];
  attemptId: string;
  timestamp: number;
}

/**
 * GET /api/playground/sessions/[attemptId]/conversation
 * Returns conversation history for an attempt (used by playground).
 * Reuses same logic as task conversation endpoint.
 */
export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ attemptId: string }> }
) {
  try {
    const { attemptId } = await params;

    // Find the attempt
    const attempt = await db.query.attempts.findFirst({
      where: eq(schema.attempts.id, attemptId),
    });

    if (!attempt) {
      return NextResponse.json({ error: 'Attempt not found' }, { status: 404 });
    }

    // If this attempt has a sessionId, find all attempts with the same sessionId
    // to build full conversation history
    let allAttempts = [attempt];
    if (attempt.sessionId) {
      const sessionAttempts = await db.query.attempts.findMany({
        where: eq(schema.attempts.sessionId, attempt.sessionId),
        orderBy: [asc(schema.attempts.createdAt)],
      });
      if (sessionAttempts.length > 0) {
        allAttempts = sessionAttempts;
      }
    }

    const turns: ConversationTurn[] = [];

    for (const att of allAttempts) {
      // Add user turn
      turns.push({
        type: 'user',
        prompt: att.displayPrompt || att.prompt,
        messages: [],
        attemptId: att.id,
        timestamp: att.createdAt,
      });

      // Get JSON logs
      const logs = await db.query.attemptLogs.findMany({
        where: eq(schema.attemptLogs.attemptId, att.id),
        orderBy: [asc(schema.attemptLogs.createdAt)],
      });

      const allContentBlocks: ClaudeContentBlock[] = [];
      const seenToolIds = new Set<string>();
      const seenTextHashes = new Set<string>();
      const toolResultMap = new Map<string, ClaudeOutput>();

      for (const log of logs) {
        if (log.type === 'json') {
          try {
            const parsed = JSON.parse(log.content) as ClaudeOutput;
            if (parsed.type === 'system') continue;

            if (parsed.type === 'assistant' && parsed.message?.content) {
              for (const block of parsed.message.content) {
                if (block.type === 'tool_use' && block.id) {
                  if (!seenToolIds.has(block.id)) {
                    allContentBlocks.push(block);
                    seenToolIds.add(block.id);
                  }
                } else if (block.type === 'text' && block.text) {
                  const textHash = block.text.substring(0, 100);
                  if (!seenTextHashes.has(textHash)) {
                    allContentBlocks.push(block);
                    seenTextHashes.add(textHash);
                  }
                } else if (block.type === 'thinking' && block.thinking) {
                  const thinkHash = block.thinking.substring(0, 100);
                  if (!seenTextHashes.has('think:' + thinkHash)) {
                    allContentBlocks.push(block);
                    seenTextHashes.add('think:' + thinkHash);
                  }
                }
              }
            } else if (parsed.type === 'user' && parsed.message?.content) {
              for (const block of parsed.message.content) {
                if (block.type === 'tool_result') {
                  const toolUseId = (block as { tool_use_id?: string }).tool_use_id;
                  if (toolUseId) {
                    toolResultMap.set(toolUseId, {
                      type: 'tool_result',
                      tool_data: { tool_use_id: toolUseId },
                      result: (block as { content?: string }).content || '',
                      is_error: (block as { is_error?: boolean }).is_error || false,
                    });
                  }
                }
              }
            }
          } catch {
            // Skip invalid JSON
          }
        }
      }

      const toolResultMessages = Array.from(toolResultMap.values());
      const mergedAssistantMessage: ClaudeOutput | null = allContentBlocks.length > 0
        ? { type: 'assistant', message: { content: allContentBlocks } }
        : null;

      const messages: ClaudeOutput[] = [
        ...toolResultMessages,
        ...(mergedAssistantMessage ? [mergedAssistantMessage] : []),
      ];

      if (messages.length > 0) {
        turns.push({
          type: 'assistant',
          messages,
          attemptId: att.id,
          timestamp: att.createdAt,
        });
      }
    }

    return NextResponse.json({ turns });
  } catch (error) {
    console.error('Error fetching playground conversation:', error);
    return NextResponse.json(
      { error: 'Failed to fetch conversation' },
      { status: 500 }
    );
  }
}

'use client';

import { useEffect, useMemo } from 'react';
import { Plus, Terminal, MessageSquare, ChevronRight, ChevronDown, Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { ScrollArea } from '@/components/ui/scroll-area';
import { usePlaygroundStore, type PlaygroundSession } from '@/stores/playground-store';
import { useProjectStore } from '@/stores/project-store';
import { cn } from '@/lib/utils';

interface SessionPickerProps {
  onNewSession: (projectId: string) => void;
  onSelectSession: (session: PlaygroundSession) => void;
}

function formatRelativeTime(timestamp: number): string {
  const diff = Date.now() - timestamp;
  const seconds = Math.floor(diff / 1000);
  const minutes = Math.floor(seconds / 60);
  const hours = Math.floor(minutes / 60);
  const days = Math.floor(hours / 24);

  if (days > 0) return `${days}d ago`;
  if (hours > 0) return `${hours}h ago`;
  if (minutes > 0) return `${minutes}m ago`;
  return 'just now';
}

function truncatePrompt(prompt: string, maxLength = 60): string {
  if (prompt.length <= maxLength) return prompt;
  return prompt.substring(0, maxLength).trim() + '...';
}

function StatusDot({ status }: { status: string }) {
  const color = {
    completed: 'bg-green-500',
    running: 'bg-blue-500 animate-pulse',
    failed: 'bg-red-500',
    cancelled: 'bg-gray-400',
  }[status] || 'bg-gray-400';

  return <div className={cn('size-2 rounded-full shrink-0', color)} />;
}

export function SessionPicker({ onNewSession, onSelectSession }: SessionPickerProps) {
  const { projects } = useProjectStore();
  const {
    sessions,
    isLoadingSessions,
    activeProjectId,
    activeSessionId,
    setActiveProject,
    fetchSessions,
  } = usePlaygroundStore();

  // Fetch sessions on mount
  useEffect(() => {
    fetchSessions();
  }, [fetchSessions]);

  // Group sessions by project
  const sessionsByProject = useMemo(() => {
    const grouped = new Map<string, { projectName: string; sessions: PlaygroundSession[] }>();

    for (const session of sessions) {
      const existing = grouped.get(session.projectId);
      if (existing) {
        existing.sessions.push(session);
      } else {
        grouped.set(session.projectId, {
          projectName: session.projectName,
          sessions: [session],
        });
      }
    }

    // Add projects with no sessions
    for (const project of projects) {
      if (!grouped.has(project.id)) {
        grouped.set(project.id, {
          projectName: project.name,
          sessions: [],
        });
      }
    }

    return grouped;
  }, [sessions, projects]);

  return (
    <div className="flex flex-col h-full border-r bg-muted/30">
      {/* Header */}
      <div className="flex items-center gap-2 p-3 border-b">
        <Terminal className="size-4 text-muted-foreground" />
        <h2 className="text-sm font-semibold">Sessions</h2>
      </div>

      {/* Session list */}
      <ScrollArea className="flex-1">
        <div className="p-2 space-y-1">
          {isLoadingSessions ? (
            <div className="flex items-center justify-center py-8">
              <Loader2 className="size-4 animate-spin text-muted-foreground" />
            </div>
          ) : (
            Array.from(sessionsByProject.entries()).map(([projectId, { projectName, sessions: projectSessions }]) => (
              <ProjectGroup
                key={projectId}
                projectId={projectId}
                projectName={projectName}
                sessions={projectSessions}
                isExpanded={activeProjectId === projectId || sessionsByProject.size <= 3}
                activeSessionId={activeSessionId}
                onToggle={() => setActiveProject(activeProjectId === projectId ? null : projectId)}
                onNewSession={() => onNewSession(projectId)}
                onSelectSession={onSelectSession}
              />
            ))
          )}
        </div>
      </ScrollArea>
    </div>
  );
}

interface ProjectGroupProps {
  projectId: string;
  projectName: string;
  sessions: PlaygroundSession[];
  isExpanded: boolean;
  activeSessionId: string | null;
  onToggle: () => void;
  onNewSession: () => void;
  onSelectSession: (session: PlaygroundSession) => void;
}

function ProjectGroup({
  projectId,
  projectName,
  sessions,
  isExpanded,
  activeSessionId,
  onToggle,
  onNewSession,
  onSelectSession,
}: ProjectGroupProps) {
  return (
    <div className="space-y-0.5">
      {/* Project header */}
      <button
        onClick={onToggle}
        className="flex items-center gap-1.5 w-full px-2 py-1.5 text-xs font-medium text-muted-foreground hover:text-foreground rounded transition-colors"
      >
        {isExpanded ? (
          <ChevronDown className="size-3" />
        ) : (
          <ChevronRight className="size-3" />
        )}
        <span className="truncate">{projectName}</span>
        <span className="ml-auto text-[10px] opacity-60">{sessions.length}</span>
      </button>

      {/* Sessions + New Session button */}
      {isExpanded && (
        <div className="ml-3 space-y-0.5">
          {/* New Session button */}
          <button
            onClick={onNewSession}
            className="flex items-center gap-2 w-full px-2 py-1.5 text-xs text-primary hover:bg-primary/10 rounded transition-colors"
          >
            <Plus className="size-3" />
            <span>New Session</span>
          </button>

          {/* Session list */}
          {sessions.map((session) => (
            <button
              key={session.sessionId}
              onClick={() => onSelectSession(session)}
              className={cn(
                'flex flex-col gap-0.5 w-full px-2 py-1.5 text-left rounded transition-colors',
                activeSessionId === session.sessionId
                  ? 'bg-primary/15 text-primary'
                  : 'hover:bg-muted'
              )}
            >
              <div className="flex items-center gap-1.5 w-full">
                <StatusDot status={session.status} />
                <span className="text-xs truncate flex-1">
                  {session.taskTitle
                    ? truncatePrompt(session.taskTitle, 30)
                    : session.isPlayground
                      ? 'Playground'
                      : truncatePrompt(session.displayPrompt || session.prompt, 30)}
                </span>
              </div>
              <div className="flex items-center gap-2 pl-3.5">
                <span className="text-[10px] text-muted-foreground">
                  {formatRelativeTime(session.createdAt)}
                </span>
                {session.isPlayground && (
                  <span className="text-[10px] text-muted-foreground opacity-60">
                    <Terminal className="size-2.5 inline" />
                  </span>
                )}
                {session.taskTitle && (
                  <span className="text-[10px] text-muted-foreground opacity-60">
                    <MessageSquare className="size-2.5 inline" />
                  </span>
                )}
              </div>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

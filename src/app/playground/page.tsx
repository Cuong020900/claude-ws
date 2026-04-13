'use client';

import { useState, useEffect, useCallback } from 'react';
import { useRouter } from 'next/navigation';
import { ArrowLeft, Terminal } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { SessionPicker } from '@/components/playground/session-picker';
import { PlaygroundChat } from '@/components/playground/playground-chat';
import { usePlaygroundStore, type PlaygroundSession } from '@/stores/playground-store';
import { useProjectStore } from '@/stores/project-store';
import Link from 'next/link';

export default function PlaygroundPage() {
  const router = useRouter();
  const { projects, fetchProjects, loading: projectLoading } = useProjectStore();
  const {
    activeProjectId,
    activeSessionId,
    setActiveProject,
    setActiveSession,
    clearSession,
  } = usePlaygroundStore();

  // Track selected session for chat
  const [selectedSession, setSelectedSession] = useState<PlaygroundSession | null>(null);
  // Active project for new sessions
  const [chatProjectId, setChatProjectId] = useState<string | null>(null);
  const [chatProjectName, setChatProjectName] = useState<string>('');

  // Fetch projects on mount
  useEffect(() => {
    useProjectStore.persist.rehydrate();
    fetchProjects();
  }, [fetchProjects]);

  // Auto-select first project if none selected
  useEffect(() => {
    if (!projectLoading && projects.length > 0 && !activeProjectId) {
      setActiveProject(projects[0].id);
    }
  }, [projects, projectLoading, activeProjectId, setActiveProject]);

  const handleNewSession = useCallback(
    (projectId: string) => {
      const project = projects.find((p) => p.id === projectId);
      if (!project) return;

      setSelectedSession(null);
      clearSession();
      setChatProjectId(projectId);
      setChatProjectName(project.name);
      setActiveProject(projectId);
    },
    [projects, clearSession, setActiveProject]
  );

  const handleSelectSession = useCallback(
    (session: PlaygroundSession) => {
      setSelectedSession(session);
      setActiveSession(session.sessionId, session.attemptId);
      setChatProjectId(session.projectId);
      setChatProjectName(session.projectName);
    },
    [setActiveSession]
  );

  // Determine if we have a chat target
  const hasChatTarget = !!chatProjectId;
  const defaultProject = projects.length > 0 ? projects[0] : null;

  return (
    <div className="flex flex-col h-screen bg-background">
      {/* Top bar */}
      <header className="flex items-center gap-3 h-14 px-4 border-b bg-background/95 backdrop-blur shrink-0">
        <Link href="/">
          <Button variant="ghost" size="sm" className="gap-1.5">
            <ArrowLeft className="size-4" />
            <span className="hidden sm:inline">Back to Board</span>
          </Button>
        </Link>
        <div className="flex items-center gap-2">
          <Terminal className="size-4 text-muted-foreground" />
          <span className="font-mono text-base font-bold tracking-tight">PLAYGROUND</span>
        </div>
      </header>

      {/* Main content */}
      <div className="flex flex-1 overflow-hidden">
        {/* Session picker sidebar */}
        <div className="w-64 shrink-0 hidden sm:block">
          <SessionPicker
            onNewSession={handleNewSession}
            onSelectSession={handleSelectSession}
          />
        </div>

        {/* Chat area */}
        <div className="flex-1 min-w-0">
          {hasChatTarget ? (
            <PlaygroundChat
              projectId={chatProjectId!}
              projectName={chatProjectName}
              session={selectedSession}
            />
          ) : defaultProject ? (
            <PlaygroundChat
              projectId={defaultProject.id}
              projectName={defaultProject.name}
            />
          ) : (
            <div className="flex flex-col items-center justify-center h-full gap-4 text-center px-8">
              <div className="rounded-full bg-muted p-4">
                <Terminal className="size-8 text-muted-foreground" />
              </div>
              <div>
                <h3 className="font-semibold text-lg">No Projects</h3>
                <p className="text-sm text-muted-foreground mt-1">
                  Add a project from the main board to get started.
                </p>
              </div>
              <Link href="/">
                <Button variant="outline" size="sm">
                  Go to Board
                </Button>
              </Link>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

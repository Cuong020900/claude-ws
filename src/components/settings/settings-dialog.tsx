'use client';

import { useState, useEffect } from 'react';
import { FolderOpen, Trash2, ExternalLink, CheckCircle2, XCircle, Loader2 } from 'lucide-react';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Separator } from '@/components/ui/separator';
import { useProjectStore } from '@/stores/project-store';
import { useJiraStore } from '@/stores/jira-store';

interface SettingsDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export function SettingsDialog({ open, onOpenChange }: SettingsDialogProps) {
  const { currentProject, projects, updateProject, deleteProject, setCurrentProject } =
    useProjectStore();
  const [editingName, setEditingName] = useState('');
  const [isEditing, setIsEditing] = useState(false);

  // Jira state
  const {
    config: jiraConfig,
    isConfigLoading,
    isTesting,
    testResult,
    fetchConfig,
    saveConfig,
    testConnection,
  } = useJiraStore();

  const [jiraDomain, setJiraDomain] = useState('');
  const [jiraEmail, setJiraEmail] = useState('');
  const [jiraApiToken, setJiraApiToken] = useState('');
  const [jiraEnabled, setJiraEnabled] = useState(false);
  const [jiraDirty, setJiraDirty] = useState(false);

  // Fetch Jira config when dialog opens
  useEffect(() => {
    if (open) {
      fetchConfig();
    }
  }, [open, fetchConfig]);

  // Populate Jira fields when config loads
  useEffect(() => {
    if (jiraConfig) {
      setJiraDomain(jiraConfig.domain || '');
      setJiraEmail(jiraConfig.email || '');
      setJiraApiToken(jiraConfig.apiToken || '');
      setJiraEnabled(jiraConfig.enabled || false);
      setJiraDirty(false);
    }
  }, [jiraConfig]);

  const handleSaveName = async () => {
    if (!currentProject || !editingName.trim()) return;
    await updateProject(currentProject.id, { name: editingName.trim() });
    setIsEditing(false);
  };

  const handleDeleteProject = async () => {
    if (!currentProject) return;
    if (!confirm(`Delete project "${currentProject.name}"? This will remove all tasks and attempts.`)) {
      return;
    }
    await deleteProject(currentProject.id);
    onOpenChange(false);
  };

  const handleSwitchProject = (projectId: string) => {
    const project = projects.find((p) => p.id === projectId);
    if (project) {
      setCurrentProject(project);
    }
  };

  const handleSaveJiraConfig = async () => {
    await saveConfig({
      domain: jiraDomain.trim(),
      email: jiraEmail.trim(),
      apiToken: jiraApiToken,
      enabled: jiraEnabled,
    });
    setJiraDirty(false);
  };

  const handleTestJira = async () => {
    // Save first if dirty
    if (jiraDirty) {
      await handleSaveJiraConfig();
    }
    await testConnection();
  };

  const markJiraDirty = () => setJiraDirty(true);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-[500px] max-h-[85vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Settings</DialogTitle>
          <DialogDescription>
            Manage your project settings and preferences.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-6 py-4">
          {/* Current Project */}
          {currentProject && (
            <div className="space-y-4">
              <h3 className="text-sm font-medium">Current Project</h3>
              <div className="space-y-2">
                <div className="flex items-center gap-2">
                  <FolderOpen className="h-4 w-4 text-muted-foreground" />
                  {isEditing ? (
                    <div className="flex items-center gap-2 flex-1">
                      <Input
                        value={editingName}
                        onChange={(e) => setEditingName(e.target.value)}
                        className="h-8"
                        autoFocus
                      />
                      <Button size="sm" onClick={handleSaveName}>
                        Save
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => setIsEditing(false)}
                      >
                        Cancel
                      </Button>
                    </div>
                  ) : (
                    <div className="flex items-center gap-2 flex-1">
                      <span className="font-medium">{currentProject.name}</span>
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => {
                          setEditingName(currentProject.name);
                          setIsEditing(true);
                        }}
                      >
                        Edit
                      </Button>
                    </div>
                  )}
                </div>
                <p className="text-sm text-muted-foreground pl-6">
                  {currentProject.path}
                </p>
              </div>
            </div>
          )}

          <Separator />

          {/* All Projects */}
          {projects.length > 1 && (
            <div className="space-y-4">
              <h3 className="text-sm font-medium">Switch Project</h3>
              <div className="space-y-2">
                {projects
                  .filter((p) => p.id !== currentProject?.id)
                  .map((project) => (
                    <button
                      key={project.id}
                      onClick={() => handleSwitchProject(project.id)}
                      className="w-full flex items-center gap-2 p-2 rounded-md hover:bg-muted text-left"
                    >
                      <FolderOpen className="h-4 w-4 text-muted-foreground" />
                      <div className="flex-1 min-w-0">
                        <p className="font-medium truncate">{project.name}</p>
                        <p className="text-xs text-muted-foreground truncate">
                          {project.path}
                        </p>
                      </div>
                    </button>
                  ))}
              </div>
            </div>
          )}

          <Separator />

          {/* Jira Integration */}
          <div className="space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-medium">Jira Integration</h3>
              {jiraConfig?.isConfigured && (
                <span className="text-xs text-green-600 dark:text-green-400 flex items-center gap-1">
                  <CheckCircle2 className="h-3 w-3" />
                  Connected
                </span>
              )}
            </div>

            <div className="space-y-3">
              <div className="space-y-1.5">
                <Label htmlFor="jira-domain" className="text-xs">
                  Domain
                </Label>
                <div className="flex items-center gap-1">
                  <Input
                    id="jira-domain"
                    placeholder="mycompany"
                    value={jiraDomain}
                    onChange={(e) => { setJiraDomain(e.target.value); markJiraDirty(); }}
                    className="h-8 text-sm"
                    disabled={isConfigLoading}
                  />
                  <span className="text-xs text-muted-foreground whitespace-nowrap">.atlassian.net</span>
                </div>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="jira-email" className="text-xs">
                  Email
                </Label>
                <Input
                  id="jira-email"
                  type="email"
                  placeholder="you@company.com"
                  value={jiraEmail}
                  onChange={(e) => { setJiraEmail(e.target.value); markJiraDirty(); }}
                  className="h-8 text-sm"
                  disabled={isConfigLoading}
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="jira-token" className="text-xs">
                  API Token
                </Label>
                <Input
                  id="jira-token"
                  type="password"
                  placeholder="Paste your Jira API token"
                  value={jiraApiToken}
                  onChange={(e) => { setJiraApiToken(e.target.value); markJiraDirty(); }}
                  className="h-8 text-sm"
                  disabled={isConfigLoading}
                />
                <p className="text-xs text-muted-foreground">
                  Generate at{' '}
                  <a
                    href="https://id.atlassian.com/manage-profile/security/api-tokens"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-primary hover:underline inline-flex items-center gap-0.5"
                  >
                    Atlassian API Tokens
                    <ExternalLink className="h-3 w-3" />
                  </a>
                </p>
              </div>

              <div className="flex items-center gap-2">
                <input
                  id="jira-enabled"
                  type="checkbox"
                  checked={jiraEnabled}
                  onChange={(e) => { setJiraEnabled(e.target.checked); markJiraDirty(); }}
                  className="h-4 w-4 rounded border-input"
                  disabled={isConfigLoading}
                />
                <Label htmlFor="jira-enabled" className="text-xs cursor-pointer">
                  Enable Jira integration
                </Label>
              </div>

              {/* Test result */}
              {testResult && (
                <div
                  className={`text-xs p-2 rounded ${
                    testResult.success
                      ? 'bg-green-50 dark:bg-green-950 text-green-700 dark:text-green-300'
                      : 'bg-red-50 dark:bg-red-950 text-red-700 dark:text-red-300'
                  }`}
                >
                  {testResult.success ? (
                    <span className="flex items-center gap-1">
                      <CheckCircle2 className="h-3 w-3" />
                      Connected as {testResult.user?.displayName}
                    </span>
                  ) : (
                    <span className="flex items-center gap-1">
                      <XCircle className="h-3 w-3" />
                      {testResult.error}
                    </span>
                  )}
                </div>
              )}

              <div className="flex gap-2">
                <Button
                  size="sm"
                  variant="outline"
                  onClick={handleTestJira}
                  disabled={isTesting || !jiraDomain || !jiraEmail || !jiraApiToken}
                >
                  {isTesting ? (
                    <>
                      <Loader2 className="h-3 w-3 mr-1 animate-spin" />
                      Testing...
                    </>
                  ) : (
                    'Test Connection'
                  )}
                </Button>
                {jiraDirty && (
                  <Button
                    size="sm"
                    onClick={handleSaveJiraConfig}
                    disabled={isConfigLoading}
                  >
                    {isConfigLoading ? (
                      <>
                        <Loader2 className="h-3 w-3 mr-1 animate-spin" />
                        Saving...
                      </>
                    ) : (
                      'Save'
                    )}
                  </Button>
                )}
              </div>
            </div>
          </div>

          <Separator />

          {/* Danger Zone */}
          <div className="space-y-4">
            <h3 className="text-sm font-medium text-destructive">Danger Zone</h3>
            <Button
              variant="destructive"
              size="sm"
              onClick={handleDeleteProject}
              disabled={!currentProject}
            >
              <Trash2 className="h-4 w-4 mr-2" />
              Delete Project
            </Button>
            <p className="text-xs text-muted-foreground">
              This will permanently delete the project and all associated tasks and attempts.
            </p>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

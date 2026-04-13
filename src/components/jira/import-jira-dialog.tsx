'use client';

import { useState, useEffect, useCallback } from 'react';
import { Search, Loader2, Download, CheckSquare, Square, AlertCircle } from 'lucide-react';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { ScrollArea } from '@/components/ui/scroll-area';
import { JiraIssueRow } from './jira-issue-item';
import { useJiraStore } from '@/stores/jira-store';
import { useProjectStore } from '@/stores/project-store';
import { useTaskStore } from '@/stores/task-store';

interface ImportJiraDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export function ImportJiraDialog({ open, onOpenChange }: ImportJiraDialogProps) {
  const {
    projects: jiraProjects,
    searchResults,
    searchTotal,
    isSearching,
    searchError,
    isImporting,
    lastImportResult,
    selectedIssueKeys,
    isProjectsLoading,
    fetchProjects,
    searchIssues,
    importIssues,
    toggleIssueSelection,
    selectAllIssues,
    clearSelection,
    clearSearchResults,
  } = useJiraStore();

  const { activeProjectId, selectedProjectIds, projects: localProjects } = useProjectStore();
  const { fetchTasks } = useTaskStore();

  const [searchText, setSearchText] = useState('');
  const [selectedJiraProject, setSelectedJiraProject] = useState<string>('');
  const [statusFilter, setStatusFilter] = useState<string>('open');
  const [targetProjectId, setTargetProjectId] = useState<string>('');
  const [useJql, setUseJql] = useState(false);
  const [jqlQuery, setJqlQuery] = useState('');

  // Fetch Jira projects when dialog opens
  useEffect(() => {
    if (open) {
      fetchProjects();
      clearSearchResults();
      // Default target to active project
      if (activeProjectId) {
        setTargetProjectId(activeProjectId);
      }
    }
  }, [open, fetchProjects, clearSearchResults, activeProjectId]);

  const handleSearch = useCallback(() => {
    if (useJql) {
      if (jqlQuery.trim()) {
        searchIssues({ jql: jqlQuery.trim() });
      }
    } else {
      searchIssues({
        text: searchText.trim() || undefined,
        project: selectedJiraProject && selectedJiraProject !== '__all__' ? selectedJiraProject : undefined,
        status: statusFilter && statusFilter !== '__all__' ? statusFilter : undefined,
      });
    }
  }, [useJql, jqlQuery, searchText, selectedJiraProject, statusFilter, searchIssues]);

  // Search on Enter
  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      handleSearch();
    }
  };

  const handleImport = async () => {
    if (selectedIssueKeys.size === 0 || !targetProjectId) return;

    try {
      const result = await importIssues(Array.from(selectedIssueKeys), targetProjectId);

      // Refresh tasks for currently selected projects (not all)
      if (result.imported.length > 0) {
        await fetchTasks(selectedProjectIds);
      }
    } catch (error) {
      console.error('Import failed:', error);
    }
  };

  const handleClose = () => {
    clearSearchResults();
    setSearchText('');
    setJqlQuery('');
    setSelectedJiraProject('');
    setStatusFilter('open');
    onOpenChange(false);
  };

  const allSelected = searchResults.length > 0 && selectedIssueKeys.size === searchResults.length;

  return (
    <Dialog open={open} onOpenChange={handleClose}>
      <DialogContent className="sm:max-w-[700px] max-h-[85vh] flex flex-col">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <svg className="h-5 w-5" viewBox="0 0 24 24" fill="none">
              <path d="M12.005 2C6.478 2 2 6.478 2 12.005S6.478 22.01 12.005 22.01 22.01 17.532 22.01 12.005 17.532 2 12.005 2z" fill="#2684FF"/>
              <path d="M11.29 7.94L7.94 11.29a.5.5 0 000 .71l3.35 3.35a.5.5 0 00.71 0l3.35-3.35a.5.5 0 000-.71L11.99 7.94a.5.5 0 00-.7 0z" fill="#fff"/>
            </svg>
            Import from Jira
          </DialogTitle>
          <DialogDescription>
            Search and select Jira issues to import into your Kanban board.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4 flex-1 overflow-hidden flex flex-col">
          {/* Search controls */}
          <div className="space-y-3">
            {/* Toggle JQL mode */}
            <div className="flex items-center gap-2">
              <input
                id="use-jql"
                type="checkbox"
                checked={useJql}
                onChange={(e) => setUseJql(e.target.checked)}
                className="h-3.5 w-3.5 rounded border-input"
              />
              <Label htmlFor="use-jql" className="text-xs cursor-pointer text-muted-foreground">
                Use JQL (advanced)
              </Label>
            </div>

            {useJql ? (
              /* JQL input */
              <div className="flex gap-2">
                <Input
                  placeholder='project = MYPROJ AND status != Done ORDER BY updated DESC'
                  value={jqlQuery}
                  onChange={(e) => setJqlQuery(e.target.value)}
                  onKeyDown={handleKeyDown}
                  className="text-sm font-mono"
                  disabled={isSearching}
                />
                <Button
                  size="sm"
                  onClick={handleSearch}
                  disabled={isSearching || !jqlQuery.trim()}
                >
                  {isSearching ? <Loader2 className="h-4 w-4 animate-spin" /> : <Search className="h-4 w-4" />}
                </Button>
              </div>
            ) : (
              /* Simple search */
              <div className="flex gap-2">
                <div className="flex-1">
                  <Input
                    placeholder="Search issues..."
                    value={searchText}
                    onChange={(e) => setSearchText(e.target.value)}
                    onKeyDown={handleKeyDown}
                    className="text-sm"
                    disabled={isSearching}
                  />
                </div>

                <Select
                  value={selectedJiraProject}
                  onValueChange={setSelectedJiraProject}
                  disabled={isProjectsLoading || isSearching}
                >
                  <SelectTrigger className="w-36 text-sm">
                    <SelectValue placeholder="All projects" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="__all__">All projects</SelectItem>
                    {jiraProjects.map((p) => (
                      <SelectItem key={p.key} value={p.key}>
                        {p.key} - {p.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>

                <Select value={statusFilter} onValueChange={setStatusFilter} disabled={isSearching}>
                  <SelectTrigger className="w-28 text-sm">
                    <SelectValue placeholder="Status" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="open">Open</SelectItem>
                    <SelectItem value="__all__">All</SelectItem>
                    <SelectItem value="To Do">To Do</SelectItem>
                    <SelectItem value="In Progress">In Progress</SelectItem>
                    <SelectItem value="Done">Done</SelectItem>
                  </SelectContent>
                </Select>

                <Button
                  size="sm"
                  onClick={handleSearch}
                  disabled={isSearching}
                >
                  {isSearching ? <Loader2 className="h-4 w-4 animate-spin" /> : <Search className="h-4 w-4" />}
                </Button>
              </div>
            )}
          </div>

          {/* Search error */}
          {searchError && (
            <div className="text-xs text-red-600 dark:text-red-400 flex items-center gap-1 p-2 bg-red-50 dark:bg-red-950 rounded">
              <AlertCircle className="h-3 w-3 shrink-0" />
              {searchError}
            </div>
          )}

          {/* Results header */}
          {searchResults.length > 0 && (
            <div className="flex items-center justify-between text-xs text-muted-foreground">
              <span>
                {searchTotal} issue{searchTotal !== 1 ? 's' : ''} found
                {selectedIssueKeys.size > 0 && ` (${selectedIssueKeys.size} selected)`}
              </span>
              <Button
                size="sm"
                variant="ghost"
                className="h-6 text-xs"
                onClick={allSelected ? clearSelection : selectAllIssues}
              >
                {allSelected ? (
                  <>
                    <Square className="h-3 w-3 mr-1" />
                    Deselect all
                  </>
                ) : (
                  <>
                    <CheckSquare className="h-3 w-3 mr-1" />
                    Select all
                  </>
                )}
              </Button>
            </div>
          )}

          {/* Results list */}
          <ScrollArea className="flex-1 -mx-1 px-1" style={{ maxHeight: '350px' }}>
            <div className="space-y-1">
              {isSearching && searchResults.length === 0 && (
                <div className="flex items-center justify-center py-8 text-muted-foreground">
                  <Loader2 className="h-5 w-5 animate-spin mr-2" />
                  Searching Jira...
                </div>
              )}

              {!isSearching && searchResults.length === 0 && !searchError && (
                <div className="text-center py-8 text-sm text-muted-foreground">
                  Search for Jira issues to import
                </div>
              )}

              {searchResults.map((issue) => (
                <JiraIssueRow
                  key={issue.key}
                  issue={issue}
                  selected={selectedIssueKeys.has(issue.key)}
                  onToggle={toggleIssueSelection}
                />
              ))}
            </div>
          </ScrollArea>

          {/* Import result */}
          {lastImportResult && (
            <div className="text-xs p-2 rounded bg-muted">
              {lastImportResult.imported.length > 0 && (
                <p className="text-green-600 dark:text-green-400">
                  Imported {lastImportResult.imported.length} issue{lastImportResult.imported.length !== 1 ? 's' : ''}
                </p>
              )}
              {lastImportResult.skipped.length > 0 && (
                <p className="text-yellow-600 dark:text-yellow-400">
                  Skipped {lastImportResult.skipped.length} (already imported)
                </p>
              )}
              {lastImportResult.errors.length > 0 && (
                <p className="text-red-600 dark:text-red-400">
                  {lastImportResult.errors.length} error{lastImportResult.errors.length !== 1 ? 's' : ''}
                </p>
              )}
            </div>
          )}

          {/* Import controls */}
          <div className="flex items-center gap-3 pt-2 border-t">
            <div className="flex-1">
              <Label className="text-xs text-muted-foreground mb-1 block">Import to project:</Label>
              <Select value={targetProjectId} onValueChange={setTargetProjectId}>
                <SelectTrigger className="w-full text-sm">
                  <SelectValue placeholder="Select project..." />
                </SelectTrigger>
                <SelectContent>
                  {localProjects.map((p) => (
                    <SelectItem key={p.id} value={p.id}>
                      {p.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="flex gap-2 items-end">
              <Button variant="outline" size="sm" onClick={handleClose}>
                Close
              </Button>
              <Button
                size="sm"
                onClick={handleImport}
                disabled={isImporting || selectedIssueKeys.size === 0 || !targetProjectId}
              >
                {isImporting ? (
                  <>
                    <Loader2 className="h-4 w-4 mr-1 animate-spin" />
                    Importing...
                  </>
                ) : (
                  <>
                    <Download className="h-4 w-4 mr-1" />
                    Import {selectedIssueKeys.size > 0 ? `(${selectedIssueKeys.size})` : ''}
                  </>
                )}
              </Button>
            </div>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

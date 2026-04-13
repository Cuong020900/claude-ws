'use client';

import { ExternalLink, Paperclip } from 'lucide-react';
import { Checkbox } from '@/components/ui/checkbox';
import type { JiraIssueItem } from '@/stores/jira-store';

interface JiraIssueRowProps {
  issue: JiraIssueItem;
  selected: boolean;
  onToggle: (key: string) => void;
}

// Map Jira status category to color classes
function getStatusColor(categoryKey: string, colorName: string): string {
  switch (categoryKey) {
    case 'new':
      return 'bg-gray-100 text-gray-700 dark:bg-gray-800 dark:text-gray-300';
    case 'indeterminate':
      return 'bg-blue-100 text-blue-700 dark:bg-blue-900 dark:text-blue-300';
    case 'done':
      return 'bg-green-100 text-green-700 dark:bg-green-900 dark:text-green-300';
    default:
      if (colorName === 'yellow') return 'bg-yellow-100 text-yellow-700 dark:bg-yellow-900 dark:text-yellow-300';
      return 'bg-gray-100 text-gray-700 dark:bg-gray-800 dark:text-gray-300';
  }
}

// Map Jira priority to emoji
function getPriorityIcon(name: string): string {
  switch (name.toLowerCase()) {
    case 'highest':
    case 'blocker':
      return '\u2B06\uFE0F'; // up arrow
    case 'high':
    case 'critical':
      return '\uD83D\uDD3A'; // up triangle
    case 'medium':
      return '\u25B6\uFE0F'; // right triangle
    case 'low':
      return '\uD83D\uDD3B'; // down triangle
    case 'lowest':
    case 'trivial':
      return '\u2B07\uFE0F'; // down arrow
    default:
      return '\u25B6\uFE0F';
  }
}

export function JiraIssueRow({ issue, selected, onToggle }: JiraIssueRowProps) {
  return (
    <div
      className={`flex items-center gap-3 p-2 rounded-md border cursor-pointer transition-colors
        ${selected ? 'bg-primary/5 border-primary/30' : 'hover:bg-muted border-transparent'}`}
      onClick={() => onToggle(issue.key)}
    >
      <Checkbox
        checked={selected}
        onCheckedChange={() => onToggle(issue.key)}
        onClick={(e) => e.stopPropagation()}
        className="shrink-0"
      />

      {/* Issue type icon */}
      {issue.issueType.iconUrl && (
        <img
          src={issue.issueType.iconUrl}
          alt={issue.issueType.name}
          title={issue.issueType.name}
          className="h-4 w-4 shrink-0"
        />
      )}

      {/* Key */}
      <span className="text-xs font-mono text-muted-foreground shrink-0 w-24 truncate">
        {issue.key}
      </span>

      {/* Summary */}
      <span className="text-sm flex-1 truncate">{issue.summary}</span>

      {/* Priority */}
      <span className="shrink-0 text-xs" title={`Priority: ${issue.priority.name}`}>
        {getPriorityIcon(issue.priority.name)}
      </span>

      {/* Status badge */}
      <span
        className={`text-xs px-1.5 py-0.5 rounded-sm shrink-0 ${getStatusColor(
          issue.status.categoryKey,
          issue.status.colorName
        )}`}
      >
        {issue.status.name}
      </span>

      {/* Attachment count */}
      {issue.attachmentCount > 0 && (
        <span
          className="shrink-0 flex items-center gap-0.5 text-xs text-muted-foreground"
          title={`${issue.attachmentCount} attachment${issue.attachmentCount !== 1 ? 's' : ''}`}
        >
          <Paperclip className="h-3 w-3" />
          {issue.attachmentCount}
        </span>
      )}

      {/* Assignee */}
      {issue.assignee ? (
        <span
          className="shrink-0 flex items-center gap-1"
          title={issue.assignee.displayName}
        >
          {issue.assignee.avatarUrl ? (
            <img
              src={issue.assignee.avatarUrl}
              alt={issue.assignee.displayName}
              className="h-5 w-5 rounded-full"
            />
          ) : (
            <span className="h-5 w-5 rounded-full bg-muted flex items-center justify-center text-[10px] font-medium">
              {issue.assignee.displayName.charAt(0)}
            </span>
          )}
        </span>
      ) : (
        <span className="shrink-0 h-5 w-5" />
      )}

      {/* External link */}
      <a
        href={issue.url}
        target="_blank"
        rel="noopener noreferrer"
        onClick={(e) => e.stopPropagation()}
        className="shrink-0 text-muted-foreground hover:text-primary"
        title="Open in Jira"
      >
        <ExternalLink className="h-3.5 w-3.5" />
      </a>
    </div>
  );
}

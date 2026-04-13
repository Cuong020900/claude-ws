/**
 * Jira Cloud REST API v3 client
 * Handles authentication and API calls to Jira Cloud
 */

export interface JiraConfig {
  domain: string;   // e.g. "mycompany" (without .atlassian.net)
  email: string;
  apiToken: string;
  defaultProject?: string;
  enabled: boolean;
}

export interface JiraUser {
  accountId: string;
  displayName: string;
  emailAddress?: string;
  avatarUrls: Record<string, string>;
  active: boolean;
}

export interface JiraStatus {
  id: string;
  name: string;
  statusCategory: {
    id: number;
    key: string;
    name: string;
    colorName: string;
  };
}

export interface JiraPriority {
  id: string;
  name: string;
  iconUrl: string;
}

export interface JiraIssueType {
  id: string;
  name: string;
  iconUrl: string;
  subtask: boolean;
}

export interface JiraProject {
  id: string;
  key: string;
  name: string;
  avatarUrls: Record<string, string>;
  projectTypeKey: string;
}

export interface JiraAttachment {
  id: string;
  filename: string;
  mimeType: string;
  size: number;
  content: string; // URL to download content
  self: string;
}

export interface JiraIssue {
  id: string;
  key: string;
  self: string;
  fields: {
    summary: string;
    description: unknown; // ADF format
    status: JiraStatus;
    priority: JiraPriority;
    issuetype: JiraIssueType;
    assignee: JiraUser | null;
    labels: string[];
    attachment: JiraAttachment[];
    created: string;
    updated: string;
  };
}

export interface JiraSearchResult {
  issues: JiraIssue[];
  nextPageToken: string | null;
  isLast: boolean;
  // Legacy fields (kept for internal convenience)
  total?: number;
}

/**
 * Context for ADF to Markdown conversion, carrying attachment metadata
 */
interface AdfConvertContext {
  /** Map of attachment filename → attachment ID for building proxy URLs */
  attachmentMap: Map<string, string>;
  /** Current nesting level for ordered lists */
  orderedListCounter: number;
  /** Current indent level for nested lists */
  indent: string;
}

/**
 * Apply text marks (bold, italic, code, link, etc.) around text
 */
function applyMarks(text: string, marks: unknown[] | undefined): string {
  if (!marks || !Array.isArray(marks)) return text;

  let result = text;
  for (const mark of marks) {
    const m = mark as Record<string, unknown>;
    switch (m.type) {
      case 'strong':
        result = `**${result}**`;
        break;
      case 'em':
        result = `*${result}*`;
        break;
      case 'strike':
        result = `~~${result}~~`;
        break;
      case 'code':
        result = `\`${result}\``;
        break;
      case 'link': {
        const href = (m.attrs as Record<string, unknown>)?.href as string;
        if (href) result = `[${result}](${href})`;
        break;
      }
      case 'subsup': {
        const subType = (m.attrs as Record<string, unknown>)?.type;
        if (subType === 'sub') result = `~${result}~`;
        else if (subType === 'sup') result = `^${result}^`;
        break;
      }
    }
  }
  return result;
}

/**
 * Convert Jira ADF (Atlassian Document Format) to Markdown
 */
function adfToMarkdown(adf: unknown, ctx: AdfConvertContext): string {
  if (!adf || typeof adf !== 'object') return '';

  const node = adf as Record<string, unknown>;
  const type = node.type as string | undefined;
  const attrs = node.attrs as Record<string, unknown> | undefined;
  const marks = node.marks as unknown[] | undefined;
  const content = node.content as unknown[] | undefined;

  // === Leaf nodes ===

  if (type === 'text' && typeof node.text === 'string') {
    return applyMarks(node.text, marks);
  }

  if (type === 'mention') {
    const text = (attrs?.text as string) || 'user';
    return `**@${text}**`;
  }

  if (type === 'emoji') {
    // Try to use the text representation directly (actual emoji char)
    const text = attrs?.text as string;
    if (text) return text;
    const shortName = attrs?.shortName as string;
    return shortName || '';
  }

  if (type === 'hardBreak') {
    return '  \n'; // Markdown line break (two spaces + newline)
  }

  if (type === 'inlineCard') {
    const url = attrs?.url as string;
    return url ? `[${url}](${url})` : '';
  }

  if (type === 'rule') {
    return '\n---\n\n';
  }

  // Media node — render as image via proxy or link for non-images
  if (type === 'media') {
    const alt = (attrs?.alt as string) || '';

    // Try to find attachment ID by filename match
    const attachmentId = alt ? ctx.attachmentMap.get(alt) : undefined;

    if (attachmentId) {
      // Check if it's an image by extension
      const isImage = /\.(png|jpg|jpeg|gif|webp|svg|bmp)$/i.test(alt);
      if (isImage) {
        return `![${alt}](/api/jira/attachment/${attachmentId})`;
      }
      // Non-image file: render as download link
      return `[${alt}](/api/jira/attachment/${attachmentId}?filename=${encodeURIComponent(alt)})`;
    }

    // No match found — skip silently (don't show [Attachment])
    return '';
  }

  // === Container nodes ===

  if (!content || !Array.isArray(content)) return '';

  // Process children with context
  const childResults = content.map((child: unknown) => adfToMarkdown(child, ctx));

  switch (type) {
    case 'doc':
      return childResults.join('');

    case 'paragraph':
      return childResults.join('') + '\n\n';

    case 'heading': {
      const level = (attrs?.level as number) || 1;
      const prefix = '#'.repeat(Math.min(level, 6));
      return `${prefix} ${childResults.join('')}\n\n`;
    }

    case 'bulletList':
      return childResults.join('') + '\n';

    case 'orderedList': {
      // Process children with counter
      let counter = 1;
      const parts: string[] = [];
      for (const child of content) {
        const childNode = child as Record<string, unknown>;
        if (childNode.type === 'listItem') {
          const oldIndent = ctx.indent;
          const itemContent = adfToMarkdown(child, { ...ctx, indent: ctx.indent + '   ', orderedListCounter: counter });
          ctx.indent = oldIndent;
          // Replace the leading "- " with "N. "
          parts.push(itemContent.replace(/^(\s*)- /, `$1${counter}. `));
          counter++;
        } else {
          parts.push(adfToMarkdown(child, ctx));
        }
      }
      return parts.join('') + '\n';
    }

    case 'listItem': {
      const inner = childResults.join('').trim();
      // Handle multi-paragraph list items
      const lines = inner.split('\n').filter(Boolean);
      if (lines.length <= 1) {
        return `${ctx.indent}- ${inner}\n`;
      }
      return `${ctx.indent}- ${lines[0]}\n${lines.slice(1).map(l => `${ctx.indent}  ${l}`).join('\n')}\n`;
    }

    case 'blockquote': {
      const inner = childResults.join('').trim();
      return inner.split('\n').map(line => `> ${line}`).join('\n') + '\n\n';
    }

    case 'codeBlock': {
      const lang = (attrs?.language as string) || '';
      const inner = childResults.join('');
      return `\`\`\`${lang}\n${inner}\n\`\`\`\n\n`;
    }

    case 'mediaSingle':
    case 'mediaGroup':
      return childResults.join('') + '\n\n';

    // Table handling
    case 'table': {
      const rows = content.map((child: unknown) => adfToMarkdown(child, ctx));
      // Insert header separator after first row
      if (rows.length > 0) {
        const firstRow = rows[0];
        const colCount = (firstRow.match(/\|/g) || []).length - 1;
        const separator = '|' + ' --- |'.repeat(Math.max(colCount, 1)) + '\n';
        return rows[0] + separator + rows.slice(1).join('') + '\n';
      }
      return rows.join('') + '\n';
    }

    case 'tableRow':
      return '| ' + childResults.map(c => c.trim()).join(' | ') + ' |\n';

    case 'tableCell':
    case 'tableHeader':
      return childResults.join('').trim().replace(/\n/g, ' ');

    default:
      return childResults.join('');
  }
}

/**
 * Build an attachment map from filename → attachment ID
 */
function buildAttachmentMap(attachments: JiraAttachment[]): Map<string, string> {
  const map = new Map<string, string>();
  for (const a of attachments) {
    map.set(a.filename, a.id);
  }
  return map;
}

/**
 * Format bytes into human-readable file size
 */
function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export class JiraClient {
  private baseUrl: string;
  private authHeader: string;

  constructor(config: JiraConfig) {
    // Support both "mycompany" and "mycompany.atlassian.net" formats
    const domain = config.domain.replace(/\.atlassian\.net$/, '');
    this.baseUrl = `https://${domain}.atlassian.net`;
    this.authHeader = 'Basic ' + Buffer.from(`${config.email}:${config.apiToken}`).toString('base64');
  }

  private async request<T>(path: string, options: RequestInit = {}): Promise<T> {
    const url = `${this.baseUrl}${path}`;
    const response = await fetch(url, {
      ...options,
      headers: {
        'Authorization': this.authHeader,
        'Content-Type': 'application/json',
        'Accept': 'application/json',
        ...options.headers,
      },
    });

    if (!response.ok) {
      const errorBody = await response.text().catch(() => '');
      throw new JiraApiError(
        `Jira API error: ${response.status} ${response.statusText}`,
        response.status,
        errorBody
      );
    }

    return response.json() as Promise<T>;
  }

  /**
   * Test connection - get current user info
   */
  async getMyself(): Promise<JiraUser> {
    return this.request<JiraUser>('/rest/api/3/myself');
  }

  /**
   * List all accessible Jira projects
   */
  async getProjects(): Promise<JiraProject[]> {
    return this.request<JiraProject[]>('/rest/api/3/project?orderBy=name&expand=description');
  }

  /**
   * Search issues using JQL (enhanced search endpoint)
   * Uses /rest/api/3/search/jql (replaces deprecated /rest/api/3/search)
   */
  async searchIssues(jql: string, maxResults = 50, nextPageToken?: string): Promise<JiraSearchResult> {
    return this.request<JiraSearchResult>('/rest/api/3/search/jql', {
      method: 'POST',
      body: JSON.stringify({
        jql,
        maxResults,
        ...(nextPageToken ? { nextPageToken } : {}),
        fields: [
          'summary',
          'status',
          'priority',
          'issuetype',
          'assignee',
          'labels',
          'description',
          'attachment',
          'created',
          'updated',
        ],
      }),
    });
  }

  /**
   * Get a single issue by key
   */
  async getIssue(issueKey: string): Promise<JiraIssue> {
    return this.request<JiraIssue>(
      `/rest/api/3/issue/${encodeURIComponent(issueKey)}?fields=summary,status,priority,issuetype,assignee,labels,description,attachment,created,updated`
    );
  }

  /**
   * Build the browser URL for a Jira issue
   */
  getIssueUrl(issueKey: string): string {
    return `${this.baseUrl}/browse/${issueKey}`;
  }

  /**
   * Convert a Jira issue to a format suitable for creating a local task
   */
  static issueToTaskData(issue: JiraIssue, jiraBaseUrl: string): {
    title: string;
    description: string;
    jiraKey: string;
    jiraUrl: string;
    jiraStatus: string;
    jiraPriority: string;
  } {
    const attachments = issue.fields.attachment || [];
    const attachmentMap = buildAttachmentMap(attachments);
    const ctx: AdfConvertContext = {
      attachmentMap,
      orderedListCounter: 0,
      indent: '',
    };

    let description = adfToMarkdown(issue.fields.description, ctx).trim();
    const domain = jiraBaseUrl.replace(/^https?:\/\//, '').replace(/\.atlassian\.net.*$/, '');

    // Append non-embedded attachments (those not referenced inline as images)
    // Only list attachments that weren't embedded in the description
    const nonImageAttachments = attachments.filter(
      (a) => !a.mimeType.startsWith('image/')
    );
    if (nonImageAttachments.length > 0) {
      const attachList = nonImageAttachments
        .map((a) => {
          const params = new URLSearchParams({
            filename: a.filename,
            size: String(a.size),
            mime: a.mimeType, // passed for future use (e.g. preview type hints)
          });
          return `[${a.filename}](/api/jira/attachment/${a.id}?${params})`;
        })
        .join('\n\n');
      description = description
        ? `${description}\n\n---\n\n**Attachments:**\n\n${attachList}`
        : `**Attachments:**\n\n${attachList}`;
    }

    return {
      title: `[${issue.key}] ${issue.fields.summary}`,
      description: description || issue.fields.summary,
      jiraKey: issue.key,
      jiraUrl: `https://${domain}.atlassian.net/browse/${issue.key}`,
      jiraStatus: issue.fields.status?.name || 'Unknown',
      jiraPriority: issue.fields.priority?.name || 'Medium',
    };
  }
}

export class JiraApiError extends Error {
  constructor(
    message: string,
    public statusCode: number,
    public responseBody: string
  ) {
    super(message);
    this.name = 'JiraApiError';
  }
}

'use client';

import { useState, useEffect, useCallback } from 'react';
import { Loader2, Download, FileText, Image as ImageIcon, FileCode, File } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
  DialogDescription,
} from '@/components/ui/dialog';
import { MarkdownContent } from '@/components/claude/message-block';

interface AttachmentPreviewModalProps {
  url: string;
  filename: string;
  isOpen: boolean;
  onClose: () => void;
}

type FileType = 'markdown' | 'text' | 'image' | 'pdf' | 'unsupported';

function getFileType(filename: string): FileType {
  const ext = filename.split('.').pop()?.toLowerCase() || '';
  if (['md', 'markdown'].includes(ext)) return 'markdown';
  if ([
    'txt', 'log', 'csv', 'json', 'yml', 'yaml', 'xml', 'env',
    'sh', 'bash', 'ts', 'tsx', 'js', 'jsx', 'py', 'rb', 'go', 'rs',
    'java', 'kt', 'swift', 'c', 'cpp', 'h', 'css', 'scss', 'html',
    'sql', 'toml', 'ini', 'cfg', 'conf',
  ].includes(ext)) return 'text';
  if (['png', 'jpg', 'jpeg', 'gif', 'webp', 'svg', 'bmp', 'ico'].includes(ext)) return 'image';
  if (ext === 'pdf') return 'pdf';
  return 'unsupported';
}

function getFileIcon(type: FileType) {
  switch (type) {
    case 'markdown': return <FileText className="size-4" />;
    case 'text': return <FileCode className="size-4" />;
    case 'image': return <ImageIcon className="size-4" />;
    case 'pdf': return <FileText className="size-4" />;
    default: return <File className="size-4" />;
  }
}

// Map common extensions to code language names for display
function getLanguageLabel(filename: string): string | null {
  const ext = filename.split('.').pop()?.toLowerCase() || '';
  const langMap: Record<string, string> = {
    ts: 'TypeScript', tsx: 'TSX', js: 'JavaScript', jsx: 'JSX',
    py: 'Python', rb: 'Ruby', go: 'Go', rs: 'Rust',
    java: 'Java', kt: 'Kotlin', swift: 'Swift',
    c: 'C', cpp: 'C++', h: 'Header',
    css: 'CSS', scss: 'SCSS', html: 'HTML',
    sql: 'SQL', json: 'JSON', yaml: 'YAML', yml: 'YAML',
    xml: 'XML', toml: 'TOML', ini: 'INI',
    sh: 'Shell', bash: 'Bash',
    csv: 'CSV', log: 'Log', txt: 'Text',
  };
  return langMap[ext] || null;
}

export function AttachmentPreviewModal({
  url,
  filename,
  isOpen,
  onClose,
}: AttachmentPreviewModalProps) {
  const [content, setContent] = useState<string>('');
  const [blobUrl, setBlobUrl] = useState<string>('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const fileType = getFileType(filename);

  const fetchContent = useCallback(async () => {
    setLoading(true);
    setError(null);

    try {
      const res = await fetch(url);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);

      if (fileType === 'image' || fileType === 'pdf') {
        const blob = await res.blob();
        const objectUrl = URL.createObjectURL(blob);
        setBlobUrl(objectUrl);
      } else if (fileType === 'markdown' || fileType === 'text') {
        const text = await res.text();
        setContent(text);
      } else {
        // Unsupported — just show info
        setContent('');
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to load attachment');
    } finally {
      setLoading(false);
    }
  }, [url, fileType]);

  useEffect(() => {
    if (isOpen) {
      fetchContent();
    }
    return () => {
      if (blobUrl) {
        URL.revokeObjectURL(blobUrl);
        setBlobUrl('');
      }
    };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, fetchContent]);

  const handleDownload = () => {
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
  };

  const renderContent = () => {
    if (loading) {
      return (
        <div className="flex items-center justify-center py-12">
          <Loader2 className="size-8 animate-spin text-muted-foreground" />
        </div>
      );
    }

    if (error) {
      return (
        <div className="flex flex-col items-center justify-center py-12 gap-3">
          <p className="text-sm text-destructive">{error}</p>
          <Button variant="outline" size="sm" onClick={fetchContent}>
            Retry
          </Button>
        </div>
      );
    }

    switch (fileType) {
      case 'markdown':
        return (
          <div className="prose prose-sm dark:prose-invert max-w-none overflow-y-auto max-h-[60vh] p-4">
            <MarkdownContent content={content} />
          </div>
        );

      case 'text': {
        const lang = getLanguageLabel(filename);
        return (
          <div className="overflow-auto max-h-[60vh]">
            {lang && (
              <div className="px-4 py-1.5 bg-muted text-xs text-muted-foreground border-b">
                {lang}
              </div>
            )}
            <pre className="p-4 text-sm font-mono whitespace-pre-wrap break-words leading-relaxed">
              {content}
            </pre>
          </div>
        );
      }

      case 'image':
        return (
          <div className="flex items-center justify-center overflow-auto max-h-[60vh] p-4 bg-muted/30">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={blobUrl}
              alt={filename}
              className="max-w-full max-h-[55vh] object-contain rounded"
            />
          </div>
        );

      case 'pdf':
        return (
          <div className="overflow-hidden max-h-[60vh]">
            <iframe
              src={blobUrl}
              className="w-full h-[60vh] border-0"
              title={filename}
            />
          </div>
        );

      default:
        return (
          <div className="flex flex-col items-center justify-center py-12 gap-3">
            <File className="size-12 text-muted-foreground" />
            <p className="text-sm text-muted-foreground">
              Preview not available for this file type
            </p>
          </div>
        );
    }
  };

  return (
    <Dialog open={isOpen} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-3xl max-h-[85vh] flex flex-col p-0 gap-0 overflow-hidden">
        <DialogHeader className="px-6 pt-6 pb-3 border-b shrink-0">
          <DialogTitle className="flex items-center gap-2 text-base">
            {getFileIcon(fileType)}
            <span className="truncate">{filename}</span>
          </DialogTitle>
          <DialogDescription className="sr-only">
            Preview of attachment {filename}
          </DialogDescription>
        </DialogHeader>

        <div className="flex-1 min-h-0 overflow-hidden">
          {renderContent()}
        </div>

        <DialogFooter className="px-6 py-3 border-t shrink-0">
          <Button variant="outline" size="sm" onClick={handleDownload}>
            <Download className="size-3.5 mr-1.5" />
            Download
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

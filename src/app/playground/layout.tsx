import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'Playground | Claude Workspace',
  description: 'Chat with Claude directly on your projects',
};

export default function PlaygroundLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return <>{children}</>;
}

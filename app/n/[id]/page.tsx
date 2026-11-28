'use client';

import { useParams } from 'next/navigation';
import { Workspace } from '@/components/Workspace';

export default function NotebookPage() {
  const params = useParams<{ id: string }>();
  return <Workspace id={params.id} />;
}

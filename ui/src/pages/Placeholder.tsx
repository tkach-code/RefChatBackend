import { EmptyState } from '@/components/EmptyState';
import { PageHeader } from '@/components/PageHeader';

/** A page whose content is still being built (ui/PLAN.md): its title, and a plain note. */
export function Placeholder({ title, label }: { title: string; label?: string }) {
  return (
    <>
      <PageHeader title={title} label={label} />
      <EmptyState title="This page is still being written" message="It will appear here in a later version of RefChat." />
    </>
  );
}

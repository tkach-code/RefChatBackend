import { Link } from 'react-router';
import { EmptyState } from '@/components/EmptyState';
import { PageHeader } from '@/components/PageHeader';

export function NotFoundPage() {
  return (
    <>
      <PageHeader title="Page not found" />
      <EmptyState
        title="There is no page at this address"
        message="Check the link, or start again from your notebook."
        action={<Link to="/">Go to Home</Link>}
      />
    </>
  );
}

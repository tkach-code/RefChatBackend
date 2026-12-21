import { useSearchParams } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import { searchPeople } from '@/api/people';
import { EmptyState } from '@/components/EmptyState';
import { ErrorState } from '@/components/ErrorState';
import { LoadingState } from '@/components/LoadingState';
import { PageHeader } from '@/components/PageHeader';
import { PeopleSearchForm } from './PeoplePage';
import { PersonRow } from './PersonRow';
import styles from './People.module.css';

/** People whose username contains the query. The API searches people only, not notes. */
export function SearchPage() {
  const [params] = useSearchParams();
  const q = (params.get('q') ?? '').trim();
  const results = useQuery({ queryKey: ['search', q], queryFn: ({ signal }) => searchPeople(q, signal), enabled: q !== '' });
  return (
    <>
      <PageHeader title="Search" />
      <PeopleSearchForm key={q} initial={q} />
      {q === '' ? (
        <p className={styles.meta}>Type part of a username.</p>
      ) : results.isPending ? (
        <LoadingState label="Searching" />
      ) : results.isError ? (
        <ErrorState error={results.error} onRetry={() => void results.refetch()} />
      ) : results.data.length === 0 ? (
        <EmptyState title={`No one matches “${q}”`} message="Check the spelling, or try fewer letters." />
      ) : (
        <section className={styles.section} aria-labelledby="results-title">
          <h2 id="results-title" className={styles.sectionTitle}>
            {results.data.length === 1 ? '1 person' : `${results.data.length} people`} matching “{q}”
          </h2>
          <ul className={styles.list} aria-labelledby="results-title">
            {results.data.map((person) => (
              <PersonRow key={person._id} person={person} />
            ))}
          </ul>
        </section>
      )}
    </>
  );
}

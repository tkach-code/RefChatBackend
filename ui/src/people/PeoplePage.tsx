import { useState, type FormEvent } from 'react';
import { useLocation, useNavigate } from 'react-router';
import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { fetchPeoplePage, fetchSuggestions, PEOPLE_PAGE_SIZE } from '@/api/people';
import { Button } from '@/components/Button';
import { EmptyState } from '@/components/EmptyState';
import { ErrorState } from '@/components/ErrorState';
import { LoadingState } from '@/components/LoadingState';
import { PageHeader } from '@/components/PageHeader';
import { TextField } from '@/components/TextField';
import { PEOPLE_KEY, SUGGESTIONS_KEY } from './peopleKeys';
import { PersonRow } from './PersonRow';
import styles from './People.module.css';

/** A form that searches people by username, on /search. */
export function PeopleSearchForm({ initial = '' }: { initial?: string }) {
  const navigate = useNavigate();
  const [query, setQuery] = useState(initial);
  const onSubmit = (event: FormEvent) => {
    event.preventDefault();
    const q = query.trim();
    navigate(q ? `/search?q=${encodeURIComponent(q)}` : '/search');
  };
  return (
    <form role="search" className={styles.searchForm} onSubmit={onSubmit}>
      <TextField label="Find people by username" type="search" value={query} onChange={(event) => setQuery(event.target.value)} />
      <Button type="submit" variant="secondary" icon="search">
        Search
      </Button>
    </form>
  );
}

/** Suggestions and everyone the user may see, 12 at a time. */
export function PeoplePage() {
  const location = useLocation();
  const notice = (location.state as { notice?: string } | null)?.notice;
  const suggestions = useQuery({ queryKey: SUGGESTIONS_KEY, queryFn: ({ signal }) => fetchSuggestions(signal), staleTime: 5 * 60_000 });
  const people = useInfiniteQuery({
    queryKey: PEOPLE_KEY,
    queryFn: ({ pageParam, signal }) => fetchPeoplePage(pageParam, signal),
    initialPageParam: 1,
    getNextPageParam: (last, pages) =>
      pages.length * PEOPLE_PAGE_SIZE < last.totalUsers && last.users.length > 0 ? pages.length + 1 : undefined
  });
  const everyone = people.data?.pages.flatMap((page) => page.users) ?? [];

  return (
    <>
      <PageHeader title="People" />
      {notice && (
        <p className={styles.notice} role="status">
          {notice}
        </p>
      )}
      <PeopleSearchForm />

      {suggestions.data && suggestions.data.length > 0 && (
        <section className={styles.section} aria-labelledby="suggestions-title">
          <h2 id="suggestions-title" className={styles.sectionTitle}>
            People you might follow
          </h2>
          <ul className={styles.list} aria-labelledby="suggestions-title">
            {suggestions.data.map((person) => (
              <PersonRow key={person._id} person={person} />
            ))}
          </ul>
        </section>
      )}

      <section className={styles.section} aria-labelledby="everyone-title">
        <h2 id="everyone-title" className={styles.sectionTitle}>
          Everyone
        </h2>
        {people.isPending ? (
          <LoadingState label="Loading people" />
        ) : people.isError && everyone.length === 0 ? (
          <ErrorState error={people.error} onRetry={() => void people.refetch()} />
        ) : everyone.length === 0 ? (
          <EmptyState title="No one else is here yet" message="Invite a friend to start a notebook." />
        ) : (
          <>
            <ul className={styles.list} aria-labelledby="everyone-title">
              {everyone.map((person) => (
                <PersonRow key={person._id} person={person} />
              ))}
            </ul>
            {people.hasNextPage && (
              <div className={styles.more}>
                <Button variant="secondary" busy={people.isFetchingNextPage} onClick={() => void people.fetchNextPage()}>
                  Load more people
                </Button>
              </div>
            )}
          </>
        )}
      </section>
    </>
  );
}

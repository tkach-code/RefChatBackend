import { Link } from 'react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { fetchSuggestions } from '@/api/people';
import type { PersonSummary } from '@/api/types';
import { profilePath, SUGGESTIONS_KEY } from './peopleKeys';
import { PresenceAvatar } from './PersonRow';
import { rememberPerson, useFollowing, useOnline } from './usePeople';
import styles from './Rail.module.css';

/** The desktop rail: people you follow who are online now, and people you might follow. */
export function Rail() {
  const online = useOnline();
  const following = useFollowing();
  const suggestions = useQuery({ queryKey: SUGGESTIONS_KEY, queryFn: ({ signal }) => fetchSuggestions(signal), staleTime: 5 * 60_000 });
  const onlineNow = (following.data ?? []).filter((person) => online.has(`${person._id}`));
  return (
    <aside className={styles.rail} aria-label="People">
      <section aria-labelledby="rail-online">
        <h2 id="rail-online" className={styles.title}>
          Online now
        </h2>
        {onlineNow.length === 0 ? (
          <p className={styles.empty}>No one you follow is online.</p>
        ) : (
          <ul className={styles.list} aria-labelledby="rail-online">
            {onlineNow.map((person) => (
              <RailPerson key={person._id} person={person} online />
            ))}
          </ul>
        )}
      </section>
      {suggestions.data && suggestions.data.length > 0 && (
        <section aria-labelledby="rail-suggestions">
          <h2 id="rail-suggestions" className={styles.title}>
            People to follow
          </h2>
          <ul className={styles.list} aria-labelledby="rail-suggestions">
            {suggestions.data.slice(0, 4).map((person) => (
              <RailPerson key={person._id} person={person} online={online.has(`${person._id}`)} />
            ))}
          </ul>
          <Link to="/people">See everyone</Link>
        </section>
      )}
    </aside>
  );
}

function RailPerson({ person, online }: { person: PersonSummary; online: boolean }) {
  const queryClient = useQueryClient();
  return (
    <li className={styles.person}>
      <PresenceAvatar person={person} size={28} online={online} />
      <Link
        to={profilePath(person.username)}
        aria-label={online ? `${person.username}, online` : undefined}
        onClick={() => rememberPerson(queryClient, person)}
      >
        {person.username}
      </Link>
    </li>
  );
}

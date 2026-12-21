import { useState } from 'react';
import { Link, NavLink, Navigate, Outlet, useOutletContext, useParams } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import { fetchFollowers, fetchUserImages, fetchUserPosts } from '@/api/people';
import type { PublicUser, UserImage } from '@/api/types';
import { Dialog } from '@/components/Dialog';
import { EmptyState } from '@/components/EmptyState';
import { ErrorState } from '@/components/ErrorState';
import { LoadingState } from '@/components/LoadingState';
import { mediaUrl } from '@/config';
import { useDocumentTitle } from '@/hooks/useDocumentTitle';
import { Note } from '@/notes/Note';
import { useCurrentUser } from '@/session/sessionContext';
import { followersKey, profilePath, userImagesKey, userPostsKey } from './peopleKeys';
import { PersonRow } from './PersonRow';
import { ProfileHeader } from './ProfileHeader';
import { useFollowing, usePerson } from './usePeople';
import peopleStyles from './People.module.css';
import styles from './Profile.module.css';

const useProfileUser = () => useOutletContext<PublicUser>();

/** /people/:username: the cover, the section links and the section. */
export function ProfileLayout() {
  const { username = '' } = useParams();
  const me = useCurrentUser();
  const person = usePerson(username);
  useDocumentTitle(person.user?.username ?? username);

  if (person.isPending) {
    return <LoadingState label="Loading the profile" />;
  }
  if (person.notFound) {
    // Missing and blocked look the same: a block is never revealed.
    return (
      <EmptyState
        title="This person isn’t available"
        message="There’s no one with that name you can see."
        action={<Link to="/people">Find people</Link>}
      />
    );
  }
  if (person.error || !person.user) {
    return <ErrorState error={person.error} onRetry={person.retry} />;
  }
  const user = person.user;
  const base = profilePath(user.username);
  const isMe = `${user._id}` === me._id;
  return (
    <>
      <ProfileHeader user={user} />
      <nav className={styles.tabs} aria-label="Profile sections">
        <NavLink className={styles.tab} to={base} end>
          Notes
        </NavLink>
        <NavLink className={styles.tab} to={`${base}/photos`}>
          Photos
        </NavLink>
        <NavLink className={styles.tab} to={`${base}/followers`}>
          Followers
        </NavLink>
        {isMe && (
          <NavLink className={styles.tab} to={`${base}/following`}>
            Following
          </NavLink>
        )}
      </nav>
      <Outlet context={user} />
    </>
  );
}

export function ProfileNotes() {
  const user = useProfileUser();
  const notes = useQuery({ queryKey: userPostsKey(`${user._id}`), queryFn: ({ signal }) => fetchUserPosts(user, signal) });
  if (notes.isPending) {
    return <LoadingState label="Loading notes" />;
  }
  if (notes.isError) {
    return <ErrorState error={notes.error} onRetry={() => void notes.refetch()} />;
  }
  if (notes.data.length === 0) {
    return <EmptyState title="No notes yet" message={`${user.username} hasn’t written anything you can see.`} />;
  }
  return (
    <ol className={styles.notes} aria-label={`Notes by ${user.username}`}>
      {notes.data.map((post) => (
        <li key={post._id}>
          <Note post={post} />
        </li>
      ))}
    </ol>
  );
}

export function ProfilePhotos() {
  const user = useProfileUser();
  const images = useQuery({ queryKey: userImagesKey(`${user._id}`), queryFn: ({ signal }) => fetchUserImages(`${user._id}`, signal) });
  const [open, setOpen] = useState<UserImage | null>(null);
  if (images.isPending) {
    return <LoadingState label="Loading photos" />;
  }
  if (images.isError) {
    return <ErrorState error={images.error} onRetry={() => void images.refetch()} />;
  }
  const photos = images.data.filter((image) => image.imgId);
  if (photos.length === 0) {
    return <EmptyState title="No photos yet" message={`Photos ${user.username} shares in notes appear here.`} />;
  }
  return (
    <>
      <ul className={styles.photos} aria-label={`Photos by ${user.username}`}>
        {photos.map((image, index) => (
          <li key={image._id}>
            <button
              type="button"
              className={styles.photo}
              onClick={() => setOpen(image)}
              aria-label={`Photo ${index + 1} by ${user.username}, open full size`}
            >
              <img src={mediaUrl(image.imgId, image.imgVersion)} alt="" loading="lazy" decoding="async" />
            </button>
          </li>
        ))}
      </ul>
      <Dialog open={!!open} title={`Photo by ${user.username}`} onClose={() => setOpen(null)}>
        {open && (
          <div className={styles.viewer}>
            <img src={mediaUrl(open.imgId, open.imgVersion)} alt={`Photo shared by ${user.username}`} />
            {open.postId && <Link to={`/notes/${open.postId}`}>Open the note</Link>}
          </div>
        )}
      </Dialog>
    </>
  );
}

export function ProfileFollowers() {
  const user = useProfileUser();
  const followers = useQuery({ queryKey: followersKey(`${user._id}`), queryFn: ({ signal }) => fetchFollowers(`${user._id}`, signal) });
  if (followers.isPending) {
    return <LoadingState label="Loading followers" />;
  }
  if (followers.isError) {
    return <ErrorState error={followers.error} onRetry={() => void followers.refetch()} />;
  }
  if (followers.data.length === 0) {
    return <EmptyState title="No followers yet" />;
  }
  return (
    <ul className={peopleStyles.list} aria-label={`Followers of ${user.username}`}>
      {followers.data.map((person) => (
        <PersonRow key={person._id} person={{ ...person, postsCount: person.postCount }} />
      ))}
    </ul>
  );
}

/** Only for the current user: the API lists whom the current user follows, nobody else's. */
export function ProfileFollowing() {
  const user = useProfileUser();
  const me = useCurrentUser();
  const following = useFollowing();
  if (`${user._id}` !== me._id) {
    return <Navigate to={profilePath(user.username)} replace />;
  }
  if (following.isPending) {
    return <LoadingState label="Loading" />;
  }
  if (following.isError) {
    return <ErrorState error={following.error} onRetry={() => void following.refetch()} />;
  }
  if (following.data.length === 0) {
    return <EmptyState title="You don’t follow anyone yet" action={<Link to="/people">Find people</Link>} />;
  }
  return (
    <ul className={peopleStyles.list} aria-label="People you follow">
      {following.data.map((person) => (
        <PersonRow key={person._id} person={{ ...person, postsCount: person.postCount }} />
      ))}
    </ul>
  );
}

/** /following: the current user's Following section. */
export function FollowingRedirect() {
  const me = useCurrentUser();
  return <Navigate to={`${profilePath(me.username)}/following`} replace />;
}

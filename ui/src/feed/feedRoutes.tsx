import { Link } from 'react-router';
import { todayLabel } from '@/utils/dates';
import { NoteComposer } from '@/notes/NoteComposer';
import { FeedPage } from './FeedPage';

export function HomePage() {
  return (
    <FeedPage
      kind="all"
      title="Home"
      label={todayLabel()}
      intro={<NoteComposer compact />}
      empty={{
        title: 'Your notebook is empty',
        message: 'Write your first note, or find people to follow.',
        action: <Link to="/notes/new">Write a note</Link>
      }}
    />
  );
}

export function PhotosPage() {
  return <FeedPage kind="images" title="Photos" empty={{ title: 'No photos yet', message: 'Notes with a photo or GIF appear here.' }} />;
}

export function VideosPage() {
  return <FeedPage kind="videos" title="Videos" empty={{ title: 'No videos yet', message: 'Notes with a video appear here.' }} />;
}

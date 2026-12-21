import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { PublicUser, UserImage } from '@/api/types';
import { ONLINE_KEY } from '@/people/peopleKeys';
import { routes } from '@/routes';
import { SESSION_KEY } from '@/session/queryClient';
import { fakeApi, type FakeReply } from '@/test/fetch';
import { testPerson } from '@/test/people';
import { testPost } from '@/test/posts';
import { renderRoutes, testUser } from '@/test/render';

afterEach(() => vi.unstubAllGlobals());

const ana = testPerson({
  quote: 'Rivers and maps',
  work: 'Atlas Co',
  social: { facebook: 'javascript:alert(1)', instagram: 'https://instagram.com/ana', twitter: '', youtube: '' }
});
const ID = ana._id;

function openProfile(path = '/people/ana', replies: Record<string, FakeReply | FakeReply[]> = {}, user: PublicUser = ana) {
  const fetchMock = fakeApi({
    'GET /user/profile/search/ana': {
      body: {
        search: [
          { _id: ID, username: 'Anabel', avatarColor: '', profilePicture: '' },
          { _id: ID, username: 'Ana', avatarColor: '', profilePicture: '' }
        ]
      }
    },
    [`GET /user/profile/${ID}`]: { body: { user } },
    [`GET /user/profile/posts/Ana/${ID}/123456`]: { body: { user, posts: [testPost({ _id: 'p1', post: 'A note by Ana' })] } },
    'GET /user/following': { body: { following: [] } },
    'GET /post/reactions/username/Mira': { body: { reactions: [] } },
    ...replies
  });
  return { ...renderRoutes(routes, { path }), fetchMock };
}

describe('a profile', () => {
  it('is found by its exact username and shows the cover, facts, counts and notes', async () => {
    openProfile();
    expect(await screen.findByRole('heading', { level: 1, name: 'Ana' })).toBeInTheDocument();
    expect(screen.getByText('Rivers and maps')).toBeInTheDocument();
    expect(screen.getByText('Works at Atlas Co')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: '0 followers' })).toHaveAttribute('href', '/people/Ana/followers');
    expect(await screen.findByText('A note by Ana')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Message' })).toHaveAttribute('href', '/chat/Ana');
    // Only web addresses become links.
    const elsewhere = screen.getByRole('list', { name: 'Elsewhere' });
    expect(within(elsewhere).getByRole('link', { name: 'Instagram' })).toHaveAttribute('href', 'https://instagram.com/ana');
    expect(within(elsewhere).queryByRole('link', { name: 'Facebook' })).toBeNull();
    // No Following section on someone else's profile (the API lists only one's own).
    const sections = screen.getByRole('navigation', { name: 'Profile sections' });
    expect(within(sections).queryByRole('link', { name: 'Following' })).toBeNull();
  });

  it('says a missing or hidden person isn’t available, never which', async () => {
    fakeApi({ 'GET /user/profile/search/zed': { body: { search: [] } } });
    renderRoutes(routes, { path: '/people/zed' });
    expect(await screen.findByText('This person isn’t available')).toBeInTheDocument();
  });

  it('follows and unfollows: counted at once, and the unfollow is announced', async () => {
    const { socket } = openProfile('/people/ana', {
      [`PUT /user/follow/${ID}`]: { body: {} },
      [`PUT /user/unfollow/${ID}/${testUser._id}`]: { body: {} }
    });
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Follow Ana' }));
    expect(await screen.findByRole('button', { name: 'Following Ana' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: '1 follower' })).toBeInTheDocument();
    await waitFor(() => expect(screen.getByRole('button', { name: 'Following Ana' })).toBeEnabled());
    await user.click(screen.getByRole('button', { name: 'Following Ana' }));
    expect(await screen.findByRole('button', { name: 'Follow Ana' })).toBeInTheDocument();
    await waitFor(() => expect(socket.sent).toContainEqual({ event: 'unfollow user', args: [{ userId: ID }] }));
  });

  it('rolls a refused follow back, with a message', async () => {
    openProfile('/people/ana', { [`PUT /user/follow/${ID}`]: { status: 500 } });
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Follow Ana' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('You don’t follow Ana.');
    expect(screen.getByRole('button', { name: 'Follow Ana' })).toBeInTheDocument();
  });

  it('shows who is online', async () => {
    const { queryClient } = openProfile();
    await screen.findByRole('heading', { level: 1, name: 'Ana' });
    expect(screen.getByText('Offline')).toBeInTheDocument();
    act(() => queryClient.setQueryData(ONLINE_KEY, [ID]));
    expect(await screen.findByText('Online')).toBeInTheDocument();
  });

  it('blocks after a confirmation that explains it, then leaves the profile', async () => {
    const { fetchMock, router, queryClient } = openProfile('/people/ana', { [`PUT /user/block/${ID}`]: { body: {} } });
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'More actions for Ana' }));
    await user.click(screen.getByRole('button', { name: 'Block Ana' }));
    const dialog = screen.getByRole('dialog', { name: 'Block Ana?' });
    expect(dialog).toHaveTextContent('Ana isn’t told.');
    await user.click(within(dialog).getByRole('button', { name: 'Block' }));
    await waitFor(() => expect(router.state.location.pathname).toBe('/people'));
    expect(await screen.findByText('You blocked Ana. You can unblock them in Settings.')).toBeInTheDocument();
    expect(fetchMock.mock.calls.some(([url, init]) => init?.method === 'PUT' && String(url).endsWith(`/user/block/${ID}`))).toBe(true);
    expect((queryClient.getQueryData(SESSION_KEY) as typeof testUser).blocked).toContain(ID);
  });

  it('on the user’s own profile: Edit profile, and their Following', async () => {
    const me = testPerson({ ...testUser, uId: '777' });
    fakeApi({
      'GET /user/profile/search/mira': { body: { search: [{ _id: testUser._id, username: 'Mira', avatarColor: '', profilePicture: '' }] } },
      [`GET /user/profile/${testUser._id}`]: { body: { user: me } },
      'GET /user/following': {
        body: {
          following: [
            { _id: ID, username: 'Ana', avatarColor: '#38644b', profilePicture: '', followersCount: 3, followingCount: 0, postCount: 2 }
          ]
        }
      }
    });
    renderRoutes(routes, { path: '/people/mira/following' });
    expect(await screen.findByRole('link', { name: 'Edit profile' })).toHaveAttribute('href', '/settings');
    const list = await screen.findByRole('list', { name: 'People you follow' });
    expect(within(list).getByRole('link', { name: 'Ana' })).toBeInTheDocument();
    expect(within(list).getByText('3 followers · 2 notes')).toBeInTheDocument();
  });
});

const image = (id: string, fields: Partial<UserImage> = {}): UserImage => ({
  _id: id,
  userId: testUser._id,
  imgId: `posts/${id}.png`,
  imgVersion: '1',
  bgImageId: '',
  bgImageVersion: '',
  ...fields
});

describe('photos', () => {
  function openMyPhotos(replies: Record<string, FakeReply | FakeReply[]> = {}) {
    const me = testPerson({ ...testUser, uId: '777' });
    const fetchMock = fakeApi({
      'GET /user/profile/search/mira': { body: { search: [{ _id: testUser._id, username: 'Mira', avatarColor: '', profilePicture: '' }] } },
      [`GET /user/profile/${testUser._id}`]: { body: { user: me } },
      'GET /user/following': { body: { following: [] } },
      [`GET /images/${testUser._id}`]: {
        body: {
          images: [
            image('i1', { postId: 'p1' }),
            image('i2'),
            image('i3', { postId: 'p3' }),
            image('bg', { imgId: '', bgImageId: 'bg.png' })
          ]
        }
      },
      ...replies
    });
    return { ...renderRoutes(routes, { path: '/people/mira/photos' }), fetchMock };
  }

  it('one’s own photo is removed after a confirmation, and focus moves to the photo in its place', async () => {
    const { fetchMock } = openMyPhotos({ 'DELETE /images/i2': { body: { message: 'Image deleted successfully' } } });
    const user = userEvent.setup();
    const list = await screen.findByRole('list', { name: 'Photos by Mira' });
    expect(within(list).getAllByRole('button')).toHaveLength(3);
    await user.click(within(list).getByRole('button', { name: 'Photo 2 by Mira, open full size' }));
    const viewer = screen.getByRole('dialog', { name: 'Photo by Mira' });
    await user.click(within(viewer).getByRole('button', { name: 'Remove from Photos' }));
    const confirm = screen.getByRole('dialog', { name: 'Remove this photo from your Photos?' });
    expect(within(confirm).getByText('If it is your avatar, your avatar stays as it is.')).toBeInTheDocument();
    expect(fetchMock.mock.calls.some(([, init]) => init?.method === 'DELETE')).toBe(false);
    await user.click(within(confirm).getByRole('button', { name: 'Remove photo' }));

    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(within(list).getAllByRole('button')).toHaveLength(2);
    // The photo that was third is now second, and has the focus.
    expect(within(list).getByRole('button', { name: 'Photo 2 by Mira, open full size' })).toHaveFocus();
    expect(fetchMock.mock.calls.filter(([, init]) => init?.method === 'DELETE')).toHaveLength(1);
  });

  it('keeps the photo and says why when the API refuses', async () => {
    openMyPhotos({ 'DELETE /images/i1': { status: 500, body: { message: 'Something broke' } } });
    const user = userEvent.setup();
    const list = await screen.findByRole('list', { name: 'Photos by Mira' });
    await user.click(within(list).getByRole('button', { name: 'Photo 1 by Mira, open full size' }));
    await user.click(screen.getByRole('button', { name: 'Remove from Photos' }));
    expect(screen.getByText('The note it is in keeps it.')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Remove photo' }));
    expect(await within(screen.getByRole('dialog')).findByRole('alert')).toBeInTheDocument();
    expect(within(list).getAllByRole('button')).toHaveLength(3);
  });

  it('someone else’s photos have no Remove', async () => {
    openProfile('/people/ana/photos', { [`GET /images/${ID}`]: { body: { images: [image('a1', { userId: ID, postId: 'p9' })] } } });
    const user = userEvent.setup();
    const list = await screen.findByRole('list', { name: 'Photos by Ana' });
    await user.click(within(list).getByRole('button', { name: 'Photo 1 by Ana, open full size' }));
    const viewer = screen.getByRole('dialog', { name: 'Photo by Ana' });
    expect(within(viewer).getByRole('link', { name: 'Open the note' })).toHaveAttribute('href', '/notes/p9');
    expect(within(viewer).queryByRole('button', { name: /Remove/ })).toBeNull();
  });

  it('a photo removed elsewhere leaves live, closing its viewer', async () => {
    const { socket } = openProfile('/people/ana/photos', {
      [`GET /images/${ID}`]: { body: { images: [image('a1', { userId: ID }), image('a2', { userId: ID })] } }
    });
    const user = userEvent.setup();
    const list = await screen.findByRole('list', { name: 'Photos by Ana' });
    await user.click(within(list).getByRole('button', { name: 'Photo 1 by Ana, open full size' }));
    expect(screen.getByRole('dialog', { name: 'Photo by Ana' })).toBeInTheDocument();
    act(() => socket.receive('delete image', 'a1'));
    await waitFor(() => expect(within(list).getAllByRole('button')).toHaveLength(1));
    expect(screen.queryByRole('dialog')).toBeNull();
  });
});

describe('finding people', () => {
  it('searches by username', async () => {
    fakeApi({
      'GET /user/profile/search/an': { body: { search: [{ _id: ID, username: 'Ana', avatarColor: '#38644b', profilePicture: '' }] } },
      'GET /user/following': { body: { following: [] } }
    });
    renderRoutes(routes, { path: '/search?q=an' });
    const list = await screen.findByRole('list', { name: '1 person matching “an”' });
    expect(within(list).getByRole('link', { name: 'Ana' })).toHaveAttribute('href', '/people/Ana');
    expect(within(list).getByRole('button', { name: 'Follow Ana' })).toBeInTheDocument();
  });

  it('lists everyone 12 at a time', async () => {
    const page = (from: number, count: number) =>
      Array.from({ length: count }, (_, i) => testPerson({ _id: `u${from + i}`, username: `User${from + i}` }));
    fakeApi({
      'GET /user/profile/user/suggestions': { body: { users: [] } },
      'GET /user/all/1': { body: { users: page(1, 12), totalUsers: 14, followers: [] } },
      'GET /user/all/2': { body: { users: page(13, 2), totalUsers: 14, followers: [] } },
      'GET /user/following': { body: { following: [] } }
    });
    const user = userEvent.setup();
    renderRoutes(routes, { path: '/people' });
    const list = await screen.findByRole('list', { name: 'Everyone' });
    expect(within(list).getAllByRole('listitem')).toHaveLength(12);
    await user.click(screen.getByRole('button', { name: 'Load more people' }));
    await waitFor(() => expect(within(list).getAllByRole('listitem')).toHaveLength(14));
    expect(screen.queryByRole('button', { name: 'Load more people' })).toBeNull();
  });
});

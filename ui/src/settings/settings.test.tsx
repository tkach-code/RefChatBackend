import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { OwnUser } from '@/api/types';
import { routes } from '@/routes';
import { SESSION_KEY } from '@/session/queryClient';
import { fakeApi, sentBody, type FakeReply } from '@/test/fetch';
import { testPerson } from '@/test/people';
import { renderRoutes, testUser } from '@/test/render';

afterEach(() => vi.unstubAllGlobals());

const ana = testPerson();

function openSettings(replies: Record<string, FakeReply | FakeReply[]> = {}, user: OwnUser = testUser) {
  const fetchMock = fakeApi({
    'GET /user/blocked': { body: { users: [] } },
    'GET /chat/message/conversation-list': { body: { list: [] } },
    'GET /notifications': { body: { notifications: [] } },
    ...replies
  });
  return { ...renderRoutes(routes, { path: '/settings', user }), fetchMock };
}

const section = (name: string) => screen.getByRole('region', { name });

describe('settings', () => {
  it('saves the profile info, trimmed, and keeps it in the session', async () => {
    const { fetchMock, queryClient } = openSettings({ 'PUT /user/profile/basic-info': { body: { message: 'Updated successfully' } } });
    const user = userEvent.setup();
    await screen.findByRole('heading', { level: 1, name: 'Settings' });
    const profile = section('Profile');
    await user.type(within(profile).getByRole('textbox', { name: /^Work/ }), '  Atlas Co ');
    await user.type(within(profile).getByRole('textbox', { name: /^Quote/ }), 'Rivers and maps');
    await user.click(within(profile).getByRole('button', { name: 'Save profile' }));
    expect(await within(profile).findByText('Your profile is saved.')).toBeInTheDocument();
    expect(sentBody(fetchMock, 'PUT /user/profile/basic-info')).toEqual({
      quote: 'Rivers and maps',
      work: 'Atlas Co',
      school: '',
      location: ''
    });
    expect(queryClient.getQueryData<OwnUser>(SESSION_KEY)).toMatchObject({ work: 'Atlas Co', quote: 'Rivers and maps' });
  });

  it('takes only web addresses as social links', async () => {
    const { fetchMock } = openSettings({ 'PUT /user/profile/social-links': { body: {} } });
    const user = userEvent.setup();
    const social = await screen.findByRole('region', { name: 'Social links' });
    await user.type(within(social).getByRole('textbox', { name: 'Facebook' }), 'javascript:alert(1)');
    await user.click(within(social).getByRole('button', { name: 'Save links' }));
    expect(within(social).getByRole('textbox', { name: 'Facebook' })).toHaveAccessibleDescription(
      'Enter a web address that starts with https://'
    );
    expect(fetchMock.mock.calls.some(([, init]) => init?.method === 'PUT')).toBe(false);
    await user.clear(within(social).getByRole('textbox', { name: 'Facebook' }));
    await user.type(within(social).getByRole('textbox', { name: 'Instagram' }), 'https://instagram.com/mira');
    await user.click(within(social).getByRole('button', { name: 'Save links' }));
    expect(await within(social).findByText('Your links are saved.')).toBeInTheDocument();
    expect(sentBody(fetchMock, 'PUT /user/profile/social-links')).toEqual({
      facebook: '',
      instagram: 'https://instagram.com/mira',
      twitter: '',
      youtube: ''
    });
  });

  it('changes the password: checks the fields, and says when the current one is wrong', async () => {
    const { fetchMock } = openSettings({
      'PUT /user/profile/change-password': [
        { status: 400, body: { message: 'Invalid credentials' } },
        { body: { message: 'Password updated successfully.' } }
      ]
    });
    const user = userEvent.setup();
    const password = await screen.findByRole('region', { name: 'Password' });
    const current = within(password).getByLabelText('Current password');
    await user.type(current, 'wrong1');
    await user.type(within(password).getByLabelText('New password'), 'newpw1');
    await user.type(within(password).getByLabelText('New password again'), 'newpw2');
    await user.click(within(password).getByRole('button', { name: 'Change password' }));
    expect(within(password).getByLabelText('New password again')).toHaveAccessibleDescription('The passwords don’t match.');

    await user.clear(within(password).getByLabelText('New password again'));
    await user.type(within(password).getByLabelText('New password again'), 'newpw1');
    await user.click(within(password).getByRole('button', { name: 'Change password' }));
    await waitFor(() => expect(current).toHaveAccessibleDescription('That isn’t your current password.'));

    await user.clear(current);
    await user.type(current, 'qwerty1');
    await user.click(within(password).getByRole('button', { name: 'Change password' }));
    expect(await within(password).findByText(/Your password is changed/)).toBeInTheDocument();
    expect(current).toHaveValue('');
    expect(sentBody(fetchMock, 'PUT /user/profile/change-password')).toEqual({
      currentPassword: 'wrong1',
      newPassword: 'newpw1',
      confirmPassword: 'newpw1'
    });
  });

  it('switches a notification off at once, and back on when the API refuses', async () => {
    const { fetchMock } = openSettings({
      'PUT /user/profile/settings': [{ body: {} }, { status: 500, body: {} }]
    });
    const user = userEvent.setup();
    const emails = await screen.findByRole('region', { name: 'Notifications' });
    const comments = within(emails).getByRole('switch', { name: 'Comments' });
    expect(comments).toBeChecked();
    await user.click(comments);
    expect(comments).not.toBeChecked();
    expect(await within(emails).findByText('Saved.')).toBeInTheDocument();
    expect(sentBody(fetchMock, 'PUT /user/profile/settings')).toEqual({ messages: true, reactions: true, comments: false, follows: true });

    const follows = within(emails).getByRole('switch', { name: 'New followers' });
    await waitFor(() => expect(follows).toBeEnabled());
    await user.click(follows);
    await waitFor(() => expect(follows).toBeChecked());
    expect(within(emails).getByRole('alert')).toHaveTextContent('Something went wrong');
  });

  it('lists the people one blocked, and unblocks them', async () => {
    const { fetchMock, socket } = openSettings(
      { 'GET /user/blocked': [{ body: { users: [ana] } }, { body: { users: [] } }], [`PUT /user/unblock/${ana._id}`]: { body: {} } },
      { ...testUser, blocked: [ana._id] }
    );
    const user = userEvent.setup();
    const list = await screen.findByRole('list', { name: 'Blocked people' });
    expect(within(list).getByText('Ana')).toBeInTheDocument();
    await user.click(within(list).getByRole('button', { name: 'Unblock Ana' }));
    expect(await screen.findByText('You haven’t blocked anyone.')).toBeInTheDocument();
    expect(socket.sent).toContainEqual({ event: 'unblock user', args: [{ blockedUser: ana._id, blockedBy: testUser._id }] });
    expect(fetchMock.mock.calls.filter(([, init]) => init?.method === 'PUT')).toHaveLength(1);
  });

  it('removes the cover image', async () => {
    const { fetchMock } = openSettings(
      {
        'DELETE /images/background/background%2Fsky.png': { body: {} },
        'GET /currentuser': { body: { isUser: true, user: { ...testUser, bgImageId: '', bgImageVersion: '' } } }
      },
      { ...testUser, bgImageId: 'background/sky.png', bgImageVersion: '3' }
    );
    const user = userEvent.setup();
    const pictures = await screen.findByRole('region', { name: 'Avatar and cover' });
    expect(within(pictures).getByRole('img', { name: 'Your cover image' })).toBeInTheDocument();
    await user.click(within(pictures).getByRole('button', { name: 'Remove cover' }));
    expect(await within(pictures).findByText('Your cover is removed.')).toBeInTheDocument();
    expect(
      fetchMock.mock.calls.some(
        ([input, init]) => init?.method === 'DELETE' && String(input).endsWith('/images/background/background%2Fsky.png')
      )
    ).toBe(true);
  });
});

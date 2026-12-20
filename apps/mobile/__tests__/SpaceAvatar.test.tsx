import { render } from '@testing-library/react-native';
import { SpaceAvatar } from '@/components/SpaceAvatar';

let mockAvatarPath: string | null = null;
jest.mock('@/lib/profile/ProfileContext', () => ({ useProfile: () => ({ profile: { fullName: 'Ana', avatarPath: mockAvatarPath } }) }));
jest.mock('@/lib/avatars', () => ({ usePhotoUrl: (path: string | null | undefined) => (path ? `https://photos/${path}` : null) }));

describe('SpaceAvatar', () => {
  it("shows the person's own photo for their personal space", async () => {
    mockAvatarPath = 'users/me/photo.jpg';
    const { getByTestId } = await render(<SpaceAvatar space={{ name: 'Personal', kind: 'personal', logoPath: null }} />);
    expect(getByTestId('space-photo').props.source).toEqual({ uri: 'https://photos/users/me/photo.jpg' });
  });

  it('keeps the person icon while they have no photo', async () => {
    mockAvatarPath = null;
    const { queryByTestId } = await render(<SpaceAvatar space={{ name: 'Personal', kind: 'personal', logoPath: null }} />);
    expect(queryByTestId('space-photo')).toBeNull();
  });

  it("shows a company's logo, never the person's photo", async () => {
    mockAvatarPath = 'users/me/photo.jpg';
    const { getByTestId } = await render(<SpaceAvatar space={{ name: 'Acme', kind: 'company', logoPath: 'orgs/a/logo.png' }} />);
    expect(getByTestId('space-photo').props.source).toEqual({ uri: 'https://photos/orgs/a/logo.png' });
  });
});

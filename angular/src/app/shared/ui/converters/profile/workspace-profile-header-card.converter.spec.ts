import { UserDto } from '../../../core/contracts/accounts/workspace-user.interface';
import { WorkspaceProfileHeaderCardConverter } from './workspace-profile-header-card.converter';

describe('Workspace profile header', () => {
  const profile = Object.assign(new UserDto(), { name: 'Alex', age: 30, completion: 50 });

  it('previews the edited age and completion separately from the active profile', () => {
    const preview = WorkspaceProfileHeaderCardConverter.convert(profile, { age: 31, completionPercent: 0 });
    expect(preview).toMatchObject({ title: 'Alex, 31', badgeLabel: '0%', badgeStyle: { background: 'hsl(0, 82%, 84%)' } });
    expect(WorkspaceProfileHeaderCardConverter.convert(profile)).toMatchObject({
      title: 'Alex, 30', badgeLabel: '50%', badgeStyle: { background: 'hsl(60, 82%, 84%)' }
    });
  });

  it('keeps all digits and the percent sign together', () => {
    expect(WorkspaceProfileHeaderCardConverter.convert(profile, { completionPercent: 100 }))
      .toMatchObject({ badgeLabel: '100%', badgeStyle: { whiteSpace: 'nowrap' } });
  });

  it('keeps the admin badge and leaves age out of the admin title', () => {
    expect(WorkspaceProfileHeaderCardConverter.convert(profile, { admin: true }))
      .toMatchObject({ title: 'Alex', badgeLabel: 'ADMIN' });
  });
});

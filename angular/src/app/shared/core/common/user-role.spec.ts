import type { UserDto } from '../contracts/accounts/workspace-user.interface';
import { hasOperatorRole } from '@fssrepository/myscoutee-base/app/shared/core/common/user-role';

describe('hasOperatorRole', () => {
  it('requires the explicit operator flag', () => {
    expect(hasOperatorRole({ operator: true } as UserDto)).toBe(true);
    expect(hasOperatorRole({ operator: false, hostTier: 'Operator' } as UserDto)).toBe(false);
    expect(hasOperatorRole({ hostTier: 'Operator' } as UserDto)).toBe(false);
    expect(hasOperatorRole(null)).toBe(false);
  });
});

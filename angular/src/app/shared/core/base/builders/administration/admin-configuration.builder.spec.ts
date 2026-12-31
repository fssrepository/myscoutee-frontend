import type { AdminParamFieldDto } from '../../../contracts/administration/admin.interface';
import { AdminConfigurationBuilder } from './admin-configuration.builder';

describe('Admin configuration', () => {
  const builder = AdminConfigurationBuilder;

  it('groups parameters in input order and keeps the first group key', () => {
    const field = (values: Partial<AdminParamFieldDto>) => builder.normalizeParamField(values as AdminParamFieldDto);
    const first = field({ key: ' retry ', group: 'Run Time', numberValue: 4, strategy: 'custom' });
    const text = field({ key: 'note', valueType: 'text', textValue: ' tip ', label: ' Note ', readOnly: true });
    const next = field({ key: 'other', group: 'Run Time', groupKey: 'ignored', numberValue: NaN });
    expect(builder.fieldsByGroup([first, text, next])).toEqual([
      { group: 'Run Time', groupKey: 'admin.params.group.run.time', fields: [first, next] },
      { group: 'General', groupKey: 'admin.params.group.general', fields: [text] }
    ]);
    expect(first).toMatchObject({ label: 'retry', labelKey: 'admin.params.field.retry', strategyKey: 'admin.params.strategy.custom' });
    expect(text).toMatchObject({ textValue: 'tip', numberValue: null, readOnly: true });
    expect(next.numberValue).toBe(0);
    expect(builder.fieldsByGroup([{} as AdminParamFieldDto])[0]).toMatchObject({ group: 'General', groupKey: '' });
  });

  it('retains explicit localization keys and derives labels for sparse choices', () => {
    const field = builder.normalizeParamField({
      valueType: 'text', labelKey: 'custom', strategyKey: 'chosen', options: [
        { value: ' manual ', label: 'Manual', labelKey: 'custom.manual' }, { value: ' scheduled ' }, {}
      ]
    } as AdminParamFieldDto);
    expect(field).toMatchObject({ key: '', label: '', labelKey: 'custom', strategyKey: 'chosen', textValue: '', options: [
      { value: 'manual', label: 'Manual', labelKey: 'custom.manual' },
      { value: 'scheduled', label: 'scheduled', labelKey: 'admin.params.strategy.scheduled' },
      { value: '', label: '', labelKey: '' }
    ] });
    expect(builder.paramFieldLabelKey(null)).toBe('');
    expect(builder.paramFieldLabelKey('')).toBe('');
    expect(builder.paramSectionLabelKey(undefined)).toBe('admin.params.platform');
    expect(builder.paramSectionLabelKey(' retry ')).toBe('admin.params.section.retry');
    expect(builder.fixedNotificationIntervalUnit(0)).toBe('seconds');
  });
});

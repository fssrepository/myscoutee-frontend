import { computed, Pipe, type PipeTransform, type Signal } from '@angular/core';

// The pure pipe owns one computed view per rendered row. Recycled rows replace
// their view when the item or group changes. Store signals stay live inside it.
@Pipe({ name: 'rowView', standalone: true })
export class RowViewPipe implements PipeTransform {
  transform<T, Args extends unknown[], V>(
    item: T,
    project: (item: T, ...args: Args) => V,
    ...args: Args
  ): Signal<V> {
    return computed(() => project(item, ...args));
  }
}

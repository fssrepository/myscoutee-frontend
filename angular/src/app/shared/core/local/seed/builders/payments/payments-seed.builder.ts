import fixtures from '../../data/payment-fixtures.json';
import type { UsersRecordCollection } from '../../../source/entity/accounts/workspace-user.entity';
import type { AssetsRecordCollection } from '../../../source/entity/assets/asset.entity';
import type { ActivityEventRecordCollection } from '../../../source/entity/events/event.entity';
import type { SavedPaymentMethodDto } from '../../../../contracts/payments/payment-method.interface';

export class SeedPaymentsBuilder {
  static build(state: {
    users: UsersRecordCollection;
    assets: AssetsRecordCollection;
    events: ActivityEventRecordCollection;
  }): UsersRecordCollection {
    const byId = { ...state.users.byId };
    const accounts = new Map<string, string>();
    // Fixture names refer to personal accounts, even when a group profile has the same name.
    Object.values(byId).forEach(user => {
      const key = `user:${user.name}`;
      if (!user.workspaceGroupId && !accounts.has(key)) accounts.set(key, user.id);
    });
    const account = (ref: string) => {
      const id = accounts.get(ref);
      if (!id) throw new Error(`Missing payment fixture member: ${ref}`);
      return byId[id];
    };

    // Build title indexes only for sources still missing from the ledger.
    const titles = new Map<string, Map<string, string>>();
    const source = (ref: string) => {
      const [kind, name, ...parts] = ref.split(':');
      const ownerId = kind === 'event' ? '' : account(`user:${name}`).id;
      const title = ownerId ? parts.join(':') : ref.slice('event:'.length);
      if (!titles.has(ownerId)) {
        const index = new Map<string, string>();
        titles.set(ownerId, index);
        const ids = ownerId ? state.assets.idsByOwnerUserId[ownerId] ?? [] : Object.keys(state.events.byId);
        ids.forEach(id => {
          if (ownerId && state.assets.byId[id]?.ownerUserId !== ownerId) return;
          const record = ownerId ? state.assets.byId[id] : state.events.byId[id];
          if (!index.has(record.title)) index.set(record.title, id);
        });
      }
      const id = titles.get(ownerId)!.get(title);
      if (!id) throw new Error(`Missing payment fixture source: ${ref}`);
      return id;
    };

    fixtures.methods.forEach(method => {
      const owner = account(method.userId);
      if (state.users.byId[owner.id].savedPaymentMethods !== undefined) return;
      const methods = owner.savedPaymentMethods ?? [];
      methods.push({
        id: method._id, provider: method.provider, brand: method.brand, last4: method.last4,
        expiryMonth: method.expiryMonth, expiryYear: method.expiryYear, cardholderName: method.cardholderName,
        artworkKey: method.artworkKey, artworkUrl: '', status: method.status,
        createdAtIso: method.createdAtIso, updatedAtIso: method.updatedAtIso
      } as SavedPaymentMethodDto);
      byId[owner.id] = { ...owner, savedPaymentMethods: methods };
    });

    fixtures.payments.forEach(payment => {
      const payer = account(payment.userId);
      const recipient = account(payment.recipientUserId);
      if (payer.affiliatePayments?.[payment._id]) return;
      const previous = payer.affiliatePayments;
      const ledger = previous && previous !== state.users.byId[payer.id].affiliatePayments ? previous : { ...previous };
      ledger[payment._id] = {
        ownerId: '', currency: payment.currency, gross: payment.amount, refunded: 0,
        eventBooking: payment.fulfillmentKind === 'event_join', sourceId: source(payment.sourceId),
        recipientUserId: recipient.id, provider: payment.provider, paymentMethodId: payment.paymentMethodId,
        paymentStatus: payment.status, fulfillmentKind: payment.fulfillmentKind,
        checkoutSessionId: payment.checkoutSessionId, bookingStatus: payment.bookingStatus,
        createdAtIso: payment.createdDate, receiptPayerName: payer.name, receiptRecipientName: recipient.name
      };
      byId[payer.id] = { ...payer, affiliatePayments: ledger };
    });
    return { ...state.users, byId };
  }
}

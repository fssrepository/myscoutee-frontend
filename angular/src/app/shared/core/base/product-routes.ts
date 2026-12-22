import type { RouteConfigEntry } from '@fssrepository/myscoutee-base/app/shared/core/base/config';

export const productRoutes: RouteConfigEntry[] = [
  ...[
    '/landing/content', '/landing/articles', '/admin', '/admin/help',
    '/admin/help/revisions', '/admin/privacy', '/admin/privacy/revisions', '/admin/explanation',
    '/admin/explanation/revisions', '/admin/ideas', '/admin/reports', '/admin/reports/blocked-users',
    '/admin/reports/warn', '/admin/reports/block', '/admin/reports/unblock', '/admin/feedback',
    '/admin/notifications', '/admin/notifications/save', '/admin/notifications/run', '/admin/params',
    '/admin/params/save', '/admin/params/history', '/admin/params/revert', '/admin/stats',
    '/admin/affinity-graph', '/admin/monitoring', '/game-cards/query', '/activities/chats',
    '/activities/feed', '/activities/events', '/activities/events/checkout', '/feedback',
    '/activities/events/subevent-resources', '/activities/events/members', '/activities/events/invite-candidates', '/activities/rates',
    '/assets', '/assets/availability', '/assets/tickets', '/navigator/contacts',
  ].map(routePrefix => ({ routePrefix, demoDelayMs: 0 })),
  { routePrefix: '/payment-methods', demoDelayMs: 0, requestTimeoutMs: 3000 },
  { routePrefix: '/local/users/realtime/long-poll', demoDelayMs: 0, intervalMs: 30000, demoIntervalMs: 10000 },
  { routePrefix: '/operator/registry', demoDelayMs: 0, requestTimeoutMs: 30000 },
  { routePrefix: '/operator', demoDelayMs: 0, requestTimeoutMs: 30000 },
  { routePrefix: '/admin/content-moderation', demoDelayMs: 0, intervalMs: 60000, demoIntervalMs: 60000 },
  { routePrefix: '/activities/events/explore', demoDelayMs: 0, intervalMs: 30000, demoIntervalMs: 10000 },
  { routePrefix: '/activities/events/checkout/authorize', demoDelayMs: 0, requestTimeoutMs: 120000 },
  { routePrefix: '/activities/events/checkout/pay', demoDelayMs: 0, requestTimeoutMs: 120000 },
];

import type { Order } from 'sequelize';

// The updater and admin portal must agree on the protected release, even on tied timestamps.
export const releaseOrder: Order = [
  ['createdAt', 'DESC'],
  ['id', 'DESC'],
];

import type { User } from '@mf/shared';

/** Admin-only powers in the back-office: custom prices, back-dating, editing recorded orders. */
export const isAdmin = (user: Pick<User, 'role'> | null | undefined) => user?.role === 'ADMIN';

/** Admin or manager: purchasing, deleting customers and POs. */
export const isManager = (user: Pick<User, 'role'> | null | undefined) => user?.role === 'ADMIN' || user?.role === 'MANAGER';

import { api } from '@/utils/hooks/useApi';
export const recordCreator = (
  event: 'reserve' | 'impression' | 'dismissal' | 'portfolio' | 'support'
) =>
  api
    .post<{ first: boolean | null }>('/api/creator/event', { event })
    .then((r) => r.data.first)
    .catch(() => null);

import { useUser } from '@/context/UserContext';
import { api } from '@/utils/hooks/useApi';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { useFocusEffect } from 'expo-router';
import { useCallback } from 'react';

type Access = { allowed: boolean; everyone: boolean; aiAvailable: boolean };
const path = '/api/assistant/access';
export async function getAccess() {
  return (await api.get<Access>(path, { timeout: 4500 })).data;
}

export function useAssistantAccess() {
  const { user } = useUser();
  const query = useQuery({
    queryKey: ['assistant-access', user?.userid],
    queryFn: getAccess,
    enabled: Boolean(user?.userid),
    retry: false,
    gcTime: 0,
  });
  const { refetch } = query;
  useFocusEffect(
    useCallback(() => {
      if (user?.userid) void refetch({ cancelRefetch: false });
    }, [refetch, user?.userid])
  );
  return query;
}

export function useChangeAccess() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (everyone: boolean) => api.put(path, { everyone }),
    onSuccess: () => client.invalidateQueries({ queryKey: ['assistant-access'] }),
  });
}

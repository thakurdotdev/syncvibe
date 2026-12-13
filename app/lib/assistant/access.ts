import AsyncStorage from '@react-native-async-storage/async-storage';
import { toast } from '@/context/ToastContext';
import { useUser } from '@/context/UserContext';
import { api } from '@/utils/hooks/useApi';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { useFocusEffect } from 'expo-router';
import { useCallback } from 'react';

type Access = {
  allowed: boolean;
  everyone: boolean;
  aiAvailable: boolean;
  agentAvailable?: boolean;
  ownerMode?: boolean;
};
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

// One preference for all assistant entry points on this device, scoped to the listener.
export function useAssistantMode(ownerMode = false) {
  const { user } = useUser();
  const client = useQueryClient();
  const key = 'assistant-mode-v1:' + user?.userid;
  const query = useQuery({
    queryKey: [key],
    enabled: !!user?.userid,
    staleTime: Infinity,
    retry: false,
    queryFn: async () => {
      const value = await AsyncStorage.getItem(key);
      return value === null ? null : value === 'agent';
    },
  });
  const change = useMutation({
    mutationFn: async (enabled: boolean) => AsyncStorage.setItem(key, enabled ? 'agent' : 'basic'),
    onSuccess: (_, enabled) => {
      client.setQueryData([key], enabled);
    },
    onError: () => toast('Could not save assistant settings.', { type: 'error' }),
  });
  return {
    enabled: query.data === true || (query.data === null && ownerMode),
    loading: query.isPending || change.isPending,
    setEnabled: change.mutate,
  };
}

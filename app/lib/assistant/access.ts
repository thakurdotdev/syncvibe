import AsyncStorage from '@react-native-async-storage/async-storage';
import { toast } from '@/context/ToastContext';
import { useUser } from '@/context/UserContext';
import { api } from '@/utils/hooks/useApi';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { useFocusEffect } from 'expo-router';
import axios from 'axios';
import { useCallback } from 'react';

type Access = {
  allowed: boolean;
  everyone: boolean;
  aiAvailable: boolean;
  agentAvailable?: boolean;
  ownerMode?: boolean;
};
const path = '/api/assistant/access';
const accessFreshMs = 60_000;
export async function getAccess() {
  return (await api.get<Access>(path, { timeout: 4500 })).data;
}

export function useAssistantAccess() {
  const userId = useUser().user?.userid;
  const client = useQueryClient();
  const query = useQuery({
    queryKey: ['assistant-access', userId],
    queryFn: getAccess,
    enabled: Boolean(userId),
    retry: false,
    staleTime: accessFreshMs,
    gcTime: 5 * 60_000,
  });
  const { refetch } = query;
  useFocusEffect(
    useCallback(() => {
      if (!userId) return;
      const state = client.getQueryState(['assistant-access', userId]);
      if (state && Date.now() - state.dataUpdatedAt >= accessFreshMs)
        void refetch({ cancelRefetch: false });
    }, [client, refetch, userId])
  );
  const status = axios.isAxiosError(query.error) ? query.error.response?.status : undefined;
  // A connection failure during refresh should not interrupt a recording.
  const allowed = query.data?.allowed === true && (!query.isError || !status || status >= 500);
  return { ...query, allowed };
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

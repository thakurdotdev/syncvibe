import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTheme } from '@/context/ThemeContext';
import type { UseInfiniteQueryResult } from '@tanstack/react-query';
import type { ReactElement } from 'react';
import { ActivityIndicator, FlatList, RefreshControl, StyleSheet, Text } from 'react-native';

/** A list read a page at a time, newest first, with pull to refresh and its empty and error text. */
export function InfiniteList<T>({
  query,
  items,
  keyOf,
  renderItem,
  empty,
  header,
}: {
  query: Pick<
    UseInfiniteQueryResult,
    | 'isPending'
    | 'isError'
    | 'error'
    | 'isRefetching'
    | 'refetch'
    | 'hasNextPage'
    | 'isFetchingNextPage'
    | 'fetchNextPage'
  >;
  items: T[];
  keyOf: (item: T) => string;
  renderItem: (info: { item: T; index: number }) => ReactElement;
  empty: string;
  header?: ReactElement | null;
}) {
  const { bottom } = useSafeAreaInsets();
  const { colors } = useTheme();
  return (
    <FlatList
      data={items}
      keyExtractor={keyOf}
      renderItem={renderItem}
      onEndReachedThreshold={0.5}
      onEndReached={() => {
        if (query.hasNextPage && !query.isFetchingNextPage) void query.fetchNextPage();
      }}
      refreshControl={
        <RefreshControl
          refreshing={query.isRefetching && !query.isFetchingNextPage}
          onRefresh={() => void query.refetch()}
          tintColor={colors.primary}
          colors={[colors.primary]}
        />
      }
      ListHeaderComponent={header}
      ListEmptyComponent={
        query.isPending ? (
          <ActivityIndicator color={colors.primary} style={styles.loader} />
        ) : (
          <Text style={[styles.empty, { color: colors.mutedForeground }]}>
            {query.isError ? (query.error as Error).message : empty}
          </Text>
        )
      }
      ListFooterComponent={
        query.isFetchingNextPage ? (
          <ActivityIndicator color={colors.primary} style={styles.loader} />
        ) : null
      }
      contentContainerStyle={{ paddingBottom: bottom + 24 }}
    />
  );
}

const styles = StyleSheet.create({
  loader: { paddingVertical: 24 },
  empty: { fontSize: 14, textAlign: 'center', paddingVertical: 32, paddingHorizontal: 20 },
});

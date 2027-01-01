import { useQuery } from '@tanstack/react-query';
import { api } from '@/utils/hooks/useApi';
import { SettingsGroup, SettingsRow } from '@/components/profile/SettingsGroup';
type Report = {
  impressions: string;
  dismissals: string;
  portfolioClicks: string;
  supportClicks: string;
  conversions: string;
};
export function CreatorReport({ userid }: { userid: number }) {
  const { data } = useQuery({
    queryKey: ['creatorReport', userid],
    queryFn: async () => (await api.get<Report>('/api/creator/report')).data,
  });
  if (!data) return null;
  return (
    <SettingsGroup title='Creator analytics · all-time accounts' card>
      <SettingsRow icon='eye' label='Introductions' value={data.impressions} />
      <SettingsRow icon='x' label='Manually closed' value={data.dismissals} />
      <SettingsRow icon='external-link' label='Portfolio clicks' value={data.portfolioClicks} />
      <SettingsRow icon='heart' label='Support clicks' value={data.supportClicks} />
      <SettingsRow
        icon='check-circle'
        label='Paying accounts'
        detail='Paid order placed within 7 days of first support click'
        detailLines={2}
        value={data.conversions}
      />
    </SettingsGroup>
  );
}

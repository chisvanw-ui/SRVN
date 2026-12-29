import React, { useState } from 'react';
import { useOs } from '../store/OsContext';
import { SailingSchedulePanel } from '../components/pricing/SailingSchedulePanel';
import { TrackingHubPanel } from '../components/tracking/TrackingHubPanel';
import { SectionHeader, SegmentedTabs } from '../components/ui/GlassPrimitives';

type ScheduleTrackingTab = 'schedules' | 'vessel' | 'cargo';

export const ScheduleTrackingModule: React.FC = () => {
  const { lang } = useOs();
  const [tab, setTab] = useState<ScheduleTrackingTab>('schedules');

  return (
    <div className="space-y-5">
      <SectionHeader
        title={lang === 'vi' ? 'Lịch Tàu & Tracking' : 'Schedules & Tracking'}
        subtitle={
          lang === 'vi'
            ? 'Trung tâm tra cứu lịch tàu, vị trí tàu AIS và hành trình container / vận đơn trực tiếp trong hệ thống — không cần mở trang ngoài.'
            : 'Unified in-app hub for ocean sailing schedules, live vessel AIS tracking, and container/B/L cargo tracking.'
        }
      />

      <SegmentedTabs
        tabs={[
          {
            id: 'schedules',
            label: lang === 'vi' ? 'Lịch tàu trực tuyến' : 'Sailing Schedules',
          },
          {
            id: 'vessel',
            label: lang === 'vi' ? 'Tracking Tàu (AIS)' : 'Vessel Tracking',
          },
          {
            id: 'cargo',
            label: lang === 'vi' ? 'Tracking Hàng & Container' : 'Cargo & Container',
          },
        ]}
        activeId={tab}
        onChange={(id) => setTab(id as ScheduleTrackingTab)}
      />

      {tab === 'schedules' && <SailingSchedulePanel />}
      {tab === 'vessel' && <TrackingHubPanel key="vessel-tab" initialMode="vessel" />}
      {tab === 'cargo' && <TrackingHubPanel key="cargo-tab" initialMode="cargo" />}
    </div>
  );
};

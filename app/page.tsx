import Dashboard from '@/components/Dashboard'
import { getPreloadedDashboardData } from '@/lib/server-dashboard'

export default async function Home() {
  const {
    initialBabies, recentCare,
    initialSelectedBabyId,
    initialTodayRecords,
    initialTodayHealthRecords,
    initialRecentMemos,
    initialQuickRecordKeys,
  } = await getPreloadedDashboardData()

  return (
    <Dashboard
      key={initialSelectedBabyId}
      recentCare={recentCare}
      selectedBabyId={initialSelectedBabyId}
      initialBabies={initialBabies}
      initialTodayRecords={initialTodayRecords}
      initialTodayHealthRecords={initialTodayHealthRecords}
      initialRecentMemos={initialRecentMemos}
      initialQuickRecordKeys={initialQuickRecordKeys}
    />
  )
}

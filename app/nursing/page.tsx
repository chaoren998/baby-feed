import { APP_NAME } from '@/lib/app-brand'
import { getPreloadedBabies } from '@/lib/server-babies';
import { validateDateOnlyString } from '@/lib/validation';
import { getBeijingToday } from '@/lib/time';
import NursingPage from '@/components/record-composer/NursingPage';
export const metadata = { title: `亲喂 · ${APP_NAME}` };
export default async function Nursing({ searchParams }: {
    searchParams: Promise<{
        date?: string;
        babyId?: string;
    }>;
}) {
    const [{ babies, activeBabyId }, params] = await Promise.all([getPreloadedBabies(), searchParams]);
    const date = typeof params.date === 'string' && validateDateOnlyString(params.date, '日期').valid && params.date <= getBeijingToday() ? params.date : '';
    const selected = babies.find(b => b.id === params.babyId) ?? babies.find(b => b.id === activeBabyId) ?? babies[0];
    return <NursingPage babies={babies.map(({ id, name, role }) => ({ id, name, role }))} babyId={selected?.id ?? ''} date={date}/>;
}

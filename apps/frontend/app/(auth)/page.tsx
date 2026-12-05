import AuthScreen from '@/components/auth/AuthScreen';

export default async function HomePage({ searchParams }: { searchParams: Promise<{ mode?: string }> }) {
  const { mode } = await searchParams;
  return <AuthScreen initialMode={mode === 'forgot' ? 'forgot' : 'login'} />;
}

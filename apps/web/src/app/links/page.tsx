import { AppShell } from '@miceplans/ui/sidebar';
import { LinksView } from './links-view';

export default function LinksPage() {
  return (
    <AppShell active="links">
      <LinksView />
    </AppShell>
  );
}

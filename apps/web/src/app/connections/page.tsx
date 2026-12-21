import { AppShell } from '@miceplans/ui/sidebar';
import { ConnectionsView } from './connections-view';

export default function ConnectionsPage() {
  return (
    <AppShell active="connections">
      <ConnectionsView />
    </AppShell>
  );
}

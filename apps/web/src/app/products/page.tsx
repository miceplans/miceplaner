import { AppShell } from '@miceplans/ui/sidebar';
import { ProductsView } from './products-view';

export default function ProductsPage() {
  return (
    <AppShell active="products">
      <ProductsView />
    </AppShell>
  );
}

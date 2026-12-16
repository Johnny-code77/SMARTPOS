import { InventoryTabs } from "./tabs";
export default function InventoryLayout({ children }: { children: React.ReactNode }) {
  return <div className="space-y-6"><InventoryTabs />{children}</div>;
}

import { PageHeader } from "@/components/ui/misc";
import { QueueList } from "./queue-list";
export const metadata = { title: "Sync queue" };
export default function OfflineQueuePage() {
  return <div className="space-y-6"><PageHeader title="Sync queue" subtitle="Sales made on this device and whether the server has confirmed them." /><QueueList /></div>;
}

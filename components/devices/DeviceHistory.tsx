"use client";

import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { deviceService } from "@/services/deviceService";
import { customerService } from "@/services/customerService";

type Customer = { id: string; full_name: string; phone?: string | null };
type DeviceOption = { id: string; brand: string; model: string; imei?: string | null; serial_number?: string | null; ownership_status?: string | null };
type DeviceEvent = { id: string; event_type: string; title: string; details: string | null; created_at: string; related_device_id: string | null; previous_customer_id: string | null; new_customer_id: string | null };
type SaleOption = { id: string; quantity: number; sales: { id: string; sale_date: string; customer_id: string } | { id: string; sale_date: string; customer_id: string }[]; inventory: { item_name: string } | { item_name: string }[] };

const fieldClass = "h-11 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-800 outline-none focus:border-emerald-600 focus:ring-2 focus:ring-emerald-600/10";
const panelClass = "rounded-xl border border-slate-200 bg-white p-4";

export default function DeviceHistory({ deviceId, customerId, onChanged }: { deviceId: string; customerId: string; onChanged?: () => void }) {
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [devices, setDevices] = useState<DeviceOption[]>([]);
  const [events, setEvents] = useState<DeviceEvent[]>([]);
  const [saleItems, setSaleItems] = useState<SaleOption[]>([]);
  const [issueTitle, setIssueTitle] = useState("");
  const [issueDetails, setIssueDetails] = useState("");
  const [transferCustomerId, setTransferCustomerId] = useState("");
  const [swapCustomerId, setSwapCustomerId] = useState("");
  const [replacementDeviceId, setReplacementDeviceId] = useState("");
  const [saleItemId, setSaleItemId] = useState("");
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);

  const otherDevices = useMemo(() => devices.filter((item) => item.id !== deviceId && item.ownership_status !== "swapped_out"), [devices, deviceId]);

  useEffect(() => { void load(); }, [deviceId, customerId]);

  async function load() {
    setLoading(true);
    const [customerResult, deviceResult, eventResult, saleResult] = await Promise.all([
      customerService.getCustomers(),
      deviceService.getAllDevices(),
      deviceService.getDeviceEvents(deviceId),
      customerId ? deviceService.getLinkableSaleItems(customerId, deviceId) : Promise.resolve({ data: [], error: null }),
    ]);
    if (customerResult.data) setCustomers(customerResult.data as Customer[]);
    if (deviceResult.data) setDevices(deviceResult.data as unknown as DeviceOption[]);
    if (eventResult.data) setEvents(eventResult.data as DeviceEvent[]);
    if (saleResult.data) setSaleItems(saleResult.data as unknown as SaleOption[]);
    setLoading(false);
  }

  async function saveEvent(params: Parameters<typeof deviceService.recordDeviceEvent>[0]) {
    setBusy(true);
    const { error } = await deviceService.recordDeviceEvent(params);
    setBusy(false);
    if (error) { toast.error(error.message); return false; }
    toast.success("Phone history updated.");
    await load();
    onChanged?.();
    return true;
  }

  async function addIssue() {
    if (!issueTitle.trim()) return toast.error("Enter a short issue title.");
    const ok = await saveEvent({ deviceId, eventType: "issue", title: issueTitle.trim(), details: issueDetails.trim() || null });
    if (ok) { setIssueTitle(""); setIssueDetails(""); }
  }

  async function transferOwnership() {
    if (!transferCustomerId) return toast.error("Choose the new customer.");
    const ok = await saveEvent({ deviceId, eventType: "ownership_transfer", title: "Ownership transferred", details: "Phone ownership was transferred to a new customer.", newCustomerId: transferCustomerId });
    if (ok) setTransferCustomerId("");
  }

  async function recordSwap() {
    if (!replacementDeviceId || !swapCustomerId) return toast.error("Choose the replacement phone and customer.");
    const ok = await saveEvent({ deviceId, eventType: "swap", title: "Phone swapped", details: "This phone was swapped for the selected replacement phone.", relatedDeviceId: replacementDeviceId, newCustomerId: swapCustomerId });
    if (ok) { setReplacementDeviceId(""); setSwapCustomerId(""); }
  }

  async function linkSale() {
    if (!saleItemId) return toast.error("Choose a sale item.");
    setBusy(true);
    const { error } = await deviceService.linkDeviceToSaleItem(deviceId, saleItemId);
    setBusy(false);
    if (error) return toast.error(error.message);
    toast.success("Sale linked to this phone record.");
    setSaleItemId("");
    await load();
  }

  return (
    <section className="space-y-4">
      <div className="grid gap-3 lg:grid-cols-2">
        <div className={panelClass}>
          <h3 className="text-sm font-bold text-slate-900">Log a phone issue</h3>
          <p className="mt-1 text-xs text-slate-500">Record faults or incidents without creating a new repair job.</p>
          <div className="mt-3 space-y-2">
            <input className={fieldClass} value={issueTitle} onChange={(e) => setIssueTitle(e.target.value)} placeholder="Issue title (e.g. Screen cracked)" />
            <textarea className="min-h-20 w-full rounded-xl border border-slate-200 p-3 text-sm outline-none focus:border-emerald-600" value={issueDetails} onChange={(e) => setIssueDetails(e.target.value)} placeholder="Details (optional)" />
            <button type="button" disabled={busy} onClick={() => void addIssue()} className="min-h-10 rounded-lg bg-slate-900 px-4 text-sm font-semibold text-white disabled:opacity-50">{busy ? "Saving…" : "Save issue"}</button>
          </div>
        </div>

        <div className={panelClass}>
          <h3 className="text-sm font-bold text-slate-900">Ownership transfer</h3>
          <p className="mt-1 text-xs text-slate-500">Move the phone record to its new customer and keep the previous owner in history.</p>
          <div className="mt-3 space-y-2">
            <select className={fieldClass} value={transferCustomerId} onChange={(e) => setTransferCustomerId(e.target.value)}>
              <option value="">Choose new customer</option>
              {customers.filter((customer) => customer.id !== customerId).map((customer) => <option key={customer.id} value={customer.id}>{customer.full_name}{customer.phone ? " · " + customer.phone : ""}</option>)}
            </select>
            <button type="button" disabled={busy} onClick={() => void transferOwnership()} className="min-h-10 rounded-lg border border-slate-300 px-4 text-sm font-semibold text-slate-800 disabled:opacity-50">Transfer ownership</button>
          </div>
        </div>

        <div className={panelClass}>
          <h3 className="text-sm font-bold text-slate-900">Record a phone swap</h3>
          <p className="mt-1 text-xs text-slate-500">Mark this phone as swapped out and assign the replacement phone to the customer.</p>
          <div className="mt-3 space-y-2">
            <select className={fieldClass} value={replacementDeviceId} onChange={(e) => setReplacementDeviceId(e.target.value)}>
              <option value="">Choose replacement phone record</option>
              {otherDevices.map((device) => <option key={device.id} value={device.id}>{device.brand} {device.model}{device.imei ? " · " + device.imei : device.serial_number ? " · " + device.serial_number : ""}</option>)}
            </select>
            <select className={fieldClass} value={swapCustomerId} onChange={(e) => setSwapCustomerId(e.target.value)}>
              <option value="">Choose customer receiving replacement</option>
              {customers.map((customer) => <option key={customer.id} value={customer.id}>{customer.full_name}{customer.phone ? " · " + customer.phone : ""}</option>)}
            </select>
            <button type="button" disabled={busy} onClick={() => void recordSwap()} className="min-h-10 rounded-lg border border-slate-300 px-4 text-sm font-semibold text-slate-800 disabled:opacity-50">Record swap</button>
          </div>
        </div>

        <div className={panelClass}>
          <h3 className="text-sm font-bold text-slate-900">Link original sale</h3>
          <p className="mt-1 text-xs text-slate-500">Connect an unlinked phone or gadget unit from a sale made to this phone's current customer.</p>
          <div className="mt-3 space-y-2">
            <select className={fieldClass} value={saleItemId} onChange={(e) => setSaleItemId(e.target.value)}>
              <option value="">Choose matching phone sale</option>
              {saleItems.map((item) => {
                const sale = Array.isArray(item.sales) ? item.sales[0] : item.sales;
                const inventory = Array.isArray(item.inventory) ? item.inventory[0] : item.inventory;
                return <option key={item.id} value={item.id}>{inventory?.item_name || "Phone"} · Qty {item.quantity} · {sale?.sale_date ? new Date(sale.sale_date).toLocaleDateString() : "Sale"}</option>;
              })}
            </select>
            <button type="button" disabled={busy || !saleItems.length} onClick={() => void linkSale()} className="min-h-10 rounded-lg border border-slate-300 px-4 text-sm font-semibold text-slate-800 disabled:opacity-50">Link sale</button>
            {!saleItems.length && <p className="text-xs text-slate-400">No unlinked single-unit phone sales for this customer were found.</p>}
          </div>
        </div>
      </div>

      <div className={panelClass}>
        <div className="flex items-center justify-between gap-3">
          <h3 className="text-sm font-bold text-slate-900">Phone event history</h3>
          <span className="text-xs text-slate-400">{events.length} event{events.length === 1 ? "" : "s"}</span>
        </div>
        {loading ? <p className="mt-4 text-sm text-slate-500">Loading phone history…</p> : events.length ? (
          <ol className="mt-4 space-y-3">
            {events.map((event) => (
              <li key={event.id} className="border-l-2 border-emerald-200 pl-3">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-sm font-semibold text-slate-800">{event.title}</span>
                  <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-slate-500">{event.event_type.split("_").join(" ")}</span>
                </div>
                {event.details && <p className="mt-1 text-sm text-slate-600">{event.details}</p>}{["ownership_transfer", "swap"].includes(event.event_type) && event.previous_customer_id && <p className="mt-1 text-xs text-slate-500">Previous owner: {customers.find((customer) => customer.id === event.previous_customer_id)?.full_name || "Customer record"}</p>}{["ownership_transfer", "swap"].includes(event.event_type) && event.new_customer_id && event.new_customer_id !== event.previous_customer_id && <p className="mt-1 text-xs text-slate-500">New owner: {customers.find((customer) => customer.id === event.new_customer_id)?.full_name || "Customer record"}</p>}{event.related_device_id && <p className="mt-1 text-xs text-slate-500">Related phone: {devices.find((item) => item.id === event.related_device_id)?.brand || "Phone"} {devices.find((item) => item.id === event.related_device_id)?.model || ""}</p>}
                <p className="mt-1 text-xs text-slate-400">{new Date(event.created_at).toLocaleString()}</p>
              </li>
            ))}
          </ol>
        ) : <p className="mt-3 text-sm text-slate-500">No issue, ownership or swap events have been recorded for this phone.</p>}
      </div>
    </section>
  );
}

import { supabase } from "@/lib/supabase";

export const deviceService = {
  async getDevices(customerId: string) {
    return await supabase.from("devices").select("*").eq("customer_id", customerId).order("created_at", { ascending: false });
  },
  async getDeviceById(id: string) {
    return await supabase.from("devices").select("*, customers(full_name, phone)").eq("id", id).single();
  },
  async addDevice(device: { customer_id: string; device_type: string; brand: string; model: string; serial_number: string | null; imei?: string | null; storage?: string | null; physical_condition?: string | null; color: string | null; condition: string | null; accessories: string | null; problem: string }) {
    return await supabase.from("devices").insert([device]).select("id").single();
  },
  async updateDevice(id: string, device: { device_type: string; brand: string; model: string; serial_number: string | null; imei?: string | null; storage?: string | null; physical_condition?: string | null; color: string | null; condition: string | null; accessories: string | null; problem: string }) {
    return await supabase.from("devices").update(device).eq("id", id);
  },
  async deleteDevice(id: string) {
    return await supabase.from("devices").delete().eq("id", id);
  },
  async getAllDevices() {
    return await supabase.from("devices").select("*, customers(full_name, phone)").order("created_at", { ascending: false });
  },
  async getDeviceEvents(deviceId: string) {
    return await supabase.from("device_events").select("*").eq("device_id", deviceId).order("created_at", { ascending: false });
  },
  async recordDeviceEvent(params: { deviceId: string; eventType: "issue" | "note" | "ownership_transfer" | "swap"; title: string; details?: string | null; relatedDeviceId?: string | null; newCustomerId?: string | null }) {
    return await supabase.rpc("record_device_event", {
      p_device_id: params.deviceId,
      p_event_type: params.eventType,
      p_title: params.title,
      p_details: params.details ?? null,
      p_related_device_id: params.relatedDeviceId ?? null,
      p_new_customer_id: params.newCustomerId ?? null,
    });
  },
  async getLinkableSaleItems(customerId: string, deviceId: string) {
    const [items, links] = await Promise.all([
      supabase.from("sale_items").select("id, quantity, sales!inner(id, sale_date, customer_id), inventory!inner(item_name, category, item_type)").eq("sales.customer_id", customerId).eq("quantity", 1),
      supabase.from("device_sale_links").select("sale_item_id,device_id"),
    ]);
    if (items.error) return { data: null, error: items.error };
    if (links.error) return { data: null, error: links.error };
    const linkedCounts = new Map<string, number>();
    const linkedToThisDevice = new Set<string>();
    for (const link of links.data || []) {
      linkedCounts.set(link.sale_item_id, (linkedCounts.get(link.sale_item_id) || 0) + 1);
      if (link.device_id === deviceId) linkedToThisDevice.add(link.sale_item_id);
    }
    const available = (items.data || []).filter((row) => {
      const inventory = row.inventory as { category?: string | null; item_type?: string | null } | null;
      const category = String(inventory?.category || "").toLowerCase();
      const itemType = String(inventory?.item_type || "").toLowerCase();
      const capacityAvailable = (linkedCounts.get(row.id) || 0) < row.quantity;
      return !linkedToThisDevice.has(row.id) && capacityAvailable && (["phones", "mobile phones"].includes(category) || itemType === "gadget");
    });
    return { data: available, error: null };
  },
  async linkDeviceToSaleItem(deviceId: string, saleItemId: string) {
    return await supabase.rpc("link_device_to_sale_item", { p_device_id: deviceId, p_sale_item_id: saleItemId });
  },
};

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
};

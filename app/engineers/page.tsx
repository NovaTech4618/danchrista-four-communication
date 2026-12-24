"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { ArrowLeft, Plus, UserRound, Wallet, Search, X } from "lucide-react";
import AppLayout from "@/components/layout/AppLayout";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { engineerService } from "@/services/engineerService";
import { inventoryService } from "@/services/inventoryService";
import EngineerShareStatementButton from "@/components/engineers/EngineerShareStatementButton";
import type { Engineer, EngineerBalance, EngineerTransaction, EngineerInput } from "@/types/engineer";
import type { InventoryItem } from "@/types/inventory";

const money = (value: number) => `₦${Number(value || 0).toLocaleString()}`;
const transactionLabel: Record<string, string> = {
  parts_out: "Parts given",
  parts_in: "Parts returned",
  payment_in: "Engineer payment",
  payment_out: "Shop paid engineer",
  opening_balance: "Starting balance",
  adjustment_debit: "Debit",
  adjustment_credit: "Credit",
  faulty_return: "Faulty part returned",
  replacement: "Replacement part",
  parts_used: "Part used",
};

const emptyEngineer: EngineerInput = { name: "", phone: "", business_name: "", address: "", notes: "" };

function isEngineerPart(item: InventoryItem) {
  const text = [item.item_name, item.category, item.subcategory, item.brand, item.compatible_models]
    .filter(Boolean).join(" ").toLowerCase();

  const screenGuard = /screen\s*guard|tempered|protector/.test(text);
  if (screenGuard) return true;

  const androidBrands = /tecno|infinix|itel|huawei|redmi|nokia|oppo|vivo|gionee/.test(text);
  const samsung = /samsung/.test(text);
  const androidPart = /down\s*board|power\s*flex/.test(text);
  const iphone = /iphone|apple/.test(text);
  const iphonePart = /charging\s*flex|back\s*glass|earpiece\s*flex|home\s*button/.test(text);

  return (androidBrands && androidPart) || (samsung && androidPart) || (iphone && iphonePart);
}
type Action = "parts" | "return" | "replacement" | "used" | "part-paid" | "payment" | "payment-out" | "work" | "opening" | null;
type Period = "all" | "day" | "week" | "month" | "year";

function periodStart(period: Period) {
  const now = new Date();
  const start = new Date(now);
  start.setHours(0, 0, 0, 0);
  if (period === "day") return start;
  if (period === "week") {
    const day = start.getDay();
    start.setDate(start.getDate() - (day === 0 ? 6 : day - 1));
    return start;
  }
  if (period === "month") {
    start.setDate(1);
    return start;
  }
  if (period === "year") {
    start.setMonth(0, 1);
    return start;
  }
  return null;
}

export default function EngineersPage() {
  const [engineers, setEngineers] = useState<Engineer[]>([]);
  const [balances, setBalances] = useState<EngineerBalance[]>([]);
  const [inventory, setInventory] = useState<InventoryItem[]>([]);
  const [selectedId, setSelectedId] = useState("");
  const [transactions, setTransactions] = useState<EngineerTransaction[]>([]);
  const [loading, setLoading] = useState(true);
  const [detailLoading, setDetailLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [action, setAction] = useState<Action>(null);
  const [period, setPeriod] = useState<Period>("all");
  const [engineerSearch, setEngineerSearch] = useState("");
  const [accountFilter, setAccountFilter] = useState<"all" | "owing" | "clear" | "inactive">("all");
  const [showEngineerForm, setShowEngineerForm] = useState(false);
  const [editingEngineer, setEditingEngineer] = useState<Engineer | null>(null);
  const [engineerForm, setEngineerForm] = useState<EngineerInput>(emptyEngineer);
  const [inventoryId, setInventoryId] = useState("");
  const [quantity, setQuantity] = useState(1);
  const [unitPrice, setUnitPrice] = useState("");
  const [amount, setAmount] = useState("");
  const [paymentMethod, setPaymentMethod] = useState("cash");
  const [notes, setNotes] = useState("");
  const [workDescription, setWorkDescription] = useState("");
  const [returnCondition, setReturnCondition] = useState<"normal" | "faulty">("normal");
  const [faultyReturnId, setFaultyReturnId] = useState("");
  const [partBrand, setPartBrand] = useState("");
  const [partType, setPartType] = useState("");
  const [partModel, setPartModel] = useState("");
  const [partLedger, setPartLedger] = useState<any>({ out: [], returned: [], used: [], paid: [] });
  const [dailySummary, setDailySummary] = useState<any[]>([]);

  const balanceMap = useMemo(() => new Map(balances.map((item) => [item.engineer_id, item])), [balances]);
  const selectedEngineer = engineers.find((engineer) => engineer.id === selectedId);
  const visibleEngineers = useMemo(() => {
    const q = engineerSearch.trim().toLowerCase();
    return engineers.filter((engineer) => {
      const balance = Number(balanceMap.get(engineer.id)?.balance ?? 0);
      const text = [engineer.name, engineer.phone, engineer.business_name].filter(Boolean).join(" ").toLowerCase();
      const matchesSearch = !q || text.includes(q);
      const matchesFilter = accountFilter === "all"
        || (accountFilter === "owing" && balance > 0)
        || (accountFilter === "clear" && balance <= 0 && engineer.status === "active")
        || (accountFilter === "inactive" && engineer.status === "inactive");
      return matchesSearch && matchesFilter;
    });
  }, [engineers, balanceMap, engineerSearch, accountFilter]);
  const selectedBalance = selectedId ? balanceMap.get(selectedId) : undefined;
  const engineerParts = useMemo(() => inventory.filter(isEngineerPart), [inventory]);
  const partBrands = useMemo(() => Array.from(new Set(engineerParts.map((item) => item.brand?.trim() || "Other"))).sort(), [engineerParts]);
  const partTypes = useMemo(() => Array.from(new Set(engineerParts.filter((item) => (item.brand?.trim() || "Other") === partBrand).map((item) => item.subcategory?.trim() || "Other"))).sort(), [engineerParts, partBrand]);
  const partModels = useMemo(() => Array.from(new Set(engineerParts.filter((item) => (item.brand?.trim() || "Other") === partBrand && (item.subcategory?.trim() || "Other") === partType).map((item) => item.compatible_models?.trim()).filter((model): model is string => Boolean(model)))).sort(), [engineerParts, partBrand, partType]);
  const selectedPartItems = useMemo(() => engineerParts.filter((item) => (item.brand?.trim() || "Other") === partBrand && (item.subcategory?.trim() || "Other") === partType && (item.compatible_models?.trim() || "") === partModel), [engineerParts, partBrand, partType, partModel]);

  const filteredTransactions = useMemo(() => {
    const start = periodStart(period);
    if (!start) return transactions;
    return transactions.filter((transaction) => new Date(transaction.transaction_date) >= start);
  }, [transactions, period]);

  const debitTransactions = useMemo(
    () => filteredTransactions.filter((transaction) => Number(transaction.debit) > 0),
    [filteredTransactions],
  );

  const debitTotal = useMemo(
    () => debitTransactions.reduce((sum, transaction) => sum + Number(transaction.debit || 0), 0),
    [debitTransactions],
  );

  const periodLabel = period === "all" ? "All time" : period === "day" ? "Today" : period === "week" ? "This week" : period === "month" ? "This month" : "This year";

  async function load() {
    setLoading(true);
    setError("");
    const [engineersRes, balancesRes, inventoryRes, dailyRes] = await Promise.all([
      engineerService.getEngineers(),
      engineerService.getBalances(),
      inventoryService.getInventory(),
      engineerService.getDailyCollectionSummary(),
    ]);
    if (engineersRes.error) setError(engineersRes.error.message);
    else setEngineers((engineersRes.data ?? []) as Engineer[]);
    if (balancesRes.error) setError(balancesRes.error.message);
    else setBalances((balancesRes.data ?? []) as EngineerBalance[]);
    if (inventoryRes.error) setError(inventoryRes.error.message);
    else setInventory((inventoryRes.data ?? []) as InventoryItem[]);
    if (dailyRes.error) setError(dailyRes.error.message);
    else setDailySummary((dailyRes.data ?? []) as any[]);
    setLoading(false);
  }

  async function selectEngineer(id: string) {
    setSelectedId(id);
    setAction(null);
    setMessage("");
    setError("");
    setDetailLoading(true);
    const [result, ledger] = await Promise.all([engineerService.getTransactions(id), engineerService.getPartLedger(id)]);
    if (result.error) setError(result.error.message);
    else setTransactions((result.data ?? []) as EngineerTransaction[]);
    if (ledger.error) setError(ledger.error.message);
    else setPartLedger(ledger);
    setDetailLoading(false);
  }

  useEffect(() => {
    void load();
  }, []);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const searchTerm = params.get("search");
    const engineerId = params.get("engineer_id");
    if (searchTerm) setEngineerSearch(searchTerm);
    if (engineerId) void selectEngineer(engineerId);
  }, []);

  function resetAction() {
    setAction(null);
    setInventoryId("");
    setQuantity(1);
    setUnitPrice("");
    setAmount("");
    setPaymentMethod("cash");
    setNotes("");
    setWorkDescription("");
    setReturnCondition("normal");
    setFaultyReturnId("");
    setPartBrand("");
    setPartType("");
    setPartModel("");
  }

  function openCreate() {
    setEditingEngineer(null);
    setEngineerForm(emptyEngineer);
    setShowEngineerForm(true);
    setError("");
    setMessage("");
  }

  function openEdit(engineer: Engineer) {
    setEditingEngineer(engineer);
    setEngineerForm({
      name: engineer.name,
      phone: engineer.phone ?? "",
      business_name: engineer.business_name ?? "",
      address: engineer.address ?? "",
      notes: engineer.notes ?? "",
    });
    setShowEngineerForm(true);
    setError("");
    setMessage("");
  }

  async function submitEngineer(event: React.FormEvent) {
    event.preventDefault();
    if (!engineerForm.name?.trim()) {
      setError("Engineer name is required.");
      return;
    }
    setSaving(true);
    setError("");
    setMessage("");
    const result = editingEngineer
      ? await engineerService.updateEngineer(editingEngineer.id, engineerForm)
      : await engineerService.createEngineer(engineerForm);
    if (result.error) {
      setError(result.error.message);
      setSaving(false);
      return;
    }
    const saved = result.data as Engineer;
    setShowEngineerForm(false);
    setEngineerForm(emptyEngineer);
    setMessage(editingEngineer ? "Engineer updated successfully." : "Engineer added successfully.");
    await load();
    if (saved?.id) await selectEngineer(saved.id);
    setSaving(false);
  }

  async function toggleStatus(engineer: Engineer) {
    const nextStatus = engineer.status === "active" ? "inactive" : "active";
    setSaving(true);
    setError("");
    setMessage("");
    const result = await engineerService.setEngineerStatus(engineer.id, nextStatus);
    if (result.error) setError(result.error.message);
    else {
      setMessage(`${engineer.name} is now ${nextStatus}.`);
      await load();
    }
    setSaving(false);
  }

  async function submitAction(event: React.FormEvent) {
    event.preventDefault();
    if (!selectedId || !action) return;
    setSaving(true);
    setError("");
    setMessage("");

    let result;
    if (action === "parts" || action === "return" || action === "replacement" || action === "used" || action === "part-paid") {
      if (!inventoryId || quantity < 1) {
        setError("Select a part and enter a valid quantity.");
        setSaving(false);
        return;
      }
      if (action === "replacement") {
        if (!faultyReturnId) { setError("Select the faulty return this replacement is for."); setSaving(false); return; }
        result = await engineerService.recordReplacement(faultyReturnId, inventoryId, quantity, notes.trim() || null);
      } else if (action === "used") {
        result = await engineerService.recordPartUsed(selectedId, inventoryId, quantity, notes.trim() || null);
      } else if (action === "part-paid") {
        result = await engineerService.recordPartPaid(selectedId, inventoryId, quantity, paymentMethod, notes.trim() || null);
      } else if (action === "parts") {
        const price = Number(unitPrice);
        if (!Number.isFinite(price) || price < 0) { setError("Enter a valid unit price."); setSaving(false); return; }
        result = await engineerService.recordPartsOut(selectedId, inventoryId, quantity, price, notes.trim() || null);
      } else {
        result = await engineerService.recordPartsIn(selectedId, inventoryId, quantity, returnCondition, notes.trim() || null);
      }
    } else if (action === "payment" || action === "payment-out") {
      const value = Number(amount);
      if (!Number.isFinite(value) || value <= 0) {
        setError("Enter a valid payment amount.");
        setSaving(false);
        return;
      }
      result = action === "payment"
        ? await engineerService.recordPaymentIn(selectedId, value, paymentMethod, notes.trim() || null)
        : await engineerService.recordPaymentOut(selectedId, value, paymentMethod, notes.trim() || null);
    } else if (action === "work") {
      const value = Number(amount);
      if (!Number.isFinite(value) || value <= 0 || !workDescription.trim()) {
        setError("Enter the service amount and description.");
        setSaving(false);
        return;
      }
      result = await engineerService.recordWork(selectedId, value, workDescription.trim(), notes.trim() || null);
    } else {
      const value = Number(amount);
      if (!Number.isFinite(value) || value <= 0) {
        setError("Enter a valid opening balance.");
        setSaving(false);
        return;
      }
      result = await engineerService.recordOpeningBalance(selectedId, value, notes.trim() || null);
    }

    if (result.error) {
      setError(result.error.message);
      setSaving(false);
      return;
    }

    const successMessage =
      action === "parts"
        ? "Parts collection recorded successfully."
        : action === "return"
          ? returnCondition === "faulty" ? "Faulty return recorded. It was kept out of sellable stock and credited back to the engineer." : "Parts return recorded successfully. Inventory and engineer balance have been updated."
          : action === "replacement"
            ? "Replacement recorded. No extra engineer debt was created."
          : action === "used"
            ? "Part usage recorded successfully."
          : action === "part-paid"
            ? "Part payment recorded successfully."
          : action === "payment"
            ? "Payment received from engineer recorded successfully."
            : action === "work"
              ? "Software work recorded successfully."
            : action === "payment-out"
              ? "Payment to engineer recorded successfully. Engineer balance has been updated."
              : "Starting balance recorded successfully.";
    setMessage(successMessage);
    resetAction();
    await Promise.all([load(), selectEngineer(selectedId)]);
    setSaving(false);
  }

  function downloadDebitPdf() {
    if (!selectedEngineer || debitTransactions.length === 0) {
      setMessage("There are no debit transactions in the selected period to export.");
      return;
    }
    window.print();
  }

  const actionLabels: Record<NonNullable<Action>, string> = {
    parts: "Give parts to engineer",
    return: "Return parts",
    payment: "Record engineer payment",
    "payment-out": "Pay engineer",
    work: "Record software work",
    replacement: "Give replacement part",
    used: "Mark part used",
    "part-paid": "Mark part paid",
    opening: "Opening balance",
  };

  const inputClass = "mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm outline-none focus:border-teal-500 focus:ring-2 focus:ring-teal-500/15";

  if (loading) {
    return (
      <AppLayout>
        <div className="space-y-4 p-1">
          <div className="h-8 w-48 animate-pulse rounded bg-slate-100" />
          <div className="h-36 animate-pulse rounded-2xl bg-slate-100" />
        </div>
      </AppLayout>
    );
  }

  return (
    <AppLayout>
      <style jsx global>{`
        @media print {
          body * { visibility: hidden !important; }
          .engineer-debit-report, .engineer-debit-report * { visibility: visible !important; }
          .engineer-debit-report { position: absolute; inset: 0; width: 100%; padding: 24px; background: white; color: black; }
          @page { margin: 12mm; }
        }
      `}</style>

      <div className="space-y-7">
        <header className="flex flex-wrap items-start justify-between gap-4 print:hidden">
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.16em] text-teal-600">Workshop operations</p>
            <h1 className="mt-1 font-heading text-3xl font-bold tracking-tight text-slate-950">Engineers</h1>
            <p className="mt-1 text-sm text-slate-500">Give out parts, record returns and track what each engineer owes.</p>
          </div>
          <Link href="/workspace" className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2 text-sm font-semibold text-slate-600 shadow-sm hover:border-teal-200 hover:text-teal-700">
            <ArrowLeft className="size-4" /> Back to Home
          </Link>
        </header>

        {error && <div className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-700 print:hidden">{error}</div>}
        {message && <div className="rounded-xl border border-teal-200 bg-teal-50 p-3 text-sm text-teal-800 print:hidden">{message}</div>}

        <section className="engineer-debit-report hidden print:block">
          <div className="mb-6 border-b pb-4">
            <h1 className="text-2xl font-bold">AMEZING — Engineer Debit Statement</h1>
            <p className="mt-1 text-lg font-semibold">Engineer: {selectedEngineer?.name ?? ""}</p>
            <p>Period: {periodLabel}</p>
            {selectedEngineer?.phone && <p>Phone: {selectedEngineer.phone}</p>}
          </div>
          <div className="mb-5 grid grid-cols-3 gap-4">
            <div className="rounded border p-3"><p className="text-xs">Debit transactions</p><p className="text-xl font-bold">{debitTransactions.length}</p></div>
            <div className="rounded border p-3"><p className="text-xs">Period debit</p><p className="text-xl font-bold">{money(debitTotal)}</p></div>
            <div className="rounded border p-3"><p className="text-xs">Current outstanding balance</p><p className="text-xl font-bold">{money(Number(selectedBalance?.balance ?? 0))}</p></div>
          </div>
          <table className="w-full border-collapse text-sm">
            <thead><tr className="border-b-2"><th className="p-2 text-left">Date</th><th className="p-2 text-left">Description</th><th className="p-2 text-left">Type</th><th className="p-2 text-right">Debit</th></tr></thead>
            <tbody>{debitTransactions.map((transaction) => <tr key={transaction.id} className="border-b"><td className="p-2">{new Date(transaction.transaction_date).toLocaleDateString()}</td><td className="p-2">{transaction.description}</td><td className="p-2">{transactionLabel[transaction.transaction_type] ?? transaction.transaction_type}</td><td className="p-2 text-right">{money(Number(transaction.debit))}</td></tr>)}</tbody>
          </table>
          <div className="mt-8 border-t pt-4 text-xs">Generated from AMEZING Repair Suite • {new Date().toLocaleString()}</div>
        </section>

        {showEngineerForm && (
          <Card className="border-slate-200 shadow-sm print:hidden">
            <CardHeader>
              <div className="flex items-center justify-between">
                <div>
                  <CardTitle className="font-heading text-lg">{editingEngineer ? "Edit engineer" : "Add engineer"}</CardTitle>
                  <p className="mt-1 text-sm text-slate-500">Account history is preserved when an engineer is deactivated.</p>
                </div>
                <button type="button" onClick={() => setShowEngineerForm(false)} className="text-sm font-medium text-slate-500 hover:text-slate-800">Cancel</button>
              </div>
            </CardHeader>
            <CardContent>
              <form onSubmit={submitEngineer}>
                <div className="grid gap-4 md:grid-cols-2">
                  <label className="text-sm font-medium text-slate-700">Name *<input required value={engineerForm.name ?? ""} onChange={(e) => setEngineerForm({ ...engineerForm, name: e.target.value })} className={inputClass} /></label>
                  <label className="text-sm font-medium text-slate-700">Phone<input value={engineerForm.phone ?? ""} onChange={(e) => setEngineerForm({ ...engineerForm, phone: e.target.value })} className={inputClass} /></label>
                  <label className="text-sm font-medium text-slate-700">Business name<input value={engineerForm.business_name ?? ""} onChange={(e) => setEngineerForm({ ...engineerForm, business_name: e.target.value })} className={inputClass} /></label>
                  <label className="text-sm font-medium text-slate-700">Address<input value={engineerForm.address ?? ""} onChange={(e) => setEngineerForm({ ...engineerForm, address: e.target.value })} className={inputClass} /></label>
                  <label className="text-sm font-medium text-slate-700 md:col-span-2">Notes<textarea value={engineerForm.notes ?? ""} onChange={(e) => setEngineerForm({ ...engineerForm, notes: e.target.value })} rows={2} className={inputClass} /></label>
                </div>
                <Button disabled={saving} type="submit" className="mt-4">{saving ? "Saving..." : editingEngineer ? "Save changes" : "Add engineer"}</Button>
              </form>
            </CardContent>
          </Card>
        )}

        <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)] print:hidden">
          <Card className="border-slate-200 shadow-sm">
            <div className="flex items-center justify-between gap-3 border-b border-slate-100 p-5">
              <div>
                <CardTitle className="font-heading text-lg">Engineer accounts</CardTitle>
                <p className="mt-1 text-sm text-slate-500">Balance = debit minus credit.</p>
              </div>
              <Button size="sm" onClick={openCreate}><Plus className="size-4" /> Add engineer</Button>
            </div>
            <div className="divide-y divide-slate-100">
              {engineers.length === 0 ? (
                <div className="flex flex-col items-center gap-2 p-10 text-center text-slate-500">
                  <UserRound className="size-6 text-slate-300" />
                  {engineers.length === 0 ? "No engineers found." : "No engineers match this search or filter."}
                </div>
              ) : visibleEngineers.map((engineer) => {
                const balance = balanceMap.get(engineer.id);
                const owing = Number(balance?.balance ?? 0) > 0;
                return (
                  <div key={engineer.id} className={`p-4 transition ${selectedId === engineer.id ? "bg-teal-50/60" : "hover:bg-slate-50"}`}>
                    <div className="flex items-start gap-3">
                      <button type="button" onClick={() => void selectEngineer(engineer.id)} className="min-w-0 flex-1 text-left">
                        <div className="flex items-center justify-between gap-4">
                          <div className="min-w-0">
                            <p className="truncate font-semibold text-slate-900">{engineer.name}</p>
                            <p className="truncate text-sm text-slate-500">{engineer.phone || engineer.business_name || "No contact details"}</p>
                          </div>
                          <span className={`font-heading font-bold ${owing ? "text-rose-600" : "text-slate-900"}`}>{money(Number(balance?.balance ?? 0))}</span>
                        </div>
                        <div className="mt-2 flex items-center justify-between text-xs text-slate-500">
                          <Badge variant={engineer.status === "active" ? "secondary" : "outline"} className="capitalize">{engineer.status}</Badge>
                          <span className="flex flex-wrap justify-end gap-x-3 gap-y-1 text-[11px]"><span>Given: {money(Number(balance?.total_debit ?? 0))}</span><span>Paid/credited: {money(Number(balance?.total_credit ?? 0))}</span><span className={owing ? "font-bold text-rose-600" : "font-semibold text-emerald-700"}>{owing ? "Engineer owes" : Number(balance?.balance ?? 0) < 0 ? "Shop owes" : "Settled"}: {money(Math.abs(Number(balance?.balance ?? 0)))}</span></span>
                        </div>
                      </button>
                      <div className="flex shrink-0 gap-1.5">
                        <button type="button" onClick={() => openEdit(engineer)} className="rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-50">Edit</button>
                        <button disabled={saving} type="button" onClick={() => void toggleStatus(engineer)} className="rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-50 disabled:opacity-50">{engineer.status === "active" ? "Deactivate" : "Activate"}</button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </Card>

          <Card className="border-slate-200 shadow-sm">
            {!selectedEngineer ? (
              <div className="flex min-h-[420px] flex-col items-center justify-center gap-2 p-8 text-center text-slate-500">
                <Wallet className="size-6 text-slate-300" />
                Choose an engineer to see parts and payments.
              </div>
            ) : (
              <>
                <div className="border-b border-slate-100 p-5">
                  <div className="flex flex-wrap items-start justify-between gap-4">
                    <div>
                      <h2 className="font-heading text-xl font-semibold text-slate-950">{selectedEngineer.name}</h2>
                      <p className="text-sm text-slate-500">{selectedEngineer.phone || "No phone number"}</p>
                    </div>
                    <div className="text-right">
                      <p className="text-xs font-medium uppercase tracking-wide text-slate-400">{Number(selectedBalance?.balance ?? 0) > 0 ? "Engineer owes shop" : Number(selectedBalance?.balance ?? 0) < 0 ? "Shop owes engineer" : "Account settled"}</p>
                      <p className={`font-heading text-2xl font-bold ${Number(selectedBalance?.balance ?? 0) > 0 ? "text-rose-600" : "text-slate-950"}`}>{money(Number(selectedBalance?.balance ?? 0))}</p>
                    </div>
                  </div>
                  <div className="mt-4 grid grid-cols-1 gap-2 sm:grid-cols-3">
                    <div className="rounded-xl border border-slate-200 bg-slate-50 p-3"><p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">Total debits</p><p className="mt-1 font-heading text-lg font-bold text-slate-900">{money(Number(selectedBalance?.total_debit ?? 0))}</p><p className="text-[11px] text-slate-500">Parts, work and charges</p></div>
                    <div className="rounded-xl border border-slate-200 bg-slate-50 p-3"><p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">Total credits / paid</p><p className="mt-1 font-heading text-lg font-bold text-emerald-700">{money(Number(selectedBalance?.total_credit ?? 0))}</p><p className="text-[11px] text-slate-500">Returns, payments and credits</p></div>
                    <div className="rounded-xl border border-slate-200 bg-slate-50 p-3"><p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">Net account balance</p><p className="mt-1 font-heading text-lg font-bold text-slate-900">{money(Math.abs(Number(selectedBalance?.balance ?? 0)))}</p><p className="text-[11px] text-slate-500">{Number(selectedBalance?.balance ?? 0) > 0 ? "Engineer owes shop" : Number(selectedBalance?.balance ?? 0) < 0 ? "Shop owes engineer" : "Fully settled"}</p></div>
                  </div>
                  <div className="mt-4 flex flex-wrap gap-2">
                    <Button size="sm" onClick={() => setAction("parts")}>Give parts</Button>
                    <Button size="sm" variant="outline" onClick={() => setAction("return")}>Return</Button>
                    <Button size="sm" variant="outline" onClick={() => setAction("replacement")}>Replace faulty part</Button>
                    <Button size="sm" variant="outline" onClick={() => setAction("payment")}>Record payment</Button>
                    <Button size="sm" variant="outline" onClick={() => setAction("work")}>Software service</Button>
                    <Button size="sm" variant="outline" onClick={() => setAction("payment-out")}>Pay engineer</Button>
                    <Button size="sm" variant="outline" onClick={() => setAction("opening")}>Opening balance</Button>
                  </div>
                  <div className="mt-4 rounded-xl border border-slate-200 bg-slate-50 p-4">
                    <div className="flex items-center justify-between gap-3"><h3 className="font-semibold text-slate-900">Currently out</h3><span className="text-sm font-semibold text-rose-600">{money(partLedger.out.reduce((s:number,x:any)=>s+Number(x.quantity)*Number(x.unit_price),0)-partLedger.returned.reduce((s:number,x:any)=>s+Number(x.quantity)*Number(x.unit_price),0)-partLedger.used.reduce((s:number,x:any)=>s+Number(x.quantity)*Number(x.unit_price),0)-partLedger.paid.reduce((s:number,x:any)=>s+Number(x.quantity)*Number(x.unit_price),0))}</span></div>
                    <div className="mt-3 space-y-2">
                      {inventory.filter(isEngineerPart).map((item) => {
                        const out=partLedger.out.filter((x:any)=>x.inventory_id===item.id).reduce((s:number,x:any)=>s+Number(x.quantity),0);
                        const ret=partLedger.returned.filter((x:any)=>x.inventory_id===item.id).reduce((s:number,x:any)=>s+Number(x.quantity),0);
                        const used=partLedger.used.filter((x:any)=>x.inventory_id===item.id).reduce((s:number,x:any)=>s+Number(x.quantity),0);
                        const paid=partLedger.paid.filter((x:any)=>x.inventory_id===item.id).reduce((s:number,x:any)=>s+Number(x.quantity),0);
                        const left=out-ret-used-paid;
                        if(left<=0)return null;
                        return <div key={item.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-white p-3 border border-slate-200"><div><p className="text-sm font-semibold">{item.item_name}</p><p className="text-xs text-slate-500">Qty out: {left} · {money(left*Number(item.selling_price))}</p></div><div className="flex gap-1.5"><Button size="sm" variant="outline" type="button" onClick={()=>{setInventoryId(item.id);setQuantity(1);setAction("return");}}>Return</Button><Button size="sm" variant="outline" type="button" onClick={()=>{setInventoryId(item.id);setQuantity(1);setAction("used");}}>Used</Button><Button size="sm" type="button" onClick={()=>{setInventoryId(item.id);setQuantity(1);setPaymentMethod("cash");setAction("part-paid");}}>Paid</Button></div></div>;
                      })}
                      {!inventory.some((item)=>{const o=partLedger.out.filter((x:any)=>x.inventory_id===item.id).reduce((s:number,x:any)=>s+Number(x.quantity),0);const r=partLedger.returned.filter((x:any)=>x.inventory_id===item.id).reduce((s:number,x:any)=>s+Number(x.quantity),0);const u=partLedger.used.filter((x:any)=>x.inventory_id===item.id).reduce((s:number,x:any)=>s+Number(x.quantity),0);const p=partLedger.paid.filter((x:any)=>x.inventory_id===item.id).reduce((s:number,x:any)=>s+Number(x.quantity),0);return o-r-u-p>0;}) && <p className="text-sm text-slate-500">Nothing currently outstanding.</p>}
                    </div>
                  </div>
                  <div className="mt-4 rounded-xl border border-teal-100 bg-teal-50 p-4"><div className="flex items-center justify-between"><div><p className="text-xs font-semibold uppercase tracking-wide text-teal-700">Today</p><p className="font-semibold text-slate-900">Engineer collections</p></div><p className="text-xl font-bold text-slate-950">{money(dailySummary.reduce((s:number,x:any)=>s+Number(x.total_out||0),0))}</p></div><div className="mt-2 text-xs text-slate-600">{dailySummary.filter((x:any)=>Number(x.total_out)>0).map((x:any)=><span key={x.engineer_id} className="mr-3">{x.engineer_name}: {money(Number(x.total_out))}</span>)}</div></div>                  <div className="mt-3"><EngineerShareStatementButton engineer={selectedEngineer} balance={selectedBalance} transactions={filteredTransactions} /></div>
                </div>

                {action && (
                  <form onSubmit={submitAction} className="border-b border-slate-100 bg-slate-50/60 p-5">
                    <div className="mb-4 flex items-center justify-between">
                      <div>
                        <h3 className="font-heading font-semibold text-slate-900">{actionLabels[action]}</h3>
                        {action === "return" && <p className="mt-1 text-xs text-slate-500">Normal return goes back to sellable stock. Faulty return is kept separately and does not increase sellable stock.</p>}
                        {action === "replacement" && <p className="mt-1 text-xs text-slate-500">A replacement consumes stock but adds ₦0 debt to the engineer and links back to the faulty return.</p>}
                        {action === "payment-out" && <p className="mt-1 text-xs text-slate-500">This records money the shop paid to the engineer.</p>}
                        {action === "work" && <p className="mt-1 text-xs text-slate-500">Software work is recorded separately from physical parts.</p>}
                        {action === "payment-out" && <p className="mt-1 text-xs text-slate-500">This records money paid by the shop to the engineer and reduces the engineer&apos;s outstanding balance.</p>}
                      </div>
                      <button type="button" onClick={resetAction} className="text-sm font-medium text-slate-500 hover:text-slate-800">Cancel</button>
                    </div>

                    {(action === "parts" || action === "return" || action === "replacement" || action === "used" || action === "part-paid") ? (
                      <div className="grid gap-4 md:grid-cols-3">
                        {action === "parts" ? (
  <div className="md:col-span-3 rounded-2xl border border-slate-200 bg-white p-4">
    <p className="text-sm font-bold text-slate-900">Choose phone part</p>
    <p className="mt-1 text-xs text-slate-500">Brand → part type → model → exact item.</p>
    <div className="mt-4 flex flex-wrap gap-2">{partBrands.map((brand) => <button key={brand} type="button" onClick={() => { setPartBrand(brand); setPartType(""); setPartModel(""); setInventoryId(""); }} className={"rounded-xl border px-3 py-2 text-sm font-semibold " + (partBrand === brand ? "border-teal-700 bg-teal-700 text-white" : "border-slate-200 bg-white text-slate-700")}>{brand}</button>)}</div>
    {partBrand && <><p className="mt-4 text-xs font-bold uppercase tracking-wide text-slate-500">Part type</p><div className="mt-2 flex flex-wrap gap-2">{partTypes.map((type) => <button key={type} type="button" onClick={() => { setPartType(type); setPartModel(""); setInventoryId(""); }} className={"rounded-xl border px-3 py-2 text-sm font-semibold " + (partType === type ? "border-teal-700 bg-teal-700 text-white" : "border-slate-200 bg-white text-slate-700")}>{type}</button>)}</div></>}
    {partType && partModels.length > 0 && <><p className="mt-4 text-xs font-bold uppercase tracking-wide text-slate-500">Model</p><div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-6">{partModels.map((model) => <button key={model} type="button" onClick={() => { setPartModel(model ?? ""); setInventoryId(""); }} className={"rounded-xl border p-3 text-left " + (partModel === model ? "border-teal-500 bg-teal-50" : "border-slate-200 bg-white")}><p className="text-sm font-semibold text-slate-900">{model}</p></button>)}</div></>}
    {partModel && <div className="mt-4 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">{selectedPartItems.map((item) => <button key={item.id} type="button" disabled={item.quantity <= 0} onClick={() => { setInventoryId(item.id); setUnitPrice(String(item.selling_price)); }} className={"rounded-xl border p-3 text-left " + (inventoryId === item.id ? "border-teal-500 bg-teal-50" : "border-slate-200 bg-white") + " disabled:opacity-40"}><p className="text-sm font-semibold text-slate-900">{item.item_name}</p><p className="mt-1 text-xs text-slate-500">{money(item.selling_price)} · {item.quantity} in stock</p></button>)}</div>}
  </div>
) : (
  <label className="text-sm font-medium text-slate-700 md:col-span-2">Part
    <select value={inventoryId} onChange={(e) => setInventoryId(e.target.value)} className={inputClass}>
      <option value="">Select allowed engineer part</option>
      {inventory.filter(isEngineerPart).map((item) => <option key={item.id} value={item.id}>{item.item_name} — {money(item.selling_price)} (stock: {item.quantity})</option>)}
    </select>
  </label>
)}
                        {action === "return" && <label className="text-sm font-medium text-slate-700">Condition<select value={returnCondition} onChange={(e) => setReturnCondition(e.target.value as "normal" | "faulty")} className={inputClass}><option value="normal">Normal — back to stock</option><option value="faulty">Faulty — keep separate</option></select></label>}
                        {(action === "parts") && <label className="text-sm font-medium text-slate-700">Unit price<input type="number" min="0" step="0.01" value={unitPrice} onChange={(e) => setUnitPrice(e.target.value)} className={inputClass} /></label>}
                        {action === "replacement" && <label className="text-sm font-medium text-slate-700 md:col-span-2">Faulty return<select required value={faultyReturnId} onChange={(e) => setFaultyReturnId(e.target.value)} className={inputClass}><option value="">Select the faulty return</option>{transactions.filter((t) => t.transaction_type === "faulty_return").map((t) => <option key={t.reference_id ?? t.id} value={t.reference_id ?? ""}>{t.description} · {new Date(t.transaction_date).toLocaleDateString()}</option>)}</select></label>}
                        <label className="text-sm font-medium text-slate-700 md:col-span-2">Notes<input value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Optional" className={inputClass} /></label>
                      </div>
                    ) : (
                      <div className="grid gap-4 md:grid-cols-2">
                        {action === "work" && <label className="text-sm font-medium text-slate-700 md:col-span-2">Software service<input required value={workDescription} onChange={(e) => setWorkDescription(e.target.value)} placeholder="e.g. FRP / flashing / unlocking" className={inputClass} /></label>}
                        <label className="text-sm font-medium text-slate-700">Amount<input required type="number" min="0.01" step="0.01" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="0.00" className={inputClass} /></label>
                        {(action === "payment" || action === "payment-out") && (
                          <label className="text-sm font-medium text-slate-700">Payment method
                            <select value={paymentMethod} onChange={(e) => setPaymentMethod(e.target.value)} className={inputClass}>
                              <option value="cash">Cash</option>
                              <option value="transfer">Transfer</option>
                              <option value="pos">POS</option>
                              <option value="other">Other</option>
                            </select>
                          </label>
                        )}
                        <label className="text-sm font-medium text-slate-700 md:col-span-2">Notes<input value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Optional" className={inputClass} /></label>
                      </div>
                    )}

                    <Button disabled={saving} type="submit" className="mt-4">{saving ? "Saving..." : action === "payment-out" ? "Record payment to engineer" : action === "payment" ? "Record payment received" : "Save transaction"}</Button>
                  </form>
                )}

                <div className="p-5">
                  <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <h3 className="font-heading font-semibold text-slate-900">Transaction history</h3>
                      <span className="text-sm text-slate-500">{filteredTransactions.length} of {transactions.length} transactions</span>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      <select aria-label="Filter transaction period" value={period} onChange={(e) => setPeriod(e.target.value as Period)} className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm outline-none focus:border-teal-500">
                        <option value="all">All time</option>
                        <option value="day">Today</option>
                        <option value="week">This week</option>
                        <option value="month">This month</option>
                        <option value="year">This year</option>
                      </select>
                      <button type="button" onClick={downloadDebitPdf} className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm font-medium text-slate-600 hover:border-teal-200 hover:text-teal-700">Download debit PDF</button>
                    </div>
                  </div>

                  <div className="mb-4 grid gap-3 sm:grid-cols-3">
                    <div className="rounded-xl border border-slate-200 bg-white p-3 shadow-sm"><p className="text-xs text-slate-500">Period</p><p className="font-heading font-semibold text-slate-900">{periodLabel}</p></div>
                    <div className="rounded-xl border border-slate-200 bg-white p-3 shadow-sm"><p className="text-xs text-slate-500">Period debits</p><p className="font-heading font-semibold text-slate-900">{money(debitTotal)}</p></div>
                    <div className="rounded-xl border border-slate-200 bg-white p-3 shadow-sm"><p className="text-xs text-slate-500">Current balance</p><p className="font-heading font-semibold text-slate-900">{money(Number(selectedBalance?.balance ?? 0))}</p></div>
                  </div>

                  {detailLoading ? (
                    <p className="py-8 text-center text-slate-500">Loading ledger...</p>
                  ) : filteredTransactions.length === 0 ? (
                    <p className="rounded-xl border border-dashed border-slate-200 bg-slate-50/60 p-8 text-center text-slate-500">No transactions in this period.</p>
                  ) : (
                    <div className="overflow-x-auto rounded-xl border border-slate-100">
                      <table className="w-full text-sm">
                        <thead className="bg-slate-50 text-xs uppercase tracking-wide text-slate-500">
                          <tr>
                            <th className="px-3 py-3 text-left">Date</th>
                            <th className="px-3 py-3 text-left">Description</th>
                            <th className="px-3 py-3 text-left">Type</th>
                            <th className="px-3 py-3 text-right">Debit</th>
                            <th className="px-3 py-3 text-right">Credit</th>
                            <th className="px-3 py-3 text-right">Balance</th>
                          </tr>
                        </thead>
                        <tbody>
                          {[...filteredTransactions].reverse().map((transaction, index, chronological) => {
                            const running = chronological.slice(0, index + 1).reduce((sum, row) => sum + Number(row.debit) - Number(row.credit), 0);
                            return (
                              <tr key={transaction.id} className="border-t border-slate-100">
                                <td className="whitespace-nowrap px-3 py-3 text-slate-600">{new Date(transaction.transaction_date).toLocaleDateString()}</td>
                                <td className="px-3 py-3 text-slate-700">{transaction.description}</td>
                                <td className="px-3 py-3 text-slate-500">{transactionLabel[transaction.transaction_type] ?? transaction.transaction_type}</td>
                                <td className="px-3 py-3 text-right text-slate-700">{Number(transaction.debit) ? money(Number(transaction.debit)) : "—"}</td>
                                <td className="px-3 py-3 text-right text-slate-700">{Number(transaction.credit) ? money(Number(transaction.credit)) : "—"}</td>
                                <td className="px-3 py-3 text-right font-semibold text-slate-900">{money(running)}</td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              </>
            )}
          </Card>
        </div>
      </div>
    </AppLayout>
  );
}

"use server";

import { createClient } from "@/lib/supabase/server";

export type AssistantResult = { ok: boolean; text: string; conversationId?: string };
export type AssistantConversationMessage = { role: "user" | "assistant"; content: string };

type Row = Record<string, unknown>;
const MAX_QUESTION_LENGTH = 2000;
const MAX_CONTEXT_CHARS = 90_000;

function boundedText(value: string, max: number) { return value.length <= max ? value : `${value.slice(0, max)}\n[context truncated]`; }
function rows(value: unknown): Row[] { return Array.isArray(value) ? value.filter((v): v is Row => !!v && typeof v === "object") : []; }
function num(row: Row, ...keys: string[]) { for (const key of keys) { const n = Number(row[key]); if (Number.isFinite(n)) return n; } return 0; }
function text(row: Row, ...keys: string[]) { for (const key of keys) { if (row[key] !== null && row[key] !== undefined) return String(row[key]); } return ""; }
function dateOf(row: Row, ...keys: string[]) { return text(row, ...keys).slice(0, 10); }
function todayInLagos() { return new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Lagos" }).format(new Date()); }
function daysAgo(date: string, today: string) { const a = Date.parse(`${date}T00:00:00Z`); const b = Date.parse(`${today}T00:00:00Z`); return Number.isFinite(a) && Number.isFinite(b) ? Math.floor((b - a) / 86400000) : null; }

async function authenticatedClient() {
  const supabase = await createClient();
  const { data: { user }, error } = await supabase.auth.getUser();
  if (error || !user) return { supabase, user: null };
  return { supabase, user };
}

export async function getAssistantConversation(conversationId?: string): Promise<{ ok: boolean; messages: AssistantConversationMessage[] }> {
  if (!conversationId) return { ok: true, messages: [] };
  const { supabase, user } = await authenticatedClient();
  if (!user) return { ok: false, messages: [] };
  const { data: conversation } = await supabase.from("assistant_conversations").select("id").eq("id", conversationId).eq("created_by", user.id).maybeSingle();
  if (!conversation) return { ok: false, messages: [] };
  const { data, error } = await supabase.from("assistant_messages").select("role,content").eq("conversation_id", conversation.id).order("created_at", { ascending: true }).limit(100);
  if (error) return { ok: false, messages: [] };
  return { ok: true, messages: (data ?? []).filter((m): m is AssistantConversationMessage => (m.role === "user" || m.role === "assistant") && typeof m.content === "string") };
}

export async function askAssistant(question: string, conversationId?: string, initiatedByAssistant = false): Promise<AssistantResult> {
  const cleanQuestion = initiatedByAssistant ? "Prepare today's shop briefing" : question.trim();
  if (!cleanQuestion) return { ok: false, text: "Please ask a question." };
  if (cleanQuestion.length > MAX_QUESTION_LENGTH) return { ok: false, text: `Please keep your question under ${MAX_QUESTION_LENGTH.toLocaleString()} characters.` };

  const { supabase, user } = await authenticatedClient();
  if (!user) return { ok: false, text: "Your session has expired. Please sign in again." };
  const { data: profile } = await supabase.from("profiles").select("full_name,role,company_id").eq("id", user.id).maybeSingle();
  if (!profile?.company_id) return { ok: false, text: "Your Amezing account is not fully configured yet. Please contact the owner." };
  const companyId = profile.company_id;
  const paidApiEnabled = false; // Amezing assistant is intentionally free-only; no paid provider calls.
  if (paidApiEnabled && !process.env.OPENAI_API_KEY) {
    return { ok: false, text: "Paid AI mode is enabled, but OPENAI_API_KEY is not configured. Disable AMEZING_AI_MODE to use the free local assistant." };
  }
  if (paidApiEnabled && !process.env.OPENAI_MODEL) {
    return { ok: false, text: "Paid AI mode is enabled, but OPENAI_MODEL is not configured. Set a supported model or disable AMEZING_AI_MODE." };
  }

  const queryResults = await Promise.all([
    supabase.from("repairs").select("*").eq("company_id", companyId).order("created_at", { ascending: false }).limit(100),
    supabase.from("inventory").select("*").eq("company_id", companyId).order("quantity", { ascending: true }).limit(150),
    supabase.from("customers").select("*").eq("company_id", companyId).order("created_at", { ascending: false }).limit(120),
    supabase.from("technical_services").select("*").eq("company_id", companyId).order("name").limit(100),
    supabase.from("engineers").select("*").eq("company_id", companyId).limit(100),
    supabase.from("sales").select("*").eq("company_id", companyId).order("sale_date", { ascending: false }).limit(120),
    supabase.from("customer_debt_ledger").select("*").eq("company_id", companyId).order("created_at", { ascending: false }).limit(150),
    supabase.from("engineer_transactions").select("id,engineer_id,transaction_type,description,debit,credit,payment_method,transaction_date,notes,created_at").eq("company_id", companyId).order("transaction_date", { ascending: false }).limit(500),
    supabase.rpc("get_dashboard_summary"),
  ]);
  const queryError = queryResults.find((result) => result.error)?.error;
  if (queryError) {
    console.error("Amezing Assistant data query error", queryError);
    return { ok: false, text: "I couldn't read all the shop records needed for that answer. Please check your connection and access, then try again." };
  }
  const [repairsResult, inventoryResult, customersResult, servicesResult, engineersResult, salesResult, debtsResult, engineerTransactionsResult, dashboardResult] = queryResults;
  const repairs = repairsResult.data;
  const inventory = inventoryResult.data;
  const customers = customersResult.data;
  const services = servicesResult.data;
  const engineers = engineersResult.data;
  const sales = salesResult.data;
  const debts = debtsResult.data;
  const engineerTransactions = engineerTransactionsResult.data;
  const dashboard = dashboardResult.data;

  const currentDate = todayInLagos();
  const salesRows = rows(sales), repairRows = rows(repairs), inventoryRows = rows(inventory), customerRows = rows(customers), engineerRows = rows(engineers), debtRows = rows(debts), engineerTransactionRows = rows(engineerTransactions);
  const todaySales = salesRows.filter(r => dateOf(r, "sale_date", "sales_date", "created_at") === currentDate);
  const recentSales = salesRows.filter(r => { const d = dateOf(r, "sale_date", "sales_date", "created_at"); const age = daysAgo(d, currentDate); return age !== null && age >= 0 && age <= 6; });
  const todayRepairs = repairRows.filter(r => dateOf(r, "created_at", "repair_date") === currentDate);
  const openRepairs = repairRows.filter(r => !["completed", "delivered", "collected", "cancelled", "closed"].includes(text(r, "status").toLowerCase()));
  const lowStock = inventoryRows.filter(r => num(r, "quantity", "stock", "current_quantity") <= Math.max(0, num(r, "reorder_level", "low_stock_threshold", "minimum_stock")));
  const salesTotal = (list: Row[]) => list.reduce((s, r) => s + num(r, "total", "grand_total", "amount"), 0);
  const customerDebtTotal = debtRows.reduce((s, r) => s + Math.max(0, num(r, "balance", "outstanding", "debit", "amount_due")), 0);
  const engineerSignals = engineerRows.map(e => {
    const id = text(e, "id", "engineer_id"), name = text(e, "full_name", "name", "engineer_name") || "Unnamed engineer";
    const related = engineerTransactionRows.filter(t => text(t, "engineer_id") === id);
    const debit = related.reduce((s, t) => s + Math.max(0, num(t, "debit")), 0), credit = related.reduce((s, t) => s + Math.max(0, num(t, "credit")), 0);
    const payments = related.filter(t => text(t, "transaction_type").toLowerCase() === "payment_in");
    const lastPaymentDate = payments.map(t => dateOf(t, "transaction_date", "created_at")).filter(Boolean).sort().at(-1) ?? "";
    return { name, balance: debit - credit, transactionCount: related.length, paymentCount: payments.length, lastPaymentDate, lastPaymentAgeDays: lastPaymentDate ? daysAgo(lastPaymentDate, currentDate) : null };
  }).filter(e => e.balance > 0 || e.transactionCount > 0).sort((a, b) => b.balance - a.balance);

  const intelligence = {
    today: { date: currentDate, salesCount: todaySales.length, salesTotal: salesTotal(todaySales), repairsCreated: todayRepairs.length },
    last7Days: { salesCount: recentSales.length, salesTotal: salesTotal(recentSales), averageDailySales: salesTotal(recentSales) / 7 },
    repairs: { openCount: openRepairs.length, createdToday: todayRepairs.length },
    inventory: { itemCount: inventoryRows.length, lowStockCount: lowStock.length, lowStockItems: lowStock.slice(0, 25).map(r => ({ name: text(r, "name", "item_name", "product_name"), quantity: num(r, "quantity", "stock", "current_quantity"), reorderLevel: num(r, "reorder_level", "low_stock_threshold", "minimum_stock") })) },
    customers: { count: customerRows.length }, debts: { customerDebtRows: debtRows.length, customerDebtTotal }, engineers: { count: engineerRows.length, balances: engineerSignals }, dashboard,
  };

  let conversation = conversationId;
  if (conversation) {
    const { data: existing } = await supabase.from("assistant_conversations").select("id").eq("id", conversation).eq("created_by", user.id).eq("company_id", companyId).maybeSingle();
    if (!existing) conversation = undefined;
  }
  if (!conversation) {
    const { data: created, error } = await supabase.from("assistant_conversations").insert({ company_id: companyId, created_by: user.id, title: cleanQuestion.slice(0, 80) }).select("id").single();
    if (error || !created) return { ok: false, text: "I couldn't start this conversation. Please try again." };
    conversation = created.id;
  }
  if (!initiatedByAssistant) {
    const { error: userMessageError } = await supabase.from("assistant_messages").insert({ conversation_id: conversation, company_id: companyId, user_id: user.id, role: "user", content: cleanQuestion });
    if (userMessageError) return { ok: false, text: "I couldn't save your message. Please try again.", conversationId: conversation };
  }

  // The default assistant mode is local and free: no paid AI API is called unless
  // the owner explicitly opts in with AMEZING_AI_MODE=api.
  if (!paidApiEnabled) {
    const q = cleanQuestion.toLowerCase();
    const money = new Intl.NumberFormat("en-NG", { style: "currency", currency: "NGN", maximumFractionDigits: 0 });
    let resultText: string;
    if (/(briefing|prepare today|good morning|start the day|daily summary|shop status)/.test(q)) {
      const topDebtors = debtRows.map((r) => ({ name: text(r, "customer_name", "name", "full_name") || "Customer account", balance: Math.max(0, num(r, "balance", "outstanding", "amount_due")) })).filter((r) => r.balance > 0).sort((a, b) => b.balance - a.balance).slice(0, 3);
      const debtorStatus = topDebtors.length ? `Largest positive customer balances in the loaded records: ${topDebtors.map((d) => `${d.name} (${money.format(d.balance)})`).join(", ")}.` : "No positive customer balance was identified in the loaded debt records.";
      resultText = `Good day. Here is your Amezing shop briefing for ${currentDate}.\\n\\nSales: ${todaySales.length} sale(s), ${money.format(salesTotal(todaySales))} recorded today.\\nRepairs: ${openRepairs.length} job(s) still open.\\nStock: ${lowStock.length} item(s) at or below their configured reorder level.${lowStock.length ? ` First checks: ${lowStock.slice(0, 5).map((r) => text(r, "name", "item_name", "product_name") || "Unnamed item").join(", ")}.` : ""}\\nCustomer accounts: ${debtorStatus}\\n\\nSuggested order: confirm the shop opening and cash float, review urgent repairs, physically verify low stock, then follow up the largest outstanding customer accounts. I have only read the records; I have not changed anything.`;
    } else if (/(sales?|revenue|turnover|sold|income)/.test(q)) {
      resultText = `Sales records for ${currentDate}: ${todaySales.length} sale(s), totalling ${money.format(salesTotal(todaySales))}. The last seven days show ${recentSales.length} sale(s), totalling ${money.format(salesTotal(recentSales))}; the simple daily average is ${money.format(salesTotal(recentSales) / 7)}. These figures describe the records returned by the system, not a confirmed explanation for sales performance.`;
    } else if (/(repair|repairs|job|jobs|technician|ticket)/.test(q)) {
      const statusCounts = openRepairs.reduce<Record<string, number>>((acc, item) => {
        const status = text(item, "status") || "Unspecified";
        acc[status] = (acc[status] ?? 0) + 1;
        return acc;
      }, {});
      const breakdown = Object.entries(statusCounts).map(([status, count]) => `${status}: ${count}`).join(", ");
      resultText = `The records currently show ${openRepairs.length} open repair(s), with ${todayRepairs.length} created today. Open repair status breakdown: ${breakdown || "no open repairs in the records loaded"}. Check each job's age, assigned technician and parts availability before promising a collection date.`;
    } else if (/(stock|inventory|restock|reorder|quantity|items)/.test(q)) {
      const items = lowStock.slice(0, 12).map(item => `${text(item, "name", "item_name", "product_name") || "Unnamed item"} (${num(item, "quantity", "stock", "current_quantity")} in stock; reorder at ${num(item, "reorder_level", "low_stock_threshold", "minimum_stock")})`);
      resultText = `I found ${lowStock.length} item(s) at or below their configured reorder threshold among ${inventoryRows.length} inventory records loaded. ${items.length ? items.join("; ") : "No low-stock items were identified using the configured thresholds."} Verify physical stock before placing an order.`;
    } else if (/(customer|customers|client)/.test(q) && !/(debt|debts|owe|owing|credit|outstanding)/.test(q)) {
      resultText = `The latest records loaded contain ${customerRows.length} customer profile(s). This is the number in the current query window, not necessarily the lifetime total. For a specific customer, search by their name or phone number in Customers.`;
    } else if (/(engineer|technician|staff|worker|payable|commission)/.test(q)) {
      const balances = engineerSignals.slice(0, 10).map(item => `${item.name}: ${money.format(item.balance)} net balance from the loaded engineer ledger entries`);
      resultText = `I found ${engineerSignals.length} engineer(s) with a balance or recorded transactions in the latest ledger entries. ${balances.join("; ") || "No engineer ledger activity was found in the records loaded."} These are engineer ledger figures and must not be combined with customer debts.`;
    } else if (/(debt|debts|owe|owing|credit|outstanding)/.test(q)) {
      resultText = `The customer debt ledger query returned ${debtRows.length} row(s). The simple sum of positive balance-like fields in those rows is ${money.format(customerDebtTotal)}. Please open Owed & Owing for the authoritative customer-by-customer outstanding balances; this quick summary should not be treated as a reconciled ledger total.`;
    } else {
      resultText = `I can check the shop's recorded sales, open repairs, low-stock items, customer records, engineer ledger activity and customer debt ledger. Try asking: "How much did we sell today?", "Which repairs are still open?", or "What stock needs attention?". This free mode uses the database records directly and does not call a paid AI service.`;
    }
    const { error: assistantMessageError } = await supabase.from("assistant_messages").insert({ conversation_id: conversation, company_id: companyId, user_id: user.id, role: "assistant", content: resultText });
    if (assistantMessageError) console.error("Amezing Assistant local save error", assistantMessageError);
    await supabase.from("assistant_conversations").update({ updated_at: new Date().toISOString() }).eq("id", conversation).eq("company_id", companyId);
    return { ok: true, text: resultText, conversationId: conversation };
  }

  const context = boundedText(JSON.stringify({ currentDate, profile, intelligence, records: { repairs: repairRows, inventory: inventoryRows, customers: customerRows, services: rows(services), engineers: engineerRows, sales: salesRows, customerDebtLedger: debtRows, engineerTransactions: engineerTransactionRows } }), MAX_CONTEXT_CHARS);
  const apiKey = process.env.OPENAI_API_KEY!;
  const model = process.env.OPENAI_MODEL!;

  const history = await supabase.from("assistant_messages").select("role,content").eq("conversation_id", conversation).order("created_at", { ascending: true }).limit(30);
  const historyText = boundedText((history.data ?? []).map(m => `${String(m.role).toUpperCase()}: ${String(m.content)}`).join("\n"), 50_000);
  const instructions = `You are Amezing Assistant, a practical business assistant for Amezing Limited.

Investigate the shop records and give the owner or authorized staff a useful answer. Do not sound like a SaaS product.

DATE: Today is ${currentDate} in Africa/Lagos. Use this exact date. A sale is dated by sale_date when available.

RULES:
1. Start with the finding, not a generic introduction.
2. Use deterministic signals first, then reason over them.
3. Separate FACT from INFERENCE. Never invent a cause.
4. Use concrete naira amounts, counts, dates and names when useful.
5. Keep customer debit and engineer balances separate. Never net different ledgers together.
6. For low sales, compare today with the 7-day average and inspect customer, repair and inventory signals.
7. For delayed repairs, inspect status, age, assigned person and balance. Do not invent an expected completion date.
8. For stock questions, inspect quantity and reorder thresholds and connect stock to sales or repairs where useful.
9. Never claim you changed a record, collected money, contacted someone or performed an action unless a real tool confirms it.
10. If the records cannot establish the cause, say what is missing.

Keep answers calm, direct and practical. Simple lookup: 1–2 sentences. Investigation: finding → evidence → meaning → next useful check.

LIVE AMEZING DATA:
${context}`;

  let response: Response;
  try {
    response = await fetch("https://api.openai.com/v1/responses", { method: "POST", headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" }, body: JSON.stringify({ model, instructions, input: historyText, store: false }) });
  } catch (error) {
    console.error("Amezing Assistant network error", error);
    return { ok: false, text: "I can't reach the AI service right now. Please try again shortly.", conversationId: conversation };
  }
  if (!response.ok) {
    const detail = await response.text(); console.error("Amezing Assistant provider error", response.status, detail);
    const message = response.status === 401 ? "The AI provider rejected the API key. Check OPENAI_API_KEY." : response.status === 429 ? "The AI service is temporarily rate-limited or out of available quota. Try again shortly." : `The AI service returned an error (${response.status}). Check the server configuration.`;
    return { ok: false, text: message, conversationId: conversation };
  }
  const payload = await response.json() as { output_text?: string; output?: Array<{ content?: Array<{ text?: string }> }> };
  const answer = payload.output_text?.trim() || payload.output?.flatMap(item => item.content ?? []).map(part => part.text ?? "").join("\n").trim();
  const resultText = answer || "I couldn't produce a response from the available Amezing records.";
  const { error: assistantMessageError } = await supabase.from("assistant_messages").insert({ conversation_id: conversation, company_id: companyId, user_id: user.id, role: "assistant", content: resultText });
  if (assistantMessageError) console.error("Amezing Assistant save error", assistantMessageError);
  await supabase.from("assistant_conversations").update({ updated_at: new Date().toISOString() }).eq("id", conversation).eq("company_id", companyId);
  return { ok: true, text: resultText, conversationId: conversation };
}

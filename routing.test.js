const test = require("node:test"), assert = require("node:assert/strict");
const { resolveApp, fallbackSubscriptionApp } = require("./src/routing");

const apps = {
  style: { planCodes: ["PLN_prem", "PLN_starter", "PLN_growth"] },
  qwesi: { planCodes: [] },
  hospital: { planCodes: [] },
  autodesk: { planCodes: [] },
};
const r = (data, event = "charge.success") => resolveApp({ event, data }, apps).app;

test("explicit metadata.application wins", () => {
  assert.equal(r({ metadata: { application: "style" } }), "style");
  assert.equal(r({ metadata: { app: "qwesi", product: "premium" } }), "qwesi");
});
test("unknown application tag is ignored, not trusted", () => {
  assert.equal(r({ metadata: { application: "evil" } }), null);
});
test("Qwesi credit purchase (today's metadata) -> qwesi", () => {
  assert.equal(r({ metadata: { userId: "u1", creditPurchase: true, credits: 100, platform: "whatsapp", channelId: "233" } }), "qwesi");
});
test("Qwesi dashboard payment link -> qwesi", () => {
  assert.equal(r({ metadata: { type: "admin_payment_link", source: "dashboard" } }), "qwesi");
});
test("Style digital order / premium / api (today's metadata) -> style", () => {
  assert.equal(r({ metadata: { orderId: "a".repeat(24), userId: "u", product: "digital_order" } }), "style");
  assert.equal(r({ metadata: { userId: "u", product: "premium", displayAmount: 29.99 } }), "style");
  assert.equal(r({ metadata: { userId: "u", product: "api", apiTier: "starter" } }), "style");
  assert.equal(r({ metadata: { type: "api_overage", overageType: "segmented" } }), "style");
});
test("subscription renewal with empty metadata is routed by plan code", () => {
  assert.equal(r({ metadata: {}, plan: { plan_code: "PLN_prem" } }), "style");
  assert.equal(r({ plan: { plan_code: "PLN_growth" } }, "subscription.create"), "style");
  assert.equal(r({ subscription: { plan: { plan_code: "PLN_starter" } } }, "invoice.update"), "style");
});
test("metadata may arrive as a JSON string", () => {
  assert.equal(r({ metadata: JSON.stringify({ creditPurchase: true }) }), "qwesi");
});
test("ambiguous or empty events stay unrouted", () => {
  assert.equal(r({ metadata: {} }), null);
  assert.equal(r({ metadata: { creditPurchase: true, product: "premium" } }), null);
  assert.equal(r({}), null);
});
test("invoice/subscription fallback only when a single app sells subscriptions", () => {
  assert.equal(fallbackSubscriptionApp("invoice.payment_failed", apps), "style");
  assert.equal(fallbackSubscriptionApp("charge.success", apps), null);
  assert.equal(fallbackSubscriptionApp("invoice.payment_failed", { a: { planCodes: ["x"] }, b: { planCodes: ["y"] } }), null);
});

test("hospital website payments are routed to hospital", () => {
  assert.equal(r({ metadata: { application: "hospital" } }), "hospital");
  assert.equal(r({ metadata: { paygId: "doctor-virtual-consultation", doctorId: "d1", userRole: "patient", patientId: "P1", itemType: "doctor_consultation" } }), "hospital");
  assert.equal(r({ metadata: { invoiceId: "i1", itemType: "invoice" } }), "hospital");
  assert.equal(r({ metadata: { planId: "basic", planName: "Basic" } }), "hospital");
});
test("hospital shape never steals Qwesi credits or Style orders", () => {
  assert.equal(r({ metadata: { creditPurchase: true, planId: "x" } }), "qwesi");
  assert.equal(r({ metadata: { orderId: "a".repeat(24), product: "digital_order", planId: "x" } }), "style");
});

test("AutoDesk collections are routed to autodesk", () => {
  assert.equal(r({ metadata: { application: "autodesk" } }), "autodesk");
  // charges sent before AutoDesk added the tag
  assert.equal(r({ metadata: { source: "bulk-debit", batch_id: 1, phone: "0241234567", name: "Ama" } }), "autodesk");
  assert.equal(r({ metadata: { source: "bulk-debit", batch_id: 2, phone: "0241234567", name: "", method: "card" } }), "autodesk");
  assert.equal(r({ metadata: { purpose: "save-card", source: "bulk-debit-card-signup", phone: "0241234567" } }), "autodesk");
  assert.equal(r({ metadata: JSON.stringify({ source: "bulk-debit", batch_id: 3 }) }), "autodesk");
});
test("AutoDesk shape never steals other apps' payments", () => {
  assert.equal(r({ metadata: { type: "admin_payment_link", source: "dashboard" } }), "qwesi");
  // if a payment also looks like an existing app, the existing app keeps it
  assert.equal(r({ metadata: { source: "bulk-debit", creditPurchase: true } }), "qwesi");
  assert.equal(r({ metadata: { source: "bulk-debit", orderId: "a".repeat(24) } }), "style");
  assert.equal(r({ metadata: { source: "bulk-debit", invoiceId: "i1" } }), "hospital");
  assert.equal(r({ metadata: { source: "bulk-debit" } }, "charge.success"), "autodesk");
  assert.equal(resolveApp({ event: "charge.success", data: { metadata: { source: "bulk-debit" } } },
    { style: { planCodes: [] } }).app, null);   // no autodesk app configured -> unrouted, not misrouted
});

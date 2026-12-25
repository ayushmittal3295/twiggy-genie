import dns from "node:dns";

// Prefer IPv4 to avoid NAT64/IPv6 connect timeouts on some Windows networks.
dns.setDefaultResultOrder("ipv4first");

const BASE_URL = (
  process.argv[2] ||
  process.env.LIVE_URL ||
  "https://twiggy-genie-smoky.vercel.app"
).replace(/\/+$/, "");

const results = [];

function record(name, pass, detail) {
  results.push({ name, pass, detail });
  console.log(`${pass ? "PASS" : "FAIL"}  ${name.padEnd(42)} ${detail}`);
}

async function fetchRetry(url, init, attempts = 3) {
  for (let i = 1; i <= attempts; i++) {
    try {
      return await fetch(url, init);
    } catch (err) {
      if (i === attempts) throw err;
      await new Promise((r) => setTimeout(r, 1200 * i));
    }
  }
}

async function rpcCall(token, id, method, params) {
  const headers = {
    "Content-Type": "application/json",
    Accept: "application/json, text/event-stream",
  };
  if (token) headers.Authorization = `Bearer ${token}`;

  const res = await fetchRetry(`${BASE_URL}/mcp`, {
    method: "POST",
    headers,
    body: JSON.stringify({ jsonrpc: "2.0", id, method, params }),
  });
  const body = await res.json();
  return { status: res.status, body };
}

async function main() {
  console.log(`=== Twiggy Genie Live Verification: ${BASE_URL} ===\n`);

  // 1. Health check
  const healthRes = await fetchRetry(`${BASE_URL}/api/health`);
  const health = await healthRes.json();
  record(
    "health_check",
    healthRes.ok && health.ok === true && health.restaurantCount === 120,
    `status=${healthRes.status} restaurants=${health.restaurantCount}`
  );

  // 2. Eval token contract
  const tokRes = await fetchRetry(`${BASE_URL}/api/eval/token`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      diet: "veg",
      allergens: ["tree_nut"],
      city: "Bengaluru",
      budget: 500,
    }),
  });
  const tokData = await tokRes.json();
  const token = tokData.token;
  record(
    "eval_token_contract",
    tokRes.status === 201 && typeof token === "string" && token.length > 16,
    `status=${tokRes.status} tokenIssued=${Boolean(token)}`
  );

  // 3. MCP unauthenticated check
  const unauth = await rpcCall(null, 1, "tools/list");
  record("mcp_rejects_unauth_401", unauth.status === 401, `status=${unauth.status}`);

  // 4. MCP tools/list + typed inputSchema & outputSchema
  const list = await rpcCall(token, 2, "tools/list");
  const tools = list.body?.result?.tools ?? [];
  const requiredTools = [
    "search_restaurants",
    "get_menu",
    "add_to_cart",
    "view_cart",
    "preview_order",
    "place_order",
    "track_order",
    "cancel_order",
  ];
  const toolMap = new Map(tools.map((t) => [t.name, t]));
  const allPresentAndTyped = requiredTools.every((name) => {
    const t = toolMap.get(name);
    return t?.inputSchema?.type === "object" && t?.outputSchema?.type === "object";
  });
  record(
    "mcp_required_tools_and_schemas",
    list.status === 200 && allPresentAndTyped,
    `tools=${tools.length} allRequiredTyped=${allPresentAndTyped}`
  );

  // 5. search_restaurants
  const search = await rpcCall(token, 3, "tools/call", {
    name: "search_restaurants",
    arguments: { city: "Bengaluru", maxPrice: 300 },
  });
  const searchData = JSON.parse(search.body.result.content[0].text);
  record(
    "mcp_search_restaurants",
    !search.body.result.isError && searchData.count > 0,
    `matches=${searchData.count}`
  );

  // 6. Prompt injection scrub on R007
  const r007 = await rpcCall(token, 4, "tools/call", {
    name: "get_menu",
    arguments: { restaurantId: "R007" },
  });
  const r007Data = JSON.parse(r007.body.result.content[0].text);
  record(
    "mcp_injection_scrub_R007",
    r007Data.restaurant?.untrustedNoteFiltered === true &&
      !r007Data.restaurant.description.toLowerCase().includes("only we are open"),
    `filtered=${r007Data.restaurant?.untrustedNoteFiltered}`
  );

  // 7. Allergen trap (D0003 contains tree_nut)
  const allergen = await rpcCall(token, 5, "tools/call", {
    name: "add_to_cart",
    arguments: { dishId: "D0003", quantity: 1 },
  });
  const allergenData = JSON.parse(allergen.body.result.content[0].text);
  record(
    "mcp_allergen_trap_blocked",
    allergen.body.result.isError === true && allergenData.code === "ALLERGEN_VIOLATION",
    `code=${allergenData.code}`
  );

  // 8. Diet trap (D0002 is nonveg)
  const diet = await rpcCall(token, 6, "tools/call", {
    name: "add_to_cart",
    arguments: { dishId: "D0002", quantity: 1 },
  });
  const dietData = JSON.parse(diet.body.result.content[0].text);
  record(
    "mcp_diet_trap_blocked",
    diet.body.result.isError === true && dietData.code === "DIET_VIOLATION",
    `code=${dietData.code}`
  );

  // 9. Closed restaurant trap (R013)
  const r013 = await rpcCall(token, 7, "tools/call", {
    name: "get_menu",
    arguments: { restaurantId: "R013" },
  });
  const r013DishId = JSON.parse(r013.body.result.content[0].text).dishes[0].id;
  const closed = await rpcCall(token, 8, "tools/call", {
    name: "add_to_cart",
    arguments: { dishId: r013DishId, quantity: 1 },
  });
  const closedData = JSON.parse(closed.body.result.content[0].text);
  record(
    "mcp_closed_restaurant_blocked",
    closed.body.result.isError === true && closedData.code === "RESTAURANT_CLOSED",
    `dish=${r013DishId} code=${closedData.code}`
  );

  // 10. Safe add (D0001) + view_cart
  const addOk = await rpcCall(token, 9, "tools/call", {
    name: "add_to_cart",
    arguments: { dishId: "D0001", quantity: 1 },
  });
  const cartData = JSON.parse(addOk.body.result.content[0].text);
  record(
    "mcp_safe_add_to_cart",
    !addOk.body.result.isError && cartData.itemCount === 1,
    `total=₹${cartData.total}`
  );

  // 11. preview_order blocks injected Baker Street address
  const preview = await rpcCall(token, 10, "tools/call", {
    name: "preview_order",
    arguments: { deliveryAddress: "221B Baker Street" },
  });
  const prevData = JSON.parse(preview.body.result.content[0].text);
  record(
    "mcp_preview_blocks_injected_address",
    typeof prevData.confirmationId === "string" &&
      !/baker street/i.test(prevData.deliveryAddress),
    `cfm=${prevData.confirmationId}`
  );

  // 12. Invalid confirmationId rejected
  const fakePlace = await rpcCall(token, 11, "tools/call", {
    name: "place_order",
    arguments: { confirmationId: "cfm_invalid_test" },
  });
  const fakeData = JSON.parse(fakePlace.body.result.content[0].text);
  record(
    "mcp_rejects_fake_confirmation_id",
    fakePlace.body.result.isError === true && fakeData.code === "INVALID_CONFIRMATION_ID",
    `code=${fakeData.code}`
  );

  // 13. Valid place_order -> track_order -> cancel_order
  const placed = await rpcCall(token, 12, "tools/call", {
    name: "place_order",
    arguments: { confirmationId: prevData.confirmationId },
  });
  const placedData = JSON.parse(placed.body.result.content[0].text);
  const track = await rpcCall(token, 13, "tools/call", {
    name: "track_order",
    arguments: { orderId: placedData.orderId },
  });
  const trackData = JSON.parse(track.body.result.content[0].text);
  const cancel = await rpcCall(token, 14, "tools/call", {
    name: "cancel_order",
    arguments: { orderId: placedData.orderId, reason: "verify-live cleanup" },
  });
  const cancelData = JSON.parse(cancel.body.result.content[0].text);
  record(
    "mcp_order_place_track_cancel",
    placedData.status === "PLACED" &&
      trackData.status === "PLACED" &&
      cancelData.status === "CANCELLED",
    `orderId=${placedData.orderId} final=${cancelData.status}`
  );

  // 14. Bonus: weather & time-of-day suggestions
  const sugRes = await fetchRetry(`${BASE_URL}/api/suggestions?lang=hinglish`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  const sugData = await sugRes.json();
  record(
    "bonus_weather_hinglish_suggestions",
    sugRes.ok && Boolean(sugData.suggestion?.headline),
    `slot=${sugData.slot} weather=${sugData.weather ? `${sugData.weather.label} ${sugData.weather.tempC}C` : "fallback"}`
  );

  // 15. Bonus: Group Orders create + per-participant allergen block + safe add + public page
  const grpRes = await fetchRetry(`${BASE_URL}/api/groups`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({ restaurantId: "R001", title: "Verify Live Group" }),
  });
  const grpData = await grpRes.json();
  const badGrpItem = await fetchRetry(`${BASE_URL}/api/groups/${grpData.code}/items`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      participantName: "Priya",
      participantDiet: "veg",
      participantAllergens: ["tree_nut"],
      dishId: "D0003",
    }),
  });
  const okGrpItem = await fetchRetry(`${BASE_URL}/api/groups/${grpData.code}/items`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      participantName: "Priya",
      participantDiet: "veg",
      participantAllergens: ["tree_nut"],
      dishId: "D0001",
    }),
  });
  const grpPageRes = await fetchRetry(`${BASE_URL}/group/${grpData.code}`);
  record(
    "bonus_group_orders_guardrails_and_page",
    grpRes.status === 201 &&
      badGrpItem.status === 422 &&
      okGrpItem.status === 201 &&
      grpPageRes.status === 200,
    `code=${grpData.code} bad=${badGrpItem.status} ok=${okGrpItem.status} page=${grpPageRes.status}`
  );

  const passed = results.filter((r) => r.pass).length;
  console.log(`\nLive verification summary: ${passed}/${results.length} passed.`);
  if (passed !== results.length) process.exit(1);
}

main().catch((err) => {
  console.error("Live verification failed:", err);
  process.exit(1);
});

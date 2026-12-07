export async function exchangeDashboardCredential(location = globalThis.location, history = globalThis.history, fetch = globalThis.fetch) {
  const credential = location.hash.match(/^#launch-([a-f0-9]{64})$/)?.[1];
  if (!credential) return undefined;
  history.replaceState(history.state, "", `${location.pathname}${location.search}`);
  const response = await fetch(new URL("/api/session/exchange", location.href), {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ credential }),
  });
  if (!response.ok) throw new Error("This dashboard launch link expired. Open Agentkit again.");
  const result = await response.json();
  if (!result || typeof result.token !== "string" || !/^[a-f0-9]{64}$/.test(result.token)) {
    throw new Error("The dashboard could not authenticate this launch.");
  }
  return result.token;
}

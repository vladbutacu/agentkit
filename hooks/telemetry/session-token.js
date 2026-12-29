const sessionKey = "agentkit-control-session";
const rememberedKey = "agentkit-control-remembered-browser";
const bearerPattern = /^[a-f0-9]{64}$/;

/** @param {"sessionStorage" | "localStorage"} name */
function browserStorage(name) {
  try { return globalThis[name]; } catch { return undefined; }
}

/** @param {Pick<Storage, "getItem"> | undefined} storage @param {string} key */
function storedCredential(storage, key) {
  try {
    const value = storage?.getItem(key);
    if (value && bearerPattern.test(value)) return value;
  } catch { /* Storage may be unavailable in the browser. */ }
}

/** @param {unknown} token @param {Pick<Storage, "getItem" | "setItem"> | undefined} [storage] */
export function cacheDashboardBearer(token, storage = browserStorage("sessionStorage")) {
  if (typeof token !== "string" || !bearerPattern.test(token)) {
    throw new Error("The dashboard could not authenticate this session.");
  }
  try {
    storage?.setItem(sessionKey, token);
    return storedCredential(storage, sessionKey) === token;
  } catch { return false; }
}

/** @param {unknown} credential */
export function rememberDashboardBrowser(credential) {
  const storage = browserStorage("localStorage");
  if (typeof credential !== "string" || !bearerPattern.test(credential)) {
    throw new Error("Control did not return a valid browser credential.");
  }
  try { storage?.setItem(rememberedKey, credential); } catch { /* Check the result below. */ }
  if (storedCredential(storage, rememberedKey) !== credential) {
    throw new Error("This browser could not save access. Check its site data settings and try again.");
  }
}

export function forgetDashboardBrowser() {
  try { browserStorage("localStorage")?.removeItem(rememberedKey); } catch { /* Revocation is enforced by Control. */ }
}

/**
 * @param {Location} location
 * @param {typeof globalThis.fetch} fetch
 * @param {Pick<Storage, "getItem" | "setItem"> | undefined} storage
 */
async function restoreDashboardSession(location, fetch, storage) {
  const bearer = storedCredential(storage, sessionKey);
  const credential = storedCredential(browserStorage("localStorage"), rememberedKey);
  if (!credential) return bearer;
  if (bearer) {
    const status = await fetch(new URL("/api/session/remember", location.href), {
      headers: { authorization: `Bearer ${bearer}` },
    });
    if (status.ok || (status.status !== 401 && status.status !== 403)) return bearer;
  }
  const response = await fetch(new URL("/api/session/resume", location.href), {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ credential }),
  });
  if (response.status === 401) {
    forgetDashboardBrowser();
    return undefined;
  }
  if (!response.ok) throw new Error("Could not resume browser access. Open Agentkit Control from the shortcut.");
  const { token } = await response.json();
  cacheDashboardBearer(token, storage);
  return token;
}

/**
 * @param {Location} [location]
 * @param {History} [history]
 * @param {typeof globalThis.fetch} [fetch]
 * @param {Pick<Storage, "getItem" | "setItem">} [storage]
 */
export async function exchangeDashboardCredential(location = globalThis.location, history = globalThis.history, fetch = globalThis.fetch, storage = browserStorage("sessionStorage")) {
  const credential = location.hash.match(/^#launch-([a-f0-9]{64})$/)?.[1];
  if (!credential) return restoreDashboardSession(location, fetch, storage);
  history.replaceState(history.state, "", `${location.pathname}${location.search}`);
  const response = await fetch(new URL("/api/session/exchange", location.href), {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ credential }),
  });
  if (!response.ok) {
    const previous = response.status === 401 ? await restoreDashboardSession(location, fetch, storage) : undefined;
    if (previous) return previous;
    throw new Error("This dashboard launch link expired. Open Agentkit again.");
  }
  const result = await response.json();
  if (!result || typeof result.token !== "string" || !bearerPattern.test(result.token)) {
    throw new Error("The dashboard could not authenticate this launch.");
  }
  cacheDashboardBearer(result.token, storage);
  return result.token;
}

/** Disable server actions while leaving local preferences and cached details usable.
 * @param {Document} doc */
export function expireSettings(doc) {
  const notice = doc.getElementById("settings-expired");
  if (!notice) return;
  notice.hidden = false;
  const review = doc.getElementById("control-review");
  if (review instanceof HTMLDialogElement && review.open && !notice.closest("[hidden]")) review.close();
  for (const field of doc.querySelectorAll('[data-settings-section] fieldset, #tool-update-rows button[data-action^="update:"]')) {
    field.setAttribute("disabled", "");
  }
}

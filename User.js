const accountsStorageKey = "wordwiseAccounts";
const sessionStorageKey = "wordwiseCurrentUser";
const legacyProgressKey = "wordwiseProgress";
const legacyOwnerKey = "wordwiseLegacyProgressOwner";
const progressKeyForUser = (username) => `wordwiseProgress:${username}`;
const nativeStorageSetItem = Storage.prototype.setItem;
let pendingProgressSave;

function apiRequest(method, path, data) {
	const request = new XMLHttpRequest();
	request.open(method, path, false);
	request.setRequestHeader("Content-Type", "application/json");
	request.send(data ? JSON.stringify(data) : null);
	let response = {};
	try { response = JSON.parse(request.responseText || "{}"); } catch {}
	return { ok: request.status >= 200 && request.status < 300, data: response };
}

function migrateLegacyAccounts() {
	const accounts = readAccounts();
	if (!Object.keys(accounts).length) return;
	const progress = {};
	for (const username of Object.keys(accounts)) {
		let saved = localStorage.getItem(progressKeyForUser(username));
		const legacyProgress = localStorage.getItem(legacyProgressKey);
		const legacyOwner = localStorage.getItem(legacyOwnerKey);
		if (!saved && legacyProgress && (!legacyOwner || legacyOwner === username)) saved = legacyProgress;
		try { progress[username] = JSON.parse(saved || "{}"); } catch { progress[username] = {}; }
	}
	if (apiRequest("POST", "/api/migrate", { accounts, progress }).ok) {
		localStorage.removeItem(accountsStorageKey);
		localStorage.removeItem(legacyProgressKey);
		localStorage.removeItem(legacyOwnerKey);
	}
}

function saveProgress(progress) {
	window.clearTimeout(pendingProgressSave);
	pendingProgressSave = window.setTimeout(() => {
		fetch("/api/progress", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ progress }) }).catch(() => {});
	}, 120);
}

function readAccounts() {
	try {
		const storedAccounts = JSON.parse(localStorage.getItem(accountsStorageKey) || "{}");
		return storedAccounts && typeof storedAccounts === "object" && !Array.isArray(storedAccounts) ? storedAccounts : {};
	} catch {
		return {};
	}
}

function migrateLegacyProgress(username) {
	const userProgressKey = progressKeyForUser(username);
	if (localStorage.getItem(userProgressKey)) return;

	const legacyProgress = localStorage.getItem(legacyProgressKey);
	const legacyOwner = localStorage.getItem(legacyOwnerKey);
	if (legacyProgress && (!legacyOwner || legacyOwner === username)) {
		localStorage.setItem(userProgressKey, legacyProgress);
		localStorage.setItem(legacyOwnerKey, username);
		localStorage.removeItem(legacyProgressKey);
	} else {
		localStorage.setItem(userProgressKey, "{}");
	}
}

function encodeBytes(bytes) {
	return btoa(Array.from(bytes, (byte) => String.fromCharCode(byte)).join(""));
}

async function hashPassword(password, salt) {
	const saltBytes = salt ? Uint8Array.from(atob(salt), (character) => character.charCodeAt(0)) : window.crypto.getRandomValues(new Uint8Array(16));
	const key = await window.crypto.subtle.importKey("raw", new TextEncoder().encode(password), "PBKDF2", false, ["deriveBits"]);
	const derivedBits = await window.crypto.subtle.deriveBits({ name: "PBKDF2", salt: saltBytes, iterations: 120000, hash: "SHA-256" }, key, 256);
	return { hash: encodeBytes(new Uint8Array(derivedBits)), salt: salt || encodeBytes(saltBytes) };
}

function addAccountControls(username) {
	const bar = document.createElement("section");
	bar.className = "wordwise-account-bar";
	bar.setAttribute("aria-label", "Account controls");
	const accountLabel = document.createElement("span");
	accountLabel.className = "wordwise-account-name";
	accountLabel.textContent = `Signed in as ${username}`;
	const actions = document.createElement("div");
	actions.className = "wordwise-account-actions";
	const resetButton = document.createElement("button");
	resetButton.type = "button";
	resetButton.textContent = "Reset all";
	resetButton.addEventListener("click", () => {
		if (!window.confirm("Clear this account's learning progress and sign out? Your account will remain.")) return;
		window.wordwiseResettingProgress = true;
		nativeStorageSetItem.call(localStorage, progressKeyForUser(username), "{}");
		fetch("/api/progress", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ progress: {} }) })
			.finally(() => fetch("/api/logout", { method: "POST" }).finally(() => {
				localStorage.removeItem(sessionStorageKey);
				window.location.assign("user.html");
			}));
	});
	const exitButton = document.createElement("button");
	exitButton.type = "button";
	exitButton.textContent = "Exit";
	exitButton.setAttribute("aria-label", "Exit account and keep progress");
	exitButton.addEventListener("click", () => {
		fetch("/api/logout", { method: "POST" }).finally(() => {
			localStorage.removeItem(sessionStorageKey);
			window.location.assign("user.html");
		});
	});
	const adminLink = document.createElement("a");
	adminLink.href = "后台.html";
	adminLink.textContent = "后台";
	adminLink.setAttribute("aria-label", "查看用户数据后台");
	adminLink.style.cssText = "padding: 6px 10px; border: 1px solid currentColor; border-radius: 3px; font-weight: 700; text-decoration: none";
	actions.append(resetButton, adminLink, exitButton);
	bar.append(accountLabel, actions);
	document.body.prepend(bar);
}

function initLoginPage() {
	migrateLegacyAccounts();
	const session = apiRequest("GET", "/api/me");
	if (session.ok) {
		localStorage.setItem(sessionStorageKey, session.data.username);
		window.location.replace("Category.html");
		return;
	}

	const form = document.querySelector("#account-form");
	const usernameInput = document.querySelector("#username");
	const passwordInput = document.querySelector("#password");
	const status = document.querySelector("#account-status");
	const submitButton = document.querySelector("#submit-account");
	const loginModeButton = document.querySelector("#login-mode");
	const createModeButton = document.querySelector("#create-mode");
	let mode = "login";

	function setMode(nextMode) {
		mode = nextMode;
		const isCreating = mode === "create";
		loginModeButton.setAttribute("aria-pressed", String(!isCreating));
		createModeButton.setAttribute("aria-pressed", String(isCreating));
		document.querySelector("#page-title").textContent = isCreating ? "Create account" : "Welcome back";
		submitButton.textContent = isCreating ? "Create account" : "Log in";
		passwordInput.autocomplete = isCreating ? "new-password" : "current-password";
		passwordInput.minLength = isCreating ? 8 : 1;
		status.textContent = "";
		status.removeAttribute("data-error");
	}

	loginModeButton.addEventListener("click", () => setMode("login"));
	createModeButton.addEventListener("click", () => setMode("create"));
	form.addEventListener("submit", async (event) => {
		event.preventDefault();
		const username = usernameInput.value.trim().toLowerCase();
		const password = passwordInput.value;
		if (!/^[a-z0-9._-]{3,24}$/.test(username)) {
			status.dataset.error = "true";
			status.textContent = "Use 3 to 24 letters, numbers, periods, underscores, or hyphens for your username.";
			return;
		}
		if (!window.crypto?.subtle) {
			status.dataset.error = "true";
			status.textContent = "Secure local accounts are unavailable in this browser. Open the site through localhost or a secure connection.";
			return;
		}

		try {
			if (mode === "create") {
				if (password.length < 8) {
					status.dataset.error = "true";
					status.textContent = "Use a password with at least 8 characters.";
					return;
				}
				const credentials = await hashPassword(password);
				const result = await fetch("/api/register", {
					method: "POST", headers: { "Content-Type": "application/json" },
					body: JSON.stringify({ username, salt: credentials.salt, passwordHash: credentials.hash })
				});
				if (!result.ok) throw new Error("That username already exists. Log in or choose another.");
			} else {
				const saltResult = await fetch(`/api/salt?username=${encodeURIComponent(username)}`);
				if (!saltResult.ok) throw new Error("No account was found with that username.");
				const { salt } = await saltResult.json();
				const credentials = await hashPassword(password, salt);
				const result = await fetch("/api/login", {
					method: "POST", headers: { "Content-Type": "application/json" },
					body: JSON.stringify({ username, passwordHash: credentials.hash })
				});
				if (!result.ok) throw new Error("The password is incorrect.");
			}

			localStorage.setItem(sessionStorageKey, username);
			window.location.assign("Category.html");
		} catch (error) {
			status.dataset.error = "true";
			status.textContent = error instanceof Error ? error.message : "The account could not be saved. Check the server connection and try again.";
		}
	});
}

const isLoginPage = window.location.pathname.endsWith("/user.html") || window.location.pathname === "user.html";

if (isLoginPage) {
	initLoginPage();
} else {
	const session = apiRequest("GET", "/api/me");
	const activeUsername = session.ok ? session.data.username : null;
	if (!activeUsername) {
		window.wordwiseResettingProgress = true;
		document.body.hidden = true;
		localStorage.removeItem(sessionStorageKey);
		window.location.replace("user.html");
	} else {
		localStorage.setItem(sessionStorageKey, activeUsername);
		window.wordwiseProgressStorageKey = progressKeyForUser(activeUsername);
		nativeStorageSetItem.call(localStorage, window.wordwiseProgressStorageKey, JSON.stringify(session.data.progress || {}));
		Storage.prototype.setItem = function (key, value) {
			nativeStorageSetItem.call(this, key, value);
			if (this === localStorage && key === window.wordwiseProgressStorageKey) {
				try { saveProgress(JSON.parse(value)); } catch {}
			}
		};
		window.addEventListener("pagehide", () => {
			window.clearTimeout(pendingProgressSave);
			const progress = JSON.parse(localStorage.getItem(window.wordwiseProgressStorageKey) || "{}");
			navigator.sendBeacon("/api/progress", new Blob([JSON.stringify({ progress })], { type: "application/json" }));
		});
		addAccountControls(activeUsername);
	}
}

const adventureData = window.wordwiseAdventureData;
const query = new URLSearchParams(location.search);
const category = query.get("category") || "general";
const returnPage = { travel: "travelling.html", daily: "daily.html", academic: "academic.html", general: "no.html" }[category] || "Category.html";
const learnedWords = adventureData.learnedWords();
const meanings = adventureData.meanings();
const adventure = adventureData.readAdventure();
const equippedWords = [...new Set(adventure.equippedWords.filter((word) => learnedWords.includes(word)))];
const previewFrames = Array.from({ length: 14 }, (_, index) => `rightrun_${String(index + 5).padStart(3, "0")}.png`);
const previewImages = previewFrames.map((src) => {
	const image = new Image();
	image.src = src;
	return image;
});
let previewFrame = 0;

window.setInterval(() => {
	if (document.hidden) return;
	previewFrame = (previewFrame + 1) % previewFrames.length;
	document.querySelector("#character-art").src = previewFrames[previewFrame];
}, 110);

document.querySelector("#back-to-words").href = returnPage;
const ui = {
	preview: document.querySelector("#character-preview"),
	costumeName: document.querySelector("#costume-name"),
	costumeSelect: document.querySelector("#costume-select"),
	level: document.querySelector("#character-level"),
	xp: document.querySelector("#xp-total"),
	points: document.querySelector("#costume-points"),
	damage: document.querySelector("#question-damage"),
	upgrade: document.querySelector("#upgrade-button"),
	unlock: document.querySelector("#costume-button"),
	note: document.querySelector("#upgrade-note"),
	equipped: document.querySelector("#equipped-words"),
	addWord: document.querySelector("#add-word-slot"),
	learnedSummary: document.querySelector("#learned-summary"),
	map: document.querySelector("#map-world"),
	path: document.querySelector("#level-path"),
	count: document.querySelector("#route-count"),
	hint: document.querySelector("#route-hint")
};

function saveAdventure() {
	adventure.equippedWords = equippedWords;
	adventureData.writeAdventure(adventure);
}

function wordRequirement(level) {
	return level * 2;
}

function isUnlocked(level) {
	return level <= adventure.highestCompleted + 1 && learnedWords.length >= wordRequirement(level);
}

function renderLoadout() {
	const costume = adventureData.costumes.find((item) => item.id === adventure.selectedCostume);
	const costumeName = adventure.selectedCostume === "starter" ? "Trail clothes" : costume?.name || "Trail clothes";
	ui.preview.dataset.costume = adventure.selectedCostume;
	ui.costumeName.textContent = costumeName;
	ui.costumeSelect.replaceChildren(new Option("Trail clothes", "starter"));
	for (const item of adventureData.costumes.filter(({ id }) => adventure.ownedCostumes.includes(id))) {
		ui.costumeSelect.add(new Option(item.name, item.id));
	}
	ui.costumeSelect.value = adventure.selectedCostume;
	ui.level.textContent = `LV ${adventure.upgrades + 1}`;
	ui.xp.textContent = `${adventure.xp} XP`;
	ui.points.textContent = `${adventure.costumePoints} / 100`;
	ui.damage.textContent = String(33 + adventure.upgrades * 10);
	ui.upgrade.disabled = adventure.xp < 5;
	const allCostumesOwned = adventureData.costumes.every(({ id }) => adventure.ownedCostumes.includes(id));
	ui.unlock.disabled = adventure.costumePoints < 100 || allCostumesOwned;
	ui.unlock.textContent = allCostumesOwned ? "All costumes unlocked" : "Unlock costume · 100 points";
	ui.equipped.replaceChildren();
	for (const [index, word] of equippedWords.entries()) {
		const slot = document.createElement("div");
		slot.className = "equipped-word-slot";
		const select = document.createElement("select");
		select.className = "word-slot";
		select.setAttribute("aria-label", `Word sword slot ${index + 1}`);
		select.add(new Option("Choose a learned word", ""));
		for (const learnedWord of learnedWords) {
			if (equippedWords.includes(learnedWord) && learnedWord !== word) continue;
			select.add(new Option(`${learnedWord} · ${meanings.get(learnedWord)}`, learnedWord));
		}
		select.value = word;
		select.addEventListener("change", () => {
			if (!select.value) equippedWords.splice(index, 1);
			else equippedWords[index] = select.value;
			saveAdventure();
			renderLoadout();
		});
		const remove = document.createElement("button");
		remove.type = "button";
		remove.className = "remove-word-slot";
		remove.textContent = "×";
		remove.setAttribute("aria-label", `Remove ${word} from the word sword`);
		remove.addEventListener("click", () => {
			equippedWords.splice(index, 1);
			saveAdventure();
			renderLoadout();
		});
		slot.append(select, remove);
		ui.equipped.append(slot);
	}
	ui.addWord.disabled = equippedWords.length >= learnedWords.length;
	ui.addWord.textContent = equippedWords.length >= learnedWords.length ? "All learned words equipped" : "+ Add learned word";
	ui.learnedSummary.textContent = learnedWords.length
		? `${equippedWords.length} equipped · ${learnedWords.length} learned words available.`
		: "Learned words appear here. Open a word card on any category page to add one.";
}

function renderMap() {
	ui.path.replaceChildren();
	ui.count.textContent = `${adventure.highestCompleted} cleared`;
	Array.from({ length: 20 }, (_, index) => index + 1).forEach((level) => {
		const node = document.createElement("button");
		node.type = "button";
		node.className = "map-node";
		node.textContent = String(level);
		node.disabled = !isUnlocked(level);
		node.classList.toggle("is-cleared", level <= adventure.highestCompleted);
		node.setAttribute("aria-label", `Level ${level}, requires ${wordRequirement(level)} learned words`);
		node.addEventListener("click", () => {
			if (isUnlocked(level)) location.assign(`adventure-level.html?category=${encodeURIComponent(category)}&level=${level}`);
		});
		ui.path.append(node);
	});
	const nextLevel = Math.min(20, adventure.highestCompleted + 1);
	ui.hint.textContent = isUnlocked(nextLevel)
		? `Level ${nextLevel} is open · ${learnedWords.length} learned words ready. Click a level to begin.`
		: `Learn ${Math.max(0, wordRequirement(nextLevel) - learnedWords.length)} more word${wordRequirement(nextLevel) - learnedWords.length === 1 ? "" : "s"} to unlock Level ${nextLevel}.`;
}

ui.upgrade.addEventListener("click", () => {
	if (adventure.xp < 5) return;
	adventure.xp -= 5;
	adventure.upgrades += 1;
	saveAdventure();
	renderLoadout();
	ui.note.textContent = `Question damage upgraded to ${33 + adventure.upgrades * 10}.`;
});
ui.unlock.addEventListener("click", () => {
	const next = adventureData.costumes.find(({ id }) => !adventure.ownedCostumes.includes(id));
	if (!next || adventure.costumePoints < 100) return;
	adventure.costumePoints -= 100;
	adventure.ownedCostumes.push(next.id);
	adventure.selectedCostume = next.id;
	saveAdventure();
	renderLoadout();
	ui.note.textContent = `${next.name} unlocked and equipped.`;
});
ui.costumeSelect.addEventListener("change", () => {
	if (!adventure.ownedCostumes.includes(ui.costumeSelect.value)) return;
	adventure.selectedCostume = ui.costumeSelect.value;
	saveAdventure();
	renderLoadout();
});
ui.addWord.addEventListener("click", () => {
	const next = learnedWords.find((word) => !equippedWords.includes(word));
	if (!next) return;
	equippedWords.push(next);
	saveAdventure();
	renderLoadout();
});
renderLoadout();
renderMap();
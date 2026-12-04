const adventureData = window.wordwiseAdventureData;
const query = new URLSearchParams(location.search);
const category = query.get("category") || "general";
const level = Math.max(1, Number.parseInt(query.get("level") || "1", 10));
const returnUrl = `adventure.html?category=${encodeURIComponent(category)}`;

async function loadCollisionMask() {
	const image = new Image();
	image.src = "bg copy.png";
	await image.decode();
	const canvas = document.createElement("canvas");
	canvas.width = image.naturalWidth;
	canvas.height = image.naturalHeight;
	const context = canvas.getContext("2d", { willReadFrequently: true });
	context.drawImage(image, 0, 0);
	return { width: canvas.width, height: canvas.height, pixels: context.getImageData(0, 0, canvas.width, canvas.height).data };
}

async function initializeFreeplay() {
	const learnedWords = adventureData.learnedWords();
	const adventure = adventureData.readAdventure();
	if (level > adventure.highestCompleted + 1 || learnedWords.length < level * 2) {
		location.replace(returnUrl);
		return;
	}

	const scale = 2;
	const mapWidth = 2137 * scale;
	const mapHeight = 736 * scale;
	const playerSize = 164;
	const hitboxInset = 46;
	const hitboxWidth = 72;
	const hitboxTop = 16;
	const feetOffset = playerSize - 8;
	const collisionMask = await loadCollisionMask();
	const runFrames = {
		right: Array.from({ length: 11 }, (_, index) => `rightrun_${String(index + 8).padStart(3, "0")}.png`),
		left: Array.from({ length: 13 }, (_, index) => `leftrun_${String(index + 6).padStart(3, "0")}.png`)
	};
	const idleFrames = { right: "rightrun_005.png", left: "leftrun_001.png" };
	const jumpFrames = {
		right: Array.from({ length: 11 }, (_, index) => `rightjump_${String(index + 3).padStart(3, "0")}.png`),
		left: Array.from({ length: 12 }, (_, index) => `leftjump_${String(index + 17).padStart(3, "0")}.png`)
	};
	const frameCache = [...Object.values(runFrames), ...Object.values(jumpFrames)].flat().map((src) => {
		const image = new Image();
		image.src = src;
		return image;
	});
	const ui = {
		intro: document.querySelector("#game-intro"),
		start: document.querySelector("#start-button"),
		game: document.querySelector("#game-play"),
		scene: document.querySelector("#pixel-scene"),
		world: document.querySelector("#game-world"),
		player: document.querySelector("#world-player"),
		finish: document.querySelector("#level-finish"),
		finishTitle: document.querySelector("#finish-title"),
		finishLink: document.querySelector("#finish-link"),
		levelTitle: document.querySelector("#level-title"),
		mapLink: document.querySelector("#map-link")
	};
	const heldDirections = new Set();
	let playerX = 80;
	let playerY = 0;
	let velocityY = 0;
	let facing = "right";
	let frameIndex = 0;
	let lastSpriteFrame = 0;
	let lastFrameTime = 0;
	let teleportUntil = 0;
	let teleportTimer = 0;
	let frameRequest = 0;
	let grounded = false;
	let started = false;
	let finished = false;
	let spriteState = "idle-right";

	ui.world.style.width = `${mapWidth}px`;
	ui.world.style.height = `${mapHeight}px`;
	ui.levelTitle.textContent = `Level ${level}`;
	ui.mapLink.href = returnUrl;

	function clamp(value, min, max) {
		return Math.min(max, Math.max(min, value));
	}

	function isSolidAt(worldX, worldY) {
		if (worldX < 0 || worldX >= mapWidth || worldY < 0 || worldY >= mapHeight) return true;
		const pixelX = clamp(Math.floor(worldX / scale), 0, collisionMask.width - 1);
		const pixelY = clamp(Math.floor(worldY / scale), 0, collisionMask.height - 1);
		const offset = (pixelY * collisionMask.width + pixelX) * 4;
		const red = collisionMask.pixels[offset];
		const green = collisionMask.pixels[offset + 1];
		const blue = collisionMask.pixels[offset + 2];
		return (red > 160 && green < 100 && blue < 100) || (red < 45 && green < 45 && blue < 45);
	}

	function collidesAt(x, y) {
		const left = x + hitboxInset;
		const right = left + hitboxWidth;
		const top = y + hitboxTop;
		const bottom = y + feetOffset - 2;
		for (let sampleY = top; sampleY <= bottom; sampleY += 4) {
			if (isSolidAt(left, sampleY) || isSolidAt(right, sampleY)) return true;
		}
		for (let sampleX = left; sampleX <= right; sampleX += 4) {
			if (isSolidAt(sampleX, top) || isSolidAt(sampleX, bottom)) return true;
		}
		return false;
	}

	function findSpawnY() {
		let lastClearY = 0;
		for (let y = 0; y < mapHeight - playerSize; y += 2) {
			if (collidesAt(playerX, y)) return lastClearY;
			lastClearY = y;
		}
		return lastClearY;
	}

	function updateScene() {
		const viewportWidth = ui.scene.clientWidth;
		const viewportHeight = ui.scene.clientHeight;
		const cameraX = clamp(playerX + playerSize / 2 - viewportWidth / 2, 0, mapWidth - viewportWidth);
		const cameraY = clamp(playerY + playerSize / 2 - viewportHeight / 2, 0, mapHeight - viewportHeight);
		ui.world.style.transform = `translate3d(${-cameraX}px, ${-cameraY}px, 0)`;
		ui.player.style.left = `${playerX}px`;
		ui.player.style.top = `${playerY}px`;
	}

	function saveClear() {
		if (level > adventure.highestCompleted) {
			adventure.highestCompleted = level;
			adventure.xp += 20;
			adventure.costumePoints += 40;
			adventureData.writeAdventure(adventure);
		}
		finished = true;
		heldDirections.clear();
		ui.finishTitle.textContent = `Level ${level} complete`;
		ui.finishLink.href = returnUrl;
		ui.finish.hidden = false;
	}

	function moveHorizontal(delta) {
		const steps = Math.max(1, Math.ceil(Math.abs(delta) / 4));
		const step = delta / steps;
		for (let index = 0; index < steps; index++) {
			const nextX = clamp(playerX + step, 0, mapWidth - playerSize);
			if (collidesAt(nextX, playerY)) break;
			playerX = nextX;
		}
	}

	function moveVertical(delta) {
		const steps = Math.max(1, Math.ceil(Math.abs(delta) / 4));
		const step = delta / steps;
		for (let index = 0; index < steps; index++) {
			const nextY = clamp(playerY + step, 0, mapHeight - playerSize);
			if (collidesAt(playerX, nextY)) {
				velocityY = 0;
				grounded = step > 0;
				return;
			}
			playerY = nextY;
			grounded = false;
		}
	}

	function updateSprite(time, moving) {
		const airborne = !grounded;
		const state = airborne ? `jump-${facing}` : moving ? `run-${facing}` : `idle-${facing}`;
		if (state !== spriteState) {
			spriteState = state;
			frameIndex = 0;
			lastSpriteFrame = time;
			ui.player.src = airborne ? jumpFrames[facing][0] : moving ? runFrames[facing][0] : idleFrames[facing];
		} else if (time - lastSpriteFrame >= (airborne ? 72 : 84)) {
			const frames = airborne ? jumpFrames[facing] : moving ? runFrames[facing] : [];
			if (frames.length) {
				frameIndex = airborne ? Math.min(frameIndex + 1, frames.length - 1) : (frameIndex + 1) % frames.length;
				ui.player.src = frames[frameIndex];
			}
			lastSpriteFrame = time;
		}
		ui.player.classList.toggle("is-moving", moving && grounded);
	}

	function finishTeleport() {
		if (!teleportUntil) return;
		window.clearTimeout(teleportTimer);
		teleportUntil = 0;
		ui.player.classList.remove("is-teleporting");
		lastFrameTime = performance.now();
	}

	function animate(time) {
		if (!started || finished) return;
		if (teleportUntil) {
			if (time < teleportUntil) {
				updateScene();
				frameRequest = requestAnimationFrame(animate);
				return;
			}
			finishTeleport();
		}

		const delta = Math.min((time - lastFrameTime) / 1000, 0.05);
		lastFrameTime = time;
		const horizontal = Number(heldDirections.has("ArrowRight")) - Number(heldDirections.has("ArrowLeft"));
		const moving = horizontal !== 0;
		if (horizontal) {
			if (grounded) facing = horizontal < 0 ? "left" : "right";
			moveHorizontal(horizontal * 340 * delta);
		}

		velocityY = Math.min(velocityY + 1900 * delta, 1100);
		moveVertical(velocityY * delta);
		if (playerY >= mapHeight - feetOffset) {
			playerY = mapHeight - feetOffset;
			velocityY = 0;
			grounded = true;
		}

		updateSprite(time, moving);
		updateScene();
		if (grounded && playerX >= mapWidth - playerSize - 2) {
			saveClear();
			return;
		}
		frameRequest = requestAnimationFrame(animate);
	}

	function teleport() {
		if (teleportUntil) return;
		let horizontal = Number(heldDirections.has("ArrowRight")) - Number(heldDirections.has("ArrowLeft"));
		let vertical = heldDirections.has("ArrowUp") ? -1 : 0;
		if (!horizontal && !vertical) horizontal = facing === "left" ? -1 : 1;
		const length = Math.hypot(horizontal, vertical);
		horizontal /= length;
		vertical /= length;
		for (let distance = 320; distance >= 32; distance -= 8) {
			const nextX = clamp(playerX + horizontal * distance, 0, mapWidth - playerSize);
			const nextY = clamp(playerY + vertical * distance, 0, mapHeight - playerSize);
			if (nextX === playerX && nextY === playerY) continue;
			if (collidesAt(nextX, nextY)) continue;
			playerX = nextX;
			playerY = nextY;
			teleportUntil = performance.now() + 160;
			ui.player.classList.add("is-teleporting");
			updateScene();
			teleportTimer = window.setTimeout(finishTeleport, 160);
			return;
		}
	}

	playerY = findSpawnY();
	grounded = true;
	ui.start.addEventListener("click", () => {
		if (started) return;
		started = true;
		ui.intro.hidden = true;
		ui.game.hidden = false;
		ui.player.dataset.costume = adventure.selectedCostume || "starter";
		updateScene();
		lastFrameTime = performance.now();
		frameRequest = requestAnimationFrame(animate);
	});

	document.addEventListener("keydown", (event) => {
		if (!started || finished) return;
		if (event.code === "KeyQ") {
			event.preventDefault();
			if (!event.repeat) teleport();
			return;
		}
		if (!["ArrowLeft", "ArrowRight", "ArrowUp"].includes(event.code)) return;
		event.preventDefault();
		heldDirections.add(event.code);
		if (event.code === "ArrowUp" && !event.repeat && grounded) {
			velocityY = -720;
			grounded = false;
		}
	});
	document.addEventListener("keyup", (event) => heldDirections.delete(event.code));
	window.addEventListener("blur", () => heldDirections.clear());
	document.addEventListener("visibilitychange", () => {
		if (document.hidden) heldDirections.clear();
	});
	window.addEventListener("resize", updateScene);
	void frameCache;
}

initializeFreeplay();
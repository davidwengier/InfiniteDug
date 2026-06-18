const games = new WeakMap();

export function startDugRunner(canvas, spriteUrl) {
    disposeDugRunner(canvas);

    const game = new DugRunner(canvas, spriteUrl);
    games.set(canvas, game);
    game.start();
}

export function disposeDugRunner(canvas) {
    const game = games.get(canvas);

    if (game) {
        game.dispose();
        games.delete(canvas);
    }
}

class DugRunner {
    width = 960;
    height = 540;
    groundY = 422;
    waterY = 432;
    gravity = 1_850;
    jumpVelocity = -710;
    runSpeed = 275;
    minScrollSpeed = 150;
    progressionDistanceScale = 3;
    playerWidth = 118;
    playerHeight = 116;
    playerDrawOffsetY = 2;

    constructor(canvas, spriteUrl) {
        this.canvas = canvas;
        this.context = canvas.getContext("2d");
        this.sprite = new Image();
        this.sprite.src = spriteUrl;

        this.keys = { left: false, right: false };
        this.facing = 1;
        this.obstacles = [];
        this.scenery = [];
        this.animationFrame = 0;
        this.lastTime = 0;
        this.nextObstacleX = 0;
        this.nextSceneryX = 0;
        this.jumpQueued = false;
        this.gameOver = false;
        this.gameOverReason = "";

        this.onKeyDown = this.handleKeyDown.bind(this);
        this.onKeyUp = this.handleKeyUp.bind(this);
        this.onPointerDown = this.handlePointerDown.bind(this);
        this.onResize = this.resize.bind(this);
        this.tick = this.tick.bind(this);
    }

    start() {
        this.resize();
        this.reset();

        window.addEventListener("keydown", this.onKeyDown);
        window.addEventListener("keyup", this.onKeyUp);
        window.addEventListener("resize", this.onResize);
        this.canvas.addEventListener("pointerdown", this.onPointerDown);
        this.canvas.focus({ preventScroll: true });
        this.animationFrame = requestAnimationFrame(this.tick);
    }

    dispose() {
        cancelAnimationFrame(this.animationFrame);
        window.removeEventListener("keydown", this.onKeyDown);
        window.removeEventListener("keyup", this.onKeyUp);
        window.removeEventListener("resize", this.onResize);
        this.canvas.removeEventListener("pointerdown", this.onPointerDown);
    }

    resize() {
        const nextWidth = Math.max(960, Math.round(this.canvas.clientWidth || this.width));
        const scale = window.devicePixelRatio || 1;
        const pixelWidth = Math.round(nextWidth * scale);
        const pixelHeight = Math.round(this.height * scale);

        this.width = nextWidth;

        if (this.canvas.width !== pixelWidth || this.canvas.height !== pixelHeight) {
            this.canvas.width = pixelWidth;
            this.canvas.height = pixelHeight;
        }

        this.context.setTransform(scale, 0, 0, scale, 0, 0);
    }

    reset() {
        this.player = {
            x: 205,
            y: this.groundY - this.playerHeight,
            previousY: this.groundY - this.playerHeight,
            vy: 0,
            onGround: true
        };

        this.obstacles = [];
        this.scenery = [];
        this.distance = 0;
        this.scrollSpeed = this.minScrollSpeed;
        this.grassOffset = 0;
        this.nextObstacleX = 690;
        this.nextSceneryX = 80;
        this.gameOver = false;
        this.gameOverReason = "";
        this.facing = 1;
        this.generateObstacles();
        this.generateScenery();
    }

    handleKeyDown(event) {
        if (this.isControlKey(event.code)) {
            event.preventDefault();
        }

        if (event.code === "ArrowRight") {
            this.keys.right = true;
            this.facing = 1;
        }

        if (event.code === "ArrowLeft") {
            this.keys.left = true;
            this.facing = -1;
        }

        if (event.code === "Space" || event.code === "ArrowUp" || event.code === "KeyW") {
            this.jumpQueued = true;
        }

        if (event.code === "KeyR" && this.gameOver) {
            this.reset();
        }
    }

    handleKeyUp(event) {
        if (this.isControlKey(event.code)) {
            event.preventDefault();
        }

        if (event.code === "ArrowRight") {
            this.keys.right = false;
        }

        if (event.code === "ArrowLeft") {
            this.keys.left = false;
        }
    }

    handlePointerDown() {
        if (this.gameOver) {
            this.reset();
            return;
        }

        this.jumpQueued = true;
        this.canvas.focus({ preventScroll: true });
    }

    isControlKey(code) {
        return code === "ArrowLeft" || code === "ArrowRight" || code === "ArrowUp" || code === "Space" || code === "KeyW" || code === "KeyR";
    }

    tick(timestamp) {
        const delta = Math.min((timestamp - this.lastTime) / 1_000 || 0, 0.033);
        this.lastTime = timestamp;

        if (!this.gameOver) {
            this.update(delta);
        }

        this.draw();
        this.animationFrame = requestAnimationFrame(this.tick);
    }

    update(delta) {
        this.distance += this.scrollSpeed * delta;
        this.scrollSpeed = this.minScrollSpeed + Math.log1p(this.distance / (900 * this.progressionDistanceScale)) * 44;

        const scroll = this.scrollSpeed * delta;
        this.grassOffset = (this.grassOffset + scroll) % 44;
        this.nextObstacleX -= scroll;
        this.nextSceneryX -= scroll * 0.45;

        for (const obstacle of this.obstacles) {
            obstacle.x -= scroll;
        }

        for (const item of this.scenery) {
            item.x -= scroll * item.parallax;
        }

        this.obstacles = this.obstacles.filter(obstacle => obstacle.x + obstacle.width > -180);
        this.scenery = this.scenery.filter(item => item.x + item.width > -150);
        this.generateObstacles();
        this.generateScenery();

        this.player.previousY = this.player.y;

        if (this.jumpQueued && this.player.onGround) {
            this.player.vy = this.jumpVelocity;
            this.player.onGround = false;
        }

        this.jumpQueued = false;
        const inputSpeed = (this.keys.right ? this.runSpeed : 0) - (this.keys.left ? this.runSpeed : 0);
        this.player.x += (inputSpeed - this.scrollSpeed) * delta;
        this.player.vy += this.gravity * delta;
        this.player.y += this.player.vy * delta;

        this.resolveGroundCollision();
        this.resolveRockSideCollisions();
        this.resolveGroundCollision();
        this.checkHazards();

        if (this.player.x + this.playerWidth < 0) {
            this.endGame("Scrolled off screen");
        }

        if (this.player.x > this.width) {
            this.endGame("Skated off screen");
        }
    }

    resolveGroundCollision() {
        const previousFeet = this.player.previousY + this.playerHeight;
        const feet = this.player.y + this.playerHeight;
        const surfaceY = this.getPlayerSurfaceY();

        if (surfaceY === null) {
            this.player.onGround = false;
            return;
        }

        const canLand = this.player.vy >= 0 && previousFeet <= surfaceY + 4 && feet >= surfaceY;

        if (canLand) {
            this.player.y = surfaceY - this.playerHeight;
            this.player.vy = 0;
            this.player.onGround = true;
            return;
        }

        this.player.onGround = false;
    }

    resolveRockSideCollisions() {
        const bodyInsetLeft = 18;
        const bodyInsetRight = 16;
        const bodyTop = this.player.y + 10;
        const bodyBottom = this.player.y + this.playerHeight - 2;

        for (const obstacle of this.obstacles) {
            if (obstacle.type !== "rocks") {
                continue;
            }

            for (let index = 0; index < obstacle.heights.length; index++) {
                const columnLeft = obstacle.x + index * obstacle.columnWidth;
                const columnRight = columnLeft + obstacle.columnWidth;
                const columnTop = this.groundY - obstacle.heights[index];
                const bodyLeft = this.player.x + bodyInsetLeft;
                const bodyRight = this.player.x + this.playerWidth - bodyInsetRight;

                if (bodyRight <= columnLeft || bodyLeft >= columnRight || bodyBottom <= columnTop + 8 || bodyTop >= this.groundY) {
                    continue;
                }

                const playerCenter = (bodyLeft + bodyRight) / 2;
                const columnCenter = (columnLeft + columnRight) / 2;

                if (playerCenter < columnCenter) {
                    this.player.x = columnLeft - this.playerWidth + bodyInsetRight;
                } else {
                    this.player.x = columnRight - bodyInsetLeft;
                }

                return;
            }
        }
    }

    checkHazards() {
        const feet = this.player.y + this.playerHeight;

        if (feet >= this.waterY && this.playerOverlapsPond()) {
            this.endGame("Splash!");
        }

        if (this.player.y > this.height + 40) {
            this.endGame("Fell behind");
        }
    }

    endGame(reason) {
        this.gameOver = true;
        this.gameOverReason = reason;
        this.keys.right = false;
        this.keys.left = false;
        this.jumpQueued = false;
    }

    getPlayerSurfaceY() {
        const sampleXs = [
            this.player.x + this.playerWidth * 0.23,
            this.player.x + this.playerWidth * 0.5,
            this.player.x + this.playerWidth * 0.77
        ];

        let surfaceY = null;

        for (const x of sampleXs) {
            const sampleY = this.getSurfaceYAt(x);

            if (sampleY !== null) {
                surfaceY = surfaceY === null ? sampleY : Math.min(surfaceY, sampleY);
            }
        }

        return surfaceY;
    }

    getSurfaceYAt(x) {
        if (this.isPondAt(x)) {
            return null;
        }

        let surfaceY = this.groundY;

        for (const obstacle of this.obstacles) {
            if (obstacle.type !== "rocks" || x < obstacle.x || x > obstacle.x + obstacle.width) {
                continue;
            }

            const localX = x - obstacle.x;
            const columnIndex = Math.min(obstacle.heights.length - 1, Math.floor(localX / obstacle.columnWidth));
            surfaceY = Math.min(surfaceY, this.groundY - obstacle.heights[columnIndex]);
        }

        return surfaceY;
    }

    isPondAt(x) {
        return this.obstacles.some(obstacle => obstacle.type === "pond" && x >= obstacle.x && x <= obstacle.x + obstacle.width);
    }

    playerOverlapsPond() {
        const left = this.player.x + 14;
        const right = this.player.x + this.playerWidth - 14;

        return this.obstacles.some(obstacle =>
            obstacle.type === "pond"
            && right > obstacle.x + 8
            && left < obstacle.x + obstacle.width - 8);
    }

    generateObstacles() {
        while (this.nextObstacleX < this.width + 1_050) {
            const obstacle = this.createObstacle(this.nextObstacleX);
            const difficulty = this.getDifficulty();
            this.obstacles.push(obstacle);
            this.nextObstacleX += obstacle.width + this.random(285 - difficulty * 35, 520 - difficulty * 65);
        }
    }

    createObstacle(x) {
        const difficulty = this.getDifficulty();
        const pondChance = 0.26 + difficulty * 0.17;

        if (Math.random() < pondChance) {
            return {
                type: "pond",
                x,
                width: this.random(96 + difficulty * 18, 160 + difficulty * 42)
            };
        }

        const columns = Math.floor(this.random(5 + difficulty * 1.5, 8 + difficulty * 2.5));
        const columnWidth = this.random(42 + difficulty * 7, 54 + difficulty * 8);
        const baseHeight = 42 + difficulty * 18;
        const peak = this.random(68 + difficulty * 30, 122 + difficulty * 42);
        const heights = [];

        for (let index = 0; index < columns; index++) {
            const middle = (columns - 1) / 2;
            const distanceFromMiddle = Math.abs(index - middle) / middle;
            const height = baseHeight + peak * (1 - distanceFromMiddle) + this.random(-7, 13);
            heights.push(Math.max(baseHeight, Math.round(height)));
        }

        return {
            type: "rocks",
            x,
            width: columns * columnWidth,
            columnWidth,
            heights
        };
    }

    generateScenery() {
        while (this.nextSceneryX < this.width + 320) {
            const kind = Math.random() < 0.55 ? "hill" : "cloud";
            const width = kind === "hill" ? this.random(170, 330) : this.random(75, 145);
            const y = kind === "hill" ? this.random(295, 350) : this.random(45, 145);

            this.scenery.push({
                kind,
                x: this.nextSceneryX,
                y,
                width,
                height: kind === "hill" ? this.random(70, 135) : this.random(28, 48),
                parallax: kind === "hill" ? this.random(0.25, 0.38) : this.random(0.12, 0.2)
            });

            this.nextSceneryX += this.random(155, 330);
        }
    }

    random(min, max) {
        return min + Math.random() * (max - min);
    }

    getDifficulty() {
        const progress = Math.min(1, this.distance / (48_000 * this.progressionDistanceScale));

        return progress * progress * (3 - 2 * progress);
    }

    draw() {
        const ctx = this.context;
        ctx.clearRect(0, 0, this.width, this.height);
        this.drawSky(ctx);
        this.drawScenery(ctx);
        this.drawGround(ctx);
        this.drawObstacles(ctx);
        this.drawPlayer(ctx);
        this.drawHud(ctx);

        if (this.gameOver) {
            this.drawGameOver(ctx);
        }
    }

    drawSky(ctx) {
        const gradient = ctx.createLinearGradient(0, 0, 0, this.groundY);
        gradient.addColorStop(0, "#8ee4ff");
        gradient.addColorStop(0.7, "#dff9ff");
        gradient.addColorStop(1, "#fff4c1");
        ctx.fillStyle = gradient;
        ctx.fillRect(0, 0, this.width, this.height);

        ctx.fillStyle = "rgba(255, 255, 255, 0.34)";
        for (let x = -80; x < this.width + 120; x += 210) {
            ctx.beginPath();
            ctx.arc(x + 20, 95, 32, 0, Math.PI * 2);
            ctx.arc(x + 55, 85, 45, 0, Math.PI * 2);
            ctx.arc(x + 100, 100, 30, 0, Math.PI * 2);
            ctx.fill();
        }
    }

    drawScenery(ctx) {
        for (const item of this.scenery) {
            if (item.kind === "cloud") {
                this.drawCloud(ctx, item);
            } else {
                this.drawHill(ctx, item);
            }
        }
    }

    drawCloud(ctx, item) {
        ctx.save();
        ctx.fillStyle = "rgba(255, 255, 255, 0.78)";
        ctx.beginPath();
        ctx.ellipse(item.x + item.width * 0.23, item.y + item.height * 0.62, item.width * 0.25, item.height * 0.42, 0, 0, Math.PI * 2);
        ctx.ellipse(item.x + item.width * 0.48, item.y + item.height * 0.42, item.width * 0.32, item.height * 0.55, 0, 0, Math.PI * 2);
        ctx.ellipse(item.x + item.width * 0.74, item.y + item.height * 0.64, item.width * 0.28, item.height * 0.38, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
    }

    drawHill(ctx, item) {
        ctx.save();
        ctx.fillStyle = "#97d769";
        ctx.beginPath();
        ctx.moveTo(item.x, this.groundY);
        ctx.quadraticCurveTo(item.x + item.width * 0.5, item.y - item.height, item.x + item.width, this.groundY);
        ctx.lineTo(item.x, this.groundY);
        ctx.fill();
        ctx.fillStyle = "rgba(255, 255, 255, 0.18)";
        ctx.beginPath();
        ctx.moveTo(item.x + item.width * 0.25, this.groundY - 25);
        ctx.quadraticCurveTo(item.x + item.width * 0.5, item.y - item.height * 0.78, item.x + item.width * 0.75, this.groundY - 20);
        ctx.lineTo(item.x + item.width * 0.25, this.groundY - 25);
        ctx.fill();
        ctx.restore();
    }

    drawGround(ctx) {
        ctx.fillStyle = "#7ac943";
        ctx.fillRect(0, this.groundY, this.width, this.height - this.groundY);
        ctx.fillStyle = "#4da33f";
        ctx.fillRect(0, this.groundY, this.width, 14);
        ctx.fillStyle = "#67bb41";
        ctx.fillRect(0, this.groundY + 14, this.width, 18);
        ctx.fillStyle = "#8a5b2a";
        ctx.fillRect(0, this.groundY + 32, this.width, this.height - this.groundY - 32);

        ctx.strokeStyle = "#2f8d35";
        ctx.lineWidth = 3;
        ctx.beginPath();

        for (let x = -44 - this.grassOffset; x < this.width + 44; x += 22) {
            ctx.moveTo(x, this.groundY + 6);
            ctx.lineTo(x + 8, this.groundY - 10);
            ctx.lineTo(x + 16, this.groundY + 6);
        }

        ctx.stroke();
    }

    drawObstacles(ctx) {
        for (const obstacle of this.obstacles) {
            if (obstacle.type === "pond") {
                this.drawPond(ctx, obstacle);
            } else {
                this.drawRocks(ctx, obstacle);
            }
        }
    }

    drawPond(ctx, pond) {
        const x = pond.x;
        const w = pond.width;
        const y = this.waterY;
        const h = 78;

        ctx.fillStyle = "#6bb7ea";
        ctx.beginPath();
        ctx.ellipse(x + w / 2, y + 17, w / 2, 21, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillRect(x, y + 16, w, h);

        ctx.fillStyle = "rgba(255, 255, 255, 0.55)";
        ctx.beginPath();
        ctx.ellipse(x + w * 0.37, y + 11, w * 0.19, 4, -0.12, 0, Math.PI * 2);
        ctx.ellipse(x + w * 0.67, y + 25, w * 0.15, 3.2, 0.2, 0, Math.PI * 2);
        ctx.fill();

        ctx.fillStyle = "#3c9b3d";
        ctx.beginPath();
        ctx.ellipse(x - 7, this.groundY + 10, 22, 17, 0, 0, Math.PI * 2);
        ctx.ellipse(x + w + 7, this.groundY + 10, 22, 17, 0, 0, Math.PI * 2);
        ctx.fill();
    }

    drawRocks(ctx, pile) {
        for (let index = 0; index < pile.heights.length; index++) {
            const columnHeight = pile.heights[index];
            const columnX = pile.x + index * pile.columnWidth;
            const stones = Math.max(1, Math.round(columnHeight / 30));

            for (let stone = 0; stone < stones; stone++) {
                const stoneHeight = columnHeight / stones;
                const stoneY = this.groundY - stoneHeight * (stone + 0.5);
                const radiusX = pile.columnWidth * this.randomForRock(index, stone, 0.56, 0.7);
                const radiusY = stoneHeight * this.randomForRock(stone, index, 0.54, 0.68);

                ctx.fillStyle = stone % 2 === 0 ? "#8f8780" : "#756f69";
                ctx.beginPath();
                ctx.ellipse(columnX + pile.columnWidth / 2, stoneY, radiusX, radiusY, 0, 0, Math.PI * 2);
                ctx.fill();

                ctx.fillStyle = "rgba(255, 255, 255, 0.18)";
                ctx.beginPath();
                ctx.ellipse(columnX + pile.columnWidth * 0.42, stoneY - radiusY * 0.25, radiusX * 0.34, radiusY * 0.18, -0.2, 0, Math.PI * 2);
                ctx.fill();
            }
        }
    }

    randomForRock(a, b, min, max) {
        const value = Math.sin((a + 1) * 12.9898 + (b + 1) * 78.233) * 43_758.5453;
        return min + (value - Math.floor(value)) * (max - min);
    }

    drawPlayer(ctx) {
        const p = this.player;

        ctx.save();
        if (this.sprite.complete && this.sprite.naturalWidth > 0) {
            if (this.facing < 0) {
                ctx.translate(p.x + this.playerWidth, 0);
                ctx.scale(-1, 1);
                ctx.drawImage(this.sprite, 0, p.y + this.playerDrawOffsetY, this.playerWidth, this.playerHeight);
            } else {
                ctx.drawImage(this.sprite, p.x, p.y + this.playerDrawOffsetY, this.playerWidth, this.playerHeight);
            }
        } else {
            this.drawFallbackDug(ctx, p.x, p.y + this.playerDrawOffsetY);
        }

        ctx.restore();
    }

    drawFallbackDug(ctx, x, y) {
        ctx.fillStyle = "#f1d7aa";
        ctx.beginPath();
        ctx.ellipse(x + 41, y + 44, 32, 37, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = "#ed9f45";
        ctx.beginPath();
        ctx.ellipse(x + 15, y + 34, 15, 22, -0.6, 0, Math.PI * 2);
        ctx.ellipse(x + 67, y + 34, 15, 22, 0.6, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = "#211f1c";
        ctx.beginPath();
        ctx.arc(x + 31, y + 36, 4.5, 0, Math.PI * 2);
        ctx.arc(x + 53, y + 36, 4.5, 0, Math.PI * 2);
        ctx.fill();
    }

    drawHud(ctx) {
        ctx.save();
        ctx.fillStyle = "rgba(18, 48, 26, 0.75)";
        ctx.roundRect(18, 18, 224, 52, 16);
        ctx.fill();
        ctx.fillStyle = "#fffbe8";
        ctx.font = "700 20px system-ui, sans-serif";
        ctx.fillText(`Score ${Math.floor(this.distance / 10)}`, 36, 51);
        ctx.fillStyle = "rgba(255, 251, 232, 0.82)";
        ctx.font = "600 13px system-ui, sans-serif";
        ctx.fillText("Right = run  |  Space/Up = jump", 36, 84);
        ctx.restore();
    }

    drawGameOver(ctx) {
        ctx.save();
        ctx.fillStyle = "rgba(12, 27, 16, 0.72)";
        ctx.fillRect(0, 0, this.width, this.height);

        ctx.fillStyle = "#fffbe8";
        ctx.textAlign = "center";
        ctx.font = "900 62px system-ui, sans-serif";
        ctx.fillText("Game over", this.width / 2, 214);
        ctx.font = "700 24px system-ui, sans-serif";
        ctx.fillText(this.gameOverReason, this.width / 2, 254);
        ctx.font = "600 20px system-ui, sans-serif";
        ctx.fillText(`Score ${Math.floor(this.distance / 10)}`, this.width / 2, 296);
        ctx.font = "700 18px system-ui, sans-serif";
        ctx.fillText("Press R or tap the game to restart", this.width / 2, 346);
        ctx.restore();
    }
}
